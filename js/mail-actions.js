// Offline mail actions, time zones and opening a mail link, moved from app.js (#310).

const MAIL_ACTION_BATCH = 40;

// ---- Mail actions made offline (#67) ----
// Read, flag, archive, delete and move are kept in a journal beside the
// Outbox when the server can't be reached, and sent in order once it can.
// The list keeps showing the change, with a clock on the row, and the cache
// is only changed when the server has it. Mail the server no longer has
// counts as done. A change still waiting after seven days is dropped.
const ACTION_QUEUE_KEY = "mailroom-action-queue";
const ACTION_QUEUE_DAYS = 7;
// var, not let: a paint that runs before this line still finds it.
var actionQueue = (() => {
  try {
    const rows = JSON.parse(localStorage.getItem(ACTION_QUEUE_KEY) || "[]");
    return Array.isArray(rows) ? rows.filter(row => row && row.kind && row.email && Array.isArray(row.messageIds)) : [];
  } catch (e) { return []; }
})();
var actionReplaying = false;

function rememberActionQueue() {
  if (!ownsOutbox()) return true;
  try {
    if (actionQueue.length) localStorage.setItem(ACTION_QUEUE_KEY, JSON.stringify(actionQueue));
    else localStorage.removeItem(ACTION_QUEUE_KEY);
    return true;
  } catch (e) {
    toast("A change made offline could not be saved on this computer.", { error: true });
    return false;
  }
}

function queueMailAction(kind, batch, destination, prior) {
  const account = (prior[0] && prior[0].account) || Object.keys(accounts).find(id => accounts[id].email === batch.email) || "";
  actionQueue.push({
    at: Date.now(),
    kind,
    email: batch.email,
    account,
    source: batch.source || "",
    destination: destination ? {
      id: destination.id || "",
      key: destination.key || "",
      categories: destination.categories,
      status: destination.status,
      start: destination.start,
      due: destination.due,
      zone: destination.zone,
      note: destination.note
    } : null,
    messageIds: batch.messageIds.slice(),
    prior
  });
  rememberActionQueue();
}

// Where a queued action leaves a message, for the list.
function queuedBox(entry) {
  const kind = entry.kind === "notjunk" ? "inbox" : entry.kind;
  if (kind === "archive" || kind === "trash" || kind === "inbox") return kind;
  if (kind === "move" || kind === "junk" || kind === "phish") return entry.destination && entry.destination.key || "";
  return "";
}

// A folder or cache load can bring the old state back while a change waits:
// put the change on again, and mark the rows.
let actionsApplied = false;
function applyQueuedActions() {
  if (!actionQueue || !actionQueue.length) {
    if (!actionsApplied) return;
    messages.forEach(m => { if (m.pendingAction) m.pendingAction = false; });
    actionsApplied = false;
    invalidateConversations();
    return;
  }
  actionsApplied = true;
  invalidateConversations();
  const waiting = new Set();
  actionQueue.forEach(entry => {
    const ids = new Set(entry.messageIds);
    const dest = queuedBox(entry);
    messages.forEach(m => {
      if (!ids.has(m.id) || (entry.account && m.account !== entry.account)) return;
      if (entry.kind === "read") { m.unread = false; noteUnread(); }
      else if (entry.kind === "unread") { m.unread = true; noteUnread(); }
      else if (entry.kind === "flag") m.flagged = true;
      else if (entry.kind === "unflag") m.flagged = false;
      else if (entry.kind === "setflag") {
        const flag = entry.destination || {};
        if (flag.status === "complete") { m.flagged = false; m.due = ""; m.flagDone = true; }
        else if (flag.status === "notFlagged") { m.flagged = false; m.due = ""; m.flagDone = false; }
        else {
          m.flagged = true;
          m.flagDone = false;
          if (typeof flag.due === "string") m.due = flag.due;
        }
        if (typeof flag.note === "string") m.flagNote = flag.note;
      }
      else if (entry.kind === "categorize") m.categories = ((entry.destination || {}).categories || []).slice();
      else if (dest && messageBox(m) !== dest) {
        if (dest === "trash") m.previousBox = messageBox(m);
        m.box = dest;
        if (dest === "trash" || dest === "archive") m.unread = false;
        noteUnread();
      }
      m.pendingAction = true;
      waiting.add(m);
    });
  });
  messages.forEach(m => { if (m.pendingAction && !waiting.has(m)) m.pendingAction = false; });
}

// Categories have a command of their own; everything else is apply_mail.
function sendMailAction(kind, { email, source, messageIds }, destination) {
  if (kind === "categorize") return tauriInvoke("set_categories", { email, messageIds, categories: (destination && destination.categories) || [] });
  if (kind === "setflag") {
    const flag = destination || {};
    return tauriInvoke("set_flag", {
      email,
      messageIds,
      status: flag.status || "flagged",
      start: flag.start || "",
      due: flag.due || "",
      zone: flag.zone || "",
      note: flag.note === undefined ? null : flag.note
    });
  }
  return tauriInvoke("apply_mail", { kind, messageIds, email, destination: destination ? destination.id || null : null, source: source || null });
}

async function sendQueuedAction(entry) {
  const send = messageIds => sendMailAction(entry.kind, { email: entry.email, source: entry.source, messageIds }, entry.destination);
  try {
    followMovedIds(await send(entry.messageIds));
    return "done";
  } catch (err) {
    if (couldNotReach(err)) return "offline";
    if (!mailItemGone(err)) return "failed";
  }
  // Some of them are gone from the server: send the rest one at a time.
  for (const id of entry.messageIds) {
    try {
      followMovedIds(await send([id]));
    } catch (err) {
      if (couldNotReach(err)) return "offline";
      if (!mailItemGone(err)) return "failed";
    }
  }
  return "done";
}

async function replayQueuedActions() {
  if (actionReplaying || !actionQueue || !actionQueue.length || !ownsOutbox()) return;
  actionReplaying = true;
  let sent = 0, dropped = 0;
  try {
    while (actionQueue.length) {
      const entry = actionQueue[0];
      if (Date.now() - entry.at > ACTION_QUEUE_DAYS * 86400000) {
        actionQueue.shift();
        dropped += 1;
        continue;
      }
      const acct = accounts[entry.account];
      if (acct && (!acct.signedIn || accountNeedsSignIn(entry.account))) break;
      const result = await sendQueuedAction(entry);
      if (result === "offline") break;
      actionQueue.shift();
      if (result === "done") {
        applyMailShifts(entry.prior, entry.kind, queuedBox(entry));
        sent += 1;
      } else {
        dropped += 1;
      }
      rememberActionQueue();
    }
  } finally {
    actionReplaying = false;
    rememberActionQueue();
  }
  if (sent || dropped) {
    applyQueuedActions();
    if (dropped) toast(dropped === 1 ? "A change made offline could not be made on the server" : dropped + " changes made offline could not be made on the server", { error: true });
    else toast(sent === 1 ? "A change made offline reached the server" : sent + " changes made offline reached the server", { error: false });
    if (dropped) pollMail();
    render();
  }
}

// Answers false when the server refused; a change that waits for the
// connection counts as made.
async function pushMailAction(targets, kind, revert, prior, destination) {
  if (readWindow) return;
  const live = (targets || []).filter(serverMessage);
  if (!live.length) return;
  const snapshot = prior || rememberMessages(live);
  let sentSome = false;
  // Changes made offline go first, so the server sees them in order.
  if (actionQueue && actionQueue.length) await replayQueuedActions();
  try {
    // A Gmail move takes the label of the folder the mail was in, so send
    // that folder along; Microsoft ignores it.
    const before = new Map((snapshot || []).map(item => [item.id, item.box]));
    const groups = new Map();
    live.forEach(message => {
      const acct = accounts[message.account];
      const email = String((acct && acct.email) || "");
      const fromBox = before.get(message.id) || messageBox(message);
      const folder = acct && acct.liveFolders && acct.liveFolders.find(item => item.key === fromBox);
      const source = folder ? folder.id : "";
      const key = email + "\n" + source;
      if (!groups.has(key)) groups.set(key, { email, source, messageIds: [] });
      groups.get(key).messageIds.push(message.id);
    });
    // The server takes forty at a time.
    const batches = [];
    for (const { email, source, messageIds } of groups.values()) {
      for (let at = 0; at < messageIds.length; at += MAIL_ACTION_BATCH) batches.push({ email, source, messageIds: messageIds.slice(at, at + MAIL_ACTION_BATCH) });
    }
    for (let i = 0; i < batches.length; i++) {
      const { email, source, messageIds } = batches[i];
      try {
        const moved = await sendMailAction(kind, { email, source, messageIds }, destination);
        followMovedIds(moved);
        sentSome = true;
      } catch (err) {
        // Offline: keep the change on screen and send it later (#67).
        if (!couldNotReach(err) || !ownsOutbox()) throw err;
        const waiting = batches.slice(i);
        const ids = new Set(waiting.flatMap(batch => batch.messageIds));
        waiting.forEach(batch => queueMailAction(kind, batch, destination, (snapshot || []).filter(item => batch.messageIds.includes(item.id))));
        applyMailShifts((snapshot || []).filter(item => !ids.has(item.id)), kind, destination ? destination.key : "");
        noteUnreachable(err);
        toast("Offline · " + (ids.size === 1 ? "this change goes" : "these changes go") + " to the server when Mailroom can reach it", { error: false });
        render();
        return;
      }
    }
    applyMailShifts(snapshot, kind, destination ? destination.key : "");
    if (view === "mail") render();
  } catch (err) {
    const text = String(err && err.message || err);
    // Gone from the server — moved or deleted in Outlook, on a phone, or by
    // a rule: drop it here and catch up, rather than show Graph's error
    // (2026-10-26, "New Submission" under the Unread filter).
    if (mailItemGone(text)) {
      if (live.length === 1) dropGoneMessage(live[0]);
      toast(live.length === 1 ? "That message was moved or deleted elsewhere" : "Some of those messages were moved or deleted elsewhere", { error: false });
      render();
      pollMail();
      return false;
    }
    if (revert) revert();
    // Part of it reached the server before the rest failed: what is shown
    // was put back whole, so ask the server what is true now. Several sent
    // in one call can be part done too, and the error says nothing of which.
    if (sentSome || live.length > 1) rereadAfterRefusal(snapshot, destination ? destination.key : "");
    if (mailServerBusy(text)) {
      toast("The mail server is busy · try again in a moment", { error: true });
      render();
      return false;
    }
    // A refused flag says what the server said. Other changes keep the
    // general line, and a sign-in problem still raises the banner.
    if (kind === "setflag" || kind === "flag" || kind === "unflag") {
      toast(text, { error: true });
      render();
      return false;
    }
    authProblem = text;
    refreshAuthBanner();
    toast("Could not update the server", { error: true });
    render();
    return false;
  }
}

// The folders a refused change touched, read again. A message that did move
// has a new id there, and the one put back on screen would answer to nothing.
function rereadAfterRefusal(snapshot, destKey) {
  const marks = new Map();
  (snapshot || []).filter(item => item.live && accounts[item.account]).forEach(item => {
    marks.set(folderMark(item.account, item.box), [item.account, item.box]);
    if (destKey && loadedLiveFolders.has(folderMark(item.account, destKey))) marks.set(folderMark(item.account, destKey), [item.account, destKey]);
  });
  marks.forEach(([accountId, key], mark) => {
    // The Inbox has its own check. Any other folder loads again, from what
    // this computer holds and then from the server.
    if (key === "inbox" || isSearchBox(key) || isCategoryBox(key) || isTaskBox(key)) return;
    loadedLiveFolders.delete(mark);
    ensureFolderMessages(accountId, key);
  });
  pollMail();
}

function mailItemGone(text) {
  return /ErrorItemNotFound|\(404\b|no longer on the server/.test(String(text || ""));
}

// Throttled or busy even after the backend's own retries: worth a toast,
// not the sign-in banner.
function mailServerBusy(text) {
  return /\((429|503)\b|ApplicationThrottled|MailboxConcurrency|is busy and asked Mailroom|is having trouble right now/.test(String(text || ""));
}

function dropGoneMessage(message) {
  const i = messages.indexOf(message);
  if (i >= 0) messages.splice(i, 1);
  if (selected === message.id) selected = null;
  // Out of the cache too, or the stale copy is back, unread, on the next
  // start (2026-10-27: an accepted invite Exchange had moved away).
  const acct = accounts[message.account];
  const email = String((acct && acct.email) || "");
  if (email && inDesktop()) {
    try {
      const pending = tauriInvoke("forget_mail", { email, messageIds: [message.id], message_ids: [message.id] });
      if (pending && pending.catch) pending.catch(() => {});
    } catch (e) {}
  }
}

function setUnread(targets, unread, announce) {
  // The main window marked it read as it opened this window, and owns the
  // mailbox; a change made here would not show there.
  if (readWindow) { render(); return; }
  const changed = (targets || []).filter(message => !!message.unread !== unread);
  if (!changed.length) return;
  const prior = rememberMessages(changed);
  invalidateConversations();
  if (!unread && mailFilter === "unread") changed.forEach(message => keptReadIds().add(message.id));
  changed.forEach(message => { message.unread = unread; });
  noteUnread();
  if (announce) toast(unread ? "Marked as unread" : "Marked as read", { error: false });
  render();
  pushMailAction(changed, unread ? "unread" : "read", () => {
    invalidateConversations();
    prior.forEach(item => {
      const msg = messageById(item.id);
      if (msg) msg.unread = item.unread;
      noteUnread();
    });
  }, prior);
}

function markUnread(id) {
  const msg = messageById(id);
  if (msg) setUnread([msg], true, true);
}

// A folded conversation shows its replies from Sent Items too, and is bold
// while any of them is unread, so marking it read covers those as well.
// Exchange can leave a Sent copy unread, e.g. a reply sent from a phone
// (2026-11-18: the row stayed bold after Mark as read).
function withThreadSent(list) {
  const out = list.slice();
  const seen = new Set(out.map(m => m.id));
  const byId = new Map();
  conversations().forEach(c => byId.set(c.id, c));
  new Set(list.map(m => m.thread)).forEach(thread => {
    threadElsewhere(byId.get(thread)).forEach(m => { if (!seen.has(m.id)) { seen.add(m.id); out.push(m); } });
  });
  return out;
}

function markRead(id, whole) {
  const msg = messageById(id);
  if (!msg) return;
  const targets = whole
    ? withThreadSent(messages.filter(m => m.thread === msg.thread && messageBox(m) === messageBox(msg) && m.account === msg.account))
    : [msg];
  setUnread(targets, false, true);
}

// The unread count for the Omarchy bar widget. A selection change cannot
// move it, so the messages are counted only after unread mail or the
// profile changes.
let reportedUnread = -1;
let unreadReportTimer = 0;
let unreadDirty = true;
let reportedProfile = "";
function noteUnread() { unreadDirty = true; }
function reportUnread(force) {
  if (!omarchyLook || sideWindow) return;
  if (!force && !unreadDirty && reportedProfile === activeProfile) return;
  unreadDirty = false;
  reportedProfile = activeProfile;
  clearTimeout(unreadReportTimer);
  unreadReportTimer = setTimeout(() => {
    const count = messages.filter(m => m.live && m.unread && messageBox(m) === "inbox" && accountInProfile(m.account)).length;
    if (!force && count === reportedUnread) return;
    reportedUnread = count;
    const call = tauriInvoke("report_unread", { count });
    if (call && call.catch) call.catch(() => {});
  }, 400);
}

// A mailto: link, a mailroom: link, --compose or --check-mail that Mailroom
// was started with.
function openLaunchRequest(request) {
  if (!request || typeof request !== "object" || sideWindow) return;
  if (request.kind === "check") {
    checkMailNow();
    return;
  }
  if (request.kind === "open") {
    openFromLink(request.account, request.id);
    return;
  }
  if (request.kind === "badlink") {
    toast(LINK_BAD, { error: true });
    return;
  }
  if (request.kind === "ics") {
    showCalendarFile(request);
    return;
  }
  if (request.kind === "badics") {
    toast((request.file ? request.file + ": " : "") + "Mailroom found no events in that calendar file.", { error: true });
    return;
  }
  if (request.kind === "eml") {
    openMailFile(request);
    return;
  }
  if (request.kind === "bademl") {
    toast((request.file ? request.file + ": " : "") + "Mailroom could not read that saved message.", { error: true });
    return;
  }
  if (request.kind !== "compose") return;
  const list = (value) => (Array.isArray(value) ? value : []).filter(item => typeof item === "string").slice(0, 50).join("; ");
  const text = typeof request.body === "string" ? request.body.slice(0, 100000) : "";
  const bodyHtml = text ? text.split("\n").map(line => "<p>" + (esc(line) || "<br>") + "</p>").join("") : "<p><br></p>";
  openCompose({ fields: { to: list(request.to), cc: list(request.cc), bcc: list(request.bcc), subject: String(request.subject || "").slice(0, 1000), bodyHtml } });
}

// ---- Opening a saved message (.eml) ----
// Rust has read the file (eml.rs) and keeps its attachments. It opens in a
// message window, as a double-clicked message does; it is in no folder and
// on no server, so only Reply, Forward, the files and Print apply. A reply
// goes from the account in view, or the first one.
function mailFileMessage(request) {
  const item = request && request.message;
  if (!item || typeof item !== "object" || !/^eml-[0-9a-f]{24}$/.test(String(item.id || ""))) return null;
  const from = item.from && typeof item.from === "object" ? item.from : {};
  const files = (Array.isArray(item.files) ? item.files : []).filter(f => f && typeof f.id === "string" && f.id.startsWith(item.id + ":"));
  const owner = accounts[account] ? account : Object.keys(accounts)[0] || "";
  return Object.assign(liveMessage(owner, {
    id: item.id,
    subject: String(item.subject || "").slice(0, 1000),
    fromName: String(from.name || ""),
    fromEmail: String(from.email || ""),
    received: String(item.received || ""),
    preview: String(item.preview || ""),
    bodyHtml: String(item.bodyHtml || "") || "<p></p>",
    files,
    to: item.to,
    cc: item.cc,
    replyTo: item.replyTo,
    importance: item.importance
  }, "inbox"), { live: false, mailFile: String(request.file || "").slice(0, 200), needsBody: false, unread: false });
}

async function openMailFile(request) {
  const msg = mailFileMessage(request);
  if (!msg) {
    toast("Mailroom could not read that saved message.", { error: true });
    return;
  }
  if (!(await storeReadPop(msg.id, [msg]))) {
    toast("That message is too large to open in a window.", { error: true });
    return;
  }
  await openReadPop(msg);
}

function openMailFileAttachment(file) {
  const pending = tauriInvoke("open_mail_file", { fileId: file.id, file_id: file.id });
  if (pending && pending.catch) pending.catch(err => toast(String(err && err.message || err || "That file could not be opened."), { error: true }));
}

// ---- Opening a .ics file: add its events to a calendar you pick ----
// Times in a file are UTC, floating (local), or a clock in a named zone:
// an IANA name, or, from Outlook, a Windows one, mapped here for the common
// ones. A zone that can't be read is taken as local and said so.
const WINDOWS_ZONES = {
  "eastern standard time": "America/New_York", "central standard time": "America/Chicago", "mountain standard time": "America/Denver",
  "us mountain standard time": "America/Phoenix", "pacific standard time": "America/Los_Angeles", "atlantic standard time": "America/Halifax",
  "newfoundland standard time": "America/St_Johns", "alaskan standard time": "America/Anchorage", "hawaiian standard time": "Pacific/Honolulu",
  "gmt standard time": "Europe/London", "greenwich standard time": "Atlantic/Reykjavik", "utc": "UTC", "coordinated universal time": "UTC",
  "w. europe standard time": "Europe/Berlin", "romance standard time": "Europe/Paris", "central europe standard time": "Europe/Budapest",
  "central european standard time": "Europe/Warsaw", "e. europe standard time": "Europe/Chisinau", "fle standard time": "Europe/Kiev",
  "gtb standard time": "Europe/Bucharest", "russian standard time": "Europe/Moscow", "arabian standard time": "Asia/Dubai",
  "arab standard time": "Asia/Riyadh", "israel standard time": "Asia/Jerusalem", "india standard time": "Asia/Kolkata",
  "china standard time": "Asia/Shanghai", "singapore standard time": "Asia/Singapore", "tokyo standard time": "Asia/Tokyo",
  "korea standard time": "Asia/Seoul", "aus eastern standard time": "Australia/Sydney", "e. australia standard time": "Australia/Brisbane",
  "w. australia standard time": "Australia/Perth", "new zealand standard time": "Pacific/Auckland", "south africa standard time": "Africa/Johannesburg",
  "sa pacific standard time": "America/Bogota", "e. south america standard time": "America/Sao_Paulo", "canada central standard time": "America/Regina"
};

function knownZone(name) {
  const raw = String(name || "").trim().replace(/^\/+/, "");
  if (!raw) return null;
  const zone = WINDOWS_ZONES[raw.toLowerCase()] || raw;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return zone; } catch (e) { return null; }
}

function zoneOffsetMs(zone, utcMs) {
  const parts = {};
  new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(utcMs)).forEach(p => { parts[p.type] = Number(p.value); });
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second) - utcMs;
}

// A file's event as local wall-clock stamps, the form the event editor saves.
function fileEventLocal(ev) {
  if (ev.allDay) return { allDay: true, start: String(ev.start).slice(0, 10), end: String(ev.end).slice(0, 10), guessed: false };
  const wall = s => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(s)); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : NaN; };
  const asLocal = ms => { const d = new Date(ms); return localStamp(isoFromDay(dayFromDate(d)), d.getHours() * 60 + d.getMinutes()); };
  const convert = s => {
    const w = wall(s);
    if (Number.isNaN(w)) return null;
    if (ev.zone === "UTC") return asLocal(w);
    const zone = knownZone(ev.zone);
    if (!zone) return String(s).slice(0, 16) + ":00";
    let at = w - zoneOffsetMs(zone, w);
    const again = w - zoneOffsetMs(zone, at);
    if (again !== at) at = again;
    return asLocal(at);
  };
  const start = convert(ev.start);
  const end = convert(ev.end);
  return { allDay: false, start, end, guessed: !!ev.zone && ev.zone !== "UTC" && !knownZone(ev.zone) };
}

function fileEventWhen(local) {
  const day = iso => new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  if (local.allDay) {
    const last = isoFromDay(dayFromIso(local.end) - 1);
    return last === local.start ? day(local.start) + ", all day" : day(local.start) + " – " + day(last) + ", all day";
  }
  const clock = iso => iso.slice(11, 16);
  return local.start.slice(0, 10) === local.end.slice(0, 10)
    ? day(local.start) + ", " + clock(local.start) + "–" + clock(local.end)
    : day(local.start) + " " + clock(local.start) + " – " + day(local.end) + " " + clock(local.end);
}

function showCalendarFile(request) {
  const events = (Array.isArray(request.events) ? request.events : []).slice(0, 50).map(ev => Object.assign({}, ev, { local: fileEventLocal(ev) }))
    .filter(ev => ev.local.start && ev.local.end);
  if (!events.length) return toast("Mailroom found no events it could read in that calendar file.", { error: true });
  const calendars = [];
  Object.keys(accounts).forEach(id => (accounts[id].calendars || []).forEach(cal => {
    if (cal.canEdit !== false && serverCalendar(cal.id)) calendars.push({ id: cal.id, name: cal.name, account: id });
  }));
  if (!calendars.length) return toast("Sign in to an account with a calendar to add these events.", { error: false });
  const chosen = calendars.some(c => c.id === defaultCalendarId) ? defaultCalendarId : calendars[0].id;
  const groups = Object.keys(accounts).filter(id => calendars.some(c => c.account === id)).map(id => `<optgroup label="${esc(accounts[id].name)}">${calendars.filter(c => c.account === id).map(c => `<option value="${esc(c.id)}"${c.id === chosen ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</optgroup>`).join("");
  const many = events.length > 1;
  popRoot.innerHTML = `<div class="backdrop dim" id="backdrop"></div>
    <form class="dialog ics-dialog" role="dialog" aria-modal="true" aria-labelledby="ics-title">
      <h2 id="ics-title">Add to calendar</h2>
      <p class="field-hint">${esc(request.file || "Calendar file")}${many ? " · " + events.length + " events" : ""}</p>
      <div class="ics-list">${events.map((ev, i) => `<label class="ics-event">${many ? `<input type="checkbox" data-ics="${i}" checked>` : `<input type="hidden" data-ics="${i}">`}<span><b>${esc(ev.summary)}</b><small>${esc(fileEventWhen(ev.local))}${ev.location ? " · " + esc(ev.location) : ""}</small>${ev.repeats ? `<small class="ics-note">Repeats in the file; Mailroom adds the first one.</small>` : ""}${ev.local.guessed ? `<small class="ics-note">Its time zone (${esc(ev.zone)}) isn't one Mailroom knows, so the times are as written.</small>` : ""}</span></label>`).join("")}</div>
      <label class="field">Calendar<select id="ics-calendar" aria-label="Calendar">${groups}</select></label>
      <p class="form-error" id="ics-error" hidden></p>
      <div class="dialog-actions"><button class="ghost" type="button" id="ics-cancel">Cancel</button><button class="primary" type="submit" id="ics-add">${many ? "Add events" : "Add event"}</button></div>
    </form>`;
  const form = popRoot.querySelector(".ics-dialog");
  popRoot.querySelector("#backdrop").onclick = closePop;
  popRoot.querySelector("#ics-cancel").onclick = closePop;
  form.onkeydown = ev => { if (ev.key === "Escape") closePop(); };
  form.onsubmit = async ev => {
    ev.preventDefault();
    const calId = form.querySelector("#ics-calendar").value;
    const owner = accountForCalendar(calId);
    const acct = owner && accounts[owner[0]];
    const picked = [...form.querySelectorAll("[data-ics]")].filter(box => box.type === "hidden" || box.checked).map(box => events[Number(box.dataset.ics)]);
    const error = form.querySelector("#ics-error");
    if (!picked.length) { error.hidden = false; error.textContent = "Choose an event to add."; return; }
    if (!acct) return;
    // Closes now and adds the events in the background (2026-12-08): a file
    // of many events took a server call each before the dialog went away.
    // If none could be added, the dialog comes back with the reason.
    let added = 0;
    let problem = "";
    const cal = calendars.find(c => c.id === calId);
    const done = await saveInBackground({
      busy: picked.length === 1 ? "Adding the event…" : "Adding " + picked.length + " events…",
      failed: picked.length === 1 ? "The event wasn't added" : "The events weren't added",
      closed: () => {
        hiddenCal.delete(calId);
        const first = dayFromIso(picked[0].local.start.slice(0, 10));
        if (first != null) calFocus = dateFromDay(first);
        setView("calendar");
      }
    }, async () => {
      for (const item of picked) {
        try {
          await tauriInvoke("save_event", { email: acct.email, eventId: null, calendarId: calId, fields: {
            subject: String(item.summary || "").slice(0, 500), location: String(item.location || "").slice(0, 500), notes: String(item.notes || ""),
            start: item.local.start, end: item.local.end, timeZone: calendarZone(), allDay: item.local.allDay, showAs: "busy"
          } });
          added += 1;
        } catch (err) {
          problem = String(err && err.message || err || "That event could not be added.");
        }
      }
      if (!added) throw problem;
    }, (text) => { error.hidden = false; error.textContent = text; });
    if (!done) return;
    toast((added === 1 ? "Added to " : "Added " + added + " events to ") + (cal ? cal.name : "the calendar") + (problem ? ". " + problem : ""), { error: !!problem });
    refreshLiveCalendar();
  };
  const first = form.querySelector("#ics-add");
  if (first) first.focus();
}

let pendingLaunch = null;

function cachedLaunchMessage(request) {
  const email = typeof request.account === "string" ? request.account.trim() : "";
  const id = typeof request.id === "string" ? request.id : "";
  const match = email && accountByEmail(email);
  return !!(match && id && messages.some(m => m.account === match[0] && m.id === id && !m.pendingSend));
}

async function takeLaunchRequest() {
  if (!inDesktop() || sideWindow) return;
  let request = null;
  try { request = await tauriInvoke("take_launch_request"); } catch (e) { request = null; }
  if (!request) return;
  // A link to a message waits until that message is in the cache or the
  // first sync has brought it in. A new message does not (#294).
  if (request.kind === "open" && !cachedLaunchMessage(request)) {
    pendingLaunch = request;
    return;
  }
  openLaunchRequest(request);
}

function releasePendingLaunch() {
  if (!pendingLaunch) return;
  const request = pendingLaunch;
  pendingLaunch = null;
  openLaunchRequest(request);
}

// ---- mailroom://message/<account>/<id> (launch.rs; SPEC.md). A link only
// opens: it never marks read, moves, flags, deletes or sends anything.
const LINK_BAD = "That Mailroom link isn't one Mailroom can open.";
const LINK_NO_ACCOUNT = "That link is for an account that isn't in Mailroom.";
const LINK_NOT_FOUND = "That message couldn't be found. It may have been deleted or moved.";
const LINK_ID = /^[A-Za-z0-9\-_=+\/]{1,512}$/;
let linkSerial = 0;

async function openFromLink(address, id) {
  if (sideWindow) return;
  const serial = ++linkSerial;
  const email = typeof address === "string" ? address.trim() : "";
  const messageId = typeof id === "string" ? id : "";
  if (!email || !LINK_ID.test(messageId)) return toast(LINK_BAD, { error: true });
  const match = accountByEmail(email);
  if (!match) return toast(LINK_NO_ACCOUNT, { error: true });
  const [accountId, acct] = match;
  let msg = messageWhere(messageId, accountId, m => !m.pendingSend);
  let notice = LINK_NOT_FOUND;
  if (!msg && inDesktop() && acct.signedIn) {
    let hit = null;
    try {
      hit = await tauriInvoke("link_message", { email: acct.email, messageId, message_id: messageId });
    } catch (err) {
      notice = String(err && err.message || err || LINK_NOT_FOUND);
    }
    if (serial !== linkSerial) return;
    if (hit && typeof hit === "object" && typeof hit.id === "string" && LINK_ID.test(hit.id)) {
      msg = messageWhere(hit.id, accountId, m => !m.pendingSend) || placeLinkedMessage(accountId, hit);
    }
  }
  if (!msg) {
    showLinkedInbox(accountId);
    toast(notice, { error: true });
    return;
  }
  showLinkedMessage(msg);
}

// A message the list hasn't loaded, in the folder the server says. It stays
// listed until that folder's own copy replaces it.
function placeLinkedMessage(accountId, hit) {
  const parent = String(hit.parentFolderId || hit.parent_folder_id || "");
  const folder = ((accounts[accountId] && accounts[accountId].liveFolders) || []).find(item => item.id === parent);
  if (!folder || isSearchBox(folder.key)) return null;
  const message = liveMessage(accountId, hit, folder.key);
  message.linkOnly = true;
  messages.push(message);
  return message;
}

function showLinkedAccount(accountId, key) {
  if (accounts[accountId] && !accountInProfile(accountId)) {
    activeProfile = accountProfile(accountId);
    rememberActiveProfile();
  }
  view = "mail";
  account = accountId;
  box = key;
  folderPick = "folder";
  picked.clear();
}

function showLinkedInbox(accountId) {
  showLinkedAccount(accountId, "inbox");
  selected = null;
  render();
}

function showLinkedMessage(msg) {
  showLinkedAccount(msg.account, messageBox(msg));
  // A filter or the other Focused tab would hide it from the list.
  if (mailFilter) {
    mailFilter = "";
    keptRead = null;
    mailFilterEl.value = "";
  }
  if (box === "inbox") focusTab = focusOf(msg);
  selected = msg.id;
  expanded.clear();
  folded.clear();
  expanded.add(msg.id);
  revealReading = true;
  document.body.dataset.open = "1";
  render();
  requestAnimationFrame(() => {
    const key = CSS.escape(msg.id);
    const row = rows.querySelector(`.row[data-id="${key}"]`);
    if (row) row.scrollIntoView({ block: "nearest" });
    // Its neighbours are drawn now, not a frame later.
    drawMoreList();
    const card = reading.querySelector(`[data-pick="${key}"]`);
    if (card) card.scrollIntoView({ block: "start" });
  });
}

function liveFolderId(acct, folder) {
  const found = ((accounts[acct] && accounts[acct].liveFolders) || []).find(item => item.key === folder);
  return found ? found.id : "";
}

// Mark all as read and Empty work through a whole folder on the server,
// which takes a while on a big one (#13). One job per folder at a time.
const folderJobs = new Set();

// Runs one of them with a notice that stays up, counts, and can Stop.
// Returns what the command said, or null when it refused (already told).
async function runFolderJob(cmd, acct, folder, doing) {
  const mark = folderMark(acct, folder);
  if (folderJobs.has(mark)) return null;
  folderJobs.add(mark);
  const args = { email: accounts[acct].email, folderId: liveFolderId(acct, folder) };
  // Gmail does it in one step, which cannot be stopped.
  const stop = isGoogleAccount(acct) ? null : () => {
    const call = tauriInvoke("cancel_folder_job", args);
    if (call && typeof call.catch === "function") call.catch(() => {});
  };
  const notice = toastJob(doing, stop);
  const onProgress = tauriChannel((progress) => {
    if (!progress || typeof progress.done !== "number") return;
    notice.say(progress.total ? doing + " · " + countText(progress.done) + " of " + countText(progress.total) : doing + " · " + countText(progress.done));
  });
  try {
    return await tauriInvoke(cmd, Object.assign({ onProgress }, args));
  } catch (err) {
    toast(String(err && err.message || err), { error: true });
    return null;
  } finally {
    notice.end();
    folderJobs.delete(mark);
  }
}

// The folder as the server has it now, after a job that did only part.
function rereadFolder(acct, folder) {
  if (folder === "inbox") return pollMail();
  if (isSearchBox(folder) || isCategoryBox(folder) || isTaskBox(folder)) return;
  loadedLiveFolders.delete(folderMark(acct, folder));
  ensureFolderMessages(acct, folder);
}

// What a job that did not finish says: how far it got and what is left.
function folderJobShort(did, left, label, result) {
  const text = did + "." + (left ? " " + countText(left) + (left === 1 ? " is" : " are") + " still " + label + "." : "");
  if (result.stopped && !result.error) return toast("Stopped. " + text, { error: false });
  toast(text + (result.error ? " " + result.error : ""), { error: true });
}

async function markFolderRead(acct, folder) {
  const local = () => messages.filter(m => m.account === acct && messageBox(m) === folder && m.unread);
  const label = boxLabel(folder, acct);
  if (inDesktop() && accounts[acct] && accounts[acct].signedIn && liveFolderId(acct, folder)) {
    const result = await runFolderJob("mark_folder_read", acct, folder, "Marking all as read · " + label);
    if (!result) return;
    const left = Number(result.left) || 0;
    if (left || result.error) {
      // Only what the server marked is read: the folder says which.
      rereadFolder(acct, folder);
      return folderJobShort("Marked " + countText(result.marked) + " as read", left, "unread in " + label, result);
    }
    const live = (accounts[acct].liveFolders || []).find(item => item.key === folder);
    if (live) live.unread = 0;
  }
  local().forEach(m => { m.unread = false; });
  noteUnread();
  render();
  toast("Marked all as read · " + label, { error: false });
}

async function emptyFolder(acct, folder) {
  const label = boxLabel(folder, acct);
  const sure = await chooseDialog("Empty " + label + "?", "Everything in " + label + " is deleted for good.", [{ value: "yes", label: "Empty", danger: true }]);
  if (sure !== "yes") return;
  if (inDesktop() && accounts[acct] && accounts[acct].signedIn && liveFolderId(acct, folder)) {
    const result = await runFolderJob("empty_folder", acct, folder, "Emptying " + label);
    if (!result) return;
    const left = Number(result.left) || 0;
    const live = (accounts[acct].liveFolders || []).find(item => item.key === folder);
    if (left || result.error) {
      // Only what the server deleted goes from the list: the folder is
      // read again, and the rest stays.
      if (live && left) { live.total = left; live.unread = Math.min(live.unread || 0, left); }
      rereadFolder(acct, folder);
      renderFolders();
      return folderJobShort("Deleted " + countText(result.deleted), left, "in " + label, result);
    }
    if (live) { live.unread = 0; live.total = 0; }
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].account === acct && messageBox(messages[i]) === folder) messages.splice(i, 1);
  }
  selected = null;
  render();
  toast(label + " is empty", { error: false });
}

// ---- Create, rename and delete folders (#59) ----
// Only folders people made can be renamed or deleted: never Outlook's own
// (Inbox, Sent, Junk…) or Gmail's own labels.
function liveFolderOf(acct, key) {
  return ((accounts[acct] && accounts[acct].liveFolders) || []).find(f => f.key === key) || null;
}

function ownFolder(acct, key) {
  if (!accounts[acct] || (isCategoryBox(key) || isTaskBox(key)) || isSearchBox(key) || boxNames[key]) return false;
  if (!liveFolderOf(acct, key) || folderKind(key, acct) !== "folder") return false;
  return isGoogleAccount(acct) ? String(key).startsWith("Label_") : true;
}

// Outlook takes subfolders almost anywhere (Inbox too); Gmail only under
// labels people made.
function holdsFolders(acct, key) {
  if (!accounts[acct] || !liveFolderOf(acct, key) || key === "outbox" || key === "drafts") return false;
  return isGoogleAccount(acct) ? ownFolder(acct, key) : true;
}

// The folder and everything inside it, in list order.
function folderBranch(acct, key) {
  const list = (accounts[acct] && accounts[acct].liveFolders) || [];
  const start = list.findIndex(f => f.key === key);
  if (start < 0) return [];
  const out = [list[start]];
  for (let i = start + 1; i < list.length && list[i].depth > list[start].depth; i++) out.push(list[i]);
  return out;
}

async function newFolder(acct, parentKey) {
  const owner = accounts[acct];
  if (!owner || !owner.email) return;
  const parent = parentKey ? liveFolderOf(acct, parentKey) : null;
  const name = await nameDialog(parent ? "New folder in " + parent.name : "New folder", isGoogleAccount(acct) ? "Gmail keeps folders as labels." : "", "", "Create");
  if (!name) return;
  let id = "";
  try {
    id = await tauriInvoke("create_folder", { email: owner.email, name, parentId: parent ? parent.id : null, parent_id: parent ? parent.id : null });
  } catch (err) {
    return toast(String(err && err.message || err || "The folder could not be made."), { error: true });
  }
  if (!id) return;
  const list = owner.liveFolders || (owner.liveFolders = []);
  const made = { id, parentId: parent ? parent.id : "", name, key: id, unread: 0, total: 0, depth: parent ? parent.depth + 1 : 0 };
  if (parent) {
    const branch = folderBranch(acct, parent.key);
    list.splice(list.indexOf(branch[branch.length - 1]) + 1, 0, made);
  } else list.push(made);
  render();
  toast("Made the folder " + name, { error: false });
}

async function renameFolder(acct, key) {
  const owner = accounts[acct];
  const folder = liveFolderOf(acct, key);
  if (!owner || !folder || !ownFolder(acct, key)) return;
  const name = await nameDialog("Rename folder", "", folder.name, "Rename");
  if (!name || name === folder.name) return;
  try {
    await tauriInvoke("rename_folder", { email: owner.email, folderId: folder.id, folder_id: folder.id, name });
  } catch (err) {
    return toast(String(err && err.message || err || "The folder could not be renamed."), { error: true });
  }
  folder.name = name;
  favorites.forEach(item => { if (item.account === acct && item.box === key) item.name = name; });
  rememberFavorites();
  render();
  toast("Renamed to " + name, { error: false });
}

async function deleteFolder(acct, key) {
  const owner = accounts[acct];
  const folder = liveFolderOf(acct, key);
  if (!owner || !folder || !ownFolder(acct, key)) return;
  const branch = folderBranch(acct, key);
  const inside = branch.length > 1 ? " and the " + (branch.length - 1) + (branch.length === 2 ? " folder" : " folders") + " inside it" : "";
  const note = isGoogleAccount(acct)
    ? "The label" + inside + " goes. The mail itself stays in All Mail."
    : "It goes to Deleted Items with its mail" + inside + ", as in Outlook.";
  const sure = await chooseDialog("Delete the folder " + folder.name + "?", note, [{ value: "yes", label: "Delete", danger: true }]);
  if (sure !== "yes") return;
  try {
    await tauriInvoke("delete_folder", { email: owner.email, folderId: folder.id, folder_id: folder.id });
  } catch (err) {
    return toast(String(err && err.message || err || "The folder could not be deleted."), { error: true });
  }
  const gone = new Set(branch.map(f => f.key));
  owner.liveFolders = owner.liveFolders.filter(f => !gone.has(f.key));
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].account === acct && gone.has(messageBox(messages[i]))) messages.splice(i, 1);
  }
  favorites = favorites.filter(item => item.account !== acct || !gone.has(item.box));
  rememberFavorites();
  if (account === acct && gone.has(box)) openFolder(acct, "inbox", folderIdFor(acct, "inbox"), "folder");
  else render();
  toast("Deleted the folder " + folder.name, { error: false });
}

function showFolderMenu(x, y, acct, folder) {
  const on = isFavorite(acct, folder);
  const menu = document.getElementById("row-menu");
  if (isCategoryBox(folder) || isSearchBox(folder)) {
    const remove = isSearchBox(folder) ? `<button type="button" role="menuitem" data-act="delete-search">Delete search folder</button>` : "";
    menu.innerHTML = `<button type="button" role="menuitem" data-act="${on ? "unfav" : "fav"}">${on ? "Remove from favorites" : "Add to favorites"}</button>${remove}`;
    menu.dataset.id = acct;
    menu.dataset.kind = folder;
    menu.dataset.child = "";
    menu.dataset.menu = "folder";
    menu.setAttribute("aria-label", "Mailbox");
    placeMenu(menu, x, y);
    return;
  }
  const kind = acct === "all" ? folder : folderKind(folder, acct);
  const markable = acct !== "all" && folder !== "outbox" && folder !== "drafts";
  const emptiable = acct !== "all" && (kind === "trash" || kind === "junk");
  const counting = folder === "outbox" ? "" : folderCountMode(acct, folder) === "unread"
    ? `<button type="button" role="menuitem" data-act="count-total">Show total number of items</button>`
    : `<button type="button" role="menuitem" data-act="count-unread">Show unread messages count</button>`;
  const own = acct !== "all" && ownFolder(acct, folder);
  const folderItems = acct === "all" || !accounts[acct] ? "" : `
    <div class="menu-rule"></div>
    <button type="button" role="menuitem" data-act="new-folder">New folder</button>${holdsFolders(acct, folder) ? `
    <button type="button" role="menuitem" data-act="new-subfolder">New subfolder</button>` : ""}${childFolderKeys(acct, folder).length > 1 ? `
    <button type="button" role="menuitem" data-act="sort-subfolders">Sort subfolders A to Z</button>` : ""}${own ? `
    <button type="button" role="menuitem" data-act="rename-folder">Rename…</button>
    <button type="button" role="menuitem" data-act="delete-folder">Delete folder</button>` : ""}`;
  menu.innerHTML = `<button type="button" role="menuitem" data-act="${on ? "unfav" : "fav"}">${on ? "Remove from favorites" : "Add to favorites"}</button>${counting}${markable ? `
    <button type="button" role="menuitem" data-act="readall">Mark all as read</button>` : ""}${emptiable ? `
    <div class="menu-rule"></div>
    <button type="button" role="menuitem" data-act="empty">Empty ${esc(boxLabel(folder, acct))}</button>` : ""}${folderItems}`;
  menu.dataset.id = acct;
  menu.dataset.kind = folder;
  menu.dataset.child = "";
  menu.dataset.menu = "folder";
  menu.setAttribute("aria-label", "Mailbox");
  placeMenu(menu, x, y);
}

function showRowMenu(x, y, id, child) {
  const menu = document.getElementById("row-menu");
  const targets = actionTargets(id, child);
  const one = rowTargets(id, child);
  const junked = targets.some(m => serverMessage(m) && inJunk(m));
  const back = !junked && targets.some(canMoveToInbox);
  const reportable = !junked && targets.some(canReportJunk);
  const phishable = !junked && targets.some(canReportPhish);
  const google = targets.some(m => isGoogleAccount(m.account));
  const invite = rowInvite(one);
  const answered = invite && invite.liveInvite ? invite.liveInvite.response : "";
  const rsvpItem = key => `<button type="button" role="menuitemradio" data-act="rsvp-${key}" data-invite="${esc(invite.id)}" aria-checked="${answered === key ? "true" : "false"}">${label(key)}</button>`;
  menu.innerHTML = `
    <button type="button" role="menuitem" data-act="open-window">Open in new window</button>
    <div class="menu-rule"></div>${invite ? `
    ${["accepted", "tentative", "declined"].map(rsvpItem).join("")}
    <div class="menu-rule"></div>` : ""}
    <button type="button" role="menuitem" data-act="unread">Mark as unread</button>
    <button type="button" role="menuitem" data-act="read">Mark as read</button>
    <button type="button" role="menuitem" data-act="move">Move to…</button>
    ${google ? "" : `<button type="button" role="menuitem" data-act="categorize">Categorize…</button>`}
    <button type="button" role="menuitem" data-act="flag-menu">Flag…</button>
    <button type="button" role="menuitem" data-act="snooze">Snooze…</button>${(steps => steps.length ? `
    <div class="menu-rule"></div>${steps.map(step => `
    <button type="button" role="menuitem" data-act="quick-step" data-step="${esc(step.id)}" title="${esc(stepSummary(step))}">${esc(step.name)}</button>`).join("")}
    <div class="menu-rule"></div>` : "")(targets.some(m => m.draft || m.pendingSend) ? [] : stepsFor(targets))}${sweepSource(one) ? `
    <button type="button" role="menuitem" data-act="sweep">Sweep…</button>` : ""}
    ${google ? "" : `<button type="button" role="menuitem" data-act="rule">Create rule…</button>`}${(() => { const m = messageById(id); const email = m && String(m.email || "").toLowerCase(); return email && !ownAddresses().has(email) && !m.draft ? `
    <button type="button" role="menuitem" data-act="alert-sender">Always alert me for mail from ${esc(m.from || email)}</button>` : ""; })()}${focusedInbox && !google && targets.some(m => serverMessage(m) && messageBox(m) === "inbox") ? (() => {
      const to = targets.every(m => focusOf(m) === "other") ? "focused" : "other";
      const label = to === "other" ? "Other" : "Focused";
      return `
    <div class="menu-rule"></div>
    <button type="button" role="menuitem" data-act="focus-${to}">Move to ${label}</button>
    <button type="button" role="menuitem" data-act="focus-always-${to}">Always move to ${label}</button>`;
    })() : ""}${back || reportable || junked ? `
    <div class="menu-rule"></div>` : ""}${back ? `
    <button type="button" role="menuitem" data-act="to-inbox">Move to Inbox</button>` : ""}${junked ? `
    <button type="button" role="menuitem" data-act="not-junk">Not junk</button>` : ""}${reportable ? `
    <button type="button" role="menuitem" data-act="report-junk">Report junk</button>` : ""}${phishable ? `
    <button type="button" role="menuitem" data-act="report-phish">Report phishing</button>` : ""}
    <div class="menu-rule"></div>
    <button type="button" role="menuitem" data-act="copy-markdown">Copy as Markdown</button>`;
  menu.dataset.id = id;
  menu.dataset.child = child ? "1" : "";
  menu.dataset.menu = "mail";
  menu.dataset.x = String(x);
  menu.dataset.y = String(y);
  menu.dataset.kind = "";
  menu.setAttribute("aria-label", "Message");
  placeMenu(menu, x, y);
}

function showEventMenu(x, y, id, kind) {
  const ev = findCalendarEvent(id, kind);
  if (!ev) return;
  // A live meeting shows the server's answer, which may be none yet.
  const current = ev.live ? (ev.response || "") : (ev.response || (ev.tentative ? "tentative" : "accepted"));
  const item = (act, text) => `<button type="button" role="menuitemradio" data-act="${act}" aria-checked="${act === current ? "true" : "false"}">${text}</button>`;
  const answerable = !(ev.live && ev.isOrganizer);
  const menu = document.getElementById("row-menu");
  menu.innerHTML = `${answerable ? `
    ${item("accepted", "Accept")}
    ${item("declined", "Decline")}
    ${item("tentative", "Maybe")}
    ${ev.live && !ev.isOrganizer && !youOrganize(ev) && ev.start != null && !isGoogleAccount(ev.account) ? `<button type="button" role="menuitem" data-act="propose">Propose new time…</button>` : ""}
    <div class="menu-rule"></div>` : ""}
    <button type="button" role="menuitem" data-act="reply">Reply</button>
    <button type="button" role="menuitem" data-act="reply-all">Reply all</button>
    <button type="button" role="menuitem" data-act="forward">Forward</button>
    <div class="menu-rule"></div>
    <button type="button" role="menuitem" data-act="duplicate">Duplicate</button>
    <button type="button" role="menuitem" data-act="copy">Copy</button>
    <button type="button" role="menuitem" data-act="cut">Cut</button>
    <button type="button" role="menuitem" data-act="delete">Delete</button>`;
  menu.dataset.id = id;
  menu.dataset.kind = kind || "timed";
  menu.dataset.child = "";
  menu.dataset.menu = "event";
  menu.setAttribute("aria-label", ev.title);
  placeMenu(menu, x, y);
}

function hideRowMenu() {
  const menu = document.getElementById("row-menu");
  if (menu) menu.hidden = true;
  disarmMenu();
  if (categoryPending) flushCategoryPicks();
}
