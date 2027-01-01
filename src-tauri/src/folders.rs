//! Whole-folder actions: mark everything read, and empty Deleted Items or Junk.

use crate::auth;
use crate::calendar::call;
use crate::graph;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};

const ME: &str = "https://graph.microsoft.com/v1.0/me";
/// Graph takes up to 20 requests in one $batch.
const BATCH: usize = 20;
/// Pages in a row that change nothing before the work gives up. A folder
/// has no page limit (#13): it is worked through until a listing is empty.
const IDLE_PAGES: usize = 3;

/// How far a folder's work has got, sent after each batch.
#[derive(Clone, Serialize)]
pub struct Progress {
    pub done: usize,
    pub total: usize,
}

/// One folder being worked through. Stop reaches it by account and folder.
pub struct Job {
    stopped: Arc<AtomicBool>,
}

/// The folders being worked through now. A weak hold: one that has ended
/// drops out on its own.
static JOBS: Mutex<Vec<(String, Weak<AtomicBool>)>> = Mutex::new(Vec::new());

fn jobs() -> std::sync::MutexGuard<'static, Vec<(String, Weak<AtomicBool>)>> {
    JOBS.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn job_key(email: &str, folder_id: &str) -> String {
    format!("{}\n{}", email.trim().to_lowercase(), folder_id.trim())
}

impl Job {
    /// Start one, before any waiting, so a Stop during the wait counts.
    pub fn begin(email: &str, folder_id: &str) -> Job {
        let stopped = Arc::new(AtomicBool::new(false));
        let mut running = jobs();
        running.retain(|(_, flag)| flag.strong_count() > 0);
        running.push((job_key(email, folder_id), Arc::downgrade(&stopped)));
        Job { stopped }
    }

    fn stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    /// Wait these seconds, or until Stop. False when it was stopped.
    fn wait(&self, secs: u64) -> bool {
        let until = std::time::Instant::now() + std::time::Duration::from_secs(secs);
        while std::time::Instant::now() < until {
            if self.stopped() {
                return false;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        !self.stopped()
    }
}

/// Stop the work on one folder. Other folders, and the next run on this
/// one, keep going. What is already changed on the server stays changed.
pub fn stop_job(email: &str, folder_id: &str) {
    let key = job_key(email, folder_id);
    for (running, flag) in jobs().iter() {
        if *running == key {
            if let Some(flag) = flag.upgrade() {
                flag.store(true, Ordering::SeqCst);
            }
        }
    }
}

fn folder_url(folder_id: &str) -> String {
    format!("{ME}/mailFolders/{}", graph::path_segment(folder_id.trim()))
}

/// The $batch bodies for one change to many messages.
pub fn batches(ids: &[String], method: &str, body: Option<&Value>) -> Vec<Value> {
    ids.chunks(BATCH)
        .map(|chunk| {
            let requests: Vec<Value> = chunk
                .iter()
                .enumerate()
                .map(|(i, id)| {
                    let mut request = json!({
                        "id": i.to_string(),
                        "method": method,
                        "url": format!("/me/messages/{}", graph::path_segment(id))
                    });
                    if let Some(body) = body {
                        request["body"] = body.clone();
                        request["headers"] = json!({ "Content-Type": "application/json" });
                    }
                    request
                })
                .collect();
            json!({ "requests": requests })
        })
        .collect()
}

/// One page of a folder's listing.
struct Page {
    ids: Vec<String>,
    next: Option<String>,
}

/// What one batch came to: the ids now done, and why the call failed if
/// it did.
struct Changed {
    done: Vec<String>,
    failed: Option<String>,
}

/// How a folder's work ended. `ids` are the messages changed. `finished`
/// means the last listing came back empty: nothing is left.
#[derive(Default)]
pub struct Worked {
    pub ids: Vec<String>,
    pub finished: bool,
    pub stopped: bool,
    pub error: String,
}

/// What the page is told. `left` is what is still in the folder.
#[derive(Default)]
pub struct Outcome {
    pub ids: Vec<String>,
    pub left: usize,
    pub stopped: bool,
    pub error: String,
}

/// Work through a folder a page at a time. A change takes its messages out
/// of the listing (deleted, or no longer unread), so after a page that
/// changed something the listing is read from the start again. A page that
/// changed nothing is passed over for the next one, and IDLE_PAGES of those
/// in a row end the work, so messages that cannot be changed never loop.
/// No message is asked about twice.
fn work_through(
    list: &mut dyn FnMut(Option<&str>) -> Result<Page, String>,
    change: &mut dyn FnMut(&[String]) -> Changed,
    stopped: &dyn Fn() -> bool,
    progress: &mut dyn FnMut(usize),
) -> Worked {
    let mut out = Worked::default();
    let mut tried: HashSet<String> = HashSet::new();
    let mut next: Option<String> = None;
    let mut idle = 0;
    'pages: loop {
        if stopped() {
            out.stopped = true;
            break;
        }
        let page = match list(next.as_deref()) {
            Ok(page) => page,
            Err(err) => {
                out.error = err;
                break;
            }
        };
        if next.is_none() && page.ids.is_empty() && page.next.is_none() {
            out.finished = true;
            break;
        }
        let fresh: Vec<String> = page.ids.into_iter().filter(|id| !tried.contains(id)).collect();
        let before = out.ids.len();
        for chunk in fresh.chunks(BATCH) {
            if stopped() {
                out.stopped = true;
                break 'pages;
            }
            tried.extend(chunk.iter().cloned());
            let changed = change(chunk);
            if !changed.done.is_empty() {
                out.ids.extend(changed.done);
                progress(out.ids.len());
            }
            if let Some(reason) = changed.failed {
                out.error = reason;
                break 'pages;
            }
        }
        if out.ids.len() > before {
            idle = 0;
            next = None;
            continue;
        }
        idle += 1;
        match page.next {
            Some(link) if idle < IDLE_PAGES => next = Some(link),
            _ => break,
        }
    }
    out
}

/// The next page of a listing. The token goes with it, so only a Graph
/// address is followed, as every other listing does.
fn next_page(page: &Value) -> Option<String> {
    page["@odata.nextLink"].as_str().filter(|next| next.starts_with("https://graph.microsoft.com/")).map(String::from)
}

fn refusal(status: u16) -> String {
    if status == 401 || status == 403 {
        "Sign in again to change this folder.".into()
    } else {
        "Microsoft did not finish. Try again.".into()
    }
}

/// A folder's unread and total counts, as the server has them.
fn counts(client: &reqwest::blocking::Client, token: &str, folder_id: &str) -> Option<(usize, usize)> {
    let found = call(client, token, "GET", &format!("{}?$select=unreadItemCount,totalItemCount", folder_url(folder_id)), None).ok()?;
    Some((found["unreadItemCount"].as_u64()? as usize, found["totalItemCount"].as_u64()? as usize))
}

/// What is left after the work: none when the listing ran out, or else the
/// server's count, or what the count at the start leaves.
fn left_over(finished: bool, counted: Option<usize>, total: usize, done: usize) -> usize {
    if finished {
        return 0;
    }
    counted.unwrap_or_else(|| total.saturating_sub(done))
}

/// One change to every message in a folder, or to its unread ones.
fn run(email: &str, folder_id: &str, unread_only: bool, method: &str, body: Option<&Value>, job: &Job, on_progress: &dyn Fn(usize, usize)) -> Result<Outcome, String> {
    let client = graph::http_client()?;
    let token = std::cell::RefCell::new(auth::access_token_for(email)?);
    let pick = |(unread, total): (usize, usize)| if unread_only { unread } else { total };
    let total = counts(&client, &token.borrow(), folder_id).map(pick).unwrap_or(0);
    on_progress(0, total);
    let mut first = format!("{}/messages?$select=id&$top=100", folder_url(folder_id));
    if unread_only {
        first.push_str("&$filter=isRead%20eq%20false");
    }
    let mut list = |next: Option<&str>| {
        // A long run outlives a token, so each page asks for a current one.
        *token.borrow_mut() = auth::access_token_for(email)?;
        let page = call(&client, &token.borrow(), "GET", next.unwrap_or(&first), None).map_err(|(status, _)| refusal(status))?;
        Ok(Page {
            ids: page["value"].as_array().into_iter().flatten().filter_map(|item| item["id"].as_str().map(String::from)).collect(),
            next: next_page(&page),
        })
    };
    let mut change = |chunk: &[String]| {
        let mut error = String::new();
        let tried = graph::try_batch(
            chunk.len(),
            &mut error,
            |places| {
                let ids: Vec<String> = places.iter().map(|place| chunk[*place].clone()).collect();
                let request = batches(&ids, method, body).pop().unwrap_or(Value::Null);
                call(&client, &token.borrow(), "POST", "https://graph.microsoft.com/v1.0/$batch", Some(&request)).map_err(|(status, _)| refusal(status))
            },
            |_| Some(()),
            |secs| job.wait(secs),
        );
        changed_ids(chunk, &tried)
    };
    let worked = work_through(&mut list, &mut change, &|| job.stopped(), &mut |done| on_progress(done, total.max(done)));
    let counted = if worked.finished { None } else { counts(&client, &token.borrow(), folder_id).map(pick) };
    let left = left_over(worked.finished, counted, total, worked.ids.len());
    Ok(Outcome { ids: worked.ids, left, stopped: worked.stopped, error: worked.error })
}

/// The ids of a chunk that are done: changed, or already gone from the
/// server. A call that failed outright says why.
fn changed_ids(chunk: &[String], tried: &graph::BatchTried<()>) -> Changed {
    let mut done: Vec<String> = Vec::new();
    for (place, id) in chunk.iter().enumerate() {
        if tried.found.get(place).is_some_and(|found| found.is_some()) || tried.gone.contains(&place) {
            done.push(id.clone());
        }
    }
    Changed { done, failed: tried.failed.clone() }
}

/// Mark every unread message in a folder read.
pub fn mark_folder_read(email: &str, folder_id: &str, job: &Job, on_progress: &dyn Fn(usize, usize)) -> Result<Outcome, String> {
    run(email, folder_id.trim(), true, "PATCH", Some(&json!({ "isRead": true })), job, on_progress)
}

/// Delete everything in Deleted Items or Junk. Any other folder is refused,
/// whatever the page asks.
pub fn empty_folder(email: &str, folder_id: &str, job: &Job, on_progress: &dyn Fn(usize, usize)) -> Result<Outcome, String> {
    let token = auth::access_token_for(email)?;
    let client = graph::http_client()?;
    let wanted = folder_id.trim();
    let mut allowed = false;
    for name in ["deleteditems", "junkemail"] {
        if let Ok(found) = call(&client, &token, "GET", &format!("{ME}/mailFolders/{name}?$select=id"), None) {
            if found["id"].as_str() == Some(wanted) {
                allowed = true;
            }
        }
    }
    if !allowed {
        return Err("Only Deleted Items and Junk can be emptied.".into());
    }
    run(email, wanted, false, "DELETE", None, job, on_progress)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_graph_next_page_is_followed() {
        let graph = "https://graph.microsoft.com/v1.0/me/mailFolders/x/messages?$skiptoken=a";
        assert_eq!(next_page(&json!({ "@odata.nextLink": graph })).as_deref(), Some(graph));
        assert_eq!(next_page(&json!({ "@odata.nextLink": "https://example.com/next" })), None);
        assert_eq!(next_page(&json!({ "@odata.nextLink": "https://graph.microsoft.com.example.com/next" })), None);
        assert_eq!(next_page(&json!({ "value": [] })), None);
    }

    #[test]
    fn changes_go_in_batches_of_twenty() {
        let ids: Vec<String> = (0..45).map(|i| format!("m{i}/x")).collect();
        let reads = batches(&ids, "PATCH", Some(&json!({ "isRead": true })));
        assert_eq!(reads.len(), 3);
        assert_eq!(reads[0]["requests"].as_array().unwrap().len(), 20);
        assert_eq!(reads[2]["requests"].as_array().unwrap().len(), 5);
        assert_eq!(reads[0]["requests"][1]["url"], "/me/messages/m1%2Fx");
        assert_eq!(reads[0]["requests"][0]["body"]["isRead"], true);
        let deletes = batches(&ids[..2], "DELETE", None);
        assert!(deletes[0]["requests"][0].get("body").is_none());
        assert_eq!(deletes[0]["requests"][0]["method"], "DELETE");
    }

    /// A folder on a pretend server. `stuck` ids are never changed.
    struct Pretend {
        ids: Vec<String>,
        stuck: Vec<String>,
        lists: usize,
        asked: Vec<String>,
    }

    impl Pretend {
        fn of(count: usize) -> std::cell::RefCell<Pretend> {
            std::cell::RefCell::new(Pretend { ids: (0..count).map(|i| format!("m{i}")).collect(), stuck: Vec::new(), lists: 0, asked: Vec::new() })
        }

        fn page(&mut self, next: Option<&str>) -> Page {
            self.lists += 1;
            let from: usize = next.map(|link| link.parse().unwrap()).unwrap_or(0);
            let to = (from + 100).min(self.ids.len());
            Page { ids: self.ids[from.min(to)..to].to_vec(), next: (to < self.ids.len()).then(|| to.to_string()) }
        }

        fn change(&mut self, chunk: &[String]) -> Changed {
            assert!(chunk.len() <= BATCH);
            self.asked.extend(chunk.iter().cloned());
            let done: Vec<String> = chunk.iter().filter(|id| !self.stuck.contains(id)).cloned().collect();
            self.ids.retain(|id| !done.contains(id));
            Changed { done, failed: None }
        }
    }

    fn through(server: &std::cell::RefCell<Pretend>, stop_after: usize) -> (Worked, Vec<usize>) {
        let seen = std::cell::RefCell::new(Vec::new());
        let worked = work_through(
            &mut |next| Ok(server.borrow_mut().page(next)),
            &mut |chunk| server.borrow_mut().change(chunk),
            &|| server.borrow().asked.len() >= stop_after,
            &mut |done| seen.borrow_mut().push(done),
        );
        (worked, seen.into_inner())
    }

    #[test]
    fn a_big_folder_is_worked_through_to_the_end() {
        // More than the 5,000 the old page limit allowed (#13).
        let server = Pretend::of(12_345);
        let (worked, seen) = through(&server, usize::MAX);
        assert!(worked.finished && !worked.stopped && worked.error.is_empty());
        assert_eq!(worked.ids.len(), 12_345);
        assert!(server.borrow().ids.is_empty());
        // Progress after each batch, ending on the whole count.
        assert_eq!(seen.len(), 618);
        assert_eq!(seen[0], 20);
        assert_eq!(seen.last(), Some(&12_345));
        // An empty folder is one listing and no changes.
        let none = Pretend::of(0);
        let (worked, seen) = through(&none, usize::MAX);
        assert!(worked.finished && worked.ids.is_empty() && seen.is_empty());
        assert_eq!(none.borrow().lists, 1);
    }

    #[test]
    fn messages_that_will_not_change_do_not_keep_it_going() {
        // The first 150 are stuck. The rest are reached past them and done.
        let server = Pretend::of(400);
        server.borrow_mut().stuck = (0..150).map(|i| format!("m{i}")).collect();
        let (worked, _) = through(&server, usize::MAX);
        assert!(!worked.finished && !worked.stopped);
        assert_eq!(worked.ids.len(), 250);
        assert_eq!(server.borrow().ids.len(), 150);
        // No message was asked about twice.
        let asked = server.borrow().asked.clone();
        assert_eq!(asked.len(), 400);
        assert_eq!(asked.iter().collect::<HashSet<_>>().len(), 400);

        // A folder of nothing but stuck messages gives up after a few pages.
        let stuck = Pretend::of(5_000);
        let all = stuck.borrow().ids.clone();
        stuck.borrow_mut().stuck = all;
        let (worked, seen) = through(&stuck, usize::MAX);
        assert!(!worked.finished && worked.ids.is_empty() && seen.is_empty());
        assert_eq!(stuck.borrow().lists, IDLE_PAGES);
        assert_eq!(stuck.borrow().asked.len(), IDLE_PAGES * 100);
    }

    #[test]
    fn a_listing_that_still_shows_what_was_changed_is_not_asked_again() {
        // The server is slow to drop what was deleted: the same page comes
        // back once more. Those ids are passed over, not deleted twice.
        let ids: Vec<String> = (0..40).map(|i| format!("m{i}")).collect();
        let lists = std::cell::Cell::new(0);
        let asked = std::cell::RefCell::new(Vec::new());
        let worked = work_through(
            &mut |_| {
                lists.set(lists.get() + 1);
                Ok(Page { ids: if lists.get() <= 2 { ids.clone() } else { Vec::new() }, next: None })
            },
            &mut |chunk| {
                asked.borrow_mut().extend(chunk.iter().cloned());
                Changed { done: chunk.to_vec(), failed: None }
            },
            &|| false,
            &mut |_| {},
        );
        assert_eq!(worked.ids.len(), 40);
        assert_eq!(asked.borrow().len(), 40);
        assert!(!worked.finished);
    }

    #[test]
    fn stop_ends_the_work_and_keeps_what_was_done() {
        let server = Pretend::of(1_000);
        let (worked, seen) = through(&server, 60);
        assert!(worked.stopped && !worked.finished && worked.error.is_empty());
        assert_eq!(worked.ids.len(), 60);
        assert_eq!(seen, vec![20, 40, 60]);
        assert_eq!(server.borrow().ids.len(), 940);
        // Stopped before it began: nothing is listed.
        let untouched = Pretend::of(10);
        let (worked, _) = through(&untouched, 0);
        assert!(worked.stopped && worked.ids.is_empty());
        assert_eq!(untouched.borrow().lists, 0);
    }

    #[test]
    fn a_failure_part_way_reports_what_was_done() {
        let server = Pretend::of(300);
        let calls = std::cell::Cell::new(0);
        let worked = work_through(
            &mut |next| Ok(server.borrow_mut().page(next)),
            &mut |chunk| {
                calls.set(calls.get() + 1);
                if calls.get() == 4 {
                    // Half of this batch went through before the call failed.
                    let mut changed = server.borrow_mut().change(&chunk[..10]);
                    changed.failed = Some("Microsoft did not finish. Try again.".into());
                    return changed;
                }
                server.borrow_mut().change(chunk)
            },
            &|| false,
            &mut |_| {},
        );
        assert_eq!(worked.error, "Microsoft did not finish. Try again.");
        assert!(!worked.finished && !worked.stopped);
        assert_eq!(worked.ids.len(), 70);
        assert_eq!(server.borrow().ids.len(), 230);
        // A listing that fails ends it the same way.
        let worked = work_through(&mut |_| Err("Sign in again to change this folder.".into()), &mut |_| unreachable!(), &|| false, &mut |_| {});
        assert_eq!(worked.error, "Sign in again to change this folder.");
        assert!(worked.ids.is_empty());
    }

    #[test]
    fn a_throttled_change_in_a_batch_goes_again() {
        let chunk: Vec<String> = ["a", "b", "c", "d", "e"].map(String::from).to_vec();
        let rounds = std::cell::RefCell::new(Vec::new());
        let waits = std::cell::RefCell::new(Vec::new());
        let mut error = String::new();
        let tried = graph::try_batch(
            chunk.len(),
            &mut error,
            |places| {
                rounds.borrow_mut().push(places.to_vec());
                Ok(if rounds.borrow().len() == 1 {
                    json!({ "responses": [
                        { "id": "0", "status": 204 },
                        { "id": "1", "status": 429, "headers": { "Retry-After": "2" } },
                        { "id": "2", "status": 404 },
                        { "id": "3", "status": 503 },
                        { "id": "4", "status": 403 }
                    ] })
                } else {
                    // Asked again by their number in this round.
                    json!({ "responses": [{ "id": "0", "status": 204 }, { "id": "1", "status": 200, "body": {} }] })
                })
            },
            |_| Some(()),
            |secs| {
                waits.borrow_mut().push(secs);
                true
            },
        );
        assert_eq!(*rounds.borrow(), vec![vec![0, 1, 2, 3, 4], vec![1, 3]]);
        assert_eq!(*waits.borrow(), vec![2]);
        // Deleted, deleted on the second try, already gone, deleted on the
        // second try; the one refused is left.
        let changed = changed_ids(&chunk, &tried);
        assert_eq!(changed.done, ["a", "b", "c", "d"]);
        assert!(changed.failed.is_none());
        assert_eq!(tried.refused, 1);

        // Throttled every time: it gives up, and nothing counts as done.
        let mut error = String::new();
        let posts = std::cell::Cell::new(0);
        let tried = graph::try_batch(
            1,
            &mut error,
            |_| {
                posts.set(posts.get() + 1);
                Ok(json!({ "responses": [{ "id": "0", "status": 429 }] }))
            },
            |_| Some(()),
            |_| true,
        );
        assert!(posts.get() > 1 && tried.refused == 1 && tried.failed.is_none());
        assert!(changed_ids(&chunk[..1], &tried).done.is_empty());

        // Stop during the wait ends the tries.
        let mut error = String::new();
        let posts = std::cell::Cell::new(0);
        let tried = graph::try_batch(
            1,
            &mut error,
            |_| {
                posts.set(posts.get() + 1);
                Ok(json!({ "responses": [{ "id": "0", "status": 503 }] }))
            },
            |_| Some(()),
            |_| false,
        );
        assert_eq!((posts.get(), tried.refused), (1, 1));

        // A call that fails outright says why, and keeps what came before.
        let mut error = String::new();
        let posts = std::cell::Cell::new(0);
        let tried = graph::try_batch(
            2,
            &mut error,
            |_| {
                posts.set(posts.get() + 1);
                if posts.get() == 1 {
                    Ok(json!({ "responses": [{ "id": "0", "status": 204 }, { "id": "1", "status": 429 }] }))
                } else {
                    Err(refusal(401))
                }
            },
            |_| Some(()),
            |_| true,
        );
        let changed = changed_ids(&chunk[..2], &tried);
        assert_eq!(changed.done, ["a"]);
        assert_eq!(changed.failed.as_deref(), Some("Sign in again to change this folder."));
    }

    #[test]
    fn what_is_left_comes_from_the_server_when_it_can() {
        // The listing ran out: nothing is left, whatever a slow count says.
        assert_eq!(left_over(true, Some(7), 100, 100), 0);
        assert_eq!(left_over(false, Some(40), 100, 70), 40);
        // No count: what the count at the start leaves.
        assert_eq!(left_over(false, None, 100, 70), 30);
        assert_eq!(left_over(false, None, 50, 70), 0);
    }

    #[test]
    fn stop_reaches_only_the_folder_it_names() {
        let bin = Job::begin("Jon@Example.com", "f-bin");
        let junk = Job::begin("jon@example.com", "f-junk");
        stop_job("jon@example.com", "f-other");
        assert!(!bin.stopped() && !junk.stopped());
        stop_job(" jon@example.com ", "f-bin");
        assert!(bin.stopped() && !junk.stopped());
        // A stopped wait is cut short.
        assert!(!bin.wait(30));
        // The next run on the same folder starts clean.
        assert!(!Job::begin("jon@example.com", "f-bin").stopped());
    }
}
