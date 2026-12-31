// Shared helpers: settings kept in memory, dates, escaping, links in notes,
// small dialogs, menus and toasts, and calls to the app, moved from app.js
// (#212). Every other file uses them, so it loads first.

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

function prettyDate(iso) {
  if (!iso) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, d] = iso.split("-").map(Number);
  return d + " " + months[m - 1] + " " + y;
}

function typingIn(el) {
  return !!(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

// Parsed in an inert document: an <img> made in the live one starts loading
// at once, before the remote-picture block has had its say.
function plainFromHtml(html) {
  const doc = new DOMParser().parseFromString(htmlFor(html || ""), "text/html");
  return (doc.body ? doc.body.textContent : "").replace(/\s+/g, " ").trim();
}

function localDateKey(date) {
  const day = date || todayDate();
  return day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") + "-" + String(day.getDate()).padStart(2, "0");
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
  armMenu(menu);
}

// The controls Tab can reach inside a dialog or a menu.
function focusables(root) {
  return [...root.querySelectorAll("button, a[href], input, select, textarea")].filter(el => !el.disabled && !el.closest("[hidden]"));
}

// Keep Tab inside a dialog, close it on Escape, and put the focus back
// where it was. `first` is the safe control: Cancel, or the field being
// filled in. A destructive button is never the one that opens focused.
function holdFocus(root, { onEscape, first }) {
  const back = document.activeElement;
  const start = first && root.contains(first) ? first : focusables(root)[0];
  if (start) start.focus({ preventScroll: true });
  function onKey(ev) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      onEscape();
      return;
    }
    if (ev.key !== "Tab") return;
    const list = focusables(root);
    if (!list.length) { ev.preventDefault(); return; }
    const at = list.indexOf(document.activeElement);
    const next = ev.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : (at < 0 || at >= list.length - 1 ? 0 : at + 1);
    ev.preventDefault();
    list[next].focus();
  }
  document.addEventListener("keydown", onKey, true);
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey, true);
    if (back && back.isConnected && typeof back.focus === "function") back.focus();
  };
}

// One menu. Arrow keys move, Tab stays inside, Escape closes it, and the
// focus returns to what was open before the menu. A second menu keeps that
// place instead of remembering a row that is about to be replaced.
let menuKeys = null;
let menuBack = null;
let menuOpen = null;

function armMenu(menu) {
  if (menuKeys) menuKeys();
  menuOpen = menu;
  const current = document.activeElement;
  if (!menuBack || !menuBack.isConnected || menu.contains(menuBack)) {
    if (current && current.isConnected && !menu.contains(current)) menuBack = current;
  }
  const items = () => focusables(menu);
  const list = items();
  if (list[0]) list[0].focus({ preventScroll: true });
  function onKey(ev) {
    if (menu.hidden) return;
    const row = items();
    if (!row.length) return;
    let at = row.indexOf(document.activeElement);
    if (at < 0) at = 0;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp" || ev.key === "Tab") {
      ev.preventDefault();
      ev.stopPropagation();
      const down = ev.key === "ArrowDown" || (ev.key === "Tab" && !ev.shiftKey);
      row[down ? (at + 1) % row.length : (at - 1 + row.length) % row.length].focus();
    } else if (ev.key === "Home" || ev.key === "End") {
      ev.preventDefault();
      ev.stopPropagation();
      row[ev.key === "Home" ? 0 : row.length - 1].focus();
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      hideRowMenu();
    }
  }
  document.addEventListener("keydown", onKey, true);
  function drop() {
    document.removeEventListener("keydown", onKey, true);
    if (menuKeys === drop) menuKeys = null;
  }
  menuKeys = drop;
}

// Escape or a choice puts the focus back where it was. A click somewhere
// else has already put it where the person wants it, and it stays there.
function disarmMenu() {
  if (menuKeys) menuKeys();
  const back = menuBack;
  const menu = menuOpen;
  menuBack = null;
  menuOpen = null;
  const at = document.activeElement;
  const elsewhere = at && at !== document.body && at.isConnected && !(menu && menu.contains(at)) && at !== back;
  if (!elsewhere && back && back.isConnected && typeof back.focus === "function") back.focus();
}

function label(key) {
  return { accepted: "Accept", tentative: "Tentative", declined: "Decline" }[key];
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
      release();
      layer.remove();
      resolve(value);
    };
    const release = holdFocus(layer.querySelector(".dialog"), {
      onEscape: () => done(null),
      // Cancel inside the dialog. The backdrop carries the same mark and
      // comes first in the layer, so naming it left the focus on Delete.
      first: layer.querySelector(".dialog [data-choose-dismiss]")
    });
    layer.addEventListener("click", ev => {
      const pick = ev.target.closest("[data-choose]");
      if (pick) return done(pick.dataset.choose);
      if (ev.target.closest("[data-choose-dismiss]")) done(null);
    });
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
      release();
      layer.remove();
      resolve(text);
    };
    const release = holdFocus(layer.querySelector(".dialog"), { onEscape: () => done(null), first: input });
    input.select();
    layer.querySelector("form").addEventListener("submit", ev => {
      ev.preventDefault();
      const text = input.value.trim();
      if (text) done(text);
      else input.focus();
    });
    layer.addEventListener("click", ev => { if (ev.target.closest("[data-choose-dismiss]")) done(null); });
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
    const fmtWhen = d => d.toLocaleString(undefined, d.getTime() - Date.now() < 6.5 * 86400000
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
    const done = value => { release(); layer.remove(); resolve(value); };
    const release = holdFocus(layer.querySelector(".dialog"), {
      onEscape: () => done(null),
      // Cancel inside the dialog. The backdrop carries the same mark and
      // comes first in the layer, so naming it left the focus on Delete.
      first: layer.querySelector(".dialog [data-choose-dismiss]")
    });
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
      release();
      layer.remove();
      resolve(value);
    };
    const release = holdFocus(form, { onEscape: () => done(null), first: hrefInput });
    hrefInput.select();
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
  // An assistant's answer too (.md-answer): left alone, the click fell to the
  // window's own navigation guard, past this check.
  const inMail = path.some(node => node && node.classList && (node.classList.contains("letter") || node.classList.contains("history-body") || node.classList.contains("body-sig") || node.classList.contains("md-answer")));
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

function htmlFragment(raw) {
  const marked = String(raw).match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i);
  if (marked) return marked[1].trim();
  const body = String(raw).match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return (body ? body[1] : String(raw)).trim();
}

let toastTimer;
function toastHost() {
  let host = document.getElementById("toasts");
  if (!host) {
    host = document.createElement("div");
    host.id = "toasts";
    host.className = "toasts";
    host.setAttribute("aria-live", "polite");
    document.body.appendChild(host);
  }
  return host;
}

// Whether a notice is an error is the caller's to say: { error: true }. It
// used to be guessed from the words, and a meeting called "Why the launch
// failed" stayed on screen as an alert. A caller that says nothing has
// not reported an error, whatever its text reads like (#392).

// Errors stay until dismissed, so they are kept few: the same one again is
// counted on the one notice, and past TOAST_ERRORS_KEPT the oldest goes.
const TOAST_ERRORS_KEPT = 4;

// A notice with Undo, or an error, stays when the next one arrives (#286).
function parkToast(el) {
  if (!el || !el.isConnected) return;
  const keep = el.classList.contains("toast-error") || el.querySelector(".toast-action, #toast-undo");
  if (!keep) {
    clearTimeout(el._toastTimer);
    el.remove();
    return;
  }
  el.removeAttribute("id");
  el.classList.add("toast-kept");
}

function holdToast(el, ms) {
  clearTimeout(el._toastTimer);
  el._toastTimer = setTimeout(() => { if (el.isConnected) el.remove(); }, ms);
}

function toast(text, action) {
  const host = toastHost();
  const error = !!(action && action.error === true);
  parkToast(document.getElementById("toast"));
  const el = document.createElement("div");
  el.id = "toast";
  el.className = "toast" + (error ? " toast-error" : "");
  if (error) el.setAttribute("role", "alert");
  el.textContent = text;
  el._text = String(text || "");
  if (error) {
    const again = [...host.querySelectorAll(".toast-error")].find(old => old._text === el._text);
    el._count = again ? (again._count || 1) + 1 : 1;
    if (again) again.remove();
    if (el._count > 1) {
      const count = document.createElement("span");
      count.className = "toast-count";
      count.setAttribute("aria-label", el._count + " times");
      count.textContent = "×" + el._count;
      el.appendChild(count);
    }
  }
  if (action && action.label) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = action.label;
    btn.onclick = () => { clearTimeout(el._toastTimer); el.remove(); action.run(); };
    el.appendChild(btn);
  }
  if (error) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-dismiss";
    btn.setAttribute("aria-label", "Dismiss");
    btn.onclick = () => el.remove();
    el.appendChild(btn);
  }
  host.appendChild(el);
  if (error) {
    const kept = [...host.querySelectorAll(".toast-error")];
    kept.slice(0, Math.max(0, kept.length - TOAST_ERRORS_KEPT)).forEach(old => old.remove());
  }
  if (!error) {
    const words = String(text || "").length;
    const ms = action && action.label
      ? Math.max(6000, Math.min(12000, words * 40))
      : Math.max(2200, Math.min(8000, words * 50));
    holdToast(el, ms);
  }
}

// A notice for a long job: it stays up while the job runs, says how far
// it has got, and has a Stop button when the job can be stopped. `say`
// changes the words; `end` takes it down.
function toastJob(text, onStop) {
  parkToast(document.getElementById("toast"));
  const el = document.createElement("div");
  el.className = "toast toast-job";
  const label = document.createElement("span");
  label.className = "toast-job-text";
  label.textContent = text;
  el.appendChild(label);
  let stop = null;
  if (onStop) {
    stop = document.createElement("button");
    stop.type = "button";
    stop.className = "toast-action";
    stop.textContent = "Stop";
    stop.onclick = () => {
      stop.disabled = true;
      label.textContent = "Stopping…";
      onStop();
    };
    el.appendChild(stop);
  }
  toastHost().appendChild(el);
  return {
    say(next) { if (!stop || !stop.disabled) label.textContent = next; },
    end() { el.remove(); }
  };
}

// 1234 as "1,234", for a count in a notice.
function countText(n) {
  return Number(n || 0).toLocaleString("en-US");
}

// A channel a command sends messages down while it runs (an answer being
// written, a folder being emptied). They are handed over in the order sent.
function tauriChannel(onMessage) {
  const internals = window.__TAURI_INTERNALS__;
  if (!internals || !internals.transformCallback) return null;
  let next = 0;
  const waiting = {};
  let ended = null;
  const id = internals.transformCallback((event) => {
    if (!event || typeof event.index !== "number") return;
    if (Object.prototype.hasOwnProperty.call(event, "end")) {
      ended = event.index;
      if (next === ended && internals.unregisterCallback) internals.unregisterCallback(id);
      return;
    }
    if (event.index === next) {
      onMessage(event.message);
      next += 1;
      while (Object.prototype.hasOwnProperty.call(waiting, next)) {
        onMessage(waiting[next]);
        delete waiting[next];
        next += 1;
      }
      if (next === ended && internals.unregisterCallback) internals.unregisterCallback(id);
    } else waiting[event.index] = event.message;
  });
  return { toJSON() { return "__CHANNEL__:" + id; } };
}

function tauriInvoke(cmd, args, options) {
  const internals = window.__TAURI_INTERNALS__;
  if (!internals || !internals.invoke) return null;
  return internals.invoke(cmd, args == null ? {} : args, options);
}

function bytesFromBase64(text) {
  const bin = atob(String(text || "").replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function personName(acct, extra) {
  const named = String((extra || (acct && acct.yourName) || "")).trim();
  if (named) return named;
  const local = String((acct && acct.email) || "").split("@")[0].trim();
  return local || "You";
}

function inDesktop() {
  return !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
}

// The Outbox and the notes passed between windows. Too big for the page's
// own storage: one picture used to fill it and the message was lost (#285).
const STORE_LEGACY = {
  outbox: "mailroom-outbox",
  "mail-event": "outlook-mock-mail-event",
  compose: "outlook-mock-compose",
  reply: "outlook-mock-reply",
  "read-pop": "mailroom-read-pop"
};

function storePut(key, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!inDesktop()) {
    try {
      if (text) localStorage.setItem("mailroom-store:" + key, text);
      else localStorage.removeItem("mailroom-store:" + key);
      return Promise.resolve(true);
    } catch (e) {
      return Promise.resolve(false);
    }
  }
  const pending = tauriInvoke("put_store", { key, value: text });
  if (!pending || !pending.then) return Promise.resolve(false);
  return pending.then(() => {
    const legacy = STORE_LEGACY[key];
    if (legacy) try { localStorage.removeItem(legacy); } catch (e) {}
    return true;
  }).catch(() => false);
}

// With `strict`, a store that could not be read rejects, so "nothing kept"
// and "could not look" are told apart: the Outbox must never be written
// over on the strength of a failed read.
function storeRead(key, strict) {
  const fromPage = () => {
    try { return localStorage.getItem("mailroom-store:" + key) || ""; } catch (e) { return ""; }
  };
  const migrate = (text) => {
    if (text) return Promise.resolve(text);
    const legacy = STORE_LEGACY[key];
    let old = "";
    try { old = legacy ? (localStorage.getItem(legacy) || "") : ""; } catch (e) { old = ""; }
    if (!old) return Promise.resolve("");
    // The old copy goes only once the new one is kept: removed after a
    // failed write, the message was nowhere but in memory.
    return storePut(key, old).then(ok => {
      if (ok) try { localStorage.removeItem(legacy); } catch (e) {}
      return old;
    });
  };
  if (!inDesktop()) return migrate(fromPage());
  const pending = tauriInvoke("read_store", { key });
  if (!pending || !pending.then) return migrate("");
  return pending.then(text => migrate(text || ""), err => { if (strict) throw err; return migrate(""); });
}

function storeTake(key) {
  if (!inDesktop()) {
    return storeRead(key).then(text => {
      try { localStorage.removeItem("mailroom-store:" + key); } catch (e) {}
      return text;
    });
  }
  const pending = tauriInvoke("take_store", { key });
  if (!pending || !pending.then) return Promise.resolve("");
  return pending.then(text => {
    if (text) return text;
    return storeRead(key).then(old => old ? storePut(key, "").then(() => old) : "");
  }).catch(() => "");
}
