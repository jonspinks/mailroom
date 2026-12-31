use crate::auth;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const MESSAGE_SELECT: &str = "id,conversationId,subject,from,toRecipients,ccRecipients,bccRecipients,replyTo,receivedDateTime,bodyPreview,isRead,flag,body,hasAttachments,categories,importance,inferenceClassification";
/// A folder fill. The letter is fetched when it is opened. `bodyPreview` is
/// the list line, and the attachment expand still names the files.
const LIST_SELECT: &str = "id,conversationId,subject,from,toRecipients,ccRecipients,bccRecipients,replyTo,receivedDateTime,bodyPreview,isRead,flag,hasAttachments,categories,importance,inferenceClassification";
/// The anchor walk only wants the delta link. Graph keeps `$select` on that
/// link, but the pages themselves are thrown away, so they omit the body.
const ANCHOR_SELECT: &str = LIST_SELECT;
const ATTACHMENT_SELECT: &str = "id,name,contentType,size,isInline";
const MAX_ATTACHMENT_BYTES: usize = 32 * 1024 * 1024;
const FOLDER_SELECT: &str =
    "id,displayName,parentFolderId,childFolderCount,unreadItemCount,totalItemCount,isHidden";
const WELL_KNOWN_FOLDERS: [&str; 6] = ["inbox", "drafts", "outbox", "sentitems", "archive", "deleteditems"];
const MAX_FOLDER_DEPTH: i64 = 4;
const MAX_FOLDER_PAGES: usize = 8;
const MAIL_PAGE: usize = 100;
const MAIL_SYNC_PAGES: usize = 25;
const CALENDAR_LIST_PAGES: usize = 4;
const CALENDAR_EVENT_PAGES: usize = 20;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LiveFile {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub content_type: String,
    #[serde(default)]
    pub size: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LivePerson {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveMessage {
    pub id: String,
    pub thread: String,
    pub subject: String,
    pub from_name: String,
    pub from_email: String,
    pub received: String,
    pub preview: String,
    pub body_html: String,
    pub unread: bool,
    pub flagged: bool,
    pub has_attachments: bool,
    #[serde(default)]
    pub files: Vec<LiveFile>,
    #[serde(default)]
    pub to: Vec<LivePerson>,
    #[serde(default)]
    pub cc: Vec<LivePerson>,
    #[serde(default)]
    pub bcc: Vec<LivePerson>,
    /// Reply-To, when the sender set one.
    #[serde(default)]
    pub reply_to: Vec<LivePerson>,
    /// Outlook category names on the message.
    #[serde(default)]
    pub categories: Vec<String>,
    /// "high" or "low"; empty when normal.
    #[serde(default)]
    pub importance: String,
    /// A meeting invite, update or cancellation.
    #[serde(default)]
    pub invite: bool,
    /// Focused Inbox: "focused" or "other"; empty when not said.
    #[serde(default)]
    pub focus: String,
    /// The message's size in bytes, as the server counts it; 0 when not known.
    #[serde(default)]
    pub size: i64,
    /// A flag's due date (YYYY-MM-DD); empty without one.
    #[serde(default)]
    pub due: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MailSearchHit {
    #[serde(flatten)]
    pub message: LiveMessage,
    pub parent_folder_id: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MailSearchPage {
    pub messages: Vec<MailSearchHit>,
    pub next_link: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveFolder {
    pub id: String,
    pub parent_id: String,
    pub name: String,
    pub key: String,
    pub unread: i64,
    pub total: i64,
    pub depth: i64,
}

pub fn folder_key(well_known: &str, id: &str) -> String {
    match well_known.trim().to_ascii_lowercase().as_str() {
        "inbox" => "inbox".into(),
        "drafts" => "drafts".into(),
        "outbox" => "outbox".into(),
        "sentitems" => "sent".into(),
        "archive" => "archive".into(),
        "deleteditems" => "trash".into(),
        _ => id.to_string(),
    }
}

pub fn fetch_mailbox(email: &str, since: &str) -> Result<(String, String, Vec<LiveFolder>, Vec<LiveMessage>), String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let me = graph_get(
        &client,
        &token,
        "https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName",
    )?;
    let name = me["displayName"].as_str().unwrap_or("").to_string();
    let email = me["mail"]
        .as_str()
        .filter(|value| !value.is_empty())
        .or_else(|| me["userPrincipalName"].as_str())
        .unwrap_or("")
        .to_string();
    let folders = list_folders(&client, &token)?;
    let inbox_id = folders
        .iter()
        .find(|folder| folder.key == "inbox")
        .map(|folder| folder.id.as_str())
        .unwrap_or("inbox");
    let messages = messages_in(&client, &token, inbox_id, since)?;
    Ok((name, email, folders, messages))
}

/// The folder tree alone, for the periodic re-listing: folders made, renamed
/// or removed elsewhere, with the server's counts.
pub fn fetch_folders(email: &str) -> Result<Vec<LiveFolder>, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    list_folders(&client, &token)
}

pub fn folder_counts_url(folder_id: &str) -> Result<String, String> {
    let id = folder_id.trim();
    if id.is_empty() {
        return Err("Choose a folder.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/mailFolders/{}?$select=unreadItemCount,totalItemCount",
        path_segment(id)
    ))
}

fn folder_counts_from(value: &serde_json::Value) -> Option<(i64, i64)> {
    let unread = value.get("unreadItemCount")?.as_i64()?;
    let total = value.get("totalItemCount")?.as_i64()?;
    Some((unread.max(0), total.max(0)))
}

/// One folder's unread and total, as the server counts them. The cache holds
/// only the sync window, so its own row counts run low.
pub fn fetch_folder_counts(email: &str, folder_id: &str) -> Result<(i64, i64), String> {
    let url = folder_counts_url(folder_id)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    folder_counts_from(&graph_get(&client, &token, &url)?).ok_or_else(|| "Graph sent an unreadable response.".to_string())
}

pub fn fetch_folder(email: &str, folder_id: &str, since: &str) -> Result<Vec<LiveMessage>, String> {
    let id = folder_id.trim();
    if id.is_empty() {
        return Err("Choose a folder.".into());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    messages_in(&client, &token, id, since)
}

/// Microsoft lets an app have only four requests in flight on one mailbox
/// and answers the rest 429 "MailboxConcurrency" (2026-10-26: clicking down
/// an Unread list fires several reads per message). Every Graph call goes
/// out through here: at most three at once per signed-in token, and a
/// throttled or busy (429/503) call waits as Graph's Retry-After says, up to
/// 10 s, and tries again, twice.
pub(crate) trait SendGraph {
    fn send_graph(self, token: &str) -> reqwest::Result<reqwest::blocking::Response>;
}

impl SendGraph for reqwest::blocking::RequestBuilder {
    fn send_graph(self, token: &str) -> reqwest::Result<reqwest::blocking::Response> {
        let _slot = MailboxSlot::take(token);
        // A 429 was refused before Graph did anything, so any call may go
        // again. A 503 may come after the work was done (send_mail treats a
        // 5xx as "may have been sent"), so only a call that is safe to repeat
        // goes again on one: never a POST, which could send a message or
        // create an event twice.
        let repeatable = self
            .try_clone()
            .and_then(|copy| copy.build().ok())
            .is_some_and(|built| repeatable_method(built.method()));
        let mut request = self;
        let mut attempt = 0;
        loop {
            let again = request.try_clone();
            let response = request.send()?;
            let status = response.status().as_u16();
            let throttled = status == 429 || (status == 503 && repeatable);
            match again {
                Some(next) if throttled && attempt < 2 => {
                    let wait = retry_after(response.headers()).unwrap_or(1 << attempt).min(10);
                    drop(response);
                    std::thread::sleep(std::time::Duration::from_secs(wait));
                    request = next;
                    attempt += 1;
                }
                _ => return Ok(response),
            }
        }
    }
}

const MAILBOX_SLOTS: usize = 3;

static SLOTS: std::sync::Mutex<Option<HashMap<String, usize>>> = std::sync::Mutex::new(None);
static SLOT_FREED: std::sync::Condvar = std::sync::Condvar::new();

/// One of a mailbox's request slots, given back when dropped.
struct MailboxSlot(String);

impl MailboxSlot {
    fn take(token: &str) -> MailboxSlot {
        let key = token.to_string();
        let mut slots = SLOTS.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            let busy = slots.get_or_insert_with(HashMap::new).get(&key).copied().unwrap_or(0);
            if busy < MAILBOX_SLOTS {
                slots.get_or_insert_with(HashMap::new).insert(key.clone(), busy + 1);
                return MailboxSlot(key);
            }
            slots = SLOT_FREED.wait(slots).unwrap_or_else(|e| e.into_inner());
        }
    }
}

impl Drop for MailboxSlot {
    fn drop(&mut self) {
        let mut slots = SLOTS.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(map) = slots.as_mut() {
            match map.get(&self.0).copied() {
                Some(n) if n > 1 => {
                    map.insert(self.0.clone(), n - 1);
                }
                _ => {
                    map.remove(&self.0);
                }
            }
        }
        SLOT_FREED.notify_all();
    }
}

/// Run `work` three at a time, in the order given. A mailbox allows three
/// Graph calls at once; a fourth waits.
pub(crate) fn by_threes<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let mut out = Vec::with_capacity(items.len());
    for chunk in items.chunks(3) {
        let part = std::thread::scope(|scope| {
            let handles: Vec<_> = chunk.iter().map(|item| scope.spawn(|| work(item))).collect();
            handles.into_iter().map(|handle| handle.join().expect("a calendar read panicked")).collect::<Vec<_>>()
        });
        out.extend(part);
    }
    out
}

fn repeatable_method(method: &reqwest::Method) -> bool {
    use reqwest::Method;
    [Method::GET, Method::HEAD, Method::PUT, Method::DELETE, Method::OPTIONS].contains(method)
}

/// Graph's Retry-After, in whole seconds.
fn retry_after(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    headers.get(reqwest::header::RETRY_AFTER)?.to_str().ok()?.trim().parse().ok()
}

/// One client for the whole app, so calls share its open connections: a new
/// client per call paid a TLS handshake every time. A clone is a handle to
/// the same pool. Idle connections are dropped before the servers' own idle
/// timeouts would close them under a request.
pub(crate) fn http_client() -> Result<reqwest::blocking::Client, String> {
    static CLIENT: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client.clone());
    }
    let built = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .connect_timeout(std::time::Duration::from_secs(10))
        .pool_idle_timeout(std::time::Duration::from_secs(90))
        .build()
        .map_err(|err| err.to_string())?;
    Ok(CLIENT.get_or_init(|| built).clone())
}

/// How long a body of this size may take. The shared client stops at 45s,
/// which cuts a large send or download on a slow link (#297). A minute, plus
/// the bytes at 50 kB/s, and never more than 20 minutes.
pub(crate) fn transfer_timeout(bytes: u64) -> std::time::Duration {
    let secs = 60 + bytes / 50_000;
    std::time::Duration::from_secs(secs.min(20 * 60))
}

fn list_folders(client: &reqwest::blocking::Client, token: &str) -> Result<Vec<LiveFolder>, String> {
    let known = well_known_ids(client, token)?;
    let start = format!("https://graph.microsoft.com/v1.0/me/mailFolders?$top=50&$select={FOLDER_SELECT}");
    let mut folders = collect_tree(
        |url| graph_get(client, token, url),
        &start,
        |id| {
            format!(
                "https://graph.microsoft.com/v1.0/me/mailFolders/{}/childFolders?$top=50&$select={FOLDER_SELECT}",
                path_segment(id)
            )
        },
    )?;
    apply_well_known_keys(&mut folders, &known);
    Ok(folders)
}

fn well_known_url(name: &str) -> String {
    format!("https://graph.microsoft.com/v1.0/me/mailFolders/{name}?$select=id")
}

fn well_known_ids(
    client: &reqwest::blocking::Client,
    token: &str,
) -> Result<HashMap<String, String>, String> {
    let mut known = HashMap::new();
    for name in WELL_KNOWN_FOLDERS {
        match graph_get(client, token, &well_known_url(name)) {
            Ok(value) => remember_well_known(&mut known, name, &value),
            Err(err) if folder_is_missing(&err) => {}
            Err(err) => return Err(err),
        }
    }
    Ok(known)
}

fn folder_is_missing(err: &str) -> bool {
    err.starts_with("Graph refused the request (404")
}

fn remember_well_known(known: &mut HashMap<String, String>, name: &str, value: &serde_json::Value) {
    let Some(id) = value.get("id").and_then(|item| item.as_str()).map(str::trim) else {
        return;
    };
    if id.is_empty() {
        return;
    }
    known.insert(id.to_string(), name.to_string());
}

fn apply_well_known_keys(folders: &mut [LiveFolder], known: &HashMap<String, String>) {
    for folder in folders {
        if let Some(name) = known.get(&folder.id) {
            folder.key = folder_key(name, &folder.id);
        }
    }
}

pub fn messages_url(folder_id: &str, since: &str) -> Result<String, String> {
    let stamp = sync_stamp(since)?;
    let mut url = format!(
        "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages?$top={MAIL_PAGE}&$select={LIST_SELECT}",
        path_segment(folder_id)
    );
    if let Some(stamp) = stamp {
        url.push_str("&$orderby=receivedDateTime%20desc&$filter=");
        url.push_str(&path_segment(&format!("receivedDateTime ge {stamp}")));
    }
    url.push_str("&$expand=attachments($select=");
    url.push_str(ATTACHMENT_SELECT);
    url.push(')');
    Ok(url)
}

/// New mail since a moment, in every folder (#174). The Inbox sync never sees
/// mail a rule moved elsewhere; the alert list still wants to hear of it.
/// Only read, never stored. The newest 25 are plenty between two checks.
pub const RECENT_PAGE: usize = 25;

pub fn recent_mail_url(since: &str) -> Result<String, String> {
    let since = since.trim();
    if !valid_sync_stamp(since) {
        return Err("Choose a time.".into());
    }
    let mut url = format!(
        "https://graph.microsoft.com/v1.0/me/messages?$top={RECENT_PAGE}&$select={LIST_SELECT},parentFolderId&$orderby=receivedDateTime%20desc&$filter="
    );
    url.push_str(&path_segment(&format!("receivedDateTime gt {since}")));
    Ok(url)
}

pub fn recent_mail(email: &str, since: &str) -> Result<Vec<MailSearchHit>, String> {
    let url = recent_mail_url(since)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let value = graph_get(&client, &token, &url)?;
    Ok(value["value"].as_array().into_iter().flatten().cloned().filter_map(hit_from).collect())
}

/// Mail that @-mentions the owner, newest first. Microsoft has this only in
/// its preview (beta) API, which can change or go: nothing else depends on
/// the answer, and the page carries on without the marks when it fails.
pub const MENTION_PAGE: usize = 500;

pub fn mentioned_mail_url(since: &str) -> Result<String, String> {
    let since = sync_stamp(since)?.unwrap_or("1970-01-01T00:00:00Z");
    // Graph wants what it sorts by to come first in the filter.
    let filter = path_segment(&format!("receivedDateTime ge {since} and mentionsPreview/isMentioned eq true"));
    Ok(format!(
        "https://graph.microsoft.com/beta/me/messages?$top={MENTION_PAGE}&$select=id&$orderby=receivedDateTime%20desc&$filter={filter}"
    ))
}

pub fn mentioned_mail(email: &str, since: &str) -> Result<Vec<String>, String> {
    let url = mentioned_mail_url(since)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    Ok(message_ids(&graph_get(&client, &token, &url)?))
}

fn message_ids(value: &serde_json::Value) -> Vec<String> {
    value["value"].as_array().into_iter().flatten().filter_map(|row| row["id"].as_str()).map(str::to_string).collect()
}

fn sync_stamp(since: &str) -> Result<Option<&str>, String> {
    let since = since.trim();
    if since.is_empty() {
        return Ok(None);
    }
    if !valid_sync_stamp(since) {
        return Err("Choose a sync window.".into());
    }
    Ok(Some(since))
}

fn valid_sync_stamp(since: &str) -> bool {
    let bytes = since.as_bytes();
    if bytes.len() < 20 || bytes.len() > 32 || !since.ends_with('Z') {
        return false;
    }
    bytes.iter().all(|byte| byte.is_ascii_digit() || matches!(byte, b'-' | b'T' | b':' | b'.' | b'Z'))
        && bytes.get(4) == Some(&b'-')
        && bytes.get(7) == Some(&b'-')
        && bytes.get(10) == Some(&b'T')
        && bytes.get(13) == Some(&b':')
        && bytes.get(16) == Some(&b':')
}

fn message_in_window(received: &str, stamp: &str) -> bool {
    let stamp = stamp.trim();
    if stamp.is_empty() {
        return true;
    }
    let got: String = received.chars().take(19).collect();
    let cut: String = stamp.chars().take(19).collect();
    got.len() >= 19 && cut.len() >= 19 && got >= cut
}

fn trusted_mail_link(url: &str) -> bool {
    if url.len() > 4096 || url.chars().any(|ch| ch.is_whitespace() || ch.is_control()) {
        return false;
    }
    let folder = url.starts_with("https://graph.microsoft.com/v1.0/me/mailFolders/")
        || url.starts_with("https://graph.microsoft.com/v1.0/me/mailFolders(");
    if !folder {
        return false;
    }
    let lower = url.to_ascii_lowercase();
    lower.contains("/messages") && !lower.contains("contentbytes")
}

fn messages_in(
    client: &reqwest::blocking::Client,
    token: &str,
    folder_id: &str,
    since: &str,
) -> Result<Vec<LiveMessage>, String> {
    let stamp = sync_stamp(since)?.unwrap_or("").to_string();
    let mut url = messages_url(folder_id, &stamp)?;
    let cap = MAIL_PAGE * MAIL_SYNC_PAGES;
    let mut out = Vec::new();
    let mut pages = 0usize;
    loop {
        if pages >= MAIL_SYNC_PAGES || out.len() >= cap {
            break;
        }
        if pages > 0 && !trusted_mail_link(&url) {
            break;
        }
        pages += 1;
        let page = graph_get(client, token, &url)?;
        let items = page["value"].as_array().cloned().unwrap_or_default();
        let mut older = false;
        for item in items {
            let Some(message) = parse_message(item) else { continue };
            if !message_in_window(&message.received, &stamp) {
                older = true;
                continue;
            }
            out.push(message);
            if out.len() >= cap {
                break;
            }
        }
        if older || out.len() >= cap {
            break;
        }
        let Some(next) = page.get("@odata.nextLink").and_then(|value| value.as_str()).filter(|next| !next.is_empty()) else {
            break;
        };
        url = next.to_string();
    }
    Ok(out)
}

fn collect_tree<F>(
    mut fetch: F,
    start: &str,
    mut child_url: impl FnMut(&str) -> String,
) -> Result<Vec<LiveFolder>, String>
where
    F: FnMut(&str) -> Result<serde_json::Value, String>,
{
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    walk(&mut fetch, &mut child_url, start, 0, &mut out, &mut seen)?;
    Ok(out)
}

fn walk<F>(
    fetch: &mut F,
    child_url: &mut dyn FnMut(&str) -> String,
    url: &str,
    depth: i64,
    out: &mut Vec<LiveFolder>,
    seen: &mut HashSet<String>,
) -> Result<(), String>
where
    F: FnMut(&str) -> Result<serde_json::Value, String>,
{
    if depth > MAX_FOLDER_DEPTH {
        return Ok(());
    }
    let mut next = Some(url.to_string());
    let mut pages = 0usize;
    while let Some(page_url) = next.take() {
        if pages >= MAX_FOLDER_PAGES {
            break;
        }
        pages += 1;
        let page = fetch(&page_url)?;
        let items = page.get("value").and_then(|value| value.as_array()).cloned().unwrap_or_default();
        for item in items {
            if item.get("isHidden").and_then(|value| value.as_bool()).unwrap_or(false) {
                continue;
            }
            let Some(folder) = folder_from_value(&item, depth) else {
                continue;
            };
            if !seen.insert(folder.id.clone()) {
                continue;
            }
            let has_children = item.get("childFolderCount").and_then(|value| value.as_i64()).unwrap_or(0) > 0;
            let id = folder.id.clone();
            out.push(folder);
            if has_children && depth < MAX_FOLDER_DEPTH {
                let nested = child_url(&id);
                walk(fetch, child_url, &nested, depth + 1, out, seen)?;
            }
        }
        next = page.get("@odata.nextLink").and_then(|value| value.as_str()).map(str::to_string);
    }
    Ok(())
}

fn folder_from_value(value: &serde_json::Value, depth: i64) -> Option<LiveFolder> {
    let id = value.get("id")?.as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let id = id.to_string();
    let well = value.get("wellKnownName").and_then(|item| item.as_str()).unwrap_or("");
    let name = value.get("displayName").and_then(|item| item.as_str()).unwrap_or("").trim();
    let name = if name.is_empty() { "Folder".to_string() } else { name.to_string() };
    Some(LiveFolder {
        parent_id: value.get("parentFolderId").and_then(|item| item.as_str()).unwrap_or("").to_string(),
        name,
        key: folder_key(well, &id),
        unread: value.get("unreadItemCount").and_then(|item| item.as_i64()).unwrap_or(0),
        total: value.get("totalItemCount").and_then(|item| item.as_i64()).unwrap_or(0),
        depth,
        id,
    })
}

pub(crate) fn path_segment(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

pub(crate) fn graph_get_pub(client: &reqwest::blocking::Client, token: &str, url: &str) -> Result<serde_json::Value, String> {
    graph_get(client, token, url)
}

fn graph_get(client: &reqwest::blocking::Client, token: &str, url: &str) -> Result<serde_json::Value, String> {
    graph_get_paged(client, token, url, None)
}

fn page_size_header(page_size: Option<usize>) -> Option<String> {
    page_size.map(|size| format!("odata.maxpagesize={size}"))
}

/// With a page size: Graph's delta pages are 10 messages unless asked.
fn graph_get_paged(client: &reqwest::blocking::Client, token: &str, url: &str, page_size: Option<usize>) -> Result<serde_json::Value, String> {
    graph_get_preferring(client, token, url, page_size_header(page_size))
}

fn graph_get_preferring(client: &reqwest::blocking::Client, token: &str, url: &str, prefer: Option<String>) -> Result<serde_json::Value, String> {
    let mut request = client.get(url).bearer_auth(token).header("Accept", "application/json");
    if let Some(prefer) = prefer {
        request = request.header("Prefer", prefer);
    }
    let response = request
        .send_graph(token)
        .map_err(|err| format!("Could not reach Microsoft Graph: {err}"))?;
    let status = response.status();
    let text = response.text().unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Graph refused the request ({status}). {}", clip(&text)));
    }
    serde_json::from_str(&text).map_err(|_| "Graph sent an unreadable response.".into())
}

fn parse_message(value: serde_json::Value) -> Option<LiveMessage> {
    let id = value["id"].as_str()?.to_string();
    let thread = value["conversationId"].as_str().unwrap_or(&id).to_string();
    let subject = value["subject"].as_str().unwrap_or("(No subject)").to_string();
    let from_name = value["from"]["emailAddress"]["name"].as_str().unwrap_or("").to_string();
    let from_email = value["from"]["emailAddress"]["address"].as_str().unwrap_or("").to_string();
    let received = value["receivedDateTime"].as_str().unwrap_or("").to_string();
    let preview = value["bodyPreview"].as_str().unwrap_or("").to_string();
    let content = value["body"]["content"].as_str().unwrap_or("").to_string();
    let kind = value["body"]["contentType"].as_str().unwrap_or("html");
    let body_html = if kind.eq_ignore_ascii_case("text") {
        text_to_html(&content)
    } else {
        content
    };
    let unread = !value["isRead"].as_bool().unwrap_or(true);
    let flag_status = value["flag"]["flagStatus"].as_str().unwrap_or("");
    let flagged = flag_status.eq_ignore_ascii_case("flagged");
    let files = value
        .get("attachments")
        .map(files_from_value)
        .unwrap_or_default();
    let has_attachments = value["hasAttachments"].as_bool().unwrap_or(false) || !files.is_empty();
    Some(LiveMessage {
        id,
        thread,
        subject,
        from_name,
        from_email,
        received,
        preview,
        body_html,
        unread,
        flagged,
        has_attachments,
        files,
        to: people_from(&value, "toRecipients"),
        cc: people_from(&value, "ccRecipients"),
        bcc: people_from(&value, "bccRecipients"),
        reply_to: people_from(&value, "replyTo"),
        categories: value["categories"]
            .as_array()
            .map(|list| list.iter().filter_map(|c| c.as_str()).take(25).map(String::from).collect())
            .unwrap_or_default(),
        importance: match value["importance"].as_str().unwrap_or("").to_ascii_lowercase().as_str() {
            "high" => "high".into(),
            "low" => "low".into(),
            _ => String::new(),
        },
        invite: value["@odata.type"].as_str().is_some_and(|kind| kind.starts_with("#microsoft.graph.eventMessage")),
        focus: match value["inferenceClassification"].as_str().unwrap_or("").to_ascii_lowercase().as_str() {
            "focused" => "focused".into(),
            "other" => "other".into(),
            _ => String::new(),
        },
        size: message_size(&value),
        due: if flagged { flag_due(&value["flag"]) } else { String::new() },
    })
}

/// PidTagMessageSize, asked for with `SIZE_EXPAND`.
const SIZE_PROPERTY: &str = "Integer 0x0E08";
const SIZE_EXPAND: &str = "singleValueExtendedProperties($filter=id eq 'Integer 0x0E08')";

fn message_size(value: &serde_json::Value) -> i64 {
    value["singleValueExtendedProperties"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|prop| prop["id"].as_str().is_some_and(|id| id.eq_ignore_ascii_case(SIZE_PROPERTY)))
        .and_then(|prop| prop["value"].as_str())
        .and_then(|text| text.trim().parse::<i64>().ok())
        .filter(|size| *size > 0)
        .unwrap_or(0)
}

/// The day a flag is due. Graph gives a local date and time with its zone;
/// a due date is a day, so the day is kept as written.
fn flag_due(flag: &serde_json::Value) -> String {
    let text = flag["dueDateTime"]["dateTime"].as_str().unwrap_or("").trim();
    let day = text.get(..10).unwrap_or("");
    let bytes = day.as_bytes();
    if day.len() == 10 && bytes[4] == b'-' && bytes[7] == b'-' && day.bytes().all(|b| b.is_ascii_digit() || b == b'-') {
        day.to_string()
    } else {
        String::new()
    }
}

/// Sizes of the newest messages in a folder, for sorting by size (#121).
/// The sync leaves size out, so this walks the folder's list once, 100 a
/// page, newest first, up to `limit` messages.
pub fn folder_sizes(email: &str, folder_id: &str, limit: usize) -> Result<Vec<(String, i64)>, String> {
    let id = folder_id.trim();
    if id.is_empty() {
        return Err("Choose a folder.".into());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let mut url = format!(
        "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages?$select=id&$orderby=receivedDateTime%20desc&$top=100&$expand={}",
        path_segment(id),
        path_segment(SIZE_EXPAND)
    );
    let mut out = Vec::new();
    for _ in 0..limit.div_ceil(100).max(1) {
        let page = graph_get(&client, &token, &url)?;
        for row in page["value"].as_array().into_iter().flatten() {
            if let Some(id) = row["id"].as_str() {
                let size = message_size(row);
                if size > 0 {
                    out.push((id.to_string(), size));
                }
            }
        }
        match page["@odata.nextLink"].as_str() {
            Some(next) if out.len() < limit && next.starts_with("https://graph.microsoft.com/") => url = next.to_string(),
            _ => break,
        }
    }
    Ok(out)
}

#[derive(Clone)]
pub struct MailDelta {
    pub removed: Vec<String>,
    pub changed: Vec<LiveMessage>,
    /// Changes Graph sent as only the fields that moved.
    pub patched: Vec<MessagePatch>,
    pub link: String,
}

/// A message change from mail delta that carries only some fields (a read,
/// flag or category change). Graph does this once the delta has a
/// receivedDateTime filter. Each field is set only when Graph sent it, so the
/// cache keeps the rest.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MessagePatch {
    pub id: String,
    pub subject: Option<String>,
    pub unread: Option<bool>,
    pub flagged: Option<bool>,
    pub categories: Option<Vec<String>>,
    pub importance: Option<String>,
    pub focus: Option<String>,
    /// The flag's due date when the flag changed; empty when it has none.
    pub due: Option<String>,
}

#[derive(Clone)]
pub struct DeltaPage {
    pub removed: Vec<String>,
    pub changed: Vec<LiveMessage>,
    pub patched: Vec<MessagePatch>,
    pub next_link: String,
    pub delta_link: String,
}

#[cfg(test)]
pub fn latest_delta_url(folder_id: &str) -> Result<String, String> {
    let id = folder_id.trim();
    if id.is_empty() {
        return Err("Choose a folder.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages/delta?$deltatoken=latest&$select={MESSAGE_SELECT}",
        path_segment(id)
    ))
}

/// A delta over the sync window: mail received since `since`. Graph's mail
/// delta takes only this filter, and the link it ends with keeps it, so the
/// first round walks the cached window (about the cached count), not years
/// of a busy Inbox. With no window, from now on. (Kept for its tests.)
#[cfg(test)]
pub fn window_delta_url(folder_id: &str, since: &str) -> Result<String, String> {
    delta_url(folder_id, since, MESSAGE_SELECT)
}

/// Same window as `window_delta_url`, without message bodies. Used only to
/// obtain a delta link. Later syncs still store a body when the message is
/// opened, or when a delta row already carries one.
pub fn anchor_delta_url(folder_id: &str, since: &str) -> Result<String, String> {
    delta_url(folder_id, since, ANCHOR_SELECT)
}

fn delta_url(folder_id: &str, since: &str, select: &str) -> Result<String, String> {
    let Some(stamp) = sync_stamp(since)? else {
        let id = folder_id.trim();
        if id.is_empty() {
            return Err("Choose a folder.".into());
        }
        return Ok(format!(
            "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages/delta?$deltatoken=latest&$select={select}",
            path_segment(id)
        ));
    };
    let id = folder_id.trim();
    if id.is_empty() {
        return Err("Choose a folder.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages/delta?$filter={}&$select={select}",
        path_segment(id),
        path_segment(&format!("receivedDateTime ge {stamp}"))
    ))
}

/// The HTML of one message. Used when the cache has the header but not the body.
pub fn fetch_message_body(token: &str, id: &str) -> Result<String, String> {
    let id = id.trim();
    if id.is_empty() {
        return Err("That message is not there.".into());
    }
    let url = format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}?$select=body",
        path_segment(id)
    );
    let client = http_client()?;
    let value = graph_get(&client, token, &url)?;
    let content = value["body"]["content"].as_str().unwrap_or("").to_string();
    let kind = value["body"]["contentType"].as_str().unwrap_or("html");
    if kind.eq_ignore_ascii_case("text") {
        Ok(text_to_html(&content))
    } else {
        Ok(content)
    }
}

pub fn trusted_delta_link(url: &str) -> bool {
    const MAX_LEN: usize = 16384;
    if url.len() > MAX_LEN || url.len() < 16 {
        return false;
    }
    if url.chars().any(|ch| ch.is_whitespace() || ch.is_control()) {
        return false;
    }
    if !url.starts_with("https://graph.microsoft.com/") {
        return false;
    }
    let path = url.split('?').next().unwrap_or(url);
    let lower_path = path.to_ascii_lowercase();
    if !lower_path.contains("/messages/delta") {
        return false;
    }
    !url.to_ascii_lowercase().contains("contentbytes")
}

pub fn overlap_stamp(received: &str) -> Option<String> {
    let received = received.trim();
    let year: i32 = received.get(0..4)?.parse().ok()?;
    let month: u32 = received.get(5..7)?.parse().ok()?;
    let day: u32 = received.get(8..10)?.parse().ok()?;
    if year < 1 || received.as_bytes().get(4) != Some(&b'-') || received.as_bytes().get(7) != Some(&b'-') {
        return None;
    }
    if !(1..=12).contains(&month) || day == 0 || day > days_in_month(year, month) {
        return None;
    }
    let rest = received.get(10..)?;
    if !rest.starts_with('T') {
        return None;
    }
    let (year, month, day) = previous_day(year, month, day)?;
    let stamp = format!("{year:04}-{month:02}-{day:02}{rest}");
    if valid_sync_stamp(&stamp) { Some(stamp) } else { None }
}

pub(crate) fn previous_day(year: i32, month: u32, day: u32) -> Option<(i32, u32, u32)> {
    if day > 1 {
        return Some((year, month, day - 1));
    }
    if month > 1 {
        let month = month - 1;
        return Some((year, month, days_in_month(year, month)));
    }
    if year <= 1 {
        return None;
    }
    Some((year - 1, 12, 31))
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap(year) => 29,
        2 => 28,
        _ => 0,
    }
}

fn is_leap(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

pub fn parse_delta_page(value: &serde_json::Value) -> DeltaPage {
    let mut removed = Vec::new();
    let mut changed = Vec::new();
    let mut patched = Vec::new();
    if let Some(items) = value.get("value").and_then(|item| item.as_array()) {
        for item in items {
            if item.get("@removed").is_some() {
                if let Some(id) = item.get("id").and_then(|id| id.as_str()).map(str::trim).filter(|id| !id.is_empty()) {
                    removed.push(id.to_string());
                }
                continue;
            }
            // Every full row has receivedDateTime (it is selected and never
            // changes); a row without it is only the fields that moved.
            if item.get("receivedDateTime").is_none() {
                if let Some(patch) = parse_patch(item) {
                    patched.push(patch);
                }
                continue;
            }
            if let Some(message) = parse_message(item.clone()) {
                changed.push(message);
            }
        }
    }
    let next_link = value.get("@odata.nextLink").and_then(|item| item.as_str()).unwrap_or("");
    let delta_link = value.get("@odata.deltaLink").and_then(|item| item.as_str()).unwrap_or("");
    DeltaPage {
        removed,
        changed,
        patched,
        next_link: if trusted_delta_link(next_link) { next_link.to_string() } else { String::new() },
        delta_link: if trusted_delta_link(delta_link) { delta_link.to_string() } else { String::new() },
    }
}

fn parse_patch(value: &serde_json::Value) -> Option<MessagePatch> {
    let id = value.get("id")?.as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let level = |text: &str, keep: [&str; 2]| {
        let text = text.to_ascii_lowercase();
        if keep.contains(&text.as_str()) { text } else { String::new() }
    };
    Some(MessagePatch {
        id: id.to_string(),
        subject: value.get("subject").map(|s| s.as_str().unwrap_or("").to_string())
            .map(|s| if s.is_empty() { "(No subject)".into() } else { s }),
        unread: value.get("isRead").and_then(|v| v.as_bool()).map(|read| !read),
        flagged: value.get("flag").map(|f| f["flagStatus"].as_str().unwrap_or("").eq_ignore_ascii_case("flagged")),
        categories: value.get("categories").map(|list| {
            list.as_array()
                .map(|list| list.iter().filter_map(|c| c.as_str()).take(25).map(String::from).collect())
                .unwrap_or_default()
        }),
        importance: value.get("importance").map(|v| level(v.as_str().unwrap_or(""), ["high", "low"])),
        focus: value.get("inferenceClassification").map(|v| level(v.as_str().unwrap_or(""), ["focused", "other"])),
        due: value.get("flag").map(flag_due),
    })
}

pub fn delta_gone(err: &str) -> bool {
    crate::errors::refusal_status(err) == Some(410)
}

fn delta_error(err: String) -> String {
    const REFUSED: &str = "Graph refused the request (";
    if let Some(start) = err.find(REFUSED) {
        let rest = &err[start..];
        if let Some(end) = rest.find(')') {
            let mut head = rest[..=end].to_string();
            if !head.ends_with('.') {
                head.push('.');
            }
            return head;
        }
    }
    if err.starts_with("Could not reach Microsoft Graph") {
        return "Could not reach Microsoft Graph.".into();
    }
    if err.starts_with("Graph sent an unreadable") {
        return "Graph sent an unreadable response.".into();
    }
    "Could not catch up on mail.".into()
}

/// Rows a catch-up page may carry. A day's changes then come in a page or
/// two, not one request for every ten messages.
const DELTA_PAGE_SIZE: usize = 100;

pub fn pull_mail_delta(token: &str, start: &str) -> Result<MailDelta, String> {
    if !trusted_delta_link(start) {
        return Err("The mail sync link was not accepted.".into());
    }
    let client = http_client()?;
    let cap = MAIL_PAGE * MAIL_SYNC_PAGES;
    let mut url = start.to_string();
    let mut removed = Vec::new();
    let mut changed = Vec::new();
    let mut patched = Vec::new();
    let mut pages = 0usize;
    loop {
        if pages >= MAIL_SYNC_PAGES {
            return Ok(MailDelta { removed, changed, patched, link: url });
        }
        if pages > 0 && !trusted_delta_link(&url) {
            return Ok(MailDelta { removed, changed, patched, link: String::new() });
        }
        pages += 1;
        // Asked on every page: Graph's delta pages are 10 rows otherwise.
        let page = graph_get_paged(&client, token, &url, Some(DELTA_PAGE_SIZE)).map_err(delta_error)?;
        let parsed = parse_delta_page(&page);
        removed.extend(parsed.removed);
        changed.extend(parsed.changed);
        patched.extend(parsed.patched);
        if !parsed.delta_link.is_empty() {
            return Ok(MailDelta { removed, changed, patched, link: parsed.delta_link });
        }
        if removed.len() + changed.len() + patched.len() >= cap {
            return Ok(MailDelta { removed, changed, patched, link: parsed.next_link });
        }
        if !parsed.next_link.is_empty() {
            url = parsed.next_link;
            continue;
        }
        return Ok(MailDelta { removed, changed, patched, link: String::new() });
    }
}

/// Pages of ANCHOR_PAGE_SIZE an anchor may walk: 6,000 messages.
const ANCHOR_PAGES: usize = 60;
const ANCHOR_PAGE_SIZE: usize = 100;

/// One walk of a folder's delta: the messages to store, and the link when
/// Graph has finished the window. The link is empty when the walk stops
/// early. Each page takes a fresh token. (#300)
pub struct DeltaFill {
    pub messages: Vec<LiveMessage>,
    pub link: String,
}

/// Fill an empty folder from the one walk that also finds its link. A walk
/// that stops early, or is refused, returns no link, so a later sync never
/// starts from a point the cache did not reach. A delta's rows come in no
/// promised order, so a folder with more mail than the fill keeps is listed
/// newest first instead; the link from the walk is still good.
pub fn fill_from_delta(email: &str, folder_id: &str, since: &str) -> Result<DeltaFill, String> {
    let (mut messages, link, more) = walk_anchor(email, folder_id, since, true)?;
    if more {
        return Ok(DeltaFill { messages: fetch_folder(email, folder_id, since)?, link });
    }
    name_fill(email, &mut messages);
    Ok(DeltaFill { messages, link })
}

/// Rows of a fill that get their file names before it returns: the first
/// page of the list, and some to scroll into. Two $batch calls at most.
const FILL_NAMES: usize = 40;
/// The longest a fill waits on throttled name reads before going on without.
const FILL_NAMES_WAIT: Duration = Duration::from_secs(8);

/// The newest rows that say they have attachments and name none, as places
/// in `messages`. A delta's rows come in no promised order, so by date.
fn unnamed_newest(messages: &[LiveMessage], most: usize) -> Vec<usize> {
    let mut places: Vec<usize> = (0..messages.len())
        .filter(|place| messages[*place].has_attachments && messages[*place].files.is_empty())
        .collect();
    places.sort_by(|a, b| messages[*b].received.cmp(&messages[*a].received));
    places.truncate(most);
    places
}

/// One $batch that lists the attachments of up to twenty messages.
fn files_batch(ids: &[&str]) -> Result<serde_json::Value, String> {
    let requests = ids
        .iter()
        .take(20)
        .enumerate()
        .map(|(i, id)| {
            let url = attachments_url(id)?;
            let path = url.strip_prefix("https://graph.microsoft.com/v1.0").unwrap_or(&url);
            Ok(serde_json::json!({ "id": i.to_string(), "method": "GET", "url": path }))
        })
        .collect::<Result<Vec<_>, String>>()?;
    Ok(serde_json::json!({ "requests": requests }))
}

/// The lists that came, each put on its own row. Nothing else on a row changes.
fn put_files(messages: &mut [LiveMessage], found: Vec<(usize, Vec<LiveFile>)>) {
    for (place, files) in found {
        if let Some(message) = messages.get_mut(place) {
            message.files = files;
        }
    }
}

/// A delta cannot expand attachments, so a filled folder knew a message had
/// files but not their names, and the list showed a bare paperclip until the
/// message was opened (#396). The newest rows are asked for theirs here, so
/// the names are stored and painted with the fill. Any failure leaves the
/// rows as the walk gave them: the names then come when a message is opened.
fn name_fill(email: &str, messages: &mut [LiveMessage]) {
    let places = unnamed_newest(messages, FILL_NAMES);
    if places.is_empty() {
        return;
    }
    let Ok(token) = auth::access_token_for(email) else { return };
    let Ok(client) = http_client() else { return };
    let started = Instant::now();
    for chunk in places.chunks(20) {
        let mut pending = chunk.to_vec();
        for attempt in 0..BATCH_TRIES {
            let ids: Vec<&str> = pending.iter().map(|place| messages[*place].id.as_str()).collect();
            let Ok(body) = files_batch(&ids) else { return };
            let Ok(reply) = graph_post(&client, &token, "https://graph.microsoft.com/v1.0/$batch", &body) else { return };
            let round = sort_batch_as(&pending, &reply, |body| Some(files_from_value(body)));
            put_files(messages, round.found);
            pending = round.again;
            if pending.is_empty() {
                break;
            }
            let wait = Duration::from_secs(round.wait.unwrap_or(1 << attempt.min(3)).min(10));
            if attempt + 1 == BATCH_TRIES || started.elapsed() + wait > FILL_NAMES_WAIT {
                return;
            }
            std::thread::sleep(wait);
        }
    }
}

/// Keep a page's rows up to the cap. True when some were left out.
fn keep_to_cap(messages: &mut Vec<LiveMessage>, page: Vec<LiveMessage>, cap: usize) -> bool {
    let room = cap.saturating_sub(messages.len());
    let more = page.len() > room;
    messages.extend(page.into_iter().take(room));
    more
}

/// A delta link for a folder (2026-10-27). For mail, Graph doesn't honour
/// `$deltatoken=latest`: it lists the whole folder first, ten messages a page
/// unless asked. Busy folders (Inbox, Sent Items, Deleted Items) ran out of
/// pages and never got a link, so mail moved or deleted elsewhere stayed in
/// the cache. Start from the sync window, ask for big pages, and walk them.
pub fn anchor_mail_delta(email: &str, folder_id: &str, since: &str) -> Result<String, String> {
    let (_messages, link, _more) = walk_anchor(email, folder_id, since, false)?;
    if link.is_empty() {
        return Err("Graph did not return a delta link.".into());
    }
    Ok(link)
}

fn walk_anchor(email: &str, folder_id: &str, since: &str, keep: bool) -> Result<(Vec<LiveMessage>, String, bool), String> {
    let mut url = anchor_delta_url(folder_id, since)?;
    let client = http_client()?;
    let cap = MAIL_PAGE * MAIL_SYNC_PAGES;
    let mut messages = Vec::new();
    let mut more = false;
    let mut seen = 0usize;
    for page_no in 0..ANCHOR_PAGES {
        if page_no > 0 && !trusted_delta_link(&url) {
            return Err(format!("Graph sent an unexpected next link after {page_no} pages."));
        }
        let token = auth::access_token_for(email)?;
        let page = graph_get_paged(&client, &token, &url, Some(ANCHOR_PAGE_SIZE)).map_err(delta_error)?;
        let parsed = parse_delta_page(&page);
        seen += parsed.changed.len() + parsed.removed.len() + parsed.patched.len();
        if keep {
            more |= keep_to_cap(&mut messages, parsed.changed, cap);
        }
        if !parsed.delta_link.is_empty() {
            return Ok((messages, parsed.delta_link, more));
        }
        if parsed.next_link.is_empty() {
            if keep {
                return Ok((messages, String::new(), more));
            }
            return Err(format!("Graph ended without a delta link after {} pages, {seen} messages.", page_no + 1));
        }
        url = parsed.next_link;
    }
    if keep {
        return Ok((messages, String::new(), true));
    }
    Err(format!("Graph did not return a delta link within {ANCHOR_PAGES} pages, {seen} messages."))
}

fn people_from(value: &serde_json::Value, key: &str) -> Vec<LivePerson> {
    let Some(rows) = value.get(key).and_then(|item| item.as_array()) else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|row| {
            let email = row["emailAddress"]["address"]
                .as_str()
                .unwrap_or("")
                .trim()
                .to_string();
            if email.is_empty() {
                return None;
            }
            let name = row["emailAddress"]["name"].as_str().unwrap_or("").trim().to_string();
            Some(LivePerson { name, email })
        })
        .collect()
}

pub fn attachments_url(message_id: &str) -> Result<String, String> {
    let id = message_id.trim();
    if id.is_empty() {
        return Err("Choose a message.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}/attachments?$select={ATTACHMENT_SELECT}",
        path_segment(id)
    ))
}

pub fn attachment_value_url(message_id: &str, file_id: &str) -> Result<String, String> {
    let message = message_id.trim();
    let file = file_id.trim();
    if message.is_empty() || file.is_empty() {
        return Err("Choose a file.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}/attachments/{}/$value",
        path_segment(message),
        path_segment(file)
    ))
}

fn files_from_value(value: &serde_json::Value) -> Vec<LiveFile> {
    let items = if let Some(list) = value.as_array() {
        list
    } else if let Some(list) = value.get("value").and_then(|item| item.as_array()) {
        list
    } else if let Some(list) = value.get("attachments").and_then(|item| item.as_array()) {
        list
    } else if let Some(list) = value
        .get("attachments")
        .and_then(|item| item.get("value"))
        .and_then(|item| item.as_array())
    {
        list
    } else {
        return Vec::new();
    };
    items.iter().filter_map(file_from_item).collect()
}

fn file_from_item(value: &serde_json::Value) -> Option<LiveFile> {
    if value.get("isInline").and_then(|item| item.as_bool()).unwrap_or(false) {
        return None;
    }
    let name = value.get("name").and_then(|item| item.as_str()).unwrap_or("").trim();
    if name.is_empty() {
        return None;
    }
    Some(LiveFile {
        id: value.get("id").and_then(|item| item.as_str()).unwrap_or("").to_string(),
        name: name.to_string(),
        content_type: value.get("contentType").and_then(|item| item.as_str()).unwrap_or("").to_string(),
        size: value.get("size").and_then(|item| item.as_i64()).unwrap_or(0),
    })
}

pub fn list_attachments(email: &str, message_id: &str) -> Result<Vec<LiveFile>, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let value = graph_get(&client, &token, &attachments_url(message_id)?)?;
    Ok(files_from_value(&value))
}

/// An attachment's bytes, for reading on this computer (pdftext.rs).
pub(crate) fn attachment_bytes(client: &reqwest::blocking::Client, token: &str, url: &str) -> Result<Vec<u8>, String> {
    graph_bytes(client, token, url, "That file is too large.")
}

fn graph_bytes(
    client: &reqwest::blocking::Client,
    token: &str,
    url: &str,
    too_large: &str,
) -> Result<Vec<u8>, String> {
    let response = client
        .get(url)
        .bearer_auth(token)
        .timeout(transfer_timeout(MAX_ATTACHMENT_BYTES as u64))
        .send_graph(token)
        .map_err(|err| {
            if err.is_timeout() { "The download ran out of time.".to_string() } else { format!("Could not reach Microsoft Graph: {err}") }
        })?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().unwrap_or_default();
        return Err(format!("Graph refused the request ({status}). {}", clip(&text)));
    }
    if response.content_length().unwrap_or(0) > MAX_ATTACHMENT_BYTES as u64 {
        return Err(too_large.to_string());
    }
    let mut body = response.take(MAX_ATTACHMENT_BYTES as u64 + 1);
    let mut bytes = Vec::new();
    body.read_to_end(&mut bytes)
        .map_err(|_| "Could not read that file.".to_string())?;
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err(too_large.to_string());
    }
    Ok(bytes)
}

pub fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let mut out = String::new();
    for ch in base.chars() {
        if ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' || ch == '_' {
            out.push(ch);
        }
    }
    let trimmed: String = out.trim_matches('.').chars().take(80).collect();
    let trimmed = trimmed.trim_matches('.').to_string();
    if trimmed.is_empty() { "attachment".into() } else { trimmed }
}

/// http, https, and mailto only. No whitespace, controls, or credentials.
pub fn allowed_link(url: &str) -> bool {
    if url.is_empty() || url.len() > 2000 {
        return false;
    }
    if url.chars().any(|ch| ch.is_whitespace() || ch.is_control() || matches!(ch, '<' | '>' | '"' | '\'' | '\\' | '`')) {
        return false;
    }
    let lower = url.to_ascii_lowercase();
    if let Some(rest) = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://")) {
        if rest.is_empty() || rest.starts_with('/') || rest.starts_with('.') {
            return false;
        }
        let host = rest.split(['/', '?', '#']).next().unwrap_or("");
        if host.is_empty() || host.contains('@') {
            return false;
        }
        return true;
    }
    if let Some(rest) = lower.strip_prefix("mailto:") {
        let (addr, query) = rest.split_once('?').unwrap_or((rest, ""));
        // Only these fields: some mail programs take attach= to add a local
        // file to the message.
        let fields_ok = query.is_empty()
            || query.split('&').all(|pair| {
                let key = pair.split('=').next().unwrap_or("");
                matches!(key, "subject" | "body" | "cc" | "bcc" | "to")
            });
        return fields_ok && !addr.is_empty() && addr.contains('@') && !addr.starts_with('@') && !addr.ends_with('@');
    }
    false
}

pub fn open_link(url: &str) -> Result<(), String> {
    let url = url.trim();
    if !allowed_link(url) {
        return Err("That link cannot be opened.".into());
    }
    let mut child = std::process::Command::new("xdg-open")
        .arg(url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|_| "That link could not be opened.".to_string())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// File types that run code or launch something when opened. These can still
/// be downloaded, but Open will not hand them to the desktop.
const LAUNCHABLE: &[&str] = &[
    "desktop", "sh", "bash", "zsh", "fish", "csh", "ksh", "run", "bin", "appimage", "flatpakref",
    "flatpakrepo", "snap", "deb", "rpm", "jar", "jnlp", "py", "pyc", "pyw", "pl", "rb", "php", "js",
    "mjs", "cjs", "exe", "msi", "com", "bat", "cmd", "ps1", "vbs", "vbe", "wsf", "scr", "lnk", "reg",
    "html", "htm", "xhtml", "shtml", "svg", "hta", "url", "webloc", "service", "timer", "command",
    "elf", "so", "ko", "xht", "xhtm", "mht", "mhtml", "svgz", "xml", "xsl", "xslt", "shtm",
    // Office files that carry macros, and add-ins, which are code.
    "docm", "dotm", "xlsm", "xltm", "xlam", "xla", "xll", "pptm", "potm", "ppam", "ppsm", "sldm",
    // PostScript is a program the viewer runs.
    "ps", "eps", "epsf", "epsi",
    // More launchers and scripts: Windows ones Wine may be the handler for,
    // Java classes, Python zip apps, LibreOffice extensions and macros, and
    // spreadsheet files that fetch or run what they name.
    "pif", "cpl", "msc", "scf", "jse", "ws", "wsh", "wsc", "psm1", "chm", "class", "pyz", "pyzw", "oxt",
    "bas", "iqy", "slk",
];

pub fn launchable(name: &str) -> bool {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name).trim().trim_end_matches('.');
    match base.rsplit_once('.') {
        Some((_, ext)) => LAUNCHABLE.contains(&ext.to_ascii_lowercase().as_str()),
        None => false,
    }
}

/// The desktop can recognise a launcher or program by its first bytes even
/// when the name gives no hint, so look at those too.
pub fn launchable_bytes(bytes: &[u8]) -> bool {
    let head = &bytes[..bytes.len().min(512)];
    let text = String::from_utf8_lossy(head).to_ascii_lowercase();
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    // A browser sniffs HTML from tags anywhere near the start, after a
    // comment or a few lines of text, not only from a leading doctype.
    const MARKUP: &[&str] = &[
        "<!doctype html", "<html", "<head", "<body", "<script", "<iframe", "<title", "<style", "<svg", "<!--", "<?xml",
        "<frameset", "<object", "<embed", "<meta", "<a ", "<img", "<div", "<table", "<p>", "<br",
    ];
    head.starts_with(b"\x7fELF")
        || head.starts_with(b"MZ")
        || trimmed.starts_with("#!")
        || trimmed.contains("[desktop entry]")
        || MARKUP.iter().any(|mark| text.contains(mark))
}

/// A file with no extension is opened only when its first bytes show a
/// plain document type; otherwise the desktop guesses, and may guess HTML.
fn plain_document_bytes(bytes: &[u8]) -> bool {
    const MAGIC: &[&[u8]] = &[b"%PDF-", b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"GIF87a", b"GIF89a", b"PK\x03\x04", b"\xd0\xcf\x11\xe0"];
    MAGIC.iter().any(|magic| bytes.starts_with(magic))
        || (bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP")
}

fn has_extension(name: &str) -> bool {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name).trim().trim_end_matches('.');
    base.rsplit_once('.').is_some_and(|(stem, ext)| !stem.is_empty() && !ext.is_empty())
}

/// A folder only this user can read, for files opened from mail.
fn private_open_dir() -> Result<std::path::PathBuf, String> {
    use std::os::unix::fs::PermissionsExt;
    let base = std::env::var_os("XDG_RUNTIME_DIR")
        .map(std::path::PathBuf::from)
        .filter(|dir| dir.is_absolute() && dir.is_dir())
        .unwrap_or_else(|| {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
            std::path::PathBuf::from(home).join(".cache")
        });
    let dir = base.join("mailroom-files");
    std::fs::create_dir_all(&dir).map_err(|_| "That file could not be saved.".to_string())?;
    let meta = std::fs::symlink_metadata(&dir).map_err(|_| "That file could not be saved.".to_string())?;
    if !meta.is_dir() {
        return Err("That file could not be saved.".into());
    }
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700))
        .map_err(|_| "That file could not be saved.".to_string())?;
    Ok(dir)
}

pub fn open_attachment(email: &str, message_id: &str, file_id: &str, name: &str) -> Result<(), String> {
    if launchable(name) {
        return Err("Mailroom does not open this type of file. Download it, then open it yourself if you trust it.".into());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let bytes = graph_bytes(
        &client,
        &token,
        &attachment_value_url(message_id, file_id)?,
        "That file is too large to open from here.",
    )?;
    open_downloaded(name, &bytes)
}

/// Open a fetched attachment with the desktop's app for it, from a private
/// folder. Programs and scripts are refused, by name and by content.
pub(crate) fn open_downloaded(name: &str, bytes: &[u8]) -> Result<(), String> {
    let saved_name = safe_file_name(name);
    let unnamed = !has_extension(&saved_name) && !plain_document_bytes(bytes);
    if launchable(name) || launchable(&saved_name) || launchable_bytes(bytes) || unnamed {
        return Err("Mailroom does not open this type of file. Download it, then open it yourself if you trust it.".into());
    }
    let dir = private_open_dir()?;
    let path = write_download(&dir, &saved_name, bytes)?;
    open_with_default_app(&path)
}

/// The programs that open a file with the desktop's default app, in order.
/// xdg-open (xdg-utils 1.2) skips a default app whose launcher quotes its
/// program path, as AppImage launchers often do, and opens the system default
/// instead. gio reads the launcher properly, so it goes first.
const OPENERS: [&[&str]; 2] = [&["gio", "open"], &["xdg-open"]];

fn quiet(program: &str, args: &[&str], path: &std::path::Path) -> std::io::Result<std::process::Child> {
    std::process::Command::new(program)
        .args(args)
        .arg(path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
}

/// Hand a file to the first opener that runs. One that starts but fails, for
/// example gio finding no app, passes the file to the next.
fn open_with_default_app(path: &std::path::Path) -> Result<(), String> {
    let mut started = None;
    for (index, opener) in OPENERS.iter().enumerate() {
        if let Ok(child) = quiet(opener[0], &opener[1..], path) {
            started = Some((index, child));
            break;
        }
    }
    let Some((index, mut child)) = started else {
        return Err("That file could not be opened.".into());
    };
    let path = path.to_path_buf();
    std::thread::spawn(move || {
        let ok = child.wait().map(|status| status.success()).unwrap_or(false);
        if ok {
            return;
        }
        for opener in &OPENERS[index + 1..] {
            if let Ok(mut next) = quiet(opener[0], &opener[1..], &path) {
                let _ = next.wait();
                return;
            }
        }
    });
    Ok(())
}

const MAX_DOWNLOAD_FILES: usize = 100;

pub fn download_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let mut out = String::new();
    for ch in base.chars() {
        if ch.is_control() || ch == '/' || ch == '\\' {
            continue;
        }
        out.push(ch);
    }
    let trimmed = out.trim().trim_matches('.').trim();
    let mut kept = String::new();
    for ch in trimmed.chars() {
        if kept.len() + ch.len_utf8() > 180 {
            break;
        }
        kept.push(ch);
    }
    let kept = kept.trim().trim_matches('.').trim();
    if kept.is_empty() || kept == "." || kept == ".." {
        "attachment".into()
    } else {
        kept.to_string()
    }
}

fn numbered_download_name(file_name: &str, index: usize) -> String {
    if index == 0 {
        return file_name.to_string();
    }
    let mark = index + 1;
    match file_name.rfind('.') {
        Some(dot) if dot > 0 && !file_name[dot + 1..].is_empty() => {
            format!("{} ({}){}", &file_name[..dot], mark, &file_name[dot..])
        }
        _ => format!("{file_name} ({mark})"),
    }
}

pub fn prepare_download(directory: &str, files: &[(String, String)]) -> Result<std::path::PathBuf, String> {
    if files.is_empty() {
        return Err("Select an attachment.".into());
    }
    if files.len() > MAX_DOWNLOAD_FILES {
        return Err("Too many attachments.".into());
    }
    if files.iter().any(|(id, _)| id.trim().is_empty()) {
        return Err("Choose a file.".into());
    }
    if directory.trim().is_empty() || directory.contains('\0') {
        return Err("Choose a folder.".into());
    }
    let root = std::path::Path::new(directory)
        .canonicalize()
        .map_err(|_| "Choose a folder.".to_string())?;
    if !root.is_dir() {
        return Err("Choose a folder.".into());
    }
    Ok(root)
}

pub fn write_download(dir: &std::path::Path, name: &str, bytes: &[u8]) -> Result<std::path::PathBuf, String> {
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err("That file is too large to download from here.".into());
    }
    let root = dir.canonicalize().map_err(|_| "Choose a folder.".to_string())?;
    if !root.is_dir() {
        return Err("Choose a folder.".into());
    }
    let file_name = download_file_name(name);
    for index in 0..MAX_DOWNLOAD_FILES {
        let candidate = numbered_download_name(&file_name, index);
        let path = root.join(&candidate);
        if path.parent() != Some(root.as_path()) {
            return Err("That file could not be saved.".into());
        }
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                file.write_all(bytes)
                    .map_err(|_| "That file could not be saved.".to_string())?;
                return Ok(path);
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("That file could not be saved.".into()),
        }
    }
    Err("That file could not be saved.".into())
}

pub fn save_attachments(
    email: &str,
    message_id: &str,
    files: &[(String, String)],
    directory: &str,
) -> Result<usize, String> {
    let root = prepare_download(directory, files)?;
    if message_id.trim().is_empty() {
        return Err("Choose a message.".into());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let mut saved = 0;
    for (id, name) in files {
        let bytes = graph_bytes(
            &client,
            &token,
            &attachment_value_url(message_id, id)?,
            "That file is too large to download from here.",
        )?;
        write_download(&root, name, &bytes)?;
        saved += 1;
    }
    Ok(saved)
}

const SEARCH_PAGE: &str = "25";

pub fn mail_search_url(folder_id: &str, query: &str, from: &str, to: &str, files: &str) -> Result<String, String> {
    let term = search_expression(query, from, to, files)?;
    let base = if folder_id.trim().is_empty() {
        "https://graph.microsoft.com/v1.0/me/messages".to_string()
    } else {
        format!(
            "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages",
            path_segment(folder_id.trim())
        )
    };
    Ok(format!(
        "{base}?$top={SEARCH_PAGE}&$select={MESSAGE_SELECT},parentFolderId&$search={term}"
    ))
}

fn search_expression(query: &str, from: &str, to: &str, files: &str) -> Result<String, String> {
    let text = query.trim();
    if text.is_empty() {
        return Err("Enter a search.".into());
    }
    if text.chars().count() > 200 {
        return Err("That search is too long.".into());
    }
    let mut words = String::new();
    for ch in text.chars() {
        if ch.is_control() {
            continue;
        }
        if ch == '\\' || ch == '"' {
            words.push('\\');
        }
        words.push(ch);
    }
    if words.trim().is_empty() {
        return Err("Enter a search.".into());
    }
    let mut kql = format!("\"{words}\"");
    if let Some(day) = iso_day(from) {
        kql.push_str(" AND received>=");
        kql.push_str(&day);
    }
    if let Some(day) = iso_day(to) {
        kql.push_str(" AND received<=");
        kql.push_str(&day);
    }
    match files.trim() {
        "yes" => kql.push_str(" AND hasAttachments:true"),
        "no" => kql.push_str(" AND hasAttachments:false"),
        _ => {}
    }
    Ok(path_segment(&kql))
}

fn iso_day(value: &str) -> Option<String> {
    let text = value.trim();
    let bytes = text.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    if !bytes.iter().enumerate().all(|(index, byte)| index == 4 || index == 7 || byte.is_ascii_digit()) {
        return None;
    }
    Some(text.to_string())
}

pub fn trusted_search_link(url: &str) -> Result<String, String> {
    let url = url.trim();
    if url.is_empty()
        || url.len() > 2048
        || url.chars().any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return Err("That search could not be continued.".into());
    }
    let rest = url
        .strip_prefix("https://graph.microsoft.com/v1.0/me/")
        .ok_or("That search could not be continued.")?;
    if !rest.starts_with("messages?") && !rest.starts_with("mailFolders/") {
        return Err("That search could not be continued.".into());
    }
    let folded = rest.to_ascii_lowercase();
    if !folded.contains("search=") || folded.contains("contentbytes") {
        return Err("That search could not be continued.".into());
    }
    Ok(url.to_string())
}

fn graph_search_get(client: &reqwest::blocking::Client, token: &str, url: &str) -> Result<serde_json::Value, String> {
    let response = client
        .get(url)
        .bearer_auth(token)
        .header("Accept", "application/json")
        .header("ConsistencyLevel", "eventual")
        .send_graph(token)
        .map_err(|err| format!("Could not reach Microsoft Graph: {err}"))?;
    let status = response.status();
    let text = response.text().unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Graph refused the request ({status}). {}", clip(&text)));
    }
    serde_json::from_str(&text).map_err(|_| "Graph sent an unreadable response.".into())
}

fn parse_search_page(value: serde_json::Value) -> MailSearchPage {
    let hits = value["value"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|item| {
            let parent_folder_id = item
                .get("parentFolderId")
                .and_then(|entry| entry.as_str())
                .unwrap_or("")
                .to_string();
            Some(MailSearchHit {
                message: parse_message(item)?,
                parent_folder_id,
            })
        })
        .collect();
    let next_link = value
        .get("@odata.nextLink")
        .and_then(|entry| entry.as_str())
        .and_then(|link| trusted_search_link(link).ok())
        .unwrap_or_default();
    MailSearchPage {
        messages: hits,
        next_link,
    }
}

pub fn search_mail(
    email: &str,
    folder_id: &str,
    query: &str,
    from: &str,
    to: &str,
    files: &str,
    next_link: &str,
) -> Result<MailSearchPage, String> {
    let url = if next_link.trim().is_empty() {
        mail_search_url(folder_id, query, from, to, files)?
    } else {
        trusted_search_link(next_link)?
    };
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let page = graph_search_get(&client, &token, &url)?;
    Ok(parse_search_page(page))
}

/// Ids only, for the folder's sync window: what a backfill compares with
/// the cache. A thousand to a page; nothing else is asked for.
pub fn window_ids_url(folder_id: &str, since: &str) -> Result<String, String> {
    let id = folder_id.trim();
    if id.is_empty() {
        return Err("Choose a folder.".into());
    }
    let mut url = format!(
        "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages?$top={WINDOW_ID_PAGE}&$select=id",
        path_segment(id)
    );
    if let Some(stamp) = sync_stamp(since)? {
        url.push_str("&$filter=");
        url.push_str(&path_segment(&format!("receivedDateTime ge {stamp}")));
    }
    Ok(url)
}

const WINDOW_ID_PAGE: usize = 1000;
/// Pages a window listing may walk: 20,000 ids.
const WINDOW_ID_PAGES: usize = 20;

/// What the next page of a window listing means. A listing that stops
/// early is not the whole window: a reconcile must not delete from it.
#[derive(Debug, PartialEq)]
pub enum WindowWalk {
    Next(String),
    Done,
    Incomplete,
}

pub fn window_walk(next_link: Option<&str>, page_index: usize, max_pages: usize, next_is_trusted: bool) -> WindowWalk {
    match next_link.map(str::trim).filter(|link| !link.is_empty()) {
        None => WindowWalk::Done,
        Some(_) if page_index + 1 >= max_pages => WindowWalk::Incomplete,
        Some(_) if !next_is_trusted => WindowWalk::Incomplete,
        Some(link) => WindowWalk::Next(link.to_string()),
    }
}

fn collect_window_ids(page: &serde_json::Value, out: &mut Vec<String>) {
    for item in page["value"].as_array().cloned().unwrap_or_default() {
        if let Some(id) = item["id"].as_str().map(str::trim).filter(|id| !id.is_empty()) {
            out.push(id.to_string());
        }
    }
}

/// Every message id in the folder's sync window, newest first as Graph
/// sends them. `None` when the listing stopped early, so nothing is deleted
/// from a partial page.
pub fn ids_in_window(email: &str, folder_id: &str, since: &str) -> Result<Option<Vec<String>>, String> {
    let mut url = window_ids_url(folder_id, since)?;
    let client = http_client()?;
    let mut out = Vec::new();
    for page_no in 0..WINDOW_ID_PAGES {
        if page_no > 0 && !trusted_mail_link(&url) {
            return Ok(None);
        }
        let token = auth::access_token_for(email)?;
        let page = graph_get(&client, &token, &url)?;
        collect_window_ids(&page, &mut out);
        let next = page.get("@odata.nextLink").and_then(|value| value.as_str());
        let trusted = next.is_none_or(|link| trusted_mail_link(link.trim()));
        match window_walk(next, page_no, WINDOW_ID_PAGES, trusted) {
            WindowWalk::Done => return Ok(Some(out)),
            WindowWalk::Incomplete => return Ok(None),
            WindowWalk::Next(next) => url = next,
        }
    }
    Ok(None)
}

/// Every message id in the folder's sync window, newest first as Graph
/// sends them. A listing that stops early returns the pages it did get:
/// callers that delete from this list must use `ids_in_window` instead.
pub fn window_ids(email: &str, folder_id: &str, since: &str) -> Result<Vec<String>, String> {
    let mut url = window_ids_url(folder_id, since)?;
    let client = http_client()?;
    let mut out = Vec::new();
    for page_no in 0..WINDOW_ID_PAGES {
        if page_no > 0 && !trusted_mail_link(&url) {
            break;
        }
        let token = auth::access_token_for(email)?;
        let page = graph_get(&client, &token, &url)?;
        collect_window_ids(&page, &mut out);
        let Some(next) = page.get("@odata.nextLink").and_then(|value| value.as_str()).filter(|value| !value.is_empty()) else {
            break;
        };
        url = next.to_string();
    }
    Ok(out)
}

/// The window listing for a backfill. Later rounds of the same folder reuse
/// it; `forget_window_ids` drops it when the round is finished, or when a
/// round added nothing, so the next one lists afresh. (#300)
pub fn window_ids_once(email: &str, folder_id: &str, since: &str) -> Result<Vec<String>, String> {
    let key = window_key(email, folder_id, since);
    if let Some(ids) = WINDOW_IDS.lock().unwrap_or_else(|err| err.into_inner()).as_ref().and_then(|map| kept_window_ids(map, &key, Instant::now())) {
        return Ok(ids);
    }
    let ids = window_ids(email, folder_id, since)?;
    keep_window_ids(WINDOW_IDS.lock().unwrap_or_else(|err| err.into_inner()).get_or_insert_with(HashMap::new), key, ids.clone(), Instant::now());
    Ok(ids)
}

/// A listing is reused for this long. A backfill calls again within
/// seconds; an older listing names mail that may have gone since.
const WINDOW_IDS_FOR: Duration = Duration::from_secs(10 * 60);
/// Listings kept at once. A listing can be 20,000 ids, and a folder whose
/// backfill was left half way (or whose window moved on a day) never asks
/// for its own to be dropped.
const WINDOW_IDS_KEPT: usize = 4;

type WindowIds = HashMap<String, (Instant, Vec<String>)>;

fn kept_window_ids(map: &WindowIds, key: &str, now: Instant) -> Option<Vec<String>> {
    let (at, ids) = map.get(key)?;
    (now.saturating_duration_since(*at) < WINDOW_IDS_FOR).then(|| ids.clone())
}

fn keep_window_ids(map: &mut WindowIds, key: String, ids: Vec<String>, now: Instant) {
    map.retain(|_, (at, _)| now.saturating_duration_since(*at) < WINDOW_IDS_FOR);
    map.remove(&key);
    while map.len() >= WINDOW_IDS_KEPT {
        let Some(oldest) = map.iter().min_by_key(|(_, (at, _))| *at).map(|(key, _)| key.clone()) else { break };
        map.remove(&oldest);
    }
    map.insert(key, (now, ids));
}

/// Ids still to fetch after a round: the rest of the missing ones, and any
/// in this batch that Graph refused, which the next round asks for again.
pub fn backfill_remaining(missing: usize, asked: usize, refused: usize) -> usize {
    missing.saturating_sub(asked) + refused.min(asked)
}

/// Whether the next backfill round should list the window again. It should
/// when the round is finished, and when it added nothing: the ids it asked
/// for have gone from the server, and the same listing would only ask for
/// them again, so the folder's backfill would stall there.
pub fn backfill_lists_again(added: usize, remaining: usize) -> bool {
    remaining == 0 || added == 0
}

pub fn forget_window_ids(email: &str, folder_id: &str, since: &str) {
    let key = window_key(email, folder_id, since);
    if let Some(map) = WINDOW_IDS.lock().unwrap_or_else(|err| err.into_inner()).as_mut() {
        map.remove(&key);
    }
}

fn window_key(email: &str, folder_id: &str, since: &str) -> String {
    format!("{}\n{}\n{}", email.trim().to_lowercase(), folder_id.trim(), since.trim())
}

/// `HashMap::new` is not const here, so the map is made on first use.
static WINDOW_IDS: std::sync::Mutex<Option<WindowIds>> = std::sync::Mutex::new(None);

/// What a run of `$batch` reads brought back. `refused` ids got no answer
/// even after the retries; `error` is the first reason. The rows that did
/// arrive are still here, so a caller can keep them.
#[derive(Default)]
pub struct FoundMessages {
    pub hits: Vec<MailSearchHit>,
    pub refused: usize,
    pub error: String,
}

/// One round of a batch, sorted: rows that came, and the requests Graph
/// throttled, which may go again after `wait` seconds.
struct BatchRound<T = MailSearchHit> {
    found: Vec<(usize, T)>,
    /// Places Graph says are not there (404).
    gone: Vec<usize>,
    again: Vec<usize>,
    wait: Option<u64>,
    refused: Vec<usize>,
    error: String,
}

/// A batch runs under the mailbox's limit of four at once and answers the
/// rest 429 inside a 200, each with its own Retry-After. Those go again;
/// the rows that did arrive are kept. A 404 or 400 has gone since. Any
/// other refusal is not asked again. `asked` maps a request's number in
/// this round to its place in the chunk. A change answers 200 or 204, so
/// any 2xx is an answer.
#[cfg(test)]
fn sort_batch(asked: &[usize], reply: &serde_json::Value) -> BatchRound {
    sort_batch_as(asked, reply, |body| hit_from(body.clone()))
}

/// The same sorting for any read: `read` turns a 200's body into the row.
fn sort_batch_as<T>(asked: &[usize], reply: &serde_json::Value, read: impl Fn(&serde_json::Value) -> Option<T>) -> BatchRound<T> {
    let mut round = BatchRound { found: Vec::new(), gone: Vec::new(), again: Vec::new(), wait: None, refused: Vec::new(), error: String::new() };
    for item in reply["responses"].as_array().into_iter().flatten() {
        let Some(place) = item["id"].as_str().and_then(|id| id.parse::<usize>().ok()).and_then(|n| asked.get(n).copied()) else {
            continue;
        };
        let status = item["status"].as_u64().unwrap_or(0);
        match status {
            200..=299 => {
                if let Some(row) = read(&item["body"]) {
                    round.found.push((place, row));
                }
            }
            404 => round.gone.push(place),
            400 => {}
            429 | 503 => {
                round.again.push(place);
                let wait = item["headers"]
                    .as_object()
                    .and_then(|headers| headers.iter().find(|(name, _)| name.eq_ignore_ascii_case("retry-after")))
                    .and_then(|(_, value)| value.as_str().map(str::trim).and_then(|text| text.parse::<u64>().ok()).or_else(|| value.as_u64()));
                round.wait = round.wait.max(wait);
                if round.error.is_empty() {
                    round.error = format!("Graph refused the request ({status}).");
                }
            }
            _ => {
                round.refused.push(place);
                round.error = format!("Graph refused the request ({status}).");
            }
        }
    }
    round
}

/// Times one chunk of twenty is asked: four at once clears it in five.
const BATCH_TRIES: usize = 5;

/// What one chunk of a `$batch` came to after its tries. `found` is by
/// place in the chunk. `gone` are the places Graph says are not there.
/// `refused` counts the ones refused, or still throttled at the end.
/// `failed` is why a whole call failed, when one did: the rest was not
/// asked again.
pub(crate) struct BatchTried<T> {
    pub found: Vec<Option<T>>,
    pub gone: Vec<usize>,
    pub refused: usize,
    pub failed: Option<String>,
}

/// Ask one chunk of up to twenty, and ask again for the ones Graph
/// throttled (429 or 503 inside the batch), up to BATCH_TRIES times. `post`
/// sends the requests for these places in the chunk and returns the reply.
/// `wait` sleeps the seconds Graph asked for; false from it ends the tries.
/// The first reason for a refusal is left in `error`.
pub(crate) fn try_batch<T>(
    count: usize,
    error: &mut String,
    mut post: impl FnMut(&[usize]) -> Result<serde_json::Value, String>,
    read: impl Fn(&serde_json::Value) -> Option<T>,
    wait: impl Fn(u64) -> bool,
) -> BatchTried<T> {
    let mut out = BatchTried { found: (0..count).map(|_| None).collect(), gone: Vec::new(), refused: 0, failed: None };
    let mut pending: Vec<usize> = (0..count).collect();
    for attempt in 0..BATCH_TRIES {
        let reply = match post(&pending) {
            Ok(reply) => reply,
            Err(err) => {
                if error.is_empty() {
                    *error = err.clone();
                }
                out.failed = Some(err);
                break;
            }
        };
        let round = sort_batch_as(&pending, &reply, &read);
        for (place, row) in round.found {
            out.found[place] = Some(row);
        }
        out.gone.extend(round.gone);
        if !round.error.is_empty() && (error.is_empty() || !round.refused.is_empty()) {
            *error = round.error;
        }
        out.refused += round.refused.len();
        pending = round.again;
        if pending.is_empty() {
            break;
        }
        if attempt + 1 < BATCH_TRIES && !wait(round.wait.unwrap_or(1 << attempt.min(3)).min(10)) {
            break;
        }
    }
    out.refused += pending.len();
    out
}

/// List rows for these ids, with the folder each is in. One that has gone
/// since is left out. Twenty at a time: one $batch instead of one GET each
/// (#296). A throttled read goes again; the rows that came are never thrown
/// away for one that did not.
pub fn messages_by_id(email: &str, ids: &[String]) -> Result<FoundMessages, String> {
    let mut out = FoundMessages::default();
    if ids.is_empty() {
        return Ok(out);
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    for chunk in ids.chunks(20) {
        // A blank id is refused here, before anything is asked.
        message_batch(chunk)?;
        let tried = try_batch(
            chunk.len(),
            &mut out.error,
            |pending| {
                let asking: Vec<String> = pending.iter().map(|place| chunk[*place].clone()).collect();
                graph_post(&client, &token, "https://graph.microsoft.com/v1.0/$batch", &message_batch(&asking)?)
            },
            |body| hit_from(body.clone()),
            |secs| {
                std::thread::sleep(Duration::from_secs(secs));
                true
            },
        );
        out.refused += tried.refused;
        out.hits.extend(tried.found.into_iter().flatten());
    }
    if out.refused == 0 {
        out.error.clear();
    } else if out.hits.is_empty() {
        return Err(out.error);
    }
    Ok(out)
}

fn message_batch(ids: &[String]) -> Result<serde_json::Value, String> {
    let requests = ids
        .iter()
        .take(20)
        .enumerate()
        .map(|(i, id)| {
            let url = message_by_id_url(id)?;
            let path = url.strip_prefix("https://graph.microsoft.com/v1.0").unwrap_or(&url);
            Ok(serde_json::json!({ "id": i.to_string(), "method": "GET", "url": path }))
        })
        .collect::<Result<Vec<_>, String>>()?;
    Ok(serde_json::json!({ "requests": requests }))
}

/// Every message in a conversation, from any folder, so a thread can show
/// the replies that sit in Sent Items.
pub fn conversation_url(conversation_id: &str) -> Result<String, String> {
    let id = conversation_id.trim();
    if id.is_empty() || id.len() > 400 || id.chars().any(|ch| ch.is_control()) {
        return Err("Choose a conversation.".into());
    }
    let filter = format!("conversationId eq '{}'", id.replace('\'', "''"));
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/messages?$top=50&$select={MESSAGE_SELECT},parentFolderId&$filter={}",
        path_segment(&filter)
    ))
}

pub fn conversation_mail(email: &str, conversation_id: &str) -> Result<MailSearchPage, String> {
    let url = conversation_url(conversation_id)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let mut page = parse_search_page(graph_get(&client, &token, &url)?);
    page.next_link = String::new();
    Ok(page)
}

/// A message id as a mailroom: link carries it: base64 (Graph) or hex
/// (Gmail), nothing else.
pub fn linkable_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 512 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_=+/".contains(c))
}

/// One message, as a list row, with the folder it is in.
pub fn message_by_id_url(id: &str) -> Result<String, String> {
    if !linkable_id(id) {
        return Err("That message is not there.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}?$select={LIST_SELECT},parentFolderId&$expand=attachments($select={ATTACHMENT_SELECT})",
        path_segment(id)
    ))
}

/// Graph says it has no such message: 404, or 400 for an id it can't read.
fn id_not_found(err: &str) -> bool {
    err.starts_with("Graph refused the request (404") || err.starts_with("Graph refused the request (400")
}

fn hit_from(value: serde_json::Value) -> Option<MailSearchHit> {
    let parent_folder_id = value["parentFolderId"].as_str().unwrap_or("").to_string();
    Some(MailSearchHit { message: parse_message(value)?, parent_folder_id })
}

/// translateExchangeIds reads an id in one form and answers it in another;
/// it changes nothing. A link may carry the immutable id, which outlives a
/// move, where Mailroom keeps the ordinary (REST) one.
fn translate_body(id: &str) -> serde_json::Value {
    serde_json::json!({ "inputIds": [id], "sourceIdType": "restImmutableEntryId", "targetIdType": "restId" })
}

fn translated_from(value: &serde_json::Value, id: &str) -> Option<String> {
    let target = value["value"].as_array()?.first()?["targetId"].as_str()?.trim();
    (linkable_id(target) && target != id).then(|| target.to_string())
}

/// One message by id, for a mailroom: link. Only reads. When Graph has no
/// message with that id, the id is translated from its immutable form and
/// tried once more. `None` when it still isn't there.
pub fn message_by_id(email: &str, id: &str) -> Result<Option<MailSearchHit>, String> {
    let url = message_by_id_url(id)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    match graph_get(&client, &token, &url) {
        Ok(value) => return Ok(hit_from(value)),
        Err(err) if !id_not_found(&err) => return Err(err),
        Err(_) => {}
    }
    let translated = graph_post(&client, &token, "https://graph.microsoft.com/v1.0/me/translateExchangeIds", &translate_body(id))
        .ok()
        .and_then(|value| translated_from(&value, id));
    let Some(current) = translated else { return Ok(None) };
    match graph_get(&client, &token, &message_by_id_url(&current)?) {
        Ok(value) => Ok(hit_from(value)),
        Err(err) if id_not_found(&err) => Ok(None),
        Err(err) => Err(err),
    }
}

pub(crate) fn text_to_html(text: &str) -> String {
    let escaped = text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    format!("<p>{}</p>", escaped.replace('\n', "<br>"))
}

/// A refusal's body, short enough for a message. Graph's JSON error keeps
/// its code and message (re-written compactly), where cutting the raw text
/// at 280 characters broke the JSON and lost the code the log needs.
fn clip(text: &str) -> String {
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(text) {
        let error = &value["error"];
        if error.is_object() {
            let field = |name: &str, max: usize| error[name].as_str().unwrap_or("").chars().take(max).collect::<String>();
            let inner = &error["innerError"];
            let request = inner["request-id"].as_str().or_else(|| inner["client-request-id"].as_str()).unwrap_or("");
            return serde_json::json!({ "error": { "code": field("code", 80), "message": field("message", 200), "innerError": { "request-id": request.chars().take(64).collect::<String>() } } }).to_string();
        }
    }
    text.replace(['\n', '\r'], " ").chars().take(280).collect()
}

#[derive(Debug, PartialEq)]
pub struct MailRequest {
    pub method: String,
    pub url: String,
    pub body: serde_json::Value,
}

pub fn mail_action_request(kind: &str, message_id: &str) -> Result<MailRequest, String> {
    let id = message_id.trim();
    if id.is_empty() {
        return Err("Choose a message.".into());
    }
    let message = format!("https://graph.microsoft.com/v1.0/me/messages/{}", path_segment(id));
    // markAsJunk and markAsNotJunk are beta-only: v1.0 has neither, and
    // answered "'moveToInbox' ... is not a valid parameter" (1.3.16 to 2.0.2).
    // Beta's parameters are PascalCase, and OData names are case-sensitive.
    let beta = format!("https://graph.microsoft.com/beta/me/messages/{}", path_segment(id));
    let (method, url, body) = match kind {
        "read" => ("PATCH", message, serde_json::json!({ "isRead": true })),
        "unread" => ("PATCH", message, serde_json::json!({ "isRead": false })),
        "flag" => ("PATCH", message, serde_json::json!({ "flag": { "flagStatus": "flagged" } })),
        "unflag" => ("PATCH", message, serde_json::json!({ "flag": { "flagStatus": "notFlagged" } })),
        "archive" => ("POST", format!("{message}/move"), serde_json::json!({ "destinationId": "archive" })),
        "trash" => ("POST", format!("{message}/move"), serde_json::json!({ "destinationId": "deleteditems" })),
        "inbox" => ("POST", format!("{message}/move"), serde_json::json!({ "destinationId": "inbox" })),
        // Outlook's Report junk and Not junk: moves the message and adds the
        // sender to, or takes them off, the blocked senders list.
        "junk" => ("POST", format!("{beta}/markAsJunk"), serde_json::json!({ "MoveToJunk": true })),
        "notjunk" => ("POST", format!("{beta}/markAsNotJunk"), serde_json::json!({ "MoveToInbox": true })),
        // Not junk without moving: only unblocks the sender (undo of a report
        // that sends the mail back somewhere other than the Inbox).
        "unblock" => ("POST", format!("{beta}/markAsNotJunk"), serde_json::json!({ "MoveToInbox": false })),
        // Report phishing (#176): v1.0, Mail.ReadWrite. Microsoft gets the
        // report and the message goes to Junk; a report can't be taken back.
        "phish" => ("POST", format!("{message}/reportMessage"), serde_json::json!({ "IsMessageMoveRequested": true, "ReportAction": "phish" })),
        _ => return Err("That mail action is not available.".into()),
    };
    Ok(MailRequest {
        method: method.into(),
        url,
        body,
    })
}

// ---- Follow-up flags with dates and a note (#173) ----

/// Outlook's flag text, PidLidFlagRequest. Graph's followupFlag has no text,
/// so it goes as an extended property; Outlook shows what Mailroom writes.
/// Graph's delta refuses $expand of it (400, probed 2026-12-05), so the sync
/// never carries it: it is read when a message opens, or for the Flagged view.
pub const FLAG_NOTE_PROP: &str = "String {00062008-0000-0000-C000-000000000046} Id 0x8530";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct FlagChoice {
    /// "flagged", "complete" or "notFlagged".
    pub status: String,
    /// Today and the due day, "YYYY-MM-DD", in the user's zone. Graph wants a
    /// start whenever there is a due date.
    pub start: String,
    pub due: String,
    /// IANA zone name, as the calendar sends.
    pub zone: String,
    /// Some("") clears the note; None leaves it as it is.
    pub note: Option<String>,
}

fn flag_day(day: &str) -> Option<&str> {
    let b = day.as_bytes();
    (b.len() == 10 && b[4] == b'-' && b[7] == b'-' && day.bytes().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())).then_some(day)
}

fn flag_zone(zone: &str) -> &str {
    let z = zone.trim();
    if !z.is_empty() && z.len() <= 64 && z.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '_' | '-' | '+')) { z } else { "UTC" }
}

/// Noon, not midnight: a date-only reading of the UTC time Graph answers
/// with stays on the same day for every zone from UTC-12 to UTC+11.
fn flag_stamp(day: &str, zone: &str) -> serde_json::Value {
    serde_json::json!({ "dateTime": format!("{day}T12:00:00"), "timeZone": zone })
}

pub fn flag_request(message_id: &str, choice: &FlagChoice) -> Result<MailRequest, String> {
    let id = message_id.trim();
    if id.is_empty() {
        return Err("Choose a message.".into());
    }
    let zone = flag_zone(&choice.zone);
    let start = flag_day(choice.start.trim());
    let flag = match choice.status.as_str() {
        "flagged" => match (flag_day(choice.due.trim()), start) {
            (Some(due), Some(start)) => serde_json::json!({
                "flagStatus": "flagged",
                "startDateTime": flag_stamp(start.min(due), zone),
                "dueDateTime": flag_stamp(due, zone),
            }),
            (None, _) if choice.due.trim().is_empty() => serde_json::json!({ "flagStatus": "flagged" }),
            _ => return Err("Choose a due date.".into()),
        },
        "complete" => match start {
            Some(day) => serde_json::json!({ "flagStatus": "complete", "completedDateTime": flag_stamp(day, zone) }),
            None => serde_json::json!({ "flagStatus": "complete" }),
        },
        "notFlagged" => serde_json::json!({ "flagStatus": "notFlagged" }),
        _ => return Err("That flag is not available.".into()),
    };
    let mut body = serde_json::json!({ "flag": flag });
    if let Some(note) = &choice.note {
        let note = note.trim();
        if note.chars().count() > 255 || note.chars().any(char::is_control) {
            return Err("Keep the note to one line of 255 characters.".into());
        }
        body["singleValueExtendedProperties"] = serde_json::json!([{ "id": FLAG_NOTE_PROP, "value": note }]);
    }
    Ok(MailRequest {
        method: "PATCH".into(),
        url: format!("https://graph.microsoft.com/v1.0/me/messages/{}", path_segment(id)),
        body,
    })
}

pub fn set_flag(email: &str, message_ids: &[String], choice: &FlagChoice) -> Result<MailApplied, String> {
    if message_ids.is_empty() || message_ids.len() > 40 {
        return Err("Choose up to 40 messages.".into());
    }
    let requests = message_ids.iter().map(|id| flag_request(id, choice)).collect::<Result<Vec<_>, _>>()?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    Ok(apply_each(message_ids, &requests, |request| graph_send(&client, &token, request)))
}

fn note_expand() -> String {
    format!("$expand=singleValueExtendedProperties($filter={})", path_segment(&format!("id eq '{FLAG_NOTE_PROP}'")))
}

fn note_of(value: &serde_json::Value) -> String {
    value["singleValueExtendedProperties"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|p| p["id"].as_str().map(|id| id.eq_ignore_ascii_case(FLAG_NOTE_PROP)).unwrap_or(false))
        .and_then(|p| p["value"].as_str())
        .map(|s| s.trim().chars().take(255).collect())
        .unwrap_or_default()
}

pub fn flag_note_url(message_id: &str) -> Result<String, String> {
    if !linkable_id(message_id) {
        return Err("Choose a message.".into());
    }
    Ok(format!("https://graph.microsoft.com/v1.0/me/messages/{}?$select=id&{}", path_segment(message_id), note_expand()))
}

/// The note on one message's flag, "" when there is none.
pub fn flag_note(email: &str, message_id: &str) -> Result<String, String> {
    let url = flag_note_url(message_id.trim())?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    Ok(note_of(&graph_get(&client, &token, &url)?))
}

pub fn flagged_notes_url() -> String {
    format!(
        "https://graph.microsoft.com/v1.0/me/messages?$top=200&$select=id&$filter={}&{}",
        path_segment("flag/flagStatus eq 'flagged'"),
        note_expand()
    )
}

/// Every flagged message's note, in one call, for the Flagged view.
pub fn flagged_notes(email: &str) -> Result<Vec<(String, String)>, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let value = graph_get(&client, &token, &flagged_notes_url())?;
    Ok(value["value"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| Some((row["id"].as_str()?.to_string(), note_of(row))))
        .filter(|(_, note)| !note.is_empty())
        .collect())
}

/// Move a message to any folder, by the folder's server id.
pub fn move_request(message_id: &str, folder_id: &str) -> Result<MailRequest, String> {
    let id = message_id.trim();
    let folder = folder_id.trim();
    if id.is_empty() {
        return Err("Choose a message.".into());
    }
    if folder.is_empty() || folder.len() > 400 || folder.chars().any(|ch| ch.is_control()) {
        return Err("Choose a folder.".into());
    }
    Ok(MailRequest {
        method: "POST".into(),
        url: format!("https://graph.microsoft.com/v1.0/me/messages/{}/move", path_segment(id)),
        body: serde_json::json!({ "destinationId": folder }),
    })
}

#[derive(Default)]
pub struct OutgoingMail {
    pub subject: String,
    pub body_html: String,
    pub to: String,
    pub cc: String,
    pub bcc: String,
    /// "high" or "low"; anything else is normal.
    pub importance: String,
    pub read_receipt: bool,
    /// An alias to send as. Empty sends from the mailbox itself.
    pub from_address: String,
    /// Display names for recipients, by lower-case address (#70), so people
    /// see "Ada Lovelace" rather than ada@example.org. Optional.
    pub names: std::collections::HashMap<String, String>,
}

impl OutgoingMail {
    /// The cleaned display name for a recipient, if there is a usable one:
    /// no angle brackets, quotes, backslashes or control characters, not the
    /// address over again, and not too long.
    pub fn name_for(&self, address: &str) -> Option<String> {
        let raw = self.names.get(&address.trim().to_ascii_lowercase())?;
        let name: String = raw.chars().filter(|c| !c.is_control() && !matches!(c, '<' | '>' | '"' | '\\')).collect();
        let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
        if name.is_empty() || name.chars().count() > 120 || name.eq_ignore_ascii_case(address.trim()) {
            return None;
        }
        Some(name)
    }

    /// A Graph recipient, with its name when there is one.
    pub fn recipient_json(&self, address: String) -> serde_json::Value {
        match self.name_for(&address) {
            Some(name) => serde_json::json!({ "emailAddress": { "address": address, "name": name } }),
            None => serde_json::json!({ "emailAddress": { "address": address } }),
        }
    }
}

/// Importance and a read receipt, as Graph message fields.
pub fn add_flags(message: &mut serde_json::Value, mail: &OutgoingMail) {
    match mail.importance.trim().to_ascii_lowercase().as_str() {
        "high" => message["importance"] = serde_json::json!("high"),
        "low" => message["importance"] = serde_json::json!("low"),
        _ => message["importance"] = serde_json::json!("normal"),
    }
    message["isReadReceiptRequested"] = serde_json::json!(mail.read_receipt);
}

pub(crate) struct InlineImage {
    pub(crate) name: String,
    pub(crate) content_type: String,
    pub(crate) bytes_b64: String,
}

fn is_img_tag(html: &str, index: usize) -> bool {
    let bytes = html.as_bytes();
    if index + 4 > bytes.len() {
        return false;
    }
    let img = bytes[index + 1].eq_ignore_ascii_case(&b'i')
        && bytes[index + 2].eq_ignore_ascii_case(&b'm')
        && bytes[index + 3].eq_ignore_ascii_case(&b'g');
    if !img {
        return false;
    }
    matches!(bytes.get(index + 4).copied().unwrap_or(b'>'), b'>' | b'/' | b' ' | b'\t' | b'\n' | b'\r')
}

fn tag_end(html: &str, start: usize) -> Option<usize> {
    let bytes = html.as_bytes();
    let mut quote = 0u8;
    let mut index = start + 1;
    while index < bytes.len() {
        let byte = bytes[index];
        if quote != 0 {
            if byte == quote {
                quote = 0;
            }
        } else if byte == b'"' || byte == b'\'' {
            quote = byte;
        } else if byte == b'>' {
            return Some(index + 1);
        }
        index += 1;
    }
    None
}

fn src_value_range(tag: &str) -> Option<(usize, usize)> {
    let lower = tag.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut index = 0;
    while index + 4 < bytes.len() {
        let boundary = index == 0 || bytes[index - 1].is_ascii_whitespace() || bytes[index - 1] == b'<';
        if boundary && &bytes[index..index + 3] == b"src" {
            let mut cursor = index + 3;
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if cursor < bytes.len() && bytes[cursor] == b'=' {
                cursor += 1;
                while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                    cursor += 1;
                }
                if cursor >= tag.len() {
                    return None;
                }
                let quote = tag.as_bytes()[cursor];
                if quote == b'"' || quote == b'\'' {
                    let start = cursor + 1;
                    let end = tag[start..].find(quote as char)? + start;
                    return Some((start, end));
                }
                let start = cursor;
                let rest = tag[start..].find(|ch: char| ch.is_ascii_whitespace() || ch == '>').unwrap_or(tag.len() - start);
                return Some((start, start + rest));
            }
        }
        index += 1;
    }
    None
}

fn data_image(value: &str) -> Result<Option<(String, &'static str, String)>, String> {
    let trimmed = value.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("data:image/") {
        return Ok(None);
    }
    let meta = &trimmed[5..];
    let lower_meta = &lower[5..];
    let Some(mime_end) = lower_meta.find([';', ',']) else {
        return Ok(None);
    };
    let mime = &lower_meta[..mime_end];
    let (content_type, ext) = match mime {
        "image/png" => ("image/png", "png"),
        "image/jpeg" | "image/jpg" => ("image/jpeg", "jpg"),
        "image/gif" => ("image/gif", "gif"),
        "image/webp" => ("image/webp", "webp"),
        "image/bmp" => ("image/bmp", "bmp"),
        _ => return Ok(None),
    };
    let Some(marker) = lower_meta.find(";base64,") else {
        return Ok(None);
    };
    let payload = &meta[marker + 8..];
    let cleaned: String = payload.chars().filter(|ch| !ch.is_whitespace()).collect();
    if cleaned.len() > 2_000_000 {
        return Err("That message is too large to send.".into());
    }
    if cleaned.is_empty() {
        return Ok(None);
    }
    use base64::Engine;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(&cleaned)
        .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(&cleaned));
    let Ok(decoded) = decoded else {
        return Ok(None);
    };
    if decoded.is_empty() {
        return Ok(None);
    }
    if decoded.len() > 1_500_000 {
        return Err("That message is too large to send.".into());
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(decoded);
    Ok(Some((content_type.to_string(), ext, encoded)))
}

pub(crate) fn embed_inline_images(html: &str) -> Result<(String, Vec<InlineImage>), String> {
    let mut out = String::with_capacity(html.len());
    let mut images = Vec::new();
    let mut seen: HashMap<String, String> = HashMap::new();
    let mut total = 0usize;
    let mut index = 0;
    while index < html.len() {
        if html.as_bytes()[index] == b'<' && is_img_tag(html, index) {
            let Some(end) = tag_end(html, index) else {
                out.push_str(&html[index..]);
                break;
            };
            let tag = &html[index..end];
            if let Some((start, stop)) = src_value_range(tag) {
                if let Some((content_type, ext, b64)) = data_image(&tag[start..stop])? {
                    if total.saturating_add(b64.len()) > 3_000_000 {
                        return Err("That message is too large to send.".into());
                    }
                    let cid = if let Some(existing) = seen.get(&b64) {
                        existing.clone()
                    } else {
                        if images.len() >= 20 {
                            return Err("That message is too large to send.".into());
                        }
                        let name = format!("image{:03}.{}", images.len() + 1, ext);
                        total += b64.len();
                        seen.insert(b64.clone(), name.clone());
                        images.push(InlineImage {
                            name: name.clone(),
                            content_type,
                            bytes_b64: b64,
                        });
                        name
                    };
                    out.push_str(&tag[..start]);
                    out.push_str("cid:");
                    out.push_str(&cid);
                    out.push_str(&tag[stop..]);
                    index = end;
                    continue;
                }
            }
            out.push_str(tag);
            index = end;
        } else {
            let ch = html[index..].chars().next().unwrap_or('\u{FFFD}');
            out.push(ch);
            index += ch.len_utf8();
        }
    }
    Ok((out, images))
}

pub fn outgoing_request(mail: &OutgoingMail) -> Result<MailRequest, String> {
    let mut seen = std::collections::HashSet::new();
    let to = mail_addresses(&mail.to, &mut seen)?;
    let cc = mail_addresses(&mail.cc, &mut seen)?;
    let bcc = mail_addresses(&mail.bcc, &mut seen)?;
    if to.is_empty() && cc.is_empty() && bcc.is_empty() {
        return Err("Add a recipient.".into());
    }
    let subject = mail.subject.trim();
    if subject.chars().count() > 255 {
        return Err("The subject is too long.".into());
    }
    let (body_html, images) = embed_inline_images(&mail.body_html)?;
    if body_html.len() > 1_500_000 {
        return Err("That message is too large to send.".into());
    }
    let recipients = |list: Vec<String>| list.into_iter().map(|address| mail.recipient_json(address)).collect::<Vec<_>>();
    let mut message = serde_json::json!({
        "subject": subject,
        "body": { "contentType": "HTML", "content": body_html },
        "toRecipients": recipients(to),
        "ccRecipients": recipients(cc),
        "bccRecipients": recipients(bcc)
    });
    add_flags(&mut message, mail);
    if let Some(from) = sender_json(&mail.from_address)? {
        message["from"] = from;
    }
    if !images.is_empty() {
        message["attachments"] = serde_json::Value::Array(
            images
                .iter()
                .map(|image| {
                    serde_json::json!({
                        "@odata.type": "#microsoft.graph.fileAttachment",
                        "name": image.name,
                        "contentType": image.content_type,
                        "contentBytes": image.bytes_b64,
                        "contentId": image.name,
                        "isInline": true
                    })
                })
                .collect(),
        );
    }
    Ok(MailRequest {
        method: "POST".into(),
        url: "https://graph.microsoft.com/v1.0/me/sendMail".into(),
        body: serde_json::json!({
            "message": message,
            "saveToSentItems": true
        }),
    })
}

pub(crate) fn mail_addresses(raw: &str, seen: &mut std::collections::HashSet<String>) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    for part in raw.split([',', ';']) {
        let text = part.trim();
        if text.is_empty() {
            continue;
        }
        let address = one_address(text)?;
        if seen.insert(address.to_lowercase()) {
            out.push(address);
        }
    }
    if out.len() > 200 {
        return Err("Too many recipients.".into());
    }
    Ok(out)
}

fn one_address(text: &str) -> Result<String, String> {
    let bad = "Check the To, Cc, and Bcc addresses.";
    if text.len() > 254 || text.chars().any(|ch| ch.is_whitespace() || ch.is_control()) {
        return Err(bad.into());
    }
    let Some((local, domain)) = text.split_once('@') else {
        return Err(bad.into());
    };
    if text.matches('@').count() != 1
        || local.is_empty()
        || domain.len() < 3
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
        || local.chars().any(|ch| matches!(ch, '<' | '>' | '"' | '\\' | '/' | '(' | ')'))
    {
        return Err(bad.into());
    }
    Ok(text.to_string())
}

/// `from.emailAddress` for a send-as alias. Empty means the mailbox itself.
pub fn sender_json(from: &str) -> Result<Option<serde_json::Value>, String> {
    let address = from.trim();
    if address.is_empty() {
        return Ok(None);
    }
    let address = one_address(address)?;
    Ok(Some(serde_json::json!({ "emailAddress": { "address": address } })))
}

const MAYBE_SENT: &str = "Microsoft did not answer, so the message may have been sent. Look in Sent Items before sending it again.";

/// A send with no answer. Before the connection was made, nothing went out.
/// After it, the body may have gone up whole, so a lost reply and a wait
/// that ran out both mean Microsoft may have taken the message: this is one
/// request, and there is no telling how far it got.
fn send_lost(never_connected: bool, detail: &str) -> String {
    if never_connected {
        format!("Could not reach Microsoft Graph: {detail}")
    } else {
        MAYBE_SENT.into()
    }
}

pub fn send_mail(email: &str, mail: &OutgoingMail) -> Result<(), String> {
    if email.trim().is_empty() {
        return Err("That account is not signed in.".into());
    }
    let request = outgoing_request(mail)?;
    let body = serde_json::to_vec(&request.body).map_err(|_| "That message could not be prepared.".to_string())?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let method = reqwest::Method::from_bytes(request.method.as_bytes()).map_err(|_| "That mail action is not available.".to_string())?;
    let response = client
        .request(method, &request.url)
        .bearer_auth(&token)
        .header("Accept", "application/json")
        .header("Content-Type", "application/json")
        .timeout(transfer_timeout(body.len() as u64))
        .body(body)
        .send_graph(&token)
        .map_err(|err| send_lost(err.is_connect(), &err.to_string()))?;
    let status = response.status();
    if status.is_success() {
        return Ok(());
    }
    let reason = crate::compose::graph_reason(&response.text().unwrap_or_default());
    Err(match status.as_u16() {
        401 | 403 => "Sign in again to send mail.".into(),
        400 | 413 if !reason.is_empty() => format!("Microsoft refused that message: {reason}"),
        400 | 413 => "Microsoft refused that message.".into(),
        429 => "Microsoft is busy. The message is still in Outbox.".into(),
        // A 503 can come after Graph accepted the send (#78), so it is not
        // safe to send again on our own.
        500..=599 => MAYBE_SENT.into(),
        _ => "The message could not be sent. It is still in Outbox.".into(),
    })
}

/// A moved message gets a new id on the server.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct MovedId {
    pub from: String,
    pub to: String,
}

fn moved_id(from: &str, reply: &serde_json::Value) -> Option<MovedId> {
    let to = reply.get("id").and_then(|value| value.as_str())?.trim();
    if to.is_empty() || to == from {
        return None;
    }
    Some(MovedId { from: from.to_string(), to: to.to_string() })
}

/// What a run of mail actions did. A refusal is remembered, and the rest are
/// still sent: three at a time, which is what the mailbox allows at once.
/// The caller records `done` and `moved` before it reports `failed`.
#[derive(Debug, Default, PartialEq)]
pub struct MailApplied {
    /// The ids, as asked, whose action went through.
    pub done: Vec<String>,
    pub moved: Vec<MovedId>,
    pub failed: Option<String>,
}

/// An error here is before anything was sent: nothing changed.
///
/// Three requests at a time. A refusal is kept and the others still go:
/// stopping at the first one left the rest of a delete or a move waiting
/// on another click (#296).
pub fn apply_mail(email: &str, kind: &str, message_ids: &[String], destination: &str) -> Result<MailApplied, String> {
    if message_ids.is_empty() {
        return Err("Choose a message.".into());
    }
    if message_ids.len() > 40 {
        return Err("Choose fewer messages.".into());
    }
    let requests = message_ids
        .iter()
        .map(|id| if kind == "move" { move_request(id, destination) } else { mail_action_request(kind, id) })
        .collect::<Result<Vec<_>, _>>()?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    Ok(apply_each(message_ids, &requests, |request| graph_send(&client, &token, request)))
}

fn apply_each(
    message_ids: &[String],
    requests: &[MailRequest],
    send: impl Fn(&MailRequest) -> Result<serde_json::Value, String> + Sync,
) -> MailApplied {
    let jobs: Vec<(&String, &MailRequest)> = message_ids.iter().zip(requests).collect();
    let answers = crate::inline::in_order(&jobs, 3, |(id, request)| {
        let moves = |key: &str| request.body.get(key) == Some(&serde_json::json!(true));
        let relocates = request.url.ends_with("/move")
            || (request.url.ends_with("/markAsJunk") || request.url.ends_with("/markAsNotJunk")) && (moves("MoveToJunk") || moves("MoveToInbox"))
            || request.url.ends_with("/reportMessage") && moves("IsMessageMoveRequested");
        Some(((*id).clone(), relocates, send(request)))
    });
    let mut applied = MailApplied::default();
    for (id, relocates, reply) in answers.into_iter().flatten() {
        let reply = match reply {
            Ok(reply) => reply,
            Err(err) => {
                if applied.failed.is_none() {
                    applied.failed = Some(err);
                }
                continue;
            }
        };
        applied.done.push(id.clone());
        if relocates {
            applied.moved.extend(moved_id(id.trim(), &reply));
        }
    }
    applied
}

/// The grid. `bodyPreview` is enough for the few lines the block can show,
/// and the event's own text is fetched when it is opened. The body is asked
/// for here as well, as plain text (`EVENT_BODY_AS_TEXT`), and only read for
/// a link to join by: a Zoom or Webex link is often nowhere else. It is not
/// sent on to the page (`listed_event`).
const EVENT_VIEW_SELECT: &str = "id,subject,start,end,isAllDay,showAs,location,body,bodyPreview,organizer,attendees,isCancelled,responseStatus,isOrganizer,type,seriesMasterId,isReminderOn,reminderMinutesBeforeStart,onlineMeeting,onlineMeetingUrl";
/// Microsoft turns the body into text itself, with each link's address
/// after its words. An invitation's HTML is many times the size.
const EVENT_BODY_AS_TEXT: &str = "outlook.body-content-type=\"text\"";
/// A title search. No body: its matches are few and are opened one by one.
const EVENT_LIST_SELECT: &str = "id,subject,start,end,isAllDay,showAs,location,bodyPreview,organizer,attendees,isCancelled,responseStatus,isOrganizer,type,seriesMasterId,isReminderOn,reminderMinutesBeforeStart,onlineMeeting";
const EVENT_SELECT: &str = "id,subject,start,end,isAllDay,showAs,location,body,bodyPreview,organizer,attendees,isCancelled,responseStatus,isOrganizer,type,seriesMasterId,isReminderOn,reminderMinutesBeforeStart,onlineMeeting";
const CONTACT_SELECT: &str = "id,displayName,emailAddresses,businessPhones,mobilePhone,homePhones,jobTitle,companyName";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveCalendar {
    pub id: String,
    pub name: String,
    pub color: String,
    pub is_default: bool,
    /// The calendar can make Teams meetings (work and school accounts).
    pub teams: bool,
    /// You can add and change events on it. A calendar shared with you may
    /// be read-only.
    pub can_edit: bool,
    /// Whose calendar it is, when someone shared it with you.
    pub owner: String,
    /// The owner's display name, when Graph sent one.
    pub owner_name: String,
    /// The owner's address is someone else. Graph has no isSharedWithMe on a calendar.
    pub is_shared: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveAttendee {
    pub name: String,
    pub email: String,
    pub status: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveEvent {
    pub id: String,
    pub calendar_id: String,
    pub title: String,
    pub start: String,
    pub end: String,
    pub all_day: bool,
    pub show_as: String,
    pub location: String,
    pub notes: String,
    pub organizer_name: String,
    pub organizer_email: String,
    pub attendees: Vec<LiveAttendee>,
    /// accepted, tentative, declined, or empty when not answered yet.
    pub response: String,
    pub is_organizer: bool,
    /// singleInstance, occurrence, exception or seriesMaster.
    pub kind: String,
    pub series_master_id: String,
    /// Minutes before the start, or -1 for no reminder.
    pub reminder: i64,
    /// The Teams (or other) link to join, when there is one.
    pub join_url: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveContact {
    pub id: String,
    pub name: String,
    pub email: String,
    pub phone: String,
    pub title: String,
    pub company: String,
}

pub fn calendar_view_url(calendar_id: &str, start: &str, end: &str) -> Result<String, String> {
    let id = calendar_id.trim();
    if id.is_empty() {
        return Err("Choose a calendar.".into());
    }
    if start.trim().len() < 10 || end.trim().len() < 10 {
        return Err("Choose a date.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/calendars/{}/calendarView?startDateTime={}&endDateTime={}&$top=50&$select={EVENT_VIEW_SELECT}",
        path_segment(id),
        path_segment(start.trim()),
        path_segment(end.trim())
    ))
}

pub fn contact_body(name: &str, address: &str, phone: &str, title: &str, company: &str) -> Result<serde_json::Value, String> {
    let name = name.trim();
    let address = address.trim();
    if name.is_empty() {
        return Err("Enter a name.".into());
    }
    if !address.contains('@') || address.contains(' ') || address.starts_with('@') || address.ends_with('@') {
        return Err("Enter an email address.".into());
    }
    let mut body = serde_json::json!({
        "displayName": name,
        "emailAddresses": [{ "address": address, "name": name }]
    });
    if !phone.trim().is_empty() {
        body["businessPhones"] = serde_json::json!([phone.trim()]);
    }
    if !title.trim().is_empty() {
        body["jobTitle"] = serde_json::json!(title.trim());
    }
    if !company.trim().is_empty() {
        body["companyName"] = serde_json::json!(company.trim());
    }
    Ok(body)
}

/// The event's own text, for the editor. The grid only asked for the preview.
pub fn read_event_notes(email: &str, event_id: &str) -> Result<String, String> {
    let id = event_id.trim();
    if id.is_empty() {
        return Err("Choose an event.".into());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let url = format!(
        "https://graph.microsoft.com/v1.0/me/events/{}?$select=body,bodyPreview",
        path_segment(id)
    );
    let value = graph_get(&client, &token, &url)?;
    Ok(event_notes(&value))
}

/// Outlook's calendar colours, as Graph names them.
const CALENDAR_COLORS: [&str; 10] =
    ["auto", "lightBlue", "lightGreen", "lightOrange", "lightGray", "lightYellow", "lightTeal", "lightPink", "lightBrown", "lightRed"];

fn new_calendar_body(name: &str, color: &str) -> Result<serde_json::Value, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a calendar name.".into());
    }
    if name.chars().count() > 120 || name.chars().any(char::is_control) {
        return Err("That calendar name is too long.".into());
    }
    if !CALENDAR_COLORS.contains(&color) {
        return Err("Choose a colour.".into());
    }
    Ok(serde_json::json!({ "name": name, "color": color }))
}

fn new_calendar_error(err: String) -> String {
    if err.contains("(409") || err.contains("ErrorFolderExists") {
        "This account already has a calendar with that name.".into()
    } else {
        err
    }
}

pub fn create_calendar(email: &str, name: &str, color: &str) -> Result<LiveCalendar, String> {
    let body = new_calendar_body(name, color)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let url = "https://graph.microsoft.com/v1.0/me/calendars";
    let made = match graph_post(&client, &token, url, &body) {
        // Microsoft's own example sends only the name. A 400 made nothing,
        // so asking again without the colour can't make two.
        Err(err) if err.contains("(400") && !err.contains("ErrorFolderExists") => graph_post(&client, &token, url, &serde_json::json!({ "name": body["name"] })),
        other => other,
    }
    .map_err(new_calendar_error)?;
    let calendar = calendar_from_value(&made, email).ok_or_else(|| "Microsoft did not return the new calendar.".to_string())?;
    if calendar.color != color {
        // The page shows the chosen colour either way.
        let _ = client
            .patch(format!("{url}/{}", path_segment(&calendar.id)))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "color": color }))
            .send_graph(&token);
    }
    forget_calendar_list(email);
    Ok(calendar)
}

/// A calendar list is asked for once an hour. A refresh after that uses the
/// copy. Making a calendar drops the copy, so the next sync sees it.
const CALENDAR_LIST_FOR: Duration = Duration::from_secs(3600);

struct CalendarMemory {
    lists: HashMap<String, (Instant, Vec<LiveCalendar>)>,
    links: HashMap<String, String>,
    plain: HashSet<String>,
    /// Each calendar's series masters, as a delta walk last sent them.
    masters: HashMap<String, SeriesMasters>,
}

type SeriesMasters = HashMap<String, serde_json::Value>;

fn calendar_memory() -> &'static Mutex<CalendarMemory> {
    static MEMORY: std::sync::OnceLock<Mutex<CalendarMemory>> = std::sync::OnceLock::new();
    MEMORY.get_or_init(|| {
        Mutex::new(CalendarMemory { lists: HashMap::new(), links: HashMap::new(), plain: HashSet::new(), masters: HashMap::new() })
    })
}

fn calendar_email(email: &str) -> String {
    email.trim().to_ascii_lowercase()
}

pub fn forget_calendar_list(email: &str) {
    if let Ok(mut mem) = calendar_memory().lock() {
        mem.lists.remove(&calendar_email(email));
    }
}

fn cached_calendars(email: &str) -> Option<Vec<LiveCalendar>> {
    let mem = calendar_memory().lock().ok()?;
    let (at, list) = mem.lists.get(&calendar_email(email))?;
    if at.elapsed() < CALENDAR_LIST_FOR && !list.is_empty() { Some(list.clone()) } else { None }
}

fn store_calendars(email: &str, list: &[LiveCalendar]) {
    if let Ok(mut mem) = calendar_memory().lock() {
        mem.lists.insert(calendar_email(email), (Instant::now(), list.to_vec()));
    }
}

fn calendar_link_key(email: &str, calendar_id: &str, start: &str, end: &str) -> String {
    format!("{}\n{}\n{}\n{}", calendar_email(email), calendar_id, start.trim(), end.trim())
}

fn calendar_plain_key(email: &str, calendar_id: &str) -> String {
    format!("{}\n{}", calendar_email(email), calendar_id)
}

/// Graph's calendar delta. `$select` is not supported, so this is the
/// refresh, not the first paint: the first paint still uses `calendarView`.
pub fn calendar_delta_url(calendar_id: &str, start: &str, end: &str) -> Result<String, String> {
    let id = calendar_id.trim();
    if id.is_empty() {
        return Err("Choose a calendar.".into());
    }
    if start.trim().len() < 10 || end.trim().len() < 10 {
        return Err("Choose a date.".into());
    }
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/calendars/{}/calendarView/delta?startDateTime={}&endDateTime={}",
        path_segment(id),
        path_segment(start.trim()),
        path_segment(end.trim())
    ))
}

pub fn trusted_calendar_delta(url: &str) -> bool {
    const MAX_LEN: usize = 16384;
    if url.len() > MAX_LEN || url.len() < 16 {
        return false;
    }
    if url.chars().any(|ch| ch.is_whitespace() || ch.is_control()) {
        return false;
    }
    if !url.starts_with("https://graph.microsoft.com/") {
        return false;
    }
    let path = url.split('?').next().unwrap_or(url).to_ascii_lowercase();
    path.contains("/calendarview/delta") && !url.to_ascii_lowercase().contains("contentbytes")
}

pub struct CalendarDeltaPage {
    pub changed: Vec<serde_json::Value>,
    pub removed: Vec<String>,
    pub next: String,
    pub delta: String,
}

pub fn parse_calendar_delta(value: &serde_json::Value) -> CalendarDeltaPage {
    let mut changed = Vec::new();
    let mut removed = Vec::new();
    if let Some(items) = value.get("value").and_then(|item| item.as_array()) {
        for item in items {
            if item.get("@removed").is_some() {
                if let Some(id) = item.get("id").and_then(|id| id.as_str()).map(str::trim).filter(|id| !id.is_empty()) {
                    removed.push(id.to_string());
                }
            } else {
                changed.push(item.clone());
            }
        }
    }
    let take = |name: &str| {
        let url = value.get(name).and_then(|item| item.as_str()).unwrap_or("");
        if trusted_calendar_delta(url) { url.to_string() } else { String::new() }
    };
    CalendarDeltaPage { changed, removed, next: take("@odata.nextLink"), delta: take("@odata.deltaLink") }
}

fn calendar_delta_pages(client: &reqwest::blocking::Client, token: &str, start: &str) -> Result<CalendarDeltaPage, String> {
    let mut changed = Vec::new();
    let mut removed = Vec::new();
    let mut url = start.to_string();
    let mut delta = String::new();
    for _ in 0..CALENDAR_EVENT_PAGES {
        if !trusted_calendar_delta(&url) {
            return Err("That calendar link is not from Microsoft.".into());
        }
        // The delta takes no $select, so every row has its body. As text it
        // is a fraction of the size, and it is only read for a join link.
        let prefer = format!("odata.maxpagesize=50, {EVENT_BODY_AS_TEXT}");
        let page = graph_get_preferring(client, token, &url, Some(prefer)).map_err(|err| consent_message(&err))?;
        let parsed = parse_calendar_delta(&page);
        changed.extend(parsed.changed);
        removed.extend(parsed.removed);
        if !parsed.delta.is_empty() {
            delta = parsed.delta;
            break;
        }
        if parsed.next.is_empty() {
            break;
        }
        url = parsed.next;
    }
    Ok(CalendarDeltaPage { changed, removed, next: String::new(), delta })
}

/// What a calendar sync tells the page. `replaced` calendars were read in
/// full. The rest of `events` are changes, and `removed` left the window.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarWindow {
    pub calendars: Vec<LiveCalendar>,
    pub events: Vec<LiveEvent>,
    pub replaced: Vec<String>,
    pub removed: Vec<String>,
    pub listed: bool,
}

fn graph_events(items: &[serde_json::Value], calendar_id: &str) -> Vec<LiveEvent> {
    items.iter().filter_map(|item| listed_event(item, calendar_id)).collect()
}

/// The pages of a `calendarView`, with the bodies as text.
fn calendar_view_pages(client: &reqwest::blocking::Client, token: &str, start: &str) -> Result<Vec<serde_json::Value>, String> {
    let mut out = Vec::new();
    let mut next = Some(start.to_string());
    for _ in 0..CALENDAR_EVENT_PAGES {
        let Some(url) = next.take() else { break };
        let page = graph_get_preferring(client, token, &url, Some(EVENT_BODY_AS_TEXT.to_string())).map_err(|err| consent_message(&err))?;
        if let Some(items) = page.get("value").and_then(|value| value.as_array()) {
            out.extend(items.iter().cloned());
        }
        next = page.get("@odata.nextLink").and_then(|value| value.as_str()).map(str::to_string);
    }
    Ok(out)
}

/// What a delta walk's rows come to. `needs_full` means the rows alone
/// cannot be shown truthfully, and the calendar is read whole instead.
#[derive(Debug, Default)]
struct SettledDelta {
    events: Vec<LiveEvent>,
    removed: Vec<String>,
    needs_full: bool,
}

/// Masters remembered for one calendar. Past this the memory starts again,
/// and an occurrence that misses its master has the calendar read whole.
const SERIES_MASTERS_KEPT: usize = 300;

/// A delta row that is only an occurrence's own fields: its id, its times,
/// its type and its master's id. Microsoft's page says a delta row carries
/// what `calendarView` does, but for a series the delta sends the master
/// once and its occurrences like this. A whole row always has a subject (a
/// string, even when empty) and an all-day flag.
fn sparse_event(row: &serde_json::Value) -> bool {
    !row.get("subject").is_some_and(|item| item.is_string()) && !row.get("isAllDay").is_some_and(|item| item.is_boolean())
}

/// An occurrence as the page shows it: the master's title, place, all-day
/// flag, show-as, people, answer and meeting link, with the occurrence's
/// own id and times (and anything else it did send) over them.
fn join_occurrence(master: &serde_json::Value, row: &serde_json::Value) -> serde_json::Value {
    let mut whole = master.clone();
    if let (Some(whole), Some(own)) = (whole.as_object_mut(), row.as_object()) {
        whole.remove("recurrence");
        for (name, value) in own {
            if !value.is_null() {
                whole.insert(name.clone(), value.clone());
            }
        }
    }
    whole
}

/// Turn a delta walk's rows into events. `calendarView` never lists a
/// series master, and the delta does: a master is kept for joining and is
/// not an event of its own. A sparse occurrence takes the rest from its
/// master, from this walk or an earlier one. An exception arrives whole and
/// is kept as sent. On a later round (`incremental`) a row that is not
/// shown, such as a meeting its organiser cancelled, is removed from the
/// page, which still holds the old copy.
fn settle_calendar_delta(
    changed: &[serde_json::Value],
    removed: Vec<String>,
    calendar_id: &str,
    masters: &mut SeriesMasters,
    incremental: bool,
) -> SettledDelta {
    let mut out = SettledDelta { removed, ..SettledDelta::default() };
    let row_id = |row: &serde_json::Value| row.get("id").and_then(|id| id.as_str()).map(str::trim).filter(|id| !id.is_empty()).map(str::to_string);
    let is_master = |row: &serde_json::Value| row["type"].as_str() == Some("seriesMaster");
    // A series deleted whole: its occurrences are not always named one by
    // one, so the calendar is read again.
    for id in &out.removed {
        if masters.remove(id).is_some() && incremental {
            out.needs_full = true;
        }
    }
    let arriving: Vec<String> = changed.iter().filter(|row| is_master(row)).filter_map(row_id).collect();
    if masters.len() + arriving.len() > SERIES_MASTERS_KEPT {
        masters.clear();
    }
    for row in changed.iter().filter(|row| is_master(row)) {
        if let Some(id) = row_id(row) {
            masters.insert(id, row.clone());
        }
    }
    let mut with_children = HashSet::new();
    for row in changed.iter().filter(|row| !is_master(row)) {
        let Some(id) = row_id(row) else { continue };
        let master_id = row["seriesMasterId"].as_str().unwrap_or("").trim();
        if !master_id.is_empty() {
            with_children.insert(master_id.to_string());
        }
        let joined;
        let value = if sparse_event(row) {
            match masters.get(master_id) {
                Some(master) => {
                    joined = join_occurrence(master, row);
                    &joined
                }
                // Better the whole calendar again than a "(No title)" block.
                None => {
                    out.needs_full = true;
                    continue;
                }
            }
        } else {
            row
        };
        match listed_event(value, calendar_id) {
            Some(event) => out.events.push(event),
            None if incremental => out.removed.push(id),
            None => {}
        }
    }
    // A series changed and none of its days came with it: the page's copies
    // of those days are stale, and only a whole read brings them.
    if incremental && arriving.iter().any(|id| !with_children.contains(id)) {
        out.needs_full = true;
    }
    out
}

fn settle_walk(email: &str, calendar_id: &str, page: CalendarDeltaPage, incremental: bool) -> SettledDelta {
    let plain = calendar_plain_key(email, calendar_id);
    let mut masters = calendar_memory().lock().ok().and_then(|mut mem| mem.masters.remove(&plain)).unwrap_or_default();
    let settled = settle_calendar_delta(&page.changed, page.removed, calendar_id, &mut masters, incremental);
    if let Ok(mut mem) = calendar_memory().lock() {
        mem.masters.insert(plain, masters);
    }
    settled
}

fn read_graph_window(
    client: &reqwest::blocking::Client,
    token: &str,
    email: &str,
    calendar_id: &str,
    start: &str,
    end: &str,
    incremental: bool,
) -> Result<(Vec<LiveEvent>, Vec<String>, bool), String> {
    let key = calendar_link_key(email, calendar_id, start, end);
    let plain = calendar_plain_key(email, calendar_id);
    let skips_delta = calendar_memory().lock().ok().is_some_and(|mem| mem.plain.contains(&plain));
    if incremental && !skips_delta {
        let stored = calendar_memory().lock().ok().and_then(|mem| mem.links.get(&key).cloned()).filter(|link| trusted_calendar_delta(link));
        let mut gone = false;
        // Set when a walk's rows cannot be shown as they are. The link is
        // kept, and this round reads the calendar whole.
        let mut whole = false;
        if let Some(link) = stored.clone() {
            match calendar_delta_pages(client, token, &link) {
                Ok(mut page) => {
                    let delta = std::mem::take(&mut page.delta);
                    if !delta.is_empty() {
                        if let Ok(mut mem) = calendar_memory().lock() {
                            mem.links.insert(key.clone(), delta);
                        }
                    }
                    let settled = settle_walk(email, calendar_id, page, true);
                    if !settled.needs_full {
                        return Ok((settled.events, settled.removed, false));
                    }
                    whole = true;
                }
                Err(err) if delta_gone(&err) => {
                    if let Ok(mut mem) = calendar_memory().lock() {
                        mem.links.remove(&key);
                    }
                    gone = true;
                }
                Err(err) => return Err(err),
            }
        }
        if !whole && (stored.is_none() || gone) {
            if let Ok(url) = calendar_delta_url(calendar_id, start, end) {
                match calendar_delta_pages(client, token, &url) {
                    Ok(mut page) => {
                        let delta = std::mem::take(&mut page.delta);
                        if !delta.is_empty() {
                            if let Ok(mut mem) = calendar_memory().lock() {
                                mem.links.insert(key, delta);
                            }
                        }
                        let settled = settle_walk(email, calendar_id, page, false);
                        if !settled.needs_full {
                            return Ok((settled.events, Vec::new(), true));
                        }
                    }
                    Err(err) if crate::errors::refusal_status(&err) == Some(400) || delta_gone(&err) => {
                        if let Ok(mut mem) = calendar_memory().lock() {
                            mem.plain.insert(plain);
                        }
                    }
                    Err(err) => return Err(err),
                }
            }
        }
    }
    let items = calendar_view_pages(client, token, &calendar_view_url(calendar_id, start, end)?)?;
    Ok((graph_events(&items, calendar_id), Vec::new(), true))
}

pub fn fetch_calendar(email: &str, start: &str, end: &str, incremental: bool) -> Result<CalendarWindow, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let (calendars, listed) = if let Some(list) = cached_calendars(email) {
        (list, false)
    } else {
        let listed = graph_pages(
            &client,
            &token,
            "https://graph.microsoft.com/v1.0/me/calendars?$top=50&$select=id,name,color,isDefaultCalendar,allowedOnlineMeetingProviders,canEdit,owner",
            CALENDAR_LIST_PAGES,
        )?;
        let mut calendars = listed.iter().filter_map(|item| calendar_from_value(item, email)).collect::<Vec<_>>();
        calendars.sort_by(|left, right| right.is_default.cmp(&left.is_default).then(left.name.cmp(&right.name)));
        store_calendars(email, &calendars);
        (calendars, true)
    };
    let jobs = calendars.iter().take(24).map(|calendar| calendar.id.clone()).collect::<Vec<_>>();
    let read = by_threes(&jobs, |id| read_graph_window(&client, &token, email, id, start, end, incremental));
    let mut window = CalendarWindow { calendars, events: Vec::new(), replaced: Vec::new(), removed: Vec::new(), listed };
    let mut failed = 0usize;
    let mut first_error = None;
    for (id, result) in jobs.iter().zip(read) {
        match result {
            Ok((events, removed, full)) => {
                window.events.extend(events);
                window.removed.extend(removed);
                if full {
                    window.replaced.push(id.clone());
                }
            }
            Err(err) => {
                failed += 1;
                first_error.get_or_insert(err);
            }
        }
    }
    match first_error {
        Some(err) if failed == jobs.len() && !jobs.is_empty() => Err(err),
        _ => Ok(window),
    }
}

// ---- Searching the calendar on the server (2.0, #138) ----------------------
// The page searches the events it has loaded; this finds the rest, by title,
// on every calendar of the account. A series comes back as its master; the
// next occurrence after now is asked for, so the result opens on a real day.

pub const SEARCH_EVENTS_MAX: usize = 25;
/// The results pane, opened with Enter, lists far more than the search box.
pub const SEARCH_EVENTS_FULL: usize = 100;

/// How many matches to ask each calendar for.
pub fn search_limit(full: bool) -> usize {
    if full { SEARCH_EVENTS_FULL } else { SEARCH_EVENTS_MAX }
}

/// The text as an OData string literal's inside: quotes doubled, control
/// characters dropped, at most 80 characters.
pub fn odata_text(text: &str) -> String {
    text.trim().chars().filter(|c| !c.is_control()).take(80).collect::<String>().replace('\'', "''")
}

pub fn search_events_url(calendar_id: &str, text: &str, limit: usize) -> Result<String, String> {
    let id = calendar_id.trim();
    if id.is_empty() {
        return Err("Choose a calendar.".into());
    }
    let text = odata_text(text);
    if text.chars().count() < 2 {
        return Err("Type at least two letters.".into());
    }
    let filter = format!("contains(subject,'{text}')");
    Ok(format!(
        "https://graph.microsoft.com/v1.0/me/calendars/{}/events?$filter={}&$top={limit}&$select={EVENT_LIST_SELECT}",
        path_segment(id),
        path_segment(&filter)
    ))
}

/// What was typed, as words for Microsoft Search, which reads its query as a
/// language: capitals make AND, OR and NOT operators, and a colon, quotes,
/// brackets or a leading minus mean something too. `open` ends the last word
/// with *, so a word still being typed matches.
fn event_query(text: &str, open: bool) -> String {
    let plain = text.trim().chars().take(80).collect::<String>().to_lowercase();
    let mut words = plain
        .split(|c: char| !(c.is_alphanumeric() || "@._'-".contains(c)))
        .map(|word| word.trim_matches(|c: char| !c.is_alphanumeric()))
        .filter(|word| !word.is_empty())
        .map(str::to_string)
        .collect::<Vec<_>>();
    if open {
        if let Some(last) = words.last_mut() {
            last.push('*');
        }
    }
    words.join(" ")
}

/// The ids in a search reply. They come in Exchange's spelling, with / and +
/// where Graph's own ids have - and _.
fn event_hits(reply: &serde_json::Value) -> Vec<String> {
    let list = |value: &serde_json::Value| value.as_array().cloned().unwrap_or_default();
    list(&reply["value"])
        .iter()
        .flat_map(|part| list(&part["hitsContainers"]))
        .flat_map(|part| list(&part["hits"]))
        .filter_map(|hit| hit["hitId"].as_str().map(|id| id.trim().replace('/', "-").replace('+', "_")))
        .filter(|id| !id.is_empty())
        .collect()
}

/// One $batch that reads these events: a search hit has no place, people or
/// notes. A batch takes 20.
fn read_events_body(ids: &[String]) -> serde_json::Value {
    let requests = ids
        .iter()
        .take(20)
        .enumerate()
        .map(|(i, id)| {
            serde_json::json!({
                "id": i.to_string(),
                "method": "GET",
                "url": format!("/me/events/{}?$select={EVENT_SELECT}", path_segment(id)),
                "headers": { "Prefer": "outlook.timezone=\"UTC\"" }
            })
        })
        .collect::<Vec<_>>();
    serde_json::json!({ "requests": requests })
}

/// One page of matches, starting after the first `from`.
fn find_events_body(query: &str, from: usize) -> serde_json::Value {
    serde_json::json!({ "requests": [{ "entityTypes": ["event"], "query": { "queryString": query }, "from": from, "size": SEARCH_EVENTS_MAX }] })
}

/// Events of your own calendar with the words anywhere: place, people, notes.
/// Work and school accounts only. Microsoft refuses this search on a personal
/// account, which keeps the title search below, so a failure is not an error.
fn find_events(client: &reqwest::blocking::Client, token: &str, text: &str, limit: usize) -> Vec<serde_json::Value> {
    let mut ids = Vec::new();
    // Microsoft documents * for mail but not for events, so whole words are
    // tried as well when it finds nothing.
    for query in [event_query(text, true), event_query(text, false)] {
        if query.is_empty() {
            return Vec::new();
        }
        // Microsoft gives at most 25 events a page. A later page that fails
        // keeps the ones before it.
        while ids.len() < limit {
            let body = find_events_body(&query, ids.len());
            let Ok(reply) = graph_post(client, token, "https://graph.microsoft.com/v1.0/search/query", &body) else {
                if ids.is_empty() {
                    return Vec::new();
                }
                break;
            };
            let page = event_hits(&reply);
            let more = page.len() >= SEARCH_EVENTS_MAX;
            ids.extend(page);
            if !more {
                break;
            }
        }
        if !ids.is_empty() {
            break;
        }
    }
    // A batch that fails leaves out its own events only.
    ids.truncate(limit);
    ids.chunks(20)
        .filter_map(|some| graph_post(client, token, "https://graph.microsoft.com/v1.0/$batch", &read_events_body(some)).ok())
        .flat_map(|reply| reply["responses"].as_array().cloned().unwrap_or_default())
        .filter(|item| item["status"].as_u64() == Some(200))
        .map(|item| item["body"].clone())
        .collect()
}

pub fn next_instance_url(event_id: &str, from: &str, to: &str) -> String {
    format!(
        "https://graph.microsoft.com/v1.0/me/events/{}/instances?startDateTime={}&endDateTime={}&$top=1&$select={EVENT_SELECT}",
        path_segment(event_id.trim()),
        path_segment(from),
        path_segment(to)
    )
}

pub fn search_events(email: &str, text: &str, from: &str, to: &str, full: bool) -> Result<Vec<LiveEvent>, String> {
    let limit = search_limit(full);
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let listed = graph_pages(
        &client,
        &token,
        "https://graph.microsoft.com/v1.0/me/calendars?$top=50&$select=id,name,color,isDefaultCalendar,allowedOnlineMeetingProviders,canEdit,owner",
        CALENDAR_LIST_PAGES,
    )?;
    let calendars = listed.iter().filter_map(|item| calendar_from_value(item, email)).collect::<Vec<_>>();
    let jobs = calendars
        .iter()
        .take(24)
        .map(|calendar| Ok((calendar.id.clone(), search_events_url(&calendar.id, text, limit)?)))
        .collect::<Result<Vec<_>, String>>()?;
    let anywhere = std::thread::scope(|scope| {
        let anywhere = scope.spawn(|| find_events(&client, &token, text, limit));
        let pages = by_threes(&jobs, |(_, url)| graph_pages(&client, &token, url, 1));
        let read = jobs.iter().zip(pages).map(|((id, _), page)| (id.as_str(), page)).collect();
        Ok::<_, String>((anywhere.join().unwrap_or_default(), events_of_readable(read)?))
    })?;
    let (anywhere, mut found) = anywhere;
    let own = calendars.iter().find(|calendar| calendar.is_default).map_or("", |calendar| calendar.id.as_str());
    found.extend(anywhere.iter().filter_map(|item| event_from_value(item, own)));
    let mut seen = std::collections::HashSet::new();
    found.retain(|event| seen.insert(event.id.clone()));
    let mut out = Vec::new();
    let mut masters = 0usize;
    for event in found {
        if event.kind == "seriesMaster" {
            // Only so many series are followed to their next occurrence.
            masters += 1;
            if masters > limit / 5 {
                continue;
            }
            let url = next_instance_url(&event.id, from, to);
            if let Ok(items) = graph_pages(&client, &token, &url, 1) {
                if let Some(next) = items.iter().find_map(|item| event_from_value(item, &event.calendar_id)) {
                    out.push(next);
                    continue;
                }
            }
        }
        out.push(event);
    }
    out.truncate(limit * 3);
    Ok(out)
}

/// The events of the calendars that answered. A calendar shared with you can
/// refuse its events (or time out); the others still show. When every one
/// failed there is nothing to show, so the first error is the answer.
fn events_of_readable(read: Vec<(&str, Result<Vec<serde_json::Value>, String>)>) -> Result<Vec<LiveEvent>, String> {
    let asked = read.len();
    let mut events = Vec::new();
    let mut first_error = None;
    let mut failed = 0usize;
    for (calendar_id, items) in read {
        match items {
            Ok(items) => events.extend(items.iter().filter_map(|item| event_from_value(item, calendar_id))),
            Err(err) => {
                failed += 1;
                first_error.get_or_insert(err);
            }
        }
    }
    match first_error {
        Some(err) if failed == asked => Err(err),
        _ => Ok(events),
    }
}

pub fn fetch_contacts(email: &str) -> Result<Vec<LiveContact>, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let url = format!("https://graph.microsoft.com/v1.0/me/contacts?$top=100&$select={CONTACT_SELECT}");
    let listed = graph_pages(&client, &token, &url, 10)?;
    let mut people = listed.iter().filter_map(contact_from_value).collect::<Vec<_>>();
    people.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));
    Ok(people)
}

pub fn create_contact(
    email: &str,
    name: &str,
    address: &str,
    phone: &str,
    title: &str,
    company: &str,
) -> Result<LiveContact, String> {
    let body = contact_body(name, address, phone, title, company)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let saved = graph_post(&client, &token, "https://graph.microsoft.com/v1.0/me/contacts", &body)?;
    contact_from_value(&saved).ok_or_else(|| "Microsoft did not return the contact.".into())
}

pub fn update_contact(
    email: &str,
    contact_id: &str,
    name: &str,
    address: &str,
    phone: &str,
    title: &str,
    company: &str,
) -> Result<LiveContact, String> {
    let id = contact_id.trim();
    if id.is_empty() {
        return Err("That contact is not on the server.".into());
    }
    let body = contact_body(name, address, phone, title, company)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let url = format!("https://graph.microsoft.com/v1.0/me/contacts/{}", path_segment(id));
    let saved = crate::calendar::call(&client, &token, "PATCH", &url, Some(&body))
        .map_err(|(status, reason)| contact_refusal(status, &reason))?;
    contact_from_value(&saved).ok_or_else(|| "Microsoft did not return the contact.".into())
}

pub fn delete_contact(email: &str, contact_id: &str) -> Result<(), String> {
    let id = contact_id.trim();
    if id.is_empty() {
        return Err("That contact is not on the server.".into());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let url = format!("https://graph.microsoft.com/v1.0/me/contacts/{}", path_segment(id));
    match crate::calendar::call(&client, &token, "DELETE", &url, None) {
        Ok(_) | Err((404, _)) => Ok(()),
        Err((status, reason)) => Err(contact_refusal(status, &reason)),
    }
}

// ---- Contact lists (2.0, #17) ----------------------------------------------
// Outlook's personal distribution lists, through Graph's distributionList
// (generally available November 2026; Contacts.ReadWrite, already granted).
// Members come only with $expand=members on one list, so each list is read
// on its own. A member is a contact, a mailbox or a one-off address; its
// `id` is the key it was added with (the address, for the ones Mailroom adds).

const LIST_MAX: usize = 50;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ListMember {
    /// The key it was added with: an address, or a routing key.
    pub key: String,
    pub name: String,
    /// contact, oneOff, mailbox or privateDL.
    pub kind: String,
    /// The contact's id when kind is contact (the page finds its address).
    pub member_id: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContactList {
    pub id: String,
    pub name: String,
    pub members: Vec<ListMember>,
}

fn list_url(id: &str) -> String {
    format!("https://graph.microsoft.com/v1.0/me/distributionLists/{}", path_segment(id.trim()))
}

pub fn contact_list_from(value: &serde_json::Value) -> Option<ContactList> {
    let id = value["id"].as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let members = value["members"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let key = m["id"].as_str().unwrap_or("").trim().to_string();
            let member_id = m["memberId"].as_str().unwrap_or("").trim().to_string();
            (!key.is_empty() || !member_id.is_empty()).then(|| ListMember {
                key,
                name: m["displayName"].as_str().unwrap_or("").trim().chars().take(200).collect(),
                kind: m["type"].as_str().unwrap_or("oneOff").to_string(),
                member_id,
            })
        })
        .collect();
    Some(ContactList { id: id.to_string(), name: value["displayName"].as_str().unwrap_or("").trim().chars().take(200).collect(), members })
}

fn list_refusal(status: u16, reason: &str) -> String {
    match status {
        401 | 403 => "Sign in again to change contact lists.".into(),
        404 => "That contact list is no longer there.".into(),
        _ if !reason.is_empty() => format!("Microsoft did not save the contact list: {reason}"),
        _ => "Microsoft did not save the contact list.".into(),
    }
}

pub fn fetch_contact_lists(email: &str) -> Result<Vec<ContactList>, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let listed = graph_pages(&client, &token, "https://graph.microsoft.com/v1.0/me/distributionLists?$top=100&$select=id,displayName", 2)?;
    let mut out = Vec::new();
    for item in listed.iter().take(LIST_MAX) {
        let Some(id) = item["id"].as_str() else { continue };
        let url = format!("{}?$select=id,displayName&$expand=members", list_url(id));
        match graph_get(&client, &token, &url) {
            Ok(value) => out.extend(contact_list_from(&value)),
            // A list whose members can't be read still shows, empty.
            Err(_) => out.extend(contact_list_from(item)),
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

fn list_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Name the contact list.".into());
    }
    Ok(name.chars().take(200).collect())
}

pub fn create_contact_list(email: &str, name: &str) -> Result<ContactList, String> {
    let body = serde_json::json!({ "displayName": list_name(name)? });
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let saved = crate::calendar::call(&client, &token, "POST", "https://graph.microsoft.com/v1.0/me/distributionLists", Some(&body))
        .map_err(|(status, reason)| list_refusal(status, &reason))?;
    contact_list_from(&saved).ok_or_else(|| "Microsoft did not return the contact list.".into())
}

pub fn rename_contact_list(email: &str, list_id: &str, name: &str) -> Result<(), String> {
    let body = serde_json::json!({ "displayName": list_name(name)? });
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    crate::calendar::call(&client, &token, "PATCH", &list_url(list_id), Some(&body)).map_err(|(status, reason)| list_refusal(status, &reason))?;
    Ok(())
}

pub fn delete_contact_list(email: &str, list_id: &str) -> Result<(), String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    match crate::calendar::call(&client, &token, "DELETE", &list_url(list_id), None) {
        Ok(_) | Err((404, _)) => Ok(()),
        Err((status, reason)) => Err(list_refusal(status, &reason)),
    }
}

/// The addMembers body: each person as a one-off address with their name.
pub fn add_members_body(people: &[(String, String)]) -> Result<serde_json::Value, String> {
    let members: Vec<serde_json::Value> = people
        .iter()
        .filter(|(_, address)| address.contains('@') && !address.contains(char::is_whitespace))
        .take(500)
        .map(|(name, address)| serde_json::json!({ "displayName": name.trim(), "key": address.trim(), "type": "oneOff" }))
        .collect();
    if members.is_empty() {
        return Err("Choose someone with an email address.".into());
    }
    Ok(serde_json::json!({ "members": members }))
}

pub fn add_list_members(email: &str, list_id: &str, people: &[(String, String)]) -> Result<(), String> {
    let body = add_members_body(people)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    crate::calendar::call(&client, &token, "POST", &format!("{}/addMembers", list_url(list_id)), Some(&body)).map_err(|(status, reason)| list_refusal(status, &reason))?;
    Ok(())
}

/// deleteMembers names each one by its key and type.
pub fn remove_list_members(email: &str, list_id: &str, members: &[(String, String)]) -> Result<(), String> {
    let list: Vec<serde_json::Value> = members.iter().take(500).map(|(key, kind)| serde_json::json!({ "key": key, "type": if kind.is_empty() { "oneOff" } else { kind.as_str() } })).collect();
    if list.is_empty() {
        return Ok(());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    crate::calendar::call(&client, &token, "POST", &format!("{}/deleteMembers", list_url(list_id)), Some(&serde_json::json!({ "members": list }))).map_err(|(status, reason)| list_refusal(status, &reason))?;
    Ok(())
}

fn contact_refusal(status: u16, reason: &str) -> String {
    match status {
        401 | 403 => "Sign in again to change contacts.".into(),
        404 => "That contact is no longer there.".into(),
        _ if !reason.is_empty() => format!("Microsoft did not save the contact: {reason}"),
        _ => "Microsoft did not save the contact.".into(),
    }
}

fn calendar_owner(value: &serde_json::Value) -> (String, String) {
    let owner = &value["owner"];
    let address = owner["address"]
        .as_str()
        .or_else(|| owner["emailAddress"]["address"].as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let name = owner["name"]
        .as_str()
        .or_else(|| owner["emailAddress"]["name"].as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    (address, name)
}

fn calendar_from_value(value: &serde_json::Value, mailbox: &str) -> Option<LiveCalendar> {
    let id = value.get("id")?.as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let name = value.get("name").and_then(|item| item.as_str()).unwrap_or("").trim();
    let (owner, owner_name) = calendar_owner(value);
    let mine = mailbox.trim();
    let is_shared = owner.contains('@') && !owner.eq_ignore_ascii_case(mine);
    Some(LiveCalendar {
        id: id.to_string(),
        name: if name.is_empty() { "Calendar".into() } else { name.to_string() },
        color: value.get("color").and_then(|item| item.as_str()).unwrap_or("").to_string(),
        is_default: value.get("isDefaultCalendar").and_then(|item| item.as_bool()).unwrap_or(false),
        teams: value["allowedOnlineMeetingProviders"]
            .as_array()
            .is_some_and(|list| list.iter().any(|p| p.as_str() == Some("teamsForBusiness"))),
        can_edit: value.get("canEdit").and_then(|item| item.as_bool()).unwrap_or(true),
        owner,
        owner_name,
        is_shared,
    })
}

fn event_from_value(value: &serde_json::Value, calendar_id: &str) -> Option<LiveEvent> {
    if value.get("isCancelled").and_then(|item| item.as_bool()).unwrap_or(false) {
        return None;
    }
    let id = value.get("id")?.as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let title = value.get("subject").and_then(|item| item.as_str()).unwrap_or("").trim();
    let show_as = show_as_of(value.get("showAs").and_then(|item| item.as_str()).unwrap_or(""));
    // Graph's own all-day flag, or a holiday calendar that forgot it. Those
    // land as midnight UTC to a later midnight. In Eastern time that is
    // 19:00–24:00, so a United States holiday paints as a full day on
    // whichever calendar it was added to. A real 19:00–19:00 meeting keeps
    // its title and is not free, so it stays timed.
    let flagged = value.get("isAllDay").and_then(|item| item.as_bool()).unwrap_or(false);
    let whole = utc_whole_days(value.get("start")?, value.get("end")?);
    let all_day = flagged || (whole.is_some() && (show_as == "free" || title.is_empty()));
    let (start, end) = if all_day {
        if flagged {
            (event_date(value.get("start")?)?, event_date(value.get("end")?)?)
        } else {
            whole?
        }
    } else {
        (event_instant(value.get("start")?)?, event_instant(value.get("end")?)?)
    };
    let notes = event_notes(value);
    let organizer_name = value["organizer"]["emailAddress"]["name"].as_str().unwrap_or("").trim().to_string();
    let organizer_email = value["organizer"]["emailAddress"]["address"].as_str().unwrap_or("").trim().to_string();
    let attendees = value
        .get("attendees")
        .and_then(|item| item.as_array())
        .map(|list| list.iter().filter_map(attendee_from_value).collect())
        .unwrap_or_default();
    Some(LiveEvent {
        id: id.to_string(),
        calendar_id: calendar_id.to_string(),
        title: if title.is_empty() { "(No title)".into() } else { title.to_string() },
        start,
        end,
        all_day,
        show_as,
        location: value["location"]["displayName"].as_str().unwrap_or("").trim().to_string(),
        notes,
        organizer_name,
        organizer_email,
        attendees,
        response: crate::compose::response_word(value["responseStatus"]["response"].as_str().unwrap_or("")),
        is_organizer: value["isOrganizer"].as_bool().unwrap_or(false),
        kind: value["type"].as_str().unwrap_or("singleInstance").to_string(),
        series_master_id: value["seriesMasterId"].as_str().unwrap_or("").to_string(),
        reminder: if value["isReminderOn"].as_bool().unwrap_or(false) {
            value["reminderMinutesBeforeStart"].as_i64().unwrap_or(15).clamp(0, 40320)
        } else {
            -1
        },
        join_url: event_join_url(value),
    })
}

/// An event as the grid's list sends it: the short preview for notes,
/// whether Microsoft sent the body or not. The join link was read from the
/// whole body first, so the page needs no more of it.
fn listed_event(value: &serde_json::Value, calendar_id: &str) -> Option<LiveEvent> {
    let mut event = event_from_value(value, calendar_id)?;
    let preview = value.get("bodyPreview").and_then(|item| item.as_str()).unwrap_or("").trim();
    event.notes = clip_len(if preview.is_empty() { &event.notes } else { preview }, EVENT_PREVIEW_MAX);
    Some(event)
}

/// As long as Graph's own `bodyPreview`.
const EVENT_PREVIEW_MAX: usize = 255;

/// The link to join by. Microsoft's own online meeting first; then the
/// first Zoom, Meet, Teams or Webex link in the place, or in the event's
/// text, read whole and not as the clipped notes.
fn event_join_url(value: &serde_json::Value) -> String {
    let https = |item: &serde_json::Value| item.as_str().map(str::trim).filter(|url| url.starts_with("https://")).map(str::to_string);
    let text = |item: &serde_json::Value| item.as_str().and_then(crate::meeting::meeting_link);
    https(&value["onlineMeeting"]["joinUrl"])
        .or_else(|| https(&value["onlineMeetingUrl"]))
        .or_else(|| text(&value["location"]["displayName"]))
        .or_else(|| text(&value["body"]["content"]))
        .or_else(|| text(&value["bodyPreview"]))
        .unwrap_or_default()
}

fn attendee_from_value(value: &serde_json::Value) -> Option<LiveAttendee> {
    let email = value["emailAddress"]["address"].as_str().unwrap_or("").trim();
    if email.is_empty() {
        return None;
    }
    let name = value["emailAddress"]["name"].as_str().unwrap_or("").trim();
    Some(LiveAttendee {
        name: if name.is_empty() { email.to_string() } else { name.to_string() },
        email: email.to_string(),
        status: attendee_status(value["status"]["response"].as_str().unwrap_or("")),
    })
}

fn contact_from_value(value: &serde_json::Value) -> Option<LiveContact> {
    let id = value.get("id")?.as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let email = value
        .get("emailAddresses")
        .and_then(|item| item.as_array())
        .and_then(|list| {
            list.iter().find_map(|item| {
                item.get("address").and_then(|part| part.as_str()).map(str::trim).filter(|part| !part.is_empty())
            })
        })
        .unwrap_or("")
        .to_string();
    let mut name = value.get("displayName").and_then(|item| item.as_str()).unwrap_or("").trim().to_string();
    if name.is_empty() {
        name = email.clone();
    }
    if name.is_empty() {
        return None;
    }
    let phone = first_phone(value, "businessPhones")
        .or_else(|| text_field(value, "mobilePhone"))
        .or_else(|| first_phone(value, "homePhones"))
        .unwrap_or_default();
    Some(LiveContact {
        id: id.to_string(),
        name,
        email,
        phone,
        title: value.get("jobTitle").and_then(|item| item.as_str()).unwrap_or("").trim().to_string(),
        company: value.get("companyName").and_then(|item| item.as_str()).unwrap_or("").trim().to_string(),
    })
}

fn first_phone(value: &serde_json::Value, key: &str) -> Option<String> {
    value.get(key).and_then(|item| item.as_array()).and_then(|list| {
        list.iter().find_map(|item| item.as_str().map(str::trim).filter(|part| !part.is_empty()).map(str::to_string))
    })
}

fn text_field(value: &serde_json::Value, key: &str) -> Option<String> {
    value.get(key).and_then(|item| item.as_str()).map(str::trim).filter(|part| !part.is_empty()).map(str::to_string)
}

fn event_date(value: &serde_json::Value) -> Option<String> {
    let date_time = value.get("dateTime")?.as_str()?.trim();
    let date = date_time.get(0..10)?;
    if date.len() == 10 && date.as_bytes().get(4) == Some(&b'-') && date.as_bytes().get(7) == Some(&b'-') {
        Some(date.to_string())
    } else {
        None
    }
}

/// A clock time of midnight UTC, as a calendar date. Graph writes a holiday
/// this way, with or without a trailing Z.
pub(crate) fn utc_stamp_day(stamp: &str) -> Option<String> {
    let stamp = stamp.trim();
    if !(stamp.ends_with('Z') || stamp.ends_with('z')) {
        return None;
    }
    let bare = stamp.trim_end_matches(['Z', 'z']);
    let (date, time) = bare.split_once('T')?;
    let clock = time.split('.').next().unwrap_or(time);
    if date.len() == 10 && date.as_bytes().get(4) == Some(&b'-') && clock == "00:00:00" {
        Some(date.to_string())
    } else {
        None
    }
}

pub(crate) fn utc_stamp_span(start: &str, end: &str) -> Option<(String, String)> {
    let start_day = utc_stamp_day(start)?;
    let end_day = utc_stamp_day(end)?;
    if end_day > start_day { Some((start_day, end_day)) } else { None }
}

fn utc_midnight_day(value: &serde_json::Value) -> Option<String> {
    let date_time = value.get("dateTime")?.as_str()?.trim();
    if date_time.is_empty() {
        return None;
    }
    let zone = value.get("timeZone").and_then(|item| item.as_str()).unwrap_or("").trim();
    let utc_zone = zone.is_empty()
        || zone.eq_ignore_ascii_case("UTC")
        || zone.eq_ignore_ascii_case("tzone://Microsoft/Utc");
    if !utc_zone {
        return None;
    }
    if let Some(day) = utc_stamp_day(date_time) {
        return Some(day);
    }
    let (date, time) = date_time.split_once('T')?;
    let clock = time.split('.').next().unwrap_or(time);
    if date.len() == 10 && date.as_bytes().get(4) == Some(&b'-') && clock == "00:00:00" {
        Some(date.to_string())
    } else {
        None
    }
}

/// Start and end are both midnight UTC, and the end date is later.
fn utc_whole_days(start: &serde_json::Value, end: &serde_json::Value) -> Option<(String, String)> {
    let start_day = utc_midnight_day(start)?;
    let end_day = utc_midnight_day(end)?;
    if end_day > start_day { Some((start_day, end_day)) } else { None }
}

fn stamp_has_offset(stamp: &str) -> bool {
    if stamp.ends_with('Z') || stamp.ends_with('z') {
        return true;
    }
    let Some(tee) = stamp.find('T') else {
        return false;
    };
    let clock = &stamp[tee + 1..];
    clock.contains('+') || clock.contains('-')
}

fn event_instant(value: &serde_json::Value) -> Option<String> {
    let date_time = value.get("dateTime")?.as_str()?.trim();
    if date_time.is_empty() {
        return None;
    }
    if stamp_has_offset(date_time) {
        return Some(date_time.to_string());
    }
    let zone = value.get("timeZone").and_then(|item| item.as_str()).unwrap_or("");
    if zone.is_empty() || zone.eq_ignore_ascii_case("UTC") || zone.eq_ignore_ascii_case("tzone://Microsoft/Utc") {
        return Some(format!("{date_time}Z"));
    }
    match windows_to_utc(zone, date_time) {
        Some(utc) => Some(utc),
        None => Some(date_time.to_string()),
    }
}

/// Minutes east of UTC for a Windows zone at this civil time. `None` when
/// the name is not one this client converts.
fn windows_offset_minutes(zone: &str, year: i32, month: u32, day: u32, hour: u32, minute: u32) -> Option<i32> {
    let seasonal = |standard: i32, daylight: i32| {
        if north_american_dst(year, month, day, hour, minute) { daylight } else { standard }
    };
    let settled = |year_at: i32, month_at: u32, day_at: u32, hour_at: u32, fixed: i32, standard: i32, daylight: i32| {
        let on = (year, month, day, hour, minute) >= (year_at, month_at, day_at, hour_at, 0);
        if on { fixed } else { seasonal(standard, daylight) }
    };
    match zone.trim().to_ascii_lowercase().as_str() {
        // BC, Alberta and Manitoba stopped the autumn change on 1 November 2026
        // (tzdata 2026b). The new Windows names stay on the daylight offset.
        "pacific time (british columbia)" => Some(settled(2026, 11, 1, 2, -7 * 60, -8 * 60, -7 * 60)),
        "mountain time (alberta)" => Some(settled(2026, 11, 1, 2, -6 * 60, -7 * 60, -6 * 60)),
        "manitoba" => Some(settled(2026, 11, 1, 2, -5 * 60, -6 * 60, -5 * 60)),
        "pacific standard time" => Some(seasonal(-8 * 60, -7 * 60)),
        "mountain standard time" => Some(seasonal(-7 * 60, -6 * 60)),
        "us mountain standard time" => Some(-7 * 60),
        "central standard time" => Some(seasonal(-6 * 60, -5 * 60)),
        "canada central standard time" => Some(-6 * 60),
        "eastern standard time" => Some(seasonal(-5 * 60, -4 * 60)),
        "atlantic standard time" => Some(seasonal(-4 * 60, -3 * 60)),
        "yukon standard time" => Some(-7 * 60),
        "hawaiian standard time" => Some(-10 * 60),
        _ => None,
    }
}

/// Second Sunday in March at 02:00, through the first Sunday in November at 02:00.
fn north_american_dst(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> bool {
    let start = nth_weekday(year, 3, 0, 2);
    let end = nth_weekday(year, 11, 0, 1);
    let at = (month, day, hour, minute);
    at >= (3, start, 2, 0) && at < (11, end, 2, 0)
}

/// `n`th `weekday` of a month. Weekday 0 is Sunday.
fn nth_weekday(year: i32, month: u32, weekday: u32, n: u32) -> u32 {
    let first = civil_weekday(year, month, 1);
    let delta = (weekday + 7 - first) % 7;
    1 + delta + (n - 1) * 7
}

fn civil_weekday(year: i32, month: u32, day: u32) -> u32 {
    let days = civil_days(year, month, day);
    ((days + 4).rem_euclid(7)) as u32
}

fn civil_days(year: i32, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year } as i64;
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let mp = if month > 2 { month - 3 } else { month + 9 };
    let doy = (153 * mp as u64 + 2) / 5 + day as u64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe as i64 - 719468
}

fn days_to_civil(z: i64) -> (i32, u32, u32) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y as i32, m as u32, d as u32)
}

fn civil_parts(stamp: &str) -> Option<(i32, u32, u32, u32, u32, u32)> {
    let stamp = stamp.trim();
    let bytes = stamp.as_bytes();
    if bytes.len() < 19 {
        return None;
    }
    let piece = |at: usize, len: usize| stamp.get(at..at + len)?.parse::<u32>().ok();
    if bytes.get(4) != Some(&b'-') || bytes.get(7) != Some(&b'-') || bytes.get(10) != Some(&b'T') {
        return None;
    }
    if bytes.get(13) != Some(&b':') || bytes.get(16) != Some(&b':') {
        return None;
    }
    let year: i32 = stamp.get(0..4)?.parse().ok()?;
    let month = piece(5, 2)?;
    let day = piece(8, 2)?;
    let hour = piece(11, 2)?;
    let minute = piece(14, 2)?;
    let second = piece(17, 2)?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    Some((year, month, day, hour, minute, second))
}

/// A Windows-zone wall clock as a UTC stamp. Unknown names stay unconverted.
fn windows_to_utc(zone: &str, stamp: &str) -> Option<String> {
    let (year, month, day, hour, minute, second) = civil_parts(stamp)?;
    let offset = windows_offset_minutes(zone, year, month, day, hour, minute)?;
    let mut mins = hour as i32 * 60 + minute as i32 - offset;
    let mut days = civil_days(year, month, day);
    while mins < 0 {
        mins += 24 * 60;
        days -= 1;
    }
    while mins >= 24 * 60 {
        mins -= 24 * 60;
        days += 1;
    }
    let (y, m, d) = days_to_civil(days);
    Some(format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{second:02}Z", mins / 60, mins % 60))
}

fn show_as_of(value: &str) -> String {
    match value.trim().to_ascii_lowercase().as_str() {
        "free" => "free",
        "tentative" => "tentative",
        "oof" => "oof",
        _ => "busy",
    }
    .into()
}

fn attendee_status(value: &str) -> String {
    match value.trim().to_ascii_lowercase().as_str() {
        "accepted" => "accepted",
        "tentativelyaccepted" => "tentative",
        "declined" => "declined",
        _ => "none",
    }
    .into()
}

fn clip_len(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn event_notes(value: &serde_json::Value) -> String {
    let body = value.get("body");
    let content = body
        .and_then(|item| item.get("content"))
        .and_then(|item| item.as_str())
        .unwrap_or("");
    let kind = body
        .and_then(|item| item.get("contentType"))
        .and_then(|item| item.as_str())
        .unwrap_or("");
    let text = if content.trim().is_empty() {
        String::new()
    } else if kind.eq_ignore_ascii_case("html") {
        html_to_text(content)
    } else {
        content.to_string()
    };
    let text = tidy_plain(&text);
    if text.is_empty() {
        return clip_len(
            value
                .get("bodyPreview")
                .and_then(|item| item.as_str())
                .unwrap_or("")
                .trim(),
            4000,
        );
    }
    clip_len(&text, 4000)
}

struct OpenAnchor {
    href_raw: String,
    start: usize,
}

fn anchor_href(tag: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let mut from = 0usize;
    while let Some(rel) = lower[from..].find("href") {
        let abs = from + rel;
        let boundary = abs == 0 || lower.as_bytes()[abs - 1].is_ascii_whitespace();
        from = abs + 4;
        if !boundary {
            continue;
        }
        let after = tag[from..].trim_start();
        let Some(after) = after.strip_prefix('=') else {
            continue;
        };
        let after = after.trim_start();
        let mut chars = after.chars();
        let quote = chars.next()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        let rest = chars.as_str();
        let end = rest.find(quote)?;
        return Some(rest[..end].to_string());
    }
    None
}

fn finish_anchor(out: &mut String, anchor: OpenAnchor) {
    let href = decode_basic_entities(&anchor.href_raw);
    if !allowed_link(&href) {
        return;
    }
    let visible = decode_basic_entities(&out[anchor.start..]);
    if visible.contains(&href) {
        return;
    }
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str(&anchor.href_raw);
}

pub(crate) fn html_to_text(html: &str) -> String {
    let mut out = String::new();
    let mut anchor: Option<OpenAnchor> = None;
    let mut no_more_tags = false;
    let mut i = 0;
    while i < html.len() {
        let rest = &html[i..];
        if rest.as_bytes()[0] == b'<' && !no_more_tags {
            let starts = |prefix: &str| rest.get(..prefix.len()).is_some_and(|p| p.eq_ignore_ascii_case(prefix));
            if starts("<script") || starts("<style") {
                let end = if starts("<script") { "</script>" } else { "</style>" };
                i += find_ascii_ci(rest, end).map(|pos| pos + end.len()).unwrap_or(rest.len());
                continue;
            }
            // With no '>' left, no later '<' starts a tag either; looking
            // again at every '<' would take time in the square of the size.
            let found = rest.find('>');
            no_more_tags = found.is_none();
            if let Some(end) = found {
                let tag = rest[1..end].trim();
                let closing = tag.starts_with('/');
                let name = tag
                    .trim_start_matches('/')
                    .split_whitespace()
                    .next()
                    .unwrap_or("")
                    .trim_end_matches('/')
                    .to_ascii_lowercase();
                if name == "a" && !closing {
                    if let Some(prev) = anchor.take() {
                        finish_anchor(&mut out, prev);
                    }
                    if let Some(href) = anchor_href(tag) {
                        let opened = OpenAnchor { href_raw: href, start: out.len() };
                        if tag.trim_end().ends_with('/') {
                            finish_anchor(&mut out, opened);
                        } else {
                            anchor = Some(opened);
                        }
                    }
                } else if closing && name == "a" {
                    if let Some(prev) = anchor.take() {
                        finish_anchor(&mut out, prev);
                    }
                } else if name == "br" || (closing && matches!(name.as_str(), "p" | "div" | "li" | "tr" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote")) {
                    out.push('\n');
                }
                i += end + 1;
                continue;
            }
        }
        let ch = rest.chars().next().unwrap_or('\u{FFFD}');
        out.push(ch);
        i += ch.len_utf8();
    }
    if let Some(prev) = anchor.take() {
        finish_anchor(&mut out, prev);
    }
    decode_basic_entities(&out)
}

/// Where `needle` (ASCII) first occurs in `hay`, ignoring ASCII case.
fn find_ascii_ci(hay: &str, needle: &str) -> Option<usize> {
    let needle = needle.as_bytes();
    hay.as_bytes().windows(needle.len()).position(|w| w.eq_ignore_ascii_case(needle))
}

fn decode_basic_entities(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        // No entity is longer than "#x10FFFF"; looking further for ';' at
        // every '&' would take time in the square of the size.
        let Some(end) = after.bytes().take(12).position(|b| b == b';') else {
            out.push('&');
            rest = after;
            continue;
        };
        let entity = &after[..end];
        if let Some(ch) = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            _ => None,
        } {
            out.push(ch);
        } else if let Some(num) = entity.strip_prefix("#x").or_else(|| entity.strip_prefix("#X")) {
            if let Some(ch) = u32::from_str_radix(num, 16).ok().and_then(char::from_u32) {
                out.push(ch);
            }
        } else if let Some(num) = entity.strip_prefix('#') {
            if let Some(ch) = num.parse::<u32>().ok().and_then(char::from_u32) {
                out.push(ch);
            }
        } else {
            out.push('&');
            rest = after;
            continue;
        }
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    out
}

fn tidy_plain(text: &str) -> String {
    let mut lines = Vec::new();
    for line in text.split('\n') {
        let collapsed = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if collapsed.is_empty() {
            if lines.last().is_some_and(|item: &String| !item.is_empty()) {
                lines.push(String::new());
            }
        } else {
            lines.push(collapsed);
        }
    }
    while lines.last().is_some_and(|item| item.is_empty()) {
        lines.pop();
    }
    lines.join("\n")
}

pub(crate) fn graph_pages(
    client: &reqwest::blocking::Client,
    token: &str,
    start: &str,
    limit: usize,
) -> Result<Vec<serde_json::Value>, String> {
    let mut out = Vec::new();
    let mut next = Some(start.to_string());
    let mut pages = 0usize;
    while let Some(url) = next.take() {
        if pages >= limit {
            break;
        }
        pages += 1;
        let page = graph_get(client, token, &url).map_err(|err| consent_message(&err))?;
        if let Some(items) = page.get("value").and_then(|value| value.as_array()) {
            out.extend(items.iter().cloned());
        }
        next = page.get("@odata.nextLink").and_then(|value| value.as_str()).map(str::to_string);
    }
    Ok(out)
}

fn graph_post(
    client: &reqwest::blocking::Client,
    token: &str,
    url: &str,
    body: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let response = client
        .post(url)
        .bearer_auth(token)
        .header("Accept", "application/json")
        .json(body)
        .send_graph(token)
        .map_err(|err| format!("Could not reach Microsoft Graph: {err}"))?;
    let status = response.status();
    let text = response.text().unwrap_or_default();
    if !status.is_success() {
        return Err(consent_message(&format!("Graph refused the request ({status}). {}", clip(&text))));
    }
    if text.trim().is_empty() {
        return Ok(serde_json::Value::Null);
    }
    serde_json::from_str(&text).map_err(|_| "Graph sent an unreadable response.".into())
}

fn consent_message(err: &str) -> String {
    if err.contains("(403") {
        "Sign in again to read the calendar and contacts.".into()
    } else {
        err.to_string()
    }
}

fn graph_send(client: &reqwest::blocking::Client, token: &str, request: &MailRequest) -> Result<serde_json::Value, String> {
    let method = reqwest::Method::from_bytes(request.method.as_bytes()).map_err(|_| "That mail action is not available.".to_string())?;
    let response = client
        .request(method, &request.url)
        .bearer_auth(&token)
        .header("Accept", "application/json")
        .json(&request.body)
        .send_graph(&token)
        .map_err(|err| format!("Could not reach Microsoft Graph: {err}"))?;
    let status = response.status();
    let text = response.text().unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Graph refused the request ({status}). {}", clip(&text)));
    }
    Ok(serde_json::from_str(&text).unwrap_or(serde_json::Value::Null))
}

/// smtp: and SMTP: proxy addresses, primary (SMTP) first, without the prefix.
pub fn smtp_aliases(value: &serde_json::Value) -> Vec<String> {
    let mut primary = Vec::new();
    let mut other = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let Some(list) = value.get("proxyAddresses").and_then(|item| item.as_array()) else {
        return Vec::new();
    };
    for item in list {
        let Some(raw) = item.as_str() else { continue };
        let Some((kind, addr)) = raw.split_once(':') else { continue };
        if !kind.eq_ignore_ascii_case("smtp") {
            continue;
        }
        let addr = addr.trim();
        if one_address(addr).is_err() {
            continue;
        }
        if !seen.insert(addr.to_lowercase()) {
            continue;
        }
        if kind.bytes().all(|byte| !byte.is_ascii_lowercase()) {
            primary.push(addr.to_string());
        } else {
            other.push(addr.to_string());
        }
    }
    primary.append(&mut other);
    primary
}

pub fn aliases(email: &str) -> Result<Vec<String>, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let me = graph_get(
        &client,
        &token,
        "https://graph.microsoft.com/v1.0/me?$select=proxyAddresses,mail,userPrincipalName",
    )?;
    Ok(smtp_aliases(&me))
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchFolder {
    pub id: String,
    pub name: String,
    pub filter: String,
}

/// A search folder matches the words in the subject. Quotes are escaped.
pub fn search_filter_query(query: &str) -> Result<String, String> {
    let text = query.trim();
    if text.is_empty() {
        return Err("Enter a search.".into());
    }
    if text.chars().count() > 180 || text.chars().any(|ch| ch.is_control()) {
        return Err("That search cannot be saved.".into());
    }
    Ok(format!("contains(subject,'{}')", text.replace('\'', "''")))
}

pub fn search_folder_body(name: &str, query: &str, sources: &[String]) -> Result<serde_json::Value, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a name.".into());
    }
    if name.chars().count() > 120 || name.chars().any(|ch| ch.is_control()) {
        return Err("That name cannot be used.".into());
    }
    if sources.is_empty() || sources.len() > 40 {
        return Err("Choose a folder to search.".into());
    }
    let mut ids = Vec::new();
    for id in sources {
        let id = id.trim();
        if id.is_empty() || id.len() > 400 || id.chars().any(|ch| ch.is_control()) {
            return Err("Choose a folder to search.".into());
        }
        ids.push(id.to_string());
    }
    Ok(serde_json::json!({
        "@odata.type": "microsoft.graph.mailSearchFolder",
        "displayName": name,
        "includeNestedFolders": true,
        "sourceFolderIds": ids,
        "filterQuery": search_filter_query(query)?
    }))
}

fn search_folder_from(value: &serde_json::Value) -> Option<SearchFolder> {
    let id = value.get("id")?.as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let name = value.get("displayName").and_then(|item| item.as_str()).unwrap_or("").trim();
    Some(SearchFolder {
        id: id.to_string(),
        name: if name.is_empty() { "Search".into() } else { name.to_string() },
        filter: value.get("filterQuery").and_then(|item| item.as_str()).unwrap_or("").to_string(),
    })
}

pub fn list_search_folders(email: &str) -> Result<Vec<SearchFolder>, String> {
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let listed = graph_pages(
        &client,
        &token,
        // No $select: childFolders is typed as mailFolder, which has no
        // filterQuery, so naming it was a 400 on every start, once per
        // Microsoft account (logged since 1.3.8). Unselected, each comes back
        // as a mailSearchFolder with its filterQuery.
        "https://graph.microsoft.com/v1.0/me/mailFolders/searchfolders/childFolders?$top=50",
        4,
    )?;
    Ok(listed.iter().filter(|item| !outlook_internal_search_folder(item)).filter_map(search_folder_from).collect())
}

/// Search folders Outlook keeps for itself, not ones a person made: anything
/// marked hidden, and Outlook on the web's filtered views ("OwaFV15.1AllFocused…",
/// "…AllOther…", "…UnreadFocused…"), which back its Focused, Other and Unread
/// filters. Listed, they showed as folders with machine names; deleted, OWA's
/// filters would break. So they are left alone and not shown.
fn outlook_internal_search_folder(value: &serde_json::Value) -> bool {
    if value.get("isHidden").and_then(|item| item.as_bool()).unwrap_or(false) {
        return true;
    }
    value.get("displayName").and_then(|item| item.as_str()).is_some_and(|name| name.trim_start().starts_with("OwaFV"))
}

pub fn create_search_folder(email: &str, name: &str, query: &str, sources: &[String]) -> Result<SearchFolder, String> {
    let body = search_folder_body(name, query, sources)?;
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let saved = graph_post(
        &client,
        &token,
        "https://graph.microsoft.com/v1.0/me/mailFolders/searchfolders/childFolders",
        &body,
    )?;
    search_folder_from(&saved).ok_or_else(|| "Microsoft did not return the search folder.".into())
}

pub fn delete_search_folder(email: &str, folder_id: &str) -> Result<(), String> {
    let id = folder_id.trim();
    if id.is_empty() {
        return Err("That search folder is not on the server.".into());
    }
    let token = auth::access_token_for(email)?;
    let client = http_client()?;
    let url = format!("https://graph.microsoft.com/v1.0/me/mailFolders/{}", path_segment(id));
    match crate::calendar::call(&client, &token, "DELETE", &url, None) {
        Ok(_) | Err((404, _)) => Ok(()),
        Err((401 | 403, _)) => Err("Sign in again to change folders.".into()),
        Err((_, reason)) if !reason.is_empty() => Err(format!("Microsoft did not remove the search folder: {reason}")),
        Err(_) => Err("Microsoft did not remove the search folder.".into()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_window_listing_that_stops_early_is_not_the_whole_folder() {
        assert_eq!(window_walk(None, 0, 20, true), WindowWalk::Done);
        assert_eq!(window_walk(Some("  "), 0, 20, true), WindowWalk::Done);
        assert_eq!(window_walk(Some("https://graph.microsoft.com/next"), 0, 20, true), WindowWalk::Next("https://graph.microsoft.com/next".into()));
        assert_eq!(window_walk(Some("https://graph.microsoft.com/next"), 19, 20, true), WindowWalk::Incomplete, "the page budget is spent");
        assert_eq!(window_walk(Some("http://elsewhere"), 0, 20, false), WindowWalk::Incomplete, "an untrusted link is not followed");
    }

    #[test]
    fn window_ids_ask_only_for_ids_in_the_window() {
        let url = window_ids_url("AQMk/inbox==", "2026-08-05T00:00:00Z").unwrap();
        assert!(url.starts_with("https://graph.microsoft.com/v1.0/me/mailFolders/"));
        assert!(url.contains("$select=id&") || url.ends_with("$select=id"));
        assert!(url.contains("$top=1000"));
        assert!(url.contains("receivedDateTime%20ge%202026-08-05T00%3A00%3A00Z") || url.contains("receivedDateTime ge 2026-08-05T00:00:00Z") || url.contains("receivedDateTime%20ge%202026-08-05T00:00:00Z"), "{url}");
        assert!(!url.contains("$expand"));
        assert!(window_ids_url(" ", "").is_err());
        assert!(!window_ids_url("f", "").unwrap().contains("$filter"));
    }

    #[test]
    fn a_large_body_is_given_longer_than_forty_five_seconds() {
        assert_eq!(transfer_timeout(0).as_secs(), 60);
        assert_eq!(transfer_timeout(50_000).as_secs(), 61);
        assert_eq!(transfer_timeout(25 * 1024 * 1024).as_secs(), 60 + (25 * 1024 * 1024) / 50_000);
        assert_eq!(transfer_timeout(u64::MAX).as_secs(), 20 * 60);
    }

    #[test]
    fn a_send_that_got_no_answer_may_have_gone() {
        // Out of time, or the reply was lost: the body may be with Microsoft.
        assert_eq!(send_lost(false, "operation timed out"), MAYBE_SENT);
        assert!(send_lost(false, "connection closed").contains("may have been sent"));
        // Never connected: nothing went out.
        assert!(send_lost(true, "dns error").starts_with("Could not reach Microsoft Graph"));
    }

    fn batch_row(id: &str) -> serde_json::Value {
        serde_json::json!({
            "id": id, "subject": "Hello", "receivedDateTime": "2026-12-01T12:00:00Z", "parentFolderId": "inbox",
            "from": { "emailAddress": { "name": "Ada", "address": "ada@example.com" } }
        })
    }

    #[test]
    fn a_throttled_read_in_a_batch_does_not_lose_the_rows_that_came() {
        let reply = serde_json::json!({ "responses": [
            { "id": "0", "status": 200, "body": batch_row("m0") },
            { "id": "1", "status": 429, "headers": { "Retry-After": "3" }, "body": { "error": { "code": "ApplicationThrottled" } } },
            { "id": "2", "status": 404 },
            { "id": "3", "status": 503, "headers": { "retry-after": "7" } },
            { "id": "4", "status": 200, "body": batch_row("m4") },
            { "id": "5", "status": 500 },
            { "id": "9", "status": 200, "body": batch_row("stray") }
        ] });
        let round = sort_batch(&[0, 1, 2, 3, 4, 5], &reply);
        let got: Vec<(usize, &str)> = round.found.iter().map(|(place, hit)| (*place, hit.message.id.as_str())).collect();
        assert_eq!(got, vec![(0, "m0"), (4, "m4")]);
        assert_eq!(round.again, vec![1, 3]);
        assert_eq!(round.wait, Some(7));
        assert_eq!(round.refused, vec![5]);
        assert!(round.error.contains("(500)"));

        // The second round asks only for the two that were throttled, and
        // its answers land in their own places in the chunk.
        let ids = ["a", "b", "c", "d", "e", "f"].map(String::from);
        let asking: Vec<String> = round.again.iter().map(|place| ids[*place].clone()).collect();
        assert_eq!(message_batch(&asking).unwrap()["requests"].as_array().unwrap().len(), 2);
        let second = sort_batch(&round.again, &serde_json::json!({ "responses": [
            { "id": "1", "status": 200, "body": batch_row("m3") },
            { "id": "0", "status": 200, "body": batch_row("m1") }
        ] }));
        let got: Vec<(usize, &str)> = second.found.iter().map(|(place, hit)| (*place, hit.message.id.as_str())).collect();
        assert_eq!(got, vec![(3, "m3"), (1, "m1")]);
        assert!(second.again.is_empty() && second.refused.is_empty() && second.error.is_empty());
    }

    #[test]
    fn a_backfill_round_that_adds_nothing_lists_the_window_again() {
        // Forty ids asked for, all gone from the server: nothing added.
        assert!(backfill_lists_again(0, 60));
        assert!(backfill_lists_again(12, 0));
        assert!(!backfill_lists_again(12, 60));
        // A refused id is still to fetch.
        assert_eq!(backfill_remaining(100, 40, 0), 60);
        assert_eq!(backfill_remaining(40, 40, 3), 3);
        assert_eq!(backfill_remaining(10, 10, 0), 0);
    }

    #[test]
    fn window_listings_are_few_and_do_not_last() {
        let start = Instant::now();
        let mut map = WindowIds::new();
        keep_window_ids(&mut map, "a".into(), vec!["1".into()], start);
        assert_eq!(kept_window_ids(&map, "a", start + Duration::from_secs(60)), Some(vec!["1".to_string()]));
        assert_eq!(kept_window_ids(&map, "a", start + WINDOW_IDS_FOR), None);
        for (n, key) in ["b", "c", "d", "e", "f"].iter().enumerate() {
            keep_window_ids(&mut map, key.to_string(), Vec::new(), start + Duration::from_secs(n as u64 + 1));
        }
        assert_eq!(map.len(), WINDOW_IDS_KEPT);
        assert!(!map.contains_key("a") && !map.contains_key("b") && map.contains_key("f"));
        // An old listing is dropped when a new one is kept.
        keep_window_ids(&mut map, "g".into(), Vec::new(), start + WINDOW_IDS_FOR + Duration::from_secs(30));
        assert_eq!(map.len(), 1);
    }

    #[test]
    fn a_fill_asks_names_for_its_newest_rows_with_attachments() {
        let row = |id: &str, received: &str, attached: bool| {
            let mut message = parse_message(batch_row(id)).unwrap();
            message.received = received.into();
            message.has_attachments = attached;
            message
        };
        let mut messages = vec![
            row("old", "2026-11-01T09:00:00Z", true),
            row("plain", "2026-12-05T09:00:00Z", false),
            row("new", "2026-12-04T09:00:00Z", true),
            row("mid", "2026-11-20T09:00:00Z", true),
            row("named", "2026-12-06T09:00:00Z", true),
        ];
        messages[4].files = vec![LiveFile { id: "f".into(), name: "Known.pdf".into(), content_type: String::new(), size: 1 }];
        // Newest first, whatever order the walk gave; a row that already has
        // its names, or has no attachments, is not asked about.
        assert_eq!(unnamed_newest(&messages, 40), vec![2, 3, 0]);
        assert_eq!(unnamed_newest(&messages, 2), vec![2, 3]);
        assert!(unnamed_newest(&messages[1..2], 40).is_empty());
        assert!(unnamed_newest(&[], 40).is_empty());
        // Forty rows are two batches of twenty.
        let many: Vec<LiveMessage> = (0..60).map(|n| row(&format!("m{n}"), &format!("2026-12-01T10:{n:02}:00Z"), true)).collect();
        let places = unnamed_newest(&many, FILL_NAMES);
        assert_eq!(places.len(), 40);
        assert_eq!((places[0], places[39]), (59, 20));
        assert_eq!(places.chunks(20).count(), 2);
    }

    #[test]
    fn a_names_batch_lists_attachments_and_nothing_more() {
        let body = files_batch(&["AAMk+a/b=", "second"]).unwrap();
        let requests = body["requests"].as_array().unwrap();
        assert_eq!(requests.len(), 2);
        assert_eq!(requests[0]["id"], "0");
        assert_eq!(requests[0]["method"], "GET");
        assert_eq!(requests[0]["url"], "/me/messages/AAMk%2Ba%2Fb%3D/attachments?$select=id,name,contentType,size,isInline");
        assert_eq!(requests[1]["url"], "/me/messages/second/attachments?$select=id,name,contentType,size,isInline");
        assert!(requests[0].get("body").is_none());
        // Never more than Graph takes in one batch.
        let ids: Vec<String> = (0..25).map(|n| format!("m{n}")).collect();
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
        assert_eq!(files_batch(&ids).unwrap()["requests"].as_array().unwrap().len(), 20);
        assert!(files_batch(&["ok", " "]).is_err());
    }

    #[test]
    fn names_that_came_are_kept_when_others_are_missing_or_throttled() {
        let reply = serde_json::json!({ "responses": [
            { "id": "2", "status": 429, "headers": { "Retry-After": "4" } },
            { "id": "0", "status": 200, "body": { "value": [
                { "id": "f1", "name": "Plan.pdf", "contentType": "application/pdf", "size": 40, "isInline": false },
                { "id": "f2", "name": "logo.png", "contentType": "image/png", "size": 9, "isInline": true }
            ] } },
            { "id": "1", "status": 404 },
            { "id": "3", "status": 200, "body": { "value": [] } }
        ] });
        // The four asked about sit at these places in the fill.
        let round = sort_batch_as(&[7, 4, 9, 1], &reply, |body| Some(files_from_value(body)));
        assert_eq!(round.again, vec![9]);
        assert_eq!(round.wait, Some(4));
        assert!(round.refused.is_empty());
        let mut messages: Vec<LiveMessage> = (0..10).map(|n| parse_message(batch_row(&format!("m{n}"))).unwrap()).collect();
        for message in messages.iter_mut() {
            message.has_attachments = true;
            message.unread = true;
        }
        put_files(&mut messages, round.found);
        // An inline picture is not a file, here as anywhere.
        assert_eq!(messages[7].files.len(), 1);
        assert_eq!(messages[7].files[0].name, "Plan.pdf");
        assert_eq!(messages[7].files[0].size, 40);
        // Gone, throttled and empty: the paperclip without names, as before.
        assert!(messages[4].files.is_empty() && messages[9].files.is_empty() && messages[1].files.is_empty());
        assert!(messages.iter().all(|m| m.has_attachments && m.unread && m.subject == "Hello" && m.from_email == "ada@example.com"));
        assert_eq!(messages[7].id, "m7");
        // A place that is not in the fill is passed over.
        put_files(&mut messages, vec![(99, Vec::new())]);
        // A reply that is no batch at all names nothing and asks nothing again.
        let none = sort_batch_as(&[0], &serde_json::json!({ "error": { "code": "TooManyRequests" } }), |body| Some(files_from_value(body)));
        assert!(none.found.is_empty() && none.again.is_empty());
    }

    #[test]
    fn a_fill_knows_when_the_walk_held_more_than_it_keeps() {
        let row = |id: &str| parse_message(batch_row(id)).unwrap();
        let mut kept = Vec::new();
        assert!(!keep_to_cap(&mut kept, vec![row("a"), row("b")], 3));
        assert!(!keep_to_cap(&mut kept, vec![row("c")], 3));
        assert!(keep_to_cap(&mut kept, vec![row("d")], 3));
        assert_eq!(kept.len(), 3);
        assert!(!keep_to_cap(&mut kept, Vec::new(), 3));
    }

    fn series_master() -> serde_json::Value {
        serde_json::json!({
            "id": "master-1", "type": "seriesMaster", "subject": "Weekly sync", "isAllDay": false, "showAs": "busy",
            "location": { "displayName": "Room 4" },
            "organizer": { "emailAddress": { "name": "Ada", "address": "ada@example.com" } },
            "responseStatus": { "response": "accepted" },
            "onlineMeeting": { "joinUrl": "https://teams.example/join" },
            "isReminderOn": true, "reminderMinutesBeforeStart": 10,
            "recurrence": { "pattern": { "type": "weekly" } },
            "start": { "dateTime": "2026-12-01T15:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2026-12-01T16:00:00.0000000", "timeZone": "UTC" }
        })
    }

    fn sparse_occurrence(id: &str, day: &str) -> serde_json::Value {
        serde_json::json!({
            "@odata.type": "#microsoft.graph.event", "id": id, "type": "occurrence", "seriesMasterId": "master-1",
            "start": { "dateTime": format!("{day}T15:00:00.0000000"), "timeZone": "UTC" },
            "end": { "dateTime": format!("{day}T16:00:00.0000000"), "timeZone": "UTC" }
        })
    }

    #[test]
    fn a_delta_occurrence_takes_its_title_from_its_series_master() {
        let rows = vec![
            series_master(),
            sparse_occurrence("occ-1", "2026-12-08"),
            sparse_occurrence("occ-2", "2026-12-15"),
            serde_json::json!({
                "id": "exc-1", "type": "exception", "seriesMasterId": "master-1", "subject": "Weekly sync (moved)", "isAllDay": false,
                "start": { "dateTime": "2026-12-23T10:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-12-23T11:00:00.0000000", "timeZone": "UTC" }
            }),
            serde_json::json!({
                "id": "single", "type": "singleInstance", "subject": "Dentist", "isAllDay": false,
                "start": { "dateTime": "2026-12-09T10:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-12-09T11:00:00.0000000", "timeZone": "UTC" }
            }),
        ];
        let mut masters = SeriesMasters::new();
        let settled = settle_calendar_delta(&rows, Vec::new(), "cal-1", &mut masters, false);
        assert!(!settled.needs_full);
        // The master is not an event of its own.
        let ids: Vec<&str> = settled.events.iter().map(|event| event.id.as_str()).collect();
        assert_eq!(ids, vec!["occ-1", "occ-2", "exc-1", "single"]);
        let first = &settled.events[0];
        assert_eq!((first.title.as_str(), first.location.as_str(), first.show_as.as_str()), ("Weekly sync", "Room 4", "busy"));
        assert_eq!((first.start.as_str(), first.kind.as_str(), first.series_master_id.as_str()), ("2026-12-08T15:00:00.0000000Z", "occurrence", "master-1"));
        assert_eq!((first.organizer_email.as_str(), first.response.as_str(), first.join_url.as_str(), first.reminder), ("ada@example.com", "accepted", "https://teams.example/join", 10));
        assert!(!first.all_day);
        // An exception is kept as it came.
        assert_eq!(settled.events[2].title, "Weekly sync (moved)");
        assert!(masters.contains_key("master-1"));

        // A later round names only an occurrence: the master is remembered.
        let later = settle_calendar_delta(&[sparse_occurrence("occ-3", "2026-12-29")], Vec::new(), "cal-1", &mut masters, true);
        assert!(!later.needs_full);
        assert_eq!(later.events[0].title, "Weekly sync");

        // With no master to hand, the calendar is read whole: never "(No title)".
        let lost = settle_calendar_delta(&[sparse_occurrence("occ-4", "2027-01-05")], Vec::new(), "cal-1", &mut SeriesMasters::new(), true);
        assert!(lost.needs_full && lost.events.is_empty());

        // A row that came whole needs no master, as Microsoft's page describes.
        let whole = serde_json::json!({
            "id": "occ-5", "type": "occurrence", "seriesMasterId": "master-9", "subject": "Stand-up", "isAllDay": false,
            "start": { "dateTime": "2026-12-08T09:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2026-12-08T09:15:00.0000000", "timeZone": "UTC" }
        });
        let plain = settle_calendar_delta(&[whole], Vec::new(), "cal-1", &mut SeriesMasters::new(), true);
        assert!(!plain.needs_full);
        assert_eq!(plain.events[0].title, "Stand-up");
    }

    #[test]
    fn an_all_day_series_keeps_its_days_and_a_holiday_stays_all_day() {
        let mut master = series_master();
        master["isAllDay"] = serde_json::json!(true);
        master["subject"] = serde_json::json!("Christmas Day");
        master["showAs"] = serde_json::json!("free");
        let day = serde_json::json!({
            "id": "xmas-26", "type": "occurrence", "seriesMasterId": "master-1",
            "start": { "dateTime": "2026-12-25T00:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2026-12-26T00:00:00.0000000", "timeZone": "UTC" }
        });
        let settled = settle_calendar_delta(&[master, day], Vec::new(), "holidays", &mut SeriesMasters::new(), false);
        let event = &settled.events[0];
        assert!(event.all_day);
        assert_eq!((event.start.as_str(), event.end.as_str(), event.title.as_str(), event.show_as.as_str()), ("2026-12-25", "2026-12-26", "Christmas Day", "free"));

        // A holiday that came whole but without the flag is still a day (3.10.17).
        let unflagged = serde_json::json!({
            "id": "xmas", "subject": "Christmas Day", "isAllDay": false, "showAs": "free",
            "start": { "dateTime": "2026-12-25T00:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2026-12-26T00:00:00.0000000", "timeZone": "UTC" }
        });
        let settled = settle_calendar_delta(&[unflagged], Vec::new(), "plan2", &mut SeriesMasters::new(), true);
        assert!(settled.events[0].all_day && !settled.needs_full);
    }

    #[test]
    fn a_cancelled_meeting_leaves_the_grid_on_the_next_refresh() {
        let cancelled = serde_json::json!({
            "id": "meet-1", "type": "singleInstance", "subject": "Canceled: Review", "isAllDay": false, "isCancelled": true,
            "start": { "dateTime": "2026-12-09T10:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2026-12-09T11:00:00.0000000", "timeZone": "UTC" }
        });
        let settled = settle_calendar_delta(std::slice::from_ref(&cancelled), vec!["old-1".into()], "cal-1", &mut SeriesMasters::new(), true);
        assert!(settled.events.is_empty());
        assert_eq!(settled.removed, vec!["old-1".to_string(), "meet-1".to_string()]);
        // A whole read replaces the calendar, so there is nothing to remove.
        let first = settle_calendar_delta(&[cancelled], Vec::new(), "cal-1", &mut SeriesMasters::new(), false);
        assert!(first.events.is_empty() && first.removed.is_empty());

        // A cancelled series takes its days with it.
        let mut master = series_master();
        master["isCancelled"] = serde_json::json!(true);
        let settled = settle_calendar_delta(&[master, sparse_occurrence("occ-1", "2026-12-08")], Vec::new(), "cal-1", &mut SeriesMasters::new(), true);
        assert!(settled.events.is_empty());
        assert_eq!(settled.removed, vec!["occ-1".to_string()]);
    }

    #[test]
    fn a_series_that_changed_or_went_without_its_days_is_read_whole() {
        let mut masters = SeriesMasters::new();
        assert!(settle_calendar_delta(&[series_master()], Vec::new(), "cal-1", &mut masters, true).needs_full);
        // On the first walk the calendar is replaced anyway.
        assert!(!settle_calendar_delta(&[series_master()], Vec::new(), "cal-1", &mut masters, false).needs_full);
        let gone = settle_calendar_delta(&[], vec!["master-1".into()], "cal-1", &mut masters, true);
        assert!(gone.needs_full && masters.is_empty());
        assert_eq!(gone.removed, vec!["master-1".to_string()]);
    }

    #[test]
    fn a_message_keeps_its_size_and_its_flag_due_date() {
        let flagged = serde_json::json!({
            "id": "m", "conversationId": "c", "subject": "Big",
            "flag": { "flagStatus": "flagged", "dueDateTime": { "dateTime": "2026-12-01T00:00:00.0000000", "timeZone": "UTC" } },
            "singleValueExtendedProperties": [{ "id": "Integer 0x0e08", "value": "5242880" }]
        });
        let m = super::parse_message(flagged).unwrap();
        assert_eq!((m.size, m.due.as_str()), (5_242_880, "2026-12-01"));
        let done = serde_json::json!({
            "id": "n", "subject": "Done",
            "flag": { "flagStatus": "complete", "dueDateTime": { "dateTime": "2026-12-01T00:00:00", "timeZone": "UTC" } }
        });
        let m = super::parse_message(done).unwrap();
        assert_eq!((m.size, m.due.as_str()), (0, ""), "no size asked for; a finished flag has no due date");
        assert_eq!(super::flag_due(&serde_json::json!({ "dueDateTime": { "dateTime": "soon" } })), "");
    }

    #[test]
    fn a_mailbox_never_has_more_than_three_calls_in_flight() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;
        let now = Arc::new(AtomicUsize::new(0));
        let most = Arc::new(AtomicUsize::new(0));
        let threads: Vec<_> = (0..10)
            .map(|_| {
                let (now, most) = (now.clone(), most.clone());
                std::thread::spawn(move || {
                    let _slot = MailboxSlot::take("token-a");
                    let n = now.fetch_add(1, Ordering::SeqCst) + 1;
                    most.fetch_max(n, Ordering::SeqCst);
                    std::thread::sleep(std::time::Duration::from_millis(20));
                    now.fetch_sub(1, Ordering::SeqCst);
                })
            })
            .collect();
        // Another mailbox is not held up by the first.
        let other = MailboxSlot::take("token-b");
        drop(other);
        threads.into_iter().for_each(|t| t.join().unwrap());
        assert_eq!(most.load(Ordering::SeqCst), MAILBOX_SLOTS);
        let slots = SLOTS.lock().unwrap();
        assert!(slots.as_ref().map_or(true, |map| !map.contains_key("token-a") && !map.contains_key("token-b")), "slots are given back");
    }

    #[test]
    fn calendar_reads_stay_in_order() {
        let got = by_threes(&[1, 2, 3, 4, 5], |n| n * 10);
        assert_eq!(got, vec![10, 20, 30, 40, 50]);
    }

    #[test]
    fn a_busy_post_is_not_sent_twice() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/me/sendMail", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 2048];
            let _ = stream.read(&mut buf);
            stream
                .write_all(b"HTTP/1.1 503 Service Unavailable\r\nRetry-After: 0\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .unwrap();
            // No second request may follow.
            listener.set_nonblocking(true).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(300));
            listener.accept().is_err()
        });
        let response = http_client().unwrap().post(&url).json(&serde_json::json!({})).send_graph("token-d").unwrap();
        assert_eq!(response.status().as_u16(), 503);
        assert!(server.join().unwrap(), "a 503 on a POST was sent again");
    }

    #[test]
    fn a_throttled_call_waits_and_tries_again() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/me/messages", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let answers = [
                "HTTP/1.1 429 Too Many Requests\r\nRetry-After: 0\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
            ];
            for answer in answers {
                let (mut stream, _) = listener.accept().unwrap();
                let mut buf = [0u8; 2048];
                let _ = stream.read(&mut buf);
                stream.write_all(answer.as_bytes()).unwrap();
            }
        });
        let response = http_client().unwrap().get(&url).send_graph("token-c").unwrap();
        assert_eq!(response.status().as_u16(), 200);
        server.join().unwrap();
        assert!(repeatable_method(&reqwest::Method::GET));
        assert!(!repeatable_method(&reqwest::Method::POST));
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert(reqwest::header::RETRY_AFTER, "7".parse().unwrap());
        assert_eq!(retry_after(&headers), Some(7));
    }

    use super::*;

    #[test]
    fn event_html_to_text_is_linear_on_hostile_bodies() {
        let start = std::time::Instant::now();
        for body in ["<b>x".repeat(300_000), "<".repeat(1_000_000), "&".repeat(1_000_000) + ";", "<sCrIpT>".repeat(200_000)] {
            html_to_text(&body);
        }
        assert!(start.elapsed() < std::time::Duration::from_secs(5), "{:?}", start.elapsed());
        assert_eq!(html_to_text("<p>A &amp; B</p><SCRIPT>x</Script>C &bogus; &#65;"), "A & B\nC &bogus; A");
        assert_eq!(html_to_text("1 < 2 & 3"), "1 < 2 & 3");
    }

    #[test]
    fn open_refuses_launchers_and_programs() {
        for name in ["run.desktop", "x.SH", "setup.AppImage", "page.html", "a/b/evil.exe", "trail.desktop."] {
            assert!(launchable(name), "{name}");
        }
        for name in ["invoice.pdf", "photo.JPG", "notes.txt", "README", "sheet.xlsx"] {
            assert!(!launchable(name), "{name}");
        }
        assert!(launchable_bytes(b"[Desktop Entry]\nExec=sh -c id\n"));
        assert!(launchable_bytes(b"\n  #!/bin/sh\nid\n"));
        assert!(launchable_bytes(b"\x7fELF\x02\x01"));
        assert!(launchable_bytes(b"<!DOCTYPE html><script>"));
        assert!(!launchable_bytes(b"%PDF-1.7\n"));
        assert!(!launchable_bytes(b"Plain notes about the kiln."));
        // Audit run-1: XHTML and HTML a browser sniffs past a comment or text.
        for name in ["statement.xht", "page.XHTM", "saved.mhtml", "feed.xml", "style.xslt"] {
            assert!(launchable(name), "{name}");
        }
        assert!(launchable_bytes(b"<!-- x --><html><script>alert(1)</script>"));
        assert!(launchable_bytes(b"<script>alert(1)</script>"));
        assert!(launchable_bytes(b"Dear customer,\n<a href=x>statement</a>"));
        // Macro-carrying Office files and PostScript are download-only too.
        for name in ["budget.xlsm", "Letter.DOCM", "deck.pptm", "slides.ppsm", "addin.xlam", "form.dotm", "page.ps", "logo.EPS", "app.jnlp"] {
            assert!(launchable(name), "{name}");
        }
        for name in ["budget.xlsx", "letter.docx", "deck.pptx", "old.doc", "notes.odt", "scan.tiff"] {
            assert!(!launchable(name), "{name}");
        }
        assert!(!has_extension("statement"));
        assert!(!has_extension(".bashrc"));
        assert!(has_extension("invoice.pdf"));
        assert!(plain_document_bytes(b"%PDF-1.7\n"));
        assert!(!plain_document_bytes(b"<b>hello</b>"));
        assert!(!plain_document_bytes(b"Plain notes"));
    }

    #[test]
    fn one_failing_calendar_does_not_hide_the_others() {
        let event = serde_json::json!({
            "id": "e1", "subject": "Kiln", "showAs": "busy",
            "start": { "dateTime": "2026-11-20T09:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2026-11-20T10:00:00.0000000", "timeZone": "UTC" }
        });
        let events = events_of_readable(vec![
            ("mine", Ok(vec![event.clone()])),
            ("shared", Err("Graph refused the request (404 Not Found). ".to_string())),
        ])
        .unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].calendar_id, "mine");
        // Every calendar failing is a failure, told as the first error.
        let err = events_of_readable(vec![("a", Err("first".to_string())), ("b", Err("second".to_string()))]).unwrap_err();
        assert_eq!(err, "first");
        // No calendars at all is an empty calendar, not an error.
        assert!(events_of_readable(Vec::new()).unwrap().is_empty());
    }

    #[test]
    fn catch_up_pages_ask_for_more_than_ten_rows() {
        assert_eq!(page_size_header(Some(DELTA_PAGE_SIZE)).as_deref(), Some("odata.maxpagesize=100"));
        assert_eq!(page_size_header(None), None);
    }

    #[test]
    fn the_http_client_is_shared() {
        // Clones of one client share a pool; building twice would not.
        let first = http_client().unwrap();
        let second = http_client().unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            // One connection serves both requests when the pool is shared.
            let (mut stream, _) = listener.accept().unwrap();
            for _ in 0..2 {
                let mut seen = Vec::new();
                let mut buf = [0u8; 1024];
                while !seen.windows(4).any(|w| w == b"\r\n\r\n") {
                    let n = stream.read(&mut buf).unwrap();
                    assert!(n > 0, "the second request came on a new connection");
                    seen.extend_from_slice(&buf[..n]);
                }
                stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}").unwrap();
            }
        });
        assert_eq!(first.get(&url).send().unwrap().text().unwrap(), "{}");
        assert_eq!(second.get(&url).send().unwrap().text().unwrap(), "{}");
        server.join().unwrap();
    }

    #[test]
    fn reply_to_is_read_from_the_message() {
        assert!(LIST_SELECT.contains(",replyTo,") && MESSAGE_SELECT.contains(",replyTo,"));
        let message = parse_message(serde_json::json!({
            "id": "m1",
            "from": { "emailAddress": { "name": "News", "address": "news@shop.example" } },
            "replyTo": [
                { "emailAddress": { "name": "Help", "address": "help@shop.example" } },
                { "emailAddress": { "name": "No address", "address": "" } }
            ]
        }))
        .unwrap();
        assert_eq!(message.reply_to.len(), 1);
        assert_eq!(message.reply_to[0].email, "help@shop.example");
        let json = serde_json::to_value(&message).unwrap();
        assert_eq!(json["replyTo"][0]["name"], "Help");
        let plain = parse_message(serde_json::json!({ "id": "m2" })).unwrap();
        assert!(plain.reply_to.is_empty());
    }

    #[test]
    fn a_failed_move_keeps_the_ones_that_went_through() {
        let ids: Vec<String> = ["a", "b", "c"].iter().map(|id| id.to_string()).collect();
        let requests: Vec<MailRequest> = ids.iter().map(|id| move_request(id, "dest").unwrap()).collect();
        let sent = std::sync::atomic::AtomicUsize::new(0);
        let applied = apply_each(&ids, &requests, |request| {
            sent.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            if request.url.contains("/messages/b/") {
                return Err("Graph refused the request (404 Not Found). ".to_string());
            }
            let id = request.url.split("/messages/").nth(1).unwrap_or("").trim_end_matches("/move");
            Ok(serde_json::json!({ "id": format!("new-{id}") }))
        });
        assert_eq!(sent.load(std::sync::atomic::Ordering::SeqCst), 3, "a refusal does not stop the rest");
        assert_eq!(applied.done, vec!["a".to_string(), "c".to_string()]);
        assert_eq!(applied.moved, vec![MovedId { from: "a".into(), to: "new-a".into() }, MovedId { from: "c".into(), to: "new-c".into() }]);
        assert!(applied.failed.as_deref().unwrap().contains("404"));

        let all = apply_each(&ids, &requests, |_| Ok(serde_json::Value::Null));
        assert_eq!(all.done, ids);
        assert!(all.moved.is_empty() && all.failed.is_none());

        // A read change is done without a new id.
        let read = vec![mail_action_request("read", "a").unwrap()];
        let marked = apply_each(&ids[..1], &read, |_| Ok(serde_json::json!({ "id": "a" })));
        assert_eq!((marked.done.len(), marked.moved.len()), (1, 0));

        // A phishing report moves the message to Junk, so its new id is kept.
        let phish = vec![mail_action_request("phish", "a").unwrap()];
        let reported = apply_each(&ids[..1], &phish, |_| Ok(serde_json::json!({ "id": "junk-a" })));
        assert_eq!(reported.moved, vec![MovedId { from: "a".into(), to: "junk-a".into() }]);
    }

    #[test]
    fn messages_are_read_in_one_batch() {
        let ids = vec!["id0".to_string(), "id1".to_string()];
        let body = message_batch(&ids).unwrap();
        let requests = body["requests"].as_array().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[1]["url"].as_str().unwrap().starts_with("/me/messages/id1?"));
        assert!(message_batch(&[" ".into()]).is_err());
    }

    #[test]
    fn a_flag_with_a_due_date_a_note_or_done() {
        let choice = |status: &str, due: &str, note: Option<&str>| FlagChoice {
            status: status.into(),
            start: "2026-12-05".into(),
            due: due.into(),
            zone: "America/Toronto".into(),
            note: note.map(str::to_string),
        };
        let due = flag_request("m", &choice("flagged", "2026-12-12", Some(" chase by Friday "))).unwrap();
        assert_eq!((due.method.as_str(), due.url.as_str()), ("PATCH", "https://graph.microsoft.com/v1.0/me/messages/m"));
        assert_eq!(due.body["flag"], serde_json::json!({
            "flagStatus": "flagged",
            "startDateTime": { "dateTime": "2026-12-05T12:00:00", "timeZone": "America/Toronto" },
            "dueDateTime": { "dateTime": "2026-12-12T12:00:00", "timeZone": "America/Toronto" }
        }));
        assert_eq!(due.body["singleValueExtendedProperties"], serde_json::json!([{ "id": FLAG_NOTE_PROP, "value": "chase by Friday" }]));
        // A due day before today starts that day, as Graph needs start <= due.
        let late = flag_request("m", &choice("flagged", "2026-12-01", None)).unwrap();
        assert_eq!(late.body["flag"]["startDateTime"]["dateTime"], "2026-12-01T12:00:00");
        assert!(late.body.get("singleValueExtendedProperties").is_none(), "no note asked, none sent");
        assert_eq!(flag_request("m", &choice("flagged", "", None)).unwrap().body["flag"], serde_json::json!({ "flagStatus": "flagged" }));
        assert_eq!(flag_request("m", &choice("complete", "", None)).unwrap().body["flag"]["flagStatus"], "complete");
        assert_eq!(flag_request("m", &choice("notFlagged", "", Some(""))).unwrap().body["singleValueExtendedProperties"][0]["value"], "");
        assert!(flag_request("m", &choice("flagged", "Friday", None)).is_err());
        assert!(flag_request("m", &choice("flagged", "2026-12-12", Some("two\nlines"))).is_err());
        assert!(flag_request("m", &choice("pinned", "", None)).is_err());
        let odd = FlagChoice { zone: "'); drop".into(), ..choice("flagged", "2026-12-12", None) };
        assert_eq!(flag_request("m", &odd).unwrap().body["flag"]["dueDateTime"]["timeZone"], "UTC");
    }

    #[test]
    fn flag_notes_are_read_from_the_extended_property() {
        assert!(flagged_notes_url().contains("$filter=flag%2FflagStatus%20eq%20%27flagged%27&$expand=singleValueExtendedProperties("));
        assert!(flag_note_url("AAMk=").unwrap().ends_with("?$select=id&$expand=singleValueExtendedProperties($filter=id%20eq%20%27String%20%7B00062008-0000-0000-C000-000000000046%7D%20Id%200x8530%27)"));
        let row = serde_json::json!({ "id": "a", "singleValueExtendedProperties": [{ "id": "String {00062008-0000-0000-c000-000000000046} Id 0x8530", "value": " Reply by Friday " }] });
        assert_eq!(note_of(&row), "Reply by Friday");
        assert_eq!(note_of(&serde_json::json!({ "id": "b" })), "");
    }

    #[test]
    fn mentions_are_asked_for_newest_first_and_read_as_ids() {
        assert_eq!(
            mentioned_mail_url("2026-12-05T16:30:00Z").unwrap(),
            "https://graph.microsoft.com/beta/me/messages?$top=500&$select=id&$orderby=receivedDateTime%20desc&$filter=receivedDateTime%20ge%202026-12-05T16%3A30%3A00Z%20and%20mentionsPreview%2FisMentioned%20eq%20true"
        );
        assert!(mentioned_mail_url("").unwrap().contains("ge%201970-01-01T"));
        assert!(mentioned_mail_url("x' or 1 eq 1").is_err());
        assert_eq!(message_ids(&serde_json::json!({ "value": [{ "id": "a" }, { "odd": 1 }, { "id": "b" }] })), ["a", "b"]);
        assert!(message_ids(&serde_json::json!({ "error": {} })).is_empty());
    }

    #[test]
    fn a_new_calendar_needs_a_name_and_one_of_outlooks_colours() {
        assert_eq!(new_calendar_body(" Kiln ", "lightTeal").unwrap(), serde_json::json!({ "name": "Kiln", "color": "lightTeal" }));
        assert!(new_calendar_body("  ", "lightTeal").is_err());
        assert!(new_calendar_body(&"k".repeat(121), "auto").is_err());
        assert!(new_calendar_body("Kiln", "magenta").is_err());
        assert!(new_calendar_error("Graph refused the request (409 Conflict). x".into()).starts_with("This account already has"));
        assert_eq!(new_calendar_error("offline".into()), "offline");
    }

    #[test]
    fn recent_mail_asks_every_folder_since_the_mark() {
        let url = recent_mail_url("2026-12-05T16:30:00Z").unwrap();
        assert!(url.starts_with("https://graph.microsoft.com/v1.0/me/messages?$top=25&$select="), "{url}");
        assert!(url.contains(",parentFolderId&$orderby=receivedDateTime%20desc&$filter=receivedDateTime%20gt%202026-12-05T16"), "{url}");
        assert!(recent_mail_url("yesterday").is_err());
        assert!(recent_mail_url("2026-12-05T16:30:00Z' or 1 eq 1").is_err());
    }

    #[test]
    fn folder_counts_come_from_the_server() {
        assert_eq!(
            folder_counts_url(" in/box ").unwrap(),
            "https://graph.microsoft.com/v1.0/me/mailFolders/in%2Fbox?$select=unreadItemCount,totalItemCount"
        );
        assert!(folder_counts_url(" ").is_err());
        let value = serde_json::json!({ "id": "x", "unreadItemCount": 3412, "totalItemCount": 90211 });
        assert_eq!(folder_counts_from(&value), Some((3412, 90211)));
        assert_eq!(folder_counts_from(&serde_json::json!({ "unreadItemCount": 1 })), None);
    }

    #[test]
    fn a_message_moves_to_any_folder() {
        let request = move_request("AAMk/1", "AQMkFolder==").unwrap();
        assert!(request.url.ends_with("/messages/AAMk%2F1/move"));
        assert_eq!(request.body["destinationId"], "AQMkFolder==");
        assert!(move_request("m", "").is_err());
        assert!(move_request("m", "bad\u{0}id").is_err());
        assert!(move_request("", "f").is_err());
    }

    #[test]
    fn a_move_reports_the_new_id() {
        let reply = serde_json::json!({ "id": "AAMk-new", "subject": "Hi" });
        assert_eq!(moved_id("AAMk-old", &reply), Some(MovedId { from: "AAMk-old".into(), to: "AAMk-new".into() }));
        assert_eq!(moved_id("same", &serde_json::json!({ "id": "same" })), None);
        assert_eq!(moved_id("old", &serde_json::Value::Null), None);
        let back = mail_action_request("inbox", "AAMk-old").unwrap();
        assert!(back.url.ends_with("/move"));
        assert_eq!(back.body["destinationId"], "inbox");
    }

    #[test]
    fn opened_files_never_replace_an_existing_file() {
        let dir = std::env::temp_dir().join(format!("mailroom-open-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let first = write_download(&dir, "note.txt", b"one").unwrap();
        let second = write_download(&dir, "note.txt", b"two").unwrap();
        assert_ne!(first, second);
        assert_eq!(std::fs::read(&first).unwrap(), b"one");
        let _ = std::fs::remove_dir_all(&dir);
    }
    use std::collections::HashMap;

    fn folder_page(items: serde_json::Value) -> serde_json::Value {
        serde_json::json!({ "value": items })
    }

    #[test]
    fn recipients_carry_their_cleaned_display_names() {
        let mut names = std::collections::HashMap::new();
        names.insert("ada@example.org".to_string(), "  Ada\n  Lovelace <x> \"Countess\" ".to_string());
        names.insert("bob@example.org".to_string(), "BOB@example.org".to_string());
        let mail = OutgoingMail { to: "Ada@Example.org; bob@example.org; cy@example.org".into(), names, ..Default::default() };
        assert_eq!(mail.name_for("ADA@example.org").as_deref(), Some("Ada Lovelace x Countess"));
        assert_eq!(mail.name_for("bob@example.org"), None, "a name that is just the address is left out");
        assert_eq!(mail.name_for("cy@example.org"), None);
        let request = outgoing_request(&mail).unwrap();
        let to = request.body["message"]["toRecipients"].as_array().unwrap().clone();
        assert_eq!(to[0]["emailAddress"]["name"], "Ada Lovelace x Countess");
        assert!(to[1]["emailAddress"].get("name").is_none());
    }

    #[test]
    fn importance_and_read_receipts_go_with_the_message() {
        let request = outgoing_request(&OutgoingMail {
            subject: "Hi".into(),
            body_html: "<p>Hi</p>".into(),
            to: "one@example.com".into(),
            importance: "High".into(),
            read_receipt: true,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(request.body["message"]["importance"], "high");
        assert_eq!(request.body["message"]["isReadReceiptRequested"], true);
        let plain = outgoing_request(&OutgoingMail { to: "one@example.com".into(), ..Default::default() }).unwrap();
        assert_eq!(plain.body["message"]["importance"], "normal");
        assert_eq!(plain.body["message"]["isReadReceiptRequested"], false);
    }

    #[test]
    fn a_shared_calendar_says_whose_it_is_and_if_it_can_change() {
        let cal = calendar_from_value(&serde_json::json!({ "id": "c1", "name": "Maya", "canEdit": false, "owner": { "name": "Maya Chen", "address": "maya@example.org" } }), "jon@timberworks.example").unwrap();
        assert!(!cal.can_edit);
        assert!(cal.is_shared);
        assert_eq!(cal.owner, "maya@example.org");
        assert_eq!(cal.owner_name, "Maya Chen");
        let own = calendar_from_value(&serde_json::json!({ "id": "c2", "name": "Calendar", "owner": { "name": "Jon", "address": "Jon@Timberworks.example" } }), "jon@timberworks.example").unwrap();
        assert!(own.can_edit);
        assert!(!own.is_shared);
        let bare = calendar_from_value(&serde_json::json!({ "id": "c3", "name": "Calendar" }), "jon@timberworks.example").unwrap();
        assert!(!bare.is_shared);
    }

    #[test]
    fn canadian_windows_zones_become_utc() {
        let at = |zone: &str, stamp: &str| {
            event_instant(&serde_json::json!({ "dateTime": stamp, "timeZone": zone })).unwrap()
        };
        // After 1 November 2026 the new names stay on the daylight offset.
        assert_eq!(at("Pacific Time (British Columbia)", "2026-11-03T10:00:00"), "2026-11-03T17:00:00Z");
        assert_eq!(at("Mountain Time (Alberta)", "2026-11-03T10:00:00"), "2026-11-03T16:00:00Z");
        assert_eq!(at("Manitoba", "2026-11-03T10:00:00"), "2026-11-03T15:00:00Z");
        // Before that morning they still changed with the season.
        assert_eq!(at("Pacific Time (British Columbia)", "2026-01-15T10:00:00"), "2026-01-15T18:00:00Z");
        assert_eq!(at("Manitoba", "2026-01-15T10:00:00"), "2026-01-15T16:00:00Z");
        assert_eq!(at("Manitoba", "2026-07-01T10:00:00"), "2026-07-01T15:00:00Z");
        // The old Pacific name still falls back in November. US rules.
        assert_eq!(at("Pacific Standard Time", "2026-11-03T10:00:00"), "2026-11-03T18:00:00Z");
        assert_eq!(at("Pacific Standard Time", "2026-07-01T10:00:00"), "2026-07-01T17:00:00Z");
        assert_eq!(at("Canada Central Standard Time", "2026-07-01T10:00:00"), "2026-07-01T16:00:00Z");
        // A stamp that already says UTC is left alone. An unknown zone is not guessed.
        assert_eq!(at("UTC", "2026-11-03T10:00:00"), "2026-11-03T10:00:00Z");
        assert_eq!(at("Somewhere Standard Time", "2026-11-03T10:00:00"), "2026-11-03T10:00:00");
        assert_eq!(
            event_instant(&serde_json::json!({ "dateTime": "2026-11-03T10:00:00Z", "timeZone": "Manitoba" })).unwrap(),
            "2026-11-03T10:00:00Z"
        );
    }

    #[test]
    fn proxy_addresses_keep_smtp_aliases() {
        let me = serde_json::json!({
            "proxyAddresses": ["SMTP:jon@timberworks.example", "smtp:studio@timberworks.example", "smtp:jon@timberworks.example", "SIP:jon@timberworks.example", "smtp:not an address"]
        });
        assert_eq!(smtp_aliases(&me), vec!["jon@timberworks.example".to_string(), "studio@timberworks.example".to_string()]);
        assert!(smtp_aliases(&serde_json::json!({})).is_empty());
    }

    #[test]
    fn outlooks_own_search_folders_are_not_listed() {
        use super::outlook_internal_search_folder as internal;
        assert!(internal(&serde_json::json!({"id": "a", "displayName": "OwaFV15.1AllFocusedAQMkADAw"})));
        assert!(internal(&serde_json::json!({"id": "b", "displayName": "OwaFV15.1UnreadFocusedAQMk"})));
        assert!(internal(&serde_json::json!({"id": "c", "displayName": "Anything", "isHidden": true})));
        assert!(!internal(&serde_json::json!({"id": "d", "displayName": "From the boss"})));
        assert!(!internal(&serde_json::json!({"id": "e", "displayName": "Owing invoices", "isHidden": false})));
    }

    #[test]
    fn a_search_folder_is_a_mail_search_folder() {
        let body = search_folder_body("Weekly digests", "weekly digest", &["inbox-id".into()]).unwrap();
        assert_eq!(body["@odata.type"], "microsoft.graph.mailSearchFolder");
        assert_eq!(body["displayName"], "Weekly digests");
        assert_eq!(body["includeNestedFolders"], true);
        assert_eq!(body["sourceFolderIds"][0], "inbox-id");
        assert_eq!(body["filterQuery"], "contains(subject,'weekly digest')");
        let quoted = search_folder_body("Quotes", "o'brien", &["in".into()]).unwrap();
        assert_eq!(quoted["filterQuery"], "contains(subject,'o''brien')");
        assert!(search_folder_body("", "x", &["in".into()]).is_err());
        assert!(search_folder_body("Name", "", &["in".into()]).is_err());
        assert!(search_folder_body("Name", "x", &[]).is_err());
    }

    #[test]
    fn an_alias_is_the_from_address() {
        let request = outgoing_request(&OutgoingMail {
            to: "one@example.com".into(),
            from_address: "studio@timberworks.example".into(),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(request.body["message"]["from"]["emailAddress"]["address"], "studio@timberworks.example");
        let plain = outgoing_request(&OutgoingMail { to: "one@example.com".into(), ..Default::default() }).unwrap();
        assert!(plain.body["message"].get("from").is_none());
        assert!(outgoing_request(&OutgoingMail {
            to: "one@example.com".into(),
            from_address: "not an address".into(),
            ..Default::default()
        })
        .is_err());
    }

    #[test]
    fn outgoing_mail_is_a_send_request() {
        let request = outgoing_request(&OutgoingMail {
            subject: " Hello ".into(),
            body_html: "<p>Hi</p>".into(),
            to: "one@example.com; two@example.com".into(),
            cc: "one@example.com, three@example.com".into(),
            bcc: " hidden@example.com ".into(),
            ..Default::default()
        })
        .unwrap();
        assert_eq!(request.method, "POST");
        assert_eq!(request.url, "https://graph.microsoft.com/v1.0/me/sendMail");
        assert_eq!(request.body["saveToSentItems"], true);
        assert_eq!(request.body["message"]["subject"], "Hello");
        assert_eq!(request.body["message"]["body"]["contentType"], "HTML");
        assert_eq!(request.body["message"]["body"]["content"], "<p>Hi</p>");
        assert_eq!(request.body["message"]["toRecipients"].as_array().unwrap().len(), 2);
        assert_eq!(request.body["message"]["ccRecipients"].as_array().unwrap().len(), 1);
        assert_eq!(
            request.body["message"]["bccRecipients"][0]["emailAddress"]["address"],
            "hidden@example.com"
        );
        assert!(outgoing_request(&OutgoingMail {
            subject: String::new(),
            body_html: String::new(),
            to: String::new(),
            cc: String::new(),
            bcc: String::new(),
            ..Default::default()
        })
        .is_err());
        assert!(outgoing_request(&OutgoingMail {
            subject: String::new(),
            body_html: String::new(),
            to: "not-an-email".into(),
            cc: String::new(),
            bcc: String::new(),
            ..Default::default()
        })
        .is_err());
        assert!(request.body["message"].get("attachments").is_none());
    }

    #[test]
    fn outgoing_mail_embeds_a_data_image() {
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        let html = format!(
            "<p>Hello</p><img alt=\"e\" src=\"data:image/png;base64,{png}\"><img src='data:image/png;base64,{png}'><img src=\"https://images.example.test/keep.png\"><img src=\"data:text/html;base64,PGh0bWw+\">"
        );
        let request = outgoing_request(&OutgoingMail {
            subject: "Logo".into(),
            body_html: html,
            to: "one@example.com".into(),
            cc: String::new(),
            bcc: String::new(),
            ..Default::default()
        })
        .unwrap();
        let content = request.body["message"]["body"]["content"].as_str().unwrap();
        assert!(content.contains("src=\"cid:image001.png\""));
        assert!(content.contains("src='cid:image001.png'"));
        assert!(content.contains("https://images.example.test/keep.png"));
        assert!(!content.contains("data:image"));
        assert!(content.contains("data:text/html"));
        let files = request.body["message"]["attachments"].as_array().unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0]["name"], "image001.png");
        assert_eq!(files[0]["contentType"], "image/png");
        assert_eq!(files[0]["contentId"], "image001.png");
        assert_eq!(files[0]["isInline"], true);
        assert_eq!(files[0]["contentBytes"], png);
        assert_eq!(files[0]["@odata.type"], "#microsoft.graph.fileAttachment");
    }

    #[test]
    fn well_known_folders_use_stable_keys() {
        assert_eq!(folder_key("inbox", "long"), "inbox");
        assert_eq!(folder_key("Drafts", "long"), "drafts");
        assert_eq!(folder_key("outbox", "long"), "outbox");
        assert_eq!(folder_key("sentitems", "long"), "sent");
        assert_eq!(folder_key("archive", "long"), "archive");
        assert_eq!(folder_key("deleteditems", "long"), "trash");
        assert_eq!(folder_key("", "AAMk+id/="), "AAMk+id/=");
        assert_eq!(folder_key("junkemail", "junk-id"), "junk-id");
        assert!(!FOLDER_SELECT.split(',').any(|part| part == "wellKnownName"));
        assert_eq!(
            well_known_url("deleteditems"),
            "https://graph.microsoft.com/v1.0/me/mailFolders/deleteditems?$select=id"
        );
    }

    #[test]
    fn well_known_ids_rename_folders_and_a_missing_folder_is_skipped() {
        let mut known = HashMap::new();
        remember_well_known(&mut known, "inbox", &serde_json::json!({"id": " AAMk-in "}));
        remember_well_known(&mut known, "drafts", &serde_json::json!({"id": ""}));
        remember_well_known(&mut known, "sentitems", &serde_json::json!({"displayName": "Sent"}));
        remember_well_known(&mut known, "deleteditems", &serde_json::json!({"id": "AAMk-bin"}));
        assert!(folder_is_missing(
            "Graph refused the request (404 Not Found). {\"error\":{\"code\":\"ErrorItemNotFound\"}}"
        ));
        assert!(!folder_is_missing(
            "Graph refused the request (400 Bad Request). wellKnownName"
        ));
        let mut folders = vec![
            LiveFolder {
                id: "AAMk-in".into(),
                parent_id: "root".into(),
                name: "Inbox".into(),
                key: "AAMk-in".into(),
                unread: 1,
                total: 2,
                depth: 0,
            },
            LiveFolder {
                id: "AAMk-bin".into(),
                parent_id: "root".into(),
                name: "Deleted Items".into(),
                key: "AAMk-bin".into(),
                unread: 0,
                total: 1,
                depth: 0,
            },
            LiveFolder {
                id: "AAMk-custom".into(),
                parent_id: "root".into(),
                name: "Customers".into(),
                key: "AAMk-custom".into(),
                unread: 0,
                total: 0,
                depth: 0,
            },
        ];
        apply_well_known_keys(&mut folders, &known);
        assert_eq!(folders[0].key, "inbox");
        assert_eq!(folders[1].key, "trash");
        assert_eq!(folders[2].key, "AAMk-custom");
        assert!(!known.contains_key(""));
    }

    #[test]
    fn a_conversation_filter_is_quoted_and_encoded() {
        let url = conversation_url("AAQk'x=/+").unwrap();
        assert!(url.starts_with("https://graph.microsoft.com/v1.0/me/messages?"));
        assert!(url.contains("$filter=conversationId%20eq%20%27AAQk%27%27x%3D%2F%2B%27"));
        assert!(conversation_url("  ").is_err());
        assert!(conversation_url("a\nb").is_err());
    }

    #[test]
    fn a_linked_message_is_one_encoded_path_segment() {
        let url = message_by_id_url("AAMk-x_y+z/w==").unwrap();
        assert!(url.starts_with("https://graph.microsoft.com/v1.0/me/messages/AAMk-x_y%2Bz%2Fw%3D%3D?$select="), "{url}");
        assert!(url.contains(",parentFolderId&$expand=attachments("));
        for bad in ["", "a b", "a'b", "../x", "a?b", &"A".repeat(513)] {
            assert!(message_by_id_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_missing_message_is_told_apart_from_other_refusals() {
        assert!(id_not_found("Graph refused the request (404 Not Found). {}"));
        assert!(id_not_found("Graph refused the request (400 Bad Request). {\"error\":{\"code\":\"ErrorInvalidIdMalformed\"}}"));
        assert!(!id_not_found("Graph refused the request (401 Unauthorized). {}"));
        assert!(!id_not_found("Graph refused the request (503 Service Unavailable). {}"));
        assert!(!id_not_found("Could not reach Microsoft Graph: dns error"));
    }

    #[test]
    fn an_immutable_id_is_translated_to_the_rest_id() {
        let body = translate_body("AAkALg=");
        assert_eq!(body["inputIds"], serde_json::json!(["AAkALg="]));
        assert_eq!(body["sourceIdType"], "restImmutableEntryId");
        assert_eq!(body["targetIdType"], "restId");
        let reply = serde_json::json!({ "value": [{ "sourceId": "AAkALg=", "targetId": "AAMkNew=" }] });
        assert_eq!(translated_from(&reply, "AAkALg="), Some("AAMkNew=".into()));
        let same = serde_json::json!({ "value": [{ "targetId": "AAkALg=" }] });
        assert_eq!(translated_from(&same, "AAkALg="), None, "the same id is not worth a second try");
        assert_eq!(translated_from(&serde_json::json!({ "value": [] }), "x"), None);
        assert_eq!(translated_from(&serde_json::json!({ "value": [{ "targetId": "<x>" }] }), "x"), None);
    }

    #[test]
    fn a_linked_message_keeps_its_folder() {
        let hit = hit_from(serde_json::json!({ "id": "AAMk1", "conversationId": "c1", "subject": "Hi", "isRead": false, "parentFolderId": "AAMkInbox" })).unwrap();
        assert_eq!((hit.message.id.as_str(), hit.parent_folder_id.as_str(), hit.message.unread), ("AAMk1", "AAMkInbox", true));
        assert!(hit_from(serde_json::json!({ "parentFolderId": "x" })).is_none());
    }

    #[test]
    fn folder_ids_are_encoded_in_the_path() {
        assert_eq!(path_segment("AAMk+id/="), "AAMk%2Bid%2F%3D");
        assert_eq!(path_segment("inbox"), "inbox");
    }

    #[test]
    fn folders_keep_server_order_and_skip_hidden() {
        let root = folder_page(serde_json::json!([
            {"id":"in","displayName":"Inbox","wellKnownName":"inbox","parentFolderId":"root","childFolderCount":1,"unreadItemCount":3,"totalItemCount":10},
            {"id":"hid","displayName":"Hidden","isHidden":true,"parentFolderId":"root","childFolderCount":1},
            {"id":"dr","displayName":"Drafts","wellKnownName":"drafts","parentFolderId":"root","childFolderCount":0,"unreadItemCount":1,"totalItemCount":1}
        ]));
        let page2 = folder_page(serde_json::json!([
            {"id":"in","displayName":"Inbox","wellKnownName":"inbox","childFolderCount":0},
            {"id":"proj","displayName":"Projects","parentFolderId":"root","childFolderCount":1,"unreadItemCount":0,"totalItemCount":4}
        ]));
        let customers = folder_page(serde_json::json!([
            {"id":"cust","displayName":"Customers","parentFolderId":"in","childFolderCount":0,"unreadItemCount":2,"totalItemCount":2}
        ]));
        let quarter = folder_page(serde_json::json!([
            {"id":"q4","displayName":"Q4","parentFolderId":"proj","childFolderCount":0,"totalItemCount":1}
        ]));
        let mut asked = Vec::new();
        let folders = collect_tree(
            |url| {
                asked.push(url.to_string());
                Ok(match url {
                    "root" => {
                        let mut page = root.clone();
                        page["@odata.nextLink"] = serde_json::json!("page2");
                        page
                    }
                    "page2" => page2.clone(),
                    "child:in" => customers.clone(),
                    "child:proj" => quarter.clone(),
                    "child:hid" => return Err("hidden folder was walked".into()),
                    _ => return Err(format!("unexpected {url}")),
                })
            },
            "root",
            |id| format!("child:{id}"),
        )
        .unwrap();
        let keys: Vec<_> = folders.iter().map(|folder| folder.key.clone()).collect();
        assert_eq!(keys, vec!["inbox", "cust", "drafts", "proj", "q4"]);
        assert_eq!(folders[0].unread, 3);
        assert_eq!(folders[1].depth, 1);
        assert_eq!(folders[1].name, "Customers");
        assert_eq!(folders[3].key, "proj");
        assert_eq!(folders[4].depth, 1);
        assert!(!asked.iter().any(|url| url == "child:hid"));
    }

    #[test]
    fn folder_walk_stops_at_the_depth_cap() {
        let folders = collect_tree(
            |url| {
                let current = if url == "root" {
                    -1
                } else {
                    url.strip_prefix("child:").unwrap()[1..].parse::<i32>().unwrap()
                };
                let id = format!("n{}", current + 1);
                Ok(folder_page(serde_json::json!([{
                    "id": id,
                    "displayName": id,
                    "childFolderCount": 1,
                    "parentFolderId": "p"
                }])))
            },
            "root",
            |id| format!("child:{id}"),
        )
        .unwrap();
        let ids: Vec<_> = folders.iter().map(|folder| folder.id.clone()).collect();
        assert_eq!(ids, vec!["n0", "n1", "n2", "n3", "n4"]);
        assert_eq!(folders.last().unwrap().depth, 4);
    }

    #[test]
    fn mail_actions_target_read_flag_archive_and_deleted_items() {
        let encoded = mail_action_request("read", "AAMk+id/=").unwrap();
        assert_eq!(encoded.method, "PATCH");
        assert_eq!(encoded.url, "https://graph.microsoft.com/v1.0/me/messages/AAMk%2Bid%2F%3D");
        assert_eq!(encoded.body["isRead"], true);

        assert_eq!(mail_action_request("unread", "m").unwrap().body["isRead"], false);
        assert_eq!(
            mail_action_request("flag", "m").unwrap().body["flag"]["flagStatus"],
            "flagged"
        );
        assert_eq!(
            mail_action_request("unflag", "m").unwrap().body["flag"]["flagStatus"],
            "notFlagged"
        );
        let archived = mail_action_request("archive", "m").unwrap();
        assert_eq!(archived.method, "POST");
        assert_eq!(archived.url, "https://graph.microsoft.com/v1.0/me/messages/m/move");
        assert_eq!(archived.body["destinationId"], "archive");
        assert_eq!(mail_action_request("trash", "m").unwrap().body["destinationId"], "deleteditems");
        assert_eq!(mail_action_request("inbox", "m").unwrap().body["destinationId"], "inbox");
        let phish = mail_action_request("phish", "m").unwrap();
        assert_eq!((phish.method.as_str(), phish.url.as_str()), ("POST", "https://graph.microsoft.com/v1.0/me/messages/m/reportMessage"));
        assert_eq!(phish.body, serde_json::json!({ "IsMessageMoveRequested": true, "ReportAction": "phish" }));
        let junk = mail_action_request("junk", "m").unwrap();
        assert_eq!(junk.url, "https://graph.microsoft.com/beta/me/messages/m/markAsJunk");
        assert_eq!((junk.method.as_str(), junk.body["MoveToJunk"].clone()), ("POST", serde_json::json!(true)));
        let not_junk = mail_action_request("notjunk", "m").unwrap();
        assert_eq!(not_junk.url, "https://graph.microsoft.com/beta/me/messages/m/markAsNotJunk");
        assert_eq!(not_junk.body, serde_json::json!({ "MoveToInbox": true }));
        let unblock = mail_action_request("unblock", "m").unwrap();
        assert!(unblock.url.ends_with("/beta/me/messages/m/markAsNotJunk"));
        assert_eq!(unblock.body, serde_json::json!({ "MoveToInbox": false }));
        assert!(mail_action_request("send", "m").is_err());
        assert!(mail_action_request("read", "  ").is_err());
    }

    #[test]
    fn graph_flag_and_read_state_are_kept() {
        let flagged = parse_message(serde_json::json!({
            "id": "m",
            "isRead": false,
            "flag": { "flagStatus": "flagged" },
            "body": { "contentType": "text", "content": "Hi" }
        }))
        .unwrap();
        assert!(flagged.unread);
        assert!(flagged.flagged);
        assert!(!flagged.has_attachments);
        assert!(flagged.files.is_empty());
        assert_eq!(flagged.body_html, "<p>Hi</p>");
        let clear = parse_message(serde_json::json!({
            "id": "m",
            "isRead": true,
            "hasAttachments": true,
            "flag": { "flagStatus": "notFlagged" }
        }))
        .unwrap();
        assert!(!clear.unread);
        assert!(!clear.flagged);
        assert!(clear.has_attachments);
        assert!(clear.files.is_empty());
        let mixed = parse_message(serde_json::json!({
            "id": "m",
            "hasAttachments": false,
            "attachments": [
                { "id": "img", "name": "logo.png", "contentType": "image/png", "size": 12, "isInline": true },
                { "id": "pdf", "name": "Tickets.pdf", "contentType": "application/pdf", "size": 99, "isInline": false },
                { "id": "blank", "name": "  ", "contentType": "text/plain", "size": 1 }
            ]
        }))
        .unwrap();
        assert!(mixed.has_attachments);
        assert_eq!(mixed.files.len(), 1);
        let addressed = parse_message(serde_json::json!({
            "id": "m",
            "from": { "emailAddress": { "name": "Ada", "address": "ada@example.com" } },
            "toRecipients": [{ "emailAddress": { "name": "Bea", "address": "bea@example.com" } }],
            "ccRecipients": [{ "emailAddress": { "address": "cy@example.com" } }, { "emailAddress": { "address": "  " } }],
            "bccRecipients": []
        }))
        .unwrap();
        assert_eq!(addressed.from_email, "ada@example.com");
        assert_eq!(addressed.to.len(), 1);
        assert_eq!(addressed.to[0].name, "Bea");
        assert_eq!(addressed.to[0].email, "bea@example.com");
        assert_eq!(addressed.cc.len(), 1);
        assert_eq!(addressed.cc[0].email, "cy@example.com");
        assert!(addressed.bcc.is_empty());
        assert_eq!(mixed.files[0].id, "pdf");
        assert_eq!(mixed.files[0].name, "Tickets.pdf");
        assert_eq!(mixed.files[0].content_type, "application/pdf");
        assert_eq!(mixed.files[0].size, 99);
        let wrapped = files_from_value(&serde_json::json!({
            "value": [{ "id": "a", "name": "Notes.docx", "contentType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "size": 4 }]
        }));
        assert_eq!(wrapped.len(), 1);
        assert_eq!(wrapped[0].name, "Notes.docx");
    }

    #[test]
    fn attachment_urls_select_metadata_and_skip_file_bytes() {
        let folder = messages_url("in/box", "").unwrap();
        assert!(folder.contains("/mailFolders/in%2Fbox/messages?"));
        assert!(folder.contains("$top=100"));
        assert!(folder.contains("$expand=attachments($select=id,name,contentType,size,isInline)"));
        assert!(!folder.contains("$filter"));
        assert!(!folder.contains("contentBytes"));
        let list = attachments_url("AAMk+id/=").unwrap();
        assert!(list.starts_with("https://graph.microsoft.com/v1.0/me/messages/AAMk%2Bid%2F%3D/attachments?"));
        assert!(list.contains("$select=id,name,contentType,size,isInline"));
        assert!(!list.contains("contentBytes"));
        assert_eq!(
            attachment_value_url("m", "f/1").unwrap(),
            "https://graph.microsoft.com/v1.0/me/messages/m/attachments/f%2F1/$value"
        );
        assert!(attachments_url(" ").is_err());
        assert!(attachment_value_url("m", " ").is_err());
        assert_eq!(safe_file_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_file_name(".."), "attachment");
        assert_eq!(safe_file_name("Tickets NL (1).pdf"), "TicketsNL1.pdf");
        assert_eq!(download_file_name("Tickets NL (1).pdf"), "Tickets NL (1).pdf");
        assert_eq!(download_file_name("../../etc/passwd"), "passwd");
        assert_eq!(download_file_name("..\\..\\secret"), "secret");
        assert_eq!(download_file_name(".."), "attachment");
        assert_eq!(download_file_name("a\u{0}b.pdf"), "ab.pdf");
        assert!(download_file_name(&"a".repeat(400)).len() <= 180);
        let err = save_attachments(
            "person@example.com",
            "m",
            &[("f".into(), "a.pdf".into())],
            "/no/such/mailroom-folder",
        )
        .unwrap_err();
        assert_eq!(err, "Choose a folder.");
        assert_eq!(
            save_attachments("person@example.com", "m", &[], "/tmp").unwrap_err(),
            "Select an attachment."
        );
        assert_eq!(
            prepare_download("/tmp", &[("".into(), "a.pdf".into())]).unwrap_err(),
            "Choose a file."
        );
        let root = std::env::temp_dir().join(format!("mailroom-download-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let first = write_download(&root, "Tickets NL (1).pdf", b"one").unwrap();
        let canon = root.canonicalize().unwrap();
        assert_eq!(first.parent().unwrap(), canon);
        assert_eq!(std::fs::read(&first).unwrap(), b"one");
        let second = write_download(&root, "Tickets NL (1).pdf", b"two").unwrap();
        assert_eq!(second.file_name().unwrap().to_string_lossy(), "Tickets NL (1) (2).pdf");
        assert_eq!(std::fs::read(&second).unwrap(), b"two");
        let nested = write_download(&root, "../../outside.txt", b"no").unwrap();
        assert_eq!(nested.parent().unwrap(), canon);
        assert_eq!(nested.file_name().unwrap().to_string_lossy(), "outside.txt");
        let _ = std::fs::remove_dir_all(&root);
        assert!(safe_file_name(&"a".repeat(200)).len() <= 80);
        assert!(!safe_file_name(&"a".repeat(200)).contains(".."));
    }

    #[test]
    fn mail_search_asks_the_server_without_file_bytes() {
        let url = mail_search_url("in/box", "kiln schedule", "2026-01-01", "2026-10-20", "yes").unwrap();
        assert!(url.starts_with("https://graph.microsoft.com/v1.0/me/mailFolders/in%2Fbox/messages?"));
        assert!(url.contains("$top=25"));
        assert!(url.contains("parentFolderId"));
        assert!(url.contains("$search=%22kiln%20schedule%22"));
        assert!(url.contains("received%3E%3D2026-01-01"));
        assert!(url.contains("received%3C%3D2026-10-20"));
        assert!(url.contains("hasAttachments%3Atrue"));
        assert!(!url.contains("contentBytes"));
        assert!(mail_search_url("", "  ", "", "", "").is_err());
        assert!(mail_search_url("", &"a".repeat(201), "", "", "").is_err());
        let mailbox = mail_search_url("", "quote", "yesterday", "", "no").unwrap();
        assert!(mailbox.starts_with("https://graph.microsoft.com/v1.0/me/messages?"));
        assert!(mailbox.contains("hasAttachments%3Afalse"));
        assert!(!mailbox.contains("yesterday"));
        let next = "https://graph.microsoft.com/v1.0/me/messages?$search=%22kiln%22&$skiptoken=abc";
        assert_eq!(trusted_search_link(next).unwrap(), next);
        assert!(trusted_search_link("https://evil.example/v1.0/me/messages?$search=kiln").is_err());
        assert!(trusted_search_link("https://graph.microsoft.com/v1.0/me/messages?$select=contentBytes").is_err());
        let page = parse_search_page(serde_json::json!({
            "value": [{
                "id": "m",
                "subject": "Kiln",
                "parentFolderId": "folder-1",
                "hasAttachments": false
            }],
            "@odata.nextLink": next
        }));
        assert_eq!(page.messages.len(), 1);
        assert_eq!(page.messages[0].message.subject, "Kiln");
        assert_eq!(page.messages[0].parent_folder_id, "folder-1");
        assert_eq!(page.next_link, next);
    }

    #[test]
    fn calendar_view_names_the_calendar_and_the_range() {
        let url = calendar_view_url("cal/id", "2026-10-19T07:00:00.000Z", "2026-10-26T07:00:00.000Z").unwrap();
        assert!(url.contains("/me/calendars/cal%2Fid/calendarView?"));
        assert!(url.contains("startDateTime=2026-10-19T07%3A00%3A00.000Z"));
        assert!(url.contains("endDateTime=2026-10-26T07%3A00%3A00.000Z"));
        assert!(url.contains("bodyPreview"));
        assert!(url.contains(",body,") && url.contains("onlineMeeting,onlineMeetingUrl"), "the body is read for a join link");
        assert!(EVENT_BODY_AS_TEXT.contains("body-content-type=\"text\""), "and asked for as text");
        let search = search_events_url("cal", "review", search_limit(false)).unwrap();
        assert!(!search.contains(",body,"), "a title search asks for no body");
        assert!(calendar_view_url("  ", "2026-10-19T00:00:00Z", "2026-10-20T00:00:00Z").is_err());
        assert!(calendar_view_url("cal", "today", "2026-10-20T00:00:00Z").is_err());
        assert_eq!(CALENDAR_LIST_PAGES, 4);
        assert_eq!(CALENDAR_EVENT_PAGES, 20);
        let delta = calendar_delta_url("cal/id", "2026-10-19T07:00:00.000Z", "2026-10-26T07:00:00.000Z").unwrap();
        assert!(delta.contains("/me/calendars/cal%2Fid/calendarView/delta?"));
        assert!(!delta.contains("$select"), "a delta cannot ask for a subset");
        assert!(trusted_calendar_delta(&delta));
        let kept = "https://graph.microsoft.com/v1.0/me/calendarView/delta?$deltatoken=abc";
        assert!(trusted_calendar_delta(kept));
        assert!(!trusted_calendar_delta("http://graph.microsoft.com/v1.0/me/calendarView/delta?$deltatoken=abc"));
        assert!(!trusted_calendar_delta("https://evil.example/calendarView/delta?$deltatoken=abc"));
        let page = parse_calendar_delta(&serde_json::json!({
            "value": [
                { "id": "moved", "subject": "Kiln" },
                { "id": "gone", "@removed": { "reason": "deleted" } },
                { "id": " ", "@removed": { "reason": "deleted" } }
            ],
            "@odata.deltaLink": kept,
            "@odata.nextLink": "https://evil.example/calendarView/delta?$skiptoken=abc"
        }));
        assert_eq!(page.changed.len(), 1);
        assert_eq!(page.removed, vec!["gone".to_string()]);
        assert_eq!(page.delta, kept);
        assert!(page.next.is_empty(), "a delta link from somewhere else is ignored");
    }

    #[test]
    fn a_calendar_list_carries_the_preview_and_the_notes_are_the_whole_text() {
        // What each list asks Microsoft for, name by name (3.5.0). Since
        // 3.10.26 the grid's list reads the body too, as text, and only to
        // find a link to join by: the page is still sent the preview.
        let asked = |url: String| -> Vec<String> {
            let select = url.split("$select=").nth(1).unwrap_or("");
            select.split('&').next().unwrap_or("").split(',').map(str::to_string).collect()
        };
        for url in [
            calendar_view_url("cal", "2026-10-19T07:00:00.000Z", "2026-10-26T07:00:00.000Z").unwrap(),
            search_events_url("cal", "review", search_limit(false)).unwrap(),
        ] {
            let names = asked(url);
            assert!(names.iter().any(|name| name == "bodyPreview"), "{names:?}");
        }
        let search = asked(search_events_url("cal", "review", search_limit(false)).unwrap());
        assert!(!search.iter().any(|name| name == "body"), "a search asked for the body: {search:?}");

        // The event's own text, longer than a preview is.
        let middle = "Then the kiln schedule, week by week. ".repeat(12);
        let text = format!("Agenda for Thursday. {middle}Bring the drawings.");
        let preview: String = text.chars().take(255).collect();
        // A row as the list returns it: the preview is all it has.
        let listed = event_from_value(
            &serde_json::json!({
                "id": "evt",
                "subject": "Board",
                "bodyPreview": preview,
                "start": { "dateTime": "2026-10-20T17:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-10-20T18:00:00.0000000", "timeZone": "UTC" }
            }),
            "cal-1",
        )
        .unwrap();
        assert_eq!(listed.notes, preview.trim());
        assert!(!listed.notes.contains("Bring the drawings."));
        // The same row with the body the list now reads: the link in it is
        // found, and the notes sent on are still the preview and no more.
        let with_body = listed_event(
            &serde_json::json!({
                "id": "evt",
                "subject": "Board",
                "bodyPreview": preview,
                "body": { "contentType": "text", "content": format!("{text}\nJoin: https://us02web.zoom.us/j/99123") },
                "start": { "dateTime": "2026-10-20T17:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-10-20T18:00:00.0000000", "timeZone": "UTC" }
            }),
            "cal-1",
        )
        .unwrap();
        assert_eq!(with_body.notes, preview.trim());
        assert!(!with_body.notes.contains("zoom.us"), "{}", with_body.notes);
        // Opened, it is read with its body, and the notes are all of it.
        let opened = serde_json::json!({
            "body": { "contentType": "html", "content": format!("<html><body><p>Agenda for Thursday. {middle}</p><p>Bring the drawings.</p></body></html>") },
            "bodyPreview": preview
        });
        let notes = event_notes(&opened);
        assert!(notes.starts_with("Agenda for Thursday.") && notes.ends_with("Bring the drawings."), "{notes}");
        assert!(notes.chars().count() > preview.chars().count());
        assert!(!notes.contains('<'));
    }

    #[test]
    fn a_timed_event_that_starts_at_midnight_utc_stays_timed() {
        // The other side of 3.10.17: midnight UTC alone does not make a day.
        let event = |subject: &str, show_as: &str, start: (&str, &str), end: (&str, &str)| {
            event_from_value(
                &serde_json::json!({
                    "id": "evt",
                    "subject": subject,
                    "isAllDay": false,
                    "showAs": show_as,
                    "start": { "dateTime": start.0, "timeZone": start.1 },
                    "end": { "dateTime": end.0, "timeZone": end.1 }
                }),
                "cal-1",
            )
            .unwrap()
        };
        // An overnight call, 00:00 to 01:00 UTC. It ends on the same day, so
        // it is timed whether it is busy, free or has no title.
        for (subject, show_as) in [("Overnight call", "busy"), ("Overnight call", "free"), ("", "free")] {
            let call = event(subject, show_as, ("2026-12-24T00:00:00.0000000", "UTC"), ("2026-12-24T01:00:00.0000000", "UTC"));
            assert!(!call.all_day, "{subject:?} {show_as}");
            assert_eq!((call.start.as_str(), call.end.as_str()), ("2026-12-24T00:00:00.0000000Z", "2026-12-24T01:00:00.0000000Z"));
        }
        // Midnight to midnight in the mailbox's own zone is 05:00 UTC. Free
        // or untitled, it is 24 hours on the clock, not a holiday.
        for (subject, show_as) in [("On call", "free"), ("", "busy")] {
            let shift = event(subject, show_as, ("2026-12-24T00:00:00.0000000", "Eastern Standard Time"), ("2026-12-25T00:00:00.0000000", "Eastern Standard Time"));
            assert!(!shift.all_day, "{subject:?} {show_as}");
            assert!(shift.start.starts_with("2026-12-24T05:00:00") && shift.end.starts_with("2026-12-25T05:00:00"), "{} {}", shift.start, shift.end);
        }
        // A start at midnight UTC that ends at some other hour, days later.
        let trip = event("", "free", ("2026-12-24T00:00:00.0000000", "UTC"), ("2026-12-26T09:30:00.0000000", "UTC"));
        assert!(!trip.all_day);
    }

    #[test]
    fn search_events_url_escapes_quotes_and_encodes_the_filter() {
        let url = search_events_url("cal/id", "  O'Brien review ", search_limit(false)).unwrap();
        assert!(url.contains("/me/calendars/cal%2Fid/events?$filter="));
        assert!(url.contains(&path_segment("contains(subject,'O''Brien review')")));
        assert!(url.contains("&$top=25&$select="));
        assert!(search_events_url("cal", "review", search_limit(true)).unwrap().contains("&$top=100&"));
        assert!(search_events_url("cal", "a", 25).is_err());
        assert!(search_events_url("", "review", 25).is_err());
        assert_eq!(odata_text("a\u{0}b'c"), "ab''c");
        assert_eq!(odata_text(&"x".repeat(200)).len(), 80);
    }

    #[test]
    fn contact_lists_read_their_members_and_add_people_as_one_off_addresses() {
        let list = contact_list_from(&serde_json::json!({ "id": "DL1", "displayName": "Kiln crew", "members": [
            { "id": "ana@example.org", "displayName": "Ana", "type": "oneOff", "memberId": "" },
            { "id": "k2", "displayName": "Bo", "type": "contact", "memberId": "AAMkContact" },
            { "id": "", "memberId": "" }
        ] })).unwrap();
        assert_eq!(list.name, "Kiln crew");
        assert_eq!(list.members.len(), 2);
        assert_eq!((list.members[1].kind.as_str(), list.members[1].member_id.as_str()), ("contact", "AAMkContact"));
        let body = add_members_body(&[("Ana".into(), "ana@example.org".into()), ("No one".into(), "not an address".into())]).unwrap();
        assert_eq!(body, serde_json::json!({ "members": [{ "displayName": "Ana", "key": "ana@example.org", "type": "oneOff" }] }));
        assert!(add_members_body(&[]).is_err());
        assert!(list_name("  ").is_err());
        assert_eq!(list_url("a/b="), "https://graph.microsoft.com/v1.0/me/distributionLists/a%2Fb%3D");
    }

    #[test]
    fn a_long_graph_error_keeps_its_code_when_clipped() {
        let long = format!(r#"{{"error":{{"code":"RequestBroker--ParseUri","message":"Could not find a property named 'filterQuery' on type 'microsoft.graph.mailFolder'. {}","innerError":{{"date":"2026-11-26T12:00:00","request-id":"abc-123","client-request-id":"abc-123"}}}}}}"#, "x".repeat(400));
        let clipped = clip(&long);
        let value: serde_json::Value = serde_json::from_str(&clipped).unwrap();
        assert_eq!(value["error"]["code"], "RequestBroker--ParseUri");
        assert_eq!(value["error"]["innerError"]["request-id"], "abc-123");
        assert!(clipped.len() < 400);
        assert_eq!(clip("plain\ntext"), "plain text");
    }

    #[test]
    fn typed_text_is_searched_as_plain_words() {
        assert_eq!(event_query("  Lakeside ", true), "lakeside*");
        assert_eq!(event_query("Ana OR (Bo) NOT -kiln", false), "ana or bo not kiln");
        assert_eq!(event_query("subject:\"Q4 plan\"", true), "subject q4 plan*");
        assert_eq!(event_query("ana.lee@example.org", false), "ana.lee@example.org");
        assert_eq!(event_query("O'Brien, Zoë*", true), "o'brien zoë*");
        assert_eq!(event_query(" \"*\" - ", true), "");
    }

    #[test]
    fn search_hits_are_read_as_whole_events() {
        let reply = serde_json::json!({ "value": [{ "hitsContainers": [{ "hits": [
            { "hitId": "AAMk+a/b=", "resource": { "subject": "Board" } }, { "hitId": "" }, {}
        ] }] }] });
        let ids = event_hits(&reply);
        assert_eq!(ids, ["AAMk_a-b="]);
        assert!(event_hits(&serde_json::json!({ "value": [{ "hitsContainers": [{ "total": 0 }] }] })).is_empty());
        let body = read_events_body(&ids);
        assert_eq!(body["requests"][0]["id"], "0");
        assert!(body["requests"][0]["url"].as_str().unwrap().starts_with("/me/events/AAMk_a-b%3D?$select=id,subject,"));
        assert_eq!(find_events_body("board*", 25)["requests"][0], serde_json::json!({ "entityTypes": ["event"], "query": { "queryString": "board*" }, "from": 25, "size": 25 }));
        assert_eq!(read_events_body(&vec!["x".to_string(); 25])["requests"].as_array().unwrap().len(), 20);
    }

    #[test]
    fn next_instance_url_asks_for_one() {
        let url = next_instance_url("AAM=", "2026-11-26T00:00:00Z", "2027-11-26T00:00:00Z");
        assert!(url.starts_with("https://graph.microsoft.com/v1.0/me/events/AAM%3D/instances?startDateTime=2026-11-26T00%3A00%3A00Z"));
        assert!(url.contains("&$top=1&"));
    }

    #[test]
    fn a_delta_anchor_covers_the_sync_window_only() {
        let url = window_delta_url("in/box", "2026-07-17T00:00:00.000Z").unwrap();
        assert!(url.contains("/mailFolders/in%2Fbox/messages/delta?"));
        assert!(url.contains("$filter=receivedDateTime%20ge%202026-07-17T00%3A00%3A00.000Z"));
        assert!(!url.contains("deltatoken"));
        assert!(trusted_delta_link(&url));
        let latest = window_delta_url("box", "").unwrap();
        assert!(latest.contains("$deltatoken=latest"));
        assert!(window_delta_url("box", "not-a-date").is_err());
        let anchor = anchor_delta_url("in/box", "2026-07-17T00:00:00.000Z").unwrap();
        assert!(anchor.contains("bodyPreview"));
        assert!(!anchor.contains(",body,") && !anchor.contains(",body&"));
        assert!(!anchor.contains("attachments"));
        assert!(anchor_delta_url("box", "not-a-date").is_err());
    }

    #[test]
    fn messages_url_keeps_a_sync_window_and_rejects_a_bad_stamp() {
        let window = messages_url("in/box", "2026-07-17T00:00:00.000Z").unwrap();
        assert!(window.contains("/mailFolders/in%2Fbox/messages?"));
        assert!(window.contains("$top=100"));
        assert!(window.contains("$orderby=receivedDateTime%20desc"));
        assert!(window.contains("$filter=receivedDateTime%20ge%202026-07-17T00%3A00%3A00.000Z"));
        assert!(window.contains("$expand=attachments($select=id,name,contentType,size,isInline)"));
        assert!(window.contains("bodyPreview"));
        assert!(!window.contains(",body,") && !window.contains(",body&"));
        assert!(!window.contains("contentBytes"));
        assert!(messages_url("box", " 2026-07-17T00:00:00Z ").is_ok());
        assert!(messages_url("box", "not-a-date").is_err());
        assert!(messages_url("box", "2026-07-17T00:00:00.000Z&$select=contentBytes").is_err());
        assert!(messages_url("box", "2026-07-17").is_err());
        assert!(message_in_window("2026-07-17T00:00:00.0000000Z", "2026-07-17T00:00:00.000Z"));
        assert!(message_in_window("2026-10-20T12:00:00Z", "2026-07-17T00:00:00.000Z"));
        assert!(!message_in_window("2026-07-16T23:59:59Z", "2026-07-17T00:00:00.000Z"));
        assert!(!message_in_window("", "2026-07-17T00:00:00.000Z"));
        assert!(message_in_window("2026-01-01T00:00:00Z", ""));
        assert!(trusted_mail_link(
            "https://graph.microsoft.com/v1.0/me/mailFolders/abc/messages?$skiptoken=1"
        ));
        assert!(trusted_mail_link(
            "https://graph.microsoft.com/v1.0/me/mailFolders('abc')/messages?$skiptoken=1"
        ));
        assert!(!trusted_mail_link("https://graph.microsoft.com/v1.0/me/messages?$search=kiln"));
        assert!(!trusted_mail_link(
            "https://graph.microsoft.com/v1.0/me/mailFolders/abc/messages?$select=contentBytes"
        ));
        assert!(!trusted_mail_link("https://evil.example/v1.0/me/mailFolders/abc/messages"));
        assert_eq!(MAIL_PAGE, 100);
        assert_eq!(MAIL_SYNC_PAGES, 25);
    }

    #[test]
    fn a_listed_event_has_its_join_link_and_only_the_preview() {
        let event = |extra: serde_json::Value| {
            let mut value = serde_json::json!({
                "id": "evt",
                "subject": "Kiln review",
                "isAllDay": false,
                "start": { "dateTime": "2027-01-06T17:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2027-01-06T18:00:00.0000000", "timeZone": "UTC" }
            });
            value.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            listed_event(&value, "cal-1").unwrap()
        };
        // The link is far past the preview, as text and as HTML.
        let long = "Agenda for the kiln review. ".repeat(200);
        let text = event(serde_json::json!({
            "bodyPreview": long.chars().take(255).collect::<String>(),
            "body": { "contentType": "text", "content": format!("{long}\r\nJoin Zoom Meeting<https://us02web.zoom.us/j/99123?pwd=x>\r\nglaze samples") }
        }));
        assert_eq!(text.join_url, "https://us02web.zoom.us/j/99123?pwd=x");
        assert_eq!(text.notes.chars().count(), 255, "the page gets the preview, not the body");
        assert!(!text.notes.contains("zoom") && !text.notes.contains("glaze"));
        let html = event(serde_json::json!({
            "bodyPreview": "Agenda",
            "body": { "contentType": "html", "content": format!("<html><body><p>{long}</p><a href=\"https://acme.webex.com/meet/maya?a=1&amp;b=2\">Join</a></body></html>") }
        }));
        assert_eq!(html.join_url, "https://acme.webex.com/meet/maya?a=1&b=2");
        assert_eq!(html.notes, "Agenda");
        // No preview from Graph: the start of the body stands in.
        let bare = event(serde_json::json!({ "body": { "contentType": "text", "content": long } }));
        assert_eq!(bare.notes.chars().count(), 255);
        // Microsoft's own meeting comes first, then the place, then the text.
        let teams = event(serde_json::json!({
            "onlineMeeting": { "joinUrl": "https://teams.microsoft.com/l/meetup-join/abc" },
            "location": { "displayName": "https://zoom.us/j/1" },
            "body": { "contentType": "text", "content": "https://meet.google.com/abc-defg-hij" }
        }));
        assert_eq!(teams.join_url, "https://teams.microsoft.com/l/meetup-join/abc");
        let old = event(serde_json::json!({ "onlineMeeting": null, "onlineMeetingUrl": "https://meet.lync.example/maya/ABC123", "location": { "displayName": "https://zoom.us/j/1" } }));
        assert_eq!(old.join_url, "https://meet.lync.example/maya/ABC123");
        let place = event(serde_json::json!({
            "onlineMeeting": { "joinUrl": "http://teams.microsoft.com/l/meetup-join/abc" },
            "location": { "displayName": "Zoom: https://zoom.us/j/1" },
            "body": { "contentType": "text", "content": "https://meet.google.com/abc-defg-hij" }
        }));
        assert_eq!(place.join_url, "https://zoom.us/j/1", "only https");
        let preview = event(serde_json::json!({ "bodyPreview": "Join https://meet.google.com/abc-defg-hij" }));
        assert_eq!(preview.join_url, "https://meet.google.com/abc-defg-hij", "a row with no body still has its preview");
        // Nothing to join: other links and look-alikes are not offered.
        let none = event(serde_json::json!({
            "location": { "displayName": "Studio" },
            "bodyPreview": "See https://example.com/agenda",
            "body": { "contentType": "text", "content": "See https://example.com/agenda and https://zoom.us.evil.example/j/1" }
        }));
        assert_eq!(none.join_url, "");
    }

    #[test]
    fn a_delta_occurrence_takes_its_join_link_from_the_series() {
        let master = serde_json::json!({
            "id": "master-9",
            "type": "seriesMaster",
            "subject": "Weekly glaze call",
            "isAllDay": false,
            "bodyPreview": "Agenda",
            "body": { "contentType": "html", "content": format!("<p>{}</p><a href=\"https://zoom.us/j/5551234\">Join</a>", "Agenda. ".repeat(600)) },
            "start": { "dateTime": "2026-12-01T15:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2026-12-01T15:30:00.0000000", "timeZone": "UTC" }
        });
        let day = serde_json::json!({
            "id": "occ-9",
            "type": "occurrence",
            "seriesMasterId": "master-9",
            "start": { "dateTime": "2027-01-05T15:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2027-01-05T15:30:00.0000000", "timeZone": "UTC" }
        });
        let mut masters = SeriesMasters::new();
        let settled = settle_calendar_delta(&[master, day.clone()], Vec::new(), "cal-1", &mut masters, false);
        assert_eq!(settled.events.len(), 1);
        assert_eq!(settled.events[0].join_url, "https://zoom.us/j/5551234");
        assert_eq!(settled.events[0].notes, "Agenda", "and the preview for notes");
        // A later round, with the master only remembered.
        let later = settle_calendar_delta(&[day], Vec::new(), "cal-1", &mut masters, true);
        assert_eq!(later.events[0].join_url, "https://zoom.us/j/5551234");
        // An event that came whole carries its own.
        let whole = serde_json::json!({
            "id": "one",
            "type": "singleInstance",
            "subject": "Webex",
            "isAllDay": false,
            "body": { "contentType": "text", "content": "Join<https://acme.webex.com/meet/maya>" },
            "start": { "dateTime": "2027-01-05T17:00:00.0000000", "timeZone": "UTC" },
            "end": { "dateTime": "2027-01-05T17:30:00.0000000", "timeZone": "UTC" }
        });
        let plain = settle_calendar_delta(&[whole], Vec::new(), "cal-1", &mut SeriesMasters::new(), true);
        assert_eq!(plain.events[0].join_url, "https://acme.webex.com/meet/maya");
    }

    #[test]
    fn events_keep_time_show_as_and_skip_cancelled() {
        let timed = event_from_value(
            &serde_json::json!({
                "id": "evt",
                "subject": "Board",
                "isAllDay": false,
                "showAs": "tentative",
                "location": { "displayName": "Studio" },
                "bodyPreview": "Bring the drawings",
                "start": { "dateTime": "2026-10-20T17:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-10-20T18:00:00.0000000", "timeZone": "UTC" },
                "organizer": { "emailAddress": { "name": "Maya", "address": "maya@example.com" } },
                "attendees": [{
                    "emailAddress": { "name": "Owen", "address": "owen@example.com" },
                    "status": { "response": "tentativelyAccepted" }
                }]
            }),
            "cal-1",
        )
        .unwrap();
        assert_eq!(timed.calendar_id, "cal-1");
        assert_eq!(timed.title, "Board");
        assert_eq!(timed.start, "2026-10-20T17:00:00.0000000Z");
        assert_eq!(timed.end, "2026-10-20T18:00:00.0000000Z");
        assert!(!timed.all_day);
        assert_eq!(timed.show_as, "tentative");
        assert_eq!(timed.location, "Studio");
        assert_eq!(timed.notes, "Bring the drawings");
        assert_eq!(timed.organizer_email, "maya@example.com");
        assert_eq!(timed.attendees.len(), 1);
        assert_eq!(timed.attendees[0].status, "tentative");

        let whole = event_from_value(
            &serde_json::json!({
                "id": "day",
                "subject": "",
                "isAllDay": true,
                "showAs": "oof",
                "start": { "dateTime": "2026-10-21T00:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-10-23T00:00:00.0000000", "timeZone": "UTC" }
            }),
            "cal-1",
        )
        .unwrap();
        assert!(whole.all_day);
        assert_eq!(whole.start, "2026-10-21");
        assert_eq!(whole.end, "2026-10-23");
        assert_eq!(whole.title, "(No title)");
        assert_eq!(whole.show_as, "oof");
        assert!(event_from_value(&serde_json::json!({ "id": "gone", "isCancelled": true }), "cal-1").is_none());

        let holiday = event_from_value(
            &serde_json::json!({
                "id": "xmas",
                "subject": "Christmas Day",
                "isAllDay": false,
                "showAs": "free",
                "start": { "dateTime": "2026-12-25T00:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-12-26T00:00:00.0000000", "timeZone": "UTC" }
            }),
            "plan2",
        )
        .unwrap();
        assert!(holiday.all_day);
        assert_eq!((holiday.start.as_str(), holiday.end.as_str(), holiday.title.as_str()), ("2026-12-25", "2026-12-26", "Christmas Day"));
        assert_eq!(holiday.show_as, "free");

        let blank = event_from_value(
            &serde_json::json!({
                "id": "break",
                "subject": "",
                "start": { "dateTime": "2026-12-24T00:00:00.0000000Z", "timeZone": "UTC" },
                "end": { "dateTime": "2026-12-31T00:00:00.0000000Z", "timeZone": "UTC" }
            }),
            "engrained",
        )
        .unwrap();
        assert!(blank.all_day);
        assert_eq!((blank.start.as_str(), blank.end.as_str()), ("2026-12-24", "2026-12-31"));
        assert_eq!(blank.title, "(No title)");

        let dinner = event_from_value(
            &serde_json::json!({
                "id": "dinner",
                "subject": "Dinner",
                "showAs": "busy",
                "start": { "dateTime": "2026-12-24T00:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-12-25T00:00:00.0000000", "timeZone": "UTC" }
            }),
            "plan2",
        )
        .unwrap();
        assert!(!dinner.all_day);
        assert!(dinner.start.ends_with('Z'));

        let html = event_from_value(
            &serde_json::json!({
                "id": "html",
                "subject": "Intro",
                "showAs": "busy",
                "bodyPreview": "Agenda",
                "body": {
                    "contentType": "html",
                    "content": "<p>Agenda</p><div>Walk the site &amp; the numbers.</div><a href=\"https://example.com/join\">Join the meeting</a><a href=\"https://example.com/already\">https://example.com/already</a><a href=\"https://example.com/q?a=1&amp;b=2\">Details</a><a href=\"mailto:ada@example.com\">Email</a><a href=\"javascript:alert(1)\">Skip</a><a href=\"file:///tmp/secret\">Local</a><script>secret()</script><style>p{color:red}</style>"
                },
                "start": { "dateTime": "2026-10-20T17:00:00.0000000", "timeZone": "UTC" },
                "end": { "dateTime": "2026-10-20T17:30:00.0000000", "timeZone": "UTC" }
            }),
            "cal-1",
        )
        .unwrap();
        assert!(html.notes.contains("Agenda"));
        assert!(html.notes.contains("Walk the site & the numbers."));
        assert!(html.notes.contains("Join the meeting"));
        assert!(html.notes.contains("Email"));
        assert!(html.notes.contains("Skip"));
        assert!(html.notes.contains("Local"));
        assert_eq!(html.notes.matches("https://example.com/join").count(), 1);
        assert_eq!(html.notes.matches("https://example.com/already").count(), 1);
        assert_eq!(html.notes.matches("https://example.com/q?a=1&b=2").count(), 1);
        assert_eq!(html.notes.matches("mailto:ada@example.com").count(), 1);
        assert!(!html.notes.to_ascii_lowercase().contains("javascript"));
        assert!(!html.notes.contains("file:"));
        assert!(!html.notes.contains("/tmp/secret"));
        assert!(!html.notes.contains("secret"));
        assert!(!html.notes.contains("color:red"));
        assert!(!html.notes.contains('<'));
    }

    #[test]
    fn allowed_links_are_http_https_or_mailto() {
        assert!(allowed_link("https://example.com/join"));
        assert!(allowed_link("http://example.com/join"));
        assert!(allowed_link("mailto:ada@example.com"));
        assert!(allowed_link("mailto:ada@example.com?subject=Hello"));
        assert!(allowed_link("mailto:ada@example.com?subject=Hi&cc=bo@example.com&body=x"));
        assert!(!allowed_link("mailto:ada@example.com?attach=/home/ada/.ssh/id_rsa"));
        assert!(!allowed_link("mailto:ada@example.com?subject=Hi&Attachment=%2Fetc%2Fpasswd"));
        assert!(!allowed_link("mailto:ada@example.com?subject=Hi&%61ttach=/etc/passwd"));
        assert!(!allowed_link("javascript:alert(1)"));
        assert!(!allowed_link("file:///tmp/secret"));
        assert!(!allowed_link("https://user:pass@example.com/join"));
        assert!(!allowed_link("/relative"));
        assert!(!allowed_link("https://example.com/a b"));
        assert!(!allowed_link("https://example.com/\n"));
        assert!(!allowed_link(""));
        assert!(!allowed_link(&format!("https://example.com/{}", "a".repeat(2000))));
    }

    #[test]
    fn contacts_round_trip_the_fields_the_page_shows() {
        let person = contact_from_value(&serde_json::json!({
            "id": "c1",
            "displayName": "Ada Lovelace",
            "emailAddresses": [{ "address": "ada@example.com", "name": "Ada" }],
            "businessPhones": ["020 7946 0000"],
            "mobilePhone": "07700 900 000",
            "jobTitle": "Lead",
            "companyName": "Timberworks"
        }))
        .unwrap();
        assert_eq!(person.email, "ada@example.com");
        assert_eq!(person.phone, "020 7946 0000");
        assert_eq!(person.title, "Lead");
        assert_eq!(person.company, "Timberworks");
        let body = contact_body("Ada Lovelace", "ada@example.com", "020", "Lead", "Timberworks").unwrap();
        assert_eq!(body["displayName"], "Ada Lovelace");
        assert_eq!(body["emailAddresses"][0]["address"], "ada@example.com");
        assert_eq!(body["businessPhones"][0], "020");
        assert_eq!(body["jobTitle"], "Lead");
        assert!(contact_body("", "ada@example.com", "", "", "").is_err());
        assert!(contact_body("Ada", "not-an-email", "", "", "").is_err());
        assert!(contact_from_value(&serde_json::json!({ "id": "c2" })).is_none());
    }

    #[test]
    fn calendar_consent_asks_for_another_sign_in() {
        let denied = consent_message("Graph refused the request (403 Forbidden). Access denied");
        assert_eq!(denied, "Sign in again to read the calendar and contacts.");
        let other = consent_message("Graph refused the request (400 Bad Request).");
        assert!(other.contains("400"));
    }

    #[test]
    fn delta_links_cover_one_overlapping_day_and_ignore_removed_rows() {
        let url = latest_delta_url("in/box").unwrap();
        assert!(url.contains("/mailFolders/in%2Fbox/messages/delta?"));
        assert!(url.contains("$deltatoken=latest"));
        assert!(url.contains("$select=id,conversationId"));
        assert!(!url.contains("$expand"));
        assert!(!url.contains("contentBytes"));
        assert!(latest_delta_url(" ").is_err());

        let delta = "https://graph.microsoft.com/v1.0/me/mailFolders/in/messages/delta?$deltatoken=abc";
        let next = "https://graph.microsoft.com/v1.0/me/mailFolders/in/messages/delta?$skiptoken=abc";
        assert!(trusted_delta_link(delta));
        assert!(trusted_delta_link(next));
        assert!(trusted_delta_link(
            "https://graph.microsoft.com/v1.0/me/mailfolders('inbox')/messages/delta?$deltatoken=abc"
        ));
        assert!(!trusted_delta_link("https://evil.example/v1.0/me/mailFolders/in/messages/delta?$deltatoken=abc"));
        assert!(!trusted_delta_link("http://graph.microsoft.com/v1.0/me/mailFolders/in/messages/delta?$deltatoken=abc"));
        assert!(!trusted_delta_link("https://graph.microsoft.com/v1.0/me/mailFolders/in/messages?$skiptoken=abc"));
        assert!(!trusted_delta_link(&format!("{delta}&$select=contentBytes")));
        assert!(!trusted_delta_link(&format!("{delta} token")));
        assert!(!trusted_delta_link(&format!("{delta}{}", "a".repeat(20_000))));

        assert_eq!(overlap_stamp("2026-10-20T15:00:00Z").as_deref(), Some("2026-10-19T15:00:00Z"));
        assert_eq!(overlap_stamp("2026-03-01T00:00:00Z").as_deref(), Some("2026-02-28T00:00:00Z"));
        assert_eq!(overlap_stamp("2024-03-01T00:00:00Z").as_deref(), Some("2024-02-29T00:00:00Z"));
        assert_eq!(overlap_stamp("2026-01-01T08:30:00Z").as_deref(), Some("2025-12-31T08:30:00Z"));
        assert_eq!(
            overlap_stamp("2026-10-20T15:00:00.0000000Z").as_deref(),
            Some("2026-10-19T15:00:00.0000000Z")
        );
        let stamp = overlap_stamp("2026-10-20T15:00:00Z").unwrap();
        assert!(messages_url("inbox", &stamp).unwrap().contains("2026-10-19T15%3A00%3A00Z"));
        assert!(overlap_stamp("not-a-date").is_none());
        assert!(overlap_stamp("2026-02-30T00:00:00Z").is_none());
        assert!(overlap_stamp("2026-10-20T15:00:00+00:00").is_none());
        assert!(overlap_stamp("").is_none());

        let page = parse_delta_page(&serde_json::json!({
            "value": [
                { "id": "gone", "subject": "Leave this out", "@removed": { "reason": "deleted" } },
                { "id": " ", "@removed": { "reason": "deleted" } },
                { "id": "stay", "subject": "Hello", "isRead": false, "receivedDateTime": "2026-10-20T15:00:00Z" }
            ],
            "@odata.deltaLink": delta,
            "@odata.nextLink": next
        }));
        assert_eq!(page.removed, vec!["gone".to_string()]);
        assert_eq!(page.changed.len(), 1);
        assert_eq!(page.changed[0].id, "stay");
        assert_eq!(page.changed[0].subject, "Hello");
        assert!(page.changed[0].unread);
        assert!(page.patched.is_empty());
        assert_eq!(page.delta_link, delta);

        // A filtered delta sends a read or flag change as only those fields.
        let sparse = parse_delta_page(&serde_json::json!({
            "value": [
                { "id": "read", "isRead": true },
                { "id": "flag", "flag": { "flagStatus": "flagged" }, "categories": ["Blue"] },
                { "id": "renamed", "subject": "" }
            ]
        }));
        assert!(sparse.changed.is_empty());
        assert_eq!(sparse.patched.len(), 3);
        assert_eq!(sparse.patched[0], MessagePatch { id: "read".into(), unread: Some(false), ..Default::default() });
        assert_eq!(sparse.patched[1].flagged, Some(true));
        assert_eq!(sparse.patched[1].unread, None);
        assert_eq!(sparse.patched[1].subject, None);
        assert_eq!(sparse.patched[1].categories.as_deref(), Some(&["Blue".to_string()][..]));
        assert_eq!(sparse.patched[2].subject.as_deref(), Some("(No subject)"));
        assert_eq!(page.next_link, next);
        let rejected = parse_delta_page(&serde_json::json!({
            "@odata.deltaLink": "https://evil.example/messages/delta?$deltatoken=abc"
        }));
        assert!(rejected.delta_link.is_empty());

        let refused = delta_error(format!("Graph refused the request (410 Gone). {delta}"));
        assert_eq!(refused, "Graph refused the request (410 Gone).");
        assert!(!refused.contains("deltatoken"));
        assert!(delta_gone(&refused));
        let reach = delta_error(format!("Could not reach Microsoft Graph: error sending request for url ({delta})"));
        assert_eq!(reach, "Could not reach Microsoft Graph.");
        assert!(!reach.contains("deltatoken"));
        assert!(!delta_gone("Graph refused the request (404)."));
        assert!(!delta_gone("Graph refused the request (502 Bad Gateway). {\"note\":\"(410)\"}"));
    }

    #[test]
    fn files_open_through_gio_before_xdg_open() {
        // xdg-open picks the wrong app when the default app's launcher quotes
        // its program path, so gio must be tried first.
        assert_eq!(OPENERS[0], &["gio", "open"][..]);
        assert_eq!(OPENERS[OPENERS.len() - 1], &["xdg-open"][..]);
    }
}
