// Account addresses, calendars and the Add calendar dialog, moved from app.js (#310).
// Loads before app.js. Names here are page globals, like the rest of the scripts.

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

// The first of these colours the account doesn't use yet.
function nextCalendarColor(accountId, palette = calendarPalette) {
  const used = new Set(((accounts[accountId] || {}).calendars || []).map(cal => cal.cls));
  return (palette.find(([cls]) => !used.has(cls)) || palette[0])[0];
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

// Outlook's own calendar colours, as Graph names them (2.5).
const outlookColours = { work: "lightBlue", personal: "lightTeal", leaf: "lightGreen", gold: "lightYellow", orange: "lightOrange", pink: "lightPink", red: "lightRed", clay: "lightBrown", slate: "lightGray" };

// In the app a new calendar is made on the account, and only Microsoft's
// sign-in covers that. The sample accounts on a web page keep theirs here.
function openAddCalendar() {
  const onServer = inDesktop();
  const entries = calendarEntries();
  const ids = entries.filter(([, acct]) => !onServer || (acct.signedIn && acct.provider !== "google")).map(([id]) => id);
  if (!entries.length) return;
  const palette = onServer ? calendarPalette.filter(([cls]) => outlookColours[cls]) : calendarPalette;
  if (addCalKey) document.removeEventListener("keydown", addCalKey);
  let page = "blank";
  let accountId = defaultCalendarAccountId();
  if (!ids.includes(accountId)) accountId = ids[0];
  let colourTouched = false;
  // Switching tabs repaints the form with a fresh Save button, so the
  // guard against saving twice lives here, not on the button.
  let saving = false;
  let colour = nextCalendarColor(accountId, palette);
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
    if (!ids.length) {
      pane.innerHTML = `<p class="add-cal-note">Mailroom can make calendars on Microsoft accounts. For Gmail, make it at calendar.google.com and it shows here after the next sync.</p>`;
      return;
    }
    const many = ids.length > 1;
    const picked = palette.some(([cls]) => cls === colour) ? colour : nextCalendarColor(accountId, palette);
    colour = picked;
    pane.innerHTML = `
      <form id="add-cal-form" novalidate>
        <input class="add-cal-title" name="name" value="${esc(name)}" placeholder="Calendar name" aria-label="Calendar name" autocomplete="off">
        <div class="field">Colour
          <div class="swatches" role="radiogroup" aria-label="Colour">
            ${palette.map(([cls, label]) => `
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
        colour = nextCalendarColor(accountId, palette);
        form.querySelectorAll(".swatch").forEach(el => el.setAttribute("aria-checked", el.dataset.color === colour ? "true" : "false"));
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const save = form.querySelector('[type="submit"]');
      if (save.disabled || saving) return;
      const note = form.querySelector("#add-cal-error");
      const fail = (text) => {
        if (!form.isConnected) return toast(text, { error: true });
        note.hidden = false; note.textContent = text;
      };
      const trimmed = name.trim();
      const acct = accounts[accountId];
      if (!trimmed) return fail("Enter a calendar name.");
      if (!acct) return fail("Choose an account.");
      const cls = palette.some(([item]) => item === colour) ? colour : nextCalendarColor(accountId, palette);
      if (onServer) {
        if ((acct.calendars || []).some(cal => cal.name.toLowerCase() === trimmed.toLowerCase())) return fail("This account already has a calendar with that name.");
        note.hidden = true;
        save.disabled = true;
        save.textContent = "Saving…";
        saving = true;
        try {
          const made = await tauriInvoke("create_calendar", { email: acct.email, name: trimmed, color: outlookColours[cls] });
          // A sync that ran meanwhile may have brought it already.
          acct.calendars = (acct.calendars || []).filter(cal => cal.id !== made.id).concat({ id: made.id, name: made.name || trimmed, cls, colourChosen: true, teams: !!made.teams, canEdit: true, owner: String(made.owner || ""), ownerName: String(made.ownerName || ""), isShared: false, madeAt: Date.now() });
          hiddenCal.delete(made.id);
          rememberAccount(accountId);
        } catch (err) {
          saving = false;
          save.disabled = false;
          save.textContent = "Save";
          return fail(String(err && (err.message || err) || "The calendar could not be made."));
        }
        saving = false;
        toast("Calendar added", { error: false });
        // The form may have been repainted by a tab switch; the dialog is
        // still this one while it is open.
        if (popRoot.querySelector(".add-cal-dialog")) closeAddCalendar();
        if (view === "calendar") render();
        return;
      }
      const id = "cal-" + Date.now();
      acct.calendars.push({ id, name: trimmed, cls, colourChosen: true });
      hiddenCal.delete(id);
      closeAddCalendar();
      toast("Calendar added", { error: false });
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
