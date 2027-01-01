
// Addresses, calendars and Add calendar are in account-calendars.js.


// Signatures are in signature.js.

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

// message-list.js loads first, so this wrap has to wait until the array exists.
messages.push = function () {
  invalidateConversations();
  noteUnread();
  const added = Array.prototype.push.apply(this, arguments);
  for (let i = 0; i < arguments.length; i++) rememberMessage(arguments[i]);
  return added;
};
messages.splice = function () {
  invalidateConversations();
  noteUnread();
  const removed = Array.prototype.splice.apply(this, arguments);
  removed.forEach(forgetMessage);
  for (let i = 2; i < arguments.length; i++) rememberMessage(arguments[i]);
  return removed;
};
messages.forEach(rememberMessage);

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
  const picked = messageById(selected);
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
    const open = selected && messageById(selected);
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
    const open = messageById(selected);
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
  const open = selected && messageById(selected);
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
  // Which accounts are in view has changed, and settling reads the list.
  invalidateConversations();
  settleProfileSelection();
  const people = filteredContacts();
  if (!people.some(c => c.id === selectedContact)) selectedContact = (people[0] && people[0].id) || null;
  toast(acct.name + " is in " + profileLabel(next), { error: false });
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
let mailFilter = ["read", "unread", "flagged", "events", "mentions"].includes(params.get("filter")) ? params.get("filter") : "";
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
const listTitle = document.getElementById("list-title");
const popRoot = document.getElementById("pop-root");


// The folder list is in folders.js.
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

// The link to join an event. A synced event brings its own (`joinUrl`):
// the calendar's online meeting, or the first Zoom, Meet, Teams or Webex
// link in its place or its notes, found while it was read
// (src-tauri/src/meeting.rs, which has these same patterns), because the
// list carries no more of the notes than a preview. An event not synced
// yet is read here, the same way: the first such link, place before notes.
function meetingLink(ev) {
  if (!ev) return null;
  if (ev.joinUrl && /^https:\/\//i.test(ev.joinUrl)) return { url: ev.joinUrl, provider: meetingProvider(ev.joinUrl) || "Teams" };
  const text = String(ev.where || "") + " " + String(ev.notes || "");
  const urls = (text.match(/https:\/\/[^\s<>"'()]+/gi) || []).map(u => u.replace(/[.,;:!?]+$/, ""));
  const hit = urls.find(u => meetingProvider(u));
  return hit ? { url: hit, provider: meetingProvider(hit) } : null;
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
    if (!document.hidden && document.hasFocus()) toast(ev.title + " · " + when, { error: false });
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
  return new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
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
  // Nobody needs chasing at night: they are said when quiet hours end.
  if (checkingFollowUps || !inDesktop() || sideWindow || quietNow()) return;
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
        const call = tauriInvoke("notify_mail", { title: "No reply yet · " + (item.subject || "(No subject)"), body: "Sent to " + names.join(", ") + " " + new Date(item.sentAt).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }), messageId: "followup:" + item.id });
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
  return events.concat(allday)
    .filter(ev => ev && !ev.hidden && (!ev.account || accountInProfile(ev.account)) && eventHasWords(ev, words))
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
  if (!serverMessage(first)) return toast("Snooze needs a signed-in account.", { error: false });
  if (list.some(m => m.account !== first.account)) return toast("Snooze works on one account at a time.", { error: false });
  const when = await pickTime("Snooze until", "The mail goes to a Snoozed folder and comes back to the Inbox, unread. Mailroom brings it back while it is open, or as soon as it next opens.", snoozePresets(), "Snooze");
  if (!when) return;
  const acct = accounts[first.account];
  let folderId;
  try {
    folderId = await tauriInvoke("ensure_folder", { email: acct.email, name: "Snoozed" });
  } catch (err) {
    return toast(String(err && err.message || err), { error: true });
  }
  acct.liveFolders = acct.liveFolders || [];
  if (!acct.liveFolders.some(f => f.id === folderId)) acct.liveFolders.push({ id: folderId, parentId: "", name: "Snoozed", key: folderId, unread: 0, total: 0, depth: 0 });
  const key = (acct.liveFolders.find(f => f.id === folderId) || {}).key || folderId;
  moveToFolder(list, key);
  const move = lastMove;
  toastMove("Snoozed until " + when.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }));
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
    toast(back === 1 ? "A snoozed message is back in the Inbox" : back + " snoozed messages are back in the Inbox", { error: false });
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
  if (list.some(m => m.account !== accountId)) return toast("Categories work on one account at a time.", { error: false });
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
  invalidateConversations();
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
    invalidateConversations();
    render();
    return toast(String(err && err.message || err), { error: true });
  }
  const names = [...added, ...removed];
  toast(names.length !== 1 ? "Categories changed" : (added.size ? "Added " : "Removed ") + names[0], { error: false });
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
    return toast(String(err && err.message || err), { error: true });
  }
  acct.categories = (acct.categories || []).concat({ name: made.name, color: made.color });
  if (targets.length) await addCategories(targets, made.name);
  else toast("Added the category " + made.name, { error: false });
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
      release();
      layer.remove();
      resolve(value);
    };
    const release = holdFocus(layer.querySelector(".dialog"), { onEscape: () => done(null), first: input });
    layer.querySelectorAll("[data-choose-dismiss]").forEach(el => { el.onclick = () => done(null); });
    layer.querySelector("form").addEventListener("submit", ev => {
      ev.preventDefault();
      const name = input.value.trim();
      if (!name) return input.focus();
      const chosen = layer.querySelector("[name=cat-colour]:checked");
      done({ name, color: chosen ? chosen.value : color });
    });
  });
}

async function addCategories(list, name) {
  const targets = (list || []).filter(m => m && !m.pendingSend && !(m.categories || []).includes(name));
  if (!targets.length || targets.some(m => m.account !== targets[0].account)) return;
  const before = targets.map(m => (m.categories || []).slice());
  targets.forEach(m => { m.categories = (m.categories || []).concat(name); });
  invalidateConversations();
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
    invalidateConversations();
    render();
    return toast(String(err && err.message || err), { error: true });
  }
  toast("Added " + name, { error: false });
}

// ---- Keyboard shortcuts, after Outlook on the web ----
const SHORTCUTS = [
  ["Ctrl+N", "New message, or new event in Calendar"],
  ["Ctrl+R", "Reply"], ["Ctrl+Shift+R", "Reply all"], ["Ctrl+Shift+F", "Forward"],
  ["Ctrl+P", "Print the message"],
  ["Ctrl+Enter", "Send, while writing"], ["Ctrl+Shift+> / Ctrl+Shift+<", "Larger or smaller text, while writing"], ["Ctrl+Shift+V", "Paste as text only, while writing"],
  ["Delete", "Delete"], ["E", "Archive"], ["V", "Move to a folder"], ["Ctrl+Y", "Go to a folder"], ["Ctrl+K", "Search or run a command"],
  ["Ctrl+Shift+1 to 9", "Run a Quick Step"], ["Ctrl+Q", "Mark as read"], ["Ctrl+U", "Mark as unread"], ["Insert", "Flag or unflag"],
  ["↓ or J", "Next conversation"], ["↑ or K", "Previous conversation"],
  ["Ctrl+A", "Select every conversation in the list"], ["Ctrl+Z", "Undo the last change"],
  ["Ctrl+= / Ctrl+-", "Make everything larger or smaller"], ["Ctrl+0", "Back to normal size"],
  ["Escape", "Clear the selection"], ["F5", "Check for new mail"], ["/", "Search mail"], ["?", "This list"],
  ["Arrows, Page Up/Down", "Move around the calendar grid; Enter opens or creates"],
  ["Ctrl+C / Ctrl+X, Ctrl+V", "Copy or cut a calendar event, paste it at the grid's place"]
];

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

function stepConversation(dir, extend) {
  const order = listedThreads();
  if (!order.length) return;
  const current = messageById(selected);
  let at = current ? order.indexOf(current.thread) : -1;
  if (dir === "first") at = 0;
  else if (dir === "last") at = order.length - 1;
  else at = at < 0 ? (dir > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, at + dir));
  const lineOf = () => threadLines().find(el => el.dataset.thread === order[at]);
  if (!lineOf()) {
    listPin = order[at];
    renderList();
  }
  const row = lineOf();
  if (!row) return;
  if (extend) pickRange(order[at]);
  else if (picked.size) { picked.clear(); pickAnchor = null; }
  selectListedMessage(row.dataset.id);
  const again = lineOf();
  if (!again) return;
  // Scroll before focus. Focusing a row that is still skipped for layout
  // (content-visibility) and then scrolling does not move the list.
  again.scrollIntoView({ block: "nearest" });
  again.focus({ preventScroll: true });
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

// "/" is Search: the header field, with what is typed searched for. It
// opened the command bar (#313), where the first row is armed: "/", then
// "delete" and Enter put the open conversation in Trash. Now Enter searches
// mail, with that as the armed first row and the commands offered below it.
// Ctrl+K is the command bar, commands first.
let slashSearch = false;
function searchFromSlash() {
  const q = document.getElementById("q");
  if (!q || sideWindow) return;
  commandKeys = false;
  slashSearch = true;
  q.focus();
  q.select();
  paintSearchSuggest();
}
// After the list's own painting (message-list.js binds first): the Search
// mail row goes to the top and is armed.
function armSlashSearch() {
  const box = document.getElementById("q-suggest");
  if (!slashSearch || commandKeys || view !== "mail" || !box || box.hidden) return;
  const row = [...box.querySelectorAll("[data-command]")].reverse().find(btn => /^Search mail for /.test(btn.textContent.trim()));
  if (!row) return;
  const head = row.previousElementSibling && row.previousElementSibling.matches(".suggest-head") ? row.previousElementSibling : null;
  box.prepend(row);
  if (head) box.prepend(head);
  box.querySelectorAll("button").forEach(btn => { btn.classList.toggle("active", btn === row); btn.setAttribute("aria-selected", btn === row ? "true" : "false"); });
  box.scrollTop = 0;
}
(() => {
  const q = document.getElementById("q");
  if (!q) return;
  q.addEventListener("input", armSlashSearch);
  q.addEventListener("blur", () => { slashSearch = false; });
  q.addEventListener("pointerdown", () => { slashSearch = false; });
})();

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
      const msg = messageById(selected);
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
  if (key === "/") { ev.preventDefault(); return searchFromSlash(); }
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
  const target = ev.target;
  const inReading = !!(target && target.closest && target.closest("#reading"));
  const inList = !target || target === document.body || target === document.documentElement || !!(target.closest && target.closest(".list"));
  const conv = currentConversation();
  const several = picked.size > 0;
  const lower = key.length === 1 ? key.toLowerCase() : key;
  if (ctrl && lower === "z") { ev.preventDefault(); undoLastMove(); return; }
  if (ctrl && lower === "a") { ev.preventDefault(); pickAll(); return; }
  if (key === "Escape" && picked.size) { picked.clear(); render(); return; }
  if (key === "Escape" && onePaneReading()) { ev.preventDefault(); backToList(); return; }
  const listMove = !ctrl && (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End" || key === "PageDown" || key === "PageUp" || key === " " || lower === "j" || lower === "k");
  const listAct = !ctrl && (key === "Delete" || key === "Insert" || lower === "e" || lower === "v");
  // Keys for the list do not fire while you are reading the message, or
  // while a folder has focus. Arrows and paging scroll the message instead.
  if ((listMove || listAct) && inReading) {
    const pane = document.querySelector("#reading .read-body");
    if (pane && (key === "ArrowDown" || key === "ArrowUp" || key === "PageDown" || key === "PageUp" || key === " " || key === "Home" || key === "End")) {
      ev.preventDefault();
      if (key === "Home") pane.scrollTop = 0;
      else if (key === "End") pane.scrollTop = pane.scrollHeight;
      else {
        const page = Math.max(40, pane.clientHeight - 24);
        const step = key === "PageDown" || key === " " ? page : key === "PageUp" ? -page : key === "ArrowDown" ? 48 : -48;
        pane.scrollTop += step;
      }
    }
    return;
  }
  if ((listMove || listAct) && !inList) return;
  if (key === "Home") { ev.preventDefault(); stepConversation("first", ev.shiftKey); return; }
  if (key === "End") { ev.preventDefault(); stepConversation("last", ev.shiftKey); return; }
  if (key === "ArrowDown" || (!ctrl && lower === "j")) { ev.preventDefault(); stepConversation(1, ev.shiftKey); return; }
  if (key === "ArrowUp" || (!ctrl && lower === "k")) { ev.preventDefault(); stepConversation(-1, ev.shiftKey); return; }
  // Ctrl+Shift+1 to 9, as Outlook. Shift changes the key, not the code.
  const digit = ctrl && ev.shiftKey && /^Digit[1-9]$/.exec(ev.code || "");
  if (digit) {
    const step = loadSteps()[Number(ev.code.slice(5)) - 1];
    if (step) { ev.preventDefault(); runQuickStep(step, stepTargets()); }
    return;
  }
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
  const dragging = messageById(row.dataset.id);
  if (dragging && picked.has(dragging.thread) && picked.size > 1) {
    const count = document.createElement("span");
    count.className = "mail-ghost-count";
    count.textContent = String(picked.size);
    ghost.append(count);
  }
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
  const msg = messageById(draggedMail.id);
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
  const msg = messageById(draggedMail.id);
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
    const acct = cat.dataset.acct;
    let targets = actionTargets(draggedMail.id, draggedMail.child);
    if (acct && acct !== "all") targets = targets.filter(m => m.account === acct);
    draggedMail = null;
    endMailGhost();
    addCategories(targets, catName);
    return;
  }
  if (!key) return;
  ev.preventDefault();
  const acct = el.dataset.acct;
  let targets = actionTargets(draggedMail.id, draggedMail.child);
  if (acct && acct !== "all") targets = targets.filter(m => m.account === acct);
  draggedMail = null;
  endMailGhost();
  const accountIds = new Set(targets.map(m => m.account));
  accountIds.forEach(accountId => moveToFolder(targets.filter(m => m.account === accountId), key));
});


// Recipients, the Outbox and scheduled sends are in outbox.js.


// Meeting text is in meeting-guess.js.

// Flags and moves are in flags.js.


// Offline actions and mail links are in mail-actions.js.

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
    const msg = messageById(btn.dataset.fileMsg || btn.dataset.filesAll);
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
      toast(word + " · " + meeting.title, { error: false });
      render();
    }
    return;
  }
  const rsvpAct = /^rsvp-(accepted|tentative|declined)$/.exec(btn.dataset.act || "");
  if (rsvpAct) {
    const msg = messageById(btn.dataset.invite);
    if (msg) answerInviteMessage(msg, rsvpAct[1]).finally(() => { if (view === "mail") render(); });
    return;
  }
  const focusAct = /^focus-(always-)?(focused|other)$/.exec(btn.dataset.act || "");
  if (focusAct) { moveFocus(actionTargets(id, child), focusAct[2], !!focusAct[1]); return; }
  // As a double-click on the row does.
  if (btn.dataset.act === "open-window") popOutMessage(id);
  else if (btn.dataset.act === "copy-markdown") copyMessageMarkdown(messageById(id));
  else if (btn.dataset.act === "to-inbox") moveToInbox(actionTargets(id, child));
  else if (btn.dataset.act === "report-junk") reportJunk(actionTargets(id, child));
  else if (btn.dataset.act === "report-phish") reportPhish(actionTargets(id, child));
  else if (btn.dataset.act === "not-junk") notJunk(actionTargets(id, child));
  else if (btn.dataset.act === "move") showMoveDialog(actionTargets(id, child));
  else if (btn.dataset.act === "quick-step") runQuickStep(loadSteps().find(step => step.id === btn.dataset.step), actionTargets(id, child));
  else if (btn.dataset.act === "snooze") snoozeMessages(actionTargets(id, child));
  else if (btn.dataset.act === "flag-menu") { const x = Number(menu.dataset.x) || 0, y = Number(menu.dataset.y) || 0, list = actionTargets(id, child); setTimeout(() => showFlagMenu(x, y, list), 0); }
  else if (btn.dataset.act === "sweep") sweep(sweepSource(rowTargets(id, child)));
  else if (btn.dataset.act === "rule") createRuleFrom(id);
  else if (btn.dataset.act === "alert-sender") alertFromSender(id);
  else if (btn.dataset.act === "categorize") showCategoryMenu(Number(menu.dataset.x) || 200, Number(menu.dataset.y) || 200, actionTargets(id, child));
  else if (btn.dataset.act === "unread") {
    const msg = messageById(id);
    if (msg && picked.has(msg.thread)) setUnread(actionTargets(id, child), true, true);
    else markUnread(id);
  } else if (btn.dataset.act === "read") {
    const msg = messageById(id);
    if (msg && picked.has(msg.thread)) setUnread(withThreadSent(actionTargets(id, child)), false, true);
    else markRead(id, !child);
  } else markRead(id, !child);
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

setTimeout(() => { applySpelling(spellingPref()); }, 0);

function nextMeetingToday() {
  const now = new Date();
  const today = dayFromDate(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  return events
    .filter(ev => ev.day === today && ev.start != null && ev.start > minute && !ev.hidden && ev.response !== "declined" && (!ev.account || accountInProfile(ev.account)))
    .sort((a, b) => a.start - b.start)[0] || null;
}

function closePop() { closeFloatPicker(); popRoot.innerHTML = ""; }

// Every dialog in the pop layer behaves as one: it takes the focus when it
// opens, Tab stays inside it, and closing it puts the focus back where it
// was. The questions built by chooseDialog hold their own focus (holdFocus);
// this covers the rest (Move to, Go to folder, shortcuts, the event window).
let popFocusBack = null;

function popDialog() {
  return popRoot.querySelector('.dialog, [role="dialog"]');
}

new MutationObserver(() => {
  const dialog = popDialog();
  if (!dialog) {
    const back = popFocusBack;
    popFocusBack = null;
    const at = document.activeElement;
    if (back && back.isConnected && (!at || at === document.body) && typeof back.focus === "function") back.focus();
    return;
  }
  if (dialog._popHeld) return;
  dialog._popHeld = true;
  if (!popFocusBack && document.activeElement && document.activeElement !== document.body && !popRoot.contains(document.activeElement)) popFocusBack = document.activeElement;
  if (!dialog.hasAttribute("role")) dialog.setAttribute("role", "dialog");
  if (!dialog.hasAttribute("aria-modal")) dialog.setAttribute("aria-modal", "true");
  // After the opener has run: most put the focus on their own first field.
  setTimeout(() => {
    if (!dialog.isConnected || popRoot.contains(document.activeElement)) return;
    const first = focusables(dialog)[0];
    if (first) return first.focus({ preventScroll: true });
    dialog.tabIndex = -1;
    dialog.focus({ preventScroll: true });
  }, 0);
}).observe(popRoot, { childList: true, subtree: true });

document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Tab" || ev.defaultPrevented) return;
  const dialog = popDialog();
  if (!dialog) return;
  // A question on top of this dialog holds the focus itself.
  if ([...document.querySelectorAll(".dialog")].some(other => !popRoot.contains(other))) return;
  const at = document.activeElement;
  // A date picker or a suggestion list the dialog opened is part of it.
  if (at && at !== document.body && !dialog.contains(at) && !document.querySelector(".shell").contains(at) && !document.querySelector("header.top").contains(at)) return;
  // The message being written is a stop too, though it is not a field.
  const list = [...dialog.querySelectorAll('button, a[href], input, select, textarea, [contenteditable="true"], [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.disabled && !el.closest("[hidden]") && el.offsetParent !== null);
  if (!list.length) { ev.preventDefault(); return; }
  const index = list.indexOf(at);
  if (index < 0) {
    if (dialog.contains(at)) return;
    ev.preventDefault();
    list[ev.shiftKey ? list.length - 1 : 0].focus();
    return;
  }
  if (!ev.shiftKey && index === list.length - 1) { ev.preventDefault(); list[0].focus(); }
  else if (ev.shiftKey && index === 0) { ev.preventDefault(); list[list.length - 1].focus(); }
}, true);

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
  if (say.busy) toast(say.busy, { error: false });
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
    if (popRoot.children.length) toast(say.failed + ": " + text, { error: true, label: "Open", run: reopen });
    else reopen();
    return false;
  }
}

// The moves that can still be undone, newest last. A later notice does not
// drop the one before it (#286).
let undoStack = [];
let lastMove = null;
let undoing = false;
let undoSerial = 0;

function rememberUndo(move) {
  if (!move) return;
  move.serial = ++undoSerial;
  undoStack.push(move);
  if (undoStack.length > 20) undoStack.shift();
  lastMove = move;
}

// A mark for collapseUndo: every move recorded after it is newer. Not the
// stack's length, which stops growing once the stack is full.
function undoDepth() {
  return undoSerial;
}

// One undo for several moves just recorded, such as a report across accounts.
function collapseUndo(from, move) {
  undoStack = undoStack.filter(item => item.serial <= from);
  lastMove = undoStack.length ? undoStack[undoStack.length - 1] : null;
  if (move) rememberUndo(move);
}

// A move in an account that has since been removed has nothing to put back.
function dropUndoWithoutAccount() {
  undoStack = undoStack.filter(move => move.items.some(item => accounts[item.message.account]));
  lastMove = undoStack.length ? undoStack[undoStack.length - 1] : null;
}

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
      return toast(String(err && err.message || err || "The rule could not be made, so nothing was swept."), { error: true });
    }
  }
  if (!doomed.length) return;
  moveConversation({ messages: doomed }, "trash");
  toastMove("Swept " + count(doomed.length) + " from " + (msg.from || msg.email) + (pick === "future" ? ", and later ones will be too" : ""));
}

function toastMove(text) {
  const move = lastMove;
  toast(text, move ? { error: false, label: "Undo", run: () => undoMove(move) } : { error: false });
}

async function undoLastMove() {
  dropUndoWithoutAccount();
  const move = undoStack[undoStack.length - 1];
  if (move) return undoMove(move);
}

async function undoMove(move) {
  if (!move || Date.now() - move.at > 5 * 60 * 1000) return;
  const at = undoStack.indexOf(move);
  if (at < 0) return;
  undoStack.splice(at, 1);
  lastMove = undoStack.length ? undoStack[undoStack.length - 1] : null;
  // A server move must finish first: it gives the message a new id.
  try { await move.pending; } catch (e) {}
  const byBox = new Map();
  const backs = [];
  const states = [];
  move.items.forEach((item) => {
    const from = item.box;
    // Opening another folder reads its messages afresh, so the one that
    // moved may be a new object by now. Its id still finds it.
    const message = messages.includes(item.message) ? item.message : messageById(item.id || item.message.id, item.message.account);
    if (message && item.state) states.push(Object.assign({ m: message }, item.state));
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
        if (move.serverKind === "junk" && from === "inbox") return backs.push(moveConversation({ messages: group }, from, "notjunk"));
        if (move.serverKind === "junk") pushMailAction(group, "unblock");
        if (move.serverKind === "notjunk") return backs.push(moveConversation({ messages: group }, from, "junk"));
        // Gmail archives by taking the Inbox label off, so undoing it puts
        // that back. A move "back" to a view such as Starred or Important,
        // which isn't a label mail can be moved to, was refused ("Mail can't
        // be moved there", 2026-11-22). Labels of your own still move back.
        if (move.serverKind === "archive" && isGoogleAccount(group[0].account) && !String(from).startsWith("Label_")) return backs.push(moveConversation({ messages: group }, from, "inbox"));
        backs.push(moveConversation({ messages: group }, from));
      });
    });
  } finally {
    undoing = false;
  }
  // A Quick Step did more than move: its marks go back once the mail has,
  // under the ids the move back gave it.
  if (states.length) {
    // A move back that failed has already said why; don't cover that
    // with "Undone" or put its marks back on mail that didn't move.
    if ((await Promise.all(backs)).includes(false)) return;
    if (await applyMailState(states.map(c => Object.assign(c, { m: messageNow(c.m) }))) === false) return;
  }
  toast("Undone", { error: false });
}

function toastPending(message) {
  parkToast(document.getElementById("toast"));
  const el = document.createElement("div");
  el.id = "toast";
  el.className = "toast";
  toastHost().appendChild(el);
  const label = document.createElement("span");
  label.textContent = "Sending";
  const undo = document.createElement("button");
  undo.type = "button";
  undo.id = "toast-undo";
  undo.textContent = "Undo";
  undo.onclick = () => undoPending(message.id);
  el.append(label, undo);
  const left = Math.max(0, (message.sendAt || Date.now()) - Date.now());
  holdToast(el, left + 400);
}

function setView(next) {
  view = next;
  if (view !== "calendar") closeEventResults();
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

async function applyMailEvent() {
  // Only the main window takes a queued send; a pop-out taking it first
  // would lose it when closed.
  if (sideWindow) return;
  const raw = await storeTake("mail-event");
  if (!raw) return;
  let ev;
  try { ev = JSON.parse(raw); } catch (e) { return; }
  if (ev.type === "discard" && ev.draftId) {
    const draft = messageById(ev.draftId);
    if (draft) {
      draft.previousBox = "drafts";
      draft.box = "trash";
    }
  }
  if (ev.type === "queued" || ev.type === "sent") {
    const message = queueOutgoing(ev, ev.type === "sent" ? 0 : Number(ev.delay));
    if (message && message.pendingSend) toastPending(message);
    else if (message) {
      toast(ev.meeting ? "Invite sent · " + ev.meeting.title : "Sent from " + accounts[ev.from].name, { error: false });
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
    withListMemo(() => {
      renderList();
      renderReading();
    });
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
// One choice for every view, and it survives a restart. An older copy kept
// a choice per view; Mail's is the one kept.
var foldersWanted = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("mailroom-folders-open") || "null");
    if (saved && typeof saved.open === "boolean") return saved.open;
    if (saved && typeof saved.mail === "boolean") return saved.mail;
  } catch (e) {}
  return true;
})();
var foldersManual = null;
var foldersNarrow = null;
// Settings is the exception to the one choice: its pane is the list of its
// pages, and the only way between them, so it stays open there (#393). The
// burger still closes it while you are in Settings, without touching the
// choice the other views share.
var foldersInSettings = false;
// Under about 1100px (at the default pane width) Mail folds the folders
// away, so the reading pane keeps a usable line, as the 1.8 review asked.
const READING_COMFORT = 600;
const CALENDAR_COMFORT = 640;
function foldersWantedNow() {
  return foldersWanted !== false;
}
function setFoldersOpen(open) {
  if (foldersNarrow || view === "settings") foldersManual = open;
  else {
    foldersWanted = !!open;
    try { localStorage.setItem("mailroom-folders-open", JSON.stringify({ open: foldersWanted })); } catch (e) {}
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
  const inSettings = view === "settings";
  if (narrow !== foldersNarrow || inSettings !== foldersInSettings) { foldersNarrow = narrow; foldersInSettings = inSettings; foldersManual = null; }
  const open = foldersManual !== null ? foldersManual : (narrow ? false : (inSettings || foldersWantedNow()));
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

// The event form is in event-form.js.

// Escape closes an open event, wherever the focus is: one opened from
// the calendar leaves it there. A list open inside the event closes first.
// Seen on its way down, so a list or question that closes itself with this
// same key still counts as open.
document.addEventListener("keydown", (ev) => {
  const form = document.getElementById("event-form");
  if (ev.key !== "Escape" || ev.isComposing || !form) return;
  const menu = document.getElementById("row-menu");
  if (floatPicker || document.getElementById("choose-layer") || document.getElementById("discard-confirm") || document.getElementById("viewer") || (menu && !menu.hidden)) return;
  ev.preventDefault();
  ev.stopPropagation();
  const people = document.getElementById("event-suggest");
  if (people && !people.hidden) { people.hidden = true; return; }
  leaveEventForm();
}, true);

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
  if (e.key === "mailroom-ping") applyMailEvent();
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
const APP_VERSION = "3.10.31";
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

bindAssist();
loadAppVersion();
initOmarchy();
bindMailPaging();
Promise.resolve(bootLiveMail()).finally(() => {
  startMailPolling();
  if (pendingLaunch) releasePendingLaunch();
  else takeLaunchRequest();
});
