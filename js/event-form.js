// The event form, moved from app.js (#310).

const EVENT_FORM_ID = "event-form";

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
  // Someone else's meeting: only the answer can change here.
  const sharedReadOnly = !!(editing && calendarReadOnly(seed.calendar));
  const readOnly = sharedReadOnly || !!(editing && seed.live && seed.organizer && !seed.isOrganizer && !youOrganize(seed) && (seed.attendees || []).length);
  const ico = (path) => `<span class="event-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16">${path}</svg></span>`;
  popRoot.innerHTML = `
    <div class="backdrop dim" id="backdrop"></div>
    <form class="dialog event-editor" id="${EVENT_FORM_ID}" aria-label="${editing ? "Edit event" : "New event"}">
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
        <textarea class="event-notes" name="notes" placeholder="Add notes" aria-label="Notes"${editing && seed.notesLoaded === false ? " readonly" : ""}>${esc(seed.notes || "")}</textarea>
      </div>
      ${editing && seed.notesLoaded === false ? `<p class="field-hint event-readonly" id="event-notes-lost">The notes could not be loaded, so only their start shows. They are left as they are when you save.</p>` : ""}
    </form>`;
  document.getElementById("backdrop").onclick = leaveEventForm;
  popRoot.querySelector("#cancel").onclick = leaveEventForm;
  const storedMeeting = () => events.find(item => item.id === seed.id) || allday.find(item => item.id === seed.id);
  // Reply and Forward leave the event too, so changes are asked about first.
  const mailMode = async (mode) => {
    const ev = storedMeeting();
    if (!ev || !(await leaveEventForm())) return;
    const kind = ev.start == null ? "all" : "timed";
    // Forward sends the meeting itself, as from the event's menu (2.2.4);
    // this button still opened an email about it (2026-12-14).
    if (mode === "forward") return forwardEvent(ev, kind);
    openMeetingMail(ev, kind, mode);
  };
  const replyBtn = document.getElementById("event-reply");
  const replyAllBtn = document.getElementById("event-reply-all");
  const forwardBtn = document.getElementById("event-forward");
  if (replyBtn) replyBtn.onclick = () => mailMode("reply");
  if (replyAllBtn) replyAllBtn.onclick = () => mailMode("all");
  if (forwardBtn) forwardBtn.onclick = () => mailMode("forward");
  const form = document.getElementById(EVENT_FORM_ID);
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
  // The repeat as it opened: a save to the whole series sends a repeat only
  // when this was changed (see seriesChanges).
  seed.repeatOpened = JSON.stringify(recurrenceFromForm(form, dateInput.value));
  // Repeat applies to new events and to whole series on the server. A
  // series that could not be read has no repeat to show: "Does not repeat"
  // would be wrong.
  const paintRepeatRow = () => {
    repeatRow.hidden = !serverCalendar(calSelect.value) || seed.scope === "this" || readOnly || (inRecurringSeries(seed) && !seed.series);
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
  // Whether anything was changed since it opened, for leaveEventForm.
  const filled = () => JSON.stringify([[...form.elements].filter(el => el.name || el === inviteInput).map(el => (el.type === "checkbox" ? el.checked : el.value)), people.map(person => person.email), reply]);
  const opened = filled();
  form.changed = () => !readOnly && filled() !== opened;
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
    if (invite && sampleEventIds.has(base.id)) rsvp = reply || null;
    closePop();
    const shown = dateFromDay(dayNum);
    calFocus = calView === "month" ? new Date(shown.getFullYear(), shown.getMonth(), 1) : shown;
    setView("calendar");
    toast(editing ? "Event updated" : "Event added", { error: false });
  };
}

// The close button, a click outside, Escape, Reply and Forward all leave an
// open event this way (2.3.4): changes are not thrown away without asking.
// Resolves to whether it closed.
async function leaveEventForm() {
  const form = document.getElementById(EVENT_FORM_ID);
  if (!form || !form.changed()) { closePop(); return true; }
  const at = document.activeElement;
  const choice = await chooseDialog("Discard your changes?", "This event has changes that are not saved.", [{ value: "discard", label: "Discard changes", danger: true }]);
  if (!form.isConnected) return false;
  if (choice === "discard") { closePop(); return true; }
  if (at && at.isConnected) at.focus();
  return false;
}
