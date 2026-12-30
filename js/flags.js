// Flags, due dates and moving a conversation, moved from app.js (#310).

// ---- Flags with a due date, Mark complete and a note (#173) ----
// Microsoft keeps all three (the note is Outlook's flag text, read when a
// message opens: Graph's sync can't carry it). A Gmail star has no date or
// text, so for Gmail those stay on this computer, as Snooze does.
const FLAG_LOCAL_KEY = "mailroom-flag-local";
const flagNoteLoading = new Set();
let flagTargets = [];

function flagLocal() {
  try { const map = JSON.parse(localStorage.getItem(FLAG_LOCAL_KEY) || "{}"); return map && typeof map === "object" ? map : {}; } catch (e) { return {}; }
}

function keepFlagsLocal(list) {
  const map = flagLocal();
  (list || []).forEach(m => {
    const key = m.account + "\n" + m.id;
    if (m.flagged && (m.due || m.flagNote)) map[key] = { due: m.due || "", note: m.flagNote || "" };
    else delete map[key];
  });
  try { localStorage.setItem(FLAG_LOCAL_KEY, JSON.stringify(map)); } catch (e) {}
}

function keepFlagLocal(list, entry) {
  const map = flagLocal();
  list.forEach(m => {
    const key = m.account + "\n" + m.id;
    if (entry && (entry.due || entry.note)) map[key] = { due: entry.due || "", note: entry.note || "" };
    else delete map[key];
  });
  try { localStorage.setItem(FLAG_LOCAL_KEY, JSON.stringify(map)); } catch (e) {}
}

function flagIso(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function flagDate(day) {
  const [y, mo, d] = String(day).split("-").map(Number);
  return new Date(y, mo - 1, d);
}

// Outlook's quick dates: This week is Friday (or today from Friday on);
// Next week is next Monday.
function flagDays(now) {
  const at = n => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n); return flagIso(d); };
  const dow = now.getDay();
  return {
    today: at(0),
    tomorrow: at(1),
    "this-week": dow >= 1 && dow <= 4 ? at(5 - dow) : at(0),
    "next-week": at(((8 - dow) % 7) || 7)
  };
}

function dueLabel(day, now) {
  const days = flagDays(now || new Date());
  if (day === days.today) return "Today";
  if (day === days.tomorrow) return "Tomorrow";
  const d = flagDate(day);
  const gap = Math.round((d - flagDate(days.today)) / 86400000);
  if (gap > 1 && gap < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === (now || new Date()).getFullYear() ? undefined : "numeric" });
}

function flagDueHtml(m) {
  if (!m || !m.flagged || !m.due) return "";
  const late = m.due < flagDays(new Date()).today;
  return `<span class="flag-due${late ? " overdue" : ""}" title="${late ? "Overdue: was due " : "Due "}${esc(flagDate(m.due).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }))}">${esc(dueLabel(m.due))}</span>`;
}

// Under a message's header: what the flag says, when it's due, and the two
// things people do next.
function flagStrip(m) {
  if (!m || m.draft) return "";
  if (m.flagDone && !m.flagged) return `<div class="flag-strip done" data-flag-strip="${esc(m.id)}"><span class="flag-strip-what">Completed</span><button type="button" class="linkish" data-flag-menu="${esc(m.id)}">Flag again…</button></div>`;
  if (!m.flagged) return "";
  const late = m.due && m.due < flagDays(new Date()).today;
  const what = m.flagNote ? esc(m.flagNote) : "Follow up";
  const due = m.due ? ` · <span class="${late ? "overdue" : ""}">${late ? "overdue, was due" : "due"} ${esc(dueLabel(m.due))}</span>` : "";
  return `<div class="flag-strip${late ? " late" : ""}" data-flag-strip="${esc(m.id)}"><span class="flag-strip-what"><b>${what}</b>${due}</span><button type="button" class="linkish" data-flag-menu="${esc(m.id)}">Change…</button><button type="button" class="linkish" data-flag-complete="${esc(m.id)}">Mark complete</button></div>`;
}

function ensureFlagNote(m) {
  if (!m || !m.flagged || m.flagNote !== undefined || !serverMessage(m) || isGoogleAccount(m.account) || flagNoteLoading.has(m.id)) return;
  flagNoteLoading.add(m.id);
  openPart(m, "flagnote").then(note => { m.flagNote = String(note || "").trim(); paintReadingSoon(); })
    .catch(() => { m.flagNote = ""; })
    .finally(() => flagNoteLoading.delete(m.id));
}

// Every flagged message's note in one call, for the Flagged view.
async function loadFlagNotes(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.email || isGoogleAccount(accountId)) return;
  let notes;
  try { notes = await tauriInvoke("flag_notes", { email: acct.email }); } catch (e) { return; }
  const byId = new Map((Array.isArray(notes) ? notes : []).map(n => [n.id, String(n.note || "")]));
  messages.forEach(m => { if (m.account === accountId && m.flagged && byId.has(m.id)) m.flagNote = byId.get(m.id); });
}

function flagZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; }
}

// choice: { status: "flagged" | "complete" | "notFlagged", due?: day or "", note?: text }.
// A due or note left out keeps what each message has.
async function setFlag(targets, choice) {
  const list = (targets || []).filter(m => m && !m.draft && !m.pendingSend);
  if (!list.length) return false;
  const before = list.map(m => ({ m, flagged: m.flagged, due: m.due, note: m.flagNote, done: m.flagDone }));
  list.forEach(m => {
    if (choice.status === "flagged") {
      m.flagged = true;
      m.flagDone = false;
      if (choice.due !== undefined) m.due = choice.due;
    } else {
      m.flagged = false;
      m.due = "";
      m.flagDone = choice.status === "complete";
    }
    if (choice.note !== undefined) m.flagNote = choice.note;
  });
  keepFlagsLocal(list);
  render();
  const today = flagDays(new Date()).today;
  const zone = flagZone();
  const restore = ms => {
    ms.forEach(m => {
      const was = before.find(b => b.m === m);
      if (!was) return;
      m.flagged = was.flagged;
      m.due = was.due;
      m.flagNote = was.note;
      m.flagDone = was.done;
    });
    keepFlagsLocal(list);
    render();
  };
  const byAccount = new Map();
  list.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
  const queuedBefore = actionQueue.length;
  let failed = false;
  for (const [accountId, group] of byAccount) {
    const live = group.filter(serverMessage);
    if (!live.length) continue;
    if (isGoogleAccount(accountId)) {
      const sent = await pushMailAction(live, choice.status === "flagged" ? "flag" : "unflag", () => restore(live), rememberMessages(live));
      if (sent === false) failed = true;
      continue;
    }
    const byDue = new Map();
    live.forEach(m => {
      const k = choice.status === "flagged" ? (m.due || "") : "";
      if (!byDue.has(k)) byDue.set(k, []);
      byDue.get(k).push(m);
    });
    for (const [due, ms] of byDue) {
      const sent = await pushMailAction(ms, "setflag", () => restore(ms), rememberMessages(ms), {
        status: choice.status,
        start: today,
        due,
        zone,
        note: choice.note === undefined ? null : choice.note
      });
      if (sent === false) failed = true;
    }
  }
  if (failed || actionQueue.length !== queuedBefore) return !failed;
  const n = list.length === 1 ? "" : " " + list.length + " messages";
  if (choice.status === "complete") toast("Marked" + n + " complete", { error: false });
  else if (choice.status === "notFlagged") toast("Flag cleared" + (n ? " on" + n : ""), { error: false });
  else if (choice.note !== undefined && choice.due === undefined) toast(choice.note ? "Note saved" : "Note removed", { error: false });
  else toast(list[0].due ? "Flagged" + n + ", due " + dueLabel(list[0].due) : "Flagged" + n, { error: false });
  return true;
}

function showFlagMenu(x, y, targets) {
  const list = (targets || []).filter(m => m && !m.draft && !m.pendingSend);
  if (!list.length) return;
  flagTargets = list;
  const days = flagDays(new Date());
  const hint = key => `<span class="menu-hint">${esc(dueLabel(days[key]) === "Today" || dueLabel(days[key]) === "Tomorrow" ? flagDate(days[key]).toLocaleDateString(undefined, { weekday: "short" }) : dueLabel(days[key]))}</span>`;
  const anyNote = list.some(m => m.flagNote);
  const anyFlag = list.some(m => m.flagged);
  const google = list.every(m => isGoogleAccount(m.account));
  const menu = document.getElementById("row-menu");
  menu.innerHTML = `
    <button type="button" role="menuitem" data-flag-pick="today">Today ${hint("today")}</button>
    <button type="button" role="menuitem" data-flag-pick="tomorrow">Tomorrow ${hint("tomorrow")}</button>
    <button type="button" role="menuitem" data-flag-pick="this-week">This week ${hint("this-week")}</button>
    <button type="button" role="menuitem" data-flag-pick="next-week">Next week ${hint("next-week")}</button>
    <button type="button" role="menuitem" data-flag-pick="none">No date</button>
    <button type="button" role="menuitem" data-flag-pick="date">Pick a date…</button>
    <div class="menu-rule"></div>
    <button type="button" role="menuitem" data-flag-pick="note">${anyNote ? "Change the note…" : "Add a note…"}</button>${anyNote ? `
    <button type="button" role="menuitem" data-flag-pick="unnote">Remove the note</button>` : ""}${anyFlag ? `
    <div class="menu-rule"></div>
    <button type="button" role="menuitem" data-flag-pick="complete">Mark complete</button>
    <button type="button" role="menuitem" data-flag-pick="clear">Clear flag</button>` : ""}${google ? `
    <p class="menu-note">Dates and notes on Gmail stars are kept on this computer.</p>` : ""}`;
  menu.dataset.menu = "flag";
  menu.dataset.id = "";
  menu.setAttribute("aria-label", "Flag");
  placeMenu(menu, x, y);
}

async function runFlagPick(pick, list) {
  if (!list || !list.length) return;
  const days = flagDays(new Date());
  if (days[pick]) return setFlag(list, { status: "flagged", due: days[pick] });
  if (pick === "none") return setFlag(list, { status: "flagged", due: "" });
  if (pick === "complete") return setFlag(list, { status: "complete" });
  if (pick === "clear") return setFlag(list, { status: "notFlagged" });
  if (pick === "unnote") return setFlag(list, { status: "flagged", note: "" });
  if (pick === "date") {
    const day = await flagDateDialog(list.find(m => m.due) ? list.find(m => m.due).due : days.tomorrow);
    if (day) return setFlag(list, { status: "flagged", due: day });
    return;
  }
  if (pick === "note") {
    const text = await nameDialog("Note on the flag", "What to do about it. Outlook shows the same note.", list.find(m => m.flagNote) ? list.find(m => m.flagNote).flagNote : "", "Save");
    if (text === null || text === undefined) return;
    const clean = String(text).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 255);
    return setFlag(list, { status: "flagged", note: clean });
  }
}

function flagDateDialog(day) {
  return new Promise(resolve => {
    const layer = document.createElement("div");
    layer.id = "choose-layer";
    layer.innerHTML = `
      <div class="backdrop dim" data-choose-dismiss></div>
      <form class="dialog choose-dialog name-dialog" id="flag-date-dialog" role="dialog" aria-modal="true" aria-label="Due date">
        <h2>Due date</h2>
        <input type="date" id="flag-date-input" aria-label="Due date" value="${esc(day || "")}">
        <div class="dialog-actions"><button class="ghost" type="button" data-choose-dismiss>Cancel</button><button class="primary" type="submit">Flag</button></div>
      </form>`;
    document.body.appendChild(layer);
    const input = layer.querySelector("#flag-date-input");
    const done = value => { release(); layer.remove(); resolve(value); };
    const release = holdFocus(layer.querySelector(".dialog"), { onEscape: () => done(null), first: input });
    layer.querySelectorAll("[data-choose-dismiss]").forEach(el => { el.onclick = () => done(null); });
    layer.querySelector("form").addEventListener("submit", ev => {
      ev.preventDefault();
      if (/^\d{4}-\d{2}-\d{2}$/.test(input.value)) done(input.value);
      else input.focus();
    });
  });
}

function toggleFlag(id) {
  const msg = messageById(id);
  if (!msg) return;
  const prior = rememberMessages([msg]);
  msg.flagged = !msg.flagged;
  // A plain flag is sent bare, which takes Outlook's due date off too.
  msg.due = "";
  msg.flagDone = false;
  if (isGoogleAccount(msg.account)) keepFlagLocal([msg], null);
  toast(msg.flagged ? "Flagged" : "Flag removed", { error: false });
  render();
  pushMailAction([msg], msg.flagged ? "flag" : "unflag", () => {
    msg.flagged = prior[0].flagged;
  }, prior);
}

function deleteListed(id, onlyOne) {
  const msg = messageById(id);
  const conv = conversationFor(id);
  if (!msg || !conv) return;
  const single = onlyOne && conv.messages.length > 1;
  const removing = new Set((single ? [msg] : conv.messages).map(item => item.id));
  const keepId = removing.has(selected)
    ? (single ? (conv.messages.find(item => item.id !== id && messageBox(item) === messageBox(msg)) || {}).id : null)
    : selected;
  if (single) moveConversation({ messages: [msg] }, "trash");
  else moveConversation(conv, "trash");
  if (keepId && messages.some(item => item.id === keepId && messageBox(item) !== "trash")) {
    selected = keepId;
    render();
  }
  toastMove("Moved to Trash");
}

// Only messages sitting in Deleted Items, Archive or Junk go back to the
// Inbox. A reply of yours in Sent Items stays where it is.
function canMoveToInbox(m) {
  const where = messageBox(m);
  return where === "trash" || where === "archive" || folderKind(where, m.account) === "junk";
}

// The account's Junk folder (Junk Email, or Gmail's Spam), if it has one.
function junkKey(accountId) {
  return accountFolderKeys(accountId).find(key => folderKind(key, accountId) === "junk") || "";
}

function inJunk(m) {
  return folderKind(messageBox(m), m.account) === "junk";
}

// Report junk, as Outlook's: the message goes to Junk and the server blocks
// the sender (Gmail learns from the Spam label). One account at a time.
function canReportJunk(m) {
  return serverMessage(m) && !m.draft && !m.pendingSend && !inJunk(m) && messageBox(m) !== "drafts" && messageBox(m) !== "outbox" && !!junkKey(m.account);
}

function reportJunk(targets) {
  const list = (targets || []).filter(canReportJunk);
  if (!list.length) return false;
  const byAccount = new Map();
  list.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
  const from = new Map(list.map(m => [m, messageBox(m)]));
  const mark = undoDepth();
  const pending = [];
  byAccount.forEach((group, accountId) => pending.push(moveConversation({ messages: group }, junkKey(accountId), "junk")));
  collapseUndo(mark, { at: Date.now(), pending: Promise.all(pending), serverKind: "junk", items: list.map(message => ({ message, id: message.id, box: from.get(message) })) });
  toastMove(list.length === 1 ? "Reported as junk" : "Reported " + list.length + " messages as junk");
  return true;
}

// Report phishing (#176), Microsoft only (Gmail has no API for it): Microsoft
// gets the report and the message goes to Junk. Asked first, because the
// report can't be taken back; Undo only moves the message back.
function canReportPhish(m) {
  return canReportJunk(m) && !isGoogleAccount(m.account);
}

async function reportPhish(targets) {
  const list = (targets || []).filter(canReportPhish);
  if (!list.length) return false;
  const one = list.length === 1;
  const sure = await chooseDialog(
    one ? "Report this message as phishing?" : "Report " + list.length + " messages as phishing?",
    "Microsoft is told " + (one ? "it is" : "they are") + " a phishing attempt and " + (one ? "it moves" : "they move") + " to Junk. A report can't be taken back.",
    [{ value: "yes", label: "Report phishing", danger: true }]
  );
  if (sure !== "yes") return false;
  const byAccount = new Map();
  list.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
  const from = new Map(list.map(m => [m, messageBox(m)]));
  const mark = undoDepth();
  const pending = [];
  byAccount.forEach((group, accountId) => pending.push(moveConversation({ messages: group }, junkKey(accountId), "phish")));
  collapseUndo(mark, { at: Date.now(), pending: Promise.all(pending), serverKind: "phish", items: list.map(message => ({ message, id: message.id, box: from.get(message) })) });
  toastMove(one ? "Reported as phishing" : "Reported " + list.length + " messages as phishing");
  return true;
}

// Not junk: back to the Inbox, and the sender comes off the blocked list.
function notJunk(targets) {
  const list = (targets || []).filter(m => serverMessage(m) && inJunk(m));
  if (!list.length) return false;
  const byAccount = new Map();
  list.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
  const from = new Map(list.map(m => [m, messageBox(m)]));
  const mark = undoDepth();
  const pending = [];
  byAccount.forEach(group => pending.push(moveConversation({ messages: group }, "inbox", "notjunk")));
  collapseUndo(mark, { at: Date.now(), pending: Promise.all(pending), serverKind: "notjunk", items: list.map(message => ({ message, id: message.id, box: from.get(message) })) });
  toastMove(list.length === 1 ? "Not junk · moved to Inbox" : list.length + " messages moved to Inbox as not junk");
  return true;
}

function moveToInbox(targets) {
  const list = (targets || []).filter(canMoveToInbox);
  if (!list.length) return false;
  moveConversation({ messages: list }, "inbox");
  toastMove(list.length === 1 ? "Moved to Inbox" : "Moved " + list.length + " messages to Inbox");
  return true;
}

// Folders a message can be moved to: not Drafts or Outbox, not where it is.
function moveChoices(accountId, from) {
  const acct = accounts[accountId];
  const live = (acct && acct.liveFolders) || [];
  return accountFolderKeys(accountId)
    .filter(key => key !== from && key !== "drafts" && key !== "outbox")
    .map(key => {
      const found = live.find(item => item.key === key);
      return { key, label: boxLabel(key, accountId), depth: found ? Number(found.depth) || 0 : 0 };
    });
}

// Move the messages that sit in one folder. Your replies elsewhere in the
// thread stay put. Messages only move within their own account.
function moveToFolder(targets, key) {
  const first = (targets || [])[0];
  if (!first || !key) return false;
  const from = messageBox(first);
  const list = targets.filter(m => m.account === first.account && messageBox(m) === from && !m.pendingSend && !m.draft);
  if (!list.length || from === key) return false;
  moveConversation({ messages: list }, key);
  noteMove(first.account, key);
  const label = boxLabel(key, first.account);
  toastMove(list.length === 1 ? "Moved to " + label : "Moved " + list.length + " messages to " + label);
  return true;
}

function moveRecent() {
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-move-recent") || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function noteMove(accountId, key) {
  if (!accountId || !key || (isCategoryBox(key) || isTaskBox(key)) || isSearchBox(key)) return;
  const all = moveRecent();
  const acct = all[accountId] && typeof all[accountId] === "object" ? all[accountId] : {};
  const now = Date.now();
  const row = acct[key] && typeof acct[key] === "object" ? acct[key] : { score: 0, at: now };
  const days = Math.max(0, (now - (Number(row.at) || now)) / 86400000);
  acct[key] = { score: (Number(row.score) || 0) * Math.pow(0.5, days / 14) + 1, at: now };
  all[accountId] = acct;
  try { localStorage.setItem("mailroom-move-recent", JSON.stringify(all)); } catch (e) {}
}

function suggestedMoves(accountId, choices) {
  const recent = moveRecent()[accountId] || {};
  return choices
    .map(item => ({ item, score: recent[item.key] && Number(recent[item.key].score) || 0 }))
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(row => row.item);
}

function showMoveDialog(targets) {
  const first = (targets || [])[0];
  if (!first) return;
  const choices = moveChoices(first.account, messageBox(first));
  if (!choices.length) return;
  const acctName = (accounts[first.account] && accounts[first.account].name) || "";
  popRoot.innerHTML = `<div class="backdrop" id="backdrop"></div>
    <div class="dialog move-dialog" role="dialog" aria-modal="true" aria-labelledby="move-title">
      <h2 id="move-title">Move to</h2>
      <p class="field-hint">${esc(acctName)}</p>
      <input id="move-filter" placeholder="Find a folder" autocomplete="off" spellcheck="false" aria-label="Find a folder">
      <div class="move-list" id="move-list" role="listbox" aria-label="Folders"></div>
      <div class="dialog-actions"><button class="ghost" type="button" id="move-cancel">Cancel</button></div>
    </div>`;
  const list = popRoot.querySelector("#move-list");
  const filter = popRoot.querySelector("#move-filter");
  function paint() {
    const q = filter.value.trim().toLowerCase();
    const shown = choices.filter(item => !q || item.label.toLowerCase().includes(q));
    if (!shown.length) {
      list.innerHTML = `<p class="field-hint">No folder matches.</p>`;
      return;
    }
    let n = 0;
    const button = (item, pad) => {
      const html = `<button type="button" role="option" class="move-choice" data-key="${esc(item.key)}" style="padding-left:${12 + pad}px"${n === 0 ? ' aria-selected="true"' : ""}>${folderIcon(item.key, first.account)}<span>${esc(item.label)}</span></button>`;
      n += 1;
      return html;
    };
    const suggested = q ? [] : suggestedMoves(first.account, shown);
    const sug = suggested.length ? `<p class="move-group">Suggested</p>` + suggested.map(item => button(item, 0)).join("") + `<p class="move-group">Folders</p>` : "";
    list.innerHTML = sug + shown.map(item => button(item, q ? 0 : item.depth * 16)).join("");
  }
  const choose = key => { closePop(); moveToFolder(targets, key); };
  list.addEventListener("click", ev => {
    const btn = ev.target.closest("[data-key]");
    if (btn) choose(btn.dataset.key);
  });
  filter.addEventListener("input", paint);
  filter.addEventListener("keydown", ev => {
    if (ev.key === "Enter") {
      const firstChoice = list.querySelector("[data-key]");
      if (firstChoice) choose(firstChoice.dataset.key);
    }
    if (ev.key === "Escape") closePop();
  });
  popRoot.querySelector("#backdrop").onclick = closePop;
  popRoot.querySelector("#move-cancel").onclick = closePop;
  paint();
  filter.focus();
}

// Go to Folder (Ctrl+Y), as in new Outlook: every folder of the accounts in
// this profile, Favorites first, filtered as you type. Enter opens the
// highlighted one, the arrow keys move the highlight, Escape closes.
function goToFolderChoices() {
  const out = [];
  favorites.filter(item => accountInProfile(item.account)).forEach(item => {
    let label = boxLabel(item.box, item.account);
    if (label === "Folder" && item.name) label = item.name;
    out.push({ group: "Favorites", acct: item.account, key: item.box, label, depth: 0, fav: true, meta: accounts[item.account].name || "" });
  });
  profileAccountIds().forEach(id => {
    const acct = accounts[id];
    const live = acct.liveFolders || [];
    accountFolderKeys(id).forEach(key => {
      const found = live.find(item => item.key === key);
      out.push({ group: acct.name || acct.email || "", acct: id, key, label: boxLabel(key, id), depth: found ? Number(found.depth) || 0 : 0, meta: "" });
    });
    (acct.searchFolders || []).forEach(item => out.push({ group: acct.name || acct.email || "", acct: id, key: item.key, label: item.name || boxLabel(item.key, id), depth: 0, meta: "" }));
  });
  return out;
}

function folderIdFor(acct, key) {
  const search = searchFolderOf(acct, key);
  if (search) return search.id;
  const live = ((accounts[acct] && accounts[acct].liveFolders) || []).find(item => item.key === key);
  return (live && live.id) || "";
}

function showGoToFolder() {
  const choices = goToFolderChoices();
  if (!choices.length) return;
  popRoot.innerHTML = `<div class="backdrop" id="backdrop"></div>
    <div class="dialog move-dialog goto-dialog" role="dialog" aria-modal="true" aria-labelledby="goto-title">
      <h2 id="goto-title">Go to folder</h2>
      <input id="goto-filter" placeholder="Find a folder" autocomplete="off" spellcheck="false" aria-label="Find a folder" role="combobox" aria-controls="goto-list" aria-expanded="true">
      <div class="move-list" id="goto-list" role="listbox" aria-label="Folders"></div>
      <div class="dialog-actions"><button class="ghost" type="button" id="goto-cancel">Cancel</button></div>
    </div>`;
  const list = popRoot.querySelector("#goto-list");
  const filter = popRoot.querySelector("#goto-filter");
  let shown = [];
  let at = 0;
  function highlight() {
    list.querySelectorAll("[data-goto]").forEach(el => {
      const on = Number(el.dataset.goto) === at;
      el.setAttribute("aria-selected", on ? "true" : "false");
      if (on) el.scrollIntoView({ block: "nearest" });
    });
  }
  function paint() {
    const q = filter.value.trim().toLowerCase();
    shown = choices.filter(item => !q || item.label.toLowerCase().includes(q) || (item.group !== "Favorites" && item.group.toLowerCase().includes(q)));
    at = 0;
    if (!shown.length) {
      list.innerHTML = `<p class="field-hint">No folder matches.</p>`;
      return;
    }
    let group = null;
    list.innerHTML = shown.map((item, i) => {
      const head = item.group !== group ? `<p class="move-group">${esc(item.group)}</p>` : "";
      group = item.group;
      const meta = item.meta ? `<span class="meta">${esc(item.meta)}</span>` : "";
      return head + `<button type="button" role="option" class="move-choice" data-goto="${i}" style="padding-left:${12 + (q ? 0 : item.depth * 16)}px">${folderIcon(item.key, item.acct)}<span class="goto-name">${esc(item.label)}</span>${meta}</button>`;
    }).join("");
    highlight();
  }
  const choose = i => {
    const item = shown[i];
    if (!item) return;
    closePop();
    if (view !== "mail") setView("mail");
    openFolder(item.acct, item.key, folderIdFor(item.acct, item.key), item.fav ? "fav" : "folder");
  };
  list.addEventListener("click", ev => {
    const btn = ev.target.closest("[data-goto]");
    if (btn) choose(Number(btn.dataset.goto));
  });
  filter.addEventListener("input", paint);
  filter.addEventListener("keydown", ev => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      if (!shown.length) return;
      at = (at + (ev.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      highlight();
    }
    if (ev.key === "Enter") { ev.preventDefault(); choose(at); }
    if (ev.key === "Escape") closePop();
  });
  popRoot.querySelector("#backdrop").onclick = closePop;
  popRoot.querySelector("#goto-cancel").onclick = closePop;
  paint();
  filter.focus();
}

// ---- The command bar (Ctrl+K) ----
// One box for getting anywhere and doing anything: a command, a folder, an
// event, a person, or a search of your mail. Each command shows its
// shortcut, which is how the shortcuts get learned.
// The calendar on the day of an event found by search. Work week leaves out
// Saturday and Sunday, so a weekend event shows the whole week instead;
// otherwise the event would be off screen, and outside the synced range.
function focusCalendarOn(day) {
  if (calView === "work" && (day.getDay() === 0 || day.getDay() === 6)) calView = "week";
  calFocus = calView === "month" ? new Date(day.getFullYear(), day.getMonth(), 1) : day;
}

function openFoundEvent(id) {
  const ev = events.find(e => e.id === id) || allday.find(e => e.id === id);
  if (!ev) return setView("calendar");
  if (accounts[ev.account] && !calendarAccountVisible(ev.account)) {
    calendarBoth = false;
    rememberCalendarBoth();
    activeProfile = accountProfile(ev.account);
    rememberActiveProfile();
  }
  focusCalendarOn(dateFromDay(ev.day));
  setView("calendar");
  openEventEditor(ev.id, ev.start == null ? "all" : "timed");
}

function searchMailFor(text) {
  query = text;
  searchPick = "";
  document.getElementById("q").value = text;
  if (view !== "mail") setView("mail");
  applySearch();
}

function commandChoices() {
  const out = [];
  const add = (label, keys, run, words) => out.push({ group: "Commands", label, keys: keys || "", run, words: (label + " " + (words || "")).toLowerCase() });
  const press = (id) => () => { const btn = document.getElementById(id); if (btn) btn.click(); };
  if (view === "mail" && currentConversation() && !readWindow) {
    [["reply", "Reply", "R"], ["reply-all", "Reply all", "Shift+R"], ["forward", "Forward", "F"], ["archive", "Archive", "E"], ["delete", "Delete", "Delete"],
      ["snooze", "Snooze", ""], ["flag", "Flag or unflag", ""], ["mark-unread", "Mark as unread", ""], ["move-to", "Move to a folder", "V"], ["translate", "Translate", ""], ["print", "Print", "Ctrl+P"]]
      .forEach(([id, label, keys]) => { if (document.getElementById(id)) add(label + " this conversation", keys, press(id), "message mail"); });
  }
  if (view === "mail" && !readWindow) stepsFor(stepTargets()).forEach(step => add(step.name, stepKeys(step), () => runQuickStep(step, stepTargets()), "quick step " + stepSummary(step)));
  add("New mail", "Ctrl+N", () => { if (view !== "mail") setView("mail"); openCompose(); }, "compose write message email");
  add("New event", "", () => { if (view !== "calendar") setView("calendar"); openEventForm(); }, "meeting appointment calendar");
  add("Go to Mail", "", () => setView("mail"), "inbox");
  add("Go to Calendar", "", () => setView("calendar"), "week month day");
  add("Go to People", "", () => setView("people"), "contacts");
  add("Go to a folder…", "Ctrl+Y", () => showGoToFolder(), "move jump");
  add("Check for new mail", "F5", () => checkMailNow(), "refresh sync");
  add("Settings", "", () => setView("settings"), "preferences options accounts");
  add("Keyboard shortcuts", "?", () => showShortcuts(), "keys help");
  add("Theme: light", "", () => setTheme("light"), "appearance look colour color");
  add("Theme: dark", "", () => setTheme("dark"), "appearance look colour color night");
  add("Theme: follow the system", "", () => setTheme("system"), "appearance look auto");
  if (omarchyLook) add("Theme: Omarchy", "", () => setTheme("omarchy"), "appearance look");
  if (canZoom) {
    add("Zoom in", "Ctrl+=", () => stepZoom(1), "appearance larger bigger text size");
    add("Zoom out", "Ctrl+-", () => stepZoom(-1), "appearance smaller text size");
    add("Reset zoom", "Ctrl+0", () => setZoom(100), "appearance normal text size 100%");
  }
  LIST_DENSITIES.forEach(kind => add("Message list: " + kind, "", () => {
    listDensity = kind;
    document.body.dataset.listDensity = kind;
    try { localStorage.setItem("mailroom-list-density", kind); } catch (e) {}
  }, "density spacing rows"));
  add(folderList === "short" ? "Folder list: show every folder" : "Folder list: show the short list", "", () => {
    folderList = folderList === "short" ? "full" : "short";
    try { localStorage.setItem("mailroom-folder-list", folderList); } catch (e) {}
    render();
  }, "sidebar folders full short");
  return out;
}

function commandBarResults(text) {
  const q = text.trim().toLowerCase();
  const commands = commandChoices();
  if (!q) return commands.slice(0, 9);
  const words = q.split(/\s+/);
  // A match in the command's own name comes before one in its other words.
  const named = (item) => words.every(word => item.label.toLowerCase().includes(word));
  const matched = commands.filter(item => words.every(word => item.words.includes(word)));
  const out = matched.filter(named).concat(matched.filter(item => !named(item))).slice(0, 6);
  goToFolderChoices().filter(item => item.label.toLowerCase().includes(q)).slice(0, 5).forEach(item => out.push({
    group: "Folders", label: item.label, meta: item.group === "Favorites" ? item.meta : item.group, icon: folderIcon(item.key, item.acct),
    run: () => { if (view !== "mail") setView("mail"); openFolder(item.acct, item.key, folderIdFor(item.acct, item.key), item.fav ? "fav" : "folder"); }
  }));
  searchEvents(q, 5).forEach(ev => out.push({ group: "Calendar", label: ev.title || "(No title)", meta: eventWhen(ev, ev.start == null ? "all" : "timed") + (ev.where ? " · " + ev.where : ""), run: () => openFoundEvent(ev.id) }));
  peopleMatches(q, 4).forEach(person => out.push({
    group: "People", label: person.name, meta: person.email,
    run: () => {
      const contact = contacts.find(c => String(c.email || "").toLowerCase() === person.email.toLowerCase());
      if (!contact) return searchMailFor(person.email);
      selectedContact = contact.id;
      if (!accountInProfile(contact.account)) { activeProfile = accountProfile(contact.account); rememberActiveProfile(); }
      const ids = profileAccountIds();
      contactAccount = ids.length > 1 ? "all" : (contact.account || ids[0] || "all");
      setView("people");
    }
  }));
  out.push({ group: "Mail", label: "Search mail for “" + text.trim() + "”", keys: "", run: () => searchMailFor(text.trim()) });
  return out;
}

function showCommandBar() {
  if (sideWindow) return;
  const q = document.getElementById("q");
  if (!q) return;
  // The header field is the command bar. Ctrl+K opens it (#313).
  commandKeys = true;
  q.focus();
  q.select();
  paintSearchSuggest();
}

function rowTargets(id, child) {
  const msg = messageById(id);
  if (!msg) return [];
  if (child) return [msg];
  return messages.filter(m => m.thread === msg.thread && messageBox(m) === messageBox(msg) && m.account === msg.account);
}

// The row menu, a drop and the hover buttons. A child row is one message,
// unless its conversation is selected: then the whole selection is the target.
function actionTargets(id, child) {
  const msg = messageById(id);
  if (!msg) return [];
  if (picked.has(msg.thread)) {
    const list = pickedMessages();
    if (list.length) return list;
  }
  return rowTargets(id, child);
}

function moveConversation(conv, next, serverKind) {
  const threads = [...new Set((conv.messages || []).map(m => m.thread).filter(Boolean))];
  const openThread = (messageById(selected) || {}).thread;
  const follow = threads.includes(openThread) ? nextAfterThreads(threads) : null;
  const prior = rememberMessages(conv.messages);
  const fromBox = new Map(conv.messages.map(m => [m, messageBox(m)]));
  invalidateConversations();
  conv.messages.forEach(m => {
    const onServer = serverMessage(m);
    if (m.pendingSend && next !== "outbox") {
      m.pendingSend = false;
      m.sendAt = 0;
      m.invite = null;
    }
    if (next === "trash" && messageBox(m) !== "trash") m.previousBox = messageBox(m);
    if (next === "inbox" && m.previousBox && !onServer) m.box = m.previousBox;
    else m.box = next;
    if (next === "inbox") m.previousBox = "";
    if (next === "trash" || next === "archive") m.unread = false;
  });
  noteUnread();
  if (replyDraft && conv.messages.some(m => m.id === replyDraft.draftId)) replyDraft = null;
  stopPendingTimerIfIdle();
  let shown = "";
  if (follow !== null) shown = selectListedThread(follow);
  render();
  if (shown) revealThread(shown);
  const kind = serverKind || (next === "trash" || next === "archive" || next === "inbox" ? next : "move");
  const owner = conv.messages[0] && accounts[conv.messages[0].account];
  const folder = owner && (owner.liveFolders || []).find(item => item.key === next);
  const moving = conv.messages.slice();
  const pending = pushMailAction(conv.messages, kind, () => {
    invalidateConversations();
    prior.forEach(item => {
      const msg = messageById(item.id);
      if (!msg) return;
      msg.box = item.box;
      msg.previousBox = item.previousBox;
      msg.unread = item.unread;
      noteUnread();
    });
  }, prior, kind === "move" || kind === "junk" || kind === "phish" ? { id: folder ? folder.id : (kind === "junk" || kind === "phish" ? "" : next), key: next } : null);
  if (!undoing) {
    rememberUndo({ at: Date.now(), pending, serverKind: kind, items: moving.map(message => ({ message, id: message.id, box: fromBox.get(message) || "inbox" })) });
  }
  return pending;
}

function capturePaneCompose() {
  if (!paneCompose) return;
  const form = reading.querySelector("form.pane-compose");
  if (!form) return;
  paneCompose.from = formFromValue(form);
  paneCompose.to = parseAddresses(form.querySelector("#compose-to").value).join("; ");
  paneCompose.cc = parseAddresses(form.querySelector("#compose-cc").value).join("; ");
  paneCompose.bcc = parseAddresses(form.querySelector("#compose-bcc").value).join("; ");
  paneCompose.attachments = [...form.querySelectorAll("#compose-files [data-name]")].map(el => el.dataset.name);
  paneCompose.subject = form.querySelector("#compose-subject").value;
  paneCompose.bodyHtml = form.querySelector("#compose-body").innerHTML;
}

function paintPaneCompose() {
  reading.innerHTML = composeMarkup({
    mode: "pane",
    title: "New message",
    fromId: paneCompose.from,
    to: paneCompose.to,
    cc: paneCompose.cc,
    bcc: paneCompose.bcc,
    attachments: paneCompose.attachments,
    subject: paneCompose.subject,
    bodyHtml: paneCompose.bodyHtml,
    kind: "new"
  });
  bindCompose(reading, { mode: "pane", kind: "new", draft: paneCompose });
}

function discardInlineReply() {
  const id = replyDraft && replyDraft.draftId;
  const draft = id && messageById(id);
  replyDraft = null;
  replyView = "reply";
  let shown = "";
  if (draft) {
    draft.previousBox = "drafts";
    draft.box = "trash";
    if (selected === id) {
      const still = draft.thread && messages.some(m => m.thread === draft.thread && messageBox(m) === box);
      shown = selectListedThread(still ? draft.thread : nextAfterThreads(draft.thread ? [draft.thread] : []));
    }
  }
  render();
  if (shown) revealThread(shown);
  toast("Draft discarded", { error: false });
}

// The thread to open after these leave the list: the row below the last one
// that left, or the row above it when the last row of the list left (#278).
function nextAfterThreads(gone) {
  const order = (typeof listOrder !== "undefined" && listOrder) ? listOrder.slice() : [];
  const drop = new Set(gone || []);
  let last = -1;
  order.forEach((id, i) => { if (drop.has(id)) last = i; });
  if (last < 0) return "";
  const rest = order.filter(id => !drop.has(id));
  const removed = order.slice(0, last + 1).filter(id => drop.has(id)).length;
  const at = last - removed + 1;
  return rest[at] || rest[at - 1] || "";
}

function selectListedThread(thread) {
  const conv = thread && conversations().find(c => c.id === thread);
  selected = conv ? conv.latest.id : ((conversations()[0] && conversations()[0].latest.id) || null);
  expanded.clear();
  folded.clear();
  return (messageById(selected) || {}).thread || "";
}

function revealThread(thread) {
  if (!thread || typeof threadLines !== "function") return;
  const row = threadLines().find(el => el.dataset.thread === thread);
  if (!row) return;
  row.scrollIntoView({ block: "nearest" });
  // The rows around it are drawn now, not a frame later.
  if (typeof drawMoreList === "function") drawMoreList();
}

function serverMessage(message) {
  return !!(message && message.live && accounts[message.account] && accounts[message.account].signedIn && inDesktop());
}

function rememberMessages(list) {
  return (list || []).map(message => ({
    id: message.id,
    account: message.account,
    box: messageBox(message),
    previousBox: message.previousBox || "",
    unread: !!message.unread,
    flagged: !!message.flagged,
    live: !!message.live
  }));
}

function shiftFolderCount(accountId, key, totalDelta, unreadDelta) {
  const acct = accounts[accountId];
  const folder = acct && acct.liveFolders && acct.liveFolders.find(item => item.key === key);
  if (!folder) return;
  folder.total = Math.max(0, (Number(folder.total) || 0) + totalDelta);
  folder.unread = Math.max(0, (Number(folder.unread) || 0) + unreadDelta);
}

function applyMailShifts(prior, rawKind, destKey) {
  const kind = rawKind === "junk" || rawKind === "phish" ? "move" : rawKind === "notjunk" ? "inbox" : rawKind;
  (prior || []).filter(item => item.live && accounts[item.account] && accounts[item.account].signedIn).forEach(item => {
    if (kind === "read" && item.unread) shiftFolderCount(item.account, item.box, 0, -1);
    if (kind === "unread" && !item.unread) shiftFolderCount(item.account, item.box, 0, 1);
    if (kind === "archive" || kind === "trash" || kind === "inbox" || (kind === "move" && destKey)) {
      const dest = kind === "move" ? destKey : kind;
      if (dest === item.box) return;
      shiftFolderCount(item.account, item.box, -1, item.unread ? -1 : 0);
      shiftFolderCount(item.account, dest, 1, (dest === "inbox" || kind === "move") && item.unread ? 1 : 0);
    }
  });
}

function followMovedIds(moved) {
  (Array.isArray(moved) ? moved : []).forEach(pair => {
    const from = pair && pair.from;
    const to = pair && pair.to;
    if (!from || !to || from === to) return;
    // Through the index, or the message is not found under its new id.
    (messagesById.get(from) || []).slice().forEach(m => renameMessage(m, to));
    messages.forEach(m => {
      // A reply or forward waiting to go still answers the moved message.
      if (m.replyTo === from) m.replyTo = to;
      if (m.replyServerId === from) m.replyServerId = to;
    });
    [replyDraft, paneCompose].forEach(draft => { if (draft && draft.msgId === from) draft.msgId = to; });
    document.querySelectorAll("[data-msg]").forEach(el => { if (el.dataset.msg === from) el.dataset.msg = to; });
    if (lastMove) undoStack.forEach(move => move.items.forEach(item => { if (item.id === from) item.id = to; }));
    if (forwardFilesUnknown.delete(from)) forwardFilesUnknown.add(to);
    if (selected === from) selected = to;
  });
}
