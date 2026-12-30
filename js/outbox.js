// Recipients, reply, the Outbox and scheduled sends, moved from app.js (#310).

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
  const draft = messageById(replyDraft.draftId);
  if (!draft) return;
  const before = [draft.subject, draft.preview, draft.account, draft.to, draft.cc, draft.serverDraftId || "", draft.thread].join("\n");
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
  const after = [draft.subject, draft.preview, draft.account, draft.to, draft.cc, draft.serverDraftId || "", draft.thread].join("\n");
  if (before !== after) invalidateConversations();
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
  const msg = messageById(id);
  const thread = msg && msg.thread;
  const wasOpen = selected === id;
  const i = messages.findIndex(m => m.id === id);
  if (i >= 0) messages.splice(i, 1);
  if (!wasOpen) return;
  const still = thread && messages.some(m => m.thread === thread && messageBox(m) === box);
  selectListedThread(still ? thread : nextAfterThreads(thread ? [thread] : []));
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
  const fromName = personName(accounts[accountId]);
  const sentFrom = sendFromAddress(fields.from);
  // A reply belongs to the conversation it answers, from the moment it is sent.
  const answering = fields.replyTo ? messageById(fields.replyTo) : null;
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
    replyServerId: (() => { const o = fields.replyTo && messageById(fields.replyTo); return o && serverMessage(o) && o.account === accountId ? o.id : ""; })(),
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
  if (message.heldUntil) return "Scheduled for " + scheduledWhen(new Date(message.heldUntil).toISOString()) + ". Mailroom sends it then, as long as it is running. If it was quit, it sends when you next open it.";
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
  const message = messageWhere(id, null, m => m.pendingSend);
  if (!message || message.sending) return;
  // It may already have gone: sending again is a choice, not a reflex (#78).
  if (maybeSent(message.sendError)) {
    const sure = await chooseDialog("Send it again?", "It may already have been sent. If it is in Sent, sending again gives the recipients two copies.", [{ value: "yes", label: "Send again", primary: true }]);
    if (sure !== "yes" || !message.pendingSend || message.sending) return;
  }
  if (message.sendError === SEND_AGAIN && accountNeedsSignIn(message.account)) {
    toast(SEND_AGAIN, { error: true });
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

let outboxSaveWarned = false;
let outboxChain = Promise.resolve(true);
// True while the saved Outbox has not been read (see restoreOutbox). Nothing
// is written over it until it has: what is waiting in it would be lost.
let outboxUnread = false;
function rememberOutbox() {
  if (!ownsOutbox()) return Promise.resolve(true);
  if (outboxUnread) return restoreOutbox().then(read => (read ? rememberOutbox() : false));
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
  const job = outboxChain.catch(() => false).then(() => storePut("outbox", rows)).then(ok => {
    if (!ok) {
      // A photo in the body used to fill localStorage. Saying nothing dropped
      // the message on the next start, and also the "already sending" mark
      // that stops a second send (#285).
      if (!outboxSaveWarned) {
        outboxSaveWarned = true;
        toast("The Outbox could not be saved on this computer. It stays here, and it will not be sent until it can be saved.", { error: true });
      }
      return false;
    }
    outboxSaveWarned = false;
    return true;
  });
  outboxChain = job;
  return job;
}

// Resolves to whether the saved Outbox was read. A read that fails is not an
// empty Outbox: it used to be taken for one, the next send saved only
// itself, and mail that had been waiting was gone. Now nothing is saved
// until the read works; it is tried again every half minute and before each
// save, and what was queued meanwhile is kept alongside what was waiting.
let outboxReadTimer = 0;
let outboxReading = null;
function restoreOutbox() {
  if (!ownsOutbox()) return Promise.resolve(false);
  if (!outboxReading) outboxReading = readSavedOutbox().finally(() => { outboxReading = null; });
  return outboxReading;
}

async function readSavedOutbox() {
  let text = "";
  try {
    text = await storeRead("outbox", true);
  } catch (err) {
    if (!outboxUnread) toast("The Outbox could not be read on this computer. Mail that was waiting to be sent is not shown yet, and nothing new is sent until it can be read. Mailroom keeps trying.", { error: true });
    outboxUnread = true;
    if (!outboxReadTimer) outboxReadTimer = setInterval(restoreOutbox, 30 * 1000);
    return false;
  }
  const late = outboxUnread;
  outboxUnread = false;
  clearInterval(outboxReadTimer);
  outboxReadTimer = 0;
  let rows = [];
  try { rows = JSON.parse(text || "[]"); } catch (e) { rows = []; }
  if (!Array.isArray(rows)) rows = [];
  const before = messages.length;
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
  if (late) {
    // What was queued while it could not be read joins what was waiting.
    const found = messages.length - before;
    toast(found ? (found === 1 ? "The Outbox was read. One message was waiting in it." : "The Outbox was read. " + found + " messages were waiting in it.") : "The Outbox was read.", { error: false });
    if (messages.some(m => m.pendingSend && String(m.id || "").startsWith("out-"))) rememberOutbox();
    if (view === "mail") render();
  }
  return true;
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
    toast("Scheduled for " + scheduledWhen(message.sendLater) + ". It waits in Outbox until then.", { error: false });
  } else toast(message.meeting ? "Invite sent · " + message.meeting.title : "Sent from " + name, { error: false });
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
  return Number.isNaN(at.getTime()) ? "later" : at.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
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
    toast(String(err && err.message || err || "The send was not cancelled."), { error: true });
    return loadScheduled(accountId);
  }
  cancellingScheduled.delete(key);
  const left = (scheduledSends.get(accountId) || []).filter(item => item.id !== id);
  if (left.length) scheduledSends.set(accountId, left); else scheduledSends.delete(accountId);
  loadedLiveFolders.delete(accountId + "\ndrafts");
  toast("Send cancelled. It is in Drafts, to edit or schedule again.", { error: false });
  // Only if the Outbox is still what's on screen: the answer can take a
  // while, and by then you may be reading something else.
  if (view === "mail" && box === "outbox") openFolder(accountId, "drafts", folderIdFor(accountId, "drafts"), "folder");
  else paintScheduledPanel();
}

// Forwards started before the original's attachment names had arrived. An
// empty list from one of those means "not known yet", not "send none", so
// the forward keeps every file rather than dropping them all.
const forwardFilesUnknown = new Set();

const OUTBOX_NOT_SAVED = "The Outbox could not be saved on this computer.";
const CLOSED_MID_SEND = "Mailroom closed while this was sending, so it may have been sent. Look in Sent before sending it again.";

function originalGone(text) {
  return /^The original has been moved or deleted/.test(String(text || ""));
}

function maybeSent(text) {
  return /may have been sent/.test(String(text || ""));
}

async function deliverPending(message) {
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
    toast(message.sendError, { error: true });
    return;
  }
  message.sending = true;
  message.sendStarted = Date.now();
  message.time = "Sending";
  // Saved before the call, so a quit mid-send is known on the next start.
  // If it could not be saved, do not send: the next start would not know,
  // and a retry could send it twice.
  if (!(await rememberOutbox())) {
    message.sending = false;
    message.sendStarted = 0;
    message.time = "Outbox";
    // Not left as "Sending in 0 seconds" with nothing to press: Send again
    // saves it again, and sends it once that works.
    message.sendError = OUTBOX_NOT_SAVED;
    message.preview = OUTBOX_NOT_SAVED.slice(0, 90);
    if (view === "mail") render();
    stopPendingTimerIfIdle();
    return;
  }
  const when = document.querySelector('.row[data-id="' + CSS.escape(message.id) + '"] .when');
  if (when) when.textContent = "Sending";
  const holdText = document.getElementById("send-hold-text");
  if (holdText && selected === message.id) {
    holdText.textContent = "Sending…";
    const undoBtn = document.getElementById("undo-send");
    if (undoBtn) undoBtn.hidden = true;
  }
  const original = message.replyTo ? messageById(message.replyTo) : null;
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
      toast(text, { error: false });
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
    toast(text, { error: true });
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
  const message = messageWhere(id, null, m => m.pendingSend);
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
  toast(message.heldUntil ? "Send cancelled. It is in Drafts." : "Send undone", { error: false });
  message.heldUntil = 0;
  render();
}

function ensureDraftMessage(replyTo) {
  const id = "draft-" + replyTo.id;
  let draft = messageById(id);
  if (draft) {
    draft.box = "drafts";
    draft.draft = true;
    return draft;
  }
  if (!draft) {
    const named = (accounts[replyTo.account] && (accounts[replyTo.account].yourName || accounts[replyTo.account].name)) || "You";
    draft = {
      id,
      thread: id,
      seq: Date.now(),
      box: "drafts",
      draft: true,
      replyTo: replyTo.id,
      account: replyTo.account,
      from: named,
      email: selfAddress(replyTo.account),
      initials: initialsFor(named),
      color: "#394146",
      subject: "Re: " + cleanSubject(replyTo.subject),
      preview: "Draft",
      time: "Draft",
      date: localDateKey(todayDate()),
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
