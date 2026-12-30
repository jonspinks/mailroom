// The reading pane: a message as it is shown (its sender, files, pictures,
// quoted history and colours), the attachment viewer, invitations and a
// message in its own window, moved from app.js (#212). It loads before
// app.js, which still fetches the mail and acts on it.

const reading = document.getElementById("reading");

// When a message shown in the reading pane is marked read (Settings > Mail),
// as Outlook's "Mark as read" choices: when opened, after a few seconds,
// when the selection moves on, or never. A pop-out window always marks read.
const MARK_READ_CHOICES = ["open", "delay", "leave", "never"];
const MARK_READ_DELAY = 5000;
let markReadWhen = (() => { try { const v = localStorage.getItem("mailroom-mark-read"); return MARK_READ_CHOICES.includes(v) ? v : "open"; } catch (e) { return "open"; } })();
let pendingRead = null; // { thread, ids, leave, timer } waiting on the delay or on the selection moving on

function selectedThread() {
  const msg = messageById(selected);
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
  ["report-junk", "Report junk"], ["report-phish", "Report phishing"], ["translate", "Translate"], ["print", "Print"]
];

// Quick Steps can sit on the bar too (2.5).
function toolbarChoices() {
  return TOOLBAR_CHOICES.filter(([id]) => id !== "translate" || aiConfigured()).concat(loadSteps().map(step => ["step-" + step.id, step.name]));
}

function toolbarChoice() {
  try {
    const saved = JSON.parse(localStorage.getItem(TOOLBAR_KEY) || "null");
    if (Array.isArray(saved)) return new Set(saved.filter(id => TOOLBAR_CHOICES.some(([key]) => key === id) || String(id).startsWith("step-")));
  } catch (e) {}
  return new Set(TOOLBAR_DEFAULT);
}

function showToolbarChoice() {
  const now = toolbarChoice();
  popRoot.innerHTML = `<div class="backdrop" id="backdrop"></div>
    <form class="dialog toolbar-choice" id="toolbar-choice" role="dialog" aria-modal="true" aria-label="Customise toolbar">
      <h2>Customise toolbar</h2>
      <p class="field-hint">Ticked commands show on the reading pane's toolbar. The rest are under More. Reply is always there.</p>
      <div class="toolbar-choices">${toolbarChoices().map(([id, label]) => `<label class="check-row"><input type="checkbox" name="tool" value="${id}"${now.has(id) ? " checked" : ""}> ${esc(label)}</label>`).join("")}</div>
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
    toast("Toolbar saved", { error: false });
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
  const msg = messageById(selected);
  return msg && msg.subject ? msg.subject.slice(0, 60) : "picture";
}

async function runMediaAction(act) {
  const t = mediaTarget || {};
  mediaTarget = null;
  if (act === "open-link") {
    const pending = tauriInvoke("open_link", { url: t.href });
    if (pending && pending.catch) pending.catch(err => toast(String(err && err.message || err || "That link could not be opened."), { error: true }));
    return;
  }
  if (act === "copy-link") {
    try { await navigator.clipboard.writeText(t.href); toast("Link copied.", { error: false }); } catch (e) { toast("The link could not be copied.", { error: true }); }
    return;
  }
  if (!inDesktop()) { toast("Pictures are saved from the desktop app.", { error: false }); return; }
  const data = await pictureData(t.img, t.src);
  if (!data) { toast("That picture could not be read. Show blocked content first if it is from the web.", { error: true }); return; }
  if (act === "copy-picture") {
    try { await tauriInvoke("copy_picture", bytesFromBase64(data.base64)); toast("Picture copied.", { error: false }); }
    catch (err) { toast(String(err && err.message || err || "The picture could not be copied."), { error: true }); }
    return;
  }
  let directory = "";
  try { directory = await tauriInvoke("pick_download_folder"); }
  catch (err) { toast(String(err && err.message || err || "The folder picker could not be opened."), { error: true }); return; }
  if (!directory) return;
  try {
    const path = await tauriInvoke("save_picture", bytesFromBase64(data.base64), {
      headers: { directory: encodeURIComponent(directory), name: encodeURIComponent(pictureName(t)) }
    });
    toast("Saved " + String(path).split("/").pop() + ".", { error: false });
  } catch (err) {
    toast(String(err && err.message || err || "That picture could not be saved."), { error: true });
  }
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
    ${translationHtml(m)}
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
  if (call) Promise.resolve(call).catch(err => toast(String(err && err.message || err), { error: true }));
  else window.print();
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
      toast(ok ? "Copied" : "Could not copy", { error: !ok });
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
    translationStamp(m),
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
    [...toolbarChoice()].join(","),
    aiConfigured() ? "ai" : "",
    JSON.stringify(loadSteps())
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
    delete reading.dataset.conv;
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
    delete reading.dataset.conv;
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
  const stepIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M11.200 2.800L4.800 11.200h4.400l-.6 6 6.600-8.800h-4.400z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  const translateIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2.800 5h8.400M7 3.200V5M9.400 5c-.6 3-2.800 5.400-6 6.800M4.800 7.400c1 1.800 2.600 3.200 4.600 4M9.800 16.800l3.500-8.400 3.500 8.400M11 14h4.600" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const clipIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M13.6 6.2 7.9 11.9a1.6 1.6 0 0 0 2.3 2.3l5.9-5.9a3 3 0 0 0-4.3-4.3l-6 6a4.4 4.4 0 0 0 6.2 6.2l5.2-5.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const copyMdIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="7.2" y="6.2" width="8" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.2 12.4V4.8c0-.7.5-1.2 1.2-1.2H12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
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
        ${aiConfigured() ? icon("translate", "Translate", translateIcon) : ""}
        ${icon("copy-markdown", "Copy as Markdown", copyMdIcon)}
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
          ...stepsFor([conv.latest]).map(step => ({ id: "step-" + step.id, label: esc(step.name + (stepKeys(step) ? ` (${stepKeys(step)})` : "")), text: esc(step.name), icon: stepIcon, when: filing })),
          { id: "translate", label: "Translate", icon: translateIcon, when: aiConfigured() },
          { id: "copy-markdown", label: "Copy as Markdown", icon: copyMdIcon, when: true, bar: false },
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
  const sameConv = reading.dataset.conv === String(conv.id);
  const priorPane = reading.querySelector(".read-body");
  const keptScroll = sameConv && priorPane ? priorPane.scrollTop : 0;
  const active = document.activeElement;
  const keptFocus = sameConv && active && active.id && reading.contains(active) ? active.id : "";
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
  const jumpingToReply = !!focusReply;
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
  if (sameConv && !jumpingToReply) {
    const pane = reading.querySelector(".read-body");
    if (pane && keptScroll) pane.scrollTop = keptScroll;
    if (keptFocus) {
      const again = document.getElementById(keptFocus);
      if (again && reading.contains(again)) again.focus();
    }
  }
  if (!sameConv) {
    const status = document.getElementById("reading-status");
    if (status) status.textContent = subjectLine || "Message";
  }
  reading.dataset.conv = String(conv.id);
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
  const copyMd = document.getElementById("copy-markdown");
  if (copyMd) copyMd.onclick = () => copyMessageMarkdown(replyTarget);
  loadSteps().forEach(step => {
    const btn = document.getElementById("step-" + step.id);
    if (btn) btn.onclick = () => runQuickStep(step, conv.messages.filter(m => messageBox(m) === messageBox(conv.latest)));
  });
  const translate = document.getElementById("translate");
  if (translate) translate.onclick = () => translateMessage(replyTarget);
  bindTranslations();
  reading.querySelectorAll("[data-party]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messageById(btn.dataset.party);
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
      const msg = messageById(id);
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
      const msg = messageById(selected);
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
      const msg = messageById(btn.dataset.trustSender);
      const domain = msg && organisationalDomain(msg.email);
      if (!domain || !addSafeSender(domain)) return;
      toast("Added " + domain + " to Safe senders", { error: false });
      renderReading();
    };
  });
  reading.querySelectorAll("[data-open-mail-file]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messageById(btn.dataset.fileMsg);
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
      const msg = messageById(btn.dataset.downloadPick);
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
      const msg = messageById(btn.dataset.unsubscribe);
      if (msg) unsubscribeFrom(msg);
    };
  });
  reading.querySelectorAll("[data-download-all]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messageById(btn.dataset.downloadAll);
      if (msg) startDownloadAll(msg);
    };
  });
  reading.querySelectorAll("[data-reply]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messageById(btn.dataset.reply);
      if (msg) startReply(msg, false);
    };
  });
  reading.querySelectorAll("[data-reply-all]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messageById(btn.dataset.replyAll);
      if (msg) startReply(msg, true);
    };
  });
  reading.querySelectorAll("[data-forward]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messageById(btn.dataset.forward);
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
    const msg = messageById(selected) || conv.latest;
    flag.setAttribute("aria-pressed", msg && msg.flagged ? "true" : "false");
    flag.onclick = () => { if (msg) toggleFlag(msg.id); };
  }
  const flagOptions = document.getElementById("flag-options");
  if (flagOptions) flagOptions.onclick = (ev) => {
    const msg = messageById(selected) || conv.latest;
    const r = flagOptions.getBoundingClientRect();
    ev.stopPropagation();
    closeMoreActions();
    if (msg) setTimeout(() => showFlagMenu(r.left, r.bottom + 4, [msg]), 0);
  };
  reading.querySelectorAll("[data-flag-menu]").forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const msg = messageById(btn.dataset.flagMenu);
      const r = btn.getBoundingClientRect();
      if (msg) setTimeout(() => showFlagMenu(r.left, r.bottom + 4, [msg]), 0);
    };
  });
  reading.querySelectorAll("[data-flag-complete]").forEach(btn => {
    btn.onclick = () => { const msg = messageById(btn.dataset.flagComplete); if (msg) setFlag([msg], { status: "complete" }); };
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
      const msg = messageById(btn.dataset.propose);
      if (msg && msg.liveInvite) proposeTimeForInvite(msg);
    };
  });
  reading.querySelectorAll("[data-accept-proposal]").forEach(btn => {
    btn.onclick = () => {
      const msg = messageById(btn.dataset.acceptProposal);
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
      const msg = group ? messageById(group.dataset.rsvpMsg) : null;
      if (msg && msg.liveInvite) {
        btn.closest(".rsvp").querySelectorAll("button").forEach(b => { b.disabled = true; });
        answerInviteMessage(msg, btn.dataset.rsvp).finally(() => { if (view === "mail") renderReading(); });
        return;
      }
      const ev = events.find(e => e.id === "pipeline" && sampleEventIds.has(e.id));
      if (!ev) return;
      applyEventResponse(ev, btn.dataset.rsvp);
      toast(label(btn.dataset.rsvp) + " · Pipeline review", { error: false });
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
  toast(serverMessage(msg) ? "That attachment could not be downloaded from here." : "This sample file is not on this computer.", { error: true });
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
      toast("Select an attachment.", { error: false });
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
    toast(String(err && err.message || err || "The folder picker could not be opened."), { error: true });
    return;
  }
  if (!directory) return;
  try {
    const named = files.map(file => ({ id: file.id, name: file.name }));
    const count = fromFile
      ? await tauriInvoke("save_mail_files", { directory, files: named })
      : await tauriInvoke("save_attachments", { email, messageId: msg.id, message_id: msg.id, directory, files: named });
    const n = Number(count) || files.length;
    toast(n === 1 ? "Downloaded 1 attachment." : "Downloaded " + n + " attachments.", { error: false });
  } catch (err) {
    toast(String(err && err.message || err || "That attachment could not be downloaded."), { error: true });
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
    .catch(err => toast(String(err && err.message || err || "That email could not be opened."), { error: true }));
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
    toast("That attachment could not be opened from here.", { error: true });
    return;
  }
  if (!serverMessage(msg) || !file.id) {
    toast(serverMessage(msg) ? "That attachment could not be opened from here." : "This sample file is not on this computer.", { error: true });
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
    pending.catch(err => toast(String(err && err.message || err || "That file could not be opened."), { error: true }));
  }
}

function applyMessageFiles(messageId, files) {
  const current = messageById(messageId);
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
    return isNaN(day) ? "" : day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + ", all day";
  }
  const start = new Date(invite.start);
  const end = new Date(invite.end);
  if (isNaN(start)) return "";
  const time = d => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return start.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + ", " + time(start) + (isNaN(end) ? "" : "–" + time(end));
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
      toast("Finish unsubscribing on the sender's page.", { error: false });
    } else {
      toast("Unsubscribed from " + m.from + ".", { error: false });
      unsubscribeFor.set(m.id, null);
      if (view === "mail") renderReading();
    }
  } catch (err) {
    toast(String(err && err.message || err || "That did not work. Try again later."), { error: true });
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
    toast(String(err && err.message || err || "That invite could not be opened."), { error: true });
    return;
  }
  if (!invite || !invite.eventId) return;
  m.liveInvite = invite;
  m.invite = true;
  m.meeting = { title: invite.subject || m.subject, when: inviteWhen(invite), where: invite.location || "" };
  touchMessages();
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
  if (!invite) { toast("That invite can't be answered from here. Open it to see why.", { error: true }); return false; }
  if (invite.cancelled) { toast("This meeting was cancelled.", { error: false }); return false; }
  if (invite.organizer) { toast("You organise this meeting.", { error: false }); return false; }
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
    toast(text, { error: true });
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
  toast((more && more.proposedStart ? label(response) + ", new time proposed · " : label(response) + " · ") + (title || "Meeting"), { error: false });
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
  if (!from || !to) return toast("That meeting's time can't be read.", { error: true });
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
  if (!acct || isGoogleAccount(seed.accountId)) return toast("Google Calendar can't propose a new time. Reply to the organiser instead.", { error: true });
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
    return toast(String(err && err.message || err || "The meeting could not be moved."), { error: true });
  }
  messages.forEach(m => {
    if (!m.liveInvite || m.liveInvite.eventId !== inv.eventId) return;
    m.liveInvite.start = inv.proposedStart;
    m.liveInvite.end = inv.proposedEnd;
    if (m.meeting) m.meeting.when = inviteWhen(m.liveInvite);
  });
  inv.proposalTaken = true;
  toast("Moved · " + fields.subject, { error: false });
  render();
  await syncCalendars(msg.account, true);
  if (view === "calendar") render();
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
  if (!message || !message.bodyHtml) {
    const text = (message && message.body) || "";
    if (looksLikeMarkdown(text)) return `<div class="md-copy">${markdownHtml(text, true)}</div>`;
    return `<p>${esc(text)}</p>`;
  }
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
// colour the letter declares is worked out here with the sum CSS invert(1)
// hue-rotate(180deg) does, and set on its element, so pictures stay as they
// are. It was a filter on the whole letter, but WebKitGTK's GPU compositing
// drops a filtered layer that large: on a tall mail on a high-DPI screen
// everything but the pictures vanished a moment after opening (2026-10-26,
// PetSmart). A node that declares nothing is left alone. Text inherits one
// colour set on the letter, so this never asks for a computed style.
const TURN_OVER = [[-0.574, 1.43, 0.144], [0.426, 0.43, 0.144], [0.426, 1.43, -0.856]];
const TURN_EDGES = ["top", "right", "bottom", "left"];
const TURN_SKIP = new Set(["IMG", "VIDEO", "PICTURE", "SOURCE", "BR", "WBR", "STYLE", "TEMPLATE"]);

function turnedOver(sample) {
  const c = [1 - sample.r / 255, 1 - sample.g / 255, 1 - sample.b / 255];
  const out = TURN_OVER.map(row => Math.round(Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2])) * 255));
  return sample.a < 1 ? `rgba(${out.join(", ")}, ${sample.a})` : `rgb(${out.join(", ")})`;
}

function styleDecl(style, name) {
  const found = String(style || "").match(new RegExp("(?:^|;)\\s*" + name + "\\s*:\\s*([^;]+)", "i"));
  return found ? found[1].replace(/!important/i, "").trim() : "";
}

// A colour written in an attribute (bgcolor, <font color>) is read the way
// HTML reads it, not the way CSS does: "FFFFFF" has no #, and junk counts as
// zeros. Older newsletters write them so, and read as CSS they were no
// colour at all: the table stayed white under text turned light. This is
// HTML's "rules for parsing a legacy colour value"; "" when it has none.
function legacyColour(value) {
  let raw = String(value || "").trim();
  if (!raw || /^transparent$/i.test(raw)) return "";
  if (/^[a-z]+$/i.test(raw) && realColour(raw)) return raw;
  if (/^#[0-9a-f]{3}$/i.test(raw)) return "#" + raw.slice(1).replace(/./g, "$&$&");
  raw = raw.replace(/[\u{10000}-\u{10FFFF}]/gu, "00").slice(0, 128).replace(/^#/, "").replace(/[^0-9a-f]/gi, "0");
  while (!raw.length || raw.length % 3) raw += "0";
  let size = raw.length / 3;
  let parts = [raw.slice(0, size), raw.slice(size, size * 2), raw.slice(size * 2)];
  if (size > 8) { parts = parts.map(part => part.slice(size - 8)); size = 8; }
  while (size > 2 && parts.every(part => part[0] === "0")) { parts = parts.map(part => part.slice(1)); size -= 1; }
  return "#" + parts.map(part => part.slice(0, 2).padStart(2, "0")).join("");
}

// A colour that could be read and paints something. A sample that comes
// back clear is a value nothing understood, or one with nothing to turn.
function realColour(raw) {
  const sample = colourSample(raw);
  return !!sample && sample.a > 0;
}

// The first real colour in a declared value. A shorthand may carry more
// than a colour ("1px solid #ccc", "#fff url(...)"), and a word that is not
// a colour is left out.
function firstColour(value) {
  const raw = String(value || "").trim();
  if (!raw || /^(transparent|none|inherit|initial|unset|currentcolor)$/i.test(raw)) return "";
  if (realColour(raw)) return raw;
  const token = raw.match(/#(?:[0-9a-f]{3,8})\b|rgba?\([^)]+\)|hsla?\([^)]+\)/i);
  if (token && realColour(token[0])) return token[0];
  const words = raw.match(/\b[a-z]{3,20}\b/ig) || [];
  for (const name of words) {
    if (/^(solid|dashed|dotted|double|inset|outset|none|hidden|url|repeat|scroll|fixed|local|center|top|bottom|left|right|auto|cover|contain)$/i.test(name)) continue;
    if (realColour(name)) return name;
  }
  return "";
}

function turnMailOver(root) {
  turnMailBack(root);
  const plan = [];
  const paint = (node, prop, raw) => {
    const sample = colourSample(raw);
    // Never a clear ink: text painted rgba(…, 0) can't be seen at all.
    if (!sample || sample.a === 0) return;
    plan.push([node, prop, turnedOver(sample)]);
  };
  const visit = node => {
    if (!node || !node.tagName || TURN_SKIP.has(node.tagName) || inMountedSignature(node)) return;
    const text = node.getAttribute("style") || "";
    const specified = prop => (node.style && node.style.getPropertyValue(prop).trim()) || styleDecl(text, prop);
    const ink = specified("color");
    const inkColour = ink ? firstColour(ink) : (node.tagName === "FONT" ? legacyColour(node.getAttribute("color")) : "");
    if (inkColour) paint(node, "color", inkColour);
    const fill = specified("background-color") || styleDecl(text, "background");
    const fillColour = fill ? firstColour(fill) : legacyColour(node.getAttribute("bgcolor"));
    if (fillColour) paint(node, "background-color", fillColour);
    TURN_EDGES.forEach(side => {
      const edge = firstColour(specified("border-" + side + "-color") || styleDecl(text, "border-" + side) || styleDecl(text, "border-color") || styleDecl(text, "border"));
      if (edge) paint(node, "border-" + side + "-color", edge);
    });
  };
  visit(root);
  root.querySelectorAll("[style], [bgcolor], font[color]").forEach(node => { if (node !== root) visit(node); });
  // #242424 is the letter's own text colour. One write, and the rest inherits.
  if (!firstColour((root.style && root.style.getPropertyValue("color")) || styleDecl(root.getAttribute("style") || "", "color"))) {
    plan.push([root, "color", turnedOver({ r: 36, g: 36, b: 36, a: 1 })]);
  }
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
    const fill = legacyColour(el.getAttribute("bgcolor")) || ((style.match(/background(?:-color)?\s*:\s*([^;]+)/i) || [])[1] || "");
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
    const own = (node.style && node.style.color) || (node.tagName === "FONT" && legacyColour(node.getAttribute("color"))) || "";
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
    // A legal notice is not the message. Raising it would let a long one
    // decide the size of the words being read.
    if (node.closest && node.closest(".mail-legal")) return;
    // Only where the size changes; the rest inherits the scaled size.
    // A size the author set is scaled even when it equals the letter's own
    // size: 12pt is 16px, which is also the reading size (2026-12-28).
    const declared = /font-size\s*:/i.test(node.getAttribute("style") || "");
    const j = index.get(node.parentElement);
    const inherited = j != null && sizes[j] ? sizes[j].size : rootSize;
    if (!declared && Math.abs(item.size - inherited) < 0.01) return;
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

// ---- A message in a window of its own (double-click in the list) ----
// The reading window does not load the mailbox, so it is handed the
// conversation as it shows here, bodies included. A body not loaded yet
// comes from the local cache in that window, as it would here.
function readPopMessages(msg) {
  const conv = conversationFor(msg.id);
  const shown = conv ? threadShown(conv).filter(m => !m.draft && !m.pendingSend) : [];
  return shown.some(m => m.id === msg.id) ? shown : [msg];
}

async function storeReadPop(msgId, list) {
  return storePut("read-pop", { msgId, messages: list.map(m => JSON.parse(JSON.stringify(m))) });
}

async function popOutMessage(id) {
  const msg = messageById(id);
  if (!msg) return;
  // A draft or a message still in the Outbox opens in the reading pane:
  // only the main window can edit or undo it.
  if (msg.draft || msg.pendingSend) {
    selectListedMessage(id);
    return;
  }
  if (selected !== id || msg.unread) selectListedMessage(id);
  // A long conversation may not fit in local storage; then just this one.
  if (!(await storeReadPop(id, readPopMessages(msg))) && !(await storeReadPop(id, [msg]))) {
    toast("Could not open that message in a window", { error: true });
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
      toast("Could not open that message in a window", { error: true });
      return false;
    }
    return true;
  }
  const base = location.href.split("?")[0];
  if (window.open(base + "?" + query, "mailroom-read", "popup=yes,width=820,height=760")) return true;
  toast("Could not open that message in a window", { error: true });
  return false;
}

async function openReadWindow() {
  const msgId = params.get("msg") || "";
  const saved = await storeTake("read-pop").then(text => { try { return JSON.parse(text || "null"); } catch (e) { return null; } });
  if (saved && saved.msgId === msgId) adoptPopOriginals(saved.messages);
  const msg = msgId ? messageById(msgId) : null;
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
