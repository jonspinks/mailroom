// The message list: search, sorting, grouping, conversations, the rows and
// picking several at once, moved from app.js (#212). It loads before app.js,
// which still fetches the mail and acts on it.

// Messages are found by id constantly: a click, a flag, a reply. The list
// keeps each id pointing at the messages that wear it, first one first,
// which is what a walk used to return. Two accounts can share an id.
const messagesById = new Map();

function rememberMessage(m) {
  if (!m || m.id == null || m.id === "") return;
  let list = messagesById.get(m.id);
  if (!list) {
    list = [];
    messagesById.set(m.id, list);
  }
  if (!list.includes(m)) list.push(m);
}

function forgetMessage(m) {
  if (!m || m.id == null) return;
  const list = messagesById.get(m.id);
  if (!list) return;
  const at = list.indexOf(m);
  if (at >= 0) list.splice(at, 1);
  if (!list.length) messagesById.delete(m.id);
}

// A message takes a new id when the server moves it. The id is only ever
// changed here, so the index never points at the old one.
function renameMessage(m, id) {
  if (!m || m.id === id) return;
  const list = messagesById.get(m.id);
  const held = !!list && list.includes(m);
  forgetMessage(m);
  m.id = id;
  if (held) rememberMessage(m);
}

function messageWhere(id, accountId, pred) {
  const list = id == null || id === "" ? null : messagesById.get(id);
  if (!list) return null;
  for (let i = 0; i < list.length; i++) {
    const message = list[i];
    if (accountId && message.account !== accountId) continue;
    if (pred && !pred(message)) continue;
    return message;
  }
  return null;
}

function messageById(id, accountId) {
  return messageWhere(id, accountId, null);
}

function searchActive() {
  return !!(query.trim() || searchScope === "all" || searchAccount || searchFiles || searchFrom || searchTo);
}

function messageFiles(m) {
  if (!m) return [];
  const list = (m.files && m.files.length) ? m.files : (m.attachments || []);
  return list.map(item => {
    if (typeof item === "string") return { name: item, id: "", type: "", size: 0 };
    if (!item || typeof item !== "object") return null;
    return {
      id: item.id || "",
      name: item.name || "",
      type: item.contentType || item.type || "",
      size: Number(item.size) || 0
    };
  }).filter(item => item && item.name);
}

function messageHasFile(m) {
  return !!m.hasAttachment || messageFiles(m).length > 0;
}

function attachmentNames(m) {
  return messageFiles(m).map(file => file.name).join(" ");
}

function fileKind(file) {
  const name = String(file.name || "").toLowerCase();
  const type = String(file.type || file.contentType || "").toLowerCase();
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1) : "";
  if (ext === "pdf" || type === "application/pdf") return { kind: "pdf", label: "PDF" };
  if (ext === "doc" || ext === "docx" || ext === "odt" || ext === "rtf" || type.includes("wordprocessing") || type.includes("msword") || type === "application/rtf" || type.includes("opendocument.text")) return { kind: "doc", label: "DOC" };
  if (ext === "xls" || ext === "xlsx" || ext === "csv" || type.includes("spreadsheet") || type.includes("ms-excel") || type === "text/csv") return { kind: "xls", label: "XLS" };
  if (ext === "ppt" || ext === "pptx" || type.includes("presentation")) return { kind: "ppt", label: "PPT" };
  if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "gif" || ext === "webp" || type.startsWith("image/")) return { kind: "img", label: "IMG" };
  if (ext === "zip" || ext === "rar" || ext === "7z" || type.includes("zip") || type.includes("compressed")) return { kind: "zip", label: "ZIP" };
  const label = (ext || "file").replace(/[^a-z0-9]/g, "").slice(0, 4).toUpperCase() || "FILE";
  return { kind: "", label };
}

function fileSizeLabel(size) {
  const n = Number(size) || 0;
  if (n < 1) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
  const mb = n / (1024 * 1024);
  const text = mb >= 10 ? String(Math.round(mb)) : String(Math.round(mb * 10) / 10);
  return text + " MB";
}

function attachmentClipSvg() {
  return `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 8.4l3.1-3.1a1.9 1.9 0 012.7 2.7L7.8 12.2a3 3 0 01-4.2-4.2L8 3.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
}

function fileTypeMark(file) {
  if (file.unknown) return `<span class="file-type clip-type" aria-hidden="true">${attachmentClipSvg()}</span>`;
  const kind = fileKind(file);
  return `<span class="file-type${kind.kind ? " " + kind.kind : ""}">${esc(kind.label)}</span>`;
}

function fileChipButton(file, messageId, compact) {
  const size = compact ? "" : fileSizeLabel(file.size);
  const label = file.name || "Attachment";
  return `<button type="button" class="file-chip${compact ? " compact" : ""}" data-open-mail-file="1" data-file-msg="${esc(messageId)}" data-file-id="${esc(file.id || "")}" data-file-name="${esc(label)}" data-file-unknown="${file.unknown ? "1" : "0"}" title="${esc(label)}">${fileTypeMark(file)}<span class="file-copy"><span class="file-name">${esc(label)}</span>${size ? `<span class="file-size">${esc(size)}</span>` : ""}</span></button>`;
}

function attachmentOwner(list) {
  const ordered = (list || []).slice().reverse();
  for (const item of ordered) {
    const files = messageFiles(item);
    if (files.length) return { message: item, files };
  }
  const any = ordered.find(messageHasFile);
  if (!any) return null;
  return { message: any, files: [{ name: "Attachment", id: "", type: "", size: 0, unknown: true }] };
}

// A folded message in the open conversation says it has attachments: a
// paperclip and how many, the names on hover (2026-10-23).
function foldClip(m) {
  if (m.draft || !messageHasFile(m)) return "";
  const files = messageFiles(m);
  const label = files.length ? (files.length === 1 ? "1 attachment: " : files.length + " attachments: ") + files.map(f => f.name).join(", ") : "Has attachments";
  return `<span class="fold-clip" title="${esc(label)}" aria-label="${esc(label)}"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 8.4l3.1-3.1a1.9 1.9 0 012.7 2.7L7.8 12.2a3 3 0 01-4.2-4.2L8 3.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>${files.length > 1 ? `<span class="fold-clip-n">${files.length}</span>` : ""}</span>`;
}

function rowFilesHtml(owner) {
  if (!owner || !owner.files.length) return "";
  const more = owner.files.length - 1;
  const extra = more > 0
    ? `<button type="button" class="file-more" data-file-more="1" data-file-msg="${esc(owner.message.id)}" title="${more} more">+${more}</button>`
    : "";
  return `<span class="row-files">${fileChipButton(owner.files[0], owner.message.id, true)}${extra}</span>`;
}

// Meeting invites, updates and cancellations: the Events filter.
function isInviteMessage(m) {
  return !!(m && (m.invite || m.liveInvite || m.meeting));
}

// An @ on mail that mentions you: a conversation has it when any of it does.
function mentionMark(list) {
  return list.some(mentionsMe) ? `<span class="mention-mark" title="Mentions you" aria-label="Mentions you">@</span>` : "";
}

function importanceMark(m) {
  if (m.importance === "high") return `<span class="imp-high" title="High importance" aria-label="High importance">!</span>`;
  if (m.importance === "low") return `<span class="imp-low" title="Low importance" aria-label="Low importance">↓</span>`;
  return "";
}

function thumbCard(img, messageId) {
  return `<button type="button" class="file-thumb" data-open-mail-file="1" data-file-msg="${esc(messageId)}" data-file-id="${esc(img.id)}" data-file-name="${esc(img.name)}" data-file-unknown="0" title="${esc(img.name)}"><img src="${img.url}" alt="${esc(img.name)}"><span class="file-thumb-name">${esc(img.name)}</span></button>`;
}

function messageFileRow(m) {
  // Pictures as thumbnails (2026-10-23), the other files as chips.
  const thumbs = thumbnailImages(m);
  const thumbIds = new Set(thumbs.map(t => t.id));
  const files = messageFiles(m).filter(file => !thumbIds.has(file.id));
  const thumbRow = thumbs.length ? `<div class="mail-thumbs">${thumbs.map(t => thumbCard(t, m.id)).join("")}</div>` : "";
  if (files.length || thumbs.length) {
    return `<div class="mail-attach">${thumbRow}<div class="mail-files">${files.map(file => fileChipButton(file, m.id, false)).join("")}</div><div class="file-downloads"><button type="button" class="linkish" data-download-pick="${esc(m.id)}">Download</button><button type="button" class="linkish" data-download-all="${esc(m.id)}">Download all</button></div></div>`;
  }
  if (m.hasAttachment) return `<div class="mail-files">${fileChipButton({ name: "Attachment", id: "", type: "", size: 0, unknown: true }, m.id, false)}</div>`;
  return "";
}

const searchMonthNumbers = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
};

function searchDayIso(year, month, day) {
  const date = new Date(Number(year), month - 1, day);
  if (date.getFullYear() !== Number(year) || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
  return year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}

function searchYearFor(month, day) {
  const today = todayDate();
  let year = today.getFullYear();
  const candidate = new Date(year, month - 1, day);
  if (candidate.getMonth() !== month - 1 || candidate.getDate() !== day) return "";
  if (candidate > today) year -= 1;
  const iso = searchDayIso(String(year), month, day);
  return iso ? String(year) : "";
}

function searchDateOrder(first, second) {
  if (first > 12 && second <= 12) return { month: second, day: first };
  if (second > 12 && first <= 12) return { month: first, day: second };
  if (first > 12 || second > 12) return null;
  const american = String(navigator.language || "").toLowerCase().startsWith("en-us");
  return american ? { month: first, day: second } : { month: second, day: first };
}

function searchQueryParts(raw) {
  const text = String(raw || "");
  const hits = [];
  const addHit = (iso, start, end) => {
    if (!iso) return;
    hits.push({ iso, start, end });
  };
  const numeric = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
  let match;
  while ((match = numeric.exec(text))) {
    const order = searchDateOrder(Number(match[1]), Number(match[2]));
    if (!order) continue;
    let year = match[3] || "";
    if (year.length === 2) year = String(2000 + Number(year));
    if (!year) year = searchYearFor(order.month, order.day);
    addHit(searchDayIso(year, order.month, order.day), match.index, match.index + match[0].length);
  }
  const monthWord = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
  const named = new RegExp("\\b(" + monthWord + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b", "gi");
  while ((match = named.exec(text))) {
    const month = searchMonthNumbers[match[1].toLowerCase()];
    const day = Number(match[2]);
    const year = match[3] || searchYearFor(month, day);
    addHit(searchDayIso(year, month, day), match.index, match.index + match[0].length);
  }
  const dayFirst = new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(" + monthWord + ")(?:\\s+(\\d{4}))?\\b", "gi");
  while ((match = dayFirst.exec(text))) {
    const month = searchMonthNumbers[match[2].toLowerCase()];
    const day = Number(match[1]);
    const year = match[3] || searchYearFor(month, day);
    addHit(searchDayIso(year, month, day), match.index, match.index + match[0].length);
  }
  hits.sort((a, b) => b.start - a.start);
  let cleaned = text;
  let cursor = text.length;
  const days = [];
  hits.forEach(hit => {
    if (hit.end > cursor) return;
    cleaned = cleaned.slice(0, hit.start) + " " + cleaned.slice(hit.end);
    cursor = hit.start;
    days.push(hit.iso);
  });
  const phrases = [];
  cleaned = cleaned.replace(/"([^"]+)"/g, (_, inner) => {
    const phrase = inner.trim().toLowerCase();
    if (phrase) phrases.push(phrase);
    return " ";
  });
  const words = [];
  cleaned.toLowerCase().split(/[^a-z0-9@.+']+/).forEach(word => {
    if (word) words.push(word);
  });
  return {
    words,
    phrases,
    from: days.length ? days.reduce((a, b) => a < b ? a : b) : "",
    to: days.length ? days.reduce((a, b) => a > b ? a : b) : ""
  };
}

let searchPartsKey = "";
let searchPartsCache = null;

function currentSearchParts() {
  const key = [query, searchFrom, searchTo].join("\n");
  if (searchPartsCache && searchPartsKey === key) return searchPartsCache;
  const parsed = searchQueryParts(query);
  let from = searchFrom;
  let to = searchTo;
  if (parsed.from && (!from || parsed.from > from)) from = parsed.from;
  if (parsed.to && (!to || parsed.to < to)) to = parsed.to;
  searchPartsKey = key;
  searchPartsCache = {
    words: parsed.words,
    phrases: parsed.phrases,
    from,
    to,
    queryFrom: parsed.from,
    queryTo: parsed.to
  };
  return searchPartsCache;
}

function kqlDay(iso) {
  const [year, month, day] = String(iso || "").split("-");
  if (!year || !month || !day) return "";
  return month + "/" + day + "/" + year;
}

function serverSearchQuery() {
  const parts = currentSearchParts();
  const bits = [];
  if (parts.words.length) bits.push(parts.words.join(" "));
  parts.phrases.forEach(phrase => bits.push('"' + phrase + '"'));
  const start = kqlDay(parts.queryFrom);
  const end = kqlDay(parts.queryTo);
  if (start && start === end) bits.push("received:" + start);
  else {
    if (start) bits.push("received>=" + start);
    if (end) bits.push("received<=" + end);
  }
  return bits.join(" AND ");
}

function searchHaystack(m) {
  const people = [];
  ["toPeople", "ccPeople", "bccPeople"].forEach(key => {
    (m[key] || []).forEach(person => {
      if (!person) return;
      people.push(person.name || "", person.email || "");
    });
  });
  const body = String(m.bodyHtml || m.body || "").replace(/<[^>]+>/g, " ");
  const acct = accounts[m.account];
  return [
    m.from, m.email, m.to, m.toName, m.cc, m.bcc, people.join(" "),
    m.subject, m.preview, body, attachmentNames(m), acct ? acct.name : ""
  ].join(" ").toLowerCase();
}

function messageMatchesText(m, parts) {
  if (m.searchOnly) return true;
  const hay = searchHaystack(m);
  if (parts.phrases.some(phrase => !hay.includes(phrase))) return false;
  if (parts.words.some(word => !hay.includes(word))) return false;
  return true;
}

function inSearchScope(m) {
  if (m.searchOnly && !query.trim()) return false;
  const acct = searchAccount || account;
  const range = currentSearchParts();
  if (!accountInProfile(m.account)) return false;
  if (searchScope !== "all" && messageBox(m) !== box && !(isTaskBox(box) && !searchActive() && inTaskBox(m, box))) return false;
  if (acct !== "all" && m.account !== acct) return false;
  if (range.from && m.date < range.from) return false;
  if (range.to && m.date > range.to) return false;
  return true;
}

// The list keeps a window of the newest mail. Older rows stay in SQLite until
// the reader reaches the bottom or opens Older mail. Search asks SQLite for one page.
const MAIL_PAGE_SIZE = 100;
const folderPage = new Map();
const searchFoldersLoaded = new Set();
let fillingShort = false;

function asMailPayload(raw) {
  if (Array.isArray(raw)) return { messages: raw, removed: [], merged: false, more: false };
  const obj = raw && typeof raw === "object" ? raw : {};
  return {
    messages: Array.isArray(obj.messages) ? obj.messages : [],
    removed: Array.isArray(obj.removed) ? obj.removed : [],
    merged: obj.merged === true,
    more: obj.more === true
  };
}

function oldestCursor(items) {
  let before = "";
  let beforeId = "";
  (items || []).forEach(item => {
    const received = String((item && item.received) || "");
    const id = String((item && item.id) || "");
    if (!received || !id) return;
    if (!before || received < before || (received === before && id < beforeId)) {
      before = received;
      beforeId = id;
    }
  });
  return { before, beforeId };
}

function pageState(accountId, boxKey) {
  return folderPage.get(folderMark(accountId, boxKey)) || null;
}

function rememberFolderPage(accountId, boxKey, items, more) {
  const cursor = oldestCursor(items);
  folderPage.set(folderMark(accountId, boxKey), {
    before: cursor.before,
    beforeId: cursor.beforeId,
    more: !!more && !!cursor.before,
    loading: false
  });
}

function cursorIsOlder(nextBefore, nextId, prevBefore, prevId) {
  if (!nextBefore) return false;
  if (!prevBefore) return true;
  if (nextBefore !== prevBefore) return nextBefore < prevBefore;
  return String(nextId || "") < String(prevId || "");
}

// Messages past the loaded cursor stay in memory for search, and out of the list.
function inLoadedWindow(m) {
  if (!m || m.pendingSend || m.searchOnly || m.linkOnly) return true;
  if (searchActive()) return true;
  const state = pageState(m.account, messageBox(m));
  if (!state || !state.before) return true;
  const received = String(m.received || "");
  if (!received) return true;
  if (received > state.before) return true;
  if (received === state.before && String(m.id || "") >= String(state.beforeId || "")) return true;
  return false;
}

// Mail read while the Unread filter is on stays listed, as in Outlook,
// until the filter, folder, account or profile changes (2026-10-26): a message you
// open, or mark read, does not vanish from under you. (var: render can run
// before this line has.)
var keptRead = null;
function keptReadIds() {
  const key = [activeProfile, account, box, mailFilter].join("\n");
  if (!keptRead || keptRead.key !== key) keptRead = { key, ids: new Set() };
  return keptRead.ids;
}

function searchHitKey(accountId, id) {
  return accountId + "\n" + id;
}

function filtered() {
  const q = query.trim().toLowerCase();
  const parts = currentSearchParts();
  const cache = searchFromCache && inDesktop() && searchActive();
  const scoped = messages.filter(m => {
    if (!inSearchScope(m)) return false;
    if (cache) {
      if (m.searchOnly) return true;
      return searchResultIds.has(searchHitKey(m.account, m.id));
    }
    // Flagged and Snoozed span every folder and date (#135).
    return (isTaskBox(box) && !searchActive()) || inLoadedWindow(m);
  });
  const threadHasFile = new Map();
  scoped.forEach(m => {
    threadHasFile.set(m.thread, threadHasFile.get(m.thread) || messageHasFile(m));
  });
  return scoped.filter(m => {
    const hit = cache && searchResultIds.has(searchHitKey(m.account, m.id));
    if (!hit) {
      if (searchFiles === "yes" && !threadHasFile.get(m.thread)) return false;
      if (searchFiles === "no" && threadHasFile.get(m.thread)) return false;
    }
    if (mailFilter === "unread" && !m.unread && !keptReadIds().has(m.id)) return false;
    // Unread across all folders means new mail: the inboxes, not mail that
    // was filed, sent, binned or caught as junk.
    if (mailFilter === "unread" && searchScope === "all" && messageBox(m) !== "inbox") return false;
    if (mailFilter === "read" && m.unread) return false;
    if (mailFilter === "flagged" && !m.flagged) return false;
    if (mailFilter === "events" && !isInviteMessage(m)) return false;
    if (mailFilter === "mentions" && !mentionsMe(m)) return false;
    if (hit) return true;
    if (!q) return true;
    return messageMatchesText(m, parts);
  });
}

function cleanSubject(s) {
  let out = String(s).trim();
  let prev;
  do {
    prev = out;
    out = out.replace(/^(re|fwd|fw):\s*/i, "");
  } while (out !== prev);
  return out;
}

const expanded = new Set();
const folded = new Set();
const openThreads = new Set();
const collapsedMailGroups = new Set();
// The message last selected when the list was drawn: a new selection inside
// a folded group unfolds it (#199).
let listGroupSeen = null;
let pinnedOrder = [];

// Folded list groups are kept between runs (#199), except the weekday ones,
// whose ids name a date and would only pile up.
const LIST_FOLDED_KEY = "mailroom-list-folded";
function loadListFolded() {
  try {
    const ids = JSON.parse(localStorage.getItem(LIST_FOLDED_KEY) || "[]");
    if (Array.isArray(ids)) ids.forEach(id => { if (typeof id === "string" && id) collapsedMailGroups.add(id); });
  } catch (e) {}
}
function rememberListFolded() {
  const ids = [...collapsedMailGroups].filter(id => !id.startsWith("day-"));
  try { localStorage.setItem(LIST_FOLDED_KEY, JSON.stringify(ids)); } catch (e) {}
}
function setMailGroupFolded(id, fold) {
  if (fold) collapsedMailGroups.add(id);
  else collapsedMailGroups.delete(id);
  rememberListFolded();
}
loadListFolded();

function loadPins() {
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-pins") || "[]");
    if (Array.isArray(parsed)) pinnedOrder = parsed.map(id => String(id || "")).filter(Boolean);
  } catch (e) {}
}

function rememberPins() {
  try { localStorage.setItem("mailroom-pins", JSON.stringify(pinnedOrder)); } catch (e) {}
}

loadPins();

function isPinned(threadId) {
  return pinnedOrder.includes(threadId);
}

function togglePin(threadId) {
  if (!threadId) return;
  if (isPinned(threadId)) pinnedOrder = pinnedOrder.filter(id => id !== threadId);
  else pinnedOrder.unshift(threadId);
  rememberPins();
  toast(isPinned(threadId) ? "Pinned" : "Unpinned", { error: false });
  render();
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, count) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + count);
  return next;
}

function startOfWeek(date) {
  const day = startOfDay(date);
  const monday = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - monday);
  return day;
}

function messageDay(m) {
  if (m.date && /^\d{4}-\d{2}-\d{2}$/.test(m.date)) {
    const parts = m.date.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  const stamp = Number(m.seq) || 0;
  if (stamp > 0) {
    const date = new Date(stamp);
    if (!Number.isNaN(date.getTime())) return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }
  return startOfDay(todayDate());
}

function mailGroupFor(m) {
  const day = startOfDay(messageDay(m));
  const now = startOfDay(todayDate());
  const diff = Math.round((now.getTime() - day.getTime()) / 86400000);
  if (diff < 0) return { id: "later", label: "Later" };
  if (diff === 0) return { id: "today", label: "Today" };
  if (diff === 1) return { id: "yesterday", label: "Yesterday" };
  const week = startOfWeek(now);
  if (day >= week) {
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return { id: "day-" + day.getFullYear() + "-" + (day.getMonth() + 1) + "-" + day.getDate(), label: names[day.getDay()] };
  }
  if (day >= addDays(week, -7)) return { id: "last-week", label: "Last week" };
  if (day >= addDays(week, -14)) return { id: "two-weeks", label: "Two weeks ago" };
  if (day >= addDays(week, -21)) return { id: "three-weeks", label: "Three weeks ago" };
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (day >= monthStart) return { id: "earlier-month", label: "Earlier this month" };
  if (day >= lastMonthStart) return { id: "last-month", label: "Last month" };
  return { id: "older", label: "Older" };
}

// ---- Sort the message list (#121), as Outlook's Sort by does ----
// Each folder kind keeps its own choice. `reverse` flips the key's natural
// order: newest, A to Z, largest, high first, soonest due, with files first.
// Pinned mail and top results stay on top whatever the sort.
const SORT_KEYS = {
  date: { label: "Date", ways: ["Newest on top", "Oldest on top"] },
  from: { label: "From", ways: ["A to Z", "Z to A"] },
  subject: { label: "Subject", ways: ["A to Z", "Z to A"] },
  size: { label: "Size", ways: ["Largest on top", "Smallest on top"] },
  importance: { label: "Importance", ways: ["High on top", "Low on top"] },
  due: { label: "Flag due date", ways: ["Soonest on top", "Latest on top"] },
  files: { label: "Attachments", ways: ["With attachments on top", "Without on top"] }
};
// A Map, not an object: a folder key comes from the server or the address,
// and one named __proto__ must not reach the object's prototype.
const listSorts = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("mailroom-list-sort") || "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return new Map();
    return new Map(Object.entries(saved).filter(([, v]) => v && typeof v === "object" && isSortKey(v.by)));
  } catch (e) { return new Map(); }
})();

function isSortKey(by) {
  return typeof by === "string" && Object.prototype.hasOwnProperty.call(SORT_KEYS, by);
}
const sizesAsked = new Set();

function listSort() {
  const saved = listSorts.get(box);
  const by = saved && isSortKey(saved.by) ? saved.by : "date";
  return { by, reverse: !!(saved && saved.reverse) };
}

function setListSort(by, reverse) {
  if (!isSortKey(by)) return;
  if (by === "date" && !reverse) listSorts.delete(box);
  else listSorts.set(box, { by, reverse: !!reverse });
  try { localStorage.setItem("mailroom-list-sort", JSON.stringify(Object.fromEntries(listSorts))); } catch (e) {}
  if (by === "size") askSizes();
  render();
}

function sortLabel(sort) {
  return "Sorted by " + SORT_KEYS[sort.by].label + ", " + SORT_KEYS[sort.by].ways[sort.reverse ? 1 : 0].toLowerCase();
}

// Sizes are not part of the sync; sorting by size asks for them once per
// folder and session, and the list redraws as they come.
function askSizes() {
  if (!inDesktop() || listSort().by !== "size" || searchActive() || (isCategoryBox(box) || isTaskBox(box)) || isSearchBox(box)) return;
  const ids = account === "all" ? profileAccountIds() : [account];
  ids.forEach(async id => {
    const acct = accounts[id];
    const folder = acct && (acct.liveFolders || []).find(item => item.key === box);
    const folderId = graphFolderId(folder);
    const mark = id + "\n" + box;
    if (!acct || !acct.signedIn || !acct.email || !folderId || sizesAsked.has(mark)) return;
    sizesAsked.add(mark);
    try {
      const pairs = await tauriInvoke("fetch_sizes", { email: acct.email, folderId, folder_id: folderId });
      const sizes = new Map((Array.isArray(pairs) ? pairs : []).map(pair => [String(pair[0]), Number(pair[1]) || 0]));
      if (!sizes.size) return;
      messages.forEach(m => { if (m.account === id && sizes.has(m.id)) m.size = sizes.get(m.id); });
      if (view === "mail" && box === folder.key) renderList();
    } catch (err) {
      sizesAsked.delete(mark);
    }
  });
}

function sortSubject(conv, head) {
  return cleanSubject(conv.topic || head.subject || "").replace(/^\s*((re|fw|fwd|aw|wg|sv)\s*:\s*)+/i, "").trim();
}

// The value a conversation sorts by. Missing values (no size yet, no due
// date) are null and always go last.
function sortValue(by, conv, head, shown) {
  if (by === "from") return String(head.from || head.email || "").trim().toLowerCase() || null;
  if (by === "subject") return sortSubject(conv, head).toLowerCase() || null;
  if (by === "size") { const n = Math.max(0, ...shown.map(m => m.size || 0)); return n > 0 ? n : null; }
  if (by === "importance") return shown.some(m => m.importance === "high") ? 2 : shown.some(m => m.importance === "low") ? 0 : 1;
  if (by === "due") { const days = shown.filter(m => m.flagged && m.due).map(m => m.due).sort(); return days[0] || null; }
  if (by === "files") return shown.some(m => m.hasAttachment) ? 1 : 0;
  return null;
}

function compareSortValues(by, a, b, reverse) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  // Natural order: text A to Z and due dates soonest first; numbers largest first.
  const ascending = by === "from" || by === "subject" || by === "due";
  let n = typeof a === "string" ? a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) : a - b;
  if (!ascending) n = -n;
  return reverse ? -n : n;
}

const SIZE_BANDS = [
  [5 * 1024 * 1024, "enormous", "Enormous (over 5 MB)"],
  [1024 * 1024, "huge", "Huge (1 to 5 MB)"],
  [500 * 1024, "very-large", "Very large (500 KB to 1 MB)"],
  [100 * 1024, "large", "Large (100 to 500 KB)"],
  [25 * 1024, "medium", "Medium (25 to 100 KB)"],
  [10 * 1024, "small", "Small (10 to 25 KB)"],
  [0, "tiny", "Tiny (under 10 KB)"]
];

function sortGroupFor(by, value, head) {
  if (by === "from" || by === "subject") {
    const first = (value || "").charAt(0).toUpperCase();
    const letter = /\p{L}/u.test(first) ? first : "#";
    return { id: "sort-" + by + "-" + letter, label: letter === "#" ? "Other" : letter };
  }
  if (by === "size") {
    if (value === null) return { id: "sort-size-unknown", label: "Size not known yet" };
    const band = SIZE_BANDS.find(item => value > item[0]) || SIZE_BANDS[SIZE_BANDS.length - 1];
    return { id: "sort-size-" + band[1], label: band[2] };
  }
  if (by === "importance") return value === 2 ? { id: "sort-imp-high", label: "High importance" } : value === 0 ? { id: "sort-imp-low", label: "Low importance" } : { id: "sort-imp-normal", label: "Normal importance" };
  if (by === "files") return value ? { id: "sort-files-yes", label: "With attachments" } : { id: "sort-files-no", label: "Without attachments" };
  if (by === "due") {
    if (value === null) return head && head.flagged ? { id: "sort-due-none", label: "No due date" } : { id: "sort-due-unflagged", label: "Not flagged" };
    const today = localDayKey(todayDate());
    const tomorrow = localDayKey(addDays(todayDate(), 1));
    const weekEnd = localDayKey(addDays(startOfWeek(todayDate()), 7));
    if (value < today) return { id: "sort-due-overdue", label: "Overdue" };
    if (value === today) return { id: "sort-due-today", label: "Due today" };
    if (value === tomorrow) return { id: "sort-due-tomorrow", label: "Due tomorrow" };
    if (value < weekEnd) return { id: "sort-due-week", label: "Due this week" };
    return { id: "sort-due-later", label: "Due later" };
  }
  return mailGroupFor(head);
}

function localDayKey(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// What the row shows where the time goes, when sorting by size or due date:
// Outlook's extra column.
function sortWhen(by, m, shown) {
  if (by === "size") { const n = Math.max(0, ...(shown || [m]).map(x => x.size || 0)); return n ? fileSizeLabel(n) : ""; }
  if (by === "due") {
    const day = (shown || [m]).filter(x => x.flagged && x.due).map(x => x.due).sort()[0];
    if (!day) return "";
    const [y, mo, d] = day.split("-").map(Number);
    return "Due " + new Date(y, mo - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  }
  return "";
}

function showSortMenu(x, y) {
  const sort = listSort();
  const menu = document.getElementById("row-menu");
  const keys = Object.entries(SORT_KEYS).map(([key, item]) =>
    `<button type="button" role="menuitemradio" aria-checked="${sort.by === key}" data-sort="${key}">${esc(item.label)}</button>`).join("");
  const ways = SORT_KEYS[sort.by].ways.map((label, i) =>
    `<button type="button" role="menuitemradio" aria-checked="${sort.reverse === (i === 1)}" data-sort-way="${i}">${esc(label)}</button>`).join("");
  menu.innerHTML = keys + `<div class="menu-rule"></div>` + ways;
  menu.dataset.id = "";
  menu.dataset.kind = "";
  menu.dataset.child = "";
  menu.dataset.menu = "sort";
  menu.setAttribute("aria-label", "Sort by");
  placeMenu(menu, x, y);
}

function paintSortButton() {
  const btn = document.getElementById("list-sort");
  if (!btn) return;
  const sort = listSort();
  const label = sortLabel(sort);
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.classList.toggle("on", sort.by !== "date" || sort.reverse);
}

// ---- Focused Inbox (2026-10-23): Microsoft sorts the Inbox into Focused
// and Other; Mailroom shows the two as tabs, as Outlook does. A message it
// hasn't sorted counts as Focused. Off in Settings > Mail.
let focusedInbox = (() => { try { return localStorage.getItem("mailroom-focused") !== "off"; } catch (e) { return true; } })();
let focusTab = "focused";
const focusOf = m => (m && m.focus === "other" ? "other" : "focused");
function focusApplies() {
  return focusedInbox && box === "inbox" && !searchActive();
}

function paintFocusTabs() {
  const tabs = document.getElementById("focus-tabs");
  if (!tabs) return;
  tabs.hidden = !focusApplies();
  if (tabs.hidden) return;
  tabs.querySelectorAll("[data-focus-tab]").forEach(btn => btn.setAttribute("aria-selected", btn.dataset.focusTab === focusTab ? "true" : "false"));
  const unreadOther = messages.filter(m => messageBox(m) === "inbox" && messageInAccountView(account, m.account) && m.unread && focusOf(m) === "other" && inLoadedWindow(m)).length;
  const count = document.getElementById("focus-other-count");
  if (count) count.textContent = unreadOther ? " " + unreadOther : "";
}

async function moveFocus(list, to, always) {
  const live = list.filter(m => serverMessage(m) && messageBox(m) === "inbox");
  if (!live.length) return;
  const before = live.map(m => m.focus);
  live.forEach(m => { m.focus = to; });
  invalidateConversations();
  render();
  const label = to === "other" ? "Other" : "Focused";
  const byAccount = new Map();
  live.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
  try {
    for (const [acctId, items] of byAccount) {
      const sender = always ? String(items[0].email || "").toLowerCase() : "";
      await tauriInvoke("set_focus", { email: accounts[acctId].email, messageIds: items.map(m => m.id), message_ids: items.map(m => m.id), focus: to, alwaysSender: sender, always_sender: sender });
      if (always && sender) messages.forEach(m => { if (m.account === acctId && messageBox(m) === "inbox" && String(m.email || "").toLowerCase() === sender) m.focus = to; });
    }
    invalidateConversations();
    toast(always ? "Mail from " + (live[0].from || live[0].email) + " goes to " + label + " from now on." : "Moved to " + label + ".", { error: false });
    render();
  } catch (err) {
    live.forEach((m, i) => { m.focus = before[i]; });
    invalidateConversations();
    render();
    toast(String(err && err.message || err || "That didn't move."), { error: true });
  }
}

const savedSearchHits = new Map();
// The grouped list is kept between paints, and trusted only where nothing
// about the mail can have changed: a scroll, and choosing a message. Every
// other paint of the list groups it again (renderList), so a change to a
// message needs a render after it and nothing more. invalidateConversations
// is for a change that is read before the next render.
let convCache = null;
let convCacheKey = "";
let listKeepsGroups = false;

// Choosing a message changes no mail: the render it asks for keeps the
// grouped list. Only that one render, and only if nothing let go of the
// list meanwhile.
function withSameGroups(run) {
  listKeepsGroups = true;
  try {
    return run();
  } finally {
    listKeepsGroups = false;
  }
}

// Mail changed where no render follows, such as an invite found while a
// message is read: group again, and paint the list soon.
let mailChangedTimer = 0;
function touchMessages() {
  invalidateConversations();
  if (mailChangedTimer) return;
  mailChangedTimer = setTimeout(() => {
    mailChangedTimer = 0;
    if (view === "mail") renderList();
  }, 0);
}

function conversationKey() {
  let pages = "";
  folderPage.forEach((state, mark) => {
    pages += mark + "\n" + (state.before || "") + "\n" + (state.beforeId || "") + "\n" + (state.more ? "1" : "0") + "\n";
  });
  return listKey() + "\n--\n" + pages;
}

function invalidateConversations() {
  convCache = null;
  convCacheKey = "";
  threadIndex = null;
  if (listMemo) listMemo.conversations = null;
}

function conversations() {
  const key = conversationKey();
  if (listMemo && listMemo.conversations && listMemo.key === key) return listMemo.conversations;
  if (convCache && convCacheKey === key) return convCache;
  const list = groupedConversations();
  convCache = list;
  convCacheKey = key;
  if (listMemo) {
    listMemo.conversations = list;
    listMemo.key = key;
  }
  return list;
}

function groupedConversations() {
  const hits = filtered();
  const threads = new Set(hits.map(m => m.thread));
  const grouped = new Map();
  const active = searchActive() || !!mailFilter;
  const shadowed = shadowedServerDrafts();
  (active ? hits : messages).forEach(m => {
    if (!threads.has(m.thread)) return;
    if (m.live && shadowed.has(m.id)) return;
    if (!accountInProfile(m.account)) return;
    if (!active && !isTaskBox(box) && !inLoadedWindow(m)) return;
    if (!active) {
      if (isTaskBox(box)) {
        if (account !== "all" && m.account !== account) return;
        if (!inTaskBox(m, box)) return;
      } else if (isCategoryBox(box)) {
        if (account !== "all" && m.account !== account) return;
        if (!(m.categories || []).includes(categoryNameOf(box))) return;
        if (messageBox(m) === "drafts" || messageBox(m) === "outbox") return;
      } else if (isSearchBox(box)) {
        if (account !== "all" && m.account !== account) return;
        const hits = savedSearchHits.get(m.account + "\n" + box);
        if (hits) { if (!hits.has(m.id)) return; }
        else if (messageBox(m) !== box) return;
      } else {
        if (messageBox(m) !== box) return;
        if (account !== "all" && m.account !== account) return;
      }
    }
    if (!grouped.has(m.thread)) grouped.set(m.thread, []);
    grouped.get(m.thread).push(m);
  });
  const focus = focusApplies();
  return [...grouped.values()].map(list => {
    const ordered = list.slice().sort((a, b) => a.seq - b.seq);
    const latest = ordered[ordered.length - 1];
    return { id: latest.thread, messages: ordered, latest, topic: cleanSubject(latest.subject) };
  }).filter(c => !focus || focusOf(c.latest) === focusTab).sort((a, b) => b.latest.seq - a.latest.seq);
}

function conversationFor(id) {
  const msg = messageById(id);
  if (!msg) return null;
  const visible = conversations().find(c => c.id === msg.thread);
  if (visible) return visible;
  const list = messages.filter(m => m.thread === msg.thread && messageBox(m) === messageBox(msg) && accountInProfile(m.account));
  if (!list.some(m => m.id === msg.id)) return null;
  const ordered = list.slice().sort((a, b) => a.seq - b.seq);
  const latest = ordered[ordered.length - 1];
  return { id: latest.thread, messages: ordered, latest, topic: cleanSubject(latest.subject) };
}

// Painting the list asks the same questions of every conversation: which
// replies sit in Sent, which draft belongs to it. Asked one at a time, each
// answer reads every message, and sorting asks twice per comparison. While
// the list paints, the answers come from one pass instead.
let listMemo = null;
let threadIndex = null;

function withListMemo(run) {
  if (listMemo) return run();
  listMemo = { byThread: null, shadowed: null, summaries: new Map(), conversations: null };
  try {
    return run();
  } finally {
    listMemo = null;
  }
}

// Every message of a thread, in the order `messages` holds them.
function threadMessages(thread) {
  if (listMemo) {
    if (!listMemo.byThread) {
      const byThread = new Map();
      messages.forEach(m => {
        const list = byThread.get(m.thread);
        if (list) list.push(m);
        else byThread.set(m.thread, [m]);
      });
      listMemo.byThread = byThread;
    }
    return listMemo.byThread.get(thread) || [];
  }
  if (!threadIndex) {
    threadIndex = new Map();
    messages.forEach(m => {
      const list = threadIndex.get(m.thread);
      if (list) list.push(m);
      else threadIndex.set(m.thread, [m]);
    });
  }
  return threadIndex.get(thread) || [];
}

function sameThreadDraft(conv) {
  if (!conv) return null;
  const accountsInThread = new Set(conv.messages.map(m => m.account));
  let best = null;
  const shadowed = listMemo ? (listMemo.shadowed || (listMemo.shadowed = shadowedServerDrafts())) : shadowedServerDrafts();
  threadMessages(conv.id).forEach(m => {
    if (!m.draft || messageBox(m) !== "drafts") return;
    if (m.live && shadowed.has(m.id)) return;
    if (m.thread !== conv.id || !accountsInThread.has(m.account)) return;
    if (conv.messages.some(item => item.id === m.id)) return;
    if (!best || (m.seq || 0) > (best.seq || 0)) best = m;
  });
  return best;
}

// A conversation reaches across folders, as in Outlook: replies you sent sit
// in Sent Items, and the message you answered may be in the Inbox or filed
// away (2026-11-27: a forward opened from Sent showed without the invoice it
// forwarded). Deleted, junk, drafts and the Outbox stay out.
function threadJoins(m) {
  const where = messageBox(m);
  if (m.draft || where === "trash" || where === "drafts" || where === "outbox") return false;
  const kind = folderKind(where, m.account);
  return kind !== "junk" && kind !== "trash";
}

function threadElsewhere(conv) {
  if (!conv || !conv.latest) return [];
  const accountsInThread = new Set(conv.messages.map(m => m.account));
  const own = new Set(conv.messages.map(m => m.id));
  return threadMessages(conv.id).filter(m => m.thread === conv.id && accountsInThread.has(m.account) && !own.has(m.id) && !m.pendingSend && threadJoins(m));
}

// When each conversation last asked the server for its other messages.
// Opened again a minute later, or after you send, it asks again.
const threadFetched = new Map();
const THREAD_REFETCH_MS = 60000;

async function loadThread(conv) {
  if (!inDesktop() || !conv || !conv.latest) return;
  const accountId = conv.latest.account;
  const acct = accounts[accountId];
  const mark = accountId + "\n" + conv.id;
  const last = threadFetched.get(mark);
  if (!acct || !acct.signedIn || !conv.latest.live || (last && Date.now() - last < THREAD_REFETCH_MS)) return;
  threadFetched.set(mark, Date.now());
  try {
    const page = await tauriInvoke("conversation_mail", { email: acct.email, conversationId: conv.id, conversation_id: conv.id });
    const folders = acct.liveFolders || [];
    let added = false;
    ((page && page.messages) || []).forEach(item => {
      if (!item || !item.id || messages.some(m => m.id === item.id)) return;
      const parent = item.parentFolderId || item.parent_folder_id || "";
      const folder = folders.find(entry => entry.id === parent);
      if (!folder) return;
      const message = liveMessage(accountId, item, folder.key);
      message.threadOnly = true;
      if (!threadJoins(message)) return;
      messages.push(message);
      added = true;
    });
    // Microsoft's copy replaces the one kept here while it was sending.
    if (added) {
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (m.thread === conv.id && m.account === accountId && String(m.id).startsWith("out-") && messageBox(m) === "sent" && !m.pendingSend) messages.splice(i, 1);
      }
    }
    if (added && view === "mail" && conversationFor(selected) && conversationFor(selected).id === conv.id) renderReading();
  } catch (err) {
    threadFetched.delete(mark);
  }
}

function threadShown(conv) {
  const draft = sameThreadDraft(conv);
  const list = conv.messages.concat(threadElsewhere(conv), draft ? [draft] : []);
  list.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  return list;
}

function threadHead(conv) {
  const shown = threadShown(conv);
  return shown[shown.length - 1] || conv.latest;
}

function listSummary(conv) {
  const kept = listMemo && listMemo.summaries.get(conv);
  if (kept) return kept;
  const shown = threadShown(conv);
  const own = new Set(conv.messages.map(m => m.id));
  const summary = [...shown].reverse().find(m => own.has(m.id)) || shown[shown.length - 1];
  const listed = { shown, summary };
  if (listMemo) listMemo.summaries.set(conv, listed);
  return listed;
}

function draftState(draft) {
  return {
    draftId: draft.id,
    msgId: draft.replyTo || draft.id,
    to: draft.to || "",
    cc: draft.cc || "",
    bcc: draft.bcc || "",
    attachments: draft.attachments || [],
    from: draft.sendFrom ? fromKey(draft.account, draft.sendFrom) : draft.account,
    subject: subjectFieldValue(draft.subject),
    bodyHtml: draft.bodyHtml || "<p><br></p>",
    meeting: draft.meeting || null,
    compose: draft.compose || "",
    staged: draft.staged || {},
    serverDraftId: draft.live ? draft.id : (draft.serverDraftId || ""),
    serverDraftMode: draft.live ? "saved" : (draft.serverDraftMode || "")
  };
}

function searchSummary() {
  if (!searchActive()) return "";
  const bits = [];
  if (query.trim()) bits.push(query.trim());
  if (searchScope === "all") bits.push("All folders");
  if (searchAccount) bits.push(accounts[searchAccount].name);
  if (searchFiles === "yes") bits.push("Has attachments");
  if (searchFiles === "no") bits.push("No attachments");
  if (searchFrom && searchTo) bits.push(prettyDate(searchFrom) + " – " + prettyDate(searchTo));
  else if (searchFrom) bits.push("From " + prettyDate(searchFrom));
  else if (searchTo) bits.push("To " + prettyDate(searchTo));
  else if (query.trim()) {
    const parts = currentSearchParts();
    if (parts.queryFrom && parts.queryTo) {
      bits.push(parts.queryFrom === parts.queryTo
        ? prettyDate(parts.queryFrom)
        : prettyDate(parts.queryFrom) + " – " + prettyDate(parts.queryTo));
    }
  }
  return bits.join(" · ");
}

function accountsNeedingSignIn() {
  if (!inDesktop()) return [];
  const ids = account === "all" ? profileAccountIds() : (accountInProfile(account) ? [account] : []);
  if (!ids.length || ids.some(id => accounts[id] && accounts[id].signedIn)) return [];
  return ids.filter(id => accounts[id] && !accounts[id].signedIn);
}

let deeperSerial = 0;
let deeper = { key: "", next: {}, exhausted: false, busy: false, ran: false };

function deeperPrompt(state) {
  if (state.busy) return { text: "Searching the server…", button: "" };
  if (state.ran && state.exhausted) return { text: "No more messages on the server.", button: "" };
  if (state.ran) return { text: "Showing mail from the server.", button: "Search deeper" };
  return { text: "Showing mail already on this computer.", button: "Search deeper" };
}

function syncDeeperKey() {
  const key = [query.trim(), searchScope, searchAccount || "", account, searchScope === "all" ? "*" : box, searchFiles, searchFrom, searchTo].join("\n");
  if (deeper.key === key) return;
  deeperSerial += 1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].searchOnly) messages.splice(i, 1);
  }
  deeper = { key, next: {}, exhausted: false, busy: false, ran: false };
}

function deeperTargets() {
  if (!inDesktop() || !query.trim()) return [];
  const ids = searchAccount ? (accountInProfile(searchAccount) ? [searchAccount] : []) : (account === "all" ? profileAccountIds() : (accountInProfile(account) ? [account] : []));
  const targets = [];
  ids.forEach(id => {
    const acct = accounts[id];
    if (!acct || !acct.signedIn || !acct.email) return;
    let folderId = "";
    if (searchScope !== "all") {
      const folder = (acct.liveFolders || []).find(item => item.key === box);
      folderId = graphFolderId(folder);
      if (!folderId) return;
    }
    targets.push({ id, email: acct.email, folderId });
  });
  return targets;
}

function searchSaveTargets() {
  if (!inDesktop() || !query.trim()) return [];
  const ids = searchAccount ? (accountInProfile(searchAccount) ? [searchAccount] : []) : (account === "all" ? profileAccountIds() : (accountInProfile(account) ? [account] : []));
  return ids.filter(id => {
    const acct = accounts[id];
    return acct && acct.signedIn && acct.email && !isGoogleAccount(id);
  });
}

function deeperBarHtml() {
  const targets = deeperTargets();
  const canSave = searchSaveTargets().length > 0;
  if (!targets.length && !canSave) return "";
  const prompt = targets.length ? deeperPrompt(deeper) : { text: "Save this search as a folder.", button: "" };
  const button = prompt.button
    ? `<button type="button" id="search-deeper"${deeper.busy ? " disabled" : ""}>${esc(prompt.button)}</button>`
    : "";
  const save = canSave ? `<button type="button" id="save-search">Save this search</button>` : "";
  return `<div class="deeper" id="search-deeper-bar"><p>${esc(prompt.text)}</p>${button}${save}</div>`;
}

function paintDeeper() {
  const old = document.getElementById("search-deeper-bar");
  if (old) old.remove();
  const html = deeperBarHtml();
  if (!html) return;
  const summary = document.getElementById("search-summary");
  if (summary) summary.insertAdjacentHTML("afterend", html);
  const btn = document.getElementById("search-deeper");
  if (btn) btn.onclick = () => searchDeeper();
  const save = document.getElementById("save-search");
  if (save) save.onclick = () => saveThisSearch();
}

function searchSourceIds(acct) {
  const folders = (acct && acct.liveFolders) || [];
  if (searchScope !== "all") {
    const folder = folders.find(item => item.key === box);
    const id = graphFolderId(folder);
    return id ? [id] : [];
  }
  return folders.filter(item => item.id && (!item.parentId || !item.depth)).map(item => item.id).slice(0, 40);
}

async function saveThisSearch() {
  const text = query.trim();
  const ids = searchSaveTargets();
  if (!text || !ids.length) return;
  const name = window.prompt("Name this search", text);
  if (!name || !name.trim()) return;
  let saved = 0;
  let problem = "";
  for (const id of ids) {
    const acct = accounts[id];
    const sources = searchSourceIds(acct);
    if (!sources.length) {
      problem = "Choose a folder to search.";
      continue;
    }
    try {
      await tauriInvoke("save_search_folder", {
        email: acct.email,
        name: name.trim(),
        query: text,
        sourceIds: sources,
        source_ids: sources
      });
      saved += 1;
      await loadSearchFolders(id);
    } catch (err) {
      problem = String(err && err.message || err || "The search could not be saved.");
    }
  }
  if (view === "mail") render();
  if (saved) toast(saved === 1 ? "Saved search folder" : "Saved " + saved + " search folders", { error: false });
  else if (problem) toast(problem, { error: true });
}

async function deleteSearchFolder(accountId, folder) {
  const acct = accounts[accountId];
  const item = searchFolderOf(accountId, folder);
  if (!acct || !acct.email || !item) return;
  try {
    await tauriInvoke("delete_search_folder", { email: acct.email, folderId: item.id, folder_id: item.id });
  } catch (err) {
    return toast(String(err && err.message || err || "The search folder could not be deleted."), { error: true });
  }
  savedSearchHits.delete(accountId + "\n" + item.key);
  if (account === accountId && box === item.key) {
    box = "inbox";
    folderPick = "folder";
  }
  const fav = favoriteIndex(accountId, item.key);
  if (fav >= 0) {
    favorites.splice(fav, 1);
    rememberFavorites();
  }
  await loadSearchFolders(accountId);
  if (view === "mail") render();
  toast("Deleted search folder", { error: false });
}

function addDeeperMessages(accountId, items) {
  (items || []).forEach(item => {
    if (!item || !item.id || messages.some(message => message.id === item.id)) return;
    const parent = item.parentFolderId || item.parent_folder_id || "";
    const folders = (accounts[accountId] && accounts[accountId].liveFolders) || [];
    const found = folders.find(folder => folder.id === parent);
    const boxKey = found ? found.key : (searchScope === "all" ? (parent || "inbox") : box);
    const message = liveMessage(accountId, item, boxKey);
    message.searchOnly = true;
    messages.push(message);
  });
}

async function searchDeeper() {
  const q = serverSearchQuery();
  const targets = deeperTargets().filter(target => !deeper.ran || deeper.next[target.id]);
  if (!q || !targets.length || deeper.busy || deeper.exhausted) return;
  const serial = ++deeperSerial;
  deeper.busy = true;
  renderList();
  let anyNext = false;
  try {
    for (const target of targets) {
      const page = await tauriInvoke("search_mail", {
        email: target.email,
        query: q,
        folderId: target.folderId,
        folder_id: target.folderId,
        from: searchFrom,
        to: searchTo,
        files: searchFiles,
        nextLink: deeper.next[target.id] || "",
        next_link: deeper.next[target.id] || ""
      });
      if (serial !== deeperSerial) return;
      addDeeperMessages(target.id, page && page.messages);
      const next = String((page && (page.nextLink || page.next_link)) || "");
      if (next) {
        deeper.next[target.id] = next;
        anyNext = true;
      } else {
        delete deeper.next[target.id];
      }
    }
    if (serial !== deeperSerial) return;
    deeper.ran = true;
    deeper.exhausted = !anyNext;
  } catch (err) {
    if (serial !== deeperSerial) return;
    toast(String((err && (err.message || err)) || "The server search did not finish."), { error: true });
  } finally {
    if (serial === deeperSerial) {
      deeper.busy = false;
      if (view === "mail") render();
    }
  }
}

function listHeading() {
  if (searchActive()) return "Search results";
  if (isTaskBox(box)) return TASK_BOX_NAMES[box];
  const acct = accounts[account];
  if (isCategoryBox(box)) {
    const name = categoryNameOf(box);
    if (!acct || account === "all") return name;
    return acct.name + " " + name;
  }
  if (isSearchBox(box)) {
    const name = boxLabel(box, account);
    if (!acct || account === "all") return name;
    return acct.name + " " + name;
  }
  const label = boxLabel(box, account);
  if (!profileAccountIds().length) return profileLabel(activeProfile);
  if (account === "all" && box === "inbox") return "All inboxes";
  if (account === "all" || !acct) return label;
  // The account's name, then the folder as the server names it: "Timberworks Inbox".
  return acct.name + " " + label;
}

function moreListMail() {
  if (view !== "mail" || !inDesktop()) return false;
  if (searchActive()) return !!(searchFromCache && searchCursor.more);
  const ids = account === "all" ? profileAccountIds() : (accountInProfile(account) ? [account] : []);
  return ids.some(id => {
    const state = pageState(id, box);
    return !!(state && state.more && state.before);
  });
}

// ---- Top results (2026-11-09, Outlook web watch) ----
// Outlook puts a few relevant matches above the date-ordered results. This
// is the local version, so it works for every account: a match scores for
// the words being in its subject or sender, a sender you have written to, a
// thread you flagged or replied in, and being recent. The best few, if they
// score well enough, lead the list under "Top results".
const TOP_RESULTS = 3;
const TOP_RESULTS_MIN_LIST = 6;
const TOP_RESULTS_MIN_SCORE = 4;
let writtenToCache = { key: "", set: new Set() };

function writtenToAddresses() {
  const key = messages.length + ":" + (messages.length ? messages[messages.length - 1].id : "");
  if (writtenToCache.key === key) return writtenToCache.set;
  const set = new Set();
  messages.forEach(m => {
    if (messageBox(m) !== "sent") return;
    [m.to, m.cc].flat().forEach(raw => parseAddresses(raw).forEach(email => set.add(email.toLowerCase())));
  });
  writtenToCache = { key, set };
  return set;
}

function topResultScore(conv, terms, wrote, now) {
  const head = listSummary(conv).summary;
  const subject = String(conv.topic || head.subject || "").toLowerCase();
  const sender = (String(head.from || "") + " " + String(head.email || "")).toLowerCase();
  let score = 0;
  if (terms.every(t => subject.includes(t))) score += 3;
  else if (terms.some(t => subject.includes(t))) score += 1;
  if (terms.some(t => sender.includes(t))) score += 2;
  if (wrote.has(String(head.email || "").toLowerCase())) score += 3;
  if (conv.messages.some(m => m.flagged)) score += 2;
  if (conv.messages.some(m => messageBox(m) === "sent")) score += 2;
  const when = messageInstant(head);
  const days = when ? (now - when.getTime()) / 86400000 : Infinity;
  if (days <= 7) score += 2;
  else if (days <= 30) score += 1;
  return score;
}

// Ids of the conversations to lead with, best first. Only for a search
// with words in it and a list long enough for order to matter.
function topResultIds(items) {
  if (!query.trim() || items.length < TOP_RESULTS_MIN_LIST) return [];
  const parts = currentSearchParts();
  const terms = [...parts.words, ...parts.phrases];
  if (!terms.length) return [];
  const wrote = writtenToAddresses();
  const now = Date.now();
  return items.filter(c => !isPinned(c.id))
    .map(c => ({ id: c.id, score: topResultScore(c, terms, wrote, now), seq: listSummary(c).summary.seq || 0 }))
    .filter(x => x.score >= TOP_RESULTS_MIN_SCORE)
    .sort((a, b) => b.score - a.score || b.seq - a.seq)
    .slice(0, TOP_RESULTS)
    .map(x => x.id);
}

// Only the conversations near the part in view are drawn. A gap stands
// above and below them, and a scroll moves the window. Rows that have
// gone past are let go, so a long scroll does not keep every one.
const LIST_BATCH = 150;
const LIST_AHEAD = 1500; // px kept drawn past the part in view
const LIST_ROW = 92; // contain-intrinsic-size of a conversation, in styles.css
const LIST_GAPS = ["list-above", "list-hole", "list-rest"];
let listShownKey = "";
let listOrder = []; // every conversation in list order, drawn or not
let listPin = ""; // a thread the keys asked to draw, wherever the scroll is
let listPinnedPaint = false;
const listHeights = new Map();
let listGroupHeight = 0;
// What a row not yet measured is taken to be: the average of the rows last
// measured at this density. A card is taller than LIST_ROW, more so with a
// file under it, and the difference adds up over a long list.
let listRowGuess = { density: "", height: 0 };
let listPaintDay = "";

function listRowHeight() {
  return listRowGuess.height && listRowGuess.density === (document.body.dataset.density || "") ? listRowGuess.height : LIST_ROW;
}

// The day has turned since the list was painted: "Today" is yesterday now.
function listDayTurned() {
  return !!listPaintDay && listPaintDay !== new Date().toDateString();
}

// The first conversation in view and where it sits, so a paint that changes
// the heights above it can put it back where it was.
function listAnchor(listEl) {
  const box = listEl.getBoundingClientRect();
  for (const node of rows.children) {
    if (!node._listKey || !node._listKey.startsWith("conv\n")) continue;
    const at = node.getBoundingClientRect();
    if (at.bottom <= box.top || at.top >= box.bottom) continue;
    return { key: node._listKey, id: node._listKey.slice(5), top: at.top, offset: at.top - box.top };
  }
  return null;
}

function renderList() {
  const keep = listKeepsGroups;
  listKeepsGroups = false;
  if (!keep) invalidateConversations();
  withListMemo(paintList);
  if (!listPinnedPaint) drawMoreList();
}

// What the list is of. When that changes it starts from the top.
function listKey() {
  const sort = listSort();
  return [activeProfile, account, box, focusApplies() ? focusTab : "", mailFilter, sort.by, sort.reverse,
    query, searchScope, searchAccount, searchFiles, searchFrom, searchTo].join("\n");
}

// Where a window over `spans` covers `scroll` and one viewport, plus the
// rows kept drawn just outside it.
function listSlice(spans, scroll, view) {
  const n = spans.length;
  const prefix = new Array(n + 1);
  prefix[0] = 0;
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + spans[i].heading + spans[i].body;
  const top = Math.max(0, scroll - LIST_AHEAD);
  const bottom = scroll + Math.max(view, 1) + LIST_AHEAD;
  let from = 0;
  while (from < n && prefix[from + 1] <= top) from++;
  let to = from;
  while (to < n && prefix[to] < bottom) to++;
  if (to === from && n) to = Math.min(n, from + 1);
  return { from, to };
}

function drawMoreList() {
  const listEl = document.querySelector(".list");
  if (!listEl || !listEl.clientHeight) return;
  for (let i = 0; i < 3; i++) {
    const box = listEl.getBoundingClientRect();
    // A gap in view is rows not drawn: above the drawn ones, below them, or
    // between them and the open message, which is drawn wherever it is.
    const inView = LIST_GAPS.some(id => {
      const gap = document.getElementById(id);
      if (!gap) return false;
      const at = gap.getBoundingClientRect();
      return at.bottom > box.top + 40 && at.top < box.bottom - 40;
    });
    if (!inView) return;
    withListMemo(paintList);
  }
}

// The sticky date labels sit under the list header. Measuring it forces a
// layout, so it is measured only when the header's text or width changes.
let listHeadKey = "";
let listRowsBuilt = 0;
let listPartSalt = "";
const listPartHtml = new Map();

// What a drawn conversation is showing. The markup is kept until this
// changes, so a paint does not build every row again (#293).
function listPaintSalt(sort, mixed) {
  // Every address and the profile decide the External pill. Folder names
  // show only in a search of all folders. A row says whether it is picked
  // only while something is.
  const everywhere = searchScope === "all";
  const accts = Object.keys(accounts).map(id => {
    const acct = accounts[id] || {};
    const mine = (acct.emails || []).map(item => item.address || "").concat(acct.aliases || []).join(",");
    const names = everywhere ? (acct.liveFolders || []).concat(acct.searchFolders || []).map(item => (item.key || item.id || "") + "\t" + (item.name || "")).join(",") : "";
    return [id, acct.name || "", acct.cls || "", acct.email || "", acct.provider || "", accountProfile(id), mine, names].join("\n");
  }).join("\n");
  return [account, box, searchScope, sort.by, sort.reverse ? 1 : 0, mixed ? 1 : 0, picked.size ? 1 : 0, new Date().toDateString(), accts].join("\u0001");
}

function listMessageSig(m) {
  const files = messageFiles(m);
  return [
    m.id,
    m.seq || 0,
    m.unread ? 1 : 0,
    m.flagged ? 1 : 0,
    selected === m.id ? 1 : 0,
    m.pendingAction ? 1 : 0,
    m.pendingSend ? 1 : 0,
    m.draft ? 1 : 0,
    m.subject || "",
    m.preview || "",
    m.from || "",
    m.to || "",
    m.toName || "",
    m.time || "",
    m.flagNote || "",
    m.due || "",
    m.size || 0,
    m.importance || "",
    m.email || "",
    messageBox(m),
    mentionsMe(m) ? 1 : 0,
    (m.categories || []).map(name => name + "\t" + categoryColour(m.account, name)).join(","),
    files.map(f => [f.name, f.size, f.id, f.type].join("\t")).join(","),
    messageHasFile(m) ? 1 : 0,
    box === "task:snoozed" ? String(+snoozeWake(m) || 0) : ""
  ].join("\u0002");
}

function listConvSig(c, shown, head) {
  const bits = [head && head.id, openThreads.has(c.id) ? 1 : 0, picked.has(c.id) ? 1 : 0, isPinned(c.id) ? 1 : 0, c.topic || ""];
  for (let i = 0; i < shown.length; i++) bits.push(listMessageSig(shown[i]));
  return bits.join("\u0001");
}

function placeListHead() {
  const head = document.querySelector(".list-head");
  const list = document.querySelector(".list");
  if (!head || !list) return;
  const key = [
    list.clientWidth,
    document.body.dataset.density || "",
    document.documentElement.dataset.look || "",
    [...head.children].map(el => (el.hidden ? "0" : "1") + el.textContent).join("\n")
  ].join("\n");
  if (key === listHeadKey) return;
  listHeadKey = key;
  list.style.setProperty("--list-head-h", head.offsetHeight + "px");
}

function paintList() {
  const pinned = listPin;
  listPin = "";
  listPinnedPaint = false;
  const listEl = document.querySelector(".list");
  const key = listKey();
  const sameList = key === listShownKey;
  if (!sameList) listHeights.clear();
  listShownKey = key;
  const keepScroll = listEl && sameList ? listEl.scrollTop : 0;
  const anchor = keepScroll && !pinned ? listAnchor(listEl) : null;
  listPaintDay = new Date().toDateString();
  listOrder = [];
  ensureSearchCache();
  applyQueuedActions();
  maybeFillShortList();
  prunePicked();
  syncDeeperKey();
  syncAskQuery();
  paintDeeper();
  const items = conversations();
  listTitle.textContent = listHeading();
  listTitle.title = listTitle.textContent;
  paintFocusTabs();
  paintSortButton();
  askSizes();
  paintScheduledPanel();
  const summary = document.getElementById("search-summary");
  const summaryText = searchSummary();
  if (summary) {
    summary.hidden = !summaryText;
    summary.textContent = summaryText;
  }
  paintAsk();
  placeListHead();
  document.querySelector(".list").setAttribute("aria-label", "Messages");
  if (!items.length) {
    const empty = {
      inbox: "Nothing in this inbox.",
      drafts: "No drafts.",
      outbox: "Outbox is empty.",
      sent: "No sent items.",
      archive: "Nothing archived.",
      trash: "Trash is empty."
    };
    const filterEmpty = { unread: "No unread messages.", read: "No read messages.", flagged: "No flagged messages.", events: "No meeting invites.", mentions: "No mail mentions you. Only Microsoft accounts can tell." };
    if (!Object.keys(accounts).length && inDesktop()) {
      rows.innerHTML = `<div class="empty"><button class="auth-link" type="button" id="sign-in-empty">Sign in to see your mail.</button></div>`;
      document.getElementById("sign-in-empty").onclick = () => openAddAccountPopup();
      return;
    }
    if (!profileAccountIds().length) {
      const label = profileLabel(activeProfile);
      rows.innerHTML = `<div class="empty"><button class="auth-link" type="button" id="add-profile-account">Add an account to ${esc(label)}.</button></div>`;
      document.getElementById("add-profile-account").onclick = () => { settingsPage = "add-account"; setView("settings"); };
      return;
    }
    if (syncNote) {
      rows.innerHTML = `<div class="empty">${esc(syncNote)}</div>`;
      return;
    }
    const pendingSignIn = accountsNeedingSignIn();
    if (pendingSignIn.length) {
      rows.innerHTML = `<div class="empty">${pendingSignIn.map(id =>
        `<button class="auth-link" type="button" data-sign-in="${esc(id)}">Sign in to see ${esc(accounts[id].name)} mail.</button>`
      ).join("")}</div>`;
      rows.querySelectorAll("[data-sign-in]").forEach(btn => {
        btn.onclick = () => signInAccount(btn.dataset.signIn);
      });
      return;
    }
    const text = folderBusyForView() || (searchActive() && inDesktop() && searchCacheLoad && !searchFromCache)
      ? "Loading…"
      : (searchActive() ? "No messages match." : (isCategoryBox(box) ? "No messages in this category." : (filterEmpty[mailFilter] || empty[box] || "Nothing in this folder.")));
    rows.innerHTML = `<div class="empty">${text}</div>${moreListMail() ? `<button class="list-more" type="button" id="list-older">Older mail</button>` : ""}`;
    return;
  }
  const flagSvg = `<span class="flag" title="Flagged" aria-label="Flagged"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.8 1.2v9.2M2.8 1.6h6.4L7.2 4.2 9.2 6.8H2.8" fill="currentColor"/></svg></span>`;
  const rowClipIcon = `<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 8.4l3.1-3.1a1.9 1.9 0 012.7 2.7L7.8 12.2a3 3 0 01-4.2-4.2L8 3.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  const rowFlagIcon = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 2.2v11.6M4.2 2.8h7.2L9.2 5.6l2.2 2.8H4.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  const rowPinIcon = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2.2h4l-.7 3.4 2.2 2.2H4.5l2.2-2.2L6 2.2zM8 7.8v6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  const rowArchiveIcon = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.6 3.6h10.800v2.200H2.600zM3.600 5.800v6.600h8.800V5.800M6.400 8.200h3.200" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const rowTrashIcon = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 4.6h9.6M6.2 4.5V3.2h3.6v1.3M5.6 4.6l.4 8h4l.4-8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  // With more than one account in view, a dot in the account's colour says
  // whose mail a line is. It is the colour of that account's calendar too.
  const mixedAccounts = account === "all" && Object.keys(accounts).filter(id => accountInProfile(id)).length > 1;
  const acctDot = (m) => mixedAccounts && accounts[m.account] ? `<span class="acct-dot ${esc(accounts[m.account].cls || "work")}" title="${esc(accounts[m.account].name)}"></span>` : "";
  const rowHtml = (m, opts) => {
    const who = (m.draft || m.pendingSend) ? "To: " + (m.toName || m.to || "someone") : m.from;
    const wake = box === "task:snoozed" ? snoozeWake(m) : null;
    const when = m.draft && !m.pendingSend ? "Draft" : wake ? "Back " + wake.toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" }) : ((sort.by === "size" || sort.by === "due") && sortWhen(sort.by, m, opts.shownAll)) || m.time;
    const folderPill = searchScope === "all" ? `<span class="pill">${esc(boxLabel(messageBox(m), m.account))}</span>` : "";
    const count = opts.count > 1 ? `<span class="thread-n">${opts.count}</span>` : "";
    const flag = opts.flagged ? flagSvg + flagDueHtml(m.flagged ? m : (opts.shownAll || []).find(x => x.flagged && x.due)) : "";
    const subject = opts.topic || m.subject;
    const draftPill = (opts.draft || m.draft) ? `<span class="pill draft-pill">Draft</span>` : "";
    const subjectLine = opts.child
      ? (m.draft ? `<span class="sub-line">${draftPill}</span>` : "")
      : `<span class="sub-line"><span class="subject">${esc(subject)}</span>${draftPill}${count}</span>`;
    const pinned = isPinned(opts.thread);
    const flagLabel = m.flagged ? "Remove flag" : "Flag";
    const pinLabel = pinned ? "Unpin" : "Pin";
    const where = messageBox(m);
    const canArchive = !opts.child && where !== "archive" && where !== "trash" && where !== "drafts" && where !== "outbox" && !m.pendingSend;
    const unsnooze = box === "task:snoozed" && !opts.child ? `<button type="button" class="row-act" data-row-unsnooze="${esc(m.id)}" title="Bring back now" aria-label="Bring back now"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.3 6.6 4.4 3.3h7.2l2.1 3.3v5.6c0 .5-.4.9-.9.9H3.2c-.5 0-.9-.4-.9-.9V6.6z M8 5.2v4.6M6.1 7.7 8 9.8l1.9-2.1" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : "";
    const actions = `<span class="row-actions">
      ${unsnooze}${canArchive ? `<button type="button" class="row-act" data-row-archive="${esc(m.id)}" title="Archive" aria-label="Archive">${rowArchiveIcon}</button>` : ""}
      <button type="button" class="row-act" data-row-flag="${esc(m.id)}" aria-pressed="${m.flagged ? "true" : "false"}" title="${esc(flagLabel)}" aria-label="${esc(flagLabel)}">${rowFlagIcon}</button>
      <button type="button" class="row-act pin" data-row-pin="${esc(opts.thread)}" aria-pressed="${pinned ? "true" : "false"}" title="${esc(pinLabel)}" aria-label="${esc(pinLabel)}">${rowPinIcon}</button>
      <button type="button" class="row-act" data-row-delete="${esc(m.id)}" data-row-only="${opts.child ? "1" : ""}" title="Delete" aria-label="Delete">${rowTrashIcon}</button>
    </span>`;
    const files = rowFilesHtml(opts.shortcut);
    return `<div class="row-wrap${opts.child ? " child-wrap" : ""}${files ? " has-files" : ""}">
      <button class="row${opts.child ? " child" : ""}${opts.unread ? " unread" : ""}${!opts.child && picked.has(opts.thread) ? " picked" : ""}" type="button" draggable="true" data-thread="${opts.thread}" data-id="${m.id}" aria-current="${opts.current ? "true" : "false"}"${!opts.child && picked.size ? ` aria-selected="${picked.has(opts.thread)}"` : ""}>
        <span class="unread-dot" aria-hidden="true"></span>
        <span>
          <span class="who-line"><span class="who">${acctDot(m)}<span class="who-name">${esc(who)}</span><span class="pill acct-pill ${accounts[m.account].cls}">${esc(accounts[m.account].name)}</span></span>${externalPill(m)}${folderPill}${mentionMark(opts.child ? [m] : opts.shownAll || [m])}${importanceMark(m)}${categoryDots(m)}${flag}${opts.shortcut ? `<span class="row-clip" title="Has attachments" aria-label="Has attachments">${rowClipIcon}</span>` : ""}${m.pendingAction ? `<span class="pending-mark" title="Waiting to reach the server" aria-label="Waiting to reach the server"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M6 3.4V6l1.8 1.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg></span>` : ""}<span class="when${when === "Draft" ? " draft-when" : ""}">${esc(when)}</span></span>
          ${subjectLine}
          <span class="preview">${box === "task:flagged" && m.flagNote ? `<span class="flag-note">${esc(m.flagNote)}</span> · ` : ""}${esc(m.preview)}</span>
        </span>
      </button>
      ${actions}
      ${files}
    </div>`;
  };
  const top = topResultIds(items);
  const sort = listSort();
  const salt = listPaintSalt(sort, mixedAccounts);
  if (salt !== listPartSalt) {
    listPartSalt = salt;
    listPartHtml.clear();
  }
  const sorted = sort.by !== "date";
  const sortValues = new Map();
  // Each conversation's place is worked out once, not once per comparison.
  const orderedItems = items.map(conv => {
    const listed = listSummary(conv);
    const head = listed.summary;
    const value = sorted ? sortValue(sort.by, conv, head, listed.shown) : null;
    if (sorted) sortValues.set(conv.id, value);
    return { conv, pin: pinnedOrder.indexOf(conv.id), top: top.indexOf(conv.id), day: +messageDay(head), seq: head.seq || 0, value };
  }).sort((a, b) => {
    const ap = a.pin >= 0;
    const bp = b.pin >= 0;
    if (ap !== bp) return ap ? -1 : 1;
    if (ap && bp) return a.pin - b.pin;
    if ((a.top < 0) !== (b.top < 0)) return a.top >= 0 ? -1 : 1;
    if (a.top >= 0) return a.top - b.top;
    if (sorted) {
      const n = compareSortValues(sort.by, a.value, b.value, sort.reverse);
      if (n) return n;
    } else if (sort.reverse) {
      return (a.day - b.day) || (a.seq - b.seq);
    }
    return (b.day - a.day) || (b.seq - a.seq);
  }).map(item => item.conv);
  const groupOf = new Map();
  const groupSize = new Map();
  orderedItems.forEach(c => {
    const head = listSummary(c).summary;
    const group = isPinned(c.id) ? { id: "pinned", label: "Pinned" } : top.includes(c.id) ? { id: "top", label: "Top results" } : sorted ? sortGroupFor(sort.by, sortValues.get(c.id), head) : mailGroupFor(head);
    groupOf.set(c.id, group);
    groupSize.set(group.id, (groupSize.get(group.id) || 0) + 1);
  });
  // A message newly selected from outside the list (search, a notification,
  // the keyboard) unfolds its group, so the selection is never out of sight.
  if (selected && selected !== listGroupSeen) {
    const holder = orderedItems.find(c => listSummary(c).shown.some(m => m.id === selected));
    const group = holder && groupOf.get(holder.id);
    if (group && collapsedMailGroups.has(group.id)) setMailGroupFolded(group.id, false);
  }
  listGroupSeen = selected;
  listOrder = orderedItems.filter(c => !collapsedMailGroups.has(groupOf.get(c.id).id)).map(c => c.id);
  // The rows near the scroll, or near the conversation the keys just moved to.
  const thread = selected ? (messageById(selected) || {}).thread : "";
  const spans = [];
  const rowGuess = listRowHeight();
  let prevGroup = "";
  // Where the scroll is in these heights. They change as rows are measured,
  // so it is counted from the row in view when there is one.
  let scroll = sameList ? keepScroll : 0;
  let run = 0;
  let anchored = false;
  orderedItems.forEach(c => {
    const group = groupOf.get(c.id);
    const hidden = collapsedMailGroups.has(group.id);
    const heading = group.id === prevGroup ? 0 : (listGroupHeight || LIST_ROW / 2);
    prevGroup = group.id;
    if (anchor && anchor.id === c.id && !hidden) {
      scroll = Math.max(0, run + heading - anchor.offset);
      anchored = true;
    }
    const body = hidden ? 0 : (listHeights.get(c.id) || rowGuess);
    run += heading + body;
    spans.push({ heading, body });
  });
  const pinAt = pinned ? orderedItems.findIndex(c => c.id === pinned) : -1;
  listPinnedPaint = pinAt >= 0;
  const viewH = listEl ? listEl.clientHeight : 640;
  let from;
  let to;
  if (pinAt >= 0) {
    from = Math.max(0, pinAt - 2);
    to = Math.min(orderedItems.length, pinAt + 1 + Math.floor(LIST_BATCH / 5));
  } else {
    const slice = listSlice(spans, scroll, viewH);
    from = slice.from;
    to = slice.to;
  }
  // A message opened from a link or a notification is drawn too, without
  // keeping every row between it and the part in view.
  const selAt = !listPinnedPaint && thread ? orderedItems.findIndex(c => c.id === thread) : -1;
  const wanted = (index) => (index >= from && index < to) || index === selAt;
  let lastGroup = "";
  const parts = [];
  const drawnRows = new Set();
  let above = 0;
  let gap = 0;
  let hole = 0;
  let carried = null;
  let started = false;
  orderedItems.forEach((c, index) => {
    const listed = listSummary(c);
    const shown = listed.shown;
    const head = listed.summary;
    const many = shown.length > 1;
    const open = many && openThreads.has(c.id);
    const group = groupOf.get(c.id);
    const hidden = collapsedMailGroups.has(group.id);
    const folds = hidden ? `<span class="group-count">${groupSize.get(group.id)}</span>` : "";
    const heading = group.id === lastGroup ? "" : `<button class="date-group" type="button" data-mail-group="${esc(group.id)}" aria-expanded="${hidden ? "false" : "true"}" aria-label="${esc((hidden ? "Expand " : "Collapse ") + group.label)}">${sectionChevron()}${esc(group.label)}${folds}</button>`;
    const headingH = spans[index].heading;
    const bodyH = spans[index].body;
    lastGroup = group.id;
    if (heading) carried = { id: group.id, html: heading, h: headingH };
    if (!wanted(index)) {
      if (!started) above += headingH + bodyH;
      else hole += headingH + bodyH;
      return;
    }
    if (!started) {
      // The day's label stays, so it can stick while the rows under it move.
      if (carried && !heading) {
        parts.push({ key: "group\n" + carried.id, html: carried.html });
        above = Math.max(0, above - carried.h);
      }
      started = true;
    } else if (hole) {
      parts.push({ key: "hole", html: `<div id="list-hole" aria-hidden="true" style="height:${hole}px"></div>` });
      hole = 0;
    }
    if (heading) parts.push({ key: "group\n" + group.id, html: heading });
    if (hidden) return;
    const sig = listConvSig(c, shown, head);
    drawnRows.add(c.id);
    const cached = listPartHtml.get(c.id);
    let html;
    if (cached && cached.sig === sig) html = cached.html;
    else {
      listRowsBuilt += 1;
      const twist = many
        ? `<button class="twist" type="button" data-twist="${c.id}" aria-expanded="${open}" aria-label="${open ? "Collapse" : "Expand"} conversation"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.2 2.2L8 6 4.2 9.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`
        : `<span class="twist-gap"></span>`;
      const kids = open
        ? `<div class="conv-kids">${shown.slice().sort((a, b) => (b.seq || 0) - (a.seq || 0)).map(m => rowHtml(m, {
            thread: c.id,
            child: true,
            unread: !!m.unread,
            flagged: !!m.flagged,
            current: selected === m.id,
            shortcut: attachmentOwner([m])
          })).join("")}</div>`
        : "";
      // Opened, a conversation is a subject line over every message in it,
      // newest first, as in Outlook.
      const title = open
        ? `<button class="conv-title${shown.some(m => m.unread) ? " unread" : ""}${picked.has(c.id) ? " picked" : ""}" type="button" data-thread="${c.id}" data-id="${head.id}"><span class="conv-subject">${esc(c.topic || "(No subject)")}</span><span class="conv-count">${shown.length}</span></button>`
        : "";
      html = `<div class="conv${open ? " open" : ""}">
      <div class="conv-line">
        ${twist}
        ${open ? title : rowHtml(head, {
          thread: c.id,
          unread: open ? !!head.unread : shown.some(item => item.unread),
          flagged: open ? !!head.flagged : shown.some(item => item.flagged),
          current: open ? selected === head.id : shown.some(item => item.id === selected),
          count: shown.length,
          topic: c.topic,
          draft: box !== "drafts" && shown.some(item => item.draft),
          shortcut: open ? attachmentOwner([head]) : attachmentOwner(shown),
          shownAll: open ? null : shown
        })}
      </div>
      ${kids}
    </div>`;
      listPartHtml.set(c.id, { sig, html });
    }
    parts.push({ key: "conv\n" + c.id, html });
  });
  gap += hole;
  for (const id of listPartHtml.keys()) if (!drawnRows.has(id)) listPartHtml.delete(id);
  if (above) parts.unshift({ key: "above", html: `<div id="list-above" aria-hidden="true" style="height:${above}px"></div>` });
  if (gap) parts.push({ key: "rest", html: `<div id="list-rest" aria-hidden="true" style="height:${gap}px"></div>` });
  if (sorted) {
    const count = items.reduce((n, c) => n + listSummary(c).shown.length, 0);
    parts.push({ key: "sort-note", html: `<div class="list-note">${esc(sortLabel(sort))}, from the ${count} ${count === 1 ? "message" : "messages"} on this computer.</div>` });
  }
  if (moreListMail()) parts.push({ key: "older", html: `<button class="list-more" type="button" id="list-older">Older mail</button>` });
  placeListParts(parts);
  const measuredGroup = rows.querySelector(".date-group");
  if (measuredGroup && measuredGroup.offsetHeight) listGroupHeight = measuredGroup.offsetHeight;
  sizeListRows();
  let measured = 0;
  let closed = 0;
  rows.querySelectorAll(".conv").forEach(el => {
    const id = (el.querySelector("[data-thread]") || {}).dataset;
    const height = el.offsetHeight;
    if (!id || !id.thread || !height) return;
    listHeights.set(id.thread, height);
    if (el.classList.contains("open")) return;
    measured += height;
    closed += 1;
  });
  if (closed) listRowGuess = { density: document.body.dataset.density || "", height: measured / closed };
  if (listEl && (keepScroll || !sameList)) listEl.scrollTop = keepScroll;
  // The row that was in view goes back where it was, whatever the rows
  // drawn above it turned out to measure.
  if (listEl && anchored) {
    const node = [...rows.children].find(el => el._listKey === anchor.key);
    if (node) {
      const moved = node.getBoundingClientRect().top - anchor.top;
      if (Math.abs(moved) >= 1) listEl.scrollTop += moved;
    }
  }
}

// A row off screen is not laid out (content-visibility), and stands at a
// placeholder's height until it nears the part in view. Then it grows, and
// everything under it moves. So a row new to the list is laid out once, and
// its own height is the placeholder from then on. A new density or width
// sizes them all again.
function sizeListRows() {
  const mark = (document.body.dataset.density || "") + "\n" + rows.clientWidth + "\n";
  const fresh = [...rows.children].filter(node => node.classList.contains("conv") && node._listSized !== mark + node._listHtml);
  if (!fresh.length) return;
  fresh.forEach(node => { node.style.contentVisibility = "visible"; });
  const heights = fresh.map(node => node.offsetHeight);
  fresh.forEach((node, i) => {
    node.style.contentVisibility = "";
    if (!heights[i]) return;
    node.style.containIntrinsicSize = "auto " + heights[i] + "px";
    node._listSized = mark + node._listHtml;
  });
}

// Selecting a message, flagging one or a sync landing changes a line or two
// of the list. A line whose markup is the same as last time keeps its
// element, so only the lines that changed are built, bound and laid out.
// Bring `old` in line with `fresh` in place when the two have the same
// shape: only attributes and text differ, as when a row is selected, read
// or flagged. The row under the pointer stays the same element, so the
// second click of a double-click still lands on it (#80), and its handlers,
// which read the row's data when they run, carry on. False when the shape
// differs; the caller then swaps in the new part.
function morphListNode(old, fresh) {
  if (old.nodeType !== fresh.nodeType) return false;
  if (old.nodeType === 3) {
    if (old.data !== fresh.data) old.data = fresh.data;
    return true;
  }
  if (old.nodeType !== 1 || old.tagName !== fresh.tagName) return false;
  const a = old.childNodes;
  const b = fresh.childNodes;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].nodeType !== b[i].nodeType || (a[i].nodeType === 1 && a[i].tagName !== b[i].tagName)) return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (!morphListNode(a[i], b[i])) return false;
  }
  for (const attr of [...old.attributes]) {
    if (!fresh.hasAttribute(attr.name)) old.removeAttribute(attr.name);
  }
  for (const attr of fresh.attributes) {
    if (old.getAttribute(attr.name) !== attr.value) old.setAttribute(attr.name, attr.value);
  }
  return true;
}

// Same shape all the way down, checked before anything is changed, so a
// failed morph never leaves a part half updated.
function sameListShape(old, fresh) {
  if (old.nodeType !== fresh.nodeType) return false;
  if (old.nodeType !== 1) return true;
  if (old.tagName !== fresh.tagName || old.childNodes.length !== fresh.childNodes.length) return false;
  for (let i = 0; i < old.childNodes.length; i++) {
    if (!sameListShape(old.childNodes[i], fresh.childNodes[i])) return false;
  }
  return true;
}

function placeListParts(parts) {
  const kept = new Map();
  [...rows.children].forEach(node => {
    if (node._listKey) kept.set(node._listKey, node);
  });
  const maker = document.createElement("template");
  const wanted = parts.map(part => {
    const old = kept.get(part.key);
    if (old && old._listHtml === part.html) {
      kept.delete(part.key);
      return old;
    }
    maker.innerHTML = part.html;
    const node = maker.content.firstElementChild;
    if (old && sameListShape(old, node) && morphListNode(old, node)) {
      kept.delete(part.key);
      old._listHtml = part.html;
      return old;
    }
    node._listKey = part.key;
    node._listHtml = part.html;
    return node;
  });
  // What has gone leaves first, so the rows after it need not move. Then one
  // walk along the list puts each row in its place.
  const staying = new Set(wanted);
  [...rows.childNodes].forEach(node => { if (!staying.has(node)) node.remove(); });
  let next = rows.firstChild;
  wanted.forEach(node => {
    if (node === next) next = next.nextSibling;
    else rows.insertBefore(node, next);
  });
}

// Clicks, menus and drags sit on the list once. A paint replaces the rows
// and does not bind them again (#293).
function listTarget(ev, selector) {
  const el = ev.target.closest && ev.target.closest(selector);
  return el && ev.currentTarget.contains(el) ? el : null;
}

function onListClick(ev) {
  const flag = listTarget(ev, "[data-row-flag]");
  if (flag) {
    ev.preventDefault();
    const msg = messageById(flag.dataset.rowFlag);
    if (msg && picked.has(msg.thread) && picked.size > 1) { bulkAction("flag"); return; }
    toggleFlag(flag.dataset.rowFlag);
    return;
  }
  const pin = listTarget(ev, "[data-row-pin]");
  if (pin) {
    ev.preventDefault();
    togglePin(pin.dataset.rowPin);
    return;
  }
  const unsnooze = listTarget(ev, "[data-row-unsnooze]");
  if (unsnooze) {
    ev.preventDefault();
    const conv = conversationFor(unsnooze.dataset.rowUnsnooze);
    if (!conv) return;
    const ids = new Set(conv.messages.map(m => m.id));
    saveSnoozes(loadSnoozes().map(item => Object.assign({}, item, { ids: (item.ids || []).filter(id => !ids.has(id)) })).filter(item => item.ids.length));
    moveConversation(conv, "inbox");
    toastMove("Back in the Inbox");
    return;
  }
  const archive = listTarget(ev, "[data-row-archive]");
  if (archive) {
    ev.preventDefault();
    const msg = messageById(archive.dataset.rowArchive);
    if (msg && picked.has(msg.thread)) { bulkAction("archive"); return; }
    const conv = conversationFor(archive.dataset.rowArchive);
    if (!conv) return;
    moveConversation(conv, "archive");
    toastMove("Archived");
    return;
  }
  const del = listTarget(ev, "[data-row-delete]");
  if (del) {
    ev.preventDefault();
    const msg = messageById(del.dataset.rowDelete);
    if (msg && picked.has(msg.thread)) { bulkAction("delete"); return; }
    deleteListed(del.dataset.rowDelete, del.dataset.rowOnly === "1");
    return;
  }
  const group = listTarget(ev, "[data-mail-group]");
  if (group) {
    const id = group.dataset.mailGroup;
    const opening = collapsedMailGroups.has(id);
    setMailGroupFolded(id, !opening);
    renderList();
    if (opening && id === "older") {
      if (searchActive()) loadOlderSearch();
      else loadOlderPages();
    }
    return;
  }
  const twist = listTarget(ev, ".twist");
  if (twist) {
    ev.preventDefault();
    const id = twist.dataset.twist;
    if (openThreads.has(id)) openThreads.delete(id);
    else openThreads.add(id);
    renderList();
    return;
  }
  const file = listTarget(ev, "[data-open-mail-file]");
  if (file) {
    ev.preventDefault();
    const id = file.dataset.fileMsg;
    const unknown = file.dataset.fileUnknown === "1";
    selectListedMessage(id);
    if (unknown) return;
    const msg = messageById(id);
    if (msg) openAttachment(msg, { id: file.dataset.fileId || "", name: file.dataset.fileName || "" });
    return;
  }
  const more = listTarget(ev, "[data-file-more]");
  if (more) {
    ev.preventDefault();
    selectListedMessage(more.dataset.fileMsg);
    return;
  }
  if (listTarget(ev, "#list-older")) {
    if (searchActive()) loadOlderSearch();
    else loadOlderPages();
    return;
  }
  const title = listTarget(ev, ".conv-title[data-id]");
  if (title) {
    if (ev.ctrlKey || ev.metaKey) return togglePick(title.dataset.thread);
    if (ev.shiftKey) return pickRange(title.dataset.thread);
    if (picked.size) { picked.clear(); pickAnchor = null; }
    selectListedMessage(title.dataset.id);
    return;
  }
  const row = listTarget(ev, ".row[data-id]");
  if (!row) return;
  // A double-click opens the message in a window of its own, as Outlook
  // does. Counted on the click: the first one repaints the row, and a
  // browser sends no dblclick to a row that was replaced under it.
  if (ev.detail === 2 && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !sideWindow) return popOutMessage(row.dataset.id);
  if ((ev.ctrlKey || ev.metaKey) && !row.classList.contains("child")) return togglePick(row.dataset.thread);
  if (ev.shiftKey && !row.classList.contains("child")) return pickRange(row.dataset.thread);
  if (picked.size) { picked.clear(); pickAnchor = null; }
  selectListedMessage(row.dataset.id);
}

function onListMenu(ev) {
  const group = listTarget(ev, "[data-mail-group]");
  if (group) {
    ev.preventDefault();
    showListGroupMenu(ev.clientX, ev.clientY);
    return;
  }
  const title = listTarget(ev, ".conv-title[data-id]");
  if (title) {
    ev.preventDefault();
    showRowMenu(ev.clientX, ev.clientY, title.dataset.id, false);
    return;
  }
  const row = listTarget(ev, ".row[data-id]");
  if (!row) return;
  ev.preventDefault();
  showRowMenu(ev.clientX, ev.clientY, row.dataset.id, row.classList.contains("child"));
}

function onListDragStart(ev) {
  const row = listTarget(ev, ".row[data-id]");
  if (!row) return;
  draggedMail = { id: row.dataset.id, child: row.classList.contains("child") };
  ev.dataTransfer.effectAllowed = "move";
  ev.dataTransfer.setData("text/plain", "");
  startMailGhost(row, ev);
}

function onListDragEnd() {
  draggedMail = null;
  endMailGhost();
  folderPane.querySelectorAll(".drop-into").forEach(el => el.classList.remove("drop-into"));
}

function bindListClicks() {
  const box = document.getElementById("rows");
  if (!box || box.dataset.clicks === "1") return;
  box.dataset.clicks = "1";
  box.addEventListener("click", onListClick);
  box.addEventListener("contextmenu", onListMenu);
  box.addEventListener("dragstart", onListDragStart);
  box.addEventListener("dragend", onListDragEnd);
}
bindListClicks();

// ---- Several conversations at once ----
const picked = new Set();
let pickAnchor = null;

// The conversation lines in list order: a message row, or the subject
// line of an opened conversation.
function threadLines() {
  return [...rows.querySelectorAll(".row[data-thread]:not(.child), .conv-title[data-thread]")];
}

// All of them, drawn or not. Threads in a folded group are left out, so
// the keys and a range step over them (#199).
function listedThreads() {
  return listOrder.slice();
}

function prunePicked() {
  if (!picked.size) return;
  const shown = new Set(conversations().map(c => c.id));
  [...picked].forEach(id => { if (!shown.has(id)) picked.delete(id); });
}

function togglePick(thread) {
  // The open conversation joins the selection, as in Outlook.
  if (!picked.size && selected) {
    const current = messageById(selected);
    if (current && current.thread !== thread) picked.add(current.thread);
  }
  if (picked.has(thread)) picked.delete(thread); else picked.add(thread);
  pickAnchor = thread;
  render();
}

function pickRange(thread) {
  const order = listedThreads();
  const fromThread = pickAnchor || (messageById(selected) || {}).thread || thread;
  const a = order.indexOf(fromThread), b = order.indexOf(thread);
  if (a < 0 || b < 0) return togglePick(thread);
  picked.clear();
  order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(id => picked.add(id));
  pickAnchor = fromThread;
  render();
}

function pickAll() {
  listedThreads().forEach(id => picked.add(id));
  render();
}

// The messages in the picked conversations, as listed in this folder.
function pickedMessages() {
  const convs = conversations().filter(c => picked.has(c.id));
  return convs.flatMap(c => c.messages.filter(m => !m.pendingSend));
}

function bulkPanelHtml() {
  const list = pickedMessages();
  const where = list[0] ? messageBox(list[0]) : box;
  const btn = (act, text) => `<button type="button" class="ghost" data-bulk="${act}">${text}</button>`;
  return `<div class="bulk-panel" role="region" aria-label="Selected conversations">
    <p class="bulk-count">${picked.size} conversations selected</p>
    <div class="bulk-actions">
      ${btn("read", "Mark as read")}${btn("unread", "Mark as unread")}${btn("flag", "Flag")}
      ${where !== "archive" && where !== "trash" ? btn("archive", "Archive") : ""}
      ${btn("move", "Move to…")}${where !== "trash" ? btn("delete", "Delete") : ""}
      ${list.some(inJunk) ? btn("not-junk", "Not junk") : list.some(canReportJunk) ? btn("report-junk", "Report junk") : ""}
      ${!list.some(inJunk) && list.some(canReportPhish) ? btn("report-phish", "Report phishing") : ""}
    </div>
    ${(steps => steps.length ? `<div class="bulk-actions bulk-steps" role="group" aria-label="Quick Steps">${steps.map(step => `<button type="button" class="ghost" data-bulk-step="${esc(step.id)}" title="${esc(stepSummary(step))}">${esc(step.name)}</button>`).join("")}</div>` : "")(stepsFor(list))}
    <button type="button" class="linkish" data-bulk="clear">Clear selection</button>
  </div>`;
}

function bindBulkPanel() {
  reading.querySelectorAll("[data-bulk]").forEach(btn => {
    btn.onclick = () => bulkAction(btn.dataset.bulk);
  });
  reading.querySelectorAll("[data-bulk-step]").forEach(btn => {
    btn.onclick = () => runQuickStep(loadSteps().find(step => step.id === btn.dataset.bulkStep), pickedMessages());
  });
}

function bulkAction(act) {
  const list = pickedMessages();
  if (act === "clear" || !list.length) {
    picked.clear();
    render();
    return;
  }
  const done = () => { picked.clear(); pickAnchor = null; render(); };
  if (act === "read" || act === "unread") {
    setUnread(act === "read" ? withThreadSent(list) : list, act === "unread", true);
    return done();
  }
  if (act === "flag") {
    const flagging = list.filter(m => !m.flagged);
    const prior = rememberMessages(flagging);
    flagging.forEach(m => { m.flagged = true; });
    pushMailAction(flagging, "flag", () => prior.forEach(item => { const m = messageById(item.id); if (m) m.flagged = item.flagged; }), prior);
    toast("Flagged " + picked.size + " conversations", { error: false });
    return done();
  }
  if (act === "report-junk" || act === "not-junk") {
    if (act === "report-junk") reportJunk(list); else notJunk(list);
    return done();
  }
  if (act === "report-phish") {
    reportPhish(list).then(sent => { if (sent) done(); });
    return;
  }
  if (act === "move") {
    const accountsIn = new Set(list.map(m => m.account));
    if (accountsIn.size > 1) return toast("Move to works on one account at a time.", { error: false });
    picked.clear();
    showMoveDialog(list);
    return;
  }
  const next = act === "archive" ? "archive" : "trash";
  const count = picked.size;
  // One move per account, so each goes to its own account's folder.
  const from = new Map(list.map(m => [m, messageBox(m)]));
  const byAccount = new Map();
  list.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
  const mark = undoDepth();
  const pending = [];
  byAccount.forEach(group => pending.push(moveConversation({ messages: group }, next)));
  // One undo for the lot.
  collapseUndo(mark, { at: Date.now(), pending: Promise.all(pending), items: list.map(message => ({ message, id: message.id, box: from.get(message) })) });
  done();
  toastMove((next === "archive" ? "Archived " : "Deleted ") + count + " conversations");
}

function selectListedMessage(id) {
  const msg = messageById(id);
  if (!msg) return;
  const conv = conversations().find(c => c.id === msg.thread);
  if (!conv) return;
  const current = messageById(selected);
  if (!current || current.thread !== conv.id) {
    expanded.clear();
    folded.clear();
  }
  selected = msg.id;
  folded.delete(msg.id);
  expanded.add(msg.id);
  revealReading = true;
  if (msg.draft) focusReply = true;
  document.body.dataset.open = "1";
  const targets = openedWith(msg);
  withSameGroups(() => shownInPane(targets));
}
let folderScopeChosen = false;
let searchScopeAuto = false;
let searchCacheLoad = null;
let searchFromCache = false;
let searchCacheMiss = false;
let searchCacheStale = false;
let searchCacheKey = "";
let searchCursor = { before: "", beforeId: "", more: false };
const searchResultIds = new Set();

function searchAccountIds() {
  if (searchAccount) return accountInProfile(searchAccount) ? [searchAccount] : [];
  if (account === "all") return profileAccountIds();
  return accountInProfile(account) ? [account] : [];
}

function currentSearchKey() {
  const parts = currentSearchParts();
  const ids = searchAccountIds().filter(id => accounts[id] && accounts[id].signedIn && accounts[id].email);
  return [
    activeProfile,
    ids.map(id => id + "\t" + (accounts[id].name || "") + "\t" + accounts[id].email).join(","),
    searchScope === "all" ? "*" : box,
    searchFiles || "",
    mailFilter || "",
    parts.words.slice(0, 8).join(" "),
    parts.phrases.slice(0, 4).join("|"),
    parts.from || "",
    parts.to || "",
    String(new Date().getTimezoneOffset())
  ].join("\n");
}

function dropSearchCachedMessages() {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].searchCached) messages.splice(i, 1);
  }
}

function invalidateSearchHits() {
  searchFromCache = false;
  searchCacheMiss = false;
  searchCacheStale = false;
  searchCacheKey = "";
  searchCursor = { before: "", beforeId: "", more: false };
  searchResultIds.clear();
  dropSearchCachedMessages();
}

function takeSearchHit(accountId, item, boxKey) {
  if (!item || !item.id) return;
  const key = searchHitKey(accountId, item.id);
  const seen = searchResultIds.has(key);
  searchResultIds.add(key);
  const existing = messageById(item.id, accountId);
  if (existing) {
    if (!seen) invalidateConversations();
    return;
  }
  const message = liveMessage(accountId, item, boxKey || "inbox");
  message.searchCached = true;
  messages.push(message);
}

function mergeSearchRows(pages) {
  const rows = [];
  pages.forEach(entry => {
    const list = entry.page.messages || [];
    const boxes = entry.page.boxes || [];
    list.forEach((item, index) => rows.push({ accountId: entry.id, item, box: boxes[index] || "inbox" }));
  });
  rows.sort((a, b) => {
    const ar = String(a.item.received || "");
    const br = String(b.item.received || "");
    if (ar !== br) return ar < br ? 1 : -1;
    const ai = String(a.item.id || "");
    const bi = String(b.item.id || "");
    return ai < bi ? 1 : ai > bi ? -1 : 0;
  });
  const more = pages.some(entry => entry.page.more) || rows.length > MAIL_PAGE_SIZE;
  return { shown: rows.slice(0, MAIL_PAGE_SIZE), more };
}

async function runSearchQuery(key, before, beforeId) {
  const parts = currentSearchParts();
  const zone = new Date().getTimezoneOffset();
  const boxKey = searchScope === "all" ? "" : box;
  const pages = await Promise.all(searchAccountIds().map(async id => {
    const acct = accounts[id];
    if (!acct || !acct.signedIn || !acct.email) return null;
    try {
      const page = await tauriInvoke("search_cached", {
        email: acct.email,
        boxKey,
        box_key: boxKey,
        words: parts.words.slice(0, 8),
        phrases: parts.phrases.slice(0, 4),
        accountName: acct.name || "",
        account_name: acct.name || "",
        fromDay: parts.from || "",
        from_day: parts.from || "",
        toDay: parts.to || "",
        to_day: parts.to || "",
        zoneOffset: zone,
        zone_offset: zone,
        files: searchFiles === "yes" || searchFiles === "no" ? searchFiles : "",
        unreadOnly: mailFilter === "unread",
        unread_only: mailFilter === "unread",
        readOnly: mailFilter === "read",
        read_only: mailFilter === "read",
        flaggedOnly: mailFilter === "flagged",
        flagged_only: mailFilter === "flagged",
        inviteOnly: mailFilter === "events",
        invite_only: mailFilter === "events",
        limit: MAIL_PAGE_SIZE,
        before: before || "",
        beforeId: beforeId || "",
        before_id: beforeId || ""
      });
      if (!page || !Array.isArray(page.messages)) return { id, error: true };
      return { id, page };
    } catch (err) {
      return { id, error: true };
    }
  }));
  if (!searchActive() || searchCacheKey !== key) return;
  const rows = pages.filter(item => item && item.page);
  const errors = pages.filter(item => item && item.error);
  const tried = pages.filter(Boolean);
  if (!rows.length && errors.length && errors.length === tried.length) {
    if (!before) {
      searchCacheMiss = true;
      searchFromCache = false;
    }
    return;
  }
  const merged = mergeSearchRows(rows);
  if (!before) {
    searchResultIds.clear();
    dropSearchCachedMessages();
  }
  merged.shown.forEach(row => takeSearchHit(row.accountId, row.item, row.box));
  const cursor = oldestCursor(merged.shown.map(row => row.item));
  if (before) {
    const older = cursor.before && (cursor.before < before || (cursor.before === before && String(cursor.beforeId || "") < String(beforeId || "")));
    searchCursor = {
      before: cursor.before || searchCursor.before,
      beforeId: cursor.before ? cursor.beforeId : searchCursor.beforeId,
      more: !!(merged.more && older)
    };
  } else {
    searchCursor = { before: cursor.before, beforeId: cursor.beforeId, more: !!(merged.more && cursor.before) };
    searchFromCache = true;
    searchCacheMiss = false;
    const visible = conversations();
    if (!visible.some(c => c.messages.some(m => m.id === selected))) {
      selected = (visible[0] && visible[0].latest.id) || null;
      expanded.clear();
      folded.clear();
    }
  }
  if (view === "mail") render();
}

function ensureSearchCache() {
  if (!inDesktop() || !searchActive()) {
    if (searchFromCache || searchCacheKey || searchResultIds.size) invalidateSearchHits();
    return null;
  }
  const key = currentSearchKey();
  if (key === searchCacheKey && (searchFromCache || searchCacheLoad || searchCacheMiss)) {
    if (searchFromCache && searchCacheStale && !searchCacheLoad) {
      searchCacheStale = false;
      const job = runSearchQuery(key, "", "");
      searchCacheLoad = job;
      job.finally(() => { if (searchCacheLoad === job) searchCacheLoad = null; });
      return job;
    }
    return searchCacheLoad;
  }
  searchFromCache = false;
  searchCacheMiss = false;
  searchCacheStale = false;
  searchCursor = { before: "", beforeId: "", more: false };
  searchResultIds.clear();
  dropSearchCachedMessages();
  searchCacheKey = key;
  const job = runSearchQuery(key, "", "");
  searchCacheLoad = job;
  job.finally(() => { if (searchCacheLoad === job) searchCacheLoad = null; });
  return job;
}

function loadOlderSearch() {
  if (!inDesktop() || !searchActive() || !searchFromCache || !searchCursor.more || !searchCursor.before || searchCacheLoad) return Promise.resolve();
  const key = searchCacheKey;
  const before = searchCursor.before;
  const beforeId = searchCursor.beforeId || "";
  const job = runSearchQuery(key, before, beforeId);
  searchCacheLoad = job;
  job.finally(() => { if (searchCacheLoad === job) searchCacheLoad = null; });
  return job;
}

function widenSearchScope() {
  if (folderScopeChosen || !query.trim() || searchScope === "all") return;
  searchScope = "all";
  searchScopeAuto = true;
  const scope = document.getElementById("search-scope");
  if (scope) scope.value = "all";
}

function restoreSearchScope() {
  if (!searchScopeAuto || query.trim()) return;
  searchScope = "";
  searchScopeAuto = false;
  const scope = document.getElementById("search-scope");
  if (scope) scope.value = "";
}

function applySearch() {
  if (view === "people") {
    renderContacts();
    renderContact();
    return;
  }
  if (query.trim()) widenSearchScope();
  else restoreSearchScope();
  if (view === "mail") ensureSearchCache();
  const visible = conversations();
  if (!visible.some(c => c.messages.some(m => m.id === selected))) {
    selected = visible[0]?.latest.id || null;
    expanded.clear();
      folded.clear();
  }
  renderList();
  paintSearchExtras();
  if (view === "mail") renderReading();
}
function readSearchControls() {
  searchScope = document.getElementById("search-scope").value;
  searchAccount = document.getElementById("search-account").value;
  searchFiles = document.getElementById("search-files").value;
  searchFrom = document.getElementById("search-from").value;
  searchTo = document.getElementById("search-to").value;
  const on = !!(searchScope === "all" || searchAccount || searchFiles || searchFrom || searchTo);
  document.getElementById("search-toggle").dataset.on = on ? "true" : "false";
  applySearch();
}
let searchPick = "";
let commandKeys = false;

function commandRowsHtml(items) {
  let html = "";
  let group = null;
  items.forEach((item, i) => {
    if (item.group !== group) {
      html += `<p class="suggest-head">${esc(item.group)}</p>`;
      group = item.group;
    }
    const side = item.keys ? `<kbd class="meta">${esc(item.keys)}</kbd>` : item.meta ? `<span class="meta">${esc(item.meta)}</span>` : "";
    html += `<button type="button" class="move-choice" data-command="${i}">${item.icon || ""}<span class="folder-name">${esc(item.label)}</span>${side}</button>`;
  });
  return html;
}

function bindCommandRows(box, items, q) {
  box.querySelectorAll("[data-command]").forEach(btn => {
    btn.onclick = () => {
      const item = btn.dataset.command === "mail" ? { run: () => searchMailFor(q) } : items[Number(btn.dataset.command)];
      commandKeys = false;
      box.hidden = true;
      if (item && item.run) item.run();
    };
  });
}

function armCommandRow(box) {
  if (!commandKeys) return;
  const first = box.querySelector("button");
  if (!first) return;
  first.classList.add("active");
  first.setAttribute("aria-selected", "true");
}

// Up and Down move through the suggestions; Enter takes the one chosen.
function moveSuggest(step) {
  const box = document.getElementById("q-suggest");
  if (!box || box.hidden) return false;
  const items = [...box.querySelectorAll("button")];
  if (!items.length) return false;
  const at = items.findIndex(b => b.classList.contains("active"));
  const next = at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
  items.forEach((b, i) => { b.classList.toggle("active", i === next); b.setAttribute("aria-selected", i === next ? "true" : "false"); });
  items[next].scrollIntoView({ block: "nearest" });
  return true;
}

function paintSearchSuggest(fromServer) {
  const box = document.getElementById("q-suggest");
  const field = document.getElementById("q");
  if (!box || !field) return;
  const q = (field.value || "").trim();
  const panel = document.getElementById("search-panel");
  if ((q && q === searchPick) || (panel && !panel.hidden) || (!q && !commandKeys)) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  // Same rows as Ctrl+K. In Calendar the event list stays, with Search mail
  // as its last line, and commands sit above it (#313).
  const commands = commandBarResults(q).filter(item => !(view === "calendar" && q && (item.group === "Calendar" || item.group === "Mail")));
  const prefix = commandRowsHtml(commands);
  if (view === "calendar" && q) {
    paintEventSuggest(box, q, !!fromServer, prefix, commands);
    armCommandRow(box);
    return;
  }
  let html = prefix;
  if (!html && q) html = `<button type="button" class="suggest-mail" data-command="mail">Search mail for “${esc(q)}”</button>`;
  box.innerHTML = html;
  box.hidden = !html;
  box.querySelectorAll("button").forEach(btn => btn.addEventListener("mousedown", (e) => e.preventDefault()));
  bindCommandRows(box, commands, q);
  armCommandRow(box);
}
// Mail is searched when Enter is pressed, not on every key (2026-10-23).
// Clearing the box shows the folder again at once; contacts still filter
// as you type.
document.getElementById("q").addEventListener("input", (e) => {
  searchPick = "";
  const value = e.target.value;
  if (view === "calendar") {
    if (!value.trim()) closeEventResults();
    return paintSearchSuggest();
  }
  if (view === "people" || (!value.trim() && query.trim())) {
    query = value;
    applySearch();
  }
  paintSearchSuggest();
});
document.getElementById("q").addEventListener("pointerdown", () => {
  commandKeys = false;
  document.querySelectorAll("#q-suggest button.active").forEach(b => {
    b.classList.remove("active");
    b.setAttribute("aria-selected", "false");
  });
});
document.getElementById("q").addEventListener("keydown", (e) => {
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.isComposing) {
    if (moveSuggest(e.key === "ArrowDown" ? 1 : -1)) e.preventDefault();
    return;
  }
  if (e.key === "Escape") {
    const box = document.getElementById("q-suggest");
    if (box && !box.hidden) {
      e.preventDefault();
      e.stopPropagation();
      box.hidden = true;
      commandKeys = false;
    }
    return;
  }
  if (e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  const chosen = document.querySelector("#q-suggest:not([hidden]) button.active");
  if (chosen) {
    chosen.click();
    return;
  }
  if (view === "calendar") {
    // Enter lists every match in a pane beside the calendar (2.3.3).
    if (e.target.value.trim()) openEventResults(e.target.value);
    return;
  }
  searchPick = "";
  query = e.target.value;
  const box = document.getElementById("q-suggest");
  if (box) { box.hidden = true; box.innerHTML = ""; }
  applySearch();
});
document.getElementById("command-open").onclick = (e) => { e.preventDefault(); e.stopPropagation(); showCommandBar(); };
const searchPanel = document.getElementById("search-panel");
document.getElementById("search-toggle").onclick = (e) => {
  e.preventDefault();
  e.stopPropagation();
  searchPanel.hidden = !searchPanel.hidden;
  document.getElementById("search-toggle").setAttribute("aria-expanded", searchPanel.hidden ? "false" : "true");
  paintSearchSuggest();
};
["search-scope", "search-account", "search-files", "search-from", "search-to"].forEach(id => {
  document.getElementById(id).addEventListener("change", () => {
    if (id === "search-scope") {
      folderScopeChosen = true;
      searchScopeAuto = false;
    }
    readSearchControls();
  });
});
document.getElementById("search-clear").onclick = () => {
  folderScopeChosen = false;
  searchScopeAuto = false;
  document.getElementById("search-scope").value = "";
  document.getElementById("search-account").value = "";
  document.getElementById("search-files").value = "";
  document.getElementById("search-from").value = "";
  document.getElementById("search-to").value = "";
  readSearchControls();
};
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrap")) {
    searchPanel.hidden = true;
    const found = document.getElementById("q-suggest");
    if (found) { found.hidden = true; found.innerHTML = ""; }
  }
});
// ---- One pane (a window under 981px): opening a message hides the list.
//      The ✕ before the subject closes it, as in Outlook on the web;
//      clicking Mail, or Escape, does the same.
const ONE_PANE = window.matchMedia("(max-width: 980px)");
function onePaneReading() {
  return ONE_PANE.matches && view === "mail" && document.body.dataset.open === "1";
}
function backToList() {
  document.body.dataset.open = "0";
  render();
}
