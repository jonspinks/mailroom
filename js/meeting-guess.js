// A meeting guessed from the words of a thread, moved from app.js (#310).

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
  // The first weekday written, not the first day of the week that happens
  // to occur in the text. "Friday, or failing that Monday" is Friday.
  const found = lower.match(/\b(next\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  if (!found) return null;
  const extra = found[1] ? 7 : 0;
  const week = startOfWeek(todayDate());
  const date = new Date(week.getFullYear(), week.getMonth(), week.getDate() + DAY_NAMES.indexOf(found[2]) + extra);
  // A bare weekday that has already gone is the next one, not a day in the past.
  if (!extra) {
    const today = todayDate();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (date < start) date.setDate(date.getDate() + 7);
  }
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
  const loose = String(text || "").match(/\b(?:at|from)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (loose) {
    let hour = Number(loose[1]);
    const minute = Number(loose[2] || 0);
    const pm = loose[3].toLowerCase() === "pm";
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
    if (hour > 23 || minute > 59) return null;
    const start = hour * 60 + minute;
    return { start, end: start + meetingLength() };
  }
  if (/\bmorning\b/i.test(text)) return { start: 9 * 60, end: 9 * 60 + meetingLength() };
  if (/\bafternoon\b/i.test(text)) return { start: 14 * 60, end: 14 * 60 + meetingLength() };
  return null;
}

function whereFromText() {
  // Places used to be guessed from the sample mailbox ("side gate", "studio",
  // "teams"). A real message does not get a location that way.
  return "";
}

function plainAsk(text) {
  const raw = String(text || "");
  const cut = raw.search(/\n(?:--+ ?original message ?--+|from:|on .+wrote:)/i);
  const head = cut < 0 ? raw : raw.slice(0, cut);
  return head.replace(/^>.*$/gm, "");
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
      where: titled.meeting.where || whereFromText(),
      day,
      start: timed.start,
      end: timed.end,
      source: "thread"
    };
  }
  const newest = thread[0];
  const text = plainAsk((newest && newest.subject || "") + "\n" + (newest && newest.body || ""));
  let day = null;
  let start = null;
  let end = null;
  const foundDay = dayFromText(text);
  if (foundDay != null && foundDay >= 0) day = foundDay;
  const timed = timeFromText(text);
  if (timed) { start = timed.start; end = timed.end; }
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
    where: "",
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

