// The calendar: its views, the event editor, and calendar search on the
// server, moved from app.js (#212). It loads before app.js, which still has
// the date helpers mail shares (todayDate, dayFromDate, startOfWeek), the
// calendar list, the scheduling view, colours and sync.

// ---- Meeting date and time pickers, as Outlook has them (1.7.2) ----
// The date is a button that opens a month to pick from. The times are
// fields you can type in ("9", "930", "2pm", "14:30"), with a list of half
// hours under them. The end list says how long the meeting would be, and
// moving the start date or time carries the end along, so the meeting
// keeps its length. Before this the date was the bare WebKit date field
// and the times were plain text, with nothing to pick from.
const MEETING_LENGTHS = [15, 30, 45, 60, 90, 120];

function meetingLength() {
  try {
    const n = Number(localStorage.getItem("mailroom-meeting-length"));
    return MEETING_LENGTHS.includes(n) ? n : 45;
  } catch (e) { return 45; }
}

function lengthLabel(mins) {
  if (mins < 60) return mins + " mins";
  const h = mins / 60;
  if (Number.isInteger(h)) return h + (h === 1 ? " hr" : " hrs");
  if (mins % 30 === 0) return h + " hrs";
  const whole = Math.floor(h);
  return whole + (whole === 1 ? " hr " : " hrs ") + (mins % 60) + " mins";
}

// A time as typed. 24:00 is left to the callers that allow it.
function looseClock(text) {
  const raw = String(text || "").trim().toLowerCase().replace(/\s+/g, "");
  const m = raw.match(/^(\d{1,2})(?:[:.h]?(\d{2}))?(a|am|p|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = h % 12 + (m[3][0] === "p" ? 12 : 0);
  }
  if (h > 23) return null;
  return h * 60 + min;
}

function endClock(text) {
  return /^\s*24:00\s*$/.test(String(text || "")) ? 24 * 60 : looseClock(text);
}

function dateButtonText(iso) {
  const day = dayFromIso(iso);
  if (day == null) return "Choose a date";
  const d = dateFromDay(day);
  return dowLong[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + monthNames[d.getMonth()].slice(0, 3) + " " + d.getFullYear();
}

function isoOfDate(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

// One floating list or month at a time. It hangs off <body>: the dialogs
// are transformed, which would pin a fixed child to the dialog instead.
var floatPicker = null;

function closeFloatPicker() {
  if (!floatPicker) return;
  const { el, onClose } = floatPicker;
  floatPicker = null;
  el.remove();
  if (onClose) onClose();
}

function openFloatPicker(anchor, el, onClose) {
  closeFloatPicker();
  el.classList.add("float-picker");
  el.addEventListener("mousedown", ev => ev.preventDefault());
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  el.style.minWidth = Math.round(r.width) + "px";
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const below = window.innerHeight - r.bottom;
  el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
  el.style.top = (below >= h + 8 || below >= r.top ? r.bottom + 4 : Math.max(8, r.top - h - 4)) + "px";
  floatPicker = { el, anchor, onClose };
}

document.addEventListener("mousedown", (ev) => {
  if (floatPicker && !floatPicker.el.contains(ev.target) && !floatPicker.anchor.contains(ev.target)) closeFloatPicker();
}, true);
document.addEventListener("scroll", (ev) => {
  if (floatPicker && !floatPicker.el.contains(ev.target)) closeFloatPicker();
}, true);
window.addEventListener("resize", () => closeFloatPicker());

// The date field: a hidden ISO value, so forms read it as before, and a
// button that shows it. `attrs` names the hidden input (name= or id=).
function datePickHtml(attrs, iso, label) {
  return `<span class="date-pick"><input type="hidden" ${attrs} value="${esc(iso)}"><button type="button" class="event-line date-btn" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(label)}" title="${esc(label)}">${esc(dateButtonText(iso))}</button></span>`;
}

function setDateField(input, iso) {
  input.value = iso;
  const btn = input.parentElement && input.parentElement.querySelector(".date-btn");
  if (btn) btn.textContent = dateButtonText(iso);
}

function bindDatePick(input) {
  const btn = input.parentElement.querySelector(".date-btn");
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = "1";
  let shown = null;
  let cursor = null;
  let el = null;
  const isOpen = () => !!(floatPicker && floatPicker.anchor === btn);
  const pick = (iso) => {
    const was = input.value;
    setDateField(input, iso);
    closeFloatPicker();
    if (iso !== was) {
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  const paint = () => {
    const year = shown.getFullYear();
    const month = shown.getMonth();
    const last = new Date(year, month + 1, 0);
    const day = startOfWeek(new Date(year, month, 1));
    const cells = [];
    while (cells.length < 42) {
      const iso = isoOfDate(day);
      const cls = ["mini-day", day.getMonth() !== month ? "outside" : "", iso === input.value ? "picked" : "", iso === cursor ? "cursor" : ""].filter(Boolean).join(" ");
      const label = dowLong[day.getDay()] + " " + day.getDate() + " " + monthNames[day.getMonth()] + " " + day.getFullYear();
      cells.push(`<button type="button" tabindex="-1" class="${cls}" data-pick-date="${iso}" aria-label="${label}"${isToday(day) ? ' aria-current="date"' : ""}${iso === input.value ? ' aria-pressed="true"' : ""}><span class="n">${day.getDate()}</span></button>`);
      day.setDate(day.getDate() + 1);
      if (cells.length % 7 === 0 && day > last) break;
    }
    const heads = ["M", "T", "W", "T", "F", "S", "S"].map(ch => `<div class="mini-dow">${ch}</div>`).join("");
    el.innerHTML = `<div class="mini-head">
        <span class="label">${monthNames[month]} ${year}</span>
        <button type="button" tabindex="-1" data-month="-1" aria-label="Previous month"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button type="button" tabindex="-1" data-month="1" aria-label="Next month"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <div class="mini-grid">${heads}${cells.join("")}</div>
      <div class="date-popup-foot"><button type="button" tabindex="-1" class="linkish" data-pick-date="${isoOfDate(todayDate())}">Today</button></div>`;
  };
  const open = () => {
    const day = dayFromIso(input.value);
    const sel = day == null ? todayDate() : dateFromDay(day);
    shown = new Date(sel.getFullYear(), sel.getMonth(), 1);
    cursor = isoOfDate(sel);
    el = document.createElement("div");
    el.className = "date-popup mini-cal";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Choose a date");
    paint();
    el.addEventListener("click", (ev) => {
      const nav = ev.target.closest("[data-month]");
      if (nav) {
        shown = new Date(shown.getFullYear(), shown.getMonth() + Number(nav.dataset.month), 1);
        paint();
        return;
      }
      const cell = ev.target.closest("[data-pick-date]");
      if (cell) pick(cell.dataset.pickDate);
    });
    openFloatPicker(btn, el, () => btn.setAttribute("aria-expanded", "false"));
    btn.setAttribute("aria-expanded", "true");
  };
  const moveCursor = (days, months) => {
    const day = dayFromIso(cursor);
    const d = dateFromDay(day == null ? dayFromDate(todayDate()) : day);
    if (months) d.setMonth(d.getMonth() + months);
    else d.setDate(d.getDate() + days);
    cursor = isoOfDate(d);
    shown = new Date(d.getFullYear(), d.getMonth(), 1);
    paint();
  };
  btn.onclick = () => (isOpen() ? closeFloatPicker() : open());
  btn.addEventListener("keydown", (ev) => {
    if (!isOpen()) {
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); open(); }
      return;
    }
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [-7, 0], ArrowDown: [7, 0], PageUp: [0, -1], PageDown: [0, 1] };
    if (steps[ev.key]) { ev.preventDefault(); moveCursor(...steps[ev.key]); return; }
    if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(cursor); return; }
    if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeFloatPicker(); return; }
    if (ev.key === "Tab") closeFloatPicker();
  });
  btn.addEventListener("blur", () => { if (isOpen()) closeFloatPicker(); });
}

function halfHours() {
  const out = [];
  for (let m = 0; m < 24 * 60; m += 30) out.push(m);
  return out;
}

// `options()` gives [{ m, note }] to list under the field.
function bindTimeCombo(input, options) {
  if (input.dataset.bound) return;
  input.dataset.bound = "1";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  let items = [];
  let active = -1;
  let el = null;
  const isOpen = () => !!(floatPicker && floatPicker.anchor === input);
  const paintActive = (scroll) => {
    if (!el) return;
    el.querySelectorAll(".time-opt").forEach((opt, i) => {
      opt.classList.toggle("active", i === active);
      opt.setAttribute("aria-selected", i === active ? "true" : "false");
    });
    const opt = el.children[active];
    if (scroll && opt) el.scrollTop = opt.offsetTop - (el.clientHeight - opt.offsetHeight) / 2;
  };
  const nearest = () => {
    const typed = endClock(input.value);
    if (typed == null) return -1;
    const at = items.findIndex(item => item.m >= typed);
    return at < 0 ? items.length - 1 : at;
  };
  const pick = (i) => {
    const item = items[i];
    closeFloatPicker();
    if (!item) return;
    const text = fmt(item.m);
    if (text === input.value) return;
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const open = () => {
    items = options();
    if (!items.length) return;
    el = document.createElement("div");
    el.className = "time-popup";
    el.setAttribute("role", "listbox");
    el.innerHTML = items.map((item, i) => `<div class="time-opt" role="option" data-i="${i}"><span>${fmt(item.m)}</span>${item.note ? `<span class="time-len">${esc(item.note)}</span>` : ""}</div>`).join("");
    el.addEventListener("click", (ev) => {
      const opt = ev.target.closest("[data-i]");
      if (opt) pick(Number(opt.dataset.i));
    });
    openFloatPicker(input, el, () => { input.setAttribute("aria-expanded", "false"); el = null; });
    input.setAttribute("aria-expanded", "true");
    active = nearest();
    paintActive(true);
  };
  input.addEventListener("click", () => { if (!isOpen()) open(); });
  input.addEventListener("input", () => {
    if (!isOpen()) return;
    active = nearest();
    paintActive(true);
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      if (!isOpen()) { open(); return; }
      const step = ev.key === "ArrowDown" ? 1 : -1;
      active = active < 0 ? 0 : Math.max(0, Math.min(items.length - 1, active + step));
      paintActive(true);
      return;
    }
    if (ev.key === "Enter") {
      // Enter picks from the list, or settles what was typed. It never
      // saves the whole form from a time field.
      ev.preventDefault();
      if (isOpen() && active >= 0 && endClock(input.value) !== items[active].m) pick(active);
      else { closeFloatPicker(); settle(); }
      return;
    }
    if (ev.key === "Escape" && isOpen()) { ev.preventDefault(); ev.stopPropagation(); closeFloatPicker(); return; }
    if (ev.key === "Tab") closeFloatPicker();
  });
  const settle = () => {
    if (/^\s*24:00\s*$/.test(input.value)) return;
    const m = looseClock(input.value);
    if (m == null || fmt(m) === input.value) return;
    input.value = fmt(m);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  input.addEventListener("blur", () => {
    if (isOpen()) closeFloatPicker();
    settle();
  });
}

// Start and end together. `f` holds the date, start and end fields, and
// the end date when the form has one. Moving the start date or time moves
// the end by as much; changing the end leaves the start alone.
function bindMeetingWhen(root, f, allDay) {
  const sameDay = () => !f.enddate || f.enddate.value === f.date.value;
  bindDatePick(f.date);
  if (f.enddate) bindDatePick(f.enddate);
  bindTimeCombo(f.start, () => {
    const now = looseClock(f.start.value);
    const list = halfHours();
    if (now != null && !list.includes(now)) list.push(now);
    return list.sort((a, b) => a - b).map(m => ({ m }));
  });
  bindTimeCombo(f.end, () => {
    const start = looseClock(f.start.value);
    const now = endClock(f.end.value);
    if (start == null || !sameDay()) {
      const list = halfHours();
      if (now != null && now < 24 * 60 && !list.includes(now)) list.push(now);
      return list.sort((a, b) => a - b).map(m => ({ m }));
    }
    const lengths = new Set([15, 30, 45, meetingLength()]);
    for (let d = 60; d < 24 * 60; d += 30) lengths.add(d);
    if (now != null && now > start) lengths.add(now - start);
    return [...lengths].filter(d => start + d < 24 * 60).sort((a, b) => a - b).map(d => ({ m: start + d, note: "(" + lengthLabel(d) + ")" }));
  });
  const snap = () => ({
    day: dayFromIso(f.date.value),
    endDay: f.enddate ? dayFromIso(f.enddate.value) : dayFromIso(f.date.value),
    start: looseClock(f.start.value),
    end: endClock(f.end.value)
  });
  let before = snap();
  const fields = [f.date, f.start, f.end, f.enddate].filter(Boolean);
  const inWhen = (target) => fields.includes(target) || fields.some(field => field.type === "hidden" && field.parentElement.contains(target));
  // The meeting as it stood when the user starts to change it. The
  // schedule's picks and other code set the fields without focus.
  root.addEventListener("focusin", (ev) => { if (inWhen(ev.target)) before = snap(); });
  root.addEventListener("pointerdown", (ev) => { if (inWhen(ev.target)) before = snap(); }, true);
  root.addEventListener("change", (ev) => {
    if (!fields.includes(ev.target)) return;
    const now = snap();
    if ((ev.target === f.date || ev.target === f.start) && before.day != null && now.day != null) {
      const whole = allDay && allDay();
      const shift = (now.day - before.day) * 1440 + (whole || now.start == null || before.start == null ? 0 : now.start - before.start);
      if (shift && f.enddate && before.endDay != null) {
        const endAt = before.endDay * 1440 + (before.end == null ? 0 : before.end) + shift;
        let endDay = Math.floor(endAt / 1440);
        let end = endAt - endDay * 1440;
        // Midnight shows as 24:00 on the day before, as the editor opens it.
        if (end === 0 && before.end != null && endDay > now.day) { endDay -= 1; end = 24 * 60; }
        setDateField(f.enddate, isoFromDay(endDay));
        if (!whole && before.end != null) f.end.value = fmt(end);
        f.enddate.dispatchEvent(new Event("input", { bubbles: true }));
      } else if (shift && !f.enddate && before.end != null && !whole) {
        f.end.value = fmt(Math.min(before.end + shift, 23 * 60 + 59));
        f.end.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    before = snap();
  });
}

function visibleDates() {
  if (calView === "month") {
    const first = new Date(calFocus.getFullYear(), calFocus.getMonth(), 1);
    const last = new Date(calFocus.getFullYear(), calFocus.getMonth() + 1, 0);
    const cursor = startOfWeek(first);
    const dates = [];
    while (dates.length < 42) {
      dates.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
      if (dates.length % 7 === 0 && cursor > last) break;
    }
    return dates;
  }
  // Day view (#71): just the day in focus.
  if (calView === "day") return [new Date(calFocus.getFullYear(), calFocus.getMonth(), calFocus.getDate())];
  const start = startOfWeek(calFocus);
  // On a Sunday the work week just gone is over, so Work week shows the one
  // starting tomorrow (2026-11-22).
  if (calView === "work" && calFocus.getDay() === 0) start.setDate(start.getDate() + 7);
  const count = calView === "week" ? 7 : 5;
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

function rangeTitle(dates) {
  if (calView === "month") return monthNames[calFocus.getMonth()] + " " + calFocus.getFullYear();
  if (calView === "day") {
    const d = dates[0];
    return d.toLocaleDateString(undefined, { weekday: "long" }) + " " + d.getDate() + " " + monthNames[d.getMonth()] + " " + d.getFullYear();
  }
  const a = dates[0];
  const b = dates[dates.length - 1];
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return a.getDate() + "–" + b.getDate() + " " + monthNames[a.getMonth()] + " " + a.getFullYear();
  }
  if (a.getFullYear() === b.getFullYear()) {
    return a.getDate() + " " + monthNames[a.getMonth()] + " – " + b.getDate() + " " + monthNames[b.getMonth()] + " " + a.getFullYear();
  }
  return a.getDate() + " " + monthNames[a.getMonth()] + " " + a.getFullYear() + " – " + b.getDate() + " " + monthNames[b.getMonth()] + " " + b.getFullYear();
}

function shiftCalendar(dir) {
  const d = new Date(calFocus.getFullYear(), calFocus.getMonth(), calFocus.getDate());
  if (calView === "month") d.setMonth(d.getMonth() + dir);
  else d.setDate(d.getDate() + (calView === "day" ? 1 : 7) * dir);
  calFocus = d;
  render();
  refreshLiveCalendar();
}

// One pass puts every visible event on its day. A paint asks for each day;
// without this it would walk the whole list once per column.
let eventDaysPaint = null;
const NO_EVENTS = [];

function bucketEventDays() {
  const timed = new Map();
  const whole = new Map();
  events.forEach(e => {
    if (e.hidden || e.start == null || !calendarShown(e)) return;
    const list = timed.get(e.day);
    if (list) list.push(e);
    else timed.set(e.day, [e]);
  });
  allday.forEach(e => {
    if (e.hidden || !calendarShown(e)) return;
    const list = whole.get(e.day);
    if (list) list.push(e);
    else whole.set(e.day, [e]);
  });
  return { timed, whole };
}

function eventsOn(day) {
  if (eventDaysPaint) {
    return {
      timed: eventDaysPaint.timed.get(day) || NO_EVENTS,
      whole: eventDaysPaint.whole.get(day) || NO_EVENTS
    };
  }
  const timed = events.filter(e => e.day === day && !e.hidden && calendarShown(e) && e.start != null);
  const whole = allday.filter(e => e.day === day && !e.hidden && calendarShown(e));
  return { timed, whole };
}

// ---- Drag on the week grid: create, move and resize ----
const SNAP = 15;
let calDragged = false;

function minuteAt(col, clientY) {
  const rect = col.getBoundingClientRect();
  const raw = ((clientY - rect.top) / rect.height) * 24 * 60;
  return Math.max(0, Math.min(24 * 60, Math.round(raw / SNAP) * SNAP));
}

function columnAt(x, y) {
  const el = document.elementFromPoint(x, y);
  return el && el.closest ? el.closest('.daycol[data-slot="time"]') : null;
}

function paintGhost(col, start, end, face, text) {
  let ghost = document.getElementById("cal-ghost");
  if (!ghost) {
    ghost = document.createElement("div");
    ghost.id = "cal-ghost";
  }
  ghost.className = "event cal-ghost " + (face || "");
  ghost.style.top = (start / 1440 * 100) + "%";
  ghost.style.height = (Math.max(SNAP, end - start) / 1440 * 100) + "%";
  ghost.textContent = (text ? text + " · " : "") + fmt(start) + "–" + fmt(end);
  if (ghost.parentElement !== col) col.appendChild(ghost);
}

function clearGhost() {
  const ghost = document.getElementById("cal-ghost");
  if (ghost) ghost.remove();
}

function endDrag() {
  clearGhost();
  document.body.classList.remove("is-cal-drag");
  // The click that follows a drag must not open anything.
  setTimeout(() => { calDragged = false; }, 0);
}

// Escape, or the pointer being taken away, drops a drag without saving (#291).
function followDrag(el, onFinish) {
  let settled = false;
  const finish = (dropped) => {
    if (settled) return;
    settled = true;
    el.removeEventListener("pointercancel", drop);
    document.removeEventListener("keydown", onKey, true);
    onFinish(dropped);
  };
  const drop = () => finish(true);
  const onKey = (ev) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    finish(true);
  };
  el.addEventListener("pointercancel", drop);
  document.addEventListener("keydown", onKey, true);
  return () => finish(false);
}

function dragNewEvent(col, down) {
  const from = minuteAt(col, down.clientY);
  let to = from, moved = false;
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientY - down.clientY) < 6) return;
    moved = calDragged = true;
    document.body.classList.add("is-cal-drag");
    to = minuteAt(col, ev.clientY);
    const [a, b] = to >= from ? [from, Math.max(to, from + SNAP)] : [to, from];
    paintGhost(col, a, b, "", "New event");
  };
  const up = followDrag(col, (dropped) => {
    col.removeEventListener("pointermove", move);
    col.removeEventListener("pointerup", up);
    if (!moved) return;
    const [a, b] = to >= from ? [from, Math.max(to, from + SNAP)] : [to, from];
    endDrag();
    if (dropped) return;
    openEventForm({ day: Number(col.dataset.day), start: a, end: Math.min(b, 24 * 60) });
  });
  try { col.setPointerCapture(down.pointerId); } catch (e) {}
  col.addEventListener("pointermove", move);
  col.addEventListener("pointerup", up);
}

function dragTimedEvent(btn, down) {
  const ev = findCalendarEvent(btn.dataset.event, "timed");
  if (!ev) return;
  // A read-only event can't move. Mark the drag, so the click that ends
  // it on empty space doesn't start a new event either.
  if (calendarReadOnly(ev.calendar)) {
    let dragged = false;
    const move = (pm) => {
      if (Math.abs(pm.clientY - down.clientY) < 6 && Math.abs(pm.clientX - down.clientX) < 6) return;
      dragged = calDragged = true;
    };
    const up = followDrag(btn, (dropped) => {
      btn.removeEventListener("pointermove", move);
      btn.removeEventListener("pointerup", up);
      if (!dragged) return;
      endDrag();
      if (!dropped) toast("This calendar is read-only.");
    });
    try { btn.setPointerCapture(down.pointerId); } catch (e) {}
    btn.addEventListener("pointermove", move);
    btn.addEventListener("pointerup", up);
    return;
  }
  const resizing = !!down.target.closest("[data-resize]");
  const col = btn.closest(".daycol");
  const grab = minuteAt(col, down.clientY) - ev.start;
  const length = ev.end - ev.start;
  let target = null, moved = false;
  const move = (pm) => {
    if (!moved && Math.abs(pm.clientY - down.clientY) < 6 && Math.abs(pm.clientX - down.clientX) < 6) return;
    moved = calDragged = true;
    document.body.classList.add("is-cal-drag");
    btn.classList.add("dragging");
    if (resizing) {
      const end = Math.max(ev.start + SNAP, minuteAt(col, pm.clientY));
      target = { day: ev.day, start: ev.start, end: Math.min(end, 24 * 60) };
      paintGhost(col, target.start, target.end, eventFace(ev), ev.title);
      return;
    }
    const over = columnAt(pm.clientX, pm.clientY) || col;
    let start = minuteAt(over, pm.clientY) - grab;
    start = Math.max(0, Math.min(24 * 60 - length, Math.round(start / SNAP) * SNAP));
    target = { day: Number(over.dataset.day), start, end: start + length };
    paintGhost(over, target.start, target.end, eventFace(ev), ev.title);
  };
  const up = followDrag(btn, (dropped) => {
    btn.removeEventListener("pointermove", move);
    btn.removeEventListener("pointerup", up);
    btn.classList.remove("dragging");
    if (!moved) return;
    endDrag();
    if (dropped) return;
    if (target && (target.day !== ev.day || target.start !== ev.start || target.end !== ev.end)) moveCalendarEvent(ev, target);
  });
  try { btn.setPointerCapture(down.pointerId); } catch (e) {}
  btn.addEventListener("pointermove", move);
  btn.addEventListener("pointerup", up);
}

function dragChip(chip, down) {
  const root = chip.closest("#cal");
  const kind = chip.dataset.kind === "all" ? "all" : "timed";
  const ev = findCalendarEvent(chip.dataset.event, kind);
  if (!ev) return;
  const home = chip.closest("[data-day]");
  let over = null, moved = false;
  const mark = cell => {
    root.querySelectorAll(".drop-target").forEach(el => { if (el !== cell) el.classList.remove("drop-target"); });
    if (cell) cell.classList.add("drop-target");
  };
  const move = (pm) => {
    if (!moved && Math.abs(pm.clientY - down.clientY) < 6 && Math.abs(pm.clientX - down.clientX) < 6) return;
    moved = calDragged = true;
    document.body.classList.add("is-cal-drag");
    chip.classList.add("dragging");
    const el = document.elementFromPoint(pm.clientX, pm.clientY);
    const cell = el && el.closest ? el.closest(".allday-cell[data-day], .month-day[data-day]") : null;
    over = cell && root.contains(cell) ? cell : null;
    mark(over);
  };
  const up = followDrag(chip, (dropped) => {
    chip.removeEventListener("pointermove", move);
    chip.removeEventListener("pointerup", up);
    chip.classList.remove("dragging");
    mark(null);
    if (!moved) return;
    endDrag();
    if (dropped || !over || !home) return;
    const days = Number(over.dataset.day) - Number(home.dataset.day);
    if (!days) return;
    if (calendarReadOnly(ev.calendar)) return toast("This calendar is read-only.");
    shiftCalendarEvent(ev, kind, days, 0);
  });
  try { chip.setPointerCapture(down.pointerId); } catch (e) {}
  chip.addEventListener("pointermove", move);
  chip.addEventListener("pointerup", up);
}

// A drag listens on the calendar once. A paint replaces the events and
// does not bind them again (#299).
function onCalendarPointerDown(down) {
  if (down.button !== 0) return;
  const root = down.currentTarget;
  const hit = down.target;
  if (!hit || !hit.closest) return;
  const chip = hit.closest(".chip[data-event]");
  if (chip && root.contains(chip)) {
    dragChip(chip, down);
    return;
  }
  const btn = hit.closest('.event[data-event][data-kind="timed"]');
  if (btn && root.contains(btn)) {
    if (hit.closest("a, [data-join]")) return;
    dragTimedEvent(btn, down);
    return;
  }
  const col = hit.closest('.daycol[data-slot="time"]');
  if (!col || !root.contains(col) || hit.closest("[data-event]")) return;
  dragNewEvent(col, down);
}

// A drag from the week grid: a new time for a timed event, or a new end.
// Moves go through shiftCalendarEvent, so an event over several days moves
// as a whole (#101); a new end only works on an event within one day.
async function moveCalendarEvent(ev, target) {
  if (target.day === ev.day && target.start === ev.start && target.end !== ev.end) {
    if (String(ev.id).includes("@")) {
      render();
      return toast("An event over several days changes length in its editor.");
    }
    return shiftCalendarEvent(ev, "timed", 0, 0, target.end - ev.end);
  }
  return shiftCalendarEvent(ev, "timed", target.day - ev.day, target.start - ev.start);
}

function stampParts(stamp) {
  const text = String(stamp || "");
  // A stamp with a zone is a moment; one without is a wall-clock time here.
  const d = /[zZ]|[+-]\d\d:?\d\d$/.test(text.slice(10)) ? new Date(text) : (() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(text);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : new Date(NaN);
  })();
  return d;
}

function stampOf(date, allDay) {
  const iso = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  return allDay ? iso + "T00:00:00" : localStamp(iso, date.getHours() * 60 + date.getMinutes());
}

function shiftedStamp(stamp, days, mins, allDay) {
  const d = stampParts(stamp);
  if (Number.isNaN(d.getTime())) return "";
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes() + mins);
  return stampOf(out, allDay);
}

// A repeating series moved by `days`: a weekly series' weekdays move along,
// and so does its first date. Anything else changes day in the editor.
function shiftedRecurrence(rec, days) {
  if (!rec || !days) return rec || null;
  const pattern = rec.pattern || {};
  if (pattern.type !== "daily" && pattern.type !== "weekly") return undefined;
  const next = JSON.parse(JSON.stringify(rec));
  if (pattern.type === "weekly" && Array.isArray(pattern.daysOfWeek)) {
    next.pattern.daysOfWeek = pattern.daysOfWeek.map(name => {
      const i = WEEKDAY_KEYS.indexOf(String(name).toLowerCase());
      return i < 0 ? name : WEEKDAY_KEYS[((i + days) % 7 + 7) % 7];
    });
  }
  if (next.range && next.range.startDate) next.range.startDate = shiftedStamp(next.range.startDate, days, 0, true).slice(0, 10);
  if (next.range && next.range.endDate && next.range.type === "endDate") next.range.endDate = shiftedStamp(next.range.endDate, days, 0, true).slice(0, 10);
  return next;
}

// Move an event by whole days and minutes, or give it a new end (`grow`
// minutes). One over several days moves as a whole; an occurrence of a
// series asks whether the series moves too, as the editor does.
async function shiftCalendarEvent(ev, kind, days, mins, grow = 0) {
  if (eventBusySaving(ev)) return;
  if (calendarReadOnly(ev.calendar)) {
    render();
    return toast("This calendar is read-only.");
  }
  const live = ev.live && serverCalendar(ev.calendar);
  if (live && ev.organizer && !ev.isOrganizer && !youOrganize(ev) && (ev.attendees || []).length) {
    render();
    return toast("Only the organiser can move this meeting.");
  }
  const allDay = kind === "all" || ev.start == null;
  const spanning = String(ev.id).includes("@") && ev.spanStart && ev.spanEnd;
  if (!live) {
    if (spanning) {
      render();
      return toast("An event over several days is moved in its editor.");
    }
    ev.day += days;
    if (!allDay) {
      ev.start += mins;
      ev.end += mins + grow;
    }
    render();
    toast("Moved · " + ev.title, { error: false });
    return true;
  }
  let scope = "this";
  if (inRecurringSeries(ev)) {
    scope = await chooseDialog("Move a repeating event", ev.title || "", [
      { value: "this", label: "This event", primary: true },
      { value: "all", label: "All events in the series" }
    ]);
    if (!scope) return render();
  }
  const acct = accounts[ev.account];
  // The whole event's ends before the move.
  let from, to;
  if (spanning) {
    from = ev.spanStart;
    to = ev.spanEnd;
  } else if (allDay) {
    from = isoFromDay(ev.day) + "T00:00:00";
    to = nextDayIso(isoFromDay(ev.day)) + "T00:00:00";
  } else {
    const iso = isoFromDay(ev.day);
    from = localStamp(iso, ev.start);
    to = ev.end >= 24 * 60 ? nextDayIso(iso) + "T00:00:00" : localStamp(iso, ev.end);
  }
  let eventId = String(ev.eventId || ev.id).split("@")[0];
  let recurrence;
  if (scope === "all") {
    let series;
    try {
      series = await tauriInvoke("event_series", { email: acct.email, masterId: ev.seriesMasterId });
    } catch (err) {
      render();
      return toast(String(err && err.message || err || "The series could not be read."), { error: true });
    }
    recurrence = shiftedRecurrence(series && series.recurrence, days);
    if (recurrence === undefined) {
      render();
      return toast("This series changes day in its editor.");
    }
    eventId = ev.seriesMasterId;
    // The series' ends come in UTC, and the move is sent in this zone.
    const first = localFromUtc(series.start, series.allDay);
    const last = localFromUtc(series.end, series.allDay);
    from = first ? (series.allDay ? first.iso + "T00:00:00" : localStamp(first.iso, first.minutes)) : "";
    to = last ? (series.allDay ? last.iso + "T00:00:00" : localStamp(last.iso, last.minutes)) : "";
  }
  const start = shiftedStamp(from, days, mins, allDay);
  const end = shiftedStamp(to, days, mins + grow, allDay);
  if (!start || !end || end <= start) {
    render();
    return toast("The event could not be moved.", { error: true });
  }
  // Show the move straight away; the sync that follows puts it right.
  const before = { day: ev.day, start: ev.start, end: ev.end };
  if (!spanning && scope === "this") {
    ev.day += days;
    if (!allDay) {
      ev.start += mins;
      ev.end = Math.min(24 * 60, ev.end + mins + grow);
    }
    render();
  }
  const fields = { subject: ev.title, location: ev.where || "", start, end, timeZone: calendarZone(), allDay, showAs: showAsOf(ev) };
  if (scope === "all") fields.recurrence = recurrence || null;
  try {
    await tauriInvoke("save_event", { email: acct.email, eventId, calendarId: null, fields });
  } catch (err) {
    Object.assign(ev, before);
    render();
    return toast(String(err && err.message || err || "The event could not be moved."), { error: true });
  }
  toast((scope === "all" ? "Moved the series · " : "Moved · ") + ev.title, { error: false });
  await syncCalendars(ev.account, true);
  if (view === "calendar") render();
  return true;
}

// ---- Duplicate, copy, cut and paste events (#201) ----
// Copy keeps a snapshot, so a paste still works after the event changes or
// a sync replaces it. Cut keeps the event's id: its paste is a move.
let calendarClipboard = null;

// The grid's list leaves out the event body (3.5.0): Google sends none and
// Microsoft a short preview. Whatever copies an event or saves its notes
// reads the whole text first. Resolves to whether ev.notes is now all of it;
// when it isn't, nothing may be saved from it.
const eventNotesRead = new Map();
const eventNotesMissed = new Map();
async function loadEventNotes(ev) {
  if (!ev || !ev.live || !ev.eventId || ev.pending) return true;
  if (ev.notesWhole) return true;
  const acct = accounts[ev.account];
  if (!acct || !acct.signedIn || !inDesktop()) return false;
  try {
    const notes = await tauriInvoke("event_notes", { email: acct.email, eventId: ev.eventId });
    if (typeof notes !== "string") return false;
    eventNotesRead.set(ev.account + "|" + ev.eventId, { notes, at: Date.now() });
    ev.notes = notes;
    ev.notesWhole = true;
    return true;
  } catch (err) {
    eventNotesMissed.set(ev.account + "|" + ev.eventId, Date.now());
    return false;
  }
}

// A Zoom or Webex link is often only in the body, so Join had gone from
// those meetings. The notes of the next few meetings of today are read
// ahead, and kept through a sync, which brings the short list again.
const NOTES_AHEAD = 4;
const NOTES_AHEAD_KEPT_MS = 15 * 60000;
// A body that could not be read is not asked for again for a while.
const NOTES_AHEAD_RETRY_MS = 5 * 60000;
function keepNotesRead() {
  if (!eventNotesRead.size) return;
  const now = Date.now();
  events.concat(allday).forEach(ev => {
    if (!ev.live || !ev.eventId || ev.notesWhole) return;
    const got = eventNotesRead.get(ev.account + "|" + ev.eventId);
    if (!got || now - got.at > NOTES_AHEAD_KEPT_MS) return;
    ev.notes = got.notes;
    ev.notesWhole = true;
  });
}
let notesAheadBusy = false;
async function readNotesAhead() {
  if (sideWindow || !inDesktop() || notesAheadBusy) return;
  keepNotesRead();
  const now = Date.now();
  const today = dayFromDate(todayDate());
  const due = events
    .filter(ev => ev.live && ev.eventId && !ev.pending && !ev.notesWhole && ev.day === today && ev.start != null && !ev.hidden && ev.response !== "declined"
      && !meetingLink(ev) && eventStart(ev) + Math.max(0, ev.end - ev.start) * 60000 > now
      && !(now - (eventNotesMissed.get(ev.account + "|" + ev.eventId) || 0) < NOTES_AHEAD_RETRY_MS))
    .sort((a, b) => a.start - b.start)
    .slice(0, NOTES_AHEAD);
  if (!due.length) return;
  notesAheadBusy = true;
  try {
    for (const ev of due) await loadEventNotes(ev);
  } finally {
    notesAheadBusy = false;
  }
  keepNotesRead();
  refreshJoinable();
}
// Started once the page has loaded: this file runs before the events exist.
window.addEventListener("load", () => setInterval(readNotesAhead, 10 * 1000));

function eventSnapshot(ev, kind) {
  const allDay = kind === "all" || ev.start == null;
  const mine = ownAddresses();
  return {
    calendar: calendarReadOnly(ev.calendar) ? preferredCalendarId() : ev.calendar,
    title: ev.title || "",
    where: ev.where || "",
    notes: ev.notes || "",
    showAs: ev.showAs,
    reminder: Number.isInteger(ev.reminder) ? ev.reminder : 15,
    allDay,
    start: allDay ? null : ev.start,
    end: allDay ? null : ev.end,
    attendees: (ev.attendees || [])
      .filter(p => p && p.email && !mine.has(String(p.email).toLowerCase()))
      .map(p => ({ email: p.email, name: p.name, status: "none" }))
  };
}

// The event editor as a new event, filled in from an existing one.
function eventCopySeed(snap, day, start, withPeople) {
  const seed = {
    calendar: snap.calendar,
    title: snap.title,
    where: snap.where,
    notes: snap.notes,
    showAs: snap.showAs,
    day,
    allDay: snap.allDay,
    attendees: withPeople ? snap.attendees : []
  };
  if (!snap.allDay) {
    seed.start = start;
    seed.end = Math.min(24 * 60, start + (snap.end - snap.start));
  }
  return seed;
}

// Duplicate: the editor, prefilled, same day and time. The people are
// copied too, but nothing is sent until Save, with them in sight.
async function duplicateEvent(id, kind) {
  const ev = findCalendarEvent(id, kind);
  if (!ev) return;
  const whole = await loadEventNotes(ev);
  const snap = eventSnapshot(ev, kind);
  // Half the notes would be saved as if they were all of them.
  if (!whole) snap.notes = "";
  openEventForm(eventCopySeed(snap, ev.day, snap.start, true));
  if (!whole) toast("The notes could not be read, so the copy has none.", { error: true });
}

function copyCalendarEvent(id, kind, cut) {
  const ev = findCalendarEvent(id, kind);
  if (!ev || ev.pending) return;
  if (cut && calendarReadOnly(ev.calendar)) return toast("This calendar is read-only. Copy the event instead.");
  if (cut && ev.live && ev.organizer && !ev.isOrganizer && !youOrganize(ev) && (ev.attendees || []).length) {
    return toast("Only the organiser can move this meeting. Copy it instead.");
  }
  const clip = calendarClipboard = { cut: !!cut, id: ev.id, kind, snap: eventSnapshot(ev, kind) };
  // The whole notes follow; a paste waits for them (see loadEventNotes).
  clip.ready = cut ? Promise.resolve() : loadEventNotes(ev).then(whole => {
    clip.snap.notes = whole ? ev.notes || "" : "";
    clip.notesLost = !whole;
  });
  toast((cut ? "Cut · " : "Copied · ") + ev.title + ". Pick a day or time and press Ctrl+V.", { error: false });
}

// Where a paste lands: the keyboard's place in the grid (#200). In Month
// the event keeps its own time of day.
function pasteTarget(snap) {
  const cur = calendarCursor || calendarCursorFor(visibleDates());
  if (snap.allDay) return { day: cur.day, start: null };
  const length = snap.end - snap.start;
  let start = calView === "month" ? snap.start : cur.minute;
  if (start + length > 24 * 60) start = Math.max(0, 24 * 60 - length);
  return { day: cur.day, start };
}

async function pasteCalendarEvent(withPeople) {
  const clip = calendarClipboard;
  if (!clip) return toast("Nothing to paste. Copy an event first (Ctrl+C).");
  const at = pasteTarget(clip.snap);
  if (clip.cut) {
    const ev = findCalendarEvent(clip.id, clip.kind);
    if (!ev) { calendarClipboard = null; return toast("That event isn't on the calendar any more."); }
    calendarClipboard = null;
    const days = at.day - ev.day;
    const mins = clip.snap.allDay ? 0 : at.start - ev.start;
    if (!days && !mins) return;
    if (await shiftCalendarEvent(ev, clip.kind, days, mins)) {
      toast("Moved · " + ev.title, { label: "Undo", run: () => {
        const back = findCalendarEvent(clip.id, clip.kind);
        if (back) shiftCalendarEvent(back, clip.kind, -days, -mins);
      } });
    }
    return;
  }
  await clip.ready;
  const seed = eventCopySeed(clip.snap, at.day, at.start, withPeople);
  const lost = clip.notesLost ? " · without its notes, which could not be read" : "";
  // With people, the editor shows who will be invited before anything is sent.
  if (withPeople) {
    openEventForm(seed);
    if (lost) toast("The notes could not be read, so the copy has none.", { error: true });
    return;
  }
  const calId = findCalendar(seed.calendar) ? seed.calendar : preferredCalendarId();
  const owner = accountForCalendar(calId);
  if (!owner) return toast("There is no calendar to paste into.");
  hiddenCal.delete(calId);
  const whole = !!seed.allDay;
  if (!serverCalendar(calId)) {
    const made = Object.assign({
      id: "event-" + Date.now(),
      account: owner[0],
      calendar: calId,
      day: seed.day,
      title: seed.title,
      where: seed.where,
      notes: seed.notes,
      tentative: false,
      response: "",
      hidden: false,
      with: "",
      attendees: [],
      showAs: showAsOf({ showAs: seed.showAs })
    }, whole ? {} : { start: seed.start, end: seed.end });
    (whole ? allday : events).push(made);
    render();
    toast("Pasted · " + seed.title + lost, { label: "Undo", run: () => {
      const list = whole ? allday : events;
      const i = list.indexOf(made);
      if (i >= 0) list.splice(i, 1);
      render();
    } });
    return;
  }
  const acct = accounts[owner[0]];
  const iso = isoFromDay(seed.day);
  const fields = {
    subject: seed.title,
    location: seed.where,
    notes: seed.notes,
    start: whole ? iso : localStamp(iso, seed.start),
    end: whole ? nextDayIso(iso) : seed.end >= 24 * 60 ? localStamp(nextDayIso(iso), 0) : localStamp(iso, seed.end),
    timeZone: calendarZone(),
    allDay: whole,
    showAs: showAsOf({ showAs: seed.showAs }),
    reminder: clip.snap.reminder
  };
  const standIn = addPendingEvent({
    account: owner[0], calendar: calId, title: seed.title, where: seed.where, notes: seed.notes,
    showAs: fields.showAs, response: "", tentative: false, isOrganizer: true, organizer: null, attendees: []
  }, seed.day, seed.day, whole, seed.start, seed.end);
  render();
  let made;
  try {
    made = await tauriInvoke("save_event", { email: acct.email, eventId: null, calendarId: calId, fields });
  } catch (err) {
    dropPendingEvent(standIn);
    render();
    return toast("The event wasn't pasted: " + String(err && err.message || err || "it could not be saved."), { error: true });
  }
  pendingEntries(standIn).forEach(e => { e.pendingSaved = Date.now(); });
  toast("Pasted · " + seed.title + lost, { label: "Undo", run: async () => {
    if (!made) return;
    const hidden = hideLiveEvents(e => e.account === owner[0] && String(e.eventId || e.id).split("@")[0] === made);
    dropPendingEvent(standIn);
    render();
    try {
      await tauriInvoke("remove_event", { email: acct.email, eventId: made, how: "delete" });
    } catch (err) {
      hidden.restore();
      render();
      return toast(String(err && err.message || err || "The pasted event could not be removed."), { error: true });
    }
    try { await syncCalendars(owner[0], true); } finally { hidden.done(); }
    if (view === "calendar") render();
  } });
  await syncCalendars(owner[0], true);
  if (view === "calendar") render();
}

function bindCalendarClicks(root) {
  bindNoteLinks(root);
}

// Clicks, keys and menus sit on the calendar once. A paint replaces the
// events inside it and does not bind them again (#299).
function onCalendarClick(ev) {
  if (ev.target.closest && ev.target.closest("[data-allday-toggle]")) {
    ev.stopPropagation();
    allDayOpen = !allDayOpen;
    try { localStorage.setItem("mailroom-allday-open", allDayOpen ? "1" : "0"); } catch (e) {}
    renderCalendar();
    return;
  }
  const btn = ev.target.closest && ev.target.closest("[data-event]");
  if (btn) {
    ev.stopPropagation();
    if (ev.target.closest("[data-join]")) {
      ev.preventDefault();
      joinMeeting(findCalendarEvent(btn.dataset.event, btn.dataset.kind));
      return;
    }
    if (ev.target.closest("a.note-link") || ev.detail > 1 || calDragged) return;
    openEventEditor(btn.dataset.event, btn.dataset.kind);
    return;
  }
  const cell = ev.target.closest && ev.target.closest("[data-slot]");
  if (!cell || ev.target.closest("[data-month-more]") || calDragged) return;
  const day = Number(cell.dataset.day);
  calendarCursor = { day, minute: calendarCursor ? calendarCursor.minute : null };
  if (cell.dataset.slot === "all") {
    openEventForm({ day, allDay: true });
    return;
  }
  if (cell.dataset.slot === "month") {
    openEventForm({ day, start: 9 * 60, end: 9 * 60 + meetingLength() });
    return;
  }
  const rect = cell.getBoundingClientRect();
  let minutes = ((ev.clientY - rect.top) / rect.height) * (24 * 60);
  minutes = Math.round(minutes / 30) * 30;
  minutes = Math.max(0, Math.min(23 * 60, minutes));
  calendarCursor = { day, minute: Math.min(minutes, 23 * 60 + 30) };
  openEventForm({ day, start: minutes, end: Math.min(minutes + meetingLength(), 24 * 60) });
}

function onCalendarKey(ev) {
  const join = ev.target.closest && ev.target.closest("[data-join]");
  const btn = join && ev.target.closest("[data-event]");
  if (!btn || (ev.key !== "Enter" && ev.key !== " ")) return;
  ev.preventDefault();
  ev.stopPropagation();
  joinMeeting(findCalendarEvent(btn.dataset.event, btn.dataset.kind));
}

function onCalendarMenu(ev) {
  const btn = ev.target.closest && ev.target.closest("[data-event]");
  if (btn) {
    ev.preventDefault();
    ev.stopPropagation();
    showEventMenu(ev.clientX, ev.clientY, btn.dataset.event, btn.dataset.kind);
    return;
  }
  const cell = ev.target.closest && ev.target.closest("[data-slot]");
  if (!cell || ev.target.closest("[data-allday-toggle], [data-month-more]")) return;
  ev.preventDefault();
  const day = Number(cell.dataset.day);
  let minute = calendarCursor ? calendarCursor.minute : null;
  if (cell.dataset.slot === "time") {
    const rect = cell.getBoundingClientRect();
    minute = Math.max(0, Math.min(23 * 60 + 30, Math.floor(((ev.clientY - rect.top) / rect.height) * 48) * 30));
  }
  calendarCursor = { day, minute };
  renderCalendar();
  showSlotMenu(ev.clientX, ev.clientY);
}

function bindCalendarGrid() {
  const cal = document.getElementById("cal");
  if (!cal || cal.dataset.clicks === "1") return;
  cal.dataset.clicks = "1";
  cal.addEventListener("click", onCalendarClick);
  cal.addEventListener("keydown", onCalendarKey);
  cal.addEventListener("contextmenu", onCalendarMenu);
  cal.addEventListener("pointerdown", onCalendarPointerDown);
}

// ---- Arrow keys in the calendar grid (#200) ----
// One place in the grid has the keyboard: a day in Month, a half hour in
// the week views. It is also where a pasted event lands (#201).
let calendarCursor = null;

function calendarCursorFor(dates) {
  const days = dates.map(dayFromDate);
  const inMonth = calView !== "month" ? days : dates.filter(d => d.getMonth() === calFocus.getMonth()).map(dayFromDate);
  let day = calendarCursor && calendarCursor.day;
  if (day == null || !inMonth.includes(day)) {
    const today = dayFromDate(todayDate());
    day = inMonth.includes(today) ? today : inMonth[0];
  }
  let minute = calendarCursor && calendarCursor.minute;
  if (minute == null) minute = Math.floor(workHours().start / 30) * 30;
  calendarCursor = { day, minute };
  return calendarCursor;
}

function weekendDay(day) {
  const dow = dateFromDay(day).getDay();
  return dow === 0 || dow === 6;
}

function moveCalendarCursor(days, minutes) {
  const cur = calendarCursor || calendarCursorFor(visibleDates());
  let day = cur.day + days;
  // Work week has no weekend to land on: step over it the way you were going.
  if (calView === "work" && days) {
    const dir = days > 0 ? 1 : -1;
    while (weekendDay(day)) day += dir;
  }
  let minute = cur.minute + minutes;
  if (minute < 0 || minute > 23 * 60 + 30) minute = cur.minute;
  calendarCursor = { day, minute };
  const shown = visibleDates().map(dayFromDate);
  const date = dateFromDay(day);
  const offPage = calView === "month" ? date.getMonth() !== calFocus.getMonth() || date.getFullYear() !== calFocus.getFullYear() : !shown.includes(day);
  if (offPage) {
    calFocus = calView === "month" ? new Date(date.getFullYear(), date.getMonth(), 1) : date;
    render();
    refreshLiveCalendar();
  } else if (!placeCalendarCursor()) renderCalendar();
  focusCalendarCursor();
}

// Arrow keys only move the cursor. The grid stays, so the hour lines,
// events and their listeners are not built again.
function placeCalendarCursor() {
  const cal = document.getElementById("cal");
  if (!cal || !calendarCursor) return false;
  if (calView === "month") {
    const days = cal.querySelectorAll(".month-day");
    if (!days.length) return false;
    days.forEach(cell => {
      const here = Number(cell.dataset.day) === calendarCursor.day;
      cell.classList.toggle("cal-cursor", here);
      cell.tabIndex = here ? 0 : -1;
      cell.setAttribute("aria-selected", here ? "true" : "false");
    });
    return true;
  }
  const cols = cal.querySelectorAll(".daycol");
  if (!cols.length) return false;
  const span = 24 * 60;
  cols.forEach(col => {
    const old = col.querySelector(".slot-cursor");
    if (old) old.remove();
    if (Number(col.dataset.day) !== calendarCursor.day) return;
    const slot = document.createElement("div");
    slot.className = "slot-cursor";
    slot.setAttribute("role", "gridcell");
    slot.tabIndex = 0;
    slot.setAttribute("aria-selected", "true");
    slot.setAttribute("aria-label", formatDayLong(calendarCursor.day) + ", " + fmt(calendarCursor.minute));
    slot.style.top = (calendarCursor.minute / span) * 100 + "%";
    slot.style.height = (30 / span) * 100 + "%";
    col.appendChild(slot);
  });
  return true;
}

function focusCalendarCursor() {
  const el = document.querySelector("#cal .month-day.cal-cursor, #cal .slot-cursor");
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest" });
}

// Enter on the cursor: the first event there, or a new one at that time.
function openAtCalendarCursor() {
  const cur = calendarCursor;
  if (!cur) return;
  if (calView === "month") {
    const chip = document.querySelector(`#cal .month-day[data-day="${cur.day}"] [data-event]`);
    if (chip) return chip.click();
    return openEventForm({ day: cur.day, start: 9 * 60, end: 9 * 60 + meetingLength() });
  }
  const hit = eventsOn(cur.day).timed.find(e => e.start <= cur.minute && e.end > cur.minute);
  if (hit) return openEventEditor(hit.id, "timed");
  openEventForm({ day: cur.day, start: cur.minute, end: Math.min(cur.minute + meetingLength(), 24 * 60) });
}

bindCalendarGrid();
document.getElementById("cal").addEventListener("keydown", ev => {
  if (!ev.target.matches || !ev.target.matches(".month-day.cal-cursor, .slot-cursor")) return;
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const month = calView === "month";
  const span = month ? null : visibleDates().map(dayFromDate);
  const moves = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: month ? [-7, 0] : [0, -30],
    ArrowDown: month ? [7, 0] : [0, 30]
  };
  let move = moves[ev.key];
  if (ev.key === "PageUp" || ev.key === "PageDown") {
    const dir = ev.key === "PageUp" ? -1 : 1;
    if (month) {
      const d = dateFromDay(calendarCursor.day);
      const to = new Date(d.getFullYear(), d.getMonth() + dir, 1);
      const last = new Date(to.getFullYear(), to.getMonth() + 1, 0).getDate();
      to.setDate(Math.min(d.getDate(), last));
      move = [dayFromDate(to) - calendarCursor.day, 0];
    } else move = [(calView === "day" ? 1 : 7) * dir, 0];
  }
  if (ev.key === "Home" || ev.key === "End") {
    if (month) {
      const dow = (dateFromDay(calendarCursor.day).getDay() + 6) % 7;
      move = [ev.key === "Home" ? -dow : 6 - dow, 0];
    } else if (calView === "day") {
      const to = ev.key === "Home" ? workHours().start : workHours().end - 30;
      move = [0, Math.floor(to / 30) * 30 - calendarCursor.minute];
    } else move = [(ev.key === "Home" ? span[0] : span[span.length - 1]) - calendarCursor.day, 0];
  }
  if (move) {
    ev.preventDefault();
    moveCalendarCursor(move[0], move[1]);
    return;
  }
  if (ev.key === "Enter" || ev.key === " ") {
    ev.preventDefault();
    openAtCalendarCursor();
  }
});

// Right-click on an empty day or time: New event, and Paste once something
// has been copied or cut (#201).
function showSlotMenu(x, y) {
  const clip = calendarClipboard;
  const people = clip && !clip.cut && clip.snap.attendees.length;
  const menu = document.getElementById("row-menu");
  menu.innerHTML = `<button type="button" role="menuitem" data-act="new">New event</button>
    ${clip ? `<button type="button" role="menuitem" data-act="paste">${clip.cut ? "Paste (move here)" : "Paste"}</button>` : ""}
    ${people ? `<button type="button" role="menuitem" data-act="paste-people">Paste with attendees…</button>` : ""}`;
  menu.dataset.id = "";
  menu.dataset.kind = "";
  menu.dataset.child = "";
  menu.dataset.menu = "slot";
  menu.setAttribute("aria-label", "Calendar");
  placeMenu(menu, x, y);
}

// A week view's day heading opens that day (#71).
function openCalendarDay(dayNum) {
  calFocus = dateFromDay(dayNum);
  calView = "day";
  render();
  refreshLiveCalendar();
}
document.addEventListener("click", ev => {
  const head = ev.target.closest && ev.target.closest("[data-open-day]");
  if (head) openCalendarDay(Number(head.dataset.openDay));
});
document.addEventListener("keydown", ev => {
  if (ev.key !== "Enter" && ev.key !== " ") return;
  const head = ev.target.closest && ev.target.closest("[data-open-day]");
  if (!head) return;
  ev.preventDefault();
  openCalendarDay(Number(head.dataset.openDay));
});

function renderCalendar() {
  keepNotesRead();
  eventDaysPaint = bucketEventDays();
  try {
    renderCalendarGrid();
  } finally {
    eventDaysPaint = null;
  }
}

function renderCalendarGrid() {
  const kept = shownHour();
  if (kept != null) calTopHour = kept;
  const dates = visibleDates();
  const title = document.getElementById("cal-title");
  if (title) title.textContent = rangeTitle(dates);
  const step = calView === "month" ? "month" : calView === "day" ? "day" : "week";
  const prev = document.getElementById("cal-prev");
  const next = document.getElementById("cal-next");
  if (prev) {
    prev.title = "Previous " + step;
    prev.setAttribute("aria-label", "Previous " + step);
  }
  if (next) {
    next.title = "Next " + step;
    next.setAttribute("aria-label", "Next " + step);
  }
  document.querySelectorAll("[data-cal-view]").forEach(btn => {
    btn.setAttribute("aria-pressed", btn.dataset.calView === calView ? "true" : "false");
  });
  paintEventResults();
  const cal = document.getElementById("cal");
  document.querySelector(".calendar").style.setProperty("--cal-days", String(calView === "week" ? 7 : calView === "day" ? 1 : 5));
  const cursor = calendarCursorFor(dates);
  if (calView === "month") {
    const heads = dowShort.slice(1).concat(dowShort[0]).map(name => `<div class="month-dow">${name}</div>`).join("");
    const cells = dates.map(date => {
      const day = dayFromDate(date);
      const outside = date.getMonth() !== calFocus.getMonth();
      const today = isToday(date);
      const on = eventsOn(day);
      const chipsOf = (list, kind) => list.map(e =>
        `<button class="chip ${eventFace(e)}" type="button" data-event="${e.id}" data-kind="${kind}">${esc((kind === "timed" ? fmt(e.start) + " " : "") + showAsTag(e) + e.title)}</button>`
      );
      const ordered = chipsOf(on.whole, "all").concat(chipsOf(on.timed.slice().sort((a, b) => a.start - b.start), "timed"));
      const shown = ordered.slice(0, MONTH_SHOWN);
      const hidden = ordered.length - shown.length;
      const more = hidden > 0 ? `<button class="chip allday-more" type="button" data-month-more data-open-day="${day}" title="Show this day">+${hidden} more</button>` : "";
      const here = cursor.day === day;
      return `<div class="month-day${outside ? " outside" : ""}${today ? " today" : ""}${here ? " cal-cursor" : ""}" data-slot="month" data-day="${day}" role="gridcell" tabindex="${here ? 0 : -1}" aria-selected="${here}" aria-label="${esc(formatDayLong(day) + (on.whole.length + on.timed.length ? ", " + (on.whole.length + on.timed.length) + " events" : ""))}"><span class="num">${date.getDate()}</span>${shown.join("")}${more}</div>`;
    }).join("");
    document.querySelector(".calendar").style.setProperty("--month-weeks", String(dates.length / 7));
    // Week and Day leave #cal scrolled to the working hours; Month opens at
    // its first week, not at that offset. A repaint within Month keeps its place.
    const fromGrid = !!cal.querySelector(".timegrid");
    cal.innerHTML = `<div class="month" role="grid" aria-label="${esc(rangeTitle(dates))}">${heads}${cells}</div>`;
    if (fromGrid) cal.scrollTop = 0;
    bindCalendarClicks(cal);
    return;
  }
  const start = 0;
  const span = 24 * 60;
  const heads = dates.map(date => {
    const today = isToday(date);
    // In the week views a day's heading opens it in Day view, as Outlook does.
    const opens = calView === "day" ? "" : ` data-open-day="${dayFromDate(date)}" role="button" tabindex="0" title="Open ${esc(date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }))}"`;
    return `<div class="dayhead${today ? " today" : ""}"${opens}><span class="dow">${dowShort[date.getDay()]}</span><span class="num">${date.getDate()}</span></div>`;
  }).join("");
  // All-day events can take half a small window. When the busiest day's
  // stack would take more than a fifth of the calendar, each day shows two
  // and "+N more"; the toggle in the gutter shows them all, or fewer again.
  const wholeByDay = dates.map(date => eventsOn(dayFromDate(date)).whole);
  const most = Math.max(0, ...wholeByDay.map(list => list.length));
  const calHeight = (document.querySelector(".calendar") || {}).clientHeight || window.innerHeight;
  const crowded = most > ALLDAY_SHOWN && most * ALLDAY_CHIP_PX > calHeight * 0.2;
  const folded = crowded && !allDayOpen;
  const allCells = dates.map((date, i) => {
    const day = dayFromDate(date);
    const whole = wholeByDay[i];
    const shown = folded ? whole.slice(0, ALLDAY_SHOWN) : whole;
    const chips = shown.map(e =>
      `<button class="chip ${eventFace(e)}" type="button" data-event="${e.id}" data-kind="all">${esc(showAsTag(e) + e.title)}</button>`
    ).join("");
    const hidden = whole.length - shown.length;
    const more = hidden > 0
      ? `<button class="chip allday-more" type="button" data-allday-toggle title="Show every all-day event">+${hidden} more</button>`
      : "";
    return `<div class="allday-cell" data-slot="all" data-day="${day}">${chips}${more}</div>`;
  }).join("");
  const allGutter = crowded
    ? `<div class="gutter allday-gutter" style="height:auto"><button class="icon-btn allday-toggle" type="button" data-allday-toggle
        title="${folded ? "Show every all-day event" : "Show fewer all-day events"}" aria-label="${folded ? "Show every all-day event" : "Show fewer all-day events"}"
        aria-expanded="${folded ? "false" : "true"}">${folded ? "▾" : "▴"}</button></div>`
    : `<div class="gutter" style="height:auto"></div>`;
  const times = Array.from({ length: 24 }, (_, i) => `<div class="gutter">${i}:00</div>`).join("");
  const dayCols = dates.map(date => {
    const day = dayFromDate(date);
    const today = isToday(date);
    const laid = layout(eventsOn(day).timed.filter(e => e.end > start && e.start < start + span));
    const blocks = laid.map(e => {
      const top = ((Math.max(e.start, start) - start) / span) * 100;
      const minutes = Math.min(e.end, start + span) - Math.max(e.start, start);
      const height = (Math.max(minutes, 15) / span) * 100;
      const width = 100 / e.cols;
      const left = e.col * width;
      const short = e.end - e.start < 40;
      const guests = !short && attendeeSummary(e.attendees);
      const show = showAsOf(e);
      const mark = show === "busy" ? "" : `<span class="event-show">${show === "oof" ? "OOO" : "Free"}</span>`;
      const join = joinableNow(e);
      const time = `<span class="event-time">${esc(fmt(e.start) + "–" + fmt(e.end))}</span>`;
      const when = short ? "" : join ? `<span class="event-time-row">${time}${joinHtml(join)}</span>` : time;
      const place = !short && e.where ? `<span class="event-where">${esc(e.where)}</span>` : "";
      const notes = short ? "" : meetingNotes(e.notes);
      const body = notes ? `<span class="event-body">${noteHtml(notes)}</span>` : "";
      return `<button class="event ${eventFace(e)}${short ? " compact" : ""}" type="button" data-event="${e.id}" data-kind="timed"
        style="top:${top}%;height:${height}%;left:calc(${left}% + 2px);width:calc(${width}% - 4px)">
        <strong>${esc(e.title)}</strong>${short ? `<span class="event-start">${esc(fmt(e.start))}</span>` : ""}${when}${place}${body}${mark}${short && join ? joinHtml(join) : ""}${guests ? `<span class="event-people">${esc(guests)}</span>` : ""}<span class="event-resize" data-resize aria-hidden="true"></span>
      </button>`;
    }).join("");
    const lines = Array.from({ length: 24 }, (_, i) => `<div class="hour-line" style="top:${(i / 24) * 100}%"></div>`).join("");
    const now = today ? `<div class="now" style="top:${(clockMinutes() - start) / span * 100}%"></div>` : "";
    // The hours outside your working day sit a shade back, and today's
    // column is tinted, so "now" is found without reading the dates.
    const hours = workHours();
    const edge = (minute) => Math.max(0, Math.min(100, (minute - start) / span * 100)).toFixed(3) + "%";
    // The keyboard's place in the grid (#200): one half hour, the grid's tab stop.
    const slot = cursor.day === day
      ? `<div class="slot-cursor" role="gridcell" tabindex="0" aria-selected="true" aria-label="${esc(formatDayLong(day) + ", " + fmt(cursor.minute))}" style="top:${(cursor.minute / span) * 100}%;height:${(30 / span) * 100}%"></div>`
      : "";
    return `<div class="daycol${today ? " today" : ""}" data-slot="time" data-day="${day}" role="gridcell" style="--work-from:${edge(hours.start)};--work-to:${edge(hours.end)}">${lines}${now}${slot}${blocks}</div>`;
  }).join("");
  cal.innerHTML = `
    <div class="cal-sticky">
      <div class="week"><div class="dayhead"></div>${heads}</div>
      <div class="allday">${allGutter}${allCells}</div>
    </div>
    <div class="week timegrid" role="grid" aria-label="${esc(rangeTitle(dates))}"><div class="times">${times}</div>${dayCols}</div>
  `;
  bindCalendarClicks(cal);
  applyHourScale();
}

var ALLDAY_SHOWN = 2;
var MONTH_SHOWN = 2;
var ALLDAY_CHIP_PX = 39;
var allDayOpen = (() => { try { return localStorage.getItem("mailroom-allday-open") === "1"; } catch (e) { return false; } })();

let calTopHour = null;
let calendarPinHour = null;

function clockMinutes() {
  if (!inDesktop()) return 11 * 60 + 20;
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function defaultCalendarHour() {
  return Math.floor(clockMinutes() / 60);
}

function calendarPad(pinHour, hourPx, available) {
  return Math.max(0, pinHour * hourPx + available - 24 * hourPx);
}

function shownHour() {
  const scroll = document.getElementById("cal");
  if (!scroll || !scroll.querySelector(".timegrid")) return null;
  const hour = parseFloat(getComputedStyle(document.querySelector(".calendar")).getPropertyValue("--hour"));
  if (!hour) return null;
  return scroll.scrollTop / hour;
}

// An event's notes end on a whole line (1.9.2, #139). The title, the time,
// the place and the guests already show or hide from the event's height.
// The notes are the only part that can run on. A title is at most two
// lines, so the cut is the last 16px line that fits under that, taken from
// the hour height. A short title leaves a blank line of room rather than
// the paint measuring the row. A note with a rule is not on that grid, so
// that one is measured, and the next paint of the same note reuses the cut.
const NOTE_LINE = 16;
const noteRuleCuts = new Map();

function noteEventPx(block, hourPx) {
  const pct = parseFloat(block.style.height);
  if (!pct || !(hourPx > 0)) return 0;
  return (pct / 100) * hourPx * 24;
}

function plainNoteCut(block, hourPx) {
  const eventPx = noteEventPx(block, hourPx);
  if (eventPx <= 50) return null;
  const inner = eventPx - 7;
  let before = NOTE_LINE * 2 + NOTE_LINE;
  if (block.querySelector(":scope > .event-where")) before += NOTE_LINE;
  let after = 0;
  if (block.querySelector(":scope > .event-show")) after += NOTE_LINE;
  if (eventPx > 66 && block.querySelector(":scope > .event-people")) after += NOTE_LINE;
  const room = inner - before - after - 2 - 1;
  if (room < 8) return 0;
  const lines = Math.floor((room + 0.5) / NOTE_LINE);
  return lines > 0 ? lines * NOTE_LINE : 0;
}

function applyNoteCut(body, cut) {
  if (cut == null) return;
  if (cut === 0) body.style.display = "none";
  else body.style.maxHeight = cut + "px";
}

function measureNoteCut(body) {
  if (getComputedStyle(body).display === "none") return null;
  const block = body.closest(".event");
  const style = getComputedStyle(block);
  const inner = block.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
  let before = 0, after = 0, past = false;
  for (const el of block.children) {
    if (el === body) { past = true; continue; }
    if (el.matches("[data-resize]")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.position === "absolute") continue;
    const h = el.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    if (past) after += h; else before += h;
  }
  const room = inner - before - after - (parseFloat(getComputedStyle(body).marginTop) || 0);
  const top = body.getBoundingClientRect().top;
  const range = document.createRange();
  range.selectNodeContents(body);
  let fit = 0;
  for (const r of range.getClientRects()) {
    const bottom = r.bottom - top;
    if (r.height > 0 && bottom <= room + 0.5 && bottom > fit) fit = bottom;
  }
  return fit >= 8 ? Math.round(fit) : 0;
}

function clampEventNotes(root, hourPx) {
  const scope = root || document.getElementById("cal");
  if (!scope) return;
  const bodies = [...scope.querySelectorAll(".event .event-body")];
  if (!bodies.length) return;
  const rules = [];
  const cuts = new Map();
  let salt = "";
  for (const body of bodies) {
    const block = body.closest(".event");
    if (!body.querySelector(".note-rule")) {
      cuts.set(body, plainNoteCut(block, hourPx));
      continue;
    }
    if (!salt) {
      const grid = scope.querySelector(".timegrid");
      salt = (hourPx || 0).toFixed(3) + "x" + (grid ? grid.clientWidth : 0);
    }
    const key = salt + "\n" + block.style.height + "\n" + block.style.width + "\n" + body.innerHTML;
    const saved = noteRuleCuts.get(block.dataset.event);
    if (saved && saved.key === key) {
      cuts.set(body, saved.cut);
      continue;
    }
    rules.push({ body, block, key });
  }
  rules.forEach(item => { item.body.style.maxHeight = ""; item.body.style.display = ""; });
  rules.forEach(item => {
    const cut = measureNoteCut(item.body);
    noteRuleCuts.set(item.block.dataset.event, { key: item.key, cut });
    cuts.set(item.body, cut);
  });
  bodies.forEach(body => applyNoteCut(body, cuts.get(body)));
}

function applyHourScale() {
  if (view !== "calendar" || calView === "month") return;
  const scroll = document.getElementById("cal");
  const sticky = scroll.querySelector(".cal-sticky");
  if (!sticky) return;
  const available = scroll.clientHeight - sticky.offsetHeight;
  if (available <= 0) return;
  const hour = Math.max(36, available / 12);
  document.querySelector(".calendar").style.setProperty("--hour", hour + "px");
  if (calTopHour == null) calTopHour = defaultCalendarHour();
  if (calendarPinHour == null) calendarPinHour = calTopHour;
  const pin = Math.max(calTopHour, calendarPinHour);
  const pad = calendarPad(pin, hour, available);
  let spacer = scroll.querySelector(".cal-pad");
  if (pad > 0) {
    if (!spacer) {
      spacer = document.createElement("div");
      spacer.className = "cal-pad";
      scroll.appendChild(spacer);
    }
    spacer.style.height = pad + "px";
  } else if (spacer) spacer.remove();
  const maxTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
  scroll.scrollTop = Math.min(calTopHour * hour, maxTop);
  clampEventNotes(scroll, hour);
}

// Side by side only where events overlap. Each run of events that overlap
// one another (directly or through a neighbour) shares its own columns, so
// a meeting alone at 06:00 takes the full width even when two others clash
// at noon. Before, every event on the day was as narrow as the day's
// busiest moment, which hiding a calendar didn't change (2026-11-22).
function layout(items) {
  const sorted = items.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  let group = [];
  let cols = [];
  let groupEnd = -Infinity;
  const close = () => { group.forEach(e => { e.cols = Math.max(1, cols.length); }); group = []; cols = []; };
  sorted.forEach(e => {
    if (e.start >= groupEnd) { close(); groupEnd = -Infinity; }
    let c = cols.findIndex(end => end <= e.start);
    if (c < 0) { c = cols.length; cols.push(e.end); }
    else cols[c] = e.end;
    e.col = c;
    group.push(e);
    groupEnd = Math.max(groupEnd, e.end);
  });
  close();
  return sorted;
}

function findCalendarEvent(id, kind) {
  const source = kind === "all" ? allday : events;
  return source.find(e => e.id === id);
}

function eventWhen(ev, kind) {
  const date = formatDayLong(ev.day);
  if (kind === "all" || ev.start == null) return date + ", all day";
  return date + ", " + fmt(ev.start) + "–" + fmt(ev.end);
}

function applyEventResponse(ev, response) {
  ev.response = response;
  ev.tentative = response === "tentative";
  ev.hidden = response === "declined";
  if (ev.id === "pipeline") rsvp = response;
}

function deleteCalendarEvent(id, kind) {
  const live = findCalendarEvent(id, kind);
  if (eventBusySaving(live)) return;
  if (live && live.live && serverCalendar(live.calendar)) {
    deleteLiveEvent(live);
    return;
  }
  const source = kind === "all" ? allday : events;
  const index = source.findIndex(e => e.id === id);
  if (index < 0) return;
  const title = source[index].title;
  if (source[index].live) dismissedLive.add(String(source[index].id).split("@")[0]);
  source.splice(index, 1);
  toast("Deleted · " + title, { error: false });
  render();
}

function meetingRecipients(ev, all) {
  const own = ownAddresses();
  const seen = new Set();
  const out = [];
  function add(email, name) {
    const trimmed = String(email || "").trim();
    const key = trimmed.toLowerCase();
    if (!key || own.has(key) || seen.has(key)) return;
    seen.add(key);
    out.push({ email: trimmed, name: name || recipientLabel(trimmed) });
  }
  const organizer = ev && ev.organizer;
  const yours = organizer && own.has(String(organizer.email || "").toLowerCase());
  if (!all) {
    if (organizer && !yours) add(organizer.email, organizer.name);
    return out;
  }
  if (organizer) add(organizer.email, organizer.name);
  ((ev && ev.attendees) || []).forEach(person => add(person.email, person.name));
  return out;
}

// ---- Calendar on the server ----

function serverCalendar(calId) {
  const owner = accountForCalendar(calId);
  const acct = owner && accounts[owner[0]];
  return !!(inDesktop() && acct && acct.signedIn && acct.email && calId && !/^cal-/.test(String(calId)));
}

function inRecurringSeries(ev) {
  return !!(ev && ev.live && ev.seriesMasterId && (ev.kind === "occurrence" || ev.kind === "exception"));
}

function chooseSeriesScope(action, title) {
  return chooseDialog(action + " a repeating event", title || "", [
    { value: "this", label: "This event", primary: true },
    { value: "following", label: "This and all following events" },
    { value: "all", label: "All events in the series" }
  ]);
}

function liveDayIso(ev) {
  return isoFromDay(ev.day);
}

async function deleteLiveEvent(ev) {
  const acct = accounts[ev.account];
  if (!acct || !acct.email) return;
  let scope = "this";
  if (inRecurringSeries(ev)) {
    scope = await chooseSeriesScope("Delete", ev.title);
    if (!scope) return;
  }
  const attendees = (ev.attendees || []).length > 0;
  const theirs = !!(ev.organizer && !ev.isOrganizer && !youOrganize(ev));
  const how = theirs ? "decline" : (ev.isOrganizer && attendees ? "cancel" : "delete");
  if (how !== "delete") {
    const sure = await chooseDialog(
      how === "cancel" ? "Cancel this meeting?" : "Decline and remove?",
      how === "cancel" ? "Everyone invited will be told it is cancelled." : "The organiser will be told you declined.",
      [{ value: "yes", label: how === "cancel" ? "Cancel meeting" : "Decline", danger: true }]
    );
    if (sure !== "yes") return;
  }
  const instance = String(ev.eventId || ev.id).split("@")[0];
  // Gone from the calendar at once; back if the server refuses (2026-12-08).
  const master = ev.seriesMasterId;
  const inSeries = e => !!master && (e.seriesMasterId === master || String(e.eventId || "") === master);
  const hidden = hideLiveEvents(e => e.account === ev.account && (
    scope === "this" ? String(e.eventId || e.id).split("@")[0] === instance
      : scope === "all" ? inSeries(e)
        : inSeries(e) && e.day >= ev.day));
  if (view === "calendar") render();
  try {
    if (scope === "this") {
      await tauriInvoke("remove_event", { email: acct.email, eventId: instance, how });
    } else if (scope === "all") {
      await tauriInvoke("remove_event", { email: acct.email, eventId: ev.seriesMasterId, how });
    } else {
      const ended = await tauriInvoke("end_series_before", { email: acct.email, masterId: ev.seriesMasterId, date: liveDayIso(ev) });
      if (!ended) await tauriInvoke("remove_event", { email: acct.email, eventId: ev.seriesMasterId, how });
    }
  } catch (err) {
    hidden.restore();
    if (view === "calendar") render();
    toast(String(err && err.message || err || "The event could not be removed."), { error: true });
    return;
  }
  toast(how === "cancel" ? "Meeting cancelled · " + ev.title : how === "decline" ? "Declined · " + ev.title : "Deleted · " + ev.title, { error: false });
  // Kept hidden until a sync from after the delete, so one already on its
  // way can't bring it back for a moment.
  try { await syncCalendars(ev.account, true); } finally { hidden.done(); }
  if (view === "calendar") render();
}

// ---- Repeat ----
const WEEKDAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NTH_KEYS = ["first", "second", "third", "fourth", "last"];

function dateParts(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const nth = d + 7 > daysInMonth ? 4 : Math.floor((d - 1) / 7);
  return { y, m, d, weekday: date.getDay(), nth, isLast: d + 7 > daysInMonth };
}

function repeatLabels(iso) {
  const p = dateParts(iso);
  const month = new Date(p.y, p.m - 1, 1).toLocaleDateString(undefined, { month: "long" });
  return {
    none: "Does not repeat",
    daily: "Every day",
    weekly: "Every week on " + WEEKDAY_NAMES[p.weekday],
    monthly: "Every month on day " + p.d,
    yearly: "Every year on " + p.d + " " + month,
    custom: "Custom…"
  };
}

function repeatMarkup(iso) {
  const labels = repeatLabels(iso);
  const p = dateParts(iso);
  const days = WEEKDAY_NAMES.map((name, i) => `<button type="button" class="repeat-day" data-repeat-day="${WEEKDAY_KEYS[i]}" aria-pressed="${i === p.weekday}" title="${name}">${name.slice(0, 1)}</button>`).join("");
  return `<div class="event-row repeat-row" id="repeat-row" hidden>
        <span class="event-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 6.2A5 5 0 0 1 12.4 4.6M13 9.8A5 5 0 0 1 3.6 11.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M12.6 2.4v2.4h-2.4M3.4 13.6v-2.4h2.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
        <div class="event-row-body">
          <select name="repeat" id="repeat" aria-label="Repeat">
            ${Object.entries(labels).map(([key, text]) => `<option value="${key}">${esc(text)}</option>`).join("")}
          </select>
          <div class="repeat-custom" id="repeat-custom" hidden>
            <label class="repeat-every">Every <input name="repeatEvery" type="number" min="1" max="99" value="1" aria-label="Repeat every">
              <select name="repeatUnit" aria-label="Unit"><option value="day">day</option><option value="week">week</option><option value="month">month</option><option value="year">year</option></select>
            </label>
            <div class="repeat-days" id="repeat-days" hidden>${days}</div>
            <div class="repeat-month" id="repeat-month" hidden>
              <label><input type="radio" name="repeatMonthly" value="day" checked> On day <span id="repeat-dom">${p.d}</span></label>
              <label><input type="radio" name="repeatMonthly" value="nth"> On the <span id="repeat-nth"></span></label>
            </div>
            <div class="repeat-end">
              <label><input type="radio" name="repeatEnd" value="never" checked> Never ends</label>
              <label><input type="radio" name="repeatEnd" value="date"> Ends on <input name="repeatUntil" type="date" aria-label="Ends on"></label>
              <label><input type="radio" name="repeatEnd" value="count"> Ends after <input name="repeatCount" type="number" min="1" max="999" value="10" aria-label="Number of times"> times</label>
            </div>
          </div>
        </div>
      </div>`;
}

function nthText(iso) {
  const p = dateParts(iso);
  const which = p.isLast && p.nth === 4 ? "last" : NTH_KEYS[Math.min(p.nth, 3)];
  return which + " " + WEEKDAY_NAMES[p.weekday];
}

// The repeat in the form, as a Graph recurrence, or null.
function recurrenceFromForm(form, iso) {
  const choice = form.querySelector("[name=repeat]").value;
  if (choice === "none") return null;
  const p = dateParts(iso);
  const range = { type: "noEnd", startDate: iso };
  if (choice !== "custom") {
    const pattern = {
      daily: { type: "daily", interval: 1 },
      weekly: { type: "weekly", interval: 1, daysOfWeek: [WEEKDAY_KEYS[p.weekday]] },
      monthly: { type: "absoluteMonthly", interval: 1, dayOfMonth: p.d },
      yearly: { type: "absoluteYearly", interval: 1, dayOfMonth: p.d, month: p.m }
    }[choice];
    return { pattern, range };
  }
  const every = Math.max(1, Math.min(99, parseInt(form.querySelector("[name=repeatEvery]").value, 10) || 1));
  const unit = form.querySelector("[name=repeatUnit]").value;
  let pattern;
  if (unit === "day") pattern = { type: "daily", interval: every };
  else if (unit === "week") {
    const days = [...form.querySelectorAll("[data-repeat-day][aria-pressed=true]")].map(b => b.dataset.repeatDay);
    pattern = { type: "weekly", interval: every, daysOfWeek: days.length ? days : [WEEKDAY_KEYS[p.weekday]] };
  } else if (unit === "month") {
    const nth = form.querySelector("[name=repeatMonthly]:checked").value === "nth";
    pattern = nth
      ? { type: "relativeMonthly", interval: every, daysOfWeek: [WEEKDAY_KEYS[p.weekday]], index: p.isLast && p.nth === 4 ? "last" : NTH_KEYS[Math.min(p.nth, 3)] }
      : { type: "absoluteMonthly", interval: every, dayOfMonth: p.d };
  } else pattern = { type: "absoluteYearly", interval: every, dayOfMonth: p.d, month: p.m };
  const end = form.querySelector("[name=repeatEnd]:checked").value;
  if (end === "date") {
    const until = form.querySelector("[name=repeatUntil]").value;
    if (until) Object.assign(range, { type: "endDate", endDate: until });
  } else if (end === "count") {
    const count = Math.max(1, Math.min(999, parseInt(form.querySelector("[name=repeatCount]").value, 10) || 1));
    Object.assign(range, { type: "numbered", numberOfOccurrences: count });
  }
  return { pattern, range };
}

// Show an existing series' repeat in the form.
function recurrenceToForm(form, rec, iso) {
  const select = form.querySelector("[name=repeat]");
  if (!rec || !rec.pattern) { select.value = "none"; return; }
  const pt = rec.pattern, rg = rec.range || {};
  const p = dateParts(iso);
  const plain = (pt.interval || 1) === 1 && (rg.type || "noEnd") === "noEnd";
  const one = (pt.daysOfWeek || []).length === 1 && pt.daysOfWeek[0] === WEEKDAY_KEYS[p.weekday];
  if (plain && pt.type === "daily") select.value = "daily";
  else if (plain && pt.type === "weekly" && one) select.value = "weekly";
  else if (plain && pt.type === "absoluteMonthly" && pt.dayOfMonth === p.d) select.value = "monthly";
  else if (plain && pt.type === "absoluteYearly" && pt.dayOfMonth === p.d && pt.month === p.m) select.value = "yearly";
  else {
    select.value = "custom";
    form.querySelector("[name=repeatEvery]").value = pt.interval || 1;
    const unit = { daily: "day", weekly: "week", absoluteMonthly: "month", relativeMonthly: "month", absoluteYearly: "year", relativeYearly: "year" }[pt.type] || "week";
    form.querySelector("[name=repeatUnit]").value = unit;
    form.querySelectorAll("[data-repeat-day]").forEach(b => b.setAttribute("aria-pressed", (pt.daysOfWeek || []).includes(b.dataset.repeatDay) ? "true" : "false"));
    if (pt.type === "relativeMonthly") form.querySelector('[name=repeatMonthly][value="nth"]').checked = true;
    if (rg.type === "endDate") {
      form.querySelector('[name=repeatEnd][value="date"]').checked = true;
      form.querySelector("[name=repeatUntil]").value = rg.endDate || "";
    } else if (rg.type === "numbered") {
      form.querySelector('[name=repeatEnd][value="count"]').checked = true;
      form.querySelector("[name=repeatCount]").value = rg.numberOfOccurrences || 1;
    }
  }
}

function bindRepeat(form, dateInput) {
  const select = form.querySelector("[name=repeat]");
  const custom = document.getElementById("repeat-custom");
  const unit = form.querySelector("[name=repeatUnit]");
  const days = document.getElementById("repeat-days");
  const month = document.getElementById("repeat-month");
  const paint = () => {
    const iso = dateInput.value;
    const labels = repeatLabels(iso);
    [...select.options].forEach(opt => { opt.textContent = labels[opt.value]; });
    document.getElementById("repeat-dom").textContent = dateParts(iso).d;
    document.getElementById("repeat-nth").textContent = nthText(iso);
    custom.hidden = select.value !== "custom";
    days.hidden = unit.value !== "week";
    month.hidden = unit.value !== "month";
  };
  select.onchange = paint;
  unit.onchange = paint;
  dateInput.addEventListener("change", paint);
  form.querySelectorAll("[data-repeat-day]").forEach(btn => {
    btn.onclick = () => btn.setAttribute("aria-pressed", btn.getAttribute("aria-pressed") === "true" ? "false" : "true");
  });
  paint();
}

// British Columbia, Alberta and Manitoba keep the names Exchange learned in
// November 2026. Other computers send the name the system already uses.
function calendarZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  if (zone === "America/Vancouver") return "Pacific Time (British Columbia)";
  if (zone === "America/Edmonton") return "Mountain Time (Alberta)";
  if (zone === "America/Winnipeg") return "Manitoba";
  return zone;
}

// Local wall-clock times for Graph, in this computer's time zone.
function localStamp(iso, minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return iso + "T" + h + ":" + m + ":00";
}

function nextDayIso(iso) {
  const p = dateParts(iso);
  const next = new Date(p.y, p.m - 1, p.d + 1);
  return next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0") + "-" + String(next.getDate()).padStart(2, "0");
}

// A UTC stamp from Graph as a local day and minutes.
function localFromUtc(stamp, allDay) {
  if (!stamp) return null;
  if (allDay) return { iso: String(stamp).slice(0, 10), minutes: 0 };
  const when = new Date(String(stamp).replace(/\.\d+$/, "") + "Z");
  if (isNaN(when)) return null;
  const iso = when.getFullYear() + "-" + String(when.getMonth() + 1).padStart(2, "0") + "-" + String(when.getDate()).padStart(2, "0");
  return { iso, minutes: when.getHours() * 60 + when.getMinutes() };
}

// The whole of a multi-day event, in the form's terms: first and last day
// (the last inclusive, so an all-day event's exclusive end is a day back)
// and start and end minutes. An end at midnight shows as 24:00 the day
// before. Null when the stamps can't be read.
function eventSpan(seed) {
  if (seed.start == null) {
    const first = dayFromIso(String(seed.spanStart).slice(0, 10));
    const after = dayFromIso(String(seed.spanEnd).slice(0, 10));
    if (first == null || after == null) return null;
    return { day: first, endDay: Math.max(first, after - 1) };
  }
  const a = new Date(seed.spanStart);
  const b = new Date(seed.spanEnd);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  let endDay = dayFromDate(b);
  let end = b.getHours() * 60 + b.getMinutes();
  const day = dayFromDate(a);
  if (end === 0 && endDay > day) { endDay -= 1; end = 24 * 60; }
  return { day, endDay, start: a.getHours() * 60 + a.getMinutes(), end };
}

// "All events in the series" saves to the series, and the form holds the
// occurrence that was opened: its date is not the series' first day, and an
// exception's time is not the series' time. Saved as the form has it, every
// earlier occurrence was cut off (2.9.4). So the series keeps its own start,
// moved by as many days as the date was; the form's times only when they
// were changed; and its own repeat unless that was changed. Null when the
// series can't be moved that way.
function seriesChanges(job, repeatShown) {
  const { form, seed, dayNum, whole, begin, finish } = job;
  const series = seed.series;
  const first = localFromUtc(series.start, series.allDay);
  const last = localFromUtc(series.end, series.allDay);
  const firstDay = first ? dayFromIso(first.iso) : null;
  const lastDay = last ? dayFromIso(last.iso) : null;
  if (firstDay == null || lastDay == null) return null;
  const days = dayNum - seed.day;
  const lastForm = job.endDayNum == null ? dayNum : job.endDayNum;
  const retimed = whole !== !!seed.allDay || lastForm !== dayNum || (!whole && (begin !== seed.start || finish !== seed.end));
  const startIso = isoFromDay(firstDay + days);
  const out = {};
  if (retimed) {
    const endIso = isoFromDay(firstDay + days + lastForm - dayNum);
    out.start = whole ? startIso : localStamp(startIso, begin);
    out.end = whole ? nextDayIso(endIso) : finish >= 24 * 60 ? localStamp(nextDayIso(endIso), 0) : localStamp(endIso, finish);
    out.allDay = whole;
  } else {
    const endIso = isoFromDay(lastDay + days);
    out.start = series.allDay ? startIso : localStamp(startIso, first.minutes);
    out.end = series.allDay ? endIso : localStamp(endIso, last.minutes);
    out.allDay = !!series.allDay;
  }
  // The repeat is compared on the day it opened with, so a new date alone
  // doesn't count as a new repeat.
  const asked = repeatShown ? JSON.stringify(recurrenceFromForm(form, isoFromDay(seed.day))) : seed.repeatOpened;
  if (asked !== seed.repeatOpened) out.recurrence = recurrenceFromForm(form, startIso);
  else if (days) {
    const moved = shiftedRecurrence(series.recurrence, days);
    if (moved === undefined && !repeatShown) return null;
    out.recurrence = moved === undefined ? recurrenceFromForm(form, startIso) : moved;
  }
  return out;
}

async function saveLiveEvent(job) {
  const { form, seed, owner, calId, title, dayNum, whole, begin, finish, people, reply, invite, fail } = job;
  const acct = accounts[owner];
  const iso = isoFromDay(dayNum);
  // The last day the event touches (#71); the same day unless it spans.
  const lastIso = isoFromDay(job.endDayNum == null ? dayNum : job.endDayNum);
  const zone = calendarZone();
  const data = new FormData(form);
  const fields = {
    subject: title,
    location: String(data.get("where") || "").trim(),
    start: whole ? iso : localStamp(iso, begin),
    // 24:00 is written as 00:00 the next day, which Graph and Google take.
    end: whole ? nextDayIso(lastIso) : finish >= 24 * 60 ? localStamp(nextDayIso(lastIso), 0) : localStamp(lastIso, finish),
    timeZone: zone,
    allDay: whole,
    showAs: showAsOf({ showAs: data.get("showas") })
  };
  const editing = !!seed.id;
  if (editing && inRecurringSeries(seed)) {
    // Without the series the form shows neither its repeat nor its first
    // day, and a save to it would write this occurrence's over both. So
    // when it could not be read at open, only this event can be saved.
    const scope = seed.series
      ? await chooseSeriesScope("Save", title)
      : await chooseDialog("Save a repeating event", "The series could not be read, so only this event can be saved. Open the event again to change the series.", [{ value: "this", label: "This event", primary: true }]);
    if (!scope) return;
    seed.scope = scope;
  }
  // An event over several days is shown a day at a time, and the form holds
  // one day of it. Saved as that, a title change would cut a three-day event
  // down to the day that was opened. With its times left alone it keeps its
  // whole length, moved by as many days as the date was.
  // The form holds both ends of a spanning event (#71), so what it says is
  // saved as it is.
  const notes = String(data.get("notes") || "").trim();
  if (!editing || (seed.notesLoaded !== false && notes !== String(seed.notes || "").trim())) fields.notes = notes;
  const emails = list => list.map(p => String(p.email).toLowerCase()).sort().join(",");
  if (!editing ? people.length : emails(people) !== emails(seed.attendees || [])) {
    fields.attendees = people.map(p => ({ email: p.email, name: p.name }));
  }
  const repeatRow = document.getElementById("repeat-row");
  const repeating = repeatRow && !repeatRow.hidden ? recurrenceFromForm(form, iso) : undefined;
  const wholeSeries = editing && seed.scope === "all" ? seriesChanges(job, repeating !== undefined) : null;
  if (editing && seed.scope === "all" && !wholeSeries) return fail("The series could not be moved to that day. Change its repeat as well, or save this event only.");
  const reminderPick = Number(form.querySelector("[name=reminder]").value);
  if (!editing || reminderPick !== seed.reminder) fields.reminder = reminderPick;
  const teamsBox = form.querySelector("[name=teams]");
  if (teamsBox && !document.getElementById("teams-row").hidden && teamsBox.checked) fields.teams = true;
  // Everything the save needs has been read off the form by now, so it
  // closes straight away and the server is asked in the background: waiting
  // for an invite or a Teams link, Save looked as if it did nothing.
  const call = (eventId, calendarId, extra) => tauriInvoke("save_event", {
    email: acct.email,
    eventId: eventId || null,
    calendarId: calendarId || null,
    fields: Object.assign({}, fields, extra || {})
  });
  // A new event shows on the calendar straight away (see addPendingEvent).
  let standIn = null;
  const saved = await saveInBackground({
    busy: editing ? "Saving event…" : "Adding event…",
    failed: "The event wasn't saved",
    closed: () => {
      if (!editing) {
        hiddenCal.delete(calId);
        standIn = addPendingEvent({
          account: owner,
          calendar: calId,
          title,
          where: fields.location,
          notes,
          showAs: fields.showAs,
          response: "",
          tentative: false,
          isOrganizer: true,
          organizer: null,
          attendees: people.map(p => ({ email: p.email, name: p.name, status: "none" }))
        }, dayNum, job.endDayNum, whole, begin, finish);
      }
      const shown = dateFromDay(dayNum);
      calFocus = calView === "month" ? new Date(shown.getFullYear(), shown.getMonth(), 1) : shown;
      setView("calendar");
    },
    undo: () => {
      if (!standIn) return;
      dropPendingEvent(standIn);
      if (view === "calendar") render();
    }
  }, async () => {
    if (!editing) {
      await call(null, calId, repeating ? { recurrence: repeating } : {});
    } else if (seed.scope === "all") {
      await call(seed.seriesMasterId, null, wholeSeries);
    } else if (seed.scope === "following") {
      const ended = await tauriInvoke("end_series_before", { email: acct.email, masterId: seed.seriesMasterId, date: isoFromDay(seed.day) });
      if (ended) {
        // The rest of the series becomes a new series from this date.
        const all = Object.assign({}, fields, { attendees: people.map(p => ({ email: p.email, name: p.name })) });
        // The new series needs the whole notes, not the preview the editor had.
        if (seed.notesLoaded === false) all.notes = await tauriInvoke("event_notes", { email: acct.email, eventId: String(seed.eventId || seed.id).split("@")[0] });
        else all.notes = notes;
        await tauriInvoke("save_event", { email: acct.email, eventId: null, calendarId: calId, fields: Object.assign(all, repeating ? { recurrence: repeating } : {}) });
      } else {
        await call(seed.seriesMasterId, null, { recurrence: repeating === undefined ? null : repeating });
      }
    } else {
      const id = String(seed.eventId || seed.id).split("@")[0];
      const extra = !seed.seriesMasterId && repeating !== undefined && repeating ? { recurrence: repeating } : {};
      await call(id, null, extra);
    }
    if (invite && reply && reply !== (seed.response || "")) {
      await answerLiveMeeting(owner, String(seed.eventId || seed.id).split("@")[0], reply, title);
    }
  }, fail);
  if (!saved) return;
  if (standIn) pendingEntries(standIn).forEach(e => { e.pendingSaved = Date.now(); });
  toast(editing ? "Event updated" : "Event added");
  await syncCalendars(owner, true);
  if (view === "calendar") render();
}

function youOrganize(ev) {
  if (!ev || !ev.organizer || !ev.organizer.email) return true;
  return ownAddresses().has(String(ev.organizer.email).toLowerCase());
}

function openMeetingMail(ev, kind, mode) {
  const people = mode === "forward" ? [] : meetingRecipients(ev, mode === "all");
  const to = people.map(person => person.email).join("; ");
  const lines = ["<strong>" + esc(ev.title) + "</strong>", esc(eventWhen(ev, kind))];
  if (ev.where) lines.push(esc(ev.where));
  if (ev.organizer && ev.organizer.name && !youOrganize(ev)) lines.push("Organizer: " + esc(ev.organizer.name));
  const fromId = calendarAccountVisible(ev.account) ? ev.account : defaultAccountId();
  const bodyHtml = "<p><br></p><p>" + lines.join("<br>") + "</p>";
  const prefix = mode === "forward" ? "FW: " : "RE: ";
  // The same compose window as a popped-out message, so the calendar stays
  // where it was and the form is the one used everywhere else.
  closePop();
  return openPopWindow({ kind: "new", msgId: "", from: fromId, to, cc: "", bcc: "", subject: prefix + ev.title, bodyHtml, attachments: [] });
}

// Forward sends the meeting itself, as Outlook does (2026-12-13): an email
// about it carried no invitation and no join link. Microsoft forwards the
// invitation and tells the organiser; Google has no forward, so the person
// is added as a guest and Google sends its invitation. Events Mailroom keeps
// only here (no server copy) still go as an email.
function forwardEvent(ev, kind) {
  const eventId = ev && ev.live ? String(ev.eventId || ev.id || "").split("@")[0] : "";
  const acct = eventId ? accounts[ev.account] : null;
  if (!acct || !acct.email) return openMeetingMail(ev, kind, "forward");
  return forwardMeetingDialog(ev, kind, acct, eventId);
}

function forwardMeetingNote(ev, google) {
  const organiser = ev.organizer && !youOrganize(ev) ? (ev.organizer.name || ev.organizer.email || "The organiser") : "";
  if (google) return "They're added as guests, and Google sends them the invitation." + (organiser ? " " + organiser + " can see who's invited." : "");
  return "They get the invitation, with its join link." + (organiser ? " " + organiser + " is told you forwarded it." : "");
}

function forwardMeetingDialog(ev, kind, acct, eventId) {
  const google = isGoogleAccount(ev.account);
  const layer = document.createElement("div");
  layer.id = "choose-layer";
  layer.innerHTML = `
    <div class="backdrop dim" data-choose-dismiss></div>
    <form class="dialog choose-dialog forward-meeting-dialog" role="dialog" aria-modal="true" aria-label="Forward meeting">
      <h2>Forward meeting</h2>
      <p class="dialog-note"><b>${esc(ev.title)}</b> · ${esc(eventWhen(ev, kind))}</p>
      <label class="field">To<span class="suggest-wrap"><input id="fwd-meeting-to" autocomplete="off" spellcheck="false" placeholder="Name or email"><div class="suggest" id="fwd-meeting-suggest" hidden></div></span></label>
      ${google ? "" : `<label class="field">Message<textarea id="fwd-meeting-comment" rows="3" placeholder="Optional"></textarea></label>`}
      <p class="field-hint">${esc(forwardMeetingNote(ev, google))}</p>
      <p class="field-hint error" id="fwd-meeting-error" hidden></p>
      <div class="dialog-actions"><button class="ghost" type="button" data-choose-dismiss>Cancel</button><button class="primary" type="submit" id="fwd-meeting-send">Forward</button></div>
    </form>`;
  document.body.appendChild(layer);
  const toInput = layer.querySelector("#fwd-meeting-to");
  const error = layer.querySelector("#fwd-meeting-error");
  const sendBtn = layer.querySelector("#fwd-meeting-send");
  bindRecipientSuggest(toInput, layer.querySelector("#fwd-meeting-suggest"), () => {});
  const close = () => { document.removeEventListener("keydown", onKey, true); layer.remove(); };
  function onKey(e) {
    if (e.key !== "Escape") return;
    const box = layer.querySelector("#fwd-meeting-suggest");
    if (box && !box.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }
  document.addEventListener("keydown", onKey, true);
  layer.addEventListener("click", e => { if (e.target.closest("[data-choose-dismiss]") && !sendBtn.disabled) close(); });
  layer.querySelector("form").addEventListener("submit", async e => {
    e.preventDefault();
    const to = addressList(toInput.value);
    if (!to.length) { toInput.setAttribute("aria-invalid", "true"); toInput.focus(); return; }
    const comment = google ? "" : (layer.querySelector("#fwd-meeting-comment").value || "");
    sendBtn.disabled = true;
    sendBtn.textContent = "Forwarding…";
    error.hidden = true;
    try {
      await tauriInvoke("forward_meeting", { email: acct.email, eventId, to, comment });
    } catch (err) {
      error.textContent = String(err && err.message || err || "The meeting was not forwarded.");
      error.hidden = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Forward";
      return;
    }
    close();
    toast("Forwarded · " + (ev.title || "Meeting") + " to " + to.map(recipientLabel).join(", "), { error: false });
    if (google) syncCalendars(ev.account, view === "calendar").then(() => { if (view === "calendar") render(); }).catch(() => {});
  });
  toInput.focus();
}

function attendeeStatusLabel(status) {
  return { accepted: "Accepted", tentative: "Tentative", declined: "Declined" }[status] || "No response";
}

function attendeeSummary(list) {
  if (!list || !list.length) return "";
  const order = ["accepted", "tentative", "declined", "none"];
  const word = { accepted: "accepted", tentative: "tentative", declined: "declined", none: "no response" };
  const counts = {};
  list.forEach(person => {
    const key = order.includes(person.status) ? person.status : "none";
    counts[key] = (counts[key] || 0) + 1;
  });
  return order.filter(key => counts[key]).map(key => counts[key] + " " + word[key]).join(", ");
}

function mergeAttendees(previous, next) {
  const prior = new Map((previous || []).map(person => [String(person.email || "").toLowerCase(), person.status]));
  return next.map(person => {
    const email = String(person.email || "").trim();
    const status = prior.get(email.toLowerCase());
    return {
      email,
      name: person.name || recipientLabel(email),
      status: ["accepted", "tentative", "declined", "none"].includes(status) ? status : (person.status || "none")
    };
  });
}

async function openEventEditor(id, kind) {
  const ev = findCalendarEvent(id, kind);
  if (!ev || eventBusySaving(ev)) return;
  // The grid kept the short preview. The editor needs the letter, and a
  // save sends whatever notes it was given, so load them first. When they
  // can't be read the editor shows what there is and never saves it: the
  // preview would be written over the whole text.
  ev.notesWhole = false;
  const notesLoaded = await loadEventNotes(ev);
  const options = {};
  // How it repeats is shown in the editor. Whether a save changes this event
  // or the series is asked when you save, not before you have changed anything (#291).
  if (inRecurringSeries(ev)) {
    try {
      options.series = await tauriInvoke("event_series", { email: accounts[ev.account].email, masterId: ev.seriesMasterId });
    } catch (err) {}
  }
  openEventForm({
    id: ev.id,
    calendar: ev.calendar,
    title: ev.title,
    where: ev.where || "",
    notes: ev.notes || "",
    notesLoaded,
    day: ev.day,
    start: ev.start,
    end: ev.end,
    // The whole event's ends, for one over several days (#71). Without them
    // the editor only saw the day that was clicked.
    spanStart: ev.spanStart || "",
    spanEnd: ev.spanEnd || "",
    allDay: kind === "all" || ev.start == null,
    showAs: ev.showAs,
    response: ev.response || "",
    tentative: !!ev.tentative,
    hidden: !!ev.hidden,
    organizer: ev.organizer || null,
    live: !!ev.live,
    account: ev.account,
    eventId: ev.eventId || "",
    kind: ev.kind || "",
    seriesMasterId: ev.seriesMasterId || "",
    isOrganizer: !!ev.isOrganizer,
    reminder: Number.isInteger(ev.reminder) ? ev.reminder : -1,
    joinUrl: ev.joinUrl || "",
    scope: options && options.scope,
    series: options && options.series,
    attendees: (ev.attendees || []).map(person => ({ email: person.email, name: person.name, status: person.status || "none" }))
  });
}

// ---- Share availability (#120), as Outlook's RM580444 does: pick free
// times from your own calendar and put them in the message as a short
// list that names the time zone. Busy time comes from the sending
// account's events (not free, not declined), loaded here if this window
// has not got them yet. No booking link: a reply naming a time turns into
// an invite with Reply with meeting.
const WORK_HOUR_CHOICES = Array.from({ length: 33 }, (_, i) => 360 + i * 30); // 6:00 to 22:00

function workHours() {
  const read = (key, fallback) => {
    try { const n = Number(localStorage.getItem(key)); return WORK_HOUR_CHOICES.includes(n) ? n : fallback; } catch (e) { return fallback; }
  };
  const start = read("mailroom-work-start", 540);
  const end = read("mailroom-work-end", 1020);
  return end > start ? { start, end } : { start: 540, end: 1020 };
}

function clockLabel(mins) {
  const d = new Date(2026, 0, 1, 0, mins);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function availabilityDays(count) {
  const hours = workHours();
  const now = new Date();
  const days = [];
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Today counts while there is still an hour of the working day left.
  if (now.getHours() * 60 + now.getMinutes() > hours.end - 60) d = addDays(d, 1);
  while (days.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) days.push(d);
    d = addDays(d, 1);
  }
  return days;
}

// Busy half hours of one account, keyed "day|minute".
function busySlots(accountId, days, hours) {
  const busy = new Set();
  const counts = ev => ev.account === accountId && !ev.hidden && ev.response !== "declined" && showAsOf(ev) !== "free";
  const dayKeys = days.map(d => dayFromDate(d));
  allday.forEach(ev => {
    if (!counts(ev) || !dayKeys.includes(ev.day)) return;
    for (let m = hours.start; m < hours.end; m += 30) busy.add(ev.day + "|" + m);
  });
  events.forEach(ev => {
    if (!counts(ev) || ev.start == null || !dayKeys.includes(ev.day)) return;
    for (let m = hours.start; m < hours.end; m += 30) {
      if (ev.start < m + 30 && ev.end > m) busy.add(ev.day + "|" + m);
    }
  });
  return busy;
}

// Picked half hours as one line a day: "Tuesday 25 November: 10:00 to 11:00, 14:30 to 15:00".
function availabilityHtml(picked, days) {
  const lines = [];
  days.forEach(date => {
    const day = dayFromDate(date);
    const mins = [...picked].filter(key => Number(key.split("|")[0]) === day).map(key => Number(key.split("|")[1])).sort((a, b) => a - b);
    if (!mins.length) return;
    const spans = [];
    mins.forEach(m => {
      const last = spans[spans.length - 1];
      if (last && last[1] === m) last[1] = m + 30;
      else spans.push([m, m + 30]);
    });
    const name = date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
    lines.push(`<li><b>${esc(name)}</b>: ${spans.map(([a, b]) => esc(clockLabel(a)) + " to " + esc(clockLabel(b))).join(", ")}</li>`);
  });
  if (!lines.length) return "";
  const zone = new Intl.DateTimeFormat(undefined, { timeZoneName: "long" }).formatToParts(days[0]).find(part => part.type === "timeZoneName");
  const zoneText = zone ? zone.value : calendarZone();
  return `<p>Here are some times I'm free (${esc(zoneText)}):</p><ul>${lines.join("")}</ul><p></p>`;
}

async function availabilityDialog(accountId) {
  const acct = accounts[accountId];
  const days = availabilityDays(5);
  const hours = workHours();
  if (acct && acct.signedIn && inDesktop()) {
    const first = days[0];
    const last = addDays(days[days.length - 1], 1);
    const mark = calendarSynced.get(accountId);
    if (!mark || new Date(mark.start) > first || new Date(mark.end) < last) await syncCalendars(accountId, false);
  }
  const busy = busySlots(accountId, days, hours);
  const now = new Date();
  const todayKey = dayFromDate(now);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const slots = [];
  for (let m = hours.start; m < hours.end; m += 30) slots.push(m);
  const cellState = (day, m) => (day < todayKey || (day === todayKey && m < nowMins)) ? "past" : busy.has(day + "|" + m) ? "busy" : "free";
  return new Promise(resolve => {
    const picked = new Set();
    const layer = document.createElement("div");
    layer.id = "choose-layer";
    const head = days.map(d => `<th scope="col">${esc(d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }))}</th>`).join("");
    const body = slots.map(m => `<tr><th scope="row">${m % 60 === 0 ? esc(clockLabel(m)) : ""}</th>${days.map(d => {
      const day = dayFromDate(d);
      const state = cellState(day, m);
      const label = d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + ", " + clockLabel(m) + (state === "busy" ? ", busy" : state === "past" ? ", past" : "");
      return `<td><button type="button" class="avail-cell ${state}" data-avail="${day}|${m}" aria-pressed="false" aria-label="${esc(label)}"${state === "free" ? "" : " disabled"}></button></td>`;
    }).join("")}</tr>`).join("");
    layer.innerHTML = `
      <div class="backdrop dim" data-avail-dismiss></div>
      <form class="dialog avail-dialog" role="dialog" aria-modal="true" aria-label="Share availability" novalidate>
        <h2>Share availability</h2>
        <p class="field-hint">Pick the times to offer${acct ? " from " + esc(acct.name) + "'s calendar" : ""}. Shaded times are busy. Working hours are set in Settings &gt; Calendar.</p>
        <div class="avail-grid-wrap"><table class="avail-grid"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table></div>
        <div class="dialog-actions">
          <button class="ghost avail-all" type="button" data-avail-all>All free times</button>
          <span class="avail-count" aria-live="polite"></span>
          <button class="ghost" type="button" data-avail-dismiss>Cancel</button>
          <button class="primary" type="submit" disabled>Insert</button>
        </div>
      </form>`;
    document.body.appendChild(layer);
    const form = layer.querySelector("form");
    const insert = form.querySelector("button[type=submit]");
    const count = form.querySelector(".avail-count");
    const paint = () => {
      form.querySelectorAll("[data-avail]").forEach(btn => {
        const on = picked.has(btn.dataset.avail);
        btn.classList.toggle("picked", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      insert.disabled = !picked.size;
      count.textContent = picked.size ? (picked.size / 2) + (picked.size === 2 ? " hour" : " hours") + " picked" : "";
    };
    const done = value => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerup", onUp);
      layer.remove();
      resolve(value);
    };
    function onKey(ev) {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      done(null);
    }
    function onUp() { dragging = null; }
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerup", onUp);
    // Press and drag across free times to pick or unpick several at once.
    let dragging = null;
    const touch = btn => {
      if (!btn || btn.disabled) return;
      if (dragging === "add") picked.add(btn.dataset.avail);
      else picked.delete(btn.dataset.avail);
      paint();
    };
    form.addEventListener("pointerdown", ev => {
      const btn = ev.target.closest("[data-avail]");
      if (!btn || btn.disabled) return;
      ev.preventDefault();
      dragging = picked.has(btn.dataset.avail) ? "remove" : "add";
      touch(btn);
    });
    form.addEventListener("pointerover", ev => { if (dragging) touch(ev.target.closest("[data-avail]")); });
    form.addEventListener("keydown", ev => {
      const btn = ev.target.closest && ev.target.closest("[data-avail]");
      if (!btn || (ev.key !== " " && ev.key !== "Enter")) return;
      ev.preventDefault();
      dragging = picked.has(btn.dataset.avail) ? "remove" : "add";
      touch(btn);
      dragging = null;
    });
    layer.addEventListener("click", ev => {
      if (ev.target.closest("[data-avail-all]")) {
        form.querySelectorAll("[data-avail]:not([disabled])").forEach(btn => picked.add(btn.dataset.avail));
        paint();
        return;
      }
      if (ev.target.closest("[data-avail-dismiss]")) done(null);
    });
    form.onsubmit = ev => {
      ev.preventDefault();
      if (!picked.size) return;
      done(availabilityHtml(picked, days));
    };
    const first = form.querySelector("[data-avail]:not([disabled])");
    if (first) first.focus();
  });
}

// ---- Calendar search on the server (2.0, #138) ----
// The loaded range is searched as you type; after a pause each signed-in
// account's server is asked too, over three years (a year back, two ahead),
// and its matches are listed under the local ones. A new keystroke drops
// answers to the old text.
const SERVER_EVENT_WAIT = 350;
let serverEventSearch = { q: "", token: 0, loading: false, items: [], timer: 0 };

function serverEventRange() {
  const now = Date.now();
  return { start: new Date(now - 365 * 86400000).toISOString().replace(/\.\d+Z$/, "Z"), end: new Date(now + 730 * 86400000).toISOString().replace(/\.\d+Z$/, "Z") };
}

// What was typed, as words. An event matches when it has them all, in any
// order and any part of it: "ana lakeside" finds a meeting there with Ana.
function searchWords(q) {
  const text = String(q || "").trim().toLowerCase();
  return text.length < 2 ? [] : [...new Set(text.split(/\s+/))];
}

function hasWords(text, words) {
  const low = String(text || "").toLowerCase();
  return words.every(word => low.includes(word));
}

// The words can be in the title, the place, the people or the notes.
function eventHasWords(ev, words) {
  const text = (person) => (person && typeof person === "object" ? [person.name, person.email].filter(Boolean).join(" ") : String(person || ""));
  return hasWords([ev.title, ev.where, text(ev.organizer), ...(ev.attendees || []).map(text), ev.notes].filter(Boolean).join(" "), words);
}

// Escaped, with the words in <mark>. A single letter is not worth marking.
function markWords(text, words) {
  const marked = words.filter(word => word.length > 1).sort((a, b) => b.length - a.length).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!marked.length) return esc(text);
  return String(text || "").split(new RegExp("(" + marked.join("|") + ")", "gi")).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join("");
}

// Why an event is listed when its title and place don't say: the people in it
// who match, or the notes around the first match.
function matchReason(ev, words) {
  const missing = words.filter(word => !hasWords((ev.title || "") + " " + (ev.where || ""), [word]));
  if (!missing.length) return "";
  const hit = (text) => missing.some(word => hasWords(text, [word]));
  const people = [];
  [ev.organizer].concat(ev.attendees || []).forEach(person => {
    if (!person) return;
    const name = person.name || person.email || "";
    const shown = hit(name) ? name : hit(person.email) ? person.email : "";
    if (shown && !people.includes(shown)) people.push(shown);
  });
  if (people.length) return "With " + people.slice(0, 3).join(", ") + (people.length > 3 ? " and " + (people.length - 3) + " more" : "");
  const notes = String(ev.notes || "").replace(/\s+/g, " ").trim();
  const at = Math.min(...missing.map(word => notes.toLowerCase().indexOf(word)).filter(i => i >= 0));
  if (!Number.isFinite(at)) return "";
  // Start at a word, a little before the match.
  const from = at < 30 ? 0 : notes.indexOf(" ", at - 25) + 1 || at;
  const start = from > at ? at : from;
  return (start ? "…" : "") + notes.slice(start, start + 120) + (notes.length > start + 120 ? "…" : "");
}

function eventHitHtml(attr, ev, when, words) {
  const why = matchReason(ev, words);
  return `<button type="button" ${attr}><span>${markWords(ev.title || "(No title)", words)}</span><small>${esc(when)}</small>`
    + (ev.where ? `<small>${markWords(ev.where, words)}</small>` : "")
    + (why ? `<small class="suggest-why">${markWords(why, words)}</small>` : "") + `</button>`;
}

function serverEventFrom(accountId, item) {
  if (!item || !item.id) return null;
  return {
    account: accountId,
    eventId: String(item.id),
    title: item.title || "(No title)",
    where: item.location || "",
    notes: item.notes || "",
    organizer: item.organizerEmail ? { name: item.organizerName || "", email: item.organizerEmail } : null,
    attendees: Array.isArray(item.attendees) ? item.attendees : [],
    start: String(item.start || ""),
    end: String(item.end || ""),
    allDay: !!item.allDay,
    calendar: item.calendarId || "",
    showAs: item.showAs || "",
    tentative: item.response === "tentative" || item.showAs === "tentative",
    seriesMasterId: item.seriesMasterId || "",
    repeats: item.kind === "occurrence" || item.kind === "seriesMaster" || !!item.seriesMasterId
  };
}

function serverEventWhen(found) {
  if (found.allDay) {
    const day = dayFromIso(found.start.slice(0, 10));
    return day == null ? "" : formatDayLong(day);
  }
  const at = new Date(found.start);
  if (Number.isNaN(at.getTime())) return "";
  return formatDayLong(dayFromDate(at)) + ", " + fmt(at.getHours() * 60 + at.getMinutes());
}

function queueServerEventSearch(q) {
  const text = String(q || "").trim();
  clearTimeout(serverEventSearch.timer);
  const token = ++serverEventSearch.token;
  if (text.length < 2 || !inDesktop()) {
    serverEventSearch = Object.assign(serverEventSearch, { q: text, loading: false, items: [] });
    return;
  }
  if (serverEventSearch.q === text && !serverEventSearch.loading) return;
  serverEventSearch = Object.assign(serverEventSearch, { q: text, loading: true, items: [] });
  serverEventSearch.timer = setTimeout(async () => {
    const range = serverEventRange();
    const ids = Object.keys(accounts).filter(id => accounts[id] && accounts[id].signedIn && calendarAccountVisible(id));
    const found = [];
    await Promise.all(ids.map(async id => {
      try {
        const items = await tauriInvoke("search_events", { email: accounts[id].email, text, start: range.start, end: range.end });
        (items || []).forEach(item => { const hit = serverEventFrom(id, item); if (hit) found.push(hit); });
      } catch (err) {}
    }));
    if (token !== serverEventSearch.token) return;
    const at = (hit) => { const d = new Date(hit.allDay ? hit.start.slice(0, 10) + "T00:00:00" : hit.start).getTime(); return Number.isNaN(d) ? 0 : d; };
    const soon = Date.now() - 86400000;
    found.sort((a, b) => {
      const ua = at(a) >= soon, ub = at(b) >= soon;
      if (ua !== ub) return ua ? -1 : 1;
      return ua ? at(a) - at(b) : at(b) - at(a);
    });
    serverEventSearch.loading = false;
    serverEventSearch.items = found;
    const box = document.getElementById("q-suggest");
    const now = (document.getElementById("q").value || "").trim();
    if (box && now === text) paintSearchSuggest(true);
  }, SERVER_EVENT_WAIT);
}

function paintEventSuggest(box, q, fromServer, prefixHtml, commands) {
  const local = searchEvents(q, 8);
  if (!fromServer) queueServerEventSearch(q);
  const localIds = new Set(local.map(ev => String(ev.eventId || ev.id).split("@")[0]));
  const seenSeries = new Set();
  const server = serverEventSearch.q === q.trim() ? serverEventSearch.items.filter(hit => {
    if (localIds.has(hit.eventId)) return false;
    // A repeating event once, at its nearest date.
    const key = hit.repeats ? hit.account + "|" + hit.title : hit.eventId;
    if (seenSeries.has(key)) return false;
    seenSeries.add(key);
    return true;
  }).slice(0, 8) : [];
  const words = searchWords(q);
  const localHtml = local.map(ev => eventHitHtml(`data-suggest-event="${esc(ev.id)}"`, ev, eventWhen(ev, ev.start == null ? "all" : "timed"), words)).join("");
  const serverHtml = server.map((hit, i) => eventHitHtml(`data-suggest-server="${i}"`, hit, serverEventWhen(hit) + (hit.repeats ? " · repeats" : ""), words)).join("");
  const searching = serverEventSearch.loading && serverEventSearch.q === q.trim() && q.trim().length >= 2;
  let html = localHtml;
  if (serverHtml) html += `<p class="suggest-head">More on the server</p>` + serverHtml;
  else if (searching) html += `<p class="suggest-none suggest-wait">Searching the server…</p>`;
  else if (!localHtml && q.trim().length >= 2) html += `<p class="suggest-none">No events match.</p>`;
  if (q.trim().length >= 2) html += `<button type="button" class="suggest-mail" data-suggest-mail>Search mail for “${esc(q.trim())}”</button>`;
  box.innerHTML = (prefixHtml || "") + html;
  box.hidden = !box.textContent.trim();
  box.querySelectorAll("button").forEach(btn => btn.addEventListener("mousedown", (e) => e.preventDefault()));
  (commands || []).forEach((item, i) => {
    const btn = box.querySelector('[data-command="' + i + '"]');
    if (!btn) return;
    btn.onclick = () => {
      commandKeys = false;
      box.hidden = true;
      item.run();
    };
  });
  // The results pane, when it is open, keeps its own text in the box.
  const done = () => { box.hidden = true; document.getElementById("q").value = eventResults.q; queueServerEventSearch(""); };
  box.querySelectorAll("[data-suggest-event]").forEach(btn => {
    btn.onclick = () => { done(); openFoundEvent(btn.dataset.suggestEvent); };
  });
  box.querySelectorAll("[data-suggest-server]").forEach(btn => {
    const hit = server[Number(btn.dataset.suggestServer)];
    btn.onclick = () => { done(); openServerEvent(hit); };
  });
  const mail = box.querySelector("[data-suggest-mail]");
  if (mail) mail.onclick = () => { const text = q.trim(); done(); searchMailFor(text); };
}

// A server match opens on its day: the calendar moves there, syncs that
// range, and the event opens once it is loaded.
async function openServerEvent(hit) {
  if (!hit) return;
  // A series can be found as a whole: its first occurrence on that day opens.
  const loaded = () => {
    const mine = events.concat(allday).filter(e => e.account === hit.account);
    return mine.find(e => String(e.eventId || "") === hit.eventId) || mine.find(e => e.seriesMasterId === hit.eventId);
  };
  if (accounts[hit.account] && !calendarAccountVisible(hit.account)) {
    calendarBoth = false;
    rememberCalendarBoth();
    activeProfile = accountProfile(hit.account);
    rememberActiveProfile();
  }
  const at = hit.allDay ? dateFromDay(dayFromIso(hit.start.slice(0, 10))) : new Date(hit.start);
  if (Number.isNaN(at.getTime())) return;
  focusCalendarOn(at);
  setView("calendar");
  let ev = loaded();
  for (let tries = 0; !ev && tries < 3; tries++) {
    await syncCalendars(hit.account, true);
    ev = loaded();
  }
  if (ev) openEventEditor(ev.id, ev.start == null ? "all" : "timed");
  else toast("“" + hit.title + "” could not be opened.", { error: true });
}

// ---- The results pane (2.3.3) ----
// Enter in the search box lists every match beside the calendar, by date, and
// opening one leaves the list there. The events on this computer show at
// once and the server's join them. A repeating event is listed once, at its
// nearest date.
const eventResults = { q: "", token: 0, asked: "", loading: false, failed: [], items: [], active: "", anchored: null, before: 0, after: 0 };

function openEventResults(q) {
  const text = String(q || "").trim();
  if (searchWords(text).length === 0) return toast("Type at least two letters.");
  queueServerEventSearch("");
  const box = document.getElementById("q-suggest");
  if (box) { box.hidden = true; box.innerHTML = ""; }
  Object.assign(eventResults, { q: text, asked: "", items: [], failed: [], active: "", anchored: null, before: RESULTS_BATCH, after: RESULTS_BATCH });
  document.getElementById("cal-results").innerHTML = "";
  paintEventResults();
}

function closeEventResults() {
  if (!eventResults.q) return;
  Object.assign(eventResults, { q: "", asked: "", loading: false, items: [], failed: [], active: "", anchored: null });
  eventResults.token++;
  document.getElementById("q").value = view === "calendar" ? "" : query;
  paintEventResults();
}

async function askForEventResults(ids) {
  const token = ++eventResults.token;
  const text = eventResults.q;
  Object.assign(eventResults, { loading: ids.length > 0, items: [], failed: [] });
  if (!ids.length) return;
  const range = serverEventRange();
  await Promise.all(ids.map(async id => {
    let found = [];
    let failed = false;
    try {
      found = await tauriInvoke("search_events", { email: accounts[id].email, text, start: range.start, end: range.end, full: true });
    } catch (err) { failed = true; }
    if (token !== eventResults.token) return;
    if (failed) eventResults.failed.push(id);
    (found || []).forEach(item => { const hit = serverEventFrom(id, item); if (hit) eventResults.items.push(hit); });
  }));
  if (token !== eventResults.token) return;
  eventResults.loading = false;
  paintEventResults();
}

// One row for an event, loaded or from the server.
function eventResultRow(ev, hit) {
  const base = String(ev.eventId || ev.id).split("@")[0];
  const day = (iso) => dayFromIso(String(iso).slice(0, 10));
  const allDay = hit ? hit.allDay : ev.start == null;
  let from, to;
  if (allDay) {
    const first = hit ? day(hit.start) : ev.spanStart ? day(ev.spanStart) : ev.day;
    const after = hit ? day(hit.end) : ev.spanEnd ? day(ev.spanEnd) : ev.day + 1;
    if (first == null) return null;
    from = dateFromDay(first);
    to = dateFromDay(Math.max(first, (after == null ? first + 1 : after) - 1));
  } else if (hit || ev.spanStart) {
    from = new Date(hit ? hit.start : ev.spanStart);
    to = new Date(hit ? hit.end : ev.spanEnd);
    if (Number.isNaN(to.getTime())) to = from;
  } else {
    from = dateFromDay(ev.day);
    from.setHours(0, ev.start);
    to = dateFromDay(ev.day);
    to.setHours(0, ev.end);
  }
  if (Number.isNaN(from.getTime())) return null;
  const time = (d) => fmt(d.getHours() * 60 + d.getMinutes());
  const [first, last] = [dayFromDate(from), dayFromDate(to)];
  // Ending at midnight is the end of that day, not the start of the next.
  const within = first === last || (!allDay && last === first + 1 && time(to) === "00:00");
  const when = allDay ? (first === last ? "All day" : "All day, until " + formatDayLong(last))
    : within ? time(from) + (to > from ? "–" + (first === last ? time(to) : "24:00") : "")
      : time(from) + " until " + formatDayLong(last) + ", " + time(to);
  const series = ev.seriesMasterId || (ev.repeats ? base : "");
  return { ev, hit, from, last, when, repeats: !!series, key: ev.account + "|" + base, series: ev.account + "|" + (series || base) + "|" + ev.title, id: ev.id };
}

function eventResultRows() {
  const words = searchWords(eventResults.q);
  const mine = events.concat(allday).filter(ev => ev && (!ev.account || calendarAccountVisible(ev.account)));
  // An event the server found is shown as loaded, when it is: the server
  // also reads what is not kept here, such as the end of long notes.
  const known = new Map(mine.map(ev => [ev.account + "|" + ev.eventId, ev]));
  const rows = mine.filter(ev => !ev.hidden && eventHasWords(ev, words)).map(ev => eventResultRow(ev, null))
    .concat(eventResults.items.filter(hit => calendarAccountVisible(hit.account) && !dismissedLive.has(hit.eventId)).map(hit => {
      const ev = known.get(hit.account + "|" + hit.eventId);
      return !ev ? eventResultRow(hit, hit) : ev.hidden ? null : eventResultRow(ev, null);
    }))
    .filter(Boolean);
  const today = dayFromDate(todayDate());
  const far = (row) => { const d = dayFromDate(row.from) - today; return d >= 0 ? d : 1e6 - d; };
  const one = new Map();
  rows.forEach(row => {
    const had = one.get(row.series);
    if (!had || far(row) < far(had) || (far(row) === far(had) && row.from < had.from)) one.set(row.series, row);
  });
  return [...one.values()].sort((a, b) => a.from - b.from || (a.ev.title || "").localeCompare(b.ev.title || ""));
}

function eventResultHtml(row, i, newDay, words) {
  const { ev, from } = row;
  const host = ev.organizer && (ev.organizer.name || ev.organizer.email) || "";
  const reason = matchReason(ev, words);
  const why = reason === "With " + host ? "" : reason;
  return `<button type="button" class="result" data-result="${i}" data-key="${esc(row.key)}"${row.key === eventResults.active ? ' aria-current="true"' : ""} aria-label="${esc([ev.title || "(No title)", formatDayLong(dayFromDate(from)) + " " + from.getFullYear(), row.when, ev.where].filter(Boolean).join(", "))}">
    <span class="result-day${isToday(from) ? " today" : ""}">${newDay ? `<b>${from.getDate()}</b><small>${dowLong[from.getDay()].slice(0, 3)}</small>` : ""}</span>
    <span class="chip result-bar ${eventFace(ev)}" aria-hidden="true"></span>
    <span class="result-body">
      <span class="result-title">${markWords(ev.title || "(No title)", words)}</span>
      <small>${esc(row.when)}${ev.where ? " · " + markWords(ev.where, words) : ""}${row.repeats ? " · repeats" : ""}</small>
      ${why ? `<small>${markWords(why, words)}</small>` : ""}
      ${host ? `<span class="result-host"><span class="extra-initials" aria-hidden="true">${esc(contactInitials(host))}</span><small>${markWords(host, words)}</small></span>` : ""}
    </span>
  </button>`;
}

// A search can match thousands. Those around today are drawn first, and more
// as either end of them comes near.
const RESULTS_BATCH = 150;

function eventResultsList(rows, words) {
  const today = dayFromDate(todayDate());
  const days = rows.map(row => dayFromDate(row.from));
  const later = days.findIndex(day => day >= today);
  const mid = later < 0 ? rows.length : later;
  const active = rows.findIndex(row => row.key === eventResults.active);
  const from = Math.max(0, Math.min(mid - eventResults.before, active < 0 ? mid : active));
  const to = Math.min(rows.length, Math.max(mid + eventResults.after, active + 1));
  const line = `<div class="result-today" role="separator" aria-label="Today"><span>Today</span></div>`;
  let month = "", day = null, html = "";
  for (let i = from; i < to; i++) {
    if (i === mid) html += line;
    const start = rows[i].from;
    const name = monthNames[start.getMonth()] + " " + start.getFullYear();
    if (name !== month) { html += `<h3 class="result-month">${name}</h3>`; month = name; }
    html += eventResultHtml(rows[i], i, days[i] !== day, words);
    day = days[i];
  }
  if (rows.length && mid === rows.length) html += line;
  return { html, earlier: from > 0, more: to < rows.length };
}

function drawMoreResults(list, rows, words, drawn) {
  const room = 800; // px kept drawn past the part in view
  const up = drawn.earlier && list.scrollTop < room;
  const down = drawn.more && list.scrollTop + list.clientHeight > list.scrollHeight - room;
  if (!up && !down) return drawn;
  if (up) eventResults.before += RESULTS_BATCH;
  if (down) eventResults.after += RESULTS_BATCH;
  const place = resultsPlace(list);
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.key : "";
  const next = eventResultsList(rows, words);
  eventResults.anchored = null;
  list.innerHTML = next.html;
  const byKey = key => [...list.querySelectorAll(".result")].find(el => el.dataset.key === key);
  const row = place.key && byKey(place.key);
  if (row) list.scrollTop = row.offsetTop - place.above;
  const el = focused && byKey(focused);
  if (el) el.focus({ preventScroll: true });
  return next;
}

function paintEventResults() {
  const pane = document.getElementById("cal-results");
  if (!pane) return;
  const open = !!eventResults.q && view === "calendar";
  pane.hidden = !open;
  document.querySelector(".calendar").classList.toggle("searching", open);
  if (!open) { pane.innerHTML = ""; return; }
  // Work or Personal, or an account signed in since: ask again.
  const ids = inDesktop() ? Object.keys(accounts).filter(id => accounts[id] && accounts[id].signedIn && calendarAccountVisible(id)) : [];
  if (eventResults.asked !== ids.join("|") + "?") {
    eventResults.asked = ids.join("|") + "?";
    askForEventResults(ids);
  }
  const words = searchWords(eventResults.q);
  const rows = eventResultRows();
  let drawn = eventResultsList(rows, words);
  const failed = eventResults.failed.map(id => accounts[id] && accounts[id].email).filter(Boolean);
  const note = eventResults.loading ? "Searching the server…" : rows.length === 1 ? "1 event" : rows.length ? rows.length + " events" : "No events match “" + eventResults.q + "”.";
  const old = pane.querySelector(".results-list");
  const place = old ? resultsPlace(old) : null;
  const focused = document.activeElement && pane.contains(document.activeElement) ? document.activeElement.dataset.key || document.activeElement.id : "";
  pane.innerHTML = `<div class="results-head"><h2>Results</h2><button type="button" class="icon-btn" id="results-close" title="Close search" aria-label="Close search"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></div>
    <p class="results-note" role="status">${esc(note)}</p>
    ${failed.length ? `<p class="results-note error">Could not search ${esc(failed.join(", "))}. <button type="button" class="link-btn" id="results-retry">Try again</button></p>` : ""}
    <div class="results-list">${drawn.html}${!rows.length && !eventResults.loading ? `<button type="button" class="link-btn results-mail" id="results-mail">Search mail for “${esc(eventResults.q)}”</button>` : ""}</div>`;
  const box = pane.querySelector(".results-list");
  // Today sits near the top, with the latest past event showing above it.
  // Once you scroll or open one, a repaint keeps the rows where they were.
  if (place && (eventResults.active || eventResults.anchored == null || Math.abs(old.scrollTop - eventResults.anchored) > 2)) {
    const row = place.key && [...box.querySelectorAll(".result")].find(el => el.dataset.key === place.key);
    box.scrollTop = row ? row.offsetTop - place.above : place.top;
    eventResults.anchored = null;
  } else {
    const mark = box.querySelector(".result-today");
    const past = mark && mark.previousElementSibling;
    box.scrollTop = past ? past.offsetTop - 30 : 0; // 30: the month's name, which stays on top
    eventResults.anchored = box.scrollTop;
  }
  if (focused) {
    const el = [...pane.querySelectorAll("button")].find(btn => (btn.dataset.key || btn.id) === focused);
    if (el) el.focus({ preventScroll: true });
  }
  pane.querySelector("#results-close").onclick = closeEventResults;
  const retry = pane.querySelector("#results-retry");
  if (retry) retry.onclick = () => { eventResults.asked = ""; paintEventResults(); };
  const mail = pane.querySelector("#results-mail");
  if (mail) mail.onclick = () => searchMailFor(eventResults.q);
  box.addEventListener("scroll", () => { drawn = drawMoreResults(box, rows, words, drawn); });
  box.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".result");
    if (!btn) return;
    const row = rows[Number(btn.dataset.result)];
    eventResults.active = row.key;
    box.querySelectorAll(".result").forEach(el => el.toggleAttribute("aria-current", false));
    btn.setAttribute("aria-current", "true");
    btn.focus({ preventScroll: true }); // not the search box, where Escape clears the text
    if (row.hit) openServerEvent(row.hit);
    else openFoundEvent(row.id);
  });
}

// The first row showing, and how far it is from the top of the list.
function resultsPlace(list) {
  const row = [...list.querySelectorAll(".result")].find(el => el.offsetTop + el.offsetHeight > list.scrollTop);
  return { top: list.scrollTop, key: row ? row.dataset.key : "", above: row ? row.offsetTop - list.scrollTop : 0 };
}

document.getElementById("cal-results").addEventListener("keydown", (ev) => {
  if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
  const rows = [...ev.currentTarget.querySelectorAll(".result")];
  const next = rows[rows.indexOf(document.activeElement) + (ev.key === "ArrowDown" ? 1 : -1)];
  if (!next || !rows.includes(document.activeElement)) return;
  ev.preventDefault();
  next.focus();
});

// Escape closes the pane, unless something above it is open to close first.
// Seen on its way down, before a dialog can close itself with the same key.
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape" || !eventResults.q || view !== "calendar") return;
  const menu = document.getElementById("row-menu");
  const box = document.getElementById("q-suggest");
  if (popRoot.firstElementChild || document.getElementById("choose-layer") || (menu && !menu.hidden) || !box.hidden) return;
  if (ev.target !== document.body && !ev.target.closest(".calendar, #q")) return;
  ev.preventDefault();
  closeEventResults();
}, true);
