// Settings read on every paint (#77): kept in memory, and forgotten whenever
// anything writes local storage here, or another Mailroom window does
// (the storage event), so a change is never missed.
const storedMemo = new Map();
function storedItem(key) {
  if (!storedMemo.has(key)) {
    let value = null;
    try { value = localStorage.getItem(key); } catch (e) {}
    storedMemo.set(key, value);
  }
  return storedMemo.get(key);
}
(() => {
  try {
    const proto = Storage.prototype;
    const set = proto.setItem, remove = proto.removeItem, clear = proto.clear;
    proto.setItem = function (key, value) { storedMemo.delete(String(key)); return set.call(this, key, value); };
    proto.removeItem = function (key) { storedMemo.delete(String(key)); return remove.call(this, key); };
    proto.clear = function () { storedMemo.clear(); return clear.call(this); };
  } catch (e) {}
  window.addEventListener("storage", ev => { if (ev.key == null) storedMemo.clear(); else storedMemo.delete(ev.key); });
})();

const accounts = {
  timberworks: {
    name: "Timberworks",
    email: "jon@timberworks.example",
    cls: "work",
    yourName: "Jon",
    emails: [
      { id: "mail-timberworks", address: "jon@timberworks.example" }
    ],
    calendars: [
      { id: "cal-timberworks", name: "Calendar", cls: "work" },
      { id: "cal-timberworks-site", name: "Site", cls: "plum" }
    ],
    profile: "work"
  },
  personal: {
    name: "Personal",
    email: "jon@personal.example",
    cls: "personal",
    yourName: "Jon",
    emails: [
      { id: "mail-personal", address: "jon@personal.example" }
    ],
    calendars: [
      { id: "cal-personal", name: "Calendar", cls: "personal" },
      { id: "cal-personal-family", name: "Family", cls: "amber" }
    ],
    profile: "personal"
  }
};

let defaultEmailId = "mail-timberworks";
let defaultCalendarId = "cal-timberworks";

function allEmails() {
  const rows = [];
  Object.entries(accounts).forEach(([accountId, acct]) => {
    (acct.emails || []).forEach(item => rows.push({ accountId, acct, id: item.id, address: item.address }));
  });
  return rows;
}

function allCalendars() {
  const rows = [];
  Object.entries(accounts).forEach(([accountId, acct]) => {
    (acct.calendars || []).forEach(cal => {
      if (cal.canEdit === false && cal.id !== defaultCalendarId) return;
      rows.push({ accountId, acct, id: cal.id, name: cal.name, cls: cal.cls });
    });
  });
  return rows;
}

function activeDefaultEmail() {
  const rows = allEmails();
  return rows.find(item => item.id === defaultEmailId) || rows[0] || null;
}

function activeDefaultCalendar() {
  const rows = allCalendars();
  return rows.find(item => item.id === defaultCalendarId) || rows[0] || null;
}

function settleDefaults() {
  const email = activeDefaultEmail();
  defaultEmailId = email ? email.id : "";
  const cal = activeDefaultCalendar();
  defaultCalendarId = cal ? cal.id : "";
  Object.values(accounts).forEach(syncAccountEmail);
}

function readSavedDefaults() {
  if (!inDesktop()) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-defaults") || "null");
    if (!parsed || typeof parsed !== "object") return null;
    return {
      email: String(parsed.email || ""),
      calendar: String(parsed.calendar || "")
    };
  } catch (e) {
    return null;
  }
}

function rememberDefaults() {
  if (!inDesktop()) return;
  localStorage.setItem("mailroom-defaults", JSON.stringify({
    email: defaultEmailId || "",
    calendar: defaultCalendarId || ""
  }));
}

function adoptSavedDefaults() {
  if (!inDesktop()) return;
  const saved = readSavedDefaults();
  defaultEmailId = saved && saved.email ? saved.email : "";
  defaultCalendarId = saved && saved.calendar ? saved.calendar : "";
  settleDefaults();
}

function accountEmail(acctOrId) {
  const acct = typeof acctOrId === "string" ? accounts[acctOrId] : acctOrId;
  if (!acct) return "";
  const chosen = activeDefaultEmail();
  if (chosen && accounts[chosen.accountId] === acct) return chosen.address;
  const list = acct.emails || [];
  return (list[0] && list[0].address) || acct.email || "";
}

function syncAccountEmail(acct) {
  if (acct) acct.email = accountEmail(acct);
}

Object.values(accounts).forEach(syncAccountEmail);

function emailInUse(address, exceptAccountId) {
  const needle = String(address || "").trim().toLowerCase();
  return Object.entries(accounts).some(([id, acct]) => id !== exceptAccountId && (
    (acct.emails || []).some(item => item.address.toLowerCase() === needle)
    || (acct.email || "").toLowerCase() === needle
  ));
}

// A calendar someone shared with you can be read-only.
function calendarReadOnly(calId) {
  const cal = findCalendar(calId);
  return !!(cal && cal.canEdit === false);
}

function findCalendar(calId) {
  for (const acct of Object.values(accounts)) {
    const cal = (acct.calendars || []).find(item => item.id === calId);
    if (cal) return cal;
  }
  return null;
}

function accountForCalendar(calId) {
  return Object.entries(accounts).find(([, acct]) => (acct.calendars || []).some(cal => cal.id === calId)) || null;
}

function firstCalendar(acct) {
  const list = (acct && acct.calendars) || [];
  return list[0] || null;
}

function eventCalendar(ev) {
  return findCalendar(ev.calendar) || firstCalendar(accounts[ev.account]);
}

function eventCls(ev) {
  const cal = eventCalendar(ev);
  if (cal) return cal.cls;
  return (accounts[ev.account] && accounts[ev.account].cls) || "work";
}

function showAsOf(ev) {
  const value = ev && ev.showAs;
  return value === "free" || value === "oof" ? value : "busy";
}

function showAsLabel(value) {
  if (value === "free") return "Free";
  if (value === "oof") return "Out of office";
  return "Busy";
}

function showAsTag(ev) {
  const show = showAsOf(ev);
  if (show === "oof") return "OOO · ";
  if (show === "free") return "Free · ";
  return "";
}

function eventFace(ev) {
  const show = showAsOf(ev);
  return eventCls(ev) + (ev.tentative ? " tentative" : "") + (show === "busy" ? "" : " " + show);
}

function calendarShown(ev) {
  if (ev && ev.account && !calendarAccountVisible(ev.account)) return false;
  const cal = eventCalendar(ev);
  return cal ? !hiddenCal.has(cal.id) : true;
}

function calendarPillName(acct, cal) {
  if (!cal) return acct ? acct.name : "";
  if (cal.name === "Calendar") return acct.name;
  const same = Object.values(accounts).some(other => other !== acct && (other.calendars || []).some(item => item.name === cal.name));
  return same ? acct.name + " · " + cal.name : cal.name;
}

function calendarSelectOptions(selectedId) {
  const rows = calendarEntries();
  const listed = rows.some(([, acct]) => (acct.calendars || []).some(cal => cal.id === selectedId));
  const source = listed || !selectedId ? rows : Object.entries(accounts);
  return source.map(([, acct]) => (acct.calendars || []).filter(cal => cal.canEdit !== false || cal.id === selectedId).map(cal => {
    const label = acct.calendars.length > 1 ? acct.name + " · " + cal.name : acct.name;
    return `<option value="${esc(cal.id)}"${cal.id === selectedId ? " selected" : ""}>${esc(label)}</option>`;
  }).join("")).join("");
}

function preferredCalendarId() {
  const cal = activeDefaultCalendar();
  const owner = cal && accountForCalendar(cal.id);
  if (cal && owner && calendarAccountVisible(owner[0])) return cal.id;
  const rows = calendarRows().filter(item => item.canEdit !== false);
  return (rows[0] && rows[0].id) || "";
}

// The primary address keeps the account id as its value. An alias is
// account id, a tab, then the address, so older code that stored an account
// id still selects the mailbox.
function fromAccountId(value) {
  const raw = String(value || "");
  const cut = raw.indexOf("\t");
  const id = cut < 0 ? raw : raw.slice(0, cut);
  return accounts[id] ? id : "";
}

function fromAddress(value) {
  const raw = String(value || "");
  const cut = raw.indexOf("\t");
  return cut < 0 ? "" : raw.slice(cut + 1).trim();
}

function fromKey(accountId, address) {
  const acct = accounts[accountId];
  const primary = String(accountEmail(acct) || "").trim().toLowerCase();
  const addr = String(address || "").trim();
  if (!acct || !addr || addr.toLowerCase() === primary) return accountId;
  return accountId + "\t" + addr;
}

function sendFromAddress(value) {
  const id = fromAccountId(value);
  const addr = fromAddress(value);
  if (!id || !addr) return "";
  const primary = String(accountEmail(accounts[id]) || "").trim().toLowerCase();
  return addr.toLowerCase() === primary ? "" : addr;
}

function aliasList(acct) {
  const primary = String(accountEmail(acct) || "").trim().toLowerCase();
  const seen = new Set();
  const out = [];
  (Array.isArray(acct && acct.aliases) ? acct.aliases : []).forEach(item => {
    const addr = String(item || "").trim();
    const key = addr.toLowerCase();
    if (!addr || key === primary || seen.has(key) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return;
    seen.add(key);
    out.push(addr);
  });
  return out;
}

function microsoftPersonal(acct) {
  if (!acct || acct.provider === "google") return false;
  if (acct.profile === "personal") return true;
  return /@(outlook|hotmail|live|msn)\./i.test(String(acct.email || ""));
}

function wantsTypedFrom(acct) {
  return !!(inDesktop() && acct && acct.signedIn && microsoftPersonal(acct) && !aliasList(acct).length);
}

function fromOptions(fromId) {
  const wantedId = fromAccountId(fromId) || (accounts[fromId] ? fromId : "");
  const wantedAddr = fromAddress(fromId).toLowerCase();
  const rows = profileEntries();
  const list = rows.some(([id]) => id === wantedId) || !accounts[wantedId] ? rows : [[wantedId, accounts[wantedId]]].concat(rows);
  return list.map(([id, acct]) => {
    const aliases = aliasList(acct);
    const primaryOn = id === wantedId && !wantedAddr;
    let html = `<option value="${esc(id)}"${primaryOn ? " selected" : ""}>${esc(acct.name)} · ${esc(accountEmail(acct))}</option>`;
    aliases.forEach(addr => {
      const on = id === wantedId && addr.toLowerCase() === wantedAddr;
      html += `<option value="${esc(id + "\t" + addr)}"${on ? " selected" : ""}>${esc(acct.name)} · ${esc(addr)}</option>`;
    });
    if (wantsTypedFrom(acct)) {
      const typed = id === wantedId && !!wantedAddr && !aliases.some(addr => addr.toLowerCase() === wantedAddr);
      html += `<option value="${esc(id + "\t")}"${typed ? " selected" : ""}>${esc(acct.name)} · Another address…</option>`;
    }
    return html;
  }).join("");
}

function composeFromKey(preferred) {
  const id = fromAccountId(preferred);
  if (id && accountInProfile(id)) return fromAddress(preferred) ? fromKey(id, fromAddress(preferred)) : id;
  return defaultAccountId();
}

// The typed "Another address" lives in its own field. The select value is
// only the account id and a tab until that field is read.
function formFromValue(form) {
  if (!form) return "";
  const select = form.querySelector("#compose-from");
  if (!select) return "";
  const input = form.querySelector("#compose-alias");
  if (input && !input.hidden) return fromAccountId(select.value) + "\t" + input.value.trim();
  return select.value;
}

function defaultAccountId() {
  const chosen = activeDefaultEmail();
  if (chosen && accountInProfile(chosen.accountId)) return chosen.accountId;
  return profileAccountIds()[0] || "";
}

function composeAccountId(preferred) {
  if (preferred && accountInProfile(preferred)) return preferred;
  return defaultAccountId();
}

function toggleCalendar(id) {
  if (hiddenCal.has(id)) hiddenCal.delete(id);
  else hiddenCal.add(id);
  render();
}

// Show more folds a long calendar list. It does not change which calendars
// are drawn: the coloured dot is the only control for that.
let moreCalendarsOpen = false;
try { moreCalendarsOpen = localStorage.getItem("mailroom-more-calendars") === "1"; } catch (e) {}

function calendarIsShared(acct, cal) {
  if (!cal) return false;
  const owner = String(cal.owner || "").trim().toLowerCase();
  if (owner.includes("@")) {
    const mine = [accountEmail(acct)].concat((acct && acct.emails || []).map(item => item.address), acct && acct.aliases || []);
    return !mine.some(item => String(item || "").trim().toLowerCase() === owner);
  }
  return cal.isShared === true;
}

function calendarOwnerLabel(cal) {
  const name = String((cal && (cal.ownerName || cal.owner)) || "").trim();
  return name;
}

function calendarListParts() {
  const own = [];
  const shared = [];
  calendarEntries().forEach(([, acct]) => {
    (acct.calendars || []).forEach(cal => {
      (calendarIsShared(acct, cal) ? shared : own).push({ acct, cal });
    });
  });
  return { own, shared };
}

function foldedCalendarIds() {
  const keep = new Set();
  calendarEntries().forEach(([, acct]) => {
    const first = (acct.calendars || []).find(cal => !calendarIsShared(acct, cal));
    if (first) keep.add(first.id);
  });
  return keep;
}

function calendarListLong() {
  const { own, shared } = calendarListParts();
  const keep = foldedCalendarIds();
  return shared.length > 0 || own.some(row => !keep.has(row.cal.id));
}

function toggleMoreCalendars() {
  moreCalendarsOpen = !moreCalendarsOpen;
  try { localStorage.setItem("mailroom-more-calendars", moreCalendarsOpen ? "1" : "0"); } catch (e) {}
  renderFolders();
}

function defaultCalendarAccountId() {
  const cal = activeDefaultCalendar();
  const owner = cal && accountForCalendar(cal.id);
  if (owner && calendarAccountVisible(owner[0])) return owner[0];
  return (calendarEntries()[0] && calendarEntries()[0][0]) || "";
}

function nextCalendarColor(accountId) {
  const acct = accounts[accountId];
  const used = new Set(((acct && acct.calendars) || []).map(cal => cal.cls));
  const free = calendarPalette.find(([cls]) => !used.has(cls));
  return free ? free[0] : calendarPalette[0][0];
}

const addCalSources = [
  ["blank", "Create blank calendar"],
  ["birthdays", "Birthdays"],
  ["holidays", "Holidays"],
  ["directory", "Add from directory"],
  ["web", "Subscribe from web"],
  ["file", "Upload from file"]
];

const addCalNotes = {
  birthdays: "Birthday calendars come from a Microsoft account. They are not added on this page.",
  holidays: "Holiday calendars come from a Microsoft account. They are not added on this page.",
  directory: "Calendars from a directory stay on the Microsoft account.",
  web: "Subscribing from a web address stays on the Microsoft account.",
  file: "Uploading a calendar file stays on the Microsoft account."
};

let addCalKey = null;

function openAddCalendar() {
  const ids = calendarEntries().map(([id]) => id);
  if (!ids.length) return;
  if (addCalKey) document.removeEventListener("keydown", addCalKey);
  let page = "blank";
  let accountId = defaultCalendarAccountId();
  if (!accounts[accountId]) accountId = ids[0];
  let colourTouched = false;
  let colour = nextCalendarColor(accountId);
  let name = "";
  function closeAddCalendar() {
    if (addCalKey) document.removeEventListener("keydown", addCalKey);
    addCalKey = null;
    closePop();
  }
  addCalKey = (ev) => {
    if (ev.key !== "Escape") return;
    closeAddCalendar();
  };
  popRoot.innerHTML = `
    <div class="backdrop dim" id="backdrop"></div>
    <div class="dialog add-cal-dialog" role="dialog" aria-modal="true" aria-label="Add calendar">
      <div class="add-cal-head">
        <h2>Add calendar</h2>
        <button class="icon-btn" type="button" id="cancel" aria-label="Close" title="Close"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>
      </div>
      <div class="add-cal-body">
        <nav class="add-cal-nav" aria-label="Calendar sources">
          ${addCalSources.map(([id, label]) => `<button type="button" data-add-cal-page="${id}" aria-current="false">${esc(label)}</button>`).join("")}
        </nav>
        <div class="add-cal-pane" id="add-cal-pane"></div>
      </div>
    </div>`;
  document.getElementById("backdrop").onclick = closeAddCalendar;
  popRoot.querySelector("#cancel").onclick = closeAddCalendar;
  document.addEventListener("keydown", addCalKey);
  function paint() {
    popRoot.querySelectorAll("[data-add-cal-page]").forEach(btn => {
      btn.setAttribute("aria-current", btn.dataset.addCalPage === page ? "true" : "false");
    });
    const pane = document.getElementById("add-cal-pane");
    if (page !== "blank") {
      pane.innerHTML = `<p class="add-cal-note">${esc(addCalNotes[page] || "")}</p>`;
      return;
    }
    const many = ids.length > 1;
    const picked = calendarPalette.some(([cls]) => cls === colour) ? colour : nextCalendarColor(accountId);
    colour = picked;
    pane.innerHTML = `
      <form id="add-cal-form" novalidate>
        <input class="add-cal-title" name="name" value="${esc(name)}" placeholder="Calendar name" aria-label="Calendar name" autocomplete="off">
        <div class="field">Colour
          <div class="swatches" role="radiogroup" aria-label="Colour">
            ${calendarPalette.map(([cls, label]) => `
              <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === colour ? "true" : "false"}" aria-label="${label}" data-color="${cls}"></button>
            `).join("")}
          </div>
        </div>
        <label class="field"${many ? "" : " hidden"}>Add to
          <select name="account" aria-label="Add to">${ids.map(id => `<option value="${esc(id)}"${id === accountId ? " selected" : ""}>${esc(accounts[id].name)}</option>`).join("")}</select>
        </label>
        <p class="form-error" id="add-cal-error" hidden></p>
        <div class="dialog-actions">
          <button class="primary" type="submit">Save</button>
        </div>
      </form>`;
    const form = pane.querySelector("#add-cal-form");
    const nameInput = form.querySelector("[name=name]");
    nameInput.addEventListener("input", () => { name = nameInput.value; });
    form.querySelectorAll(".swatch").forEach(btn => {
      btn.onclick = () => {
        colourTouched = true;
        colour = btn.dataset.color;
        form.querySelectorAll(".swatch").forEach(el => el.setAttribute("aria-checked", el === btn ? "true" : "false"));
      };
    });
    const accountSelect = form.querySelector("[name=account]");
    accountSelect.onchange = () => {
      accountId = accountSelect.value;
      if (!colourTouched) {
        colour = nextCalendarColor(accountId);
        form.querySelectorAll(".swatch").forEach(el => el.setAttribute("aria-checked", el.dataset.color === colour ? "true" : "false"));
      }
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const note = document.getElementById("add-cal-error");
      const fail = (text) => { note.hidden = false; note.textContent = text; };
      const trimmed = name.trim();
      const acct = accounts[accountId];
      if (!trimmed) return fail("Enter a calendar name.");
      if (!acct) return fail("Choose an account.");
      const cls = calendarPalette.some(([item]) => item === colour) ? colour : nextCalendarColor(accountId);
      const id = "cal-" + Date.now();
      acct.calendars.push({ id, name: trimmed, cls, colourChosen: true });
      hiddenCal.delete(id);
      closeAddCalendar();
      toast("Calendar added");
      render();
    };
    nameInput.focus();
  }
  popRoot.querySelectorAll("[data-add-cal-page]").forEach(btn => {
    btn.onclick = () => {
      page = btn.dataset.addCalPage;
      paint();
    };
  });
  paint();
}

const accountPalette = [
  ["work", "Blue"],
  ["personal", "Green"],
  ["plum", "Plum"],
  ["amber", "Amber"],
  ["clay", "Clay"]
];

const calendarPalette = accountPalette.concat([
  ["leaf", "Leaf"],
  ["orange", "Orange"],
  ["pink", "Pink"],
  ["red", "Red"],
  ["gold", "Gold"],
  ["navy", "Navy"],
  ["slate", "Slate"],
  ["magenta", "Magenta"]
]);

let signatures = [
  {
    id: "sig-timberworks",
    name: "Timberworks",
    account: "timberworks",
    scope: "new",
    body: "<p><strong>Jon</strong><br>Timberworks<br><a href=\"mailto:jon@timberworks.example\">jon@timberworks.example</a></p>"
  },
  {
    id: "sig-personal",
    name: "Personal",
    account: "personal",
    scope: "all",
    body: "<p>Jon<br><a href=\"mailto:jon@personal.example\">jon@personal.example</a></p>"
  }
];
let settingsPage = "accounts";
let settingsSigId = "";
let settingsAccountId = "";

function appliedSignatureItem(accountId, kind) {
  return signatures.find(item => item.account === accountId && String(item.body || "").trim() && (item.scope === "all" || kind === "new")) || null;
}

function scopeLabel(scope) {
  return scope === "all" ? "All emails" : "New messages only";
}

function ensureWriteArea(body) {
  if (body.querySelector(".body-write")) return;
  const write = document.createElement("div");
  write.className = "body-write";
  const nodes = [...body.childNodes];
  body.prepend(write);
  nodes.forEach(node => {
    if (node.nodeType === 1 && node.dataset && node.dataset.sig) return;
    write.appendChild(node);
  });
  if (!write.childNodes.length) write.innerHTML = "<p><br></p>";
}

function paintComposeSignature(form, replace) {
  const body = form.querySelector("#compose-body");
  if (!body) return;
  ensureWriteArea(body);
  const item = appliedSignatureItem(fromAccountId(form.querySelector("#compose-from").value), form.dataset.kind);
  const sig = body.querySelector("[data-sig]");
  if (!item) {
    if (sig) sig.remove();
    return;
  }
  if (!sig || replace) putComposeSignature(body, signatureSource(item.body)).dataset.sigId = item.id;
}

// Put a signature at the end of the message, in place of any there now.
function putComposeSignature(body, html) {
  let sig = body.querySelector("[data-sig]");
  if (!sig) {
    sig = document.createElement("div");
    sig.className = "body-sig";
    sig.dataset.sig = "1";
    // Typing inside the signature would vanish: it is drawn separately and
    // replaced from its saved copy when the message is sent.
    sig.contentEditable = "false";
    body.appendChild(sig);
  }
  mountSignature(sig, html);
  return sig;
}

function signatureSource(raw) {
  // A received message can carry its own data-sig-src, so this is as
  // untrusted as any mail body.
  return sanitizeMailHtml(raw, true);
}

const colourSamples = new Map();
function colourSample(value) {
  const raw = String(value || "").trim();
  if (!raw || /^(transparent|none|inherit|initial|unset|currentcolor)$/i.test(raw)) return null;
  if (colourSamples.has(raw)) return colourSamples.get(raw);
  const found = sampleColour(raw);
  if (colourSamples.size > 500) colourSamples.clear();
  colourSamples.set(raw, found);
  return found;
}

// Colours are read on a detached canvas (#105): no node in the page, no
// style recalculation. A colour the canvas can't read (a newer CSS colour
// function, say) still goes through a probe in the page, as before.
let colourCanvas = null;
function canvasColour(raw) {
  if (colourCanvas === null) {
    try { colourCanvas = document.createElement("canvas").getContext("2d") || false; } catch (e) { colourCanvas = false; }
  }
  if (!colourCanvas) return undefined;
  const read = sentinel => {
    colourCanvas.fillStyle = sentinel;
    colourCanvas.fillStyle = raw;
    return String(colourCanvas.fillStyle);
  };
  const first = read("#010203");
  if (first !== read("#040506")) return undefined;
  let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(first);
  if (m) return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: 1 };
  m = first.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
  return undefined;
}

function sampleColour(raw) {
  const quick = canvasColour(raw);
  if (quick !== undefined) return quick;
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;left:-9999px;top:0";
  probe.style.backgroundColor = raw;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const match = computed.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
  if (!match) return null;
  return { r: +match[1], g: +match[2], b: +match[3], a: match[4] == null ? 1 : +match[4] };
}

function isPaperColour(value) {
  const sample = colourSample(value);
  if (!sample || sample.a < 0.35) return false;
  const max = Math.max(sample.r, sample.g, sample.b);
  const min = Math.min(sample.r, sample.g, sample.b);
  const light = (max + min) / 510;
  const sat = max === min ? 0 : (max - min) / max;
  return light >= 0.86 && sat <= 0.22;
}

function isDarkInk(value) {
  const sample = colourSample(value);
  if (!sample || sample.a < 0.35) return false;
  const max = Math.max(sample.r, sample.g, sample.b);
  const min = Math.min(sample.r, sample.g, sample.b);
  return (max + min) / 510 < 0.62;
}

function hasVisibleBorder(style) {
  return ["Top", "Right", "Bottom", "Left"].some(side => {
    const width = parseFloat(style["border" + side + "Width"]);
    const kind = style["border" + side + "Style"];
    return width > 0 && kind && kind !== "none" && kind !== "hidden";
  });
}

function msoBorderToCss(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const match = text.match(/^(solid|dashed|dotted|double|inset|outset)\s+(\S+)\s+([\d.]+)\s*(px|pt)$/i);
  if (!match) return "";
  return match[3] + match[4] + " " + match[1].toLowerCase() + " " + match[2];
}

function visibleBorderValue(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text || text === "none" || text === "hidden" || text === "0" || text === "0px" || text === "0pt") return false;
  return !/^(0(px|pt)?\s+)?(none|hidden)\b/.test(text);
}

function promoteMsoBorders(raw) {
  const order = [];
  const map = new Map();
  String(raw || "").split(";").forEach(part => {
    const index = part.indexOf(":");
    if (index < 0) return;
    const key = part.slice(0, index).trim().toLowerCase();
    const val = part.slice(index + 1).trim();
    if (!key || !val) return;
    if (!map.has(key)) order.push(key);
    map.set(key, val);
  });
  let changed = false;
  const setBorder = (key, css) => {
    if (!css || visibleBorderValue(map.get(key))) return;
    map.set(key, css);
    if (!order.includes(key)) order.push(key);
    changed = true;
  };
  setBorder("border", msoBorderToCss(map.get("mso-border-alt")));
  ["top", "right", "bottom", "left"].forEach(side => {
    setBorder("border-" + side, msoBorderToCss(map.get("mso-border-" + side + "-alt")));
  });
  if (!changed) return raw;
  return order.map(key => key + ":" + map.get(key)).join(";");
}

function buttonLike(node) {
  const tag = node.tagName || "";
  if (!/^(A|SPAN|TD|P|DIV)$/.test(tag)) return false;
  const text = (node.textContent || "").replace(/\s+/g, " ").trim();
  if (!text || text.length > 48) return false;
  if (tag !== "A" && tag !== "SPAN" && [...node.querySelectorAll("a,span")].some(el => (el.textContent || "").replace(/\s+/g, " ").trim() === text)) return false;
  const style = node.style;
  const pad = ["Top", "Right", "Bottom", "Left"].some(side => parseFloat(style["padding" + side]) >= 4);
  const radius = parseFloat(style.borderRadius) > 0;
  const block = style.display === "inline-block" || style.display === "block";
  return radius || (pad && (block || tag === "A" || tag === "TD"));
}

function ensureFillBorder(node) {
  if (!buttonLike(node)) return;
  const attr = node.getAttribute("bgcolor") || "";
  if (attr && !node.style.backgroundColor && !isPaperColour(attr)) node.style.backgroundColor = attr;
  const bg = node.style.backgroundColor;
  if (!bg || isPaperColour(bg)) return;
  if (hasVisibleBorder(node.style)) return;
  node.style.border = "1px solid " + bg;
}

function vmlAttr(text, name) {
  const match = String(text || "").match(new RegExp(name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match ? (match[1] || match[2] || match[3] || "") : "";
}

function liftVmlButtons(doc) {
  const comments = [];
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach(comment => {
    const text = comment.nodeValue || "";
    if (!/<\s*v:(?:round)?rect\b/i.test(text)) return;
    const center = text.match(/<center[^>]*>([\s\S]*?)<\/center>/i);
    const label = (center ? center[1] : text).replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
    if (!label || label.length > 48) return;
    const exists = [...doc.body.querySelectorAll("a,span,td,p,div")].some(el => (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase() === label.toLowerCase());
    if (exists) return;
    const fill = vmlAttr(text, "fillcolor");
    const stroke = vmlAttr(text, "strokecolor");
    const href = vmlAttr(text, "href").trim();
    const link = href && !/^\s*javascript:/i.test(href);
    const el = doc.createElement(link ? "a" : "span");
    if (link) el.setAttribute("href", href);
    el.textContent = label;
    const bg = fill && !/^none$/i.test(fill) && !isPaperColour(fill) ? fill : "";
    const edge = stroke && !/^none$/i.test(stroke) ? stroke : (bg || "#8a8886");
    const bits = ["display:inline-block", "padding:8px 16px", "text-decoration:none", "border-radius:4px", "border:1px solid " + edge];
    if (bg) bits.push("background-color:" + bg, "color:#ffffff");
    el.setAttribute("style", bits.join(";"));
    const parent = comment.parentNode;
    if (parent && parent.nodeType === 1) parent.insertBefore(el, comment);
    else doc.body.appendChild(el);
  });
}

function restoreSignatureBoxes(doc) {
  if (!doc || !doc.body) return;
  liftVmlButtons(doc);
  doc.body.querySelectorAll("[style]").forEach(node => {
    const raw = node.getAttribute("style") || "";
    const next = promoteMsoBorders(raw);
    if (next !== raw) node.setAttribute("style", next);
  });
  doc.body.querySelectorAll("*").forEach(ensureFillBorder);
}

function signatureFromClipboard(raw) {
  const full = String(raw || "");
  const styles = full.match(/<style[\s\S]*?<\/style>/gi) || [];
  let body = htmlFragment(full);
  styles.forEach(tag => {
    if (!body.includes(tag)) body = tag + body;
  });
  const doc = new DOMParser().parseFromString(signatureSource(body), "text/html");
  restoreSignatureBoxes(doc);
  const styleHtml = [...doc.querySelectorAll("style")].map(node => {
    const html = node.outerHTML;
    node.remove();
    return html;
  }).join("");
  return styleHtml + doc.body.innerHTML;
}

function signatureDark() {
  const theme = document.documentElement.dataset.theme || "dark";
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function signatureCss(css, dark) {
  if (typeof CSSStyleSheet !== "function" || typeof CSSRule === "undefined") return "";
  const safe = String(css || "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!--|-->/g, "")
    .replace(/@import[^;]+;/gi, "");
  let sheet;
  try {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(safe);
  } catch (e) {
    return "";
  }
  const write = rules => [...rules].map(rule => {
    if (rule.type === CSSRule.STYLE_RULE) {
      if (dark) {
        const style = rule.style;
        const bg = style.getPropertyValue("background-color");
        const shorthand = style.getPropertyValue("background");
        if ((bg && isPaperColour(bg)) || (shorthand && isPaperColour(shorthand))) {
          style.removeProperty("background");
          style.removeProperty("background-color");
          style.removeProperty("background-image");
        }
        const kept = style.getPropertyValue("background-color") && !isPaperColour(style.getPropertyValue("background-color"));
        const ink = style.getPropertyValue("color");
        if (ink && isDarkInk(ink) && !kept && !hasVisibleBorder(style)) style.removeProperty("color");
        if (!style.length) return "";
      }
      [...rule.style].forEach(prop => {
        const value = rule.style.getPropertyValue(prop);
        if (/url\(/i.test(value) && stripRemoteStyle(prop + ":" + value).blocked) rule.style.removeProperty(prop);
      });
      if (!rule.style.length) return "";
      const sel = String(rule.selectorText || "").trim();
      if (!sel || /[{}]/.test(sel)) return "";
      return sel + "{" + rule.style.cssText + "}";
    }
    if (rule.type === CSSRule.MEDIA_RULE) return "@media " + rule.conditionText + "{" + write(rule.cssRules) + "}";
    if (rule.type === CSSRule.SUPPORTS_RULE) return "@supports " + rule.conditionText + "{" + write(rule.cssRules) + "}";
    if (rule.type === CSSRule.FONT_FACE_RULE) return rule.cssText;
    return "";
  }).join("");
  return write(sheet.cssRules);
}

// Style blocks removed on the parsed tree, never by pattern: a regex over
// markup can cut a comment open and bring what it hid back to life.
function signatureSendable(raw) {
  const doc = new DOMParser().parseFromString(signatureSource(raw), "text/html");
  doc.querySelectorAll("style").forEach(node => node.remove());
  return doc.body ? doc.body.innerHTML : "";
}

function paintMountedSignature(el) {
  const raw = el._mailSig || "";
  const dark = signatureDark();
  if (!String(raw).trim()) {
    delete el.dataset.sigSrc;
    el.innerHTML = "";
    el.classList.add("empty");
    const root = el.shadowRoot || el.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{color:inherit}</style>Nothing to preview";
    return;
  }
  el.classList.remove("empty");
  el.dataset.sigSrc = encodeURIComponent(raw);
  el.innerHTML = signatureSendable(raw);
  const root = el.shadowRoot || el.attachShadow({ mode: "open" });
  const doc = new DOMParser().parseFromString(signatureSource(raw), "text/html");
  restoreSignatureBoxes(doc);
  const css = [...doc.querySelectorAll("style")].map(node => node.textContent || "").join("\n");
  doc.querySelectorAll("script, style, iframe, object, embed, link, meta, base").forEach(node => node.remove());
  doc.querySelectorAll("*").forEach(node => {
    [...node.attributes].forEach(attr => {
      if (/^on/i.test(attr.name)) node.removeAttribute(attr.name);
      if ((attr.name === "href" || attr.name === "src") && /^\s*javascript:/i.test(attr.value)) node.removeAttribute(attr.name);
    });
  });
  if (dark) adaptSignatureForDark(doc);
  const scoped = signatureCss(css, dark);
  // "<" as a CSS escape: one pass of removing "</style" can leave another.
  const block = scoped ? "<style>" + scoped.replace(/</g, "\\3c ") + "</style>" : "";
  const frame = "<style>:host{display:block;max-width:100%}table{max-width:100%}img{max-width:100%;height:auto}</style>";
  const ink = dark ? "<style>:host{color:#fff}a{color:#9cccf5}</style>" : "";
  root.innerHTML = frame + block + doc.body.innerHTML + ink;
}

function adaptSignatureForDark(doc) {
  const walk = (node, onFill) => {
    if (!node || node.nodeType !== 1) return;
    const style = node.style;
    const bgAttr = node.getAttribute("bgcolor") || "";
    const fill = style.backgroundColor || bgAttr;
    const paper = fill && isPaperColour(fill);
    const solid = fill && !paper && colourSample(fill) && colourSample(fill).a >= 0.35;
    if (paper) {
      style.removeProperty("background");
      style.removeProperty("background-color");
      style.removeProperty("background-image");
    }
    if (bgAttr && isPaperColour(bgAttr)) node.removeAttribute("bgcolor");
    if (node.hasAttribute("background")) node.removeAttribute("background");
    const keepInk = onFill || !!solid || hasVisibleBorder(style);
    if (!keepInk && style.color && isDarkInk(style.color)) style.removeProperty("color");
    if (!String(node.getAttribute("style") || "").trim()) node.removeAttribute("style");
    [...node.children].forEach(child => walk(child, onFill || !!solid));
  };
  if (doc.body) walk(doc.body, false);
}

function mountSignature(el, raw) {
  el._mailSig = String(raw || "");
  paintMountedSignature(el);
}

function storedSignatureSource(el) {
  const encoded = el.getAttribute("data-sig-src") || "";
  if (!encoded) return el._mailSig || "";
  try { return decodeURIComponent(encoded); } catch (e) { return el._mailSig || ""; }
}

function mountReadSignatures(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll(".body-sig[data-sig-src]").forEach(el => {
    if (el.closest("#compose-body")) return;
    // Only your own unsent mail carries a signature to draw. In received
    // mail the attribute is the sender's, and drawing it would load their
    // pictures past the remote-content block.
    const card = el.closest("[data-pick]");
    const owner = card && messages.find(m => m.id === card.dataset.pick);
    if (!owner || !(owner.draft || owner.pendingSend || messageBox(owner) === "drafts" || messageBox(owner) === "outbox")) return;
    const raw = storedSignatureSource(el);
    if (!raw || (el.shadowRoot && el._mailSig === raw)) return;
    mountSignature(el, raw);
  });
}

function inSignature(node) {
  return !!(node && node.closest && node.closest(".body-sig"));
}

// A signature drawn live (compose, or a received data-sig-src) styles itself
// in a shadow root. One that arrived as plain mail HTML, like your own in
// Sent Items, takes the message's stylesheet like the rest of the mail.
function inMountedSignature(node) {
  const sig = node && node.closest && node.closest(".body-sig");
  return !!(sig && (sig.shadowRoot || sig._mailSig != null));
}

function refreshSignatures() {
  document.querySelectorAll(".sig-live, .body-sig").forEach(el => {
    if (el._mailSig != null) paintMountedSignature(el);
  });
  // A theme change turns designed mail over, or back (turnMailOver).
  const reading = document.getElementById("reading");
  if (reading && typeof fitWideMail === "function") fitWideMail(reading);
}

const messages = [
  {
    id: "pipe-old",
    thread: "pipeline",
    seq: 10,
    account: "timberworks",
    from: "Maya Chen",
    email: "maya.chen@timberworks.example",
    initials: "MC",
    color: "#0f6cbd",
    subject: "Pipeline review on Thursday",
    preview: "Thursday is in the diary for 11:00, unless the kiln delivery makes that tight.",
    time: "Monday",
    unread: false,
    body: "Thursday's pipeline review is in the diary for 11:00. Shout if the kiln delivery makes that tight."
  },
  {
    id: "meet",
    thread: "pipeline",
    seq: 90,
    account: "timberworks",
    from: "Maya Chen",
    email: "maya.chen@timberworks.example",
    initials: "MC",
    color: "#0f6cbd",
    subject: "Pipeline review moved to 10:00",
    preview: "Can you still make Thursday if we pull it forward an hour?",
    time: "08:14",
    unread: true,
    cc: ["owen.price@timberworks.example", "leah.okonkwo@timberworks.example"],
    meeting: { title: "Pipeline review", when: "Thursday 15 October, 10:00–11:00", where: "Studio · Teams" },
    body: "I had a clash with the kiln install, so I moved pipeline review to 10:00. Agenda is the same: open quotes, then the two jobs that slipped."
  },
  {
    id: "receipt",
    thread: "receipt",
    seq: 80,
    account: "personal",
    from: "Northline Rail",
    email: "tickets@northline.example",
    initials: "NR",
    color: "#0e7c66",
    subject: "Tickets for Saturday",
    preview: "Your booking reference is NL-20418. Departs 09:12.",
    time: "07:41",
    unread: true,
    body: "Two adult returns, London to York, Saturday 17 October. Tickets are attached. The 09:12 is the quieter train."
  },
  {
    id: "kiln-ask",
    thread: "kiln",
    seq: 20,
    account: "timberworks",
    from: "Owen Price",
    email: "owen.price@timberworks.example",
    initials: "OP",
    color: "#3a5f8a",
    cc: ["leah.okonkwo@timberworks.example"],
    subject: "kiln schedule",
    preview: "Can Wednesday morning still work for delivery?",
    time: "Monday",
    unread: false,
    body: "The yard can bring the kiln Wednesday morning. I need to know the road is open before I book them."
  },
  {
    id: "kiln-road",
    thread: "kiln",
    seq: 30,
    account: "timberworks",
    from: "Leah Okonkwo",
    email: "leah.okonkwo@timberworks.example",
    initials: "LO",
    color: "#5b3d8a",
    cc: ["owen.price@timberworks.example"],
    subject: "Re: kiln schedule",
    preview: "The lane is clear from 7 if they use the side gate.",
    time: "Monday",
    unread: false,
    body: "The lane is clear from 7 if they use the side gate. I'll be on site to meet them."
  },
  {
    id: "kiln",
    thread: "kiln",
    seq: 70,
    account: "timberworks",
    from: "Owen Price",
    email: "owen.price@timberworks.example",
    initials: "OP",
    color: "#3a5f8a",
    cc: ["leah.okonkwo@timberworks.example"],
    subject: "Re: kiln schedule",
    preview: "Site can take delivery Wednesday morning if the road is clear.",
    time: "Yesterday",
    unread: false,
    body: "Site can take delivery Wednesday morning if the road is clear. I'll confirm with the yard before lunch and send the booking reference."
  },
  {
    id: "dentist",
    thread: "dentist",
    seq: 40,
    account: "personal",
    from: "Harbour Dental",
    email: "appointments@harbourdental.example",
    initials: "HD",
    color: "#0b5c4c",
    subject: "Appointment confirmed",
    preview: "Tuesday 13 October at 11:00. Reply if you need to move it.",
    time: "Monday",
    unread: false,
    flagged: true,
    body: "This confirms your checkup on Tuesday 13 October at 11:00. Arrive a few minutes early if your details have changed.",
    bodyHtml: "<p>This confirms your checkup on Tuesday 13 October at 11:00. Arrive a few minutes early if your details have changed.</p><p><img src=\"https://images.example.test/harbour.png\" alt=\"Harbour Dental\"></p>"
  },
  {
    id: "notes",
    thread: "notes",
    seq: 50,
    account: "timberworks",
    from: "Leah Okonkwo",
    email: "leah.okonkwo@timberworks.example",
    initials: "LO",
    color: "#5b3d8a",
    cc: ["sam.adeyemi@timberworks.example"],
    subject: "Notes from design review",
    preview: "Three decisions, and one question still open on the glaze.",
    time: "Monday",
    unread: false,
    body: "We settled the handle, the foot ring, and the box stamp. The glaze question is whether the second firing stays at cone 6 or we test a run at cone 7."
  },
  {
    id: "notes-sam",
    thread: "notes",
    seq: 60,
    account: "timberworks",
    from: "Sam Adeyemi",
    email: "sam.adeyemi@timberworks.example",
    initials: "SA",
    color: "#1a4f7a",
    cc: ["leah.okonkwo@timberworks.example"],
    subject: "Re: Notes from design review",
    preview: "Keep the first batch at cone 6. We can test cone 7 on the offcuts.",
    time: "Monday",
    unread: false,
    body: "Keep the first batch at cone 6. We can test cone 7 on the offcuts without holding the order."
  },
  {
    id: "quote",
    thread: "quote",
    seq: 5,
    box: "archive",
    account: "timberworks",
    from: "Sam Adeyemi",
    email: "sam.adeyemi@timberworks.example",
    initials: "SA",
    color: "#1a4f7a",
    subject: "Showroom quote",
    preview: "The revised quote is filed. Nothing else needed from you.",
    time: "Last week",
    unread: false,
    body: "The revised quote is filed. Nothing else needed from you on the showroom install."
  },
  {
    id: "sent-kiln",
    thread: "sent-kiln",
    seq: 75,
    box: "sent",
    account: "timberworks",
    from: "Jon",
    email: "jon@timberworks.example",
    initials: "J",
    color: "#394146",
    subject: "Re: kiln schedule",
    preview: "Book Wednesday morning. I'll meet the lorry at the side gate.",
    time: "Yesterday",
    unread: false,
    to: "owen.price@timberworks.example",
    toName: "Owen Price",
    cc: ["leah.okonkwo@timberworks.example"],
    body: "Book Wednesday morning. I'll meet the lorry at the side gate."
  },
  {
    id: "reminder",
    thread: "reminder",
    seq: 15,
    box: "trash",
    previousBox: "inbox",
    account: "personal",
    from: "Harbour Dental",
    email: "appointments@harbourdental.example",
    initials: "HD",
    color: "#0b5c4c",
    subject: "Checkup reminder",
    preview: "This is an extra reminder for Tuesday.",
    time: "Monday",
    unread: false,
    body: "This is an extra reminder for Tuesday. You already have the confirmation."
  },
  {
    id: "clay-ask",
    thread: "clay",
    seq: 55,
    account: "timberworks",
    from: "Kit Romero",
    email: "kit.romero@clayworks.example",
    initials: "KR",
    color: "#8a5a00",
    subject: "Stoneware clay",
    preview: "I can send a sample box of the new stoneware on Friday.",
    time: "Monday",
    unread: false,
    body: "I can send a sample box of the new stoneware on Friday. Say if you want the grogged batch."
  },
  {
    id: "draft-glaze",
    thread: "notes",
    seq: 85,
    box: "drafts",
    draft: true,
    account: "timberworks",
    from: "Jon",
    email: "jon@timberworks.example",
    initials: "J",
    color: "#394146",
    subject: "Re: Notes from design review",
    preview: "Cone 6 for the first batch.",
    time: "Draft",
    unread: false,
    to: "leah.okonkwo@timberworks.example",
    toName: "Leah Okonkwo",
    body: "Cone 6 for the first batch.",
    bodyHtml: "<p>Cone 6 for the first batch.</p>"
  }
];

messages.forEach(m => {
  const day = { "08:14": "2026-10-15", "07:41": "2026-10-15", "Yesterday": "2026-10-14", "Monday": "2026-10-12", "Last week": "2026-10-08", "Draft": "2026-10-15", "Now": "2026-10-15" };
  if (!m.date) m.date = day[m.time] || "2026-10-15";
  if (!m.attachments) {
    const files = { receipt: ["Tickets-NL-20418.pdf"], quote: ["Showroom-quote.pdf"], notes: ["Design-review.pdf"], "sent-kiln": ["Booking.pdf"] };
    m.attachments = files[m.id] || [];
  }
});

let events = [
  { id: "stand", account: "timberworks", calendar: "cal-timberworks", day: 0, start: 9 * 60, end: 9 * 60 + 30, title: "Standup" },
  { id: "dentist", account: "personal", calendar: "cal-personal", day: 1, start: 11 * 60, end: 12 * 60, title: "Dentist", showAs: "oof" },
  { id: "design", account: "timberworks", calendar: "cal-timberworks", day: 2, start: 14 * 60, end: 15 * 60 + 30, title: "Design review" },
  { id: "pipeline", account: "timberworks", calendar: "cal-timberworks", day: 3, start: 10 * 60, end: 11 * 60, title: "Pipeline review", where: "Studio · Teams", notes: "Walk the Q4 forecast. Site photos are in the deck.", tentative: true, organizer: { name: "Maya Chen", email: "maya.chen@timberworks.example" }, attendees: [
    { email: "maya.chen@timberworks.example", name: "Maya Chen", status: "accepted" },
    { email: "owen.price@timberworks.example", name: "Owen Price", status: "tentative" },
    { email: "leah.okonkwo@timberworks.example", name: "Leah Okonkwo", status: "none" }
  ] },
  { id: "pickup", account: "personal", calendar: "cal-personal-family", day: 3, start: 15 * 60 + 30, end: 16 * 60 + 15, title: "School pickup", showAs: "free" },
  { id: "allhands", account: "timberworks", calendar: "cal-timberworks", day: 4, start: 9 * 60 + 30, end: 10 * 60 + 30, title: "All hands" }
];
const allday = [
  { id: "offsite", account: "timberworks", calendar: "cal-timberworks-site", day: 4, title: "Showroom install", notes: "Access from the yard gate. Finish before 4.", showAs: "oof" }
];

const sampleAccountIds = new Set(["timberworks", "personal"]);
const sampleEmails = new Set(["jon@timberworks.example", "jon@personal.example"]);

function isSampleEmail(email) {
  return sampleEmails.has(String(email || "").toLowerCase());
}

const contacts = [
  { id: "maya", account: "timberworks", name: "Maya Chen", email: "maya.chen@timberworks.example", phone: "020 7946 0101", title: "Studio lead", company: "Timberworks", initials: "MC", color: "#0f6cbd" },
  { id: "owen", account: "timberworks", name: "Owen Price", email: "owen.price@timberworks.example", phone: "020 7946 0144", title: "Site manager", company: "Timberworks", initials: "OP", color: "#3a5f8a" },
  { id: "leah", account: "timberworks", name: "Leah Okonkwo", email: "leah.okonkwo@timberworks.example", phone: "020 7946 0188", title: "Designer", company: "Timberworks", initials: "LO", color: "#5b3d8a" },
  { id: "sam", account: "timberworks", name: "Sam Adeyemi", email: "sam.adeyemi@timberworks.example", phone: "020 7946 0112", title: "Accounts", company: "Timberworks", initials: "SA", color: "#1a4f7a" },
  { id: "northline", account: "personal", name: "Northline Rail", email: "tickets@northline.example", phone: "0333 000 2041", title: "Bookings", company: "Northline Rail", initials: "NR", color: "#0e7c66" },
  { id: "harbour", account: "personal", name: "Harbour Dental", email: "appointments@harbourdental.example", phone: "01632 960 412", title: "Reception", company: "Harbour Dental", initials: "HD", color: "#0b5c4c" },
  { id: "priya", account: "personal", name: "Priya Shah", email: "priya.shah@personal.example", phone: "07700 900 218", title: "", company: "", initials: "PS", color: "#0e7c66" }
];
const sampleMessageIds = new Set(messages.map(message => message.id));
const sampleEventIds = new Set(events.map(event => event.id).concat(allday.map(event => event.id)));
const sampleContactIds = new Set(contacts.map(person => person.id));

function savedAccountRecords() {
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-accounts") || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function rememberAccount(id) {
  if (!inDesktop() || !accounts[id] || isSampleEmail(accounts[id].email)) return;
  const acct = accounts[id];
  const email = String(acct.email || "").toLowerCase();
  const rows = savedAccountRecords().filter(item => item.id !== id && String(item.email || "").toLowerCase() !== email);
  rows.push({
    id,
    name: acct.name,
    email: acct.email,
    yourName: acct.yourName || "Jon",
    cls: acct.cls,
    emails: acct.emails,
    calendars: acct.calendars,
    provider: acct.provider === "google" ? "google" : "microsoft",
    profile: acct.profile === "personal" || acct.profile === "work" ? acct.profile : "",
    aliases: aliasList(acct)
  });
  localStorage.setItem("mailroom-accounts", JSON.stringify(rows));
}

function forgetAccount(id, email) {
  if (!inDesktop()) return;
  const address = String(email || "").toLowerCase();
  const rows = savedAccountRecords().filter(item => item.id !== id && String(item.email || "").toLowerCase() !== address);
  localStorage.setItem("mailroom-accounts", JSON.stringify(rows));
}

function rememberFavorites() {
  if (!inDesktop()) return;
  const rows = favorites.filter(item => {
    const acct = accounts[item.account];
    return acct && item.box && !isSampleEmail(acct.email);
  }).map(item => ({
    account: item.account,
    box: item.box,
    name: item.name || boxLabel(item.box, item.account)
  }));
  localStorage.setItem("mailroom-favourites", JSON.stringify(rows));
}

function restoreFavorites() {
  if (!inDesktop()) return;
  let rows = [];
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-favourites") || "[]");
    if (Array.isArray(parsed)) rows = parsed;
  } catch (e) {
    rows = [];
  }
  favorites = [];
  rows.forEach(item => {
    const accountId = String(item && item.account || "");
    const box = String(item && item.box || "");
    const acct = accounts[accountId];
    if (!acct || !box || isSampleEmail(acct.email)) return;
    if (favorites.some(entry => entry.account === accountId && entry.box === box)) return;
    favorites.push({ account: accountId, box, name: String(item.name || "") });
  });
}

function installAccount(record) {
  if (!record || !record.id || accounts[record.id] || isSampleEmail(record.email)) return;
  const cls = record.cls || "work";
  accounts[record.id] = {
    name: record.name || "Account",
    email: record.email || "",
    cls,
    yourName: record.yourName || "Jon",
    emails: record.emails || [{ id: "mail-" + record.id, address: record.email || "" }],
    calendars: record.calendars || [{ id: "cal-" + record.id, name: "Calendar", cls }],
    provider: record.provider === "google" ? "google" : "microsoft",
    profile: record.profile === "personal" || record.profile === "work" ? record.profile : "",
    aliases: Array.isArray(record.aliases) ? record.aliases : []
  };
}

// Work and Personal are separate, as on Outlook mobile. A Microsoft account
// starts in Work and a Google account in Personal, unless the account card
// says otherwise. All accounts means the accounts in the profile on screen.
let activeProfile = (() => {
  try {
    const saved = localStorage.getItem("mailroom-profile");
    if (saved === "personal" || saved === "work" || saved === "all") return saved;
  } catch (e) {}
  return "work";
})();

function rememberActiveProfile() {
  try { localStorage.setItem("mailroom-profile", activeProfile); } catch (e) {}
}

function accountProfile(id) {
  const acct = accounts[id];
  if (!acct) return "work";
  if (acct.profile === "personal" || acct.profile === "work") return acct.profile;
  if (acct.provider === "google" || id === "personal") return "personal";
  return "work";
}

// Show one folder (or a favorite, a category, a search folder) and fetch it.
// Moving to another folder, or between Work and Personal, ends the search,
// as in Outlook: the terms belonged to where you were (2026-11-27).
function endSearch() {
  if (!query && !searchActive()) return;
  query = "";
  searchPick = "";
  searchScope = searchAccount = searchFiles = searchFrom = searchTo = "";
  folderScopeChosen = false;
  searchScopeAuto = false;
  const q = document.getElementById("q");
  if (q) q.value = "";
  ["search-scope", "search-account", "search-files", "search-from", "search-to"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const toggle = document.getElementById("search-toggle");
  if (toggle) toggle.dataset.on = "false";
  const found = document.getElementById("q-suggest");
  if (found) { found.hidden = true; found.innerHTML = ""; }
}

function openFolder(acct, folder, folderId, pick) {
  endSearch();
  account = acct;
  box = folder;
  folderPick = pick || "folder";
  selected = conversations()[0]?.latest.id || null;
  expanded.clear();
  folded.clear();
  const picked = messages.find(m => m.id === selected);
  if (picked && picked.draft) focusReply = true;
  const categoryView = (isCategoryBox(box) || isTaskBox(box));
  if (!categoryView) {
    if (account === "all") profileAccountIds().forEach(id => rememberFolderBusy(id, box));
    else rememberFolderBusy(account, box);
  }
  render();
  if (isTaskBox(box)) { loadTaskBoxes(); return; }
  if (categoryView) return;
  if (account === "all") ensureUnifiedFolder(box);
  else ensureFolderMessages(account, box, folderId || "");
}

// The profile is a filter on every account in view: "work", "personal", or
// "all" for every account at once (2.0, #134). Calendar keeps its own Both.
function accountInProfile(id, profile) {
  const want = profile || activeProfile;
  return !!accounts[id] && (want === "all" || accountProfile(id) === want);
}
// Both profiles have accounts, so All means something.
function profilesMixed() {
  return Object.keys(accounts).some(id => accountProfile(id) === "work") && Object.keys(accounts).some(id => accountProfile(id) === "personal");
}

function profileAccountIds(profile) {
  const want = profile || activeProfile;
  return Object.keys(accounts).filter(id => want === "all" || accountProfile(id) === want);
}

function profileEntries(profile) {
  return profileAccountIds(profile).map(id => [id, accounts[id]]);
}

function profileCalendars() {
  return calendarRows();
}

// Both puts Work and Personal on one calendar. Mail and People stay on the
// open profile. The choice is remembered.
let calendarBoth = false;
try { calendarBoth = localStorage.getItem("mailroom-calendar-both") === "1"; } catch (e) {}

function rememberCalendarBoth() {
  try { localStorage.setItem("mailroom-calendar-both", calendarBoth ? "1" : "0"); } catch (e) {}
}

function calendarProfilesBoth() {
  return (calendarBoth || activeProfile === "all") && profileAccountIds("work").length > 0 && profileAccountIds("personal").length > 0;
}

function calendarAccountVisible(id) {
  if (!id || !accounts[id]) return true;
  if (calendarProfilesBoth()) return true;
  return accountInProfile(id);
}

function calendarEntries() {
  if (!calendarProfilesBoth()) return profileEntries();
  return Object.keys(accounts).filter(id => accounts[id]).map(id => [id, accounts[id]]);
}

function calendarRows() {
  const rows = [];
  calendarEntries().forEach(([accountId, acct]) => {
    (acct.calendars || []).forEach(cal => rows.push({
      accountId, acct, id: cal.id, name: cal.name, cls: cal.cls, canEdit: cal.canEdit
    }));
  });
  return rows;
}

function profileLabel(profile) {
  return profile === "personal" ? "Personal" : profile === "all" ? "All" : "Work";
}

function profileUnread(profile) {
  return profileAccountIds(profile).reduce((sum, id) => {
    const acct = accounts[id];
    const inbox = acct && (acct.liveFolders || []).find(folder => folder.key === "inbox");
    if (acct && acct.signedIn && inbox && Number.isFinite(Number(inbox.unread))) return sum + (Number(inbox.unread) || 0);
    return sum + unreadCount(id);
  }, 0);
}

function messageInAccountView(acct, messageAccount) {
  if (acct === "all") return accountInProfile(messageAccount);
  return messageAccount === acct;
}

function profileSwitchHtml() {
  const showBoth = view === "calendar" && profileAccountIds("work").length > 0 && profileAccountIds("personal").length > 0;
  const showAll = view !== "calendar" && profilesMixed();
  const button = (profile) => {
    const on = activeProfile === profile && !(showBoth && (calendarBoth || activeProfile === "all"));
    // All's count would only repeat the other two.
    const n = on || view === "calendar" || profile === "all" ? 0 : profileUnread(profile);
    const badge = n ? `<span class="profile-badge">${n > 99 ? "99+" : n}</span>` : "";
    return `<button type="button" data-set-profile="${profile}" aria-pressed="${on}">${profileLabel(profile)}${badge}</button>`;
  };
  const both = showBoth ? `<button type="button" data-set-calendar="both" aria-pressed="${calendarBoth || activeProfile === "all"}">Both</button>` : "";
  const all = showAll ? button("all") : "";
  return `<div class="seg profile-switch${showAll ? " three" : ""}" role="group" aria-label="${showBoth ? "Calendars" : "Profile"}">${all}${button("work")}${button("personal")}${both}</div>`;
}

function bindProfileSwitch(root) {
  (root || document).querySelectorAll("[data-set-profile]").forEach(btn => {
    btn.onclick = () => {
      const next = btn.dataset.setProfile;
      const wasBoth = view === "calendar" && calendarBoth;
      if (wasBoth) {
        calendarBoth = false;
        rememberCalendarBoth();
      }
      if (next === activeProfile) {
        if (wasBoth) render();
        return;
      }
      setActiveProfile(next);
    };
  });
  (root || document).querySelectorAll("[data-set-calendar]").forEach(btn => {
    btn.onclick = () => {
      if (calendarBoth) return;
      calendarBoth = true;
      rememberCalendarBoth();
      render();
    };
  });
}

function settleProfileSelection() {
  if (account !== "all" && accounts[account] && !accountInProfile(account)) {
    activeProfile = accountProfile(account);
    rememberActiveProfile();
  } else {
    const open = selected && messages.find(m => m.id === selected);
    if (open && accounts[open.account] && !accountInProfile(open.account)) {
      activeProfile = accountProfile(open.account);
      rememberActiveProfile();
      account = open.account;
      const nextBox = messageBox(open);
      if (boxNames[nextBox]) box = nextBox;
    }
  }
  if (!profileAccountIds().length) {
    const other = activeProfile === "personal" ? "work" : "personal";
    if (profileAccountIds(other).length) {
      activeProfile = other;
      rememberActiveProfile();
    }
  }
  const ids = profileAccountIds();
  if (account !== "all" && !accountInProfile(account)) {
    account = ids.length > 1 ? "all" : (ids[0] || "all");
    folderPick = "folder";
  }
  if (account === "all" && ids.length === 1) {
    account = ids[0];
    folderPick = "folder";
  }
  if (contactAccount !== "all" && !accountInProfile(contactAccount)) {
    contactAccount = ids.length > 1 ? "all" : (ids[0] || "all");
  }
  if (contactAccount === "all" && ids.length === 1) contactAccount = ids[0];
  if (searchAccount && !accountInProfile(searchAccount)) searchAccount = "";
  if (selected) {
    const open = messages.find(m => m.id === selected);
    if (!open || !accountInProfile(open.account)) selected = (conversations()[0] && conversations()[0].latest.id) || null;
  }
}

function setActiveProfile(next) {
  if ((next !== "work" && next !== "personal" && next !== "all") || next === activeProfile) return;
  capturePaneCompose();
  endSearch();
  activeProfile = next;
  rememberActiveProfile();
  const ids = profileAccountIds();
  if (!ids.includes(account)) {
    account = ids.length > 1 ? "all" : (ids[0] || "all");
    folderPick = "folder";
    box = "inbox";
  } else if (account === "all" && ids.length === 1) {
    account = ids[0];
    folderPick = "folder";
  }
  if (!ids.includes(contactAccount)) {
    contactAccount = ids.length > 1 ? "all" : (ids[0] || "all");
  } else if (contactAccount === "all" && ids.length === 1) {
    contactAccount = ids[0];
  }
  if (searchAccount && !ids.includes(searchAccount)) searchAccount = "";
  const open = selected && messages.find(m => m.id === selected);
  if (!open || !ids.includes(open.account)) selected = (conversations()[0] && conversations()[0].latest.id) || null;
  expanded.clear();
  folded.clear();
  const people = filteredContacts();
  if (!people.some(c => c.id === selectedContact)) selectedContact = (people[0] && people[0].id) || null;
  if (typeof directoryPeople !== "undefined") {
    directoryPeople.clear();
    directorySearched.clear();
    loadDirectory();
  }
  render();
  if (view === "mail" && inDesktop()) {
    if (account === "all") ensureUnifiedFolder(box);
    else if (accounts[account]) ensureFolderMessages(account, box);
  }
}

function setAccountProfile(id, next) {
  const acct = accounts[id];
  if (!acct || (next !== "work" && next !== "personal") || accountProfile(id) === next) return;
  acct.profile = next;
  rememberAccount(id);
  settleProfileSelection();
  const people = filteredContacts();
  if (!people.some(c => c.id === selectedContact)) selectedContact = (people[0] && people[0].id) || null;
  toast(acct.name + " is in " + profileLabel(next));
  render();
}

// Google accounts (Gmail and Google Calendar) do mail, folders and the
// calendar; Outlook's categories, rules, automatic replies, send later,
// contacts and who's free are Microsoft's for now.
function isGoogleAccount(accountId) {
  return !!(accounts[accountId] && accounts[accountId].provider === "google");
}

function providerName(accountId) {
  return isGoogleAccount(accountId) ? "Google" : "Microsoft";
}

function dropSampleRows(accountId) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].account === accountId && sampleMessageIds.has(messages[i].id)) messages.splice(i, 1);
  }
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].account === accountId && sampleEventIds.has(events[i].id)) events.splice(i, 1);
  }
  for (let i = allday.length - 1; i >= 0; i--) {
    if (allday[i].account === accountId && sampleEventIds.has(allday[i].id)) allday.splice(i, 1);
  }
  for (let i = contacts.length - 1; i >= 0; i--) {
    if (contacts[i].account === accountId && sampleContactIds.has(contacts[i].id)) contacts.splice(i, 1);
  }
}

function clearSampleAccounts() {
  sampleAccountIds.forEach(id => {
    dropWhere(messages, id);
    dropWhere(events, id);
    dropWhere(allday, id);
    dropWhere(contacts, id);
    signatures = signatures.filter(item => item.account !== id);
    favorites = favorites.filter(item => item.account !== id);
    delete accounts[id];
  });
  if (!messages.some(message => message.id === selected)) selected = null;
  if (!contacts.some(person => person.id === selectedContact)) selectedContact = null;
  if (account !== "all" && !accounts[account]) account = "all";
  if (contactAccount !== "all" && !accounts[contactAccount]) contactAccount = "all";
  settleDefaults();
}

function prepareDesktopAccounts() {
  if (!inDesktop()) return;
  clearSampleAccounts();
  const rows = savedAccountRecords().filter(item => item && item.id && !isSampleEmail(item.email));
  localStorage.setItem("mailroom-accounts", JSON.stringify(rows));
  rows.forEach(installAccount);
  adoptSavedDefaults();
}

const params = new URLSearchParams(location.search);
// Which window this page is in comes from the label Rust gave the window, not
// from the URL: a URL can be made up, the label cannot, and these flags decide
// what the page may do (CodeQL js/user-controlled-bypass, alerts 22 and 25).
// The query still says what to show: a new message or a reply, which message.
function windowLabel() {
  try {
    const meta = window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.metadata;
    return String((meta && meta.currentWindow && meta.currentWindow.label) || "main");
  } catch (e) {
    return "main";
  }
}
const ownWindow = windowLabel();
const popCompose = ownWindow === "compose";
if (popCompose) document.body.dataset.compose = "pop";
const assistWindow = ownWindow === "assist";
// A message opened in a window of its own (double-click in the list).
const readWindow = ownWindow === "read";
if (readWindow) document.body.dataset.read = "window";
if (assistWindow) {
  document.body.dataset.assist = "window";
  try { localStorage.setItem("mailroom-assist-pop", params.get("owner") === "compose" ? "compose" : "main"); } catch (e) {}
  window.addEventListener("pagehide", () => {
    try { localStorage.removeItem("mailroom-assist-pop"); } catch (err) {}
  });
} else if (!popCompose && !readWindow) {
  try { localStorage.removeItem("mailroom-assist-pop"); } catch (e) {}
}
// The compose, assistant and reading windows share this page but not the
// mailbox: polling, the Outbox, reminders, updates and the Omarchy bar stay
// with the main window, or they would run twice.
const sideWindow = popCompose || assistWindow || readWindow;
let view = ["calendar", "people", "settings"].includes(params.get("view")) ? params.get("view") : "mail";
let calView = "work";
let calFocus = inDesktop() ? new Date() : new Date(2026, 9, 15);
let account = params.get("account") || "all";
const boxNames = { inbox: "Inbox", drafts: "Drafts", outbox: "Outbox", sent: "Sent items", archive: "Archive", trash: "Trash" };
let box = boxNames[params.get("box")] ? params.get("box") : "inbox";
let folderPick = "folder";
const collapsedSections = new Set();
const collapsedFolders = new Set();

let calColourMenu = null;
let calColourAnchor = null;
let contactAccount = "all";
let query = "";
let searchScope = "";
let searchAccount = "";
let searchFiles = "";
let searchFrom = "";
let searchTo = "";
let selected = params.get("msg") || "meet";
let revealReading = false;
let mailFilter = ["read", "unread", "flagged", "events"].includes(params.get("filter")) ? params.get("filter") : "";
let replyDraft = null;
let replyView = "reply";
let paneCompose = null;
let focusReply = false;
let selectedContact = params.get("contact") || "maya";
let rsvp = params.get("rsvp") || null;
if (rsvp === "accepted" || rsvp === "tentative" || rsvp === "declined") {
  const ev = events.find(e => e.id === "pipeline");
  if (ev) applyEventResponse(ev, rsvp);
}

const folders = document.getElementById("folder-nav");
// The whole left column: the view buttons, the slim favourites and the folders.
const folderPane = document.getElementById("folders");
const rows = document.getElementById("rows");
const reading = document.getElementById("reading");
const listTitle = document.getElementById("list-title");
const popRoot = document.getElementById("pop-root");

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
  toast("Added to favorites");
  render();
}

function removeFavorite(acct, folder) {
  const index = favoriteIndex(acct, folder);
  if (index < 0) return;
  favorites.splice(index, 1);
  if (folderPick === "fav" && account === acct && box === folder) folderPick = "folder";
  rememberFavorites();
  toast("Removed from favorites");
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
  const room = Math.floor((slimFavs.clientHeight - 8 + 4) / 44); // 40px and a 4px gap, under 8px of padding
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

function nextAccountColor() {
  const used = new Set(Object.values(accounts).map(acct => acct.cls));
  const free = accountPalette.find(([cls]) => !used.has(cls));
  return free ? free[0] : "plum";
}

function accountIdFor(name) {
  let id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "account";
  const base = id;
  let n = 2;
  while (accounts[id]) {
    id = base + "-" + n;
    n += 1;
  }
  return id;
}

function syncAccountChoices() {
  const select = document.getElementById("search-account");
  if (!select) return;
  if (searchAccount && !accountInProfile(searchAccount)) searchAccount = "";
  const current = searchAccount;
  select.innerHTML = `<option value="">Any account</option>` + profileEntries().map(([id, acct]) =>
    `<option value="${esc(id)}"${id === current ? " selected" : ""}>${esc(acct.name)}</option>`
  ).join("");
}

function addAccount(fields) {
  const yourName = String(fields.yourName || "").trim();
  const email = String(fields.email || "").trim();
  let name = String(fields.name || "").trim();
  let cls = fields.cls;
  if (!yourName) return "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter an email address.";
  if (!name) name = email;
  if (emailInUse(email)) return "That email is already on an account.";
  if (!accountPalette.some(([id]) => id === cls)) cls = nextAccountColor();
  const id = accountIdFor(name);
  const emailId = "mail-" + id;
  const calId = "cal-" + id;
  accounts[id] = {
    name,
    email,
    cls,
    yourName,
    emails: [{ id: emailId, address: email }],
    calendars: [{ id: calId, name: "Calendar", cls }]
  };
  syncAccountChoices();
  return { id };
}

function dropWhere(list, id) {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].account === id) list.splice(i, 1);
  }
}

function removeAccount(id) {
  const acct = accounts[id];
  if (!acct) return;
  if (acct.signedIn) {
    authProblem = "";
    const job = tauriInvoke("sign_out", { email: acct.email });
    if (job && job.catch) job.catch(() => {});
  }
  consentAgain.delete(id);
  delete directorySync[id];
  forgetAccount(id, acct.email);
  (acct.calendars || []).forEach(cal => hiddenCal.delete(cal.id));
  hiddenCal.delete(id);
  delete accounts[id];
  collapsedSections.delete(id);
  [...collapsedFolders].forEach(key => {
    if (String(key).startsWith(id + "\n")) collapsedFolders.delete(key);
  });
  rememberMailCollapse();
  signatures = signatures.filter(item => item.account !== id);
  rememberSignatures();
  dropWhere(messages, id);
  // Its queued mail goes with it: a later account given the same id must
  // never send it.
  rememberOutbox();
  saveFollowUps(loadFollowUps().filter(item => item.account !== id));
  dropWhere(events, id);
  dropWhere(allday, id);
  dropWhere(contacts, id);
  favorites = favorites.filter(item => item.account !== id);
  rememberFavorites();
  if (folderPick === "fav" && account === id) folderPick = "folder";
  if (account === id) account = "all";
  if (contactAccount === id) contactAccount = "all";
  if (searchAccount === id) searchAccount = "";
  if (replyDraft && !messages.some(m => m.id === replyDraft.draftId || m.id === replyDraft.msgId)) replyDraft = null;
  const visible = conversations();
  if (!visible.some(c => c.messages.some(m => m.id === selected))) {
    selected = visible[0]?.latest.id || null;
    expanded.clear();
      folded.clear();
  }
  if (!contacts.some(c => c.id === selectedContact)) selectedContact = contacts[0]?.id || null;
  settleDefaults();
  rememberDefaults();
  syncAccountChoices();
  refreshAuthBanner();
  toast(acct.name + " removed");
  render();
  if (!Object.keys(accounts).length) openAddAccountPopup();
}

function confirmRemoveAccount(id) {
  const acct = accounts[id];
  if (!acct) return;
  popRoot.innerHTML = `
    <div class="backdrop" id="backdrop"></div>
    <form class="dialog" id="remove-account">
      <h2>Remove ${esc(acct.name)}?</h2>
      <p class="dialog-note">Mail, calendars, and contacts on this account are removed with it.</p>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="cancel">Cancel</button>
        <button class="primary danger" type="submit">Remove</button>
      </div>
    </form>`;
  document.getElementById("backdrop").onclick = closePop;
  popRoot.querySelector("#cancel").onclick = closePop;
  document.getElementById("remove-account").onsubmit = (e) => {
    e.preventDefault();
    closePop();
    removeAccount(id);
  };
}

function showSettings(page) {
  settingsPage = page;
  setView("settings");
}

function signatureRecord(item) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || "").trim();
  const name = String(item.name || "").trim();
  const account = String(item.account || "").trim();
  const body = signatureSource(String(item.body || ""));
  if (!id || !name || !account || !body.trim()) return null;
  if (id.length > 80 || name.length > 80 || account.length > 80 || body.length > 500000) return null;
  if (inDesktop() && sampleAccountIds.has(account)) return null;
  return { id, name, account, scope: item.scope === "all" ? "all" : "new", body };
}

function writeSignatures(list) {
  const rows = list.map(signatureRecord).filter(Boolean);
  try {
    localStorage.setItem("mailroom-signatures", JSON.stringify(rows));
    return "";
  } catch (e) {
    return "That signature is too large to keep on this computer.";
  }
}

function rememberSignatures() {
  return writeSignatures(signatures);
}

function restoreSignatures() {
  let raw = null;
  try { raw = localStorage.getItem("mailroom-signatures"); } catch (e) { return; }
  if (raw == null) return;
  let parsed = [];
  try { parsed = JSON.parse(raw); } catch (e) { return; }
  if (!Array.isArray(parsed)) return;
  const rows = [];
  parsed.forEach(item => {
    const next = signatureRecord(item);
    if (!next || rows.some(entry => entry.id === next.id)) return;
    rows.push(next);
  });
  signatures = rows;
}

function saveSignature(sig) {
  const name = String(sig.name || "").trim();
  const accountId = sig.account;
  const scope = sig.scope === "all" ? "all" : "new";
  const body = signatureSource(String(sig.body || ""));
  if (!name) return "Enter a name.";
  if (!accounts[accountId]) return "Choose an account.";
  if (!body.trim()) return "Enter the signature.";
  const clash = signatures.some(item => item.id !== sig.id && item.account === accountId && item.name.toLowerCase() === name.toLowerCase());
  if (clash) return "That account already has a signature with this name.";
  const next = { name, account: accountId, scope, body };
  const nextList = signatures.map(item => ({ id: item.id, name: item.name, account: item.account, scope: item.scope, body: item.body }));
  const existing = sig.id && nextList.find(item => item.id === sig.id);
  if (existing) Object.assign(existing, next);
  else nextList.push({ id: "sig-" + Date.now(), ...next });
  const problem = writeSignatures(nextList);
  if (problem) return problem;
  signatures = nextList;
  document.querySelectorAll("#compose-form").forEach(form => paintComposeSignature(form, true));
  return "";
}

function removeSignature(id) {
  const index = signatures.findIndex(item => item.id === id);
  if (index < 0) return;
  const nextList = signatures.filter(item => item.id !== id);
  const problem = writeSignatures(nextList);
  if (problem) {
    toast(problem);
    return;
  }
  signatures = nextList;
  document.querySelectorAll("#compose-form").forEach(form => paintComposeSignature(form, true));
  toast("Signature removed");
  settingsPage = "signatures";
  render();
}

function bindSignatureField(layer) {
  const body = layer.querySelector("#sig-body");
  const live = layer.querySelector("#sig-live");
  function paint() {
    const html = body.value.trim();
    mountSignature(live, html);
    live.classList.toggle("empty", !html);
  }
  body.addEventListener("input", paint);
  body.addEventListener("paste", (e) => {
    const data = e.clipboardData;
    if (!data) return;
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    if (!html || /<[a-z!/]/i.test(text)) return;
    e.preventDefault();
    const fragment = signatureFromClipboard(html);
    const start = body.selectionStart;
    const end = body.selectionEnd;
    body.value = body.value.slice(0, start) + fragment + body.value.slice(end);
    body.selectionStart = body.selectionEnd = start + fragment.length;
    paint();
  });
  paint();
}

function renderSettings() {
  const body = document.getElementById("settings-body");
  const title = document.getElementById("settings-title");
  const accountTitle = accounts[settingsAccountId] ? accounts[settingsAccountId].name : "Account";
  const titles = { accounts: "Accounts", "add-account": "Add an account", account: accountTitle, mail: "Mail", calendar: "Calendar", assistants: "Assistants", signatures: "Signatures", signature: settingsSigId ? "Edit signature" : "New signature", "safe-senders": "Safe senders", "auto-reply": "Automatic replies", rules: "Rules", software: "Software", templates: "Templates", omarchy: "Omarchy" };
  if (title) title.textContent = titles[settingsPage] || "Accounts";
  if (settingsPage === "add-account") renderAddAccount(body);
  else if (settingsPage === "account") renderAccountSettings(body);
  else if (settingsPage === "mail") renderMailSettings(body);
  else if (settingsPage === "appearance") renderAppearanceSettings(body);
  else if (settingsPage === "calendar") renderCalendarSettings(body);
  else if (settingsPage === "assistants") renderAssistants(body);
  else if (settingsPage === "templates") renderTemplates(body);
  else if (settingsPage === "signatures") renderSignatureList(body);
  else if (settingsPage === "signature") renderSignatureForm(body);
  else if (settingsPage === "safe-senders") renderSafeSenders(body);
  else if (settingsPage === "auto-reply") renderAutoReplies(body);
  else if (settingsPage === "rules") renderRules(body);
  else if (settingsPage === "software") renderSoftware(body);
  else if (settingsPage === "omarchy") renderOmarchySettings(body);
  else renderAccountList(body);
}

const MAILBOX_ZONES = [
  ["Pacific Time (British Columbia)", "Pacific Time (British Columbia)"],
  ["Mountain Time (Alberta)", "Mountain Time (Alberta)"],
  ["Manitoba", "Manitoba"]
];

function renderCalendarSettings(body) {
  const computer = calendarZone();
  const rows = Object.entries(accounts).filter(([, acct]) => acct.signedIn && acct.email && acct.provider !== "google");
  const length = meetingLength();
  body.innerHTML = `
    <div class="acct-defaults meeting-length-block">
      <label class="acct-default">Default meeting length
        <select id="meeting-length">${MEETING_LENGTHS.map(m => `<option value="${m}"${m === length ? " selected" : ""}>${lengthLabel(m)}</option>`).join("")}</select>
        <span class="field-hint">How long a new event or invite is when you click a time. Dragging across the calendar still sets its own length.</span>
      </label>
      <div class="acct-default work-hours">Working hours
        <span class="work-hours-pick">
          <select id="work-start" aria-label="Working day starts">${WORK_HOUR_CHOICES.map(m => `<option value="${m}"${m === workHours().start ? " selected" : ""}>${esc(clockLabel(m))}</option>`).join("")}</select>
          to
          <select id="work-end" aria-label="Working day ends">${WORK_HOUR_CHOICES.map(m => `<option value="${m}"${m === workHours().end ? " selected" : ""}>${esc(clockLabel(m))}</option>`).join("")}</select>
        </span>
        <span class="field-hint">The hours Share availability offers, Monday to Friday.</span>
      </div>
    </div>
    <p class="field-hint">This computer is set to ${esc(computer)}. New events use that zone. British Columbia and Alberta need tzdata 2026b or later.</p>
    ${rows.length ? rows.map(([id, acct]) => `
      <div class="acct-card zone-card" data-zone-account="${esc(id)}">
        <span class="acct-copy"><span class="who">${esc(acct.name)}</span><span class="meta" data-zone-now>Reading the mailbox time zone…</span></span>
        <label class="acct-default">Mailbox time zone
          <select data-zone-pick aria-label="Mailbox time zone for ${esc(acct.name)}"></select>
        </label>
        <button class="ghost" type="button" data-zone-computer hidden>Use this computer's time zone</button>
      </div>`).join("") : `<p class="empty-accounts">Sign in to a Microsoft account to set its mailbox time zone.</p>`}
  `;
  const workStart = body.querySelector("#work-start");
  const workEnd = body.querySelector("#work-end");
  const saveWork = () => {
    const start = Number(workStart.value);
    const end = Number(workEnd.value);
    if (end <= start) {
      toast("The working day has to end after it starts");
      workStart.value = String(workHours().start);
      workEnd.value = String(workHours().end);
      return;
    }
    try {
      localStorage.setItem("mailroom-work-start", String(start));
      localStorage.setItem("mailroom-work-end", String(end));
    } catch (err) {}
    toast("Working hours " + clockLabel(start) + " to " + clockLabel(end));
  };
  workStart.onchange = saveWork;
  workEnd.onchange = saveWork;
  body.querySelector("#meeting-length").onchange = (e) => {
    try { localStorage.setItem("mailroom-meeting-length", e.target.value); } catch (err) {}
    toast("New meetings are " + lengthLabel(Number(e.target.value)) + " long");
  };
  rows.forEach(([id, acct]) => {
    const card = body.querySelector(`[data-zone-account="${CSS.escape(id)}"]`);
    if (!card) return;
    const note = card.querySelector("[data-zone-now]");
    const pick = card.querySelector("[data-zone-pick]");
    const use = card.querySelector("[data-zone-computer]");
    const paint = zone => {
      const current = String(zone || "").trim();
      const options = MAILBOX_ZONES.slice();
      if (current && !options.some(item => item[0] === current)) options.unshift([current, current]);
      if (computer && !options.some(item => item[0] === computer)) options.push([computer, computer + " (this computer)"]);
      pick.innerHTML = options.map(([value, label]) => `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(label)}</option>`).join("");
      pick.dataset.zone = current;
      note.textContent = current ? "Mailbox time zone: " + current : "No mailbox time zone is set.";
      use.hidden = !current || current === computer;
    };
    pick.onchange = async () => {
      const previous = pick.dataset.zone || "";
      try {
        await tauriInvoke("set_mailbox_zone", { email: acct.email, zone: pick.value });
        paint(pick.value);
        toast("Mailbox time zone updated");
      } catch (err) {
        paint(previous);
        toast(String(err && err.message || err || "The time zone could not be saved."));
      }
    };
    use.onclick = async () => {
      pick.value = [...pick.options].some(opt => opt.value === computer) ? computer : pick.value;
      if (![...pick.options].some(opt => opt.value === computer)) return;
      pick.onchange();
    };
    if (!inDesktop()) {
      note.textContent = "The mailbox time zone is available once Mailroom is signed in.";
      pick.disabled = true;
      return;
    }
    tauriInvoke("mailbox_zone", { email: acct.email }).then(zone => {
      if (settingsPage === "calendar") paint(zone);
    }).catch(err => {
      if (settingsPage === "calendar") note.textContent = String(err && err.message || err || "The time zone could not be read.");
    });
  });
}

function renderAccountList(body) {
  const several = Object.keys(accounts).length > 1;
  const email = activeDefaultEmail();
  const calendar = activeDefaultCalendar();
  body.innerHTML = `
    <div class="acct-defaults client-id-block" id="client-id-block" hidden>
      <label class="acct-default" for="client-id">Client id</label>
      <span class="client-id-row">
        <input id="client-id" autocomplete="off" spellcheck="false" aria-label="Client id">
        <button class="ghost" type="button" id="save-client-id" disabled>Save</button>
      </span>
      <span class="field-hint">The Entra application id for this computer. Not a secret.</span>
      <p class="form-error" id="client-id-error" hidden></p>
    </div>
    <div class="acct-defaults client-id-block" id="google-client-block" hidden>
      <label class="acct-default" for="google-client-id">Google client</label>
      <span class="client-id-row">
        <input id="google-client-id" autocomplete="off" spellcheck="false" aria-label="Google client ID" placeholder="Client ID">
        <input id="google-client-secret" autocomplete="off" spellcheck="false" aria-label="Google client secret" placeholder="Client secret">
        <button class="ghost" type="button" id="save-google-client" disabled>Save</button>
      </span>
      <span class="field-hint">Google accounts sign in through your own OAuth client in Google Cloud, of the Desktop app type. Paste its client ID and secret, or paste the whole JSON file Google lets you download into the Client ID box.</span>
      <p class="form-error" id="google-client-error" hidden></p>
    </div>
    ${several ? `
      <div class="acct-defaults global-defaults">
        <label class="acct-default">Default email
          <select id="default-email">
            ${allEmails().map(row => `<option value="${esc(row.id)}"${email && row.id === email.id ? " selected" : ""}>${esc(row.acct.name)} · ${esc(row.address)}</option>`).join("")}
          </select>
          <span class="field-hint">Used for new mail.</span>
        </label>
        <label class="acct-default">Default calendar
          <select id="default-calendar">
            ${allCalendars().map(row => `<option value="${esc(row.id)}"${calendar && row.id === calendar.id ? " selected" : ""}>${esc(row.acct.name)} · ${esc(row.name)}</option>`).join("")}
          </select>
          <span class="field-hint">New events and invites go here.</span>
        </label>
        <div class="dialog-actions defaults-actions">
          <button class="ghost" type="button" id="defaults-discard" disabled>Discard</button>
          <button class="primary" type="button" id="defaults-save" disabled>Save</button>
        </div>
      </div>` : ""}
    <div class="settings-actions">
      <button class="primary" type="button" id="add-account-page">Add account</button>
    </div>
    <div class="acct-cards">
      ${Object.keys(accounts).length ? "" : `<p class="empty-accounts">No accounts.</p>`}
      ${Object.entries(accounts).map(([id, acct]) => `
        <div class="acct-card account-card">
          <button class="acct-open" type="button" data-open-account="${esc(id)}">
            <span class="dot ${acct.cls}" aria-hidden="true"></span>
            <span class="acct-copy">
              <span class="who">${esc(acct.name)}</span>
              <span class="meta">${esc(acct.yourName || "Jon")}</span>
              <span class="meta">${esc((acct.emails && acct.emails[0] && acct.emails[0].address) || acct.email || "")}</span>
            </span>
          </button>
          <div class="seg profile-seg" role="group" aria-label="Profile for ${esc(acct.name)}">
            <button type="button" data-account-profile="${esc(id)}" data-profile="work" aria-pressed="${accountProfile(id) === "work"}">Work</button>
            <button type="button" data-account-profile="${esc(id)}" data-profile="personal" aria-pressed="${accountProfile(id) === "personal"}">Personal</button>
          </div>
          <span class="acct-actions">
            ${accountNeedsSignIn(id) ? `<button class="primary" type="button" data-sign-in="${esc(id)}">Sign in</button>` : ""}
            <button class="ghost" type="button" data-remove="${esc(id)}">Remove</button>
          </span>
        </div>
      `).join("")}
    </div>`;
  body.querySelector("#add-account-page").onclick = () => { settingsPage = "add-account"; render(); };
  body.querySelectorAll("[data-open-account]").forEach(btn => {
    btn.onclick = () => openAccount(btn.dataset.openAccount);
  });
  body.querySelectorAll("[data-sign-in]").forEach(btn => {
    btn.onclick = () => signInAccount(btn.dataset.signIn);
  });
  body.querySelectorAll("[data-remove]").forEach(btn => {
    btn.onclick = () => confirmRemoveAccount(btn.dataset.remove);
  });
  body.querySelectorAll("[data-account-profile]").forEach(btn => {
    btn.onclick = () => setAccountProfile(btn.dataset.accountProfile, btn.dataset.profile);
  });
  const emailSelect = body.querySelector("#default-email");
  const calendarSelect = body.querySelector("#default-calendar");
  const saveDefaults = body.querySelector("#defaults-save");
  const discardDefaults = body.querySelector("#defaults-discard");
  if (emailSelect && calendarSelect && saveDefaults && discardDefaults) {
    const paintDefaults = () => {
      const dirty = emailSelect.value !== defaultEmailId || calendarSelect.value !== defaultCalendarId;
      saveDefaults.disabled = !dirty;
      discardDefaults.disabled = !dirty;
    };
    emailSelect.onchange = paintDefaults;
    calendarSelect.onchange = paintDefaults;
    discardDefaults.onclick = () => {
      emailSelect.value = defaultEmailId;
      calendarSelect.value = defaultCalendarId;
      paintDefaults();
    };
    saveDefaults.onclick = () => {
      defaultEmailId = emailSelect.value;
      defaultCalendarId = calendarSelect.value;
      settleDefaults();
      rememberDefaults();
      emailSelect.value = defaultEmailId;
      calendarSelect.value = defaultCalendarId;
      paintDefaults();
      toast("Defaults saved");
    };
    paintDefaults();
  }
  bindClientId(body);
}

function bindGoogleClient(body) {
  const block = body.querySelector("#google-client-block");
  if (!block || !inDesktop()) return;
  block.hidden = false;
  const id = body.querySelector("#google-client-id");
  const secret = body.querySelector("#google-client-secret");
  const note = body.querySelector("#google-client-error");
  const button = body.querySelector("#save-google-client");
  let accepted = "";
  const paint = () => {
    const same = id.value.trim() === accepted && !secret.value.trim();
    button.disabled = same || !id.value.trim();
    button.textContent = same && accepted ? "Saved" : "Save";
  };
  id.addEventListener("input", paint);
  secret.addEventListener("input", paint);
  Promise.resolve(tauriInvoke("google_client_id")).then(saved => {
    if (!document.body.contains(id)) return;
    accepted = saved || "";
    id.value = accepted;
    paint();
  }).catch(() => {});
  button.onclick = async () => {
    note.hidden = true;
    button.disabled = true;
    try {
      accepted = await tauriInvoke("save_google_client", { id: id.value.trim(), secret: secret.value.trim() }) || id.value.trim();
      if (!document.body.contains(id)) return;
      id.value = accepted;
      secret.value = "";
      toast("Google client saved");
    } catch (err) {
      if (!document.body.contains(note)) return;
      note.hidden = false;
      note.textContent = String(err && err.message || err);
    } finally {
      if (document.body.contains(button)) paint();
    }
  };
}

function bindClientId(body) {
  bindGoogleClient(body);
  const block = body.querySelector("#client-id-block");
  if (!block || !inDesktop()) return;
  block.hidden = false;
  const input = body.querySelector("#client-id");
  const note = body.querySelector("#client-id-error");
  const button = body.querySelector("#save-client-id");
  let accepted = "";
  function paintSave() {
    const same = input.value.trim() === accepted && accepted !== "";
    button.disabled = same;
    button.textContent = same ? "Saved" : "Save";
  }
  input.addEventListener("input", paintSave);
  const loaded = tauriInvoke("client_id");
  if (loaded && loaded.then) {
    loaded.then(id => {
      if (!document.body.contains(input)) return;
      accepted = id || "";
      input.value = accepted;
      paintSave();
    }).catch(() => { if (document.body.contains(button)) paintSave(); });
  }
  button.onclick = async () => {
    note.hidden = true;
    button.disabled = true;
    try {
      const saved = await tauriInvoke("save_client_id", { id: input.value.trim() });
      if (!document.body.contains(input)) return;
      accepted = saved || input.value.trim();
      input.value = accepted;
      if (authProblem === "Microsoft sign-in is not set up on this computer yet.") {
        authProblem = "";
        refreshAuthBanner();
      }
      toast("Client id saved");
    } catch (err) {
      if (!document.body.contains(note)) return;
      note.hidden = false;
      note.textContent = String(err && err.message || err);
    } finally {
      if (document.body.contains(button)) paintSave();
    }
  };
}

function addAccountFormHtml() {
  const picked = nextAccountColor();
  return `
    <form class="add-account" id="add-account" novalidate data-provider="microsoft">
      <div class="field">Account type
        <div class="seg provider-seg" role="group" aria-label="Account type">
          <button type="button" data-provider="microsoft" aria-pressed="true">Microsoft 365 or Outlook.com</button>
          <button type="button" data-provider="google" aria-pressed="false">Google</button>
        </div>
      </div>
      <label class="field">Your name
        <input name="yourName" value="Jon" autocomplete="name">
        <span class="field-hint">The name on mail you send.</span>
      </label>
      <label class="field">Email address
        <input name="email" type="email" autocomplete="off">
      </label>
      <label class="field">Account name
        <input name="name" autocomplete="off">
        <span class="field-hint">Shown in the folder list. Leave this blank to use the email address.</span>
      </label>
      <div class="field">Colour
        <div class="swatches" role="radiogroup" aria-label="Colour">
          ${accountPalette.map(([cls, label]) => `
            <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === picked ? "true" : "false"}" aria-label="${label}" data-color="${cls}"></button>
          `).join("")}
        </div>
      </div>
      <p class="form-error" id="account-error" hidden></p>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="account-cancel">Cancel</button>
        <button class="primary" type="submit">Sign in</button>
      </div>
    </form>`;
}

function bindAddAccountForm(root, opts) {
  opts = opts || {};
  root.querySelectorAll(".swatch").forEach(btn => {
    btn.onclick = () => {
      root.querySelectorAll(".swatch").forEach(el => el.setAttribute("aria-checked", el === btn ? "true" : "false"));
    };
  });
  const cancel = root.querySelector("#account-cancel");
  if (cancel) cancel.onclick = () => {
    if (opts.onCancel) opts.onCancel();
    else { settingsPage = "accounts"; render(); }
  };
  const form = root.querySelector("#add-account");
  if (!form) return;
  // Sign-in needs your own app's client id: an Entra app for Microsoft, a
  // Google Cloud OAuth client for Google. On a new install, ask for it first,
  // in the same form.
  const offerClientStep = () => {
    if (!inDesktop()) return;
    const google = form.dataset.provider === "google";
    const existing = form.querySelector("#client-id-step");
    if (existing) existing.remove();
    Promise.resolve(tauriInvoke(google ? "google_client_id" : "client_id")).then(id => {
      if (String(id || "").trim() || form.querySelector("#client-id-step") || !document.body.contains(form)) return;
      if ((form.dataset.provider === "google") !== google) return;
      const anchor = form.querySelector(".provider-seg").closest(".field");
      anchor.insertAdjacentHTML("afterend", google ? `<div class="client-id-step" id="client-id-step" data-provider="google">
        <label class="field">Google client ID
          <input name="clientId" id="first-client-id" autocomplete="off" spellcheck="false" placeholder="1234-abc.apps.googleusercontent.com">
        </label>
        <label class="field">Client secret
          <input name="clientSecret" id="first-client-secret" autocomplete="off" spellcheck="false" placeholder="GOCSPX-…">
          <span class="field-hint">First, the one-time setup: Mailroom signs in through an OAuth client of the Desktop app kind that you make in Google Cloud, with the Gmail and Calendar APIs turned on. Paste its client ID and secret, or paste the whole downloaded JSON file into the first box. The About page has the steps.</span>
        </label>
      </div>` : `<div class="client-id-step" id="client-id-step" data-provider="microsoft">
        <label class="field">Microsoft app (client) ID
          <input name="clientId" id="first-client-id" autocomplete="off" spellcheck="false" placeholder="00000000-0000-0000-0000-000000000000">
          <span class="field-hint">First, the one-time setup: Mailroom signs in through an app you register in Microsoft Entra, with no secret. Paste its Application (client) ID. The About page has the steps.</span>
        </label>
      </div>`);
    }).catch(() => {});
  };
  form.querySelectorAll(".provider-seg [data-provider]").forEach(btn => {
    btn.onclick = () => {
      form.dataset.provider = btn.dataset.provider;
      form.querySelectorAll(".provider-seg [data-provider]").forEach(other => other.setAttribute("aria-pressed", other === btn ? "true" : "false"));
      offerClientStep();
    };
  });
  offerClientStep();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    const color = root.querySelector(".swatch[aria-checked='true']").dataset.color;
    const fields = {
      yourName: data.get("yourName"),
      name: data.get("name"),
      email: data.get("email"),
      cls: color
    };
    const note = root.querySelector("#account-error");
    const showError = (text) => {
      if (!note) return;
      note.hidden = false;
      note.textContent = text;
    };
    if (note) note.hidden = true;
    const desktop = !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
    if (!desktop) {
      const result = addAccount(fields);
      if (typeof result === "string") {
        showError(result);
        return;
      }
      toast("Account added");
      if (opts.onAdded) opts.onAdded(result.id);
      else openAccount(result.id);
      return;
    }
    const yourName = String(fields.yourName || "").trim();
    const email = String(fields.email || "").trim();
    if (!yourName) { showError("Enter your name."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError("Enter an email address."); return; }
    if (emailInUse(email)) { showError("That email is already on an account."); return; }
    const provider = form.dataset.provider === "google" ? "google" : "microsoft";
    const step = form.querySelector("#client-id-step");
    if (step) {
      const raw = String(form.querySelector("#first-client-id").value || "").trim();
      if (!raw) { showError("Paste your app's client ID first."); form.querySelector("#first-client-id").focus(); return; }
      try {
        if (provider === "google") {
          const secret = String((form.querySelector("#first-client-secret") || {}).value || "").trim();
          await tauriInvoke("save_google_client", { id: raw, secret });
        } else {
          await tauriInvoke("save_client_id", { id: raw });
        }
      } catch (err) {
        showError(String(err && err.message || err || "That client ID could not be saved."));
        return;
      }
      step.remove();
    }
    const submit = e.target.querySelector("[type=submit]");
    submit.disabled = true;
    submit.textContent = provider === "google" ? "Waiting for Google…" : "Waiting for Microsoft…";
    try {
      const status = await tauriInvoke("sign_in", { loginHint: String(fields.email || "").trim(), provider });
      if (!status || !status.signedIn) throw new Error("The sign-in could not be saved on this computer.");
      // Sign-in is done; the first sync can take a while, so say so.
      submit.textContent = "Signed in. Loading your mail…";
      const signedEmail = (status && status.email) || fields.email;
      const inbox = await tauriInvoke("sync_inbox", { email: signedEmail, since: syncSinceIso() });
      const mailbox = (inbox && inbox.email) || signedEmail;
      const result = addAccount({ ...fields, email: mailbox });
      if (typeof result !== "string" && accounts[result.id]) {
        accounts[result.id].provider = provider;
        accounts[result.id].profile = provider === "google" ? "personal" : "work";
      }
      if (typeof result === "string") {
        authProblem = "";
        const job = tauriInvoke("sign_out", { email: mailbox });
        if (job && job.catch) job.catch(() => {});
        refreshAuthBanner();
        showError(result);
        return;
      }
      authProblem = "";
      accounts[result.id].signedIn = true;
      applySignIn(status);
      rememberAccount(result.id);
      refreshAuthBanner();
      fillAccountMail(result.id, inbox);
      await loadCachedDrafts(result.id);
      // The address book fills in behind; the mail is ready now.
      Promise.resolve(syncAccountDirectory(result.id, false)).catch(() => {});
      toast("Account added");
      activeProfile = accountProfile(result.id);
      rememberActiveProfile();
      account = result.id;
      box = "inbox";
      folderPick = "folder";
      selected = messages.find(item => item.account === result.id)?.id || null;
      if (opts.onAdded) opts.onAdded(result.id);
      else setView("mail");
    } catch (err) {
      const message = String(err && err.message || err);
      if (Object.keys(accounts).length) {
        authProblem = message;
        refreshAuthBanner();
      }
      showError(message);
    } finally {
      if (document.body.contains(submit)) {
        submit.disabled = false;
        submit.textContent = "Sign in";
      }
    }
  };
}

function renderAddAccount(body) {
  body.innerHTML = addAccountFormHtml();
  bindAddAccountForm(body);
}

let addAccountKey = null;

function closeAddAccountPopup() {
  if (addAccountKey) document.removeEventListener("keydown", addAccountKey);
  addAccountKey = null;
  if (popRoot.querySelector("#add-account-popup")) closePop();
}

function openAddAccountPopup() {
  if (!inDesktop() || sideWindow || Object.keys(accounts).length) return;
  if (popRoot.querySelector("#add-account-popup")) return;
  if (addAccountKey) document.removeEventListener("keydown", addAccountKey);
  popRoot.innerHTML = `
    <div class="backdrop dim" id="backdrop"></div>
    <div class="dialog add-account-dialog" id="add-account-popup" role="dialog" aria-modal="true" aria-labelledby="add-account-title">
      <h2 id="add-account-title">Add an account</h2>
      ${addAccountFormHtml()}
    </div>`;
  addAccountKey = (ev) => {
    if (ev.key === "Escape") closeAddAccountPopup();
  };
  document.addEventListener("keydown", addAccountKey);
  document.getElementById("backdrop").onclick = closeAddAccountPopup;
  bindAddAccountForm(popRoot, {
    onCancel: closeAddAccountPopup,
    onAdded: () => {
      closeAddAccountPopup();
      setView("mail");
    }
  });
  const email = popRoot.querySelector("[name=email]");
  if (email) email.focus();
}

function openAccount(id) {
  if (!accounts[id]) {
    settingsPage = "accounts";
    render();
    return;
  }
  settingsAccountId = id;
  settingsPage = "account";
  render();
}

function accountDraft(acct) {
  return {
    yourName: acct.yourName || "",
    name: acct.name || "",
    cls: acct.cls,
    emailId: (acct.emails && acct.emails[0] && acct.emails[0].id) || "",
    email: (acct.emails && acct.emails[0] && acct.emails[0].address) || acct.email || "",
    calendars: (acct.calendars || []).map(cal => ({ id: cal.id, name: cal.name, cls: cal.cls }))
  };
}

function readAccountDraft(form) {
  const email = form.email;
  return {
    yourName: form.yourName.value,
    name: form.name.value,
    cls: form.querySelector("[data-account-colour] .swatch[aria-checked='true']").dataset.color,
    emailId: email.dataset.emailId,
    email: email.value,
    calendars: [...form.querySelectorAll("[data-cal-row]")].map(row => ({
      id: row.dataset.calId,
      name: row.querySelector("input").value,
      cls: row.querySelector(".swatch[aria-checked='true']").dataset.color
    }))
  };
}

function saveAccount(id, draft) {
  const acct = accounts[id];
  if (!acct) return "That account is gone.";
  const yourName = String(draft.yourName || "").trim();
  let name = String(draft.name || "").trim();
  if (!yourName) return "Enter your name.";
  if (!accountPalette.some(([cls]) => cls === draft.cls)) draft.cls = acct.cls;
  const address = String(draft.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return "Enter an email address.";
  if (!name) name = address;
  if (emailInUse(address, id)) return "That email is already on an account.";
  const emailId = draft.emailId || ((acct.emails[0] && acct.emails[0].id) || "mail-" + id);
  const calendars = (draft.calendars || []).map((cal, index) => {
    const previous = String(cal.id || "");
    const nextId = previous.startsWith("new-") ? "cal-" + id + "-" + Date.now() + "-" + index : previous;
    if (nextId !== previous && hiddenCal.has(previous)) {
      hiddenCal.delete(previous);
      hiddenCal.add(nextId);
    }
    return {
      id: nextId,
      name: String(cal.name || "").trim(),
      cls: calendarPalette.some(([cls]) => cls === cal.cls) ? cal.cls : nextCalendarColor(id),
      colourChosen: true
    };
  });
  if (!calendars.length) return "Add a calendar.";
  for (const cal of calendars) {
    if (!cal.name) return "Enter a calendar name.";
  }
  acct.yourName = yourName;
  acct.name = name;
  acct.cls = draft.cls;
  acct.emails = [{ id: emailId, address }];
  acct.calendars = calendars;
  settleDefaults();
  rememberDefaults();
  syncAccountChoices();
  rememberAccount(id);
  return "";
}

function renderAccountSettings(body, draft) {
  const acct = accounts[settingsAccountId];
  if (!acct) {
    settingsPage = "accounts";
    renderAccountList(body);
    return;
  }
  const current = draft || accountDraft(acct);
  const colour = accountPalette.some(([cls]) => cls === current.cls) ? current.cls : acct.cls;
  body.innerHTML = `
    <form class="add-account account-form" id="account-form">
      <label class="field">Your name
        <input name="yourName" value="${esc(current.yourName)}" autocomplete="name">
        <span class="field-hint">The name on mail you send.</span>
      </label>
      <label class="field">Email address
        <input name="email" type="email" data-email-id="${esc(current.emailId)}" value="${esc(current.email)}" autocomplete="off">
      </label>
      <label class="field">Account name
        <input name="name" value="${esc(current.name)}" autocomplete="off">
        <span class="field-hint">Shown in the folder list. Leave this blank to use the email address.</span>
      </label>
      <div class="field">Colour
        <div class="swatches" role="radiogroup" aria-label="Colour" data-account-colour>
          ${accountPalette.map(([cls, label]) => `
            <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === colour ? "true" : "false"}" aria-label="${label}" data-color="${cls}"></button>
          `).join("")}
        </div>
      </div>
      <h2>Calendars</h2>
      <p class="field-hint cal-hint">Hide a calendar to take it off the week. Its events stay.</p>
      ${current.calendars.map(cal => {
        const shown = !hiddenCal.has(cal.id);
        return `
        <div class="stack-row cal-row${shown ? "" : " is-hidden"}" data-cal-row data-cal-id="${esc(cal.id)}">
          <input value="${esc(cal.name)}" aria-label="Calendar name" autocomplete="off">
          <div class="swatches" role="radiogroup" aria-label="Calendar colour">
            ${calendarPalette.map(([cls, label]) => `
              <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === cal.cls ? "true" : "false"}" aria-label="${label}" data-color="${cls}"></button>
            `).join("")}
          </div>
          <button class="ghost cal-vis" type="button" data-cal-vis aria-pressed="${shown ? "true" : "false"}"><span class="vis-hide">Hide</span><span class="vis-show">Show</span></button>
        </div>`;
      }).join("")}
      <button class="ghost" type="button" id="add-calendar">Add calendar</button>
      <p class="form-error" id="account-error" hidden></p>
      <div class="dialog-actions">
        ${accountNeedsSignIn(settingsAccountId) ? `<button class="primary" type="button" id="account-sign-in">Sign in</button>` : ""}
        <button class="ghost" type="button" id="account-cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  body.querySelectorAll("[role=radiogroup]").forEach(group => {
    group.querySelectorAll(".swatch").forEach(btn => {
      btn.onclick = () => {
        group.querySelectorAll(".swatch").forEach(el => el.setAttribute("aria-checked", el === btn ? "true" : "false"));
      };
    });
  });
  body.querySelector("#account-cancel").onclick = () => { settingsPage = "accounts"; render(); };
  const accountSignIn = body.querySelector("#account-sign-in");
  if (accountSignIn) accountSignIn.onclick = () => signInAccount(settingsAccountId);
  body.querySelector("#add-calendar").onclick = () => {
    const next = readAccountDraft(body.querySelector("#account-form"));
    const used = new Set(next.calendars.map(cal => cal.cls));
    const free = calendarPalette.find(([cls]) => !used.has(cls));
    next.calendars.push({ id: "new-cal-" + Date.now(), name: "", cls: free ? free[0] : "plum", colourChosen: true });
    renderAccountSettings(body, next);
  };
  body.querySelectorAll("[data-cal-vis]").forEach(btn => {
    btn.onclick = () => {
      const row = btn.closest("[data-cal-row]");
      const calId = row.dataset.calId;
      if (hiddenCal.has(calId)) hiddenCal.delete(calId);
      else hiddenCal.add(calId);
      const shown = !hiddenCal.has(calId);
      btn.setAttribute("aria-pressed", shown ? "true" : "false");
      row.classList.toggle("is-hidden", !shown);
    };
  });
  body.querySelector("#account-form").onsubmit = (e) => {
    e.preventDefault();
    const error = saveAccount(settingsAccountId, readAccountDraft(e.target));
    const note = document.getElementById("account-error");
    if (error) {
      note.hidden = false;
      note.textContent = error;
      return;
    }
    toast("Account saved");
    settingsPage = "accounts";
    render();
  };
}

function renderSignatureList(body) {
  const cards = signatures.map(item => {
    const acct = accounts[item.account];
    return `
      <div class="acct-card sig-card">
        <div class="sig-head">
          <span class="acct-copy">
            <span class="who">${esc(item.name)}</span>
            <span class="meta">${esc(acct ? acct.name : "Account")} · ${esc(scopeLabel(item.scope))}</span>
          </span>
          <div class="sig-actions">
            <button class="ghost" type="button" data-edit-sig="${esc(item.id)}">Edit</button>
            <button class="ghost" type="button" data-remove-sig="${esc(item.id)}">Remove</button>
          </div>
        </div>
        <div class="sig-live" data-sig-preview="${esc(item.id)}"></div>
      </div>`;
  }).join("");
  body.innerHTML = `
    ${signatures.length ? `<div class="acct-cards">${cards}</div>` : `<p class="empty-accounts">No signatures.</p>`}
    <div class="settings-actions">
      <button class="primary" type="button" id="add-signature">Add signature</button>
    </div>`;
  body.querySelectorAll("[data-sig-preview]").forEach(el => {
    const item = signatures.find(sig => sig.id === el.dataset.sigPreview);
    if (item) mountSignature(el, item.body);
  });
  body.querySelector("#add-signature").onclick = () => {
    settingsSigId = "";
    settingsPage = "signature";
    render();
  };
  body.querySelectorAll("[data-edit-sig]").forEach(btn => {
    btn.onclick = () => {
      settingsSigId = btn.dataset.editSig;
      settingsPage = "signature";
      render();
    };
  });
  body.querySelectorAll("[data-remove-sig]").forEach(btn => {
    btn.onclick = () => removeSignature(btn.dataset.removeSig);
  });
}

function renderSignatureForm(body) {
  const current = signatures.find(item => item.id === settingsSigId) || { name: "", account: Object.keys(accounts)[0] || "", scope: "new", body: "" };
  body.innerHTML = `
    <form class="add-account" id="sig-form">
      <label class="field">Name
        <input id="sig-name" value="${esc(current.name)}" autocomplete="off">
      </label>
      <label class="field">Account
        <select id="sig-account">${Object.entries(accounts).map(([id, acct]) =>
          `<option value="${esc(id)}"${id === current.account ? " selected" : ""}>${esc(acct.name)}</option>`
        ).join("")}</select>
      </label>
      <label class="field">Use on
        <select id="sig-scope">
          <option value="new"${current.scope === "all" ? "" : " selected"}>New messages only</option>
          <option value="all"${current.scope === "all" ? " selected" : ""}>All emails</option>
        </select>
      </label>
      <label class="field">HTML
        <textarea id="sig-body" rows="6" spellcheck="false">${esc(current.body)}</textarea>
      </label>
      <div class="sig-live empty" id="sig-live"></div>
      <p class="form-error" id="signature-error" hidden></p>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="sig-cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  bindSignatureField(body);
  body.querySelector("#sig-cancel").onclick = () => { settingsPage = "signatures"; render(); };
  body.querySelector("#sig-form").onsubmit = (e) => {
    e.preventDefault();
    const error = saveSignature({
      id: settingsSigId,
      name: body.querySelector("#sig-name").value,
      account: body.querySelector("#sig-account").value,
      scope: body.querySelector("#sig-scope").value,
      body: body.querySelector("#sig-body").value
    });
    const note = document.getElementById("signature-error");
    if (error) {
      note.hidden = false;
      note.textContent = error;
      return;
    }
    toast("Signature saved");
    settingsSigId = "";
    settingsPage = "signatures";
    render();
  };
}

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

function renderFolders() {
  paintSlimFavorites();
  if (view === "settings") {
    folders.innerHTML = `
      <h2 class="settings-nav-title">Settings</h2>
      <button class="nav-item" type="button" id="settings-accounts" aria-current="${settingsPage === "accounts" || settingsPage === "add-account" || settingsPage === "account"}">Accounts</button>
      <button class="nav-item" type="button" id="settings-appearance" aria-current="${settingsPage === "appearance"}">Appearance</button>
      <button class="nav-item" type="button" id="settings-mail" aria-current="${settingsPage === "mail"}">Mail</button>
      <button class="nav-item" type="button" id="settings-calendar" aria-current="${settingsPage === "calendar"}">Calendar</button>
      <button class="nav-item" type="button" id="settings-assistants" aria-current="${settingsPage === "assistants"}">Assistants</button>
      <button class="nav-item" type="button" id="settings-signatures" aria-current="${settingsPage === "signatures" || settingsPage === "signature"}">Signatures</button>
      <button class="nav-item" type="button" id="settings-templates" aria-current="${settingsPage === "templates"}">Templates</button>
      <button class="nav-item" type="button" id="settings-safe-senders" aria-current="${settingsPage === "safe-senders"}">Safe senders</button>
      <button class="nav-item" type="button" id="settings-auto-reply" aria-current="${settingsPage === "auto-reply"}">Automatic replies</button>
      <button class="nav-item" type="button" id="settings-rules" aria-current="${settingsPage === "rules"}">Rules</button>
      <button class="nav-item" type="button" id="settings-software" aria-current="${settingsPage === "software"}">Software${updateWaiting ? ' <span class="update-dot" title="An update is available"></span>' : ""}</button>
      ${omarchyLook ? `<button class="nav-item" type="button" id="settings-omarchy" aria-current="${settingsPage === "omarchy"}">Omarchy</button>` : ""}
    `;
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
    folders.querySelector("#settings-signatures").onclick = () => { settingsPage = "signatures"; render(); };
    folders.querySelector("#settings-safe-senders").onclick = () => { settingsPage = "safe-senders"; render(); };
    return;
  }
  if (view === "people") {
    const peopleIds = profileEntries();
    const count = (id) => contacts.filter(c => accountInProfile(c.account) && (id === "all" || c.account === id)).length;
    folders.innerHTML = `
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
    const folderScroll = folders.scrollTop;
    folders.innerHTML = `
      ${profileSwitchHtml()}
      <button class="new-mail" type="button" id="compose">New event</button>
      ${miniCalendarMarkup()}
      <div class="acct-label">Calendars</div>
      ${calendarSidebarHtml()}
      ${calendarListLong() ? `<button class="show-all" type="button" id="show-all-cals">${moreCalendarsOpen ? "Show less" : "Show more"}</button>` : ""}
      ${calendarEntries().length ? `<button class="show-all add-cal" type="button" id="add-cal-menu"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>Add calendar</button>` : ""}
    `;
    folders.scrollTop = folderScroll;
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
  const folderScroll = folders.scrollTop;
  folders.innerHTML = `
    ${profileSwitchHtml()}
    ${hasAccounts ? `<button class="new-mail" type="button" id="compose">New mail</button>` : ""}
    ${hasAccounts && (favs.length || tasks) ? `${sectionHead("fav", "Favorites", "Favorites")}${sectionOpen("fav") ? tasks + favs.map(item => favoriteButton(item.account, item.box)).join("") : ""}` : ""}
    ${mailIds.length > 1 ? `${sectionHead("all", "All accounts", "All accounts")}${sectionOpen("all") ? allAccountsFoldersHtml(mailBoxes) : ""}` : ""}
    ${mailIds.map(([id, acct]) => `
      ${sectionHead(id, `${mailIds.length > 1 ? `<span class="acct-mark ${esc(acct.cls || "work")}" aria-hidden="true"></span>` : ""}${esc(acct.name)}`, acct.name)}
      ${sectionOpen(id) ? accountFoldersHtml(id) + categoryFoldersHtml(id) + searchFoldersHtml(id) : ""}
    `).join("")}
  `;
  folders.scrollTop = folderScroll;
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
  toast(isPinned(threadId) ? "Pinned" : "Unpinned");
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
// When a message shown in the reading pane is marked read (Settings > Mail),
// as Outlook's "Mark as read" choices: when opened, after a few seconds,
// when the selection moves on, or never. A pop-out window always marks read.
const MARK_READ_CHOICES = ["open", "delay", "leave", "never"];
const MARK_READ_DELAY = 5000;
let markReadWhen = (() => { try { const v = localStorage.getItem("mailroom-mark-read"); return MARK_READ_CHOICES.includes(v) ? v : "open"; } catch (e) { return "open"; } })();
let pendingRead = null; // { thread, ids, leave, timer } waiting on the delay or on the selection moving on

function selectedThread() {
  const msg = messages.find(m => m.id === selected);
  return msg ? msg.thread : null;
}

// "When I move to another message": once the selection has left the
// conversation (another message, another folder, a delete), mark it read.
// Called from render, so every way of moving on counts.
function settleLeftRead() {
  if (!pendingRead || !pendingRead.leave || selectedThread() === pendingRead.thread) return false;
  const left = messages.filter(m => pendingRead.ids.includes(m.id) && m.unread);
  pendingRead = null;
  if (!left.length) return false;
  setUnread(left, false, false);
  return true;
}

// The reading pane has just shown these messages: mark them read now, later
// or not at all. Another message of the same conversation joins the wait.
function shownInPane(targets) {
  const list = (targets || []).filter(Boolean);
  const thread = list.length ? list[0].thread : null;
  const ids = list.filter(m => m.unread).map(m => m.id);
  if (pendingRead && pendingRead.thread !== thread) {
    clearTimeout(pendingRead.timer);
    settleLeftRead();
    if (pendingRead) pendingRead = null;
  }
  if (!ids.length || markReadWhen === "never") { render(); return; }
  if (markReadWhen === "open") { setUnread(list, false, false); return; }
  if (pendingRead) {
    ids.forEach(id => { if (!pendingRead.ids.includes(id)) pendingRead.ids.push(id); });
    render();
    return;
  }
  pendingRead = { thread, ids, leave: markReadWhen === "leave" };
  if (!pendingRead.leave) {
    const wait = pendingRead;
    wait.timer = setTimeout(() => {
      if (pendingRead !== wait) return;
      pendingRead = null;
      if (selectedThread() !== wait.thread) return;
      const still = messages.filter(m => wait.ids.includes(m.id) && m.unread);
      if (still.length) setUnread(still, false, false);
    }, MARK_READ_DELAY);
  }
  render();
}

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
    toast(always ? "Mail from " + (live[0].from || live[0].email) + " goes to " + label + " from now on." : "Moved to " + label + ".");
    render();
  } catch (err) {
    live.forEach((m, i) => { m.focus = before[i]; });
    render();
    toast(String(err && err.message || err || "That didn't move."));
  }
}

const savedSearchHits = new Map();

function conversations() {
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

// ---- Choose the reading pane's commands (#202), as Outlook's ribbon ----
// The ids on the bar; anything else stays under More. Reply always shows;
// Reply all also shows by itself whenever there is someone else to answer.
const TOOLBAR_KEY = "mailroom-toolbar";
const TOOLBAR_DEFAULT = ["forward", "archive", "delete", "snooze"];
const TOOLBAR_CHOICES = [
  ["reply-all", "Reply all (always)"], ["forward", "Forward"],
  ["archive", "Archive"], ["delete", "Delete"], ["snooze", "Snooze"],
  ["reply-invite", "Reply with invite"], ["mark-read", "Mark as read"], ["mark-unread", "Mark as unread"],
  ["flag", "Flag"], ["move-to", "Move to…"], ["categorize", "Categorize"], ["sweep", "Sweep…"],
  ["report-junk", "Report junk"], ["report-phish", "Report phishing"], ["print", "Print"]
];

function toolbarChoice() {
  try {
    const saved = JSON.parse(localStorage.getItem(TOOLBAR_KEY) || "null");
    if (Array.isArray(saved)) return new Set(saved.filter(id => TOOLBAR_CHOICES.some(([key]) => key === id)));
  } catch (e) {}
  return new Set(TOOLBAR_DEFAULT);
}

function showToolbarChoice() {
  const now = toolbarChoice();
  popRoot.innerHTML = `<div class="backdrop" id="backdrop"></div>
    <form class="dialog toolbar-choice" id="toolbar-choice" role="dialog" aria-modal="true" aria-label="Customise toolbar">
      <h2>Customise toolbar</h2>
      <p class="field-hint">Ticked commands show on the reading pane's toolbar. The rest are under More. Reply is always there.</p>
      <div class="toolbar-choices">${TOOLBAR_CHOICES.map(([id, label]) => `<label class="check-row"><input type="checkbox" name="tool" value="${id}"${now.has(id) ? " checked" : ""}> ${esc(label)}</label>`).join("")}</div>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="toolbar-reset">Reset to default</button>
        <span class="compose-spacer"></span>
        <button class="ghost" type="button" id="toolbar-cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  const form = document.getElementById("toolbar-choice");
  document.getElementById("backdrop").onclick = closePop;
  document.getElementById("toolbar-cancel").onclick = closePop;
  document.getElementById("toolbar-reset").onclick = () => {
    form.querySelectorAll("[name=tool]").forEach(box => { box.checked = TOOLBAR_DEFAULT.includes(box.value); });
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const ids = [...form.querySelectorAll("[name=tool]:checked")].map(box => box.value);
    try { localStorage.setItem(TOOLBAR_KEY, JSON.stringify(ids)); } catch (e) {}
    closePop();
    render();
    toast("Toolbar saved");
  };
  const first = form.querySelector("[name=tool]");
  if (first) first.focus();
}

document.addEventListener("contextmenu", (ev) => {
  const bar = ev.target.closest && ev.target.closest("#reading .read-head .toolbar");
  if (!bar || readWindow || !document.getElementById("more-actions")) return;
  ev.preventDefault();
  const menu = document.getElementById("row-menu");
  menu.innerHTML = `<button type="button" role="menuitem" data-act="customise-toolbar">Customise toolbar…</button>`;
  menu.dataset.id = "";
  menu.dataset.kind = "";
  menu.dataset.child = "";
  menu.dataset.menu = "toolbar";
  menu.setAttribute("aria-label", "Toolbar");
  placeMenu(menu, ev.clientX, ev.clientY);
});

// The More menu on the reading pane's toolbar. Choosing something closes it;
// so does a click anywhere else, or Escape.
function closeMoreActions() {
  const menu = document.getElementById("more-menu");
  const btn = document.getElementById("more-actions");
  if (!menu || menu.hidden) return false;
  menu.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
  return true;
}

function bindMoreActions() {
  const btn = document.getElementById("more-actions");
  const menu = document.getElementById("more-menu");
  if (!btn || !menu) return;
  btn.onclick = (ev) => {
    ev.stopPropagation();
    const opening = menu.hidden;
    menu.hidden = !opening;
    btn.setAttribute("aria-expanded", opening ? "true" : "false");
    if (opening) {
      const first = [...menu.querySelectorAll("button")].find(item => !item.hidden && item.offsetParent);
      if (first) first.focus();
    }
  };
  const customise = document.getElementById("customise-toolbar");
  if (customise) customise.onclick = () => showToolbarChoice();
  menu.addEventListener("click", () => setTimeout(closeMoreActions, 0));
  menu.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { ev.stopPropagation(); closeMoreActions(); btn.focus(); return; }
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
    ev.preventDefault();
    const items = [...menu.querySelectorAll("button")].filter(item => !item.hidden && item.offsetParent);
    const at = items.indexOf(document.activeElement);
    const next = items[(at + (ev.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
    if (next) next.focus();
  });
}

document.addEventListener("click", (ev) => {
  if (!ev.target.closest || !ev.target.closest(".tool-more")) closeMoreActions();
});

function conversationFor(id) {
  const msg = messages.find(m => m.id === id);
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

function withListMemo(run) {
  if (listMemo) return run();
  listMemo = { byThread: null, shadowed: null, summaries: new Map() };
  try {
    return run();
  } finally {
    listMemo = null;
  }
}

// Every message of a thread, in the order `messages` holds them.
function threadMessages(thread) {
  if (!listMemo) return messages;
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

function filteredContacts() {
  const q = query.trim().toLowerCase();
  return contacts.filter(c => {
    if (!accountInProfile(c.account)) return false;
    if (contactAccount !== "all" && c.account !== contactAccount) return false;
    if (!q) return true;
    return (c.name + c.email + c.company + c.title + accounts[c.account].name).toLowerCase().includes(q);
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function renderContacts() {
  const items = filteredContacts();
  if (!items.some(c => c.id === selectedContact)) selectedContact = items[0]?.id || null;
  listTitle.textContent = contactAccount === "all" ? "All contacts" : accounts[contactAccount].name + " contacts";
  const summary = document.getElementById("search-summary");
  if (summary) { summary.hidden = true; summary.textContent = ""; }
  document.querySelector(".list").setAttribute("aria-label", "Contacts");
  if (!items.length) {
    rows.innerHTML = `<div class="empty">${query.trim() ? "No contacts match." : "No contacts."}</div>`;
    return;
  }
  let letter = "";
  rows.innerHTML = items.map(c => {
    const initial = c.name[0].toUpperCase();
    const head = initial === letter ? "" : `<div class="alpha">${initial}</div>`;
    letter = initial;
    return head + `
      <button class="row" type="button" data-contact="${c.id}" aria-current="${c.id === selectedContact}">
        <span class="avatar" style="background:${esc(c.color)}">${esc(c.initials)}</span>
        <span>
          <span class="who-line"><span class="who">${esc(c.name)}</span><span class="pill ${accounts[c.account].cls}">${esc(accounts[c.account].name)}</span></span>
          <span class="preview">${esc(c.email)}</span>
        </span>
      </button>`;
  }).join("");
  rows.querySelectorAll("[data-contact]").forEach(btn => {
    btn.onclick = () => {
      selectedContact = btn.dataset.contact;
      document.body.dataset.open = "1";
      render();
    };
  });
}

const contactColors = {
  work: "#0f6cbd",
  personal: "#0e7c66",
  plum: "#5b3d8a",
  amber: "#8a5a00",
  clay: "#a33b32"
};

function contactInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function contactAccountDefault() {
  if (accountInProfile(contactAccount)) return contactAccount;
  const email = activeDefaultEmail();
  if (email && accountInProfile(email.accountId)) return email.accountId;
  return profileAccountIds()[0] || "";
}

function openContactForm(existing) {
  const ids = profileAccountIds();
  if (!ids.length) return;
  const chosen = existing ? existing.account : contactAccountDefault();
  const many = ids.length > 1 && !existing;
  popRoot.innerHTML = `
    <div class="backdrop" id="backdrop"></div>
    <form class="dialog" id="contact-form" novalidate>
      <h2>${existing ? "Edit contact" : "New contact"}</h2>
      <p class="form-error" id="contact-error" hidden></p>
      <label class="field"${many ? "" : " hidden"}>Account
        <select name="account">${ids.map(id => `<option value="${esc(id)}"${id === chosen ? " selected" : ""}>${esc(accounts[id].name)}</option>`).join("")}</select>
      </label>
      <label class="field">Name<input name="name" placeholder="Add a name" autocomplete="off" value="${esc(existing ? existing.name : "")}"></label>
      <label class="field">Email<input name="email" type="email" placeholder="name@example.com" autocomplete="off" value="${esc(existing ? existing.email : "")}"></label>
      <label class="field">Phone<input name="phone" type="tel" autocomplete="off" value="${esc(existing ? existing.phone || "" : "")}"></label>
      <label class="field">Title<input name="title" autocomplete="off" value="${esc(existing ? existing.title || "" : "")}"></label>
      <label class="field">Company<input name="company" autocomplete="off" value="${esc(existing ? existing.company || "" : "")}"></label>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  document.getElementById("backdrop").onclick = closePop;
  popRoot.querySelector("#cancel").onclick = closePop;
  const form = document.getElementById("contact-form");
  const nameInput = form.querySelector("[name=name]");
  nameInput.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const note = document.getElementById("contact-error");
    const fail = (text) => { note.hidden = false; note.textContent = text; };
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const accountId = accounts[data.get("account")] ? data.get("account") : chosen;
    if (!name) return fail("Enter a name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter an email address.");
    if (contacts.some(c => c !== existing && String(c.email || "").toLowerCase() === email.toLowerCase())) return fail("That email is already a contact.");
    if (existing) return saveContactEdit(existing, { name, email, phone: String(data.get("phone") || "").trim(), title: String(data.get("title") || "").trim(), company: String(data.get("company") || "").trim() }, form, fail);
    const person = {
      id: "contact-" + Date.now(),
      account: accountId,
      name,
      email,
      phone: String(data.get("phone") || "").trim(),
      title: String(data.get("title") || "").trim(),
      company: String(data.get("company") || "").trim(),
      initials: contactInitials(name),
      color: contactColors[accounts[accountId].cls] || "#0f6cbd"
    };
    if (inDesktop() && !accounts[accountId].signedIn) return fail("That account is not signed in.");
    const place = () => {
      contacts.push(person);
      selectedContact = person.id;
      if (contactAccount !== "all" && contactAccount !== person.account) contactAccount = person.account;
      const q = query.trim().toLowerCase();
      const blob = (person.name + person.email + person.company + person.title + accounts[person.account].name).toLowerCase();
      if (q && !blob.includes(q)) {
        query = "";
        const box = document.getElementById("q");
        if (box) box.value = "";
      }
    };
    if (!inDesktop()) {
      place();
      closePop();
      setView("people");
      toast("Contact added");
      return;
    }
    // Closes now; the contact is listed once the server has made it.
    const made = await saveInBackground({ busy: "Adding contact…", failed: "The contact wasn't added" }, async () => {
      const saved = await tauriInvoke("create_contact", {
        email: accounts[accountId].email,
        name,
        address: email,
        phone: person.phone,
        title: person.title,
        company: person.company
      });
      if (saved && saved.id) person.id = saved.id;
      person.live = true;
      if (saved && saved.name) person.name = saved.name;
    }, fail);
    if (!made) return;
    place();
    if (view === "people") render();
    toast("Contact added");
  };
}

async function saveContactEdit(person, next, form, fail) {
  const live = inDesktop() && person.live;
  const acct = accounts[person.account];
  if (live && (!acct || !acct.signedIn)) return fail("That account is not signed in.");
  // The change shows at once; a refusal puts the contact back as it was and
  // reopens the form with what was typed.
  const before = { name: person.name, email: person.email, phone: person.phone, title: person.title, company: person.company, initials: person.initials };
  Object.assign(person, next, { initials: contactInitials(next.name) });
  if (!live) {
    closePop();
    render();
    toast("Contact saved");
    return;
  }
  const saved = await saveInBackground({
    busy: "Saving contact…",
    failed: "The contact wasn't saved",
    closed: () => render(),
    undo: () => { Object.assign(person, before); render(); }
  }, () => tauriInvoke("update_contact", { email: acct.email, contactId: person.id, name: next.name, address: next.email, phone: next.phone, title: next.title, company: next.company }), fail);
  if (saved) toast("Contact saved");
}

async function deleteContact(person) {
  const sure = await chooseDialog("Delete " + person.name + "?", "The contact is removed from " + (accounts[person.account] ? accounts[person.account].name : "this account") + ".", [{ value: "yes", label: "Delete", danger: true }]);
  if (sure !== "yes") return;
  if (inDesktop() && person.live) {
    const acct = accounts[person.account];
    try {
      await tauriInvoke("delete_contact", { email: acct.email, contactId: person.id });
    } catch (err) {
      return toast(String(err && err.message || err));
    }
  }
  const at = contacts.indexOf(person);
  if (at >= 0) contacts.splice(at, 1);
  selectedContact = null;
  render();
  toast("Contact deleted");
}

function renderContact() {
  const person = contacts.find(c => c.id === selectedContact);
  if (!person || !filteredContacts().some(c => c.id === person.id)) {
    reading.innerHTML = `<div class="empty">Select a contact.</div>`;
    return;
  }
  const rowsFor = [
    ["Email", `<a href="mailto:${esc(person.email)}">${esc(person.email)}</a>`],
    ["Phone", person.phone ? esc(person.phone) : ""],
    ["Title", person.title ? esc(person.title) : ""],
    ["Company", person.company ? esc(person.company) : ""],
    ["Saved in", esc(accounts[person.account].name)]
  ].filter(([, value]) => value);
  reading.innerHTML = `
    <div class="read-head">
      <div class="toolbar">
        ${person.email ? `<button class="icon-btn" type="button" id="mail-contact" title="Mail" aria-label="Mail">${mailIcon}</button>` : ""}
        <button class="icon-btn" type="button" id="edit-contact" title="Edit" aria-label="Edit"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 13.8V16h2.2l7.6-7.6-2.2-2.2L4 13.8zM12.6 5.2l2.2 2.2 1.1-1.1a1 1 0 000-1.4l-.8-.8a1 1 0 00-1.4 0l-1.1 1.1z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg></button>
        <button class="icon-btn" type="button" id="delete-contact" title="Delete" aria-label="Delete"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6.5h11M8 6.4V4.8h4v1.6M7.2 6.5l.5 8.8h4.6l.5-8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
    </div>
    <div class="read-body">
      <div class="from">
        <span class="avatar" style="background:${esc(person.color)}">${esc(person.initials)}</span>
        <div>
          <strong>${esc(person.name)}</strong>
          <span class="pill ${accounts[person.account].cls}">${esc(accounts[person.account].name)}</span>
        </div>
      </div>
      <dl class="card">
        ${rowsFor.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}
      </dl>
    </div>
  `;
  const mailContact = document.getElementById("mail-contact");
  if (mailContact) mailContact.onclick = () => openCompose({ account: person.account, email: person.email });
  const editContact = document.getElementById("edit-contact");
  if (editContact) editContact.onclick = () => openContactForm(person);
  const deleteBtn = document.getElementById("delete-contact");
  if (deleteBtn) deleteBtn.onclick = () => deleteContact(person);
}

function prettyDate(iso) {
  if (!iso) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, d] = iso.split("-").map(Number);
  return d + " " + months[m - 1] + " " + y;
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
  if (saved) toast(saved === 1 ? "Saved search folder" : "Saved " + saved + " search folders");
  else if (problem) toast(problem);
}

async function deleteSearchFolder(accountId, folder) {
  const acct = accounts[accountId];
  const item = searchFolderOf(accountId, folder);
  if (!acct || !acct.email || !item) return;
  try {
    await tauriInvoke("delete_search_folder", { email: acct.email, folderId: item.id, folder_id: item.id });
  } catch (err) {
    return toast(String(err && err.message || err || "The search folder could not be deleted."));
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
  toast("Deleted search folder");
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
    toast(String((err && (err.message || err)) || "The server search did not finish."));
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

function bindListOlder() {
  const btn = document.getElementById("list-older");
  if (!btn) return;
  btn.onclick = () => {
    if (searchActive()) loadOlderSearch();
    else loadOlderPages();
  };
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

function renderList() {
  withListMemo(paintList);
}

function paintList() {
  const listEl = document.querySelector(".list");
  const keepScroll = listEl ? listEl.scrollTop : 0;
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
  const head = document.querySelector(".list-head");
  if (head) document.querySelector(".list").style.setProperty("--list-head-h", head.offsetHeight + "px");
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
    const filterEmpty = { unread: "No unread messages.", read: "No read messages.", flagged: "No flagged messages.", events: "No meeting invites." };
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
    bindListOlder();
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
      <button class="row${opts.child ? " child" : ""}${opts.unread ? " unread" : ""}${!opts.child && picked.has(opts.thread) ? " picked" : ""}" type="button" data-thread="${opts.thread}" data-id="${m.id}" aria-current="${opts.current ? "true" : "false"}"${!opts.child && picked.size ? ` aria-selected="${picked.has(opts.thread)}"` : ""}>
        <span class="unread-dot" aria-hidden="true"></span>
        <span>
          <span class="who-line"><span class="who">${acctDot(m)}<span class="who-name">${esc(who)}</span><span class="pill acct-pill ${accounts[m.account].cls}">${esc(accounts[m.account].name)}</span></span>${externalPill(m)}${folderPill}${importanceMark(m)}${categoryDots(m)}${flag}${opts.shortcut ? `<span class="row-clip" title="Has attachments" aria-label="Has attachments">${rowClipIcon}</span>` : ""}${m.pendingAction ? `<span class="pending-mark" title="Waiting to reach the server" aria-label="Waiting to reach the server"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M6 3.4V6l1.8 1.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg></span>` : ""}<span class="when${when === "Draft" ? " draft-when" : ""}">${esc(when)}</span></span>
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
  let lastGroup = "";
  const parts = [];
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
  orderedItems.forEach(c => {
    const listed = listSummary(c);
    const shown = listed.shown;
    const head = listed.summary;
    const many = shown.length > 1;
    const open = many && openThreads.has(c.id);
    const group = groupOf.get(c.id);
    const hidden = collapsedMailGroups.has(group.id);
    const folds = hidden ? `<span class="group-count">${groupSize.get(group.id)}</span>` : "";
    const heading = group.id === lastGroup ? "" : `<button class="date-group" type="button" data-mail-group="${esc(group.id)}" aria-expanded="${hidden ? "false" : "true"}" aria-label="${esc((hidden ? "Expand " : "Collapse ") + group.label)}">${sectionChevron()}${esc(group.label)}${folds}</button>`;
    lastGroup = group.id;
    if (heading) parts.push({ key: "group\n" + group.id, html: heading });
    if (hidden) return;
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
    parts.push({ key: "conv\n" + c.id, html: `<div class="conv${open ? " open" : ""}">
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
    </div>` });
  });
  if (sorted) {
    const count = items.reduce((n, c) => n + listSummary(c).shown.length, 0);
    parts.push({ key: "sort-note", html: `<div class="list-note">${esc(sortLabel(sort))}, from the ${count} ${count === 1 ? "message" : "messages"} on this computer.</div>` });
  }
  if (moreListMail()) parts.push({ key: "older", html: `<button class="list-more" type="button" id="list-older">Older mail</button>` });
  placeListParts(parts);
  if (listEl && keepScroll) listEl.scrollTop = keepScroll;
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
    // draggable is set by bindListPart, not written in the HTML.
    if (!fresh.hasAttribute(attr.name) && attr.name !== "draggable") old.removeAttribute(attr.name);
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
    bindListPart(node);
    return node;
  });
  wanted.forEach((node, at) => {
    if (rows.children[at] !== node) rows.insertBefore(node, rows.children[at] || null);
  });
  while (rows.children.length > wanted.length) rows.lastElementChild.remove();
}

function bindListPart(part) {
  const all = (selector) => (part.matches(selector) ? [part] : []).concat([...part.querySelectorAll(selector)]);
  if (part.id === "list-older") {
    part.onclick = () => {
      if (searchActive()) loadOlderSearch();
      else loadOlderPages();
    };
  }
  all("[data-row-flag]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      toggleFlag(btn.dataset.rowFlag);
    };
  });
  all("[data-row-pin]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      togglePin(btn.dataset.rowPin);
    };
  });
  all("[data-row-unsnooze]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const conv = conversationFor(btn.dataset.rowUnsnooze);
      if (!conv) return;
      const ids = new Set(conv.messages.map(m => m.id));
      saveSnoozes(loadSnoozes().map(item => Object.assign({}, item, { ids: (item.ids || []).filter(id => !ids.has(id)) })).filter(item => item.ids.length));
      moveConversation(conv, "inbox");
      toastMove("Back in the Inbox");
    };
  });
  all("[data-row-archive]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const conv = conversationFor(btn.dataset.rowArchive);
      if (!conv) return;
      moveConversation(conv, "archive");
      toastMove("Archived");
    };
  });
  all("[data-row-delete]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      deleteListed(btn.dataset.rowDelete, btn.dataset.rowOnly === "1");
    };
  });
  all("[data-mail-group]").forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.mailGroup;
      const opening = collapsedMailGroups.has(id);
      setMailGroupFolded(id, !opening);
      renderList();
      if (opening && id === "older") {
        if (searchActive()) loadOlderSearch();
        else loadOlderPages();
      }
    };
  });
  all(".twist").forEach(btn => {
    btn.onclick = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const id = btn.dataset.twist;
      if (openThreads.has(id)) openThreads.delete(id);
      else openThreads.add(id);
      renderList();
    };
  });
  all("[data-open-mail-file]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const id = btn.dataset.fileMsg;
      const unknown = btn.dataset.fileUnknown === "1";
      selectListedMessage(id);
      if (unknown) return;
      const msg = messages.find(m => m.id === id);
      if (msg) openAttachment(msg, { id: btn.dataset.fileId || "", name: btn.dataset.fileName || "" });
    };
  });
  all("[data-file-more]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      selectListedMessage(btn.dataset.fileMsg);
    };
  });
  all("[data-mail-group]").forEach(btn => {
    btn.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      showListGroupMenu(ev.clientX, ev.clientY);
    });
  });
  all(".conv-title[data-id]").forEach(btn => {
    btn.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      showRowMenu(ev.clientX, ev.clientY, btn.dataset.id, false);
    });
    btn.onclick = (ev) => {
      if (ev.ctrlKey || ev.metaKey) return togglePick(btn.dataset.thread);
      if (ev.shiftKey) return pickRange(btn.dataset.thread);
      if (picked.size) { picked.clear(); pickAnchor = null; }
      selectListedMessage(btn.dataset.id);
    };
  });
  all(".row[data-id]").forEach(btn => {
    btn.draggable = true;
    btn.addEventListener("dragstart", (ev) => {
      draggedMail = { id: btn.dataset.id, child: btn.classList.contains("child") };
      ev.dataTransfer.effectAllowed = "move";
      ev.dataTransfer.setData("text/plain", "");
      startMailGhost(btn, ev);
    });
    btn.addEventListener("dragend", () => {
      draggedMail = null;
      endMailGhost();
      folderPane.querySelectorAll(".drop-into").forEach(el => el.classList.remove("drop-into"));
    });
    btn.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      showRowMenu(ev.clientX, ev.clientY, btn.dataset.id, btn.classList.contains("child"));
    });
    btn.onclick = (ev) => {
      // A double-click opens the message in a window of its own, as Outlook
      // does. Counted on the click: the first one repaints the row, and a
      // browser sends no dblclick to a row that was replaced under it.
      if (ev.detail === 2 && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !sideWindow) return popOutMessage(btn.dataset.id);
      if ((ev.ctrlKey || ev.metaKey) && !btn.classList.contains("child")) return togglePick(btn.dataset.thread);
      if (ev.shiftKey && !btn.classList.contains("child")) return pickRange(btn.dataset.thread);
      if (picked.size) { picked.clear(); pickAnchor = null; }
      selectListedMessage(btn.dataset.id);
    };
  });
}

// ---- Several conversations at once ----
const picked = new Set();
let pickAnchor = null;

// The conversation lines in list order: a message row, or the subject
// line of an opened conversation.
function threadLines() {
  return [...rows.querySelectorAll(".row[data-thread]:not(.child), .conv-title[data-thread]")];
}

function listedThreads() {
  return threadLines().map(el => el.dataset.thread);
}

function prunePicked() {
  if (!picked.size) return;
  const shown = new Set(conversations().map(c => c.id));
  [...picked].forEach(id => { if (!shown.has(id)) picked.delete(id); });
}

function togglePick(thread) {
  // The open conversation joins the selection, as in Outlook.
  if (!picked.size && selected) {
    const current = messages.find(m => m.id === selected);
    if (current && current.thread !== thread) picked.add(current.thread);
  }
  if (picked.has(thread)) picked.delete(thread); else picked.add(thread);
  pickAnchor = thread;
  render();
}

function pickRange(thread) {
  const order = listedThreads();
  const fromThread = pickAnchor || (messages.find(m => m.id === selected) || {}).thread || thread;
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
    <button type="button" class="linkish" data-bulk="clear">Clear selection</button>
  </div>`;
}

function bindBulkPanel() {
  reading.querySelectorAll("[data-bulk]").forEach(btn => {
    btn.onclick = () => bulkAction(btn.dataset.bulk);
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
    pushMailAction(flagging, "flag", () => prior.forEach(item => { const m = messages.find(x => x.id === item.id); if (m) m.flagged = item.flagged; }), prior);
    toast("Flagged " + picked.size + " conversations");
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
    if (accountsIn.size > 1) return toast("Move to works on one account at a time.");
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
  const pending = [];
  byAccount.forEach(group => pending.push(moveConversation({ messages: group }, next)));
  // One undo for the lot.
  lastMove = { at: Date.now(), pending: Promise.all(pending), items: list.map(message => ({ message, id: message.id, box: from.get(message) })) };
  done();
  toastMove((next === "archive" ? "Archived " : "Deleted ") + count + " conversations");
}

// ---- Software: version, updates, restart ----
let updateWaiting = null;
// An update this copy started is still building.
let updateRunning = false;

// What scripts/mailroom-release says when it refuses a release.
const UPDATE_REFUSED = /so it was not installed\.$|release-signers|names no key/;

// Quietly look for a newer version; say so once per version.
async function checkForUpdate(quiet) {
  if (!inDesktop() || sideWindow) return null;
  let status;
  try {
    status = await tauriInvoke("check_update");
  } catch (err) {
    if (!quiet) throw err;
    // A release the signature check refused (#96) is said once, even in the
    // background: it can mean someone tampered with the repository.
    const why = String(err && err.message || err);
    if (UPDATE_REFUSED.test(why)) {
      let told = "";
      try { told = localStorage.getItem("mailroom-update-refused") || ""; } catch (e) {}
      if (told !== why) {
        toast(why, { label: "Open", run: () => showSettings("software") });
        try { localStorage.setItem("mailroom-update-refused", why); } catch (e) {}
      }
    }
    return null;
  }
  updateWaiting = status && status.behind > 0 ? status : null;
  if (updateWaiting && quiet) {
    let told = "";
    try { told = localStorage.getItem("mailroom-update-told") || ""; } catch (e) {}
    if (told !== status.latest) {
      toast("Mailroom " + status.latest + " is available · Settings → Software", { label: "Open", run: () => showSettings("software") });
      try { localStorage.setItem("mailroom-update-told", status.latest); } catch (e) {}
    }
  }
  if (view === "settings") renderFolders();
  return status;
}

// What's new (2026-11-09): the latest changes already in this copy, read
// from its git history, newest first. Each pull request is one squashed
// commit, so its title, version and number come straight from there.
const WHATS_NEW_SHOWN = 8;
const MAILROOM_PULLS = "https://github.com/jonspinks/mailroom/pull/";

function whatsNewItem(change) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(change.date || "")
    ? new Date(change.date + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })
    : "";
  const pr = Number(change.pr) > 0 ? Number(change.pr) : 0;
  return `<li>
    <span class="news-title">${esc(change.title || "")}</span>
    <span class="news-meta">${change.version ? `<span class="pill">${esc(change.version)}</span>` : ""}${day ? `<span>${esc(day)}</span>` : ""}${pr ? `<button class="link-btn" type="button" data-news-pr="${pr}">#${pr}</button>` : ""}</span>
  </li>`;
}

function paintWhatsNew(body) {
  const box = body.querySelector("#software-news");
  const list = body.querySelector("#software-history");
  if (!box || !list) return;
  Promise.resolve(tauriInvoke("whats_new")).then(changes => {
    if (!Array.isArray(changes) || !changes.length || !list.isConnected) return;
    const first = changes.slice(0, WHATS_NEW_SHOWN).map(whatsNewItem).join("");
    const rest = changes.slice(WHATS_NEW_SHOWN);
    list.innerHTML = first;
    if (rest.length) {
      list.insertAdjacentHTML("afterend", `<details class="software-earlier"><summary>Earlier changes</summary><ol class="software-history">${rest.map(whatsNewItem).join("")}</ol></details>`);
    }
    box.hidden = false;
    box.querySelectorAll("[data-news-pr]").forEach(btn => {
      btn.onclick = () => {
        const url = MAILROOM_PULLS + Number(btn.dataset.newsPr);
        const pending = tauriInvoke("open_link", { url });
        if (pending && pending.catch) pending.catch(err => toast(String(err && err.message || err)));
      };
    });
  }).catch(() => {});
}

function renderSoftware(body) {
  const version = appVersion || APP_VERSION;
  if (!inDesktop()) {
    body.innerHTML = `<p class="field-hint">Mailroom ${esc(version)}.</p>`;
    return;
  }
  body.innerHTML = `
    <section class="software">
      <div class="software-head">
        <span class="mark">${document.querySelector(".brand .mark") ? document.querySelector(".brand .mark").innerHTML : ""}</span>
        <div><h2>Mailroom ${esc(version)}</h2><p class="field-hint" id="software-repo"></p></div>
      </div>
      <div class="software-status" id="software-status"><p class="field-hint">Checking for updates…</p></div>
      <div class="dialog-actions software-actions">
        <button class="ghost" type="button" id="software-check">Check for updates</button>
        <button class="ghost" type="button" id="software-restart">Restart Mailroom</button>
        <button class="primary" type="button" id="software-update" hidden>Update and restart</button>
      </div>
      <section class="software-news" id="software-news" aria-label="What's new" hidden>
        <h3>What's new</h3>
        <ol class="software-history" id="software-history"></ol>
      </section>
      <details class="software-log" id="software-log" hidden><summary>Last update</summary><pre id="software-log-text"></pre></details>
    </section>`;
  paintWhatsNew(body);
  const statusBox = body.querySelector("#software-status");
  const updateBtn = body.querySelector("#software-update");
  const paint = (status) => {
    body.querySelector("#software-repo").textContent = status ? "Installed from " + status.repo.replace(/^\/home\/[^/]+/, "~") : "";
    if (!status) return;
    updateBtn.hidden = !status.behind;
    if (!status.behind) {
      statusBox.innerHTML = `<p class="software-ok">You have the latest version.</p>`;
      return;
    }
    statusBox.innerHTML = `
      <p class="software-new">Mailroom ${esc(status.latest)} is available${status.behind === 1 ? "" : " (" + status.behind + " changes)"}.</p>
      ${status.changes.length ? `<ul class="software-changes">${status.changes.map(c => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
      ${status.localChanges ? `<p class="form-error">The copy in ${esc(status.repo)} has changes of its own, so the update may stop. The log below will say.</p>` : ""}
      <p class="field-hint">Updating builds the new version, which takes about a minute, then restarts Mailroom. If the build fails, this version keeps running.</p>`;
  };
  const run = async (quiet) => {
    statusBox.innerHTML = `<p class="field-hint">Checking for updates…</p>`;
    try {
      paint(await checkForUpdate(false));
    } catch (err) {
      statusBox.innerHTML = `<p class="form-error">${esc(String(err && err.message || err))}</p>`;
    }
  };
  body.querySelector("#software-check").onclick = () => run(false);
  body.querySelector("#software-restart").onclick = async () => {
    const sure = await chooseDialog("Restart Mailroom?", "Anything still in Outbox goes out after the restart.", [{ value: "yes", label: "Restart", primary: true }]);
    if (sure === "yes") tauriInvoke("restart_app").catch(err => toast(String(err && err.message || err)));
  };
  const showLog = (log, open) => {
    const box = body.querySelector("#software-log");
    if (!box || !log) return;
    box.hidden = false;
    box.open = open;
    body.querySelector("#software-log-text").textContent = log;
  };
  // Follow the update until Mailroom restarts, or say why it stopped.
  const follow = () => {
    const checkBtn = body.querySelector("#software-check");
    checkBtn.disabled = true;
    updateBtn.hidden = false;
    updateBtn.disabled = true;
    updateBtn.textContent = "Updating…";
    statusBox.querySelector(".update-progress-block")?.remove();
    statusBox.insertAdjacentHTML("beforeend", `
      <div class="update-progress-block">
        <div class="update-progress" role="progressbar" aria-label="Update progress" aria-valuemin="0" aria-valuemax="100"><span></span></div>
        <p class="field-hint update-progress-text">Starting the update…</p>
      </div>`);
    const bar = statusBox.querySelector(".update-progress");
    const text = statusBox.querySelector(".update-progress-text");
    const tick = async () => {
      if (!document.body.contains(bar)) return;
      let now;
      try { now = await tauriInvoke("update_progress"); } catch (err) { now = null; }
      if (!document.body.contains(bar)) return;
      if (now && (now.stage === "idle" || now.stage === "failed" || now.stage === "done")) checkBtn.disabled = false;
      if (!now || now.stage === "idle" || now.stage === "failed") {
        updateRunning = false;
        bar.closest(".update-progress-block").remove();
        updateBtn.disabled = false;
        updateBtn.textContent = "Update and restart";
        if (now && now.stage === "failed") {
          statusBox.insertAdjacentHTML("beforeend", `<p class="form-error update-progress-block">The update stopped, so this version keeps running. The log below says why.</p>`);
          showLog(await tauriInvoke("update_log").catch(() => ""), true);
        }
        return;
      }
      if (now.stage === "done") {
        updateRunning = false;
        bar.closest(".update-progress-block").innerHTML = `<p class="software-ok">Updated. Restart Mailroom to use the new version.</p>`;
        updateBtn.hidden = true;
        return;
      }
      const guess = now.estimate > 0;
      const share = !guess ? null : now.stage === "fetch" ? 3 : now.stage === "restart" ? 100 : Math.min(95, 5 + 90 * now.elapsed / now.estimate);
      bar.classList.toggle("unknown", share === null);
      bar.firstElementChild.style.width = share === null ? "" : share + "%";
      if (share === null) bar.removeAttribute("aria-valuenow"); else bar.setAttribute("aria-valuenow", String(Math.round(share)));
      const left = guess ? now.estimate - now.elapsed : 0;
      text.textContent = now.stage === "fetch" ? "Getting the new version…"
        : now.stage === "restart" ? "Restarting Mailroom…"
        : "Building the new version" + (now.detail ? " · " + now.detail : "") + (!guess ? "…" : left > 5 ? " · about " + (left >= 90 ? Math.round(left / 60) + " min" : left + " s") + " left" : " · almost done");
      setTimeout(tick, 1000);
    };
    tick();
  };
  updateBtn.onclick = async () => {
    // Mailroom asks in a native dialog of its own (#73), so a script in the
    // page can't start an update; false means the answer was Cancel.
    try {
      if (!(await tauriInvoke("run_update"))) return;
    } catch (err) {
      return toast(String(err && err.message || err));
    }
    updateRunning = true;
    body.querySelector("#software-log").hidden = true;
    statusBox.querySelector(".form-error.update-progress-block")?.remove();
    follow();
  };
  tauriInvoke("update_log").then(log => showLog(log, false)).catch(() => {});
  if (updateRunning) {
    statusBox.innerHTML = "";
    follow();
  } else {
    run(true);
  }
}

// ---- Inbox rules ----
let ruleDraft = null;

function ruleFolders(accountId) {
  return ((accounts[accountId] && accounts[accountId].liveFolders) || []).filter(f => f.key !== "drafts" && f.key !== "outbox" && f.key !== "inbox");
}

function ruleSummary(rule, accountId) {
  const when = [rule.from.length ? "from " + rule.from.join(", ") : "", rule.subject.length ? "subject has “" + rule.subject.join("”, “") + "”" : ""].filter(Boolean).join(" and ");
  const folder = ruleFolders(accountId).find(f => f.id === rule.moveTo);
  const sendsOn = (rule.forwardsTo || []).length ? "forward to " + rule.forwardsTo.join(", ") : "";
  const what = [rule.moveTo ? "move to " + (folder ? folder.name : "a folder") : "", rule.markRead ? "mark as read" : "", rule.delete ? "delete" : "", sendsOn].filter(Boolean).join(", ");
  return "When mail is " + (when || "anything") + ": " + (what || "nothing") + (rule.stop ? ". Then stop." : ".") + (rule.other ? " (Has more set in Outlook.)" : "");
}

function renderRules(body) {
  const signed = Object.entries(accounts).filter(([id, a]) => a.signedIn && a.email && !isGoogleAccount(id));
  if (!inDesktop() || !signed.length) {
    const google = Object.keys(accounts).some(isGoogleAccount);
    body.innerHTML = `<p class="field-hint">${google ? "Rules here are for Microsoft accounts. For a Google account, use filters in Gmail's settings." : "Sign in to an account to manage its rules."}</p>`;
    return;
  }
  const draft = ruleDraft;
  ruleDraft = null;
  const chosen = draft && accounts[draft.account] ? draft.account : signed[0][0];
  body.innerHTML = `
    <p class="field-hint">Rules run on Microsoft's servers as mail arrives, so they work with Mailroom closed, and Outlook shows the same rules. Mailroom warns when a rule that is on forwards mail to someone; forwarding set for the whole mailbox in Outlook's settings can't be seen from here.</p>
    <label class="field"${signed.length > 1 ? "" : " hidden"}>Account
      <select id="rule-account">${signed.map(([id, a]) => `<option value="${esc(id)}"${id === chosen ? " selected" : ""}>${esc(a.name)} · ${esc(a.email)}</option>`).join("")}</select>
    </label>
    <div class="rule-tools" id="rule-tools" hidden>
      <label class="check-row rule-all"><input type="checkbox" id="rule-all"> Select all</label>
      <input type="search" id="rule-find" placeholder="Find a rule" aria-label="Find a rule" autocomplete="off" hidden>
    </div>
    <div class="rule-bulk" id="rule-bulk" role="toolbar" aria-label="Selected rules" hidden>
      <span id="rule-count" aria-live="polite"></span>
      <button type="button" class="ghost" data-rule-bulk="on">Turn on</button>
      <button type="button" class="ghost" data-rule-bulk="off">Turn off</button>
      <button type="button" class="ghost danger" data-rule-bulk="delete">Delete</button>
      <button type="button" class="ghost" data-rule-bulk="clear">Clear</button>
    </div>
    <div class="rule-list" id="rule-list"><p class="field-hint">Loading…</p></div>
    <form class="rule-form" id="rule-form">
      <h2>New rule</h2>
      <label class="field">Name<input name="name" autocomplete="off" value="${esc(draft && draft.name || "")}"></label>
      <label class="field">When it is from<input name="from" autocomplete="off" placeholder="name@example.com; another@example.com" value="${esc(draft && draft.from ? draft.from.join("; ") : "")}"></label>
      <label class="field">Or the subject has<input name="subject" autocomplete="off" placeholder="Words, separated by ;"></label>
      <label class="field">Move it to<select name="moveTo"><option value="">Do not move</option></select></label>
      <label class="check-row"><input type="checkbox" name="markRead"> Mark it as read</label>
      <label class="check-row"><input type="checkbox" name="delete"> Delete it</label>
      <label class="check-row"><input type="checkbox" name="stop" checked> Stop processing more rules</label>
      <p class="form-error" id="rule-error" hidden></p>
      <div class="dialog-actions"><button class="primary" type="submit" id="rule-save">Save rule</button></div>
    </form>`;
  const accountSelect = body.querySelector("#rule-account");
  const list = body.querySelector("#rule-list");
  const form = body.querySelector("#rule-form");
  const email = () => accounts[accountSelect.value].email;
  let current = [];
  // Ticked rules, by id; the Find box narrows what Select all and the list show (#175).
  const picked = new Set();
  let bulkBusy = false;
  const tools = body.querySelector("#rule-tools");
  const findBox = body.querySelector("#rule-find");
  const allBox = body.querySelector("#rule-all");
  const bulkBar = body.querySelector("#rule-bulk");
  const countNote = body.querySelector("#rule-count");
  const shownRules = () => {
    const q = findBox.value.trim().toLowerCase();
    if (!q) return current;
    return current.filter(r => (String(r.name || "") + "\n" + ruleSummary(r, accountSelect.value)).toLowerCase().includes(q));
  };
  const paintBulk = () => {
    [...picked].forEach(id => { if (!current.some(r => r.id === id)) picked.delete(id); });
    const shown = shownRules();
    tools.hidden = current.length < 2;
    findBox.hidden = current.length <= 5;
    allBox.checked = shown.length > 0 && shown.every(r => picked.has(r.id));
    allBox.indeterminate = !allBox.checked && shown.some(r => picked.has(r.id));
    bulkBar.hidden = !picked.size;
    if (!bulkBusy) countNote.textContent = picked.size === 1 ? "1 selected" : picked.size + " selected";
    bulkBar.querySelectorAll("button").forEach(b => { b.disabled = bulkBusy; });
  };
  // One rule after another, so a failure names its rule and the rest still run.
  const runBulk = async (rules, work, doing) => {
    bulkBusy = true;
    const failed = [];
    const done = [];
    for (let i = 0; i < rules.length; i++) {
      countNote.textContent = doing + " " + (i + 1) + " of " + rules.length + "…";
      paintBulk();
      try { await work(rules[i]); done.push(rules[i]); } catch (err) { failed.push(rules[i]); }
    }
    bulkBusy = false;
    noteForwardRules(accountSelect.value, current);
    paintList();
    return { done, failed };
  };
  const failNote = failed => failed.length ? " · " + failed.length + " failed: " + failed.map(r => r.name).join(", ") : "";
  const rulesWord = n => n === 1 ? "1 rule" : n + " rules";
  const setEnabled = async (rules, on) => {
    const changing = rules.filter(r => !!r.enabled !== on);
    const { done, failed } = await runBulk(changing, async rule => {
      const next = Object.assign({}, rule, { enabled: on });
      const saved = Object.assign({}, next, await tauriInvoke("save_rule", { email: email(), rule: next }));
      const at = current.indexOf(rule);
      if (at >= 0) current[at] = saved;
    }, on ? "Turning on" : "Turning off");
    return { done, failed, skipped: rules.length - changing.length };
  };
  const bulk = async (kind) => {
    if (bulkBusy) return;
    if (kind === "clear") { picked.clear(); return paintList(); }
    const rules = current.filter(r => picked.has(r.id));
    if (!rules.length) return;
    if (kind === "delete") {
      const sure = await chooseDialog("Delete " + rulesWord(rules.length) + "?", "Deleted rules can't be brought back.", [{ value: "yes", label: "Delete", danger: true }]);
      if (sure !== "yes") return;
      const { done, failed } = await runBulk(rules, async rule => {
        await tauriInvoke("delete_rule", { email: email(), id: rule.id });
        current = current.filter(r => r !== rule);
        picked.delete(rule.id);
      }, "Deleting");
      paintList();
      return toast("Deleted " + rulesWord(done.length) + failNote(failed));
    }
    const on = kind === "on";
    const { done, failed, skipped } = await setEnabled(rules, on);
    if (!done.length && !failed.length) return toast((skipped === 1 ? "That rule is" : "Those rules are") + " already " + (on ? "on." : "off."));
    const ids = done.map(r => r.id);
    toast("Turned " + (on ? "on " : "off ") + rulesWord(done.length) + failNote(failed), done.length ? {
      label: "Undo",
      run: async () => {
        const back = await setEnabled(current.filter(r => ids.includes(r.id)), !on);
        toast(back.failed.length ? "Could not undo " + rulesWord(back.failed.length) : "Undone");
      }
    } : null);
  };
  bulkBar.querySelectorAll("[data-rule-bulk]").forEach(btn => { btn.onclick = () => bulk(btn.dataset.ruleBulk); });
  allBox.onchange = () => {
    shownRules().forEach(r => { if (allBox.checked) picked.add(r.id); else picked.delete(r.id); });
    paintList();
  };
  findBox.oninput = () => paintList();
  list.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !e.target.matches("input[type=text], input[type=search], textarea")) {
      e.preventDefault();
      shownRules().forEach(r => picked.add(r.id));
      paintList();
    }
  };
  const paintFolders = () => {
    form.querySelector("[name=moveTo]").innerHTML = `<option value="">Do not move</option>` + ruleFolders(accountSelect.value).map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("");
  };
  const paintList = () => {
    const shown = shownRules();
    list.innerHTML = !current.length
      ? `<p class="field-hint">No rules yet.</p>`
      : !shown.length
      ? `<p class="field-hint">No rule matches “${esc(findBox.value.trim())}”.</p>`
      : shown.map(r => { const i = current.indexOf(r); return `<div class="rule-item${picked.has(r.id) ? " picked" : ""}"><input type="checkbox" class="rule-pick" data-rule-pick="${i}"${picked.has(r.id) ? " checked" : ""} aria-label="Select ${esc(r.name)}"><div class="rule-text"><b>${esc(r.name)}</b><small>${esc(ruleSummary(r, accountSelect.value))}</small></div><label class="rule-on"><input type="checkbox" role="switch" data-rule-on="${i}"${r.enabled ? " checked" : ""} aria-label="${esc(r.name)} on"><span>${r.enabled ? "On" : "Off"}</span></label><button type="button" class="ghost" data-rule-delete="${i}">Delete</button></div>`; }).join("");
    paintBulk();
    list.querySelectorAll("[data-rule-pick]").forEach(box => {
      box.onchange = () => {
        const rule = current[Number(box.dataset.rulePick)];
        if (box.checked) picked.add(rule.id); else picked.delete(rule.id);
        box.closest(".rule-item").classList.toggle("picked", box.checked);
        paintBulk();
      };
    });
    list.querySelectorAll("[data-rule-on]").forEach(box => {
      const word = box.nextElementSibling;
      box.onchange = async () => {
        const rule = Object.assign({}, current[Number(box.dataset.ruleOn)], { enabled: box.checked });
        word.textContent = box.checked ? "On" : "Off";
        try { current[Number(box.dataset.ruleOn)] = Object.assign({}, rule, await tauriInvoke("save_rule", { email: email(), rule })); noteForwardRules(accountSelect.value, current); toast(rule.enabled ? "Rule on" : "Rule off"); }
        catch (err) { box.checked = !box.checked; word.textContent = box.checked ? "On" : "Off"; toast(String(err && err.message || err)); }
      };
    });
    list.querySelectorAll("[data-rule-delete]").forEach(btn => {
      btn.onclick = async () => {
        const rule = current[Number(btn.dataset.ruleDelete)];
        const sure = await chooseDialog("Delete the rule " + rule.name + "?", "", [{ value: "yes", label: "Delete", danger: true }]);
        if (sure !== "yes") return;
        try { await tauriInvoke("delete_rule", { email: email(), id: rule.id }); current = current.filter(r => r !== rule); noteForwardRules(accountSelect.value, current); paintList(); toast("Rule deleted"); }
        catch (err) { toast(String(err && err.message || err)); }
      };
    });
  };
  const load = async () => {
    paintFolders();
    list.innerHTML = `<p class="field-hint">Loading…</p>`;
    picked.clear();
    findBox.value = "";
    try { current = await tauriInvoke("mail_rules", { email: email() }); noteForwardRules(accountSelect.value, current); paintList(); }
    catch (err) { list.innerHTML = `<p class="form-error">${esc(String(err && err.message || err))}</p>`; }
  };
  accountSelect.onchange = load;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const words = v => String(v || "").split(/[;,]/).map(x => x.trim()).filter(Boolean);
    const rule = {
      name: String(data.get("name") || "").trim(),
      enabled: true,
      from: words(data.get("from")).map(addressEmail),
      subject: String(data.get("subject") || "").split(";").map(x => x.trim()).filter(Boolean),
      moveTo: String(data.get("moveTo") || ""),
      markRead: !!data.get("markRead"),
      delete: !!data.get("delete"),
      stop: !!data.get("stop")
    };
    const note = form.querySelector("#rule-error");
    try {
      current.push(await tauriInvoke("save_rule", { email: email(), rule }));
    } catch (err) {
      note.hidden = false;
      note.textContent = String(err && err.message || err);
      return;
    }
    note.hidden = true;
    form.reset();
    paintList();
    toast("Rule saved");
  };
  load();
}

// A rule for mail from this sender, ready to finish in Settings.
function createRuleFrom(id) {
  const msg = messages.find(m => m.id === id);
  if (!msg || !msg.email) return;
  ruleDraft = { account: msg.account, from: [msg.email], name: "From " + (msg.from || msg.email) };
  showSettings("rules");
}

// ---- Automatic replies (out of office) ----
const autoRepliesOn = new Map();

function textToHtml(text) {
  return esc(String(text || "")).replace(/\r?\n/g, "<br>");
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n"), "text/html");
  return (doc.body ? doc.body.textContent : "").replace(/\n{3,}/g, "\n\n").trim();
}

function replyActive(reply) {
  if (!reply || reply.status === "disabled") return false;
  if (reply.status !== "scheduled") return true;
  const now = Date.now();
  return Date.parse(reply.start + "Z") <= now && now < Date.parse(reply.end + "Z");
}

// ---- Forwarding rules ----
// A rule that sends mail on to another address is a common sign that an
// account was taken over, and a forgotten one quietly leaks mail; new Outlook
// shows a banner while forwarding is on, and so does Mailroom (Microsoft
// accounts, inbox rules only: mailbox-level forwarding isn't in Graph).
const forwardRules = new Map(); // account id -> [{ id, name, to }]

function forwardSignature(accountId, rule) {
  return [accountId, rule.id, rule.to.map(a => a.toLowerCase()).sort().join(",")].join("|");
}

function dismissedForwards() {
  try {
    const rows = JSON.parse(localStorage.getItem("mailroom-forward-seen") || "[]");
    return new Set(Array.isArray(rows) ? rows : []);
  } catch (e) { return new Set(); }
}

function noteForwardRules(accountId, rules) {
  const on = (rules || []).filter(r => r && r.enabled && Array.isArray(r.forwardsTo) && r.forwardsTo.length)
    .map(r => ({ id: String(r.id || ""), name: String(r.name || ""), to: r.forwardsTo.map(String) }));
  if (on.length) forwardRules.set(accountId, on); else forwardRules.delete(accountId);
  paintForwardBanner();
}

async function checkForwardRules() {
  for (const [id, acct] of Object.entries(accounts)) {
    if (!acct.signedIn || !acct.email || isGoogleAccount(id)) continue;
    try { noteForwardRules(id, await tauriInvoke("mail_rules", { email: acct.email })); } catch (err) {}
  }
}

function paintForwardBanner() {
  const seen = dismissedForwards();
  const shown = [];
  forwardRules.forEach((list, id) => list.forEach(rule => { if (accounts[id] && !seen.has(forwardSignature(id, rule))) shown.push({ id, rule }); }));
  let banner = document.getElementById("forward-banner");
  if (!shown.length) { if (banner) banner.remove(); return; }
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "forward-banner";
    banner.className = "ooo-banner forward-banner";
    banner.setAttribute("role", "alert");
    rows.parentElement.insertBefore(banner, rows);
  }
  const { id, rule } = shown[0];
  const more = shown.length > 1 ? ` <span class="forward-more">(${shown.length - 1} more)</span>` : "";
  banner.innerHTML = `<span>Mail from ${esc(accounts[id].name)} is forwarded to ${esc(rule.to.join(", "))} by the rule “${esc(rule.name || "Untitled")}”.${more}</span><button type="button" class="linkish" id="forward-review">Review rule</button><button type="button" class="linkish" id="forward-dismiss">Dismiss</button>`;
  banner.querySelector("#forward-review").onclick = () => { ruleDraft = { account: id }; showSettings("rules"); };
  banner.querySelector("#forward-dismiss").onclick = () => {
    seen.add(forwardSignature(id, rule));
    try { localStorage.setItem("mailroom-forward-seen", JSON.stringify([...seen])); } catch (e) {}
    paintForwardBanner();
  };
}

async function checkAutoReplies() {
  for (const [id, acct] of Object.entries(accounts)) {
    if (!acct.signedIn || !acct.email || isGoogleAccount(id)) continue;
    try {
      const reply = await tauriInvoke("auto_reply", { email: acct.email });
      if (replyActive(reply)) autoRepliesOn.set(id, reply); else autoRepliesOn.delete(id);
    } catch (err) {}
  }
  paintAutoReplyBanner();
}

function paintAutoReplyBanner() {
  let banner = document.getElementById("ooo-banner");
  if (!autoRepliesOn.size) { if (banner) banner.remove(); return; }
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "ooo-banner";
    banner.className = "ooo-banner";
    rows.parentElement.insertBefore(banner, rows);
  }
  const names = [...autoRepliesOn.keys()].map(id => accounts[id] ? accounts[id].name : id).join(", ");
  banner.innerHTML = `<span>Automatic replies are on for ${esc(names)}.</span><button type="button" class="linkish" id="ooo-off">Turn off</button>`;
  banner.querySelector("#ooo-off").onclick = async () => {
    for (const [id, reply] of [...autoRepliesOn]) {
      try {
        await tauriInvoke("set_auto_reply", { email: accounts[id].email, reply: Object.assign({}, reply, { status: "disabled" }) });
        autoRepliesOn.delete(id);
      } catch (err) { toast(String(err && err.message || err)); }
    }
    paintAutoReplyBanner();
    if (!autoRepliesOn.size) toast("Automatic replies are off");
  };
}

function renderAutoReplies(body) {
  const signed = Object.entries(accounts).filter(([id, a]) => a.signedIn && a.email && !isGoogleAccount(id));
  if (!inDesktop() || !signed.length) {
    const google = Object.keys(accounts).some(isGoogleAccount);
    body.innerHTML = `<p class="field-hint">${google ? "Automatic replies here are for Microsoft accounts. For a Google account, use the vacation responder in Gmail's settings." : "Sign in to an account to set automatic replies."}</p>`;
    return;
  }
  const local = stamp => { if (!stamp) return ""; const d = new Date(stamp + "Z"); const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
  const utc = value => value ? new Date(value).toISOString().slice(0, 19) : "";
  body.innerHTML = `
    <form id="auto-reply-form" class="auto-reply">
      <label class="field"${signed.length > 1 ? "" : " hidden"}>Account
        <select name="account">${signed.map(([id, a]) => `<option value="${esc(id)}">${esc(a.name)} · ${esc(a.email)}</option>`).join("")}</select>
      </label>
      <fieldset class="auto-status">
        <label><input type="radio" name="status" value="disabled" checked> Off</label>
        <label><input type="radio" name="status" value="alwaysEnabled"> On</label>
        <label><input type="radio" name="status" value="scheduled"> Only between</label>
      </fieldset>
      <div class="auto-when" id="auto-when" hidden>
        <label class="field">Start<input type="datetime-local" name="start"></label>
        <label class="field">End<input type="datetime-local" name="end"></label>
      </div>
      <label class="field">Reply to people in your organisation<textarea name="internal" rows="5"></textarea></label>
      <label class="check-row"><input type="checkbox" name="externalOn"> Also reply to people outside it</label>
      <div id="auto-external" hidden>
        <label class="field">Who<select name="audience"><option value="contactsOnly">Only my contacts</option><option value="all">Everyone</option></select></label>
        <label class="field">Reply outside your organisation<textarea name="external" rows="5"></textarea></label>
      </div>
      <p class="form-error" id="auto-error" hidden></p>
      <div class="dialog-actions"><button class="primary" type="submit" id="auto-save">Save</button></div>
    </form>`;
  const form = body.querySelector("#auto-reply-form");
  const paint = () => {
    const status = form.querySelector("[name=status]:checked").value;
    form.querySelector("#auto-when").hidden = status !== "scheduled";
    form.querySelector("#auto-external").hidden = !form.querySelector("[name=externalOn]").checked;
  };
  form.addEventListener("change", paint);
  const fill = async () => {
    const id = form.querySelector("[name=account]").value;
    const note = form.querySelector("#auto-error");
    note.hidden = true;
    try {
      const reply = await tauriInvoke("auto_reply", { email: accounts[id].email });
      form.querySelector(`[name=status][value="${reply.status}"]`).checked = true;
      form.querySelector("[name=start]").value = local(reply.start);
      form.querySelector("[name=end]").value = local(reply.end);
      form.querySelector("[name=internal]").value = htmlToText(reply.internal);
      form.querySelector("[name=externalOn]").checked = reply.externalAudience !== "none";
      form.querySelector("[name=audience]").value = reply.externalAudience === "all" ? "all" : "contactsOnly";
      form.querySelector("[name=external]").value = htmlToText(reply.external);
    } catch (err) {
      note.hidden = false;
      note.textContent = String(err && err.message || err);
    }
    paint();
  };
  form.querySelector("[name=account]").onchange = fill;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const id = form.querySelector("[name=account]").value;
    const data = new FormData(form);
    const reply = {
      status: data.get("status"),
      externalAudience: data.get("externalOn") ? data.get("audience") : "none",
      start: utc(data.get("start")),
      end: utc(data.get("end")),
      internal: textToHtml(data.get("internal")),
      external: textToHtml(data.get("external"))
    };
    const note = form.querySelector("#auto-error");
    const save = form.querySelector("#auto-save");
    save.disabled = true;
    try {
      await tauriInvoke("set_auto_reply", { email: accounts[id].email, reply });
    } catch (err) {
      save.disabled = false;
      note.hidden = false;
      note.textContent = String(err && err.message || err);
      return;
    }
    save.disabled = false;
    if (replyActive(reply)) autoRepliesOn.set(id, reply); else autoRepliesOn.delete(id);
    paintAutoReplyBanner();
    toast(reply.status === "disabled" ? "Automatic replies are off" : "Automatic replies saved");
  };
  paint();
  fill();
}

// After answering an invite in Mail, move the invite to Deleted Items.
let tidyInvites = (() => { try { return localStorage.getItem("mailroom-tidy-invites") !== "off"; } catch (e) { return true; } })();

// ---- Joining online meetings: Teams, Zoom, Google Meet, Webex ----
const MEETING_LINKS = [
  ["Zoom", /^https:\/\/([\w-]+\.)*(zoom\.us|zoomgov\.com)\/(j|my|w|wc|s)\//i],
  ["Google Meet", /^https:\/\/meet\.google\.com\/[a-z0-9-]+/i],
  ["Teams", /^https:\/\/(teams\.microsoft\.com\/(l\/meetup-join|meet)|teams\.live\.com\/meet)\//i],
  ["Webex", /^https:\/\/([\w-]+\.)*webex\.com\/(meet|join|[\w-]+\/j\.php|wbxmjs)/i]
];

function meetingProvider(url) {
  const found = MEETING_LINKS.find(([, re]) => re.test(url));
  return found ? found[0] : "";
}

// The link to join an event: Microsoft's own online meeting first, then a
// Zoom, Meet, Teams or Webex link in the location or notes.
function meetingLink(ev) {
  if (!ev) return null;
  if (ev.joinUrl && /^https:\/\//i.test(ev.joinUrl)) return { url: ev.joinUrl, provider: meetingProvider(ev.joinUrl) || "Teams" };
  const text = String(ev.where || "") + " " + String(ev.notes || "");
  const urls = text.match(/https:\/\/[^\s<>"'()]+/gi) || [];
  for (const [provider, re] of MEETING_LINKS) {
    const hit = urls.map(u => u.replace(/[.,;:!?]+$/, "")).find(u => re.test(u));
    if (hit) return { url: hit, provider };
  }
  return null;
}

// Join from the calendar (1.9.2, #136): an online meeting offers Join from
// ten minutes before it starts until it ends, on its block in the grid and
// in the empty reading pane. The link opens through the same check as note
// links, never as a raw href.
const JOIN_EARLY_MS = 10 * 60000;
function joinableNow(ev, now) {
  if (!ev || ev.start == null || ev.end == null || ev.hidden || ev.response === "declined") return null;
  const link = meetingLink(ev);
  if (!link) return null;
  const start = eventStart(ev);
  const end = start + Math.max(0, ev.end - ev.start) * 60000;
  const at = now == null ? Date.now() : now;
  return at >= start - JOIN_EARLY_MS && at < end ? link : null;
}
function joinMeeting(ev) {
  const link = joinableNow(ev) || meetingLink(ev);
  if (link) openNoteLink(link.url);
}
function joinHtml(link) {
  return `<span class="event-join" role="button" tabindex="0" data-join title="Join the ${esc(link.provider || "online")} meeting" aria-label="Join the ${esc(link.provider || "online")} meeting">Join</span>`;
}
// The meetings that can be joined right now, as a key: when it changes, the
// grid and the empty reading pane are painted again.
let joinableKey = "";
function refreshJoinable() {
  const now = Date.now();
  const key = events.filter(ev => joinableNow(ev, now)).map(ev => ev.id).sort().join("|");
  // Never repaint under a drag; the next tick catches up.
  if (key === joinableKey || document.body.classList.contains("is-cal-drag")) return;
  joinableKey = key;
  if (view === "calendar" && calView !== "month") renderCalendar();
  if (view === "mail" && document.querySelector("#reading .empty-reading")) renderReading();
}

// ---- Meeting reminders ----
const REMINDER_CHOICES = [[-1, "None"], [0, "At the start"], [5, "5 minutes before"], [10, "10 minutes before"], [15, "15 minutes before"], [30, "30 minutes before"], [60, "1 hour before"], [1440, "1 day before"]];

function remindedKeys() {
  try { const v = JSON.parse(localStorage.getItem("mailroom-reminded") || "{}"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
}

function eventStart(ev) {
  const day = dateFromDay(ev.day);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(ev.start / 60), ev.start % 60).getTime();
}

// Raise a reminder once for each meeting, from its reminder time until it
// has been under way for five minutes.
function checkReminders() {
  if (!inDesktop() || sideWindow) return;
  const now = Date.now();
  const shown = remindedKeys();
  let changed = false;
  events.forEach(ev => {
    if (!ev.live || !Number.isInteger(ev.reminder) || ev.reminder < 0 || ev.hidden || ev.response === "declined") return;
    if (String(ev.id).includes("@") && !String(ev.id).endsWith("@" + isoFromDay(ev.day))) return;
    const start = eventStart(ev);
    if (now < start - ev.reminder * 60000 || now > start + 5 * 60000) return;
    const key = String(ev.eventId || ev.id) + "|" + start;
    if (shown[key]) return;
    shown[key] = now;
    changed = true;
    const minutes = Math.round((start - now) / 60000);
    const when = minutes > 0 ? "In " + minutes + " min" : "Now";
    const link = meetingLink(ev);
    const body = [when + " · " + fmt(ev.start) + "–" + fmt(ev.end), link ? "" : (ev.where || ""), link ? link.provider + " meeting" : ""].filter(Boolean).join(" · ");
    const call = tauriInvoke("notify_mail", { title: ev.title, body, messageId: "event:" + ev.id });
    if (call && call.catch) call.catch(() => {});
    if (!document.hidden && document.hasFocus()) toast(ev.title + " · " + when);
  });
  if (changed) {
    // Keep a fortnight of marks.
    Object.keys(shown).forEach(k => { if (now - shown[k] > 14 * 86400000) delete shown[k]; });
    try { localStorage.setItem("mailroom-reminded", JSON.stringify(shown)); } catch (e) {}
  }
}

// ---- Follow-up: remind me if nobody answers a message I sent ----
// Kept in localStorage as {id, account, subject, to, thread, sentAt, due,
// shown}. A reply is mail from anyone it went to, after it went, in its
// conversation or under its subject. Until it is due only the mail on hand
// is looked at; when due, the server is searched before reminding.
function loadFollowUps() {
  try { const list = JSON.parse(storedItem("mailroom-followups") || "[]"); return Array.isArray(list) ? list.filter(item => item && item.id && Array.isArray(item.to)) : []; } catch (e) { return []; }
}

function saveFollowUps(list) {
  try { localStorage.setItem("mailroom-followups", JSON.stringify(list)); } catch (e) {}
}

function followUpPresets() {
  return [
    { label: "Tomorrow", when: at(1, 9) },
    { label: "In 3 days", when: at(3, 9) },
    { label: "Next week", when: nextWeekday(1, 9) }
  ];
}

function followUpWhen(ms) {
  return new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function watchForReply(message) {
  const due = Number(message.followUp) || 0;
  const to = parseAddresses([message.to, message.cc].filter(Boolean).join("; ")).map(e => e.toLowerCase());
  if (!due || !to.length) return;
  const sentAt = message.sendLater ? (new Date(message.sendLater).getTime() || Date.now()) : Date.now();
  const list = loadFollowUps().filter(item => item.id !== message.id);
  list.push({ id: message.id, account: message.account, subject: message.subject || "", to, thread: message.thread || "", sentAt, due: Math.max(due, sentAt), shown: 0 });
  saveFollowUps(list);
}

function isReplyTo(item, m) {
  if (!m || m.account !== item.account || m.pendingSend || m.draft) return false;
  if (["sent", "drafts", "outbox"].includes(m.box)) return false;
  if ((Number(m.seq) || 0) <= item.sentAt) return false;
  if (!item.to.includes(String(m.email || "").toLowerCase())) return false;
  if (item.thread && m.thread === item.thread) return true;
  const subject = cleanSubject(item.subject || "").toLowerCase();
  return !!subject && subject !== "(no subject)" && cleanSubject(m.subject || "").toLowerCase() === subject;
}

async function answeredOnServer(item) {
  const acct = accounts[item.account];
  const subject = cleanSubject(item.subject || "");
  if (!acct || !acct.email || !subject || subject === "(No subject)") return false;
  const page = await tauriInvoke("search_mail", { email: acct.email, query: subject.replace(/"/g, ""), folderId: "", folder_id: "", from: "", to: "", files: "", nextLink: "", next_link: "" });
  return ((page && page.messages) || []).some(hit => isReplyTo(item, {
    account: item.account,
    box: "inbox",
    seq: Date.parse(hit.received) || 0,
    email: hit.fromEmail || "",
    thread: hit.thread || "",
    subject: hit.subject || ""
  }));
}

let checkingFollowUps = false;
async function checkFollowUps() {
  if (checkingFollowUps || !inDesktop() || sideWindow) return;
  checkingFollowUps = true;
  try {
    const now = Date.now();
    let list = loadFollowUps();
    const answered = new Set(list.filter(item => messages.some(m => isReplyTo(item, m))).map(item => item.id));
    for (const item of list) {
      if (answered.has(item.id) || item.due > now || item.shown) continue;
      try {
        if (await answeredOnServer(item)) { answered.add(item.id); continue; }
      } catch (err) {
        continue; // Offline or signed out: ask again next time.
      }
      item.shown = now;
      if (accountInProfile(item.account)) {
        const names = item.to.map(email => (contacts.find(c => c.email.toLowerCase() === email) || {}).name || email);
        const call = tauriInvoke("notify_mail", { title: "No reply yet · " + (item.subject || "(No subject)"), body: "Sent to " + names.join(", ") + " " + new Date(item.sentAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }), messageId: "followup:" + item.id });
        if (call && call.catch) call.catch(() => {});
      }
    }
    // Saved against a fresh read: a pop-out may have added one meanwhile.
    const kept = new Map(list.map(item => [item.id, item]));
    list = loadFollowUps().filter(item => !answered.has(item.id)).map(item => kept.get(item.id) || item);
    saveFollowUps(list);
  } finally {
    checkingFollowUps = false;
  }
  paintFollowUps();
}

// ---- Search anything: people and events that match, above the mail ----
function searchEvents(q, limit) {
  const words = searchWords(q);
  if (!words.length) return [];
  const soon = Date.now() - 86400000;
  const seen = new Set();
  const text = (value) => (value && typeof value === "object" ? [value.name, value.email].filter(Boolean).join(" ") : String(value || ""));
  return events.concat(allday)
    .filter(ev => ev && !ev.hidden && (!ev.account || accountInProfile(ev.account)) && hasWords([ev.title, ev.where, text(ev.organizer), ...(ev.attendees || []).map(text), ev.notes].filter(Boolean).join(" "), words))
    .map(ev => ({ ev, at: dateFromDay(ev.day).getTime() + (Number(ev.start) || 0) * 60000 }))
    // Coming up first, nearest first; then the past, latest first.
    .sort((a, b) => {
      const ua = a.at >= soon, ub = b.at >= soon;
      if (ua !== ub) return ua ? -1 : 1;
      return ua ? a.at - b.at : b.at - a.at;
    })
    // A repeating series once, at its nearest date.
    .filter(({ ev }) => {
      const key = String(ev.eventId || ev.id).split("@")[0] + "|" + ev.title;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit || 4).map(item => item.ev);
}

function paintSearchExtras() {
  const bar = document.getElementById("search-extras");
  if (!bar) return;
  const q = view === "mail" ? query.trim() : "";
  const people = q ? peopleMatches(q, 4) : [];
  const found = q ? searchEvents(q, 4) : [];
  bar.hidden = !people.length && !found.length;
  if (bar.hidden) { bar.innerHTML = ""; return; }
  const personChip = person => `<button type="button" class="extra-chip" data-extra-person="${esc(person.email)}" title="${esc(person.email)}"><span class="extra-initials" aria-hidden="true">${esc(initialsFor(person.name || person.email))}</span><span class="extra-text">${esc(person.name || person.email)}</span></button>`;
  const eventChip = ev => `<button type="button" class="extra-chip" data-extra-event="${esc(ev.id)}" title="${esc(eventWhen(ev, ev.start == null ? "all" : "timed") + (ev.where ? " · " + ev.where : ""))}"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg><span class="extra-text">${esc(ev.title || "(No title)")}</span><small>${esc(formatDayLong(ev.day))}</small></button>`;
  bar.innerHTML = (people.length ? `<div class="extra-row"><span class="extra-label">People</span>${people.map(personChip).join("")}</div>` : "")
    + (found.length ? `<div class="extra-row"><span class="extra-label">Calendar</span>${found.map(eventChip).join("")}</div>` : "");
}

document.addEventListener("click", (ev) => {
  const person = ev.target.closest("[data-extra-person]");
  if (person) {
    const email = person.dataset.extraPerson.toLowerCase();
    const contact = contacts.find(c => String(c.email || "").toLowerCase() === email);
    query = contact ? "" : email;
    document.getElementById("q").value = query;
    if (contact) {
      selectedContact = contact.id;
      if (!accountInProfile(contact.account)) {
        activeProfile = accountProfile(contact.account);
        rememberActiveProfile();
      }
      const ids = profileAccountIds();
      contactAccount = ids.length > 1 ? "all" : (contact.account || ids[0] || "all");
      setView("people");
    } else applySearch(); // Not a contact: their mail.
    return;
  }
  const joinBtn = ev.target.closest("[data-join-event]");
  if (joinBtn) {
    joinMeeting(events.find(e => e.id === joinBtn.dataset.joinEvent));
    return;
  }
  const item = ev.target.closest("[data-extra-event]");
  if (item) openFromNotification("event:" + item.dataset.extraEvent);
});

function paintFollowUps() {
  const bar = document.getElementById("followup-bar");
  if (!bar) return;
  const due = view === "mail" ? loadFollowUps().filter(item => item.shown && accountInProfile(item.account) && (account === "all" || account === item.account)) : [];
  bar.hidden = !due.length;
  if (!due.length) { bar.innerHTML = ""; return; }
  bar.innerHTML = due.slice(0, 3).map(item => {
    const first = item.to[0] || "";
    const who = (contacts.find(c => c.email.toLowerCase() === first) || {}).name || first;
    const more = item.to.length > 1 ? " and " + (item.to.length - 1) + " more" : "";
    return `<div class="followup-item" data-followup="${esc(item.id)}"><span class="followup-icon" aria-hidden="true">⏰</span><span class="followup-text">No reply from <strong>${esc(who)}</strong>${esc(more)} to “${esc(item.subject || "(No subject)")}”</span><button type="button" class="link-btn" data-followup-open>Open</button><button type="button" class="link-btn" data-followup-dismiss>Dismiss</button></div>`;
  }).join("") + (due.length > 3 ? `<div class="followup-more">${due.length - 3} more waiting</div>` : "");
}

document.addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-followup-open], [data-followup-dismiss]");
  if (!btn) return;
  const id = btn.closest("[data-followup]").dataset.followup;
  const item = loadFollowUps().find(f => f.id === id);
  if (btn.hasAttribute("data-followup-dismiss") || !item) {
    saveFollowUps(loadFollowUps().filter(f => f.id !== id));
    paintFollowUps();
    return;
  }
  const subject = cleanSubject(item.subject || "");
  searchPick = "";
  query = subject;
  document.getElementById("q").value = subject;
  searchScope = "all";
  const scope = document.getElementById("search-scope");
  if (scope) scope.value = "all";
  if (view !== "mail") setView("mail");
  else applySearch();
});

// ---- Snooze: mail leaves the Inbox and comes back, unread, when due ----
function loadSnoozes() {
  try { const list = JSON.parse(localStorage.getItem("mailroom-snoozed") || "[]"); return Array.isArray(list) ? list : []; } catch (e) { return []; }
}

function saveSnoozes(list) {
  try { localStorage.setItem("mailroom-snoozed", JSON.stringify(list)); } catch (e) {}
}

async function snoozeMessages(targets) {
  const list = (targets || []).filter(m => !m.pendingSend && !m.draft);
  const first = list[0];
  if (!first) return;
  if (!serverMessage(first)) return toast("Snooze needs a signed-in account.");
  if (list.some(m => m.account !== first.account)) return toast("Snooze works on one account at a time.");
  const when = await pickTime("Snooze until", "The mail goes to a Snoozed folder and comes back to the Inbox, unread. Mailroom brings it back while it is open, or as soon as it next opens.", snoozePresets(), "Snooze");
  if (!when) return;
  const acct = accounts[first.account];
  let folderId;
  try {
    folderId = await tauriInvoke("ensure_folder", { email: acct.email, name: "Snoozed" });
  } catch (err) {
    return toast(String(err && err.message || err));
  }
  acct.liveFolders = acct.liveFolders || [];
  if (!acct.liveFolders.some(f => f.id === folderId)) acct.liveFolders.push({ id: folderId, parentId: "", name: "Snoozed", key: folderId, unread: 0, total: 0, depth: 0 });
  const key = (acct.liveFolders.find(f => f.id === folderId) || {}).key || folderId;
  moveToFolder(list, key);
  const move = lastMove;
  toastMove("Snoozed until " + when.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }));
  try { await (move && move.pending); } catch (e) {}
  const snoozes = loadSnoozes();
  snoozes.push({ account: first.account, email: acct.email, ids: list.map(m => m.id), until: when.getTime() });
  saveSnoozes(snoozes);
}

let checkingSnoozes = false;

async function checkSnoozes() {
  if (checkingSnoozes || !inDesktop()) return;
  const all = loadSnoozes();
  const due = all.filter(item => item.until <= Date.now());
  if (!due.length) return;
  checkingSnoozes = true;
  let back = 0;
  const mark = (item) => [item.email, item.until].concat(item.ids).join("\n");
  const settled = new Set();
  try {
    for (const item of due) {
      let ids = item.ids;
      try {
        const moved = await tauriInvoke("apply_mail", { kind: "inbox", messageIds: item.ids, email: item.email });
        ids = item.ids.map(id => ((moved || []).find(pair => pair.from === id) || { to: id }).to);
        settled.add(mark(item));
        back += ids.length;
      } catch (err) {
        // Moved or deleted since: nothing to bring back. Anything else
        // (offline, just woken, the server busy) is tried again next time,
        // or the mail would sit in Snoozed for good.
        if (mailItemGone(String(err && err.message || err))) settled.add(mark(item));
        continue;
      }
      try {
        await tauriInvoke("apply_mail", { kind: "unread", messageIds: ids, email: item.email });
      } catch (err) {
        // It is back in the Inbox; only the unread mark was lost.
      }
    }
  } finally {
    saveSnoozes(loadSnoozes().filter(item => !settled.has(mark(item))));
    checkingSnoozes = false;
  }
  if (back) {
    toast(back === 1 ? "A snoozed message is back in the Inbox" : back + " snoozed messages are back in the Inbox");
    pollMail();
  }
}

// ---- Categories ----
const CATEGORY_COLOURS = {
  preset0: "#e74856", preset1: "#ff8c00", preset2: "#ab620d", preset3: "#fff100", preset4: "#47d041",
  preset5: "#30c6cc", preset6: "#73aa24", preset7: "#4cb5ff", preset8: "#a700ae", preset9: "#ee5fb7",
  preset10: "#647687", preset11: "#4b5a6a", preset12: "#8a8886", preset13: "#57585a", preset14: "#323130",
  preset15: "#a4262c", preset16: "#c75c00", preset17: "#7d5a00", preset18: "#b5a800", preset19: "#0b6a0b",
  preset20: "#038387", preset21: "#498205", preset22: "#004e8c", preset23: "#5c2e91", preset24: "#ac0060"
};

function categoryColour(accountId, name) {
  const list = (accounts[accountId] && accounts[accountId].categories) || [];
  const found = list.find(c => c.name === name);
  return CATEGORY_COLOURS[found && found.color] || "#8a8886";
}

function categoryPills(m) {
  return (m.categories || []).map(name => `<span class="cat-pill" title="${esc(name)}"><span class="cat-dot" style="background:${categoryColour(m.account, name)}"></span>${esc(name)}</span>`).join("");
}

function categoryDots(m) {
  const cats = m.categories || [];
  if (!cats.length) return "";
  return `<span class="cat-dots" title="${esc(cats.join(", "))}">${cats.slice(0, 3).map(name => `<span class="cat-dot" style="background:${categoryColour(m.account, name)}"></span>`).join("")}</span>`;
}

async function loadCategories(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || !acct.email || !inDesktop() || isGoogleAccount(accountId)) return;
  try {
    const rows = await tauriInvoke("mail_categories", { email: acct.email });
    if (!Array.isArray(rows)) return;
    acct.categories = rows;
    const names = new Set(rows.map(item => item && item.name).filter(Boolean));
    const before = favorites.length;
    favorites = favorites.filter(item => item.account !== accountId || !isCategoryBox(item.box) || names.has(categoryNameOf(item.box)));
    if (favorites.length !== before) rememberFavorites();
  } catch (err) {
    acct.categories = acct.categories || [];
  }
}

async function loadAliases(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || !acct.email || !inDesktop() || isGoogleAccount(accountId)) return;
  try {
    const rows = await tauriInvoke("mail_aliases", { email: acct.email });
    if (!Array.isArray(rows)) return;
    acct.aliases = rows;
    rememberAccount(accountId);
  } catch (err) {
    acct.aliases = acct.aliases || [];
  }
}

async function loadSearchFolders(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || !acct.email || !inDesktop() || isGoogleAccount(accountId)) return;
  try {
    const rows = await tauriInvoke("list_search_folders", { email: acct.email });
    if (!Array.isArray(rows)) return;
    acct.searchFolders = rows.filter(item => item && item.id).map(item => ({
      id: String(item.id),
      name: String(item.name || "Search"),
      key: "search:" + item.id,
      filter: String(item.filter || "")
    }));
    const keys = new Set(acct.searchFolders.map(item => item.key));
    const before = favorites.length;
    favorites = favorites.filter(item => item.account !== accountId || !isSearchBox(item.box) || keys.has(item.box));
    if (favorites.length !== before) rememberFavorites();
    if (account === accountId && isSearchBox(box) && !keys.has(box)) {
      box = "inbox";
      folderPick = "folder";
    }
  } catch (err) {
    acct.searchFolders = acct.searchFolders || [];
  }
}

let categoryTargets = [];

// Every attachment in the open thread, newest message first.
async function showFilesMenu(x, y, list) {
  const owners = (list || []).slice().reverse().filter(m => !m.draft && (messageFiles(m).length || m.hasAttachment));
  if (!owners.length) return;
  await new Promise(r => setTimeout(r, 0));
  const menu = document.getElementById("row-menu");
  const many = owners.length > 1;
  menu.innerHTML = owners.map(m => {
    const files = messageFiles(m);
    const shownFiles = files.length ? files : [{ name: "Attachment", id: "", size: 0, unknown: true }];
    const head = many ? `<p class="menu-note files-from">${esc(m.from)} · ${esc(messageStamp(m))}</p>` : "";
    const items = shownFiles.map(file => `<button type="button" role="menuitem" class="file-item" data-file-msg="${esc(m.id)}" data-file-id="${esc(file.id || "")}" data-file-name="${esc(file.name || "Attachment")}" data-file-unknown="${file.unknown ? "1" : "0"}">${fileTypeMark(file)}<span class="file-item-name">${esc(file.name || "Attachment")}</span><span class="file-size">${esc(fileSizeLabel(file.size))}</span></button>`).join("");
    const all = files.length > 1 ? `<button type="button" role="menuitem" data-files-all="${esc(m.id)}">Download all (${files.length})</button>` : "";
    return head + items + all;
  }).join("");
  menu.dataset.menu = "files";
  menu.dataset.id = "";
  menu.setAttribute("aria-label", "Attachments");
  placeMenu(menu, x, y);
}

async function showCategoryMenu(x, y, targets) {
  const list = (targets || []).filter(m => !m.pendingSend);
  if (!list.length) return;
  const accountId = list[0].account;
  if (list.some(m => m.account !== accountId)) return toast("Categories work on one account at a time.");
  if (!accounts[accountId].categories) await loadCategories(accountId);
  const cats = accounts[accountId].categories || [];
  categoryTargets = list;
  // Wait for the click that opened this to finish, or its page handler
  // would close the menu again.
  await new Promise(r => setTimeout(r, 0));
  const menu = document.getElementById("row-menu");
  menu.innerHTML = cats.length
    ? cats.map(c => {
        const on = list.every(m => (m.categories || []).includes(c.name));
        return `<button type="button" role="menuitemcheckbox" data-cat="${esc(c.name)}" aria-checked="${on}"><span class="cat-dot" style="background:${CATEGORY_COLOURS[c.color] || "#8a8886"}"></span>${esc(c.name)}</button>`;
      }).join("")
    : `<p class="menu-note">No categories yet.</p>`;
  menu.innerHTML += `<div class="menu-rule"></div><button type="button" role="menuitem" data-cat-new="1">New category…</button>${cats.length ? `<button type="button" role="menuitem" data-cat-done="1">Done</button>` : ""}`;
  menu.dataset.menu = "category";
  menu.dataset.id = "";
  menu.setAttribute("aria-label", "Categorize");
  placeMenu(menu, x, y);
}

// The Categorize menu stays open so several can be ticked (#176). The ticks
// change the messages at once; the server hears once, when the menu closes.
let categoryPending = null;

function pickCategory(name, btn) {
  const list = categoryTargets;
  if (!list.length) return;
  if (!categoryPending) categoryPending = { list, before: list.map(m => (m.categories || []).slice()) };
  const adding = !list.every(m => (m.categories || []).includes(name));
  list.forEach(m => {
    const cats = (m.categories || []).filter(c => c !== name);
    if (adding) cats.push(name);
    m.categories = cats;
  });
  if (btn) btn.setAttribute("aria-checked", String(adding));
}

async function flushCategoryPicks() {
  const pending = categoryPending;
  categoryPending = null;
  if (!pending) return;
  const { list, before } = pending;
  const same = (a, b) => a.length === b.length && a.every(c => b.includes(c));
  const changed = list.filter((m, i) => !same(m.categories || [], before[i]));
  if (!changed.length) return;
  render();
  const added = new Set();
  const removed = new Set();
  list.forEach((m, i) => {
    (m.categories || []).forEach(c => { if (!before[i].includes(c)) added.add(c); });
    before[i].forEach(c => { if (!(m.categories || []).includes(c)) removed.add(c); });
  });
  const groups = new Map();
  changed.forEach(m => { if (!serverMessage(m)) return; const k = JSON.stringify(m.categories || []); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m.id); });
  try {
    for (const [k, ids] of groups) {
      await tauriInvoke("set_categories", { email: accounts[list[0].account].email, messageIds: ids, categories: JSON.parse(k) });
    }
  } catch (err) {
    list.forEach((m, i) => { m.categories = before[i]; });
    render();
    return toast(String(err && err.message || err));
  }
  const names = [...added, ...removed];
  toast(names.length !== 1 ? "Categories changed" : (added.size ? "Added " : "Removed ") + names[0]);
}

// A new Outlook category, put straight on the messages the menu was for.
async function newCategory(list) {
  const targets = (list || []).filter(m => m && !m.pendingSend);
  const wanted = String(targets[0] ? targets[0].account : account);
  // The account is picked from the list itself, never looked up by that
  // string: an id such as "__proto__" would otherwise reach Object.prototype
  // through accounts[…] (CodeQL alert 30; a hasOwnProperty check alone did
  // not satisfy it).
  const found = Object.entries(accounts).find(([id]) => id === wanted);
  if (!found) return;
  const [accountId, acct] = found;
  if (!acct || isGoogleAccount(accountId)) return;
  const taken = new Set((acct.categories || []).map(c => c.color));
  const color = Object.keys(CATEGORY_COLOURS).slice(0, 11).find(key => !taken.has(key)) || "preset0";
  const picked = await categoryDialog(color);
  if (!picked) return;
  if ((acct.categories || []).some(c => c.name.toLowerCase() === picked.name.toLowerCase())) {
    if (targets.length) addCategories(targets, (acct.categories.find(c => c.name.toLowerCase() === picked.name.toLowerCase())).name);
    return;
  }
  let made;
  try {
    made = await tauriInvoke("create_category", { email: acct.email, name: picked.name, color: picked.color });
  } catch (err) {
    return toast(String(err && err.message || err));
  }
  acct.categories = (acct.categories || []).concat({ name: made.name, color: made.color });
  if (targets.length) await addCategories(targets, made.name);
  else toast("Added the category " + made.name);
}

function categoryDialog(color) {
  return new Promise(resolve => {
    const layer = document.createElement("div");
    layer.id = "choose-layer";
    const swatches = Object.entries(CATEGORY_COLOURS).slice(0, 11).map(([key, hex]) =>
      `<label class="cat-swatch" title="${esc(key)}"><input type="radio" name="cat-colour" value="${esc(key)}"${key === color ? " checked" : ""} aria-label="Colour ${esc(key.replace("preset", ""))}"><span style="background:${hex}"></span></label>`).join("");
    layer.innerHTML = `
      <div class="backdrop dim" data-choose-dismiss></div>
      <form class="dialog choose-dialog name-dialog" id="category-dialog" role="dialog" aria-modal="true" aria-label="New category">
        <h2>New category</h2>
        <input id="name-dialog-input" autocomplete="off" spellcheck="false" aria-label="Name" placeholder="Name">
        <div class="cat-swatches" role="radiogroup" aria-label="Colour">${swatches}</div>
        <p class="dialog-note">Outlook shows it too.</p>
        <div class="dialog-actions"><button class="ghost" type="button" data-choose-dismiss>Cancel</button><button class="primary" type="submit">Add</button></div>
      </form>`;
    document.body.appendChild(layer);
    const input = layer.querySelector("#name-dialog-input");
    const done = (value) => {
      document.removeEventListener("keydown", onKey, true);
      layer.remove();
      resolve(value);
    };
    function onKey(ev) {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      done(null);
    }
    document.addEventListener("keydown", onKey, true);
    layer.querySelectorAll("[data-choose-dismiss]").forEach(el => { el.onclick = () => done(null); });
    layer.querySelector("form").addEventListener("submit", ev => {
      ev.preventDefault();
      const name = input.value.trim();
      if (!name) return input.focus();
      const chosen = layer.querySelector("[name=cat-colour]:checked");
      done({ name, color: chosen ? chosen.value : color });
    });
    input.focus();
  });
}

async function addCategories(list, name) {
  const targets = (list || []).filter(m => m && !m.pendingSend && !(m.categories || []).includes(name));
  if (!targets.length || targets.some(m => m.account !== targets[0].account)) return;
  const before = targets.map(m => (m.categories || []).slice());
  targets.forEach(m => { m.categories = (m.categories || []).concat(name); });
  render();
  const groups = new Map();
  targets.forEach(m => {
    if (!serverMessage(m)) return;
    const k = JSON.stringify(m.categories);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m.id);
  });
  try {
    for (const [k, ids] of groups) {
      await tauriInvoke("set_categories", { email: accounts[targets[0].account].email, messageIds: ids, categories: JSON.parse(k) });
    }
  } catch (err) {
    targets.forEach((m, i) => { m.categories = before[i]; });
    render();
    return toast(String(err && err.message || err));
  }
  toast("Added " + name);
}

// ---- Keyboard shortcuts, after Outlook on the web ----
const SHORTCUTS = [
  ["Ctrl+N", "New message, or new event in Calendar"],
  ["Ctrl+R", "Reply"], ["Ctrl+Shift+R", "Reply all"], ["Ctrl+Shift+F", "Forward"],
  ["Ctrl+P", "Print the message"],
  ["Ctrl+Enter", "Send, while writing"], ["Ctrl+Shift+> / Ctrl+Shift+<", "Larger or smaller text, while writing"], ["Ctrl+Shift+V", "Paste as text only, while writing"],
  ["Delete", "Delete"], ["E", "Archive"], ["V", "Move to a folder"], ["Ctrl+Y", "Go to a folder"], ["Ctrl+K", "Search or run a command"],
  ["Ctrl+Q", "Mark as read"], ["Ctrl+U", "Mark as unread"], ["Insert", "Flag or unflag"],
  ["↓ or J", "Next conversation"], ["↑ or K", "Previous conversation"],
  ["Ctrl+A", "Select every conversation in the list"], ["Ctrl+Z", "Undo the last move"],
  ["Ctrl+= / Ctrl+-", "Make everything larger or smaller"], ["Ctrl+0", "Back to normal size"],
  ["Escape", "Clear the selection"], ["F5", "Check for new mail"], ["/", "Search"], ["?", "This list"],
  ["Arrows, Page Up/Down", "Move around the calendar grid; Enter opens or creates"],
  ["Ctrl+C / Ctrl+X, Ctrl+V", "Copy or cut a calendar event, paste it at the grid's place"]
];

function typingIn(el) {
  return !!(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

// While you write, mail shortcuts are off (2026-11-22: typing "e" after
// clicking a ribbon button archived the conversation being replied to).
// They stay off for any key that lands in a compose form (its buttons,
// chips and ribbon, not only the text fields), and for keys that land
// nowhere in particular while a compose is open in the reading pane.
function composingAt(el) {
  if (el && el.closest && el.closest("#compose-form")) return true;
  const loose = !el || el === document.body || el === document.documentElement;
  return loose && !!document.querySelector("#reading #compose-form");
}

function currentConversation() {
  return selected ? conversationFor(selected) : null;
}

function stepConversation(dir) {
  // Threads in a folded group have no line, so the keys step over them (#199).
  const drawn = new Set(threadLines().map(el => el.dataset.thread));
  const order = listedThreads().filter(id => drawn.has(id));
  if (!order.length) return;
  const current = messages.find(m => m.id === selected);
  let at = current ? order.indexOf(current.thread) : -1;
  at = at < 0 ? (dir > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, at + dir));
  const row = threadLines().find(el => el.dataset.thread === order[at]);
  if (!row) return;
  picked.clear();
  selectListedMessage(row.dataset.id);
  const again = threadLines().find(el => el.dataset.thread === order[at]);
  if (again) again.scrollIntoView({ block: "nearest" });
}

function showShortcuts() {
  popRoot.innerHTML = `<div class="backdrop" id="backdrop"></div>
    <div class="dialog shortcuts-dialog" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <h2>Keyboard shortcuts</h2>
      <dl>${SHORTCUTS.map(([k, d]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(d)}</dd>`).join("")}</dl>
      <p class="field-hint">Enter never sends a message. In To, Cc and Bcc it picks a suggestion.</p>
      <div class="dialog-actions"><button class="primary" type="button" id="shortcuts-close">Close</button></div>
    </div>`;
  popRoot.querySelector("#backdrop").onclick = closePop;
  popRoot.querySelector("#shortcuts-close").onclick = closePop;
}

// Right-click on a word you are typing selects it first. WebKitGTK leaves
// only a caret there (it selects on right-click on macOS alone), and greys
// out Learn Spelling and Ignore Spelling unless a word is selected. The menu
// is built after this event, so it sees the selection.
const WORD_CHAR = /[\p{L}\p{M}'\u2019-]/u;
function wordBounds(text, at) {
  let start = at, end = at;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
  while (end < text.length && WORD_CHAR.test(text[end])) end++;
  while (start < end && /['\u2019-]/.test(text[start])) start++;
  while (end > start && /['\u2019-]/.test(text[end - 1])) end--;
  return end > start ? [start, end] : null;
}
function selectWordForMenu(ev) {
  const target = ev.target;
  if (!target || ev.button !== 2) return;
  if (target.matches && target.matches("input[type=text], input:not([type]), input[type=search], textarea")) {
    if (target.spellcheck === false || target.selectionStart !== target.selectionEnd) return;
    const range = document.caretRangeFromPoint && document.caretRangeFromPoint(ev.clientX, ev.clientY);
    const at = range ? range.startOffset : target.selectionStart;
    const found = wordBounds(target.value, Math.min(at, target.value.length));
    if (found) target.setSelectionRange(found[0], found[1]);
    return;
  }
  const host = target.closest && target.closest("[contenteditable=true], [contenteditable='']");
  if (!host || host.spellcheck === false) return;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.rangeCount && sel.getRangeAt(0).intersectsNode(target)) return;
  const range = document.caretRangeFromPoint && document.caretRangeFromPoint(ev.clientX, ev.clientY);
  if (!range || range.startContainer.nodeType !== Node.TEXT_NODE || !host.contains(range.startContainer)) return;
  const found = wordBounds(range.startContainer.data, range.startOffset);
  if (!found) return;
  const word = document.createRange();
  word.setStart(range.startContainer, found[0]);
  word.setEnd(range.startContainer, found[1]);
  sel.removeAllRanges();
  sel.addRange(word);
}
document.addEventListener("contextmenu", selectWordForMenu, true);

// ---- Pictures and links in a message: Mailroom's own menu. The web view's
//      offered new windows and a Save that went nowhere (2026-11-11).
let mediaTarget = null;
document.addEventListener("contextmenu", (ev) => {
  const target = ev.target;
  if (!target || !target.closest || ev.defaultPrevented) return;
  if (!target.closest("#reading, #history-pop, .viewer-body")) return;
  if (target.closest("[contenteditable=true], [contenteditable=''], input, textarea, #compose-form")) return;
  const img = target.closest("img");
  const link = target.closest("a[href]");
  const src = img ? (img.currentSrc || img.getAttribute("src") || "") : "";
  const href = link ? link.getAttribute("href") || "" : "";
  if (!src && !href) return;
  ev.preventDefault();
  mediaTarget = { img: src ? img : null, src, href, alt: img ? (img.getAttribute("alt") || "") : "" };
  showMediaMenu(ev.clientX, ev.clientY);
});

function showMediaMenu(x, y) {
  const menu = document.getElementById("row-menu");
  const t = mediaTarget || {};
  const items = [];
  if (t.src) {
    items.push(`<button type="button" role="menuitem" data-act="save-picture">Save picture…</button>`);
    items.push(`<button type="button" role="menuitem" data-act="copy-picture">Copy picture</button>`);
  }
  if (t.href) {
    if (items.length) items.push(`<div class="menu-rule"></div>`);
    items.push(`<button type="button" role="menuitem" data-act="open-link">Open link</button>`);
    items.push(`<button type="button" role="menuitem" data-act="copy-link">Copy link address</button>`);
  }
  menu.innerHTML = items.join("");
  menu.dataset.id = "";
  menu.dataset.kind = "";
  menu.dataset.child = "";
  menu.dataset.menu = "media";
  menu.setAttribute("aria-label", t.src ? "Picture" : "Link");
  placeMenu(menu, x, y);
}

function dataUrlParts(url) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/is.exec(String(url || ""));
  if (!m) return null;
  if (m[2]) return { type: m[1] || "", base64: m[3].replace(/\s+/g, "") };
  let raw = "";
  try { raw = decodeURIComponent(m[3]); } catch (e) { return null; }
  let bin = "";
  for (let i = 0; i < raw.length; i++) bin += String.fromCharCode(raw.charCodeAt(i) & 255);
  return { type: m[1] || "", base64: btoa(bin) };
}

// The picture's bytes as base64: inline ones are data: URLs already; a
// remote one comes through the app's bounded fetch; anything else is
// drawn to a canvas (fetch of a blob: is outside the page's CSP).
async function pictureData(img, src) {
  if (/^data:/i.test(src)) return dataUrlParts(src);
  if (/^https?:/i.test(src)) {
    const url = fetchedPictures.has(src) ? await fetchedPictures.get(src) : await Promise.resolve(tauriInvoke("remote_image", { url: src })).catch(() => "");
    return url ? dataUrlParts(url) : null;
  }
  if (img && img.complete && img.naturalWidth) {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d").drawImage(img, 0, 0);
    try { return dataUrlParts(canvas.toDataURL("image/png")); } catch (e) { return null; }
  }
  return null;
}

function pictureName(t) {
  const fromAlt = String(t.alt || "").trim();
  if (fromAlt && fromAlt.length <= 80) return fromAlt;
  if (/^https?:/i.test(t.src)) {
    try {
      const last = decodeURIComponent(new URL(t.src).pathname.split("/").pop() || "");
      if (last) return last;
    } catch (e) {}
  }
  const msg = messages.find(m => m.id === selected);
  return msg && msg.subject ? msg.subject.slice(0, 60) : "picture";
}

async function runMediaAction(act) {
  const t = mediaTarget || {};
  mediaTarget = null;
  if (act === "open-link") {
    const pending = tauriInvoke("open_link", { url: t.href });
    if (pending && pending.catch) pending.catch(err => toast(String(err && err.message || err || "That link could not be opened.")));
    return;
  }
  if (act === "copy-link") {
    try { await navigator.clipboard.writeText(t.href); toast("Link copied."); } catch (e) { toast("The link could not be copied."); }
    return;
  }
  if (!inDesktop()) { toast("Pictures are saved from the desktop app."); return; }
  const data = await pictureData(t.img, t.src);
  if (!data) { toast("That picture could not be read. Show blocked content first if it is from the web."); return; }
  if (act === "copy-picture") {
    try { await tauriInvoke("copy_picture", { data: data.base64 }); toast("Picture copied."); }
    catch (err) { toast(String(err && err.message || err || "The picture could not be copied.")); }
    return;
  }
  let directory = "";
  try { directory = await tauriInvoke("pick_download_folder"); }
  catch (err) { toast(String(err && err.message || err || "The folder picker could not be opened.")); return; }
  if (!directory) return;
  try {
    const path = await tauriInvoke("save_picture", { directory, name: pictureName(t), data: data.base64 });
    toast("Saved " + String(path).split("/").pop() + ".");
  } catch (err) {
    toast(String(err && err.message || err || "That picture could not be saved."));
  }
}

document.addEventListener("keydown", (ev) => {
  // The PDF viewer owns the keyboard while it is open. Escape and Ctrl+A
  // are handled as it opens; everything else, including copy, stays with
  // the page text.
  if (document.getElementById("viewer")) return;
  const ctrl = ev.ctrlKey || ev.metaKey;
  const key = ev.key;
  if (key === "F5" && !sideWindow) {
    // F5 checks for mail rather than reloading the window.
    ev.preventDefault();
    if (view === "mail") checkMailNow();
    else if (view === "calendar") syncCalendars(null, true).then(() => { if (view === "calendar") render(); });
    return;
  }
  // Ctrl+Enter sends from any compose form; plain Enter never does.
  if (ctrl && key === "Enter") {
    const form = ev.target.closest && ev.target.closest("#compose-form");
    if (form) {
      ev.preventDefault();
      // No recipients yet: Send is off, so go to To instead (#198).
      if (!composeHasRecipient(form)) {
        const to = form.querySelector("#compose-to");
        if (to) to.focus();
        return;
      }
      form.requestSubmit();
    }
    return;
  }
  if (readWindow && !typingIn(ev.target) && !ev.altKey) {
    if (key === "Escape") {
      ev.preventDefault();
      if (popRoot.firstElementChild) closePop();
      else closeComposeWindow();
      return;
    }
    if (ctrl && key.toLowerCase() === "p") {
      const msg = messages.find(m => m.id === selected);
      if (msg) { ev.preventDefault(); printMessage(msg); }
      return;
    }
  }
  if (sideWindow) return;
  // Ctrl+K works from the search box too, but never while writing a message.
  if (ctrl && key.toLowerCase() === "k" && !ev.altKey && !composingAt(ev.target) && !(ev.target.closest && ev.target.closest("#compose-form, .dialog, #choose-layer")) && !popRoot.firstElementChild) {
    ev.preventDefault();
    return showCommandBar();
  }
  if (typingIn(ev.target) || ev.altKey) return;
  if (composingAt(ev.target)) return;
  if (document.getElementById("choose-layer") || document.getElementById("discard-confirm")) return;
  if (popRoot.firstElementChild) {
    // Only the shortcuts list closes here; a compose dialog keeps its text.
    if (key === "Escape" && popRoot.querySelector(".shortcuts-dialog")) closePop();
    return;
  }
  if (key === "?") { ev.preventDefault(); return showShortcuts(); }
  if (key === "/") { ev.preventDefault(); const q = document.getElementById("q"); if (q) q.focus(); return; }
  if (ctrl && (key === "n" || key === "N")) {
    const btn = document.getElementById("compose");
    if (btn) { ev.preventDefault(); btn.click(); }
    return;
  }
  if (ctrl && (key === "y" || key === "Y")) { ev.preventDefault(); showGoToFolder(); return; }
  if (view === "calendar" && ctrl && !ev.shiftKey) {
    const lower = key.length === 1 ? key.toLowerCase() : key;
    const chip = ev.target.closest && ev.target.closest("#cal [data-event]");
    if ((lower === "c" || lower === "x") && chip) {
      ev.preventDefault();
      copyCalendarEvent(chip.dataset.event, chip.dataset.kind, lower === "x");
      return;
    }
    if (lower === "v" && calendarClipboard) {
      ev.preventDefault();
      pasteCalendarEvent(false);
      return;
    }
  }
  if (view !== "mail") return;
  const conv = currentConversation();
  const several = picked.size > 1;
  const lower = key.length === 1 ? key.toLowerCase() : key;
  if (ctrl && lower === "z") { ev.preventDefault(); undoLastMove(); return; }
  if (ctrl && lower === "a") { ev.preventDefault(); pickAll(); return; }
  if (key === "Escape" && picked.size) { picked.clear(); render(); return; }
  if (key === "Escape" && onePaneReading()) { ev.preventDefault(); backToList(); return; }
  if (key === "ArrowDown" || (!ctrl && lower === "j")) { ev.preventDefault(); stepConversation(1); return; }
  if (key === "ArrowUp" || (!ctrl && lower === "k")) { ev.preventDefault(); stepConversation(-1); return; }
  if (several) {
    const bulk = { Delete: "delete", e: "archive", v: "move" }[key === "Delete" ? "Delete" : lower];
    if (bulk && !ctrl) { ev.preventDefault(); bulkAction(bulk); }
    else if (ctrl && lower === "q") { ev.preventDefault(); bulkAction("read"); }
    else if (ctrl && lower === "u") { ev.preventDefault(); bulkAction("unread"); }
    return;
  }
  if (!conv) return;
  const latest = conv.latest;
  if (ctrl && lower === "r") { ev.preventDefault(); startReply(latest, ev.shiftKey); return; }
  if (ctrl && ev.shiftKey && lower === "f") { ev.preventDefault(); startForward(latest); return; }
  if (ctrl && lower === "p") { ev.preventDefault(); printMessage(conv.messages.find(m => m.id === selected) || latest); return; }
  if (ctrl && lower === "q") { ev.preventDefault(); setUnread(conv.messages, false, true); return; }
  if (ctrl && lower === "u") { ev.preventDefault(); setUnread([latest], true, true); return; }
  if (ctrl) return;
  if (key === "Delete") {
    ev.preventDefault();
    if (messageBox(latest) === "trash") return;
    moveConversation(conv, "trash");
    toastMove("Moved to Trash");
  } else if (lower === "e") {
    const where = messageBox(latest);
    if (where === "archive" || where === "trash" || latest.draft) return;
    ev.preventDefault();
    moveConversation(conv, "archive");
    toastMove("Archived");
  } else if (lower === "v") {
    ev.preventDefault();
    showMoveDialog(conv.messages.filter(m => messageBox(m) === messageBox(latest)));
  } else if (key === "Insert") {
    ev.preventDefault();
    toggleFlag(latest.id);
  }
});

let draggedMail = null;

// WebKitGTK draws the native drag image at device pixels, so on a scaled
// display the row grows by the scale. Hide it and move a copy of the row,
// at its real size, with the pointer instead.
let mailGhost = null;
const blankDragImage = document.createElement("span");
blankDragImage.className = "drag-blank";

function startMailGhost(row, ev) {
  endMailGhost();
  const rect = row.getBoundingClientRect();
  const ghost = row.cloneNode(true);
  ghost.removeAttribute("id");
  ghost.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
  ghost.classList.add("mail-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.width = rect.width + "px";
  mailGhost = { el: ghost, dx: ev.clientX - rect.left, dy: ev.clientY - rect.top };
  moveMailGhost(ev.clientX, ev.clientY);
  document.body.append(ghost, blankDragImage);
  ev.dataTransfer.setDragImage(blankDragImage, 0, 0);
}

function moveMailGhost(x, y) {
  if (!mailGhost) return;
  mailGhost.el.style.transform = `translate(${x - mailGhost.dx}px, ${y - mailGhost.dy}px)`;
}

function endMailGhost() {
  if (mailGhost) mailGhost.el.remove();
  mailGhost = null;
  blankDragImage.remove();
}

document.addEventListener("dragover", (ev) => {
  if (mailGhost && (ev.clientX || ev.clientY)) moveMailGhost(ev.clientX, ev.clientY);
}, true);

// The folder a dragged message would land in, in its own account.
function dropFolder(el) {
  if (!draggedMail || !el) return "";
  const msg = messages.find(m => m.id === draggedMail.id);
  if (!msg) return "";
  const acct = el.dataset.acct;
  const key = el.dataset.box;
  if (acct !== "all" && acct !== msg.account) return "";
  if ((isCategoryBox(key) || isTaskBox(key)) || isSearchBox(key)) return "";
  if (!knownFolder(msg.account, key) || key === "drafts" || key === "outbox" || key === messageBox(msg)) return "";
  return key;
}

function dropCategory(el) {
  if (!draggedMail || !el || !el.dataset.catName) return "";
  const msg = messages.find(m => m.id === draggedMail.id);
  if (!msg || msg.pendingSend) return "";
  if (el.dataset.acct !== "all" && el.dataset.acct !== msg.account) return "";
  if ((msg.categories || []).includes(el.dataset.catName)) return "";
  return el.dataset.catName;
}

folderPane.addEventListener("dragover", (ev) => {
  const cat = ev.target.closest("[data-cat-name]");
  const el = ev.target.closest("[data-box][data-acct]");
  folderPane.querySelectorAll(".drop-into").forEach(item => { if (item !== el && item !== cat) item.classList.remove("drop-into"); });
  if (cat && dropCategory(cat)) {
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "copy";
    cat.classList.add("drop-into");
    return;
  }
  if (!dropFolder(el)) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = "move";
  el.classList.add("drop-into");
});
folderPane.addEventListener("dragleave", (ev) => {
  const el = ev.target.closest("[data-box][data-acct], [data-cat-name]");
  if (el && !el.contains(ev.relatedTarget)) el.classList.remove("drop-into");
});
folderPane.addEventListener("drop", (ev) => {
  const cat = ev.target.closest("[data-cat-name]");
  const catName = dropCategory(cat);
  const el = ev.target.closest("[data-box][data-acct]");
  const key = dropFolder(el);
  folderPane.querySelectorAll(".drop-into").forEach(item => item.classList.remove("drop-into"));
  if (!draggedMail) return;
  if (catName) {
    ev.preventDefault();
    const targets = rowTargets(draggedMail.id, draggedMail.child);
    draggedMail = null;
    endMailGhost();
    addCategories(targets, catName);
    return;
  }
  if (!key) return;
  ev.preventDefault();
  const targets = rowTargets(draggedMail.id, draggedMail.child);
  draggedMail = null;
  endMailGhost();
  moveToFolder(targets, key);
});

function selectListedMessage(id) {
  const msg = messages.find(m => m.id === id);
  if (!msg) return;
  const conv = conversations().find(c => c.id === msg.thread);
  if (!conv) return;
  const current = messages.find(m => m.id === selected);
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
  shownInPane(openedWith(msg));
}

// What opening a message reads: the newest of a conversation stands for the
// rest of it in that folder, any other just for itself.
function openedWith(msg) {
  const conv = conversations().find(c => c.id === msg.thread);
  return conv && conv.latest.id === msg.id
    ? conv.messages.filter(m => m.account === msg.account && messageBox(m) === messageBox(msg))
    : [msg];
}

const replyIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5.4L3.6 9.6 8 13.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.4 9.6h7.2a4.4 4.4 0 014.4 4.4V16.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const replyAllIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.4 5L3.4 8.8 7.4 12.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.6 5L7.6 8.8 11.6 12.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.2 8.8h4.4a3.8 3.8 0 013.8 3.8V16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const forwardIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5.4L16.4 9.6 12 13.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.6 9.6H8.4A4.4 4.4 0 004 14V16.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const replyInviteIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 8.4L3.6 11.6 7 14.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.4 11.6h5a3.2 3.2 0 013.2 3.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><rect x="11.2" y="2.6" width="6.4" height="5.6" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M11.2 4.6h6.4M13 1.8v1.6M16 1.8v1.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
const mailIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 6.2h13.6v9.2H3.2V6.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M3.6 6.6L10 11.4l6.4-4.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;

function messageInstant(m) {
  if (m.received) {
    const parsed = new Date(m.received);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (m.date && /^\d{4}-\d{2}-\d{2}$/.test(m.date)) {
    const [year, month, day] = m.date.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    const clock = /^(\d{1,2}):(\d{2})$/.exec(String(m.time || ""));
    if (clock) date.setHours(Number(clock[1]), Number(clock[2]), 0, 0);
    return date;
  }
  return null;
}

function messageHasClock(m) {
  if (m.received && !Number.isNaN(new Date(m.received).getTime())) return true;
  return /^(\d{1,2}):(\d{2})$/.test(String(m.time || ""));
}

function messageStamp(m) {
  const status = String(m.time || "");
  if (/^(Draft|Sending|Outbox|Now)$/.test(status)) return status;
  const date = messageInstant(m);
  if (!date) return status;
  // Said the way people say it: Today, Yesterday, then "Thu 15 Oct" in the
  // order this computer's region writes dates, with the year once it is
  // not this one. The whole date is on the tooltip (messageStampFull).
  const today = startOfDay(todayDate());
  const days = Math.round((today - startOfDay(date)) / 86400000);
  const day = days === 0 ? "Today" : days === 1 ? "Yesterday"
    : date.toLocaleDateString([], Object.assign({ weekday: "short", day: "numeric", month: "short" }, date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }));
  if (!messageHasClock(m)) return day;
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  return day + (days > 1 || days < 0 ? ", " : " ") + time;
}

function messageStampFull(m) {
  const date = messageInstant(m);
  if (!date) return "";
  const day = date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return messageHasClock(m) ? day + ", " + date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : day;
}

// Your day around an invite, an hour to a square: grey where you are busy,
// the calendar's colour where the meeting would sit. It answers "am I free?"
// without a trip to the calendar.
function inviteDayStrip(m) {
  const inv = m && m.liveInvite;
  if (!inv || inv.allDay || inv.cancelled || inv.organizer) return "";
  const from = new Date(inv.start);
  let to = new Date(inv.end);
  if (isNaN(from)) return "";
  if (isNaN(to) || to <= from) to = new Date(from.getTime() + 1800000);
  const mark = calendarSynced.get(m.account);
  if (!mark || from < new Date(mark.start) || to > new Date(mark.end)) return "";
  const day = dayFromDate(from);
  if (dayFromDate(new Date(to.getTime() - 1)) !== day) return "";
  const begin = from.getHours() * 60 + from.getMinutes();
  const finish = begin + Math.round((to - from) / 60000);
  const first = Math.max(0, Math.min(16, Math.floor(begin / 60) - 2));
  const same = ev => (inv.eventId && (ev.eventId === inv.eventId || ev.seriesMasterId === inv.eventId))
    || (String(ev.title || "") === String(inv.subject || m.subject || "") && ev.tentative);
  const busy = events.filter(ev => ev.day === day && ev.start != null && ev.account === m.account && !ev.hidden && ev.response !== "declined" && showAsOf(ev) !== "free" && !same(ev));
  const cells = [];
  for (let hour = first; hour < first + 8; hour++) {
    const a = hour * 60, b = a + 60;
    const kind = begin < b && finish > a ? "this" : busy.some(ev => ev.start < b && ev.end > a) ? "busy" : "";
    cells.push(`<span class="strip-cell ${kind}"><i></i><small>${hour}</small></span>`);
  }
  return `<div class="invite-strip" aria-hidden="true">${cells.join("")}</div>`;
}

function senderMail(m) {
  const email = String(m.email || "").trim();
  if (!email) return "";
  if (email.toLowerCase() === String(m.from || "").trim().toLowerCase()) return "";
  return email;
}

// A work Microsoft mailbox marks mail from outside its own domains.
function senderExternal(m) {
  if (!m || !accounts[m.account]) return false;
  if (messageBox(m) === "sent" || messageBox(m) === "drafts" || messageBox(m) === "outbox") return false;
  const acct = accounts[m.account];
  if (acct.provider === "google" || accountProfile(m.account) !== "work") return false;
  const email = String(m.email || "").trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  const domain = email.slice(at + 1);
  const mine = new Set();
  const add = value => {
    const addr = String(value || "").trim().toLowerCase();
    const cut = addr.lastIndexOf("@");
    if (cut > 0) mine.add(addr.slice(cut + 1));
  };
  add(acct.email);
  (acct.emails || []).forEach(item => add(item.address));
  (acct.aliases || []).forEach(add);
  return !mine.has(domain);
}

function externalPill(m) {
  return senderExternal(m) ? `<span class="pill external">External</span>` : "";
}

// A message from another folder than the one shown says where it is filed.
function fromFolderTag(m) {
  const where = messageBox(m);
  if (where === box || isCategoryBox(box) || isTaskBox(box) || isSearchBox(box)) return "";
  return `<span class="from-folder">${esc(boxLabel(where, m.account))}</span>`;
}

function messageBlock(m, open, many, isLatest) {
  const chevron = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.2 2.2L8 6 4.2 9.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const stamp = messageStamp(m);
  const whenClass = stamp === "Draft" ? "when draft-when" : "when";
  if (!open) {
    return `<button class="thread-card folded" type="button" data-fold="${m.id}" aria-expanded="false">
      <span class="thread-chevron" aria-hidden="true">${chevron}</span>
      <span class="avatar" style="background:${esc(m.color)}">${esc(m.initials)}</span>
      <span class="fold-copy"><span class="who">${esc(m.from)}</span><span class="preview">${esc(m.preview)}</span></span>
      <span class="fold-side">${fromFolderTag(m)}${foldClip(m)}<span class="${whenClass}" title="${esc(messageStampFull(m))}">${esc(stamp)}</span></span>
    </button>`;
  }
  const outgoing = !!m.meeting && (messageBox(m) === "sent" || ownAddresses().has((m.email || "").toLowerCase()));
  const answered = m.liveInvite ? m.liveInvite.response : rsvp;
  const closed = m.liveInvite && (m.liveInvite.cancelled || m.liveInvite.organizer);
  const invite = m.meeting ? `
    <div class="invite">
      <div class="when-block">${esc(m.meeting.title)}</div>
      <div>${esc(m.meeting.when)}</div>
      ${m.meeting.where ? `<div>${esc(m.meeting.where)}</div>` : ""}
      ${outgoing || closed ? "" : inviteDayStrip(m) + inviteClashHtml(m)}
      ${outgoing ? `<div class="invite-note">Invite sent</div>` : closed ? `<div class="invite-note">${m.liveInvite.cancelled ? "This meeting was cancelled." : organizerReplyNote(m)}</div>${proposalHtml(m)}` : `
      <div class="rsvp${answered ? "" : " unanswered"}" role="group" aria-label="Respond" data-rsvp-msg="${esc(m.id)}">
        ${["accepted", "tentative", "declined"].map(key => `
          <button type="button" data-rsvp="${key}" aria-pressed="${answered === key}">${label(key)}</button>
        `).join("")}
      </div>
      ${canProposeFor(m) ? `<button type="button" class="linkish invite-propose" data-propose="${esc(m.id)}">Propose new time…</button>` : ""}`}
    </div>` : "";
  const collapse = many
    ? `<button class="thread-chevron" type="button" data-collapse="${m.id}" aria-expanded="true" title="Collapse" aria-label="Collapse">${chevron}</button>`
    : "";
  const flagged = m.flagged ? `<span class="flag" title="Flagged" aria-label="Flagged"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.8 1.2v9.2M2.8 1.6h6.4L7.2 4.2 9.2 6.8H2.8" fill="currentColor"/></svg></span>` : "";
  return `<article class="thread-card${m.id === selected ? " on" : ""}" data-pick="${m.id}">
    <header class="thread-head${many ? " has-chevron" : ""}">
      ${collapse}
      <span class="avatar" style="background:${esc(m.color)}">${esc(m.initials)}</span>
      <div class="thread-id">
        <div class="who-line"><button class="party-name" type="button" data-party="${esc(m.id)}" data-party-role="from"><span class="who-name">${esc(m.from)}</span>${senderMail(m) ? `<span class="sender-mail">${esc(senderMail(m))}</span>` : ""}</button><span class="pill ${accounts[m.account].cls}">${esc(accounts[m.account].name)}</span>${externalPill(m)}${flagged}${fromFolderTag(m)}${categoryPills(m)}</div>
        <button class="party-line" type="button" data-party="${esc(m.id)}" data-party-role="to">${esc(audience(m))}</button>
      </div>
      <div class="thread-side">
        <span class="${whenClass}" title="${esc(messageStampFull(m))}">${esc(stamp)}</span>
        <button class="icon-btn light-toggle" type="button" data-light-view="${esc(m.id)}" aria-pressed="${lightView.has(m.id)}" title="${lightView.has(m.id) ? "Show in dark mode" : "Show with a light background"}" aria-label="${lightView.has(m.id) ? "Show in dark mode" : "Show with a light background"}"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 2.6v2M10 15.4v2M2.6 10h2M15.4 10h2M4.8 4.8l1.4 1.4M13.8 13.8l1.4 1.4M15.2 4.8l-1.4 1.4M6.2 13.8l-1.4 1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
        <div class="thread-actions"${many && !isLatest ? "" : " hidden"}>
          <button class="icon-btn" type="button" data-reply="${m.id}" title="Reply" aria-label="Reply">${replyIcon}</button>
          <button class="icon-btn" type="button" data-reply-all="${m.id}" title="Reply all" aria-label="Reply all">${replyAllIcon}</button>
          <button class="icon-btn" type="button" data-forward="${m.id}" title="Forward" aria-label="Forward">${forwardIcon}</button>
        </div>
      </div>
    </header>
    ${flagStrip(m)}
    ${unsubscribeBar(m)}
    ${m.importance === "high" ? `<p class="importance-note high">This message was sent with High importance.</p>` : m.importance === "low" ? `<p class="importance-note">This message was sent with Low importance.</p>` : ""}
    ${messageFileRow(m)}
    ${invite}
    ${remoteBar(m)}
    <div class="letter${m.bodyHtml ? " mail-fit" : ""}${lightView.has(m.id) ? " light-view" : ""}">${m.bodyHtml ? `<div class="letter-fit">${letterHtml(m)}</div>` : letterHtml(m)}</div>
  </article>`;
}

// ---- Print (2026-11-09, Outlook web watch) ----
// One message, as Outlook prints it: subject, sender, recipients and date,
// then the body on white. #print-sheet is hidden on screen and print styles
// show only it. The body is taken from the reading pane when it is open
// there, so pictures already fetched for cid: references come along.
function printMessage(m) {
  if (!m) return;
  let sheet = document.getElementById("print-sheet");
  if (!sheet) {
    sheet = document.createElement("div");
    sheet.id = "print-sheet";
    document.body.appendChild(sheet);
  }
  const card = reading.querySelector(`.thread-card[data-pick="${CSS.escape(m.id)}"]`);
  const shown = card && (card.querySelector(".letter-fit") || card.querySelector(".letter"));
  const when = messageInstant(m);
  const rows = [["From", senderMail(m) && senderMail(m) !== m.from ? `${m.from} <${senderMail(m)}>` : m.from],
    ["Sent", when ? when.toLocaleString([], { dateStyle: "full", timeStyle: "short" }) : messageStamp(m)]];
  audience(m).split("; ").forEach(part => {
    const at = part.indexOf(": ");
    if (at > 0) rows.push([part.slice(0, at), part.slice(at + 2)]);
  });
  sheet.innerHTML = `<h1>${esc(m.subject || "(no subject)")}</h1>
    <table class="print-head">${rows.filter(r => r[1]).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>
    <div class="letter mail-fit light-view"><div class="letter-fit">${shown ? "" : letterHtml(m)}</div></div>`;
  // Copy the reading pane's nodes, already sanitised, rather than turning
  // them back into HTML and parsing that again.
  if (shown) {
    const fit = sheet.querySelector(".letter-fit");
    shown.childNodes.forEach(node => fit.appendChild(node.cloneNode(true)));
  }
  const call = tauriInvoke("print_page");
  if (call) Promise.resolve(call).catch(err => toast(String(err && err.message || err)));
  else window.print();
}

function selfAddress(id) {
  return (accounts[id] && accounts[id].email) || "jon@timberworks.example";
}

function initialsFor(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map(part => part[0]).join("").toUpperCase() || "J";
}

function ownAddresses() {
  const set = new Set();
  Object.values(accounts).forEach(acct => {
    (acct.emails || []).forEach(item => {
      if (item.address) set.add(item.address.toLowerCase());
    });
    if (acct.email) set.add(acct.email.toLowerCase());
    // The other addresses the server delivers to this mailbox are yours too.
    aliasList(acct).forEach(address => set.add(address.toLowerCase()));
  });
  return set;
}

function recipientLabel(email) {
  knownPeople();
  const person = peopleKept.byEmail.get(String(email).toLowerCase());
  return person ? person.name : email;
}

// Display names for the people a message goes to, by address (#70), from
// what Mailroom knows of them, as the compose chips show. Sent with the
// message so they see "Ada Lovelace", not ada@example.org.
function recipientNames(...lists) {
  const out = {};
  lists.forEach(list => parseAddresses(list || "").forEach(address => {
    const name = String(recipientLabel(address) || "").trim();
    if (name && name.toLowerCase() !== address.toLowerCase()) out[address.toLowerCase()] = name;
  }));
  return out;
}

function addressText(value) {
  return Array.isArray(value) ? value.join(" ") : String(value || "");
}

// Everyone the mailbox knows is read from every message, and one paint of a
// conversation asks once per recipient. The answer is kept for the rest of
// the turn it was worked out in, and not past a change in what it reads.
let peopleKept = null;

function knownPeople() {
  const stamp = [messages.length, contacts.length, directoryPeople.size, activeProfile, Object.keys(accounts).length].join("\n");
  if (peopleKept && peopleKept.stamp === stamp) return peopleKept.list;
  const list = readKnownPeople();
  const kept = { stamp, list, byEmail: new Map(list.map(person => [person.email.toLowerCase(), person])) };
  peopleKept = kept;
  queueMicrotask(() => { if (peopleKept === kept) peopleKept = null; });
  return list;
}

function readKnownPeople() {
  const own = ownAddresses();
  const byEmail = new Map();
  function add(email, name, source) {
    const trimmed = String(email || "").trim();
    const key = trimmed.toLowerCase();
    if (!key || own.has(key) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) return;
    // A display name is only a name: brackets and quotes in one could pass
    // for an address when it is written back into a recipient field.
    const clean = String(name || "").replace(/[<>"]/g, "").replace(/\s+/g, " ").trim();
    const named = clean && clean.toLowerCase() !== key;
    const existing = byEmail.get(key);
    if (!existing) {
      byEmail.set(key, { email: trimmed, name: named ? clean : "", contact: source === "contact", mail: source === "mail" || source === "sent", directory: source === "directory", sent: source === "sent" });
      return;
    }
    if (source === "contact") existing.contact = true;
    if (source === "directory") existing.directory = true;
    if (source === "mail" || source === "sent") existing.mail = true;
    if (source === "sent") existing.sent = true;
    if (source === "contact" && named) existing.name = clean;
    else if (!existing.name && named) existing.name = clean;
  }
  contacts.forEach(person => { if (accountInProfile(person.account)) add(person.email, person.name, "contact"); });
  directoryPeople.forEach(person => add(person.email, person.name, "directory"));
  messages.forEach(msg => {
    if (!accountInProfile(msg.account)) return;
    const box = messageBox(msg);
    // Junk teaches nothing. People you wrote to rank above people who only
    // wrote to you (or were copied by a stranger).
    if (folderKind(box, msg.account) === "junk") return;
    const source = box === "sent" || box === "outbox" || box === "drafts" ? "sent" : "mail";
    add(msg.email, msg.from, "mail");
    const to = String(msg.to || "").split(/[;,]/).map(part => part.trim()).filter(Boolean);
    to.forEach(email => add(email, to.length === 1 ? msg.toName : "", source));
    String(addressText(msg.cc)).split(/[;,]/).forEach(part => add(part.trim(), "", source));
    String(addressText(msg.bcc)).split(/[;,]/).forEach(part => add(part.trim(), "", source));
    ["toPeople", "ccPeople", "bccPeople"].forEach(key => {
      (msg[key] || []).forEach(person => add(person.email, person.name, source));
    });
  });
  return [...byEmail.values()].map(person => ({
    email: person.email,
    name: person.name || person.email,
    contact: person.contact,
    directory: person.directory,
    sent: person.sent,
    mail: person.mail
  }));
}

// People Microsoft ranks for each account, and directory search results.
const directoryPeople = new Map();
const directorySearched = new Set();

function addDirectory(list) {
  (list || []).forEach(person => {
    const key = String(person.email || "").toLowerCase();
    if (key && !directoryPeople.has(key)) directoryPeople.set(key, { name: person.name || "", email: person.email });
  });
}

async function loadDirectory() {
  for (const id of profileAccountIds()) {
    const acct = accounts[id];
    if (!acct || !acct.signedIn || !acct.email) continue;
    try { addDirectory(await tauriInvoke("people", { email: acct.email, query: "" })); } catch (e) {}
  }
}

// Search the directory for what is being typed, once per query.
async function searchDirectory(query) {
  const q = String(query || "").trim().toLowerCase();
  if (!inDesktop() || q.length < 2 || directorySearched.has(q)) return false;
  directorySearched.add(q);
  let found = false;
  for (const id of profileAccountIds()) {
    const acct = accounts[id];
    if (!acct || !acct.signedIn || !acct.email) continue;
    try {
      const list = await tauriInvoke("people", { email: acct.email, query: q });
      if (list && list.length) { addDirectory(list); found = true; }
    } catch (e) {}
  }
  return found;
}

// Suggestions under a To, Cc or Bcc field (and the contact list dialog).
function bindRecipientSuggest(input, box, assign) {
  // Only the address after the last separator is being typed.
  const split = () => {
    const value = input.value;
    const cut = Math.max(value.lastIndexOf(";"), value.lastIndexOf(","));
    return { before: cut >= 0 ? value.slice(0, cut) : "", typing: value.slice(cut + 1).trim() };
  };
  const close = () => { box.hidden = true; box.innerHTML = ""; };
  function choose(btn) {
    const { before } = split();
    const kept = recipientFieldValue(before);
    input.value = (kept ? kept + "; " : "") + recipientFieldValue(btn.dataset.email) + "; ";
    input.removeAttribute("aria-invalid");
    assign(input.value);
    close();
    input.focus();
  }
  let searchTimer = 0;
  function paint(fromSearch) {
    const q = split().typing.toLowerCase();
    if (!fromSearch && q.length >= 2) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchDirectory(q).then(found => { if (found && split().typing.toLowerCase() === q && document.activeElement === input) paint(true); });
      }, 250);
    }
    const hits = q ? peopleMatches(q, 6).filter(person => person.email.toLowerCase() !== q) : [];
    const lists = q ? listMatches(q, 3) : [];
    if (!hits.length && !lists.length) return close();
    box.hidden = false;
    box.innerHTML = listSuggestHtml(lists) + personSuggestHtml(hits);
    box.querySelectorAll("button").forEach((btn, i) => {
      if (i === 0) btn.classList.add("on");
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.onclick = () => choose(btn);
    });
  }
  input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    assign(input.value);
    paint();
  });
  input.addEventListener("keydown", (e) => {
    const open = !box.hidden && box.querySelector("button");
    if (e.key === "Enter") {
      // Enter picks a suggestion. It never sends the message.
      e.preventDefault();
      if (open) choose(box.querySelector("button.on") || box.querySelector("button"));
      return;
    }
    if (!open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...box.querySelectorAll("button")];
      const at = Math.max(0, items.findIndex(b => b.classList.contains("on")));
      const next = (at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      items.forEach((b, i) => b.classList.toggle("on", i === next));
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  input.addEventListener("blur", () => setTimeout(close, 150));
}

function peopleMatches(query, limit) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return [];
  return knownPeople().filter(person => (person.name + " " + person.email).toLowerCase().includes(needle)).sort((a, b) => {
    const rank = (person) => {
      const start = person.name.toLowerCase().startsWith(needle) || person.email.toLowerCase().startsWith(needle) ? 0 : 1;
      // Saved contacts, then colleagues in the directory, then people you
      // have written to; someone known only from received mail comes last.
      const source = person.contact ? 0 : person.directory ? 1 : person.sent ? 2 : 3;
      return start * 10 + source;
    };
    return rank(a) - rank(b) || a.name.localeCompare(b.name);
  }).slice(0, limit || 6);
}

function personSuggestHtml(hits) {
  return hits.map(person => {
    const note = person.contact ? person.email : person.directory ? person.email + " · Directory" : person.mail ? person.email + " · In your mail" : person.email + " · Directory";
    return `<button type="button" data-email="${esc(person.email)}" data-name="${esc(person.name)}"><span>${esc(person.name)}</span><small>${esc(note)}</small></button>`;
  }).join("");
}

function addressParts(raw) {
  const text = String(raw || "");
  const out = [];
  const re = /(?:"[^"]*"|[^"<,;])*?<[^>]*>|[^,;]+/g;
  let match;
  while ((match = re.exec(text))) {
    const part = match[0].trim();
    if (part) out.push(part);
  }
  // "Wagstaffe, Jane <jane@x.org>": a name with a comma is one address.
  // Rejoin a piece with no @ to the "<address>" piece that follows it.
  const joined = [];
  const bare = part => !part.includes("@") && !/[<>]/.test(part);
  const named = part => /^[^<@]*<[^>]+@[^>]+>$/.test(part);
  for (let i = 0; i < out.length; i++) {
    if (bare(out[i])) {
      // A run of name pieces ("Smith", "Ann", "Jr <ann@x>") is one address.
      let j = i + 1;
      while (j < out.length && bare(out[j])) j++;
      if (j < out.length && named(out[j])) {
        joined.push(out.slice(i, j + 1).join(", "));
        i = j;
        continue;
      }
    }
    joined.push(out[i]);
  }
  return joined;
}

// The address is the last <…> outside quotes: "Kai, <a@x>" <b@y> is b@y.
function addressEmail(part) {
  const text = String(part || "").trim().replace(/^mailto:/i, "");
  const all = [...text.replace(/"[^"]*"/g, "").matchAll(/<([^<>]+)>/g)];
  const wrapped = all.length ? all[all.length - 1] : null;
  const inner = (wrapped ? wrapped[1] : text).trim();
  if (!wrapped) return inner;
  const found = inner.match(/[^\s<>"']+@[^\s<>"']+/);
  return found ? found[0] : inner;
}

function parseAddresses(value) {
  const seen = new Set();
  const out = [];
  addressParts(value).forEach(part => {
    const email = addressEmail(part);
    const key = email.toLowerCase();
    if (!email || seen.has(key)) return;
    seen.add(key);
    out.push(email);
  });
  return out;
}

function addressList(...groups) {
  const own = ownAddresses();
  const seen = new Set();
  const out = [];
  groups.flat().forEach(raw => {
    parseAddresses(raw).forEach(email => {
      const key = email.toLowerCase();
      if (!email || seen.has(key) || own.has(key)) return;
      seen.add(key);
      out.push(email);
    });
  });
  return out;
}

function recipientFieldValue(value) {
  return parseAddresses(value).map(email => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
    const name = String(recipientLabel(email) || "").replace(/[<>"]/g, "").trim();
    if (!name || name.toLowerCase() === email.toLowerCase()) return email;
    // Quote a name with a comma or semicolon so it stays one address.
    const shown = /[,;]/.test(name) ? '"' + name + '"' : name;
    return shown + " <" + email + ">";
  }).join("; ");
}

function recipientBits(email) {
  const name = recipientLabel(email);
  const showName = name && name.toLowerCase() !== String(email).toLowerCase();
  if (!showName) return `<span class="recip-mail">${esc(email)}</span>`;
  return `<span class="recip-name">${esc(name)}</span> <span class="recip-mail">${esc(email)}</span>`;
}

function replyRecipients(msg, all) {
  const own = ownAddresses();
  const fromSelf = own.has((msg.email || "").toLowerCase());
  // A sender who names a Reply-To (a list, a ticket desk, someone writing
  // on another's behalf) is answered there, not at the From address.
  const sender = fromSelf ? "" : (msg.replyAddr || msg.email || "");
  const list = all ? addressList(sender, msg.to) : addressList(sender || msg.to);
  return list.join("; ");
}

// Reply all keeps the original Cc on Cc, without anyone already on To.
function replyCcRecipients(msg, to) {
  const onTo = new Set(parseAddresses(to).map(e => e.toLowerCase()));
  return addressList(msg.cc).filter(e => !onTo.has(e.toLowerCase())).join("; ");
}

function partyPeople(msg, key) {
  const rich = msg[key + "People"];
  if (Array.isArray(rich) && rich.length) {
    return rich.filter(person => person && String(person.email || "").trim()).map(person => ({
      name: String(person.name || "").trim(),
      email: String(person.email || "").trim()
    }));
  }
  const raw = msg[key];
  if (Array.isArray(raw)) {
    return raw.map(item => {
      if (item && typeof item === "object") return { name: String(item.name || "").trim(), email: String(item.email || "").trim() };
      return { name: "", email: String(item || "").trim() };
    }).filter(person => person.email);
  }
  return String(raw || "").split(/[;,]/).map(part => part.trim()).filter(Boolean).map(email => ({ name: "", email }));
}

function messageParties(msg) {
  const from = { name: String(msg.from || "").trim(), email: String(msg.email || "").trim() };
  const own = ownAddresses();
  const to = partyPeople(msg, "to");
  const cc = partyPeople(msg, "cc");
  const bcc = partyPeople(msg, "bcc");
  const listed = new Set([...to, ...cc, ...bcc].map(person => person.email.toLowerCase()));
  const fromSelf = own.has(from.email.toLowerCase()) || messageBox(msg) === "sent" || messageBox(msg) === "outbox";
  if (!fromSelf && ![...listed].some(email => own.has(email))) {
    const acct = accounts[msg.account];
    const mine = acct && String(acct.email || "").trim();
    if (mine) to.unshift({ name: acct.yourName || acct.name || "", email: mine });
  }
  return { from, to, cc, bcc };
}

function partyDisplayName(person) {
  const named = String(person.name || "").trim();
  if (named && named.toLowerCase() !== person.email.toLowerCase()) return named;
  const label = recipientLabel(person.email);
  if (label && label.toLowerCase() !== String(person.email || "").toLowerCase()) return label;
  return named || person.email;
}

function partyRow(person) {
  const email = String(person.email || "").trim();
  if (!email) return "";
  const name = partyDisplayName(person);
  return `<div class="party-row">
    <div class="party-copy"><strong>${esc(name)}</strong><span class="party-mail">${esc(email)}</span></div>
    <button type="button" data-copy="${esc(email)}">Copy</button>
  </div>`;
}

function partyCardHtml(msg) {
  const parties = messageParties(msg);
  const section = (label, people) => {
    const rows = people.map(partyRow).join("");
    if (!rows) return "";
    return `<h3>${label}</h3>${rows}`;
  };
  const from = partyRow(parties.from);
  return `${from ? `<h3>From</h3>${from}` : ""}${section("To", parties.to)}${section("Cc", parties.cc)}${section("Bcc", parties.bcc)}`;
}

function hidePartyCard() {
  const card = document.getElementById("party-card");
  if (card) card.remove();
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-1000px";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) {}
  area.remove();
  return ok;
}

function showPartyCard(msg, anchor) {
  const open = document.getElementById("party-card");
  const role = anchor.dataset.partyRole || "";
  if (open && open.dataset.id === msg.id && open.dataset.role === role) {
    hidePartyCard();
    return;
  }
  hidePartyCard();
  const card = document.createElement("div");
  card.id = "party-card";
  card.className = "party-card";
  card.dataset.id = msg.id;
  card.dataset.role = role;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Email addresses");
  card.innerHTML = partyCardHtml(msg);
  document.body.appendChild(card);
  const rect = anchor.getBoundingClientRect();
  const box = card.getBoundingClientRect();
  let left = rect.left;
  let top = rect.bottom + 6;
  if (top + box.height > innerHeight - 8) top = Math.max(8, rect.top - box.height - 6);
  if (left + box.width > innerWidth - 8) left = innerWidth - box.width - 8;
  card.style.left = Math.max(8, left) + "px";
  card.style.top = Math.max(8, top) + "px";
  card.querySelectorAll("[data-copy]").forEach(btn => {
    btn.onclick = async (ev) => {
      ev.stopPropagation();
      const email = btn.dataset.copy || "";
      if (!email) return;
      const ok = await copyText(email);
      toast(ok ? "Copied" : "Could not copy");
    };
  });
  card.querySelectorAll(".party-mail").forEach(mail => {
    mail.onclick = () => {
      const range = document.createRange();
      range.selectNodeContents(mail);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    };
  });
}

function audience(msg) {
  const own = ownAddresses();
  const fromSelf = own.has((msg.email || "").toLowerCase()) || messageBox(msg) === "sent";
  const to = addressList(msg.to).map(recipientLabel);
  const cc = addressList(msg.cc).map(recipientLabel);
  const bcc = addressList(msg.bcc).map(recipientLabel);
  // One line, as people say it: "to you, Tom Becker and Ines Moreau".
  // Click it for the addresses (2.0, #140).
  const names = fromSelf ? to.concat(cc, bcc) : ["you"].concat(to, cc);
  const list = [...new Set(names.filter(Boolean))];
  if (!list.length) return "to someone";
  const shown = list.length > 4 ? list.slice(0, 3).concat([(list.length - 3) + " others"]) : list;
  return "to " + (shown.length === 1 ? shown[0] : shown.slice(0, -1).join(", ") + " and " + shown[shown.length - 1]);
}

// Parsed in an inert document: an <img> made in the live one starts loading
// at once, before the remote-picture block has had its say.
function plainFromHtml(html) {
  const doc = new DOMParser().parseFromString(htmlFor(html || ""), "text/html");
  return (doc.body ? doc.body.textContent : "").replace(/\s+/g, " ").trim();
}

function subjectLabel(value) {
  const text = String(value || "").trim();
  return text && text !== "(No subject)" ? text : "(No subject)";
}

function subjectFieldValue(value) {
  const text = String(value || "").trim();
  return text === "(No subject)" ? "" : text;
}

function paintOpenSubject(message) {
  const conv = conversationFor(message.id);
  if (!conv || conv.latest.id !== message.id) return;
  const topic = cleanSubject(message.subject) || "(No subject)";
  const heading = reading.querySelector(".read-subject h2");
  if (heading) heading.textContent = topic;
  document.querySelectorAll(".row").forEach(row => {
    if (row.dataset.thread !== message.thread || row.classList.contains("child")) return;
    const slot = row.querySelector(".subject");
    if (slot) slot.textContent = topic;
  });
}

function syncDraftMessage() {
  if (!replyDraft || !replyDraft.draftId) return;
  const draft = messages.find(m => m.id === replyDraft.draftId);
  if (!draft) return;
  draft.account = fromAccountId(replyDraft.from) || draft.account;
  draft.sendFrom = sendFromAddress(replyDraft.from);
  draft.to = replyDraft.to;
  draft.cc = replyDraft.cc || "";
  draft.bcc = replyDraft.bcc || "";
  draft.attachments = replyDraft.attachments || [];
  draft.subject = subjectLabel(replyDraft.subject);
  draft.bodyHtml = replyDraft.bodyHtml;
  draft.body = plainFromHtml(replyDraft.bodyHtml);
  draft.meeting = replyDraft.meeting || null;
  draft.compose = replyDraft.compose || "";
  draft.staged = replyDraft.staged || {};
  if (!draft.live && replyDraft.serverDraftId) {
    draft.serverDraftId = replyDraft.serverDraftId;
    draft.serverDraftMode = replyDraft.serverDraftMode || "";
  }
  draft.preview = draft.body.slice(0, 90) || (draft.meeting ? describeSlot(draft.meeting) : "Draft");
  const person = contacts.find(c => c.email === draft.to);
  draft.toName = person ? person.name : (draft.to || "");
  paintOpenSubject(draft);
}

function captureReplyDraft() {
  const form = reading.querySelector("#compose-form");
  if (!form || !replyDraft || form.dataset.msg !== replyDraft.msgId) return;
  replyDraft.to = parseAddresses(form.querySelector("#compose-to").value).join("; ");
  replyDraft.cc = parseAddresses(form.querySelector("#compose-cc").value).join("; ");
  replyDraft.bcc = parseAddresses(form.querySelector("#compose-bcc").value).join("; ");
  replyDraft.attachments = [...form.querySelectorAll("#compose-files [data-name]")].map(el => el.dataset.name);
  replyDraft.from = formFromValue(form);
  replyDraft.subject = form.querySelector("#compose-subject").value;
  replyDraft.bodyHtml = form.querySelector("#compose-body").innerHTML;
  if (form.querySelector("#compose-invite")) replyDraft.meeting = readInvite(form);
  syncDraftMessage();
}

function removeDraft(id) {
  const i = messages.findIndex(m => m.id === id);
  if (i >= 0) messages.splice(i, 1);
  if (selected === id) selected = conversations()[0]?.latest.id || null;
}

function localDateKey(date) {
  const day = date || todayDate();
  return day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") + "-" + String(day.getDate()).padStart(2, "0");
}

function recordSent(fields) {
  return queueOutgoing(fields, 0);
}

function queueOutgoing(fields, delay) {
  const accountId = fromAccountId(fields && fields.from);
  if (!fields || !accountId) return null;
  // A scheduled message goes to the server now; Microsoft holds it. Gmail
  // can't, so Mailroom holds that one in its Outbox until the time (#69).
  const heldUntil = fields.sendAt && isGoogleAccount(accountId) ? (Date.parse(fields.sendAt) || 0) : 0;
  const wait = heldUntil ? Math.max(1, Math.ceil((heldUntil - Date.now()) / 1000))
    : fields.sendAt ? 0 : (Number.isInteger(delay) && delay >= 0 && delay <= SEND_DELAY_MAX ? delay : sendDelay);
  const text = plainFromHtml(fields.bodyHtml);
  const person = contacts.find(c => c.email === fields.to);
  const now = Date.now();
  const fromName = (accounts[accountId] && accounts[accountId].yourName) || "Jon";
  const sentFrom = sendFromAddress(fields.from);
  // A reply belongs to the conversation it answers, from the moment it is sent.
  const answering = fields.replyTo ? messages.find(m => m.id === fields.replyTo) : null;
  const serial = (queueOutgoing.serial = (queueOutgoing.serial || 0) + 1);
  const message = {
    id: "out-" + now + "-" + serial,
    thread: answering && answering.thread && answering.account === accountId ? answering.thread : "out-" + now + "-" + serial,
    seq: now,
    box: wait > 0 ? "outbox" : "sent",
    pendingSend: wait > 0,
    sendAt: wait > 0 ? now + wait * 1000 : 0,
    account: accountId,
    from: fromName,
    email: sentFrom || selfAddress(accountId),
    sendFrom: sentFrom,
    initials: initialsFor(fromName),
    color: "#394146",
    subject: fields.subject || "(No subject)",
    preview: text.slice(0, 90) || (fields.meeting ? describeSlot(fields.meeting) : (wait > 0 ? "Sending" : "Sent")),
    time: heldUntil ? "Scheduled" : wait > 0 ? delayPhrase(wait) : "Now",
    date: localDateKey(todayDate()),
    attachments: fields.attachments || [],
    unread: false,
    to: fields.to,
    cc: fields.cc || "",
    bcc: fields.bcc || "",
    toName: person ? person.name : (fields.to || ""),
    body: text || "(No message)",
    bodyHtml: fields.bodyHtml || "",
    draftHtml: fields.draftHtml || fields.bodyHtml || "",
    replyTo: fields.replyTo || "",
    replyMode: fields.replyMode || "",
    // The original's id on the server, kept so the send can still thread
    // (and a forward still carry its files) if the original is no longer
    // loaded when the delay ends (#79).
    replyServerId: (() => { const o = fields.replyTo && messages.find(m => m.id === fields.replyTo); return o && serverMessage(o) && o.account === accountId ? o.id : ""; })(),
    serverDraftId: fields.serverDraftId || "",
    sendLater: heldUntil ? "" : (fields.sendAt || ""),
    heldUntil,
    importance: fields.importance || "",
    readReceipt: !!fields.readReceipt,
    followUp: Number(fields.followUp) || 0,
    files: Array.isArray(fields.files) ? fields.files : [],
    invite: wait > 0 ? (fields.meeting || null) : null,
    meeting: fields.meeting ? {
      title: fields.meeting.title,
      when: describeSlot(fields.meeting),
      where: fields.meeting.where || ""
    } : null
  };
  if (fields.draftId) removeDraft(fields.draftId);
  messages.push(message);
  if (wait > 0) {
    rememberOutbox();
    armPendingTimer();
  } else if (inDesktop()) {
    message.pendingSend = true;
    message.box = "outbox";
    message.invite = fields.meeting || null;
    message.sending = false;
    rememberOutbox();
    deliverPending(message);
  } else if (fields.meeting) fileInvite(fields);
  return message;
}

function pendingLeft(message) {
  if (!message || !message.sendAt) return 0;
  return Math.max(0, Math.ceil((message.sendAt - Date.now()) / 1000));
}

// What a waiting message says: a countdown for the send delay, or the day
// and time for a Gmail message Mailroom is holding (#69).
function holdText(message, left) {
  if (message.heldUntil) return "Scheduled for " + scheduledWhen(new Date(message.heldUntil).toISOString()) + ". Mailroom sends it then, if it is open.";
  return "Sending in " + delayPhrase(left) + ".";
}

function pendingHoldHtml(message) {
  if (message.sendError) {
    // A failed send says why, and offers to try again or to edit it.
    return `<p class="send-hold send-failed" id="send-hold" role="alert"><span id="send-hold-text">${maybeSent(message.sendError) ? "" : "Not sent. "}${esc(message.sendError)}</span><button type="button" id="retry-send">Send again</button><button type="button" id="undo-send">Edit</button></p>`;
  }
  if (message.sending) {
    return `<p class="send-hold" id="send-hold" role="status"><span id="send-hold-text">Sending…</span></p>`;
  }
  const left = pendingLeft(message);
  return `<p class="send-hold" id="send-hold" role="status"><span id="send-hold-text">${esc(holdText(message, left))}</span><button type="button" id="undo-send">${message.heldUntil ? "Cancel send" : "Undo"}</button></p>`;
}

async function retryPending(id) {
  const message = messages.find(m => m.id === id && m.pendingSend);
  if (!message || message.sending) return;
  // It may already have gone: sending again is a choice, not a reflex (#78).
  if (maybeSent(message.sendError)) {
    const sure = await chooseDialog("Send it again?", "It may already have been sent. If it is in Sent, sending again gives the recipients two copies.", [{ value: "yes", label: "Send again", primary: true }]);
    if (sure !== "yes" || !message.pendingSend || message.sending) return;
  }
  if (message.sendError === SEND_AGAIN && accountNeedsSignIn(message.account)) {
    toast(SEND_AGAIN);
    return;
  }
  // The original has gone: sending again means sending it without the
  // original's files, as the message said.
  if (originalGone(message.sendError)) message.withoutOriginal = true;
  message.sendError = "";
  message.sendAt = Date.now();
  message.time = "Sending";
  message.preview = plainFromHtml(message.bodyHtml || "").slice(0, 90) || "Sending";
  rememberOutbox();
  armPendingTimer();
  render();
  deliverPending(message);
}

let pendingTimer = 0;

function armPendingTimer() {
  if (pendingTimer) return;
  pendingTimer = setInterval(tickPendingSends, 1000);
}

function stopPendingTimerIfIdle() {
  if (messages.some(m => m.pendingSend && !m.sendError)) return;
  if (!pendingTimer) return;
  clearInterval(pendingTimer);
  pendingTimer = 0;
}

function bodyForSend(message) {
  const html = unparkRemoteHtml(message && message.bodyHtml);
  if (!html.includes("data-sig-src")) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll(".body-sig[data-sig-src]").forEach(el => {
    const raw = storedSignatureSource(el);
    el.removeAttribute("data-sig-src");
    // The source may have come in a received mail: send only its clean form.
    if (raw) el.innerHTML = signatureSendable(raw);
    el.querySelectorAll("p").forEach(para => { if (!/margin/i.test(para.getAttribute("style") || "")) para.setAttribute("style", ((para.getAttribute("style") || "") + " margin: 0;").trim()); });
  });
  return doc.body.innerHTML;
}

// The Outbox belongs to the main window. A pop-out that restored it too
// would send the same mail again, or save over the main window's list.
function ownsOutbox() {
  return inDesktop() && !sideWindow;
}

function rememberOutbox() {
  if (!ownsOutbox()) return;
  const rows = messages.filter(m => m.pendingSend && String(m.id || "").startsWith("out-")).map(m => ({
    id: m.id,
    account: m.account,
    // The mailbox it was written for. An id is made from an account's name,
    // so a different mailbox can come to have it.
    accountEmail: String(m.accountEmail || (accounts[m.account] || {}).email || "").toLowerCase(),
    subject: m.subject || "",
    bodyHtml: m.bodyHtml || "",
    to: m.to || "",
    cc: m.cc || "",
    bcc: m.bcc || "",
    sendAt: m.sendAt || 0,
    sendError: m.sendError || "",
    // Set while the send call is out. Still set on the next start means
    // Mailroom closed mid-send, so the message may have gone (#78).
    sendStarted: m.sending ? (Number(m.sendStarted) || Date.now()) : 0,
    meeting: m.meeting || null,
    invite: m.invite || null,
    attachments: m.attachments || [],
    replyTo: m.replyTo || "",
    replyMode: m.replyMode || "",
    replyServerId: m.replyServerId || "",
    withoutOriginal: !!m.withoutOriginal,
    serverDraftId: m.serverDraftId || "",
    sendLater: m.sendLater || "",
    heldUntil: Number(m.heldUntil) || 0,
    importance: m.importance || "",
    readReceipt: !!m.readReceipt,
    followUp: Number(m.followUp) || 0,
    files: m.files || [],
    sendFrom: m.sendFrom || ""
  }));
  try { localStorage.setItem("mailroom-outbox", JSON.stringify(rows)); } catch (e) {}
}

function restoreOutbox() {
  if (!ownsOutbox()) return;
  let rows = [];
  try { rows = JSON.parse(localStorage.getItem("mailroom-outbox") || "[]"); } catch (e) { return; }
  if (!Array.isArray(rows)) return;
  rows.forEach(row => {
    if (!row || !row.id || !accounts[row.account] || messages.some(m => m.id === row.id)) return;
    const mailbox = String(accounts[row.account].email || "").toLowerCase();
    // Written for another mailbox: never send it from this one.
    if (row.accountEmail && mailbox && row.accountEmail !== mailbox) return;
    // Saved before the mailbox was recorded: keep it, but held until you
    // send it again yourself.
    if (!row.accountEmail) row.sendError = row.sendError || "Check the account, then send it again.";
    // Mailroom closed while this was sending: never send it again on its own.
    if (row.sendStarted && !row.sendError) row.sendError = CLOSED_MID_SEND;
    const fromName = (accounts[row.account] && accounts[row.account].yourName) || "You";
    messages.push({
      id: row.id,
      thread: row.id,
      seq: Date.now(),
      box: "outbox",
      pendingSend: true,
      sendAt: Number(row.sendAt) || Date.now(),
      sendError: row.sendError || "",
      account: row.account,
      accountEmail: row.accountEmail || "",
      from: fromName,
      email: selfAddress(row.account),
      initials: initialsFor(fromName),
      color: "#394146",
      subject: row.subject || "(No subject)",
      preview: row.sendError || "Sending",
      time: row.sendError ? "Outbox" : "Sending",
      date: localDateKey(todayDate()),
      attachments: Array.isArray(row.attachments) ? row.attachments : [],
      replyTo: row.replyTo || "",
      replyMode: row.replyMode || "",
      replyServerId: row.replyServerId || "",
      withoutOriginal: !!row.withoutOriginal,
      serverDraftId: row.serverDraftId || "",
      sendLater: row.sendLater || "",
      heldUntil: Number(row.heldUntil) || 0,
      importance: row.importance || "",
      readReceipt: !!row.readReceipt,
      followUp: Number(row.followUp) || 0,
      files: Array.isArray(row.files) ? row.files : [],
      unread: false,
      to: row.to || "",
      cc: row.cc || "",
      bcc: row.bcc || "",
      toName: row.to || "",
      body: plainFromHtml(row.bodyHtml || ""),
      bodyHtml: row.bodyHtml || "",
      draftHtml: row.bodyHtml || "",
      meeting: row.meeting || null,
      invite: row.invite || null,
      sendFrom: row.sendFrom || ""
    });
    if (row.sendError === SEND_AGAIN) sendConsent.add(row.account);
  });
  if (messages.some(m => m.pendingSend)) {
    armPendingTimer();
    refreshAuthBanner();
  }
}

function finishLocalSend(message) {
  if (message.serverDraftId) {
    // The server draft was sent as this message. Drop its Drafts copy.
    const copy = messages.findIndex(m => m.live && m.id === message.serverDraftId);
    if (copy >= 0) messages.splice(copy, 1);
    message.serverDraftId = "";
  }
  message.pendingSend = false;
  message.sending = false;
  message.sendError = "";
  message.sendAt = 0;
  message.box = "sent";
  threadFetched.delete(message.account + "\n" + message.thread);
  message.time = "Now";
  if (message.invite) {
    fileInvite({ meeting: message.invite, to: message.to, from: message.account });
    message.invite = null;
  }
  rememberOutbox();
  if (message.followUp) {
    watchForReply(message);
    message.followUp = 0;
  }
  const name = (accounts[message.account] && accounts[message.account].name) || "";
  if (message.sendLater) {
    // Not sent yet: Exchange holds it in the Outbox, where the Scheduled
    // panel lists it with Cancel send (#68). No local copy in Sent.
    const at = messages.indexOf(message);
    if (at >= 0) messages.splice(at, 1);
    if (selected === message.id) selected = null;
    loadScheduled(message.account);
    toast("Scheduled for " + scheduledWhen(message.sendLater) + ". It waits in Outbox until then.");
  } else toast(message.meeting ? "Invite sent · " + message.meeting.title : "Sent from " + name);
  loadedLiveFolders.delete(message.account + "\nsent");
  if (box === "outbox" && selected === message.id) box = "sent";
  if (view === "mail") {
    const visible = conversations();
    if (!visible.some(c => c.messages.some(m => m.id === selected))) selected = visible[0]?.latest.id || null;
    render();
    if (account === "all" && box === "sent") ensureUnifiedFolder("sent");
    else if (box === "sent") ensureFolderMessages(message.account, "sent");
  }
}

// ---- Scheduled sends (#68) ----
// Microsoft holds a Send later message in the account's Outbox until its
// time. The Outbox folder lists them above its own messages, each with
// Cancel send, which keeps the message as a draft to edit or reschedule.
const scheduledSends = new Map(); // account id -> [{ id, subject, to, sendAt }]

function scheduledWhen(iso) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "later" : at.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

async function loadScheduled(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || !acct.email || !inDesktop() || isGoogleAccount(accountId)) return;
  try {
    const rows = await tauriInvoke("scheduled_sends", { email: acct.email });
    if (Array.isArray(rows) && rows.length) scheduledSends.set(accountId, rows); else scheduledSends.delete(accountId);
  } catch (err) { return; }
  if (view === "mail" && box === "outbox") paintScheduledPanel();
}

// Cancels on their way: the panel is redrawn while one is out, and a
// second cancel of the same message would report it as already sent.
const cancellingScheduled = new Set();

function paintScheduledPanel() {
  let panel = document.getElementById("scheduled-panel");
  const ids = view === "mail" && box === "outbox" ? (account === "all" ? profileAccountIds() : [account]) : [];
  const items = [];
  ids.forEach(id => (scheduledSends.get(id) || []).forEach(item => items.push({ id, item })));
  if (!items.length) { if (panel) panel.remove(); return; }
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "scheduled-panel";
    panel.className = "scheduled-panel";
    rows.parentElement.insertBefore(panel, rows);
  }
  panel.innerHTML = `<p class="move-group">Scheduled</p>` + items.map(({ id, item }) => `
    <div class="scheduled-item">
      <div class="scheduled-text"><b>${esc(item.subject || "(No subject)")}</b><small>Goes ${esc(scheduledWhen(item.sendAt))} · ${esc((item.to || []).map(recipientLabel).join(", ") || "No recipients")}</small></div>
      <button type="button" class="linkish" data-cancel-scheduled="${esc(item.id)}" data-acct="${esc(id)}"${cancellingScheduled.has(id + "\n" + item.id) ? " disabled" : ""}>Cancel send</button>
    </div>`).join("");
  panel.querySelectorAll("[data-cancel-scheduled]").forEach(btn => {
    btn.onclick = () => cancelScheduled(btn.dataset.acct, btn.dataset.cancelScheduled, btn);
  });
}

async function cancelScheduled(accountId, id, btn) {
  const acct = accounts[accountId];
  const key = accountId + "\n" + id;
  if (!acct || cancellingScheduled.has(key)) return;
  cancellingScheduled.add(key);
  if (btn) btn.disabled = true;
  try {
    await tauriInvoke("cancel_scheduled", { email: acct.email, id });
  } catch (err) {
    cancellingScheduled.delete(key);
    if (btn) btn.disabled = false;
    toast(String(err && err.message || err || "The send was not cancelled."));
    return loadScheduled(accountId);
  }
  cancellingScheduled.delete(key);
  const left = (scheduledSends.get(accountId) || []).filter(item => item.id !== id);
  if (left.length) scheduledSends.set(accountId, left); else scheduledSends.delete(accountId);
  loadedLiveFolders.delete(accountId + "\ndrafts");
  toast("Send cancelled. It is in Drafts, to edit or schedule again.");
  // Only if the Outbox is still what's on screen: the answer can take a
  // while, and by then you may be reading something else.
  if (view === "mail" && box === "outbox") openFolder(accountId, "drafts", folderIdFor(accountId, "drafts"), "folder");
  else paintScheduledPanel();
}

// Forwards started before the original's attachment names had arrived. An
// empty list from one of those means "not known yet", not "send none", so
// the forward keeps every file rather than dropping them all.
const forwardFilesUnknown = new Set();

const CLOSED_MID_SEND = "Mailroom closed while this was sending, so it may have been sent. Look in Sent before sending it again.";

function originalGone(text) {
  return /^The original has been moved or deleted/.test(String(text || ""));
}

function maybeSent(text) {
  return /may have been sent/.test(String(text || ""));
}

function deliverPending(message) {
  if (!message || !message.pendingSend || message.sending || message.sendError) return;
  if (!inDesktop()) {
    finishLocalSend(message);
    return;
  }
  const acct = accounts[message.account];
  const wrongMailbox = acct && acct.email && message.accountEmail && String(acct.email).toLowerCase() !== message.accountEmail;
  if (!acct || !acct.email || wrongMailbox) {
    message.sendError = wrongMailbox ? "This was written from another account." : "That account is not signed in.";
    message.time = "Outbox";
    rememberOutbox();
    toast(message.sendError);
    return;
  }
  message.sending = true;
  message.sendStarted = Date.now();
  message.time = "Sending";
  // Saved before the call, so a quit mid-send is known on the next start.
  rememberOutbox();
  const when = document.querySelector('.row[data-id="' + CSS.escape(message.id) + '"] .when');
  if (when) when.textContent = "Sending";
  const holdText = document.getElementById("send-hold-text");
  if (holdText && selected === message.id) {
    holdText.textContent = "Sending…";
    const undoBtn = document.getElementById("undo-send");
    if (undoBtn) undoBtn.hidden = true;
  }
  const original = message.replyTo ? messages.find(m => m.id === message.replyTo) : null;
  const loaded = !!(original && serverMessage(original) && original.account === message.account);
  // Not loaded (deleted here, or another folder): the server still knows it
  // by its id, and does the reply or forward with its files (#79). After
  // "the original is gone", Send again sends it as a new message.
  const originalId = message.withoutOriginal ? "" : (loaded ? original.id : (message.replyServerId || ""));
  const threaded = !!originalId;
  const mode = threaded ? (message.replyMode || "reply") : "";
  tauriInvoke("send_mail", {
    email: acct.email,
    subject: message.subject === "(No subject)" ? "" : (message.subject || ""),
    bodyHtml: bodyForSend(message),
    to: message.to || "",
    cc: message.cc || "",
    bcc: message.bcc || "",
    draftId: message.serverDraftId || null,
    replyTo: threaded ? originalId : null,
    mode: mode || null,
    keepFiles: mode === "forward" && !(original && forwardFilesUnknown.has(original.id) && !(message.attachments || []).length) ? (message.attachments || []) : null,
    files: message.files || [],
    sendAt: message.sendLater || null,
    importance: message.importance || "",
    readReceipt: !!message.readReceipt,
    fromAddress: message.sendFrom || null,
    names: recipientNames(message.to, message.cc, message.bcc)
  }).then(() => {
    if (!message.pendingSend) return;
    finishLocalSend(message);
    stopPendingTimerIfIdle();
  }).catch(err => {
    message.sending = false;
    message.sendStarted = 0;
    const text = String(err && err.message || err || "The message could not be sent. It is still in Outbox.");
    if (text.indexOf("Microsoft is busy") === 0 || text.indexOf("Gmail is busy") === 0) {
      message.sendAt = Date.now() + 30000;
      message.time = "Sending";
      rememberOutbox();
      toast(text);
      return;
    }
    message.sendError = text;
    message.time = "Outbox";
    message.preview = text.slice(0, 90);
    if (text === SEND_AGAIN) {
      sendConsent.add(message.account);
      authProblem = SEND_AGAIN;
      refreshAuthBanner();
    }
    rememberOutbox();
    toast(text);
    if (view === "mail") render();
    stopPendingTimerIfIdle();
  });
}

function releasePending(message) {
  if (!message || !message.pendingSend) return;
  if (inDesktop()) deliverPending(message);
  else finishLocalSend(message);
}

function tickPendingSends() {
  const now = Date.now();
  const releasedIds = [];
  messages.forEach(message => {
    if (!message.pendingSend) return;
    if (messageBox(message) !== "outbox") {
      message.pendingSend = false;
      message.sendAt = 0;
      message.invite = null;
      message.sending = false;
      return;
    }
    if (message.sending || message.sendError) return;
    const left = Math.max(0, Math.ceil((message.sendAt - now) / 1000));
    message.time = left > 0 ? (message.heldUntil ? "Scheduled" : delayPhrase(left)) : "Sending";
    const label = document.getElementById("send-hold-text");
    if (label && selected === message.id) label.textContent = holdText(message, left);
    const when = document.querySelector('.row[data-id="' + CSS.escape(message.id) + '"] .when');
    if (when) when.textContent = message.time;
    if (now >= message.sendAt) {
      if (inDesktop()) deliverPending(message);
      else {
        finishLocalSend(message);
        releasedIds.push(message.id);
      }
    }
  });
  stopPendingTimerIfIdle();
  if (!releasedIds.length || view !== "mail") return;
  const visible = conversations();
  if (!visible.some(c => c.messages.some(m => m.id === selected))) selected = visible[0]?.latest.id || null;
  render();
}

function undoPending(id) {
  const message = messages.find(m => m.id === id && m.pendingSend);
  if (!message || message.sending) return;
  message.pendingSend = false;
  message.sendAt = 0;
  message.invite = null;
  message.box = "drafts";
  message.draft = true;
  message.compose = message.replyMode || "";
  message.staged = stagedMap(message.files);
  message.time = "Draft";
  message.bodyHtml = message.draftHtml || message.bodyHtml;
  message.preview = (message.body || "").slice(0, 90) || "Draft";
  account = message.account;
  box = "drafts";
  folderPick = "folder";
  selected = message.id;
  replyDraft = null;
  replyView = "reply";
  document.body.dataset.open = "1";
  stopPendingTimerIfIdle();
  rememberOutbox();
  toast(message.heldUntil ? "Send cancelled. It is in Drafts." : "Send undone");
  message.heldUntil = 0;
  render();
}

function ensureDraftMessage(replyTo) {
  const id = "draft-" + replyTo.id;
  let draft = messages.find(m => m.id === id);
  if (draft) {
    draft.box = "drafts";
    draft.draft = true;
    return draft;
  }
  if (!draft) {
    draft = {
      id,
      thread: id,
      seq: Date.now(),
      box: "drafts",
      draft: true,
      replyTo: replyTo.id,
      account: replyTo.account,
      from: "Jon",
      email: selfAddress(replyTo.account),
      initials: "J",
      color: "#394146",
      subject: "Re: " + cleanSubject(replyTo.subject),
      preview: "Draft",
      time: "Draft",
      date: "2026-10-15",
      attachments: [],
      unread: false,
      to: replyTo.email,
      toName: replyTo.from,
      body: "",
      bodyHtml: "<p><br></p>"
    };
    messages.push(draft);
  }
  return draft;
}

// A written date wins over a weekday. "Thursday 15 October" is that October
// day, not this week's Thursday. A weekday on its own is that day in the
// week that contains today (Monday first). "next Thursday" is seven days on.
// A date with no year that is more than a month ago is next year.
const DAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const MONTH_NAMES = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec";

function monthIndex(name) {
  const n = String(name || "").toLowerCase();
  const full = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const hit = full.indexOf(n);
  if (hit >= 0) return hit;
  if (n === "sept") return 8;
  return ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(n);
}

function datedDay(year, month, dayNum, yearGiven) {
  if (month < 0 || dayNum < 1 || dayNum > 31) return null;
  let date = new Date(year, month, dayNum);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== dayNum) return null;
  if (!yearGiven) {
    const today = todayDate();
    const cutoff = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    cutoff.setDate(cutoff.getDate() - 31);
    if (date < cutoff) {
      const next = new Date(year + 1, month, dayNum);
      if (next.getMonth() === month && next.getDate() === dayNum) date = next;
    }
  }
  return dayFromDate(date);
}

function explicitDayFromText(text) {
  const lower = String(text || "").toLowerCase();
  let picked = null;
  const take = (match, year, month, day, yearGiven) => {
    if (!match) return;
    if (picked && picked.at <= match.index) return;
    const given = year != null && year !== "";
    picked = {
      at: match.index,
      year: given ? Number(year) : todayDate().getFullYear(),
      month,
      day: Number(day),
      yearGiven: !!yearGiven && given
    };
  };
  const iso = lower.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  take(iso, iso && iso[1], iso ? Number(iso[2]) - 1 : -1, iso && iso[3], true);
  const dmy = lower.match(new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(" + MONTH_NAMES + ")(?:\\s+(20\\d{2}))?\\b"));
  take(dmy, dmy && dmy[3], dmy ? monthIndex(dmy[2]) : -1, dmy && dmy[1], true);
  const mdy = lower.match(new RegExp("\\b(" + MONTH_NAMES + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,)?(?:\\s+(20\\d{2}))?\\b"));
  take(mdy, mdy && mdy[3], mdy ? monthIndex(mdy[1]) : -1, mdy && mdy[2], true);
  if (!picked) return null;
  return datedDay(picked.year, picked.month, picked.day, picked.yearGiven);
}

function weekdayFromText(text) {
  const lower = String(text || "").toLowerCase();
  const next = lower.match(/\bnext\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  let name = next ? next[1] : "";
  const extra = next ? 7 : 0;
  if (!name) {
    for (let i = 0; i < DAY_NAMES.length; i++) {
      if (lower.includes(DAY_NAMES[i])) { name = DAY_NAMES[i]; break; }
    }
  }
  if (!name) return null;
  const week = startOfWeek(todayDate());
  const date = new Date(week.getFullYear(), week.getMonth(), week.getDate() + DAY_NAMES.indexOf(name) + extra);
  return dayFromDate(date);
}

function dayFromText(text) {
  const named = explicitDayFromText(text);
  if (named != null) return named;
  return weekdayFromText(text);
}

function timeFromText(text) {
  const range = String(text || "").match(/\b(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})\b/);
  if (range) {
    const start = Number(range[1]) * 60 + Number(range[2]);
    const end = Number(range[3]) * 60 + Number(range[4]);
    return { start, end: end > start ? end : start + meetingLength() };
  }
  const clock = String(text || "").match(/\b(\d{1,2}):(\d{2})\b/);
  if (clock) {
    const start = Number(clock[1]) * 60 + Number(clock[2]);
    return { start, end: start + meetingLength() };
  }
  const loose = String(text || "").match(/\b(?:at|from)\s+(\d{1,2})(?::(\d{2}))?\b/i);
  if (loose) {
    const start = Number(loose[1]) * 60 + Number(loose[2] || 0);
    return { start, end: start + meetingLength() };
  }
  if (/\bmorning\b/i.test(text)) return { start: 9 * 60, end: 9 * 60 + meetingLength() };
  if (/\bafternoon\b/i.test(text)) return { start: 14 * 60, end: 14 * 60 + meetingLength() };
  return null;
}

function whereFromText(text) {
  const lower = String(text || "").toLowerCase();
  if (lower.includes("side gate")) return "Side gate";
  const studio = lower.includes("studio");
  const teams = lower.includes("teams");
  if (studio && teams) return "Studio · Teams";
  if (studio) return "Studio";
  if (teams) return "Teams";
  return "";
}

function slotFree(day, start, end) {
  return !events.some(e => e.day === day && !e.hidden && e.start < end && e.end > start);
}

function freeSlot(preferDay) {
  const monday = dayFromDate(startOfWeek(todayDate()));
  const thursday = monday + 3;
  const order = preferDay == null ? [thursday, monday + 4, monday + 2, monday + 1, monday] : [preferDay];
  for (let i = 0; i < order.length; i++) {
    const day = order[i];
    for (let hour = 9; hour <= 15; hour++) {
      if (hour === 12) continue;
      const start = hour * 60;
      if (slotFree(day, start, start + meetingLength())) return { day, start, end: start + meetingLength() };
    }
  }
  return { day: preferDay == null ? thursday : preferDay, start: 16 * 60, end: 16 * 60 + meetingLength() };
}

function meetingFromThread(msg) {
  const thread = messages.filter(m => m.thread === msg.thread).sort((a, b) => b.seq - a.seq);
  const titled = thread.find(m => m.meeting && m.meeting.when);
  if (titled) {
    const when = titled.meeting.when;
    const timed = timeFromText(when) || { start: 10 * 60, end: 10 * 60 + meetingLength() };
    let day = dayFromText(when);
    if (day == null || day < 0) day = 3;
    return {
      title: titled.meeting.title || cleanSubject(msg.subject),
      where: titled.meeting.where || whereFromText(when),
      day,
      start: timed.start,
      end: timed.end,
      source: "thread"
    };
  }
  let day = null;
  let start = null;
  let end = null;
  let where = "";
  thread.forEach(m => {
    const text = m.subject + " " + m.body;
    if (day == null) {
      const found = dayFromText(text);
      if (found != null && found >= 0) day = found;
    }
    if (start == null) {
      const timed = timeFromText(text);
      if (timed) { start = timed.start; end = timed.end; }
    }
    if (!where) where = whereFromText(text);
  });
  const inferred = day != null || start != null;
  if (day == null || start == null) {
    const slot = freeSlot(day == null ? null : day);
    if (day == null) day = slot.day;
    if (start == null) { start = slot.start; end = slot.end; }
  }
  if (end == null || end <= start) end = start + meetingLength();
  const title = cleanSubject(thread[0].subject);
  return {
    title: title ? title.charAt(0).toUpperCase() + title.slice(1) : "Meeting",
    where,
    day,
    start,
    end,
    source: inferred ? "thread" : "free"
  };
}

function describeSlot(meeting) {
  return formatDayLong(meeting.day) + ", " + fmt(meeting.start) + "–" + fmt(meeting.end);
}

function parseClock(value) {
  const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

function readInvite(form) {
  const card = form.querySelector("#compose-invite");
  if (!card) return null;
  const start = looseClock(card.querySelector("#invite-start").value);
  let end = looseClock(card.querySelector("#invite-end").value);
  const begin = start == null ? 10 * 60 : start;
  if (end == null || end <= begin) end = Math.min(begin + meetingLength(), 23 * 60 + 59);
  return {
    title: card.querySelector("#invite-title").value.trim() || "Meeting",
    where: card.querySelector("#invite-where").value.trim(),
    day: dayFromIso(card.querySelector("#invite-day").value),
    start: begin,
    end,
    source: card.dataset.source === "free" ? "free" : "thread"
  };
}

function fileInvite(fields) {
  const meeting = fields.meeting;
  if (!meeting || meeting.day == null || Number.isNaN(Number(meeting.day))) return;
  const emails = addressList(fields.to);
  const people = emails.map(recipientLabel).join(", ");
  const picked = activeDefaultCalendar();
  const accountId = picked ? picked.accountId : fromAccountId(fields.from);
  const cal = picked ? findCalendar(picked.id) : null;
  if (picked) hiddenCal.delete(picked.id);
  const same = events.find(e => e.account === accountId && e.day === meeting.day && e.start === meeting.start && e.title === meeting.title);
  if (same) {
    same.end = meeting.end;
    if (meeting.where) same.where = meeting.where;
    if (emails.length) {
      same.with = people;
      same.attendees = mergeAttendees(same.attendees, emails.map(email => ({ email, name: recipientLabel(email), status: "none" })));
    }
    if (!same.calendar && cal) same.calendar = cal.id;
    return;
  }
  events.push({
    id: "event-" + Date.now(),
    account: accountId,
    calendar: picked ? picked.id : "",
    day: meeting.day,
    start: meeting.start,
    end: meeting.end,
    title: meeting.title,
    where: meeting.where || "",
    with: people,
    attendees: emails.map(email => ({ email, name: recipientLabel(email), status: "none" }))
  });
}

function mirrorComposeDraft() {
  const form = reading.querySelector("#compose-form");
  if (!form || !replyDraft || form.dataset.msg !== replyDraft.msgId) return;
  const set = (sel, value) => {
    const el = form.querySelector(sel);
    if (el) el.value = value;
  };
  set("#compose-to", recipientFieldValue(replyDraft.to || ""));
  set("#compose-cc", recipientFieldValue(replyDraft.cc || ""));
  set("#compose-bcc", recipientFieldValue(replyDraft.bcc || ""));
  set("#compose-subject", replyDraft.subject || "");
  const files = form.querySelector("#compose-files");
  if (files) files.innerHTML = fileChips(replyDraft.attachments || []);
  if (!replyDraft.meeting) {
    const card = form.querySelector("#compose-invite");
    if (card) card.remove();
  }
}

function actionSubject(msg, mode, previous, draft) {
  const next = (mode === "forward" ? "FW: " : "Re: ") + cleanSubject(msg.subject);
  if (previous && previous.msgId === msg.id) {
    const prior = previous.compose === "forward" ? "forward" : "reply";
    const wanted = mode === "forward" ? "forward" : "reply";
    if (prior === wanted) return previous.subject || (draft && draft.subject) || next;
    const priorDefault = (prior === "forward" ? "FW: " : "Re: ") + cleanSubject(msg.subject);
    if ((previous.subject || "") === priorDefault) return next;
    return previous.subject || next;
  }
  if (mode === "forward") return next;
  return (draft && draft.subject) || next;
}

function replyFromKey(msg) {
  const acct = msg && accounts[msg.account];
  if (!acct) return msg ? msg.account : "";
  const aliases = aliasList(acct);
  if (!aliases.length) return msg.account;
  const mine = new Set();
  const add = value => String(value || "").split(/[;,]/).forEach(part => {
    const addr = part.trim().toLowerCase();
    if (addr) mine.add(addr);
  });
  add(msg.to);
  add(msg.cc);
  (msg.toPeople || []).forEach(person => add(person && person.email));
  (msg.ccPeople || []).forEach(person => add(person && person.email));
  const hit = aliases.find(addr => mine.has(addr.toLowerCase()));
  return hit ? fromKey(msg.account, hit) : msg.account;
}

function startReply(msg, all) {
  captureReplyDraft();
  const draft = ensureDraftMessage(msg);
  const to = replyRecipients(msg, !!all);
  const previous = replyDraft && replyDraft.msgId === msg.id ? replyDraft : null;
  const fromForward = previous && previous.compose === "forward";
  const keptMeeting = fromForward ? null : (previous ? previous.meeting : null);
  const subject = actionSubject(msg, "reply", previous, draft);
  draft.to = to;
  draft.toName = recipientLabel(to.split(/[;,]/)[0].trim());
  draft.subject = subject;
  replyView = "reply";
  replyDraft = {
    draftId: draft.id,
    msgId: msg.id,
    to,
    cc: previous && previous.compose === (all ? "replyAll" : "reply") ? previous.cc || "" : (all ? replyCcRecipients(msg, to) : ""),
    bcc: fromForward ? "" : (previous ? previous.bcc || "" : ""),
    attachments: previous ? previous.attachments || [] : [],
    from: previous && previous.from ? previous.from : replyFromKey(msg),
    subject,
    bodyHtml: draft.bodyHtml || "<p><br></p>",
    meeting: keptMeeting || null,
    compose: all ? "replyAll" : "reply",
    staged: previous ? previous.staged || {} : (draft.staged || {}),
    serverDraftId: previous ? previous.serverDraftId || "" : (draft.serverDraftId || ""),
    serverDraftMode: previous ? previous.serverDraftMode || "" : (draft.serverDraftMode || "")
  };
  mirrorComposeDraft();
  syncDraftMessage();
  folded.delete(msg.id);
  expanded.add(msg.id);
  selected = msg.id;
  focusReply = true;
  render();
  if (readWindow) popReaderReply(draft.id);
}

function messagePlain(m) {
  const body = String(m.body || "").trim();
  if (body) return body;
  if (m.bodyHtml) {
    const text = plainFromHtml(m.bodyHtml);
    if (text) return text;
  }
  return String(m.preview || "").trim();
}

function threadNotes(msg) {
  const blocks = messages
    .filter(m => m.thread === msg.thread && !m.draft)
    .sort((a, b) => (a.seq || 0) - (b.seq || 0))
    .map(m => {
      const head = [historyWhen(m), historyAddress(m.email, m.from)].filter(Boolean).join(" · ");
      const text = messagePlain(m);
      return [head, text].filter(Boolean).join("\n");
    })
    .filter(Boolean);
  return blocks.join("\n\n").slice(0, 30000);
}

function inviteAttendees(msg) {
  const own = ownAddresses();
  const seen = new Set();
  const people = [];
  const add = person => {
    const email = String(person && person.email || "").trim();
    const key = email.toLowerCase();
    if (!key || own.has(key) || seen.has(key)) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) return;
    seen.add(key);
    const name = String(person.name || "").trim();
    people.push({
      email,
      name: name && name.toLowerCase() !== key ? name : recipientLabel(email),
      status: "none"
    });
  };
  messages.filter(m => m.thread === msg.thread && !m.draft).sort((a, b) => (a.seq || 0) - (b.seq || 0)).forEach(m => {
    if (m.email) add({ email: m.email, name: m.from });
    partyPeople(m, "to").forEach(add);
    partyPeople(m, "cc").forEach(add);
  });
  return people;
}

function accountCalendarId(accountId) {
  const acct = accounts[accountId];
  if (!acct) return preferredCalendarId();
  const saved = activeDefaultCalendar();
  const savedOwner = saved && accountForCalendar(saved.id);
  if (saved && savedOwner && savedOwner[0] === accountId && !calendarReadOnly(saved.id)) return saved.id;
  const own = (acct.calendars || []).find(cal => cal.canEdit !== false);
  return own ? own.id : preferredCalendarId();
}

function startReplyWithInvite(msg) {
  captureReplyDraft();
  const slot = meetingFromThread(msg);
  openEventForm({
    title: slot.title,
    where: slot.where,
    day: slot.day,
    start: slot.start,
    end: slot.end,
    notes: threadNotes(msg),
    attendees: inviteAttendees(msg),
    calendar: accountCalendarId(msg.account)
  });
}

function startForward(msg) {
  captureReplyDraft();
  const draft = ensureDraftMessage(msg);
  const previous = replyDraft && replyDraft.msgId === msg.id ? replyDraft : null;
  const subject = actionSubject(msg, "forward", previous, draft);
  const files = previous && previous.compose === "forward"
    ? (previous.attachments || [])
    : messageFiles(msg).map(file => file.name);
  if (!(previous && previous.compose === "forward")) {
    if (msg.hasAttachment && !files.length) forwardFilesUnknown.add(msg.id);
    else forwardFilesUnknown.delete(msg.id);
  }
  draft.to = "";
  draft.toName = "";
  draft.cc = "";
  draft.bcc = "";
  draft.subject = subject;
  draft.attachments = files;
  draft.meeting = null;
  replyView = "reply";
  replyDraft = {
    draftId: draft.id,
    msgId: msg.id,
    to: "",
    cc: "",
    bcc: "",
    attachments: files,
    from: draft.account,
    subject,
    bodyHtml: draft.bodyHtml || "<p><br></p>",
    meeting: null,
    compose: "forward",
    staged: previous ? previous.staged || {} : (draft.staged || {}),
    serverDraftId: previous ? previous.serverDraftId || "" : (draft.serverDraftId || ""),
    serverDraftMode: previous ? previous.serverDraftMode || "" : (draft.serverDraftMode || "")
  };
  mirrorComposeDraft();
  syncDraftMessage();
  folded.delete(msg.id);
  expanded.add(msg.id);
  selected = msg.id;
  focusReply = true;
  render();
  if (readWindow) popReaderReply(draft.id);
}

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
  render();
  const today = flagDays(new Date()).today;
  const byAccount = new Map();
  list.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
  try {
    for (const [accountId, group] of byAccount) {
      const acct = accounts[accountId];
      const live = group.filter(serverMessage);
      if (isGoogleAccount(accountId)) {
        group.forEach(m => keepFlagLocal([m], m.flagged ? { due: m.due, note: m.flagNote } : null));
        if (live.length) pushMailAction(live, choice.status === "flagged" ? "flag" : "unflag", () => {}, rememberMessages(live));
        continue;
      }
      if (!live.length || !acct || !acct.email) continue;
      // The flag is sent whole, so messages with different due dates go apart.
      const byDue = new Map();
      live.forEach(m => { const k = choice.status === "flagged" ? (m.due || "") : ""; if (!byDue.has(k)) byDue.set(k, []); byDue.get(k).push(m); });
      for (const [due, ms] of byDue) {
        await tauriInvoke("set_flag", { email: acct.email, messageIds: ms.map(m => m.id), status: choice.status, start: today, due, zone: flagZone(), note: choice.note === undefined ? null : choice.note });
      }
    }
  } catch (err) {
    before.forEach(b => { b.m.flagged = b.flagged; b.m.due = b.due; b.m.flagNote = b.note; b.m.flagDone = b.done; });
    render();
    toast(String(err && err.message || err));
    return false;
  }
  const n = list.length === 1 ? "" : " " + list.length + " messages";
  if (choice.status === "complete") toast("Marked" + n + " complete");
  else if (choice.status === "notFlagged") toast("Flag cleared" + (n ? " on" + n : ""));
  else if (choice.note !== undefined && choice.due === undefined) toast(choice.note ? "Note saved" : "Note removed");
  else toast(list[0].due ? "Flagged" + n + ", due " + dueLabel(list[0].due) : "Flagged" + n);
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
    const done = value => { document.removeEventListener("keydown", onKey, true); layer.remove(); resolve(value); };
    function onKey(ev) { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(null); } }
    document.addEventListener("keydown", onKey, true);
    layer.querySelectorAll("[data-choose-dismiss]").forEach(el => { el.onclick = () => done(null); });
    layer.querySelector("form").addEventListener("submit", ev => {
      ev.preventDefault();
      if (/^\d{4}-\d{2}-\d{2}$/.test(input.value)) done(input.value);
      else input.focus();
    });
    input.focus();
  });
}

function toggleFlag(id) {
  const msg = messages.find(m => m.id === id);
  if (!msg) return;
  const prior = rememberMessages([msg]);
  msg.flagged = !msg.flagged;
  // A plain flag is sent bare, which takes Outlook's due date off too.
  msg.due = "";
  msg.flagDone = false;
  if (isGoogleAccount(msg.account)) keepFlagLocal([msg], null);
  toast(msg.flagged ? "Flagged" : "Flag removed");
  render();
  pushMailAction([msg], msg.flagged ? "flag" : "unflag", () => {
    msg.flagged = prior[0].flagged;
  }, prior);
}

function deleteListed(id, onlyOne) {
  const msg = messages.find(m => m.id === id);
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
  const pending = [];
  byAccount.forEach((group, accountId) => pending.push(moveConversation({ messages: group }, junkKey(accountId), "junk")));
  lastMove = { at: Date.now(), pending: Promise.all(pending), serverKind: "junk", items: list.map(message => ({ message, id: message.id, box: from.get(message) })) };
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
  const pending = [];
  byAccount.forEach((group, accountId) => pending.push(moveConversation({ messages: group }, junkKey(accountId), "phish")));
  lastMove = { at: Date.now(), pending: Promise.all(pending), serverKind: "phish", items: list.map(message => ({ message, id: message.id, box: from.get(message) })) };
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
  const pending = [];
  byAccount.forEach(group => pending.push(moveConversation({ messages: group }, "inbox", "notjunk")));
  lastMove = { at: Date.now(), pending: Promise.all(pending), serverKind: "notjunk", items: list.map(message => ({ message, id: message.id, box: from.get(message) })) };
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
      ["snooze", "Snooze", ""], ["flag", "Flag or unflag", ""], ["mark-unread", "Mark as unread", ""], ["move-to", "Move to a folder", "V"], ["print", "Print", "Ctrl+P"]]
      .forEach(([id, label, keys]) => { if (document.getElementById(id)) add(label + " this conversation", keys, press(id), "message mail"); });
  }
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
  popRoot.innerHTML = `<div class="backdrop" id="backdrop"></div>
    <div class="dialog command-bar" role="dialog" aria-modal="true" aria-label="Search or run a command">
      <input id="command-input" placeholder="Search, jump to a folder, or run a command" autocomplete="off" spellcheck="false" aria-label="Search or run a command" role="combobox" aria-controls="command-list" aria-expanded="true">
      <div class="move-list command-list" id="command-list" role="listbox" aria-label="Results"></div>
    </div>`;
  const list = popRoot.querySelector("#command-list");
  const input = popRoot.querySelector("#command-input");
  let shown = [];
  let at = 0;
  const highlight = () => {
    list.querySelectorAll("[data-command]").forEach(el => {
      const on = Number(el.dataset.command) === at;
      el.setAttribute("aria-selected", on ? "true" : "false");
      if (on) el.scrollIntoView({ block: "nearest" });
    });
  };
  const paint = () => {
    shown = commandBarResults(input.value);
    at = 0;
    let group = null;
    list.innerHTML = shown.map((item, i) => {
      const head = item.group !== group ? `<p class="move-group">${esc(item.group)}</p>` : "";
      group = item.group;
      const side = item.keys ? `<kbd class="meta">${esc(item.keys)}</kbd>` : item.meta ? `<span class="meta">${esc(item.meta)}</span>` : "";
      return head + `<button type="button" role="option" class="move-choice" data-command="${i}">${item.icon || ""}<span class="folder-name">${esc(item.label)}</span>${side}</button>`;
    }).join("");
    highlight();
  };
  const choose = (i) => {
    const item = shown[i];
    if (!item) return;
    closePop();
    item.run();
  };
  list.addEventListener("click", ev => {
    const btn = ev.target.closest("[data-command]");
    if (btn) choose(Number(btn.dataset.command));
  });
  input.addEventListener("input", paint);
  input.addEventListener("keydown", ev => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      if (!shown.length) return;
      at = (at + (ev.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      highlight();
    }
    if (ev.key === "Enter") { ev.preventDefault(); choose(at); }
    if (ev.key === "Escape") { ev.preventDefault(); closePop(); }
  });
  popRoot.querySelector("#backdrop").onclick = closePop;
  paint();
  input.focus();
}

function rowTargets(id, child) {
  const msg = messages.find(m => m.id === id);
  if (!msg) return [];
  if (child) return [msg];
  return messages.filter(m => m.thread === msg.thread && messageBox(m) === messageBox(msg) && m.account === msg.account);
}

function moveConversation(conv, next, serverKind) {
  const prior = rememberMessages(conv.messages);
  const fromBox = new Map(conv.messages.map(m => [m, messageBox(m)]));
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
  if (replyDraft && conv.messages.some(m => m.id === replyDraft.draftId)) replyDraft = null;
  stopPendingTimerIfIdle();
  selected = conversations()[0]?.latest.id || null;
  expanded.clear();
      folded.clear();
  render();
  const kind = serverKind || (next === "trash" || next === "archive" || next === "inbox" ? next : "move");
  const owner = conv.messages[0] && accounts[conv.messages[0].account];
  const folder = owner && (owner.liveFolders || []).find(item => item.key === next);
  const moving = conv.messages.slice();
  const pending = pushMailAction(conv.messages, kind, () => {
    prior.forEach(item => {
      const msg = messages.find(m => m.id === item.id);
      if (!msg) return;
      msg.box = item.box;
      msg.previousBox = item.previousBox;
      msg.unread = item.unread;
    });
  }, prior, kind === "move" || kind === "junk" || kind === "phish" ? { id: folder ? folder.id : (kind === "junk" || kind === "phish" ? "" : next), key: next } : null);
  if (!undoing) {
    lastMove = { at: Date.now(), pending, serverKind: kind, items: moving.map(message => ({ message, id: message.id, box: fromBox.get(message) || "inbox" })) };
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
  const draft = id && messages.find(m => m.id === id);
  replyDraft = null;
  replyView = "reply";
  if (draft) {
    draft.previousBox = "drafts";
    draft.box = "trash";
    if (selected === id) selected = (conversations()[0] && conversations()[0].latest.id) || null;
  }
  render();
  toast("Draft discarded");
}

function replyTabsHtml(conv, msg) {
  const messageLabel = conv.topic || (msg && msg.subject) || "Message";
  const forwarding = replyDraft && replyDraft.compose === "forward";
  const replyLabel = (replyDraft && replyDraft.subject) || (forwarding ? "Forward" : "Reply");
  const onReply = replyView !== "message";
  const mailIcon = `<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 6.2h13.6v9.2H3.2V6.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M3.6 6.6L10 11.4l6.4-4.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  const replyMark = forwarding
    ? `<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5.4L16.4 9.6 12 13.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.6 9.6H8.4A4.4 4.4 0 004 14V16.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`
    : `<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5.4L3.6 9.6 8 13.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.4 9.6h7.2a4.4 4.4 0 014.4 4.4V16.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  const close = `<button type="button" class="read-tab-x" data-reply-close title="Close" aria-label="${forwarding ? "Close forward" : "Close reply"}"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3L3 9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>`;
  const tab = (id, label, icon, on, extra) => `<div class="read-tab${on ? " on" : ""}" role="tab" aria-selected="${on ? "true" : "false"}">
      <button type="button" class="read-tab-main" data-reply-tab="${id}">${icon}<span class="read-tab-label">${esc(label)}</span></button>
      ${extra || ""}
    </div>`;
  return `<div class="read-tabs" role="tablist" aria-label="Open items">${tab("message", messageLabel, mailIcon, !onReply)}${tab("reply", replyLabel, replyMark, onReply, close)}</div>`;
}

function bindReplyTabs() {
  reading.querySelectorAll("[data-reply-tab]").forEach(btn => {
    btn.onclick = () => {
      const next = btn.dataset.replyTab === "message" ? "message" : "reply";
      if (next === replyView) return;
      captureReplyDraft();
      replyView = next;
      if (next === "reply") focusReply = true;
      render();
    };
  });
  reading.querySelectorAll("[data-reply-close]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      confirmDiscard(() => discardInlineReply());
    };
  });
}

function composeDraftStamp(draft) {
  if (!draft) return "";
  const files = (draft.attachments || []).map(item => typeof item === "string" ? item : ((item && item.name) || "")).join(",");
  return [
    draft.msgId || "", draft.draftId || "", draft.from || "", draft.to || "", draft.cc || "", draft.bcc || "",
    draft.subject || "", stampText(draft.bodyHtml), files, draft.compose || "", draft.meeting ? "1" : ""
  ].join("\t");
}

function messagePaintStamp(m, open) {
  const files = messageFiles(m).map(file => [file.id, file.name, file.size].join(":")).join(",");
  const images = inlineImagesFor.get(m.id);
  const invite = m.liveInvite;
  const meeting = m.meeting;
  const acct = accounts[m.account];
  return [
    m.id,
    open ? "1" : "0",
    m.unread ? "1" : "0",
    m.flagged ? "1" : "0",
    m.needsBody ? "1" : "0",
    m.subject || "",
    m.from || "",
    m.email || "",
    m.preview || "",
    m.importance || "",
    (m.categories || []).join(","),
    files,
    stampText(m.bodyHtml),
    allowRemoteFor(m) ? "1" : "0",
    // Adding the sender's domain to Safe senders changes only this, and the
    // redraw is what starts the sender check that lets the pictures in.
    trustedByFrom(m) ? "1" : "0",
    senderState(m),
    lightView.has(m.id) ? "1" : "0",
    images && images.list ? String(images.list.length) : "0",
    unsubscribeFor.get(m.id) ? "1" : "0",
    meeting ? [meeting.title || "", meeting.when || "", meeting.where || ""].join(":") : "",
    invite ? [invite.response || "", invite.cancelled ? "1" : "0", invite.organizer ? "1" : "0", invite.eventId || "", invite.proposedStart || "", invite.proposalTaken ? "1" : "0", invite.start || ""].join(":") : "",
    acct ? acct.name : ""
  ].join("\t");
}

function readingThreadKey(conv, ordered, openMessage, where, held, showReply, showDraftCard, folderDraft) {
  const lines = [
    "thread",
    view,
    conv.id,
    selected || "",
    box,
    signatureDark() ? "1" : "0",
    document.documentElement.dataset.theme || "",
    readSize,
    where,
    held ? held.id : "",
    stampText(askAnswer),
    showReply ? "1" : "0",
    showDraftCard ? "1" : "0",
    folderDraft ? folderDraft.id : "",
    replyView || "",
    (showReply || showDraftCard || folderDraft) ? composeDraftStamp(replyDraft) : "",
    // The commands chosen for the toolbar (#202).
    [...toolbarChoice()].join(",")
  ];
  (folderDraft ? conv.messages : ordered).forEach(m => lines.push(messagePaintStamp(m, folderDraft ? true : openMessage(m))));
  return lines.join("\n");
}

function warmOpenReading(conv, ordered, openMessage, folderDraft, showDraftCard, threadDraft) {
  if (conv && !folderDraft) loadThread(conv);
  (ordered || []).forEach(m => {
    if (!openMessage(m)) return;
    ensureMessageFiles(m);
    ensureFlagNote(m);
    ensureInvite(m);
    ensureUnsubscribe(m);
    ensureInlineImages(m);
    if (m.needsBody) ensureMessageBody(m);
  });
  if (revealReading) {
    revealReading = false;
    const draftIsHead = !!(threadDraft && threadHead(conv).id === threadDraft.id);
    if (showDraftCard && threadDraft && (selected === threadDraft.id || (draftIsHead && selected === conv.latest.id))) revealThreadDraft();
    else revealSelectedMessage();
  }
  bindAskCard();
}

function renderReading() {
  hidePartyCard();
  captureReplyDraft();
  capturePaneCompose();
  if (view === "mail" && picked.size > 1 && !paneCompose) {
    const key = "bulk\n" + [...picked].sort().join("\n");
    if (reading.dataset.paint === key) return;
    reading.innerHTML = bulkPanelHtml();
    bindBulkPanel();
    reading.dataset.paint = key;
    return;
  }
  if (paneCompose && view === "mail" && (!paneCompose.from || accountInProfile(fromAccountId(paneCompose.from) || paneCompose.from))) {
    const key = "compose\n" + composeDraftStamp(paneCompose);
    if (reading.dataset.paint === key) return;
    paintPaneCompose();
    reading.dataset.paint = key;
    return;
  }
  const conv = conversationFor(selected);
  if (!conv) {
    // The empty pane's own lines (unread count, the next meeting and its
    // Join) are part of the stamp, so a change to them repaints.
    const emptyHtml = askAnswer || syncNote ? "" : emptyReadingHtml();
    const key = "empty\n" + stampText(askAnswer) + "\n" + (syncNote || "") + "\n" + emptyHtml;
    if (reading.dataset.paint === key) {
      bindAskCard();
      return;
    }
    reading.innerHTML = askAnswer
      ? `<div class="read-body">${askCardHtml()}</div>`
      : (syncNote ? `<div class="empty">${esc(syncNote)}</div>` : emptyHtml);
    bindAskCard();
    reading.dataset.paint = key;
    return;
  }
  const folderDraft = box === "drafts" && conv.latest.draft ? conv.latest : null;
  const threadDraft = folderDraft ? null : sameThreadDraft(conv);
  const shownDraft = folderDraft || threadDraft;
  if (shownDraft && shownDraft.needsBody) ensureMessageBody(shownDraft);
  // Your replies from Sent Items show in the thread too, and can be
  // answered or forwarded from their own card (2026-11-21: Forward on one
  // did nothing, because only conv.messages was searched).
  const answerable = conv.messages.concat(threadElsewhere(conv));
  const answering = replyDraft && answerable.some(m => m.id === replyDraft.msgId) && (!shownDraft || replyDraft.draftId !== shownDraft.id);
  if (shownDraft && !answering && (!replyDraft || replyDraft.draftId !== shownDraft.id)) {
    replyDraft = draftState(shownDraft);
  }
  const usingDraft = !!(shownDraft && replyDraft && replyDraft.draftId === shownDraft.id);
  const replyMsg = !folderDraft && replyDraft && answerable.find(m => m.id === replyDraft.msgId);
  const showReply = !!replyMsg && replyView !== "message";
  const showDraftCard = usingDraft && !replyMsg && !folderDraft;
  const shown = folderDraft ? conv.messages : threadShown(conv);
  const ordered = folderDraft ? [] : shown.slice().reverse();
  const replyOrder = replyMsg ? [replyMsg, ...ordered.filter(m => m.id !== replyMsg.id)] : ordered;
  const many = ordered.length > 1;
  const newest = shown.filter(m => !m.draft).pop() || conv.latest;
  const openMessage = (m) => !folded.has(m.id) && (m.id === conv.latest.id || m.id === newest.id || m.id === selected || expanded.has(m.id) || (replyMsg && replyMsg.id === m.id));
  const where = messageBox(conv.latest);
  const held = conv.latest.pendingSend ? conv.latest : null;
  const paintKey = readingThreadKey(conv, ordered, openMessage, where, held, showReply, showDraftCard, folderDraft);
  if (reading.dataset.paint === paintKey) {
    warmOpenReading(conv, ordered, openMessage, folderDraft, showDraftCard, threadDraft);
    return;
  }
  const forwarding = !!(replyDraft && replyDraft.compose === "forward");
  const composeKind = usingDraft && shownDraft && !shownDraft.replyTo ? "new" : "reply";
  const composer = (folderDraft || replyMsg || showDraftCard) ? composeMarkup({
    mode: "inline",
    title: replyMsg ? (forwarding ? "Forward" : "Reply to " + replyMsg.from) : "",
    msgId: replyDraft.msgId,
    fromId: replyDraft.from,
    to: replyDraft.to,
    cc: replyDraft.cc,
    bcc: replyDraft.bcc,
    attachments: replyDraft.attachments,
    subject: replyDraft.subject,
    bodyHtml: replyDraft.bodyHtml,
    meeting: replyDraft.meeting,
    kind: composeKind,
    hideAddress: !!replyMsg && !forwarding,
    includeHistory: showReply || !replyMsg,
    openHistory: true,
    bare: !!replyMsg
  }) : "";
  const threadBlocks = replyOrder.map(m => {
    if (showDraftCard && threadDraft && m.id === threadDraft.id) {
      return `<div class="thread-draft" data-draft="${esc(m.id)}"><div class="thread-draft-label">Draft</div>${composer}</div>`;
    }
    // The toolbar answers the newest message; only earlier ones carry their
    // own reply arrows (2.0, #140), shown when the pointer is over them.
    return messageBlock(m, openMessage(m), many, !!conv.latest && m.id === conv.latest.id);
  }).join("");
  const icon = (id, label, path) => `<button class="icon-btn" type="button" id="${id}" title="${label}" aria-label="${label}">${path}</button>`;
  const readIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2.8 8.2L10 13l7.2-4.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M3.2 7.6V15h13.6V7.6L10 3.2 3.2 7.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  const unreadIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="5" width="14" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3.8 6.2L10 11l6.2-4.8" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="15.2" cy="5.2" r="2.1" fill="var(--blue)" stroke="none"/></svg>`;
  const archiveIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 4.5h13.6v2.8H3.2V4.5zM4.4 7.3V15.5h11.2V7.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 11.2h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  const deleteIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6.5h11M8 6.4V4.8h4v1.6M7.2 6.5l.5 8.8h4.6l.5-8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const flagIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.2v13.4M6 4h8l-2.2 3.2L14 10.4H6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  const restoreIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5.5H4.2V2.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.6 6a6 6 0 11.4 6.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  const tagIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.6 4.6v4.6l7 7 5.2-5.2-7-7H4.4a.8.8 0 0 0-.8.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="7" cy="7.2" r="1.1" fill="currentColor"/></svg>`;
  const snoozeIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10.8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8.2 8.6h3.6l-3.6 4.2h3.6M4.4 3.6 2.8 5.2M15.6 3.6l1.6 1.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const sweepIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M13.6 2.8 9.4 9.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M7.2 9.2l4.4 2.6-1.9 4.6c-.2.4-.6.6-1 .4L4 14.2c-.4-.2-.5-.7-.2-1l3.4-4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 13.6l1.6-1.8M8.2 15.2l1-2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
  const moveIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2.8 5.3c0-.6.4-1 1-1h3.6l1.5 1.6h7.3c.6 0 1 .4 1 1v8c0 .6-.4 1-1 1H3.8c-.6 0-1-.4-1-1V5.3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.5 11h5M10.8 8.8 13 11l-2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const phishIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2l7 12.6H3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10 8.2v3.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10" cy="13.9" r=".9" fill="currentColor"/></svg>`;
  const junkIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.6 14.4l8.8-8.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  const inboxIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 11.2h14l-1.8 4.6H4.8L3 11.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10 3.2v7M7.4 7.6L10 10.2l2.6-2.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const printIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 7.2V3.2h8v4M6 13.6H4a1 1 0 0 1-1-1V8.2a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v4.4a1 1 0 0 1-1 1h-2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 11.2h8v5.6H6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  const clipIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M13.6 6.2 7.9 11.9a1.6 1.6 0 0 0 2.3 2.3l5.9-5.9a3 3 0 0 0-4.3-4.3l-6 6a4.4 4.4 0 0 0 6.2 6.2l5.2-5.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  // While you write a reply the paperclip would read as yours; it lists
  // the thread's files, so it waits until you are reading again.
  const fileTotal = folderDraft || showReply ? 0 : shown.reduce((n, m) => n + (messageFiles(m).length || (m.hasAttachment ? 1 : 0)), 0);
  const fileBtn = fileTotal ? `<button class="icon-btn files-btn" type="button" id="thread-files" title="Attachments (${fileTotal})" aria-label="Attachments (${fileTotal})" aria-haspopup="menu">${clipIcon}<span class="files-count">${fileTotal}</span></button>` : "";
  // The reading window only reads: moving, flagging or deleting belongs to
  // the main window, whose list would otherwise go stale.
  // Fourteen bare icons made every action a guess. The ones used all day
  // carry a word; the rest keep their icon and word under More, so each
  // still has one place and the same id.
  const tool = (id, label, path, text) => `<button class="icon-btn tool-btn" type="button" id="${id}" title="${label}" aria-label="${label}">${path}<span class="tool-label">${text || label}</span></button>`;
  const item = (id, label, path) => `<button class="icon-btn more-item" type="button" role="menuitem" id="${id}" title="${label}" aria-label="${label}">${path}<span class="tool-label">${label}</span></button>`;
  const sep = `<span class="tool-sep" aria-hidden="true"></span>`;
  const moreIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.500" cy="10" r="1.300" fill="currentColor"/><circle cx="10" cy="10" r="1.300" fill="currentColor"/><circle cx="15.500" cy="10" r="1.300" fill="currentColor"/></svg>`;
  const more = (items) => items.trim() ? `<span class="tool-more">
          <button class="icon-btn tool-btn" type="button" id="more-actions" title="More actions" aria-label="More actions" aria-haspopup="menu" aria-expanded="false" aria-controls="more-menu">${moreIcon}<span class="tool-label">More</span></button>
          <span class="more-menu" id="more-menu" role="menu" aria-label="More actions" hidden>${items}</span>
        </span>` : "";
  // Reply all earns its place on the bar only when there is someone else to
  // answer; otherwise it waits under More.
  const head = conv.latest;
  const others = head ? parseAddresses([head.to, addressText(head.cc)].join(";")).filter(email => !ownAddresses().has(email.toLowerCase())).length : 0;
  const wideReply = others > 0;
  const tools = readWindow
    ? `${tool("reply", "Reply", replyIcon)}
        ${tool("reply-all", "Reply all", replyAllIcon)}
        ${tool("forward", "Forward", forwardIcon)}
        ${fileBtn}
        ${icon("print", "Print (Ctrl+P)", printIcon)}`
    : (folderDraft || held)
    ? tool("delete", "Delete", deleteIcon)
    : (() => {
        // Which commands sit on the bar is yours to choose (#202); the rest
        // wait under More, in this order. Restore, Move to inbox and Not
        // junk belong to their folder and always show there.
        const onBar = toolbarChoice();
        const filing = where !== "drafts" && where !== "outbox";
        const cmds = [
          { id: "reply-all", label: "Reply all", icon: replyAllIcon, when: true, group: "reply", bar: wideReply || onBar.has("reply-all") },
          { id: "forward", label: "Forward", icon: forwardIcon, when: true, group: "reply", bar: onBar.has("forward") },
          { id: "restore", label: "Restore", icon: restoreIcon, when: where === "trash", bar: true },
          { id: "to-inbox", label: "Move to inbox", icon: inboxIcon, when: where === "archive", bar: true },
          { id: "not-junk", label: "Not junk", icon: inboxIcon, when: folderKind(where, conv.latest.account) === "junk", bar: true },
          { id: "archive", label: "Archive", icon: archiveIcon, when: where !== "trash" && where !== "archive" },
          { id: "delete", label: "Delete", icon: deleteIcon, when: where !== "trash" },
          { id: "snooze", label: "Snooze", icon: snoozeIcon, when: where === "inbox" || where === "archive" },
          { id: "reply-invite", label: "Reply with invite", icon: replyInviteIcon, when: true },
          { id: "mark-read", label: "Mark as read", icon: readIcon, when: true },
          { id: "mark-unread", label: "Mark as unread", icon: unreadIcon, when: true },
          { id: "flag", label: "Flag", icon: flagIcon, when: true },
          { id: "flag-options", label: "Flag with a date or note…", icon: flagIcon, when: true, bar: false },
          { id: "move-to", label: "Move to…", icon: moveIcon, when: filing },
          { id: "categorize", label: "Categorize", icon: tagIcon, when: filing && !isGoogleAccount(conv.latest.account) },
          { id: "sweep", label: "Sweep…", icon: sweepIcon, when: !!sweepSource(conv.messages.filter(m => messageBox(m) === where)) },
          { id: "report-junk", label: "Report junk", icon: junkIcon, when: conv.messages.some(canReportJunk) },
          { id: "report-phish", label: "Report phishing", icon: phishIcon, when: conv.messages.some(canReportPhish) },
          { id: "print", label: "Print (Ctrl+P)", text: "Print", icon: printIcon, when: true }
        ].filter(c => c.when).map(c => Object.assign(c, { bar: c.bar === undefined ? onBar.has(c.id) : c.bar }));
        const barred = group => cmds.filter(c => c.bar && (c.group || "act") === group).map(c => tool(c.id, c.label, c.icon, c.text)).join("");
        return `${tool("reply", "Reply", replyIcon)}
        ${barred("reply")}
        ${sep}
        ${barred("act")}
        ${fileBtn ? sep + fileBtn : ""}
        ${sep}
        ${more(cmds.filter(c => !c.bar).map(c => item(c.id, c.label, c.icon)).join("") + `<span class="menu-rule" aria-hidden="true"></span><button class="icon-btn more-item" type="button" role="menuitem" id="customise-toolbar"><span class="tool-label">Customise toolbar…</span></button>`)}`;
      })();
  const subjectLine = conv.topic;
  const threadCount = shown.length;
  reading.innerHTML = `
    <div class="read-head">
      <div class="toolbar">${tools}</div>
    </div>
    <div class="read-subject">
      <button class="icon-btn close-message" type="button" id="close-message" title="Close (Esc)" aria-label="Close message"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
      <h2>${esc(subjectLine)}${!folderDraft && threadCount > 1 ? `<span class="thread-meta">${threadCount} messages</span>` : ""}</h2>
    </div>
    <div class="read-body${showReply ? " reply-pane" : ""}">
      ${askCardHtml()}
      ${held ? pendingHoldHtml(held) : ""}
      ${showReply ? composer : ""}
      ${folderDraft ? composer : (showReply ? "" : `<div class="thread">${threadBlocks}</div>`)}
    </div>
    ${replyMsg ? replyTabsHtml(conv, replyMsg) : ""}
  `;
  const closeBtn = document.getElementById("close-message");
  if (closeBtn) closeBtn.onclick = () => (readWindow ? closeComposeWindow() : backToList());
  bindMoreActions();
  if (!folderDraft) loadThread(conv);
  if ((folderDraft || showReply || showDraftCard) && reading.querySelector("#compose-form")) bindCompose(reading, { mode: "inline", kind: composeKind, draft: replyDraft });
  if (replyMsg) bindReplyTabs();
  const undo = document.getElementById("undo-send");
  if (undo && held) undo.onclick = () => undoPending(held.id);
  const retry = document.getElementById("retry-send");
  if (retry && held) retry.onclick = () => retryPending(held.id);
  if (focusReply) {
    focusReply = false;
    const forwardTo = replyDraft && replyDraft.compose === "forward" ? document.getElementById("compose-to") : null;
    if (forwardTo) {
      forwardTo.focus();
      const pane = forwardTo.closest(".read-body");
      if (pane) pane.scrollTop = 0;
    }
    const body = document.getElementById("compose-body");
    if (!forwardTo && body) {
      const write = body.querySelector(".body-write") || body;
      body.focus();
      const range = document.createRange();
      range.selectNodeContents(write);
      range.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const pane = body.closest(".read-body");
      if (pane) pane.scrollTop = 0;
      const canvas = body.closest(".compose-canvas");
      if (canvas) canvas.scrollTop = 0;
    }
  }
  const reply = document.getElementById("reply");
  const replyAll = document.getElementById("reply-all");
  const archive = document.getElementById("archive");
  const flag = document.getElementById("flag");
  const replyTarget = conv.messages.find(m => m.id === selected) || conv.latest;
  if (reply) reply.onclick = () => startReply(replyTarget, false);
  if (replyAll) replyAll.onclick = () => startReply(replyTarget, true);
  const replyInvite = document.getElementById("reply-invite");
  if (replyInvite) replyInvite.onclick = () => startReplyWithInvite(replyTarget);
  const forward = document.getElementById("forward");
  if (forward) forward.onclick = () => startForward(replyTarget);
  const print = document.getElementById("print");
  if (print) print.onclick = () => printMessage(replyTarget);
  reading.querySelectorAll("[data-party]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(item => item.id === btn.dataset.party);
      if (msg) showPartyCard(msg, btn);
    };
  });
  reading.querySelectorAll("[data-person]").forEach(btn => {
    btn.onclick = () => {
      // People is in the main window.
      if (readWindow) return;
      selectedContact = btn.dataset.person;
      contactAccount = "all";
      document.body.dataset.open = "1";
      setView("people");
    };
  });
  reading.querySelectorAll("[data-fold]").forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.fold;
      folded.delete(id);
      expanded.add(id);
      selected = id;
      revealReading = true;
      const msg = messages.find(m => m.id === id);
      shownInPane(msg ? [msg] : []);
    };
  });
  reading.querySelectorAll("[data-collapse]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      folded.add(btn.dataset.collapse);
      expanded.delete(btn.dataset.collapse);
      renderReading();
    };
  });
  reading.querySelectorAll("[data-pick]").forEach(card => {
    card.addEventListener("click", (ev) => {
      if (ev.target.closest("a, button, input, textarea, select, .html-body")) return;
      if (selected === card.dataset.pick) return;
      selected = card.dataset.pick;
      revealReading = true;
      const msg = messages.find(m => m.id === selected);
      shownInPane(msg ? [msg] : []);
    });
  });
  reading.querySelectorAll("[data-show-remote]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      shownRemote.add(btn.dataset.showRemote);
      renderReading();
    };
  });
  reading.querySelectorAll("[data-trust-sender]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(item => item.id === btn.dataset.trustSender);
      const domain = msg && organisationalDomain(msg.email);
      if (!domain || !addSafeSender(domain)) return;
      toast("Added " + domain + " to Safe senders");
      renderReading();
    };
  });
  reading.querySelectorAll("[data-open-mail-file]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.fileMsg);
      if (!msg) return;
      openAttachment(msg, {
        id: btn.dataset.fileId || "",
        name: btn.dataset.fileName || "",
        unknown: btn.dataset.fileUnknown === "1"
      });
    };
  });
  reading.querySelectorAll("[data-download-pick]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.downloadPick);
      if (msg) openDownloadPicker(msg);
    };
  });
  reading.querySelectorAll("[data-light-view]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.lightView;
      if (lightView.has(id)) lightView.delete(id); else lightView.add(id);
      renderReading();
    };
  });
  reading.querySelectorAll("[data-unsubscribe]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.unsubscribe);
      if (msg) unsubscribeFrom(msg);
    };
  });
  reading.querySelectorAll("[data-download-all]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.downloadAll);
      if (msg) startDownloadAll(msg);
    };
  });
  reading.querySelectorAll("[data-reply]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.reply);
      if (msg) startReply(msg, false);
    };
  });
  reading.querySelectorAll("[data-reply-all]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.replyAll);
      if (msg) startReply(msg, true);
    };
  });
  reading.querySelectorAll("[data-forward]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.forward);
      if (msg) startForward(msg);
    };
  });
  const trash = document.getElementById("delete");
  const restore = document.getElementById("restore");
  const toInbox = document.getElementById("to-inbox");
  if (archive) archive.onclick = () => { moveConversation(conv, "archive"); toastMove("Archived"); };
  if (trash) trash.onclick = () => { moveConversation(conv, "trash"); toastMove("Moved to Trash"); };
  if (restore) restore.onclick = () => moveToInbox(conv.messages);
  if (toInbox) toInbox.onclick = () => moveToInbox(conv.messages);
  const reportBtn = document.getElementById("report-junk");
  if (reportBtn) reportBtn.onclick = () => reportJunk(conv.messages);
  const phishBtn = document.getElementById("report-phish");
  if (phishBtn) phishBtn.onclick = () => reportPhish(conv.messages);
  const notJunkBtn = document.getElementById("not-junk");
  if (notJunkBtn) notJunkBtn.onclick = () => notJunk(conv.messages);
  const filesBtn = document.getElementById("thread-files");
  if (filesBtn) filesBtn.onclick = () => { const r = filesBtn.getBoundingClientRect(); showFilesMenu(r.left, r.bottom + 4, threadShown(conv)); };
  const catBtn = document.getElementById("categorize");
  if (catBtn) catBtn.onclick = () => { const r = catBtn.getBoundingClientRect(); showCategoryMenu(r.left, r.bottom + 4, conv.messages.filter(m => messageBox(m) === where)); };
  const sweepBtn = document.getElementById("sweep");
  if (sweepBtn) sweepBtn.onclick = () => sweep(sweepSource(conv.messages.filter(m => messageBox(m) === where)));
  const snoozeBtn = document.getElementById("snooze");
  if (snoozeBtn) snoozeBtn.onclick = () => snoozeMessages(conv.messages.filter(m => messageBox(m) === where));
  const moveTo = document.getElementById("move-to");
  if (moveTo) moveTo.onclick = () => showMoveDialog(conv.messages.filter(m => messageBox(m) === where));
  const markReadBtn = document.getElementById("mark-read");
  const markUnreadBtn = document.getElementById("mark-unread");
  if (markReadBtn) markReadBtn.onclick = () => markRead(selected, true);
  if (markUnreadBtn) markUnreadBtn.onclick = () => markUnread(selected);
  if (flag) {
    const msg = messages.find(m => m.id === selected) || conv.latest;
    flag.setAttribute("aria-pressed", msg && msg.flagged ? "true" : "false");
    flag.onclick = () => { if (msg) toggleFlag(msg.id); };
  }
  const flagOptions = document.getElementById("flag-options");
  if (flagOptions) flagOptions.onclick = (ev) => {
    const msg = messages.find(m => m.id === selected) || conv.latest;
    const r = flagOptions.getBoundingClientRect();
    ev.stopPropagation();
    closeMoreActions();
    if (msg) setTimeout(() => showFlagMenu(r.left, r.bottom + 4, [msg]), 0);
  };
  reading.querySelectorAll("[data-flag-menu]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messages.find(m => m.id === btn.dataset.flagMenu);
      const r = btn.getBoundingClientRect();
      if (msg) setTimeout(() => showFlagMenu(r.left, r.bottom + 4, [msg]), 0);
    };
  });
  reading.querySelectorAll("[data-flag-complete]").forEach(btn => {
    btn.onclick = () => { const msg = messages.find(m => m.id === btn.dataset.flagComplete); if (msg) setFlag([msg], { status: "complete" }); };
  });
  reading.querySelectorAll("[data-clash-day]").forEach(btn => {
    btn.onclick = () => {
      calFocus = dateFromDay(Number(btn.dataset.clashDay));
      setView("calendar");
      refreshLiveCalendar();
    };
  });
  reading.querySelectorAll("[data-propose]").forEach(btn => {
    btn.onclick = () => {
      const msg = messages.find(m => m.id === btn.dataset.propose);
      if (msg && msg.liveInvite) proposeTimeForInvite(msg);
    };
  });
  reading.querySelectorAll("[data-accept-proposal]").forEach(btn => {
    btn.onclick = () => {
      const msg = messages.find(m => m.id === btn.dataset.acceptProposal);
      if (msg && msg.liveInvite) acceptProposal(msg);
    };
  });
  reading.querySelectorAll("[data-proposal-day]").forEach(btn => {
    btn.onclick = () => {
      focusCalendarOn(dateFromDay(Number(btn.dataset.proposalDay)));
      setView("calendar");
      refreshLiveCalendar();
    };
  });
  reading.querySelectorAll("[data-rsvp]").forEach(btn => {
    btn.onclick = () => {
      const group = btn.closest("[data-rsvp-msg]");
      const msg = group ? messages.find(m => m.id === group.dataset.rsvpMsg) : null;
      if (msg && msg.liveInvite) {
        btn.closest(".rsvp").querySelectorAll("button").forEach(b => { b.disabled = true; });
        answerInviteMessage(msg, btn.dataset.rsvp).finally(() => { if (view === "mail") renderReading(); });
        return;
      }
      const ev = events.find(e => e.id === "pipeline");
      if (ev) applyEventResponse(ev, btn.dataset.rsvp);
      else rsvp = btn.dataset.rsvp;
      toast(label(btn.dataset.rsvp) + " · Pipeline review");
      render();
    };
  });
  fitWideMail(reading);
  reading.dataset.paint = paintKey;
  warmOpenReading(conv, ordered, openMessage, folderDraft, showDraftCard, threadDraft);
}

function revealThreadDraft() {
  const body = reading.querySelector(".read-body");
  const card = body && body.querySelector(".thread-draft");
  if (!body || !card) return;
  const top = card.getBoundingClientRect().top - body.getBoundingClientRect().top;
  if (top >= -1 && top <= 20) return;
  body.scrollTop += top - 8;
}

function revealSelectedMessage() {
  const body = reading.querySelector(".read-body");
  if (!body || !selected) return;
  const card = [...body.querySelectorAll("[data-pick], [data-fold]")].find(el => (el.dataset.pick || el.dataset.fold) === selected);
  if (!card) return;
  const nearTop = () => {
    const top = card.getBoundingClientRect().top - body.getBoundingClientRect().top;
    return top >= -1 && top <= 20;
  };
  if (nearTop()) return;
  const thread = body.querySelector(".thread");
  if (thread) {
    const room = body.clientHeight - Math.min(card.offsetHeight, body.clientHeight) - 16;
    if (room > 0) thread.style.paddingBottom = room + "px";
  }
  const top = card.getBoundingClientRect().top - body.getBoundingClientRect().top;
  body.scrollTop += top - 8;
}

const filesLoaded = new Set();
const filesLoading = new Set();

function downloadableFiles(msg) {
  return messageFiles(msg).filter(file => file && file.name && !file.unknown);
}

function toastDownloadUnavailable(msg) {
  toast(serverMessage(msg) ? "That attachment could not be downloaded from here." : "This sample file is not on this computer.");
}

function openDownloadPicker(msg) {
  const files = downloadableFiles(msg);
  if (!files.length) {
    toastDownloadUnavailable(msg);
    return;
  }
  popRoot.innerHTML = `
    <div class="backdrop dim" id="backdrop"></div>
    <form class="dialog" id="download-dialog" role="dialog" aria-modal="true" aria-label="Download attachments">
      <h2>Download</h2>
      <p class="dialog-note">Select the attachments to download.</p>
      <ul class="download-list">
        ${files.map((file, index) => `<li><label><input type="checkbox" data-download-file="${index}" checked>${fileTypeMark(file)}<span class="file-copy"><span class="file-name">${esc(file.name)}</span>${fileSizeLabel(file.size) ? `<span class="file-size">${esc(fileSizeLabel(file.size))}</span>` : ""}</span></label></li>`).join("")}
      </ul>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="cancel">Cancel</button>
        <button class="primary" type="submit" id="download-go">Download</button>
      </div>
    </form>`;
  const form = document.getElementById("download-dialog");
  const go = document.getElementById("download-go");
  const sync = () => {
    go.disabled = ![...form.querySelectorAll("[data-download-file]")].some(box => box.checked);
  };
  form.querySelectorAll("[data-download-file]").forEach(box => { box.onchange = sync; });
  document.getElementById("backdrop").onclick = closePop;
  popRoot.querySelector("#cancel").onclick = closePop;
  form.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    closePop();
  });
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const chosen = [...form.querySelectorAll("[data-download-file]")]
      .filter(box => box.checked)
      .map(box => files[Number(box.dataset.downloadFile)])
      .filter(Boolean);
    closePop();
    if (!chosen.length) {
      toast("Select an attachment.");
      return;
    }
    saveChosenAttachments(msg, chosen);
  };
  go.focus();
}

function startDownloadAll(msg) {
  const files = downloadableFiles(msg);
  if (!files.length) {
    toastDownloadUnavailable(msg);
    return;
  }
  saveChosenAttachments(msg, files);
}

async function saveChosenAttachments(msg, files) {
  const fromFile = !!(msg && msg.mailFile);
  if ((!fromFile && !serverMessage(msg)) || files.some(file => !file.id)) {
    toastDownloadUnavailable(msg);
    return;
  }
  const email = String((accounts[msg.account] && accounts[msg.account].email) || "");
  let directory = "";
  try {
    directory = await tauriInvoke("pick_download_folder");
  } catch (err) {
    toast(String(err && err.message || err || "The folder picker could not be opened."));
    return;
  }
  if (!directory) return;
  try {
    const named = files.map(file => ({ id: file.id, name: file.name }));
    const count = fromFile
      ? await tauriInvoke("save_mail_files", { directory, files: named })
      : await tauriInvoke("save_attachments", { email, messageId: msg.id, message_id: msg.id, directory, files: named });
    const n = Number(count) || files.length;
    toast(n === 1 ? "Downloaded 1 attachment." : "Downloaded " + n + " attachments.");
  } catch (err) {
    toast(String(err && err.message || err || "That attachment could not be downloaded."));
  }
}

// ---- The attachment viewer (2026-10-23): PDFs and pictures open here,
// as in Outlook, with Download and Open in another app. pdf.js is vendored
// (vendor/pdfjs) and given the bytes, so it fetches nothing. The PDF's own
// words are drawn on top of the page, transparent, so they can be
// highlighted and copied.
function previewable(file) {
  const name = String(file && file.name || "").toLowerCase();
  const type = String(file && (file.type || file.contentType) || "").toLowerCase();
  return /\.(pdf|png|jpe?g|gif|webp)$/.test(name) || type === "application/pdf" || /^image\/(png|jpe?g|gif|webp)$/.test(type);
}

let viewerSerial = 0;
let pdfLib = null;
let viewerDoc = null;
let viewerBlobUrl = "";
let viewerWatch = null;

function closeViewer() {
  viewerSerial += 1;
  // pdf.js keeps a document, its pages and fonts until its loading task is
  // destroyed (6.x has no destroy() on the document itself).
  if (viewerWatch) { viewerWatch.disconnect(); viewerWatch = null; }
  if (viewerDoc) { viewerDoc.loadingTask.destroy(); viewerDoc = null; }
  if (viewerBlobUrl) { URL.revokeObjectURL(viewerBlobUrl); viewerBlobUrl = ""; }
  const layer = document.getElementById("viewer");
  if (layer) layer.remove();
  document.removeEventListener("keydown", viewerKeys, true);
}

function viewerKeys(ev) {
  if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeViewer(); return; }
  // Select the page text, not the message list behind the viewer.
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "a") {
    const body = document.getElementById("viewer-body");
    if (!body) return;
    ev.preventDefault();
    ev.stopPropagation();
    const range = document.createRange();
    range.selectNodeContents(body);
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

// A file on the server, in the viewer.
function openViewer(msg, file) {
  const email = String((accounts[msg.account] && accounts[msg.account].email) || "");
  return showViewer(file, {
    load: async () => {
      const got = await tauriInvoke("attachment_preview", { email, messageId: msg.id, message_id: msg.id, fileId: file.id, file_id: file.id, name: file.name, contentType: file.type || "", content_type: file.type || "" });
      return unpackPreview(got);
    },
    openOutside: () => openAttachmentOutside(msg, file),
    download: () => saveChosenAttachments(msg, [file])
  });
}

// The viewer for any file: source.load() gives { type, bytes } (or null);
// openOutside and download are left out where they don't apply, and their
// buttons go with them.
async function showViewer(file, source) {
  closeViewer();
  const serial = ++viewerSerial;
  const layer = document.createElement("div");
  layer.id = "viewer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", file.name);
  layer.innerHTML = `<div class="viewer-bar">
      <span class="viewer-name" title="${esc(file.name)}">${esc(file.name)}</span>
      <span class="viewer-pages" id="viewer-pages"></span>
      <span class="viewer-spacer"></span>
      <button type="button" class="icon-btn" id="viewer-out" title="Zoom out" aria-label="Zoom out" hidden>−</button>
      <button type="button" class="icon-btn" id="viewer-in" title="Zoom in" aria-label="Zoom in" hidden>+</button>
      <button type="button" class="linkish" id="viewer-download">Download</button>
      <button type="button" class="linkish" id="viewer-open">Open in another app</button>
      <button type="button" class="icon-btn" id="viewer-close" title="Close" aria-label="Close"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
    </div>
    <div class="viewer-body" id="viewer-body"><p class="viewer-note">Opening…</p></div>`;
  document.body.appendChild(layer);
  document.addEventListener("keydown", viewerKeys, true);
  layer.querySelector("#viewer-close").onclick = closeViewer;
  const openButton = layer.querySelector("#viewer-open");
  const downloadButton = layer.querySelector("#viewer-download");
  if (source.openOutside) openButton.onclick = () => { closeViewer(); source.openOutside(); };
  else openButton.remove();
  if (source.download) downloadButton.onclick = () => source.download();
  else downloadButton.remove();
  const body = layer.querySelector("#viewer-body");
  let loaded;
  try {
    loaded = await source.load();
  } catch (err) {
    if (serial !== viewerSerial) return;
    body.innerHTML = `<p class="viewer-note">${esc(String(err && err.message || err || "That file could not be previewed."))}</p>`;
    return;
  }
  const file2 = serial === viewerSerial ? loaded : null;
  if (!file2) {
    if (serial === viewerSerial) body.innerHTML = `<p class="viewer-note">That file could not be previewed.</p>`;
    return;
  }
  const type = file2.type;
  if (/^image\/(png|jpeg|gif|webp|bmp)$/.test(type)) {
    body.innerHTML = "";
    const img = document.createElement("img");
    img.className = "viewer-image";
    img.alt = file.name;
    // A blob: URL, given back when the viewer closes.
    viewerBlobUrl = URL.createObjectURL(new Blob([file2.bytes], { type }));
    img.src = viewerBlobUrl;
    body.appendChild(img);
    return;
  }
  if (type !== "application/pdf") {
    body.innerHTML = `<p class="viewer-note">Mailroom can't preview that type of file. Open it instead.</p>`;
    return;
  }
  try {
    if (!pdfLib) {
      // import() takes a path from this script, in js/, not from the page.
      pdfLib = await import(new URL("./vendor/pdfjs/pdf.min.mjs", location.href).href);
      pdfLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", location.href).href;
    }
    const bytes = file2.bytes;
    // The scan decoders (JBIG2/CCITT, JPEG 2000) live beside pdf.js, in
    // their JavaScript builds: the CSP allows no WebAssembly. Without them
    // pdf.js drops those images, which hold the text of most copier scans.
    const wasmUrl = new URL("./vendor/pdfjs/", location.href).href;
    const doc = await pdfLib.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, disableFontFace: false, useWasm: false, wasmUrl }).promise;
    if (serial !== viewerSerial) { doc.loadingTask.destroy(); return; }
    viewerDoc = doc;
    let zoom = 1;
    const pages = Math.min(doc.numPages, 300);
    layer.querySelector("#viewer-pages").textContent = doc.numPages === 1 ? "1 page" : doc.numPages + " pages";
    // A page drawn at full resolution is tens of MB on a 2x screen, so only
    // the pages near the view are drawn; one scrolled well away gives its
    // picture and text back, and is drawn again on the way back.
    const release = (sheet) => {
      const st = sheet._pdf;
      if (!st || !st.drawn) return;
      st.drawn = false;
      st.serial += 1;
      if (st.task) { st.task.cancel(); st.task = null; }
      const canvas = sheet.querySelector(".viewer-page");
      canvas.width = canvas.height = 0;
      sheet.querySelector(".textLayer").textContent = "";
      st.page.cleanup();
    };
    const paint = async (sheet) => {
      const st = sheet._pdf;
      if (st.drawn) return;
      st.drawn = true;
      const mine = ++st.serial;
      const canvas = sheet.querySelector(".viewer-page");
      canvas.width = Math.floor(st.pixelView.width);
      canvas.height = Math.floor(st.pixelView.height);
      const textLayer = new pdfLib.TextLayer({
        textContentSource: st.page.streamTextContent({ includeMarkedContent: true }),
        container: sheet.querySelector(".textLayer"),
        viewport: st.cssView
      });
      st.task = st.page.render({ canvasContext: canvas.getContext("2d"), viewport: st.pixelView });
      try {
        await Promise.all([st.task.promise, textLayer.render()]);
      } catch (err) {
        if (mine === st.serial && viewerDoc === doc && !(err && err.name === "RenderingCancelledException")) throw err;
      }
      if (mine === st.serial) st.task = null;
    };
    const draw = async () => {
      const mine = ++viewerSerial;
      if (viewerWatch) viewerWatch.disconnect();
      body.querySelectorAll(".viewer-sheet").forEach(release);
      body.innerHTML = "";
      const width = Math.min(body.clientWidth - 48, 1100);
      const ratio = window.devicePixelRatio || 1;
      viewerWatch = new IntersectionObserver(seen => seen.forEach(entry => {
        if (entry.isIntersecting) paint(entry.target).catch(err => console.error(err));
        else release(entry.target);
      }), { root: body, rootMargin: "150% 0px" });
      for (let n = 1; n <= pages; n++) {
        const page = await doc.getPage(n);
        if (mine !== viewerSerial) return;
        const base = page.getViewport({ scale: 1 });
        const scale = (width / base.width) * zoom;
        const cssView = page.getViewport({ scale });
        const sheet = document.createElement("div");
        sheet.className = "viewer-sheet";
        sheet.style.setProperty("--scale-factor", String(cssView.scale));
        const canvas = document.createElement("canvas");
        canvas.className = "viewer-page";
        canvas.width = canvas.height = 0;
        canvas.style.width = Math.floor(cssView.width) + "px";
        canvas.style.height = Math.floor(cssView.height) + "px";
        const textLayerDiv = document.createElement("div");
        textLayerDiv.className = "textLayer";
        sheet.append(canvas, textLayerDiv);
        sheet._pdf = { page, cssView, pixelView: page.getViewport({ scale: scale * ratio }), drawn: false, serial: 0, task: null };
        body.appendChild(sheet);
        viewerWatch.observe(sheet);
      }
      if (doc.numPages > pages) body.insertAdjacentHTML("beforeend", `<p class="viewer-note">The first ${pages} pages. Open it to see the rest.</p>`);
    };
    const zoomBy = (f) => { zoom = Math.min(3, Math.max(0.5, zoom * f)); draw(); };
    const out = layer.querySelector("#viewer-out"), into = layer.querySelector("#viewer-in");
    out.hidden = into.hidden = false;
    out.onclick = () => zoomBy(1 / 1.25);
    into.onclick = () => zoomBy(1.25);
    await draw();
  } catch (err) {
    if (serial !== viewerSerial && !document.getElementById("viewer")) return;
    console.error(err);
    body.innerHTML = `<p class="viewer-note">That PDF could not be shown here. Open it instead.</p>`;
  }
}

// An email attached to an email: .eml by name, or message/rfc822.
function attachedMailFile(file) {
  const name = String(file && file.name || "").toLowerCase();
  const type = String(file && (file.type || file.contentType) || "").toLowerCase();
  return name.endsWith(".eml") || type === "message/rfc822";
}

// Read it in a message window, as an opened .eml file is (openMailFile),
// instead of handing it to the desktop's app for .eml, usually a text editor.
function openAttachedMail(msg, file) {
  const email = String((accounts[msg.account] && accounts[msg.account].email) || "");
  const pending = tauriInvoke("attached_mail", { email, messageId: msg.mailFile ? "" : msg.id, fileId: file.id });
  if (!pending || !pending.then) return;
  pending
    .then(message => openMailFile({ kind: "eml", file: file.name, message }))
    .catch(err => toast(String(err && err.message || err || "That email could not be opened.")));
}

function openAttachment(msg, file) {
  // The chip carries the name; the type (message/rfc822) is on the message.
  const known = msg && file && file.id ? messageFiles(msg).find(f => f.id === file.id) : null;
  if (known && !file.type) file = Object.assign({}, file, { type: known.type });
  if (inDesktop() && msg && file && file.id && !file.unknown && (serverMessage(msg) || msg.mailFile) && attachedMailFile(file)) {
    openAttachedMail(msg, file);
    return;
  }
  if (msg && msg.mailFile && file && file.id) {
    openMailFileAttachment(file);
    return;
  }
  if (inDesktop() && msg && file && file.id && !file.unknown && serverMessage(msg) && previewable(file)) {
    openViewer(msg, file);
    return;
  }
  openAttachmentOutside(msg, file);
}

function openAttachmentOutside(msg, file) {
  if (msg && msg.mailFile && file && file.id) {
    openMailFileAttachment(file);
    return;
  }
  if (!msg || !file || file.unknown || !file.name) {
    toast("That attachment could not be opened from here.");
    return;
  }
  if (!serverMessage(msg) || !file.id) {
    toast(serverMessage(msg) ? "That attachment could not be opened from here." : "This sample file is not on this computer.");
    return;
  }
  const email = String((accounts[msg.account] && accounts[msg.account].email) || "");
  const pending = tauriInvoke("open_attachment", {
    email,
    messageId: msg.id,
    message_id: msg.id,
    fileId: file.id,
    file_id: file.id,
    name: file.name
  });
  if (pending && pending.then) {
    pending.catch(err => toast(String(err && err.message || err || "That file could not be opened.")));
  }
}

function applyMessageFiles(messageId, files) {
  const current = messages.find(item => item.id === messageId);
  if (!current) return;
  const list = (Array.isArray(files) ? files : []).map(item => ({
    id: item.id || "",
    name: item.name || "",
    type: item.contentType || item.type || "",
    size: Number(item.size) || 0
  })).filter(item => item.name);
  current.files = list;
  current.attachments = list.map(item => item.name);
  if (list.length) current.hasAttachment = true;
}

// Messages shown with a light background in dark mode, as Outlook's sun
// button does; for this session.
const lightView = new Set();

// ---- Inline images (2026-10-23): a body's cid: pictures — a signature's
// logo, a pasted screenshot — fetched once per message and put in place as
// data URLs, as Outlook shows them. Until they arrive the cid: link stays,
// and a message without any never asks.
const inlineImagesFor = new Map();
const inlineLoading = new Set();

// Files and pictures reach the page as bytes, not base64 in JSON (2.0, #75).
function ipcBytes(got) {
  if (got instanceof ArrayBuffer) return new Uint8Array(got);
  if (ArrayBuffer.isView(got)) return new Uint8Array(got.buffer, got.byteOffset, got.byteLength);
  if (Array.isArray(got)) return Uint8Array.from(got);
  return null;
}

// attachment_preview: the type, a newline, then the file.
function unpackPreview(got) {
  const bytes = ipcBytes(got);
  if (!bytes) return null;
  const nl = bytes.subarray(0, 120).indexOf(10);
  if (nl <= 0) return null;
  return { type: new TextDecoder().decode(bytes.subarray(0, nl)), bytes: bytes.subarray(nl + 1) };
}

function blobDataUrl(blob) {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result || ""));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}

// inline_images: a 4-byte length, the list as JSON, then each picture's
// bytes in turn. Each becomes a data: URL natively (FileReader), since a
// quoted reply carries the pictures on, and blob: URLs would not travel.
async function unpackInlineImages(got) {
  const bytes = ipcBytes(got);
  if (!bytes || bytes.length < 4) return [];
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (4 + size > bytes.length) return [];
  let list;
  try { list = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))); } catch (e) { return []; }
  if (!Array.isArray(list)) return [];
  let at = 4 + size;
  const out = [];
  for (const img of list) {
    const length = Number(img && img.length) || 0;
    if (length <= 0 || at + length > bytes.length) break;
    const part = bytes.subarray(at, at + length);
    at += length;
    try { out.push(Object.assign({}, img, { dataUrl: await blobDataUrl(new Blob([part], { type: String(img.contentType || "") })) })); } catch (e) {}
  }
  return out;
}

function withInlineImages(m, html) {
  const got = m && inlineImagesFor.get(m.id);
  const found = (got && got.byCid) || new Map();
  if (!/cid:/i.test(html || "")) return html;
  // A picture not here yet has no address at all, rather than a cid: one
  // the page's CSP refuses; the body is painted again when it arrives.
  return String(html).replace(/(\b(?:src|background)\s*=\s*)(["']?)cid:([^"'\s>]+)\2/gi, (all, attr, quote, raw) => {
    let id = raw;
    try { id = decodeURIComponent(raw); } catch (e) {}
    const url = found.get(id) || found.get(id.toLowerCase());
    return url ? attr + '"' + url + '"' : 'data-cid-wait=""';
  });
}

// The cid: names a body shows.
function bodyCids(html) {
  const out = new Set();
  String(html || "").replace(/cid:([^"'\s>)]+)/gi, (all, raw) => {
    let id = raw;
    try { id = decodeURIComponent(raw); } catch (e) {}
    out.add(id.toLowerCase());
    return all;
  });
  return out;
}

// Images to show as thumbnails: image attachments, and inline images the
// body doesn't show, as Outlook does.
function thumbnailImages(m) {
  const got = m && inlineImagesFor.get(m.id);
  if (!got) return [];
  const shown = bodyCids(m.bodyHtml);
  return got.list.filter(img => !img.inline || !img.contentId || !shown.has(img.contentId.toLowerCase()));
}

function ensureInlineImages(m) {
  if (!m || !serverMessage(m) || inlineImagesFor.has(m.id) || inlineLoading.has(m.id)) return;
  if (!/cid:/i.test(m.bodyHtml || "") && !m.hasAttachment) return;
  const acct = accounts[m.account];
  if (!acct || !acct.email) return;
  inlineLoading.add(m.id);
  Promise.resolve(tauriInvoke("inline_images", { email: acct.email, messageId: m.id, message_id: m.id })).then(unpackInlineImages).then(list => {
    const map = new Map();
    const kept = [];
    (list || []).forEach(img => {
      const id = String(img.contentId || img.content_id || "");
      const url = String(img.dataUrl || img.data_url || "");
      if (!/^data:image\/(png|gif|jpeg|webp|bmp);base64,[A-Za-z0-9+/=]+$/.test(url)) return;
      if (id) { map.set(id, url); map.set(id.toLowerCase(), url); }
      kept.push({ id: String(img.id || ""), name: String(img.name || "image"), contentId: id, inline: !!img.inline, url });
    });
    inlineImagesFor.set(m.id, { byCid: map, list: kept });
    if (kept.length) paintReadingSoon();
  }).catch(() => {}).finally(() => inlineLoading.delete(m.id));
}

// A picture the webview refuses once the reader has allowed pictures (a
// server's Cross-Origin-Resource-Policy lets only its own pages show it) is
// fetched by the app instead (remoteimg.rs), once per address. Errors don't
// bubble, so the reading pane listens while they pass down.
const fetchedPictures = new Map();
reading.addEventListener("error", (ev) => {
  const img = ev.target;
  if (!img || img.tagName !== "IMG" || img.dataset.refetched || !inDesktop()) return;
  const url = img.getAttribute("src") || "";
  if (!/^https:\/\//i.test(url)) return;
  img.dataset.refetched = "1";
  if (!fetchedPictures.has(url)) {
    fetchedPictures.set(url, Promise.resolve(tauriInvoke("remote_image", { url })).catch(() => ""));
  }
  fetchedPictures.get(url).then(data => {
    if (/^data:image\/(png|gif|jpeg|webp|bmp);base64,[A-Za-z0-9+/=]+$/.test(String(data || "")) && img.getAttribute("src") === url) img.src = data;
  });
}, true);

// What a message needs when it opens (body, files, the sender check, the
// unsubscribe offer) is asked for in one open_message call (2.0, #104):
// each loader names its part, and the parts named while one paint runs go
// together. Each loader keeps its own conditions and caches.
const openBatches = new Map();
function openPart(m, part) {
  const acct = accounts[m.account];
  const email = String((acct && acct.email) || "");
  const key = m.account + "\n" + m.id;
  let batch = openBatches.get(key);
  if (!batch) {
    batch = { want: new Set() };
    batch.answer = Promise.resolve().then(() => {
      openBatches.delete(key);
      return tauriInvoke("open_message", { email, messageId: m.id, message_id: m.id, from: m.email || "", want: [...batch.want] });
    });
    openBatches.set(key, batch);
  }
  batch.want.add(part);
  return batch.answer.then(got => {
    const value = got && Object.prototype.hasOwnProperty.call(got, part) ? got[part] : undefined;
    if (value === undefined) throw new Error("No answer.");
    if (value && typeof value === "object" && !Array.isArray(value) && typeof value.error === "string") throw new Error(value.error);
    return value;
  });
}

function ensureMessageFiles(m) {
  if (!serverMessage(m) || !m.hasAttachment) return;
  if (messageFiles(m).length || filesLoaded.has(m.id) || filesLoading.has(m.id)) return;
  filesLoading.add(m.id);
  const email = String((accounts[m.account] && accounts[m.account].email) || "");
  const pending = email ? openPart(m, "files") : null;
  if (!pending || !pending.then) {
    filesLoading.delete(m.id);
    filesLoaded.add(m.id);
    return;
  }
  pending.then(files => applyMessageFiles(m.id, files)).catch(() => {}).finally(() => {
    filesLoading.delete(m.id);
    filesLoaded.add(m.id);
    paintReadingSoon(true);
  });
}

const inviteChecked = new Set();

// What a meeting invite clashes with on your own calendar (2026-10-28), as
// Outlook flags it: meetings, all-day events and out-of-office time that
// overlap it, leaving out free time, declined meetings and the invite's own
// tentative copy. Only days the calendar has loaded are checked; otherwise
// nothing is said rather than a wrong "no conflicts".
function inviteClashes(m) {
  const inv = m && m.liveInvite;
  if (!inv || inv.cancelled || inv.organizer) return null;
  const allDayInvite = !!inv.allDay;
  const from = allDayInvite ? new Date(String(inv.start || "").slice(0, 10) + "T00:00:00") : new Date(inv.start);
  let to = allDayInvite ? new Date(String(inv.end || "").slice(0, 10) + "T00:00:00") : new Date(inv.end);
  if (isNaN(from)) return null;
  if (isNaN(to) || to <= from) to = new Date(from.getTime() + (allDayInvite ? 86400000 : 1800000));
  const mark = calendarSynced.get(m.account);
  if (!mark || from < new Date(mark.start) || to > new Date(mark.end)) return null;
  const same = ev => (inv.eventId && (ev.eventId === inv.eventId || ev.seriesMasterId === inv.eventId))
    || (String(ev.title || "") === String(inv.subject || m.subject || "") && ev.tentative);
  const counts = ev => ev.account === m.account && !ev.hidden && ev.response !== "declined" && showAsOf(ev) !== "free" && !same(ev);
  const firstDay = dayFromDate(from);
  const lastDay = dayFromDate(new Date(to.getTime() - 1));
  const found = [];
  const seen = new Set();
  allday.forEach(ev => {
    if (ev.day < firstDay || ev.day > lastDay || !counts(ev)) return;
    const key = ev.eventId || ev.id;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ title: ev.title, day: ev.day, allDay: true, oof: showAsOf(ev) === "oof" });
  });
  events.forEach(ev => {
    if (ev.day < firstDay || ev.day > lastDay || ev.start == null || !counts(ev)) return;
    const date = dateFromDay(ev.day);
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, ev.start).getTime();
    const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, ev.end).getTime();
    if (!(start < to.getTime() && end > from.getTime())) return;
    const key = ev.eventId || ev.id;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ title: ev.title, day: ev.day, allDay: false, oof: showAsOf(ev) === "oof" });
  });
  return { day: firstDay, items: found };
}

function inviteClashHtml(m) {
  const clash = inviteClashes(m);
  if (!clash) return "";
  if (!clash.items.length) return `<div class="invite-note invite-clear">No conflicts</div>`;
  const first = clash.items[0];
  const tags = [first.allDay ? "all day" : "", first.oof ? "out of office" : ""].filter(Boolean).join(", ");
  const more = clash.items.length > 1 ? ` and ${clash.items.length - 1} more` : "";
  const text = `Conflicts with ${first.title}${tags ? " (" + tags + ")" : ""}${more}`;
  return `<button type="button" class="invite-note invite-clash linkish" data-clash-day="${clash.day}" title="Open the calendar on that day">${esc(text)}</button>`;
}

function inviteWhen(invite) {
  if (invite.allDay) {
    const day = new Date(String(invite.start || "").slice(0, 10) + "T12:00:00");
    return isNaN(day) ? "" : day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) + ", all day";
  }
  const start = new Date(invite.start);
  const end = new Date(invite.end);
  if (isNaN(start)) return "";
  const time = d => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return start.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) + ", " + time(start) + (isNaN(end) ? "" : "–" + time(end));
}

// ---- Unsubscribe, from the sender's List-Unsubscribe headers ----
const unsubscribeFor = new Map();

async function ensureUnsubscribe(m) {
  if (!serverMessage(m) || unsubscribeFor.has(m.id)) return;
  const where = messageBox(m);
  if (where === "sent" || where === "drafts" || where === "outbox") return;
  if (ownAddresses().has(String(m.email || "").toLowerCase())) return;
  unsubscribeFor.set(m.id, null);
  const acct = accounts[m.account];
  try {
    const found = await openPart(m, "unsubscribe");
    if (found && (found.oneClick || found.web || found.mailto)) {
      unsubscribeFor.set(m.id, found);
      paintReadingSoon();
    }
  } catch (err) {
    unsubscribeFor.delete(m.id);
  }
}

function unsubscribeBar(m) {
  if (!unsubscribeFor.get(m.id)) return "";
  return `<p class="unsub-bar"><span>Getting too much mail from ${esc(m.from)}?</span><button type="button" class="linkish" data-unsubscribe="${esc(m.id)}">Unsubscribe</button></p>`;
}

async function unsubscribeFrom(m) {
  const found = unsubscribeFor.get(m.id);
  if (!found) return;
  const how = found.oneClick
    ? "Mailroom asks " + m.from + " to take you off their list."
    : found.mailto
      ? "Mailroom sends an unsubscribe message to " + found.mailto + " from your account."
      : "The sender's unsubscribe page opens in your browser.";
  const choice = await chooseDialog("Unsubscribe", how, [{ value: "go", label: "Unsubscribe", primary: true }]);
  if (choice !== "go") return;
  const acct = accounts[m.account];
  try {
    const done = await tauriInvoke("unsubscribe", { email: acct.email, messageId: m.id });
    if (done && done.how === "open" && done.url) {
      openNoteLink(done.url);
      toast("Finish unsubscribing on the sender's page.");
    } else {
      toast("Unsubscribed from " + m.from + ".");
      unsubscribeFor.set(m.id, null);
      if (view === "mail") renderReading();
    }
  } catch (err) {
    toast(String(err && err.message || err || "That did not work. Try again later."));
  }
}

async function ensureInvite(m) {
  if (!serverMessage(m) || inviteChecked.has(m.id)) return;
  const where = messageBox(m);
  if (where === "sent" || where === "drafts" || where === "outbox") return;
  // Nothing in Junk is treated as a meeting.
  if (folderKind(where, m.account) === "junk") return;
  if (ownAddresses().has(String(m.email || "").toLowerCase())) return;
  inviteChecked.add(m.id);
  const acct = accounts[m.account];
  let invite = null;
  try {
    invite = await tauriInvoke("message_invite", { email: acct.email, messageId: m.id });
  } catch (err) {
    inviteChecked.delete(m.id);
    toast(String(err && err.message || err || "That invite could not be opened."));
    return;
  }
  if (!invite || !invite.eventId) return;
  m.liveInvite = invite;
  m.invite = true;
  m.meeting = { title: invite.subject || m.subject, when: inviteWhen(invite), where: invite.location || "" };
  paintReadingSoon();
}

// Answer the invite in one message, from the reading pane or the message
// list's right-click menu. As in Outlook, the meeting is on the calendar
// afterwards, so the invite goes to Deleted Items (with Undo).
async function answerInviteMessage(msg, answer) {
  if (!msg.liveInvite) {
    inviteChecked.delete(msg.id);
    await ensureInvite(msg);
  }
  const invite = msg.liveInvite;
  if (!invite) { toast("That invite can't be answered from here. Open it to see why."); return false; }
  if (invite.cancelled) { toast("This meeting was cancelled."); return false; }
  if (invite.organizer) { toast("You organise this meeting."); return false; }
  const title = invite.subject || msg.subject;
  const done = await answerLiveMeeting(msg.account, invite.eventId, answer, title);
  if (!done || !tidyInvites || messageBox(msg) === "trash") return done;
  moveConversation({ messages: [msg] }, "trash");
  toastMove(label(answer) + " · " + title + ". The invite is in Deleted Items.");
  return done;
}

// The invite a row's menu answers: the newest meeting request in it that
// someone else sent. None for cancellations or meetings you organise.
function rowInvite(targets) {
  const own = ownAddresses();
  const found = (targets || []).filter(m => isInviteMessage(m) && serverMessage(m)
    && messageBox(m) !== "sent" && folderKind(messageBox(m), m.account) !== "junk"
    && !own.has(String(m.email || "").toLowerCase())
    && !(m.liveInvite && (m.liveInvite.cancelled || m.liveInvite.organizer)));
  if (!found.length) return null;
  return found.reduce((a, b) => (messageInstant(b) > messageInstant(a) ? b : a));
}

// Answer a meeting on the server, then show the answer everywhere it appears.
async function answerLiveMeeting(accountId, eventId, response, title, more) {
  const acct = accounts[accountId];
  if (!acct || !acct.email || !eventId) return false;
  try {
    await tauriInvoke("respond_invite", Object.assign({ email: acct.email, eventId, response }, more || {}));
  } catch (err) {
    const text = String(err && err.message || err || "Microsoft did not record the answer.");
    if (text === ANSWER_AGAIN) {
      answerConsent.add(accountId);
      authProblem = ANSWER_AGAIN;
      refreshAuthBanner();
    }
    toast(text);
    return false;
  }
  messages.forEach(m => {
    if (!m.liveInvite || m.liveInvite.eventId !== eventId) return;
    m.liveInvite.response = response;
    // A Gmail invite answered for the first time is on the calendar now:
    // look it up again next time to get its calendar id.
    if (String(eventId).startsWith("ics:")) inviteChecked.delete(m.id);
  });
  [...events, ...allday].forEach(ev => {
    if (ev.live && String(ev.eventId || ev.id).split("@")[0] === eventId) applyEventResponse(ev, response);
  });
  toast((more && more.proposedStart ? label(response) + ", new time proposed · " : label(response) + " · ") + (title || "Meeting"));
  render();
  // A meeting first answered from its invite may not be in the calendar
  // copy yet: fetch that account's calendar now, not at the next poll.
  syncCalendars(accountId, view === "calendar").then(() => { if (view === "calendar") render(); }).catch(() => {});
  return true;
}

// ---- Propose a new time (#204), as Outlook on the web ----
// An attendee answers Tentative or Decline with another time; the
// organiser sees it on the answer's card and can move the meeting to it.
// Microsoft only: Google Calendar has nowhere to put a proposal.
function canProposeFor(m) {
  const inv = m && m.liveInvite;
  return !!(inv && inv.eventId && !inv.organizer && !inv.cancelled && !inv.allDay && inv.allowProposals !== false
    && serverMessage(m) && !isGoogleAccount(m.account));
}

function localWhen(utc) {
  const d = new Date(utc);
  if (isNaN(d)) return null;
  return { day: dayFromDate(d), minute: d.getHours() * 60 + d.getMinutes() };
}

function proposeTimeForInvite(msg) {
  const inv = msg.liveInvite;
  const from = localWhen(inv.start);
  const to = localWhen(inv.end);
  if (!from || !to) return toast("That meeting's time can't be read.");
  openProposeTime({
    accountId: msg.account,
    eventId: inv.eventId,
    title: inv.subject || msg.subject,
    was: inviteWhen(inv),
    day: from.day,
    start: from.minute,
    end: to.day > from.day ? 24 * 60 : to.minute
  });
}

function proposeTimeForEvent(ev) {
  openProposeTime({
    accountId: ev.account,
    eventId: String(ev.eventId || ev.id).split("@")[0],
    title: ev.title,
    was: eventWhen(ev, "timed"),
    day: ev.day,
    start: ev.start,
    end: ev.end
  });
}

function openProposeTime(seed) {
  const acct = accounts[seed.accountId];
  if (!acct || isGoogleAccount(seed.accountId)) return toast("Google Calendar can't propose a new time. Reply to the organiser instead.");
  popRoot.innerHTML = `<div class="backdrop dim" id="backdrop"></div>
    <form class="dialog propose-time" id="propose-form" role="dialog" aria-modal="true" aria-label="Propose a new time">
      <h2>Propose a new time</h2>
      <p class="dialog-note"><b>${esc(seed.title || "Meeting")}</b> · now ${esc(seed.was || "")}</p>
      <div class="invite-when">
        <label>Day${datePickHtml('name="date"', isoFromDay(seed.day), "Day")}</label>
        <label>Start<input name="start" value="${fmt(seed.start)}" inputmode="numeric" autocomplete="off"></label>
        <label>End<input name="end" value="${fmt(seed.end)}" inputmode="numeric" autocomplete="off"></label>
      </div>
      <p class="field-hint" id="propose-busy"></p>
      <div class="rsvp" role="radiogroup" aria-label="Your answer">
        <button type="button" data-answer="tentative" aria-pressed="true">Tentative</button>
        <button type="button" data-answer="declined" aria-pressed="false">Decline</button>
      </div>
      <label class="field">Message to the organiser<textarea name="comment" rows="3" placeholder="Optional"></textarea></label>
      <p class="form-error" id="propose-error" hidden></p>
      <div class="dialog-actions"><button class="ghost" type="button" id="propose-cancel">Cancel</button><button class="primary" type="submit">Send proposal</button></div>
    </form>`;
  const form = document.getElementById("propose-form");
  const f = { date: form.querySelector("[name=date]"), start: form.querySelector("[name=start]"), end: form.querySelector("[name=end]") };
  bindMeetingWhen(form, f, null);
  let answer = "tentative";
  form.querySelectorAll("[data-answer]").forEach(btn => {
    btn.onclick = () => {
      answer = btn.dataset.answer;
      form.querySelectorAll("[data-answer]").forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
    };
  });
  // What else is on then, as the invite card's clash line says.
  const busy = () => {
    const day = dayFromIso(f.date.value);
    const start = looseClock(f.start.value);
    const end = endClock(f.end.value);
    const note = document.getElementById("propose-busy");
    if (day == null || start == null || end == null || end <= start) { note.textContent = ""; return; }
    const clash = eventsOn(day).timed.filter(e => e.start < end && e.end > start && String(e.eventId || e.id).split("@")[0] !== seed.eventId && !e.hidden);
    note.textContent = clash.length ? "You have " + clash.map(e => e.title).slice(0, 3).join(", ") + (clash.length > 3 ? " and more" : "") + " then." : "You're free then.";
  };
  form.addEventListener("input", busy);
  form.addEventListener("change", busy);
  busy();
  document.getElementById("backdrop").onclick = closePop;
  document.getElementById("propose-cancel").onclick = closePop;
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const fail = text => { const n = document.getElementById("propose-error"); n.hidden = false; n.textContent = text; };
    const day = dayFromIso(f.date.value);
    const start = looseClock(f.start.value);
    let end = endClock(f.end.value);
    if (day == null) return fail("Pick a day.");
    if (start == null || end == null) return fail("Enter a start and an end.");
    if (end === 0) end = 24 * 60;
    if (end <= start) return fail("End must be after the start.");
    const iso = isoFromDay(day);
    const more = {
      comment: String(new FormData(form).get("comment") || "").trim(),
      proposedStart: localStamp(iso, start),
      proposedEnd: end >= 24 * 60 ? localStamp(nextDayIso(iso), 0) : localStamp(iso, end),
      timeZone: calendarZone()
    };
    closePop();
    await answerLiveMeeting(seed.accountId, seed.eventId, answer, seed.title, more);
  };
  f.start.focus();
}

// The note on an attendee's answer to your meeting.
function organizerReplyNote(m) {
  const inv = m.liveInvite;
  const said = { accepted: "accepted", tentative: "tentatively accepted", declined: "declined" }[inv.replyKind || ""];
  if (!said || ownAddresses().has(String(m.email || "").toLowerCase())) return "You organise this meeting.";
  return esc(m.from || "They") + " " + said + ".";
}

function proposalHtml(m) {
  const inv = m.liveInvite;
  if (!inv || !inv.organizer || !inv.proposedStart || !inv.proposedEnd) return "";
  const when = inviteWhen({ start: inv.proposedStart, end: inv.proposedEnd, allDay: false });
  const at = localWhen(inv.proposedStart);
  if (inv.proposalTaken) return `<div class="invite-proposal"><span>Moved to ${esc(when)}.</span></div>`;
  return `<div class="invite-proposal">
      <span><b>${esc(m.from || "They")}</b> proposed <b>${esc(when)}</b></span>
      <span class="invite-proposal-actions">
        <button type="button" class="primary" data-accept-proposal="${esc(m.id)}">Accept proposal</button>
        ${at ? `<button type="button" class="ghost" data-proposal-day="${at.day}">Open in calendar</button>` : ""}
      </span>
    </div>`;
}

// Move your meeting to the time an attendee proposed. Everyone invited
// gets the update, so it asks first.
async function acceptProposal(msg) {
  const inv = msg.liveInvite;
  const acct = accounts[msg.account];
  if (!acct || !inv || !inv.proposedStart) return;
  const when = inviteWhen({ start: inv.proposedStart, end: inv.proposedEnd, allDay: false });
  const sure = await chooseDialog("Move the meeting to " + when + "?", "Everyone invited gets the new time.", [{ value: "yes", label: "Move it", primary: true }]);
  if (sure !== "yes") return;
  const ev = [...events].find(e => e.live && e.account === msg.account && String(e.eventId || e.id).split("@")[0] === inv.eventId);
  const bare = utc => String(utc).replace(/Z$/, "");
  const fields = {
    subject: (ev && ev.title) || inv.subject || msg.subject || "Meeting",
    location: (ev && ev.where) || inv.location || "",
    start: bare(inv.proposedStart),
    end: bare(inv.proposedEnd),
    timeZone: "UTC",
    allDay: false,
    showAs: ev ? showAsOf(ev) : "busy"
  };
  try {
    await tauriInvoke("save_event", { email: acct.email, eventId: inv.eventId, calendarId: null, fields });
  } catch (err) {
    return toast(String(err && err.message || err || "The meeting could not be moved."));
  }
  messages.forEach(m => {
    if (!m.liveInvite || m.liveInvite.eventId !== inv.eventId) return;
    m.liveInvite.start = inv.proposedStart;
    m.liveInvite.end = inv.proposedEnd;
    if (m.meeting) m.meeting.when = inviteWhen(m.liveInvite);
  });
  inv.proposalTaken = true;
  toast("Moved · " + fields.subject);
  render();
  await syncCalendars(msg.account, true);
  if (view === "calendar") render();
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
    messages.forEach(m => {
      if (m.id === from) m.id = to;
      // A reply or forward waiting to go still answers the moved message.
      if (m.replyTo === from) m.replyTo = to;
      if (m.replyServerId === from) m.replyServerId = to;
    });
    [replyDraft, paneCompose].forEach(draft => { if (draft && draft.msgId === from) draft.msgId = to; });
    document.querySelectorAll("[data-msg]").forEach(el => { if (el.dataset.msg === from) el.dataset.msg = to; });
    if (lastMove) lastMove.items.forEach(item => { if (item.id === from) item.id = to; });
    if (forwardFilesUnknown.delete(from)) forwardFilesUnknown.add(to);
    if (selected === from) selected = to;
  });
}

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
  if (!ownsOutbox()) return;
  try {
    if (actionQueue.length) localStorage.setItem(ACTION_QUEUE_KEY, JSON.stringify(actionQueue));
    else localStorage.removeItem(ACTION_QUEUE_KEY);
  } catch (e) {}
}

function queueMailAction(kind, batch, destination, prior) {
  const account = (prior[0] && prior[0].account) || Object.keys(accounts).find(id => accounts[id].email === batch.email) || "";
  actionQueue.push({
    at: Date.now(),
    kind,
    email: batch.email,
    account,
    source: batch.source || "",
    destination: destination ? { id: destination.id || "", key: destination.key || "" } : null,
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
function applyQueuedActions() {
  if (!actionQueue || !actionQueue.length) {
    messages.forEach(m => { if (m.pendingAction) m.pendingAction = false; });
    return;
  }
  const waiting = new Set();
  actionQueue.forEach(entry => {
    const ids = new Set(entry.messageIds);
    const dest = queuedBox(entry);
    messages.forEach(m => {
      if (!ids.has(m.id) || (entry.account && m.account !== entry.account)) return;
      if (entry.kind === "read") m.unread = false;
      else if (entry.kind === "unread") m.unread = true;
      else if (entry.kind === "flag") m.flagged = true;
      else if (entry.kind === "unflag") m.flagged = false;
      else if (dest && messageBox(m) !== dest) {
        if (dest === "trash") m.previousBox = messageBox(m);
        m.box = dest;
        if (dest === "trash" || dest === "archive") m.unread = false;
      }
      m.pendingAction = true;
      waiting.add(m);
    });
  });
  messages.forEach(m => { if (m.pendingAction && !waiting.has(m)) m.pendingAction = false; });
}

async function sendQueuedAction(entry) {
  const args = { kind: entry.kind, email: entry.email, destination: entry.destination ? entry.destination.id || null : null, source: entry.source || null };
  try {
    followMovedIds(await tauriInvoke("apply_mail", Object.assign({ messageIds: entry.messageIds }, args)));
    return "done";
  } catch (err) {
    if (couldNotReach(err)) return "offline";
    if (!mailItemGone(err)) return "failed";
  }
  // Some of them are gone from the server: send the rest one at a time.
  for (const id of entry.messageIds) {
    try {
      followMovedIds(await tauriInvoke("apply_mail", Object.assign({ messageIds: [id] }, args)));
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
    if (dropped) toast(dropped === 1 ? "A change made offline could not be made on the server" : dropped + " changes made offline could not be made on the server");
    else toast(sent === 1 ? "A change made offline reached the server" : sent + " changes made offline reached the server");
    if (dropped) pollMail();
    render();
  }
}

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
        const moved = await tauriInvoke("apply_mail", { kind, messageIds, email, destination: destination ? destination.id : null, source: source || null });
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
        toast("Offline · " + (ids.size === 1 ? "this change goes" : "these changes go") + " to the server when Mailroom can reach it");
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
      toast(live.length === 1 ? "That message was moved or deleted elsewhere" : "Some of those messages were moved or deleted elsewhere");
      render();
      pollMail();
      return;
    }
    if (revert) revert();
    // Part of it reached the server before the rest failed: what is shown
    // was put back whole, so ask the server what is true now.
    if (sentSome) pollMail();
    if (mailServerBusy(text)) {
      toast("The mail server is busy · try again in a moment");
      render();
      return;
    }
    authProblem = text;
    refreshAuthBanner();
    toast("Could not update the server");
    render();
  }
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
  if (!unread && mailFilter === "unread") changed.forEach(message => keptReadIds().add(message.id));
  changed.forEach(message => { message.unread = unread; });
  if (announce) toast(unread ? "Marked as unread" : "Marked as read");
  render();
  pushMailAction(changed, unread ? "unread" : "read", () => {
    prior.forEach(item => {
      const msg = messages.find(message => message.id === item.id);
      if (msg) msg.unread = item.unread;
    });
  }, prior);
}

function markUnread(id) {
  const msg = messages.find(m => m.id === id);
  if (msg) setUnread([msg], true, true);
}

// A folded conversation shows its replies from Sent Items too, and is bold
// while any of them is unread, so marking it read covers those as well.
// Exchange can leave a Sent copy unread, e.g. a reply sent from a phone
// (2026-11-18: the row stayed bold after Mark as read).
function withThreadSent(list) {
  const out = list.slice();
  const seen = new Set(out.map(m => m.id));
  new Set(list.map(m => m.thread)).forEach(thread => {
    const conv = conversations().find(c => c.id === thread);
    threadElsewhere(conv).forEach(m => { if (!seen.has(m.id)) { seen.add(m.id); out.push(m); } });
  });
  return out;
}

function markRead(id, whole) {
  const msg = messages.find(m => m.id === id);
  if (!msg) return;
  const targets = whole
    ? withThreadSent(messages.filter(m => m.thread === msg.thread && messageBox(m) === messageBox(msg) && m.account === msg.account))
    : [msg];
  setUnread(targets, false, true);
}

function themeChoice() {
  if (document.documentElement.dataset.look === "omarchy") return "omarchy";
  const theme = document.documentElement.dataset.theme;
  return theme === "light" || theme === "dark" ? theme : "system";
}

function syncThemeControl() {
  const select = document.getElementById("theme-choice");
  if (select && select.value !== themeChoice()) select.value = themeChoice();
}

function setTheme(theme) {
  const next = theme === "light" || theme === "dark" || (theme === "omarchy" && omarchyLook) ? theme : "system";
  try { localStorage.setItem("mailroom-theme", next); } catch (e) {}
  if (next === "omarchy") paintOmarchyColours();
  else {
    clearOmarchyColours();
    document.documentElement.dataset.theme = next;
  }
  paintOmarchyChrome();
  syncThemeControl();
  refreshSignatures();
}

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if ((document.documentElement.dataset.theme || "dark") === "system") refreshSignatures();
});

// ---- Omarchy -------------------------------------------------------------
// Only on Omarchy: omarchy_look answers null everywhere else, and then none
// of this changes anything. On Omarchy the chrome takes the system monospace
// font and Hyprland's corners, the theme menu can follow the Omarchy theme's
// colours (live, as the theme changes), and Settings > Omarchy can make
// Mailroom the mail app and put the unread count in the bar.

let omarchyLook = null;

// On Omarchy the message list can take the reading font instead of the
// monospace chrome (2.0, #137). Off by default, so the look stays.
let listFont = (() => { try { return localStorage.getItem("mailroom-list-font") === "read" ? "read" : "chrome"; } catch (e) { return "chrome"; } })();
document.documentElement.dataset.listFont = listFont;
function setListFont(value) {
  listFont = value === "read" ? "read" : "chrome";
  document.documentElement.dataset.listFont = listFont;
  try { localStorage.setItem("mailroom-list-font", listFont); } catch (e) {}
}
const OMARCHY_HEX = /^#[0-9a-f]{6}$/;

// Mailroom's colour tokens from an Omarchy palette. Every value is one of
// the palette's hex colours or a color-mix() of them.
// Small grey text (times, previews, counts) has to stay readable on every
// theme, tested or not: start at 70% foreground and step towards the
// foreground until it reaches 4.5:1 on the background and on a selected row.
function hexLuminance(hex) {
  const part = (at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
}

function hexContrast(a, b) {
  const [hi, lo] = [hexLuminance(a), hexLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hexMix(a, b, share) {
  const part = (at) => Math.round(parseInt(a.slice(at, at + 2), 16) * share / 100 + parseInt(b.slice(at, at + 2), 16) * (100 - share) / 100).toString(16).padStart(2, "0");
  return "#" + part(1) + part(3) + part(5);
}

function readableFaint(fg, bg, selection) {
  const grounds = [bg].concat(OMARCHY_HEX.test(selection || "") ? [selection] : []);
  for (let share = 70; share < 100; share += 5) {
    const colour = hexMix(fg, bg, share);
    if (grounds.every(ground => hexContrast(colour, ground) >= 4.5)) return colour;
  }
  return fg;
}

// Text lifted towards white (or black, on a light theme) until it reads at
// least `target`:1 on `ground`. Themes such as Everforest are soft by design
// (7.4:1 for body text); Mailroom's own dark reads about 16:1. Lifting keeps
// the theme's hue, so the text still looks like the theme's (2026-12-05).
function readableOn(colour, ground, target, light) {
  if (!OMARCHY_HEX.test(colour) || !OMARCHY_HEX.test(ground)) return colour;
  const pole = light ? "#000000" : "#ffffff";
  for (let share = 100; share >= 0; share -= 4) {
    const lifted = hexMix(colour, pole, share);
    if (hexContrast(lifted, ground) >= target) return lifted;
  }
  return pole;
}

function omarchyVars(look) {
  const c = (look && look.colors) || {};
  const pick = (...keys) => { for (const key of keys) if (OMARCHY_HEX.test(c[key] || "")) return c[key]; return ""; };
  const bg = pick("background");
  const fg = pick("foreground");
  if (!bg || !fg) return null;
  const light = look.mode === "light";
  const mix = (a, b, share) => `color-mix(in srgb, ${a} ${share}%, ${b})`;
  const accent = pick("accent", "blue") || fg;
  const hue = (...keys) => pick(...keys) || accent;
  // A calendar's tint has to stand clear of a dark grid, not blend into it.
  const soft = (colour) => mix(colour, bg, light ? 14 : 30);
  const ink = (colour) => mix(colour, fg, light ? 62 : 58);
  const lifted = pick("lighter_background") || mix(fg, bg, 8);
  const sunk = pick("dark_background") || bg;
  const edge = pick("muted") || mix(fg, bg, 35);
  // Depth as in Outlook: the folders and the open message sit on the theme's
  // darker ground, the message list on its own background. A light theme
  // keeps one ground (its "dark" background is often a grey band).
  const deep = !light && sunk !== bg && hexLuminance(sunk) < hexLuminance(bg) ? sunk : bg;
  // The panes' grounds set the lift; a hover or selected row is lighter, so
  // there 7:1 is enough (even white reads only about 9.5:1 on Everforest's).
  const reads = (colour, target) => [[bg, target], [deep, target], [pick("selection") || bg, Math.min(target, 7)], [lifted, Math.min(target, 7)]]
    .reduce((c, [g, t]) => readableOn(c, g, t, light), colour);
  const text = reads(fg, 12);
  const muted = reads(hexMix(fg, bg, 82), 7.5);
  const vars = {
    "--bg": deep, "--panel": bg, "--side": deep, "--seam": pick("darker_background") || sunk,
    "--ink": text, "--muted": muted, "--faint": readableFaint(fg, bg, pick("selection")),
    // Plain mail text in dark mode, white in Mailroom's own dark.
    "--mail-ink": reads(pick("bright_foreground", "light_foreground") || fg, 13),
    "--line": mix(edge, bg, 55), "--line-strong": edge,
    "--hover": lifted, "--selected": pick("selection") || mix(accent, bg, 25), "--row-on": pick("selection") || lifted,
    "--search": lifted, "--field": bg, "--soft": lifted, "--seg": sunk, "--seg-on": lifted,
    "--hour-line": mix(edge, bg, 35), "--day-line": mix(edge, bg, 22),
    "--blue": accent, "--blue-ink": mix(accent, fg, 82), "--work": accent, "--work-soft": soft(accent),
    "--on-accent": bg, "--search-icon": mix(fg, bg, 70), "--toast-bg": fg, "--toast-ink": bg,
    "--danger": hue("red"), "--flag": hue("red"),
    "--shadow": light ? "0 8px 24px rgba(0, 0, 0, .16)" : "0 8px 24px rgba(0, 0, 0, .45)",
    // The same depth as Mailroom's own light and dark themes (styles.css).
    "--seam-shade": light ? "4px 0 12px rgba(0, 0, 0, .16)" : "4px 0 14px rgba(0, 0, 0, .55)",
    "--card-shadow": light
      ? "0 0.3px 0.9px rgba(0, 0, 0, .08), 0 1.6px 3.6px rgba(0, 0, 0, .13)"
      : "inset 0 1px 0 rgba(255, 255, 255, .05), 0 1px 2px rgba(0, 0, 0, .45), 0 3px 8px rgba(0, 0, 0, .40)",
    "--chip-shadow": light
      ? "0 1px 2px rgba(0, 0, 0, .10)"
      : "inset 0 1px 0 rgba(255, 255, 255, .06), 0 1px 3px rgba(0, 0, 0, .55)",
    "--stripe": light ? "rgba(255, 255, 255, .55)" : "rgba(255, 255, 255, .12)"
  };
  // Account and category colours, each with its soft fill and its ink.
  const hues = {
    personal: hue("cyan", "green"), plum: hue("magenta"), amber: hue("yellow"), clay: mix(hue("red"), hue("brown", "orange"), 55),
    leaf: hue("green"), orange: hue("orange", "yellow"), pink: mix(hue("red"), hue("magenta"), 50), red: hue("red"),
    gold: hue("bright_yellow", "yellow"), navy: hue("blue"), slate: mix(fg, bg, 60), magenta: hue("bright_magenta", "magenta")
  };
  for (const [name, colour] of Object.entries(hues)) {
    vars["--" + name] = colour;
    vars["--" + name + "-soft"] = soft(colour);
    vars["--" + name + "-ink"] = ink(colour);
  }
  return vars;
}

function omarchyColourKeys() {
  let cached = {};
  try { cached = JSON.parse(localStorage.getItem("mailroom-omarchy-vars") || "{}") || {}; } catch (e) { cached = {}; }
  const sample = omarchyVars({ mode: "dark", colors: { background: "#000000", foreground: "#ffffff" } }) || {};
  return new Set([...Object.keys(sample), ...Object.keys(cached)]);
}

function clearOmarchyColours() {
  const root = document.documentElement;
  omarchyColourKeys().forEach(key => root.style.removeProperty(key));
  delete root.dataset.look;
}

// Omarchy's monospace font and window corners go with its theme. Mailroom's
// own theme has Mailroom's own font and corners, at once (2026-10-25).
// Where Omarchy's monospace goes (Settings > Omarchy): "titles" (the
// default: Mailroom's own font for lists, folders and buttons, which read
// more easily, and the monospace for titles), "all", or "none".
function omarchyFontMode() {
  try { const v = localStorage.getItem("mailroom-omarchy-font"); return v === "all" || v === "none" ? v : "titles"; } catch (e) { return "titles"; }
}

function setOmarchyFontMode(mode) {
  try { localStorage.setItem("mailroom-omarchy-font", mode === "all" || mode === "none" ? mode : "titles"); } catch (e) {}
  paintOmarchyChrome();
}

function paintOmarchyChrome() {
  const root = document.documentElement;
  const look = omarchyLook;
  const font = look && /^[A-Za-z0-9 ._-]{1,80}$/.test(look.font || "") ? `"${look.font}", ui-monospace, monospace` : "";
  const mode = omarchyFontMode();
  if (look && savedTheme() === "omarchy" && font && mode === "titles") root.style.setProperty("--title-font", font);
  else root.style.removeProperty("--title-font");
  if (look && savedTheme() === "omarchy") {
    if (font && mode === "all") root.style.setProperty("--font", font);
    else root.style.removeProperty("--font");
    root.style.setProperty("--r-max", Math.max(0, Math.min(24, Math.round(Number(look.rounding) || 0))) + "px");
  } else {
    root.style.removeProperty("--font");
    root.style.removeProperty("--r-max");
  }
}

function paintOmarchyColours() {
  const vars = omarchyVars(omarchyLook);
  if (!vars) return;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
  root.dataset.theme = omarchyLook.mode === "light" ? "light" : "dark";
  root.dataset.look = "omarchy";
  try {
    localStorage.setItem("mailroom-omarchy-vars", JSON.stringify(vars));
    localStorage.setItem("mailroom-omarchy-mode", root.dataset.theme);
  } catch (e) {}
}

function savedTheme() {
  try { return localStorage.getItem("mailroom-theme") || ""; } catch (e) { return ""; }
}

// Called at start and by the backend whenever the theme, the monospace font
// or Hyprland's corners change.
function applyOmarchyLook(look) {
  if (!look || typeof look !== "object" || !omarchyVars(look)) return;
  const first = !omarchyLook;
  omarchyLook = look;
  const root = document.documentElement;
  root.dataset.omarchy = "1";
  // The first time Mailroom meets Omarchy, it follows the theme; after that
  // the theme menu decides.
  let adopted = true;
  try { adopted = localStorage.getItem("mailroom-omarchy-adopted") === "1"; } catch (e) {}
  if (!adopted && !sideWindow) {
    try { localStorage.setItem("mailroom-omarchy-adopted", "1"); } catch (e) {}
    if (savedTheme() !== "omarchy") {
      try { localStorage.setItem("mailroom-theme", "omarchy"); } catch (e) {}
      toast("Following your Omarchy theme · change it in Settings > Appearance");
    }
  }
  if (savedTheme() === "omarchy") paintOmarchyColours();
  paintOmarchyChrome();
  syncThemeControl();
  if (!first) refreshSignatures();
  if (view === "settings") renderFolders();
  if (view === "settings" && (settingsPage === "omarchy" || settingsPage === "appearance")) renderSettings();
  reportUnread(true);
}

async function initOmarchy() {
  if (!inDesktop()) return;
  let look = null;
  try { look = await tauriInvoke("omarchy_look"); } catch (e) { look = null; }
  if (look && typeof look === "object") {
    applyOmarchyLook(look);
    return;
  }
  // Not Omarchy (any more): drop colours the page head painted from cache.
  if (document.documentElement.dataset.look === "omarchy") {
    clearOmarchyColours();
    document.documentElement.dataset.theme = "dark";
    syncThemeControl();
  }
}

// The unread count for the Omarchy bar widget.
let reportedUnread = -1;
let unreadReportTimer = 0;
function reportUnread(force) {
  if (!omarchyLook || sideWindow) return;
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
    toast(LINK_BAD);
    return;
  }
  if (request.kind === "ics") {
    showCalendarFile(request);
    return;
  }
  if (request.kind === "badics") {
    toast((request.file ? request.file + ": " : "") + "Mailroom found no events in that calendar file.");
    return;
  }
  if (request.kind === "eml") {
    openMailFile(request);
    return;
  }
  if (request.kind === "bademl") {
    toast((request.file ? request.file + ": " : "") + "Mailroom could not read that saved message.");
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
    toast("Mailroom could not read that saved message.");
    return;
  }
  if (!storeReadPop(msg.id, [msg])) {
    toast("That message is too large to open in a window.");
    return;
  }
  await openReadPop(msg);
}

function openMailFileAttachment(file) {
  const pending = tauriInvoke("open_mail_file", { fileId: file.id, file_id: file.id });
  if (pending && pending.catch) pending.catch(err => toast(String(err && err.message || err || "That file could not be opened.")));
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
  const day = iso => new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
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
  if (!events.length) return toast("Mailroom found no events it could read in that calendar file.");
  const calendars = [];
  Object.keys(accounts).forEach(id => (accounts[id].calendars || []).forEach(cal => {
    if (cal.canEdit !== false && serverCalendar(cal.id)) calendars.push({ id: cal.id, name: cal.name, account: id });
  }));
  if (!calendars.length) return toast("Sign in to an account with a calendar to add these events.");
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
    toast((added === 1 ? "Added to " : "Added " + added + " events to ") + (cal ? cal.name : "the calendar") + (problem ? ". " + problem : ""));
    refreshLiveCalendar();
  };
  const first = form.querySelector("#ics-add");
  if (first) first.focus();
}

async function takeLaunchRequest() {
  if (!inDesktop() || sideWindow) return;
  let request = null;
  try { request = await tauriInvoke("take_launch_request"); } catch (e) { request = null; }
  if (request) openLaunchRequest(request);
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
  if (!email || !LINK_ID.test(messageId)) return toast(LINK_BAD);
  const match = accountByEmail(email);
  if (!match) return toast(LINK_NO_ACCOUNT);
  const [accountId, acct] = match;
  let msg = messages.find(m => m.account === accountId && m.id === messageId && !m.pendingSend);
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
      msg = messages.find(m => m.account === accountId && m.id === hit.id && !m.pendingSend) || placeLinkedMessage(accountId, hit);
    }
  }
  if (!msg) {
    showLinkedInbox(accountId);
    toast(notice);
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
    const card = reading.querySelector(`[data-pick="${key}"]`);
    if (card) card.scrollIntoView({ block: "start" });
  });
}

function renderOmarchySettings(body) {
  if (!omarchyLook) {
    body.innerHTML = `<p class="field-hint">These settings are for Omarchy.</p>`;
    return;
  }
  const following = themeChoice() === "omarchy";
  const theme = esc(String(omarchyLook.theme || "Omarchy"));
  body.innerHTML = `
    <section class="omarchy-settings">
      <div class="omarchy-card">
        <h3>Theme</h3>
        <p class="field-hint">Following ${theme}, Mailroom takes its colours and window corners, and changes when the theme does. Text is lifted where the theme is soft, so it reads as clearly as Mailroom's own. Mailroom's own keeps Mailroom's colours, font and corners.</p>
        <div class="seg" role="group" aria-label="Colours">
          <button type="button" id="omarchy-theme-follow" aria-pressed="${following}">${theme}</button>
          <button type="button" id="omarchy-theme-own" aria-pressed="${!following}">Mailroom's own</button>
        </div>
      </div>
      <div class="omarchy-card">
        <h3>Monospace font</h3>
        <div class="seg" role="group" aria-label="Where Omarchy's monospace font goes">
          <button type="button" data-omarchy-font="titles" aria-pressed="${omarchyFontMode() === "titles"}">Titles</button>
          <button type="button" data-omarchy-font="all" aria-pressed="${omarchyFontMode() === "all"}">Everywhere</button>
          <button type="button" data-omarchy-font="none" aria-pressed="${omarchyFontMode() === "none"}">Nowhere</button>
        </div>
        <p class="field-hint">Titles keeps Omarchy's monospace for headings and uses Mailroom's font for lists, folders and buttons, which read more easily. Messages keep a reading font either way.</p>${omarchyFontMode() === "all" ? `
        <label class="check-row"><input type="checkbox" id="omarchy-list-font"${listFont === "read" ? " checked" : ""}> Proportional font in the message list</label>` : ""}
      </div>
      <div class="omarchy-card">
        <h3>Mail app</h3>
        <div class="omarchy-state" id="omarchy-mail-state">Checking…</div>
        <p class="field-hint"><kbd>Super</kbd> <kbd>Shift</kbd> <kbd>E</kbd> opens Mailroom and <kbd>Super</kbd> <kbd>Shift</kbd> <kbd>Alt</kbd> <kbd>E</kbd> starts a new message, in place of HEY. Email links open a new message here. The keys are two lines Mailroom adds to ~/.config/hypr/bindings.lua.</p>
        <div class="dialog-actions">
          <button class="primary" type="button" id="omarchy-mail-on" hidden>Make Mailroom the mail app</button>
          <button class="ghost" type="button" id="omarchy-mail-off" hidden>Stop being the mail app</button>
        </div>
      </div>
      <div class="omarchy-card">
        <h3>Bar</h3>
        <div class="omarchy-state" id="omarchy-bar-state">Checking…</div>
        <p class="field-hint">An envelope in Omarchy's bar with your unread count. Click it to open Mailroom here, go to it on another workspace, or hide it when it is in front; right-click to check for new mail.</p>
        <div class="dialog-actions">
          <button class="primary" type="button" id="omarchy-bar-on" hidden>Add to the bar</button>
          <button class="ghost" type="button" id="omarchy-bar-off" hidden>Remove from the bar</button>
        </div>
      </div>
    </section>`;
  body.querySelector("#omarchy-theme-follow").onclick = () => { setTheme("omarchy"); renderSettings(); };
  const listFontBox = body.querySelector("#omarchy-list-font");
  if (listFontBox) listFontBox.onchange = () => setListFont(listFontBox.checked ? "read" : "chrome");
  body.querySelectorAll("[data-omarchy-font]").forEach(btn => { btn.onclick = () => { setOmarchyFontMode(btn.dataset.omarchyFont); renderSettings(); }; });
  body.querySelector("#omarchy-theme-own").onclick = () => { setTheme("dark"); renderSettings(); };
  const paint = (status) => {
    if (!document.body.contains(body.querySelector("#omarchy-mail-state"))) return;
    const mail = !!(status && status.mailto && status.keys);
    const partly = !!(status && (status.mailto || status.keys)) && !mail;
    const mailState = body.querySelector("#omarchy-mail-state");
    mailState.textContent = mail ? "Mailroom is the mail app" : partly ? "Partly set up" : "Not the mail app";
    mailState.classList.toggle("on", mail);
    body.querySelector("#omarchy-mail-on").hidden = mail;
    body.querySelector("#omarchy-mail-on").textContent = partly ? "Finish setting up" : "Make Mailroom the mail app";
    body.querySelector("#omarchy-mail-off").hidden = !(mail || partly);
    const bar = !!(status && status.barWidget);
    const barState = body.querySelector("#omarchy-bar-state");
    barState.textContent = bar ? "In the bar" : "Not in the bar";
    barState.classList.toggle("on", bar);
    body.querySelector("#omarchy-bar-on").hidden = bar;
    body.querySelector("#omarchy-bar-off").hidden = !bar;
  };
  const act = (selector, command, done) => {
    const btn = body.querySelector(selector);
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const status = await tauriInvoke(command);
        paint(status);
        toast(done);
        if (command === "add_bar_widget") reportUnread(true);
      } catch (err) {
        toast(String(err && err.message || err));
      } finally {
        btn.disabled = false;
      }
    };
  };
  act("#omarchy-mail-on", "make_mail_app", "Mailroom is now the mail app");
  act("#omarchy-mail-off", "stop_mail_app", "Mailroom is no longer the mail app");
  act("#omarchy-bar-on", "add_bar_widget", "Added to the bar");
  act("#omarchy-bar-off", "remove_bar_widget", "Removed from the bar");
  Promise.resolve(tauriInvoke("mail_app_status")).then(paint).catch(() => paint(null));
}

function placeMenu(menu, x, y) {
  // Another menu taking this one's place still sends the categories ticked.
  if (categoryPending) flushCategoryPicks();
  menu.hidden = false;
  menu.style.left = x + "px";
  menu.style.top = y + "px";
  const rect = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - rect.width - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(y, innerHeight - rect.height - 8)) + "px";
}

function liveFolderId(acct, folder) {
  const found = ((accounts[acct] && accounts[acct].liveFolders) || []).find(item => item.key === folder);
  return found ? found.id : "";
}

async function markFolderRead(acct, folder) {
  const local = messages.filter(m => m.account === acct && messageBox(m) === folder && m.unread);
  if (inDesktop() && accounts[acct] && accounts[acct].signedIn && liveFolderId(acct, folder)) {
    try {
      await tauriInvoke("mark_folder_read", { email: accounts[acct].email, folderId: liveFolderId(acct, folder) });
    } catch (err) {
      return toast(String(err && err.message || err));
    }
    const live = (accounts[acct].liveFolders || []).find(item => item.key === folder);
    if (live) live.unread = 0;
  }
  local.forEach(m => { m.unread = false; });
  render();
  toast("Marked all as read · " + boxLabel(folder, acct));
}

async function emptyFolder(acct, folder) {
  const label = boxLabel(folder, acct);
  const sure = await chooseDialog("Empty " + label + "?", "Everything in " + label + " is deleted for good.", [{ value: "yes", label: "Empty", danger: true }]);
  if (sure !== "yes") return;
  if (inDesktop() && accounts[acct] && accounts[acct].signedIn && liveFolderId(acct, folder)) {
    try {
      await tauriInvoke("empty_folder", { email: accounts[acct].email, folderId: liveFolderId(acct, folder) });
    } catch (err) {
      return toast(String(err && err.message || err));
    }
    const live = (accounts[acct].liveFolders || []).find(item => item.key === folder);
    if (live) { live.unread = 0; live.total = 0; }
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].account === acct && messageBox(messages[i]) === folder) messages.splice(i, 1);
  }
  selected = null;
  render();
  toast(label + " is empty");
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
    return toast(String(err && err.message || err || "The folder could not be made."));
  }
  if (!id) return;
  const list = owner.liveFolders || (owner.liveFolders = []);
  const made = { id, parentId: parent ? parent.id : "", name, key: id, unread: 0, total: 0, depth: parent ? parent.depth + 1 : 0 };
  if (parent) {
    const branch = folderBranch(acct, parent.key);
    list.splice(list.indexOf(branch[branch.length - 1]) + 1, 0, made);
  } else list.push(made);
  render();
  toast("Made the folder " + name);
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
    return toast(String(err && err.message || err || "The folder could not be renamed."));
  }
  folder.name = name;
  favorites.forEach(item => { if (item.account === acct && item.box === key) item.name = name; });
  rememberFavorites();
  render();
  toast("Renamed to " + name);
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
    return toast(String(err && err.message || err || "The folder could not be deleted."));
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
  toast("Deleted the folder " + folder.name);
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
  const targets = rowTargets(id, child);
  const junked = targets.some(m => serverMessage(m) && inJunk(m));
  const back = !junked && targets.some(canMoveToInbox);
  const reportable = !junked && targets.some(canReportJunk);
  const phishable = !junked && targets.some(canReportPhish);
  const google = targets.some(m => isGoogleAccount(m.account));
  const invite = rowInvite(targets);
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
    <button type="button" role="menuitem" data-act="snooze">Snooze…</button>${sweepSource(targets) ? `
    <button type="button" role="menuitem" data-act="sweep">Sweep…</button>` : ""}
    ${google ? "" : `<button type="button" role="menuitem" data-act="rule">Create rule…</button>`}${(() => { const m = messages.find(x => x.id === id); const email = m && String(m.email || "").toLowerCase(); return email && !ownAddresses().has(email) && !m.draft ? `
    <button type="button" role="menuitem" data-act="alert-sender">Always alert me for mail from ${esc(m.from || email)}</button>` : ""; })()}${focusedInbox && !google && rowTargets(id, child).some(m => serverMessage(m) && messageBox(m) === "inbox") ? (() => {
      const to = rowTargets(id, child).every(m => focusOf(m) === "other") ? "focused" : "other";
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
    <button type="button" role="menuitem" data-act="report-phish">Report phishing</button>` : ""}`;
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
  if (categoryPending) flushCategoryPicks();
}

document.getElementById("row-menu").onclick = (ev) => {
  const btn = ev.target.closest("button");
  const menu = document.getElementById("row-menu");
  const id = menu.dataset.id;
  const child = menu.dataset.child === "1";
  const menuKind = menu.dataset.menu;
  const eventKind = menu.dataset.kind;
  // Ticking a category leaves the menu open for the next one.
  if (menuKind === "category" && btn && btn.dataset.cat) return pickCategory(btn.dataset.cat, btn);
  const forCategories = categoryTargets;
  hideRowMenu();
  if (!btn) return;
  if (menuKind === "category") {
    if (btn.dataset.catNew) newCategory(forCategories);
    return;
  }
  if (menuKind === "media") {
    if (btn.dataset.act) runMediaAction(btn.dataset.act);
    return;
  }
  if (menuKind === "flag") {
    if (btn.dataset.flagPick) runFlagPick(btn.dataset.flagPick, flagTargets);
    return;
  }
  if (menuKind === "files") {
    const msg = messages.find(m => m.id === (btn.dataset.fileMsg || btn.dataset.filesAll));
    if (!msg) return;
    if (btn.dataset.filesAll) startDownloadAll(msg);
    else openAttachment(msg, { id: btn.dataset.fileId || "", name: btn.dataset.fileName || "", unknown: btn.dataset.fileUnknown === "1" });
    return;
  }
  if (menuKind === "sort") {
    const sort = listSort();
    if (btn.dataset.sort) setListSort(btn.dataset.sort, btn.dataset.sort === sort.by ? sort.reverse : false);
    else if (btn.dataset.sortWay) setListSort(sort.by, btn.dataset.sortWay === "1");
    return;
  }
  if (menuKind === "toolbar") {
    if (btn.dataset.act === "customise-toolbar") showToolbarChoice();
    return;
  }
  if (menuKind === "slot") {
    if (btn.dataset.act === "paste") pasteCalendarEvent(false);
    else if (btn.dataset.act === "paste-people") pasteCalendarEvent(true);
    else if (btn.dataset.act === "new") openAtCalendarCursor();
    return;
  }
  if (menuKind === "list-groups") {
    setAllListGroups(btn.dataset.act === "fold-groups");
    return;
  }
  if (menuKind === "section") {
    if (btn.dataset.act === "collapse-all") setAllAccountSections(false);
    else if (btn.dataset.act === "expand-all") setAllAccountSections(true);
    return;
  }
  if (menuKind === "folder") {
    if (btn.dataset.act === "readall") markFolderRead(id, eventKind);
    else if (btn.dataset.act === "count-total") setFolderCountMode(id, eventKind, "total");
    else if (btn.dataset.act === "count-unread") setFolderCountMode(id, eventKind, "unread");
    else if (btn.dataset.act === "empty") emptyFolder(id, eventKind);
    else if (btn.dataset.act === "unfav") removeFavorite(id, eventKind);
    else if (btn.dataset.act === "delete-search") deleteSearchFolder(id, eventKind);
    else if (btn.dataset.act === "fav") addFavorite(id, eventKind);
    else if (btn.dataset.act === "new-folder") newFolder(id, "");
    else if (btn.dataset.act === "new-subfolder") newFolder(id, eventKind);
    else if (btn.dataset.act === "sort-subfolders") sortSubfolders(id, eventKind);
    else if (btn.dataset.act === "rename-folder") renameFolder(id, eventKind);
    else if (btn.dataset.act === "delete-folder") deleteFolder(id, eventKind);
    return;
  }
  if (menuKind === "event") {
    const meeting = findCalendarEvent(id, eventKind);
    const act = btn.dataset.act;
    if (act === "delete") deleteCalendarEvent(id, eventKind);
    else if (act === "duplicate") duplicateEvent(id, eventKind);
    else if (act === "propose" && meeting) proposeTimeForEvent(meeting);
    else if (act === "copy" || act === "cut") copyCalendarEvent(id, eventKind, act === "cut");
    else if (act === "reply" && meeting) openMeetingMail(meeting, eventKind, "reply");
    else if (act === "reply-all" && meeting) openMeetingMail(meeting, eventKind, "all");
    else if (act === "forward" && meeting) forwardEvent(meeting, eventKind);
    else if (meeting && meeting.live && (act === "accepted" || act === "tentative" || act === "declined")) {
      answerLiveMeeting(meeting.account, String(meeting.eventId || meeting.id).split("@")[0], act, meeting.title);
    }
    else if (meeting && (act === "accepted" || act === "tentative" || act === "declined")) {
      applyEventResponse(meeting, act);
      const word = { accepted: "Accepted", tentative: "Maybe", declined: "Declined" }[act];
      toast(word + " · " + meeting.title);
      render();
    }
    return;
  }
  const rsvpAct = /^rsvp-(accepted|tentative|declined)$/.exec(btn.dataset.act || "");
  if (rsvpAct) {
    const msg = messages.find(m => m.id === btn.dataset.invite);
    if (msg) answerInviteMessage(msg, rsvpAct[1]).finally(() => { if (view === "mail") render(); });
    return;
  }
  const focusAct = /^focus-(always-)?(focused|other)$/.exec(btn.dataset.act || "");
  if (focusAct) { moveFocus(rowTargets(id, child), focusAct[2], !!focusAct[1]); return; }
  // As a double-click on the row does.
  if (btn.dataset.act === "open-window") popOutMessage(id);
  else if (btn.dataset.act === "to-inbox") moveToInbox(rowTargets(id, child));
  else if (btn.dataset.act === "report-junk") reportJunk(rowTargets(id, child));
  else if (btn.dataset.act === "report-phish") reportPhish(rowTargets(id, child));
  else if (btn.dataset.act === "not-junk") notJunk(rowTargets(id, child));
  else if (btn.dataset.act === "move") showMoveDialog(rowTargets(id, child));
  else if (btn.dataset.act === "snooze") snoozeMessages(rowTargets(id, child));
  else if (btn.dataset.act === "flag-menu") { const x = Number(menu.dataset.x) || 0, y = Number(menu.dataset.y) || 0, list = rowTargets(id, child); setTimeout(() => showFlagMenu(x, y, list), 0); }
  else if (btn.dataset.act === "sweep") sweep(sweepSource(rowTargets(id, child)));
  else if (btn.dataset.act === "rule") createRuleFrom(id);
  else if (btn.dataset.act === "alert-sender") alertFromSender(id);
  else if (btn.dataset.act === "categorize") showCategoryMenu(Number(menu.dataset.x) || 200, Number(menu.dataset.y) || 200, rowTargets(id, child));
  else if (btn.dataset.act === "unread") markUnread(id);
  else markRead(id, !child);
};
syncThemeControl();
document.addEventListener("click", (ev) => {
  if (!ev.target.closest("#row-menu")) hideRowMenu();
  if (!ev.target.closest("#party-card")) hidePartyCard();
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    hideRowMenu();
    hidePartyCard();
    const found = document.getElementById("q-suggest");
    if (found) { found.hidden = true; found.innerHTML = ""; }
    if (document.body.dataset.assist === "open" && !document.getElementById("discard-confirm") && !document.querySelector(".dialog, .event-editor")) closeAssist();
  }
});
document.addEventListener("scroll", () => { hideRowMenu(); hidePartyCard(); }, true);

function label(key) {
  return { accepted: "Accept", tentative: "Tentative", declined: "Decline" }[key];
}

// The working day the scheduling view shows, in minutes.
const WORK_FROM = 8 * 60;
const WORK_TO = 18 * 60;

// Start times (minutes, on the half hour) when every view is free — free
// (0) or working elsewhere (4) — for `length` minutes, from `earliest`.
// views: getSchedule's availabilityView strings, 15 minutes a digit.
function suggestSlots(views, from, to, length, earliest, count) {
  const out = [];
  const freeAt = (m) => views.every(v => { const c = v[Math.floor(m / 15)]; return c === undefined || c === "0" || c === "4"; });
  let m = Math.max(from, Math.ceil((earliest || 0) / 30) * 30);
  for (; m + length <= to && out.length < count; m += 30) {
    let ok = true;
    for (let t = m; t < m + length; t += 15) if (!freeAt(t)) { ok = false; break; }
    if (ok) out.push(m);
  }
  return out;
}

function fmt(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dowLong = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dowShort = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const mockToday = new Date(2026, 9, 15);

function todayDate() {
  return inDesktop() ? new Date() : mockToday;
}

function isToday(date) {
  const today = todayDate();
  return date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
}

function dateFromDay(day) {
  const d = new Date(2026, 9, 12);
  d.setDate(d.getDate() + Number(day));
  return d;
}

function dayFromDate(date) {
  const anchor = new Date(2026, 9, 12);
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((d.getTime() - anchor.getTime()) / 86400000);
}

function formatDayLong(day) {
  const d = dateFromDay(day);
  return dowLong[d.getDay()] + " " + d.getDate() + " " + monthNames[d.getMonth()];
}

function isoFromDay(day) {
  const d = dateFromDay(day);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function dayFromIso(iso) {
  const match = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return dayFromDate(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

// A small choice dialog that sits above the event editor. Resolves to the
// chosen value, or null when dismissed.
function chooseDialog(title, note, choices) {
  return new Promise(resolve => {
    const layer = document.createElement("div");
    layer.id = "choose-layer";
    layer.innerHTML = `
      <div class="backdrop dim" data-choose-dismiss></div>
      <div class="dialog choose-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${note ? `<p class="dialog-note">${esc(note)}</p>` : ""}
        <div class="choose-list">${choices.map(c => `<button type="button" class="${c.danger ? "primary danger" : c.primary ? "primary" : "ghost"}" data-choose="${esc(c.value)}">${esc(c.label)}</button>`).join("")}</div>
        <div class="dialog-actions"><button class="ghost" type="button" data-choose-dismiss>Cancel</button></div>
      </div>`;
    document.body.appendChild(layer);
    const done = (value) => {
      document.removeEventListener("keydown", onKey, true);
      layer.remove();
      resolve(value);
    };
    function onKey(ev) {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      done(null);
    }
    document.addEventListener("keydown", onKey, true);
    layer.addEventListener("click", ev => {
      const pick = ev.target.closest("[data-choose]");
      if (pick) return done(pick.dataset.choose);
      if (ev.target.closest("[data-choose-dismiss]")) done(null);
    });
    const first = layer.querySelector("[data-choose]");
    if (first) first.focus();
  });
}

// A one-line name, as chooseDialog asks a choice. Resolves to the trimmed
// text, or null when cancelled.
function nameDialog(title, note, value, okLabel) {
  return new Promise(resolve => {
    const layer = document.createElement("div");
    layer.id = "choose-layer";
    layer.innerHTML = `
      <div class="backdrop dim" data-choose-dismiss></div>
      <form class="dialog choose-dialog name-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${note ? `<p class="dialog-note">${esc(note)}</p>` : ""}
        <input id="name-dialog-input" autocomplete="off" spellcheck="false" aria-label="Name" value="${esc(value || "")}">
        <div class="dialog-actions"><button class="ghost" type="button" data-choose-dismiss>Cancel</button><button class="primary" type="submit">${esc(okLabel || "OK")}</button></div>
      </form>`;
    document.body.appendChild(layer);
    const input = layer.querySelector("#name-dialog-input");
    const done = (text) => {
      document.removeEventListener("keydown", onKey, true);
      layer.remove();
      resolve(text);
    };
    function onKey(ev) {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      done(null);
    }
    document.addEventListener("keydown", onKey, true);
    layer.querySelector("form").addEventListener("submit", ev => {
      ev.preventDefault();
      const text = input.value.trim();
      if (text) done(text);
      else input.focus();
    });
    layer.addEventListener("click", ev => { if (ev.target.closest("[data-choose-dismiss]")) done(null); });
    input.focus();
    input.select();
  });
}

function utcStamp(date) {
  return date.toISOString().replace(/\.\d+Z$/, "Z");
}

function at(dayOffset, hour, base) {
  const d = new Date(base || Date.now());
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function nextWeekday(target, hour) {
  const now = new Date();
  const ahead = (target - now.getDay() + 7) % 7 || 7;
  return at(ahead, hour);
}

function sendLaterPresets() {
  const presets = [{ label: "Tomorrow morning", when: at(1, 8) }];
  // On a Sunday, tomorrow morning is Monday morning: offer it once.
  const monday = nextWeekday(1, 8);
  if (monday.getTime() !== presets[0].when.getTime()) presets.push({ label: "Monday morning", when: monday });
  return presets;
}

function snoozePresets() {
  const later = new Date(Date.now() + 3 * 3600 * 1000);
  later.setMinutes(0, 0, 0);
  const presets = [
    { label: "Tomorrow", when: at(1, 8) },
    { label: "This weekend", when: nextWeekday(6, 9) },
    { label: "Next week", when: nextWeekday(1, 8) }
  ];
  if (later.getDate() === new Date().getDate() && later.getHours() <= 20) presets.unshift({ label: "Later today", when: later });
  return presets;
}

// Presets plus a date and time of your own. Resolves to a Date, or null.
function pickTime(title, note, presets, verb) {
  return new Promise(resolve => {
    // Within the week ahead the weekday says which day; past that, the date too.
    const fmtWhen = d => d.toLocaleString("en-GB", d.getTime() - Date.now() < 6.5 * 86400000
      ? { weekday: "short", hour: "2-digit", minute: "2-digit" }
      : { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const local = d => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
    const layer = document.createElement("div");
    layer.id = "choose-layer";
    layer.innerHTML = `
      <div class="backdrop dim" data-choose-dismiss></div>
      <div class="dialog choose-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${note ? `<p class="dialog-note">${esc(note)}</p>` : ""}
        <div class="choose-list">${presets.map((p, i) => `<button type="button" class="ghost time-preset" data-preset="${i}"><span>${esc(p.label)}</span><small>${esc(fmtWhen(p.when))}</small></button>`).join("")}</div>
        <label class="field">Or choose<input type="datetime-local" id="pick-when" value="${local(presets[0] ? presets[0].when : new Date(Date.now() + 3600000))}"></label>
        <p class="form-error" id="pick-error" hidden></p>
        <div class="dialog-actions"><button class="ghost" type="button" data-choose-dismiss>Cancel</button><button class="primary" type="button" id="pick-ok">${esc(verb || "OK")}</button></div>
      </div>`;
    document.body.appendChild(layer);
    const done = value => { document.removeEventListener("keydown", onKey, true); layer.remove(); resolve(value); };
    function onKey(ev) { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(null); } }
    document.addEventListener("keydown", onKey, true);
    layer.addEventListener("click", ev => {
      const preset = ev.target.closest("[data-preset]");
      if (preset) return done(presets[Number(preset.dataset.preset)].when);
      if (ev.target.closest("[data-choose-dismiss]")) return done(null);
      if (ev.target.closest("#pick-ok")) {
        const value = new Date(layer.querySelector("#pick-when").value);
        if (isNaN(value) || value.getTime() < Date.now() + 60000) {
          const note = layer.querySelector("#pick-error");
          note.hidden = false;
          note.textContent = "Choose a time in the future.";
          return;
        }
        done(value);
      }
    });
  });
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function decodeBasicEntities(text) {
  return String(text || "")
    .replace(/&#(\d+);/g, (all, n) => {
      const code = Number(n);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    })
    .replace(/&#x([0-9a-f]+);/gi, (all, n) => {
      const code = parseInt(n, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function safeNoteUrl(raw) {
  const text = decodeBasicEntities(raw).trim();
  if (!text || text.length > 2000) return "";
  if (/[\u0000-\u001f\u007f\s<>"'`\\]/.test(text)) return "";
  const lower = text.toLowerCase();
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    try {
      const url = new URL(text);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      if (!url.hostname || url.username || url.password) return "";
      return url.href;
    } catch (e) {
      return "";
    }
  }
  if (lower.startsWith("mailto:")) {
    const addr = text.slice(7).split("?")[0];
    if (!addr || !addr.includes("@") || addr.startsWith("@") || addr.endsWith("@")) return "";
    return text;
  }
  return "";
}

// What was typed in a link's address, as a link: a web address with or
// without https://, or an email address. "" when it is neither.
function linkAddress(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (/^[^\s@:/]+@[^\s@]+\.[^\s@]+$/.test(text)) return safeNoteUrl("mailto:" + text);
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return safeNoteUrl(text);
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(?::\d+)?([/?#]|$)/i.test(text)) return safeNoteUrl("https://" + text);
  return "";
}

// Outlook's Insert link: the address and the text to show. Resolves to
// { href, text }, "remove" for Remove link, or null when cancelled.
function linkDialog({ href, text, editing }) {
  return new Promise(resolve => {
    const layer = document.createElement("div");
    layer.id = "choose-layer";
    layer.innerHTML = `
      <div class="backdrop dim" data-link-dismiss></div>
      <form class="dialog link-dialog" role="dialog" aria-modal="true" aria-label="${editing ? "Edit link" : "Insert link"}" novalidate>
        <h2>${editing ? "Edit link" : "Insert link"}</h2>
        <p class="form-error" hidden></p>
        <label class="field">Web address or email<input name="href" autocomplete="off" spellcheck="false" placeholder="https://example.com" value="${esc(href)}"></label>
        <label class="field">Text to display<input name="text" autocomplete="off" value="${esc(text)}"></label>
        <div class="dialog-actions">
          ${editing ? `<button class="ghost link-remove" type="button" data-link-remove>Remove link</button>` : ""}
          <button class="ghost" type="button" data-link-dismiss>Cancel</button>
          <button class="primary" type="submit">${editing ? "Save" : "Insert"}</button>
        </div>
      </form>`;
    document.body.appendChild(layer);
    const form = layer.querySelector("form");
    const hrefInput = form.querySelector("[name=href]");
    const textInput = form.querySelector("[name=text]");
    const done = (value) => {
      document.removeEventListener("keydown", onKey, true);
      layer.remove();
      resolve(value);
    };
    function onKey(ev) {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      done(null);
    }
    document.addEventListener("keydown", onKey, true);
    layer.addEventListener("click", ev => {
      if (ev.target.closest("[data-link-remove]")) return done("remove");
      if (ev.target.closest("[data-link-dismiss]")) done(null);
    });
    form.onsubmit = (ev) => {
      ev.preventDefault();
      const address = linkAddress(hrefInput.value);
      if (!address) {
        const note = form.querySelector(".form-error");
        note.hidden = false;
        note.textContent = "Enter a web address or an email address.";
        hrefInput.focus();
        return;
      }
      done({ href: address, text: textInput.value.trim() || hrefInput.value.trim() });
    };
    hrefInput.focus();
    hrefInput.select();
  });
}

// "Link…" on WebKit's right-click menu runs this (src-tauri/src/linkmenu.rs).
window.mailroomLinkFromMenu = () => {
  const sel = window.getSelection();
  const node = sel && sel.anchorNode;
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  const host = el && el.closest("#compose-body");
  if (host && host.linkFromMenu) host.linkFromMenu();
};

function trimUrlTail(url) {
  let end = url.length;
  while (end > 0 && ".,;:!?".includes(url[end - 1])) end -= 1;
  while (end > 0 && url[end - 1] === ")") {
    const head = url.slice(0, end);
    const open = (head.match(/\(/g) || []).length;
    const close = (head.match(/\)/g) || []).length;
    if (close <= open) break;
    end -= 1;
  }
  return url.slice(0, end);
}

function linkTag(href, label) {
  return `<a class="note-link" href="${esc(href)}">${esc(label)}</a>`;
}

function linkifyText(text) {
  const src = String(text || "");
  const re = /(?:https?:\/\/|mailto:)[^\s<>"']+/gi;
  let out = "";
  let last = 0;
  let match;
  while ((match = re.exec(src))) {
    const raw = match[0];
    const trimmed = trimUrlTail(raw);
    const href = safeNoteUrl(trimmed);
    out += esc(src.slice(last, match.index));
    if (href) {
      out += linkTag(href, trimmed);
      out += esc(raw.slice(trimmed.length));
    } else {
      out += esc(raw);
    }
    last = match.index + raw.length;
  }
  out += esc(src.slice(last));
  return out;
}

function stripTags(text) {
  return String(text || "").replace(/<\/?[a-zA-Z][^>]*>/g, "");
}

// Teams and Outlook fence the join details with lines of underscores. Each
// becomes one thin rule, with the blank lines around it dropped, and notes
// that are nothing but such lines are no notes.
const NOTE_RULE = /(^|\n)[ \t]*_{10,}[ \t]*(?=\r?\n|$)/g;

function meetingNotes(text) {
  const src = String(text || "").trim();
  return src.replace(NOTE_RULE, "$1").trim() ? src : "";
}

function noteHtml(text) {
  const src = String(text || "").replace(/\u0000/g, "").replace(/\r\n?/g, "\n").replace(NOTE_RULE, "$1\u0000");
  let out = "";
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const lower = rest.toLowerCase();
    if (lower.startsWith("<a") && (rest.length === 2 || /[\s>/]/.test(rest[2]))) {
      const end = rest.indexOf(">");
      const close = lower.indexOf("</a>");
      if (end !== -1 && close !== -1 && close > end) {
        const tag = rest.slice(0, end + 1);
        const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
        const inner = rest.slice(end + 1, close);
        if (hrefMatch) {
          const href = safeNoteUrl(hrefMatch[1] != null ? hrefMatch[1] : hrefMatch[2]);
          if (href) {
            const label = stripTags(inner).replace(/\s+/g, " ").trim() || href;
            out += linkTag(href, label);
          } else {
            out += linkifyText(stripTags(inner));
          }
          i += close + 4;
          continue;
        }
      }
    }
    const next = lower.indexOf("<a", 1);
    const chunkEnd = next === -1 ? src.length : i + next;
    out += linkifyText(src.slice(i, chunkEnd));
    if (next === -1) break;
    i = chunkEnd;
  }
  return out.replace(/\s*\u0000\s*/g, '<span class="note-rule"></span>');
}

function noteHasLink(text) {
  return noteHtml(text).indexOf('class="note-link"') !== -1;
}

function openNoteLink(href) {
  const safe = safeNoteUrl(href);
  if (!safe) return;
  if (inDesktop()) {
    const pending = tauriInvoke("open_link", { url: safe });
    if (pending && pending.catch) pending.catch(() => {});
    return;
  }
  window.open(safe, "_blank", "noopener,noreferrer");
}

// A link inside a message must never move this window. Open it in the
// browser instead, through the same check as calendar note links.
document.addEventListener("click", (ev) => {
  if (ev.defaultPrevented) return;
  const path = ev.composedPath ? ev.composedPath() : [ev.target];
  const link = path.find(node => node && node.localName === "a" && node.hasAttribute && node.hasAttribute("href"));
  if (!link) return;
  const inMail = path.some(node => node && node.classList && (node.classList.contains("letter") || node.classList.contains("history-body") || node.classList.contains("body-sig")));
  if (!inMail) return;
  ev.preventDefault();
  if (path.some(node => node && node.id === "compose-body")) return;
  const href = String(link.getAttribute("href") || "").trim();
  if (!href || href.startsWith("#")) return;
  openNoteLink(href);
}, true);

function bindNoteLinks(root) {
  if (!root) return;
  root.querySelectorAll("a.note-link").forEach(link => {
    if (link.dataset.noteBound) return;
    link.dataset.noteBound = "1";
    link.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      openNoteLink(link.getAttribute("href"));
    });
    link.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      ev.stopPropagation();
      openNoteLink(link.getAttribute("href"));
    });
  });
}

const shownRemote = new Set();
const MULTI_SUFFIXES = new Set("co.uk org.uk ac.uk gov.uk me.uk ltd.uk plc.uk net.uk sch.uk com.au net.au org.au edu.au gov.au asn.au id.au co.nz org.nz net.nz ac.nz govt.nz co.za org.za web.za net.za gov.za com.br com.mx co.jp ne.jp or.jp ac.jp go.jp com.sg com.hk com.tw co.in firm.in net.in org.in com.cn net.cn org.cn gov.cn com.tr co.kr com.ar com.pl com.pt com.es co.il org.il net.il ac.il com.ua co.id web.id my.id or.id go.id ac.id com.my com.ph com.vn co.th com.pk com.ng com.eg com.sa".split(" "));
// Countries that register names under com., edu., gov. and the like:
// school.edu.sg is the domain, not edu.sg, whether or not it is listed above.
// Declared before loadSafeSenders runs: read any later, a .ca domain threw
// while the list loaded, the list came up empty, and the next add saved over
// it (2026-11-17).
const REGISTRY_LABELS = new Set("ac co com edu gov govt gob gouv go mil net nic or org sch ltd plc".split(" "));
let safeSenders = loadSafeSenders();
// Mail providers anyone can sign up to. An account there makes only its own
// address safe, never the whole domain, or every sender there would load
// tracking pictures.
const PUBLIC_MAIL = /^(gmail|googlemail|outlook|hotmail|live|msn|passport|windowslive|yahoo|ymail|rocketmail|aol|aim|icloud|me|mac|gmx|yandex|ya|mail|inbox|zoho|zohomail|proton|protonmail|pm|tutanota|tuta|tutamail|fastmail|hey|duck|qq|163|126|yeah|sina|naver|daum|hanmail|rediffmail|web|t-online|freenet|orange|wanadoo|free|laposte|sfr|libero|virgilio|tiscali|alice|seznam|wp|o2|onet|interia|btinternet|sky|virginmedia|talktalk|ntlworld|comcast|verizon|att|sbcglobal|bellsouth|cox|charter|earthlink|juno|optonline|rogers|sympatico|shaw|telus|bell|videotron|cogeco|bigpond|optusnet|xtra)\.[a-z]{2,}(\.[a-z]{2})?$/;

function isPublicMailDomain(domain) {
  return PUBLIC_MAIL.test(String(domain || ""));
}

// The domains of the accounts you have signed in. Always safe, and not
// removable: they come from the accounts, not the saved list.
function accountSafeSenders() {
  const keys = new Set(providerSafeSenders());
  ownAddresses().forEach(address => {
    const domain = organisationalDomain(address);
    if (domain && !isPublicMailDomain(domain)) keys.add("@" + domain);
  });
  return [...keys].sort();
}

// The provider's own domain is safe while you have an account with it
// (#115): its mail about your account comes from there. Only the primary
// domain: a Google account adds gmail.com, even at googlemail.com, and a
// Microsoft one adds microsoft.com, not outlook.com or hotmail.com. It is
// never stored, and goes when the last account of that kind does.
const PROVIDER_DOMAINS = { google: "gmail.com", microsoft: "microsoft.com" };

function providerSafeSenders() {
  const keys = new Set();
  Object.values(accounts).forEach(acct => {
    const domain = PROVIDER_DOMAINS[acct.provider === "google" ? "google" : "microsoft"];
    if (domain) keys.add("@" + domain);
  });
  return [...keys].sort();
}

function publicAccountDomains() {
  const found = new Set();
  const provided = providerSafeSenders();
  ownAddresses().forEach(address => {
    const domain = organisationalDomain(address);
    if (domain && isPublicMailDomain(domain) && !provided.includes("@" + domain)) found.add(domain);
  });
  return [...found].sort();
}


function registrySuffix(labels) {
  return /^[a-z]{2}$/.test(labels[labels.length - 1]) && REGISTRY_LABELS.has(labels[labels.length - 2]);
}

function organisationalDomain(value) {
  const text = String(value || "").trim().toLowerCase().replace(/\.$/, "");
  const at = text.lastIndexOf("@");
  const host = (at >= 0 ? text.slice(at + 1) : text).replace(/^@/, "");
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return "";
  if (labels.some(label => !/^[a-z0-9-]+$/.test(label) || label.startsWith("-") || label.endsWith("-"))) return "";
  const take = MULTI_SUFFIXES.has(labels.slice(-2).join(".")) || registrySuffix(labels) ? 3 : 2;
  // A bare public suffix (edu.sg) is never a sender's own domain.
  if (labels.length < take) return "";
  const domain = labels.slice(-take).join(".");
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) ? domain : "";
}

function safeSenderKey(value) {
  const domain = organisationalDomain(value);
  return domain ? "@" + domain : "";
}

function loadSafeSenders() {
  try {
    const raw = localStorage.getItem("mailroom-safe-senders") || "[]";
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const next = [...new Set(parsed.map(safeSenderKey).filter(Boolean))].sort();
    if (JSON.stringify(next) !== raw) {
      try { localStorage.setItem("mailroom-safe-senders", JSON.stringify(next)); } catch (e) {}
    }
    return next;
  } catch (e) {
    return [];
  }
}

function rememberSafeSenders() {
  try {
    localStorage.setItem("mailroom-safe-senders", JSON.stringify(safeSenders));
  } catch (e) { /* the list stays in memory for this session */ }
}

function senderIsSafe(email) {
  const key = String(email || "").trim().toLowerCase();
  if (!key || !key.includes("@")) return false;
  if (ownAddresses().has(key)) return true;
  const domain = organisationalDomain(key);
  return !!domain && (safeSenders.includes("@" + domain) || accountSafeSenders().includes("@" + domain));
}

function safeSenderListed(key) {
  return !!key && (safeSenders.includes(key) || accountSafeSenders().includes(key));
}

function addSafeSender(value) {
  const key = safeSenderKey(value);
  if (!key || safeSenderListed(key)) return false;
  safeSenders.push(key);
  safeSenders.sort();
  rememberSafeSenders();
  return true;
}

function removeSafeSender(value) {
  const key = String(value || "").trim().toLowerCase();
  if (accountSafeSenders().includes(key)) return;
  safeSenders = safeSenders.filter(item => item !== key);
  rememberSafeSenders();
}

function remotePictureMode() {
  try {
    const mode = storedItem("mailroom-remote-pictures");
    if (mode === "never" || mode === "always" || mode === "safe") return mode;
  } catch (e) {}
  return "safe";
}

function setRemotePictureMode(mode) {
  if (mode !== "never" && mode !== "always" && mode !== "safe") return;
  try { localStorage.setItem("mailroom-remote-pictures", mode); } catch (e) {}
  render();
}

// ---- Is the sender who the From line says? A forged From can name a safe
//      sender, or you. So that trust needs the provider's own sender checks
//      (DMARC, or DKIM for the From domain, or mail inside the organisation;
//      see senderauth.rs). Asked only for an open message with blocked content.
const senderVerified = new Map();
const senderChecks = new Set();
const SENDER_VERIFIED_KEY = "mailroom-sender-verified";
const SENDER_VERIFIED_MAX = 2000;

(function loadSenderVerified() {
  try {
    const saved = JSON.parse(localStorage.getItem(SENDER_VERIFIED_KEY) || "[]");
    if (Array.isArray(saved)) saved.slice(-SENDER_VERIFIED_MAX).forEach(([id, ok]) => {
      if (typeof id === "string" && typeof ok === "boolean") senderVerified.set(id, ok);
    });
  } catch (e) {}
})();

function rememberSenderVerified() {
  try {
    const list = [...senderVerified.entries()].slice(-SENDER_VERIFIED_MAX);
    localStorage.setItem(SENDER_VERIFIED_KEY, JSON.stringify(list));
  } catch (e) {}
}

// Trusted by From alone: a safe sender, or one of your own addresses.
function trustedByFrom(message) {
  const email = String(message.email || "").toLowerCase();
  return ownAddresses().has(email) || senderIsSafe(email);
}

// Start the check for an open message, once. The reading pane redraws when
// the answer comes.
function checkSender(message) {
  if (!message || !message.id || senderVerified.has(message.id) || senderChecks.has(message.id)) return;
  if (!inDesktop() || !message.live) return;
  const acct = accounts[message.account];
  if (!acct || !acct.email || !message.email) return;
  senderChecks.add(message.id);
  const id = message.id;
  openPart(message, "verified")
    .then(ok => {
      senderVerified.delete(id);
      senderVerified.set(id, ok === true);
      rememberSenderVerified();
    })
    .catch(() => {})
    .finally(() => {
      senderChecks.delete(id);
      if (view === "mail" && readingShowsMessage(message)) paintReadingSoon();
    });
}

function senderState(message) {
  if (!message || !senderVerified.has(message.id)) return "?";
  return senderVerified.get(message.id) ? "1" : "0";
}

function allowRemoteFor(message) {
  if (!message) return false;
  if (shownRemote.has(message.id)) return true;
  // Mail you sent: its pictures are your own signature and attachments.
  if (messageBox(message) === "sent") return true;
  const mode = remotePictureMode();
  if (mode === "always") return true;
  if (mode === "never") return false;
  return trustedByFrom(message) && senderVerified.get(message.id) === true;
}

function isRemoteUrl(value) {
  // Read it as the browser does: CSS escapes resolved, and tabs, newlines
  // and other controls dropped. Then only known local schemes are local.
  const url = String(value || "")
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (all, hex) => { try { return String.fromCodePoint(parseInt(hex, 16)); } catch (e) { return ""; } })
    .replace(/\\(.)/g, "$1")
    .replace(/[\u0000-\u0020\u007f-\u009f]/g, "");
  if (!url || url.startsWith("#")) return false;
  return !/^(data|cid|blob|mailto):/i.test(url);
}

// The browser's own reading of a style: escapes resolved, and
// image-set("…") written as image-set(url("…")), so one check covers them.
// One detached element parses every style attribute (#105); a new document
// for each styled element cost more than the parse itself.
let styleProbeEl = null;
function styleProbe(text) {
  if (!styleProbeEl) styleProbeEl = document.implementation.createHTMLDocument("").createElement("div");
  styleProbeEl.setAttribute("style", String(text || ""));
  return styleProbeEl;
}

function normalisedStyle(style) {
  return styleProbe(style).style.cssText;
}

// Custom properties are substituted when the style is computed, so a URL
// in one never shows here as url(…). With pictures blocked, drop them.
const CSS_VARIABLE = /var\(|(^|[;\s])--/i;

function stripRemoteStyle(style) {
  let blocked = false;
  let changed = false;
  let text = normalisedStyle(style);
  if (CSS_VARIABLE.test(text)) {
    const probe = styleProbe(text);
    [...probe.style].forEach(name => {
      const value = probe.style.getPropertyValue(name);
      if (!name.startsWith("--") && !/var\(/i.test(value)) return;
      // A custom property can hold an escaped url(…) that only the
      // substitution reveals: count every one as a blocked picture.
      if (name.startsWith("--")) blocked = true;
      probe.style.removeProperty(name);
    });
    text = probe.style.cssText;
    // A shorthand built from var() can survive as pending values: drop it all.
    if (CSS_VARIABLE.test(text)) text = "";
    changed = true;
  }
  const next = text.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (all, quote, url) => {
    if (!isRemoteUrl(url)) return all;
    blocked = true;
    return "none";
  });
  return { style: next, blocked, changed: changed || blocked };
}

// ---- Remote pictures in the editor (#72) ----
// What is in the editor is what gets sent, so a draft's remote pictures are
// parked rather than removed: the address moves to data-mr-<attr> for as
// long as it is on screen, and goes back before anything leaves Mailroom
// (send, server draft). Mailroom's own signature is left alone.

function parkRemoteHtml(html) {
  if (remotePictureMode() === "always") return html;
  const doc = new DOMParser().parseFromString("<div>" + String(html || "") + "</div>", "text/html");
  const root = doc.body.firstElementChild;
  root.querySelectorAll("*").forEach(el => {
    if (el.closest(".body-sig")) return;
    let parked = false;
    ["src", "poster", "background"].forEach(name => {
      if (!isRemoteUrl(el.getAttribute(name))) return;
      el.setAttribute("data-mr-" + name, el.getAttribute(name));
      el.removeAttribute(name);
      parked = true;
    });
    const srcset = el.getAttribute("srcset");
    if (srcset && srcset.split(",").some(part => isRemoteUrl(part.trim().split(/\s+/)[0]))) {
      el.setAttribute("data-mr-srcset", srcset);
      el.removeAttribute("srcset");
      parked = true;
    }
    if (el.hasAttribute("style")) {
      const stripped = stripRemoteStyle(el.getAttribute("style"));
      if (stripped.blocked) {
        el.setAttribute("data-mr-style", el.getAttribute("style"));
        el.setAttribute("style", stripped.style);
        parked = true;
      }
    }
    if (parked) {
      el.setAttribute("data-mr-parked", "");
      if (el.tagName === "IMG") el.setAttribute("title", "Picture not loaded. It is sent as it was.");
    }
  });
  return root.innerHTML;
}

// Put parked addresses back: on a node, or on HTML text.
function unparkRemote(root) {
  root.querySelectorAll("[data-mr-parked]").forEach(el => {
    PARKED_ATTRS.forEach(name => {
      const key = "data-mr-" + name;
      if (!el.hasAttribute(key)) return;
      el.setAttribute(name, el.getAttribute(key));
      el.removeAttribute(key);
    });
    if (el.tagName === "IMG" && el.getAttribute("title") === "Picture not loaded. It is sent as it was.") el.removeAttribute("title");
    el.removeAttribute("data-mr-parked");
  });
  return root;
}

function unparkRemoteHtml(html) {
  const text = String(html || "");
  if (!text.includes("data-mr-parked")) return text;
  const doc = new DOMParser().parseFromString("<div>" + text + "</div>", "text/html");
  return unparkRemote(doc.body.firstElementChild).innerHTML;
}

// A local draft may hold parked pictures from an earlier showing: restore
// them first, so the current setting decides afresh, and so what they hold
// is cleaned like any other attribute.
function editorHtml(html) {
  return parkRemoteHtml(htmlFor(unparkRemoteHtml(html)));
}

// Sanitising and blocking remote pictures takes several parses of the
// body, and remoteBar and letterHtml asked for it on every repaint (#77).
// The answer only depends on the HTML and whether pictures are allowed, so
// the last few are kept. Strings are immutable, so callers can't change them.
const remoteMailMemo = new Map();
const REMOTE_MAIL_MEMO = 40;
function remoteMailHtml(html, allow) {
  const key = (allow ? "1" : "0") + String(html || "");
  const hit = remoteMailMemo.get(key);
  if (hit) {
    remoteMailMemo.delete(key);
    remoteMailMemo.set(key, hit);
    return { html: hit.html, blocked: hit.blocked };
  }
  const made = remoteMailHtmlFresh(html, allow);
  remoteMailMemo.set(key, made);
  if (remoteMailMemo.size > REMOTE_MAIL_MEMO) remoteMailMemo.delete(remoteMailMemo.keys().next().value);
  return { html: made.html, blocked: made.blocked };
}

function remoteMailHtmlFresh(html, allow) {
  const clean = htmlFor(html);
  if (allow) return { html: clean, blocked: false };
  const doc = new DOMParser().parseFromString(clean, "text/html");
  let blocked = false;
  doc.body.querySelectorAll("*").forEach(el => {
    ["src", "poster", "background"].forEach(name => {
      if (!isRemoteUrl(el.getAttribute(name))) return;
      el.removeAttribute(name);
      if (name === "src" && el.tagName === "IMG") el.classList.add("blocked-picture");
      blocked = true;
    });
    if (el.tagName === "OBJECT" && isRemoteUrl(el.getAttribute("data"))) {
      el.removeAttribute("data");
      blocked = true;
    }
    if (el.tagName === "LINK" && isRemoteUrl(el.getAttribute("href"))) {
      el.removeAttribute("href");
      blocked = true;
    }
    const srcset = el.getAttribute("srcset");
    if (srcset && srcset.split(",").some(part => isRemoteUrl(part.trim().split(/\s+/)[0]))) {
      el.removeAttribute("srcset");
      if (el.tagName === "IMG") el.classList.add("blocked-picture");
      blocked = true;
    }
    if (el.hasAttribute("style")) {
      const stripped = stripRemoteStyle(el.getAttribute("style"));
      if (stripped.changed) el.setAttribute("style", stripped.style);
      if (stripped.blocked) blocked = true;
    }
  });
  return { html: doc.body.innerHTML, blocked };
}

function mailStyleText(html) {
  const parts = [];
  String(html || "").replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_, css) => {
    parts.push(css);
    return "";
  });
  return parts.join("\n").replace(/<!--/g, "").replace(/-->/g, "");
}

// ---- Quoted history: shown behind a "…" button, as Outlook does ----
const openQuotes = new Set();
// Mail classes carry the m- prefix by the time quotes are looked for.
const QUOTE_SELECTORS = '[data-quote-start], .m-gmail_quote, blockquote[type="cite"], .m-yahoo_quoted, .m-moz-cite-prefix, .m-protonmail_quote';
const QUOTE_FROM = /^(From|Von|De|Da|Van|Från|Fra|Od)\s*:/i;
const QUOTE_SENT = /\b(Sent|Date|Gesendet|Datum|Envoyé|Enviado|Inviato|Verzonden|Skickat|Sendt|Wysłano)\s*:/i;
const QUOTE_SUBJECT = /\b(Subject|Betreff|Objet|Asunto|Oggetto|Onderwerp|Ämne|Emne|Temat)\s*:/i;
const BLOCK_TAGS = new Set(["P", "DIV", "TD", "LI", "BLOCKQUOTE", "SECTION", "TABLE", "TR", "TBODY"]);

// Text with a space where each <br> was, so "Jon<br>Subject:" stays two words.
function textWithBreaks(el) {
  const copy = el.cloneNode(true);
  copy.querySelectorAll("br").forEach(br => br.replaceWith(" "));
  return copy.textContent;
}

function blockOf(node, body) {
  let el = node.nodeType === 1 ? node : node.parentElement;
  while (el && el !== body && !BLOCK_TAGS.has(el.tagName)) el = el.parentElement;
  return el && el !== body ? el : null;
}

// A "From: … Sent: … Subject:" header, as Outlook and others write it.
function textQuoteStart(body) {
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue.trim();
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(text)) return blockOf(node, body);
    if (!QUOTE_FROM.test(text)) continue;
    const block = blockOf(node, body);
    if (!block) continue;
    // The header can be one block with line breaks, or several short ones.
    let around = textWithBreaks(block);
    let next = block.nextElementSibling;
    for (let i = 0; i < 4 && next && around.length < 800; i++, next = next.nextElementSibling) around += " " + textWithBreaks(next);
    if (QUOTE_SENT.test(around) && QUOTE_SUBJECT.test(around)) return block;
  }
  return null;
}

function hasTextBefore(el, parent) {
  const range = parent.ownerDocument.createRange();
  range.setStart(parent, 0);
  range.setEndBefore(el);
  return range.toString().trim().length > 0 || !!range.cloneContents().querySelector?.("img");
}

function quoteStart(body) {
  const marked = body.querySelector(QUOTE_SELECTORS);
  const written = textQuoteStart(body);
  let start = marked && written
    ? (marked.compareDocumentPosition(written) & Node.DOCUMENT_POSITION_PRECEDING ? written : marked)
    : (marked || written);
  if (!start) return null;
  // "On <date>, <name> wrote:" just before a quote belongs to it.
  const before = start.previousElementSibling;
  if (before && /wrote:\s*$/i.test(before.textContent.trim()) && before.textContent.length < 300) start = before;
  // Take the wrapper the header sits in, such as Outlook's top-border div.
  while (start.parentElement && start.parentElement !== body && !hasTextBefore(start, start.parentElement)) start = start.parentElement;
  // And the rule drawn just above it.
  let prior = start.previousElementSibling;
  while (prior && prior.tagName !== "HR" && !prior.textContent.trim() && !prior.querySelector("img") && prior.previousElementSibling) prior = prior.previousElementSibling;
  if (prior && prior.tagName === "HR") start = prior;
  return start;
}

// Put quoted history behind a toggle. A message that is only a quote, such
// as a forward with nothing added, is left whole.
function foldQuotedHtml(html, id) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  if (!doc.body) return html;
  return foldQuotedIn(doc, id) ? doc.body.innerHTML : html;
}

// Fold the quoted history in a parsed message. True when it folded any.
function foldQuotedIn(doc, id) {
  const body = doc.body;
  if (!body) return false;
  const start = quoteStart(body);
  if (!start || !hasTextBefore(start, body)) return false;
  const range = doc.createRange();
  range.setStartBefore(start);
  range.setEndAfter(body.lastChild);
  const quoted = range.extractContents();
  const open = openQuotes.has(id);
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "quote-toggle";
  toggle.dataset.quoteToggle = id;
  toggle.setAttribute("aria-expanded", open ? "true" : "false");
  toggle.title = open ? "Hide quoted text" : "Show quoted text";
  toggle.setAttribute("aria-label", toggle.title);
  toggle.textContent = "…";
  const wrap = doc.createElement("div");
  wrap.className = "mail-quote";
  if (!open) wrap.hidden = true;
  wrap.appendChild(quoted);
  body.appendChild(toggle);
  body.appendChild(wrap);
  return true;
}

// ---- Legal footers: one short line until opened ----
const LEGAL_PHRASES = [
  /confidential/i, /privileged/i, /intended (solely |only )?for the (use of the )?(addressee|recipient|individual|person)/i,
  /received (this|the) (e-?mail|message|communication|transmission)? ?in error/i, /not the intended recipient/i,
  /unauthori[sz]ed (use|review|disclosure|distribution|copying)/i, /(delete|destroy) (it|this|all|any)( copies)?/i,
  /legally protected/i, /disclaimer/i, /do not (copy|disclose|distribute|forward)/i
];

function looksLegal(text) {
  if (text.length < 150 || text.length > 2500) return false;
  return LEGAL_PHRASES.filter(re => re.test(text)).length >= 2;
}

function makeToggle(doc, id, label, open) {
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "quote-toggle legal-toggle";
  toggle.dataset.quoteToggle = id;
  toggle.dataset.label = label;
  toggle.setAttribute("aria-expanded", open ? "true" : "false");
  toggle.title = (open ? "Hide " : "Show ") + label.toLowerCase();
  toggle.setAttribute("aria-label", toggle.title);
  toggle.textContent = label;
  return toggle;
}

function foldLegalHtml(html, id) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  if (!doc.body) return html;
  return foldLegalIn(doc, id) ? doc.body.innerHTML : html;
}

// The innermost blocks that read as a legal notice, outside the quote.
// Walked from the deepest up (#105): each block's text is read once, and a
// block is innermost when nothing below it was legal. Before, every block
// read the text of every block inside it again.
function legalBlocks(body) {
  const LEGAL_TAGS = "p, div, td, span, font, small";
  const all = [...body.querySelectorAll(LEGAL_TAGS)];
  const legalBelow = new Set();
  const found = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i];
    const legal = looksLegal(el.textContent.replace(/\s+/g, " ").trim());
    if (legal && !legalBelow.has(el) && !el.closest(".mail-quote")) found.push(el);
    if (legal || legalBelow.has(el)) {
      for (let up = el.parentElement; up && up !== body && !legalBelow.has(up); up = up.parentElement) legalBelow.add(up);
    }
  }
  return found.reverse();
}

function foldLegalIn(doc, id) {
  const body = doc.body;
  if (!body) return false;
  const blocks = legalBlocks(body);
  if (!blocks.length) return false;
  blocks.forEach((block, i) => {
    const key = id + ":legal" + i;
    const open = openQuotes.has(key);
    const wrap = doc.createElement(block.tagName === "TD" ? "div" : "div");
    wrap.className = "mail-quote mail-legal";
    if (!open) wrap.hidden = true;
    if (block.tagName === "TD") {
      // Keep table cells in place; fold their contents.
      while (block.firstChild) wrap.appendChild(block.firstChild);
      block.appendChild(makeToggle(doc, key, "Legal notice", open));
      block.appendChild(wrap);
    } else {
      block.replaceWith(makeToggle(doc, key, "Legal notice", open));
      const toggle = body.querySelector('[data-quote-toggle="' + CSS.escape(key) + '"]');
      wrap.appendChild(block);
      toggle.after(wrap);
    }
  });
  return true;
}

document.addEventListener("click", (ev) => {
  const btn = ev.target.closest && ev.target.closest("[data-quote-toggle]");
  if (!btn) return;
  ev.preventDefault();
  ev.stopPropagation();
  const id = btn.dataset.quoteToggle;
  const quote = btn.nextElementSibling;
  if (!quote || !quote.classList.contains("mail-quote")) return;
  const open = quote.hidden;
  quote.hidden = !open;
  if (open) openQuotes.add(id); else openQuotes.delete(id);
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  const what = btn.dataset.label ? btn.dataset.label.toLowerCase() : "quoted text";
  btn.title = (open ? "Hide " : "Show ") + what;
  btn.setAttribute("aria-label", btn.title);
  if (open) fitWideMail(btn.closest(".letter") || reading);
}, true);

// ---- Keep mail's class names apart from the app's ----
// A message's classes are renamed with an m- prefix, and so are the
// selectors in its own <style>, so it keeps its styling but can never pick
// up the app's (Slack's class="card" took the contact card's grid layout).
const MAIL_OWN_CLASSES = new Set(["body-write", "body-sig"]);

function mailClass(name) {
  return MAIL_OWN_CLASSES.has(name) ? name : "m-" + name;
}

function prefixMailClasses(html) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  if (!doc.body) return html;
  prefixMailClassesIn(doc);
  return doc.body.innerHTML;
}

function prefixMailClassesIn(doc) {
  doc.body.querySelectorAll("[class]").forEach(el => {
    el.setAttribute("class", el.getAttribute("class").split(/\s+/).filter(Boolean).map(mailClass).join(" "));
  });
}

function prefixSelector(selector) {
  return selector.replace(/\.(-?[_a-zA-Z][\w-]*)/g, (all, name) => "." + mailClass(name))
    .replace(/\[class(\s*[~|^$*]?=\s*)(["']?)([^"'\]]+)\2\]/g, (all, op, q, value) => `[class${op}"${value.split(/\s+/).map(mailClass).join(" ")}"]`);
}

function fittedMailHtml(html, allow, foldId, keepQuoted) {
  // As text, so nothing in the CSS can close the template and become markup.
  const css = esc(mailStyleText(html));
  // One parse for the class prefix and both folds (#105); each used to
  // parse and serialise the whole message again.
  const doc = new DOMParser().parseFromString(remoteMailHtml(html, allow).html, "text/html");
  let body = "";
  if (doc.body) {
    prefixMailClassesIn(doc);
    if (foldId) {
      if (!keepQuoted) foldQuotedIn(doc, foldId);
      foldLegalIn(doc, foldId);
    }
    body = doc.body.innerHTML;
  }
  if (!css.trim()) return body;
  return `<template class="mail-css">${css}</template>${body}`;
}

function stampText(value) {
  const text = String(value == null ? "" : value);
  const len = text.length;
  if (!len) return "0";
  const step = Math.max(1, Math.floor(len / 24));
  let hash = len;
  for (let i = 0; i < len; i += step) hash = Math.imul(hash, 31) + text.charCodeAt(i);
  return len.toString(36) + "." + (hash >>> 0).toString(36);
}

const letterHtmlCache = new Map();

function letterCacheKey(message) {
  const images = inlineImagesFor.get(message.id);
  return [
    message.id,
    stampText(message.bodyHtml),
    allowRemoteFor(message) ? "1" : "0",
    isForwardMail(message) ? "1" : "0",
    images && images.list ? String(images.list.length) : "0"
  ].join("\n");
}

function letterHtml(message) {
  if (message && message.needsBody) return `<p>${esc(message.preview || message.body || "")}</p>`;
  if (!message || !message.bodyHtml) return `<p>${esc((message && message.body) || "")}</p>`;
  if (!allowRemoteFor(message) && remotePictureMode() !== "never" && trustedByFrom(message)
      && remoteMailHtml(message.bodyHtml, false).blocked) checkSender(message);
  const key = letterCacheKey(message);
  const hit = letterHtmlCache.get(key);
  if (hit != null) {
    letterHtmlCache.delete(key);
    letterHtmlCache.set(key, hit);
    return hit;
  }
  const html = fittedMailHtml(withInlineImages(message, message.bodyHtml), allowRemoteFor(message), message.id, isForwardMail(message));
  letterHtmlCache.set(key, html);
  while (letterHtmlCache.size > 12) letterHtmlCache.delete(letterHtmlCache.keys().next().value);
  return html;
}

// A forward is sent for what it carries, so the forwarded part stays open
// (2026-10-27). Replies still fold their quoted history; "RE: FW:" is a reply.
function isForwardMail(message) {
  return /^\s*(fwd?|fw)\s*:/i.test(String((message && message.subject) || ""));
}

function isNeutralRule(value) {
  const sample = colourSample(value);
  if (!sample || sample.a < 0.35) return false;
  if (isPaperColour(value)) return true;
  const max = Math.max(sample.r, sample.g, sample.b);
  const min = Math.min(sample.r, sample.g, sample.b);
  const sat = max === min ? 0 : (max - min) / max;
  const light = (max + min) / 510;
  return sat <= 0.12 && light <= 0.2;
}

function hairlinePaint(el) {
  const style = el.getAttribute("style") || "";
  const declared = style.match(/(?:^|;)\s*background-color\s*:\s*([^;]+)/i)
    || style.match(/(?:^|;)\s*background\s*:\s*([^;]+)/i);
  const raw = (declared ? declared[1] : (el.getAttribute("bgcolor") || "")).trim();
  if (!raw || /url\(/i.test(raw)) return false;
  if (!isNeutralRule(raw)) return false;
  const height = parseFloat(el.getAttribute("height") || el.style.height);
  return Number.isFinite(height) && height > 0 && height <= 4;
}

// Dark mode turns a designed (or paper) mail over, as Outlook does: each
// colour is worked out here with the sum CSS invert(1) hue-rotate(180deg)
// does, and set on its element, so pictures stay as they are. It was a
// filter on the whole letter, but WebKitGTK's GPU compositing drops a
// filtered layer that large: on a tall mail on a high-DPI screen everything
// but the pictures vanished a moment after opening (2026-10-26, PetSmart).
const TURN_OVER = [[-0.574, 1.43, 0.144], [0.426, 0.43, 0.144], [0.426, 1.43, -0.856]];
const TURN_PROPS = ["color", "background-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color"];
const TURN_SKIP = new Set(["IMG", "VIDEO", "PICTURE", "SOURCE", "BR", "WBR", "STYLE", "TEMPLATE"]);

function rgbOf(value) {
  const match = String(value || "").match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/);
  if (!match) return null;
  const alpha = match[4] == null ? 1 : (match[4].endsWith("%") ? parseFloat(match[4]) / 100 : +match[4]);
  return { r: +match[1], g: +match[2], b: +match[3], a: alpha };
}

function turnedOver(sample) {
  const c = [1 - sample.r / 255, 1 - sample.g / 255, 1 - sample.b / 255];
  const out = TURN_OVER.map(row => Math.round(Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2])) * 255));
  return sample.a < 1 ? `rgba(${out.join(", ")}, ${sample.a})` : `rgb(${out.join(", ")})`;
}

function turnMailOver(root) {
  turnMailBack(root);
  // Read every colour first: a parent's new colour would otherwise be
  // inherited, read, and turned over a second time.
  const plan = [];
  [root, ...root.querySelectorAll("*")].forEach(node => {
    if (TURN_SKIP.has(node.tagName) || inMountedSignature(node)) return;
    const style = getComputedStyle(node);
    TURN_PROPS.forEach(prop => {
      if (prop.startsWith("border-") && !(parseFloat(style.getPropertyValue(prop.replace("-color", "-width"))) > 0)) return;
      const sample = rgbOf(style.getPropertyValue(prop));
      if (!sample || (prop !== "color" && sample.a === 0)) return;
      plan.push([node, prop, turnedOver(sample)]);
    });
  });
  root._turned = plan.map(([node, prop]) => [node, prop, node.style.getPropertyValue(prop), node.style.getPropertyPriority(prop)]);
  plan.forEach(([node, prop, value]) => node.style.setProperty(prop, value, "important"));
}

// Undo turnMailOver, before the mail's own styles are laid on again.
function turnMailBack(root) {
  const turned = root && root._turned;
  if (!turned) return;
  for (let i = turned.length - 1; i >= 0; i--) {
    const [node, prop, value, priority] = turned[i];
    if (value) node.style.setProperty(prop, value, priority);
    else node.style.removeProperty(prop);
  }
  root._turned = null;
}

function mailDesigned(root) {
  for (const el of root.querySelectorAll("[bgcolor], [style*='background']")) {
    if (inSignature(el)) continue;
    if (highlightOf(el)) continue;
    const style = el.getAttribute("style") || "";
    const fill = el.getAttribute("bgcolor") || ((style.match(/background(?:-color)?\s*:\s*([^;]+)/i) || [])[1] || "");
    const bare = fill.replace(/!important/i, "").trim();
    if (!bare || /^(transparent|none|inherit|initial|unset)$/i.test(bare)) continue;
    if (/url\(/i.test(bare)) return true;
    const sample = colourSample(bare);
    if (sample && sample.a >= 0.35 && !isPaperColour(bare)) return true;
  }
  return false;
}

function mailPaperStructure(root) {
  if (root.querySelector(".st-Background, .st-Wrapper, .st-Email")) return false;
  let rules = 0;
  const nodes = root.querySelectorAll("td, th, div, table, span, p");
  for (const el of nodes) {
    if (inSignature(el) || !hairlinePaint(el)) continue;
    rules += 1;
    if (rules >= 2) return true;
  }
  return false;
}

const MAIL_LAYOUT = new Set("width max-width min-width height min-height max-height display font-size line-height padding padding-top padding-right padding-bottom padding-left margin margin-top margin-right margin-bottom margin-left float box-sizing vertical-align text-align border-spacing border-collapse".split(" "));

function mediaFitsPane(prelude, pane) {
  const query = prelude.replace(/@media/i, "").toLowerCase();
  if (query.includes("prefers-color-scheme") || query.includes("print")) return false;
  const max = query.match(/max-width\s*:\s*([\d.]+)px/);
  const min = query.match(/min-width\s*:\s*([\d.]+)px/);
  if (!max && !min) return false;
  if (max && pane > parseFloat(max[1])) return false;
  if (min && pane < parseFloat(min[1])) return false;
  return true;
}

function selectorFitsMail(selector) {
  const text = selector.trim();
  if (!text || text.length > 300) return false;
  if (/hover|active|focus|visited|:root|\bhtml\b|\bbody\b/i.test(text)) return false;
  return true;
}

// Looks a message's own stylesheet may set, beyond layout. Never images.
const MAIL_LOOK = new Set("color background-color border border-top border-right border-bottom border-left border-color border-style border-width border-radius font-weight font-style font-family text-decoration text-transform letter-spacing white-space".split(" "));

// An element's style as the mail set it, before its stylesheet was applied.
// Kept off the DOM, so nothing in a message can claim to be a saved style.
const savedMailStyle = new WeakMap();

// What the message set directly on an element wins over its stylesheet.
function ownInline(el) {
  if (!el._ownInline) {
    const probe = document.createElement("span");
    probe.setAttribute("style", savedMailStyle.has(el) ? savedMailStyle.get(el) : (el.getAttribute("style") || ""));
    el._ownInline = probe.style;
  }
  return el._ownInline;
}

function applyMailDeclarations(el, body, topLevel) {
  body.split(";").forEach(part => {
    const index = part.indexOf(":");
    if (index < 0) return;
    const name = part.slice(0, index).trim().toLowerCase();
    const raw = part.slice(index + 1).trim();
    if (!/^[a-z-]+$/.test(name) || !raw || raw.length > 80) return;
    if (!MAIL_LAYOUT.has(name) && !(topLevel && MAIL_LOOK.has(name))) return;
    if (/url\(|image-set|image\(|cross-fade|element\(|\\|expression\(|javascript:|@import|-moz-binding/i.test(raw)) return;
    const important = /!important\s*$/i.test(raw);
    const clean = raw.replace(/!important\s*$/i, "").trim();
    if (!clean) return;
    // The element's own style wins, as in CSS: always over a plain rule,
    // and over an !important rule when it is !important itself.
    const own = ownInline(el);
    if (own.getPropertyValue(name) && (!important || own.getPropertyPriority(name) === "important")) return;
    if (!savedMailStyle.has(el)) savedMailStyle.set(el, el.getAttribute("style") || "");
    el.style.setProperty(name, clean, important ? "important" : "");
  });
}

function applyMailRuleList(root, css, pane, applyRules) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--/g, "").replace(/-->/g, "");
  let i = 0;
  const skipSpace = () => { while (i < text.length && /\s/.test(text[i])) i += 1; };
  const readBlock = () => {
    if (text[i] !== "{") return "";
    i += 1;
    let depth = 1;
    const start = i;
    while (i < text.length && depth) {
      if (text[i] === "{") depth += 1;
      else if (text[i] === "}") depth -= 1;
      if (depth) i += 1;
    }
    const body = text.slice(start, i);
    if (text[i] === "}") i += 1;
    return body;
  };
  while (i < text.length) {
    skipSpace();
    if (i >= text.length) break;
    if (text.startsWith("@", i)) {
      const brace = text.indexOf("{", i);
      if (brace < 0) break;
      const prelude = text.slice(i, brace);
      i = brace;
      const body = readBlock();
      if (/^@media/i.test(prelude) && mediaFitsPane(prelude, pane)) applyMailRuleList(root, body, pane, "media");
      continue;
    }
    const brace = text.indexOf("{", i);
    if (brace < 0) break;
    const selector = text.slice(i, brace);
    i = brace;
    const body = readBlock();
    if (!applyRules) continue;
    selector.split(",").forEach(part => {
      const one = part.trim();
      if (!selectorFitsMail(one)) return;
      let nodes = [];
      try { nodes = [...root.querySelectorAll(prefixSelector(one))]; } catch (e) { return; }
      nodes.forEach(node => { if (!inMountedSignature(node)) applyMailDeclarations(node, body, applyRules === "top"); });
    });
  }
}

function applyMailStyles(root, css, pane) {
  root.querySelectorAll("*").forEach(node => {
    if (!savedMailStyle.has(node)) return;
    const saved = savedMailStyle.get(node);
    if (saved) node.setAttribute("style", saved);
    else node.removeAttribute("style");
  });
  try { applyMailRuleList(root, css, pane, "top"); } catch (e) { /* a broken stylesheet leaves the message readable */ }
}

// Dark mode keeps a plain mail's own text colours, as Outlook does
// (2026-10-23, Kai's signature: orange "T:" labels, a grey name): each
// keeps its hue and is lightened enough to read on the dark pane. Black and
// greys turn light. The colour rides in --dark-ink; light view ignores it.
const darkInkCache = new Map();
function darkInkFor(value) {
  const key = String(value || "").trim().toLowerCase();
  if (darkInkCache.has(key)) return darkInkCache.get(key);
  const sample = colourSample(key);
  let out = "";
  if (sample && sample.a >= 0.35) {
    const r = sample.r / 255, g = sample.g / 255, b = sample.b / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const l = (max + min) / 2;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = Math.round(((h * 60) + 360) % 360);
    const light = sat < 0.15
      ? Math.min(0.92, Math.max(0.6, 1 - l))
      : (l >= 0.6 ? l : Math.min(0.8, Math.max(0.6, 1 - l * 0.8)));
    out = `hsl(${h} ${Math.round(sat * 100)}% ${Math.round(light * 100)}%)`;
  }
  darkInkCache.set(key, out);
  return out;
}

// Inline elements with a fill are highlights (2026-10-23): kept as they
// are in dark mode, with dark text on them.
const MARK_TAGS = new Set(["SPAN", "FONT", "MARK", "B", "STRONG", "I", "EM", "U", "A", "SUB", "SUP", "S", "CODE"]);
function highlightOf(node) {
  if (!node || !node.style || !MARK_TAGS.has(node.tagName)) return "";
  const fill = node.style.backgroundColor || "";
  const sample = fill && colourSample(fill);
  return sample && sample.a >= 0.35 ? fill : "";
}

function markDarkInks(root) {
  root.querySelectorAll("*").forEach(node => {
    if (inMountedSignature(node)) return;
    const fill = highlightOf(node);
    if (fill) {
      node.style.setProperty("--mark-bg", fill);
      node.setAttribute("data-mark-bg", "");
    } else if (node.hasAttribute("data-mark-bg")) {
      node.style.removeProperty("--mark-bg");
      node.removeAttribute("data-mark-bg");
    }
    const own = (node.style && node.style.color) || (node.tagName === "FONT" && node.getAttribute("color")) || "";
    // On a highlight the sender's own colour reads as it is.
    const onMark = !!(node.closest && node.closest("[data-mark-bg]"));
    const ink = own ? (onMark ? own : darkInkFor(own)) : "";
    if (ink) {
      node.style.setProperty("--dark-ink", ink);
      node.setAttribute("data-dark-ink", "");
    } else if (node.hasAttribute("data-dark-ink")) {
      node.style.removeProperty("--dark-ink");
      node.removeAttribute("data-dark-ink");
    }
  });
}

// Read every size first, then write (#105): a read after each write made
// the engine lay the letter out again for every large node.
function capLargeMailType(el) {
  const large = [];
  el.querySelectorAll("*").forEach(node => {
    if (inSignature(node)) return;
    const style = getComputedStyle(node);
    const size = parseFloat(style.fontSize);
    if (!(size > 22)) return;
    const leading = parseFloat(style.lineHeight);
    large.push({ node, tall: Number.isFinite(leading) && leading > 22 * 1.5 });
  });
  large.forEach(({ node, tall }) => {
    node.style.setProperty("font-size", "22px", "important");
    if (tall) node.style.setProperty("line-height", "1.35", "important");
  });
}

function fitWideMail(root) {
  const scope = root || document;
  if (!scope.querySelectorAll) return;
  mountReadSignatures(scope);
  scope.querySelectorAll(".letter-fit").forEach(el => {
    if (el.closest("[hidden]")) return;
    el.style.zoom = "";
    const pane = el.clientWidth;
    if (pane < 40) return;
    el._fitGen = (el._fitGen || 0) + 1;
    const gen = el._fitGen;
    if (el._mailCss == null) {
      const cssNode = el.querySelector("template.mail-css");
      el._mailCss = cssNode ? (cssNode.content.textContent || "") : "";
      if (cssNode) cssNode.remove();
    }
    turnMailBack(el);
    if (el._mailCss) applyMailStyles(el, el._mailCss, pane);
    const paper = mailPaperStructure(el);
    const host = el.closest(".letter, .history-body");
    if (host) host.classList.toggle("mail-paper", paper);
    // A designed mail — coloured blocks, a logo tile — is turned dark as a
    // whole in dark mode, as Outlook does, rather than having its colours
    // stripped (2026-10-23).
    if (host) host.classList.toggle("mail-designed", !paper && mailDesigned(el));
    if (!paper) markDarkInks(el);
    if (host && (paper || host.classList.contains("mail-designed")) && !host.classList.contains("light-view") && signatureDark()) turnMailOver(el);
    if (el.scrollWidth > pane + 1) loosenWideMail(el, pane);
    if (paper) return;
    const nodes = [...el.querySelectorAll("*")].filter(node => !inSignature(node));
    const sizes = [];
    const finish = () => {
      if (!el.isConnected || el._fitGen !== gen) return;
      raiseSmallMailType(el, nodes, sizes);
      shareMailColumns(el);
      if (pane <= 657) capLargeMailType(el);
    };
    if (nodes.length <= 160) {
      readMailType(nodes, 0, nodes.length, sizes);
      finish();
      return;
    }
    let index = 0;
    const step = () => {
      if (!el.isConnected || el._fitGen !== gen) return;
      readMailType(nodes, index, index + 40, sizes);
      index += 40;
      if (index < nodes.length) requestAnimationFrame(step);
      else finish();
    };
    requestAnimationFrame(step);
  });
}

// Message list: Comfortable shows a preview line and the first attachment;
// Compact is two lines a message, with a paperclip for attachments.
const LIST_DENSITIES = ["compact", "comfortable", "roomy"];
let listDensity = (() => { try { const saved = localStorage.getItem("mailroom-list-density"); return LIST_DENSITIES.includes(saved) ? saved : "comfortable"; } catch (e) { return "comfortable"; } })();

// ---- Zoom: the whole app larger or smaller, every window alike (#236) ----
// The app applies it (set_zoom in lib.rs), to windows opened later as well.
// Mailroom in a browser leaves zoom, and its keys, to the browser.
const ZOOMS = [80, 90, 100, 110, 125, 150, 175, 200];
const canZoom = !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);

// Read each time: another window may have changed it.
function savedZoom() {
  try {
    const saved = Number(localStorage.getItem("mailroom-zoom"));
    return ZOOMS.includes(saved) ? saved : 100;
  } catch (e) { return 100; }
}

function setZoom(percent) {
  try { localStorage.setItem("mailroom-zoom", String(percent)); } catch (e) {}
  tauriInvoke("set_zoom", { percent }).catch(() => {});
  paintZoomChoice();
  toast("Zoom " + percent + "%", percent === 100 ? null : { label: "Reset", run: () => setZoom(100) });
}

function stepZoom(dir) {
  const at = ZOOMS.indexOf(savedZoom()) + dir;
  setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, at))]);
}

function paintZoomChoice() {
  const select = document.getElementById("app-zoom");
  if (select) select.value = String(savedZoom());
}

if (canZoom) {
  // The main window sets it for the whole app as Mailroom starts.
  if (!sideWindow && savedZoom() !== 100) tauriInvoke("set_zoom", { percent: savedZoom() }).catch(() => {});
  // Ahead of every other key handler, so it works while writing, in a dialog
  // and in the attachment viewer.
  document.addEventListener("keydown", (ev) => {
    if (!ev.ctrlKey || ev.altKey || ev.metaKey) return;
    // "+" needs Shift on some keyboards. "0" does on a French one, so that
    // key counts without it.
    const dir = ev.key === "+" || (ev.key === "=" && !ev.shiftKey) ? 1
      : ev.key === "-" ? -1
      : ev.key === "0" || (ev.code === "Digit0" && !ev.shiftKey) ? 0 : null;
    if (dir === null) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (dir) stepZoom(dir); else setZoom(100);
  }, true);
}
document.body.dataset.listDensity = listDensity;
// Preview text under each message: none, one line or two, as Outlook's
// Settings > Layout has it (#122). Compact has none whatever this says.
let listPreview = (() => { try { const v = localStorage.getItem("mailroom-list-preview"); return v === "none" || v === "2" ? v : "1"; } catch (e) { return "1"; } })();
document.body.dataset.listPreview = listPreview;

// Reading text: Comfortable lifts small mail text to 16 px, Compact to 14 px.
let readSize = (() => { try { return localStorage.getItem("mailroom-read-size") === "compact" ? "compact" : "comfortable"; } catch (e) { return "comfortable"; } })();
document.body.dataset.readSize = readSize;

function mailTextFloor() {
  return readSize === "compact" ? 14 : 16;
}

// Small mail type is enlarged in proportion, as Outlook zooms it: the body
// text comes up to the floor and everything else by the same factor, so a
// signature written smaller than the body stays smaller (2026-10-23,
// Kai's T:/C:/E: lines had all been raised to the body's size). Sizes are
// all read before any is written, so nothing is scaled twice.
function readMailType(nodes, start, end, sizes) {
  for (let i = start; i < end && i < nodes.length; i++) {
    const node = nodes[i];
    const style = getComputedStyle(node);
    let text = 0, quoted = 0;
    // Quoted history and a legal footer are not the message. A long one in
    // small type must not decide the size of the words being read, whether
    // it is folded away or open.
    const inQuote = !!(node.closest && node.closest(".mail-quote"));
    node.childNodes.forEach(child => {
      if (child.nodeType !== 3) return;
      const n = child.textContent.trim().length;
      if (!inQuote) text += n;
      else if (!node.closest(".mail-legal")) quoted += n;
    });
    sizes[i] = { size: parseFloat(style.fontSize), leading: style.lineHeight, text, quoted };
  }
}

// Fewer characters than this above quoted mail is a signature, not a note.
const QUOTED_NOTE_MIN = 120;
// Text in one size, from the top, that makes it the body's size.
const LEAD_TEXT_MIN = 40;

function raiseSmallMailType(root, nodes, sizes) {
  const floor = mailTextFloor();
  // The body's size: the one most of the text is set in.
  const weight = new Map();
  sizes.forEach(item => { if (item && item.text && item.size >= 6) weight.set(item.size, (weight.get(item.size) || 0) + item.text); });
  let body = 0, most = 0, own = 0, quoted = 0;
  weight.forEach((count, size) => { if (count > most) { most = count; body = size; } });
  // A short note above a longer signature in smaller type: the note is the
  // body, not the signature's address lines and notices (2026-11-27, an 11pt
  // three-line reply over an 8pt signature was drawn at 22 px). The first
  // size with a sentence's worth of text leads; a headline does not.
  const lead = sizes.find(item => item && item.text && item.size >= 6 && (weight.get(item.size) || 0) >= LEAD_TEXT_MIN);
  if (lead && lead.size > body && lead.size < 20) body = lead.size;
  sizes.forEach(item => { if (item) { own += item.text || 0; quoted += item.quoted || 0; } });
  // A forward with no note of its own, only the forwarder's signature: the
  // signature's small contact lines are not a body to size the forwarded
  // mail by (2026-11-17, a 12pt forward was drawn at 1.23 times).
  const signatureOnly = quoted > 0 && own < QUOTED_NOTE_MIN;
  if (!body || body >= floor || signatureOnly) {
    // Body already large enough: only lift what is too small to read.
    nodes.forEach((node, i) => { const item = sizes[i]; if (item && item.size >= 8 && item.size < 11) node.style.setProperty("font-size", "11px", "important"); });
    return;
  }
  const factor = Math.min(floor / body, 2);
  const rootSize = parseFloat(getComputedStyle(root).fontSize);
  const index = new Map(nodes.map((node, i) => [node, i]));
  nodes.forEach((node, i) => {
    const item = sizes[i];
    if (!item || !(item.size >= 6)) return;
    // Only where the size changes; the rest inherits the scaled size.
    const j = index.get(node.parentElement);
    const inherited = j != null && sizes[j] ? sizes[j].size : rootSize;
    if (Math.abs(item.size - inherited) < 0.01) return;
    const size = Math.round(item.size * factor * 10) / 10;
    node.style.setProperty("font-size", size + "px", "important");
    if (/px$/.test(item.leading)) node.style.setProperty("line-height", Math.round(parseFloat(item.leading) * factor * 10) / 10 + "px", "important");
  });
}

function mailAuthorWidth(cell) {
  if (!cell.dataset.mailW) cell.dataset.mailW = (cell.style.width || "").trim();
  return cell.dataset.mailW;
}

// Every table is measured first and changed after (#105); measuring each
// after the one before was changed laid the letter out once per table.
function shareMailColumns(el) {
  const plans = [];
  const shrink = [];
  el.querySelectorAll("table").forEach(table => {
    if (inSignature(table)) return;
    const row = [...table.rows].find(r => r.cells.length > 1);
    if (!row) return;
    const described = [...row.cells].map(cell => {
      const text = (cell.innerText || "").replace(/\s+/g, " ").trim();
      const declared = mailAuthorWidth(cell);
      const px = /px$/.test(declared) ? parseFloat(declared) : NaN;
      const chrome = !text && Number.isFinite(px) && px <= 32;
      return { cell, text, px, chrome };
    });
    const content = described.filter(item => !item.chrome);
    if (content.length < 2) return;
    const starved = content.some(item => {
      const w = item.cell.getBoundingClientRect().width;
      if (Number.isFinite(item.px) && item.px >= 24 && w + 1 < item.px * 0.8) return true;
      return item.text.length > 0 && item.text.length <= 20 && item.cell.scrollWidth > item.cell.clientWidth + 1;
    });
    if (!starved && table.dataset.mailShared !== "1") return;
    const host = table.parentElement ? table.parentElement.clientWidth : el.clientWidth;
    if (host < 40) return;
    plans.push({ table, described, content, host });
  });
  plans.forEach(({ table, described, content, host }) => {
    table.dataset.mailShared = "1";
    table.style.setProperty("width", "100%", "important");
    table.style.setProperty("max-width", "100%", "important");
    table.style.setProperty("table-layout", "fixed", "important");
    table.style.setProperty("min-width", "0", "important");
    const chromePx = described.filter(item => item.chrome).reduce((sum, item) => sum + item.px, 0);
    const share = Math.max(32, (host - chromePx) / content.length);
    described.forEach(item => {
      const width = item.chrome ? item.px : share;
      item.cell.style.setProperty("width", width + "px", "important");
      item.cell.style.setProperty("max-width", width + "px", "important");
      item.cell.style.setProperty("min-width", "0", "important");
    });
    content.forEach(item => {
      const nodes = [item.cell, ...item.cell.querySelectorAll("span, a, p, div, font, td, th")];
      let size = share < 96 ? Math.max(11, Math.round(share / 6)) : 16;
      const apply = px => nodes.forEach(node => node.style.setProperty("font-size", px + "px", "important"));
      apply(size);
      item.cell.querySelectorAll("table").forEach(inner => {
        inner.style.setProperty("width", "100%", "important");
        inner.style.setProperty("max-width", "100%", "important");
        inner.style.setProperty("table-layout", "fixed", "important");
      });
      if (item.text.length > 0 && item.text.length <= 20) shrink.push({ cell: item.cell, size, apply });
    });
  });
  // A short label that still overflows steps down a pixel at a time, once
  // every table has its widths.
  shrink.forEach(({ cell, apply, size }) => {
    while (size > 11 && cell.scrollWidth > cell.clientWidth + 1) {
      size -= 1;
      apply(size);
    }
  });
}

function loosenWideMail(el, pane) {
  el.querySelectorAll("table, td, th, img, video, div, center, p").forEach(node => {
    if (inSignature(node)) return;
    const attr = parseFloat(node.getAttribute("width"));
    const styled = (node.style.width || "").trim();
    const minW = (node.style.minWidth || "").trim();
    const tooWide = (attr > pane) || (styled.endsWith("px") && parseFloat(styled) > pane);
    if (tooWide) {
      node.style.setProperty("width", node.tagName === "TABLE" ? "100%" : "auto", "important");
      node.style.setProperty("max-width", "100%", "important");
      if (node.tagName === "IMG" || node.tagName === "VIDEO") {
        node.style.setProperty("height", "auto", "important");
      }
      if (node.tagName === "TABLE") node.style.setProperty("table-layout", "fixed", "important");
    }
    if (minW.endsWith("px") && parseFloat(minW) > pane) {
      node.style.setProperty("min-width", "0", "important");
    }
  });
}

function remoteBar(message) {
  if (!message || !message.bodyHtml || allowRemoteFor(message)) return "";
  if (!remoteMailHtml(message.bodyHtml, false).blocked) return "";
  const domain = organisationalDomain(message.email);
  const trusted = trustedByFrom(message);
  const failed = trusted && senderVerified.get(message.id) === false;
  const trust = domain && !trusted
    ? `<button type="button" data-trust-sender="${esc(message.id)}">Add ${esc(domain)} to Safe senders</button>`
    : "";
  const why = failed
    ? "Some content was blocked: this message didn't pass its sender checks, so it may not be from " + esc(message.email) + "."
    : trusted ? "Checking the sender before showing blocked content…" : "Some content in this message was blocked.";
  return `<div class="remote-bar" role="status">
    <p>${why}</p>
    <button type="button" data-show-remote="${esc(message.id)}" title="This message only">Show blocked content</button>
    ${trust}
  </div>`;
}

const SEND_DELAY_DEFAULT = 10;
const SEND_DELAY_MAX = 120;
let sendDelay = loadSendDelay();

function loadSendDelay() {
  try {
    const raw = localStorage.getItem("mailroom-send-delay");
    if (raw == null || raw === "") return SEND_DELAY_DEFAULT;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > SEND_DELAY_MAX) return SEND_DELAY_DEFAULT;
    return n;
  } catch (e) {
    return SEND_DELAY_DEFAULT;
  }
}

function sendDelayError(value) {
  const text = String(value == null ? "" : value).trim();
  if (!text) return "Enter a number of seconds.";
  if (!/^\d+$/.test(text)) return "Enter a whole number from 0 to 120.";
  const n = Number(text);
  if (n > SEND_DELAY_MAX) return "Enter a whole number from 0 to 120.";
  return "";
}

function rememberSendDelay(seconds) {
  sendDelay = seconds;
  try { localStorage.setItem("mailroom-send-delay", String(seconds)); } catch (e) {}
}

function delayPhrase(seconds) {
  return seconds === 1 ? "1 second" : seconds + " seconds";
}

const MAIL_SYNC_DEFAULT = 365;
const CAL_SYNC_BACK_DEFAULT = 183;
const CAL_SYNC_AHEAD_DEFAULT = 365;
const SYNC_DAYS_MAX = 3650;

function loadSyncDays(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > SYNC_DAYS_MAX) return fallback;
    return n;
  } catch (e) {
    return fallback;
  }
}

let mailSyncDays = loadSyncDays("mailroom-mail-sync-days", MAIL_SYNC_DEFAULT);
let calSyncBack = loadSyncDays("mailroom-cal-sync-back", CAL_SYNC_BACK_DEFAULT);
let calSyncAhead = loadSyncDays("mailroom-cal-sync-ahead", CAL_SYNC_AHEAD_DEFAULT);

function syncDaysError(value) {
  const text = String(value == null ? "" : value).trim();
  if (!/^\d+$/.test(text)) return "Enter a whole number from 1 to 3650.";
  const n = Number(text);
  if (n < 1 || n > SYNC_DAYS_MAX) return "Enter a whole number from 1 to 3650.";
  return "";
}

function syncSinceIso(days) {
  const count = Number.isInteger(days) ? days : mailSyncDays;
  const today = todayDate();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  start.setDate(start.getDate() - count);
  return start.toISOString();
}

function rememberSyncWindow(mailDays, backDays, aheadDays) {
  mailSyncDays = mailDays;
  calSyncBack = backDays;
  calSyncAhead = aheadDays;
  try {
    localStorage.setItem("mailroom-mail-sync-days", String(mailDays));
    localStorage.setItem("mailroom-cal-sync-back", String(backDays));
    localStorage.setItem("mailroom-cal-sync-ahead", String(aheadDays));
  } catch (e) {}
  folderSyncToken += 1;
  calendarSyncToken += 1;
  loadedLiveFolders.clear();
  folderPage.clear();
  searchFoldersLoaded.clear();
  calendarSynced.clear();
  searchPrimed = false;
  invalidateSearchHits();
  if (!inDesktop()) return;
  if (view === "mail") {
    if (account === "all") ensureUnifiedFolder(box);
    else ensureFolderMessages(account, box);
    if (searchActive()) ensureSearchCache();
  } else if (view === "calendar") refreshLiveCalendar();
}

setTimeout(() => { applySpelling(spellingPref()); }, 0);

// Settings > Appearance: the theme and every look-and-feel choice on one
// page (1.9.1, #133). The theme used to be a button in the title bar; the
// command bar (Ctrl+K, "Theme: …") still has it too.
function themeNames() {
  const names = { system: "System", light: "Light", dark: "Dark" };
  if (omarchyLook) names.omarchy = "Omarchy (" + String(omarchyLook.theme || "theme").slice(0, 40) + ")";
  return names;
}

function renderAppearanceSettings(body) {
  const theme = themeChoice();
  body.innerHTML = `
    <section class="notify-setting">
      <h2>Theme</h2>
      <label class="field">Colours
        <select id="theme-choice">
          ${Object.entries(themeNames()).map(([value, name]) => `<option value="${value}"${value === theme ? " selected" : ""}>${esc(name)}</option>`).join("")}
        </select>
        <span class="field-hint">System follows your desktop's light or dark setting.${omarchyLook ? " Omarchy follows the Omarchy theme, its font and its corners, as the theme changes." : ""} Also in the command bar (Ctrl+K).</span>
      </label>
    </section>
    ${canZoom ? `<section class="notify-setting">
      <h2>Zoom</h2>
      <label class="field">Size of everything
        <select id="app-zoom">
          ${ZOOMS.map(z => `<option value="${z}"${z === savedZoom() ? " selected" : ""}>${z}%</option>`).join("")}
        </select>
        <span class="field-hint">For every Mailroom window. Ctrl+= and Ctrl+- change it from anywhere, and Ctrl+0 goes back to 100%.</span>
      </label>
    </section>` : ""}
    <section class="notify-setting">
      <h2>Folder list</h2>
      <label class="field">Show
        <select id="folder-list">
          <option value="short"${folderList === "short" ? " selected" : ""}>Short: folders with something in them</option>
          <option value="full"${folderList === "full" ? " selected" : ""}>Full: every folder, as in Outlook</option>
        </select>
        <span class="field-hint">Short always keeps Inbox, Drafts, Sent and Outbox, plus the folder you are in and folders with unread mail. The rest are one click away under More folders.</span>
      </label>
    </section>
    <section class="notify-setting">
      <h2>Message list</h2>
      <label class="field">Density
        <select id="list-density">
          <option value="comfortable"${listDensity === "comfortable" ? " selected" : ""}>Comfortable</option>
          <option value="compact"${listDensity === "compact" ? " selected" : ""}>Compact</option>
          <option value="roomy"${listDensity === "roomy" ? " selected" : ""}>Roomy</option>
        </select>
        <span class="field-hint">Compact shows two lines a message and a paperclip for attachments, so about twice as many fit. Roomy gives each message more air, for a large or touch screen.</span>
      </label>
      <label class="field">Preview text
        <select id="list-preview">
          <option value="none"${listPreview === "none" ? " selected" : ""}>None</option>
          <option value="1"${listPreview === "1" ? " selected" : ""}>1 line</option>
          <option value="2"${listPreview === "2" ? " selected" : ""}>2 lines</option>
        </select>
        <span class="field-hint">The start of each message under its subject. Compact never shows it.</span>
      </label>
    </section>
    <section class="notify-setting">
      <h2>Reading text</h2>
      <label class="field">Size
        <select id="read-size">
          <option value="comfortable"${readSize === "comfortable" ? " selected" : ""}>Comfortable</option>
          <option value="compact"${readSize === "compact" ? " selected" : ""}>Compact</option>
        </select>
        <span class="field-hint">Compact shows mail text at 14 px, close to Outlook, so more fits on screen.</span>
      </label>
    </section>
  `;
  const themeSelect = body.querySelector("#theme-choice");
  themeSelect.onchange = () => setTheme(themeSelect.value);
  const zoomSelect = body.querySelector("#app-zoom");
  if (zoomSelect) zoomSelect.onchange = () => setZoom(Number(zoomSelect.value));
  const folderListSelect = body.querySelector("#folder-list");
  folderListSelect.onchange = () => {
    folderList = folderListSelect.value === "full" ? "full" : "short";
    try { localStorage.setItem("mailroom-folder-list", folderList); } catch (e) {}
    toast(folderList === "full" ? "Full folder list" : "Short folder list");
  };
  const densitySelect = body.querySelector("#list-density");
  densitySelect.onchange = () => {
    listDensity = LIST_DENSITIES.includes(densitySelect.value) ? densitySelect.value : "comfortable";
    document.body.dataset.listDensity = listDensity;
    try { localStorage.setItem("mailroom-list-density", listDensity); } catch (e) {}
    toast(listDensity === "compact" ? "Compact message list" : listDensity === "roomy" ? "Roomy message list" : "Comfortable message list");
  };
  const previewSelect = body.querySelector("#list-preview");
  previewSelect.onchange = () => {
    listPreview = previewSelect.value === "none" || previewSelect.value === "2" ? previewSelect.value : "1";
    document.body.dataset.listPreview = listPreview;
    try { localStorage.setItem("mailroom-list-preview", listPreview); } catch (e) {}
    toast(listPreview === "none" ? "No preview text" : listPreview === "2" ? "Two lines of preview text" : "One line of preview text");
  };
  const readSelect = body.querySelector("#read-size");
  readSelect.onchange = () => {
    readSize = readSelect.value === "compact" ? "compact" : "comfortable";
    document.body.dataset.readSize = readSize;
    try { localStorage.setItem("mailroom-read-size", readSize); } catch (e) {}
    toast(readSize === "compact" ? "Compact reading text" : "Comfortable reading text");
  };
}

function renderMailSettings(body) {
  body.innerHTML = `
    <p class="field-hint">After Send, the message waits in Outbox. Undo brings it back as a draft. When the delay ends, it is sent and filed in Sent. Set this to 0 to send straight away. The delay stays on this computer.</p>
    <form id="send-delay-form">
      <label class="field">Send delay
        <span class="client-id-row">
          <input id="send-delay" name="delay" inputmode="numeric" aria-label="Send delay in seconds" autocomplete="off" spellcheck="false" value="${sendDelay}">
          <button class="ghost" type="submit" id="save-send-delay">Save</button>
        </span>
        <span class="field-hint">Seconds.</span>
      </label>
      <p class="form-error" id="send-delay-error" hidden></p>
    </form>
    <section class="notify-setting">
      <h2>Meeting invites</h2>
      <label class="check-row"><input type="checkbox" id="tidy-invites"${tidyInvites ? " checked" : ""}> After answering an invite, move it to Deleted Items</label>
      <p class="field-hint">As Outlook does. The meeting stays on your calendar.</p>
    </section>
    <section class="notify-setting">
      <h2>Mark as read</h2>
      <label class="field">Mark a message as read
        <select id="mark-read-when">
          <option value="open"${markReadWhen === "open" ? " selected" : ""}>When it opens in the reading pane</option>
          <option value="delay"${markReadWhen === "delay" ? " selected" : ""}>After it has been open for 5 seconds</option>
          <option value="leave"${markReadWhen === "leave" ? " selected" : ""}>When I move to another message</option>
          <option value="never"${markReadWhen === "never" ? " selected" : ""}>Never: only when I mark it</option>
        </select>
        <span class="field-hint">As in Outlook. Opening a message in its own window always marks it read. Ctrl+Q marks read whatever this says.</span>
      </label>
    </section>
    <section class="notify-setting">
      <h2>Focused Inbox</h2>
      <label class="check-row"><input type="checkbox" id="focused-on"${focusedInbox ? " checked" : ""}> Sort my Inbox into Focused and Other</label>
      <p class="field-hint">Microsoft sorts it, as in Outlook; for a Google account, Other is Gmail's Promotions, Social, Updates and Forums tabs. New-mail alerts are for Focused only.</p>
    </section>
    <section class="notify-setting">
      <h2>Pasting</h2>
      <label class="field">Paste into a message
        <select id="paste-way">${Object.entries(PASTE_WAYS).map(([key, name]) => `<option value="${key}"${key === pasteWay ? " selected" : ""}>${name}</option>`).join("")}</select>
        <span class="field-hint">Merge keeps bold, links and lists and uses the message's own font. Markdown turns into formatting, unless you keep text only. The button that appears after a paste changes that one, and Ctrl+Shift+V always pastes text only.</span>
      </label>
    </section>
    <section class="notify-setting" id="spelling-setting">
      <h2>Spelling</h2>
      <label class="check-row"><input type="checkbox" id="spell-on"${spellingPref().enabled ? " checked" : ""}> Check spelling as I type</label>
      <label class="check-row"><input type="checkbox" id="spell-send"${spellingPref().beforeSend ? " checked" : ""}> Check spelling before sending</label>
      <label class="field">Language
        <select id="spell-lang" aria-label="Spelling language"><option>Loading…</option></select>
      </label>
      <p class="field-hint" id="spell-note">Right-click a word underlined in red to choose a correction.</p>
    </section>
    <section class="notify-setting">
      <h2>New mail</h2>
      <label class="field">Check for new mail
        <select id="poll-minutes">${POLL_CHOICES.map(n => `<option value="${n}"${n === pollMinutes ? " selected" : ""}>${pollLabel(n)}</option>`).join("")}</select>
        <span class="field-hint">While Mailroom is open. The refresh button above the message list, or F5, checks straight away.</span>
      </label>
      <label class="check-row"><input type="checkbox" id="notify-new-mail"${notifyNewMail ? " checked" : ""}> Show a desktop notification for new mail in the Inbox</label>
      <p class="field-hint">Notifications appear only when the window is not in front.</p>
    </section>
    <section class="notify-setting" id="alert-setting">
      <h2>Always alert me for</h2>
      <p class="field-hint">Mail from these senders, or with these words in the subject, always gets its own notification: in any folder, even one a rule moved it to; in Other; and even with the notification above off. Not Junk, Deleted, Sent or Drafts.</p>
      <div class="alert-list" id="alert-list"></div>
      <form class="alert-add" id="alert-add">
        <select name="kind" aria-label="Kind"><option value="sender">From</option><option value="words">Subject has</option></select>
        <input name="value" autocomplete="off" spellcheck="false" aria-label="Sender or words" placeholder="name@example.com, or @example.com">
        <select name="account" aria-label="Account"${Object.keys(accounts).length > 1 ? "" : " hidden"}><option value="">All accounts</option>${Object.entries(accounts).map(([id, a]) => `<option value="${esc(id)}">${esc(a.name || a.email)}</option>`).join("")}</select>
        <button class="ghost" type="submit">Add</button>
      </form>
      <p class="form-error" id="alert-error" hidden></p>
    </section>
    <section class="sync-window">
      <h2>Sync</h2>
      <p class="field-hint">How much is kept on this computer. Search deeper still finds older mail on the server.</p>
      <form id="sync-window-form">
        <label class="field">Mail to keep
          <input id="mail-sync-days" name="mailDays" inputmode="numeric" aria-label="Days of mail to keep" autocomplete="off" spellcheck="false" value="${mailSyncDays}">
          <span class="field-hint">Days of mail. 365 is a year. A busy folder keeps its newest 1,000 messages.</span>
        </label>
        <label class="field">Calendar back
          <input id="cal-sync-back" name="calBack" inputmode="numeric" aria-label="Days of past calendar to keep" autocomplete="off" spellcheck="false" value="${calSyncBack}">
          <span class="field-hint">Days of past events.</span>
        </label>
        <label class="field">Calendar ahead
          <span class="client-id-row">
            <input id="cal-sync-ahead" name="calAhead" inputmode="numeric" aria-label="Days of future calendar to keep" autocomplete="off" spellcheck="false" value="${calSyncAhead}">
            <button class="ghost" type="submit" id="save-sync-window">Save</button>
          </span>
          <span class="field-hint">Days of future events.</span>
        </label>
        <p class="form-error" id="sync-window-error" hidden></p>
      </form>
    </section>
  `;
  bindSpellingSetting(body);
  const focusBox = body.querySelector("#focused-on");
  if (focusBox) focusBox.onchange = () => {
    focusedInbox = focusBox.checked;
    try { localStorage.setItem("mailroom-focused", focusedInbox ? "on" : "off"); } catch (e) {}
    focusTab = "focused";
  };
  const markReadSelect = body.querySelector("#mark-read-when");
  markReadSelect.onchange = () => {
    markReadWhen = MARK_READ_CHOICES.includes(markReadSelect.value) ? markReadSelect.value : "open";
    if (pendingRead) { clearTimeout(pendingRead.timer); pendingRead = null; }
    try { localStorage.setItem("mailroom-mark-read", markReadWhen); } catch (e) {}
  };
  const pasteSelect = body.querySelector("#paste-way");
  pasteSelect.onchange = () => {
    pasteWay = PASTE_WAYS[pasteSelect.value] ? pasteSelect.value : "merge";
    try { localStorage.setItem("mailroom-paste", pasteWay); } catch (e) {}
  };
  const tidyBox = body.querySelector("#tidy-invites");
  tidyBox.onchange = () => {
    tidyInvites = tidyBox.checked;
    try { localStorage.setItem("mailroom-tidy-invites", tidyInvites ? "on" : "off"); } catch (e) {}
  };
  const pollSelect = body.querySelector("#poll-minutes");
  pollSelect.onchange = () => {
    pollMinutes = Number(pollSelect.value);
    try { localStorage.setItem("mailroom-poll-minutes", String(pollMinutes)); } catch (e) {}
    if (inDesktop() && !sideWindow) armMailPolling();
    toast(pollLabel(pollMinutes));
  };
  bindAlertSetting(body);
  const notifyBox = body.querySelector("#notify-new-mail");
  notifyBox.onchange = () => {
    notifyNewMail = notifyBox.checked;
    try { localStorage.setItem("mailroom-notify", notifyNewMail ? "on" : "off"); } catch (e) {}
    toast(notifyNewMail ? "Notifications on" : "Notifications off");
  };
  const input = body.querySelector("#send-delay");
  const button = body.querySelector("#save-send-delay");
  const note = body.querySelector("#send-delay-error");
  function paint() {
    const same = input.value.trim() === String(sendDelay) && !sendDelayError(input.value);
    button.disabled = same;
    button.textContent = same ? "Saved" : "Save";
  }
  input.addEventListener("input", () => {
    note.hidden = true;
    paint();
  });
  paint();
  body.querySelector("#send-delay-form").onsubmit = (e) => {
    e.preventDefault();
    const problem = sendDelayError(input.value);
    if (problem) {
      note.hidden = false;
      note.textContent = problem;
      button.disabled = false;
      button.textContent = "Save";
      return;
    }
    rememberSendDelay(Number(input.value.trim()));
    input.value = String(sendDelay);
    note.hidden = true;
    paint();
    toast("Send delay saved");
  };
  const mailDays = body.querySelector("#mail-sync-days");
  const backDays = body.querySelector("#cal-sync-back");
  const aheadDays = body.querySelector("#cal-sync-ahead");
  const saveWindow = body.querySelector("#save-sync-window");
  const windowNote = body.querySelector("#sync-window-error");
  function paintWindow() {
    const mail = syncDaysError(mailDays.value) ? null : Number(mailDays.value.trim());
    const back = syncDaysError(backDays.value) ? null : Number(backDays.value.trim());
    const ahead = syncDaysError(aheadDays.value) ? null : Number(aheadDays.value.trim());
    const same = mail === mailSyncDays && back === calSyncBack && ahead === calSyncAhead;
    saveWindow.disabled = same;
    saveWindow.textContent = same ? "Saved" : "Save";
  }
  [mailDays, backDays, aheadDays].forEach(field => {
    field.addEventListener("input", () => {
      windowNote.hidden = true;
      paintWindow();
    });
  });
  paintWindow();
  body.querySelector("#sync-window-form").onsubmit = (e) => {
    e.preventDefault();
    const problem = syncDaysError(mailDays.value) || syncDaysError(backDays.value) || syncDaysError(aheadDays.value);
    if (problem) {
      windowNote.hidden = false;
      windowNote.textContent = problem;
      saveWindow.disabled = false;
      saveWindow.textContent = "Save";
      return;
    }
    rememberSyncWindow(Number(mailDays.value.trim()), Number(backDays.value.trim()), Number(aheadDays.value.trim()));
    mailDays.value = String(mailSyncDays);
    backDays.value = String(calSyncBack);
    aheadDays.value = String(calSyncAhead);
    windowNote.hidden = true;
    paintWindow();
    toast("Sync window saved");
  };
}

// The empty reading pane: an outline envelope in the muted text colour.
const EMPTY_MARK = `<svg class="empty-mark" aria-hidden="true" viewBox="0 0 64 64">
<rect x="8" y="16" width="48" height="34" rx="5" fill="none" stroke="currentColor" stroke-width="2.5"/>
<path d="M10 19 L32 36 L54 19" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

// With nothing open, the pane says what is waiting: unread mail in this
// folder, and the next meeting today.
function emptyReadingHtml() {
  let notes = "";
  if (view === "mail" && !searchActive()) {
    const unread = (isCategoryBox(box) || isTaskBox(box)) || isSearchBox(box) ? 0 : folderUnread(account, box);
    if (unread) notes += `<p class="empty-note">${unread === 1 ? "1 unread message" : unread + " unread messages"} in this folder</p>`;
    const now = new Date(Date.now());
    const minute = now.getHours() * 60 + now.getMinutes();
    const live = events.filter(ev => ev.day === dayFromDate(now) && (!ev.account || accountInProfile(ev.account)) && joinableNow(ev, now.getTime())).sort((a, b) => a.start - b.start)[0];
    const next = live || nextMeetingToday();
    if (next) {
      const label = `${live && live.start <= minute ? "Now" : "Next"}: ${esc(next.title || "(No title)")}, ${fmt(next.start)}`;
      const join = live ? ` <button type="button" class="empty-join primary" data-join-event="${esc(next.id)}" aria-label="Join ${esc(next.title || "the meeting")}">Join</button>` : "";
      notes += `<p class="empty-next-row"><button type="button" class="empty-next" data-extra-event="${esc(next.id)}">${label}</button>${join}</p>`;
    }
  }
  return `<div class="empty empty-reading">${EMPTY_MARK}<p class="empty-title">Select a message to read</p>${notes}</div>`;
}

function nextMeetingToday() {
  const now = new Date();
  const today = dayFromDate(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  return events
    .filter(ev => ev.day === today && ev.start != null && ev.start > minute && !ev.hidden && ev.response !== "declined" && (!ev.account || accountInProfile(ev.account)))
    .sort((a, b) => a.start - b.start)[0] || null;
}

function renderSafeSenders(body) {
  const fixed = accountSafeSenders();
  const provided = providerSafeSenders();
  const shared = publicAccountDomains();
  const providerMeta = entry => entry === "@gmail.com" ? "Google. Safe while you have a Google account here." : "Microsoft. Safe while you have a Microsoft account here.";
  const rows = fixed.map(entry => `
    <div class="acct-card" data-account-sender="${esc(entry)}">
      <span class="acct-copy"><span class="who">${esc(String(entry).replace(/^@/, ""))}</span><span class="meta">${provided.includes(entry) ? providerMeta(entry) : "Your account. Always safe."}</span></span>
    </div>`).join("") + safeSenders.filter(entry => !fixed.includes(entry)).map(entry => `
    <div class="acct-card">
      <span class="acct-copy"><span class="who">${esc(String(entry).replace(/^@/, ""))}</span></span>
      <button class="ghost" type="button" data-remove-sender="${esc(entry)}">Remove</button>
    </div>`).join("");
  const sharedList = shared.length > 1 ? shared.slice(0, -1).join(", ") + " and " + shared[shared.length - 1] : shared[0] || "";
  const sharedNote = shared.length
    ? `<p class="field-hint" id="safe-sender-shared">${shared.length > 1 ? "Your own addresses at " + esc(sharedList) + " are" : "Your own address at " + esc(sharedList) + " is"} always safe. Other senders there are not, as anyone can have an address there.</p>`
    : "";
  const pictures = remotePictureMode();
  body.innerHTML = `
    <fieldset class="picture-choice">
      <legend>Pictures in messages</legend>
      <label><input type="radio" name="remote-pictures" value="never"${pictures === "never" ? " checked" : ""}> Never</label>
      <label><input type="radio" name="remote-pictures" value="safe"${pictures === "safe" ? " checked" : ""}> Safe senders only</label>
      <label><input type="radio" name="remote-pictures" value="always"${pictures === "always" ? " checked" : ""}> Always</label>
      <p class="field-hint">This computer only. A message can still show its pictures once.</p>
    </fieldset>
    <p class="field-hint">Remote content downloads automatically for these domains, once your mail provider has confirmed the message really came from there. Your accounts' domains are always on the list.</p>
    ${sharedNote}
    <form id="safe-sender-form" class="stack-row">
      <input id="safe-sender-input" name="sender" aria-label="Safe sender domain" placeholder="anthropic.com" autocomplete="off" spellcheck="false">
      <button class="primary" type="submit">Add</button>
    </form>
    <p class="form-error" id="safe-sender-error" hidden></p>
    ${rows ? `<div class="acct-cards">${rows}</div>` : `<p class="empty-accounts">No safe senders.</p>`}
  `;
  body.querySelectorAll("[name=remote-pictures]").forEach(input => {
    input.onchange = () => { if (input.checked) setRemotePictureMode(input.value); };
  });
  body.querySelector("#safe-sender-form").onsubmit = (ev) => {
    ev.preventDefault();
    const input = body.querySelector("#safe-sender-input");
    const key = input.value.trim().toLowerCase();
    const note = body.querySelector("#safe-sender-error");
    const stored = safeSenderKey(key);
    if (!addSafeSender(key)) {
      note.hidden = false;
      const providerOnly = stored && providerSafeSenders().includes(stored) && ![...ownAddresses()].some(address => "@" + organisationalDomain(address) === stored);
      note.textContent = providerOnly ? "That is your mail provider, so it is safe while that account is here."
        : stored && accountSafeSenders().includes(stored) ? "That is one of your accounts, so it is always safe."
        : stored && safeSenders.includes(stored) ? "That domain is already listed." : "Enter a domain like anthropic.com.";
      return;
    }
    render();
  };
  body.querySelectorAll("[data-remove-sender]").forEach(btn => {
    btn.onclick = () => {
      removeSafeSender(btn.dataset.removeSender);
      render();
    };
  });
}

function htmlFragment(raw) {
  const marked = String(raw).match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i);
  if (marked) return marked[1].trim();
  const body = String(raw).match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return (body ? body[1] : String(raw)).trim();
}

// ---- A message in a window of its own (double-click in the list) ----
// The reading window does not load the mailbox, so it is handed the
// conversation as it shows here, bodies included. A body not loaded yet
// comes from the local cache in that window, as it would here.
const READ_POP_KEY = "mailroom-read-pop";
function readPopMessages(msg) {
  const conv = conversationFor(msg.id);
  const shown = conv ? threadShown(conv).filter(m => !m.draft && !m.pendingSend) : [];
  return shown.some(m => m.id === msg.id) ? shown : [msg];
}

function storeReadPop(msgId, list) {
  try {
    localStorage.setItem(READ_POP_KEY, JSON.stringify({ msgId, messages: list.map(m => JSON.parse(JSON.stringify(m))) }));
    return true;
  } catch (e) {
    return false;
  }
}

async function popOutMessage(id) {
  const msg = messages.find(m => m.id === id);
  if (!msg) return;
  // A draft or a message still in the Outbox opens in the reading pane:
  // only the main window can edit or undo it.
  if (msg.draft || msg.pendingSend) {
    selectListedMessage(id);
    return;
  }
  if (selected !== id || msg.unread) selectListedMessage(id);
  // A long conversation may not fit in local storage; then just this one.
  if (!storeReadPop(id, readPopMessages(msg)) && !storeReadPop(id, [msg])) {
    toast("Could not open that message in a window");
    return;
  }
  // Read once it has a window of its own, whatever Settings > Mail says about
  // the reading pane, as in Outlook (#236).
  const opened = openedWith(msg);
  if (await openReadPop(msg)) setUnread(opened, false, false);
}

// The message window for a message already handed over with storeReadPop.
async function openReadPop(msg) {
  const query = "read=1&msg=" + encodeURIComponent(msg.id) + "&d=" + Date.now();
  if (inDesktop()) {
    try {
      const pending = tauriInvoke("pop_message", { query, title: cleanSubject(msg.subject) || "Message" });
      if (!pending || !pending.then) throw new Error("no window");
      await pending;
    } catch (e) {
      toast("Could not open that message in a window");
      return false;
    }
    return true;
  }
  const base = location.href.split("?")[0];
  if (window.open(base + "?" + query, "mailroom-read", "popup=yes,width=820,height=760")) return true;
  toast("Could not open that message in a window");
  return false;
}

function openReadWindow() {
  const msgId = params.get("msg") || "";
  const saved = readStoredCompose(READ_POP_KEY);
  if (saved && saved.msgId === msgId) adoptPopOriginals(saved.messages);
  // A long thread's bodies would otherwise sit in the storage the Outbox and
  // drafts share.
  try { localStorage.removeItem(READ_POP_KEY); } catch (e) {}
  const msg = msgId ? messages.find(m => m.id === msgId) : null;
  document.body.dataset.open = "1";
  if (!msg) {
    document.body.dataset.view = view = "mail";
    reading.innerHTML = `<div class="empty">That message is no longer here. Open it again from the main window.</div>`;
    return;
  }
  // Read it where it is filed, whichever folder the main window shows.
  box = messageBox(msg);
  account = "all";
  selected = msg.id;
  expanded.add(msg.id);
  revealReading = true;
  document.title = cleanSubject(msg.subject) || "Message";
  setView("mail");
}

// The reading window has no reply pane: a reply or forward started there
// goes straight on to the compose window, with the message it answers, and
// the reading window closes so the compose window takes its place, as in
// Outlook (2026-11-25). If the compose window could not open, it stays.
async function popReaderReply(draftId) {
  const form = reading.querySelector("#compose-form");
  const opened = form && replyDraft ? await popOutCompose(form, { mode: "inline", draft: replyDraft }) : false;
  replyDraft = null;
  removeDraft(draftId);
  reading.dataset.paint = "";
  renderReading();
  if (opened) closeComposeWindow();
}

function closePop() { closeFloatPicker(); popRoot.innerHTML = ""; }

// Close a dialog now and let its save finish in the background (2026-12-08):
// Microsoft or Google can take seconds, and a dialog waiting on them looks
// as if Save did nothing. The dialog's own nodes are kept, not rebuilt, so a
// refusal brings it back exactly as it was and `fail` shows the reason. If
// something else has been opened meanwhile, a toast offers it instead of
// sweeping that away. Every value the save needs must be read before this.
// `say`: busy and failed (toast text), closed (runs once the dialog is
// gone), undo (takes back anything shown ahead of the server, on failure).
async function saveInBackground(say, work, fail) {
  const kept = [...popRoot.children];
  closePop();
  if (say.closed) say.closed();
  if (say.busy) toast(say.busy);
  try {
    await work();
    return true;
  } catch (err) {
    const text = String(err && err.message || err || "It could not be saved.");
    if (say.undo) say.undo();
    const reopen = () => {
      if (popRoot.children.length) closePop();
      popRoot.append(...kept);
      fail(text);
    };
    if (popRoot.children.length) toast(say.failed + ": " + text, { label: "Open", run: reopen });
    else reopen();
    return false;
  }
}

let toastTimer;
function toast(text, action) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  if (action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = action.label;
    btn.onclick = () => { el.remove(); action.run(); };
    el.appendChild(btn);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), action ? 6000 : 2200);
}

// The last move, so it can be undone: the messages and where each was.
let lastMove = null;
let undoing = false;

// ---- Sweep (#60), after Outlook's ----
// From one message: clear out a sender's mail in this folder. The deletes go
// to Deleted Items in one step, so a single Undo brings them all back. Only
// "and future messages" keeps going, as an inbox rule (Microsoft only:
// Gmail filters need a scope Mailroom doesn't ask for). The other two run
// once, which the dialog says.
const SWEEP_DAYS = 10;

function sweepable(msg) {
  if (!msg || !msg.email || msg.draft || msg.pendingSend) return false;
  const where = messageBox(msg);
  if (where === "trash" || where === "sent" || where === "drafts" || where === "outbox") return false;
  return !ownAddresses().has(String(msg.email).toLowerCase());
}

// The message a conversation is swept from: its newest one someone else sent.
function sweepSource(list) {
  const theirs = (list || []).filter(sweepable);
  if (!theirs.length) return null;
  return theirs.reduce((a, b) => (messageInstant(b) > messageInstant(a) ? b : a));
}

function sweepMail(msg) {
  return messages.filter(m => m.account === msg.account && messageBox(m) === messageBox(msg)
    && String(m.email || "").toLowerCase() === String(msg.email).toLowerCase() && !m.pendingSend && !m.draft);
}

async function sweep(msg) {
  if (!sweepable(msg)) return;
  const all = sweepMail(msg);
  if (!all.length) return;
  const who = msg.from && msg.from !== msg.email ? msg.from + " (" + msg.email + ")" : msg.email;
  const where = boxLabel(messageBox(msg), msg.account);
  const newest = all.reduce((a, b) => (messageInstant(b) > messageInstant(a) ? b : a));
  const cutoff = Date.now() - SWEEP_DAYS * 86400000;
  const older = all.filter(m => { const at = messageInstant(m); return at && at.getTime() < cutoff; });
  const count = n => n + (n === 1 ? " message" : " messages");
  const rules = !isGoogleAccount(msg.account) && serverMessage(msg);
  const choices = [{ value: "all", label: "Delete all " + count(all.length), danger: true }];
  if (rules) choices.push({ value: "future", label: "Delete all, and any that come later" });
  if (all.length > 1) choices.push({ value: "latest", label: "Keep only the latest, delete " + count(all.length - 1) });
  if (older.length) choices.push({ value: "older", label: "Delete the " + count(older.length) + " older than " + SWEEP_DAYS + " days" });
  const pick = await chooseDialog("Sweep mail from " + who, "In " + where + ". It goes to Deleted Items, and Undo brings it back." + (rules ? " Only “any that come later” keeps going, as an inbox rule." : ""), choices);
  if (!pick) return;
  const doomed = pick === "latest" ? all.filter(m => m !== newest) : pick === "older" ? older : all;
  if (pick === "future") {
    const rule = { name: "Sweep: " + msg.email, enabled: true, from: [msg.email], subject: [], moveTo: "", markRead: false, delete: true, stop: false };
    try {
      await tauriInvoke("save_rule", { email: accounts[msg.account].email, rule });
    } catch (err) {
      return toast(String(err && err.message || err || "The rule could not be made, so nothing was swept."));
    }
  }
  if (!doomed.length) return;
  moveConversation({ messages: doomed }, "trash");
  toastMove("Swept " + count(doomed.length) + " from " + (msg.from || msg.email) + (pick === "future" ? ", and later ones will be too" : ""));
}

function toastMove(text) {
  toast(text, lastMove ? { label: "Undo", run: undoLastMove } : null);
}

async function undoLastMove() {
  const move = lastMove;
  if (!move || Date.now() - move.at > 5 * 60 * 1000) return;
  lastMove = null;
  // A server move must finish first: it gives the message a new id.
  try { await move.pending; } catch (e) {}
  const byBox = new Map();
  move.items.forEach((item) => {
    const from = item.box;
    // Opening another folder reads its messages afresh, so the one that
    // moved may be a new object by now. Its id still finds it.
    const message = messages.includes(item.message) ? item.message : messages.find(m => m.id === (item.id || item.message.id) && m.account === item.message.account);
    if (!message || messageBox(message) === from) return;
    if (!byBox.has(from)) byBox.set(from, []);
    byBox.get(from).push(message);
  });
  undoing = true;
  try {
    byBox.forEach((list, from) => {
      const byAccount = new Map();
      list.forEach(m => { if (!byAccount.has(m.account)) byAccount.set(m.account, []); byAccount.get(m.account).push(m); });
      byAccount.forEach(group => {
        if (move.serverKind === "junk" && from === "inbox") return moveConversation({ messages: group }, from, "notjunk");
        if (move.serverKind === "junk") pushMailAction(group, "unblock");
        if (move.serverKind === "notjunk") return moveConversation({ messages: group }, from, "junk");
        // Gmail archives by taking the Inbox label off, so undoing it puts
        // that back. A move "back" to a view such as Starred or Important,
        // which isn't a label mail can be moved to, was refused ("Mail can't
        // be moved there", 2026-11-22). Labels of your own still move back.
        if (move.serverKind === "archive" && isGoogleAccount(group[0].account) && !String(from).startsWith("Label_")) return moveConversation({ messages: group }, from, "inbox");
        moveConversation({ messages: group }, from);
      });
    });
  } finally {
    undoing = false;
  }
  toast("Undone");
}

function toastPending(message) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.replaceChildren();
  const label = document.createElement("span");
  label.textContent = "Sending";
  const undo = document.createElement("button");
  undo.type = "button";
  undo.id = "toast-undo";
  undo.textContent = "Undo";
  undo.onclick = () => undoPending(message.id);
  el.append(label, undo);
  clearTimeout(toastTimer);
  const left = Math.max(0, (message.sendAt || Date.now()) - Date.now());
  toastTimer = setTimeout(() => { if (el.isConnected) el.remove(); }, left + 400);
}

function setView(next) {
  view = next;
  document.body.dataset.view = view;
  document.getElementById("rail-mail").setAttribute("aria-pressed", view === "mail");
  document.getElementById("rail-cal").setAttribute("aria-pressed", view === "calendar");
  document.getElementById("rail-people").setAttribute("aria-pressed", view === "people");
  document.getElementById("rail-settings").setAttribute("aria-pressed", view === "settings");
  // One box for everything (2026-10-25): it no longer changes with the view.
  const split = document.getElementById("pane-split");
  if (split) split.setAttribute("aria-label", view === "people" ? "Resize the contact list" : "Resize the message list");
  if (foldersNarrow !== null) fitFolders();
  render();
}

function applyMailEvent() {
  // Only the main window takes a queued send; a pop-out taking it first
  // would lose it when closed.
  if (sideWindow) return;
  const raw = localStorage.getItem("outlook-mock-mail-event");
  if (!raw) return;
  localStorage.removeItem("outlook-mock-mail-event");
  let ev;
  try { ev = JSON.parse(raw); } catch (e) { return; }
  if (ev.type === "discard" && ev.draftId) {
    const draft = messages.find(m => m.id === ev.draftId);
    if (draft) {
      draft.previousBox = "drafts";
      draft.box = "trash";
    }
  }
  if (ev.type === "queued" || ev.type === "sent") {
    const message = queueOutgoing(ev, ev.type === "sent" ? 0 : Number(ev.delay));
    if (message && message.pendingSend) toastPending(message);
    else if (message) {
      toast(ev.meeting ? "Invite sent · " + ev.meeting.title : "Sent from " + accounts[ev.from].name);
    }
    setView("mail");
    return;
  }
  render();
}

function render() {
  if (settleLeftRead()) return; // it rendered
  closeCalendarColour();
  capturePaneCompose();
  if (view === "mail") captureReplyDraft();
  document.body.dataset.view = view;
  renderFolders();
  reportUnread(false);
  if (view === "settings") {
    renderSettings();
    return;
  }
  if (view === "people") {
    renderContacts();
    renderContact();
  } else if (view === "calendar") {
    // The list and the reading pane are not on screen here. They are painted
    // when Mail comes back, and afresh: what the calendar holds may have
    // changed what an invite says about clashes.
    delete reading.dataset.paint;
    renderCalendar();
  } else {
    renderList();
    renderReading();
  }
  paintFollowUps();
  paintSearchExtras();
}

const mailFilterEl = document.getElementById("mail-filter");
mailFilterEl.value = mailFilter;
document.querySelectorAll("[data-focus-tab]").forEach(btn => {
  btn.onclick = () => {
    focusTab = btn.dataset.focusTab === "other" ? "other" : "focused";
    selected = null;
    render();
  };
});

const listSortBtn = document.getElementById("list-sort");
if (listSortBtn) listSortBtn.onclick = (ev) => {
  ev.stopPropagation();
  const menu = document.getElementById("row-menu");
  if (menu && !menu.hidden && menu.dataset.menu === "sort") return hideRowMenu();
  const r = listSortBtn.getBoundingClientRect();
  showSortMenu(r.left, r.bottom + 4);
};

mailFilterEl.onchange = () => {
  mailFilter = mailFilterEl.value;
  keptRead = null;
  render();
};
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
  searchResultIds.add(searchHitKey(accountId, item.id));
  const existing = messages.find(m => m.account === accountId && m.id === item.id);
  if (existing) return;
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

function paintSearchSuggest() {
  const box = document.getElementById("q-suggest");
  const q = (document.getElementById("q").value || "").trim();
  if (!box || !q || q === searchPick || !document.getElementById("search-panel").hidden) {
    if (box) { box.hidden = true; box.innerHTML = ""; }
    return;
  }
  // In Calendar the box searches the calendar: the events on this computer
  // at once, soonest first, then the server's matches under them (2.0, #138).
  if (view === "calendar") {
    paintEventSuggest(box, q);
    return;
  }
  const hits = peopleMatches(q, 6);
  if (!hits.length) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  box.innerHTML = personSuggestHtml(hits);
  box.querySelectorAll("button").forEach(btn => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.onclick = () => {
      const email = btn.dataset.email.toLowerCase();
      const contact = contacts.find(person => person.email.toLowerCase() === email);
      box.hidden = true;
      if (view === "people" && contact) {
        if (contactAccount !== "all" && contactAccount !== contact.account) contactAccount = contact.account;
        selectedContact = contact.id;
        searchPick = "";
        query = "";
        document.getElementById("q").value = "";
        render();
        return;
      }
      searchPick = btn.dataset.name;
      query = btn.dataset.name;
      document.getElementById("q").value = btn.dataset.name;
      searchScope = "all";
      const scope = document.getElementById("search-scope");
      if (scope) scope.value = "all";
      document.getElementById("search-toggle").dataset.on = "true";
      if (view !== "mail") setView("mail");
      else applySearch();
    };
  });
}
// Mail is searched when Enter is pressed, not on every key (2026-10-23).
// Clearing the box shows the folder again at once; contacts still filter
// as you type.
document.getElementById("q").addEventListener("input", (e) => {
  searchPick = "";
  const value = e.target.value;
  if (view === "calendar") return paintSearchSuggest();
  if (view === "people" || (!value.trim() && query.trim())) {
    query = value;
    applySearch();
  }
  paintSearchSuggest();
});
document.getElementById("q").addEventListener("keydown", (e) => {
  if (view === "calendar" && (e.key === "ArrowDown" || e.key === "ArrowUp") && !e.isComposing) {
    if (moveSuggest(e.key === "ArrowDown" ? 1 : -1)) e.preventDefault();
    return;
  }
  if (e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  const chosen = view === "calendar" && document.querySelector("#q-suggest:not([hidden]) button.active");
  if (chosen) {
    chosen.click();
    return;
  }
  if (view === "calendar") {
    // Enter opens the nearest match.
    const first = searchEvents(e.target.value, 1)[0];
    const onServer = !first && document.querySelector("#q-suggest:not([hidden]) [data-suggest-server]");
    if (onServer) onServer.click();
    else if (first) {
      e.target.value = "";
      paintSearchSuggest();
      openFoundEvent(first.id);
    } else if (e.target.value.trim()) toast("No events match “" + e.target.value.trim() + "”");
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
document.getElementById("rail-mail").onclick = () => {
  if (onePaneReading()) backToList();
  else setView("mail");
};
document.getElementById("rail-cal").onclick = () => setView("calendar");
document.getElementById("rail-people").onclick = () => setView("people");
document.getElementById("rail-settings").onclick = () => showSettings("accounts");
document.getElementById("hide-folders").onclick = () => setFoldersOpen(document.body.dataset.folders === "closed");
document.getElementById("check-mail").onclick = () => checkMailNow();
// The burger sets what you want. A window too narrow for the folders, the
// list and a readable message folds the folders away for as long as it stays
// that narrow, and brings back your choice when it widens. A click while
// narrow holds until the window next crosses that width.
// Your choice is kept per view, so the folders can stay hidden in Calendar
// and open in Mail, and it survives a restart (2.0, #140).
// Only the four views are keys, read and written by name, so nothing from
// storage or the page can reach another property.
const FOLDER_VIEWS = ["mail", "calendar", "people", "settings"];
var foldersWantedBy = (() => {
  const want = new Map(FOLDER_VIEWS.map(v => [v, true]));
  try {
    const saved = JSON.parse(localStorage.getItem("mailroom-folders-open") || "{}");
    FOLDER_VIEWS.forEach(v => { if (saved && saved[v] === false) want.set(v, false); });
  } catch (e) {}
  return want;
})();
var foldersManual = null;
var foldersNarrow = null;
// Under about 1100px (at the default pane width) Mail folds the folders
// away, so the reading pane keeps a usable line, as the 1.8 review asked.
const READING_COMFORT = 600;
const CALENDAR_COMFORT = 640;
function foldersWantedNow() {
  return foldersWantedBy.get(view) !== false;
}
function setFoldersOpen(open) {
  if (foldersNarrow) foldersManual = open;
  else {
    if (FOLDER_VIEWS.includes(view)) foldersWantedBy.set(view, !!open);
    try { localStorage.setItem("mailroom-folders-open", JSON.stringify(Object.fromEntries(foldersWantedBy))); } catch (e) {}
  }
  if (foldersNarrow === null) showFolders(open);
  else fitFolders();
}
function foldersFit() {
  const set = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--folders-width"));
  const folders = set > 0 ? set : FOLDERS_WIDTH.start;
  if (view === "calendar") return window.innerWidth >= folders + CALENDAR_COMFORT;
  return window.innerWidth >= folders + 8 + LIST_WIDTH_MIN + READING_COMFORT;
}
function fitFolders() {
  const narrow = !foldersFit();
  if (narrow !== foldersNarrow) { foldersNarrow = narrow; foldersManual = null; }
  const open = foldersManual !== null ? foldersManual : (narrow ? false : foldersWantedNow());
  const changed = (document.body.dataset.folders === "open") !== open;
  showFolders(open);
  if (changed) applyListWidth(preferredListWidth, false);
}
function showFolders(open) {
  document.body.dataset.folders = open ? "open" : "closed";
  const btn = document.getElementById("hide-folders");
  const label = open ? "Hide folders" : "Show folders";
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  paintSlimFavorites();
}
showFolders(true);

const LIST_WIDTH_DEFAULT = 360;
const LIST_WIDTH_MIN = 280;
const READING_MIN = 320;
let preferredListWidth = LIST_WIDTH_DEFAULT;
try {
  const savedListWidth = parseInt(localStorage.getItem("mailroom-list-width"), 10);
  if (savedListWidth >= LIST_WIDTH_MIN && savedListWidth <= 1600) preferredListWidth = savedListWidth;
} catch (e) {}

function maxListWidth() {
  const shell = document.querySelector(".shell");
  if (!shell || shell.clientWidth < 480) return 1600;
  const folders = document.getElementById("folders");
  const split = document.getElementById("pane-split");
  const folderWidth = folders ? folders.getBoundingClientRect().width : 220;
  const splitWidth = split && getComputedStyle(split).display !== "none" ? split.getBoundingClientRect().width : 8;
  return Math.max(LIST_WIDTH_MIN, Math.floor(shell.clientWidth - folderWidth - splitWidth - READING_MIN));
}

function applyListWidth(preferred, save) {
  preferredListWidth = Math.round(Math.min(1600, Math.max(LIST_WIDTH_MIN, preferred)));
  const width = Math.min(maxListWidth(), preferredListWidth);
  document.documentElement.style.setProperty("--list-width", width + "px");
  const split = document.getElementById("pane-split");
  if (split) {
    split.setAttribute("aria-valuenow", String(width));
    split.setAttribute("aria-valuemin", String(LIST_WIDTH_MIN));
    split.setAttribute("aria-valuemax", String(maxListWidth()));
  }
  if (save) {
    try { localStorage.setItem("mailroom-list-width", String(preferredListWidth)); } catch (e) {}
  }
  refitReadingSoon();
  return width;
}

// Dragging the splitter or the window edge sends an event per pixel. The
// open mail is measured again once per frame, not once per event.
let refitReadingQueued = false;
function refitReadingSoon() {
  if (refitReadingQueued) return;
  refitReadingQueued = true;
  requestAnimationFrame(() => {
    refitReadingQueued = false;
    const readingPane = document.getElementById("reading");
    if (readingPane) fitWideMail(readingPane);
  });
}

// The folder pane's width, dragged at its edge and remembered (2026-10-23).
const FOLDERS_WIDTH = { min: 180, max: 420, start: 220 };
function applyFoldersWidth(width, save) {
  const w = Math.round(Math.min(FOLDERS_WIDTH.max, Math.max(FOLDERS_WIDTH.min, Number(width) || FOLDERS_WIDTH.start)));
  document.documentElement.style.setProperty("--folders-width", w + "px");
  if (save) { try { localStorage.setItem("mailroom-folders-width", String(w)); } catch (e) {} }
  const handle = document.getElementById("folders-split");
  if (handle) handle.setAttribute("aria-valuenow", String(w));
  return w;
}

function bindFoldersSplit() {
  const split = document.getElementById("folders-split");
  if (!split) return;
  try { const saved = Number(localStorage.getItem("mailroom-folders-width")); if (saved) applyFoldersWidth(saved, false); } catch (e) {}
  split.setAttribute("aria-valuemin", String(FOLDERS_WIDTH.min));
  split.setAttribute("aria-valuemax", String(FOLDERS_WIDTH.max));
  let dragging = false, startX = 0, startWidth = FOLDERS_WIDTH.start;
  const current = () => { const pane = document.getElementById("folders"); return pane ? pane.getBoundingClientRect().width : FOLDERS_WIDTH.start; };
  split.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    dragging = true;
    startX = ev.clientX;
    startWidth = current();
    split.classList.add("is-dragging");
    document.body.classList.add("is-col-drag");
    try { split.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  });
  split.addEventListener("pointermove", (ev) => {
    if (dragging) applyFoldersWidth(startWidth + (ev.clientX - startX), false);
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    split.classList.remove("is-dragging");
    document.body.classList.remove("is-col-drag");
    applyFoldersWidth(current(), true);
  };
  split.addEventListener("pointerup", end);
  split.addEventListener("pointercancel", end);
  split.addEventListener("dblclick", () => applyFoldersWidth(FOLDERS_WIDTH.start, true));
  split.addEventListener("keydown", (ev) => {
    const step = ev.key === "ArrowLeft" ? -20 : ev.key === "ArrowRight" ? 20 : 0;
    if (!step) return;
    ev.preventDefault();
    applyFoldersWidth(current() + step, true);
  });
}
bindFoldersSplit();

function bindPaneSplit() {
  const split = document.getElementById("pane-split");
  if (!split) return;
  let dragging = false;
  let startX = 0;
  let startWidth = preferredListWidth;
  split.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    if (window.matchMedia("(max-width: 980px)").matches) return;
    dragging = true;
    startX = ev.clientX;
    const list = document.querySelector(".shell .list");
    startWidth = list ? list.getBoundingClientRect().width : preferredListWidth;
    split.classList.add("is-dragging");
    document.body.classList.add("is-col-drag");
    try { split.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  });
  split.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    const next = startWidth + (ev.clientX - startX);
    applyListWidth(Math.min(maxListWidth(), Math.max(LIST_WIDTH_MIN, next)), false);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    split.classList.remove("is-dragging");
    document.body.classList.remove("is-col-drag");
    applyListWidth(preferredListWidth, true);
  };
  split.addEventListener("pointerup", endDrag);
  // Double-click puts the list back to its starting width.
  split.addEventListener("dblclick", () => applyListWidth(LIST_WIDTH_DEFAULT, true));
  split.addEventListener("pointercancel", endDrag);
  split.addEventListener("keydown", (ev) => {
    if (window.matchMedia("(max-width: 980px)").matches) return;
    const step = ev.key === "ArrowLeft" ? -24 : ev.key === "ArrowRight" ? 24 : 0;
    if (step) {
      applyListWidth(Math.min(maxListWidth(), Math.max(LIST_WIDTH_MIN, preferredListWidth + step)), true);
      ev.preventDefault();
    } else if (ev.key === "Home") {
      applyListWidth(LIST_WIDTH_MIN, true);
      ev.preventDefault();
    } else if (ev.key === "End") {
      applyListWidth(maxListWidth(), true);
      ev.preventDefault();
    }
  });
  window.addEventListener("resize", () => applyListWidth(preferredListWidth, false));
  applyListWidth(preferredListWidth, false);
}
bindPaneSplit();
window.addEventListener("resize", fitFolders);
fitFolders();
function removeStoredEvent(id) {
  let found = null;
  [events, allday].forEach(list => {
    const index = list.findIndex(item => item.id === id);
    if (index >= 0) found = list.splice(index, 1)[0];
  });
  return found;
}

function seedResponse(seed) {
  if (seed.hidden || seed.response === "declined") return "declined";
  if (seed.response === "accepted" || seed.response === "tentative") return seed.response;
  if (seed.tentative) return "tentative";
  return "";
}

function openEventForm(seed) {
  seed = seed || {};
  const editing = !!seed.id;
  if (!editing && !calendarRows().length) return;
  const invite = editing && (seed.attendees || []).length > 0;
  let reply = invite ? seedResponse(seed) : "";
  const showReply = editing;
  const showReplyAll = editing;
  const replyTo = !youOrganize(seed) && seed.organizer && seed.organizer.name ? seed.organizer.name : "";
  const organizerLine = editing && seed.organizer && !youOrganize(seed)
    ? `<p class="event-organizer"><span>Organizer</span> ${esc(seed.organizer.name)}</p>`
    : "";
  let day = seed.day == null ? dayFromDate(todayDate()) : seed.day;
  const allDay = !!seed.allDay;
  let start = seed.start == null ? 13 * 60 : seed.start;
  let end = seed.end == null ? Math.min(start + meetingLength(), 24 * 60) : seed.end;
  // An event over several days opens whole, whichever day was clicked: its
  // first day and start, its last day and end (#71).
  let endDay = day;
  const span = editing && seed.spanStart && seed.spanEnd && !seed.seriesMasterId ? eventSpan(seed) : null;
  if (span) ({ day, endDay, start, end } = Object.assign({ start, end }, span));
  if (seed.scope === "all" && seed.series) {
    const first = localFromUtc(seed.series.start, seed.series.allDay);
    const last = localFromUtc(seed.series.end, seed.series.allDay);
    if (first && dayFromIso(first.iso) != null) day = dayFromIso(first.iso);
    if (first && last && !allDay) { start = first.minutes; end = last.minutes || 24 * 60; }
  }
  // Someone else's meeting: only the answer can change here.
  const sharedReadOnly = !!(editing && calendarReadOnly(seed.calendar));
  const readOnly = sharedReadOnly || !!(editing && seed.live && seed.organizer && !seed.isOrganizer && !youOrganize(seed) && (seed.attendees || []).length);
  const ico = (path) => `<span class="event-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16">${path}</svg></span>`;
  popRoot.innerHTML = `
    <div class="backdrop dim" id="backdrop"></div>
    <form class="dialog event-editor" id="event-form" aria-label="${editing ? "Edit event" : "New event"}">
      <div class="event-bar">
        <button class="primary" type="submit">Save</button>
        ${showReply ? `<button class="icon-btn" type="button" id="event-reply" title="${replyTo ? "Reply to " + esc(replyTo) : "Reply"}" aria-label="${replyTo ? "Reply to " + esc(replyTo) : "Reply"}">${replyIcon}</button>` : ""}
        ${showReplyAll ? `<button class="icon-btn" type="button" id="event-reply-all" title="Reply to all members" aria-label="Reply to all members">${replyAllIcon}</button>` : ""}
        ${editing ? `<button class="icon-btn" type="button" id="event-forward" title="Forward" aria-label="Forward">${forwardIcon}</button>` : ""}
        ${editing ? `<button class="icon-btn" type="button" id="event-delete" title="Delete" aria-label="Delete"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6.5h11M8 6.4V4.8h4v1.6M7.2 6.5l.5 8.8h4.6l.5-8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : ""}
        <span class="compose-spacer"></span>
        <button class="icon-btn" type="button" id="cancel" aria-label="Close" title="Close"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>
      </div>
      <p class="form-error" id="event-error" hidden></p>
      <div class="event-title-row">
        <input class="event-title" name="title" value="${esc(seed.title || "")}" placeholder="Add a title" aria-label="Title" autocomplete="off">
        <label class="event-cal">
          <span class="dot" id="event-cal-dot"></span>
          <select name="calendar" aria-label="Calendar">${calendarSelectOptions(seed.calendar || preferredCalendarId())}</select>
        </label>
      </div>
      ${organizerLine}
      ${invite ? `<div class="response-box" role="group" aria-label="Response">
        <span class="response-label">Response</span>
        <div class="rsvp">
          ${["accepted", "tentative", "declined"].map(key => `
            <button type="button" data-response="${key}" aria-pressed="${reply === key ? "true" : "false"}">${label(key)}</button>
          `).join("")}
        </div>
      </div>` : ""}
      <div class="event-row">
        ${ico(`<circle cx="8" cy="5.2" r="2.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M3.2 13.2c.6-2.2 2.4-3.4 4.8-3.4s4.2 1.2 4.8 3.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>`)}
        <div class="event-row-body">
          <input class="event-line" id="event-invite" placeholder="Invite attendees" aria-label="Invite attendees" autocomplete="off">
          <div class="suggest" id="event-suggest" hidden></div>
          <div class="attendees" id="event-people" hidden></div>
          <div class="schedule" id="event-schedule" hidden></div>
        </div>
      </div>
      <div class="event-row">
        ${ico(`<rect x="2.2" y="3.2" width="11.6" height="10.2" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.2 6.4h11.6M5.2 2.2v2.2M10.8 2.2v2.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>`)}
        <div class="event-row-body event-when">
          ${datePickHtml('name="date"', isoFromDay(day), "Start date")}
          <div id="event-times"${allDay ? " hidden" : ""}>
            <input class="event-line" name="start" value="${fmt(start)}" aria-label="Start" inputmode="numeric" autocomplete="off">
          </div>
          <span class="event-to">to</span>
          ${datePickHtml('name="enddate"', isoFromDay(endDay), "End date")}
          <div id="event-end-time"${allDay ? " hidden" : ""}>
            <input class="event-line" name="end" value="${fmt(end)}" aria-label="End" inputmode="numeric" autocomplete="off">
          </div>
          <label class="event-allday">All day<input name="allday" type="checkbox" aria-label="All day"${allDay ? " checked" : ""}></label>
        </div>
      </div>
      ${repeatMarkup(isoFromDay(day))}
      <div class="event-row reminder-row" id="reminder-row" hidden>
        <span class="event-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16"><path d="M8 2.4a4 4 0 0 1 4 4v2.4l1.2 1.8H2.8L4 8.8V6.4a4 4 0 0 1 4-4zM6.6 12.6a1.5 1.5 0 0 0 2.8 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg></span>
        <label class="event-show">Reminder
          <select name="reminder" aria-label="Reminder">${REMINDER_CHOICES.map(([m, text]) => `<option value="${m}"${m === (editing && seed.live ? seed.reminder : 15) ? " selected" : ""}>${text}</option>`).join("")}</select>
        </label>
        <label class="event-teams" id="teams-row" hidden>Teams meeting<input type="checkbox" name="teams" aria-label="Teams meeting"></label>
        ${meetingLink(seed) ? `<button class="primary join-btn" type="button" id="event-join" title="${esc(meetingLink(seed).url)}">Join ${esc(meetingLink(seed).provider)}</button>` : ""}
      </div>
      ${sharedReadOnly ? `<p class="field-hint event-readonly">This calendar is shared with you to read. Only its owner can change it.</p>` : readOnly ? `<p class="field-hint event-readonly">Only the organiser can change this meeting. Your answer is sent straight away.</p>` : ""}
      <div class="event-row">
        ${ico(`<path d="M8 14.2s4.2-3.6 4.2-6.6a4.2 4.2 0 10-8.4 0c0 3 4.2 6.6 4.2 6.6z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="7.4" r="1.3" fill="none" stroke="currentColor" stroke-width="1.3"/>`)}
        <input class="event-line" name="where" value="${esc(seed.where || "")}" placeholder="Add a location" aria-label="Location" autocomplete="off">
      </div>
      <div class="event-row">
        ${ico(`<rect x="2.4" y="3.4" width="11.2" height="9.2" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.7 8.2h10.6v3.6a1 1 0 0 1-1 1H3.7a1 1 0 0 1-1-1V8.2z" fill="currentColor"/>`)}
        <label class="event-show">Show as
          <select name="showas" aria-label="Show as">
            ${["free", "busy", "oof"].map(value => `<option value="${value}"${showAsOf(seed) === value ? " selected" : ""}>${showAsLabel(value)}</option>`).join("")}
          </select>
        </label>
      </div>
      <div class="event-row notes-row">
        ${ico(`<rect x="3" y="2.2" width="10" height="11.6" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.2 5.4h5.6M5.2 8h5.6M5.2 10.6h3.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>`)}
        <div class="event-notes-view" hidden></div>
        <textarea class="event-notes" name="notes" placeholder="Add notes" aria-label="Notes">${esc(seed.notes || "")}</textarea>
      </div>
    </form>`;
  document.getElementById("backdrop").onclick = closePop;
  popRoot.querySelector("#cancel").onclick = closePop;
  const storedMeeting = () => events.find(item => item.id === seed.id) || allday.find(item => item.id === seed.id);
  const mailMode = (mode) => {
    const ev = storedMeeting();
    if (!ev) return;
    const kind = ev.start == null ? "all" : "timed";
    // Forward sends the meeting itself, as from the event's menu (2.2.4);
    // this button still opened an email about it (2026-12-14).
    if (mode === "forward") {
      closePop();
      return forwardEvent(ev, kind);
    }
    openMeetingMail(ev, kind, mode);
  };
  const replyBtn = document.getElementById("event-reply");
  const replyAllBtn = document.getElementById("event-reply-all");
  const forwardBtn = document.getElementById("event-forward");
  if (replyBtn) replyBtn.onclick = () => mailMode("reply");
  if (replyAllBtn) replyAllBtn.onclick = () => mailMode("all");
  if (forwardBtn) forwardBtn.onclick = () => mailMode("forward");
  const form = document.getElementById("event-form");
  const notesField = form.querySelector("[name=notes]");
  const notesView = form.querySelector(".event-notes-view");
  function paintNotesView() {
    const text = notesField.value;
    if (!noteHasLink(text)) {
      notesView.hidden = true;
      notesView.innerHTML = "";
      notesField.hidden = false;
      return;
    }
    notesView.innerHTML = noteHtml(text.trim());
    bindNoteLinks(notesView);
    notesView.hidden = false;
    notesField.hidden = true;
  }
  notesView.addEventListener("click", (ev) => {
    if (ev.target.closest("a.note-link")) return;
    notesView.hidden = true;
    notesField.hidden = false;
    notesField.focus();
  });
  notesField.addEventListener("blur", () => paintNotesView());
  paintNotesView();
  const times = document.getElementById("event-times");
  const inviteInput = document.getElementById("event-invite");
  const suggest = document.getElementById("event-suggest");
  const peopleBox = document.getElementById("event-people");
  let people = (seed.attendees || []).map(person => ({
    email: person.email,
    name: person.name || recipientLabel(person.email),
    status: ["accepted", "tentative", "declined", "none"].includes(person.status) ? person.status : "none"
  }));
  function paintPeople() {
    if (typeof paintSchedule === "function") paintSchedule();
    peopleBox.hidden = !people.length;
    peopleBox.innerHTML = people.map(person => {
      const status = ["accepted", "tentative", "declined"].includes(person.status) ? person.status : "none";
      return `<div class="attendee"><span class="event-avatar" aria-hidden="true">${esc(contactInitials(person.name))}</span><span>${esc(person.name)}</span><span class="attendee-status ${status}">${attendeeStatusLabel(status)}</span><button class="drop-person" type="button" data-drop-person="${esc(person.email)}" aria-label="Remove ${esc(person.name)}">×</button></div>`;
    }).join("");
    peopleBox.querySelectorAll("[data-drop-person]").forEach(btn => {
      btn.onclick = () => {
        people = people.filter(person => person.email.toLowerCase() !== btn.dataset.dropPerson.toLowerCase());
        paintPeople();
        paintSuggest();
      };
    });
  }
  // Who is free (2026-10-23): each person's day, and times that suit all.
  let scheduleTimer = 0;
  let scheduleSerial = 0;
  function paintSchedule() {
    clearTimeout(scheduleTimer);
    scheduleTimer = setTimeout(drawSchedule, 250);
  }
  async function drawSchedule() {
    const box = document.getElementById("event-schedule");
    if (!box) return;
    const allDayBox = form.querySelector("[name=allday]");
    const calId = (form.querySelector("[name=calendar]") || {}).value;
    const owner = calId ? accountForCalendar(calId) : null;
    const acct = owner ? owner[1] : null;
    const iso = (form.querySelector("[name=date]") || {}).value;
    if (!inDesktop() || !people.length || (allDayBox && allDayBox.checked) || !acct || !acct.signedIn || !acct.email || !/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) {
      box.hidden = true;
      return;
    }
    const serial = ++scheduleSerial;
    const day = new Date(iso + "T00:00:00");
    const next = new Date(day.getTime() + 86400000);
    const emails = [acct.email, ...people.map(p => p.email)];
    let rows = [];
    try {
      rows = await tauriInvoke("free_busy", { email: acct.email, people: emails, start: day.toISOString(), end: next.toISOString() }) || [];
    } catch (err) {
      if (serial !== scheduleSerial) return;
      box.hidden = false;
      box.innerHTML = `<p class="field-hint">${esc(String(err && err.message || err || "Microsoft didn't say who is free."))}</p>`;
      return;
    }
    if (serial !== scheduleSerial) return;
    const views = new Map(rows.map(r => [String(r.email || "").toLowerCase(), r]));
    const begin = parseClock((form.querySelector("[name=start]") || {}).value);
    const finish = parseClock((form.querySelector("[name=end]") || {}).value);
    const length = begin != null && finish != null && finish > begin ? finish - begin : 30;
    const earliest = iso === isoFromDay(dayFromDate(todayDate())) ? new Date().getHours() * 60 + new Date().getMinutes() : 0;
    const known = emails.map(e => (views.get(e.toLowerCase()) || {}).view || "").filter(Boolean);
    const picks = suggestSlots(known, WORK_FROM, WORK_TO, length, earliest, 3);
    const label = (email, i) => i === 0 ? "You" : ((people.find(p => p.email.toLowerCase() === email.toLowerCase()) || {}).name || email);
    const cells = view => {
      let out = "";
      for (let m = WORK_FROM; m < WORK_TO; m += 15) {
        const c = view ? view[m / 15] || "0" : "?";
        const inMeeting = begin != null && finish != null && m >= begin && m < finish;
        out += `<span class="slot s${c}${inMeeting ? " mine" : ""}"></span>`;
      }
      return out;
    };
    const hours = [];
    for (let h = WORK_FROM / 60; h < WORK_TO / 60; h += 2) hours.push(`<span>${String(h).padStart(2, "0")}</span>`);
    box.hidden = false;
    box.innerHTML = `<div class="schedule-head"><span>Who's free</span><span class="schedule-hours">${hours.join("")}</span></div>`
      + emails.map((email, i) => {
        const row = views.get(email.toLowerCase());
        return `<div class="schedule-row" data-schedule="${esc(email)}"><span class="schedule-name" title="${esc(email)}">${esc(label(email, i))}</span><span class="schedule-bar">${cells(row && row.view)}</span>${row && row.error ? `<span class="schedule-unknown" title="${esc(row.error)}">?</span>` : ""}</div>`;
      }).join("")
      + (picks.length
        ? `<div class="schedule-picks"><span>Everyone is free</span>${picks.map(m => `<button type="button" class="pick" data-pick-time="${m}">${fmt(m)}–${fmt(m + length)}</button>`).join("")}</div>`
        : `<p class="field-hint">No time between ${fmt(WORK_FROM)} and ${fmt(WORK_TO)} suits everyone on this day.</p>`);
    box.querySelectorAll("[data-pick-time]").forEach(btn => {
      btn.onclick = () => {
        const m = Number(btn.dataset.pickTime);
        const startField = form.querySelector("[name=start]"), endField = form.querySelector("[name=end]");
        startField.value = fmt(m);
        endField.value = fmt(m + length);
        startField.dispatchEvent(new Event("input", { bubbles: true }));
        endField.dispatchEvent(new Event("input", { bubbles: true }));
        paintSchedule();
      };
    });
  }
  ["date", "start", "end", "allday", "calendar"].forEach(name => {
    const field = form.querySelector(`[name=${name}]`);
    if (field) { field.addEventListener("change", paintSchedule); field.addEventListener("input", paintSchedule); }
  });
  function inviteHits(q) {
    const invited = new Set(people.map(item => item.email.toLowerCase()));
    return peopleMatches(q, 6).filter(person => !invited.has(person.email.toLowerCase()));
  }
  function paintSuggest() {
    const hits = inviteHits(inviteInput.value);
    if (!hits.length) {
      suggest.hidden = true;
      suggest.innerHTML = "";
      return;
    }
    suggest.hidden = false;
    suggest.innerHTML = personSuggestHtml(hits);
    suggest.querySelectorAll("button").forEach(btn => {
      btn.addEventListener("mousedown", (ev) => ev.preventDefault());
      btn.onclick = () => addPerson(btn.dataset.email, btn.dataset.name);
    });
  }
  function addPerson(email, name) {
    const note = document.getElementById("event-error");
    const fail = (text) => { note.hidden = false; note.textContent = text; };
    const trimmed = String(email || "").trim();
    const key = trimmed.toLowerCase();
    if (!key) return;
    if (ownAddresses().has(key)) return fail("That's your address.");
    if (people.some(person => person.email.toLowerCase() === key)) return fail("Already invited.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return fail("Choose a person, or enter an email address.");
    note.hidden = true;
    people.push({ email: trimmed, name: name || recipientLabel(trimmed), status: "none" });
    inviteInput.value = "";
    paintPeople();
    paintSuggest();
  }
  function addFromInput() {
    const q = inviteInput.value.trim();
    if (!q) return;
    const key = q.toLowerCase();
    const exact = knownPeople().filter(person => person.name.toLowerCase() === key || person.email.toLowerCase() === key);
    if (exact.length === 1) return addPerson(exact[0].email, exact[0].name);
    const hits = inviteHits(q);
    if (hits.length === 1) return addPerson(hits[0].email, hits[0].name);
    addPerson(q);
  }
  inviteInput.addEventListener("input", paintSuggest);
  inviteInput.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    addFromInput();
  });
  form.addEventListener("click", (ev) => {
    if (!ev.target.closest("#event-invite") && !ev.target.closest("#event-suggest")) suggest.hidden = true;
  });
  paintPeople();
  form.querySelectorAll("[data-response]").forEach(btn => {
    btn.onclick = () => {
      reply = btn.dataset.response;
      form.querySelectorAll("[data-response]").forEach(el => el.setAttribute("aria-pressed", el === btn ? "true" : "false"));
    };
  });
  const calSelect = form.querySelector("[name=calendar]");
  const calDot = document.getElementById("event-cal-dot");
  const paintCalDot = () => {
    const cal = findCalendar(calSelect.value);
    calDot.className = "dot " + (cal && cal.cls ? cal.cls : "work");
  };
  calSelect.onchange = paintCalDot;
  paintCalDot();
  form.querySelector("[name=allday]").onchange = (e) => {
    times.hidden = e.target.checked;
    document.getElementById("event-end-time").hidden = e.target.checked;
  };
  const dateInput = form.querySelector("[name=date]");
  bindMeetingWhen(form, {
    date: dateInput,
    enddate: form.querySelector("[name=enddate]"),
    start: form.querySelector("[name=start]"),
    end: form.querySelector("[name=end]")
  }, () => form.querySelector("[name=allday]").checked);
  const repeatRow = document.getElementById("repeat-row");
  bindRepeat(form, dateInput);
  if (seed.series && seed.series.recurrence) recurrenceToForm(form, seed.series.recurrence, dateInput.value);
  form.querySelector("[name=repeat]").dispatchEvent(new Event("change"));
  // Repeat applies to new events and to whole series on the server.
  const paintRepeatRow = () => {
    repeatRow.hidden = !serverCalendar(calSelect.value) || seed.scope === "this" || readOnly;
  };
  calSelect.addEventListener("change", paintRepeatRow);
  paintRepeatRow();
  // Reminders and Teams belong to server calendars.
  const reminderRow = document.getElementById("reminder-row");
  const teamsRow = document.getElementById("teams-row");
  const paintReminderRow = () => {
    const live = serverCalendar(calSelect.value);
    reminderRow.hidden = !live;
    const cal = findCalendar(calSelect.value);
    teamsRow.hidden = !(live && cal && cal.teams && !meetingLink(seed) && !readOnly && (!editing || seed.isOrganizer));
  };
  calSelect.addEventListener("change", paintReminderRow);
  paintReminderRow();
  const joinBtn = document.getElementById("event-join");
  if (joinBtn) joinBtn.onclick = () => openNoteLink(meetingLink(seed).url);
  if (editing && seed.live) calSelect.disabled = true;
  if (readOnly) {
    form.querySelectorAll("input, textarea, select, .date-btn").forEach(el => { el.disabled = true; });
    const save = form.querySelector('button[type="submit"]');
    if (save) save.hidden = true;
    form.querySelectorAll("[data-response]").forEach(btn => {
      btn.addEventListener("click", () => {
        answerLiveMeeting(seed.account, String(seed.eventId || seed.id).split("@")[0], btn.dataset.response, seed.title);
      });
    });
  }
  const deleteBtn = document.getElementById("event-delete");
  if (deleteBtn && sharedReadOnly) deleteBtn.hidden = true;
  if (deleteBtn) deleteBtn.onclick = () => {
    const ev = storedMeeting();
    if (!ev) return closePop();
    closePop();
    deleteCalendarEvent(ev.id, ev.start == null ? "all" : "timed");
  };
  if (!editing) form.querySelector("[name=title]").focus();
  form.onsubmit = (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const note = document.getElementById("event-error");
    const title = String(data.get("title") || "").trim();
    const dayNum = dayFromIso(data.get("date"));
    // Read the picker itself: a disabled field is left out of FormData.
    const calChoice = form.querySelector("[name=calendar]").value;
    const picked = findCalendar(calChoice);
    const owner = accountForCalendar(calChoice);
    const fail = (text) => { note.hidden = false; note.textContent = text; };
    if (!title) return fail("Enter a title.");
    if (dayNum == null) return fail("Enter a date.");
    if (!picked || !owner) return;
    const whole = form.querySelector("[name=allday]").checked;
    const endDayNum = dayFromIso(data.get("enddate")) ?? dayNum;
    if (endDayNum < dayNum) return fail("The end date is before the start date.");
    let begin = looseClock(data.get("start"));
    // An event that ends at midnight shows 24:00 as its end, which isn't a
    // clock time, and one typed as 00:00 after a later start means the same.
    // Both failed with "End must be after the start" before (2026-11-22).
    let finish = endClock(data.get("end"));
    if (!whole && finish === 0 && (endDayNum > dayNum || (begin || 0) > 0)) finish = 24 * 60;
    if (!whole) {
      if (begin == null) begin = 13 * 60;
      if (finish == null || (endDayNum === dayNum && finish <= begin)) return fail("End must be after the start.");
    }
    if (serverCalendar(picked.id)) {
      saveLiveEvent({ form, seed, owner: owner[0], calId: picked.id, title, dayNum, endDayNum, whole, begin, finish, people, reply, invite, fail });
      return;
    }
    const previous = editing ? removeStoredEvent(seed.id) : null;
    hiddenCal.delete(picked.id);
    const base = {
      id: previous ? previous.id : "event-" + Date.now(),
      account: owner[0],
      calendar: picked.id,
      day: dayNum,
      title,
      where: String(data.get("where") || "").trim(),
      notes: String(data.get("notes") || "").trim(),
      tentative: invite ? reply === "tentative" : (previous ? !!previous.tentative : false),
      response: invite ? reply : (previous ? previous.response || "" : ""),
      hidden: invite ? reply === "declined" : (previous ? !!previous.hidden : false),
      with: people.map(person => person.name).join(", "),
      attendees: people.map(person => ({ email: person.email, name: person.name, status: person.status || "none" })),
      showAs: showAsOf({ showAs: data.get("showas") })
    };
    const keptOrganizer = previous && previous.organizer ? previous.organizer : seed.organizer;
    if (keptOrganizer) base.organizer = keptOrganizer;
    if (previous && previous.live) base.live = true;
    if (whole) allday.push(base);
    else events.push(Object.assign({}, base, { start: begin, end: finish }));
    if (invite && base.id === "pipeline") rsvp = reply || null;
    closePop();
    const shown = dateFromDay(dayNum);
    calFocus = calView === "month" ? new Date(shown.getFullYear(), shown.getMonth(), 1) : shown;
    setView("calendar");
    toast(editing ? "Event updated" : "Event added");
  };
}

window.addEventListener("resize", () => {
  const kept = shownHour();
  if (kept != null) calTopHour = kept;
  applyHourScale();
});
// Whether the all-day row folds depends on the window's height: redraw
// once a resize settles.
let allDayResize = null;
window.addEventListener("resize", () => {
  clearTimeout(allDayResize);
  allDayResize = setTimeout(() => { if (view === "calendar" && calView !== "month") renderCalendar(); }, 200);
});
document.getElementById("cal-today").onclick = () => { calFocus = new Date(todayDate()); render(); refreshLiveCalendar(); };
document.getElementById("cal-prev").onclick = () => shiftCalendar(-1);
document.getElementById("cal-next").onclick = () => shiftCalendar(1);
document.querySelectorAll("[data-cal-view]").forEach(btn => {
  btn.onclick = () => { calView = btn.dataset.calView; render(); refreshLiveCalendar(); };
});

window.addEventListener("storage", (e) => {
  if (e.key === "outlook-mock-mail-event") applyMailEvent();
  if (e.key === "mailroom-ai-provider") {
    loadAiProvider();
    paintAssistChrome();
  }
  if (e.key === "mailroom-assist" && !assistBusy) {
    loadAssistTurns();
    paintAssistLog();
  }
  if (e.key === "mailroom-assist-insert") onAssistInsert(e.newValue);
  if (e.key === "mailroom-zoom") paintZoomChoice();
  if (e.key === "mailroom-paste") pasteWay = savedPasteWay();
});
const folderBusy = new Set();
let syncNote = "";
const folderRun = new Map();
const bodyLoads = new Set();
const APP_VERSION = "2.3.0";
let appVersion = APP_VERSION;

prepareDesktopAccounts();
settleProfileSelection();
restoreSignatures();
syncAccountChoices();
// load-order: start (e2e/load-order.mjs). Every script before this one has
// loaded; the rest of this file has not run yet.
if (popCompose) openPopCompose();
else if (readWindow) openReadWindow();
else if (!assistWindow) setView(view);

const sampleMessages = messages.map(message => Object.assign({}, message));

function tauriInvoke(cmd, args) {
  const internals = window.__TAURI_INTERNALS__;
  if (!internals || !internals.invoke) return null;
  return internals.invoke(cmd, args || {});
}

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
    const picked = messages.find(m => m.id === selected);
    if (picked && picked.draft) focusReply = true;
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
  if (drop.size) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (message.account === accountId && messageBox(message) === boxKey && drop.has(message.id)) messages.splice(i, 1);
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
  (items || []).forEach(item => {
    if (!item || !item.id) return;
    const at = indexById.get(item.id);
    if (at != null) {
      const prev = messages[at];
      if (prev && prev.pendingSend) return;
      messages[at] = keepOpenedParts(prev, liveMessage(accountId, item, boxKey));
      return;
    }
    const received = String(item.received || "");
    const inWindow = fully || !cursor || received > cursor || (received === cursor && String(item.id) >= cursorId);
    if (!inWindow) return;
    messages.push(liveMessage(accountId, item, boxKey));
    indexById.set(item.id, messages.length - 1);
  });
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
  if (page.merged) mergeFolderMessages(accountId, boxKey, page.messages, page.removed);
  else {
    replaceFolderMessages(accountId, boxKey, page.messages);
    rememberFolderPage(accountId, boxKey, page.messages, page.more);
  }
  return page;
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

// Opening a message asks for its body, files, inline pictures, sender
// verdict, unsubscribe options and invite at once, and each answer used to
// repaint the reading pane: up to five paints for one open (#74). Answers
// that land close together now share one paint. The files answer also
// needs the list (its paperclip), so it asks for a full render.
const READING_GATHER_MS = 40;
let readingPaintTimer = 0;
let readingPaintFull = false;
function paintReadingSoon(full) {
  if (full) readingPaintFull = true;
  if (readingPaintTimer) return;
  readingPaintTimer = setTimeout(() => {
    readingPaintTimer = 0;
    const whole = readingPaintFull;
    readingPaintFull = false;
    if (view !== "mail") return;
    if (whole) render(); else renderReading();
  }, READING_GATHER_MS);
}

function readingShowsMessage(message) {
  if (!message || view !== "mail") return false;
  const conv = conversationFor(selected);
  if (!conv) return false;
  if (conv.messages.some(m => m.id === message.id)) return true;
  const draft = sameThreadDraft(conv);
  return !!(draft && draft.id === message.id);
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
  const current = messages.find(m => m.id === id && m.account === accountId);
  if (!current || !current.needsBody) return;
  current.bodyHtml = html || "<p></p>";
  current.needsBody = false;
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
    if ((message.searchOnly || message.threadOnly || message.linkOnly) && !incoming.has(message.id)) continue;
    messages.splice(i, 1);
  }
  (items || []).forEach(item => {
    const message = liveMessage(accountId, item, boxKey);
    const kept = keptBodies.get(message.id);
    if (message.needsBody && kept) {
      message.bodyHtml = kept;
      message.needsBody = false;
    }
    messages.push(keepOpenedParts(keptOpened.get(message.id), message));
  });
}

function fillAccountMail(accountId, result) {
  dropSampleRows(accountId);
  const acct = accounts[accountId];
  const folders = Array.isArray(result && result.folders) ? result.folders : [];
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
  applyFolderPayload(accountId, "inbox", result);
  loadedLiveFolders.add(accountId + "\ninbox");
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

let authProblem = "";
let signingIn = false;
const CONSENT_AGAIN = "Sign in again to read the calendar and contacts.";
const SEND_AGAIN = "Sign in again to send mail.";
const ANSWER_AGAIN = "Sign in again to answer invites.";
const consentAgain = new Set();
const sendConsent = new Set();
const answerConsent = new Set();
const directorySync = {};
// Microsoft or Google stopped refreshing an account's sign-in (expired
// token, or the tenant wants fresh multi-factor sign-in). auth.rs says so
// as "Microsoft wants you to sign in to sam@example.com again."
const SIGN_IN_AGAIN = /\b(?:Microsoft|Google) wants you to sign in to (\S+@\S+) again\./;
const signInExpired = new Set();

// Turns that sentence, wherever it surfaced, into the account's sign-in
// prompt. Says whether it did.
function noteSignInExpired(err) {
  const found = SIGN_IN_AGAIN.exec(String(err && err.message || err || ""));
  const match = found && accountByEmail(found[1]);
  if (!match) return false;
  const fresh = !signInExpired.has(match[0]);
  signInExpired.add(match[0]);
  if (SIGN_IN_AGAIN.test(authProblem)) authProblem = "";
  if (fresh && view === "settings" && settingsPage === "accounts") render();
  return true;
}

function accountNeedsSignIn(id) {
  const acct = accounts[id];
  return !!(inDesktop() && acct && (!acct.signedIn || signInExpired.has(id) || consentAgain.has(id) || sendConsent.has(id) || answerConsent.has(id)));
}

function recordDirectory(accountId, kind, err) {
  if (!accountId) return;
  const before = consentAgain.has(accountId);
  if (!directorySync[accountId]) directorySync[accountId] = {};
  if (!err) directorySync[accountId][kind] = "ok";
  else {
    const message = String(err && err.message || err);
    noteSyncProblem(err);
    directorySync[accountId][kind] = message === CONSENT_AGAIN ? "consent" : "error";
  }
  const state = directorySync[accountId];
  const values = [state.contacts, state.calendar];
  if (values.some(value => value === "consent")) consentAgain.add(accountId);
  else if (state.contacts === "ok" && state.calendar === "ok") consentAgain.delete(accountId);
  if (authProblem === CONSENT_AGAIN && consentAgain.size === 0) authProblem = "";
  refreshAuthBanner();
  if (before !== consentAgain.has(accountId) && view === "settings" && settingsPage === "accounts") render();
}

function accountByEmail(email) {
  const key = String(email || "").toLowerCase();
  if (!key) return null;
  return Object.entries(accounts).find(([, acct]) => String(acct.email || "").toLowerCase() === key) || null;
}

function signedAccountsFrom(status) {
  if (status && Array.isArray(status.accounts) && status.accounts.length) return status.accounts;
  if (status && status.email) return [{ email: status.email, name: status.name || "" }];
  return [];
}

function applySignIn(status) {
  signedAccountsFrom(status).forEach(item => {
    const match = accountByEmail(item.email);
    if (match) {
      match[1].signedIn = true;
      if (item.provider) match[1].provider = item.provider === "google" ? "google" : "microsoft";
    }
  });
}

function applySavedSignIns(status) {
  const signed = new Map(signedAccountsFrom(status).map(item => [String(item.email || "").toLowerCase(), item]).filter(([email]) => email));
  Object.values(accounts).forEach(acct => {
    const item = signed.get(String(acct.email || "").toLowerCase());
    acct.signedIn = !!item;
    if (item && item.provider) acct.provider = item.provider === "google" ? "google" : "microsoft";
  });
}

async function signInAccount(id) {
  if (signingIn || !inDesktop()) return;
  const acct = accounts[id];
  if (!acct || !accountNeedsSignIn(id)) return;
  const hint = String(acct.email || "").trim();
  if (!hint) return;
  signingIn = true;
  document.querySelectorAll("[data-sign-in], #account-sign-in").forEach(btn => {
    btn.disabled = true;
    if (btn.dataset.signIn === id || btn.id === "account-sign-in") btn.textContent = "Waiting for " + providerName(id) + "…";
  });
  let status = null;
  try {
    status = await tauriInvoke("sign_in", { loginHint: hint, provider: isGoogleAccount(id) ? "google" : "microsoft" });
    if (!status || !status.signedIn) throw new Error("The sign-in could not be saved on this computer.");
    document.querySelectorAll("[data-sign-in], #account-sign-in").forEach(btn => {
      if (btn.dataset.signIn === id || btn.id === "account-sign-in") btn.textContent = "Signed in. Loading mail…";
    });
    const inbox = await tauriInvoke("sync_inbox", { email: String(status.email || hint), since: syncSinceIso() });
    const email = String((inbox && inbox.email) || status.email || hint);
    let match = accountByEmail(email);
    if (!match) {
      const created = addAccount({
        yourName: (status && status.name) || acct.yourName || "Jon",
        name: acct.name || (status && status.name) || email,
        email,
        cls: acct.cls || "work"
      });
      if (typeof created === "string") throw new Error(created);
      rememberAccount(created.id);
      match = accountByEmail(email);
    }
    if (!match) throw new Error("That mailbox is not on this computer.");
    applySignIn(status);
    authProblem = "";
    sendConsent.delete(match[0]);
    answerConsent.delete(match[0]);
    signInExpired.delete(match[0]);
    signInExpired.delete(id);
    messages.forEach(item => {
      if (item.account !== match[0] || !item.pendingSend) return;
      item.sendError = "";
      item.sending = false;
      item.sendAt = Date.now();
      item.time = "Sending";
    });
    rememberOutbox();
    if (messages.some(item => item.pendingSend)) armPendingTimer();
    match[1].signedIn = true;
    fillAccountMail(match[0], inbox);
    await loadCachedDrafts(match[0]);
    await syncAccountDirectory(match[0], false);
    account = match[0];
    box = "inbox";
    folderPick = "folder";
    selected = messages.find(item => item.account === match[0])?.id || null;
    expanded.clear();
    folded.clear();
    refreshAuthBanner();
    toast("Signed in");
    tickPendingSends();
    setView("mail");
  } catch (err) {
    if (status && status.signedIn) applySignIn(status);
    authProblem = String(err && err.message || err);
    refreshAuthBanner();
    render();
  } finally {
    signingIn = false;
  }
}

function inDesktop() {
  return !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
}

function unsignedAccountLabel(pending) {
  const names = pending.map(acct => acct.name || "Account");
  if (names.length === 1) return names[0] + " is not signed in.";
  if (names.length === 2) return names[0] + " and " + names[1] + " are not signed in.";
  return names.slice(0, -1).join(", ") + ", and " + names[names.length - 1] + " are not signed in.";
}

function authBannerState() {
  const pending = Object.values(accounts).filter(acct => !acct.signedIn);
  const needsConsent = [...consentAgain].some(id => accounts[id] && accounts[id].signedIn);
  const hasAccounts = Object.keys(accounts).length > 0;
  const expired = [...signInExpired].filter(id => accounts[id]).map(id => accounts[id].name || accounts[id].email || "An account");
  if (expired.length) return { text: expired.length === 1 ? expired[0] + " needs you to sign in again." : expired.join(" and ") + " need you to sign in again.", problem: true, link: true };
  if (sendConsent.size) return { text: SEND_AGAIN, problem: true, link: true };
  if (answerConsent.size) return { text: ANSWER_AGAIN, problem: true, link: true };
  if (hasAccounts && authProblem && authProblem !== CONSENT_AGAIN && authProblem !== SEND_AGAIN && authProblem !== ANSWER_AGAIN) return { text: authProblem, problem: true, link: false };
  if (pending.length) return { text: unsignedAccountLabel(pending), problem: false, link: true };
  if (needsConsent) return { text: CONSENT_AGAIN, problem: true, link: true };
  return { text: "", problem: false, link: false };
}

function refreshAuthBanner() {
  const banner = document.getElementById("auth-banner");
  if (!banner) return;
  noteSignInExpired(authProblem);
  const state = inDesktop() ? authBannerState() : { text: "", problem: false, link: false };
  banner.hidden = !state.text;
  banner.classList.toggle("problem", !!state.problem);
  banner.replaceChildren();
  if (state.text && state.link) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "auth-link";
    link.textContent = state.text;
    link.onclick = () => showSettings("accounts");
    banner.appendChild(link);
  } else if (state.text) {
    const words = document.createElement("span");
    words.className = "auth-text";
    words.textContent = state.text;
    banner.appendChild(words);
  }
  // A refused action or a sync error stays until something succeeds, which
  // may be never (2026-11-18: "Microsoft couldn't do that (401)" all day).
  // Those can be closed; a sign-in that is needed cannot.
  if (state.text && !state.link) {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "auth-close";
    close.title = "Dismiss";
    close.setAttribute("aria-label", "Dismiss");
    close.textContent = "×";
    close.onclick = () => {
      authProblem = "";
      refreshAuthBanner();
    };
    banner.appendChild(close);
  }
  document.body.classList.toggle("has-auth-banner", !!state.text);
}

let calendarSyncToken = 0;
const calendarSynced = new Map();

function closeCalendarColour() {
  if (calColourMenu) calColourMenu.remove();
  calColourMenu = null;
  calColourAnchor = null;
  document.removeEventListener("pointerdown", onCalendarColourPointer, true);
  document.removeEventListener("keydown", onCalendarColourKey);
}

function onCalendarColourKey(ev) {
  if (ev.key === "Escape") closeCalendarColour();
}

function onCalendarColourPointer(ev) {
  if (calColourMenu && calColourMenu.contains(ev.target)) return;
  if (calColourAnchor && calColourAnchor.contains(ev.target)) return;
  closeCalendarColour();
}

function openCalendarColour(id, anchor) {
  const owner = accountForCalendar(id);
  const cal = findCalendar(id);
  if (!owner || !cal || !anchor) return;
  closeCalendarColour();
  const menu = document.createElement("div");
  menu.className = "cal-colour-menu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "Colour for " + cal.name);
  menu.innerHTML = `<div class="swatches" role="radiogroup" aria-label="Colour">${calendarPalette.map(([cls, label]) => `
    <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === cal.cls ? "true" : "false"}" aria-label="${esc(label)}" data-color="${cls}"></button>
  `).join("")}</div>`;
  document.body.appendChild(menu);
  const rect = anchor.getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  let top = rect.bottom + 4;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 4);
  menu.style.left = left + "px";
  menu.style.top = top + "px";
  calColourMenu = menu;
  calColourAnchor = anchor;
  menu.querySelectorAll(".swatch").forEach(btn => {
    btn.onclick = () => {
      cal.cls = btn.dataset.color;
      cal.colourChosen = true;
      rememberAccount(owner[0]);
      closeCalendarColour();
      render();
    };
  });
  document.addEventListener("pointerdown", onCalendarColourPointer, true);
  document.addEventListener("keydown", onCalendarColourKey);
}

function colourFromGraph(color) {
  return {
    lightBlue: "work",
    lightTeal: "personal",
    lightGreen: "leaf",
    lightYellow: "gold",
    lightOrange: "orange",
    lightPink: "pink",
    lightRed: "red",
    lightBrown: "clay",
    lightPurple: "plum",
    lightGray: "slate"
  }[color] || "";
}

function paintCalendarColours(accountId, list) {
  const acct = accounts[accountId];
  const previous = new Map(((acct && acct.calendars) || []).map(cal => [cal.id, cal]));
  const used = new Set();
  const rows = list.map(cal => {
    const prior = previous.get(cal.id);
    const name = cal.name || "Calendar";
    if (prior && prior.colourChosen && calendarPalette.some(([cls]) => cls === prior.cls)) {
      used.add(prior.cls);
      return { id: cal.id, name, cls: prior.cls, colourChosen: true, teams: !!cal.teams };
    }
    const mapped = colourFromGraph(cal.color);
    if (mapped && !used.has(mapped)) {
      used.add(mapped);
      return { id: cal.id, name, cls: mapped, colourChosen: false, teams: !!cal.teams };
    }
    return { id: cal.id, name, cls: "", colourChosen: false, teams: !!cal.teams };
  });
  rows.forEach((row, index) => {
    row.canEdit = list[index].canEdit !== false;
    row.owner = String(list[index].owner || "");
    row.ownerName = String(list[index].ownerName || list[index].owner_name || "");
    row.isShared = !!(list[index].isShared || list[index].is_shared);
  });
  rows.forEach((row, index) => {
    if (row.cls) return;
    let cls = "";
    for (let step = 0; step < calendarPalette.length; step++) {
      const candidate = calendarPalette[(index + step) % calendarPalette.length][0];
      if (!used.has(candidate)) {
        cls = candidate;
        break;
      }
    }
    row.cls = cls || calendarPalette[index % calendarPalette.length][0];
    used.add(row.cls);
  });
  return rows;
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
  const local = (acct.calendars || []).filter(cal => !serverIds.has(cal.id) && /^cal-\d+$/.test(String(cal.id)));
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
  toast("Still saving this event…");
  return true;
}

function installLiveEvents(accountId, items, began) {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.account === accountId && (e.live || (e.pending && e.pendingSaved && began != null && e.pendingSaved <= began))) events.splice(i, 1);
  }
  for (let i = allday.length - 1; i >= 0; i--) {
    const e = allday[i];
    if (e.account === accountId && (e.live || (e.pending && e.pendingSaved && began != null && e.pendingSaved <= began))) allday.splice(i, 1);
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
        await loadCachedDrafts(id);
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

// ---- Contact lists (2.0, #17) ----
// Outlook's personal contact lists on Microsoft accounts: shown in People,
// edited in a dialog, and offered by name in To, Cc and Bcc, where choosing
// one adds every member, as Outlook does when it expands a list.
let contactLists = [];

async function syncContactLists(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || isGoogleAccount(accountId)) return;
  try {
    const lists = await tauriInvoke("contact_lists", { email: acct.email });
    contactLists = contactLists.filter(l => l.account !== accountId).concat((lists || []).filter(l => l && l.id).map(l => ({
      account: accountId, id: String(l.id), name: String(l.name || "Contact list"),
      members: (l.members || []).map(m => ({ key: String(m.key || ""), name: String(m.name || ""), kind: String(m.kind || "oneOff"), memberId: String(m.memberId || "") }))
    })));
  } catch (err) {}
}

function memberAddress(list, member) {
  if (member.key.includes("@")) return member.key;
  const found = member.memberId && contacts.find(c => c.account === list.account && c.id === member.memberId);
  return found && found.email ? found.email : "";
}

function listAddresses(list) {
  return [...new Set(list.members.map(m => memberAddress(list, m)).filter(Boolean))];
}

function listsInView() {
  return contactLists.filter(l => accountInProfile(l.account));
}

function listMatches(query, limit) {
  const needle = String(query || "").trim().toLowerCase();
  if (needle.length < 2) return [];
  return listsInView().filter(l => l.name.toLowerCase().includes(needle) && listAddresses(l).length).slice(0, limit || 3);
}

function listSuggestHtml(lists) {
  return lists.map(l => `<button type="button" class="suggest-list" data-email="${esc(listAddresses(l).join("; "))}" data-name="${esc(l.name)}"><span>${esc(l.name)}</span><small>Contact list · ${listAddresses(l).length === 1 ? "1 person" : listAddresses(l).length + " people"}</small></button>`).join("");
}

function listAccounts() {
  return profileAccountIds().filter(id => accounts[id] && accounts[id].signedIn && !isGoogleAccount(id));
}

function openContactListForm(list) {
  const ids = listAccounts();
  if (!list && !ids.length) return toast("Contact lists are for Microsoft accounts.");
  const chosen = list ? list.account : (ids.includes(contactAccount) ? contactAccount : ids[0]);
  const removed = new Set();
  popRoot.innerHTML = `
    <div class="backdrop" id="backdrop"></div>
    <form class="dialog contact-list-form" id="contact-list-form" novalidate>
      <h2>${list ? "Contact list" : "New contact list"}</h2>
      <p class="form-error" id="clist-error" hidden></p>
      <label class="field"${!list && ids.length > 1 ? "" : " hidden"}>Account
        <select name="account">${ids.map(id => `<option value="${esc(id)}"${id === chosen ? " selected" : ""}>${esc(accounts[id].name)}</option>`).join("")}</select>
      </label>
      <label class="field">Name<input name="name" autocomplete="off" placeholder="Add a name" value="${esc(list ? list.name : "")}"></label>
      <div class="clist-members" id="clist-members">${list && list.members.length ? list.members.map((m, i) => `<div class="clist-member" data-i="${i}"><span><b>${esc(m.name || memberAddress(list, m) || m.key)}</b> <small>${esc(memberAddress(list, m))}</small></span><button type="button" class="icon-btn" data-drop="${i}" title="Remove" aria-label="Remove ${esc(m.name || m.key)}">✕</button></div>`).join("") : `<p class="field-hint">No one yet.</p>`}</div>
      <label class="field">Add people<span class="suggest-wrap"><input name="add" id="clist-add" autocomplete="off" placeholder="Name or email"><div class="suggest" id="clist-suggest" hidden></div></span></label>
      <div class="dialog-actions">
        ${list ? `<button class="ghost danger" type="button" id="clist-delete">Delete list</button>` : ""}
        <button class="ghost" type="button" id="cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  const form = popRoot.querySelector("#contact-list-form");
  const close = () => { popRoot.innerHTML = ""; };
  popRoot.querySelector("#backdrop").onclick = close;
  form.querySelector("#cancel").onclick = close;
  bindRecipientSuggest(form.querySelector("#clist-add"), form.querySelector("#clist-suggest"), () => {});
  form.querySelectorAll("[data-drop]").forEach(btn => {
    btn.onclick = () => {
      const i = Number(btn.dataset.drop);
      removed.add(i);
      btn.closest(".clist-member").remove();
    };
  });
  const fail = (text) => { const e = form.querySelector("#clist-error"); e.textContent = text; e.hidden = false; };
  const del = form.querySelector("#clist-delete");
  // Delete and Save close at once and the server is asked in the background;
  // a refusal brings the form back as it was (2026-12-08).
  if (del) del.onclick = async () => {
    if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "Delete it: click again"; return; }
    const before = contactLists;
    contactLists = contactLists.filter(l => !(l.account === list.account && l.id === list.id));
    const gone = await saveInBackground({
      busy: "Deleting contact list…",
      failed: "The contact list wasn't deleted",
      closed: () => render(),
      undo: () => { contactLists = before; render(); }
    }, () => tauriInvoke("delete_contact_list", { email: accounts[list.account].email, listId: list.id, list_id: list.id }), (text) => {
      del.dataset.sure = "";
      del.textContent = "Delete list";
      fail(text);
    });
    if (gone) toast("Contact list deleted");
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const acct = list ? list.account : form.elements.account.value;
    const name = form.elements.name.value.trim();
    if (!name) return fail("Name the contact list.");
    const add = parseAddresses(form.elements.add.value).filter(a => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)).map(a => [String(recipientLabel(a) || a), a]);
    const remove = list ? [...removed].map(i => list.members[i]).filter(Boolean).map(m => [m.key, m.kind]) : [];
    const saved = await saveInBackground({
      busy: list ? "Saving contact list…" : "Making contact list…",
      failed: list ? "The contact list wasn't saved" : "The contact list wasn't made"
    }, () => tauriInvoke("save_contact_list", { email: accounts[acct].email, listId: list ? list.id : "", list_id: list ? list.id : "", name: !list || name !== list.name ? name : null, add, remove }), fail);
    if (!saved) return;
    toast(list ? "Contact list saved" : "Contact list made");
    await syncContactLists(acct);
    render();
  };
  form.elements.name.focus();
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

async function syncCalendars(accountId, paint) {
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
        end: range.end
      });
      if (token !== calendarSyncToken) return;
      applyLiveCalendars(id, result && result.calendars);
      installLiveEvents(id, result && result.events, began);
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
        yourName: item.name || "Jon",
        name: item.name || email.split("@")[0] || "Account",
        email,
        cls: "work"
      });
      if (typeof created !== "string") rememberAccount(created.id);
    }
    applySavedSignIns(status);
    adoptSavedDefaults();
    settleProfileSelection();
    restoreOutbox();
    refreshOpenComposeFrom();
    authProblem = "";
    refreshAuthBanner();
    // This webview shares the WebKit process with the main window. A mailbox sync here freezes the app.
    // The reading window has the message it was handed and loads only its body.
    if (popCompose || readWindow) {
      setSyncNote("");
      return;
    }
    let paintedCache = false;
    for (const [id, acct] of Object.entries(accounts)) {
      if (!acct.signedIn || !acct.email) continue;
      try {
        const cached = await tauriInvoke("saved_inbox", { email: acct.email });
        if (cached && Array.isArray(cached.folders) && cached.folders.length) {
          fillAccountMail(id, cached);
          await loadCachedDrafts(id);
          paintedCache = true;
          if (view === "mail") render();
        }
      } catch (err) {}
    }
    if (paintedCache) setSyncNote("");
    else showStartupSync("Syncing your mail…");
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
        await loadCachedDrafts(id);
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
    await syncAccountDirectory(null, true);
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

function paintAppVersion(version) {
  const text = String(version || "").trim();
  if (text) appVersion = text;
  const brand = document.getElementById("app-version");
  if (brand) brand.textContent = appVersion;
  const settings = document.getElementById("settings-version");
  if (settings) settings.textContent = appVersion;
}

async function loadAppVersion() {
  paintAppVersion(APP_VERSION);
  if (!inDesktop()) return;
  try {
    const version = await tauriInvoke("plugin:app|version");
    if (version) paintAppVersion(version);
  } catch (e) {}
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
// ---- Always alert me (#174) ----
// Senders (an address, or @domain) and subject words that always get their
// own notification: outside the Inbox too, from Other, and with general
// new-mail alerts off. Outlook does this with a rule's "Display a desktop
// alert"; Graph rules can't, so Mailroom does it here, for Gmail as well.
const ALERT_KEY = "mailroom-alert-list";
const ALERT_SEEN_KEY = "mailroom-alert-seen";

function alertValueError(kind, value) {
  const v = String(value || "").trim();
  if (!v) return kind === "sender" ? "Enter an address, or @ and a domain." : "Enter a word or two.";
  if (v.length > 120) return "That is too long.";
  if (kind === "sender" && !/^(@[^\s@]+\.[^\s@]+|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(v)) return "Enter an address, such as name@example.com, or @example.com for anyone there.";
  return "";
}

function alertList() {
  try {
    const list = JSON.parse(localStorage.getItem(ALERT_KEY) || "[]");
    return Array.isArray(list) ? list.filter(e => e && (e.kind === "sender" || e.kind === "words") && !alertValueError(e.kind, e.value)) : [];
  } catch (e) { return []; }
}

function saveAlertList(list) {
  try { localStorage.setItem(ALERT_KEY, JSON.stringify(list)); } catch (e) {}
}

function addAlert(entry) {
  const list = alertList();
  const value = String(entry.value || "").trim().toLowerCase();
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
    if (e.kind === "sender") return e.value.startsWith("@") ? email.endsWith(e.value) : email === e.value;
    const words = e.value.split(/\s+/).filter(Boolean);
    return words.length > 0 && words.every(w => subject.includes(w));
  }) || null;
}

function alertWanted(entry) {
  return entry.open || document.hidden || !document.hasFocus();
}

function sendAlert(title, body, messageId, entry) {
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
  return (e.kind === "sender" ? (e.value.startsWith("@") ? "Anyone at " + e.value.slice(1) : "From " + e.value) : "Subject has “" + e.value + "”")
    + (e.account && accounts[e.account] ? " · " + (accounts[e.account].name || accounts[e.account].email) : "");
}

function bindAlertSetting(body) {
  const listEl = body.querySelector("#alert-list");
  const form = body.querySelector("#alert-add");
  if (!listEl || !form) return;
  const note = body.querySelector("#alert-error");
  const kindSel = form.querySelector("[name=kind]");
  const input = form.querySelector("[name=value]");
  kindSel.onchange = () => { input.placeholder = kindSel.value === "sender" ? "name@example.com, or @example.com" : "Words, all of them"; };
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
    const kind = kindSel.value === "words" ? "words" : "sender";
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
  const msg = messages.find(m => m.id === id);
  const email = msg && String(msg.email || "").trim().toLowerCase();
  if (!email || alertValueError("sender", email)) return toast("That message has no sender address.");
  const before = alertList();
  const made = addAlert({ kind: "sender", value: email });
  if (before.some(e => e.id === made.id)) return toast("Mail from " + email + " already alerts you.");
  toast("Mail from " + email + " will always alert you", { label: "Undo", run: () => saveAlertList(alertList().filter(e => e.id !== made.id)) });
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
  const shown = fresh.length > 3 ? [] : fresh;
  shown.forEach(m => {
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
  const msg = messages.find(m => m.id === id);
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
    await Promise.all(Object.entries(accounts).map(async ([id, acct]) => {
      if (!acct.signedIn || !acct.email || accountNeedsSignIn(id)) return;
      try {
        const inbox = await tauriInvoke("sync_inbox", { email: acct.email, since: syncSinceIso() });
        fillAccountMail(id, inbox);
        noteNewMail(id);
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
    renderFolders();
    reportUnread(false);
    if (view === "mail") renderList();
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
  if (!inDesktop()) return toast("Checking for mail needs a signed-in account.");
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
  toast(fresh ? (fresh === 1 ? "1 new message" : fresh + " new messages") : "Up to date");
}

function startMailPolling() {
  if (!inDesktop() || sideWindow) return;
  armMailPolling();
  setInterval(checkSnoozes, 60 * 1000);
  checkSnoozes();
  setInterval(checkReminders, 30 * 1000);
  setInterval(refreshJoinable, 30 * 1000);
  setTimeout(checkReminders, 5000);
  setInterval(checkFollowUps, 60 * 1000);
  setTimeout(checkFollowUps, 8000);
  // New meetings need to be on hand to be reminded about.
  setInterval(() => { syncCalendars(null, false).then(() => { if (view === "calendar") render(); }); }, 15 * 60 * 1000);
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

bindAssist();
loadAppVersion();
initOmarchy();
bindMailPaging();
Promise.resolve(bootLiveMail()).finally(() => {
  startMailPolling();
  takeLaunchRequest();
});
