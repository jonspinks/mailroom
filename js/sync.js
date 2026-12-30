// Sync: mail, calendars and contacts from the server into the lists on
// screen, checking for new mail, and what happens when there is no
// connection, moved from app.js (#212). It loads before app.js, which starts
// it.

function liveInitials(name, email) {
  const parts = String(name || email || "?").replace(/@.*/, "").split(/[\s.]+/).filter(Boolean);
  return ((parts[0] || "?").slice(0, 1) + (parts[1] || "").slice(0, 1)).toUpperCase();
}

function liveDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

function liveWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

const loadedLiveFolders = new Set();
let folderSyncToken = 0;
let olderLoad = null;
let searchPreload = null;
let searchPrimed = false;

function folderMark(accountId, key) {
  return accountId + "\n" + key;
}

function startFolderRun(mark) {
  const n = (folderRun.get(mark) || 0) + 1;
  folderRun.set(mark, n);
  return n;
}

function folderRunLive(mark, n) {
  return folderRun.get(mark) === n;
}

function stopFolderBusy(mark, n) {
  if (!folderRunLive(mark, n)) return;
  folderBusy.delete(mark);
}

function rememberFolderBusy(accountId, key) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || !inDesktop()) return;
  const mark = folderMark(accountId, key);
  if (loadedLiveFolders.has(mark)) return;
  folderBusy.add(mark);
}

function folderBusyForView() {
  if (view !== "mail") return false;
  if (account === "all") return profileAccountIds().some(id => folderBusy.has(folderMark(id, box)));
  return folderBusy.has(folderMark(account, box));
}

function viewingMailFolder(accountId, key) {
  if (view !== "mail" || box !== key) return false;
  return (account === "all" && accountInProfile(accountId)) || account === accountId;
}

function settleOpenFolder() {
  const visible = conversations();
  if (!visible.some(c => c.messages.some(m => m.id === selected))) {
    selected = (visible[0] && visible[0].latest.id) || null;
    expanded.clear();
    folded.clear();
    const picked = messageById(selected);
    if (picked && picked.draft) focusReply = true;
  }
}

// A few opened letters stay on the message. An older one is dropped and
// read again from the cache the next time it is opened (#293).
const BODY_KEPT = 24;
const bodyOrder = [];

function bodyOnScreen(m) {
  if (!m || m.draft || m.pendingSend) return true;
  if (bodyQuoted(m)) return true;
  const open = selected && messageById(selected);
  return !!(open && open.account === m.account && (open.id === m.id || (open.thread && open.thread === m.thread)));
}

// A reply or forward quotes the letter it answers when it is sent, and its
// draft is a thread of its own. So a letter that a draft, the open reply or
// an Outbox row answers keeps its text however many others are opened: a
// reply left in Drafts went out quoting only the preview (3.10.11).
function bodyQuoted(m) {
  if (replyDraft && replyDraft.msgId === m.id) return true;
  return messages.some(other => (other.draft || other.pendingSend) && other.account === m.account && (other.replyTo === m.id || other.replyServerId === m.id));
}

function rememberOpenedBody(m) {
  if (!m || !m.live || m.draft || m.pendingSend || m.needsBody || !m.bodyHtml || m.id == null || m.id === "") return;
  const key = m.account + "\n" + m.id;
  const at = bodyOrder.indexOf(key);
  if (at >= 0) bodyOrder.splice(at, 1);
  bodyOrder.push(key);
  while (bodyOrder.length > BODY_KEPT) {
    let dropped = false;
    for (let i = 0; i < bodyOrder.length; i++) {
      const old = bodyOrder[i];
      const cut = old.indexOf("\n");
      const message = messageById(old.slice(cut + 1), old.slice(0, cut));
      if (message && bodyOnScreen(message)) continue;
      bodyOrder.splice(i, 1);
      if (message && message.bodyHtml && !message.needsBody) {
        message.bodyHtml = "";
        message.needsBody = true;
      }
      dropped = true;
      break;
    }
    if (!dropped) break;
  }
}

// A sync's copy of a message carries no file list (a delta row has none), so
// the files already fetched for it stay, as its body does (2026-11-27: an
// opened message was marked read, the next sync replaced it, and its six
// files became one "Attachment" that was never asked for again).
function keepOpenedParts(prev, next) {
  if (!prev || !next) return next;
  if (next.needsBody && prev.bodyHtml && !prev.needsBody) {
    next.bodyHtml = prev.bodyHtml;
    next.needsBody = false;
    rememberOpenedBody(next);
  }
  if (!messageFiles(next).length && messageFiles(prev).length && next.hasAttachment !== false) {
    next.files = prev.files;
    next.attachments = prev.attachments;
    next.hasAttachment = true;
  }
  return next;
}

function mergeFolderMessages(accountId, boxKey, items, removed) {
  const drop = new Set((removed || []).filter(Boolean));
  const incoming = (items || []).filter(item => item && item.id);
  if (!drop.size && !incoming.length) return false;
  let changed = false;
  if (drop.size) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (message.account === accountId && messageBox(message) === boxKey && drop.has(message.id)) {
        messages.splice(i, 1);
        changed = true;
      }
    }
  }
  const state = pageState(accountId, boxKey);
  const cursor = state && state.before ? state.before : "";
  const cursorId = state && state.beforeId ? state.beforeId : "";
  const fully = !state || state.more === false;
  const indexById = new Map();
  messages.forEach((message, index) => {
    if (message.account === accountId && messageBox(message) === boxKey) indexById.set(message.id, index);
  });
  incoming.forEach(item => {
    const at = indexById.get(item.id);
    if (at != null) {
      const prev = messages[at];
      if (prev && prev.pendingSend) return;
      const next = keepOpenedParts(prev, liveMessage(accountId, item, boxKey));
      forgetMessage(prev);
      messages[at] = next;
      rememberMessage(next);
      // Read or marked unread somewhere else: the bar's count moves too.
      if (!!prev.unread !== !!next.unread) noteUnread();
      changed = true;
      return;
    }
    const received = String(item.received || "");
    const inWindow = fully || !cursor || received > cursor || (received === cursor && String(item.id) >= cursorId);
    if (!inWindow) return;
    messages.push(liveMessage(accountId, item, boxKey));
    indexById.set(item.id, messages.length - 1);
    changed = true;
  });
  if (changed) invalidateConversations();
  return changed;
}

function appendFolderMessages(accountId, boxKey, items, more) {
  const mark = folderMark(accountId, boxKey);
  const state = folderPage.get(mark) || { before: "", beforeId: "", more: true, loading: false };
  const have = new Set();
  messages.forEach(message => {
    if (message.account === accountId && messageBox(message) === boxKey) have.add(message.id);
  });
  (items || []).forEach(item => {
    if (!item || !item.id || have.has(item.id)) return;
    messages.push(liveMessage(accountId, item, boxKey));
    have.add(item.id);
  });
  if (!items || !items.length) {
    folderPage.set(mark, { before: state.before, beforeId: state.beforeId, more: false, loading: false });
    return;
  }
  const cursor = oldestCursor(items);
  let nextMore = !!more && !!cursor.before;
  if (state.before && !cursorIsOlder(cursor.before, cursor.beforeId, state.before, state.beforeId)) nextMore = false;
  folderPage.set(mark, {
    before: cursor.before || state.before,
    beforeId: cursor.before ? cursor.beforeId : state.beforeId,
    more: nextMore,
    loading: false
  });
}

function applySavedSearch(accountId, key, raw) {
  const page = asMailPayload(raw);
  const ids = new Set();
  const have = new Set(messages.filter(m => m.account === accountId).map(m => m.id));
  (page.messages || []).forEach(item => {
    if (!item || !item.id) return;
    ids.add(item.id);
    if (have.has(item.id)) return;
    messages.push(liveMessage(accountId, item, key));
    have.add(item.id);
  });
  savedSearchHits.set(accountId + "\n" + key, ids);
}

function applyFolderPayload(accountId, boxKey, raw) {
  const page = asMailPayload(raw);
  if (page.merged) return mergeFolderMessages(accountId, boxKey, page.messages, page.removed);
  replaceFolderMessages(accountId, boxKey, page.messages);
  rememberFolderPage(accountId, boxKey, page.messages, page.more);
  return true;
}

function absorbFolderMessages(accountId, boxKey, items) {
  const have = new Set();
  messages.forEach(message => {
    if (message.account === accountId && messageBox(message) === boxKey) have.add(message.id);
  });
  (items || []).forEach(item => {
    if (!item || !item.id || have.has(item.id)) return;
    messages.push(liveMessage(accountId, item, boxKey));
    have.add(item.id);
  });
}

function listIsShort() {
  const list = document.querySelector(".list");
  if (!inDesktop() || !list || view !== "mail" || searchActive()) return false;
  return list.scrollHeight <= list.clientHeight + 80;
}

// A short list is already at the bottom. Read a few more pages, then leave
// Older mail for the rest, so Focused Inbox does not pull thousands of headers.
async function fillShortList() {
  for (let round = 0; round < 4; round++) {
    if (!listIsShort()) return;
    const ids = account === "all" ? profileAccountIds() : (accountInProfile(account) ? [account] : []);
    const pending = ids.some(id => {
      const state = pageState(id, box);
      return !!(state && state.more && state.before && !state.loading);
    });
    if (!pending) return;
    await loadOlderPages();
  }
}

function maybeFillShortList() {
  if (fillingShort) return;
  requestAnimationFrame(() => {
    if (fillingShort || !listIsShort()) return;
    fillingShort = true;
    fillShortList().catch(err => console.error(err)).finally(() => { fillingShort = false; });
  });
}

function loadOlderPages() {
  if (olderLoad) return olderLoad;
  if (!inDesktop() || view !== "mail" || searchActive()) return Promise.resolve();
  const ids = account === "all" ? profileAccountIds() : (accountInProfile(account) ? [account] : []);
  const jobs = [];
  ids.forEach(id => {
    const state = pageState(id, box);
    if (!state || !state.more || state.loading || !state.before) return;
    const acct = accounts[id];
    if (!acct || !acct.email) return;
    state.loading = true;
    jobs.push({ id, email: acct.email, before: state.before, beforeId: state.beforeId || "" });
  });
  if (!jobs.length) return Promise.resolve();
  olderLoad = (async () => {
    await Promise.all(jobs.map(async job => {
      const mark = folderMark(job.id, box);
      try {
        const raw = await tauriInvoke("cached_folder", {
          email: job.email,
          boxKey: box,
          includeBody: false,
          limit: MAIL_PAGE_SIZE,
          before: job.before,
          beforeId: job.beforeId
        });
        const page = asMailPayload(raw);
        appendFolderMessages(job.id, box, page.messages, page.more);
      } catch (err) {
        const state = folderPage.get(mark);
        if (state) state.loading = false;
      }
    }));
    if (view === "mail") render();
  })().catch(err => console.error(err)).finally(() => { olderLoad = null; });
  return olderLoad;
}

function bindMailPaging() {
  const list = document.querySelector(".list");
  if (!list || list.dataset.mailPage) return;
  list.dataset.mailPage = "1";
  list.addEventListener("scroll", () => {
    if (view === "mail") drawMoreList();
    if (list.scrollTop + list.clientHeight < list.scrollHeight - 80) return;
    if (searchActive()) loadOlderSearch();
    else loadOlderPages();
  });
}

async function paintCachedFolder(accountId, key, live) {
  const mark = folderMark(accountId, key);
  if (loadedLiveFolders.has(mark)) return;
  const acct = accounts[accountId];
  if (!acct || !acct.email || !inDesktop()) return;
  let raw = null;
  try {
    raw = await tauriInvoke("cached_folder", { email: acct.email, boxKey: key, includeBody: false, limit: MAIL_PAGE_SIZE });
  } catch (err) {
    return;
  }
  if (!live() || loadedLiveFolders.has(mark)) return;
  const page = asMailPayload(raw);
  if (!page.messages.length) return;
  replaceFolderMessages(accountId, key, page.messages);
  rememberFolderPage(accountId, key, page.messages, page.more);
  if (viewingMailFolder(accountId, key)) {
    settleOpenFolder();
    render();
  }
}

async function ensureMessageBody(message) {
  if (!inDesktop() || !message || !message.needsBody || !message.live || !message.id) return;
  if (bodyLoads.has(message.id)) return;
  const acct = accounts[message.account];
  const email = acct && acct.email;
  if (!email) return;
  const id = message.id;
  const accountId = message.account;
  bodyLoads.add(id);
  let html = "";
  try {
    html = await openPart(message, "body");
  } catch (err) {
    bodyLoads.delete(id);
    return;
  }
  bodyLoads.delete(id);
  const current = messageById(id, accountId);
  if (!current || !current.needsBody) return;
  current.bodyHtml = html || "<p></p>";
  current.needsBody = false;
  rememberOpenedBody(current);
  if (readingShowsMessage(current)) paintReadingSoon();
}

function recipientRows(value) {
  if (!Array.isArray(value)) return [];
  return value.map(item => ({
    name: String((item && item.name) || "").trim(),
    email: String((item && item.email) || "").trim()
  })).filter(item => item.email);
}

function liveMessage(accountId, item, boxKey) {
  const from = item.fromName || item.fromEmail || "Unknown";
  const files = messageFiles({ files: item.files });
  const toPeople = recipientRows(item.to);
  const ccPeople = recipientRows(item.cc);
  const bccPeople = recipientRows(item.bcc);
  return {
    id: item.id,
    thread: item.thread || item.id,
    seq: Date.parse(item.received) || 0,
    account: accountId,
    box: boxKey,
    from,
    email: item.fromEmail || "",
    initials: liveInitials(from, item.fromEmail),
    color: "#0f6cbd",
    subject: item.subject || "(No subject)",
    preview: item.preview || "",
    time: liveWhen(item.received),
    received: item.received || "",
    unread: !!item.unread,
    flagged: !!item.flagged,
    hasAttachment: !!item.hasAttachments || files.length > 0,
    date: liveDate(item.received),
    files,
    attachments: files.map(file => file.name),
    to: toPeople.map(person => person.email).join("; "),
    cc: ccPeople.map(person => person.email).join("; "),
    bcc: bccPeople.map(person => person.email).join("; "),
    replyAddr: recipientRows(item.replyTo).map(person => person.email).join("; "),
    toPeople,
    ccPeople,
    bccPeople,
    live: true,
    categories: Array.isArray(item.categories) ? item.categories : [],
    importance: item.importance === "high" || item.importance === "low" ? item.importance : "",
    invite: !!item.invite,
    focus: item.focus === "other" ? "other" : item.focus === "focused" ? "focused" : "",
    size: Math.max(0, Number(item.size) || 0),
    due: /^\d{4}-\d{2}-\d{2}$/.test(String(item.due || "")) ? item.due : localFlag(accountId, item).due,
    flagNote: isGoogleAccount(accountId) ? localFlag(accountId, item).note : undefined,
    draft: boxKey === "drafts",
    bodyHtml: item.bodyHtml || "",
    needsBody: !item.bodyHtml
  };
}

// A Gmail star's date and note, kept here (#173); only while it is starred.
function localFlag(accountId, item) {
  if (!item || !item.flagged || !isGoogleAccount(accountId)) return { due: "", note: "" };
  const entry = flagLocal()[accountId + "\n" + item.id];
  return { due: entry && /^\d{4}-\d{2}-\d{2}$/.test(entry.due) ? entry.due : "", note: entry ? String(entry.note || "").slice(0, 255) : "" };
}

// Drafts are painted from the cache at startup, which is how a sent reply
// kept showing. Ask the server once so a row it no longer has leaves both
// the cache and the list. Each machine was keeping its own leftovers.
async function catchUpDrafts(accountId) {
  const acct = accounts[accountId];
  const folder = acct && (acct.liveFolders || []).find(item => item.key === "drafts");
  if (!acct || !acct.signedIn || !inDesktop() || !graphFolderId(folder)) return;
  try {
    const raw = await pullFolderMessages(accountId, folder);
    if (!raw) return;
    applyFolderPayload(accountId, "drafts", raw);
    loadedLiveFolders.add(folderMark(accountId, "drafts"));
  } catch (err) {
    noteUnreachable(err);
  }
}

async function loadCachedDrafts(accountId) {
  if (!inDesktop()) return;
  const acct = accounts[accountId];
  if (!acct || !acct.email) return;
  const mark = accountId + "\ndrafts";
  if (loadedLiveFolders.has(mark)) return;
  let raw = null;
  try {
    raw = await tauriInvoke("cached_folder", { email: acct.email, boxKey: "drafts", box_key: "drafts", includeBody: false, include_body: false });
  } catch (err) {
    return;
  }
  if (loadedLiveFolders.has(mark)) return;
  const have = new Set(messages.filter(m => m.account === accountId).map(m => m.id));
  asMailPayload(raw).messages.forEach(item => {
    if (!item || !item.id || have.has(item.id)) return;
    messages.push(liveMessage(accountId, item, "drafts"));
  });
}

function replaceFolderMessages(accountId, boxKey, items) {
  const keptBodies = new Map();
  const keptOpened = new Map();
  messages.forEach(message => {
    if (message.account !== accountId || messageBox(message) !== boxKey) return;
    if (message.bodyHtml && !message.needsBody) keptBodies.set(message.id, message.bodyHtml);
    if (messageFiles(message).length) keptOpened.set(message.id, message);
  });
  const incoming = new Set((items || []).map(item => item && item.id).filter(Boolean));
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.account !== accountId || messageBox(message) !== boxKey) continue;
    if (message.pendingSend && !incoming.has(message.id)) continue;
    // A reply being written lives in Drafts only on this computer. A folder
    // replace must not throw it away.
    if (message.draft && !message.live && !incoming.has(message.id)) continue;
    if ((message.searchOnly || message.threadOnly || message.linkOnly) && !incoming.has(message.id)) continue;
    messages.splice(i, 1);
  }
  (items || []).forEach(item => {
    const message = liveMessage(accountId, item, boxKey);
    const kept = keptBodies.get(message.id);
    if (message.needsBody && kept) {
      message.bodyHtml = kept;
      message.needsBody = false;
      rememberOpenedBody(message);
    }
    messages.push(keepOpenedParts(keptOpened.get(message.id), message));
  });
}

function sameFolderList(prev, next) {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (a.id !== b.id || a.parentId !== b.parentId || a.name !== b.name || a.key !== b.key || a.unread !== b.unread || a.total !== b.total || a.depth !== b.depth) return false;
  }
  return true;
}

function fillAccountMail(accountId, result) {
  dropSampleRows(accountId);
  const acct = accounts[accountId];
  const folders = Array.isArray(result && result.folders) ? result.folders : [];
  let foldersChanged = false;
  if (acct && folders.length) {
    const next = folders.map(folder => ({
      id: String((folder && (folder.id || folder.folderId || folder.folder_id)) || "").trim(),
      parentId: String(folder.parentId || ""),
      name: String(folder.name || "Folder"),
      key: String(folder.key || folder.id || folder.folderId || "").trim(),
      unread: Number(folder.unread) || 0,
      total: Number(folder.total) || 0,
      depth: Number(folder.depth) || 0
    })).filter(folder => folder.id && folder.key);
    if (!sameFolderList(acct.liveFolders || [], next)) {
      foldersChanged = true;
      const prevKeys = (acct.liveFolders || []).map(folder => folder.key).join("\n");
      const nextKeys = next.map(folder => folder.key);
      const keep = new Set(nextKeys);
      for (let i = messages.length - 1; i >= 0; i--) {
        const where = messageBox(messages[i]);
        if (messages[i].account === accountId && !messages[i].pendingSend && !keep.has(where) && !isSearchBox(where)) messages.splice(i, 1);
      }
      favorites = favorites.filter(item => item.account !== accountId || keep.has(item.box) || isCategoryBox(item.box) || isSearchBox(item.box));
      rememberFavorites();
      const staying = isCategoryBox(box) || isSearchBox(box);
      if (folderPick === "fav" && account === accountId && !keep.has(box) && !staying) folderPick = "folder";
      if (account === accountId && !keep.has(box) && !staying) box = "inbox";
      const dropGone = store => {
        const tokens = store instanceof Map ? [...store.keys()] : [...store];
        tokens.forEach(token => {
          const split = String(token).indexOf("\n");
          if (split < 0) return;
          const rest = token.slice(split + 1);
          if (token.slice(0, split) === accountId && !keep.has(rest) && !isSearchBox(rest)) store.delete(token);
        });
      };
      dropGone(loadedLiveFolders);
      dropGone(folderPage);
      dropGone(searchFoldersLoaded);
      if (prevKeys !== nextKeys.join("\n")) searchPrimed = false;
      acct.liveFolders = next;
    }
  }
  const mailChanged = applyFolderPayload(accountId, "inbox", result);
  loadedLiveFolders.add(accountId + "\ninbox");
  return foldersChanged || mailChanged;
}

function graphFolderId(folder) {
  if (!folder || typeof folder !== "object") return "";
  const raw = folder.id || folder.folderId || folder.folder_id || "";
  const id = String(raw).trim();
  if (id) return id;
  const key = String(folder.key || "").trim();
  if (key && !boxNames[key]) return key;
  return "";
}

async function pullFolderMessages(accountId, folder) {
  const folderId = graphFolderId(folder);
  if (!folderId) return null;
  const email = accounts[accountId] && accounts[accountId].email;
  const token = folderSyncToken;
  const items = await tauriInvoke("sync_folder", {
    folderId: folderId,
    folder_id: folderId,
    email,
    since: syncSinceIso()
  });
  if (token !== folderSyncToken) return null;
  return items;
}

let unifiedSerial = 0;

async function ensureUnifiedFolder(key) {
  if (!inDesktop()) return;
  const serial = ++unifiedSerial;
  const jobs = [];
  let clearedBusy = false;
  for (const id of profileAccountIds()) {
    const mark = folderMark(id, key);
    if (loadedLiveFolders.has(mark)) {
      refreshLoadedFolder(id, key);
      continue;
    }
    const acct = accounts[id];
    const folder = acct && (acct.liveFolders || []).find(item => item.key === key);
    if (!acct || !acct.signedIn || !graphFolderId(folder)) {
      if (folderBusy.delete(mark)) clearedBusy = true;
      continue;
    }
    const run = startFolderRun(mark);
    rememberFolderBusy(id, key);
    jobs.push({ id, folder, mark, run });
  }
  if (serial !== unifiedSerial) return;
  if (!jobs.length) {
    if (clearedBusy && viewingMailFolder("all", key)) render();
    return;
  }
  const liveJob = job => serial === unifiedSerial && folderRunLive(job.mark, job.run);
  await Promise.all(jobs.map(job => paintCachedFolder(job.id, key, () => liveJob(job))));
  if (serial !== unifiedSerial) {
    jobs.forEach(job => stopFolderBusy(job.mark, job.run));
    return;
  }
  await Promise.all(jobs.map(async job => {
    try {
      if (!liveJob(job)) return;
      const raw = await pullFolderMessages(job.id, job.folder);
      if (!liveJob(job) || !raw) return;
      applyFolderPayload(job.id, key, raw);
      loadedLiveFolders.add(job.mark);
    } catch (err) {
      if (liveJob(job) && !noteUnreachable(err)) {
        authProblem = String(err && err.message || err);
        refreshAuthBanner();
      }
    } finally {
      stopFolderBusy(job.mark, job.run);
    }
  }));
  if (serial !== unifiedSerial) return;
  if (viewingMailFolder("all", key)) {
    settleOpenFolder();
    render();
  }
}

// A folder loaded once in a session was never asked again: mail sent from
// Outlook on the web or a phone stayed out of Sent Items until a restart
// (2026-11-25). Going back to a loaded folder, and each mail check while it
// is open, catches it up quietly from its delta link. Inbox has its own poll.
const folderRefreshAt = new Map();
const folderRefreshing = new Set();
const FOLDER_REFRESH_GAP = 20 * 1000;

async function refreshLoadedFolder(accountId, key) {
  const mark = folderMark(accountId, key);
  const acct = accounts[accountId];
  if (key === "inbox" || isSearchBox(key) || (isCategoryBox(key) || isTaskBox(key))) return;
  if (!loadedLiveFolders.has(mark) || folderRefreshing.has(mark)) return;
  if (!acct || !acct.signedIn || !inDesktop() || accountNeedsSignIn(accountId)) return;
  const last = folderRefreshAt.get(mark) || 0;
  if (Date.now() - last < FOLDER_REFRESH_GAP) return;
  const folder = (acct.liveFolders || []).find(item => item.key === key);
  if (!graphFolderId(folder)) return;
  folderRefreshing.add(mark);
  folderRefreshAt.set(mark, Date.now());
  try {
    const raw = await pullFolderMessages(accountId, folder);
    // A full load started meanwhile (a send, a new sync window) wins.
    if (!raw || !loadedLiveFolders.has(mark)) return;
    // Always merged: a replace could drop a draft being written here.
    const page = asMailPayload(raw);
    const removed = page.merged ? page.removed : [];
    mergeFolderMessages(accountId, key, page.messages, removed);
    if (viewingMailFolder(accountId, key) && (page.messages.length || removed.length)) {
      if (!selected || !messages.some(m => m.id === selected)) settleOpenFolder();
      renderFolders();
      renderList();
    }
  } catch (err) {
    // A missed check waits for the next visit or poll.
  } finally {
    folderRefreshing.delete(mark);
  }
}

function refreshOpenFolder() {
  if (view !== "mail" || box === "inbox" || isSearchBox(box) || (isCategoryBox(box) || isTaskBox(box))) return;
  const ids = account === "all" ? profileAccountIds() : [account];
  ids.forEach(id => { if (accounts[id]) refreshLoadedFolder(id, box); });
}

async function ensureFolderMessages(accountId, key, explicitId) {
  const mark = folderMark(accountId, key);
  const acct = accounts[accountId];
  if (loadedLiveFolders.has(mark)) {
    refreshLoadedFolder(accountId, key);
    return;
  }
  if (!acct || !acct.signedIn || !inDesktop()) {
    if (folderBusy.delete(mark) && viewingMailFolder(accountId, key)) render();
    return;
  }
  const folder = (acct.liveFolders || []).find(item => item.key === key);
  const folderId = graphFolderId(folder) || String(explicitId || "").trim();
  if (!folderId) {
    if (folderBusy.delete(mark) && viewingMailFolder(accountId, key)) render();
    return;
  }
  const savedSearch = isSearchBox(key);
  const run = startFolderRun(mark);
  rememberFolderBusy(accountId, key);
  const live = () => folderRunLive(mark, run);
  try {
    if (!savedSearch) await paintCachedFolder(accountId, key, live);
    if (!live()) return;
    const raw = await pullFolderMessages(accountId, folder && graphFolderId(folder) ? folder : { id: folderId, key: key });
    if (!live() || !raw) return;
    if (savedSearch) applySavedSearch(accountId, key, raw);
    else applyFolderPayload(accountId, key, raw);
    loadedLiveFolders.add(mark);
    if (viewingMailFolder(accountId, key)) {
      settleOpenFolder();
      render();
    }
    if (key !== "inbox" && !savedSearch) backfillFolder(accountId, key);
  } catch (err) {
    if (live() && !noteUnreachable(err)) {
      authProblem = String(err && err.message || err);
      refreshAuthBanner();
    }
  } finally {
    stopFolderBusy(mark, run);
  }
}

function calendarRangeIso() {
  const dates = visibleDates();
  const start = new Date(dates[0].getFullYear(), dates[0].getMonth(), dates[0].getDate());
  const end = new Date(dates[dates.length - 1].getFullYear(), dates[dates.length - 1].getMonth(), dates[dates.length - 1].getDate());
  end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

function calendarFetchBounds(visibleStart, visibleEnd, today, backDays, aheadDays) {
  const back = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  back.setDate(back.getDate() - backDays);
  const ahead = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  ahead.setDate(ahead.getDate() + aheadDays + 1);
  const windowStart = back.toISOString();
  const windowEnd = ahead.toISOString();
  return {
    start: visibleStart < windowStart ? visibleStart : windowStart,
    end: visibleEnd > windowEnd ? visibleEnd : windowEnd
  };
}

function calendarSyncRange() {
  const visible = calendarRangeIso();
  return calendarFetchBounds(visible.start, visible.end, todayDate(), calSyncBack, calSyncAhead);
}

function accountCalendarCovers(id, visible) {
  const mark = calendarSynced.get(id);
  return !!(mark && visible.start >= mark.start && visible.end <= mark.end);
}

function applyLiveCalendars(accountId, list) {
  const acct = accounts[accountId];
  if (!acct || !Array.isArray(list) || !list.length) return;
  const serverIds = new Set(list.map(cal => cal.id));
  const local = (acct.calendars || []).filter(cal => !serverIds.has(cal.id)
    // One just made may not be in a list that was asked for before it.
    && (/^cal-\d+$/.test(String(cal.id)) || Date.now() - (cal.madeAt || 0) < 120000));
  acct.calendars = paintCalendarColours(accountId, list).concat(local);
  if (!acct.calendars.some(cal => cal.id === defaultCalendarId)) {
    const preferred = list.find(cal => cal.isDefault) || list[0];
    if (preferred) defaultCalendarId = preferred.id;
  }
  rememberAccount(accountId);
}

// A new event is drawn as soon as Save is clicked, while the server makes it
// (2026-12-08). It is marked pending, not live, so a sync leaves it alone
// until one that began after the save was done: that sync brings the real
// event and the stand-in goes.
function addPendingEvent(base, dayNum, endDayNum, whole, begin, finish) {
  const key = "pending-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  const last = endDayNum == null ? dayNum : endDayNum;
  for (let day = dayNum; day <= last; day++) {
    const id = last > dayNum ? key + "@" + isoFromDay(day) : key;
    const entry = Object.assign({}, base, { id, day, pending: key, pendingSaved: 0 });
    if (whole) { allday.push(entry); continue; }
    const from = day === dayNum ? begin : 0;
    const to = day === last ? finish : 24 * 60;
    if (to > from) events.push(Object.assign(entry, { start: from, end: to }));
  }
  return key;
}

function pendingEntries(key) {
  return [...events, ...allday].filter(e => e.pending === key);
}

function dropPendingEvent(key) {
  for (const list of [events, allday]) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].pending === key) list.splice(i, 1);
  }
}

// Events being deleted stay off the calendar while the server is asked,
// even if a sync lands meanwhile (2026-12-08).
const hidingLive = new Set();

function hideLiveEvents(match) {
  const kept = [];
  for (const list of [events, allday]) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (match(list[i])) kept.push([list, list.splice(i, 1)[0]]);
    }
  }
  hidingLive.add(match);
  return {
    done: () => hidingLive.delete(match),
    restore: () => {
      hidingLive.delete(match);
      kept.forEach(([list, entry]) => { if (!list.includes(entry)) list.push(entry); });
    }
  };
}

function eventBusySaving(ev) {
  if (!ev || !ev.pending) return false;
  render();
  toast("Still saving this event…", { error: false });
  return true;
}

function installLiveEvents(accountId, items, began, result) {
  const replaced = result && Array.isArray(result.replaced) ? new Set(result.replaced) : null;
  const removed = new Set(result && Array.isArray(result.removed) ? result.removed : []);
  const incoming = new Set((items || []).map(item => item && item.id).filter(Boolean));
  const dropLive = (entry) => {
    if (entry.account !== accountId) return false;
    const pendingOld = entry.pending && entry.pendingSaved && began != null && entry.pendingSaved <= began;
    if (!entry.live && !pendingOld) return false;
    if (!replaced) return true;
    if (pendingOld) return replaced.has(entry.calendar);
    return replaced.has(entry.calendar) || removed.has(entry.eventId) || incoming.has(entry.eventId);
  };
  for (let i = events.length - 1; i >= 0; i--) {
    if (dropLive(events[i])) events.splice(i, 1);
  }
  for (let i = allday.length - 1; i >= 0; i--) {
    if (dropLive(allday[i])) allday.splice(i, 1);
  }
  (items || []).forEach(item => {
    if (!item || !item.id || dismissedLive.has(String(item.id))) return;
    const showAs = item.showAs === "free" || item.showAs === "oof" ? item.showAs : "busy";
    const organizer = item.organizerEmail ? { name: item.organizerName || item.organizerEmail, email: item.organizerEmail } : null;
    const shared = {
      live: true,
      account: accountId,
      calendar: item.calendarId,
      title: item.title || "(No title)",
      where: item.location || "",
      notes: item.notes || "",
      showAs,
      tentative: item.response === "tentative" || item.showAs === "tentative",
      response: item.response || "",
      isOrganizer: !!item.isOrganizer,
      eventId: item.id,
      kind: item.kind || "singleInstance",
      seriesMasterId: item.seriesMasterId || "",
      reminder: Number.isInteger(item.reminder) ? item.reminder : -1,
      joinUrl: item.joinUrl || "",
      organizer,
      attendees: Array.isArray(item.attendees) ? item.attendees : []
    };
    if (item.allDay) {
      const start = dayFromIso(String(item.start || "").slice(0, 10));
      const end = dayFromIso(String(item.end || "").slice(0, 10));
      if (start == null || end == null || end <= start) return;
      for (let day = start; day < end; day++) {
        const id = end - start > 1 ? item.id + "@" + isoFromDay(day) : item.id;
        const span = end - start > 1 ? { spanStart: item.start, spanEnd: item.end } : {};
        allday.push(Object.assign({}, shared, span, { id, day }));
      }
      return;
    }
    const start = new Date(item.start);
    const end = new Date(item.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return;
    const slices = [];
    let cursor = new Date(start);
    while (cursor < end) {
      const next = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
      const sliceEnd = end < next ? end : next;
      const startMin = cursor.getHours() * 60 + cursor.getMinutes();
      const endMin = sliceEnd.getTime() === next.getTime() ? 24 * 60 : sliceEnd.getHours() * 60 + sliceEnd.getMinutes();
      if (endMin > startMin) slices.push({ day: dayFromDate(cursor), start: startMin, end: endMin });
      cursor = next;
    }
    slices.forEach(slice => {
      const id = slices.length > 1 ? item.id + "@" + isoFromDay(slice.day) : item.id;
      const span = slices.length > 1 ? { spanStart: item.start, spanEnd: item.end } : {};
      events.push(Object.assign({}, shared, span, slice, { id }));
    });
  });  // A stand-in whose real event this sync already brought goes too: the
  // server can have made it before its answer to the save arrived.
  const real = new Set([...events, ...allday].filter(e => e.live && e.account === accountId).map(e => [e.calendar, e.title, e.day, e.start == null ? "all" : e.start].join("\n")));
  for (const list of [events, allday]) {
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (e.pending && e.account === accountId && real.has([e.calendar, e.title, e.day, e.start == null ? "all" : e.start].join("\n"))) list.splice(i, 1);
    }
  }
  if (hidingLive.size) {
    for (const list of [events, allday]) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].account === accountId && [...hidingLive].some(match => match(list[i]))) list.splice(i, 1);
      }
    }
  }
}


function installLiveContacts(accountId, items) {
  for (let i = contacts.length - 1; i >= 0; i--) {
    if (contacts[i].account === accountId && contacts[i].live) contacts.splice(i, 1);
  }
  const acct = accounts[accountId];
  const color = contactColors[(acct && acct.cls) || "work"] || "#0f6cbd";
  (items || []).forEach(item => {
    if (!item || !item.id || !item.name) return;
    contacts.push({
      id: item.id,
      live: true,
      account: accountId,
      name: item.name,
      email: item.email || "",
      phone: item.phone || "",
      title: item.title || "",
      company: item.company || "",
      initials: contactInitials(item.name),
      color
    });
  });
  if (!contacts.some(person => person.id === selectedContact)) {
    const list = filteredContacts();
    selectedContact = list[0] ? list[0].id : null;
  }
}

function noteSyncProblem(err) {
  if (noteSignInExpired(err)) return refreshAuthBanner();
  if (mailServerBusy(err && err.message || err)) return;
  if (noteUnreachable(err)) return;
  if (!authProblem) authProblem = String(err && err.message || err);
}

// The network is often still down in the first seconds after login. A sync
// that fails then used to leave "Could not reach Google." up for the rest of
// the session. Try again a few times first, and only then show the banner.
// A later check that gets through takes the banner down.
let reachProblem = "";
let reachSeen = 0;
let reachRetryTimer = 0;
let reachRetryAttempt = 0;
let reachGaveUp = false;
// Tests pass window.__reachWaits, in seconds, so they need not wait the real pauses.
const REACH_WAITS = Array.isArray(window.__reachWaits) && window.__reachWaits.length ? window.__reachWaits.map(Number) : [5, 10, 20, 40, 60];
const REACH_NOTE = "Waiting for the network…";

function couldNotReach(err) {
  return String(err && err.message || err || "").startsWith("Could not reach ");
}

function stopReachRetry() {
  clearTimeout(reachRetryTimer);
  reachRetryTimer = 0;
  reachRetryAttempt = 0;
  reachGaveUp = false;
  reachProblem = "";
}

function clearReachProblem() {
  const showing = couldNotReach(authProblem);
  stopReachRetry();
  if (showing) {
    authProblem = "";
    refreshAuthBanner();
  }
  if (syncNote === REACH_NOTE) setSyncNote("");
}

function giveUpReach() {
  reachGaveUp = true;
  clearTimeout(reachRetryTimer);
  reachRetryTimer = 0;
  if (reachProblem && (!authProblem || couldNotReach(authProblem))) {
    authProblem = reachProblem;
    refreshAuthBanner();
  }
  if (syncNote === REACH_NOTE) setSyncNote("");
}

function scheduleReachRetry() {
  if (reachRetryTimer || reachGaveUp) return;
  if (reachRetryAttempt >= REACH_WAITS.length) {
    giveUpReach();
    return;
  }
  const seconds = REACH_WAITS[reachRetryAttempt];
  reachRetryAttempt += 1;
  showStartupSync(REACH_NOTE);
  reachRetryTimer = setTimeout(() => {
    reachRetryTimer = 0;
    retryReach();
  }, seconds * 1000);
}

// True when this failure is a dropped connection, and a retry is armed.
function noteUnreachable(err) {
  const text = String(err && err.message || err || "");
  if (!couldNotReach(text)) return false;
  reachProblem = text;
  reachSeen += 1;
  scheduleReachRetry();
  return true;
}

async function retryReach() {
  if (!reachProblem || reachGaveUp) return;
  if (mailPolling) {
    reachRetryTimer = setTimeout(() => {
      reachRetryTimer = 0;
      retryReach();
    }, 1000);
    return;
  }
  mailPolling = true;
  let missed = "";
  const seen = reachSeen;
  try {
    for (const [id, acct] of Object.entries(accounts)) {
      if (!acct.signedIn || !acct.email || accountNeedsSignIn(id)) continue;
      try {
        const inbox = await tauriInvoke("sync_inbox", { email: acct.email, since: syncSinceIso() });
        fillAccountMail(id, inbox);
        noteNewMail(id);
        loadMentions(id);
        await loadCachedDrafts(id);
        await catchUpDrafts(id);
      } catch (err) {
        if (couldNotReach(err)) missed = String(err && err.message || err);
      }
    }
    if (!missed) await syncCalendars(null, view === "calendar");
  } finally {
    mailPolling = false;
  }
  if (reachSeen !== seen) return;
  if (missed) {
    reachProblem = missed;
    scheduleReachRetry();
    return;
  }
  clearReachProblem();
  replayQueuedActions();
  if (view === "mail") {
    render();
    if (account === "all") ensureUnifiedFolder(box);
    else ensureFolderMessages(account, box);
  } else if (view === "calendar") {
    render();
  }
}

async function syncContacts(accountId) {
  if (!inDesktop()) return;
  const ids = accountId ? [accountId] : Object.keys(accounts);
  for (const id of ids) {
    const acct = accounts[id];
    if (!acct || !acct.signedIn) continue;
    try {
      const people = await tauriInvoke("sync_contacts", { email: acct.email });
      installLiveContacts(id, people || []);
      recordDirectory(id, "contacts", null);
      await syncContactLists(id);
    } catch (err) {
      recordDirectory(id, "contacts", err);
    }
  }
}

async function syncCalendars(accountId, paint, incremental) {
  if (!inDesktop()) return;
  const token = ++calendarSyncToken;
  const range = calendarSyncRange();
  const ids = accountId ? [accountId] : Object.keys(accounts);
  for (const id of ids) {
    if (token !== calendarSyncToken) return;
    const acct = accounts[id];
    if (!acct || !acct.signedIn) continue;
    const began = Date.now();
    try {
      const result = await tauriInvoke("sync_calendar", {
        email: acct.email,
        start: range.start,
        end: range.end,
        incremental: incremental === true
      });
      if (token !== calendarSyncToken) return;
      applyLiveCalendars(id, result && result.calendars);
      if (result && result.listed) dropUnlistedCalendars(id);
      installLiveEvents(id, result && result.events, began, result);
      calendarSynced.set(id, { start: range.start, end: range.end });
      recordDirectory(id, "calendar", null);
    } catch (err) {
      recordDirectory(id, "calendar", err);
    }
  }
  if (token !== calendarSyncToken) return;
  refreshAuthBanner();
  if (paint && view === "calendar") render();
}

function dropUnlistedCalendars(accountId) {
  const acct = accounts[accountId];
  const ids = new Set(((acct && acct.calendars) || []).map(cal => cal.id));
  if (!ids.size) return;
  for (const list of [events, allday]) {
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (entry.account === accountId && entry.live && entry.calendar && !ids.has(entry.calendar)) list.splice(i, 1);
    }
  }
}

function refreshLiveCalendar() {
  const visible = calendarRangeIso();
  const pending = Object.keys(accounts).some(id => {
    const acct = accounts[id];
    return acct && acct.signedIn && !accountCalendarCovers(id, visible);
  });
  if (!pending) return;
  const job = syncCalendars(null, true);
  if (job && job.catch) job.catch(() => {});
}

async function syncAccountDirectory(accountId, paint) {
  await syncContacts(accountId);
  await syncCalendars(accountId, paint);
  if (paint && view === "people") render();
}

function syncLabel(acct) {
  const name = acct && acct.name;
  return name ? "Syncing " + name + "…" : "Syncing your mail…";
}

function setSyncNote(text) {
  syncNote = text || "";
  let el = document.getElementById("sync-note");
  if (!syncNote) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "sync-note";
    el.className = "sync-note";
    el.setAttribute("role", "status");
    el.innerHTML = `<span class="sync-spin" aria-hidden="true"></span><span class="sync-note-text"></span>`;
    // A status line at the foot of the folder pane (see .sync-note), so the
    // mail stays usable while a long first sync runs.
    document.body.appendChild(el);
  }
  el.querySelector(".sync-note-text").textContent = syncNote;
  el.title = syncNote;
}

// A fresh Gmail folder first shows its newest messages. This fills the rest
// into the local cache a batch at a time. The list reads those older rows
// when the reader reaches the bottom. A Microsoft folder whose cache lost
// rows in the window gets them back the same way.
const backfilling = new Set();

async function backfillFolder(accountId, key) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || !acct.email || !inDesktop() || sideWindow) return;
  const folder = (acct.liveFolders || []).find(item => item.key === key);
  const folderId = graphFolderId(folder);
  const mark = folderMark(accountId, key);
  if (!folderId || backfilling.has(mark)) return;
  backfilling.add(mark);
  let note = "";
  const say = text => {
    if (syncNote && syncNote !== note) return;
    note = text;
    setSyncNote(text);
  };
  try {
    for (let round = 0; round < 50; round++) {
      const r = await tauriInvoke("backfill_mail", { email: acct.email, folderId, folder_id: folderId, since: syncSinceIso() });
      if (!r || !r.added) break;
      const state = folderPage.get(mark) || { before: "", beforeId: "", more: false, loading: false };
      if (state.before) state.more = true;
      state.loading = false;
      folderPage.set(mark, state);
      // A short list is already at the bottom, so it keeps reading. A full page waits for a scroll.
      if (viewingMailFolder(accountId, key)) maybeFillShortList();
      if (!r.remaining) break;
      say("Syncing " + acct.name + " " + (folder.name || "mail") + "… " + r.have + " of " + r.total);
    }
  } catch (err) {
    // The next sync carries on from what is cached.
  } finally {
    backfilling.delete(mark);
    if (note && syncNote === note) setSyncNote("");
  }
}

async function backfillInboxes() {
  for (const id of Object.keys(accounts)) {
    if (accounts[id] && accounts[id].signedIn) await backfillFolder(id, "inbox");
  }
}

function showStartupSync(text) {
  if (sideWindow) return;
  setSyncNote(text || "Syncing your mail…");
  if (view === "mail") render();
}

async function bootLiveMail() {
  if (!inDesktop()) return;
  if (assistWindow) {
    refreshAiKeys();
    return;
  }
  refreshAuthBanner();
  refreshAiKeys();
  if (Object.keys(accounts).length) showStartupSync("Syncing your mail…");
  try {
    const status = await tauriInvoke("account_status");
    if (!status || !status.signedIn) {
      setSyncNote("");
      authProblem = "";
      refreshAuthBanner();
      openAddAccountPopup();
      return;
    }
    savedAccountRecords().forEach(installAccount);
    restoreFavorites();
    for (const item of signedAccountsFrom(status)) {
      const email = String(item.email || "");
      if (!email || accountByEmail(email)) continue;
      const created = addAccount({
        yourName: personName({ yourName: item.name, email }),
        name: item.name || email.split("@")[0] || "Account",
        email,
        cls: "work"
      });
      if (typeof created !== "string") rememberAccount(created.id);
    }
    applySavedSignIns(status);
    adoptSavedDefaults();
    settleProfileSelection();
    await restoreOutbox();
    await refreshOpenComposeFrom();
    authProblem = "";
    refreshAuthBanner();
    // A reading window has the message it was handed and loads only its body.
    if (popCompose || readWindow) {
      setSyncNote("");
      return;
    }
    const signed = Object.entries(accounts).filter(([, acct]) => acct.signedIn && acct.email);
    const cached = await Promise.all(signed.map(async ([id, acct]) => {
      try {
        return [id, await tauriInvoke("saved_inbox", { email: acct.email })];
      } catch (err) {
        return [id, null];
      }
    }));
    let paintedCache = false;
    cached.forEach(([id, saved]) => {
      if (saved && Array.isArray(saved.folders) && saved.folders.length) {
        fillAccountMail(id, saved);
        paintedCache = true;
      }
    });
    await Promise.all(signed.map(([id]) => loadCachedDrafts(id).catch(() => {})));
    if (paintedCache) {
      setSyncNote("");
      if (view === "mail") render();
    } else showStartupSync("Syncing your mail…");
    // The cached inbox is on screen. A mailto, a file or a message link that
    // started the app opens now, and reminders start, before the server sync (#294).
    await takeLaunchRequest();
    startMailPolling();
    const syncing = Object.entries(accounts).filter(([, acct]) => acct.signedIn);
    await Promise.all(syncing.map(async ([id, acct]) => {
      if (!(acct.liveFolders && acct.liveFolders.length)) {
        setSyncNote(syncLabel(acct));
        if (view === "mail") render();
      }
      try {
        const inbox = await tauriInvoke("sync_inbox", { email: acct.email, since: syncSinceIso() });
        fillAccountMail(id, inbox);
        noteNewMail(id);
        loadMentions(id);
        await loadCachedDrafts(id);
        await catchUpDrafts(id);
        if (view === "mail") render();
      } catch (err) {
        if (!noteUnreachable(err)) authProblem = String(err && err.message || err);
      }
    }));
    if (!reachProblem || reachGaveUp) setSyncNote("");
    refreshAuthBanner();
    if (view === "mail") {
      render();
      if (account === "all") ensureUnifiedFolder(box);
      else ensureFolderMessages(account, box);
    }
    backfillInboxes();
    if (!reachProblem) replayQueuedActions();
    releasePendingLaunch();
    syncAccountDirectory(null, true).catch(err => {
      if (!noteUnreachable(err)) authProblem = String(err && err.message || err);
      refreshAuthBanner();
    });
    refreshAuthBanner();
  } catch (err) {
    if (noteUnreachable(err)) {
      if (view === "mail" && Object.keys(accounts).length) render();
      return;
    }
    setSyncNote("");
    authProblem = String(err && err.message || err);
    refreshAuthBanner();
    if (popCompose || readWindow) return;
    if (Object.keys(accounts).length) {
      if (view === "mail") render();
      return;
    }
    openAddAccountPopup();
    const note = document.querySelector("#add-account-popup #account-error");
    if (note) {
      note.hidden = false;
      note.textContent = authProblem;
    }
  }
}

// ---- New mail: a check every two minutes, and notifications ----
const POLL_CHOICES = [1, 2, 5, 10, 15, 30, 0];
let pollMinutes = (() => { try { const n = Number(localStorage.getItem("mailroom-poll-minutes")); return POLL_CHOICES.includes(n) && localStorage.getItem("mailroom-poll-minutes") !== null ? n : 2; } catch (e) { return 2; } })();
let pollTimer = 0;

function armMailPolling() {
  clearInterval(pollTimer);
  pollTimer = pollMinutes ? setInterval(pollMail, pollMinutes * 60 * 1000) : 0;
}

function pollLabel(n) {
  return n === 0 ? "Only when I press Check for new mail" : n === 1 ? "Every minute" : "Every " + n + " minutes";
}
let notifyNewMail = (() => { try { return localStorage.getItem("mailroom-notify") !== "off"; } catch (e) { return true; } })();
let mailPolling = false;
let lastMailPoll = 0;

function notifiedMarks() {
  try {
    const marks = JSON.parse(localStorage.getItem("mailroom-notified") || "{}");
    return marks && typeof marks === "object" ? marks : {};
  } catch (e) {
    return {};
  }
}

// Notify about unread Inbox mail newer than the last mail seen for this
// account. The first look at an account only sets the mark.
// ---- Mail that mentions you (2.5) ----
// Which messages @-mention you, by account, from Microsoft's preview API.
// It is asked again only when mail has come in since, and a refusal or a slow
// answer holds nothing up: mail then simply has no marks.
const MENTIONS_KEY = "mailroom-mentions";
const MENTION_WAIT = 8000;
const mentionAsked = {};
let mentionSets = null;

function mentionedIn(accountId) {
  if (!mentionSets) {
    mentionSets = {};
    try {
      Object.entries(JSON.parse(localStorage.getItem(MENTIONS_KEY) || "{}") || {}).forEach(([id, ids]) => { if (Array.isArray(ids)) mentionSets[id] = new Set(ids); });
    } catch (e) {}
  }
  return mentionSets[accountId] || (mentionSets[accountId] = new Set());
}

function mentionsMe(m) {
  return !!(m && m.account && mentionedIn(m.account).has(m.id));
}

async function loadMentions(accountId) {
  const acct = accounts[accountId];
  if (!inDesktop() || !acct || !acct.email || !acct.signedIn || acct.provider === "google") return;
  const asked = mentionAsked[accountId] || (mentionAsked[accountId] = { newest: null, refused: 0, busy: false });
  const newest = messages.reduce((top, m) => (m.live && m.account === accountId && m.received > top ? m.received : top), "");
  if (asked.busy || asked.newest === newest || Date.now() - asked.refused < 6 * 3600 * 1000) return;
  asked.busy = true;
  const answer = tauriInvoke("mentioned_mail", { email: acct.email, since: syncSinceIso() }).then(ids => {
    if (!Array.isArray(ids)) return;
    asked.newest = newest;
    const before = mentionedIn(accountId);
    if (before.size === ids.length && ids.every(id => before.has(id))) return;
    const fresh = ids.filter(id => !before.has(id));
    mentionSets[accountId] = new Set(ids);
    try { localStorage.setItem(MENTIONS_KEY, JSON.stringify(Object.fromEntries(Object.entries(mentionSets).map(([id, set]) => [id, [...set]])))); } catch (e) {}
    noteMentionAlerts(accountId, fresh);
    if (view === "mail") renderList();
  }, err => {
    // Offline is not a refusal: the next check asks again.
    if (!couldNotReach(err)) asked.refused = Date.now();
  }).finally(() => { asked.busy = false; });
  await Promise.race([answer, new Promise(done => setTimeout(done, MENTION_WAIT))]);
}

// ---- Always alert me (#174) ----
// Senders (an address, or @domain) and subject words that always get their
// own notification: outside the Inbox too, from Other, and with general
// new-mail alerts off. Outlook does this with a rule's "Display a desktop
// alert"; Graph rules can't, so Mailroom does it here, for Gmail as well.
const ALERT_KEY = "mailroom-alert-list";
const ALERT_SEEN_KEY = "mailroom-alert-seen";

function alertValueError(kind, value) {
  if (kind === "mentions") return "";
  const v = String(value || "").trim();
  if (!v) return kind === "sender" ? "Enter an address, or @ and a domain." : "Enter a word or two.";
  if (v.length > 120) return "That is too long.";
  if (kind === "sender" && !/^(@[^\s@]+\.[^\s@]+|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(v)) return "Enter an address, such as name@example.com, or @example.com for anyone there.";
  return "";
}

function alertList() {
  try {
    const list = JSON.parse(localStorage.getItem(ALERT_KEY) || "[]");
    return Array.isArray(list) ? list.filter(e => e && (e.kind === "sender" || e.kind === "words" || e.kind === "mentions") && !alertValueError(e.kind, e.value)) : [];
  } catch (e) { return []; }
}

function saveAlertList(list) {
  try { localStorage.setItem(ALERT_KEY, JSON.stringify(list)); } catch (e) {}
}

function addAlert(entry) {
  const list = alertList();
  const value = entry.kind === "mentions" ? "" : String(entry.value || "").trim().toLowerCase();
  const same = list.find(e => e.kind === entry.kind && e.value === value && (e.account || "") === (entry.account || ""));
  if (same) return same;
  const made = { id: "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: entry.kind, value, sound: !!entry.sound, open: !!entry.open, account: entry.account || "" };
  saveAlertList(list.concat(made));
  return made;
}

function alertFor(m, accountId) {
  const email = String(m.email || m.fromEmail || "").toLowerCase();
  const subject = String(m.subject || "").toLowerCase();
  return alertList().find(e => {
    if (e.account && e.account !== accountId) return false;
    if (e.kind === "mentions") return mentionedIn(accountId).has(m.id);
    if (e.kind === "sender") return e.value.startsWith("@") ? email.endsWith(e.value) : email === e.value;
    const words = e.value.split(/\s+/).filter(Boolean);
    return words.length > 0 && words.every(w => subject.includes(w));
  }) || null;
}

function alertWanted(entry) {
  return entry.open || document.hidden || !document.hasFocus();
}

function noteMentionAlerts(accountId, ids) {
  const own = ownAddresses();
  (ids || []).forEach(id => {
    const m = messageWhere(id, accountId, item => item.live && messageBox(item) === "inbox" && item.unread);
    if (!m || alertedIds.has(m.id) || own.has(String(m.email || "").toLowerCase())) return;
    const entry = alertFor(m, accountId);
    if (!entry || !alertWanted(entry)) return;
    alertedIds.add(m.id);
    sendAlert(m.from || m.email || "New mail", m.subject + (m.preview ? " — " + m.preview : ""), m.id, entry);
  });
}

const alertedIds = new Set();

function sendAlert(title, body, messageId, entry) {
  alertedIds.add(messageId);
  const call = tauriInvoke("notify_mail", { title, body, messageId, sound: !!entry.sound });
  if (call && call.catch) call.catch(() => {});
}

function isoSeconds(ms) {
  return new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
}

// Mail a rule moved out of the Inbox never reaches the Inbox sync, so with an
// alert list each check also asks for new mail in every folder since the last.
async function checkAlertFolders(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.email || !acct.signedIn || !accountInProfile(accountId)) return;
  if (!alertList().some(e => !e.account || e.account === accountId)) return;
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(ALERT_SEEN_KEY) || "{}") || {}; } catch (e) {}
  const state = seen[accountId] && typeof seen[accountId] === "object" ? seen[accountId] : null;
  const now = Date.now();
  const keep = (mark, ids) => {
    seen[accountId] = { mark, ids: ids.slice(-50) };
    try { localStorage.setItem(ALERT_SEEN_KEY, JSON.stringify(seen)); } catch (e) {}
  };
  // The first check only sets the mark; mail from while Mailroom was closed
  // is not news, so the window never reaches back past two check intervals.
  if (!state || !state.mark) return keep(isoSeconds(now), []);
  const floor = now - Math.max(pollMinutes || 30, 5) * 2 * 60 * 1000;
  const since = Date.parse(state.mark) > floor ? state.mark : isoSeconds(floor);
  let hits;
  try { hits = await tauriInvoke("recent_mail", { email: acct.email, since }); } catch (e) { return; }
  if (!Array.isArray(hits)) return;
  const own = ownAddresses();
  const ids = Array.isArray(state.ids) ? state.ids.slice() : [];
  let mark = since;
  hits.slice().reverse().forEach(hit => {
    if (!hit || typeof hit.id !== "string" || ids.includes(hit.id)) return;
    ids.push(hit.id);
    const received = String(hit.received || "");
    if (Date.parse(received) > Date.parse(mark)) mark = isoSeconds(Date.parse(received));
    if (!hit.unread || own.has(String(hit.fromEmail || "").toLowerCase())) return;
    const folder = (acct.liveFolders || []).find(f => f.id === hit.parentFolderId);
    const kind = folder ? folderKind(folder.key, accountId) : "";
    // The Inbox has its own alerts (noteNewMail); these never alert.
    if (folder && (folder.key === "inbox" || ["junk", "trash", "drafts", "sent", "outbox"].includes(kind) || ["trash", "drafts", "sent", "outbox"].includes(folder.key))) return;
    const entry = alertFor(hit, accountId);
    if (!entry || !alertWanted(entry)) return;
    const where = folder ? " · " + folder.name : "";
    sendAlert((hit.fromName || hit.fromEmail || "New mail") + where, (hit.subject || "(No subject)") + (hit.preview ? " — " + hit.preview : ""), "link:" + JSON.stringify([acct.email, hit.id]), entry);
  });
  keep(mark, ids);
}

function alertLabel(e) {
  return (e.kind === "mentions" ? "Mail that mentions me" : e.kind === "sender" ? (e.value.startsWith("@") ? "Anyone at " + e.value.slice(1) : "From " + e.value) : "Subject has “" + e.value + "”")
    + (e.account && accounts[e.account] ? " · " + (accounts[e.account].name || accounts[e.account].email) : "");
}

function bindAlertSetting(body) {
  const listEl = body.querySelector("#alert-list");
  const form = body.querySelector("#alert-add");
  if (!listEl || !form) return;
  const note = body.querySelector("#alert-error");
  const kindSel = form.querySelector("[name=kind]");
  const input = form.querySelector("[name=value]");
  kindSel.onchange = () => { input.hidden = kindSel.value === "mentions"; input.placeholder = kindSel.value === "sender" ? "name@example.com, or @example.com" : "Words, all of them"; };
  const paint = () => {
    const list = alertList();
    listEl.innerHTML = list.length ? list.map(e => `<div class="alert-item" data-alert="${esc(e.id)}">
        <span class="alert-what">${esc(alertLabel(e))}</span>
        <label class="check-row"><input type="checkbox" data-alert-sound${e.sound ? " checked" : ""}> Sound</label>
        <label class="check-row"><input type="checkbox" data-alert-open${e.open ? " checked" : ""}> Even when Mailroom is open</label>
        <button type="button" class="ghost" data-alert-remove aria-label="Remove ${esc(alertLabel(e))}">Remove</button>
      </div>`).join("") : `<p class="field-hint">Nothing yet. Right-click a message for “Always alert me for mail from…”.</p>`;
    listEl.querySelectorAll("[data-alert]").forEach(row => {
      const id = row.dataset.alert;
      const change = (fn) => { saveAlertList(alertList().map(e => e.id === id ? fn(Object.assign({}, e)) : e)); };
      row.querySelector("[data-alert-sound]").onchange = (ev) => change(e => { e.sound = ev.target.checked; return e; });
      row.querySelector("[data-alert-open]").onchange = (ev) => change(e => { e.open = ev.target.checked; return e; });
      row.querySelector("[data-alert-remove]").onclick = () => { saveAlertList(alertList().filter(e => e.id !== id)); paint(); };
    });
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const kind = ["words", "mentions"].includes(kindSel.value) ? kindSel.value : "sender";
    const problem = alertValueError(kind, input.value);
    note.hidden = !problem;
    note.textContent = problem;
    if (problem) return input.focus();
    addAlert({ kind, value: input.value, account: form.querySelector("[name=account]").value, sound: false, open: false });
    input.value = "";
    paint();
  };
  paint();
}

// From the row menu: one click, with Undo.
function alertFromSender(id) {
  const msg = messageById(id);
  const email = msg && String(msg.email || "").trim().toLowerCase();
  if (!email || alertValueError("sender", email)) return toast("That message has no sender address.", { error: true });
  const before = alertList();
  const made = addAlert({ kind: "sender", value: email });
  if (before.some(e => e.id === made.id)) return toast("Mail from " + email + " already alerts you.", { error: false });
  toast("Mail from " + email + " will always alert you", { error: false, label: "Undo", run: () => saveAlertList(alertList().filter(e => e.id !== made.id)) });
}

// ---- Quiet hours (2.5) ----
// New mail says nothing between two times each night, or all day on chosen
// days. The alert list above and meeting reminders still come through. What
// was held back is one notification afterwards, less the mail read meanwhile.
const QUIET_KEY = "mailroom-quiet";
const QUIET_HELD_KEY = "mailroom-quiet-held";
const QUIET_TIMES = Array.from({ length: 48 }, (_, i) => i * 30);

function quietHours() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(QUIET_KEY) || "null"); } catch (e) {}
  const s = saved && typeof saved === "object" ? saved : {};
  const time = (value, fallback) => (QUIET_TIMES.includes(value) ? value : fallback);
  return {
    on: s.on === true,
    start: time(s.start, 1200),
    end: time(s.end, 420),
    days: Array.isArray(s.days) ? s.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [0, 6]
  };
}

function saveQuietHours(next) {
  try { localStorage.setItem(QUIET_KEY, JSON.stringify(next)); } catch (e) {}
}

function quietNow(at) {
  const quiet = quietHours();
  if (!quiet.on) return false;
  const now = at || new Date();
  if (quiet.days.includes(now.getDay())) return true;
  const minute = now.getHours() * 60 + now.getMinutes();
  // The same time twice is no night at all, only the chosen days.
  if (quiet.start <= quiet.end) return minute >= quiet.start && minute < quiet.end;
  return minute >= quiet.start || minute < quiet.end;
}

function quietHeld() {
  try {
    const ids = JSON.parse(localStorage.getItem(QUIET_HELD_KEY) || "[]");
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string") : [];
  } catch (e) { return []; }
}

function holdQuietMail(list) {
  const ids = new Set(quietHeld());
  list.forEach(m => ids.add(m.id));
  try { localStorage.setItem(QUIET_HELD_KEY, JSON.stringify([...ids].slice(-500))); } catch (e) {}
}

// Quiet hours are over: say once what came in.
function releaseQuietMail() {
  if (quietNow()) return;
  const held = new Set(quietHeld());
  if (!held.size) return;
  try { localStorage.removeItem(QUIET_HELD_KEY); } catch (e) {}
  if (!notifyNewMail || (!document.hidden && document.hasFocus())) return;
  const waiting = messages
    .filter(m => held.has(m.id) && m.unread && messageBox(m) === "inbox" && accountInProfile(m.account))
    .sort((a, b) => (a.received < b.received ? 1 : -1));
  if (!waiting.length) return;
  const one = waiting.length === 1 ? waiting[0] : null;
  const call = tauriInvoke("notify_mail", one
    ? { title: one.from || one.email || "New mail", body: one.subject + (one.preview ? " — " + one.preview : ""), messageId: one.id }
    : { title: waiting.length + " new messages during quiet hours", body: burstSenders(waiting), messageId: "inbox:" + waiting[0].account });
  if (call && call.catch) call.catch(() => {});
}

// Asks the server first, so mail already read on a phone is not counted.
function checkQuietEnd() {
  if (quietNow() || mailPolling || !quietHeld().length) return;
  if (pollMinutes) pollMail().catch(() => {});
  else releaseQuietMail();
}

function quietDayChoices() {
  // Monday first; 4 January 2026 is a Sunday.
  return [1, 2, 3, 4, 5, 6, 0].map(day => [day, new Date(2026, 0, 4 + day).toLocaleDateString(undefined, { weekday: "short" })]);
}

function quietSettingHtml() {
  const quiet = quietHours();
  const times = picked => QUIET_TIMES.map(m => `<option value="${m}"${m === picked ? " selected" : ""}>${esc(clockLabel(m))}</option>`).join("");
  return `<label class="check-row"><input type="checkbox" id="quiet-on"${quiet.on ? " checked" : ""}> Quiet hours</label>
      <div class="quiet-hours" id="quiet-hours"${quiet.on ? "" : " hidden"}>
        <span class="quiet-row">Every night from
          <select id="quiet-start" aria-label="Quiet hours start">${times(quiet.start)}</select>
          to
          <select id="quiet-end" aria-label="Quiet hours end">${times(quiet.end)}</select>
        </span>
        <span class="quiet-row" role="group" aria-label="Quiet all day on">All day on
          ${quietDayChoices().map(([day, name]) => `<label class="check-row"><input type="checkbox" data-quiet-day="${day}"${quiet.days.includes(day) ? " checked" : ""}> ${esc(name)}</label>`).join("")}
        </span>
        <span class="field-hint">New mail arrives without a notification. When quiet hours end, one tells you what is still unread. Meeting reminders, and anyone you always want alerts for, still come through.</span>
      </div>`;
}

function bindQuietSetting(body) {
  const on = body.querySelector("#quiet-on");
  const box = body.querySelector("#quiet-hours");
  if (!on || !box) return;
  const save = () => {
    saveQuietHours({
      on: on.checked,
      start: Number(box.querySelector("#quiet-start").value),
      end: Number(box.querySelector("#quiet-end").value),
      days: [...box.querySelectorAll("[data-quiet-day]:checked")].map(el => Number(el.dataset.quietDay))
    });
    box.hidden = !on.checked;
  };
  on.onchange = () => { save(); toast(on.checked ? "Quiet hours on" : "Quiet hours off", { error: false }); };
  box.querySelectorAll("select, input").forEach(el => { el.onchange = save; });
}

function noteNewMail(accountId) {
  const own = ownAddresses();
  const inbox = messages.filter(m => m.live && m.account === accountId && messageBox(m) === "inbox" && m.received);
  if (!inbox.length) return;
  const marks = notifiedMarks();
  const mark = marks[accountId] || "";
  const newest = inbox.reduce((top, m) => (m.received > top ? m.received : top), mark);
  marks[accountId] = newest;
  try { localStorage.setItem("mailroom-notified", JSON.stringify(marks)); } catch (e) {}
  if (!mark || !accountInProfile(accountId)) return;
  const arrived = inbox
    .filter(m => m.unread && m.received > mark && !own.has(String(m.email || "").toLowerCase()))
    .sort((a, b) => (a.received < b.received ? 1 : -1));
  // The alert list first (#174): each match its own notification, never
  // folded into a burst, from Other too, and whatever the setting below says.
  const alerted = new Set();
  arrived.forEach(m => {
    const entry = alertFor(m, accountId);
    if (!entry) return;
    alerted.add(m);
    if (alertWanted(entry)) sendAlert(m.from || m.email || "New mail", m.subject + (m.preview ? " — " + m.preview : ""), m.id, entry);
  });
  const fresh = arrived.filter(m => !alerted.has(m) && (!focusedInbox || focusOf(m) === "focused"));
  if (!fresh.length || !notifyNewMail || (!document.hidden && document.hasFocus())) return;
  if (quietNow()) return holdQuietMail(fresh);
  const shown = fresh.length > 3 ? [] : fresh;
  shown.forEach(m => {
    alertedIds.add(m.id);
    const call = tauriInvoke("notify_mail", { title: m.from || m.email || "New mail", body: m.subject + (m.preview ? " — " + m.preview : ""), messageId: m.id });
    if (call && call.catch) call.catch(() => {});
  });
  if (!shown.length) {
    // A burst (back online, a busy list) is one alert, as in new Outlook:
    // how many, for which account, from whom; a click opens that Inbox.
    const call = tauriInvoke("notify_mail", { title: burstTitle(fresh.length, accountId), body: burstSenders(fresh), messageId: "inbox:" + accountId });
    if (call && call.catch) call.catch(() => {});
  }
}

function burstTitle(count, accountId) {
  const name = accounts[accountId] && accounts[accountId].name;
  return count + " new messages" + (name ? " · " + name : "");
}

// Newest first, each sender once: "Ada, Maya, Bob and 2 others".
function burstSenders(fresh) {
  const names = [...new Set(fresh.map(m => m.from || m.email).filter(Boolean))];
  const head = names.slice(0, 3);
  const rest = names.length - head.length;
  if (!rest) return head.length > 1 ? head.slice(0, -1).join(", ") + " and " + head[head.length - 1] : head.join("");
  return head.join(", ") + " and " + rest + (rest === 1 ? " other" : " others");
}

// A click on a notification opens the message, or the meeting.
function openFromNotification(id) {
  // An alert for mail in another folder (#174): [address, message id].
  if (String(id).startsWith("link:")) {
    let pair = null;
    try { pair = JSON.parse(String(id).slice(5)); } catch (e) {}
    if (Array.isArray(pair) && pair.length === 2) openFromLink(String(pair[0]), String(pair[1]));
    return;
  }
  if (String(id).startsWith("event:")) {
    const ev = events.find(e => e.id === String(id).slice(6)) || allday.find(e => e.id === String(id).slice(6));
    if (!ev) return setView("calendar");
    if (accounts[ev.account] && !calendarAccountVisible(ev.account)) {
      calendarBoth = false;
      rememberCalendarBoth();
      activeProfile = accountProfile(ev.account);
      rememberActiveProfile();
    }
    const shown = dateFromDay(ev.day);
    calFocus = calView === "month" ? new Date(shown.getFullYear(), shown.getMonth(), 1) : shown;
    setView("calendar");
    openEventEditor(ev.id, "timed");
    return;
  }
  if (String(id).startsWith("inbox:")) {
    const acct = String(id).slice(6);
    if (!accounts[acct]) return;
    if (!accountInProfile(acct)) {
      activeProfile = accountProfile(acct);
      rememberActiveProfile();
    }
    if (view !== "mail") setView("mail");
    if (focusedInbox) focusTab = "focused";
    openFolder(acct, "inbox", folderIdFor(acct, "inbox"), "folder");
    return;
  }
  const msg = messageById(id);
  if (!msg) return;
  if (accounts[msg.account] && !accountInProfile(msg.account)) {
    activeProfile = accountProfile(msg.account);
    rememberActiveProfile();
  }
  view = "mail";
  account = msg.account;
  box = messageBox(msg);
  folderPick = "folder";
  selected = msg.id;
  folded.delete(msg.id);
  expanded.add(msg.id);
  shownInPane([msg]);
}

async function pollMail() {
  if (mailPolling) return;
  mailPolling = true;
  lastMailPoll = Date.now();
  let missed = "";
  try {
    // Every account is asked at once, so a slow one holds up nobody else.
    let changed = false;
    await Promise.all(Object.entries(accounts).map(async ([id, acct]) => {
      if (!acct.signedIn || !acct.email || accountNeedsSignIn(id)) return;
      try {
        const inbox = await tauriInvoke("sync_inbox", { email: acct.email, since: syncSinceIso() });
        if (fillAccountMail(id, inbox)) changed = true;
        noteNewMail(id);
        loadMentions(id);
        await checkAlertFolders(id);
      } catch (err) {
        // A failed check waits for the next one. A dropped connection is
        // tried again shortly. Sign-in problems show in the banner.
        if (couldNotReach(err)) missed = String(err && err.message || err);
      }
    }));
    // Leave the reading pane alone, so a reply being typed is not touched.
    // An open search is asked again, without clearing the rows already shown.
    if (searchActive()) searchCacheStale = true;
    if (changed) {
      renderFolders();
      if (view === "mail") renderList();
    } else if (view === "mail" && (searchActive() || listDayTurned())) {
      // Nothing new, but an open search is still asked again, and past
      // midnight "Today" has to become "Yesterday".
      renderList();
    }
    reportUnread(false);
    releaseQuietMail();
  } finally {
    mailPolling = false;
  }
  // Sent Items or Drafts left open: mail sent elsewhere shows up too.
  refreshOpenFolder();
  loadTaskBoxes();
  if (missed) noteUnreachable(missed);
  else if (reachProblem || couldNotReach(authProblem)) clearReachProblem();
  if (!missed) replayQueuedActions();
}

// Check every account now, from the button or F5.
async function checkMailNow() {
  const btn = document.getElementById("check-mail");
  if (!inDesktop()) return toast("Checking for mail needs a signed-in account.", { error: false });
  if (mailPolling || (btn && btn.classList.contains("spinning"))) return;
  const before = new Set(messages.filter(m => m.live && messageBox(m) === "inbox").map(m => m.id));
  if (btn) { btn.classList.add("spinning"); btn.disabled = true; }
  try {
    await pollMail();
    await checkSnoozes();
  } finally {
    if (btn) { btn.classList.remove("spinning"); btn.disabled = false; }
  }
  const fresh = messages.filter(m => m.live && messageBox(m) === "inbox" && !before.has(m.id) && accountInProfile(m.account)).length;
  toast(fresh ? (fresh === 1 ? "1 new message" : fresh + " new messages") : "Up to date", { error: false });
}

let mailTimersStarted = false;

function startMailPolling() {
  if (!inDesktop() || sideWindow || mailTimersStarted) return;
  mailTimersStarted = true;
  armMailPolling();
  setInterval(checkSnoozes, 60 * 1000);
  checkSnoozes();
  setInterval(checkReminders, 30 * 1000);
  setInterval(checkQuietEnd, 60 * 1000);
  setInterval(refreshJoinable, 30 * 1000);
  setTimeout(checkReminders, 5000);
  setInterval(checkFollowUps, 60 * 1000);
  setTimeout(checkFollowUps, 8000);
  // New meetings need to be on hand to be reminded about. The quarter-hour
  // read asks only for what changed.
  setInterval(() => { syncCalendars(null, false, true).then(() => { if (view === "calendar") render(); }); }, 15 * 60 * 1000);
  Object.keys(accounts).forEach(id => {
    // One repaint for the three, not one each.
    Promise.allSettled([loadCategories(id), loadAliases(id), loadSearchFolders(id)]).then(() => { if (view === "mail") render(); });
    loadScheduled(id);
  });
  checkAutoReplies();
  checkForwardRules();
  loadDirectory();
  setTimeout(() => checkForUpdate(true), 30 * 1000);
  setInterval(() => checkForUpdate(true), 6 * 3600 * 1000);
  window.addEventListener("focus", () => {
    if (Date.now() - lastMailPoll > 60 * 1000) pollMail();
  });
}
