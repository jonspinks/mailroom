// Quick Steps (2.5): one click, or Ctrl+Shift+1 to 9, that marks, flags,
// categorizes and files the mail chosen, with one Undo for the lot. Kept on
// this computer. It loads before app.js and only runs once the page is up.

const STEPS_KEY = "mailroom-quick-steps";
const STEPS_MAX = 20;
let editingStep = null;

// A step that moves to a folder or adds a category belongs to one account:
// neither exists in another. Without them it works everywhere.
function cleanStep(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = value => String(value || "").trim();
  const step = {
    id: text(raw.id).replace(/[^a-z0-9]/gi, "").slice(0, 40),
    name: text(raw.name).slice(0, 60),
    account: text(raw.account),
    read: ["read", "unread"].includes(raw.read) ? raw.read : "",
    flag: raw.flag === true,
    category: text(raw.category),
    to: ["archive", "trash", "folder"].includes(raw.to) ? raw.to : "",
    folder: text(raw.folder),
    folderName: text(raw.folderName)
  };
  if (!step.account) step.category = "";
  if (step.to !== "folder") step.folder = step.folderName = "";
  else if (!step.folder || !step.account) return null;
  return step.id && step.name && (step.read || step.flag || step.category || step.to) ? step : null;
}

function loadSteps() {
  try {
    const rows = JSON.parse(localStorage.getItem(STEPS_KEY) || "[]");
    return (Array.isArray(rows) ? rows : []).map(cleanStep).filter(Boolean).slice(0, STEPS_MAX);
  } catch (e) {
    return [];
  }
}

function saveSteps(list) {
  try {
    localStorage.setItem(STEPS_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    toast("There is no room left to save that.", { error: true });
    return false;
  }
}

function stepKeys(step) {
  const at = loadSteps().findIndex(item => item.id === step.id);
  return at >= 0 && at < 9 ? "Ctrl+Shift+" + (at + 1) : "";
}

// The steps that can run on all of this mail.
function stepsFor(list) {
  const mail = (list || []).filter(Boolean);
  return mail.length ? loadSteps().filter(step => !step.account || mail.every(m => m.account === step.account)) : [];
}

function stepSummary(step) {
  const out = [];
  if (step.category) out.push("add " + step.category);
  if (step.flag) out.push("flag");
  if (step.read) out.push("mark as " + step.read);
  if (step.to === "archive") out.push("archive");
  if (step.to === "trash") out.push("delete");
  if (step.to === "folder") out.push("move to " + stepFolderName(step));
  const text = out.join(", ");
  const acct = step.account && accounts[step.account];
  return text.charAt(0).toUpperCase() + text.slice(1) + (acct ? " · " + acct.name : "");
}

function stepFolder(step) {
  const acct = accounts[step.account];
  return moveChoices(step.account, "").find(item => item.key === step.folder) && acct ? step.folder : "";
}

function stepFolderName(step) {
  return stepFolder(step) ? boxLabel(step.folder, step.account) : step.folderName || "a folder";
}

// Why a step can't run at all: checked before anything is touched, so it
// never does half of what it says.
function stepProblem(step) {
  const change = " Change it in Settings, Quick Steps.";
  if (step.account && !accounts[step.account]) return step.name + " is for an account that isn't here any more." + change;
  if (step.to === "folder" && !stepFolder(step)) return step.name + ": the folder " + (step.folderName || "it moves mail to") + " isn't there any more." + change;
  const cats = step.category && accounts[step.account].categories;
  if (cats && !cats.some(cat => cat.name === step.category)) return step.name + ": the category " + step.category + " isn't there any more." + change;
  return "";
}

// A folder read afresh can replace a message object while a step waits.
function messageNow(m) {
  return messages.includes(m) ? m : messageById(m.id, m.account) || null;
}

function sameNames(a, b) {
  return a.length === b.length && a.every(name => b.includes(name));
}

// changes: [{ m, unread?, flagged?, due?, categories? }]. Shown at once, then
// sent one kind after another so the server sees them in order. Offline each
// waits its turn. False when the server refused one.
async function applyMailState(changes) {
  const list = changes.filter(c => c.m);
  const jobs = [];
  const push = (rows, kind, revert, extra) => {
    if (rows.length) jobs.push({ revert, send: () => pushMailAction(rows.map(c => c.m), kind, revert, prior.filter(item => rows.some(c => c.m.id === item.id)), extra) });
  };
  const prior = rememberMessages(list.map(c => c.m));
  const byNames = new Map();
  list.filter(c => c.categories && !sameNames(c.m.categories || [], c.categories)).forEach(c => {
    const key = c.m.account + "\n" + JSON.stringify(c.categories);
    if (!byNames.has(key)) byNames.set(key, []);
    byNames.get(key).push({ m: c.m, was: (c.m.categories || []).slice(), categories: c.categories });
  });
  byNames.forEach(rows => push(rows, "categorize", () => rows.forEach(c => { c.m.categories = c.was; }), { id: "", key: "", categories: rows[0].categories }));
  [true, false].forEach(on => {
    const rows = list.filter(c => c.flagged === on && !!c.m.flagged !== on).map(c => ({ m: c.m, was: { flagged: c.m.flagged, due: c.m.due, flagDone: c.m.flagDone } }));
    push(rows, on ? "flag" : "unflag", () => rows.forEach(c => Object.assign(c.m, c.was)));
  });
  [true, false].forEach(on => {
    const rows = list.filter(c => c.unread === on && !!c.m.unread !== on);
    push(rows, on ? "unread" : "read", () => rows.forEach(c => { c.m.unread = !on; noteUnread(); }));
    if (!on && mailFilter === "unread") rows.forEach(c => keptReadIds().add(c.m.id));
  });
  list.forEach(c => {
    if (c.categories) c.m.categories = c.categories.slice();
    if (c.flagged !== undefined && !!c.m.flagged !== c.flagged) {
      c.m.flagged = c.flagged;
      c.m.due = "";
      c.m.flagDone = false;
      if (isGoogleAccount(c.m.account)) keepFlagLocal([c.m], null);
    }
    if (c.unread !== undefined) { c.m.unread = c.unread; noteUnread(); }
  });
  invalidateConversations();
  if (!jobs.length) return true;
  render();
  for (let i = 0; i < jobs.length; i++) {
    if (await jobs[i].send() !== false) continue;
    // The refused one put itself back; the ones after it were never sent.
    jobs.slice(i + 1).forEach(job => job.revert());
    invalidateConversations();
    render();
    return false;
  }
  return true;
}

function mailState(m) {
  return { unread: !!m.unread, flagged: !!m.flagged, categories: (m.categories || []).slice() };
}

let stepRunning = false;

async function runQuickStep(step, targets) {
  if (readWindow || !step) return;
  const list = (targets || []).filter(m => m && !m.draft && !m.pendingSend && !["drafts", "outbox"].includes(messageBox(m)));
  if (!list.length) return toast("Choose some mail first.", { error: false });
  if (step.account && list.some(m => m.account !== step.account)) {
    const acct = accounts[step.account];
    if (acct) return toast(step.name + " is only for mail in " + acct.name + ".", { error: false });
  }
  const problem = stepProblem(step);
  if (problem) return toast(problem, { error: true });
  // A second press while the first is on its way would act on the next mail.
  if (stepRunning) return;
  stepRunning = true;
  try {
    const items = list.map(message => ({ message, id: message.id, box: messageBox(message), state: mailState(message) }));
    const wanted = step.read ? step.read === "unread" : undefined;
    const ok = await applyMailState(list.map(m => ({
      m,
      unread: wanted,
      flagged: step.flag ? true : undefined,
      categories: step.category && !(m.categories || []).includes(step.category) ? (m.categories || []).concat(step.category) : undefined
    })));
    items.forEach(item => { item.message = messageNow(item.message) || item.message; item.id = item.message.id; });
    if (!ok) {
      // pushMailAction put its own part back and said why. Put back the rest.
      await applyMailState(items.map(item => Object.assign({ m: messageNow(item.message) }, item.state)));
      return;
    }
    const to = step.to === "folder" ? step.folder : step.to;
    const pending = [];
    const mark = undoDepth();
    if (to) {
      const groups = new Map();
      items.forEach(({ message }) => {
        if (!messages.includes(message) || messageBox(message) === to) return;
        if (!groups.has(message.account)) groups.set(message.account, []);
        groups.get(message.account).push(message);
      });
      groups.forEach((group, accountId) => {
        pending.push(moveConversation({ messages: group }, to));
        if (step.to === "folder") noteMove(accountId, to);
        // Archive and Delete show mail as read; a step can say otherwise.
        if (wanted) group.forEach(m => { m.unread = true; noteUnread(); });
      });
    }
    collapseUndo(mark, { at: Date.now(), pending: Promise.all(pending), serverKind: ["archive", "trash"].includes(step.to) ? step.to : "move", items });
    picked.clear();
    pickAnchor = null;
    render();
    toastMove(step.name + (list.length > 1 ? " · " + list.length + " messages" : ""));
  } finally {
    stepRunning = false;
  }
}

function stepTargets() {
  if (picked.size) return pickedMessages();
  const conv = currentConversation();
  return conv ? conv.messages.filter(m => messageBox(m) === messageBox(conv.latest)) : [];
}

// ---- Settings ----
function renderSteps(body) {
  if (editingStep) return renderStepForm(body);
  const list = loadSteps();
  body.innerHTML = `<p class="field-hint">Do several things to a message at once. Run a step from the message's right-click menu, More, Ctrl+K, or Ctrl+Shift+1 to 9 for the first nine. One Undo puts everything back. A step never sends mail. They stay on this computer.</p>
    <div class="template-list" id="step-list">${list.length ? list.map((step, i) => `<div class="template-item"><div><strong>${esc(step.name)}</strong><span class="field-hint">${i < 9 ? `Ctrl+Shift+${i + 1} · ` : ""}${esc(stepSummary(step))}</span></div>${i ? `<button type="button" class="linkish" data-up-step="${esc(step.id)}" aria-label="Move ${esc(step.name)} up">Move up</button>` : ""}<button type="button" class="linkish" data-edit-step="${esc(step.id)}" aria-label="Edit ${esc(step.name)}">Edit</button><button type="button" class="linkish" data-drop-step="${esc(step.id)}" aria-label="Delete ${esc(step.name)}">Delete</button></div>`).join("") : `<p class="field-hint">No Quick Steps yet.</p>`}</div>
    ${list.length < STEPS_MAX ? `<button type="button" class="ghost" id="step-new">New Quick Step</button>` : ""}`;
  const add = body.querySelector("#step-new");
  if (add) add.onclick = () => { editingStep = { id: "", name: "", account: "", read: "", flag: false, category: "", to: "", folder: "" }; render(); };
  const find = id => list.findIndex(step => step.id === id);
  body.querySelectorAll("[data-edit-step]").forEach(btn => { btn.onclick = () => { editingStep = Object.assign({}, list[find(btn.dataset.editStep)]); render(); }; });
  body.querySelectorAll("[data-up-step]").forEach(btn => {
    btn.onclick = () => {
      const at = find(btn.dataset.upStep);
      list.splice(at - 1, 0, list.splice(at, 1)[0]);
      if (saveSteps(list)) render();
    };
  });
  body.querySelectorAll("[data-drop-step]").forEach(btn => {
    btn.onclick = () => {
      const step = list[find(btn.dataset.dropStep)];
      if (!step || !window.confirm("Delete the Quick Step " + step.name + "?")) return;
      if (saveSteps(list.filter(item => item !== step))) render();
    };
  });
}

function renderStepForm(body) {
  const edit = editingStep;
  const acct = accounts[edit.account];
  const option = (value, label, now) => `<option value="${esc(value)}"${value === now ? " selected" : ""}>${esc(label)}</option>`;
  const folders = acct ? moveChoices(edit.account, "").filter(item => !["archive", "trash"].includes(item.key)) : [];
  const cats = acct && !isGoogleAccount(edit.account) ? (acct.categories || []) : null;
  // What a step names stays in its list even once it has gone, so opening
  // the form doesn't quietly change it.
  const goneFolder = edit.to === "folder" && edit.folder && !folders.some(item => item.key === edit.folder);
  const goneCat = edit.category && cats && !cats.some(cat => cat.name === edit.category);
  const to = edit.to === "folder" ? "folder:" + edit.folder : edit.to;
  body.innerHTML = `<form id="step-form" class="template-form">
      <label class="field">Name<input name="name" value="${esc(edit.name)}" maxlength="60" autocomplete="off" placeholder="File under Jobs"></label>
      <label class="field">Account<select name="account">${option("", "Any account", edit.account)}${Object.entries(accounts).map(([id, a]) => option(id, a.name || a.email || id, edit.account)).join("")}</select>
        <span class="field-hint">Choose one to move to a folder or add a category.</span></label>
      <label class="field">Mark as<select name="read">${option("", "Leave as it is", edit.read)}${option("read", "Read", edit.read)}${option("unread", "Unread", edit.read)}</select></label>
      <label class="check-row"><input type="checkbox" name="flag"${edit.flag ? " checked" : ""}> Flag it</label>
      ${cats ? `<label class="field">Category<select name="category">${option("", "None", edit.category)}${goneCat ? option(edit.category, edit.category + " (gone)", edit.category) : ""}${cats.map(cat => option(cat.name, cat.name, edit.category)).join("")}</select></label>` : ""}
      <label class="field">Then<select name="to">${option("", "Leave it where it is", to)}${option("archive", "Archive", to)}${option("trash", "Delete", to)}${goneFolder ? option(to, (edit.folderName || "Folder") + " (gone)", to) : ""}${folders.length ? `<optgroup label="Move to">${folders.map(item => option("folder:" + item.key, item.label, to)).join("")}</optgroup>` : ""}</select></label>
      <p class="form-error" id="step-error" hidden></p>
      <div class="dialog-actions"><button class="ghost" type="button" id="step-cancel">Cancel</button><button class="primary" type="submit">Save</button></div>
    </form>`;
  const form = body.querySelector("#step-form");
  const read = () => {
    const data = new FormData(form);
    const where = String(data.get("to") || "");
    const folder = where.startsWith("folder:") ? where.slice(7) : "";
    Object.assign(edit, {
      name: String(data.get("name") || "").trim(), read: String(data.get("read") || ""), flag: data.get("flag") !== null,
      category: String(data.get("category") || ""), to: folder ? "folder" : where, folder,
      folderName: folder ? (folders.some(item => item.key === folder) ? boxLabel(folder, edit.account) : edit.folderName) : ""
    });
  };
  form.querySelector("[name=account]").onchange = async (ev) => {
    read();
    // Picked from the list itself, never looked up by the form's string.
    const next = Object.keys(accounts).find(id => id === ev.target.value) || "";
    // Another account's folder or category means nothing in this one.
    Object.assign(edit, { account: next, category: "" });
    if (edit.to === "folder") Object.assign(edit, { to: "", folder: "", folderName: "" });
    if (accounts[next] && !accounts[next].categories) await loadCategories(next);
    if (editingStep === edit && settingsPage === "quick-steps") render();
  };
  form.querySelector("#step-cancel").onclick = () => { editingStep = null; render(); };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    read();
    const note = form.querySelector("#step-error");
    const fail = text => { note.hidden = false; note.textContent = text; };
    if (!edit.name) return fail("Give the step a name.");
    const list = loadSteps();
    if (list.some(item => item.id !== edit.id && item.name.toLowerCase() === edit.name.toLowerCase())) return fail("There is already a step with that name.");
    const step = cleanStep(Object.assign({}, edit, { id: edit.id || "s" + Date.now().toString(36) }));
    if (!step) return fail("Choose at least one thing for it to do.");
    const at = list.findIndex(item => item.id === step.id);
    if (at >= 0) list[at] = step;
    else list.push(step);
    if (!saveSteps(list)) return;
    editingStep = null;
    toast("Saved — " + step.name, { error: false });
    render();
  };
  if (!edit.name) form.querySelector("[name=name]").focus();
}
