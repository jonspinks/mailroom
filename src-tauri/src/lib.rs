mod ai;
mod attach;
mod auth;
mod calendar;
mod compose;
mod deskstore;
mod eml;
mod errors;
mod folders;
mod gcal;
mod google;
mod graph;
mod inline;
mod launch;
mod linkmenu;
mod mailbox;
mod meeting;
mod migrate;
mod msgheaders;
mod notify;
mod omarchy;
mod provider;
mod pdftext;
mod remoteimg;
mod senderauth;
mod software;
mod spell;
mod store;
mod unsubscribe;
mod tray;

use auth::AccountStatus;
use graph::{LiveCalendar, LiveContact, LiveEvent, LiveFile, LiveFolder, LiveMessage, MailSearchPage};
use provider::{FolderCatchUp, MailCache, MailSource};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::Manager;

/// Quit is held until open drafts are written, then this code is used.
static QUIT_AFTER_DRAFTS: AtomicBool = AtomicBool::new(false);
static QUIT_CODE: AtomicI32 = AtomicI32::new(0);

/// The folder the person chose in the last folder picker. Saving attachments
/// only writes there, so the page cannot name a folder on its own.
static PICKED_FOLDER: Mutex<Option<PathBuf>> = Mutex::new(None);

fn remember_picked_folder(chosen: &Option<String>) {
    let picked = chosen
        .as_deref()
        .and_then(|path| std::path::Path::new(path).canonicalize().ok());
    if let Ok(mut slot) = PICKED_FOLDER.lock() {
        *slot = picked;
    }
}

/// Take the picked folder if it matches the one the page asks for.
fn take_picked_folder(directory: &str) -> Result<PathBuf, String> {
    let asked = std::path::Path::new(directory.trim())
        .canonicalize()
        .map_err(|_| "Choose a folder.".to_string())?;
    let mut slot = PICKED_FOLDER.lock().map_err(|_| "Choose a folder.".to_string())?;
    match slot.take() {
        Some(picked) if picked == asked => Ok(picked),
        _ => Err("Choose a folder.".into()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InboxResult {
    name: String,
    email: String,
    messages: Vec<LiveMessage>,
    folders: Vec<LiveFolder>,
    from_cache: bool,
    /// Ids that left this folder in a merge. Empty when `merged` is false.
    removed: Vec<String>,
    /// True when `messages` is only what changed, and the page already on screen stays.
    merged: bool,
    /// True when older messages are still in the local cache, past this page.
    more: bool,
}

/// How many messages the list paints before the reader asks for older ones.
const LIST_PAGE: i64 = 100;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderDelta {
    messages: Vec<LiveMessage>,
    removed: Vec<String>,
    merged: bool,
    more: bool,
}

/// Mail, calendar, and sign-in use blocking I/O. Run that on Tokio's blocking
/// pool so the window thread stays responsive and the blocking HTTP client is
/// not called from inside the async runtime.
async fn in_background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    // A refusal from Microsoft or Google reaches the page as a sentence,
    // not its raw JSON (see errors.rs).
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(result) => result.map_err(|err| errors::friendly(&err)),
        Err(_) => Err("That step stopped before it finished.".into()),
    }
}

#[tauri::command]
async fn account_status() -> Result<AccountStatus, String> {
    // A keyring that can't be read yet (locked at login) is an error to ask
    // again about, not "nobody is signed in".
    in_background(auth::account_status_checked).await
}

#[tauri::command]
async fn client_id() -> Result<String, String> {
    in_background(|| Ok(auth::current_client_id())).await
}

#[tauri::command]
async fn save_client_id(id: String) -> Result<String, String> {
    in_background(move || auth::save_client_id(&id)).await
}

#[tauri::command]
async fn sign_in(login_hint: Option<String>, provider: Option<String>) -> Result<AccountStatus, String> {
    let provider = auth::Provider::parse(provider.as_deref().unwrap_or(""));
    in_background(move || auth::sign_in(login_hint, provider)).await
}

#[tauri::command]
async fn google_client_id() -> Result<String, String> {
    in_background(|| Ok(auth::current_google_client_id())).await
}

#[tauri::command]
async fn save_google_client(id: String, secret: Option<String>) -> Result<String, String> {
    in_background(move || auth::save_google_client(&id, secret.as_deref().unwrap_or(""))).await
}

/// What Gmail and Google Calendar accounts don't do in Mailroom yet.
fn not_for_google(what: &str) -> String {
    format!("{what} isn't available for Google accounts in Mailroom yet.")
}

#[tauri::command]
async fn sign_out(email: Option<String>) -> Result<AccountStatus, String> {
    in_background(move || {
        let leaving = match email.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
            Some(email) => vec![email.to_string()],
            None => signed_in_emails(),
        };
        match email.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
            Some(email) => auth::sign_out_account(email)?,
            None => auth::sign_out()?,
        }
        // Signing out takes the account's mail off this computer too. The
        // sign-out stands even if the cache can't be cleared.
        for address in leaving {
            let _ = store::forget_account(&address);
        }
        Ok(auth::account_status())
    })
    .await
}

/// The address a mailbox reports is the tenant's to set. It never stands for
/// a different signed-in account: that one's cache (and sign-in) is its own.
fn reported_email(graph_email: &str, requested: &str, signed_in: &[String]) -> String {
    let graph = graph_email.trim();
    let asked = requested.trim();
    if asked.is_empty() || graph.eq_ignore_ascii_case(asked) {
        return graph.to_string();
    }
    if graph.is_empty() || signed_in.iter().any(|other| other.trim().eq_ignore_ascii_case(graph)) {
        return asked.to_string();
    }
    graph.to_string()
}

fn signed_in_emails() -> Vec<String> {
    auth::account_status().accounts.into_iter().map(|item| item.email).collect()
}

fn cache_keys(graph_email: &str, requested: &str) -> Vec<String> {
    let mut keys = Vec::new();
    for raw in [graph_email, requested] {
        let key = raw.trim().to_lowercase();
        if !key.is_empty() && !keys.contains(&key) {
            keys.push(key);
        }
    }
    keys
}

fn anchor_folder(email: &str, folder_id: &str, since: &str) {
    if auth::is_google(email) {
        anchor_gmail(email, folder_id);
        return;
    }
    let Ok(token) = auth::access_token_for(email) else {
        return;
    };
    anchor_graph(email, folder_id, since, &token);
}

/// Gmail's anchor is found on its own thread too (2.0, #81), so the first
/// open of a folder returns after its first fill, as Microsoft's does. The
/// same one-walk-per-folder claim and six-hour back-off apply.
fn anchor_gmail(email: &str, folder_id: &str) {
    anchor_in_background(email, folder_id, {
        let (email, folder_id) = (email.to_string(), folder_id.to_string());
        move || google::anchor(&email, &folder_id)
    });
}

/// When a folder's anchor last failed. Walking a folder for a delta link is
/// many requests, so after a failure the next try waits six hours rather
/// than come round with every two-minute sync (2026-10-27).
static ANCHOR_FAILED: std::sync::Mutex<Option<std::collections::HashMap<String, std::time::Instant>>> = std::sync::Mutex::new(None);
const ANCHOR_RETRY: std::time::Duration = std::time::Duration::from_secs(6 * 60 * 60);

/// Folders whose anchor walk is running now.
static ANCHORING: Mutex<Option<std::collections::HashSet<String>>> = Mutex::new(None);

/// The one walk a folder may have at a time, given back when dropped.
struct AnchorClaim(String);

impl AnchorClaim {
    fn take(key: &str) -> Option<AnchorClaim> {
        let mut running = ANCHORING.lock().unwrap_or_else(|e| e.into_inner());
        running.get_or_insert_with(Default::default).insert(key.to_string()).then(|| AnchorClaim(key.to_string()))
    }
}

impl Drop for AnchorClaim {
    fn drop(&mut self) {
        let mut running = ANCHORING.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(set) = running.as_mut() {
            set.remove(&self.0);
        }
    }
}

/// The anchor walks the folder when the fill did not already save a link.
/// It runs on its own thread. Until the link is saved a poll finds none and
/// merges the last day again; it does not start a second walk.
fn anchor_graph(email: &str, folder_id: &str, since: &str, _token: &str) {
    anchor_in_background(email, folder_id, {
        let (email, folder_id, since) = (email.to_string(), folder_id.to_string(), since.to_string());
        move || graph::anchor_mail_delta(&email, &folder_id, &since)
    });
}

/// Find a folder's sync point on its own thread, once per folder at a time,
/// and save it; a failure waits ANCHOR_RETRY before the next try.
fn anchor_in_background<F>(email: &str, folder_id: &str, find: F)
where
    F: FnOnce() -> Result<String, String> + Send + 'static,
{
    let key = format!("{email}\n{folder_id}");
    if let Ok(failed) = ANCHOR_FAILED.lock() {
        if failed.as_ref().and_then(|map| map.get(&key)).is_some_and(|at| at.elapsed() < ANCHOR_RETRY) {
            return;
        }
    }
    let Some(claim) = AnchorClaim::take(&key) else {
        return;
    };
    let (email, folder_id) = (email.to_string(), folder_id.to_string());
    std::thread::spawn(move || {
        let claim = claim;
        match find() {
            Ok(link) => {
                let _ = store::save_delta_link(&email, &folder_id, &link);
                if let Ok(mut failed) = ANCHOR_FAILED.lock() {
                    if let Some(map) = failed.as_mut() {
                        map.remove(&claim.0);
                    }
                }
            }
            Err(err) => {
                google::log(&format!("mail sync point not saved for a folder of {email}: {err}"));
                if let Ok(mut failed) = ANCHOR_FAILED.lock() {
                    failed.get_or_insert_with(Default::default).insert(claim.0.clone(), std::time::Instant::now());
                }
            }
        }
    });
}

/// The folder tree is listed again this often, so folders made, renamed or
/// removed in Outlook or on a phone show up (SPEC: "A folder the server
/// removes disappears on the next sync"). A failed listing still counts, so
/// it does not come round with every two-minute sync.
const FOLDERS_EVERY: std::time::Duration = std::time::Duration::from_secs(10 * 60);
static FOLDERS_AT: Mutex<Option<std::collections::HashMap<String, std::time::Instant>>> = Mutex::new(None);
/// The unread and total the server last gave for a folder ("email\nfolder").
static SERVER_COUNTS: Mutex<Option<std::collections::HashMap<String, (i64, i64)>>> = Mutex::new(None);
fn listing_is_due(last: Option<std::time::Instant>, now: std::time::Instant) -> bool {
    match last {
        None => true,
        Some(then) => now.saturating_duration_since(then) >= FOLDERS_EVERY,
    }
}

fn remember_counts(email: &str, folder_id: &str, counts: (i64, i64)) {
    if let Ok(mut known) = SERVER_COUNTS.lock() {
        known.get_or_insert_with(Default::default).insert(format!("{email}\n{folder_id}"), counts);
    }
}

fn remembered_counts(email: &str, folder_id: &str) -> Option<(i64, i64)> {
    SERVER_COUNTS.lock().ok()?.as_ref()?.get(&format!("{email}\n{folder_id}")).copied()
}

/// A listing is only trusted to replace the cached tree when it has the
/// Inbox: replacing drops the cached mail of folders it does not name.
fn usable_listing(folders: &[LiveFolder]) -> bool {
    folders.iter().any(|folder| folder.key == "inbox")
}

/// List an account's folders (Gmail: labels) again when that is due. Cached
/// messages of folders that are still there are not touched.
fn refresh_folders_if_due(email: &str) {
    if email.is_empty() {
        return;
    }
    let now = std::time::Instant::now();
    let due = FOLDERS_AT
        .lock()
        .map(|clock| listing_is_due(clock.as_ref().and_then(|map| map.get(email).copied()), now))
        .unwrap_or(true);
    if !due {
        return;
    }
    if let Ok(mut clock) = FOLDERS_AT.lock() {
        clock.get_or_insert_with(Default::default).insert(email.to_string(), now);
    }
    let listed = if auth::is_google(email) {
        let known = store::load_folders(email).unwrap_or_default().into_iter().map(|f| (f.id, (f.unread, f.total))).collect();
        google::fetch_folders(email, &known)
    } else {
        graph::fetch_folders(email)
    };
    let folders = match listed {
        Ok(folders) if usable_listing(&folders) => folders,
        Ok(_) => return,
        Err(err) => {
            google::log(&format!("folders of {email} not listed again: {err}"));
            return;
        }
    };
    if store::replace_folders(email, &folders).is_ok() {
        for folder in &folders {
            remember_counts(email, &folder.id, (folder.unread, folder.total));
        }
    }
}

/// Storing a catch-up recounts the folder from its cached rows, and the cache
/// holds only the sync window: a mailbox with old unread mail showed too few.
/// Put the server's counts back. They are asked for again when the catch-up
/// changed something (a read, a move, new mail: the delta reports them all);
/// after a quiet one the last ones heard still hold.
fn keep_server_counts(email: &str, folder_id: &str, changed: bool) {
    if email.is_empty() || auth::is_google(email) {
        return;
    }
    let known = remembered_counts(email, folder_id);
    let counts = match known {
        Some(counts) if !changed => counts,
        _ => match graph::fetch_folder_counts(email, folder_id) {
            Ok(counts) => counts,
            Err(_) => match known {
                Some(counts) => counts,
                None => return,
            },
        },
    };
    remember_counts(email, folder_id, counts);
    let _ = store::set_folder_counts(email, folder_id, counts.0, counts.1);
}

/// A cached folder stays on disk. Pull its delta link when one is stored.
/// Otherwise merge about one day before the newest cached message, then ask
/// for a delta link. An empty folder still uses the full sync window once.
/// The returned delta is what the list should merge. A full replace is flagged
/// so the list paints the newest page instead of the whole folder.
fn catch_up_folder(email: &str, folder_id: &str, full_since: &str) -> Result<FolderCatchUp, String> {
    let caught = if auth::is_google(email) {
        provider::catch_up(email, folder_id, full_since, &GmailSource, &LiveCache)?
    } else {
        provider::catch_up(email, folder_id, full_since, &GraphSource, &LiveCache)?
    };
    if !auth::is_google(email) {
        if !caught.replaced {
            cache_current_threads(email, &caught.changed);
        }
        let changed = caught.replaced || !caught.removed.is_empty() || !caught.changed.is_empty();
        keep_server_counts(email, folder_id, changed);
    }
    Ok(caught)
}

/// A conversation's messages go into the cache, each in its own folder, so a
/// current thread is whole for search and for the reading pane, wherever
/// its messages are filed. A folder Mailroom doesn't list is left out.
fn cache_conversation(email: &str, hits: &[graph::MailSearchHit]) {
    let key = email.trim().to_lowercase();
    let Ok(folders) = store::load_folders(&key) else { return };
    let known: std::collections::HashSet<&str> = folders.iter().map(|f| f.id.as_str()).collect();
    let mut by_folder: std::collections::BTreeMap<&str, Vec<LiveMessage>> = Default::default();
    for hit in hits {
        let folder = hit.parent_folder_id.as_str();
        if known.contains(folder) {
            by_folder.entry(folder).or_default().push(hit.message.clone());
        }
    }
    for (folder, rows) in by_folder {
        let _ = store::upsert_folder_messages(&key, folder, &rows);
    }
}

/// Conversations cached whole lately, so a busy thread is asked for once in
/// a while, not on every poll.
static THREADS_CACHED: Mutex<Option<std::collections::HashMap<String, std::time::Instant>>> = Mutex::new(None);
const THREAD_RECACHE: std::time::Duration = std::time::Duration::from_secs(10 * 60);
/// Conversations one sync may fill; the rest wait for the next poll.
const THREADS_PER_SYNC: usize = 10;

/// Which of these conversations are due a fill now; marks them taken.
fn threads_due(email: &str, threads: &[String], now: std::time::Instant) -> Vec<String> {
    let mut clock = THREADS_CACHED.lock().unwrap_or_else(|e| e.into_inner());
    let map = clock.get_or_insert_with(Default::default);
    map.retain(|_, at| now.saturating_duration_since(*at) < THREAD_RECACHE);
    let mut due = Vec::new();
    for thread in threads {
        if due.len() >= THREADS_PER_SYNC {
            break;
        }
        let mark = format!("{email}\n{thread}");
        if thread.trim().is_empty() || map.contains_key(&mark) || due.contains(thread) {
            continue;
        }
        map.insert(mark, now);
        due.push(thread.clone());
    }
    due
}

/// New or changed mail makes its conversation current: cache the rest of it,
/// on its own thread, newest first.
fn cache_current_threads(email: &str, changed: &[LiveMessage]) {
    let mut rows: Vec<&LiveMessage> = changed.iter().collect();
    rows.sort_by(|a, b| b.received.cmp(&a.received));
    let threads: Vec<String> = rows.iter().map(|m| m.thread.clone()).collect();
    let due = threads_due(&email.trim().to_lowercase(), &threads, std::time::Instant::now());
    if due.is_empty() {
        return;
    }
    let email = email.to_string();
    std::thread::spawn(move || {
        for thread in due {
            if let Ok(page) = graph::conversation_mail(&email, &thread) {
                cache_conversation(&email, &page.messages);
            }
        }
    });
}

/// A delta that removes more than this many messages at once is checked
/// against the folder's listing before anything leaves the cache.
const DELTA_REMOVE_CHECK: usize = 25;

/// 2026-11-27: the Inbox cache lost every message in its sync window (814
/// rows, August to November) while all of them were still on the server; a
/// delta round that reported the whole window as removed is the likely
/// cause. A big removal now drops only what the folder listing no longer
/// has; if the listing can't be had, nothing is dropped this round.
fn checked_removals(email: &str, folder_id: &str, since: &str, removed: Vec<String>) -> Vec<String> {
    if removed.len() <= DELTA_REMOVE_CHECK {
        return removed;
    }
    let asked = removed.len();
    let kept = match graph::window_ids(email, folder_id, since) {
        Ok(server) => filter_removals(removed, &server),
        Err(err) => {
            google::log(&format!("delta for a folder of {email} removed {asked} messages; listing failed ({err}), none dropped"));
            return Vec::new();
        }
    };
    google::log(&format!("delta for a folder of {email} removed {asked} messages; {} confirmed gone", kept.len()));
    kept
}

/// Removals the server listing still has are not removals.
fn filter_removals(removed: Vec<String>, server: &[String]) -> Vec<String> {
    let still: std::collections::HashSet<&str> = server.iter().map(String::as_str).collect();
    removed.into_iter().filter(|id| !still.contains(id.as_str())).collect()
}

struct LiveCache;

impl MailCache for LiveCache {
    fn load_link(&self, email: &str, folder: &str) -> Result<Option<String>, String> {
        store::load_delta_link(email, folder)
    }
    fn clear_link(&self, email: &str, folder: &str) -> Result<(), String> {
        store::clear_delta_link(email, folder)
    }
    fn save_link(&self, email: &str, folder: &str, link: &str) -> Result<(), String> {
        store::save_delta_link(email, folder, link)
    }
    fn state(&self, email: &str, folder: &str) -> Result<store::FolderSyncState, String> {
        store::folder_sync_state(email, folder)
    }
    fn patch(&self, email: &str, folder: &str, patches: &[graph::MessagePatch]) -> Result<Vec<LiveMessage>, String> {
        store::patch_messages(email, folder, patches)
    }
    fn apply(&self, email: &str, folder: &str, removed: &[String], changed: &[LiveMessage], link: &str) -> Result<(), String> {
        store::apply_delta(email, folder, removed, changed, link)
    }
    fn upsert(&self, email: &str, folder: &str, items: &[LiveMessage]) -> Result<(), String> {
        store::upsert_folder_messages(email, folder, items)
    }
    fn replace(&self, email: &str, folder: &str, items: &[LiveMessage]) -> Result<(), String> {
        store::replace_folder_messages(email, folder, items)
    }
    fn recount(&self, email: &str, folder: &str) -> Result<(), String> {
        store::refresh_folder_counts(email, folder)
    }
}

struct GraphSource;

impl MailSource for GraphSource {
    fn trusted(&self, link: &str) -> bool {
        graph::trusted_delta_link(link)
    }
    fn pull(&self, email: &str, _folder: &str, link: &str) -> Result<graph::MailDelta, String> {
        let token = auth::access_token_for(email)?;
        graph::pull_mail_delta(&token, link)
    }
    fn expired(&self, err: &str) -> bool {
        graph::delta_gone(err)
    }
    fn confirm_removals(&self, email: &str, folder: &str, since: &str, removed: Vec<String>) -> Vec<String> {
        checked_removals(email, folder, since, removed)
    }
    fn fetch_since(&self, email: &str, folder: &str, since: &str) -> Result<Vec<LiveMessage>, String> {
        graph::fetch_folder(email, folder, since)
    }
    fn fetch_empty(&self, email: &str, folder: &str, since: &str) -> Result<Vec<LiveMessage>, String> {
        graph::fetch_folder(email, folder, since)
    }
    fn fill_empty(&self, email: &str, folder: &str, since: &str) -> Result<graph::DeltaFill, String> {
        graph::fill_from_delta(email, folder, since)
    }
    fn extra_removed(&self, email: &str, folder: &str, since: &str) -> Vec<String> {
        // A reply is saved into this cache from the conversation, then sent.
        // Graph's delta often never mentions it: created and deleted between
        // polls. The Drafts row stayed, and each computer kept its own.
        reconcile_if_due(email, folder, since, reconcile_graph)
    }
    fn anchor(&self, email: &str, folder: &str, since: &str) {
        let Ok(token) = auth::access_token_for(email) else { return };
        anchor_graph(email, folder, since, &token);
    }
    fn recount_replace(&self) -> bool {
        false
    }
}

struct GmailSource;

impl MailSource for GmailSource {
    fn trusted(&self, link: &str) -> bool {
        google::trusted_history_link(link)
    }
    fn pull(&self, email: &str, folder: &str, link: &str) -> Result<graph::MailDelta, String> {
        google::pull(email, folder, link)
    }
    fn expired(&self, err: &str) -> bool {
        google::history_gone(err)
    }
    fn confirm_removals(&self, _email: &str, _folder: &str, _since: &str, removed: Vec<String>) -> Vec<String> {
        removed
    }
    fn fetch_since(&self, email: &str, folder: &str, since: &str) -> Result<Vec<LiveMessage>, String> {
        google::fetch_folder(email, folder, since)
    }
    fn fetch_empty(&self, email: &str, folder: &str, since: &str) -> Result<Vec<LiveMessage>, String> {
        google::fetch_folder_first(email, folder, since)
    }
    fn extra_removed(&self, email: &str, folder: &str, since: &str) -> Vec<String> {
        reconcile_if_due(email, folder, since, reconcile_gmail)
    }
    fn anchor(&self, email: &str, folder: &str, since: &str) {
        anchor_folder(email, folder, since);
    }
    fn recount_replace(&self) -> bool {
        true
    }
}

/// Drop cached messages the server no longer has in this folder, within the
/// sync window. `None` means the listing was missing or incomplete, and
/// nothing is dropped. Returns the ids it removed.
fn reconcile_listed(email: &str, folder_id: &str, since: &str, server: Option<std::collections::BTreeSet<String>>) -> Vec<String> {
    let Some(server) = server else { return Vec::new() };
    let Ok(cached) = store::load_folder_headers(email, folder_id) else {
        return Vec::new();
    };
    let gone = google::missing_from(&cached, &server, since);
    if !gone.is_empty() {
        let _ = store::apply_delta(email, folder_id, &gone, &[], "");
    }
    gone
}

/// Drop cached Gmail messages that have left a folder, within the sync
/// window: one cheap listing that catches what history may not say.
fn reconcile_gmail(email: &str, folder_id: &str, since: &str) -> Vec<String> {
    let server = match google::ids_in_window(email, folder_id, since) {
        Ok(Some(server)) => Some(server),
        _ => None,
    };
    reconcile_listed(email, folder_id, since, server)
}

/// Drop cached Microsoft messages that have left a folder. A sent reply's
/// draft is the usual one: the cache learned it, and the delta never said
/// it had gone.
fn reconcile_graph(email: &str, folder_id: &str, since: &str) -> Vec<String> {
    let server = match graph::ids_in_window(email, folder_id, since) {
        Ok(Some(ids)) => Some(ids.into_iter().collect()),
        _ => None,
    };
    reconcile_listed(email, folder_id, since, server)
}

/// A quiet poll is the delta or history request. Listing the window and
/// diffing every cached header runs about once an hour per folder, including
/// the first poll after a start. A failed listing still counts, so it does
/// not retry every two minutes.
const RECONCILE_EVERY: std::time::Duration = std::time::Duration::from_secs(60 * 60);
static RECONCILE_AT: Mutex<Option<std::collections::HashMap<String, std::time::Instant>>> = Mutex::new(None);

fn reconcile_is_due(last: Option<std::time::Instant>, now: std::time::Instant) -> bool {
    match last {
        None => true,
        Some(then) => now.saturating_duration_since(then) >= RECONCILE_EVERY,
    }
}

fn reconcile_if_due(email: &str, folder_id: &str, since: &str, run: fn(&str, &str, &str) -> Vec<String>) -> Vec<String> {
    let key = format!("{}\n{}", email.trim().to_lowercase(), folder_id.trim());
    let now = std::time::Instant::now();
    let due = RECONCILE_AT
        .lock()
        .map(|clock| reconcile_is_due(clock.as_ref().and_then(|map| map.get(&key).copied()), now))
        .unwrap_or(true);
    if !due {
        return Vec::new();
    }
    if let Ok(mut clock) = RECONCILE_AT.lock() {
        clock.get_or_insert_with(Default::default).insert(key, now);
    }
    run(email, folder_id, since)
}

fn newest_page(messages: &mut Vec<LiveMessage>) -> bool {
    messages.sort_by(|a, b| b.received.cmp(&a.received).then_with(|| b.id.cmp(&a.id)));
    let more = messages.len() > LIST_PAGE as usize;
    messages.truncate(LIST_PAGE as usize);
    more
}

fn page_delta(email: &str, folder_id: &str) -> Result<FolderDelta, String> {
    let page = store::load_folder_page(email, folder_id, false, LIST_PAGE, "", "")?;
    Ok(FolderDelta { messages: page.messages, removed: Vec::new(), merged: false, more: page.more })
}

fn list_delta(email: &str, folder_id: &str, mut catchup: FolderCatchUp) -> Result<FolderDelta, String> {
    if catchup.replaced {
        if let Ok(delta) = page_delta(email, folder_id) {
            return Ok(delta);
        }
        omit_message_bodies(&mut catchup.changed);
        let more = newest_page(&mut catchup.changed);
        return Ok(FolderDelta { messages: catchup.changed, removed: Vec::new(), merged: false, more });
    }
    omit_message_bodies(&mut catchup.changed);
    Ok(FolderDelta {
        messages: catchup.changed,
        removed: catchup.removed,
        merged: true,
        more: false,
    })
}

#[tauri::command]
async fn sync_inbox(email: Option<String>, since: Option<String>) -> Result<InboxResult, String> {
    in_background(move || {
        let requested = email.unwrap_or_default();
        let since = since.unwrap_or_default();
        let key = requested.trim().to_lowercase();
        let shown = if requested.trim().is_empty() { key.clone() } else { requested.trim().to_string() };
        if let Some(inbox_id) = store::cached_inbox_id(&key)? {
            // New mail first. The folder tree is listed afterwards, so a due
            // refresh does not stand in front of the delta (#294).
            let catchup = catch_up_folder(&key, &inbox_id, since.trim())?;
            refresh_folders_if_due(&key);
            let folders = store::load_folders(&key)?;
            let delta = list_delta(&key, &inbox_id, catchup)?;
            return Ok(InboxResult {
                name: String::new(),
                email: shown,
                messages: delta.messages,
                folders,
                from_cache: false,
                removed: delta.removed,
                merged: delta.merged,
                more: delta.more,
            });
        }
        let (name, email, folders, mut messages) = if auth::is_google(requested.trim()) {
            google::fetch_mailbox(requested.trim(), since.trim())?
        } else {
            graph::fetch_mailbox(requested.trim(), since.trim())?
        };
        let email = reported_email(&email, &requested, &signed_in_emails());
        if let Some(inbox) = folders.iter().find(|folder| folder.key == "inbox") {
            let inbox_id = inbox.id.clone();
            for key in cache_keys(&email, requested.trim()) {
                store::replace_folders(&key, &folders)?;
                store::replace_folder_messages(&key, &inbox_id, &messages)?;
                anchor_folder(&key, &inbox_id, since.trim());
            }
            if let Ok(page) = store::load_folder_page(email.trim(), &inbox_id, false, LIST_PAGE, "", "") {
                return Ok(InboxResult {
                    name,
                    email,
                    messages: page.messages,
                    folders,
                    from_cache: false,
                    removed: Vec::new(),
                    merged: false,
                    more: page.more,
                });
            }
        } else {
            for key in cache_keys(&email, requested.trim()) {
                store::replace_folders(&key, &folders)?;
            }
        }
        omit_message_bodies(&mut messages);
        let more = newest_page(&mut messages);
        Ok(InboxResult {
            name,
            email,
            messages,
            folders,
            from_cache: false,
            removed: Vec::new(),
            merged: false,
            more,
        })
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BackfillResult {
    /// Messages saved by this call.
    added: usize,
    /// Messages now cached in the folder.
    have: usize,
    /// Messages in the folder within the sync window (up to the cap).
    total: usize,
    /// Messages still to fetch; 0 when the folder is complete.
    remaining: usize,
}

/// Fill in the next batch of a folder whose cache is missing mail in its sync
/// window: a Gmail folder first shown with only its newest messages, or a
/// Microsoft folder whose cache lost rows (2026-11-27: an Inbox cache held
/// nothing from August to late November, and a delta only carries changes
/// from now on, so the hole never closed). It only adds; it keeps no state,
/// so after a restart it carries on where it stopped.
#[tauri::command]
async fn backfill_mail(email: String, folder_id: String, since: Option<String>) -> Result<BackfillResult, String> {
    in_background(move || {
        let key = email.trim().to_lowercase();
        let folder = folder_id.trim().to_string();
        let since = since.unwrap_or_default();
        let cached = store::load_folder_headers(&key, &folder)?;
        let done = BackfillResult { added: 0, have: cached.len(), total: cached.len(), remaining: 0 };
        if key.is_empty() || folder.is_empty() {
            return Ok(done);
        }
        if !auth::is_google(&key) {
            return backfill_graph(&key, &folder, since.trim(), &cached);
        }
        let have: std::collections::BTreeSet<String> = cached.iter().map(|m| m.id.clone()).collect();
        let (messages, remaining, total) = google::backfill(&key, &folder, since.trim(), &have)?;
        if !messages.is_empty() {
            store::upsert_folder_messages(&key, &folder, &messages)?;
            store::refresh_folder_counts(&key, &folder)?;
        }
        let have = store::load_folder_headers(&key, &folder)?.len();
        google::log(&format!("gmail backfill {folder}: +{} ({have} of {total}, {remaining} to go)", messages.len()));
        Ok(BackfillResult { added: messages.len(), have, total, remaining })
    })
    .await
}

/// Rows a Microsoft backfill fetches in one call. The page calls again
/// while some remain.
const GRAPH_BACKFILL_BATCH: usize = 40;

fn backfill_graph(key: &str, folder: &str, since: &str, cached: &[graph::LiveMessage]) -> Result<BackfillResult, String> {
    let _ = cached;
    let have_ids = store::folder_message_ids(key, folder)?;
    let server = graph::window_ids_once(key, folder, since)?;
    let missing: Vec<String> = server.iter().filter(|id| !have_ids.contains(id.as_str())).cloned().collect();
    if missing.is_empty() {
        graph::forget_window_ids(key, folder, since);
        let have = store::folder_message_count(key, folder)?;
        return Ok(BackfillResult { added: 0, have, total: server.len(), remaining: 0 });
    }
    let batch: Vec<String> = missing.iter().take(GRAPH_BACKFILL_BATCH).cloned().collect();
    // A round that fails, or adds nothing, was working from a listing that
    // names mail no longer there. The next round lists afresh.
    let found = graph::messages_by_id(key, &batch).inspect_err(|_| graph::forget_window_ids(key, folder, since))?;
    let rows: Vec<graph::LiveMessage> = found
        .hits
        .into_iter()
        .filter(|hit| hit.parent_folder_id.is_empty() || hit.parent_folder_id == folder)
        .map(|hit| hit.message)
        .collect();
    if !rows.is_empty() {
        store::upsert_folder_messages(key, folder, &rows)?;
    }
    let have = store::folder_message_count(key, folder)?;
    let remaining = graph::backfill_remaining(missing.len(), batch.len(), found.refused);
    if graph::backfill_lists_again(rows.len(), remaining) {
        graph::forget_window_ids(key, folder, since);
    }
    google::log(&format!("graph backfill for a folder of {key}: +{} ({have} cached, {} in window, {remaining} to go)", rows.len(), server.len()));
    Ok(BackfillResult { added: rows.len(), have, total: server.len(), remaining })
}

#[cfg(test)]
fn text_from_body(value: &serde_json::Value, keys: &[&str]) -> String {
    for key in keys {
        let Some(text) = value.get(*key).and_then(|item| item.as_str()) else {
            continue;
        };
        let text = text.trim();
        if !text.is_empty() {
            return text.to_string();
        }
    }
    String::new()
}

#[cfg(test)]
fn folder_id_from_body(value: &serde_json::Value) -> String {
    text_from_body(value, &["folderId", "folder_id"])
}

#[cfg(test)]
fn message_id_from_body(value: &serde_json::Value) -> String {
    text_from_body(value, &["messageId", "message_id"])
}

#[cfg(test)]
fn file_id_from_body(value: &serde_json::Value) -> String {
    text_from_body(value, &["fileId", "file_id"])
}

#[tauri::command]
async fn cached_folder(
    email: Option<String>,
    box_key: Option<String>,
    include_body: Option<bool>,
    limit: Option<i64>,
    before: Option<String>,
    before_id: Option<String>,
) -> Result<store::MessagePage, String> {
    in_background(move || {
        let email = email.unwrap_or_default();
        let box_key = box_key.unwrap_or_default();
        if email.trim().is_empty() || box_key.trim().is_empty() {
            return Ok(store::MessagePage { messages: Vec::new(), more: false });
        }
        // No limit is the whole folder. Drafts still read every header. Search uses search_cached.
        store::load_box_page(
            email.trim(),
            box_key.trim(),
            include_body.unwrap_or(false),
            limit.unwrap_or(0),
            before.as_deref().unwrap_or("").trim(),
            before_id.as_deref().unwrap_or("").trim(),
        )
    })
    .await
}

#[tauri::command]
async fn cached_body(email: Option<String>, message_id: Option<String>) -> Result<String, String> {
    in_background(move || body_for(&email.unwrap_or_default(), &message_id.unwrap_or_default())).await
}

fn body_for(email: &str, message_id: &str) -> Result<String, String> {
    let cached = store::load_message_body(&email, &message_id)?;
    if !cached.trim().is_empty() {
        return Ok(cached);
    }
    // A folder fill and a header-only delta store mail without a body.
    // Fill it when the letter opens. An empty body is saved so the next
    // open does not ask again. A network failure leaves the row empty so
    // the page retries.
    if email.trim().is_empty() || message_id.trim().is_empty() {
        return Ok(cached);
    }
    let fetched = if auth::is_google(email.trim()) {
        google::message_html(email.trim(), message_id.trim())
    } else {
        let token = auth::access_token_for(email.trim())?;
        graph::fetch_message_body(&token, message_id.trim())
    };
    match fetched {
        Ok(html) => {
            let stored = if html.trim().is_empty() { "<p></p>".to_string() } else { html };
            let _ = store::save_message_body(email.trim(), message_id.trim(), &stored);
            Ok(stored)
        }
        Err(err) => {
            if !cached.is_empty() {
                Ok(cached)
            } else {
                Err(err)
            }
        }
    }
}

fn omit_message_bodies(messages: &mut [LiveMessage]) {
    for message in messages {
        message.body_html.clear();
    }
}

#[tauri::command]
async fn sync_folder(folder_id: Option<String>, email: Option<String>, since: Option<String>) -> Result<FolderDelta, String> {
    in_background(move || {
        let status = auth::account_status();
        if !status.signed_in {
            return Err("Accounts are not signed in.".into());
        }
        let folder_id = folder_id.unwrap_or_default();
        let email = email.unwrap_or_default();
        let since = since.unwrap_or_default();
        if folder_id.is_empty() {
            return Err("Choose a folder.".into());
        }
        let key = if email.trim().is_empty() {
            status.email.trim().to_lowercase()
        } else {
            email.trim().to_lowercase()
        };
        if key.is_empty() {
            return Err("Accounts are not signed in.".into());
        }
        let folder_id = folder_id.trim();
        let state = store::folder_sync_state(&key, folder_id)?;
        if state.messages > 0 || state.delta_link.is_some() {
            let catchup = catch_up_folder(&key, folder_id, since.trim())?;
            return list_delta(&key, folder_id, catchup);
        }
        let mut messages = if auth::is_google(&key) {
            google::fetch_folder_first(&key, &folder_id, since.trim())?
        } else {
            graph::fetch_folder(email.trim(), folder_id, since.trim())?
        };
        store::replace_folder_messages(&key, folder_id, &messages)?;
        anchor_folder(&key, folder_id, since.trim());
        match store::load_folder_page(&key, folder_id, false, LIST_PAGE, "", "") {
            Ok(page) => Ok(FolderDelta { messages: page.messages, removed: Vec::new(), merged: false, more: page.more }),
            Err(_) => {
                omit_message_bodies(&mut messages);
                let more = newest_page(&mut messages);
                Ok(FolderDelta { messages, removed: Vec::new(), merged: false, more })
            }
        }
    })
    .await
}

#[tauri::command]
async fn unsubscribe_options(email: String, message_id: String) -> Result<unsubscribe::Options, String> {
    in_background(move || unsubscribe::options(email.trim(), &message_id)).await
}

#[tauri::command]
async fn unsubscribe(email: String, message_id: String) -> Result<unsubscribe::Outcome, String> {
    in_background(move || unsubscribe::unsubscribe(email.trim(), &message_id)).await
}

#[tauri::command]
async fn check_spelling(text: String, ignore: Option<Vec<String>>) -> Result<Vec<spell::Misspelt>, String> {
    if text.len() > 400_000 {
        return Ok(Vec::new());
    }
    in_background(move || Ok(spell::check(&text, &ignore.unwrap_or_default()))).await
}

#[tauri::command]
fn spelling() -> spell::Spelling {
    spell::status()
}

/// How large everything is drawn, in percent. One figure for every window.
static ZOOM: AtomicU32 = AtomicU32::new(100);

fn zoom_factor(percent: u32) -> f64 {
    f64::from(percent.clamp(80, 200)) / 100.0
}

/// Draw a newly built window at the size the others are.
fn apply_zoom(window: &tauri::WebviewWindow) {
    let _ = window.set_zoom(zoom_factor(ZOOM.load(Ordering::Relaxed)));
}

/// The page keeps the choice and sends it as Mailroom starts.
#[tauri::command(async)]
fn set_zoom(app: tauri::AppHandle, percent: u32) {
    ZOOM.store(percent, Ordering::Relaxed);
    app.webview_windows().values().for_each(apply_zoom);
}

#[tauri::command]
fn set_spelling(app: tauri::AppHandle, enabled: bool, languages: Vec<String>) -> spell::Spelling {
    spell::set(&app, enabled, languages)
}

#[tauri::command]
async fn conversation_mail(email: Option<String>, conversation_id: Option<String>) -> Result<MailSearchPage, String> {
    in_background(move || {
        let email = email.unwrap_or_default();
        if email.trim().is_empty() {
            return Err("Accounts are not signed in.".into());
        }
        if auth::is_google(email.trim()) {
            return google::conversation_mail(email.trim(), &conversation_id.unwrap_or_default());
        }
        let page = graph::conversation_mail(email.trim(), &conversation_id.unwrap_or_default())?;
        cache_conversation(email.trim(), &page.messages);
        Ok(page)
    })
    .await
}

/// The message a mailroom: link names, with the folder it is in: from the
/// cache, or else from the server by id. Only reads; nothing is stored or
/// changed. `None` when it isn't there (deleted, moved out of reach, or
/// another account's).
#[tauri::command]
async fn link_message(email: Option<String>, message_id: Option<String>) -> Result<Option<graph::MailSearchHit>, String> {
    in_background(move || {
        let email = email.unwrap_or_default().trim().to_string();
        let id = message_id.unwrap_or_default();
        if email.is_empty() {
            return Err("Accounts are not signed in.".into());
        }
        if !graph::linkable_id(&id) {
            return Ok(None);
        }
        if let Ok(Some((message, parent_folder_id))) = store::find_message(&email, &id) {
            return Ok(Some(graph::MailSearchHit { message, parent_folder_id }));
        }
        if auth::is_google(&email) {
            google::message_by_id(&email, &id)
        } else {
            graph::message_by_id(&email, &id)
        }
    })
    .await
}

#[tauri::command]
async fn search_mail(
    email: Option<String>,
    query: Option<String>,
    folder_id: Option<String>,
    from: Option<String>,
    to: Option<String>,
    files: Option<String>,
    next_link: Option<String>,
) -> Result<MailSearchPage, String> {
    in_background(move || {
        let status = auth::account_status();
        if !status.signed_in {
            return Err("Accounts are not signed in.".into());
        }
        let email = email.unwrap_or_default();
        let query = query.unwrap_or_default();
        let folder_id = folder_id.unwrap_or_default();
        let from = from.unwrap_or_default();
        let to = to.unwrap_or_default();
        let files = files.unwrap_or_default();
        let next_link = next_link.unwrap_or_default();
        let mailbox = if email.trim().is_empty() {
            status.email.trim()
        } else {
            email.trim()
        };
        if auth::is_google(mailbox) {
            return google::search_mail(mailbox, &folder_id, &query, &from, &to, &files, &next_link);
        }
        graph::search_mail(mailbox, &folder_id, &query, &from, &to, &files, &next_link)
    })
    .await
}

/// One page of cached headers. The page searches each account and merges.
/// Sizes for sorting a folder by size (#121), stored with the cached rows.
/// Microsoft: the newest messages' sizes in pages of 100. Gmail: the cached
/// messages that have none yet, one small request each.
#[tauri::command]
async fn fetch_sizes(email: String, folder_id: String) -> Result<Vec<(String, i64)>, String> {
    in_background(move || {
        let key = email.trim().to_lowercase();
        let folder_id = folder_id.trim().to_string();
        if key.is_empty() || folder_id.is_empty() {
            return Err("Choose a folder.".into());
        }
        let sizes = if auth::is_google(&key) {
            let missing = store::ids_without_size(&key, &folder_id, 300)?;
            if missing.is_empty() {
                return Ok(Vec::new());
            }
            google::message_sizes(&key, &missing)?
        } else {
            graph::folder_sizes(&key, &folder_id, 1000)?
        };
        store::set_sizes(&key, &folder_id, &sizes)?;
        Ok(sizes)
    })
    .await
}

#[tauri::command]
async fn search_cached(
    email: Option<String>,
    box_key: Option<String>,
    words: Option<Vec<String>>,
    phrases: Option<Vec<String>>,
    account_name: Option<String>,
    from_day: Option<String>,
    to_day: Option<String>,
    zone_offset: Option<i64>,
    files: Option<String>,
    unread_only: Option<bool>,
    read_only: Option<bool>,
    flagged_only: Option<bool>,
    invite_only: Option<bool>,
    limit: Option<i64>,
    before: Option<String>,
    before_id: Option<String>,
) -> Result<store::CachedSearchPage, String> {
    in_background(move || {
        store::search_cached(
            &email.unwrap_or_default(),
            &box_key.unwrap_or_default(),
            &words.unwrap_or_default(),
            &phrases.unwrap_or_default(),
            &account_name.unwrap_or_default(),
            &from_day.unwrap_or_default(),
            &to_day.unwrap_or_default(),
            zone_offset.unwrap_or(0),
            &files.unwrap_or_default(),
            unread_only.unwrap_or(false),
            read_only.unwrap_or(false),
            flagged_only.unwrap_or(false),
            invite_only.unwrap_or(false),
            limit.unwrap_or(100),
            &before.unwrap_or_default(),
            &before_id.unwrap_or_default(),
        )
    })
    .await
}

#[tauri::command]
async fn message_files(message_id: Option<String>, email: Option<String>) -> Result<Vec<LiveFile>, String> {
    in_background(move || files_for(&email.unwrap_or_default(), &message_id.unwrap_or_default())).await
}

fn files_for(email: &str, message_id: &str) -> Result<Vec<LiveFile>, String> {
    let status = auth::account_status();
    if !status.signed_in {
        return Err("Accounts are not signed in.".into());
    }
    if message_id.is_empty() {
        return Err("Choose a message.".into());
    }
    let mailbox = if email.trim().is_empty() {
        status.email.trim().to_string()
    } else {
        email.trim().to_string()
    };
    let files = if auth::is_google(mailbox.trim()) {
        google::list_attachments(mailbox.trim(), &message_id)?
    } else {
        graph::list_attachments(mailbox.trim(), &message_id)?
    };
    if !mailbox.trim().is_empty() {
        let _ = store::save_message_files(&mailbox.trim().to_lowercase(), message_id, &files);
    }
    Ok(files)
}

/// What the reading pane asks for when a message opens, in one call (2.0,
/// #104): any of "body", "files", "verified" and "unsubscribe", worked out
/// side by side. The sender check and the unsubscribe offer share one fetch
/// of the headers (msgheaders.rs). Each part answers on its own: a value,
/// or {"error": "..."} when that part failed. Pictures (bytes, only when the
/// body has some) and the invite (only on an invite) keep their own calls.
#[tauri::command]
async fn open_message(email: String, message_id: String, from: Option<String>, want: Vec<String>) -> Result<serde_json::Value, String> {
    in_background(move || {
        let (email, id, from) = (email.trim().to_string(), message_id.trim().to_string(), from.unwrap_or_default());
        if id.is_empty() {
            return Err("Choose a message.".into());
        }
        let wants = |part: &str| want.iter().any(|w| w == part);
        let part = |result: Result<serde_json::Value, String>| match result {
            Ok(value) => value,
            Err(err) => serde_json::json!({ "error": err }),
        };
        let mut out = serde_json::Map::new();
        std::thread::scope(|scope| {
            let body = wants("body").then(|| scope.spawn(|| body_for(&email, &id).map(serde_json::Value::from)));
            let files = wants("files").then(|| scope.spawn(|| files_for(&email, &id).and_then(|f| serde_json::to_value(f).map_err(|e| e.to_string()))));
            let verified = wants("verified").then(|| scope.spawn(|| senderauth::verified(&email, &id, &from).map(serde_json::Value::from)));
            let unsub = wants("unsubscribe").then(|| scope.spawn(|| unsubscribe::options(&email, &id).and_then(|o| serde_json::to_value(o).map_err(|e| e.to_string()))));
            // The flag's note (#173): never in the sync, so read on opening.
            let note = (wants("flagnote") && !auth::is_google(&email)).then(|| scope.spawn(|| graph::flag_note(&email, &id).map(serde_json::Value::from)));
            for (name, handle) in [("body", body), ("files", files), ("verified", verified), ("unsubscribe", unsub), ("flagnote", note)] {
                if let Some(handle) = handle {
                    let value = handle.join().unwrap_or_else(|_| Err("That part could not be read.".into()));
                    out.insert(name.to_string(), part(value));
                }
            }
        });
        Ok(serde_json::Value::Object(out))
    })
    .await
}

#[tauri::command]
async fn open_attachment(
    message_id: Option<String>,
    file_id: Option<String>,
    name: Option<String>,
    email: Option<String>,
) -> Result<(), String> {
    in_background(move || {
        let status = auth::account_status();
        if !status.signed_in {
            return Err("Accounts are not signed in.".into());
        }
        let message_id = message_id.unwrap_or_default();
        let file_id = file_id.unwrap_or_default();
        let name = name.unwrap_or_default();
        let email = email.unwrap_or_default();
        if message_id.is_empty() || file_id.is_empty() {
            return Err("Choose a file.".into());
        }
        let mailbox = if email.trim().is_empty() {
            status.email.trim()
        } else {
            email.trim()
        };
        if auth::is_google(mailbox) {
            return google::open_attachment(mailbox, &message_id, &file_id, &name);
        }
        graph::open_attachment(mailbox, &message_id, &file_id, &name)
    })
    .await
}

#[tauri::command]
async fn open_link(url: String) -> Result<(), String> {
    in_background(move || graph::open_link(&url)).await
}

/// Print (2026-11-09): the page puts one message in #print-sheet, which
/// only print styles show, and the webview's own dialog prints it or
/// saves it as a PDF.
#[tauri::command]
async fn print_page(webview: tauri::Webview) -> Result<(), String> {
    webview.print().map_err(|err| format!("Could not print: {err}"))
}

#[derive(Deserialize)]
struct NamedFile {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
}

/// The folder picker belongs to the Mailroom window that asked for it. With
/// no parent, GTK's own chooser came up as an ordinary window that Hyprland
/// tiled beside Mailroom, squeezed (2026-11-11). A child of Mailroom's
/// window floats, centred over it, as Omarchy's own dialogs do.
#[cfg(target_os = "linux")]
fn show_folder_picker(parent: Option<&gtk::ApplicationWindow>) -> Result<Option<String>, String> {
    use gtk::prelude::*;
    if !gtk::is_initialized() {
        gtk::init().map_err(|_| "The folder picker could not be opened.".to_string())?;
    }
    let dialog = gtk::FileChooserNative::new(
        Some("Save attachments"),
        parent,
        gtk::FileChooserAction::SelectFolder,
        Some("Select"),
        Some("Cancel"),
    );
    dialog.set_modal(true);
    let response = dialog.run();
    let chosen = if response == gtk::ResponseType::Accept {
        dialog.filename().map(|path| path.to_string_lossy().into_owned())
    } else {
        None
    };
    dialog.destroy();
    Ok(chosen)
}

#[cfg(not(target_os = "linux"))]
fn show_folder_picker(_parent: Option<&()>) -> Result<Option<String>, String> {
    Err("The folder picker could not be opened.".into())
}

#[tauri::command]
async fn pick_download_folder(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    in_background(move || {
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        app.run_on_main_thread(move || {
            #[cfg(target_os = "linux")]
            let parent = window.gtk_window().ok();
            #[cfg(target_os = "linux")]
            let _ = tx.send(show_folder_picker(parent.as_ref()));
            #[cfg(not(target_os = "linux"))]
            let _ = (window, tx.send(show_folder_picker(None)));
        })
        .map_err(|_| "The folder picker could not be opened.".to_string())?;
        let chosen = rx
            .recv()
            .unwrap_or_else(|_| Err("The folder picker could not be opened.".into()))?;
        remember_picked_folder(&chosen);
        Ok(chosen)
    })
    .await
}

/// A picture from a message, if it really is one: only raster pictures,
/// known by their first bytes, and not huge.
fn picture_kind(bytes: &[u8]) -> Result<&'static str, String> {
    if bytes.len() > 36 * 1024 * 1024 {
        return Err("That picture is too large.".into());
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok("image/png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Ok("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Ok("image/gif")
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Ok("image/webp")
    } else if bytes.starts_with(b"BM") {
        Ok("image/bmp")
    } else {
        Err("That isn't a picture Mailroom can save.".into())
    }
}

fn raw_body(body: &tauri::ipc::InvokeBody) -> Result<Vec<u8>, String> {
    match body {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        tauri::ipc::InvokeBody::Json(_) => Err("That file could not be read.".into()),
    }
}

fn header_text(request: &tauri::ipc::Request<'_>, name: &str) -> Result<String, String> {
    let raw = request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    let mut out = Vec::new();
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""), 16) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).map_err(|_| "That picture could not be read.".to_string())
}

/// Save a picture from a message into the folder just picked
/// (pick_download_folder); never over an existing file.
#[tauri::command]
async fn save_picture(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let bytes = raw_body(request.body())?;
    let directory = header_text(&request, "directory")?;
    let name = header_text(&request, "name")?;
    in_background(move || {
        let directory = take_picked_folder(&directory)?;
        let kind = picture_kind(&bytes)?;
        let ext = match kind {
            "image/png" => "png",
            "image/jpeg" => "jpg",
            "image/gif" => "gif",
            "image/webp" => "webp",
            _ => "bmp",
        };
        let base = graph::safe_file_name(name.trim());
        let stem = base.rsplit_once('.').map(|(s, _)| s).unwrap_or(&base);
        let stem = if stem.trim().is_empty() { "picture" } else { stem };
        let path = graph::write_download(&directory, &format!("{stem}.{ext}"), &bytes)?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
}

/// Copy a picture from a message to the clipboard, through wl-copy.
#[tauri::command]
async fn copy_picture(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let bytes = raw_body(request.body())?;
    in_background(move || {
        use std::io::Write;
        let kind = picture_kind(&bytes)?;
        let mut child = std::process::Command::new("wl-copy")
            .args(["--type", kind])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|_| "The picture could not be copied (wl-copy is missing).".to_string())?;
        child
            .stdin
            .take()
            .ok_or_else(|| "The picture could not be copied.".to_string())?
            .write_all(&bytes)
            .map_err(|_| "The picture could not be copied.".to_string())?;
        // wl-copy stays behind to serve the clipboard; don't wait for it.
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    })
    .await
}

#[tauri::command]
async fn save_attachments(
    message_id: Option<String>,
    email: Option<String>,
    directory: Option<String>,
    files: Option<Vec<NamedFile>>,
) -> Result<usize, String> {
    in_background(move || {
        let status = auth::account_status();
        if !status.signed_in {
            return Err("Accounts are not signed in.".into());
        }
        let message_id = message_id.unwrap_or_default();
        let email = email.unwrap_or_default();
        let directory = directory.unwrap_or_default();
        let files: Vec<(String, String)> = files
            .unwrap_or_default()
            .into_iter()
            .map(|file| (file.id, file.name))
            .collect();
        if message_id.is_empty() {
            return Err("Choose a message.".into());
        }
        let directory = take_picked_folder(&directory)?;
        let mailbox = if email.trim().is_empty() {
            status.email.trim()
        } else {
            email.trim()
        };
        if auth::is_google(mailbox) {
            return google::save_attachments(mailbox, &message_id, &files, &directory.to_string_lossy());
        }
        graph::save_attachments(mailbox, &message_id, &files, &directory.to_string_lossy())
    })
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn send_mail(
    email: String,
    subject: String,
    body_html: String,
    to: String,
    cc: String,
    bcc: String,
    draft_id: Option<String>,
    reply_to: Option<String>,
    mode: Option<String>,
    keep_files: Option<Vec<String>>,
    files: Option<Vec<attach::StagedRef>>,
    send_at: Option<String>,
    importance: Option<String>,
    read_receipt: Option<bool>,
    from_address: Option<String>,
    names: Option<std::collections::HashMap<String, String>>,
) -> Result<(), String> {
    in_background(move || {
        let send = if auth::is_google(email.trim()) { google::send } else { compose::send };
        send(
            email.trim(),
            &graph::OutgoingMail {
                subject,
                body_html,
                to,
                cc,
                bcc,
                importance: importance.unwrap_or_default(),
                read_receipt: read_receipt.unwrap_or(false),
                from_address: from_address.unwrap_or_default(),
                names: lower_keys(names.unwrap_or_default()),
            },
            draft_id.as_deref().unwrap_or(""),
            reply_to.as_deref().unwrap_or(""),
            compose::Mode::parse(mode.as_deref().unwrap_or("")),
            keep_files.as_deref(),
            files.as_deref().unwrap_or(&[]),
            send_at.as_deref().unwrap_or(""),
        )
    })
    .await
}

#[tauri::command]
async fn save_event(
    email: String,
    event_id: Option<String>,
    calendar_id: Option<String>,
    fields: calendar::EventFields,
) -> Result<String, String> {
    in_background(move || {
        let save = if auth::is_google(email.trim()) { gcal::save_event } else { calendar::save_event };
        save(
            email.trim(),
            event_id.as_deref().unwrap_or(""),
            calendar_id.as_deref().unwrap_or(""),
            &fields,
        )
    })
    .await
}

#[tauri::command]
async fn remove_event(email: String, event_id: String, how: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return gcal::remove_event(email.trim(), &event_id, &how);
        }
        calendar::remove_event(email.trim(), &event_id, &how)
    })
    .await
}

#[tauri::command]
async fn event_series(email: String, master_id: String) -> Result<calendar::Series, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return gcal::series(email.trim(), &master_id);
        }
        calendar::series(email.trim(), &master_id)
    })
    .await
}

#[tauri::command]
async fn end_series_before(email: String, master_id: String, date: String) -> Result<bool, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return gcal::end_series_before(email.trim(), &master_id, &date);
        }
        calendar::end_series_before(email.trim(), &master_id, &date)
    })
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn update_contact(
    email: String,
    contact_id: String,
    name: String,
    address: String,
    phone: String,
    title: String,
    company: String,
) -> Result<LiveContact, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Contacts"));
        }
        graph::update_contact(email.trim(), &contact_id, &name, &address, &phone, &title, &company)
    })
    .await
}

#[tauri::command]
async fn delete_contact(email: String, contact_id: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Contacts"));
        }
        graph::delete_contact(email.trim(), &contact_id)
    })
    .await
}

/// What Mark all as read came to: how many were marked, how many are still
/// unread, and why it ended early if it did.
#[derive(serde::Serialize)]
struct FolderMarked {
    marked: usize,
    left: usize,
    stopped: bool,
    error: String,
}

/// The same for emptying a folder.
#[derive(serde::Serialize)]
struct FolderEmptied {
    deleted: usize,
    left: usize,
    stopped: bool,
    error: String,
}

#[tauri::command]
async fn mark_folder_read(email: String, folder_id: String, on_progress: tauri::ipc::Channel<folders::Progress>) -> Result<FolderMarked, String> {
    let job = folders::Job::begin(&email, &folder_id);
    in_background(move || {
        if auth::is_google(email.trim()) {
            let marked = google::mark_folder_read(email.trim(), &folder_id)?;
            let _ = store::folder_changed(&email, &folder_id, false);
            return Ok(FolderMarked { marked, left: 0, stopped: false, error: String::new() });
        }
        let out = folders::mark_folder_read(email.trim(), &folder_id, &job, &|done, total| {
            let _ = on_progress.send(folders::Progress { done, total });
        })?;
        // Some left: the cache keeps what it has, and the page reads the
        // folder again.
        if out.left == 0 {
            let _ = store::folder_changed(&email, &folder_id, false);
        }
        Ok(FolderMarked { marked: out.ids.len(), left: out.left, stopped: out.stopped, error: errors::friendly(&out.error) })
    })
    .await
}

#[tauri::command]
async fn empty_folder(email: String, folder_id: String, on_progress: tauri::ipc::Channel<folders::Progress>) -> Result<FolderEmptied, String> {
    let job = folders::Job::begin(&email, &folder_id);
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err("Gmail empties Trash and Spam by itself after 30 days.".into());
        }
        let out = folders::empty_folder(email.trim(), &folder_id, &job, &|done, total| {
            let _ = on_progress.send(folders::Progress { done, total });
        })?;
        // Only what the server deleted leaves the cache.
        if out.left == 0 {
            let _ = store::folder_changed(&email, &folder_id, true);
        } else {
            let _ = store::forget_messages(email.trim(), &out.ids);
        }
        Ok(FolderEmptied { deleted: out.ids.len(), left: out.left, stopped: out.stopped, error: errors::friendly(&out.error) })
    })
    .await
}

/// Stop Mark all as read or Empty on one folder. What is done stays done.
#[tauri::command]
async fn cancel_folder_job(email: String, folder_id: String) {
    folders::stop_job(&email, &folder_id);
}

#[tauri::command]
async fn mail_categories(email: String) -> Result<Vec<mailbox::Category>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        mailbox::categories(email.trim())
    })
    .await
}

/// A flag with a due date, done, or cleared, and optionally its note (#173).
/// Microsoft only: a Gmail star has no date or text, so the page keeps those.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn set_flag(
    email: String,
    message_ids: Vec<String>,
    status: String,
    start: Option<String>,
    due: Option<String>,
    zone: Option<String>,
    note: Option<String>,
) -> Result<(), String> {
    in_background(move || {
        let email = email.trim().to_string();
        if auth::is_google(&email) {
            return Err(not_for_google("Flag dates"));
        }
        let choice = graph::FlagChoice {
            status,
            start: start.unwrap_or_default(),
            due: due.unwrap_or_default(),
            zone: zone.unwrap_or_default(),
            note,
        };
        let applied = graph::set_flag(&email, &message_ids, &choice)?;
        let kind = if choice.status == "flagged" { "flag" } else { "unflag" };
        if !applied.done.is_empty() {
            let _ = store::record_mail_action(&email.to_lowercase(), kind, &applied.done);
        }
        match applied.failed {
            Some(err) => Err(err),
            None => Ok(()),
        }
    })
    .await
}

/// The notes on an account's flagged messages, for the Flagged view (#173).
#[tauri::command]
async fn flag_notes(email: String) -> Result<Vec<serde_json::Value>, String> {
    in_background(move || {
        let email = email.trim().to_string();
        if auth::is_google(&email) {
            return Ok(Vec::new());
        }
        Ok(graph::flagged_notes(&email)?.into_iter().map(|(id, note)| serde_json::json!({ "id": id, "note": note })).collect())
    })
    .await
}

/// New mail in every folder since `since` (#174), for the alert list only:
/// read, matched by the page, never stored.
#[tauri::command]
async fn recent_mail(email: String, since: String) -> Result<Vec<graph::MailSearchHit>, String> {
    in_background(move || {
        let email = email.trim().to_string();
        if auth::is_google(&email) {
            google::recent_mail(&email, &since)
        } else {
            graph::recent_mail(&email, &since)
        }
    })
    .await
}

/// Which mail @-mentions the owner, as ids. Gmail has no such mark.
#[tauri::command]
async fn mentioned_mail(email: String, since: String) -> Result<Vec<String>, String> {
    in_background(move || {
        let email = email.trim().to_string();
        if auth::is_google(&email) {
            return Ok(Vec::new());
        }
        graph::mentioned_mail(&email, &since)
    })
    .await
}

#[tauri::command]
async fn create_category(email: String, name: String, color: String) -> Result<mailbox::Category, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Categories"));
        }
        mailbox::create_category(email.trim(), &name, &color)
    })
    .await
}

#[tauri::command]
async fn set_categories(email: String, message_ids: Vec<String>, categories: Vec<String>) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Categories"));
        }
        mailbox::set_categories(email.trim(), &message_ids, &categories)?;
        let _ = store::set_categories(&email, &message_ids, &categories);
        Ok(())
    })
    .await
}

#[tauri::command]
async fn mail_aliases(email: String) -> Result<Vec<String>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        graph::aliases(email.trim())
    })
    .await
}

#[tauri::command]
async fn list_search_folders(email: String) -> Result<Vec<graph::SearchFolder>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        graph::list_search_folders(email.trim())
    })
    .await
}

#[tauri::command]
async fn save_search_folder(
    email: String,
    name: String,
    query: String,
    source_ids: Vec<String>,
) -> Result<graph::SearchFolder, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Search folders"));
        }
        graph::create_search_folder(email.trim(), &name, &query, &source_ids)
    })
    .await
}

#[tauri::command]
async fn delete_search_folder(email: String, folder_id: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Search folders"));
        }
        graph::delete_search_folder(email.trim(), &folder_id)
    })
    .await
}

#[tauri::command]
async fn mailbox_zone(email: String) -> Result<String, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("The mailbox time zone"));
        }
        mailbox::read_zone(email.trim())
    })
    .await
}

#[tauri::command]
async fn set_mailbox_zone(email: String, zone: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("The mailbox time zone"));
        }
        mailbox::write_zone(email.trim(), &zone)
    })
    .await
}

#[tauri::command]
async fn auto_reply(email: String) -> Result<mailbox::AutoReply, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Automatic replies"));
        }
        mailbox::auto_reply(email.trim())
    })
    .await
}

#[tauri::command]
async fn set_auto_reply(email: String, reply: mailbox::AutoReply) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Automatic replies"));
        }
        mailbox::set_auto_reply(email.trim(), &reply)
    })
    .await
}

#[tauri::command]
async fn check_update(app: tauri::AppHandle) -> Result<software::UpdateStatus, String> {
    let current = app.package_info().version.to_string();
    in_background(move || software::check(&current)).await
}

/// Settings > Software > What's new: this copy's latest changes.
#[tauri::command]
async fn whats_new() -> Result<Vec<software::Change>, String> {
    in_background(|| software::whats_new(30)).await
}

/// Asked by the backend itself, in GTK, before an update starts (#73). The
/// page can call run_update, but only a person at this dialog can say yes,
/// so a script in the page can't start an update (a git pull and a build)
/// on its own. Cancel is the default answer.
#[cfg(target_os = "linux")]
fn confirm_update(parent: Option<&gtk::ApplicationWindow>) -> bool {
    use gtk::prelude::*;
    if !gtk::is_initialized() && gtk::init().is_err() {
        return false;
    }
    let dialog = gtk::MessageDialog::new(
        parent,
        gtk::DialogFlags::MODAL | gtk::DialogFlags::DESTROY_WITH_PARENT,
        gtk::MessageType::Question,
        gtk::ButtonsType::None,
        "Update Mailroom?",
    );
    dialog.set_secondary_text(Some("Mailroom downloads and builds the new version, then restarts. Keep working meanwhile."));
    dialog.add_button("Cancel", gtk::ResponseType::Cancel);
    dialog.add_button("Update and restart", gtk::ResponseType::Accept);
    dialog.set_default_response(gtk::ResponseType::Cancel);
    let answer = dialog.run();
    // SAFETY: the dialog was made here, run() has returned, and nothing else
    // holds it, so destroying it can't pull a widget from under anyone.
    unsafe { dialog.destroy() };
    answer == gtk::ResponseType::Accept
}

#[cfg(not(target_os = "linux"))]
fn confirm_update(_parent: Option<&()>) -> bool {
    false
}

/// Start an update once the person has said yes in the native dialog.
/// Ok(false) when they didn't.
#[tauri::command]
async fn run_update(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<bool, String> {
    in_background(move || {
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        app.run_on_main_thread(move || {
            #[cfg(target_os = "linux")]
            let parent = window.gtk_window().ok();
            #[cfg(target_os = "linux")]
            let _ = tx.send(confirm_update(parent.as_ref()));
            #[cfg(not(target_os = "linux"))]
            let _ = (window, tx.send(confirm_update(None)));
        })
        .map_err(|_| "Mailroom could not ask about the update.".to_string())?;
        if !rx.recv().unwrap_or(false) {
            return Ok(false);
        }
        software::update()?;
        Ok(true)
    })
    .await
}

#[tauri::command]
async fn update_progress() -> Result<software::UpdateProgress, String> {
    in_background(|| Ok(software::progress())).await
}

#[tauri::command]
async fn update_log() -> Result<String, String> {
    in_background(|| Ok(software::update_log())).await
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) -> Result<(), String> {
    software::restart(&app)
}

#[tauri::command]
async fn mail_rules(email: String) -> Result<Vec<mailbox::Rule>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        mailbox::rules(email.trim())
    })
    .await
}

#[tauri::command]
async fn save_rule(email: String, rule: mailbox::Rule) -> Result<mailbox::Rule, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Rules"));
        }
        mailbox::save_rule(email.trim(), &rule)
    })
    .await
}

#[tauri::command]
async fn delete_rule(email: String, id: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Rules"));
        }
        mailbox::delete_rule(email.trim(), &id)
    })
    .await
}

#[tauri::command]
async fn people(email: String, query: Option<String>) -> Result<Vec<mailbox::Person>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        mailbox::people(email.trim(), query.as_deref().unwrap_or(""))
    })
    .await
}

#[tauri::command]
async fn ensure_folder(email: String, name: String) -> Result<String, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return google::ensure_folder(email.trim(), &name);
        }
        mailbox::ensure_folder(email.trim(), &name)
    })
    .await
}

/// Make a folder (a label on Gmail), at the top or inside `parent_id`.
#[tauri::command]
async fn create_folder(email: String, name: String, parent_id: Option<String>) -> Result<String, String> {
    in_background(move || {
        let parent = parent_id.unwrap_or_default();
        if auth::is_google(email.trim()) {
            return google::create_folder(email.trim(), &name, &parent);
        }
        mailbox::create_folder(email.trim(), &name, &parent)
    })
    .await
}

#[tauri::command]
async fn rename_folder(email: String, folder_id: String, name: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return google::rename_folder(email.trim(), &folder_id, &name);
        }
        mailbox::rename_folder(email.trim(), &folder_id, &name)
    })
    .await
}

/// Delete a folder: to Deleted Items on Microsoft; on Gmail the label goes
/// and the mail stays in All Mail.
#[tauri::command]
async fn delete_folder(email: String, folder_id: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return google::delete_folder(email.trim(), &folder_id);
        }
        mailbox::delete_folder(email.trim(), &folder_id)
    })
    .await
}

/// The Outbox, and the note handed from one window to another. The page
/// names which note, never a path (#285), and each window only reaches the
/// notes it has a use for (deskstore::permitted).
#[tauri::command]
fn put_store(window: tauri::Window, key: String, value: String) -> Result<(), String> {
    deskstore::put(window.label(), key.trim(), &value)
}

#[tauri::command]
fn read_store(window: tauri::Window, key: String) -> Result<String, String> {
    deskstore::read(window.label(), key.trim())
}

#[tauri::command]
fn take_store(window: tauri::Window, key: String) -> Result<String, String> {
    deskstore::take(window.label(), key.trim())
}

/// Keep a picked file until its message is sent. The page gets an id back.
/// The body is the file itself, not a base64 string (#301).
#[tauri::command]
async fn stage_file(request: tauri::ipc::Request<'_>) -> Result<attach::Staged, String> {
    let bytes = raw_body(request.body())?;
    in_background(move || attach::stage_bytes(&bytes)).await
}

/// Open a file attached in compose, from the copy kept for sending, so it
/// can be checked before the message goes. The same rules as for opening an
/// attachment that arrived: no programs or scripts.
#[tauri::command]
async fn open_staged_file(id: String, name: String) -> Result<(), String> {
    in_background(move || {
        let bytes = attach::read(id.trim())?;
        graph::open_downloaded(name.trim(), &bytes)
    })
    .await
}

/// The page calls this after a quit has finished writing open drafts.
#[tauri::command]
fn finish_quit(app: tauri::AppHandle) {
    app.exit(QUIT_CODE.load(Ordering::SeqCst));
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn save_draft(
    email: String,
    subject: String,
    body_html: String,
    to: String,
    cc: String,
    bcc: String,
    draft_id: Option<String>,
    reply_to: Option<String>,
    mode: Option<String>,
    importance: Option<String>,
    read_receipt: Option<bool>,
    from_address: Option<String>,
    names: Option<std::collections::HashMap<String, String>>,
) -> Result<String, String> {
    in_background(move || {
        let save = if auth::is_google(email.trim()) { google::save_draft } else { compose::save_draft };
        save(
            email.trim(),
            draft_id.as_deref().unwrap_or(""),
            reply_to.as_deref().unwrap_or(""),
            compose::Mode::parse(mode.as_deref().unwrap_or("")),
            &graph::OutgoingMail {
                subject,
                body_html,
                to,
                cc,
                bcc,
                importance: importance.unwrap_or_default(),
                read_receipt: read_receipt.unwrap_or(false),
                from_address: from_address.unwrap_or_default(),
                names: lower_keys(names.unwrap_or_default()),
            },
        )
    })
    .await
}

#[tauri::command]
async fn discard_draft(email: String, draft_id: String) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return google::discard_draft(email.trim(), &draft_id);
        }
        compose::discard_draft(email.trim(), &draft_id)
    })
    .await
}

#[tauri::command]
async fn message_invite(email: String, message_id: String) -> Result<Option<compose::Invite>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return gcal::invite_for(email.trim(), &message_id);
        }
        compose::invite_for(email.trim(), &message_id)
    })
    .await
}

#[tauri::command]
async fn respond_invite(
    email: String,
    event_id: String,
    response: String,
    comment: Option<String>,
    proposed_start: Option<String>,
    proposed_end: Option<String>,
    time_zone: Option<String>,
) -> Result<(), String> {
    in_background(move || {
        // Propose a new time (#204): Microsoft only.
        let proposal = match (proposed_start, proposed_end) {
            (Some(start), Some(end)) if !start.trim().is_empty() && !end.trim().is_empty() => Some(compose::Proposal {
                start: start.trim().to_string(),
                end: end.trim().to_string(),
                time_zone: time_zone.unwrap_or_else(|| "UTC".into()).trim().to_string(),
            }),
            _ => None,
        };
        if auth::is_google(email.trim()) {
            if proposal.is_some() {
                return Err("Google Calendar can't propose a new time. Reply to the organiser instead.".into());
            }
            if gcal::is_pending(&event_id) {
                return gcal::respond_pending(email.trim(), &event_id, &response);
            }
            return gcal::respond(email.trim(), &event_id, &response);
        }
        compose::respond(email.trim(), &event_id, &response, comment.as_deref().unwrap_or(""), proposal.as_ref())
    })
    .await
}

/// Forward a meeting as a real invitation, not an email about it: Graph's
/// meeting forward for Microsoft (the organiser is told), and for Google the
/// person is added as a guest and Google sends its invitation.
#[tauri::command]
async fn forward_meeting(email: String, event_id: String, to: Vec<String>, comment: Option<String>) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return gcal::forward_meeting(email.trim(), &event_id, &to);
        }
        calendar::forward_meeting(email.trim(), &event_id, &to, comment.as_deref().unwrap_or(""))
    })
    .await
}

/// MailTips for a draft's recipients (#203). Microsoft only; Gmail has none.
#[tauri::command]
async fn mail_tips(email: String, addresses: Vec<String>) -> Result<Vec<compose::MailTip>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        compose::mail_tips(email.trim(), &addresses)
    })
    .await
}

#[tauri::command]
async fn notify_mail(app: tauri::AppHandle, title: String, body: String, message_id: Option<String>, sound: Option<bool>) -> Result<(), String> {
    in_background(move || notify::new_mail(app, &title, &body, message_id.as_deref().unwrap_or(""), sound.unwrap_or(false))).await
}

#[tauri::command]
async fn apply_mail(
    kind: String,
    message_ids: Vec<String>,
    email: Option<String>,
    destination: Option<String>,
    source: Option<String>,
) -> Result<Vec<graph::MovedId>, String> {
    in_background(move || {
        let status = auth::account_status();
        if !status.signed_in {
            return Err("Accounts are not signed in.".into());
        }
        let requested = email.unwrap_or_default();
        let destination = destination.unwrap_or_default();
        // What did change is recorded below before a refusal is reported, or
        // the cache would keep ids the server no longer has. The requests
        // themselves go together, so one refusal does not leave the rest unsent.
        let (done, moved, failed) = if auth::is_google(requested.trim()) {
            // A Gmail move takes the label of the folder the mail was in.
            let moved = google::apply_mail(requested.trim(), &kind, &message_ids, &destination, source.as_deref().unwrap_or(""))?;
            (message_ids, moved, None)
        } else {
            let applied = graph::apply_mail(requested.trim(), &kind, &message_ids, &destination)?;
            (applied.done, applied.moved, applied.failed)
        };
        let message_ids = done;
        let email = if requested.trim().is_empty() {
            status.email.trim().to_lowercase()
        } else {
            requested.trim().to_lowercase()
        };
        if !email.is_empty() {
            match kind.as_str() {
                "move" => store::record_move(&email, &destination, &message_ids)?,
                // Junk goes to the account's Junk folder, which the app names.
                "junk" | "phish" if !destination.trim().is_empty() => store::record_move(&email, &destination, &message_ids)?,
                "junk" | "phish" => store::forget_messages(&email, &message_ids)?,
                "notjunk" => store::record_mail_action(&email, "inbox", &message_ids)?,
                "unblock" => {}
                _ => store::record_mail_action(&email, &kind, &message_ids)?,
            }
            store::rename_moved(&email, &moved)?;
        }
        if let Some(err) = failed {
            return Err(err);
        }
        Ok(moved)
    })
    .await
}

fn compose_window_query(raw: &str) -> Result<String, String> {
    let raw = raw.trim().trim_start_matches('?');
    if raw.is_empty()
        || raw.len() > 512
        || raw.contains("://")
        || raw.contains("..")
        || raw.contains('\\')
        || raw.contains('\0')
    {
        return Err("That compose window is not available.".into());
    }
    let mut compose = None;
    let mut msg = None;
    let mut stamp = None;
    for part in raw.split('&') {
        if part.is_empty() {
            continue;
        }
        let (key, value) = part.split_once('=').unwrap_or((part, ""));
        match key {
            "compose" if compose.is_none() && (value == "new" || value == "reply") => {
                compose = Some(value.to_string());
            }
            "msg" if msg.is_none() => {
                let decoded = percent_decode_token(value)?;
                if !valid_msg_token(&decoded) {
                    return Err("That compose window is not available.".into());
                }
                msg = Some(percent_encode_token(&decoded));
            }
            "d"
                if stamp.is_none()
                    && !value.is_empty()
                    && value.len() <= 20
                    && value.bytes().all(|byte| byte.is_ascii_digit()) =>
            {
                stamp = Some(value.to_string());
            }
            _ => return Err("That compose window is not available.".into()),
        }
    }
    let Some(compose) = compose else {
        return Err("That compose window is not available.".into());
    };
    let mut out = format!("compose={compose}");
    if let Some(msg) = msg {
        out.push_str("&msg=");
        out.push_str(&msg);
    }
    if let Some(stamp) = stamp {
        out.push_str("&d=");
        out.push_str(&stamp);
    }
    Ok(out)
}

fn valid_msg_token(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 180
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.' | '+' | '/' | '='))
}

fn percent_decode_token(value: &str) -> Result<String, String> {
    let bytes = value.as_bytes();
    let mut out = String::new();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return Err("That compose window is not available.".into());
            }
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3])
                .map_err(|_| "That compose window is not available.".to_string())?;
            let byte = u8::from_str_radix(hex, 16)
                .map_err(|_| "That compose window is not available.".to_string())?;
            if !byte.is_ascii() || byte.is_ascii_control() {
                return Err("That compose window is not available.".into());
            }
            out.push(byte as char);
            index += 3;
        } else {
            out.push(bytes[index] as char);
            index += 1;
        }
    }
    Ok(out)
}

fn percent_encode_token(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => out.push(byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn assist_window_query(raw: &str) -> Result<String, String> {
    let raw = raw.trim().trim_start_matches('?');
    if raw.is_empty()
        || raw.len() > 128
        || raw.contains("://")
        || raw.contains("..")
        || raw.contains('\\')
        || raw.contains('\0')
    {
        return Err("That assistant window is not available.".into());
    }
    let mut assist = false;
    let mut owner = None;
    let mut stamp = None;
    for part in raw.split('&') {
        if part.is_empty() {
            continue;
        }
        let (key, value) = part.split_once('=').unwrap_or((part, ""));
        match key {
            "assist" if !assist && value == "1" => assist = true,
            "owner" if owner.is_none() && (value == "main" || value == "compose") => owner = Some(value),
            "d"
                if stamp.is_none()
                    && !value.is_empty()
                    && value.len() <= 20
                    && value.bytes().all(|byte| byte.is_ascii_digit()) =>
            {
                stamp = Some(value);
            }
            _ => return Err("That assistant window is not available.".into()),
        }
    }
    let Some(owner) = owner else {
        return Err("That assistant window is not available.".into());
    };
    if !assist {
        return Err("That assistant window is not available.".into());
    }
    let mut out = format!("assist=1&owner={owner}");
    if let Some(stamp) = stamp {
        out.push_str("&d=");
        out.push_str(stamp);
    }
    Ok(out)
}

fn read_window_query(raw: &str) -> Result<String, String> {
    let raw = raw.trim().trim_start_matches('?');
    if raw.is_empty()
        || raw.len() > 512
        || raw.contains("://")
        || raw.contains("..")
        || raw.contains('\\')
        || raw.contains('\0')
    {
        return Err("That message window is not available.".into());
    }
    let mut read = false;
    let mut msg = None;
    let mut stamp = None;
    for part in raw.split('&') {
        if part.is_empty() {
            continue;
        }
        let (key, value) = part.split_once('=').unwrap_or((part, ""));
        match key {
            "read" if !read && value == "1" => read = true,
            "msg" if msg.is_none() => {
                let decoded = percent_decode_token(value).map_err(|_| "That message window is not available.".to_string())?;
                if !valid_msg_token(&decoded) {
                    return Err("That message window is not available.".into());
                }
                msg = Some(percent_encode_token(&decoded));
            }
            "d"
                if stamp.is_none()
                    && !value.is_empty()
                    && value.len() <= 20
                    && value.bytes().all(|byte| byte.is_ascii_digit()) =>
            {
                stamp = Some(value);
            }
            _ => return Err("That message window is not available.".into()),
        }
    }
    let (true, Some(msg)) = (read, msg) else {
        return Err("That message window is not available.".into());
    };
    let mut out = format!("read=1&msg={msg}");
    if let Some(stamp) = stamp {
        out.push_str("&d=");
        out.push_str(stamp);
    }
    Ok(out)
}

/// The subject as a window title: one line, not too long, never empty.
fn read_window_title(raw: Option<&str>) -> String {
    let flat: String = raw
        .unwrap_or("")
        .chars()
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect();
    let title: String = flat.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect();
    if title.is_empty() {
        "Message".into()
    } else {
        title
    }
}

fn compose_page(current: &tauri::Url, query: &str) -> tauri::Url {
    let mut next = current.clone();
    if next.path() == "/" || next.path().is_empty() {
        next.set_path("/index.html");
    }
    next.set_query(Some(query));
    next
}

#[tauri::command(async)]
async fn pop_compose(app: tauri::AppHandle, query: String) -> Result<(), String> {
    let query = compose_window_query(&query)?;
    if let Some(window) = app.get_webview_window("compose") {
        let current = window.url().map_err(|err| err.to_string())?;
        window
            .navigate(compose_page(&current, &query))
            .map_err(|err| err.to_string())?;
        let _ = window.unminimize();
        window.show().map_err(|err| err.to_string())?;
        window.set_focus().map_err(|err| err.to_string())?;
        return Ok(());
    }
    let url = tauri::WebviewUrl::App(format!("index.html?{query}").into());
    let on_omarchy = omarchy::detected();
    let mut builder = tauri::WebviewWindowBuilder::new(&app, "compose", url)
        .title(if on_omarchy { "New message" } else { "Mailroom" })
        .decorations(!on_omarchy)
        .inner_size(760.0, 740.0)
        // Files dropped on the message go to the page, as in the main window
        // (dragDropEnabled in tauri.conf.json).
        .disable_drag_drop_handler();
    // A child of Mailroom's window floats over it, centred, instead of being
    // tiled beside it. From the "New email" shortcut with Mailroom hidden in
    // the tray, it is a window of its own.
    if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) {
            builder = builder.parent(&main).map_err(|err| err.to_string())?;
        }
    }
    let window = builder.build().map_err(|err| err.to_string())?;
    apply_zoom(&window);
    spell::apply(&window);
    linkmenu::attach(&window);
    Ok(())
}

#[tauri::command(async)]
async fn pop_assist(app: tauri::AppHandle, query: String) -> Result<(), String> {
    let query = assist_window_query(&query)?;
    if let Some(window) = app.get_webview_window("assist") {
        let current = window.url().map_err(|err| err.to_string())?;
        window
            .navigate(compose_page(&current, &query))
            .map_err(|err| err.to_string())?;
        let _ = window.unminimize();
        window.show().map_err(|err| err.to_string())?;
        window.set_focus().map_err(|err| err.to_string())?;
        return Ok(());
    }
    let url = tauri::WebviewUrl::App(format!("index.html?{query}").into());
    let on_omarchy = omarchy::detected();
    let window = tauri::WebviewWindowBuilder::new(&app, "assist", url)
        .title(if on_omarchy { "Assistant" } else { "Mailroom" })
        .decorations(!on_omarchy)
        .inner_size(420.0, 720.0)
        .build()
        .map_err(|err| err.to_string())?;
    apply_zoom(&window);
    spell::apply(&window);
    Ok(())
}

/// A message opened in a window of its own. One reading window, reused, as
/// the compose window is.
#[tauri::command(async)]
async fn pop_message(app: tauri::AppHandle, query: String, title: Option<String>) -> Result<(), String> {
    let query = read_window_query(&query)?;
    let title = read_window_title(title.as_deref());
    if let Some(window) = app.get_webview_window("read") {
        let current = window.url().map_err(|err| err.to_string())?;
        window
            .navigate(compose_page(&current, &query))
            .map_err(|err| err.to_string())?;
        let _ = window.set_title(&title);
        let _ = window.unminimize();
        window.show().map_err(|err| err.to_string())?;
        window.set_focus().map_err(|err| err.to_string())?;
        return Ok(());
    }
    let url = tauri::WebviewUrl::App(format!("index.html?{query}").into());
    let on_omarchy = omarchy::detected();
    let mut builder = tauri::WebviewWindowBuilder::new(&app, "read", url)
        .title(&title)
        .decorations(!on_omarchy)
        .inner_size(820.0, 760.0);
    // Floats over Mailroom, centred, as the compose window does.
    if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) {
            builder = builder.parent(&main).map_err(|err| err.to_string())?;
        }
    }
    let window = builder.build().map_err(|err| err.to_string())?;
    apply_zoom(&window);
    linkmenu::attach(&window);
    Ok(())
}

/// The Omarchy theme, font and corners, or null when this is not Omarchy.
#[tauri::command]
async fn omarchy_look() -> Result<Option<omarchy::Look>, String> {
    in_background(|| Ok(omarchy::look())).await
}

#[tauri::command]
async fn mail_app_status() -> Result<omarchy::MailAppStatus, String> {
    in_background(|| Ok(omarchy::mail_app_status())).await
}

#[tauri::command]
async fn make_mail_app() -> Result<omarchy::MailAppStatus, String> {
    in_background(omarchy::make_mail_app).await
}

#[tauri::command]
async fn stop_mail_app() -> Result<omarchy::MailAppStatus, String> {
    in_background(omarchy::stop_mail_app).await
}

#[tauri::command]
async fn add_bar_widget() -> Result<omarchy::MailAppStatus, String> {
    in_background(omarchy::add_bar_widget).await
}

#[tauri::command]
async fn remove_bar_widget() -> Result<omarchy::MailAppStatus, String> {
    in_background(omarchy::remove_bar_widget).await
}

/// The unread count for the Omarchy bar widget. Does nothing elsewhere.
#[tauri::command]
async fn report_unread(count: u32) -> Result<(), String> {
    in_background(move || omarchy::report_unread(count)).await
}

/// Open an attachment of a saved message (.eml) opened in Mailroom, as
/// `open_attachment` does for one on the server.
#[tauri::command]
async fn open_mail_file(file_id: Option<String>) -> Result<(), String> {
    in_background(move || {
        let id = file_id.unwrap_or_default();
        let Some((name, bytes)) = eml::file(id.trim()) else {
            return Err("That file is no longer here. Open the message again.".into());
        };
        graph::open_downloaded(&name, &bytes)
    })
    .await
}

/// An email attached to an email (.eml or message/rfc822), read with eml.rs so
/// the page can show it in a message window, as an opened .eml file is. The
/// attachment is on the server (a message in an account), or inside a saved
/// message opened earlier (`file_id` "eml-...:n").
#[tauri::command]
async fn attached_mail(email: Option<String>, message_id: Option<String>, file_id: Option<String>) -> Result<eml::EmlMessage, String> {
    in_background(move || {
        let file_id = file_id.unwrap_or_default().trim().to_string();
        let bytes = if file_id.starts_with("eml-") {
            eml::file(&file_id).ok_or("That file is no longer here. Open the message again.")?.1
        } else {
            let message_id = message_id.unwrap_or_default().trim().to_string();
            if message_id.is_empty() || file_id.is_empty() {
                return Err("Choose a file.".into());
            }
            let status = auth::account_status();
            if !status.signed_in {
                return Err("Accounts are not signed in.".into());
            }
            let email = email.unwrap_or_default().trim().to_string();
            let mailbox = if email.is_empty() { status.email.trim().to_string() } else { email };
            if auth::is_google(&mailbox) {
                google::attachment_bytes(&mailbox, &message_id, &file_id)?
            } else {
                let token = auth::access_token_for(&mailbox)?;
                let client = graph::http_client()?;
                graph::attachment_bytes(&client, &token, &graph::attachment_value_url(&message_id, &file_id)?)?
            }
        };
        if bytes.len() as u64 > eml::MAX_EML_BYTES {
            return Err("That email is too large to read here. Download it instead.".into());
        }
        eml::open(&bytes).ok_or_else(|| "Mailroom could not read that attached email.".into())
    })
    .await
}

/// Save attachments of a saved message (.eml) to a folder picked with
/// `pick_download_folder`, as `save_attachments` does for mail on a server.
#[tauri::command]
async fn save_mail_files(directory: Option<String>, files: Option<Vec<NamedFile>>) -> Result<usize, String> {
    in_background(move || {
        let directory = take_picked_folder(&directory.unwrap_or_default())?;
        let files: Vec<(String, String)> = files.unwrap_or_default().into_iter().map(|file| (file.id, file.name)).collect();
        let root = graph::prepare_download(&directory.to_string_lossy(), &files)?;
        let mut saved = 0;
        for (id, name) in &files {
            let Some((_, bytes)) = eml::file(id.trim()) else {
                return Err("That file is no longer here. Open the message again.".into());
            };
            graph::write_download(&root, name, &bytes)?;
            saved += 1;
        }
        Ok(saved)
    })
    .await
}

/// What Mailroom was started with (a mailto: link, --compose), taken once.
#[tauri::command]
fn take_launch_request() -> Option<launch::Request> {
    launch::take()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CalendarResult {
    calendars: Vec<LiveCalendar>,
    events: Vec<LiveEvent>,
    replaced: Vec<String>,
    removed: Vec<String>,
    listed: bool,
}

#[tauri::command]
async fn sync_calendar(email: Option<String>, start: String, end: String, incremental: Option<bool>) -> Result<CalendarResult, String> {
    in_background(move || {
        let email = email.unwrap_or_default();
        let window = if auth::is_google(email.trim()) {
            gcal::fetch_calendar(email.trim(), start.trim(), end.trim(), incremental.unwrap_or(false))?
        } else {
            graph::fetch_calendar(email.trim(), start.trim(), end.trim(), incremental.unwrap_or(false))?
        };
        Ok(CalendarResult {
            calendars: window.calendars,
            events: window.events,
            replaced: window.replaced,
            removed: window.removed,
            listed: window.listed,
        })
    })
    .await
}

/// The event's own text. The grid only has the short preview.
#[tauri::command]
async fn event_notes(email: String, event_id: String) -> Result<String, String> {
    in_background(move || {
        let email = email.trim();
        if auth::is_google(email) {
            gcal::read_event_notes(email, event_id.trim())
        } else {
            graph::read_event_notes(email, event_id.trim())
        }
    })
    .await
}

/// A new calendar on the account (2.5). Mailroom's Google sign-in doesn't
/// cover making one.
#[tauri::command]
async fn create_calendar(email: String, name: String, color: String) -> Result<LiveCalendar, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("New calendars"));
        }
        graph::create_calendar(email.trim(), &name, &color)
    })
    .await
}

/// Events on the server whose title (Microsoft) or text (Google) matches,
/// for the calendar search (2.0, #138). `start` and `end` bound the search
/// and the occurrence a series opens on.
#[tauri::command]
async fn search_events(email: String, text: String, start: String, end: String, full: Option<bool>) -> Result<Vec<LiveEvent>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            gcal::search_events(email.trim(), &text, start.trim(), end.trim(), full.unwrap_or(false))
        } else {
            graph::search_events(email.trim(), &text, start.trim(), end.trim(), full.unwrap_or(false))
        }
    })
    .await
}

// Contact lists (2.0, #17): Microsoft accounts only, like contacts.
#[tauri::command]
async fn contact_lists(email: String) -> Result<Vec<graph::ContactList>, String> {
    in_background(move || if auth::is_google(email.trim()) { Ok(Vec::new()) } else { graph::fetch_contact_lists(email.trim()) }).await
}

#[tauri::command]
async fn save_contact_list(
    email: String,
    list_id: Option<String>,
    name: Option<String>,
    add: Option<Vec<(String, String)>>,
    remove: Option<Vec<(String, String)>>,
) -> Result<String, String> {
    in_background(move || {
        let email = email.trim();
        if auth::is_google(email) {
            return Err("Contact lists are for Microsoft accounts.".into());
        }
        let mut id = list_id.unwrap_or_default().trim().to_string();
        if id.is_empty() {
            id = graph::create_contact_list(email, name.as_deref().unwrap_or(""))?.id;
        } else if let Some(name) = name.as_deref() {
            graph::rename_contact_list(email, &id, name)?;
        }
        if let Some(remove) = remove.filter(|r| !r.is_empty()) {
            graph::remove_list_members(email, &id, &remove)?;
        }
        if let Some(add) = add.filter(|a| !a.is_empty()) {
            graph::add_list_members(email, &id, &add)?;
        }
        Ok(id)
    })
    .await
}

#[tauri::command]
async fn delete_contact_list(email: String, list_id: String) -> Result<(), String> {
    in_background(move || graph::delete_contact_list(email.trim(), &list_id)).await
}

#[tauri::command]
async fn sync_contacts(email: Option<String>) -> Result<Vec<LiveContact>, String> {
    in_background(move || {
        let email = email.unwrap_or_default();
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        graph::fetch_contacts(email.trim())
    })
    .await
}

#[tauri::command]
async fn create_contact(
    email: String,
    name: String,
    address: String,
    phone: String,
    title: String,
    company: String,
) -> Result<LiveContact, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Contacts"));
        }
        graph::create_contact(email.trim(), &name, &address, &phone, &title, &company)
    })
    .await
}

#[tauri::command]
async fn ai_status() -> Result<ai::AiStatus, String> {
    in_background(|| Ok(ai::status())).await
}

#[tauri::command]
async fn save_ai_key(provider: String, key: String) -> Result<ai::AiStatus, String> {
    in_background(move || {
        ai::save_key(&provider, &key)?;
        Ok(ai::status())
    })
    .await
}

#[tauri::command]
async fn clear_ai_key(provider: String) -> Result<ai::AiStatus, String> {
    in_background(move || {
        ai::clear_key(&provider)?;
        Ok(ai::status())
    })
    .await
}

#[tauri::command]
async fn translate_mail(provider: String, language: String, text: String) -> Result<ai::Translation, String> {
    in_background(move || ai::translate(&provider, &language, &text)).await
}

#[tauri::command]
async fn ask_mail(
    window: tauri::Window,
    provider: String,
    question: String,
    messages: Vec<ai::MailNote>,
    omitted: Option<usize>,
    on_chunk: tauri::ipc::Channel<ai::AiChunk>,
) -> Result<ai::AiText, String> {
    let stream = ai::Stream::begin(window.label(), "ask");
    in_background(move || {
        ai::ask(&provider, &question, &messages, omitted.unwrap_or(0), &stream, &|text| {
            let _ = on_chunk.send(ai::AiChunk { text: text.to_string() });
        })
    })
    .await
}

// A message's inline images, as data URLs by content id (inline.rs).
#[tauri::command]
async fn inline_images(email: String, message_id: String) -> Result<tauri::ipc::Response, String> {
    let list = in_background(move || {
        if auth::is_google(email.trim()) {
            return google::inline_images(email.trim(), &message_id);
        }
        inline::inline_images(email.trim(), &message_id)
    })
    .await?;
    Ok(tauri::ipc::Response::new(inline::pack_images(&list)))
}

// A mail picture the webview refused, fetched by the app (remoteimg.rs).
/// Whether a message's provider vouched for its sender (see senderauth).
#[tauri::command]
async fn sender_verified(email: String, message_id: String, from: String) -> Result<bool, String> {
    in_background(move || senderauth::verified(email.trim(), &message_id, &from)).await
}

#[tauri::command]
async fn remote_image(url: String) -> Result<String, String> {
    in_background(move || remoteimg::fetch(&url)).await
}

// Focused Inbox: move messages, and maybe their sender, to Focused or Other.
#[tauri::command]
async fn set_focus(email: String, message_ids: Vec<String>, focus: String, always_sender: Option<String>) -> Result<(), String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err("Gmail sorts Focused and Other by its own inbox tabs. Change them in Gmail.".into());
        }
        mailbox::set_focus(email.trim(), &message_ids, &focus, &always_sender.unwrap_or_default())
    })
    .await
}

// Who is free when, for the meeting editor (calendar.rs).
#[tauri::command]
async fn free_busy(email: String, people: Vec<String>, start: String, end: String) -> Result<Vec<calendar::FreeBusy>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Err(not_for_google("Seeing who's free"));
        }
        calendar::free_busy(email.trim(), &people, &start, &end)
    })
    .await
}

// Messages the server says are gone: out of the cache too (store.rs).
#[tauri::command]
async fn forget_mail(email: String, message_ids: Vec<String>) -> Result<(), String> {
    in_background(move || store::forget_messages(email.trim(), &message_ids)).await
}

// An attachment for the in-app viewer: a PDF or a picture (inline.rs).
#[tauri::command]
async fn attachment_preview(email: String, message_id: String, file_id: String, name: Option<String>, content_type: Option<String>) -> Result<tauri::ipc::Response, String> {
    let preview = in_background(move || {
        if auth::is_google(email.trim()) {
            return google::preview(email.trim(), &message_id, &file_id, &name.unwrap_or_default(), &content_type.unwrap_or_default());
        }
        inline::preview(email.trim(), &message_id, &file_id, &name.unwrap_or_default(), &content_type.unwrap_or_default())
    })
    .await?;
    Ok(tauri::ipc::Response::new(preview.pack()))
}

// The text of the PDFs on these messages, for Ask (pdftext.rs).
#[tauri::command]
async fn pdf_texts(email: String, message_ids: Vec<String>) -> Result<Vec<pdftext::PdfText>, String> {
    in_background(move || pdftext::pdf_texts(email.trim(), &message_ids)).await
}

#[tauri::command]
async fn draft_mail(
    provider: String,
    to: String,
    subject: String,
    draft: String,
    thread: Vec<ai::MailNote>,
) -> Result<ai::AiText, String> {
    in_background(move || ai::draft(&provider, &to, &subject, &draft, &thread)).await
}

#[tauri::command]
async fn assist_mail(
    window: tauri::Window,
    provider: String,
    turns: Vec<ai::AssistTurn>,
    to: String,
    subject: String,
    draft: String,
    thread: Vec<ai::MailNote>,
    on_chunk: tauri::ipc::Channel<ai::AiChunk>,
) -> Result<ai::AiText, String> {
    let stream = ai::Stream::begin(window.label(), "assist");
    in_background(move || {
        ai::assist(&provider, &turns, &to, &subject, &draft, &thread, &stream, &|text| {
            let _ = on_chunk.send(ai::AiChunk { text: text.to_string() });
        })
    })
    .await
}

/// Stop this window's answer: `what` names one ("ask" or "assist"), and
/// with none, all of this window's.
#[tauri::command]
async fn cancel_ai(window: tauri::Window, what: Option<String>) {
    ai::cancel_stream(window.label(), what.as_deref());
}

#[tauri::command]
async fn saved_inbox(email: Option<String>) -> Result<InboxResult, String> {
    in_background(move || {
        let requested = email.unwrap_or_default();
        let trimmed = requested.trim();
        if !trimmed.is_empty() {
            let key = trimmed.to_lowercase();
            if let Some((folders, page)) = store::load_inbox_page(&key, LIST_PAGE)? {
                return Ok(InboxResult {
                    name: String::new(),
                    email: trimmed.to_string(),
                    messages: page.messages,
                    folders,
                    from_cache: true,
                    removed: Vec::new(),
                    merged: false,
                    more: page.more,
                });
            }
            return Ok(InboxResult {
                name: String::new(),
                email: trimmed.to_string(),
                messages: Vec::new(),
                folders: Vec::new(),
                from_cache: true,
                removed: Vec::new(),
                merged: false,
                more: false,
            });
        }
        let status = auth::account_status();
        if let Some((folders, page)) = store::load_inbox_page(&status.email.to_lowercase(), LIST_PAGE)? {
            return Ok(InboxResult {
                name: status.name,
                email: status.email,
                messages: page.messages,
                folders,
                from_cache: true,
                removed: Vec::new(),
                merged: false,
                more: page.more,
            });
        }
        Ok(InboxResult {
            name: status.name,
            email: status.email,
            messages: Vec::new(),
            folders: Vec::new(),
            from_cache: true,
            removed: Vec::new(),
            merged: false,
            more: false,
        })
    })
    .await
}

/// The app's own pages load from tauri://localhost (or http://tauri.localhost).
fn app_page(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "about" => true,
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// No window may leave the app. A link that tries is opened in the browser.
fn navigation_guard<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("navigation-guard")
        .on_navigation(|_webview, url| {
            if app_page(url) {
                return true;
            }
            let _ = graph::open_link(url.as_str());
            false
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    migrate::before_start();
    tauri::Builder::default()
        // A second launch brings the running Mailroom forward instead.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| match launch::from_args(&args) {
            // A right click on the Omarchy bar widget: check, but stay put.
            Some(request) if request.checks_mail() => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.eval("window.checkMailNow && window.checkMailNow();");
                }
            }
            // A left click on it: show, go to, or hide the window.
            Some(request) if request.toggles() => toggle_main(app),
            Some(request) => {
                tray::show_main(app);
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.eval(launch::page_script(&request));
                }
            }
            None => tray::show_main(app),
        }))
        .plugin(navigation_guard())
        .setup(|app| {
            if let Some(main) = app.get_webview_window("main") {
                spell::apply(&main);
                linkmenu::attach(&main);
                // Omarchy draws its own titlebars where windows float; a GTK
                // one as well would make two.
                if omarchy::detected() {
                    let _ = main.set_decorations(false);
                }
            }
            omarchy::watch(app.handle().clone());
            std::thread::spawn(|| {
                omarchy::migrate_from_nowtlook();
                omarchy::refresh_desktop_entry();
                omarchy::refresh_bar_widget();
            });
            if let Err(err) = tray::install(app.handle()) {
                eprintln!("mailroom: no tray icon ({err}); closing the window will quit");
            }
            let args: Vec<String> = std::env::args().collect();
            let request = launch::from_args(&args);
            let check_only = request.as_ref().is_some_and(|r| r.checks_mail());
            // --toggle when Mailroom was not running just opens it.
            let toggle = request.as_ref().is_some_and(|r| r.toggles());
            if !check_only && !toggle {
                launch::stash(request);
            }
            // --hidden (used at login) starts in the tray, if there is one,
            // and so does --check-mail when Mailroom was not running yet.
            let hidden = (args.iter().any(|arg| arg == "--hidden") || check_only) && tray::ready();
            if !hidden {
                tray::show_main(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                match draft_close(window.label(), tray::ready()) {
                    // The main window hides to the tray and keeps running, so
                    // the draft timer would still fire. Write now as well, in
                    // case Quit follows straight away.
                    DraftClose::Hide => {
                        api.prevent_close();
                        let _ = window.hide();
                        flush_window_drafts(window, "");
                    }
                    DraftClose::FlushThenDestroy => {
                        api.prevent_close();
                        flush_window_drafts(window, "plugin:window|destroy");
                    }
                    DraftClose::AskPage => {
                        api.prevent_close();
                        if let Some(page) = window.get_webview_window(window.label()) {
                            let _ = page.eval(ask_close_script());
                        }
                    }
                    DraftClose::Leave => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            account_status,
            client_id,
            save_client_id,
            sign_in,
            sign_out,
            sync_inbox,
            backfill_mail,
            cached_folder,
            cached_body,
            open_message,
            sync_folder,
            conversation_mail,
            spelling,
            pdf_texts,
            inline_images,
            remote_image,
            save_picture,
            copy_picture,
            sender_verified,
            attachment_preview,
            free_busy,
            set_focus,
            check_spelling,
            unsubscribe_options,
            unsubscribe,
            set_spelling,
            set_zoom,
            search_mail,
            search_cached,
            fetch_sizes,
            message_files,
            open_attachment,
            open_mail_file,
            save_mail_files,
            attached_mail,
            open_link,
            print_page,
            pick_download_folder,
            save_attachments,
            send_mail,
            apply_mail,
            pop_compose,
            pop_assist,
            pop_message,
            saved_inbox,
            sync_calendar,
            event_notes,
            create_calendar,
            search_events,
            sync_contacts,
            contact_lists,
            save_contact_list,
            delete_contact_list,
            create_contact,
            ai_status,
            save_ai_key,
            clear_ai_key,
            ask_mail,
            translate_mail,
            draft_mail,
            assist_mail,
            cancel_ai,
            finish_quit,
            save_draft,
            discard_draft,
            message_invite,
            respond_invite,
            forward_meeting,
            mail_tips,
            notify_mail,
            stage_file,
            put_store,
            read_store,
            take_store,
            open_staged_file,
            save_event,
            remove_event,
            event_series,
            end_series_before,
            update_contact,
            delete_contact,
            mark_folder_read,
            empty_folder,
            cancel_folder_job,
            mail_categories,
            create_category,
            recent_mail,
            mentioned_mail,
            set_flag,
            flag_notes,
            set_categories,
            mail_aliases,
            list_search_folders,
            save_search_folder,
            delete_search_folder,
            mailbox_zone,
            set_mailbox_zone,
            forget_mail,
            auto_reply,
            set_auto_reply,
            ensure_folder,
            create_folder,
            scheduled_sends,
            cancel_scheduled,
            rename_folder,
            delete_folder,
            people,
            mail_rules,
            save_rule,
            delete_rule,
            check_update,
            whats_new,
            run_update,
            update_progress,
            update_log,
            restart_app,
            google_client_id,
            save_google_client,
            omarchy_look,
            mail_app_status,
            make_mail_app,
            stop_mail_app,
            add_bar_widget,
            remove_bar_widget,
            report_unread,
            take_launch_request,
            link_message
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                // finish_quit and the timeout below ask to exit again. Let
                // that one through. The first request waits for open drafts.
                if QUIT_AFTER_DRAFTS.load(Ordering::SeqCst) {
                    return;
                }
                api.prevent_exit();
                request_quit_after_drafts(app, code.unwrap_or(0));
            }
        });
}

#[derive(Debug, PartialEq)]
enum DraftClose {
    Hide,
    FlushThenDestroy,
    /// The compose window: the page asks Save / Discard / Cancel.
    AskPage,
    Leave,
}

fn draft_close(label: &str, tray_ready: bool) -> DraftClose {
    if label == "main" && tray_ready {
        DraftClose::Hide
    } else if label == "compose" {
        DraftClose::AskPage
    } else if label == "main" {
        DraftClose::FlushThenDestroy
    } else {
        DraftClose::Leave
    }
}

/// Ask the page to write open drafts, then optionally invoke a command.
/// A command is invoked once, or after 12s if the save does not finish.
/// The Omarchy bar widget's click. Hidden: show it, which Hyprland does on
/// the workspace in front. Showing on the workspace in front: hide it, as
/// closing it does. Showing on another workspace: go there.
fn toggle_main(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        tray::show_main(app);
        return;
    }
    let in_front = match omarchy::main_window_place() {
        Some(place) if !place.in_front => {
            if !omarchy::focus_window(&place.address) {
                tray::show_main(app);
            }
            return;
        }
        Some(_) => true,
        // Not Hyprland, or it could not be asked: go by focus instead.
        None => window.is_focused().unwrap_or(false),
    };
    if in_front {
        let _ = window.hide();
        let _ = window.eval(flush_drafts_script(""));
    } else {
        tray::show_main(app);
    }
}

fn flush_drafts_script(then_command: &str) -> String {
    let arm = !then_command.is_empty();
    let invoke = if arm {
        format!("internals.invoke({then_command:?});")
    } else {
        String::new()
    };
    let timeout = if arm { "setTimeout(finish,12000);" } else { "" };
    format!(
        "(function(){{if(window.__draftShutdown)return;if({arm})window.__draftShutdown=true;\
         var pending=(window.flushOpenDrafts&&window.flushOpenDrafts())||Promise.resolve();\
         var ran=false;var finish=function(){{if(ran)return;ran=true;var internals=window.__TAURI_INTERNALS__;\
         if(!internals||!internals.invoke)return;{invoke}}};\
         Promise.resolve(pending).then(finish,finish);{timeout}}})();"
    )
}

/// Let the compose page ask what to do with the draft. Once the page closes
/// the window itself (after Send, Save or Discard), or if it cannot ask,
/// write open drafts and close, as before.
fn ask_close_script() -> String {
    format!(
        "(function(){{if(!window.__composeClosing&&typeof window.askCloseCompose==='function'){{try{{window.askCloseCompose();return;}}catch(e){{}}}}{}}})();",
        flush_drafts_script("plugin:window|destroy")
    )
}

fn flush_window_drafts(window: &tauri::Window, then_command: &str) {
    let label = window.label().to_string();
    if let Some(page) = window.get_webview_window(&label) {
        let _ = page.eval(flush_drafts_script(then_command));
    }
}

fn request_quit_after_drafts(app: &tauri::AppHandle, code: i32) {
    QUIT_CODE.store(code, Ordering::SeqCst);
    if QUIT_AFTER_DRAFTS.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let script = flush_drafts_script("finish_quit");
        let windows = app.webview_windows();
        if windows.is_empty() {
            app.exit(QUIT_CODE.load(Ordering::SeqCst));
            return;
        }
        for window in windows.values() {
            let _ = window.eval(&script);
        }
        // The page calls finish_quit when the save returns. If it never
        // does, quit anyway so a stuck draft cannot trap the process.
        std::thread::sleep(std::time::Duration::from_secs(15));
        app.exit(QUIT_CODE.load(Ordering::SeqCst));
    });
}

#[cfg(test)]
mod tests {
    use super::{
        app_page, remember_picked_folder, take_picked_folder,
        assist_window_query, compose_window_query, draft_close, ask_close_script, read_window_query, read_window_title, file_id_from_body, flush_drafts_script, folder_id_from_body, message_id_from_body,
        omit_message_bodies, reconcile_is_due, reported_email, DraftClose,
    };

    #[test]
    fn a_mailbox_cannot_claim_another_signed_in_account() {
        let signed = vec!["kai@timberworks.example".to_string(), "new@maplehill.example".to_string()];
        // The tenant says its new mailbox is Kai's: Kai's cache stays Kai's.
        assert_eq!(reported_email("Kai@Timberworks.example", "new@maplehill.example", &signed), "new@maplehill.example");
        // A real primary address that differs from the sign-in name is kept.
        assert_eq!(reported_email("ann@maplehill.example", "a.smith@maplehill.example", &signed), "ann@maplehill.example");
        assert_eq!(reported_email("", "new@maplehill.example", &signed), "new@maplehill.example");
        assert_eq!(reported_email("x@y.example", "", &signed), "x@y.example");
    }
    use crate::graph::LiveMessage;

    #[test]
    fn a_removal_the_server_still_lists_is_kept() {
        let removed = vec!["a".to_string(), "b".to_string(), "c".to_string()];
        let server = vec!["b".to_string(), "z".to_string()];
        assert_eq!(super::filter_removals(removed, &server), vec!["a", "c"]);
        assert!(super::filter_removals(Vec::new(), &server).is_empty());
    }

    #[test]
    fn a_current_thread_is_filled_once_in_a_while_and_a_few_per_sync() {
        let now = std::time::Instant::now();
        let many: Vec<String> = (0..15).map(|n| format!("t-cap-{n}")).collect();
        let first = super::threads_due("cap@example.com", &many, now);
        assert_eq!(first.len(), super::THREADS_PER_SYNC);
        assert_eq!(first[0], "t-cap-0", "newest first, in the order given");
        let again = super::threads_due("cap@example.com", &many, now);
        assert_eq!(again, vec!["t-cap-10", "t-cap-11", "t-cap-12", "t-cap-13", "t-cap-14"], "the rest on the next sync");
        assert!(super::threads_due("cap@example.com", &many, now).is_empty(), "not again within ten minutes");
        let later = now + super::THREAD_RECACHE + std::time::Duration::from_secs(1);
        assert_eq!(super::threads_due("cap@example.com", &many, later).len(), super::THREADS_PER_SYNC, "after ten minutes, due again");
        let dup = vec!["t-dup".to_string(), "t-dup".to_string(), " ".to_string()];
        assert_eq!(super::threads_due("dup@example.com", &dup, now), vec!["t-dup"]);
    }

    #[test]
    fn gmail_reconcile_waits_an_hour() {
        let now = std::time::Instant::now();
        let recent = now.checked_sub(std::time::Duration::from_secs(59 * 60)).unwrap();
        let hour = now.checked_sub(std::time::Duration::from_secs(60 * 60)).unwrap();
        assert!(reconcile_is_due(None, now));
        assert!(!reconcile_is_due(Some(now), now));
        assert!(!reconcile_is_due(Some(recent), now));
        assert!(reconcile_is_due(Some(hour), now));
    }

    #[test]
    fn closing_writes_the_open_draft_before_the_window_goes() {
        assert_eq!(draft_close("main", true), DraftClose::Hide);
        assert_eq!(draft_close("main", false), DraftClose::FlushThenDestroy);
        assert_eq!(draft_close("compose", true), DraftClose::AskPage);
        assert_eq!(draft_close("compose", false), DraftClose::AskPage);
        let ask = ask_close_script();
        assert!(ask.contains("window.askCloseCompose()") && ask.contains("__composeClosing") && ask.contains("plugin:window|destroy"));
        assert_eq!(draft_close("assist", false), DraftClose::Leave);
        let hide = flush_drafts_script("");
        assert!(hide.contains("flushOpenDrafts"), "{hide}");
        assert!(!hide.contains("internals.invoke("), "{hide}");
        assert!(!hide.contains("setTimeout"), "{hide}");
        let close = flush_drafts_script("plugin:window|destroy");
        assert!(close.contains("internals.invoke(\"plugin:window|destroy\")"), "{close}");
        assert!(close.contains("setTimeout(finish,12000)"), "{close}");
        let quit = flush_drafts_script("finish_quit");
        assert!(quit.contains("internals.invoke(\"finish_quit\")"), "{quit}");
    }

    #[test]
    fn compose_window_query_accepts_new_and_reply() {
        assert_eq!(compose_window_query("compose=new").unwrap(), "compose=new");
        assert_eq!(
            compose_window_query("compose=reply&msg=AAMk%2Bid%2F%3D&d=99").unwrap(),
            "compose=reply&msg=AAMk%2Bid%2F%3D&d=99"
        );
        assert!(compose_window_query("compose=send").is_err());
        assert!(compose_window_query("compose=new&next=1").is_err());
        assert!(compose_window_query("http://evil").is_err());
        assert!(compose_window_query("compose=new&msg=../secret").is_err());
        assert!(compose_window_query("").is_err());
    }

    #[test]
    fn read_window_query_needs_one_message() {
        assert_eq!(
            read_window_query("read=1&msg=AAMk%2Bid%2F%3D&d=99").unwrap(),
            "read=1&msg=AAMk%2Bid%2F%3D&d=99"
        );
        assert_eq!(read_window_query("?msg=m3&read=1").unwrap(), "read=1&msg=m3");
        assert!(read_window_query("read=1").is_err());
        assert!(read_window_query("msg=m3").is_err());
        assert!(read_window_query("read=2&msg=m3").is_err());
        assert!(read_window_query("read=1&msg=m3&compose=new").is_err());
        assert!(read_window_query("read=1&msg=m3&msg=m4").is_err());
        assert!(read_window_query("read=1&msg=../secret").is_err());
        assert!(read_window_query("read=1&msg=a%3Cb").is_err());
        assert!(read_window_query("read=1&msg=m3&d=12x").is_err());
        assert!(read_window_query("http://evil").is_err());
        assert!(read_window_query("").is_err());
    }

    #[test]
    fn read_window_title_is_one_short_line() {
        assert_eq!(read_window_title(Some("  Kiln\nschedule\t ")), "Kiln schedule");
        assert_eq!(read_window_title(Some("")), "Message");
        assert_eq!(read_window_title(None), "Message");
        assert_eq!(read_window_title(Some(&"x".repeat(500))).chars().count(), 200);
    }

    #[test]
    fn assist_window_query_accepts_only_the_chat() {
        assert_eq!(assist_window_query("assist=1&owner=main").unwrap(), "assist=1&owner=main");
        assert_eq!(
            assist_window_query("?assist=1&owner=compose&d=99").unwrap(),
            "assist=1&owner=compose&d=99"
        );
        assert!(assist_window_query("assist=1").is_err());
        assert!(assist_window_query("assist=1&owner=other").is_err());
        assert!(assist_window_query("assist=1&owner=main&next=1").is_err());
        assert!(assist_window_query("http://evil").is_err());
        assert!(assist_window_query("").is_err());
    }

    #[test]
    fn folder_id_accepts_either_argument_name() {
        let camel = serde_json::json!({"folderId": "abc"});
        let snake = serde_json::json!({"folder_id": "abc"});
        let both = serde_json::json!({"folderId": "camel", "folder_id": "snake"});
        let blank = serde_json::json!({"folderId": "  ", "folder_id": "kept"});
        let missing = serde_json::json!({});
        assert_eq!(folder_id_from_body(&camel), "abc");
        let file = serde_json::json!({"messageId": "m", "fileId": "f", "message_id": "other", "file_id": "other"});
        assert_eq!(message_id_from_body(&file), "m");
        assert_eq!(file_id_from_body(&file), "f");
        let file_snake = serde_json::json!({"message_id": "m2", "file_id": "f2"});
        assert_eq!(message_id_from_body(&file_snake), "m2");
        assert_eq!(file_id_from_body(&file_snake), "f2");
        assert_eq!(folder_id_from_body(&snake), "abc");
        assert_eq!(folder_id_from_body(&both), "camel");
        assert_eq!(folder_id_from_body(&blank), "kept");
        assert_eq!(folder_id_from_body(&missing), "");
    }

    #[test]
    fn only_app_pages_stay_in_the_window() {
        assert!(app_page(&"tauri://localhost/index.html".parse().unwrap()));
        assert!(app_page(&"http://tauri.localhost/index.html?compose=new".parse().unwrap()));
        assert!(!app_page(&"https://evil.example/login".parse().unwrap()));
        assert!(!app_page(&"http://tauri.localhost.evil.example/".parse().unwrap()));
        assert!(!app_page(&"file:///etc/passwd".parse().unwrap()));
    }

    #[test]
    fn attachments_save_only_to_the_picked_folder() {
        let picked = std::env::temp_dir().join(format!("mailroom-pick-{}", std::process::id()));
        std::fs::create_dir_all(&picked).unwrap();
        let other = std::env::temp_dir();
        remember_picked_folder(&Some(picked.to_string_lossy().into_owned()));
        assert!(take_picked_folder(&other.to_string_lossy()).is_err());
        // A wrong guess spends the pick, so the page cannot keep trying.
        assert!(take_picked_folder(&picked.to_string_lossy()).is_err());
        remember_picked_folder(&Some(picked.to_string_lossy().into_owned()));
        assert!(take_picked_folder(&picked.to_string_lossy()).is_ok());
        assert!(take_picked_folder(&picked.to_string_lossy()).is_err());
        let _ = std::fs::remove_dir(&picked);
    }

    #[test]
    fn folders_are_listed_again_every_ten_minutes() {
        let now = std::time::Instant::now();
        assert!(super::listing_is_due(None, now));
        assert!(!super::listing_is_due(Some(now), now));
        assert!(!super::listing_is_due(Some(now), now + std::time::Duration::from_secs(9 * 60)));
        assert!(super::listing_is_due(Some(now), now + std::time::Duration::from_secs(10 * 60)));
        // A listing without the Inbox never replaces the cached tree.
        let folder = |key: &str| super::LiveFolder { id: key.into(), parent_id: String::new(), name: key.into(), key: key.into(), unread: 0, total: 0, depth: 0 };
        assert!(super::usable_listing(&[folder("drafts"), folder("inbox")]));
        assert!(!super::usable_listing(&[folder("drafts")]));
        assert!(!super::usable_listing(&[]));
    }

    #[test]
    fn the_last_server_counts_are_kept_per_folder() {
        assert_eq!(super::remembered_counts("counts@example.com", "in"), None);
        super::remember_counts("counts@example.com", "in", (3412, 90211));
        super::remember_counts("counts@example.com", "sent", (0, 12));
        assert_eq!(super::remembered_counts("counts@example.com", "in"), Some((3412, 90211)));
        assert_eq!(super::remembered_counts("other@example.com", "in"), None);
    }

    #[test]
    fn a_folder_has_one_anchor_walk_at_a_time() {
        let first = super::AnchorClaim::take("walk@example.com\nin").expect("the first claim");
        assert!(super::AnchorClaim::take("walk@example.com\nin").is_none(), "a second walk of the same folder");
        let other = super::AnchorClaim::take("walk@example.com\nsent");
        assert!(other.is_some(), "another folder is its own walk");
        drop(first);
        assert!(super::AnchorClaim::take("walk@example.com\nin").is_some(), "free again once the walk ends");
    }

    #[test]
    fn folder_results_leave_the_message_body_behind() {
        let mut messages = vec![LiveMessage {
            id: "m".into(),
            thread: "t".into(),
            subject: "Sent note".into(),
            from_name: "Ada".into(),
            from_email: "ada@example.com".into(),
            received: "2026-10-20T12:00:00Z".into(),
            preview: "Hello".into(),
            body_html: "<p>Hello</p>".into(),
            unread: false,
            flagged: false,
            has_attachments: false,
            files: vec![],
            to: vec![],
            cc: vec![],
            bcc: vec![],
            reply_to: vec![],
            categories: vec![],
            importance: String::new(),
            invite: false,
            focus: String::new(),
            size: 0,
            due: String::new(),
        }];
        omit_message_bodies(&mut messages);
        assert!(messages[0].body_html.is_empty());
        assert_eq!(messages[0].subject, "Sent note");
        assert_eq!(messages[0].preview, "Hello");
    }

    #[test]
    fn blocking_http_is_safe_on_the_background_pool() {
        let joined = tauri::async_runtime::block_on(async {
            tauri::async_runtime::spawn_blocking(|| {
                reqwest::blocking::Client::builder()
                    .timeout(std::time::Duration::from_millis(300))
                    .connect_timeout(std::time::Duration::from_millis(300))
                    .build()
                    .expect("client")
                    .get("http://127.0.0.1:9")
                    .send()
            })
            .await
        });
        let response = joined.expect("background http panicked");
        assert!(response.is_err());
    }
}

#[cfg(test)]
mod zoom_tests {
    use super::zoom_factor;

    #[test]
    fn zoom_stays_between_80_and_200_percent() {
        assert_eq!(zoom_factor(125), 1.25);
        assert_eq!(zoom_factor(0), 0.8);
        assert_eq!(zoom_factor(u32::MAX), 2.0);
    }
}

#[cfg(test)]
mod picture_tests {
    use super::picture_kind;

    #[test]
    fn only_real_pictures_are_saved_or_copied() {
        let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
        assert_eq!(picture_kind(png).unwrap(), "image/png");
        assert_eq!(picture_kind(b"\xff\xd8\xff\xe0JFIF").unwrap(), "image/jpeg");
        assert_eq!(picture_kind(b"GIF89a....").unwrap(), "image/gif");
        assert_eq!(picture_kind(b"RIFF\0\0\0\0WEBPVP8 ").unwrap(), "image/webp");
        assert_eq!(picture_kind(b"BM....").unwrap(), "image/bmp");
        // Markup, scripts and programs are not pictures, whatever the page says.
        for bad in [&b"<svg onload=alert(1)>"[..], b"#!/bin/sh\nrm -rf ~", b"\x7fELF\x02\x01", b"<html>"] {
            assert!(picture_kind(bad).is_err());
        }
        assert!(picture_kind(&vec![0u8; 36 * 1024 * 1024 + 1]).is_err(), "too large");
    }
}

/// Recipient names keyed by lower-case address, whatever case the page used.
fn lower_keys(names: std::collections::HashMap<String, String>) -> std::collections::HashMap<String, String> {
    names.into_iter().map(|(address, name)| (address.trim().to_ascii_lowercase(), name)).collect()
}

/// Mail waiting to go at a set time (Microsoft only: Gmail has none).
#[tauri::command]
async fn scheduled_sends(email: String) -> Result<Vec<compose::Scheduled>, String> {
    in_background(move || {
        if auth::is_google(email.trim()) {
            return Ok(Vec::new());
        }
        compose::scheduled_sends(email.trim())
    })
    .await
}

/// Stop a scheduled send; the message stays, as a draft. Returns its id.
#[tauri::command]
async fn cancel_scheduled(email: String, id: String) -> Result<String, String> {
    in_background(move || compose::cancel_scheduled(email.trim(), &id)).await
}
