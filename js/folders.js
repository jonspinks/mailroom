// The folder list: favourites, order, drag and the sidebar, moved from app.js (#310).

function messageBox(m) {
  return m.box || "inbox";
}

function unreadCount(acct) {
  return messages.filter(m => messageInAccountView(acct, m.account) && messageBox(m) === "inbox" && m.unread).length;
}

function folderCount(acct, folder) {
  return messages.filter(m => messageInAccountView(acct, m.account) && messageBox(m) === folder).length;
}

function accountFolderKeys(id) {
  const acct = accounts[id];
  if (acct && acct.signedIn && acct.liveFolders && acct.liveFolders.length) {
    const keys = acct.liveFolders.map(folder => folder.key);
    if (!keys.includes("outbox")) keys.push("outbox");
    return keys;
  }
  return ["inbox", "drafts", "outbox", "sent", "archive", "trash"];
}

function isCategoryBox(folder) {
  return String(folder || "").startsWith("cat:");
}

function categoryNameOf(folder) {
  return String(folder || "").slice(4);
}

// Flagged and Snoozed are tasks, not places (2.0, #135): lists that span
// every account in view, shown at the top of Favorites while they hold mail.
const TASK_BOX_NAMES = { "task:flagged": "Flagged", "task:snoozed": "Snoozed" };
function isTaskBox(folder) {
  return Object.prototype.hasOwnProperty.call(TASK_BOX_NAMES, String(folder || ""));
}

// The account's Snoozed folder, made by snoozeMessages with ensure_folder.
function snoozedFolderKey(accountId) {
  const live = (accounts[accountId] && accounts[accountId].liveFolders) || [];
  const found = live.find(f => String(f.name || "").trim().toLowerCase() === "snoozed" && !f.parentId);
  return found ? found.key : "";
}

function inTaskBox(m, folder) {
  const where = messageBox(m);
  if (folder === "task:flagged") return !!m.flagged && !m.draft && where !== "trash" && where !== "drafts" && where !== "outbox" && folderKind(where, m.account) !== "junk";
  if (folder === "task:snoozed") { const key = snoozedFolderKey(m.account); return !!key && where === key; }
  return false;
}

function taskBoxCount(folder) {
  const seen = new Set();
  messages.forEach(m => { if (accountInProfile(m.account) && inTaskBox(m, folder)) seen.add(m.account + "\n" + m.thread); });
  return seen.size;
}

// When a snoozed message comes back, from the saved list.
function snoozeWake(m) {
  const acct = accounts[m.account];
  const item = loadSnoozes().find(s => (s.account === m.account || (acct && s.email === acct.email)) && (s.ids || []).includes(m.id));
  return item ? new Date(item.until) : null;
}

// Flagged mail in folders that are not open is read from the cache, and
// each account's Snoozed folder is loaded, so the lists and their counts
// are whole.
let taskBoxesLoading = null;
async function loadTaskBoxes() {
  if (!inDesktop() || sideWindow) return;
  if (taskBoxesLoading) return taskBoxesLoading;
  taskBoxesLoading = (async () => {
    const ids = profileAccountIds().filter(id => accounts[id] && accounts[id].signedIn && accounts[id].email);
    await Promise.all(ids.map(async id => {
      const acct = accounts[id];
      try {
        const page = await tauriInvoke("search_cached", { email: acct.email, boxKey: "", box_key: "", words: [], phrases: [], accountName: acct.name || "", account_name: acct.name || "", fromDay: "", from_day: "", toDay: "", to_day: "", zoneOffset: 0, zone_offset: 0, files: "", unreadOnly: false, unread_only: false, readOnly: false, read_only: false, flaggedOnly: true, flagged_only: true, inviteOnly: false, invite_only: false, limit: 200, before: "", beforeId: "", before_id: "" });
        const list = (page && page.messages) || [];
        const boxes = (page && page.boxes) || [];
        list.forEach((item, i) => {
          if (!item || !item.id || messages.some(m => m.account === id && m.id === item.id)) return;
          const message = liveMessage(id, item, boxes[i] || "inbox");
          message.taskCached = true;
          messages.push(message);
        });
      } catch (err) {}
      if (box === "task:flagged") await loadFlagNotes(id);
      const snoozed = snoozedFolderKey(id);
      if (snoozed) {
        try { await ensureFolderMessages(id, snoozed); } catch (err) {}
      }
    }));
  })();
  try { await taskBoxesLoading; } finally { taskBoxesLoading = null; }
  // The folder pane and, when a task list is open, the list; the reading
  // pane is left alone, so a reply being typed is not touched.
  renderFolders();
  if (view === "mail" && isTaskBox(box)) renderList();
}

function taskFavoriteButton(folder) {
  const count = folder === "drafts" ? folderBadge("all", "drafts") : taskBoxCount(folder);
  if (!count) return "";
  const current = account === "all" && box === folder && folderPick === "task";
  const label = folder === "drafts" ? "Drafts" : TASK_BOX_NAMES[folder];
  const icon = folder === "drafts" ? folderIcon("drafts") : `<span class="folder-ico">${folderIconSvg(folder === "task:flagged" ? "flag" : "snooze")}</span>`;
  return `<button class="nav-item task-fav" type="button" data-acct="all" data-box="${esc(folder)}" data-task="1" aria-current="${current}">
    ${icon}<span class="folder-name">${esc(label)}</span><span class="count">${count}</span>
  </button>`;
}

function isSearchBox(folder) {
  return String(folder || "").startsWith("search:");
}

function searchFolderOf(acct, folder) {
  return ((accounts[acct] && accounts[acct].searchFolders) || []).find(item => item.key === folder || item.id === folder) || null;
}

function knownFolder(acct, folder) {
  if (isCategoryBox(folder)) {
    const name = categoryNameOf(folder);
    return !!((accounts[acct] && accounts[acct].categories) || []).some(item => item.name === name);
  }
  if (isSearchBox(folder)) return !!searchFolderOf(acct, folder);
  return accountFolderKeys(acct).includes(folder);
}

function boxLabel(folder, acct) {
  if (isCategoryBox(folder)) return categoryNameOf(folder);
  if (isTaskBox(folder)) return TASK_BOX_NAMES[folder];
  if (acct && acct !== "all") {
    const search = searchFolderOf(acct, folder);
    if (search && search.name) return search.name;
    const found = ((accounts[acct] && accounts[acct].liveFolders) || []).find(item => item.key === folder);
    if (found && found.name) return found.name;
  }
  if (boxNames[folder]) return boxNames[folder];
  for (const [, item] of profileEntries()) {
    const found = (item.liveFolders || []).find(entry => entry.key === folder);
    if (found && found.name) return found.name;
  }
  return "Folder";
}

function pendingOutboxCount(acct) {
  return messages.filter(m => m.pendingSend && messageInAccountView(acct, m.account)).length;
}

// Unread or total count, per folder (2026-10-28), as Outlook's folder menu
// offers: the Inbox shows unread and other folders their total until chosen.
function readFolderCountModes() {
  try { const v = JSON.parse(localStorage.getItem("mailroom-folder-counts") || "{}"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
}
let folderCountModes = readFolderCountModes();

function folderCountMode(acct, folder) {
  const v = folderCountModes[acct + "\n" + folder];
  if (v === "unread" || v === "total") return v;
  return folder === "inbox" ? "unread" : "total";
}

function setFolderCountMode(acct, folder, mode) {
  const key = acct + "\n" + folder;
  const fallback = folder === "inbox" ? "unread" : "total";
  if (mode === fallback) delete folderCountModes[key];
  else folderCountModes[key] = mode;
  try { localStorage.setItem("mailroom-folder-counts", JSON.stringify(folderCountModes)); } catch (e) {}
  render();
}

function folderBadge(acct, folder) {
  if (isTaskBox(folder)) return taskBoxCount(folder);
  if (isCategoryBox(folder)) {
    const name = categoryNameOf(folder);
    const unread = folderCountMode(acct, folder) === "unread";
    return messages.filter(m => messageInAccountView(acct, m.account) && (m.categories || []).includes(name) && messageBox(m) !== "drafts" && messageBox(m) !== "outbox" && (!unread || m.unread)).length;
  }
  if (isSearchBox(folder)) return 0;
  const pending = folder === "outbox" ? pendingOutboxCount(acct) : 0;
  const unread = folderCountMode(acct, folder) === "unread";
  if (acct === "all") {
    const rows = profileEntries().map(([, item]) => (item.liveFolders || []).find(entry => entry.key === folder)).filter(Boolean);
    if (rows.length) {
      return rows.reduce((sum, entry) => sum + (unread ? (Number(entry.unread) || 0) : (Number(entry.total) || 0)), 0) + pending;
    }
  }
  const live = accounts[acct] && accounts[acct].signedIn && accounts[acct].liveFolders;
  if (live && live.length) {
    const found = live.find(item => item.key === folder);
    if (found) return (unread ? found.unread : found.total) + pending;
  }
  if (unread) return messages.filter(m => messageInAccountView(acct, m.account) && messageBox(m) === folder && m.unread).length;
  return folderCount(acct, folder);
}

let favorites = [];

function favoriteIndex(acct, folder) {
  return favorites.findIndex(item => item.account === acct && item.box === folder);
}

function isFavorite(acct, folder) {
  return favoriteIndex(acct, folder) >= 0;
}

function addFavorite(acct, folder) {
  if (!accounts[acct] || !knownFolder(acct, folder) || isFavorite(acct, folder)) return;
  favorites.push({ account: acct, box: folder, name: boxLabel(folder, acct) });
  rememberFavorites();
  toast("Added to favorites", { error: false });
  render();
}

function removeFavorite(acct, folder) {
  const index = favoriteIndex(acct, folder);
  if (index < 0) return;
  favorites.splice(index, 1);
  if (folderPick === "fav" && account === acct && box === folder) folderPick = "folder";
  rememberFavorites();
  toast("Removed from favorites", { error: false });
  render();
}

function favoriteVisible(item) {
  if (!item || !accountInProfile(item.account)) return false;
  if (isCategoryBox(item.box) || isSearchBox(item.box)) return knownFolder(item.account, item.box) || !accounts[item.account].signedIn;
  if (knownFolder(item.account, item.box)) return true;
  return !accounts[item.account].signedIn;
}

function sectionOpen(key) {
  return !collapsedSections.has(key);
}

function sectionChevron() {
  return `<svg class="section-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.2 2.2L8 6 4.2 9.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function sectionHead(key, labelHtml, name, extraClass = "") {
  const open = sectionOpen(key);
  return `<button class="acct-label section${extraClass ? " " + extraClass : ""}" type="button" data-section="${esc(key)}" aria-expanded="${open}" aria-label="${esc((open ? "Collapse " : "Expand ") + name)}">${sectionChevron()}${labelHtml}</button>`;
}

function liveFolder(id, key) {
  return ((accounts[id] && accounts[id].liveFolders) || []).find(item => item.key === key);
}

function folderHasChildren(id, folder) {
  if (!folder || !folder.id) return false;
  return ((accounts[id] && accounts[id].liveFolders) || []).some(item => item.parentId && item.parentId === folder.id);
}

function folderHidden(id, key) {
  const folders = (accounts[id] && accounts[id].liveFolders) || [];
  const byId = new Map(folders.map(item => [item.id, item]));
  let current = liveFolder(id, key);
  const seen = new Set();
  while (current && current.parentId && !seen.has(current.parentId)) {
    seen.add(current.parentId);
    const parent = byId.get(current.parentId);
    if (!parent) break;
    if (collapsedFolders.has(id + "\n" + parent.key)) return true;
    current = parent;
  }
  return false;
}

function visibleAccountFolders(id) {
  return orderedFolderKeys(id).filter(folder => !folderHidden(id, folder));
}

const CORE_FOLDERS = new Set(["inbox", "drafts", "sent", "archive", "trash", "outbox"]);
const moreFoldersOpen = new Set((() => { try { return JSON.parse(localStorage.getItem("mailroom-more-folders") || "[]"); } catch (e) { return []; } })());

// The short folder list (the default) always shows the core folders (Inbox,
// Drafts, Sent and Outbox) and any other folder only while there is a reason
// to look at it: the folder you are in, or unread mail. The full list is the
// one Outlook shows, every everyday folder all the time.
const ALWAYS_SHOWN = new Set(["inbox", "drafts", "sent", "outbox"]);
let folderList = (() => { try { return localStorage.getItem("mailroom-folder-list") === "full" ? "full" : "short"; } catch (e) { return "short"; } })();

function folderUnread(acct, folder) {
  if (acct === "all") return profileEntries().reduce((sum, [id]) => sum + folderUnread(id, folder), 0);
  const live = accounts[acct] && accounts[acct].signedIn && accounts[acct].liveFolders;
  if (live && live.length) {
    const entry = live.find(item => item.key === folder);
    return entry ? Number(entry.unread) || 0 : 0;
  }
  return messages.filter(m => m.account === acct && messageBox(m) === folder && m.unread).length;
}

function folderEarnsPlace(acct, folder) {
  // The folder you are in is lifted out of More folders only while that list
  // is folded away. Opened from the open list, it stays where it was clicked.
  if (folderPick !== "fav" && account === acct && box === folder && !moreFoldersOpen.has(acct)) return true;
  if (ALWAYS_SHOWN.has(folder)) return true;
  return folderUnread(acct, folder) > 0;
}

// Everyday folders first; the rest wait under "More folders".
function splitAccountFolders(id) {
  const all = visibleAccountFolders(id);
  if (folderList === "short") {
    const core = all.filter(folder => folderEarnsPlace(id, folder));
    return { core, extra: all.filter(folder => !core.includes(folder)) };
  }
  const core = all.filter(folder => CORE_FOLDERS.has(folder) || folderKind(folder, id) === "junk" || (account === id && box === folder));
  const extra = all.filter(folder => !core.includes(folder));
  return { core, extra };
}

function moreFoldersToggle(id, open) {
  return `<button class="acct-item folder-sub more-folders" type="button" data-more-folders="${esc(id)}" aria-expanded="${open}">${sectionChevron()}<span class="folder-name">${open ? "Fewer folders" : "More folders"}</span></button>`;
}

// The unified folders, shortened the same way as each account's.
function allAccountsFoldersHtml(boxes) {
  if (folderList !== "short") return boxes.map(folder => folderButton("all", folder)).join("");
  const core = boxes.filter(folder => folderEarnsPlace("all", folder));
  const extra = boxes.filter(folder => !core.includes(folder));
  const open = moreFoldersOpen.has("all");
  return core.map(folder => folderButton("all", folder)).join("") + (extra.length ? moreFoldersToggle("all", open) : "") + (open ? extra.map(folder => folderButton("all", folder)).join("") : "");
}

function accountFoldersHtml(id) {
  const { core, extra } = splitAccountFolders(id);
  const open = moreFoldersOpen.has(id);
  const toggle = extra.length
    ? `<button class="acct-item folder-sub more-folders" type="button" data-more-folders="${esc(id)}" aria-expanded="${open}">${sectionChevron()}<span class="folder-name">${open ? "Fewer folders" : "More folders"}</span><span class="count">${open ? "" : extra.length}</span></button>`
    : "";
  return core.map(folder => folderButton(id, folder)).join("") + toggle + (open ? extra.map(folder => folderButton(id, folder)).join("") : "");
}

function categoryButton(id, cat) {
  const folder = "cat:" + cat.name;
  const current = account === id && box === folder;
  const on = isFavorite(id, folder);
  const name = accounts[id] ? accounts[id].name : "";
  const verb = on ? "Remove from favorites" : "Add to favorites";
  const colour = CATEGORY_COLOURS[cat.color] || "#8a8886";
  return `<div class="folder-row">
    <button class="acct-item folder-sub" type="button" data-acct="${esc(id)}" data-box="${esc(folder)}" data-cat-name="${esc(cat.name)}" aria-current="${current}">
      <span class="folder-ico"><span class="cat-dot" style="background:${colour}"></span></span><span class="folder-name">${esc(cat.name)}</span><span class="count">${folderBadge(id, folder) || ""}</span>
    </button>
    <button class="fav-pin" type="button" data-pin="${esc(id)}" data-pin-box="${esc(folder)}" aria-pressed="${on}" aria-label="${esc(verb + ": " + name + " " + cat.name)}" title="${esc(verb)}"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.7 3.6 4 .5-2.9 2.7.7 3.9L8 10.6 4.5 12.5l.7-3.9L2.3 5.9l4-.5L8 1.8z" fill="${on ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg></button>
  </div>`;
}

function categoryFoldersHtml(id) {
  const cats = (accounts[id] && accounts[id].categories) || [];
  if (!cats.length || isGoogleAccount(id)) return "";
  // Collapsible on its own, per account; the key is remembered with the others.
  const key = "cats:" + id;
  const name = ((accounts[id] && accounts[id].name) || "") + " categories";
  return sectionHead(key, "Categories", name, "quiet") + (sectionOpen(key) ? cats.map(cat => categoryButton(id, cat)).join("") : "");
}

function searchFolderButton(id, item) {
  const current = account === id && box === item.key;
  const on = isFavorite(id, item.key);
  const name = accounts[id] ? accounts[id].name : "";
  const verb = on ? "Remove from favorites" : "Add to favorites";
  return `<div class="folder-row">
    <button class="acct-item folder-sub" type="button" data-acct="${esc(id)}" data-box="${esc(item.key)}" data-folder-id="${esc(item.id)}" data-search-folder="1" aria-current="${current}">
      ${folderIcon("folder", id)}<span class="folder-name">${esc(item.name)}</span><span class="count"></span>
    </button>
    <button class="fav-pin" type="button" data-pin="${esc(id)}" data-pin-box="${esc(item.key)}" aria-pressed="${on}" aria-label="${esc(verb + ": " + name + " " + item.name)}" title="${esc(verb)}"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.7 3.6 4 .5-2.9 2.7.7 3.9L8 10.6 4.5 12.5l.7-3.9L2.3 5.9l4-.5L8 1.8z" fill="${on ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg></button>
  </div>`;
}

function searchFoldersHtml(id) {
  const list = (accounts[id] && accounts[id].searchFolders) || [];
  if (!list.length || isGoogleAccount(id)) return "";
  return `<div class="acct-label quiet">Search folders</div>` + list.map(item => searchFolderButton(id, item)).join("");
}

let folderOrder = {};
let folderDrag = null;
let suppressFolderClick = false;

function loadFolderOrder() {
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-folder-order") || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) folderOrder = parsed;
  } catch (e) {}
}

function loadMailCollapse() {
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-mail-collapse") || "{}");
    const sections = Array.isArray(parsed.sections) ? parsed.sections : [];
    const folders = Array.isArray(parsed.folders) ? parsed.folders : [];
    sections.forEach(key => {
      const id = String(key || "");
      if (id) collapsedSections.add(id);
    });
    folders.forEach(key => {
      const id = String(key || "");
      if (id.includes("\n")) collapsedFolders.add(id);
    });
  } catch (e) {}
}

function rememberMailCollapse() {
  if (!inDesktop()) return;
  const sections = [...collapsedSections].filter(key => {
    if (key === "fav" || key === "all") return true;
    const acct = accounts[String(key).replace(/^cats:/, "")];
    return !!(acct && !isSampleEmail(acct.email));
  });
  const folders = [...collapsedFolders].filter(key => {
    const id = String(key).split("\n")[0];
    const acct = accounts[id];
    return !!(acct && !isSampleEmail(acct.email));
  });
  try { localStorage.setItem("mailroom-mail-collapse", JSON.stringify({ sections, folders })); } catch (e) {}
}

function rememberFolderOrder() {
  if (!inDesktop()) return;
  const rows = {};
  Object.entries(folderOrder).forEach(([id, groups]) => {
    const acct = accounts[id];
    if (!acct || isSampleEmail(acct.email) || !groups || typeof groups !== "object") return;
    const clean = {};
    Object.entries(groups).forEach(([parent, keys]) => {
      if (!Array.isArray(keys)) return;
      clean[parent] = keys.map(key => String(key || "")).filter(Boolean);
    });
    rows[id] = clean;
  });
  try { localStorage.setItem("mailroom-folder-order", JSON.stringify(rows)); } catch (e) {}
}

loadFolderOrder();
const collapsedSections = new Set();
const collapsedFolders = new Set();
loadMailCollapse();

function siblingKey(id, key) {
  const folder = liveFolder(id, key);
  if (!folder || !folder.parentId) return "";
  const parent = ((accounts[id] && accounts[id].liveFolders) || []).find(item => item.id === folder.parentId);
  return parent ? parent.key : "";
}

function orderedFolderKeys(id) {
  const keys = accountFolderKeys(id);
  const groups = new Map();
  keys.forEach(key => {
    const parent = siblingKey(id, key);
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(key);
  });
  const saved = folderOrder[id] || {};
  groups.forEach((list, parent) => {
    const rank = new Map((saved[parent] || []).map((key, index) => [key, index]));
    list.sort((a, b) => {
      const ar = rank.has(a) ? rank.get(a) : 100000;
      const br = rank.has(b) ? rank.get(b) : 100000;
      if (ar !== br) return ar - br;
      return keys.indexOf(a) - keys.indexOf(b);
    });
  });
  const out = [];
  const seen = new Set();
  const walk = (parent) => {
    (groups.get(parent) || []).forEach(key => {
      if (seen.has(key)) return;
      seen.add(key);
      out.push(key);
      walk(key);
    });
  };
  walk("");
  keys.forEach(key => { if (!seen.has(key)) out.push(key); });
  return out;
}

function moveFolder(acct, key, targetKey, before) {
  if (!key || !targetKey || key === targetKey) return;
  if (siblingKey(acct, key) !== siblingKey(acct, targetKey)) return;
  const parent = siblingKey(acct, key);
  const current = orderedFolderKeys(acct).filter(item => siblingKey(acct, item) === parent);
  const next = current.filter(item => item !== key);
  let index = next.indexOf(targetKey);
  if (index < 0) return;
  if (!before) index += 1;
  next.splice(index, 0, key);
  if (!folderOrder[acct] || typeof folderOrder[acct] !== "object" || Array.isArray(folderOrder[acct])) folderOrder[acct] = {};
  folderOrder[acct][parent] = next;
  rememberFolderOrder();
  render();
}

// The folders right inside `key`, in the order the pane shows them.
function childFolderKeys(acct, key) {
  if (!key) return [];
  return orderedFolderKeys(acct).filter(item => siblingKey(acct, item) === key);
}

// "Sort subfolders A to Z" on a parent folder, as Outlook has it (#119).
// It saves the order a drag would, so a later drag still moves one folder.
function sortSubfolders(acct, key) {
  const children = childFolderKeys(acct, key);
  if (children.length < 2) return;
  if (!folderOrder[acct] || typeof folderOrder[acct] !== "object" || Array.isArray(folderOrder[acct])) folderOrder[acct] = {};
  const had = Object.prototype.hasOwnProperty.call(folderOrder[acct], key);
  const before = had ? folderOrder[acct][key].slice() : null;
  const name = item => boxLabel(item, acct);
  folderOrder[acct][key] = children.slice().sort((a, b) =>
    name(a).localeCompare(name(b), undefined, { sensitivity: "base", numeric: true }) || (a < b ? -1 : a > b ? 1 : 0));
  rememberFolderOrder();
  render();
  toast("Sorted the folders in " + boxLabel(key, acct) + " A to Z", {
    error: false,
    label: "Undo",
    run: () => {
      if (!folderOrder[acct]) folderOrder[acct] = {};
      if (before) folderOrder[acct][key] = before;
      else delete folderOrder[acct][key];
      rememberFolderOrder();
      render();
    }
  });
}

// The account sections of the folder pane, All accounts too.
function accountSectionKeys() {
  const ids = profileEntries().map(([id]) => id);
  return ids.length > 1 ? ["all", ...ids] : ids;
}

function setAllAccountSections(open) {
  accountSectionKeys().forEach(key => {
    if (open) collapsedSections.delete(key);
    else collapsedSections.add(key);
  });
  rememberMailCollapse();
  render();
}

function showSectionMenu(x, y, key) {
  const keys = accountSectionKeys();
  const menu = document.getElementById("row-menu");
  const anyOpen = keys.some(item => sectionOpen(item));
  const anyShut = keys.some(item => !sectionOpen(item));
  menu.innerHTML = `<button type="button" role="menuitem" data-act="collapse-all"${anyOpen ? "" : " disabled"}>Collapse all accounts</button>
    <button type="button" role="menuitem" data-act="expand-all"${anyShut ? "" : " disabled"}>Expand all accounts</button>`;
  menu.dataset.id = key;
  menu.dataset.kind = "";
  menu.dataset.child = "";
  menu.dataset.menu = "section";
  menu.setAttribute("aria-label", "Accounts");
  placeMenu(menu, x, y);
}

// Right-click on a message list group heading (#199).
function showListGroupMenu(x, y) {
  const ids = [...document.querySelectorAll("#rows [data-mail-group]")].map(b => b.dataset.mailGroup);
  const anyOpen = ids.some(id => !collapsedMailGroups.has(id));
  const anyShut = ids.some(id => collapsedMailGroups.has(id));
  const menu = document.getElementById("row-menu");
  menu.innerHTML = `<button type="button" role="menuitem" data-act="fold-groups"${anyOpen ? "" : " disabled"}>Fold all groups</button>
    <button type="button" role="menuitem" data-act="unfold-groups"${anyShut ? "" : " disabled"}>Unfold all groups</button>`;
  menu.dataset.id = "";
  menu.dataset.kind = "";
  menu.dataset.child = "";
  menu.dataset.menu = "list-groups";
  menu.setAttribute("aria-label", "Groups");
  placeMenu(menu, x, y);
}

function setAllListGroups(fold) {
  // "Older" loads more mail when it opens, so Fold all leaves it as it is.
  [...document.querySelectorAll("#rows [data-mail-group]")].map(b => b.dataset.mailGroup)
    .filter(id => !(fold && id === "older"))
    .forEach(id => { if (fold) collapsedMailGroups.add(id); else collapsedMailGroups.delete(id); });
  rememberListFolded();
  renderList();
}

function folderDescendant(acct, key, ancestor) {
  let cursor = key;
  const seen = new Set();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const parent = siblingKey(acct, cursor);
    if (!parent) return false;
    if (parent === ancestor) return true;
    cursor = parent;
  }
  return false;
}

function folderSiblingAt(acct, key, parentKey) {
  let cursor = key;
  const seen = new Set();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    if (siblingKey(acct, cursor) === parentKey) return cursor;
    const parent = siblingKey(acct, cursor);
    if (!parent) return "";
    cursor = parent;
  }
  return "";
}

function clearFolderDropMarks() {
  document.querySelectorAll(".folder-row.drop-before, .folder-row.drop-after").forEach(row => {
    row.classList.remove("drop-before", "drop-after");
  });
}

function folderGroupEnd(acct, key) {
  const rows = [...folders.querySelectorAll(".folder-row")];
  const start = rows.findIndex(row => {
    const btn = row.querySelector("[data-box]");
    return btn && btn.dataset.acct === acct && btn.dataset.box === key;
  });
  if (start < 0) return null;
  let end = rows[start];
  for (let i = start + 1; i < rows.length; i++) {
    const btn = rows[i].querySelector("[data-box]");
    if (!btn || btn.dataset.acct !== acct || !folderDescendant(acct, btn.dataset.box, key)) break;
    end = rows[i];
  }
  return end;
}

function bindFolderDrag() {
  folders.querySelectorAll(".folder-row").forEach(row => {
    row.addEventListener("pointerdown", onFolderPointerDown);
  });
}

function endFolderDrag(commit) {
  const drag = folderDrag;
  if (!drag) return;
  folderDrag = null;
  document.removeEventListener("pointermove", onFolderPointerMove);
  document.removeEventListener("pointerup", onFolderPointerUp);
  document.removeEventListener("pointercancel", onFolderPointerUp);
  clearFolderDropMarks();
  if (drag.row) drag.row.classList.remove("is-dragging");
  document.body.classList.remove("is-folder-drag");
  if (!commit || !drag.moved) return;
  suppressFolderClick = true;
  setTimeout(() => { suppressFolderClick = false; }, 0);
  if (drag.targetKey) moveFolder(drag.acct, drag.key, drag.targetKey, drag.before);
}

function onFolderPointerDown(ev) {
  if (ev.button !== 0 || folderDrag) return;
  if (ev.target.closest(".folder-twist, .fav-pin")) return;
  const btn = ev.currentTarget.querySelector("[data-box]");
  if (!btn || !btn.dataset.acct || btn.dataset.acct === "all") return;
  suppressFolderClick = false;
  folderDrag = {
    acct: btn.dataset.acct,
    key: btn.dataset.box,
    parent: siblingKey(btn.dataset.acct, btn.dataset.box),
    x: ev.clientX,
    y: ev.clientY,
    moved: false,
    row: ev.currentTarget,
    targetKey: "",
    before: false
  };
  document.addEventListener("pointermove", onFolderPointerMove);
  document.addEventListener("pointerup", onFolderPointerUp);
  document.addEventListener("pointercancel", onFolderPointerUp);
}

function onFolderPointerMove(ev) {
  const drag = folderDrag;
  if (!drag) return;
  if (!drag.moved) {
    if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 4) return;
    drag.moved = true;
    drag.row.classList.add("is-dragging");
    document.body.classList.add("is-folder-drag");
  }
  clearFolderDropMarks();
  drag.targetKey = "";
  const hit = document.elementFromPoint(ev.clientX, ev.clientY);
  const row = hit && hit.closest ? hit.closest(".folder-row") : null;
  const btn = row && row.querySelector("[data-box]");
  if (!btn || btn.dataset.acct !== drag.acct) return;
  const sibling = folderSiblingAt(drag.acct, btn.dataset.box, drag.parent);
  if (!sibling || sibling === drag.key) return;
  const direct = siblingKey(drag.acct, btn.dataset.box) === drag.parent;
  const rect = row.getBoundingClientRect();
  const before = direct && ev.clientY < rect.top + rect.height / 2;
  drag.targetKey = sibling;
  drag.before = before;
  const line = before ? row : (folderGroupEnd(drag.acct, sibling) || row);
  line.classList.add(before ? "drop-before" : "drop-after");
}

function onFolderPointerUp() {
  endFolderDrag(true);
}

window.addEventListener("blur", () => endFolderDrag(false));

function folderKind(folder, acct) {
  const key = String(folder || "");
  if (key === "inbox" || key === "drafts" || key === "outbox" || key === "sent" || key === "archive" || key === "trash") return key;
  const name = boxLabel(key, acct).trim().toLowerCase();
  if (name === "junk email" || name === "junk" || name === "spam") return "junk";
  if (name === "conversation history") return "chat";
  if (name === "rss feeds" || name === "rss subscriptions") return "rss";
  return "folder";
}

function folderIconSvg(kind) {
  const pen = `fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"`;
  const paths = {
    inbox: `<path ${pen} d="M2.3 6.6 4.4 3.3h7.2l2.1 3.3v5.6c0 .5-.4.9-.9.9H3.2c-.5 0-.9-.4-.9-.9V6.6z"/><path ${pen} d="M2.3 6.6h3l.8 1.6h3.8l.8-1.6h3"/>`,
    drafts: `<path ${pen} d="M4.2 2.3h4.8L12 5.3v8c0 .4-.3.7-.8.7H4.2c-.4 0-.8-.3-.8-.7V3c0-.4.4-.7.8-.7z"/><path ${pen} d="M8.8 2.5V5.2H12M5.3 8h5M5.3 10.3h3.2"/>`,
    outbox: `<path ${pen} d="M8 1.8v5.2M5.8 4 8 1.8 10.2 4"/><path ${pen} d="M3.2 8h2.4l.8 1.5h3.2l.8-1.5h2.4v4.6c0 .5-.4.8-.9.8H4.1c-.5 0-.9-.3-.9-.8V8z"/>`,
    sent: `<path ${pen} d="M2.3 8.2 13.5 2.8 8.7 13.5 7.3 8.8 2.3 8.2z"/><path ${pen} d="M7.3 8.8 13.5 2.8"/>`,
    archive: `<path ${pen} d="M2.2 3.1h11.6v2.3H2.2z"/><path ${pen} d="M3.3 5.4v7.1h9.4V5.4M6.2 8.3h3.6"/>`,
    trash: `<path ${pen} d="M3.1 4.3h9.8M6.2 4.2V2.8h3.6v1.4M4.4 4.3l.6 8.5h6l.6-8.5"/>`,
    junk: `<circle ${pen} cx="8" cy="8" r="5.2"/><path ${pen} d="M4.4 11.6 11.6 4.4"/>`,
    chat: `<path ${pen} d="M2.6 3.2h7.4c.4 0 .8.3.8.8v3.8c0 .4-.4.8-.8.8H6.4L4 11.2V8.6h-.6c-.4 0-.8-.4-.8-.8V4c0-.5.4-.8.8-.8z"/>`,
    rss: `<circle cx="4.1" cy="11.6" r="1.15" fill="currentColor"/><path ${pen} d="M3.2 7.2a5.2 5.2 0 0 1 5.2 5.2M3.2 4.2a8.2 8.2 0 0 1 8.2 8.2"/>`,
    folder: `<path ${pen} d="M2.2 4.4c0-.5.4-.8.9-.8h3l1.2 1.3h5.6c.5 0 .9.3.9.8v6.2c0 .5-.4.9-.9.9H3.1c-.5 0-.9-.4-.9-.9V4.4z"/>`,
    flag: `<path ${pen} d="M4 14V2.4M4 2.8h8l-2 3 2 3H4"/>`,
    snooze: `<circle ${pen} cx="8" cy="8.6" r="5"/><path ${pen} d="M6.4 6.8h3.2L6.4 10.4h3.2M3.2 2.6 1.9 3.9M12.8 2.6l1.3 1.3"/>`
  };
  return `<svg class="folder-glyph" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">${paths[kind] || paths.folder}</svg>`;
}

function folderIcon(folder, acct) {
  return `<span class="folder-ico">${folderIconSvg(folderKind(folder, acct))}</span>`;
}

function folderButton(acct, folder) {
  const current = folderPick !== "fav" && folderPick !== "task" && account === acct && box === folder;
  const count = folderBadge(acct, folder);
  const label = acct === "all" && folder === "inbox" ? "All inboxes" : boxLabel(folder, acct);
  const live = acct !== "all" && accounts[acct] && (accounts[acct].liveFolders || []).find(item => item.key === folder);
  const depth = live && live.depth ? Number(live.depth) : 0;
  const cls = acct === "all" ? "nav-item" : "acct-item folder-sub";
  const depthAttr = depth > 0 ? ` data-depth="${depth}"` : "";
  const folderIdAttr = live && live.id ? ` data-folder-id="${esc(live.id)}"` : "";
  const button = `<button class="${cls}" type="button" data-acct="${esc(acct)}" data-box="${esc(folder)}"${depthAttr}${folderIdAttr} aria-current="${current}">
    ${folderIcon(folder, acct)}<span class="folder-name">${esc(label)}</span><span class="count">${count || ""}</span>
  </button>`;
  if (acct === "all") return button;
  const twist = folderHasChildren(acct, live)
    ? `<button class="folder-twist" type="button" data-fold="${esc(acct)}" data-fold-box="${esc(folder)}" aria-expanded="${!collapsedFolders.has(acct + "\n" + folder)}" aria-label="${esc((collapsedFolders.has(acct + "\n" + folder) ? "Expand " : "Collapse ") + label)}">${sectionChevron()}</button>`
    : "";
  const on = isFavorite(acct, folder);
  const name = accounts[acct] ? accounts[acct].name : "";
  const verb = on ? "Remove from favorites" : "Add to favorites";
  const rowDepth = live ? ` data-depth="${depth}"` : "";
  return `<div class="folder-row"${rowDepth}>${twist}${button}<button class="fav-pin" type="button" data-pin="${esc(acct)}" data-pin-box="${esc(folder)}" aria-pressed="${on}" aria-label="${esc(verb + ": " + name + " " + label)}" title="${esc(verb)}"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.7 3.6 4 .5-2.9 2.7.7 3.9L8 10.6 4.5 12.5l.7-3.9L2.3 5.9l4-.5L8 1.8z" fill="${on ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg></button></div>`;
}

function favoriteButton(acct, folder) {
  const acctObj = accounts[acct];
  if (!acctObj) return "";
  const current = folderPick === "fav" && account === acct && box === folder;
  const count = folderBadge(acct, folder);
  const saved = favorites.find(item => item.account === acct && item.box === folder);
  let label = boxLabel(folder, acct);
  if (label === "Folder" && saved && saved.name) label = saved.name;
  const live = (acctObj.liveFolders || []).find(item => item.key === folder);
  const search = searchFolderOf(acct, folder);
  const folderId = search ? search.id : (live && live.id);
  const folderIdAttr = folderId ? ` data-folder-id="${esc(folderId)}"` : "";
  const catAttr = isCategoryBox(folder) ? ` data-cat-name="${esc(categoryNameOf(folder))}"` : "";
  return `<button class="nav-item fav" type="button" data-acct="${esc(acct)}" data-box="${esc(folder)}"${folderIdAttr}${catAttr} aria-current="${current}" title="${esc(acctObj.name)} ${esc(label)}">
    ${folderIcon(folder, acct)}
    <span class="fav-copy"><span class="fav-name">${esc(label)}</span><span class="meta">${esc(acctObj.name)}</span></span>
    <span class="count">${count || ""}</span>
  </button>`;
}

// ---- Favorites in the slim column (#226) ----
// With the folder pane hidden, Mail keeps its favourites as icons under the
// view buttons: a click opens one, a right click has its menu and a message
// can be dropped on it, as in the pane. A folder without an icon of its own
// shows its first letter, since every one of them would look the same.
const slimFavs = document.getElementById("rail-favs");
let slimFavsHtml = "";

function slimFavoriteButton(acct, folder) {
  const task = isTaskBox(folder);
  const count = task ? taskBoxCount(folder) : folderBadge(acct, folder);
  if (task && !count) return "";
  const saved = favorites.find(item => item.account === acct && item.box === folder);
  let label = boxLabel(folder, acct);
  if (label === "Folder" && saved && saved.name) label = saved.name;
  const live = task ? null : (accounts[acct].liveFolders || []).find(item => item.key === folder);
  const search = task ? null : searchFolderOf(acct, folder);
  const kind = task ? (folder === "task:flagged" ? "flag" : "snooze") : folderKind(folder, acct);
  const icon = isCategoryBox(folder) ? `<span class="cat-dot" style="background:${categoryColour(acct, label)}"></span>`
    : kind === "folder" ? `<span class="slim-letter">${esc(([...label.trim()][0] || "?").toUpperCase())}</span>`
    : folderIconSvg(kind);
  const full = (task ? "" : accounts[acct].name + " ") + label + (count ? " (" + count + ")" : "");
  // Two accounts' folders can look alike, so the account's colour is beside them.
  const mark = !task && profileEntries().length > 1 ? `<span class="acct-mark ${esc(accounts[acct].cls || "work")}" aria-hidden="true"></span>` : "";
  return `<button type="button" class="slim-fav" data-acct="${esc(acct)}" data-box="${esc(folder)}" data-folder-id="${esc((search && search.id) || (live && live.id) || "")}"${task ? ` data-task="1"` : ""}${isCategoryBox(folder) ? ` data-cat-name="${esc(label)}"` : ""} aria-current="${account === acct && box === folder}" title="${esc(full)}" aria-label="${esc(full)}">${mark}${icon}${count ? `<span class="slim-count" aria-hidden="true">${count > 99 ? "99+" : count}</span>` : ""}</button>`;
}

function paintSlimFavorites() {
  const shown = view === "mail" && document.body.dataset.folders === "closed" && !sideWindow && profileEntries().length > 0;
  const buttons = shown ? ["task:flagged", "task:snoozed"].map(key => slimFavoriteButton("all", key)).join("") + favorites.filter(favoriteVisible).map(item => slimFavoriteButton(item.account, item.box)).join("") : "";
  const html = buttons && buttons + `<button type="button" id="slim-more" title="Show folders" aria-label="More favorites: show folders" hidden>…</button>`;
  if (html !== slimFavsHtml) slimFavs.innerHTML = slimFavsHtml = html;
  slimFavs.hidden = !html;
  fitSlimFavorites();
}

// As many as the column has room for, then "…", which opens the pane.
function fitSlimFavorites() {
  const more = document.getElementById("slim-more");
  if (!more) return;
  const favs = [...slimFavs.querySelectorAll(".slim-fav")];
  const room = Math.floor((slimFavs.clientHeight - 8 + 4) / 36); // 32px and a 4px gap, under 8px of padding
  const fits = favs.length <= room ? favs.length : Math.max(0, room - 1);
  favs.forEach((btn, i) => { btn.hidden = i >= fits; });
  more.hidden = favs.length <= room;
}

new ResizeObserver(fitSlimFavorites).observe(slimFavs);
slimFavs.addEventListener("click", (ev) => {
  if (ev.target.closest("#slim-more")) return setFoldersOpen(true);
  const btn = ev.target.closest(".slim-fav");
  if (btn) openFolder(btn.dataset.acct, btn.dataset.box, btn.dataset.folderId, btn.dataset.task ? "task" : "fav");
});
slimFavs.addEventListener("contextmenu", (ev) => {
  const btn = ev.target.closest(".slim-fav");
  if (!btn) return;
  ev.preventDefault();
  if (!btn.dataset.task) showFolderMenu(ev.clientX, ev.clientY, btn.dataset.acct, btn.dataset.box);
});

// Calendars you've hidden stay hidden after a restart (2026-11-22: a
// Proton calendar in a Gmail account came back every time). Every change to
// the set is saved, whichever of its callers makes it.
class SavedSet extends Set {
  constructor(key) {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(key) || "[]"); } catch (e) {}
    super(Array.isArray(saved) ? saved.filter(x => typeof x === "string") : []);
    this.key = key;
  }
  save() { try { localStorage.setItem(this.key, JSON.stringify([...this])); } catch (e) {} }
  add(value) { const had = this.has(value); super.add(value); if (!had && this.key) this.save(); return this; }
  delete(value) { const gone = super.delete(value); if (gone) this.save(); return gone; }
  clear() { super.clear(); this.save(); }
}
const hiddenCal = new SavedSet("mailroom-hidden-calendars");
const dismissedLive = new Set();

function shownDateKey(date) {
  return date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
}

function miniRange() {
  if (calView !== "month") return visibleDates();
  const start = startOfWeek(calFocus);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

function miniCalendarMarkup() {
  const year = calFocus.getFullYear();
  const month = calFocus.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const cursor = startOfWeek(first);
  const range = new Set(miniRange().map(shownDateKey));
  const days = [];
  while (days.length < 42) {
    days.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
    if (days.length % 7 === 0 && cursor > last) break;
  }
  const heads = ["M", "T", "W", "T", "F", "S", "S"].map(ch => `<div class="mini-dow">${ch}</div>`).join("");
  const cells = days.map((date, i) => {
    const key = shownDateKey(date);
    const outside = date.getMonth() !== month;
    const inRange = range.has(key);
    const prev = i > 0 && range.has(shownDateKey(days[i - 1]));
    const next = i < days.length - 1 && range.has(shownDateKey(days[i + 1]));
    const today = isToday(date);
    const cls = ["mini-day", outside ? "outside" : "", inRange ? "in-range" : "", inRange && !prev ? "range-start" : "", inRange && !next ? "range-end" : ""].filter(Boolean).join(" ");
    const iso = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    const label = dowLong[date.getDay()] + " " + date.getDate() + " " + monthNames[date.getMonth()] + " " + date.getFullYear();
    return `<button class="${cls}" type="button" data-mini="${iso}" aria-label="${label}"${today ? ' aria-current="date"' : ""}${inRange ? ' aria-pressed="true"' : ""}><span class="n">${date.getDate()}</span></button>`;
  }).join("");
  return `<div class="mini-cal">
    <div class="mini-head">
      <span class="label">${monthNames[month]} ${year}</span>
      <button type="button" id="mini-prev" aria-label="Previous month"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <button type="button" id="mini-next" aria-label="Next month"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
    <div class="mini-grid" aria-label="${monthNames[month]} ${year}">${heads}${cells}</div>
  </div>`;
}

function shiftMini(dir) {
  const d = new Date(calFocus.getFullYear(), calFocus.getMonth(), calFocus.getDate());
  d.setMonth(d.getMonth() + dir);
  calFocus = d;
  render();
}

function calendarToggleHtml(acct, cal) {
  const shown = !hiddenCal.has(cal.id);
  const label = calendarPillName(acct, cal);
  const owner = calendarIsShared(acct, cal) ? calendarOwnerLabel(cal) : "";
  const ownerBit = owner && owner !== label ? ` <span class="cal-owner">· ${esc(owner)}</span>` : "";
  const sharedTitle = cal.canEdit === false ? "Shared with you" + (owner ? " by " + owner : "") + " · read-only · " : (owner ? "Shared by " + owner + " · " : "");
  const lock = cal.canEdit === false ? `<span class="cal-ro" aria-label="Read-only"><svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><rect x="2.5" y="5.2" width="7" height="5.3" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4 5.2V3.9a2 2 0 014 0v1.3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg></span>` : "";
  return `
    <div class="acct-item cal-toggle" data-cal="${esc(cal.id)}" aria-pressed="${shown ? "true" : "false"}">
      <button class="cal-dot" type="button" data-cal-dot="${esc(cal.id)}" aria-pressed="${shown ? "true" : "false"}" aria-label="${shown ? "Hide" : "Show"} ${esc(label)}"><span class="dot ${cal.cls}"></span></button>
      <button class="cal-name" type="button" data-cal-colour="${esc(cal.id)}" aria-haspopup="dialog" title="${esc(sharedTitle)}Change colour">${esc(label)}${ownerBit}${lock}</button>
    </div>`;
}

function calendarSidebarHtml() {
  const { own, shared } = calendarListParts();
  const keep = foldedCalendarIds();
  const listed = moreCalendarsOpen ? own : own.filter(row => keep.has(row.cal.id));
  const ownHtml = listed.map(row => calendarToggleHtml(row.acct, row.cal)).join("");
  const sharedHtml = moreCalendarsOpen && shared.length
    ? `<div class="acct-label quiet">Shared calendars</div>` + shared.map(row => calendarToggleHtml(row.acct, row.cal)).join("")
    : "";
  return ownHtml + sharedHtml;
}

let folderPaint = "";

// A paint that does not change the folders leaves the buttons in place.
// Replacing them dropped the keyboard focus and the hover, and rebound
// every section, on a click that only opened a message.
function commitFolderHtml(html, keepScroll) {
  if (html === folderPaint) return false;
  const scroll = keepScroll ? folders.scrollTop : 0;
  folderPaint = html;
  folders.innerHTML = html;
  if (keepScroll) folders.scrollTop = scroll;
  return true;
}

function renderFolders() {
  paintSlimFavorites();
  if (view === "settings") {
    const html = `
      <h2 class="settings-nav-title">Settings</h2>
      <button class="nav-item" type="button" id="settings-accounts" aria-current="${settingsPage === "accounts" || settingsPage === "add-account" || settingsPage === "account"}">Accounts</button>
      <button class="nav-item" type="button" id="settings-appearance" aria-current="${settingsPage === "appearance"}">Appearance</button>
      <button class="nav-item" type="button" id="settings-mail" aria-current="${settingsPage === "mail"}">Mail</button>
      <button class="nav-item" type="button" id="settings-calendar" aria-current="${settingsPage === "calendar"}">Calendar</button>
      <button class="nav-item" type="button" id="settings-assistants" aria-current="${settingsPage === "assistants"}">Assistants</button>
      <button class="nav-item" type="button" id="settings-signatures" aria-current="${settingsPage === "signatures" || settingsPage === "signature"}">Signatures</button>
      <button class="nav-item" type="button" id="settings-templates" aria-current="${settingsPage === "templates"}">Templates</button>
      <button class="nav-item" type="button" id="settings-quick-steps" aria-current="${settingsPage === "quick-steps"}">Quick Steps</button>
      <button class="nav-item" type="button" id="settings-safe-senders" aria-current="${settingsPage === "safe-senders"}">Safe senders</button>
      <button class="nav-item" type="button" id="settings-auto-reply" aria-current="${settingsPage === "auto-reply"}">Automatic replies</button>
      <button class="nav-item" type="button" id="settings-rules" aria-current="${settingsPage === "rules"}">Rules</button>
      <button class="nav-item" type="button" id="settings-software" aria-current="${settingsPage === "software"}">Software${updateWaiting ? ' <span class="update-dot" title="An update is available"></span>' : ""}</button>
      ${omarchyLook ? `<button class="nav-item" type="button" id="settings-omarchy" aria-current="${settingsPage === "omarchy"}">Omarchy</button>` : ""}
    `;
    if (!commitFolderHtml(html)) return;
    const omarchyNav = folders.querySelector("#settings-omarchy");
    if (omarchyNav) omarchyNav.onclick = () => { settingsPage = "omarchy"; render(); };
    folders.querySelector("#settings-software").onclick = () => { settingsPage = "software"; render(); };
    folders.querySelector("#settings-rules").onclick = () => { settingsPage = "rules"; render(); };
    folders.querySelector("#settings-auto-reply").onclick = () => { settingsPage = "auto-reply"; render(); };
    folders.querySelector("#settings-accounts").onclick = () => { settingsPage = "accounts"; render(); };
    folders.querySelector("#settings-mail").onclick = () => { settingsPage = "mail"; render(); };
    folders.querySelector("#settings-appearance").onclick = () => { settingsPage = "appearance"; render(); };
    folders.querySelector("#settings-calendar").onclick = () => { settingsPage = "calendar"; render(); };
    folders.querySelector("#settings-assistants").onclick = () => { settingsPage = "assistants"; render(); };
    folders.querySelector("#settings-templates").onclick = () => { settingsPage = "templates"; render(); };
    folders.querySelector("#settings-quick-steps").onclick = () => { settingsPage = "quick-steps"; editingStep = null; render(); };
    folders.querySelector("#settings-signatures").onclick = () => { settingsPage = "signatures"; render(); };
    folders.querySelector("#settings-safe-senders").onclick = () => { settingsPage = "safe-senders"; render(); };
    return;
  }
  if (view === "people") {
    const peopleIds = profileEntries();
    const count = (id) => contacts.filter(c => accountInProfile(c.account) && (id === "all" || c.account === id)).length;
    const html = `
      ${profileSwitchHtml()}
      <button class="new-mail" type="button" id="new-contact">New contact</button>
      <div class="acct-label">Contacts</div>
      ${peopleIds.length > 1 ? `<button class="nav-item" type="button" data-people="all" aria-current="${contactAccount === "all"}">
        All contacts <span class="count">${count("all")}</span>
      </button>` : ""}
      ${peopleIds.map(([id, acct]) => `
        <button class="acct-item" type="button" data-people="${id}" aria-current="${contactAccount === id}">
          <span class="dot ${acct.cls}"></span>${esc(acct.name)} <span class="count">${count(id)}</span>
        </button>
      `).join("")}
      ${listAccounts().length ? `<div class="acct-label">Contact lists</div>
      ${listsInView().map(l => `<button class="nav-item clist-item" type="button" data-clist="${esc(l.account + "\n" + l.id)}" title="${esc(accounts[l.account].name)}">
        ${esc(l.name)} <span class="count">${listAddresses(l).length}</span>
      </button>`).join("")}
      <button class="show-all" type="button" id="new-clist">New contact list</button>` : ""}
    `;
    if (!commitFolderHtml(html)) return;
    folders.querySelector("#new-contact").onclick = () => openContactForm();
    const newList = folders.querySelector("#new-clist");
    if (newList) newList.onclick = () => openContactListForm();
    folders.querySelectorAll("[data-clist]").forEach(btn => {
      btn.onclick = () => {
        const [acct, id] = btn.dataset.clist.split("\n");
        const list = contactLists.find(l => l.account === acct && l.id === id);
        if (list) openContactListForm(list);
      };
    });
    bindProfileSwitch(folders);
    folders.querySelectorAll("[data-people]").forEach(btn => {
      btn.onclick = () => {
        contactAccount = btn.dataset.people;
        const list = filteredContacts();
        if (!list.some(c => c.id === selectedContact)) selectedContact = list[0]?.id || null;
        render();
      };
    });
    return;
  }
  if (view === "calendar") {
    const html = `
      ${profileSwitchHtml()}
      <button class="new-mail" type="button" id="compose">New event</button>
      ${miniCalendarMarkup()}
      <div class="acct-label">Calendars</div>
      ${calendarSidebarHtml()}
      ${calendarListLong() ? `<button class="show-all" type="button" id="show-all-cals">${moreCalendarsOpen ? "Show less" : "Show more"}</button>` : ""}
      ${calendarEntries().length ? `<button class="show-all add-cal" type="button" id="add-cal-menu"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>Add calendar</button>` : ""}
    `;
    if (!commitFolderHtml(html, true)) return;
    folders.querySelector("#compose").onclick = () => openEventForm();
    bindProfileSwitch(folders);
    folders.querySelector("#mini-prev").onclick = () => shiftMini(-1);
    folders.querySelector("#mini-next").onclick = () => shiftMini(1);
    folders.querySelectorAll("[data-mini]").forEach(btn => {
      btn.onclick = () => {
        const parts = btn.dataset.mini.split("-").map(Number);
        calFocus = new Date(parts[0], parts[1] - 1, parts[2]);
        render();
        refreshLiveCalendar();
      };
    });
    folders.querySelectorAll("[data-cal-dot]").forEach(btn => {
      btn.onclick = () => toggleCalendar(btn.dataset.calDot);
    });
    folders.querySelectorAll("[data-cal-colour]").forEach(btn => {
      btn.onclick = () => {
        if (calColourMenu && calColourAnchor === btn) closeCalendarColour();
        else openCalendarColour(btn.dataset.calColour, btn);
      };
    });
    const showAll = folders.querySelector("#show-all-cals");
    if (showAll) showAll.onclick = () => toggleMoreCalendars();
    const addCal = folders.querySelector("#add-cal-menu");
    if (addCal) addCal.onclick = openAddCalendar;
    return;
  }
  const mailBoxes = ["inbox", "drafts", "outbox", "sent", "archive", "trash"];
  const mailIds = profileEntries();
  const hasAccounts = mailIds.length > 0;
  const favs = favorites.filter(favoriteVisible);
  // Flagged and Snoozed lead Favorites while they hold something. Drafts
  // is not one of them: it is already a folder, and it is the person's to
  // pin (feedback on 2.0).
  const tasks = hasAccounts ? ["task:flagged", "task:snoozed"].map(taskFavoriteButton).join("") : "";
  const html = `
    ${profileSwitchHtml()}
    ${hasAccounts ? `<button class="new-mail" type="button" id="compose">New mail</button>` : ""}
    ${hasAccounts && (favs.length || tasks) ? `${sectionHead("fav", "Favorites", "Favorites")}${sectionOpen("fav") ? tasks + favs.map(item => favoriteButton(item.account, item.box)).join("") : ""}` : ""}
    ${mailIds.length > 1 ? `${sectionHead("all", "All accounts", "All accounts")}${sectionOpen("all") ? allAccountsFoldersHtml(mailBoxes) : ""}` : ""}
    ${mailIds.map(([id, acct]) => `
      ${sectionHead(id, `${mailIds.length > 1 ? `<span class="acct-mark ${esc(acct.cls || "work")}" aria-hidden="true"></span>` : ""}${esc(acct.name)}`, acct.name)}
      ${sectionOpen(id) ? accountFoldersHtml(id) + categoryFoldersHtml(id) + searchFoldersHtml(id) : ""}
    `).join("")}
  `;
  if (!commitFolderHtml(html, true)) return;
  const compose = folders.querySelector("#compose");
  if (compose) compose.onclick = openCompose;
  bindProfileSwitch(folders);
  folders.querySelectorAll("[data-more-folders]").forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.moreFolders;
      if (moreFoldersOpen.has(id)) moreFoldersOpen.delete(id); else moreFoldersOpen.add(id);
      try { localStorage.setItem("mailroom-more-folders", JSON.stringify([...moreFoldersOpen])); } catch (e) {}
      renderFolders();
    };
  });
  folders.querySelectorAll("[data-section]").forEach(btn => {
    const key = btn.dataset.section;
    const accountSection = accountSectionKeys().includes(key);
    btn.onclick = (ev) => {
      // Alt+click on an account opens or closes every account, as file managers do.
      if (ev && ev.altKey && accountSection) return setAllAccountSections(!sectionOpen(key));
      if (collapsedSections.has(key)) collapsedSections.delete(key);
      else collapsedSections.add(key);
      rememberMailCollapse();
      render();
    };
    if (accountSection) {
      btn.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        showSectionMenu(ev.clientX, ev.clientY, key);
      });
    }
  });
  folders.querySelectorAll("[data-fold]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const key = btn.dataset.fold + "\n" + btn.dataset.foldBox;
      if (collapsedFolders.has(key)) collapsedFolders.delete(key);
      else collapsedFolders.add(key);
      rememberMailCollapse();
      render();
    };
  });
  bindFolderDrag();
  folders.querySelectorAll("[data-box]").forEach(btn => {
    btn.onclick = () => {
      if (suppressFolderClick) {
        suppressFolderClick = false;
        return;
      }
      openFolder(btn.dataset.acct, btn.dataset.box, btn.dataset.folderId || "", btn.dataset.task ? "task" : btn.classList.contains("fav") ? "fav" : "folder");
    };
  });
  folders.querySelectorAll(".folder-row, .fav").forEach(el => {
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      const btn = el.matches("[data-box]") ? el : el.querySelector("[data-box]");
      showFolderMenu(ev.clientX, ev.clientY, btn.dataset.acct, btn.dataset.box);
    });
  });
  folders.querySelectorAll("[data-pin]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const acct = btn.dataset.pin;
      const folder = btn.dataset.pinBox;
      if (isFavorite(acct, folder)) removeFavorite(acct, folder);
      else addFavorite(acct, folder);
    };
  });
}

