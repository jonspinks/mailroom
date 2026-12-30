// Writing mail: the compose form in the reading pane and in its own window,
// with its format bar, pictures, attachments, drafts, recipients, spelling
// and templates, moved from app.js (#212). It loads before app.js, which
// still builds the replies and signatures it is given and sends the result.

// ---- Spelling: WebKit's checker, with the dictionaries on this computer ----
function spellingPref() {
  try {
    const saved = JSON.parse(localStorage.getItem("mailroom-spelling") || "null");
    if (saved && typeof saved === "object") return { enabled: saved.enabled !== false, beforeSend: saved.beforeSend !== false, languages: Array.isArray(saved.languages) ? saved.languages.map(String).slice(0, 4) : [] };
  } catch (e) {}
  return { enabled: true, beforeSend: true, languages: [] };
}

async function applySpelling(pref) {
  if (!inDesktop()) return null;
  try {
    return await tauriInvoke("set_spelling", { enabled: !!pref.enabled, languages: pref.languages || [] });
  } catch (e) {
    return null;
  }
}

function spellLanguageName(code) {
  try {
    // "English (Canada)", not "Canadian English", so variants sort together.
    const name = new Intl.DisplayNames([navigator.language || "en"], { type: "language", languageDisplay: "standard" }).of(code.replace("_", "-"));
    return name && name !== code ? name : code;
  } catch (e) {
    return code;
  }
}

// The words you wrote: the subject and your part of the body, without the
// signature or the message you are answering.
function writtenText(form) {
  const body = form.querySelector("#compose-body");
  const copy = (body.querySelector(".body-write") || body).cloneNode(true);
  copy.querySelectorAll(".body-sig, .mail-quote, [data-quote-start], #divRplyFwdMsg, blockquote, #appendonsend ~ *").forEach(el => el.remove());
  copy.querySelectorAll("br").forEach(br => br.replaceWith(" "));
  copy.querySelectorAll("p, div, li").forEach(el => el.append(" "));
  const subject = form.querySelector("#compose-subject");
  return ((subject ? subject.value : "") + "\n" + copy.textContent).trim();
}

// Names to leave alone: the people you are writing to, and you.
function spellingIgnore(form, fromId) {
  const names = [];
  ["#compose-to", "#compose-cc", "#compose-bcc"].forEach(sel => {
    const field = form.querySelector(sel);
    if (!field) return;
    parseAddresses(field.value).forEach(email => {
      names.push(email.split("@")[0]);
      const label = recipientLabel(email);
      if (label) names.push(label);
    });
  });
  const acct = accounts[fromAccountId(fromId) || fromId];
  if (acct) names.push(acct.yourName || "", acct.name || "");
  return names.filter(Boolean).slice(0, 60);
}

// A suggestion keeps the capital when the word you typed has one.
function suggestionCase(word, suggestion) {
  const first = String(word || "").charAt(0);
  const repl = String(suggestion || "");
  if (first && first !== first.toLowerCase() && first === first.toUpperCase() && repl.charAt(0) === repl.charAt(0).toLowerCase()) {
    return repl.charAt(0).toUpperCase() + repl.slice(1);
  }
  return repl;
}

// Replace one checked word, and not a longer word, an address, or a link.
function replaceSpellingWord(text, word, suggestion) {
  const repl = suggestionCase(word, suggestion);
  if (!text || !word || !repl || word === repl) return text;
  const pattern = "(^|[^\\p{L}\\p{N}'])(" + String(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")(?=$|[^\\p{L}\\p{N}'])";
  return String(text).split(/(\s+)/).map(part => {
    if (!part || /^\s+$/.test(part)) return part;
    const lower = part.toLowerCase();
    if (lower.includes("@") || lower.includes("://") || lower.startsWith("www.")) return part;
    return part.replace(new RegExp(pattern, "gu"), (match, lead) => lead + repl);
  }).join("");
}

function spellingWriteRoot(form) {
  const body = form.querySelector("#compose-body");
  if (!body) return null;
  return body.querySelector(".body-write") || body;
}

function spellingSkipped(node, root) {
  const el = node.parentElement;
  if (!el) return false;
  if (el.closest(".body-sig, .mail-quote, blockquote, [data-quote-start], #divRplyFwdMsg")) return true;
  const marker = root.querySelector("#appendonsend");
  return !!(marker && (marker.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
}

// Fix and send writes the first suggestion into the subject and the words
// you typed. The signature and the message you are answering stay as they are.
function applySpellingFixes(form, wrong) {
  const fixes = (wrong || []).filter(w => w && w.word && w.suggestions && w.suggestions[0]);
  if (!fixes.length) return false;
  let changed = false;
  const subject = form.querySelector("#compose-subject");
  if (subject) {
    let next = subject.value;
    fixes.forEach(w => { next = replaceSpellingWord(next, w.word, w.suggestions[0]); });
    if (next !== subject.value) {
      subject.value = next;
      subject.dispatchEvent(new Event("input", { bubbles: true }));
      changed = true;
    }
  }
  const root = spellingWriteRoot(form);
  if (root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return spellingSkipped(node, root) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
      let next = node.nodeValue;
      fixes.forEach(w => { next = replaceSpellingWord(next, w.word, w.suggestions[0]); });
      if (next !== node.nodeValue) {
        node.nodeValue = next;
        changed = true;
      }
    });
    if (changed) {
      const body = form.querySelector("#compose-body");
      if (body) body.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  return changed;
}

function spellingFixNote(wrong) {
  const shown = wrong.slice(0, 8).map(w => {
    const suggestion = w.suggestions && w.suggestions[0];
    if (!suggestion) return w.word;
    const rest = w.suggestions.slice(1, 3);
    return w.word + " → " + suggestion + (rest.length ? " (or " + rest.join(", ") + ")" : "");
  }).join(" · ");
  return shown + (wrong.length > 8 ? " and " + (wrong.length - 8) + " more" : "");
}

// Before Send: say which words look wrong, as Outlook's check does.
async function spellingAllowsSend(form, fromId) {
  const pref = spellingPref();
  if (!inDesktop() || !pref.enabled || !pref.beforeSend) return true;
  const text = writtenText(form);
  if (!text) return true;
  let wrong = [];
  try {
    wrong = await tauriInvoke("check_spelling", { text, ignore: spellingIgnore(form, fromId) });
  } catch (e) {
    return true;
  }
  if (!wrong || !wrong.length) return true;
  const canFix = wrong.some(w => w.suggestions && w.suggestions.length);
  const title = wrong.length === 1 ? "1 word may be misspelt" : wrong.length + " words may be misspelt";
  const choice = await chooseDialog(title, spellingFixNote(wrong), [
    { value: "fix-send", label: "Fix and send", primary: canFix },
    { value: "edit", label: "Go back and edit", primary: !canFix },
    { value: "send", label: "Send anyway" }
  ]);
  if (choice === "send") return true;
  if (choice !== "fix-send") return false;
  if (!applySpellingFixes(form, wrong)) {
    toast("No suggestion to apply.", { error: false });
    return false;
  }
  return true;
}

async function bindSpellingSetting(body) {
  const box = body.querySelector("#spell-on");
  const select = body.querySelector("#spell-lang");
  const note = body.querySelector("#spell-note");
  if (!box || !select) return;
  const state = inDesktop() ? await tauriInvoke("spelling").catch(() => null) : null;
  if (!body.contains(select)) return;
  const installed = (state && state.installed) || [];
  if (!installed.length) {
    select.innerHTML = `<option value="">No dictionaries</option>`;
    select.disabled = true;
    box.disabled = !inDesktop();
    note.textContent = inDesktop()
      ? "No spelling dictionaries are installed. Install hunspell-en_ca, then restart Mailroom."
      : "Spell check works in the desktop app.";
    return;
  }
  const chosen = (state.languages && state.languages[0]) || installed[0];
  const named = installed.map(code => [code, spellLanguageName(code)]).sort((a, b) => a[1].localeCompare(b[1]));
  select.innerHTML = named.map(([code, label]) => `<option value="${esc(code)}"${code === chosen ? " selected" : ""}>${esc(label)}</option>`).join("");
  select.disabled = !box.checked;
  const sendBox = body.querySelector("#spell-send");
  const save = async () => {
    const pref = { enabled: box.checked, beforeSend: !sendBox || sendBox.checked, languages: [select.value] };
    try { localStorage.setItem("mailroom-spelling", JSON.stringify(pref)); } catch (e) {}
    select.disabled = !box.checked;
    await applySpelling(pref);
  };
  box.onchange = save;
  select.onchange = save;
  if (sendBox) sendBox.onchange = save;
}

// ---- Templates (2026-10-23): saved messages to drop into any compose, as
// Outlook's My templates. On this computer, shared by every window.
function loadTemplates() {
  try {
    const list = JSON.parse(localStorage.getItem("mailroom-templates") || "[]");
    return Array.isArray(list) ? list.filter(t => t && t.id && typeof t.name === "string" && typeof t.html === "string").slice(0, 100) : [];
  } catch (e) { return []; }
}
function saveTemplates(list) {
  try { localStorage.setItem("mailroom-templates", JSON.stringify(list.slice(0, 100))); return true; }
  catch (e) { toast("Templates couldn't be saved on this computer.", { error: true }); return false; }
}
function upsertTemplate(t) {
  const list = loadTemplates().filter(x => x.id !== t.id);
  list.push({ id: t.id || "tpl-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: String(t.name || "").trim().slice(0, 80) || "Template", subject: String(t.subject || "").slice(0, 200), html: htmlFor(String(t.html || "")) });
  list.sort((a, b) => a.name.localeCompare(b.name));
  return saveTemplates(list) ? list : null;
}

// ---- Quick Parts (2.5): pieces of text to put anywhere in a message, from
// the format bar or by typing the name and pressing F3, as in Outlook. Text,
// formatting and links; no pictures. On this computer, like templates.
const PARTS_KEY = "mailroom-parts";

function loadParts() {
  try {
    const list = JSON.parse(localStorage.getItem(PARTS_KEY) || "[]");
    return Array.isArray(list) ? list.filter(t => t && t.id && typeof t.name === "string" && t.name && typeof t.html === "string").slice(0, 200) : [];
  } catch (e) { return []; }
}
function saveParts(list) {
  try { localStorage.setItem(PARTS_KEY, JSON.stringify(list.slice(0, 200))); return true; }
  catch (e) { toast("Quick Parts couldn't be saved on this computer.", { error: true }); return false; }
}
// A name finds one part, whatever its capitals, so saving under a name in
// use replaces that part.
function partNamed(name, exceptId) {
  const wanted = String(name || "").trim().toLowerCase();
  return loadParts().find(t => t.id !== exceptId && t.name.toLowerCase() === wanted) || null;
}
function upsertPart(t) {
  const name = String(t.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const same = partNamed(name, t.id);
  const list = loadParts().filter(x => x.id !== t.id && (!same || x.id !== same.id));
  list.push({ id: t.id || "part-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, html: partHtml(t.html) });
  list.sort((a, b) => a.name.localeCompare(b.name));
  return saveParts(list) ? name : "";
}
function partHtml(html) {
  const holder = document.createElement("template");
  holder.innerHTML = htmlFor(String(html || ""));
  holder.content.querySelectorAll("img, [data-sig]").forEach(el => el.remove());
  return holder.innerHTML.trim();
}
// What is selected, with the bold or link it sits inside.
function selectedPartHtml(range, write) {
  let inside = range.cloneContents();
  for (let el = range.commonAncestorContainer; el && el !== write; el = el.parentNode) {
    if (el.nodeType !== 1 || !/^(B|STRONG|I|EM|U|S|STRIKE|A|SPAN|FONT|SUB|SUP)$/.test(el.tagName)) continue;
    const wrap = el.cloneNode(false);
    wrap.appendChild(inside);
    inside = document.createDocumentFragment();
    inside.appendChild(wrap);
  }
  const holder = document.createElement("div");
  holder.appendChild(inside);
  return partHtml(holder.innerHTML);
}
function findParts(text) {
  const words = String(text || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  return loadParts().filter(t => {
    const hay = (t.name + " " + plainFromHtml(t.html)).toLowerCase();
    return words.every(w => hay.includes(w));
  }).sort((a, b) => {
    // By name before by content.
    const named = t => (words.every(w => t.name.toLowerCase().includes(w)) ? 0 : 1);
    return named(a) - named(b);
  });
}
// The part named just before the caret, and how many characters its name
// takes there: the whole name, or the start of only one.
function partBefore(before) {
  const text = before.replace(/\u00a0/g, " ").toLowerCase();
  const starts = at => at === 0 || /[\s(\["'“‘,.;:!?\/-]/.test(text[at - 1]);
  const whole = loadParts()
    .filter(t => text.endsWith(t.name.toLowerCase()) && starts(text.length - t.name.length))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (whole) return { part: whole, length: whole.name.length };
  const word = (text.match(/[^\s]+$/) || [""])[0].replace(/^[(\["'“‘]+/, "");
  if (word.length < 2) return null;
  const begun = loadParts().filter(t => t.name.toLowerCase().startsWith(word));
  return begun.length === 1 ? { part: begun[0], length: word.length } : null;
}

// ---- @mentions (2.5): @ and a few letters, then a person. The name goes in
// as a link to the address, and the person goes on To if they are not on the
// message yet.
function mentionTyped(before) {
  const hit = before.replace(/\u00a0/g, " ").match(/(?:^|[\s(\["'“‘/-])@((?:[^\s@][^@\n]{0,40})?)$/);
  // A name is three words at most; more than that is a sentence.
  return hit && hit[1].trim().split(/\s+/).length <= 3 ? hit[1] : null;
}

function addMentionedPerson(form, person) {
  const inputs = RECIPIENT_INPUTS.map(sel => form.querySelector(sel)).filter(Boolean);
  const to = inputs[0];
  const key = person.email.toLowerCase();
  if (!to || inputs.some(input => parseAddresses(input.value).some(email => email.toLowerCase() === key))) return false;
  if (to._recips) {
    addRecipientChip(to, person.email);
    paintRecipientChips(to);
  } else {
    to.value = [to.value, person.email].filter(v => v.trim()).join("; ");
  }
  to.dispatchEvent(new Event("input", { bubbles: true }));
  const suggest = form.querySelector("#to-suggest");
  if (suggest) suggest.hidden = true;
  // An inline reply shows who it goes to as a line until that is edited.
  const line = form.querySelector(".compose-who .who-line-row .recip-chips");
  if (line) {
    line.querySelectorAll(".empty").forEach(el => el.remove());
    line.insertAdjacentHTML("beforeend", recipientChip(person.email));
  }
  return true;
}

function bindMentions(form, body, changed) {
  let menu = null, people = [], at = 0, searchTimer = 0;
  // Where Escape closed the list: it stays closed for that @.
  let refused = null;
  const spot = () => {
    const sel = window.getSelection();
    const node = sel && sel.isCollapsed && sel.anchorNode;
    const write = body.querySelector(".body-write") || body;
    if (!node || node.nodeType !== 3 || !write.contains(node)) return null;
    if (node.parentElement.closest("a, [data-sig]")) return null;
    const typed = mentionTyped(node.data.slice(0, sel.anchorOffset));
    return typed === null ? null : { node, typed, start: sel.anchorOffset - typed.length - 1, end: sel.anchorOffset };
  };
  const close = () => {
    clearTimeout(searchTimer);
    if (!menu) return;
    menu.remove();
    menu = null;
    body.removeAttribute("aria-controls");
    body.removeAttribute("aria-activedescendant");
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("scroll", close, true);
    window.removeEventListener("resize", close);
  };
  function outside(ev) { if (menu && !menu.contains(ev.target)) close(); }
  const show = (index) => {
    at = (index + people.length) % people.length;
    [...menu.children].forEach((row, i) => { row.classList.toggle("on", i === at); row.setAttribute("aria-selected", String(i === at)); });
    body.setAttribute("aria-activedescendant", "mention-" + at);
  };
  const matches = (typed) => {
    const own = ownAddresses();
    // Just the @: the people already on the message.
    // Letters begin a name, any part of it, or the address: not its middle.
    const start = typed.trim().toLowerCase();
    const begins = p => (" " + p.name.toLowerCase()).includes(" " + start) || p.email.toLowerCase().startsWith(start);
    const found = start ? peopleMatches(start, 500).filter(begins)
      : [...new Set(RECIPIENT_INPUTS.flatMap(sel => { const f = form.querySelector(sel); return f ? parseAddresses(f.value) : []; }))]
        .filter(email => ADDRESS_SHAPE.test(email)).map(email => knownPeople().find(p => p.email.toLowerCase() === email.toLowerCase()) || { name: recipientLabel(email) || email, email, directory: false, mail: true });
    return found.filter(p => !own.has(p.email.toLowerCase())).slice(0, 6);
  };
  const paint = (fromSearch) => {
    const here = spot();
    if (!here) { refused = null; return close(); }
    if (refused && refused.node === here.node && refused.start === here.start) return close();
    refused = null;
    const typed = here.typed.trim().toLowerCase();
    if (!fromSearch && typed.length >= 2) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchDirectory(typed).then(found => { const now = spot(); if (found && now && now.typed.trim().toLowerCase() === typed) paint(true); });
      }, 250);
    }
    people = matches(here.typed);
    if (!people.length) { const timer = searchTimer; searchTimer = 0; close(); searchTimer = timer; return; }
    if (!menu) {
      menu = document.createElement("div");
      menu.id = "mention-menu";
      menu.className = "suggest mention-menu";
      menu.setAttribute("role", "listbox");
      menu.setAttribute("aria-label", "People to mention");
      menu.addEventListener("mousedown", ev => ev.preventDefault());
      menu.addEventListener("click", ev => { const row = ev.target.closest("button"); if (row) choose(people[[...menu.children].indexOf(row)]); });
      document.body.appendChild(menu);
      body.setAttribute("aria-controls", "mention-menu");
      listenForCompose(body, document, "mousedown", outside, true);
      listenForCompose(body, document, "scroll", close, true);
      listenForCompose(body, window, "resize", close, false);
    }
    menu.innerHTML = personSuggestHtml(people);
    [...menu.children].forEach((row, i) => { row.id = "mention-" + i; row.tabIndex = -1; row.setAttribute("role", "option"); });
    show(0);
    const range = document.createRange();
    range.setStart(here.node, here.start);
    range.setEnd(here.node, here.start + 1);
    const box = range.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(box.left, innerWidth - menu.offsetWidth - 8)) + "px";
    const below = box.bottom + 4;
    menu.style.top = (below + menu.offsetHeight + 8 <= innerHeight ? below : Math.max(8, box.top - menu.offsetHeight - 4)) + "px";
  };
  const choose = (person) => {
    const here = spot();
    close();
    if (!person || !here) return;
    const name = String(person.name || person.email).trim();
    const range = document.createRange();
    range.setStart(here.node, here.start);
    range.setEnd(here.node, here.end);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand("insertHTML", false, `<a href="mailto:${esc(person.email)}">@${esc(name)}</a>&nbsp;`);
    if (addMentionedPerson(form, person)) toast(name + " added to To", { error: false });
    changed();
  };
  body.addEventListener("input", () => paint(false));
  body.addEventListener("blur", close);
  body.addEventListener("keyup", (e) => { if (menu && ["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(e.key)) paint(true); });
  // Before the message's own keys, so Enter picks and Escape only closes.
  body.addEventListener("keydown", (e) => {
    if (!menu || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const step = { ArrowDown: () => show(at + 1), ArrowUp: () => show(at - 1), Enter: () => choose(people[at]), Tab: () => choose(people[at]), Escape: () => { refused = spot(); close(); } }[e.key];
    if (!step || e.shiftKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    step();
  }, true);
}

// The picker, under its button in the format bar. The keyboard stays in the
// search box: Up and Down move, Enter picks, Escape closes.
function openPartPicker(anchor, { pick, save, manage, closed }) {
  const old = document.getElementById("part-menu");
  if (old) { old.close(); closed(); return; }
  const menu = document.createElement("div");
  menu.id = "part-menu";
  menu.className = "symbol-menu part-menu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "Quick Parts");
  menu.innerHTML = `<input type="search" id="part-find" placeholder="Find a Quick Part" aria-label="Find a Quick Part" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="part-list"><div id="part-list" role="listbox" aria-label="Quick Parts"></div>
    <div class="menu-rule"></div>
    ${save ? `<button type="button" class="part-action" data-part-save>Save the selected text…</button>` : `<p class="part-note">Select text in the message to save it here.</p>`}
    <button type="button" class="part-action" data-part-manage>Manage Quick Parts</button>`;
  document.body.appendChild(menu);
  const find = menu.querySelector("#part-find");
  const list = menu.querySelector("#part-list");
  let at = 0;
  const rows = () => [...list.querySelectorAll("[data-part]")];
  const show = (index) => {
    const all = rows();
    at = Math.max(0, Math.min(all.length - 1, index));
    all.forEach((row, i) => row.setAttribute("aria-selected", String(i === at)));
    if (all[at]) { find.setAttribute("aria-activedescendant", all[at].id); all[at].scrollIntoView({ block: "nearest" }); }
    else find.removeAttribute("aria-activedescendant");
  };
  const paint = () => {
    const found = findParts(find.value);
    list.innerHTML = found.length
      ? found.map((t, i) => `<button type="button" tabindex="-1" role="option" id="part-${i}" data-part="${esc(t.id)}"><strong>${esc(t.name)}</strong><span>${esc(plainFromHtml(t.html).replace(/\s+/g, " ").trim().slice(0, 90))}</span></button>`).join("")
      : `<p>${loadParts().length ? "No Quick Part with those words." : "No Quick Parts yet."}</p>`;
    show(0);
  };
  const close = () => {
    menu.remove();
    document.removeEventListener("mousedown", outside, true);
    window.removeEventListener("resize", close);
  };
  function outside(ev) { if (!menu.contains(ev.target) && !anchor.contains(ev.target)) close(); }
  const choose = (row) => {
    const part = row && loadParts().find(t => t.id === row.dataset.part);
    if (!part) return;
    close();
    pick(part);
  };
  menu.close = close;
  document.addEventListener("mousedown", outside, true);
  window.addEventListener("resize", close);
  menu.addEventListener("mousedown", ev => { if (ev.target !== find) ev.preventDefault(); });
  list.addEventListener("mousemove", ev => { const row = ev.target.closest("[data-part]"); if (row) { const i = rows().indexOf(row); if (i !== at) show(i); } });
  menu.addEventListener("click", ev => {
    if (ev.target.closest("[data-part-save]")) { close(); save(); }
    else if (ev.target.closest("[data-part-manage]")) { close(); manage(); }
    else choose(ev.target.closest("[data-part]"));
  });
  find.addEventListener("input", paint);
  menu.addEventListener("keydown", ev => {
    ev.stopPropagation();
    if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (ev.key === "Escape") { ev.preventDefault(); close(); closed(); return; }
    // Tab goes on to Save and Manage below the list, as in any dialog.
    if (ev.target !== find) return;
    const step = { ArrowDown: () => show(at + 1), ArrowUp: () => show(at - 1), Enter: () => choose(rows()[at]) }[ev.key];
    if (!step) return;
    ev.preventDefault();
    step();
  });
  paint();
  const spot = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(spot.left - 30, innerWidth - menu.offsetWidth - 8)) + "px";
  const below = spot.bottom + 4;
  menu.style.top = (below + menu.offsetHeight + 8 <= innerHeight ? below : Math.max(8, spot.top - menu.offsetHeight - 4)) + "px";
  find.focus();
}

let editingTemplate = null;
function renderTemplates(body) {
  const list = loadTemplates();
  const edit = editingTemplate;
  if (edit) {
    body.innerHTML = `<form id="template-form" class="template-form">
      <label class="field">Name${edit.part ? ` <span class="field-hint">(what you type before F3)</span>` : ""}<input name="name" value="${esc(edit.name || "")}" maxlength="80" autocomplete="off" placeholder="${edit.part ? "address" : "Site visit follow-up"}"></label>
      ${edit.part ? "" : `<label class="field">Subject <span class="field-hint">(used when the message has none yet)</span><input name="subject" value="${esc(edit.subject || "")}" maxlength="200" autocomplete="off"></label>`}
      <div class="field">${edit.part ? "Text" : "Message"}<div class="html-body template-body" id="template-body" contenteditable="true" role="textbox" aria-multiline="true">${htmlFor(edit.html || "<p><br></p>")}</div></div>
      <div class="dialog-actions"><button class="ghost" type="button" id="template-cancel">Cancel</button><button class="primary" type="submit">Save</button></div>
    </form>`;
    body.querySelector("#template-cancel").onclick = () => { editingTemplate = null; render(); };
    body.querySelector("#template-form").onsubmit = (e) => {
      e.preventDefault();
      const data = new FormData(e.target);
      const name = String(data.get("name") || "").trim();
      if (!name) return toast(edit.part ? "Give the Quick Part a name." : "Give the template a name.", { error: false });
      if (edit.part) {
        const html = body.querySelector("#template-body").innerHTML;
        if (!plainFromHtml(html).trim()) return toast("Write the text first.", { error: false });
        const same = partNamed(name, edit.id);
        if (same && !window.confirm("Replace the Quick Part " + same.name + "?")) return;
        if (upsertPart({ id: edit.id, name, html })) { editingTemplate = null; toast("Saved — " + name, { error: false }); render(); }
        return;
      }
      if (upsertTemplate({ id: edit.id, name, subject: data.get("subject"), html: body.querySelector("#template-body").innerHTML })) {
        editingTemplate = null;
        toast("Saved — " + name, { error: false });
        render();
      }
    };
    body.querySelector("[name=name]").focus();
    return;
  }
  const parts = loadParts();
  body.innerHTML = `<p class="field-hint">Saved messages you can drop into any email from the Templates button when writing. They stay on this computer.</p>
    <div class="template-list">${list.length ? list.map(t => `<div class="template-item"><div><strong>${esc(t.name)}</strong><span class="field-hint">${esc(plainFromHtml(t.html).slice(0, 90))}</span></div><button type="button" class="linkish" data-edit-template="${esc(t.id)}">Edit</button><button type="button" class="linkish" data-drop-template="${esc(t.id)}">Delete</button></div>`).join("") : `<p class="field-hint">No templates yet.</p>`}</div>
    <button type="button" class="ghost" id="template-new">New template</button>
    <section class="notify-setting" id="parts-setting">
      <h2>Quick Parts</h2>
      <p class="field-hint">Pieces of text to put anywhere in a message: from the Quick Parts button when writing, or type the name and press F3. They stay on this computer.</p>
      <div class="template-list">${parts.length ? parts.map(t => `<div class="template-item"><div><strong>${esc(t.name)}</strong><span class="field-hint">${esc(plainFromHtml(t.html).replace(/\s+/g, " ").slice(0, 90))}</span></div><button type="button" class="ghost" data-edit-part="${esc(t.id)}" aria-label="Edit ${esc(t.name)}">Edit</button><button type="button" class="ghost" data-drop-part="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">Delete</button></div>`).join("") : `<p class="empty-accounts">No Quick Parts yet.</p>`}</div>
      <button type="button" class="ghost" id="part-new">New Quick Part</button>
    </section>`;
  body.querySelector("#part-new").onclick = () => { editingTemplate = { part: true, id: "", name: "", html: "" }; render(); };
  body.querySelectorAll("[data-edit-part]").forEach(btn => { btn.onclick = () => { const t = parts.find(x => x.id === btn.dataset.editPart); editingTemplate = t ? { part: true, ...t } : null; render(); }; });
  body.querySelectorAll("[data-drop-part]").forEach(btn => {
    btn.onclick = () => {
      const t = parts.find(x => x.id === btn.dataset.dropPart);
      if (!t || !window.confirm("Delete the Quick Part " + t.name + "?")) return;
      saveParts(loadParts().filter(x => x.id !== t.id));
      render();
    };
  });
  body.querySelector("#template-new").onclick = () => { editingTemplate = { id: "", name: "", subject: "", html: "" }; render(); };
  body.querySelectorAll("[data-edit-template]").forEach(btn => { btn.onclick = () => { editingTemplate = list.find(t => t.id === btn.dataset.editTemplate) || null; render(); }; });
  body.querySelectorAll("[data-drop-template]").forEach(btn => {
    btn.onclick = () => {
      const t = list.find(x => x.id === btn.dataset.dropTemplate);
      if (!t || !window.confirm("Delete the template " + t.name + "?")) return;
      saveTemplates(list.filter(x => x.id !== t.id));
      render();
    };
  });
}

function inviteMarkup(meeting, to) {
  if (!meeting) return "";
  const who = addressList(to).map(recipientLabel);
  const note = meeting.source === "free"
    ? "Nothing in the thread names a time, so this is a free hour"
    : "Taken from this thread";
  return `<div class="invite compose-invite" id="compose-invite" data-source="${meeting.source === "free" ? "free" : "thread"}">
      <div class="invite-head"><span>Calendar invite</span><button type="button" class="linkish" id="invite-remove">Remove</button></div>
      <label class="field">Title<input id="invite-title" value="${esc(meeting.title || "")}"></label>
      <div class="invite-when">
        <label>Day${datePickHtml('id="invite-day"', isoFromDay(Number(meeting.day) || 0), "Day")}</label>
        <label>Start<input id="invite-start" value="${fmt(meeting.start)}" inputmode="numeric" autocomplete="off"></label>
        <label>End<input id="invite-end" value="${fmt(meeting.end)}" inputmode="numeric" autocomplete="off"></label>
      </div>
      <label class="field">Where<input id="invite-where" value="${esc(meeting.where || "")}" placeholder="Add a place"></label>
      <p class="invite-who">${esc(note)}${who.length ? " · with " + who.map(esc).join(", ") : ""}</p>
    </div>`;
}

// ---- Pictures: inline or attached, at Small, Medium, Large or Original ----
// Inline sizes are how wide the picture shows in the message; the pixels
// kept are twice that, so it stays sharp. Attached sizes are the longest edge.
const PICTURE_SIZES = {
  small: { label: "Small", inline: 240, attach: 640 },
  medium: { label: "Medium", inline: 480, attach: 1280 },
  large: { label: "Large", inline: 800, attach: 1920 },
  original: { label: "Original", inline: 0, attach: 0 }
};
// Microsoft takes about 3 MB of pictures in the message itself.
const INLINE_PICTURE_LIMIT = 2900000;
const pictureOriginals = new Map();

function isResizablePicture(type) {
  return /^image\/(jpeg|png|webp|bmp)$/i.test(String(type || ""));
}

function readDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That picture could not be read."));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

function loadPicture(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That picture could not be opened."));
    img.src = url;
  });
}

// A data URL of the picture with its longest edge at most `longest` pixels.
// PNG stays PNG (screenshots, transparency); everything else becomes JPEG.
async function scaledPicture(original, longest) {
  const img = await loadPicture(original.url);
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!isResizablePicture(original.type)) return { url: original.url, width: w, height: h, type: original.type };
  const scale = longest && Math.max(w, h) > longest ? longest / Math.max(w, h) : 1;
  if (scale === 1 && /^image\/(jpeg|png)$/i.test(original.type)) return { url: original.url, width: w, height: h, type: original.type };
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const pen = canvas.getContext("2d");
  const png = /png/i.test(original.type);
  if (!png) { pen.fillStyle = "#ffffff"; pen.fillRect(0, 0, canvas.width, canvas.height); }
  pen.imageSmoothingQuality = "high";
  pen.drawImage(img, 0, 0, canvas.width, canvas.height);
  const type = png ? "image/png" : "image/jpeg";
  return { url: canvas.toDataURL(type, 0.86), width: canvas.width, height: canvas.height, type };
}

function dataUrlBytes(url) {
  const text = String(url || "");
  const b64 = text.slice(text.indexOf(",") + 1);
  return Math.floor(b64.length * 3 / 4);
}

function dataUrlFile(url, name, type) {
  const b64 = url.slice(url.indexOf(",") + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  let fileName = name;
  if (type === "image/jpeg" && !/\.jpe?g$/i.test(name)) fileName = name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([bytes], fileName, { type });
}

function inlinePictureBytes(body) {
  return [...body.querySelectorAll("img")].reduce((sum, img) => sum + (/^data:/i.test(img.getAttribute("src") || "") ? dataUrlBytes(img.getAttribute("src")) : 0), 0);
}

// Redraw an inline picture at a size. Returns false if it would not fit.
async function sizeInlinePicture(img, size, body) {
  // A picture this code didn't put in (a reopened draft) keeps what it shows
  // now as its original, so a later, bigger size starts from that and not
  // from the last smaller copy.
  if (!img.dataset.pictureId || !pictureOriginals.has(img.dataset.pictureId)) {
    const id = img.dataset.pictureId || "pic" + Math.random().toString(36).slice(2, 10);
    const src = img.getAttribute("src") || "";
    pictureOriginals.set(id, { url: src, type: (src.match(/^data:([^;,]+)/) || [])[1] || "image/png" });
    img.dataset.pictureId = id;
  }
  const original = pictureOriginals.get(img.dataset.pictureId);
  const spec = PICTURE_SIZES[size] || PICTURE_SIZES.medium;
  const scaled = await scaledPicture(original, spec.inline * 2);
  const others = inlinePictureBytes(body) - (body.contains(img) ? dataUrlBytes(img.getAttribute("src")) : 0);
  if (others + dataUrlBytes(scaled.url) > INLINE_PICTURE_LIMIT) return false;
  img.src = scaled.url;
  img.dataset.size = size;
  const shown = spec.inline ? Math.min(spec.inline, scaled.width) : 0;
  if (shown) img.setAttribute("width", String(shown)); else img.removeAttribute("width");
  img.style.maxWidth = "100%";
  img.style.height = "auto";
  return true;
}

function pictureSizeBar(current, inline) {
  return `<div class="pic-size" role="group" aria-label="Picture size">${Object.entries(PICTURE_SIZES).map(([key, spec]) =>
    `<button type="button" data-pic-size="${key}" aria-pressed="${key === current}">${spec.label}</button>`).join("")}${inline ? `<button type="button" data-pic-remove title="Remove picture" aria-label="Remove picture">×</button>` : ""}</div>`;
}

function fileChips(names) {
  return (names || []).map(name => `<span class="file" data-name="${esc(name)}"><button class="open-file" type="button" data-open-file title="Open ${esc(name)}">${esc(name)}</button><button class="drop-file" type="button" data-drop-file aria-label="Remove ${esc(name)}">×</button></span>`).join("");
}

function historyMessages(msgId) {
  const msg = messageById(msgId);
  if (!msg) return [];
  const target = msg.draft && msg.replyTo ? messageById(msg.replyTo) : msg;
  if (!target || target.draft) return [];
  return messages
    .filter(item => item.thread === target.thread && !item.draft && item.seq <= target.seq)
    .sort((a, b) => b.seq - a.seq);
}

function historyWhen(m) {
  if (m.date && /^\d{4}-\d{2}-\d{2}$/.test(m.date)) {
    const parts = m.date.split("-").map(Number);
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const date = parts[2] + " " + months[parts[1] - 1] + " " + parts[0];
    if (m.time && /^\d/.test(m.time)) return date + " " + m.time;
    return m.time ? date + " · " + m.time : date;
  }
  return m.time || "";
}

function historyAddress(email, name) {
  const mail = String(email || "").trim();
  const label = String(name || "").trim();
  if (mail && label && label.toLowerCase() !== mail.toLowerCase()) return label + " <" + mail + ">";
  return mail || label;
}

function historyTo(m) {
  const own = ownAddresses();
  const fromSelf = own.has((m.email || "").toLowerCase()) || messageBox(m) === "sent";
  const others = addressList(m.to, m.cc).map(email => historyAddress(email, recipientLabel(email)));
  if (fromSelf) return others.join(", ") || "someone";
  const acct = accounts[m.account];
  const me = historyAddress(acct && acct.email, acct && (acct.yourName || acct.name)) || "me";
  return [me, ...others].join(", ");
}

function historyBlock(m, allowRemote) {
  const allow = allowRemote === true ? true : allowRemoteFor(m);
  const body = m.bodyHtml ? fittedMailHtml(withInlineImages(m, m.bodyHtml), allow) : `<p>${esc(m.body || m.preview || "")}</p>`;
  const shown = m.bodyHtml && allowRemote !== true;
  const from = esc(m.from) + (m.email ? " &lt;" + esc(m.email) + "&gt;" : "");
  return `<article class="history-item">
    <div class="history-head">
      <div><b>From</b> ${from}</div>
      <div><b>Sent</b> ${esc(historyWhen(m))}</div>
      <div><b>To</b> ${esc(historyTo(m))}</div>
      <div><b>Subject</b> ${esc(m.subject || "")}</div>
    </div>
    <div class="history-body${shown ? " mail-fit" : ""}">${shown ? `<div class="letter-fit">${body}</div>` : body}</div>
  </article>`;
}

function historyMarkup(msgId, open) {
  const items = historyMessages(msgId);
  if (!items.length) return "";
  const expanded = open === true;
  const label = expanded ? "Hide message history" : "Show message history";
  return `<button class="history-toggle" type="button" id="show-history" aria-expanded="${expanded ? "true" : "false"}" title="${label}" aria-label="${label}"><svg width="20" height="8" viewBox="0 0 20 8" aria-hidden="true"><circle cx="3" cy="4" r="1.35" fill="currentColor"/><circle cx="10" cy="4" r="1.35" fill="currentColor"/><circle cx="17" cy="4" r="1.35" fill="currentColor"/></svg></button>
    <div class="message-history" id="message-history"${expanded ? "" : " hidden"}>${historyBlock(items[0])}</div>`;
}

// Mail apps add their own gaps to bare paragraphs, so the spacing typed
// here is written into the message itself.
const OUT_FONT = "font-family: Aptos, Calibri, 'Segoe UI', Arial, sans-serif; font-size: 12pt; line-height: 1.4;";

// Colours that only mean "the screen was dark": a near-black grey
// background and near-white grey text. They come with text copied from a
// dark window, and sent on they make a black box (2026-10-23). The
// signature and any other colour are left as written.
function stripThemeColours(root) {
  const tone = value => {
    const c = colourSample(value);
    if (!c || c.a < 0.35) return null;
    const max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b);
    return { light: (max + min) / 510, sat: max === min ? 0 : (max - min) / max };
  };
  root.querySelectorAll("[style], font[color]").forEach(el => {
    if (el.closest(".body-sig")) return;
    const style = el.style;
    const fill = style.backgroundColor || (/^\s*(#|rgb|hsl)/i.test(style.background || "") ? style.background : "");
    const bg = fill && tone(fill);
    if (bg && bg.sat < 0.15 && bg.light < 0.35) {
      style.removeProperty("background");
      style.removeProperty("background-color");
    }
    const ink = style.color && tone(style.color);
    if (ink && ink.sat < 0.15 && ink.light > 0.75) style.removeProperty("color");
    const fontInk = el.tagName === "FONT" && tone(el.getAttribute("color"));
    if (fontInk && fontInk.sat < 0.15 && fontInk.light > 0.75) el.removeAttribute("color");
    if (el.hasAttribute("style") && !String(el.getAttribute("style")).trim()) el.removeAttribute("style");
  });
}

function applyColour(body, kind, colour) {
  const write = body.querySelector(".body-write") || body;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !write.contains(sel.anchorNode)) { body.focus(); return false; }
  document.execCommand("styleWithCSS", false, true);
  if (kind === "hilite") document.execCommand("hiliteColor", false, colour || "transparent");
  else document.execCommand("foreColor", false, colour || "inherit");
  // "No highlight" and "Automatic" leave no trace in the mail.
  if (!colour) {
    write.querySelectorAll("[style]").forEach(el => {
      if (kind === "hilite" && /^(transparent|rgba\(0, 0, 0, 0\))$/.test(el.style.backgroundColor)) el.style.removeProperty("background-color");
      if (kind === "fore" && el.style.color === "inherit") el.style.removeProperty("color");
      if (!String(el.getAttribute("style") || "").trim()) el.removeAttribute("style");
    });
  }
  markDarkInks(body);
  return true;
}

function bindColourButtons(form, body, changed) {
  form.querySelectorAll(".format-bar [data-colour], .format-bar [data-colour-menu]").forEach(btn => btn.addEventListener("mousedown", e => e.preventDefault()));
  form.querySelectorAll(".format-bar [data-colour]").forEach(btn => {
    btn.onclick = () => { if (applyColour(body, btn.dataset.colour, lastColour(btn.dataset.colour))) changed(); };
  });
  form.querySelectorAll(".format-bar [data-colour-menu]").forEach(btn => {
    btn.onclick = () => {
      const kind = btn.dataset.colourMenu;
      let menu = document.getElementById("colour-menu");
      if (menu && menu.dataset.kind === kind) { menu.remove(); return; }
      if (menu) menu.remove();
      menu = document.createElement("div");
      menu.id = "colour-menu";
      menu.className = "colour-menu";
      menu.dataset.kind = kind;
      menu.setAttribute("role", "menu");
      menu.innerHTML = colourMenuHtml(kind);
      document.body.appendChild(menu);
      const at = btn.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(at.left - 30, innerWidth - menu.offsetWidth - 8)) + "px";
      menu.style.top = (at.bottom + 4) + "px";
      const close = () => { menu.remove(); document.removeEventListener("mousedown", outside, true); };
      function outside(ev) { if (!menu.contains(ev.target) && ev.target !== btn) close(); }
      document.addEventListener("mousedown", outside, true);
      menu.addEventListener("mousedown", e => e.preventDefault());
      menu.addEventListener("click", ev => {
        const pick = ev.target.closest("[data-pick-colour]");
        if (!pick) return;
        const colour = pick.dataset.pickColour;
        if (colour) {
          try { localStorage.setItem("mailroom-colour-" + kind, colour); } catch (e) {}
          const apply = form.querySelector(`[data-colour="${kind}"]`);
          if (apply) apply.style.setProperty("--swatch", colour);
        }
        close();
        if (applyColour(body, kind, colour)) changed();
      });
    };
  });
}

function outgoingHtml(html) {
  const doc = new DOMParser().parseFromString("<div>" + String(html || "") + "</div>", "text/html");
  const root = unparkRemote(doc.body.firstElementChild);
  stripThemeColours(root);
  root.querySelectorAll("[data-dark-ink], [data-mark-bg]").forEach(el => {
    el.removeAttribute("data-dark-ink");
    el.removeAttribute("data-mark-bg");
    el.style.removeProperty("--dark-ink");
    el.style.removeProperty("--mark-bg");
    if (!String(el.getAttribute("style") || "").trim()) el.removeAttribute("style");
  });
  root.querySelectorAll(".body-write p, .body-write div, .body-sig p, .body-write li, :scope > p").forEach(el => {
    const style = el.getAttribute("style") || "";
    if (!/margin/i.test(style)) el.setAttribute("style", (style ? style.replace(/;?\s*$/, ";") + " " : "") + "margin: 0;");
  });
  root.querySelectorAll("img[data-picture-id], img[data-size]").forEach(img => {
    img.removeAttribute("data-picture-id");
    img.removeAttribute("data-size");
  });
  root.querySelectorAll(".body-sig").forEach(el => {
    el.removeAttribute("contenteditable");
    el.removeAttribute("data-sig-id");
    if (!el.getAttribute("style")) el.setAttribute("style", "margin-top: 8px;");
  });
  return '<div style="' + OUT_FONT + '">' + root.innerHTML + "</div>";
}

// Quoted mail is someone else's: any signature source it carries is theirs,
// and must not be redrawn (or sent) as if it were yours.
function quotedBodyHtml(html) {
  const doc = new DOMParser().parseFromString(sanitizeMailHtml(html, false), "text/html");
  doc.querySelectorAll("[data-sig-src]").forEach(el => el.removeAttribute("data-sig-src"));
  return doc.body ? doc.body.innerHTML : "";
}

// The message being answered, quoted the way Outlook quotes it, so other
// mail apps (and Mailroom) recognise it and can fold it away.
function quotedForSend(m) {
  const from = esc(m.from) + (m.email ? " &lt;" + esc(m.email) + "&gt;" : "");
  const body = m.bodyHtml ? quotedBodyHtml(m.bodyHtml) : `<p>${esc(m.body || m.preview || "")}</p>`;
  return `<div id="appendonsend"></div><p style="margin: 0;"><br></p><hr style="display: inline-block; width: 98%;" tabindex="-1">`
    + `<div id="divRplyFwdMsg" dir="ltr" style="${OUT_FONT}"><b>From:</b> ${from}<br><b>Sent:</b> ${esc(historyWhen(m))}<br><b>To:</b> ${esc(historyTo(m))}<br><b>Subject:</b> ${esc(m.subject || "")}</div>`
    + `<p style="margin: 0;"><br></p><div style="${OUT_FONT}">${body}</div>`;
}

// A reply or forward quotes the whole letter, so its text has to be on
// hand before the body is built: an older opened letter is dropped and read
// again (#293), and after a restart it was never read. Without it the quote
// was the 90-character preview (3.10.11). Resolves to whether it is there.
const QUOTE_WAIT_MS = 20000;
async function quoteReady(form) {
  if (!form || form.dataset.kind !== "reply" || !inDesktop()) return true;
  const target = () => historyMessages(form.dataset.msg || "")[0];
  const missing = () => { const m = target(); return !!(m && m.live && (m.needsBody || !m.bodyHtml)); };
  if (!missing()) return true;
  const first = target();
  // Its text was dropped without the mark that it has to be read again.
  if (!first.needsBody) first.needsBody = true;
  await ensureMessageBody(first);
  // A read already on its way is waited for, not asked for twice.
  const until = Date.now() + QUOTE_WAIT_MS;
  while (missing() && bodyLoads.has(first.id) && Date.now() < until) await new Promise(done => setTimeout(done, 100));
  return !missing();
}

function sentBody(form) {
  const written = outgoingHtml(form.querySelector("#compose-body").innerHTML);
  if (form.dataset.kind !== "reply") return written;
  const target = historyMessages(form.dataset.msg || "")[0];
  if (!target) return written;
  return written + quotedForSend(target);
}

function recipientChip(email) {
  const name = recipientLabel(email);
  const shown = name && name.toLowerCase() !== String(email).toLowerCase() ? name : email;
  return `<span class="recip-chip" title="${esc(email)}">${esc(shown)}</span>`;
}

function composeWhoHtml(to, cc, bcc, actions) {
  const line = (label, value) => {
    const people = addressList(value);
    if (!people.length) return "";
    return `<div class="who-line-row" data-edit-recipients role="button" tabindex="0" title="Change recipients"><b>${label}</b><span class="recip-chips">${people.map(recipientChip).join("")}</span></div>`;
  };
  const toLine = line("To", to) || `<div class="who-line-row" data-edit-recipients role="button" tabindex="0" title="Change recipients"><b>To</b><span class="recip-chips"><span class="recip-chip empty">someone</span></span></div>`;
  const head = actions ? `<div class="who-row">${toLine}${actions}</div>` : toLine;
  return `<div class="compose-who">${head}${line("Cc", cc)}${line("Bcc", bcc)}</div>`;
}

// Font colour and highlight (2026-10-23), with Outlook's colours. The last
// one used is on the button.
const FORE_COLOURS = [["Black", "#000000"], ["Grey", "#7f7f7f"], ["Dark red", "#c00000"], ["Red", "#ff0000"], ["Orange", "#ed7d31"], ["Gold", "#ffc000"], ["Green", "#00b050"], ["Light green", "#70ad47"], ["Blue", "#0070c0"], ["Dark blue", "#002060"], ["Purple", "#7030a0"], ["Pink", "#e3008c"]];
const HILITE_COLOURS = [["Yellow", "#ffff00"], ["Bright green", "#00ff00"], ["Turquoise", "#00ffff"], ["Pink", "#ff00ff"], ["Orange", "#ffc000"], ["Grey", "#c0c0c0"]];
function lastColour(kind) {
  const fallback = kind === "hilite" ? "#ffff00" : "#c00000";
  try { return localStorage.getItem("mailroom-colour-" + kind) || fallback; } catch (e) { return fallback; }
}

function colourMenuHtml(kind) {
  const list = kind === "hilite" ? HILITE_COLOURS : FORE_COLOURS;
  const none = kind === "hilite" ? "No highlight" : "Automatic";
  return `<div class="colour-grid">${list.map(([name, hex]) => `<button type="button" role="menuitem" class="colour-swatch" data-pick-colour="${hex}" title="${esc(name)}" aria-label="${esc(name)}" style="background:${hex}"></button>`).join("")}</div><button type="button" role="menuitem" class="colour-none" data-pick-colour="">${none}</button>`;
}

// Fonts and sizes offered in compose, as Outlook's. The first is what a
// message uses when nothing is chosen (OUT_FONT).
const FONT_FACES = [
  ["Aptos", "Aptos, Calibri, 'Segoe UI', Arial, sans-serif"],
  ["Calibri", "Calibri, Carlito, sans-serif"],
  ["Arial", "Arial, Helvetica, sans-serif"],
  ["Georgia", "Georgia, serif"],
  ["Times New Roman", "'Times New Roman', Times, serif"],
  ["Verdana", "Verdana, sans-serif"],
  ["Courier New", "'Courier New', Courier, monospace"]
];
const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
const DEFAULT_FONT_SIZE = 12;
// What More formatting (…) holds, in Outlook's order.
const MORE_FORMATS = [
  ["justifyLeft", "Align left"], ["justifyCenter", "Centre"], ["justifyRight", "Align right"],
  ["outdent", "Decrease indent"], ["indent", "Increase indent"],
  ["superscript", "Superscript"], ["subscript", "Subscript"],
  ["removeFormat", "Clear formatting"]
];

// The symbols offered in compose (#254), each with the words that find it.
const SYMBOLS = [
  ["€", "Euro"], ["£", "Pound"], ["¥", "Yen, yuan"], ["¢", "Cent"], ["§", "Section"], ["¶", "Paragraph, pilcrow"],
  ["©", "Copyright"], ["®", "Registered"], ["™", "Trademark"], ["°", "Degree"], ["№", "Number, numero"], ["•", "Bullet, dot"],
  ["–", "En dash"], ["—", "Em dash"], ["…", "Ellipsis"], ["“", "Left double quote"], ["”", "Right double quote"], ["’", "Apostrophe, right single quote"],
  ["«", "Left guillemet, quote"], ["»", "Right guillemet, quote"], ["¿", "Inverted question mark"], ["¡", "Inverted exclamation mark"], ["†", "Dagger"], ["‡", "Double dagger"],
  ["±", "Plus or minus"], ["×", "Multiply, times"], ["÷", "Divide"], ["≈", "About, almost equal"], ["≠", "Not equal"], ["∞", "Infinity"],
  ["≤", "Less than or equal"], ["≥", "Greater than or equal"], ["√", "Square root"], ["∑", "Sum, sigma"], ["µ", "Micro, mu"], ["π", "Pi"],
  ["½", "One half, fraction"], ["¼", "One quarter, fraction"], ["¾", "Three quarters, fraction"], ["¹", "Superscript one"], ["²", "Squared, superscript two"], ["³", "Cubed, superscript three"],
  ["←", "Left arrow"], ["→", "Right arrow"], ["↑", "Up arrow"], ["↓", "Down arrow"], ["⇒", "Implies, double arrow"], ["Ω", "Omega, ohm"],
  ["✓", "Check mark, tick"], ["✗", "Cross, ballot x"], ["☐", "Empty box, checkbox"], ["☑", "Ticked box, checked checkbox"], ["★", "Star, filled"], ["☆", "Star, outline"]
];
const SYMBOL_RECENTS = 8;

// The last symbols used, newest first.
function recentSymbols() {
  try {
    const kept = JSON.parse(localStorage.getItem("mailroom-symbols") || "[]");
    return (Array.isArray(kept) ? kept : []).map(sign => SYMBOLS.find(([s]) => s === sign)).filter(Boolean).slice(0, SYMBOL_RECENTS);
  } catch (e) { return []; }
}

function keepRecentSymbol(sign) {
  const signs = [sign, ...recentSymbols().map(([s]) => s).filter(s => s !== sign)].slice(0, SYMBOL_RECENTS);
  try { localStorage.setItem("mailroom-symbols", JSON.stringify(signs)); } catch (e) {}
}

// Every word typed has to begin a word of the name, or be the symbol itself.
function findSymbols(text) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return SYMBOLS.filter(([sign, name]) => {
    const names = name.toLowerCase().split(/[\s,]+/);
    return words.every(w => w === sign.toLowerCase() || names.some(n => n.startsWith(w)));
  });
}

// The symbol picker, under a button of the format bar. The keyboard stays in
// its search box: arrows move over the grid, Enter picks, Escape closes.
function openSymbolPicker(anchor, pick, closed) {
  const old = document.getElementById("symbol-menu");
  if (old) { old.close(); closed(); return; }
  const menu = document.createElement("div");
  menu.id = "symbol-menu";
  menu.className = "symbol-menu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "Insert a symbol");
  menu.innerHTML = `<input type="search" id="symbol-find" placeholder="Find a symbol" aria-label="Find a symbol" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="symbol-list"><div id="symbol-list" role="listbox" aria-label="Symbols"></div><div class="symbol-name" aria-hidden="true"></div>`;
  document.body.appendChild(menu);
  const find = menu.querySelector("#symbol-find");
  const list = menu.querySelector("#symbol-list");
  const name = menu.querySelector(".symbol-name");
  let at = 0;
  const cells = () => [...list.querySelectorAll("[data-symbol]")];
  const show = (index) => {
    const all = cells();
    at = Math.max(0, Math.min(all.length - 1, index));
    all.forEach((cell, i) => cell.setAttribute("aria-selected", String(i === at)));
    const cell = all[at];
    name.textContent = cell ? cell.title : "";
    if (cell) { find.setAttribute("aria-activedescendant", cell.id); cell.scrollIntoView({ block: "nearest" }); }
    else find.removeAttribute("aria-activedescendant");
  };
  const paint = () => {
    const recent = find.value.trim() ? [] : recentSymbols();
    const found = findSymbols(find.value);
    let id = 0;
    const grid = (items) => `<div class="symbol-grid" role="group">${items.map(([sign, label]) => `<button type="button" tabindex="-1" role="option" id="symbol-${id++}" data-symbol="${sign}" title="${esc(label.split(",")[0])}" aria-label="${esc(label.split(",")[0])}">${sign}</button>`).join("")}</div>`;
    list.innerHTML = (recent.length ? `<p>Recent</p>${grid(recent)}<p>All symbols</p>` : "") + (found.length ? grid(found) : `<p>No symbol by that name.</p>`);
    show(0);
  };
  // Up and Down go to the nearest symbol on the next line, over the headings.
  const move = (dir) => {
    const all = cells();
    const here = all[at];
    if (!here) return;
    const from = here.getBoundingClientRect();
    for (let i = at + dir; i >= 0 && i < all.length; i += dir) {
      const to = all[i].getBoundingClientRect();
      if (dir > 0 ? to.top <= from.top : to.top >= from.top) continue;
      const line = all.filter(cell => cell.getBoundingClientRect().top === to.top);
      show(all.indexOf(line[Math.min(line.length - 1, at - all.findIndex(cell => cell.getBoundingClientRect().top === from.top))]));
      return;
    }
  };
  const close = () => {
    menu.remove();
    document.removeEventListener("mousedown", outside, true);
    window.removeEventListener("resize", close);
  };
  function outside(ev) { if (!menu.contains(ev.target) && !anchor.contains(ev.target)) close(); }
  const choose = (cell) => {
    if (!cell) return;
    keepRecentSymbol(cell.dataset.symbol);
    close();
    pick(cell.dataset.symbol);
  };
  menu.close = close;
  document.addEventListener("mousedown", outside, true);
  window.addEventListener("resize", close);
  list.addEventListener("mousedown", ev => ev.preventDefault());
  list.addEventListener("mousemove", ev => { const cell = ev.target.closest("[data-symbol]"); if (cell) { const i = cells().indexOf(cell); if (i !== at) show(i); } });
  list.addEventListener("click", ev => choose(ev.target.closest("[data-symbol]")));
  find.addEventListener("input", paint);
  menu.addEventListener("keydown", ev => {
    ev.stopPropagation();
    const step = { ArrowRight: () => show(at + 1), ArrowLeft: () => show(at - 1), ArrowDown: () => move(1), ArrowUp: () => move(-1), Enter: () => choose(cells()[at]), Escape: () => { close(); closed(); }, Tab: () => { close(); closed(); } }[ev.key];
    if (!step || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    ev.preventDefault();
    step();
  });
  paint();
  const spot = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(spot.left - 30, innerWidth - menu.offsetWidth - 8)) + "px";
  const below = spot.bottom + 4;
  menu.style.top = (below + menu.offsetHeight + 8 <= innerHeight ? below : Math.max(8, spot.top - menu.offsetHeight - 4)) + "px";
  find.focus();
}

// The formatting bar, laid out as Outlook's Message ribbon: undo, font and
// size, text styles, colours, lists, more, then Attach and Link.
function formatBarHtml({ attach = true, assistant = true, hidden = false } = {}) {
  const skip = ` tabindex="-1"`;
  const sep = `<span class="fmt-sep" aria-hidden="true"></span>`;
  const icon = (cmd, label, path) => `<button type="button" class="format-icon" data-cmd="${cmd}"${skip} title="${label}" aria-label="${label}"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">${path}</svg></button>`;
  return `<div class="format-bar" aria-label="Formatting"${hidden ? " hidden" : ""}>
          ${icon("undo", "Undo", '<path d="M5.5 4.5L2.8 7.2l2.7 2.7M3 7.2h6.4a3.6 3.6 0 010 7.2H7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>')}
          ${icon("redo", "Redo", '<path d="M10.5 4.5l2.7 2.7-2.7 2.7M13 7.2H6.6a3.6 3.6 0 000 7.2H9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>')}
          ${sep}
          <select class="font-face" data-font-face${skip} title="Font" aria-label="Font">${FONT_FACES.map(([name, stack]) => `<option value="${esc(stack)}">${esc(name)}</option>`).join("")}</select>
          <select class="font-size" data-font-size${skip} title="Font size" aria-label="Font size">${FONT_SIZES.map(n => `<option value="${n}"${n === DEFAULT_FONT_SIZE ? " selected" : ""}>${n}</option>`).join("")}</select>
          <button type="button" class="format-icon size-step" data-cmd="grow"${skip} title="Larger text (Ctrl+Shift+>)" aria-label="Larger text"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 13L5.6 3.2h.8L10.2 13M3.2 9.6h5.6M11.2 5.4l1.7-1.9 1.7 1.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button type="button" class="format-icon size-step" data-cmd="shrink"${skip} title="Smaller text (Ctrl+Shift+<)" aria-label="Smaller text"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.8 13l2.9-7.4h.6L9.2 13M3.9 10.4h4.2M11.2 3.6l1.7 1.9 1.7-1.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          ${sep}
          <button type="button" data-cmd="bold"${skip} title="Bold" aria-label="Bold"><b>B</b></button>
          <button type="button" data-cmd="italic"${skip} title="Italic" aria-label="Italic"><i>I</i></button>
          <button type="button" data-cmd="underline"${skip} title="Underline" aria-label="Underline"><u>U</u></button>
          <button type="button" data-cmd="strikeThrough"${skip} title="Strikethrough" aria-label="Strikethrough"><s>S</s></button>
          <span class="colour-split"><button type="button" class="colour-apply" data-colour="fore"${skip} title="Font colour" aria-label="Font colour" style="--swatch:${esc(lastColour("fore"))}"><span class="colour-a">A</span><span class="colour-bar"></span></button><button type="button" class="colour-more" data-colour-menu="fore"${skip} title="Font colours" aria-label="Font colours" aria-haspopup="menu">▾</button></span>
          <span class="colour-split"><button type="button" class="colour-apply" data-colour="hilite"${skip} title="Highlight" aria-label="Highlight" style="--swatch:${esc(lastColour("hilite"))}"><svg width="14" height="12" viewBox="0 0 16 14" aria-hidden="true"><path d="M3.5 9.5l6.8-6.8 2.5 2.5-6.8 6.8H3.5V9.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg><span class="colour-bar"></span></button><button type="button" class="colour-more" data-colour-menu="hilite"${skip} title="Highlight colours" aria-label="Highlight colours" aria-haspopup="menu">▾</button></span>
          <button type="button" class="format-icon" data-cmd="insertUnorderedList"${skip} title="Bullets" aria-label="Bullets"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="4" r="1.2" fill="currentColor"/><circle cx="3" cy="8" r="1.2" fill="currentColor"/><circle cx="3" cy="12" r="1.2" fill="currentColor"/><path d="M6.5 4h7M6.5 8h7M6.5 12h7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button>
          <button type="button" class="format-icon" data-cmd="insertOrderedList"${skip} title="Numbers" aria-label="Numbers"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.2 2.9l1.1-.6v3.4M2.1 7.6c.3-.5 1.9-.6 1.9.4 0 .7-1.9 1.6-1.9 2.2h2M2.2 11.9c.4-.4 1.8-.4 1.8.4 0 .5-.5.7-1 .7.6 0 1.1.2 1.1.8 0 .9-1.5.9-2 .4" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 4h7M6.5 8.6h7M6.5 13h7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button>
          <button type="button" class="format-icon format-more" data-format-more${skip} title="More formatting" aria-label="More formatting" aria-haspopup="menu">…</button>
          ${sep}
          ${attach ? `<button class="attach-btn" type="button" id="add-file"${skip} title="Attach" aria-label="Attach"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 8.4l3.1-3.1a1.9 1.9 0 012.7 2.7L7.8 12.2a3 3 0 01-4.2-4.2L8 3.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button>
          <input class="file-picker" id="compose-file-picker" type="file" multiple tabindex="-1" aria-hidden="true">` : ""}
          <button type="button" class="format-icon" data-cmd="link"${skip} title="Link" aria-label="Link"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.9 9.1a2.5 2.5 0 003.5 0l2.3-2.3a2.5 2.5 0 00-3.5-3.5l-.9.9M9.1 6.9a2.5 2.5 0 00-3.5 0L3.3 9.2a2.5 2.5 0 003.5 3.5l.9-.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button type="button" class="format-icon symbol-btn" data-cmd="symbol"${skip} title="Symbol" aria-label="Symbol" aria-haspopup="dialog"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.6 13h3.6v-1.7A4.9 4.9 0 013.2 7a4.8 4.8 0 019.6 0 4.9 4.9 0 01-3 4.3V13h3.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button type="button" class="format-icon parts-btn" data-cmd="parts"${skip} title="Quick Parts" aria-label="Quick Parts" aria-haspopup="dialog"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.6" width="12" height="10.8" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.6 5.8h6.8M4.6 10.4h3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M9 8.6h2.6v2.2H9z" fill="currentColor"/></svg></button>
          <button type="button" class="format-icon" data-cmd="availability"${skip} title="Share availability" aria-label="Share availability"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.2" y="3.2" width="11.6" height="10.6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.2 6.4h11.6M5.4 1.8v2.6M10.6 1.8v2.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M5.6 10.2l1.6 1.5 3.2-3.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          ${assistant ? assistantButtonHtml() : ""}
        </div>`;
}

function composeMarkup({ mode, title, msgId, fromId, to, cc, bcc, attachments, subject, bodyHtml, meeting, kind, hideAddress, includeHistory, openHistory, bare }) {
  // In the compact reply, chips show Cc and Bcc; the fields open on demand.
  const ccOn = !hideAddress && !!String(cc || "").trim();
  const bccOn = !hideAddress && !!String(bcc || "").trim();
  const discardButton = `<button class="icon-btn" type="button" id="cancel" title="Discard" aria-label="Discard"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6.5h11M8 6.4V4.8h4v1.6M7.2 6.5l.5 8.8h4.6l.5-8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  const formatBar = formatBarHtml();
  // An inline reply has no formatting bar, as in Outlook; Format text shows it.
  const formatOn = (() => { try { return localStorage.getItem("mailroom-format-bar") === "1"; } catch (e) { return false; } })();
  const formatToggle = `<button class="icon-btn format-toggle" type="button" id="format-toggle" title="Format text" aria-label="Format text" aria-pressed="${formatOn}"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 15L7.6 4.5h.8L12.5 15M5 11.3h6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.8 14.6l3.6-3.6 1.3 1.3-3.6 3.6h-1.3z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg></button>`;
  const sendLater = inDesktop() ? `<button class="icon-btn send-later" type="button" id="send-later" title="Send later" aria-label="Send later"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10.5" r="6.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10 7.2v3.5l2.4 1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : "";
  // Importance and a read receipt, as Outlook's message options.
  const templatesButton = `<button class="icon-btn templates-btn" type="button" id="compose-templates" title="Templates" aria-label="Templates" aria-haspopup="menu"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="2.8" width="12" height="14.4" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7 7h6M7 10h6M7 13h3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>`;
  const sendOptions = `<button class="icon-btn send-options" type="button" id="send-options" title="Message options" aria-label="Message options" aria-haspopup="menu"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v8.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="15.3" r="1.2" fill="currentColor"/></svg></button>`;
  const signatureButton = `<button class="icon-btn signature-btn" type="button" id="compose-signature" title="Signature" aria-label="Signature" aria-haspopup="menu"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 14.5c1.6-3.2 3.4-6.6 4.6-6.6 1.5 0-1.2 6.6.6 6.6 1.3 0 2.2-3.2 3.4-3.2.9 0 .5 2.2 1.5 2.2.6 0 1-.6 1.5-1.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 17h14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>`;
  if (mode === "pop") {
    return `<form class="pop-form" id="compose-form" data-msg="${esc(msgId || "")}" data-kind="${esc(kind || "new")}">
      ${formatBar}
      <div class="compose-bar">
        <button class="primary" type="submit">Send</button><span class="compose-save" id="compose-save" aria-live="polite"></span>${sendLater}${sendOptions}${templatesButton}${signatureButton}
        <span class="compose-spacer"></span>
        ${discardButton}
      </div>
      <label class="pop-row">
        <span class="pop-label">From</span>
        <select name="from" id="compose-from">${fromOptions(fromId)}</select>
        <input id="compose-alias" class="alias-entry" hidden autocomplete="off" spellcheck="false" placeholder="name@example.com" aria-label="Send from this address">
      </label>
      <div class="pop-row pop-to">
        <label class="pop-label" for="compose-to">To</label>
        <input name="to" id="compose-to" value="${esc(recipientFieldValue(to || ""))}" autocomplete="off">
        <div class="suggest" id="to-suggest" hidden></div>
        <span class="pop-cc">
          <button type="button" class="linkish" id="show-cc" tabindex="-1"${ccOn ? " hidden" : ""}>Cc</button>
          <button type="button" class="linkish" id="show-bcc" tabindex="-1"${bccOn ? " hidden" : ""}>Bcc</button>
        </span>
      </div>
      <div class="pop-row" id="cc-field"${ccOn ? "" : " hidden"}>
        <label class="pop-label" for="compose-cc">Cc</label>
        <input name="cc" id="compose-cc" value="${esc(recipientFieldValue(cc || ""))}" autocomplete="off">
        <div class="suggest" id="cc-suggest" hidden></div>
      </div>
      <div class="pop-row" id="bcc-field"${bccOn ? "" : " hidden"}>
        <label class="pop-label" for="compose-bcc">Bcc</label>
        <input name="bcc" id="compose-bcc" value="${esc(recipientFieldValue(bcc || ""))}" autocomplete="off">
        <div class="suggest" id="bcc-suggest" hidden></div>
      </div>
      <label class="pop-row pop-subject">
        <input name="subject" id="compose-subject" value="${esc(subject || "")}" placeholder="Add a subject">
      </label>
      <div class="files" id="compose-files">${fileChips(attachments)}</div>
      ${inviteMarkup(meeting, to)}
      <div class="compose-canvas">
        <div id="compose-body" class="html-body" contenteditable="true" role="textbox" aria-multiline="true">${editorHtml(bodyHtml || "<p><br></p>")}</div>
        ${kind === "reply" && includeHistory !== false ? historyMarkup(msgId, openHistory) : ""}
      </div>
    </form>`;
  }
  const cls = mode === "inline" ? "inline-reply" : "pane-compose";
  const popOutButton = `<button class="icon-btn" type="button" id="pop-out" title="Pop out" aria-label="Pop out"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M8.2 4.6H4.8v10.6h10.6V11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10.6 9.4L15.6 4.4M12.2 4.4h3.4V7.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  const commandBar = `<div class="compose-bar">
        <button class="primary" type="submit">Send</button><span class="compose-save" id="compose-save" aria-live="polite"></span>${sendLater}${sendOptions}${templatesButton}${signatureButton}
        <span class="compose-spacer"></span>
        ${discardButton}
        ${popOutButton}
      </div>`;
  // Inline and pane are the only in-window composes; the rest pop out.
  const bar = commandBar;
  const address = `<label class="field">
        <span class="compose-label">From</span>
        <select name="from" id="compose-from">${fromOptions(fromId)}</select>
        <input id="compose-alias" class="alias-entry" hidden autocomplete="off" spellcheck="false" placeholder="name@example.com" aria-label="Send from this address">
      </label>
      <div class="field" id="to-field">
        <label class="compose-label" for="compose-to">To</label>
        <input name="to" id="compose-to" value="${esc(recipientFieldValue(to || ""))}" autocomplete="off">
        <div class="suggest" id="to-suggest" hidden></div>
        ${hideAddress ? "" : `<span class="cc-links">
          <button type="button" class="linkish" id="show-cc" tabindex="-1"${ccOn ? " hidden" : ""}>Cc</button>
          <button type="button" class="linkish" id="show-bcc" tabindex="-1"${bccOn ? " hidden" : ""}>Bcc</button>
        </span>`}
      </div>
      <div class="field" id="cc-field"${ccOn ? "" : " hidden"}>
        <label class="compose-label" for="compose-cc">Cc</label>
        <input name="cc" id="compose-cc" value="${esc(recipientFieldValue(cc || ""))}" autocomplete="off">
        <div class="suggest" id="cc-suggest" hidden></div>
      </div>
      <div class="field" id="bcc-field"${bccOn ? "" : " hidden"}>
        <label class="compose-label" for="compose-bcc">Bcc</label>
        <input name="bcc" id="compose-bcc" value="${esc(recipientFieldValue(bcc || ""))}" autocomplete="off">
        <div class="suggest" id="bcc-suggest" hidden></div>
      </div>
      <label class="field compose-subject">
        <span class="compose-label">Subject</span>
        <input name="subject" id="compose-subject" value="${esc(subject || "")}" placeholder="Add a subject">
      </label>`;
  const addressBlock = hideAddress ? `<div class="compose-address">${address}</div>` : address;
  const ccButtons = `<span class="who-cc"><button type="button" class="linkish" id="show-cc" tabindex="-1"${ccOn ? " hidden" : ""}>Cc</button><button type="button" class="linkish" id="show-bcc" tabindex="-1"${bccOn ? " hidden" : ""}>Bcc</button></span>`;
  const who = hideAddress ? composeWhoHtml(to, cc, bcc, ccButtons) : "";
  const inlineReply = mode === "inline";
  // An inline reply's bar starts hidden, as in Outlook, so Attach sits by Send.
  const replyAttach = inlineReply ? formatToggle + assistantButtonHtml("icon-btn reply-assist") + `<button class="icon-btn attach-btn" type="button" id="add-file" title="Attach" aria-label="Attach"><svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 8.4l3.1-3.1a1.9 1.9 0 012.7 2.7L7.8 12.2a3 3 0 01-4.2-4.2L8 3.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button><input class="file-picker" id="compose-file-picker" type="file" multiple tabindex="-1" aria-hidden="true">` : "";
  return `<form class="${cls}" id="compose-form" data-msg="${esc(msgId || "")}" data-kind="${esc(kind || "new")}">
      ${inlineReply ? bar.replace('<span class="compose-spacer"></span>', replyAttach + '<span class="compose-spacer"></span>') : bar}
      ${who}
      ${addressBlock}
      <div class="files" id="compose-files">${fileChips(attachments)}</div>
      ${inviteMarkup(meeting, to)}
      <div class="field compose-message">${mode === "pane" || bare ? "" : "Message"}
        ${inlineReply ? formatBarHtml({ attach: false, assistant: false, hidden: !formatOn }) : formatBar}
        <div class="compose-canvas">
          <div id="compose-body" class="html-body" contenteditable="true" role="textbox" aria-multiline="true">${editorHtml(bodyHtml || "<p><br></p>")}</div>
          ${kind === "reply" && includeHistory !== false ? historyMarkup(msgId, openHistory) : ""}
        </div>
      </div>
    </form>`;
}

function placeCaretEnd(node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// Pasted text takes the message's own paragraphs (2026-10-27), like
// Outlook's "merge formatting": bold, italic, underline, links and lists
// stay; fonts, sizes, colours and spacing go. Text copied from a terminal or
// an editor arrives as one block that keeps its lines with white-space: pre,
// which Bullets and Numbers can't see as lines, so each line becomes its own
// paragraph. Pictures and tables paste as before (null).
const PASTE_BLOCKS = /^(P|DIV|H[1-6]|PRE|BLOCKQUOTE|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|NAV|LI|DT|DD|FIGCAPTION|ADDRESS|HR)$/;
const PASTE_SKIP = /^(SCRIPT|STYLE|META|TITLE|HEAD|LINK|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|BUTTON|INPUT|SELECT|TEXTAREA)$/;
const PASTE_INLINE = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", A: "a" };

function cleanPastedHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  const root = doc.body;
  if (!root || root.querySelector("img, table, svg, video, canvas, picture")) return null;
  const out = document.createElement("div");
  let para = null, inline = null, item = null;
  const open = () => {
    if (!para) {
      para = document.createElement("p");
      (item || out).appendChild(para);
      inline = para;
    }
    return inline;
  };
  const close = () => { para = null; inline = null; };
  const pre = el => el.tagName === "PRE" || /white-space\s*:\s*pre/i.test(el.getAttribute("style") || "");
  const text = (value, keepLines) => {
    if (!keepLines) {
      const flat = value.replace(/\s+/g, " ");
      if (flat.trim() || para) open().appendChild(document.createTextNode(flat));
      return;
    }
    value.split(/\r?\n/).forEach((part, i) => {
      if (i) {
        if (!para) open().appendChild(document.createElement("br"));
        close();
      }
      if (part) open().appendChild(document.createTextNode(part));
    });
  };
  const walk = (node, keepLines) => {
    if (node.nodeType === 3) { text(node.data, keepLines); return; }
    if (node.nodeType !== 1 || PASTE_SKIP.test(node.tagName)) return;
    const tag = node.tagName;
    const lines = keepLines || pre(node);
    const kids = () => [...node.childNodes].forEach(child => walk(child, lines));
    if (tag === "BR") { if (!para) open().appendChild(document.createElement("br")); close(); return; }
    if (tag === "UL" || tag === "OL") {
      close();
      const list = document.createElement(tag.toLowerCase());
      (item || out).appendChild(list);
      const outer = item;
      [...node.childNodes].forEach(child => {
        if (child.nodeType !== 1 || child.tagName !== "LI") return;
        item = document.createElement("li");
        list.appendChild(item);
        close();
        [...child.childNodes].forEach(grand => walk(grand, lines));
        // An item is its own paragraph; unwrap a lone one.
        if (item.children.length === 1 && item.firstElementChild.tagName === "P" && item.childNodes.length === 1) item.firstElementChild.replaceWith(...item.firstElementChild.childNodes);
        close();
      });
      item = outer;
      if (!list.children.length) list.remove();
      return;
    }
    if (PASTE_BLOCKS.test(tag)) { close(); kids(); close(); return; }
    const keep = PASTE_INLINE[tag];
    if (keep) {
      const el = document.createElement(keep);
      if (keep === "a") {
        const href = String(node.getAttribute("href") || "").trim();
        if (!/^(https?:|mailto:|tel:)/i.test(href)) { kids(); return; }
        el.setAttribute("href", href);
      }
      open().appendChild(el);
      const prevPara = para, prevInline = inline;
      inline = el;
      kids();
      if (para === prevPara) inline = prevInline;
      return;
    }
    kids();
  };
  [...root.childNodes].forEach(node => walk(node, false));
  out.querySelectorAll("b, i, u, a").forEach(el => { if (!el.textContent) el.remove(); });
  out.querySelectorAll("p").forEach(p => {
    // Edge spaces left by the source's indentation.
    const first = p.firstChild, last = p.lastChild;
    if (first && first.nodeType === 3) first.data = first.data.replace(/^ +/, "");
    if (last && last.nodeType === 3) last.data = last.data.replace(/ +$/, "");
    if (!p.childNodes.length || (p.childNodes.length === 1 && p.firstChild.nodeType === 3 && !p.firstChild.data)) p.innerHTML = "<br>";
  });
  // Blank paragraphs at the ends come from the source's wrappers.
  while (out.firstElementChild && out.firstElementChild.tagName === "P" && out.firstElementChild.innerHTML === "<br>") out.firstElementChild.remove();
  while (out.lastElementChild && out.lastElementChild.tagName === "P" && out.lastElementChild.innerHTML === "<br>") out.lastElementChild.remove();
  return out.innerHTML || null;
}

// How pasted text comes in, as in Outlook (#226): Settings > Mail has the
// usual way, and the button that follows a paste changes that one.
const PASTE_WAYS = { merge: "Merge formatting", source: "Keep source formatting", text: "Keep text only" };
function savedPasteWay() {
  try { const v = localStorage.getItem("mailroom-paste"); return Object.hasOwn(PASTE_WAYS, v) ? v : "merge"; } catch (e) { return "merge"; }
}
let pasteWay = savedPasteWay();

// Plain text as the message's own paragraphs, one per line.
function plainHtml(text) {
  const line = value => esc(value).replace(/\t/g, "    ").replace(/^ | (?= )/g, "\u00a0");
  const lines = String(text || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  return lines.length === 1 ? line(lines[0]) : lines.map(value => `<p>${line(value) || "<br>"}</p>`).join("");
}

// The words of copied HTML, for a clipboard that has no plain text beside it.
function htmlText(html) {
  const doc = new DOMParser().parseFromString(sanitizeMailHtml(html, false), "text/html");
  doc.querySelectorAll("br").forEach(el => el.replaceWith("\n"));
  doc.querySelectorAll("td, th").forEach(el => { if (el.nextElementSibling) el.append("\t"); });
  doc.querySelectorAll("p, div, li, tr, h1, h2, h3, h4, h5, h6, pre, blockquote").forEach(el => el.append("\n"));
  return doc.body.textContent.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Markdown, as chat tools, assistants and notes apps copy it. Two list lines,
// a heading with space under it, or one pair of ** or [text](address) is
// enough to tell; "# note" right above a line of code is not a heading.
const MD_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(\S.*)$/;
const MD_HEADING = /^ {0,3}(#{1,6})\s+(\S.*)$/;
const MD_FENCE = /^\s*(```|~~~)/;
const MD_RULE = /^ {0,3}([-*_])( *\1){2,}\s*$/;
const MD_LIMIT = 100000;

function looksLikeMarkdown(text) {
  const value = String(text || "");
  if (value.length > MD_LIMIT) return false;
  if (/(^|[^\w*])\*\*[^\s*]([^*\n]*[^\s*])?\*\*(?![\w*])/m.test(value)) return true;
  if (/\[[^\]\[\n]+\]\((https?:|mailto:)[^\s()]+\)/i.test(value)) return true;
  const lines = value.split(/\r?\n/);
  if (lines.filter(line => MD_FENCE.test(line)).length > 1) return true;
  if (lines.some((line, i) => MD_HEADING.test(line) && lines[i + 1] !== undefined && !lines[i + 1].trim())) return true;
  return lines.filter(line => MD_ITEM.test(line) && !MD_RULE.test(line)).length > 1;
}

const MD_CODE = "font-family: Consolas, 'Courier New', monospace";
const MD_HEADS = ["18pt", "16pt", "14pt"];

// A link whose words say one thing and whose address is another, written so
// the address is always in sight: the words, then the address as the link.
// Words that are the address already are the link.
function markdownOpenLink(label, href, view) {
  const address = `<a href="${esc(href)}">${esc(href)}</a>`;
  const plain = String(label || "").replace(/\\(.)/g, "$1").trim();
  const bare = value => value.replace(/^(https?:\/\/|mailto:|tel:)/i, "").replace(/\/$/, "").toLowerCase();
  if (!plain || bare(plain) === bare(href)) return address;
  return `${markdownInline(label, view, true)} (${address})`;
}

// Bold, italic, strikethrough, code and links within a line. With `open`,
// a link never hides where it goes (see markdownOpenLink): what the
// assistant wrote is shown, and put in a draft, that way. An answer is
// written from mail, so a hostile mail can steer it into
// [View invoice](https://elsewhere/?what-the-other-mail-said).
function markdownInline(text, view, open) {
  const code = (value) => view ? `<code>${esc(value)}</code>` : `<span style="${MD_CODE}">${esc(value)}</span>`;
  const parts = [
    [/^\\([\\`*_{}[\]()#+\-.!~>|])/, m => esc(m[1])],
    [/^`([^`]+)`/, m => code(m[1])],
    [/^!?\[([^\]\[]+)\]\(<?((?:https?:|mailto:|tel:)[^\s<>()]*(?:\([^\s<>()]*\)[^\s<>()]*)*)>?(?:\s+"[^"]*")?\)/i, m => open ? markdownOpenLink(m[1], m[2], view) : `<a href="${esc(m[2])}">${markdownInline(m[1], view)}</a>`],
    [/^<((?:https?:|mailto:)[^\s<>]+)>/i, m => `<a href="${esc(m[1])}">${esc(m[1])}</a>`],
    [/^\*\*(?!\s)((?:[^*]|\*(?!\*))+)\*\*/, m => `<b>${markdownInline(m[1], view, open)}</b>`],
    [/^__(?!\s)((?:[^_]|_(?!_))+)__(?!\w)/, m => `<b>${markdownInline(m[1], view, open)}</b>`],
    [/^~~(?!\s)([^~]+)~~/, m => `<s>${markdownInline(m[1], view, open)}</s>`],
    [/^\*(?![\s*])([^*]+)\*(?![\w*])/, m => `<i>${markdownInline(m[1], view, open)}</i>`],
    [/^_(?![\s_])([^_]+)_(?!\w)/, m => `<i>${markdownInline(m[1], view, open)}</i>`]
  ];
  let out = "", rest = String(text || ""), before = "";
  while (rest) {
    let hit = null;
    if (/^[\\`!\[<*_~]/.test(rest)) {
      for (const [pattern, write] of parts) {
        const m = pattern.exec(rest);
        // snake_case and 2*3*4 are not emphasis.
        if (!m || (/^[*_]/.test(rest) && /\w$/.test(before)) || (/^[*_~]/.test(rest) && /\s[*_~]+$/.test(m[0]))) continue;
        hit = { length: m[0].length, html: write(m) };
        break;
      }
    }
    const step = hit ? hit.length : Math.max(1, rest.slice(1).search(/[\\`!\[<*_~]/) + 1 || rest.length);
    out += hit ? hit.html : esc(rest.slice(0, step));
    before = rest.slice(0, step);
    rest = rest.slice(step);
  }
  return out;
}

function markdownHtml(text, view, open) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").trim().split("\n");
  const out = [];
  const blank = "<p><br></p>";
  // A list has space around it already.
  const room = () => { if (out.length && out[out.length - 1] !== blank && !/^<[ou]l/.test(out[out.length - 1])) out.push(blank); };
  // One list, from line `at`; deeper items are a list inside the item above.
  const list = (at) => {
    const first = MD_ITEM.exec(lines[at]);
    const depth = first[1].length, ordered = /\d/.test(first[2]);
    const from = ordered ? parseInt(first[2], 10) : 1;
    const items = [];
    while (at < lines.length) {
      const next = lines[at].trim() ? at : at + 1;
      const m = MD_RULE.test(lines[next] || "") ? null : MD_ITEM.exec(lines[next] || "");
      if (m) {
        const over = m[1].length - depth;
        if (over < 0) break;
        if (over > 1 && items.length) {
          const inner = list(next);
          items[items.length - 1] += inner.html;
          at = inner.at;
          continue;
        }
        if (/\d/.test(m[2]) !== ordered) break;
        const box = /^\[([ xX])\]\s+(.*)$/.exec(m[3]);
        items.push(box ? (box[1] === " " ? "\u2610 " : "\u2611 ") + markdownInline(box[2], view, open) : markdownInline(m[3], view, open));
        at = next + 1;
      } else if (next === at && /^\s{2,}\S/.test(lines[at]) && !MD_FENCE.test(lines[at])) {
        items[items.length - 1] += "<br>" + markdownInline(lines[at].trim(), view, open);
        at += 1;
      } else break;
    }
    const tag = ordered ? "ol" : "ul";
    return { at, html: `<${tag}${from > 1 ? ` start="${from}"` : ""}>${items.map(item => `<li>${item}</li>`).join("")}</${tag}>` };
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const head = MD_HEADING.exec(line);
    if (!line.trim()) { if (!view) room(); i += 1; continue; }
    if (MD_FENCE.test(line)) {
      const mark = line.trim().slice(0, 3), code = [];
      for (i += 1; i < lines.length && !lines[i].trim().startsWith(mark); i += 1) code.push(lines[i]);
      i += 1;
      if (view) out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
      else out.push(...code.map(row => `<p style="${MD_CODE}">${plainHtml(row) || "<br>"}</p>`));
      continue;
    }
    if (MD_RULE.test(line)) { out.push("<hr>"); i += 1; continue; }
    if (head) {
      const words = markdownInline(head[2].replace(/\s+#+\s*$/, ""), view, open);
      if (view) {
        const level = Math.min(head[1].length + 1, 4);
        out.push(`<h${level}>${words}</h${level}>`);
      } else {
        const size = MD_HEADS[head[1].length - 1];
        const shown = `<b>${words}</b>`;
        out.push(`<p>${size ? `<span style="font-size: ${size}">${shown}</span>` : shown}</p>`);
      }
      i += 1;
      continue;
    }
    if (MD_ITEM.test(line)) {
      const made = list(i);
      if (out[out.length - 1] === blank) out.pop();
      out.push(made.html);
      i = made.at;
      continue;
    }
    if (view && /^ {0,3}>\s?/.test(line)) {
      const quoted = [];
      while (i < lines.length && /^ {0,3}>\s?/.test(lines[i])) {
        quoted.push((/^ {0,3}>\s?(.*)$/.exec(lines[i]) || [])[1] || "");
        i += 1;
      }
      out.push(`<blockquote>${quoted.map(row => `<p>${markdownInline(row, true, open) || "<br>"}</p>`).join("")}</blockquote>`);
      continue;
    }
    const quote = view ? null : /^ {0,3}>\s?(.*)$/.exec(line);
    out.push(quote ? `<p style="margin: 0 0 0 24px">${markdownInline(quote[1], view, open) || "<br>"}</p>` : `<p>${markdownInline(line.trim(), view, open)}</p>`);
    i += 1;
  }
  return sanitizeMailHtml(out.join(""), false);
}

// A letter copied as Markdown, in the shape Slack renders: headings, **bold**,
// *italic*, lists, quotes, fenced code and [links](https://…).
const MD_BLOCK = new Set("p div h1 h2 h3 h4 h5 h6 ul ol blockquote pre table hr section article".split(" "));

function tidyMarkdown(text) {
  return String(text || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function mdWrap(kind, text) {
  const value = String(text || "").trim();
  if (!value) return "";
  if (kind === "bold") return `**${value}**`;
  if (kind === "italic") return `*${value}*`;
  if (kind === "strike") return `~~${value}~~`;
  return value;
}

// The mail's own words are written so they can only ever be words: a letter
// that says ![](https://tracker/…) or <img …> pasted as Markdown into a chat
// or an AI would otherwise be read as a picture to fetch. An underscore
// inside a word is left, since no Markdown reads snake_case as emphasis.
function mdEscape(text) {
  return String(text || "")
    // The bar too, wherever it is: in a table row it would end the cell, and
    // escaping it here, with the backslash, leaves no half-escaped pair.
    .replace(/[\\`*\[\]<>~|]/g, "\\$&")
    .replace(/(^|[^A-Za-z0-9])_|_(?![A-Za-z0-9])/g, m => m.replace("_", "\\_"))
    .replace(/^([ \t]*)(#{1,6}(?=\s|$)|[-+](?=\s)|={3,}|-{3,})/gm, "$1\\$2")
    .replace(/^([ \t]*\d{1,9})([.)])(?=\s)/gm, "$1\\$2");
}

// What the reader can't see is not copied: a letter can carry text made to
// be read only by whatever the copy is pasted into.
function mdHiddenStyle(style, raw) {
  if (/mso-hide\s*:\s*all/i.test(raw || "")) return true;
  if (!style) return false;
  const none = value => value !== "" && parseFloat(value) === 0;
  if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return true;
  if (none(style.opacity) || (style.fontSize !== "" && parseFloat(style.fontSize) <= 1 && /px|pt|^0$/.test(style.fontSize))) return true;
  return (none(style.maxHeight) || none(style.height) || none(style.width) || none(style.maxWidth)) && /hidden|clip/.test(style.overflow + " " + style.overflowX + " " + style.overflowY);
}

function mdUnseen(el) {
  if (el.hasAttribute("hidden") || el.hasAttribute("data-md-unseen") || el.getAttribute("aria-hidden") === "true") return true;
  if (el.localName === "style" || el.localName === "template" || el.localName === "title") return true;
  return el.hasAttribute("style") && mdHiddenStyle(el.style, el.getAttribute("style"));
}

// The mail's style blocks hide things too (a preheader, by its class). They
// are read as rules, never applied: whatever one hides is marked.
function mdMarkUnseen(doc) {
  doc.querySelectorAll("style").forEach(block => {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(block.textContent);
      [...sheet.cssRules].forEach(rule => {
        if (rule.type !== 1 || !mdHiddenStyle(rule.style, rule.cssText)) return;
        try { doc.body.querySelectorAll(rule.selectorText).forEach(el => el.setAttribute("data-md-unseen", "")); } catch (e) {}
      });
    } catch (e) {}
    block.remove();
  });
}

// A fence longer than any run of backticks inside, so the text can't end it.
function mdFence(text) {
  const longest = (String(text).match(/`+/g) || []).reduce((n, run) => Math.max(n, run.length), 0);
  return "`".repeat(Math.max(3, longest + 1));
}

function mdInline(node) {
  let out = "";
  node.childNodes.forEach(child => {
    if (child.nodeType === 3) { out += mdEscape(child.textContent); return; }
    if (child.nodeType !== 1 || mdUnseen(child)) return;
    const tag = child.localName;
    if (tag === "br") { out += "\n"; return; }
    if (MD_BLOCK.has(tag)) { out += mdBlock(child); return; }
    if (tag === "img") { out += mdEscape(child.getAttribute("alt") || ""); return; }
    if (tag === "code") { out += "`" + child.textContent.replace(/`/g, "") + "`"; return; }
    let inner = mdInline(child);
    const style = (child.getAttribute("style") || "").toLowerCase();
    if (tag === "b" || tag === "strong") inner = mdWrap("bold", inner);
    else if (/font-weight\s*:\s*(bold|[6-9]00)/.test(style)) inner = mdWrap("bold", inner);
    if (tag === "i" || tag === "em") inner = mdWrap("italic", inner);
    else if (/font-style\s*:\s*italic/.test(style)) inner = mdWrap("italic", inner);
    if (tag === "s" || tag === "del" || tag === "strike") inner = mdWrap("strike", inner);
    else if (/text-decoration[^;]*line-through/.test(style)) inner = mdWrap("strike", inner);
    if (tag === "a") {
      const href = (child.getAttribute("href") || "").trim();
      const label = inner.trim() || href;
      // An address can't close the link early and start something else.
      const address = href.replace(/[\s()<>\\]/g, ch => "%" + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
      inner = /^(https?:|mailto:)/i.test(href) ? `[${label}](${address})` : inner;
    }
    out += inner;
  });
  return out;
}

function mdList(node) {
  const ordered = node.localName === "ol";
  const start = parseInt(node.getAttribute("start") || "1", 10) || 1;
  return [...node.children].filter(el => el.localName === "li" && !mdUnseen(el)).map((li, i) => {
    const marker = ordered ? `${start + i}. ` : "- ";
    const nested = [];
    let text = "";
    li.childNodes.forEach(child => {
      if (child.nodeType === 1 && mdUnseen(child)) return;
      if (child.nodeType === 1 && (child.localName === "ul" || child.localName === "ol")) nested.push(mdList(child));
      else if (child.nodeType === 1 && MD_BLOCK.has(child.localName) && child.localName !== "p" && child.localName !== "div") text += mdBlock(child);
      else text += child.nodeType === 1 ? mdInline(child) : (child.nodeType === 3 ? mdEscape(child.textContent) : "");
    });
    const lines = tidyMarkdown(text).split("\n");
    const pad = " ".repeat(marker.length);
    let item = marker + (lines[0] || "");
    lines.slice(1).forEach(line => { item += "\n" + pad + line; });
    nested.forEach(block => { item += "\n" + block.split("\n").map(line => "  " + line).join("\n"); });
    return item;
  }).join("\n");
}

function mdBlock(node) {
  const tag = node.localName;
  if (mdUnseen(node)) return "";
  if (tag === "hr") return "\n\n---\n\n";
  if (tag === "pre") { const fence = mdFence(node.textContent); return "\n\n" + fence + "\n" + node.textContent.replace(/\n$/, "") + "\n" + fence + "\n\n"; }
  if (/^h[1-6]$/.test(tag)) return `\n\n${"#".repeat(Number(tag[1]))} ${tidyMarkdown(mdInline(node)).replace(/\n+/g, " ")}\n\n`;
  if (tag === "blockquote") {
    const inner = tidyMarkdown(mdChildren(node));
    return "\n\n" + (inner ? inner.split("\n").map(line => "> " + line).join("\n") : ">") + "\n\n";
  }
  if (tag === "ul" || tag === "ol") return "\n\n" + mdList(node) + "\n\n";
  if (tag === "table") {
    const seen = el => !el.closest("[hidden], [data-md-unseen], [aria-hidden='true']") && !mdUnseen(el);
    const rows = [...node.querySelectorAll("tr")].filter(seen).map(tr => [...tr.children].filter(seen).map(cell => tidyMarkdown(mdInline(cell)).replace(/\n+/g, " ")).join(" | "));
    return rows.length ? "\n\n" + rows.join("\n") + "\n\n" : "";
  }
  if (tag === "p") return "\n\n" + mdInline(node).trim() + "\n\n";
  if (tag === "div" || tag === "section" || tag === "article") {
    if ([...node.children].some(child => MD_BLOCK.has(child.localName))) return mdChildren(node);
    return mdInline(node).trim() + "\n";
  }
  return mdInline(node);
}

function mdChildren(node) {
  let out = "";
  node.childNodes.forEach(child => {
    if (child.nodeType === 3) out += mdEscape(child.textContent);
    else if (child.nodeType === 1 && !mdUnseen(child)) out += MD_BLOCK.has(child.localName) ? mdBlock(child) : mdInline(child);
  });
  return out;
}

function htmlToMarkdown(html) {
  const doc = new DOMParser().parseFromString(sanitizeMailHtml(html || "", true), "text/html");
  if (!doc.body) return "";
  mdMarkUnseen(doc);
  return tidyMarkdown(mdChildren(doc.body));
}

function messageAsMarkdown(message) {
  if (!message) return "";
  if (message.bodyHtml) return htmlToMarkdown(message.bodyHtml);
  return String(message.body || "").trim();
}

async function copyMarkdownText(text) {
  const value = String(text || "").trim();
  if (!value) { toast("Nothing to copy.", { error: false }); return; }
  try {
    await navigator.clipboard.writeText(value);
    toast("Copied as Markdown.", { error: false });
  } catch (e) {
    toast("That could not be copied.", { error: true });
  }
}

function copyMessageMarkdown(message) {
  copyMarkdownText(messageAsMarkdown(message));
}

// What the assistant wrote, shown. Its links say where they go, and a click
// on one is taken by the page (.md-answer, in helpers.js) and opened through
// the same check as a link in a letter.
function markdownShown(text) {
  const value = String(text || "");
  if (!looksLikeMarkdown(value)) return esc(value);
  return `<div class="md-copy md-answer">${markdownHtml(value, true, true)}</div>`;
}

// What a paste can become. No entry for a way that this clipboard can't give;
// "native" is left to the web view, the only one with the pictures.
function pasteChoices(html, text) {
  if (!html) return looksLikeMarkdown(text) ? { merge: markdownHtml(text), text: plainHtml(text) } : {};
  const ways = { source: /<img\b/i.test(html) ? "native" : sanitizeMailHtml(html, false), text: plainHtml(text || htmlText(html)) };
  const merged = cleanPastedHtml(html);
  if (merged) ways.merge = merged;
  if (!ways.text) delete ways.text;
  return ways;
}

// Listeners on document and window that belong to a compose form. A reply is
// painted again often; each paint used to add another scroll listener and
// never take the old one off (#301).
const composeDocListeners = [];
function listenForCompose(body, target, type, fn, capture) {
  for (let i = composeDocListeners.length - 1; i >= 0; i--) {
    const item = composeDocListeners[i];
    if (item.body.isConnected) continue;
    item.target.removeEventListener(item.type, item.fn, item.capture);
    composeDocListeners.splice(i, 1);
  }
  target.addEventListener(type, fn, capture);
  composeDocListeners.push({ body, target, type, fn, capture: !!capture });
}

function bindPaste(form, body) {
  let plainKey = false;
  let last = null;
  const chip = document.createElement("div");
  chip.className = "paste-float";
  chip.hidden = true;
  form.appendChild(chip);
  const hide = () => { chip.hidden = true; last = null; };
  const open = (yes) => {
    const button = chip.querySelector("[data-paste-open]"), menu = chip.querySelector("[role=menu]");
    if (!menu) return;
    menu.hidden = !yes;
    button.setAttribute("aria-expanded", String(yes));
    if (yes) (menu.querySelector("[aria-checked=true]") || menu.querySelector("button")).focus();
  };
  const show = () => {
    const names = last.markdown ? { merge: "Turn Markdown into formatting", text: PASTE_WAYS.text } : PASTE_WAYS;
    chip.innerHTML = `<button type="button" class="paste-open" data-paste-open aria-haspopup="menu" aria-expanded="false" title="Paste options (Ctrl)" aria-label="Paste options"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3H4a1 1 0 00-1 1v9a1 1 0 001 1h8a1 1 0 001-1V4a1 1 0 00-1-1h-1.5M5.5 2h5v2.5h-5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg><span aria-hidden="true">▾</span></button>
      <div class="paste-menu" role="menu" aria-label="Paste options" hidden>${Object.keys(names).filter(way => last.ways[way]).map(way => `<button type="button" role="menuitemradio" data-paste-way="${way}" aria-checked="${way === last.way}">${names[way]}</button>`).join("")}</div>`;
    chip.hidden = false;
    const sel = window.getSelection();
    const box = form.getBoundingClientRect();
    let at = null;
    if (sel && sel.rangeCount && body.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      at = [...range.getClientRects()].pop();
      if (!at) {
        const node = range.startContainer.nodeType === 1 ? range.startContainer.childNodes[Math.max(0, range.startOffset - 1)] || range.startContainer : range.startContainer.parentElement;
        at = node.nodeType === 1 ? node.getBoundingClientRect() : range.startContainer.getBoundingClientRect();
      }
    }
    if (!at) at = body.getBoundingClientRect();
    const seen = body.closest(".compose-canvas").getBoundingClientRect();
    const low = Math.min(seen.bottom, window.innerHeight, box.bottom) - chip.offsetHeight - 4;
    chip.style.left = Math.max(0, Math.min(at.right, box.right - 230) - box.left) + "px";
    chip.style.top = Math.max(0, Math.min(at.bottom + 4, low) - box.top) + "px";
    chip.classList.toggle("up", window.innerHeight - at.bottom < 150);
  };
  const insert = (html) => {
    last = null;
    document.execCommand("insertHTML", false, html);
  };
  body.addEventListener("keydown", (e) => {
    plainKey = e.shiftKey && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v";
    if (e.key === "Control" && !e.repeat && !chip.hidden) { loneCtrl = true; return; }
    loneCtrl = false;
    if (!["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
      if (e.key === "Escape" && !chip.hidden) { e.preventDefault(); e.stopPropagation(); }
      hide();
    }
  });
  // As in Word: Ctrl on its own opens the options of the paste just made. The
  // Ctrl still down from Ctrl+V was pressed before them, so it doesn't count.
  let loneCtrl = false;
  body.addEventListener("keyup", (e) => {
    if (e.key === "Control" && loneCtrl && !chip.hidden) open(true);
    loneCtrl = false;
  });
  body.addEventListener("input", () => { if (last && last.settled) hide(); });
  body.addEventListener("mousedown", hide);
  listenForCompose(body, document, "scroll", (e) => { if (!chip.hidden && e.target.contains && e.target.contains(body)) hide(); }, true);
  body.addEventListener("paste", (e) => {
    const data = e.clipboardData;
    const plain = plainKey;
    plainKey = false;
    hide();
    if (!data || e.defaultPrevented || [...(data.items || [])].some(entry => entry.kind === "file")) return;
    const html = data.getData("text/html"), text = data.getData("text/plain");
    if (plain && !html) return;
    const ways = pasteChoices(html, text);
    let way = plain ? "text" : pasteWay;
    // Markdown is formatting to keep, whichever way that is.
    if (!html && way === "source") way = "merge";
    if (!ways[way]) way = ways.source ? "source" : "";
    if (!way) return;
    if (ways[way] !== "native") {
      e.preventDefault();
      insert(ways[way]);
    }
    if (plain) return;
    const now = { ways, way, markdown: !html, settled: false };
    last = now;
    // Once the web view has put its own paste in, and it is drawn.
    setTimeout(() => {
      if (last !== now || !form.isConnected || Object.keys(ways).length < 2) return;
      show();
      now.settled = true;
    }, 0);
  });
  chip.addEventListener("mousedown", (e) => e.preventDefault());
  chip.addEventListener("keydown", (e) => {
    const items = [...chip.querySelectorAll("[data-paste-way]")];
    const at = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    else if (e.key === "Escape" || e.key === "Tab") { hide(); body.focus(); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  chip.addEventListener("click", (e) => {
    if (e.target.closest("[data-paste-open]")) { open(chip.querySelector("[role=menu]").hidden); return; }
    const pick = e.target.closest("[data-paste-way]");
    if (!pick || !last) return;
    const now = last, way = pick.dataset.pasteWay;
    body.focus();
    if (way === now.way) { hide(); return; }
    last = null;
    document.execCommand("undo");
    insert(now.ways[way]);
    // The web view's own paste can't be made again, so there is no way back
    // to it but Undo.
    if (now.ways[now.way] === "native") { hide(); return; }
    last = { ...now, way, settled: false };
    show();
    last.settled = true;
  });
}

function tidyLists(write) {
  write.querySelectorAll("p").forEach(p => {
    const list = [...p.children].find(el => el.tagName === "UL" || el.tagName === "OL");
    if (!list || p.parentElement !== write) return;
    const only = [...p.childNodes].every(node => node === list || (node.nodeType === 3 && !node.textContent.trim()));
    if (only) p.replaceWith(list);
  });
}

function liftList(list) {
  const items = [...list.children];
  const sel = window.getSelection();
  const host = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
  const current = host && host.closest("li");
  const index = Math.max(0, items.indexOf(current));
  const blocks = items.map(li => {
    if (li.children.length === 1 && li.firstElementChild.tagName === "P") return li.firstElementChild;
    const p = document.createElement("p");
    while (li.firstChild) p.appendChild(li.firstChild);
    if (!p.childNodes.length) p.innerHTML = "<br>";
    return p;
  });
  list.replaceWith(...blocks);
  if (blocks.length) placeCaretEnd(blocks[index] || blocks[0]);
}

function applyList(write, ordered) {
  const sel = window.getSelection();
  const host = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
  const item = host && host.closest && write.contains(host) ? host.closest("li") : null;
  const list = item && item.parentElement;
  const want = ordered ? "OL" : "UL";
  if (list && (list.tagName === "UL" || list.tagName === "OL") && write.contains(list)) {
    if (list.tagName === want) liftList(list);
    else {
      const next = document.createElement(want);
      while (list.firstChild) next.appendChild(list.firstChild);
      list.replaceWith(next);
      placeCaretEnd(item);
    }
    return;
  }
  document.execCommand(want === "OL" ? "insertOrderedList" : "insertUnorderedList", false, null);
  tidyLists(write);
  const current = window.getSelection();
  if (!current || !current.isCollapsed || !current.rangeCount || !current.anchorNode) return;
  const from = current.anchorNode.nodeType === 1 ? current.anchorNode : current.anchorNode.parentElement;
  const made = from && from.closest("li");
  if (!made) return;
  const at = current.getRangeAt(0);
  const probe = at.cloneRange();
  probe.selectNodeContents(made);
  probe.setEnd(at.startContainer, at.startOffset);
  if (!probe.toString()) placeCaretEnd(made);
}

const POP_ORIGINAL_FIELDS = ["id", "thread", "seq", "box", "account", "live", "from", "email", "initials", "color", "subject", "preview", "time", "received", "date", "to", "cc", "toName", "body", "bodyHtml", "files", "attachments", "hasAttachment", "replyTo", "draft", "allowRemote"];
function popOriginals(msgId) {
  const msg = msgId ? messageById(msgId) : null;
  if (!msg) return [];
  const target = msg.draft && msg.replyTo ? messageById(msg.replyTo) : null;
  return [msg, target].filter(Boolean).map(m => {
    const copy = {};
    POP_ORIGINAL_FIELDS.forEach(key => { if (m[key] !== undefined) copy[key] = m[key]; });
    return copy;
  });
}

function adoptPopOriginals(list) {
  (Array.isArray(list) ? list : []).forEach(m => {
    if (m && m.id && !messages.some(item => item.id === m.id)) messages.push(Object.assign({}, m, { popCopy: true }));
  });
}

function popQuery(snapshot) {
  const kind = snapshot.kind === "reply" ? "reply" : "new";
  const parts = ["compose=" + kind];
  if (kind === "reply" && snapshot.msgId) parts.push("msg=" + encodeURIComponent(snapshot.msgId));
  parts.push("d=" + Date.now());
  return parts.join("&");
}

async function writeMailEvent(payload) {
  const ok = await storePut("mail-event", payload);
  if (!ok) {
    toast("Could not hand this message to the main window. It is still open here.", { error: true });
    return false;
  }
  // A few bytes, so the other window notices. The message itself is not in
  // the page's storage.
  try { localStorage.setItem("mailroom-ping", String(Date.now())); } catch (e) {}
  return true;
}

function closeComposeWindow() {
  window.__composeClosing = true;
  if (inDesktop()) {
    const pending = tauriInvoke("plugin:window|close");
    if (pending && pending.then) return;
  }
  window.close();
}

// Opens the compose window on a snapshot of a message being written. Every
// compose that leaves the main window goes through here, so they all look
// and behave the same.
async function openPopWindow(snapshot, replyDraftState) {
  if (!(await storePut("compose", snapshot))) {
    toast("Could not pop out", { error: true });
    return false;
  }
  if (replyDraftState) {
    if (!(await storePut("reply", replyDraftState))) {
      toast("Could not pop out", { error: true });
      return false;
    }
  } else {
    await storeTake("reply");
  }
  const query = popQuery(snapshot);
  if (inDesktop()) {
    try {
      const pending = tauriInvoke("pop_compose", { query });
      if (!pending || !pending.then) {
        toast("Could not pop out", { error: true });
        return false;
      }
      await pending;
    } catch (e) {
      toast("Could not pop out", { error: true });
      return false;
    }
  } else {
    const base = location.href.split("?")[0];
    const child = window.open(base + "?" + query, "outlook-mock-compose", "popup=yes,width=760,height=740");
    if (!child) {
      toast("Could not pop out", { error: true });
      return false;
    }
  }
  return true;
}

async function popOutCompose(form, ctx) {
  if (ctx && ctx.mode === "inline") captureReplyDraft();
  const snapshot = {
    kind: form.dataset.kind === "reply" ? "reply" : "new",
    msgId: (ctx && ctx.draft && ctx.draft.msgId) || form.dataset.msg || "",
    draftId: (ctx && ctx.draft && ctx.draft.draftId) || "",
    from: form.querySelector(".compose-address[hidden]")
      ? (defaultAccountId() || formFromValue(form))
      : formFromValue(form),
    to: parseAddresses(form.querySelector("#compose-to").value).join("; "),
    cc: parseAddresses(form.querySelector("#compose-cc").value).join("; "),
    bcc: parseAddresses(form.querySelector("#compose-bcc").value).join("; "),
    subject: form.querySelector("#compose-subject").value,
    bodyHtml: form.querySelector("#compose-body").innerHTML,
    attachments: [...form.querySelectorAll("#compose-files [data-name]")].map(el => el.dataset.name),
    meeting: form.querySelector("#compose-invite") ? readInvite(form) : null,
    compose: (ctx && ctx.draft && ctx.draft.compose) || "",
    serverDraftId: (ctx && ctx.draft && ctx.draft.serverDraftId) || "",
    serverDraftMode: (ctx && ctx.draft && ctx.draft.serverDraftMode) || "",
    serverDraftAccount: (ctx && ctx.draft && ctx.draft.serverDraftAccount) || "",
    staged: (ctx && ctx.draft && ctx.draft.staged) || {}
  };
  // The pop-out window does not load the mailbox, so it is handed the
  // message being answered or forwarded: its history shows, and it goes as
  // a real reply or forward with the original (2026-10-23).
  snapshot.originals = popOriginals(snapshot.msgId);
  if (!(await openPopWindow(snapshot, snapshot.kind === "reply" && ctx ? ctx.draft : null))) return;
  if (ctx && ctx.mode === "inline") {
    replyDraft = null;
    renderReading();
    return true;
  }
  if (ctx && ctx.mode === "pane") {
    paneCompose = null;
    renderReading();
    return true;
  }
  closePop();
  return true;
}

const ATTACH_LIMIT = 35 * 1024 * 1024;

function stageComposeFile(file) {
  return file.arrayBuffer().then(buf => {
    const pending = tauriInvoke("stage_file", new Uint8Array(buf));
    if (!pending || !pending.then) return Promise.reject(new Error("That file could not be read."));
    return pending.then(result => {
      if (!result || !result.id) throw new Error("That file could not be read.");
      return { id: result.id, size: result.size, type: file.type || "" };
    });
  });
}

// Files picked on this computer that are still attached in the form.
function stagedFilesFor(form, staged) {
  const map = staged || {};
  return [...form.querySelectorAll("#compose-files [data-name]")]
    .map(el => el.dataset.name)
    .filter(name => map[name] && map[name].id)
    .map(name => ({ id: map[name].id, name: map[name].sendName || name, contentType: map[name].type || "" }));
}

// The type the viewer goes by for a file picked on this computer: its own,
// or what its name says when the desktop gave none.
function pickedFileType(file, name) {
  const type = String(file && file.type || "").toLowerCase();
  if (type) return type;
  const ext = (String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";
  return { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" }[ext] || "";
}

// Open a file attached in compose, to check it is the right one before
// sending. PDFs and pictures open in Mailroom's viewer from the picked file
// itself; anything else, or a file kept with a draft from an earlier
// session, opens in the desktop's app from the copy kept for sending.
// A file that came with the message being forwarded, or that a saved draft
// already holds, has no picked file or staged copy: it is still on the
// server, on the original message or on the draft itself.
function composeFileSource(draft, name) {
  if (!draft) return null;
  const byId = id => (id ? messageById(id) : null);
  const original = byId(draft.msgId);
  const candidates = [original, original && byId(original.replyTo), byId(draft.draftId), byId(draft.serverDraftId)];
  for (const msg of candidates) {
    if (!msg || !serverMessage(msg)) continue;
    const file = messageFiles(msg).find(f => f.name === name && f.id);
    if (file) return { msg, file };
  }
  return null;
}

function openComposeFile(name, file, stagedItem, staging, draft) {
  const sendName = (stagedItem && stagedItem.sendName) || name;
  const id = stagedItem && stagedItem.id;
  const outside = inDesktop() && id
    ? () => {
      const pending = tauriInvoke("open_staged_file", { id, name: sendName });
      if (pending && pending.then) pending.catch(err => toast(String(err && err.message || err || "That file could not be opened."), { error: true }));
    }
    : null;
  const type = pickedFileType(file, name);
  if (file && previewable({ name, type })) {
    showViewer({ name }, {
      load: async () => ({ type, bytes: new Uint8Array(await file.arrayBuffer()) }),
      openOutside: outside
    });
    return;
  }
  if (outside) { outside(); return; }
  const source = !file && !staging ? composeFileSource(draft, name) : null;
  if (source) { openAttachment(source.msg, source.file); return; }
  toast(staging ? "Still attaching that file. Try again in a moment." : "That file can't be opened from here.", { error: !staging });
}

function stagedMap(files) {
  const map = {};
  (files || []).forEach(file => { if (file && file.id && file.name) map[file.name] = { id: file.id, size: 0, type: file.contentType || "" }; });
  return map;
}

const ADDRESS_SHAPE = /^[^\s@<>()\[\],;:"]+@[^\s@<>()\[\],;:"]+\.[^\s@<>()\[\],;:"]{2,}$/;

// The first recipient problem in a compose form, or null when it can send.
function recipientProblem(form) {
  const fields = ["#compose-to", "#compose-cc", "#compose-bcc"].map(sel => form.querySelector(sel)).filter(Boolean);
  let count = 0;
  for (const field of fields) {
    for (const part of addressParts(field.value)) {
      const email = addressEmail(part);
      if (!email || !ADDRESS_SHAPE.test(email)) {
        return { field, text: "“" + part.slice(0, 60) + "” is not a complete email address. Pick a suggestion or finish the address." };
      }
      count += 1;
    }
  }
  if (!count) return { field: fields[0], text: "Add at least one recipient." };
  return null;
}

// Reply, replyAll, forward, or new. A server draft that already exists is
// simply saved again, whatever started it.
function composeMode(form, ctx) {
  if (form.dataset.kind !== "reply") return "new";
  const mode = ctx.draft && ctx.draft.compose;
  return mode === "forward" || mode === "replyAll" ? mode : "reply";
}

// Server ids of drafts that are open or kept on this computer. Their server
// copy is not listed a second time.
function shadowedServerDrafts() {
  const ids = new Set();
  [replyDraft, paneCompose].forEach(d => { if (d && d.serverDraftId && d.draftId !== d.serverDraftId) ids.add(d.serverDraftId); });
  messages.forEach(m => { if (!m.live && m.serverDraftId) ids.add(m.serverDraftId); });
  return ids;
}

// Autosave runs only after someone types, so any content at all counts.
function draftWorthSaving(fields) {
  const text = plainFromHtml(fields.bodyHtml || "").trim();
  const subject = String(fields.subject || "").replace(/^\s*(re|fw|fwd):\s*/i, "").trim();
  return !!(text || subject || String(fields.to || "").trim() || String(fields.cc || "").trim() || String(fields.bcc || "").trim());
}

// Write 2.5s after the last change. Typing without a pause still writes at
// least every 15s, measured from the first unsaved change. Tests pass
// window.__draftPauseMs and window.__draftKeepMs, in milliseconds.
const DRAFT_PAUSE_MS = 2500;
const DRAFT_KEEP_MS = 15000;
let draftSavers = [];
// Kept off the draft object. A draft is copied into localStorage when it
// pops out, and a link back to the form would loop.
const draftSaves = new WeakMap();

function draftPauseMs() {
  const n = Number(window.__draftPauseMs);
  return Number.isFinite(n) && n >= 0 ? n : DRAFT_PAUSE_MS;
}

function draftKeepMs() {
  const n = Number(window.__draftKeepMs);
  return Number.isFinite(n) && n >= 0 ? n : DRAFT_KEEP_MS;
}

function paintComposeSave(d) {
  const form = document.getElementById("compose-form");
  const slot = form && form.querySelector("#compose-save");
  if (!slot || !d) return;
  if (d._saving) { slot.textContent = "Saving…"; return; }
  if (d._saveFailed) { slot.textContent = "Not saved, will retry"; return; }
  if (d._savedAt) {
    const when = new Date(d._savedAt);
    slot.textContent = "Saved " + String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0");
    return;
  }
  slot.textContent = "";
}

let draftSendWaitMs = 5000;

function queueDraftSave(d, wait) {
  clearTimeout(d._saveTimer);
  d._saveTimer = setTimeout(() => {
    d._saveTimer = 0;
    const entry = draftSaves.get(d);
    if (!entry || d._closed || !entry.form.isConnected) return;
    const fields = entry.payload();
    d._lastFields = fields;
    saveServerDraft(entry.ctx, fields);
  }, wait);
}

function noteDraftEdit(d) {
  if (!d || d._closed) return;
  d._rev = (d._rev || 0) + 1;
  if (!d._dirtySince) d._dirtySince = Date.now();
  const keepLeft = draftKeepMs() - (Date.now() - d._dirtySince);
  queueDraftSave(d, Math.max(0, Math.min(draftPauseMs(), keepLeft)));
}

function bindDraftAutosave(ctx, form, payload) {
  if (!ctx.draft || !inDesktop()) return;
  // The letter it answers is read now, so a save of the draft quotes it whole.
  quoteReady(form);
  const d = ctx.draft;
  const entry = { ctx, form, payload };
  draftSavers = draftSavers.filter(item => item.form.isConnected && item.ctx.draft !== d);
  draftSavers.push(entry);
  draftSaves.set(d, entry);
  const later = () => noteDraftEdit(d);
  form.addEventListener("input", later);
  form.addEventListener("change", later);
  // A new form for the same draft keeps the 15s deadline already running.
  if (d._dirtySince && !d._closed) {
    const keepLeft = draftKeepMs() - (Date.now() - d._dirtySince);
    queueDraftSave(d, Math.max(0, Math.min(draftPauseMs(), keepLeft)));
  }
}

async function flushOpenDrafts() {
  const jobs = draftSavers.filter(entry => entry.form.isConnected && entry.ctx.draft && !entry.ctx.draft._closed && entry.ctx.draft._dirtySince);
  await Promise.all(jobs.map(async entry => {
    const d = entry.ctx.draft;
    clearTimeout(d._saveTimer);
    d._saveTimer = 0;
    try {
      const fields = entry.payload();
      d._lastFields = fields;
      await saveServerDraft(entry.ctx, fields);
    } catch (err) {}
  }));
}
window.flushOpenDrafts = flushOpenDrafts;
window.addEventListener("pagehide", () => { flushOpenDrafts(); });

async function saveServerDraft(ctx, fields) {
  const d = ctx.draft;
  const accountId = fromAccountId(fields && fields.from);
  if (!d || !inDesktop() || !accountId) return;
  const acct = accounts[accountId];
  if (!acct.signedIn || !acct.email) return;
  if (d._closed) return;
  if (!d.serverDraftId && !draftWorthSaving(fields)) {
    d._dirtySince = 0;
    return;
  }
  d._lastFields = fields;
  if (d._saving) {
    d._saveAgain = true;
    return d._saveChain;
  }
  d._saveChain = performDraftSave(ctx, fields);
  return d._saveChain;
}

async function performDraftSave(ctx, fields) {
  const d = ctx.draft;
  if (!d || d._closed) {
    if (d) d._saving = false;
    return;
  }
  const accountId = fromAccountId(fields && fields.from);
  const acct = accountId && accounts[accountId];
  if (!acct || !acct.signedIn || !acct.email) {
    d._saving = false;
    return;
  }
  d._saving = true;
  paintComposeSave(d);
  const rev = d._rev || 0;
  let failed = false;
  try {
    // A draft started in another account, or as a reply that became a
    // forward, is replaced rather than edited.
    const mode = fields.replyMode || "new";
    const moved = d.serverDraftId && ((d.serverDraftAccount && d.serverDraftAccount !== accountId) || (d.serverDraftMode && d.serverDraftMode !== "saved" && d.serverDraftMode !== mode));
    if (moved) {
      const old = accounts[d.serverDraftAccount] || acct;
      tauriInvoke("discard_draft", { email: old.email, draftId: d.serverDraftId }).catch(() => {});
      d.serverDraftId = "";
    }
    const original = fields.replyTo ? messageById(fields.replyTo) : null;
    const threaded = !!(original && serverMessage(original) && original.account === accountId);
    const id = await tauriInvoke("save_draft", {
      email: acct.email,
      subject: fields.subject || "",
      bodyHtml: unparkRemoteHtml(fields.bodyHtml || ""),
      to: fields.to || "",
      cc: fields.cc || "",
      bcc: fields.bcc || "",
      draftId: d.serverDraftId || null,
      replyTo: threaded ? original.id : null,
      mode: threaded ? mode : "new",
      importance: fields.importance || "",
      readReceipt: !!fields.readReceipt,
      fromAddress: sendFromAddress(fields.from) || null,
      names: recipientNames(fields.to, fields.cc, fields.bcc)
    });
    if (id && d._closed) {
      // Sent or discarded while this save was on its way. A draft the send
      // did not use is not left behind on the server.
      if (id !== d._sentWith) tauriInvoke("discard_draft", { email: acct.email, draftId: id }).catch(() => {});
    } else if (id) {
      d.serverDraftId = id;
      d.serverDraftAccount = accountId;
      if (!d.serverDraftMode || moved) d.serverDraftMode = mode;
      const local = d.draftId ? messageWhere(d.draftId, null, m => !m.live) : null;
      if (local) {
        local.serverDraftId = id;
        local.serverDraftMode = d.serverDraftMode;
      }
    }
  } catch (err) {
    // The draft stays on this computer. A later pause, the 15s keep, or
    // closing the window tries again.
    failed = true;
    d._saveFailed = true;
  }
  if (d._saveAgain && d._lastFields && !d._closed) {
    const next = d._lastFields;
    d._saveAgain = false;
    await performDraftSave(ctx, next);
    return;
  }
  d._saving = false;
  if (d._closed) return;
  if (!failed && (d._rev || 0) === rev) {
    d._dirtySince = 0;
    d._savedAt = Date.now();
    d._saveFailed = false;
  }
  paintComposeSave(d);
  if (failed && d._dirtySince && !d._saveTimer) queueDraftSave(d, draftKeepMs());
}

function discardServerDraft(draft) {
  if (!draft || !draft.serverDraftId || !inDesktop()) return;
  const acct = accounts[draft.serverDraftAccount || fromAccountId(draft.from)];
  if (!acct || !acct.email) return;
  const id = draft.serverDraftId;
  draft.serverDraftId = "";
  messages.forEach(m => { if (m.serverDraftId === id) m.serverDraftId = ""; });
  const live = messages.findIndex(m => m.live && m.id === id);
  if (live >= 0) messages.splice(live, 1);
  tauriInvoke("discard_draft", { email: acct.email, draftId: id }).catch(() => {});
}

// To, Cc and Bcc show each finished address as a chip (1.7.1), as Outlook
// does, and a chip drags between the three fields. The text box after the
// chips holds only what is still being typed. The field's own `value` stays
// the whole list ("Ann <ann@x>; bob@y; typed"), read and written as before,
// so sending, drafts, suggestions and checks see no difference.
const RECIPIENT_INPUTS = ["#compose-to", "#compose-cc", "#compose-bcc"];
const NATIVE_INPUT_VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

function recipientChipHtml(email) {
  const name = recipientLabel(email);
  const shown = name && name.toLowerCase() !== String(email).toLowerCase() ? name : email;
  return `<span class="recip-token" data-email="${esc(email)}" title="${esc(email)}"><span class="recip-token-name">${esc(shown)}</span><button type="button" class="recip-token-x" tabindex="-1" aria-label="Remove ${esc(shown)}"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button></span>`;
}

function paintRecipientChips(input) {
  const box = input.parentElement;
  box.querySelectorAll(".recip-token").forEach(el => el.remove());
  input.insertAdjacentHTML("beforebegin", input._recips.map(recipientChipHtml).join(""));
  refreshSendReady(input.form);
  scheduleMailTips(input.form);
}

// ---- MailTips (#203), as Outlook shows above To ----
// Asked once per sender account and address for the session, half a second
// after the people change. Microsoft only; a refusal shows nothing.
const mailTipCache = new Map();
const MAIL_TIP_LIST = 25;

function composeTipAccount(form) {
  return fromAccountId(formFromValue(form));
}

function composeTipAddresses(form) {
  const out = [];
  RECIPIENT_INPUTS.forEach(sel => {
    const input = form.querySelector(sel);
    (input && input._recips || []).forEach(email => {
      const key = String(addressEmail(email) || email).toLowerCase();
      if (ADDRESS_SHAPE.test(key) && !out.includes(key)) out.push(key);
    });
  });
  return out;
}

function scheduleMailTips(form) {
  if (!form || form.id !== "compose-form") return;
  clearTimeout(form._tipTimer);
  form._tipTimer = setTimeout(() => fetchMailTips(form), 500);
}

async function fetchMailTips(form) {
  const acctId = composeTipAccount(form);
  const acct = accounts[acctId];
  if (inDesktop() && acct && acct.email && !isGoogleAccount(acctId)) {
    const want = composeTipAddresses(form).filter(a => !mailTipCache.has(acctId + "\n" + a));
    if (want.length) {
      try {
        const tips = await tauriInvoke("mail_tips", { email: acct.email, addresses: want });
        want.forEach(a => mailTipCache.set(acctId + "\n" + a, null));
        (tips || []).forEach(t => mailTipCache.set(acctId + "\n" + String(t.address).toLowerCase(), t));
      } catch (e) {}
    }
  }
  if (form.isConnected) paintMailTips(form);
}

function mailTipLines(form) {
  const acctId = composeTipAccount(form);
  if (!accounts[acctId] || isGoogleAccount(acctId)) return [];
  const tips = composeTipAddresses(form).map(a => mailTipCache.get(acctId + "\n" + a)).filter(Boolean);
  const who = t => recipientLabel(t.address) || t.address;
  const lines = [];
  tips.filter(t => t.away).forEach(t => lines.push(`<b>${esc(who(t))}</b> has automatic replies on: <i>${esc(t.away)}</i>`));
  const outside = tips.filter(t => t.external);
  if (outside.length === 1) lines.push(`<b>${esc(who(outside[0]))}</b> is outside your organisation.`);
  else if (outside.length > 1) lines.push(`${outside.length} recipients are outside your organisation.`);
  tips.filter(t => t.members >= MAIL_TIP_LIST).forEach(t => lines.push(`<b>${esc(who(t))}</b> has ${t.members} members${t.externalMembers ? `, ${t.externalMembers} outside your organisation` : ""}.`));
  tips.filter(t => t.full).forEach(t => lines.push(`<b>${esc(who(t))}</b>'s mailbox is full.`));
  tips.filter(t => t.restricted).forEach(t => lines.push(`<b>${esc(who(t))}</b> can't receive mail from you.`));
  tips.filter(t => t.custom).forEach(t => lines.push(`<b>${esc(who(t))}</b>: ${esc(t.custom)}`));
  return lines;
}

function paintMailTips(form) {
  const lines = mailTipLines(form);
  const said = lines.join("\n");
  let strip = form.querySelector(".mail-tips");
  // Hidden by its ✕ until something new is to be said.
  if (!lines.length || form.dataset.tipsHidden === said) {
    if (strip) strip.remove();
  } else {
    if (!strip) {
      strip = document.createElement("div");
      strip.className = "mail-tips";
      strip.setAttribute("role", "status");
      const who = form.querySelector(".compose-who");
      const to = form.querySelector("#to-field, .pop-to");
      const at = who && !who.hidden && who.offsetParent !== null ? who : to;
      if (at) at.before(strip);
      else form.prepend(strip);
    }
    strip.innerHTML = `<ul>${lines.map(l => `<li>${l}</li>`).join("")}</ul><button type="button" class="icon-btn mail-tips-x" title="Hide" aria-label="Hide MailTips"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button>`;
    strip.querySelector(".mail-tips-x").onclick = () => { form.dataset.tipsHidden = said; strip.remove(); };
  }
  // The person's chip carries a mark, as in Outlook.
  const acctId = composeTipAccount(form);
  form.querySelectorAll(".recip-token[data-email], .recip-chip[title]").forEach(chip => {
    const email = String(chip.dataset.email || chip.getAttribute("title") || "");
    const tip = mailTipCache.get(acctId + "\n" + String(addressEmail(email) || email).toLowerCase());
    const marked = !!(tip && (tip.away || tip.full || tip.restricted || tip.external || tip.members >= MAIL_TIP_LIST));
    chip.classList.toggle("tip-mark", marked);
  });
}

// Send (and Send later) stay off while To, Cc and Bcc are all empty, as in
// Outlook (#198). A chip or any typed text turns them on; recipientProblem
// still checks the addresses when sending.
function composeHasRecipient(form) {
  return RECIPIENT_INPUTS.some(sel => {
    const field = form.querySelector(sel);
    return field && addressParts(field.value).length > 0;
  });
}

function refreshSendReady(form) {
  if (!form || form.id !== "compose-form") return;
  const ready = composeHasRecipient(form);
  const hint = ready ? "" : "Add a recipient to send";
  form.querySelectorAll('.compose-bar button[type="submit"], #send-later').forEach(btn => {
    btn.disabled = !ready;
    if (hint) btn.title = hint;
    else if (btn.id === "send-later") btn.title = "Send later";
    else btn.removeAttribute("title");
  });
}

function addRecipientChip(input, email, at) {
  const key = email.toLowerCase();
  if (input._recips.some(e => e.toLowerCase() === key)) return false;
  if (at == null || at < 0 || at > input._recips.length) input._recips.push(email);
  else input._recips.splice(at, 0, email);
  return true;
}

// Turns the finished addresses at the start of what was typed into chips:
// each one followed by ; or , and, once the field is left, the last one too.
// What is left (an unfinished or mistyped address) stays as typed.
function absorbTypedRecipients(input, final) {
  const raw = NATIVE_INPUT_VALUE.get.call(input);
  const parts = addressParts(raw);
  let pos = 0, took = 0;
  for (let i = 0; i < parts.length; i++) {
    const at = raw.indexOf(parts[i], pos);
    if (at < 0) break;
    let end = at + parts[i].length;
    const sep = raw.slice(end).match(/^\s*[;,]\s*/);
    if (!sep && !(final && i === parts.length - 1)) break;
    const email = addressEmail(parts[i]);
    if (!ADDRESS_SHAPE.test(email)) break;
    addRecipientChip(input, email);
    pos = end + (sep ? sep[0].length : 0);
    took += 1;
  }
  if (!took) return false;
  NATIVE_INPUT_VALUE.set.call(input, raw.slice(pos).replace(/^\s+/, ""));
  paintRecipientChips(input);
  return true;
}

function makeRecipientField(input) {
  const box = document.createElement("div");
  box.className = "recip-box";
  input.before(box);
  box.appendChild(input);
  input._recips = [];
  Object.defineProperty(input, "value", {
    configurable: true,
    get() {
      const typed = NATIVE_INPUT_VALUE.get.call(this);
      const list = recipientFieldValue(this._recips.join("; "));
      return list ? list + "; " + typed : typed;
    },
    set(next) {
      // Anything set from code is a finished list: every whole address
      // becomes a chip, and the rest is left as typed text to be fixed.
      this._recips = [];
      const left = [];
      addressParts(String(next == null ? "" : next)).forEach(part => {
        const email = addressEmail(part);
        if (left.length || !ADDRESS_SHAPE.test(email)) left.push(part);
        else addRecipientChip(this, email);
      });
      NATIVE_INPUT_VALUE.set.call(this, left.join("; "));
      paintRecipientChips(this);
    }
  });
  input.value = NATIVE_INPUT_VALUE.get.call(input);
}

function bindRecipientChips(form) {
  const inputs = RECIPIENT_INPUTS.map(sel => form.querySelector(sel)).filter(Boolean);
  if (!inputs.length || inputs[0]._recips) return;
  inputs.forEach(makeRecipientField);
  const changed = input => input.dispatchEvent(new Event("input", { bubbles: true }));
  inputs.forEach(input => {
    const box = input.parentElement;
    // Registered before the suggestions, so they only see the typed part.
    input.addEventListener("input", ev => {
      if (!ev.isTrusted) return;
      const typed = NATIVE_INPUT_VALUE.get.call(input);
      if (/[;,]/.test(typed)) absorbTypedRecipients(input, false);
      else if (/^\s/.test(typed)) NATIVE_INPUT_VALUE.set.call(input, typed.replace(/^\s+/, ""));
    });
    input.addEventListener("blur", () => {
      // A suggestion being clicked takes the typed text itself.
      setTimeout(() => { if (document.activeElement !== input && absorbTypedRecipients(input, true)) changed(input); }, 200);
    });
    // Ctrl+A takes the chips too, as in Outlook: typing, Backspace, Delete
    // or Cut then replaces the lot, and Copy copies the lot.
    const unpick = () => box.classList.remove("all-picked");
    const dropPicked = () => {
      if (!box.classList.contains("all-picked")) return false;
      unpick();
      if (!input._recips.length) return false;
      input._recips = [];
      paintRecipientChips(input);
      return true;
    };
    input.addEventListener("keydown", ev => {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "a") {
        if (input._recips.length) box.classList.add("all-picked");
        return;
      }
      if (!box.classList.contains("all-picked")) return;
      const typing = ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
      if (typing || ev.key === "Backspace" || ev.key === "Delete") {
        if (input.selectionStart === 0 && input.selectionEnd === NATIVE_INPUT_VALUE.get.call(input).length) {
          if (dropPicked() && !typing) { ev.preventDefault(); NATIVE_INPUT_VALUE.set.call(input, ""); changed(input); }
        } else unpick();
      } else if (!["Control", "Meta", "Shift", "c", "C", "x", "X"].includes(ev.key)) unpick();
    }, true);
    input.addEventListener("input", () => unpick());
    ["blur", "mousedown"].forEach(name => input.addEventListener(name, unpick));
    input.addEventListener("copy", ev => {
      if (!box.classList.contains("all-picked")) return;
      ev.preventDefault();
      ev.clipboardData.setData("text/plain", input.value.replace(/;\s*$/, ""));
    });
    input.addEventListener("cut", ev => {
      if (!box.classList.contains("all-picked")) return;
      ev.preventDefault();
      ev.clipboardData.setData("text/plain", input.value.replace(/;\s*$/, ""));
      dropPicked();
      NATIVE_INPUT_VALUE.set.call(input, "");
      changed(input);
    });
    // Backspace at the start of the box takes the last chip back as text.
    input.addEventListener("keydown", ev => {
      if (ev.defaultPrevented || ev.key !== "Backspace" || !input._recips.length || input.selectionStart !== 0 || input.selectionEnd !== 0) return;
      ev.preventDefault();
      const email = input._recips.pop();
      const typed = NATIVE_INPUT_VALUE.get.call(input);
      NATIVE_INPUT_VALUE.set.call(input, email + (typed ? "; " + typed : ""));
      paintRecipientChips(input);
      input.setSelectionRange(email.length, email.length);
      changed(input);
    });
    box.addEventListener("click", ev => {
      const x = ev.target.closest(".recip-token-x");
      if (x) {
        ev.preventDefault();
        const email = x.closest(".recip-token").dataset.email;
        input._recips = input._recips.filter(e => e !== email);
        paintRecipientChips(input);
        changed(input);
        input.focus();
        return;
      }
      if (ev.target === box) input.focus();
    });
    // Double-clicking a chip puts its address back into the text to change.
    box.addEventListener("dblclick", ev => {
      const chip = ev.target.closest(".recip-token");
      if (!chip) return;
      const email = chip.dataset.email;
      input._recips = input._recips.filter(e => e !== email);
      const typed = NATIVE_INPUT_VALUE.get.call(input);
      NATIVE_INPUT_VALUE.set.call(input, typed ? typed + "; " + email : email);
      paintRecipientChips(input);
      input.focus();
      changed(input);
    });
  });

  // Dragging a chip. Cc and Bcc open while it moves so either can take it,
  // and close again afterwards if they are still empty.
  let drag = null;
  const fieldOf = input => input.closest("#to-field, #cc-field, #bcc-field, .pop-row");
  const buttonFor = { "#compose-cc": "#show-cc", "#compose-bcc": "#show-bcc" };
  const clearMarks = () => {
    form.querySelectorAll(".recip-box.drop-into").forEach(el => el.classList.remove("drop-into"));
    form.querySelectorAll(".recip-token.drop-before, .recip-token.drop-after").forEach(el => el.classList.remove("drop-before", "drop-after"));
  };
  function openShut(start) {
    inputs.slice(1).forEach(input => {
      const field = fieldOf(input);
      const sel = "#" + input.id;
      const button = form.querySelector(buttonFor[sel]);
      if (start) {
        if (!field || !field.hidden) return;
        field.hidden = false;
        field.dataset.dragOpened = "1";
        if (button) button.hidden = true;
      } else if (field && field.dataset.dragOpened) {
        delete field.dataset.dragOpened;
        if (input._recips.length || NATIVE_INPUT_VALUE.get.call(input).trim()) return;
        field.hidden = true;
        if (button) button.hidden = false;
      }
    });
  }
  function target(ev) {
    const hit = document.elementFromPoint(ev.clientX, ev.clientY);
    const field = hit && hit.closest ? hit.closest("#to-field, #cc-field, #bcc-field, .pop-row") : null;
    const input = field && inputs.find(i => field.contains(i));
    if (!input) return null;
    let at = input._recips.length, mark = null, before = false;
    const chips = [...input.parentElement.querySelectorAll(".recip-token")];
    for (let i = 0; i < chips.length; i++) {
      const r = chips[i].getBoundingClientRect();
      if (ev.clientY < r.top || ev.clientY > r.bottom) continue;
      if (ev.clientX < r.left + r.width / 2) { at = i; mark = chips[i]; before = true; break; }
      if (ev.clientX <= r.right) { at = i + 1; mark = chips[i]; break; }
    }
    return { input, at, mark, before };
  }
  function move(ev) {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 4) return;
      drag.moved = true;
      drag.chip.classList.add("is-dragging");
      document.body.classList.add("is-recip-drag");
      drag.ghost = drag.chip.cloneNode(true);
      drag.ghost.classList.remove("is-dragging");
      drag.ghost.classList.add("recip-ghost");
      document.body.appendChild(drag.ghost);
      openShut(true);
    }
    drag.ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY + 6}px)`;
    clearMarks();
    drag.over = target(ev);
    if (!drag.over) return;
    drag.over.input.parentElement.classList.add("drop-into");
    if (drag.over.mark) drag.over.mark.classList.add(drag.over.before ? "drop-before" : "drop-after");
  }
  function end(commit) {
    const d = drag;
    if (!d) return;
    drag = null;
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", cancel);
    clearMarks();
    if (!d.moved) return;
    d.chip.classList.remove("is-dragging");
    document.body.classList.remove("is-recip-drag");
    if (d.ghost) d.ghost.remove();
    if (commit && d.over) {
      const { input, at } = d.over;
      const from = d.input._recips.indexOf(d.email);
      if (from >= 0) {
        d.input._recips.splice(from, 1);
        // Moving along its own field: the gap it left shifts the rest.
        const place = input === d.input && at > from ? at - 1 : at;
        if (!addRecipientChip(input, d.email, place) && input === d.input) d.input._recips.splice(from, 0, d.email);
        paintRecipientChips(d.input);
        if (input !== d.input) paintRecipientChips(input);
        changed(d.input);
        if (input !== d.input) changed(input);
      }
    }
    openShut(false);
    // The pointer comes up over a label: don't let its click steal focus.
    const swallow = e => { e.preventDefault(); e.stopPropagation(); };
    form.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => form.removeEventListener("click", swallow, { capture: true }), 0);
  }
  const up = () => end(true);
  const cancel = () => end(false);
  form.addEventListener("pointerdown", ev => {
    const chip = ev.target.closest(".recip-token");
    if (!chip || ev.button !== 0 || ev.target.closest(".recip-token-x") || drag) return;
    const input = inputs.find(i => i.parentElement.contains(chip));
    if (!input) return;
    ev.preventDefault();
    drag = { chip, input, email: chip.dataset.email, x: ev.clientX, y: ev.clientY, moved: false, over: null, ghost: null };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
  });
  form.addEventListener("keydown", ev => { if (drag && ev.key === "Escape") { ev.stopPropagation(); end(false); } }, true);
}

// ---- Files dragged in from a file manager (2.2.8) ----
// WebKitGTK never gives a page the files in a drop: dataTransfer has no
// "Files" and an empty list (https://webkit.org/b/271957). It does put them in
// an <input type=file> they are dropped on, so while files are over an email
// being written, a clear one lies on top of it (bindFileDrop).
//
// Tauri's own file-drop handling takes the drop first, so it is off for the
// main and compose windows. Left alone, the web view would then open a dropped
// file or link in place of Mailroom: anywhere else, a drop does nothing.
let dragFromPage = false;
document.addEventListener("dragstart", () => { dragFromPage = true; }, true);
["dragend", "pointerdown"].forEach(name => document.addEventListener(name, () => { dragFromPage = false; }, true));

// WebKitGTK shows files as an address list with no plain text; a link dragged
// from a browser has both. Dragging something already on the page isn't files.
function dragHasFiles(ev) {
  const types = ev.dataTransfer ? [...ev.dataTransfer.types] : [];
  return !dragFromPage && (types.includes("Files") || (types.includes("text/uri-list") && !types.includes("text/plain")));
}

["dragover", "drop"].forEach(name => document.addEventListener(name, (ev) => {
  if (dragFromPage || !ev.dataTransfer || (ev.target.classList && ev.target.classList.contains("file-catch"))) return;
  if (!dragHasFiles(ev) && ![...ev.dataTransfer.types].includes("text/uri-list")) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = "none";
}));

// Calls take(files, x, y) when files are dropped anywhere on the form.
function bindFileDrop(form, take) {
  const catcher = document.createElement("input");
  catcher.type = "file";
  catcher.multiple = true;
  catcher.className = "file-catch";
  catcher.tabIndex = -1;
  catcher.setAttribute("aria-hidden", "true");
  catcher.hidden = true;
  form.appendChild(catcher);
  // Entering a child fires before leaving the last one, so the drag has left
  // the form when it leaves the element it entered last.
  let over = null;
  let at = [0, 0];
  const end = () => { over = null; catcher.hidden = true; form.classList.remove("file-over"); };
  form.addEventListener("dragenter", (ev) => {
    if (!dragHasFiles(ev)) return;
    over = ev.target;
    catcher.hidden = false;
    form.classList.add("file-over");
  });
  form.addEventListener("dragleave", (ev) => { if (ev.target === over) end(); });
  // The drop comes first, with its place; the files follow as a change, even
  // though the input is hidden by then.
  catcher.addEventListener("drop", (ev) => { at = [ev.clientX, ev.clientY]; end(); });
  catcher.addEventListener("change", () => {
    const files = [...catcher.files];
    catcher.value = "";
    if (files.length) take(files, at[0], at[1]);
  });
}

function bindCompose(root, ctx) {
  const form = root.querySelector("#compose-form");
  const fromSelect = form.querySelector("#compose-from");
  const toInput = form.querySelector("#compose-to");
  bindRecipientChips(form);
  form.addEventListener("input", ev => { if (RECIPIENT_INPUTS.some(sel => ev.target.matches && ev.target.matches(sel))) refreshSendReady(form); });
  refreshSendReady(form);
  scheduleMailTips(form);
  fromSelect.addEventListener("change", () => scheduleMailTips(form));
  const subjectInput = form.querySelector("#compose-subject");
  const body = form.querySelector("#compose-body");
  function chosenFrom() {
    const input = form.querySelector("#compose-alias");
    if (input && !input.hidden) return fromAccountId(fromSelect.value) + "\t" + input.value.trim();
    return fromSelect.value;
  }
  function syncAliasEntry() {
    const input = form.querySelector("#compose-alias");
    if (!input) return;
    const typed = String(fromSelect.value || "").endsWith("\t");
    input.hidden = !typed;
    if (typed && ctx.draft && !input.value) input.value = fromAddress(ctx.draft.from);
  }
  fromSelect.onchange = () => {
    syncAliasEntry();
    if (ctx.draft) ctx.draft.from = chosenFrom();
    paintComposeSignature(form, true);
  };
  const aliasEntry = form.querySelector("#compose-alias");
  if (aliasEntry) aliasEntry.addEventListener("input", () => { if (ctx.draft) ctx.draft.from = chosenFrom(); });
  syncAliasEntry();
  paintComposeSignature(form);
  // Enter in any single-line field never sends. Only the Send button does.
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.type !== "submit" && e.target.type !== "button") e.preventDefault();
  });
  bindRecipientSuggest(toInput, form.querySelector("#to-suggest"), (value) => { if (ctx.draft) ctx.draft.to = parseAddresses(value).join("; "); });
  bindRecipientSuggest(form.querySelector("#compose-cc"), form.querySelector("#cc-suggest"), (value) => { if (ctx.draft) ctx.draft.cc = parseAddresses(value).join("; "); });
  bindRecipientSuggest(form.querySelector("#compose-bcc"), form.querySelector("#bcc-suggest"), (value) => { if (ctx.draft) ctx.draft.bcc = parseAddresses(value).join("; "); });
  subjectInput.addEventListener("input", () => {
    if (!ctx.draft) return;
    ctx.draft.subject = subjectInput.value;
    if (ctx.draft === replyDraft) syncDraftMessage();
  });
  const focusBody = () => {
    const write = body.querySelector(".body-write") || body;
    write.focus();
    const range = document.createRange();
    range.selectNodeContents(write);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  };
  subjectInput.addEventListener("keydown", (ev) => {
    if (ev.key !== "Tab" || ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    focusBody();
  });
  // Tab from To skips the Cc and Bcc buttons (2026-10-23): to the subject
  // when it is empty, else straight into the message. An open Cc or Bcc
  // field is next as usual.
  toInput.addEventListener("keydown", (ev) => {
    if (ev.key !== "Tab" || ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const open = ["#cc-field", "#bcc-field"].some(sel => { const f = form.querySelector(sel); return f && !f.hidden; });
    if (open) return;
    ev.preventDefault();
    if (!subjectInput.value.trim()) subjectInput.focus();
    else focusBody();
  });
  function reveal(buttonId, fieldId) {
    const btn = form.querySelector(buttonId);
    const field = form.querySelector(fieldId);
    btn.onclick = () => {
      field.hidden = false;
      btn.hidden = true;
      field.querySelector("input").focus();
    };
  }
  reveal("#show-cc", "#cc-field");
  reveal("#show-bcc", "#bcc-field");
  // An inline reply shows who it goes to as names. Clicking them swaps the
  // names for the To, Cc and Bcc fields, so recipients change without
  // popping the reply out.
  function editRecipients(ev) {
    if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    form.classList.add("editing-recipients");
    form.querySelectorAll(".compose-who .who-line-row").forEach(row => { row.hidden = true; });
    [["#compose-cc", "#cc-field", "#show-cc"], ["#compose-bcc", "#bcc-field", "#show-bcc"]].forEach(([input, field, btn]) => {
      if (!form.querySelector(input).value.trim()) return;
      form.querySelector(field).hidden = false;
      const button = form.querySelector(btn);
      if (button) button.hidden = true;
    });
    toInput.focus();
  }
  form.querySelectorAll("[data-edit-recipients]").forEach(row => {
    row.addEventListener("click", editRecipients);
    row.addEventListener("keydown", editRecipients);
  });
  const fileList = form.querySelector("#compose-files");
  const picker = form.querySelector("#compose-file-picker");
  const addFile = form.querySelector("#add-file");
  function rememberFiles() {
    if (ctx.draft) ctx.draft.attachments = [...fileList.querySelectorAll("[data-name]")].map(el => el.dataset.name);
  }
  const staged = ctx.draft ? (ctx.draft.staged = ctx.draft.staged || {}) : (form._staged = form._staged || {});
  const pictureFiles = form._pictureFiles = form._pictureFiles || {};
  // Every file picked here, by name, so it can be opened to check it before
  // sending (a resized picture: as it will be sent).
  const pickedFiles = form._pickedFiles = form._pickedFiles || {};
  // Where the caret was in the message, so a picture lands there after the
  // file picker has taken focus.
  let pictureRange = null;
  const keepCaret = () => {
    const sel = window.getSelection();
    const write = body.querySelector(".body-write") || body;
    if (sel && sel.rangeCount && write.contains(sel.anchorNode)) pictureRange = sel.getRangeAt(0).cloneRange();
  };
  ["keyup", "mouseup", "input"].forEach(name => body.addEventListener(name, keepCaret));
  const changed = () => body.dispatchEvent(new Event("input", { bubbles: true }));
  async function insertPictures(files, size = "medium") {
    const write = body.querySelector(".body-write") || body;
    for (const file of files) {
      let url;
      try { url = await readDataUrl(file); } catch (err) { toast(err.message, { error: true }); continue; }
      const id = "pic" + Math.random().toString(36).slice(2, 10);
      pictureOriginals.set(id, { url, type: file.type || "image/png" });
      const img = document.createElement("img");
      img.alt = file.name;
      img.dataset.pictureId = id;
      img.src = url;
      let fits = false;
      try { fits = await sizeInlinePicture(img, isResizablePicture(file.type) ? size : "original", body); } catch (err) { fits = false; }
      if (!fits) {
        toast("That picture is too large to put in the message. Attach it instead, or pick a smaller size.", { error: true });
        continue;
      }
      let range = pictureRange && write.contains(pictureRange.startContainer) ? pictureRange : null;
      if (!range) {
        const last = write.lastElementChild && /^(P|DIV)$/.test(write.lastElementChild.tagName) ? write.lastElementChild : write;
        range = document.createRange();
        range.selectNodeContents(last);
        range.collapse(false);
      }
      range.deleteContents();
      range.insertNode(img);
      range.setStartAfter(img);
      range.collapse(true);
      pictureRange = range.cloneRange();
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    }
    changed();
  }
  // A web address turns into a link when Space or Enter follows it, typed or
  // pasted. Done through createLink so Ctrl+Z takes it back, and the caret is
  // put after the link so the next character isn't part of it.
  body.addEventListener("keydown", (e) => {
    if ((e.key !== " " && e.key !== "Enter") || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || !sel.rangeCount) return;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== 3 || inSignature(node)) return;
    const write = body.querySelector(".body-write") || body;
    if (!write.contains(node) || (node.parentElement && node.parentElement.closest("a"))) return;
    const before = node.data.slice(0, sel.anchorOffset);
    const word = (before.match(/(?:^|[\s\u00a0(<\[])((?:https?:\/\/|www\.)[^\s\u00a0<>"']+)$/i) || [])[1];
    if (!word) return;
    const shown = trimUrlTail(word.replace(/[.,;:!?]+$/, ""));
    const href = safeNoteUrl(/^www\./i.test(shown) ? "https://" + shown : shown);
    if (!href) return;
    const start = sel.anchorOffset - word.length;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + shown.length);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand("createLink", false, href);
    const link = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    const a = link && (link.closest("a") || (sel.focusNode && sel.focusNode.parentElement && sel.focusNode.parentElement.closest("a")));
    const after = document.createRange();
    if (a && a.nextSibling && a.nextSibling.nodeType === 3) {
      // Punctuation left after the link: the caret goes back after it.
      after.setStart(a.nextSibling, Math.min(a.nextSibling.data.length, word.length - shown.length));
    } else if (a) {
      after.setStartAfter(a);
    } else {
      return;
    }
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
  });
  // A pasted picture goes in at Large, through the same path as one picked
  // from a file. Left to the editor it went in as a bare <img>: no original
  // kept, so after Small no bigger size could come back.
  body.addEventListener("paste", (e) => {
    const items = [...((e.clipboardData && e.clipboardData.items) || [])];
    const files = items.filter(item => item.kind === "file" && /^image\//i.test(item.type)).map(item => item.getAsFile()).filter(Boolean);
    if (!files.length) return;
    e.preventDefault();
    keepCaret();
    insertPictures(files.map((file, i) => file.name ? file : new File([file], "pasted-" + (i + 1) + "." + ((file.type.split("/")[1] || "png").replace("jpeg", "jpg")), { type: file.type })), "large");
  });
  // The app's own web view gives the page no files on a paste (as with drops,
  // https://webkit.org/b/271957). It puts the picture in itself, with a blob:
  // address that means nothing outside this window, so it was sent as an
  // empty picture. Such a picture is read back and kept as any other.
  body.addEventListener("input", () => {
    const write = body.querySelector(".body-write") || body;
    write.querySelectorAll('img[src^="blob:"]:not([data-picture-id])').forEach(keepPastedPicture);
  });
  async function keepPastedPicture(img) {
    const id = "pic" + Math.random().toString(36).slice(2, 10);
    img.dataset.pictureId = id;
    let error = "That picture could not be pasted. Attach it as a file instead.";
    try {
      const whole = await loadPicture(img.getAttribute("src"));
      const canvas = document.createElement("canvas");
      canvas.width = whole.naturalWidth;
      canvas.height = whole.naturalHeight;
      canvas.getContext("2d").drawImage(whole, 0, 0);
      pictureOriginals.set(id, { url: canvas.toDataURL("image/png"), type: "image/png" });
      if (await sizeInlinePicture(img, "large", body)) error = "";
      else error = "That picture is too large to put in the message. Attach it as a file instead.";
    } catch (err) {}
    if (error) {
      img.remove();
      toast(error, { error: true });
    }
    changed();
  }
  // The size bar for a picture in the message.
  const picBar = document.createElement("div");
  picBar.className = "pic-size-float";
  picBar.hidden = true;
  form.appendChild(picBar);
  let barFor = null;
  const hideBar = () => { picBar.hidden = true; barFor = null; };
  const showBar = (img) => {
    barFor = img;
    picBar.innerHTML = pictureSizeBar(img.dataset.size || "original", true);
    picBar.hidden = false;
    const at = img.getBoundingClientRect();
    const box = form.getBoundingClientRect();
    picBar.style.left = Math.max(0, at.left - box.left) + "px";
    picBar.style.top = (at.bottom - box.top + 4) + "px";
  };
  body.addEventListener("click", (e) => {
    const img = e.target.closest && e.target.closest("img");
    if (img && !img.closest(".body-sig") && (img.closest(".body-write") || !body.querySelector(".body-write"))) showBar(img);
    else hideBar();
  });
  body.addEventListener("keydown", () => hideBar());
  picBar.addEventListener("mousedown", (e) => e.preventDefault());
  picBar.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    const img = barFor;
    if (!btn || !img) return;
    if (btn.hasAttribute("data-pic-remove")) {
      img.remove();
      hideBar();
      changed();
      return;
    }
    const size = btn.dataset.picSize;
    const fits = await sizeInlinePicture(img, size, body).catch(() => false);
    if (!fits) toast("At that size the pictures are too large for the message. Pick a smaller size, or attach it.", { error: true });
    if (img.isConnected) showBar(img);
    changed();
  });
  // An attached picture can be sent smaller.
  async function resizeAttached(chip, size) {
    const name = chip.dataset.name;
    const file = pictureFiles[name];
    if (!file) return;
    let next = file;
    if (size !== "original") {
      const scaled = await scaledPicture({ url: await readDataUrl(file), type: file.type }, PICTURE_SIZES[size].attach);
      next = dataUrlFile(scaled.url, name, scaled.type);
    }
    chip.dataset.size = size;
    pickedFiles[name] = next;
    if (!inDesktop()) return;
    chip.dataset.staging = "1";
    try {
      const item = await stageComposeFile(next);
      if (chip.isConnected) staged[name] = Object.assign(item, { type: next.type, sendName: next.name });
    } catch (err) {
      toast(String(err && err.message || err || "That picture could not be resized."), { error: true });
    } finally {
      delete chip.dataset.staging;
    }
  }
  fileList.addEventListener("change", (e) => {
    const select = e.target.closest && e.target.closest("select[data-attach-size]");
    const chip = select && select.closest(".file");
    if (chip) resizeAttached(chip, select.value);
  });
  // `at` is where dropped pictures landed; picked ones go where the caret was.
  function askPictures(pictures, at) {
    const old = form.querySelector(".pic-choice");
    if (old) old.remove();
    const bar = document.createElement("div");
    bar.className = "pic-choice";
    bar.setAttribute("role", "group");
    const many = pictures.length > 1;
    bar.innerHTML = `<span>${many ? "Add " + pictures.length + " pictures" : "Add " + esc(pictures[0].name)}</span><button type="button" data-pic-choice="inline">In the message</button><button type="button" data-pic-choice="attach">As ${many ? "attachments" : "an attachment"}</button><button type="button" class="linkish" data-pic-choice="cancel">Cancel</button>`;
    fileList.insertAdjacentElement("beforebegin", bar);
    bar.querySelector("[data-pic-choice=inline]").focus();
    bar.onclick = (e) => {
      const btn = e.target.closest("[data-pic-choice]");
      if (!btn) return;
      bar.remove();
      if (btn.dataset.picChoice === "inline") {
        if (at) pictureRange = at;
        insertPictures(pictures);
      } else if (btn.dataset.picChoice === "attach") attachPicked(pictures);
    };
  }
  if (addFile && picker) {
    addFile.onclick = () => { keepCaret(); picker.click(); };
    picker.addEventListener("change", () => {
      const picked = [...picker.files];
      picker.value = "";
      takeFiles(picked);
    });
  }
  // Files picked or dropped: pictures ask where to go, the rest are attached.
  function takeFiles(files, at) {
    const have = new Set([...fileList.querySelectorAll("[data-name]")].map(el => el.dataset.name));
    const picked = files.filter(file => file.name && !have.has(file.name));
    if (!picked.length) return;
    const pictures = picked.filter(file => /^image\//i.test(file.type || ""));
    const rest = picked.filter(file => !pictures.includes(file));
    if (rest.length) attachPicked(rest);
    if (pictures.length) askPictures(pictures, at);
  }
  // Where in the message a drop landed; anywhere else on the form (the
  // subject, the signature, the history below) means the end of the message.
  function dropRange(x, y) {
    const write = body.querySelector(".body-write") || body;
    const at = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    const spot = at && (at.startContainer.nodeType === 1 ? at.startContainer : at.startContainer.parentElement);
    if (spot && write.contains(spot) && !inSignature(spot)) return at;
    const last = write.lastElementChild && /^(P|DIV)$/.test(write.lastElementChild.tagName) ? write.lastElementChild : write;
    const end = document.createRange();
    end.selectNodeContents(last);
    end.collapse(false);
    return end;
  }
  bindFileDrop(form, (files, x, y) => takeFiles(files, dropRange(x, y)));
  function attachPicked(picked) {
    {
      if (inDesktop()) {
        const already = Object.values(staged).reduce((sum, item) => sum + (Number(item.size) || 0), 0);
        const adding = picked.reduce((sum, file) => sum + file.size, 0);
        if (already + adding > ATTACH_LIMIT) {
          toast("That is too much to attach. Microsoft accepts up to 35 MB in one message.", { error: true });
          return;
        }
      }
      fileList.insertAdjacentHTML("beforeend", fileChips(picked.map(file => file.name)));
      picked.forEach(file => { pickedFiles[file.name] = file; });
      picked.forEach(file => {
        if (!isResizablePicture(file.type)) return;
        pictureFiles[file.name] = file;
        const chip = [...fileList.querySelectorAll("[data-name]")].find(el => el.dataset.name === file.name);
        if (chip) chip.querySelector(".drop-file").insertAdjacentHTML("beforebegin", `<select class="attach-size" data-attach-size aria-label="Size of ${esc(file.name)}">${Object.entries(PICTURE_SIZES).reverse().map(([key, spec]) => `<option value="${key}">${spec.label}</option>`).join("")}</select>`);
      });
      rememberFiles();
      if (!inDesktop()) return;
      picked.forEach(file => {
        const chip = [...fileList.querySelectorAll("[data-name]")].find(el => el.dataset.name === file.name);
        if (chip) chip.dataset.staging = "1";
        stageComposeFile(file).then(item => {
          if (!chip || chip.dataset.size === undefined) staged[file.name] = item;
          if (chip) delete chip.dataset.staging;
        }).catch(err => {
          if (chip) chip.remove();
          rememberFiles();
          toast(String(err && err.message || err || "That file could not be attached."), { error: true });
        });
      });
    }
  }
  fileList.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-open-file]");
    if (opener) {
      const chip = opener.closest(".file");
      if (chip && chip.dataset.name) openComposeFile(chip.dataset.name, pickedFiles[chip.dataset.name], staged[chip.dataset.name], !!chip.dataset.staging, ctx.draft);
      return;
    }
    const btn = e.target.closest("[data-drop-file]");
    if (!btn) return;
    const chip = btn.closest(".file");
    if (chip && chip.dataset.name) { delete staged[chip.dataset.name]; delete pickedFiles[chip.dataset.name]; }
    chip.remove();
    if (ctx.draft) ctx.draft.attachments = [...fileList.querySelectorAll("[data-name]")].map(el => el.dataset.name);
  });
  body.addEventListener("input", (ev) => {
    // Text copied from Mailroom in dark mode carries the dark pane's
    // background and white text; it is not sent that way (2026-10-23).
    // Coloured spans are checked on a paste or a format command, not on
    // every key, and the HTML is read when the draft is saved or sent (#301).
    if (ev && ev.inputType === "insertFromPaste") {
      stripThemeColours(body);
      markDarkInks(body);
    }
  });
  // Whatever is clicked inside the message box, text goes into the message
  // itself, never below or inside the signature.
  const caretHome = () => {
    const write = body.querySelector(".body-write");
    const sel = window.getSelection();
    if (!write || !sel || (sel.rangeCount && !sel.isCollapsed)) return;
    if (sel.rangeCount && write.contains(sel.anchorNode)) return;
    const last = write.lastElementChild && /^(P|DIV)$/.test(write.lastElementChild.tagName) ? write.lastElementChild : write;
    const range = document.createRange();
    range.selectNodeContents(last);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  };
  body.addEventListener("mouseup", () => setTimeout(caretHome, 0));
  body.addEventListener("focus", () => setTimeout(caretHome, 0));
  body.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 || e.key === "Enter" || e.key === "Backspace" || e.key === "Delete" || e.key === "Tab") caretHome();
  });
  const historyBtn = form.querySelector("#show-history");
  const history = form.querySelector("#message-history");
  if (historyBtn && history) {
    historyBtn.onclick = () => {
      const open = history.hidden;
      history.hidden = !open;
      historyBtn.setAttribute("aria-expanded", open ? "true" : "false");
      const label = open ? "Hide message history" : "Show message history";
      historyBtn.title = label;
      historyBtn.setAttribute("aria-label", label);
      if (open) {
        fitWideMail(history);
        history.scrollIntoView({ block: "nearest" });
      }
    };
  }
  const inviteCard = form.querySelector("#compose-invite");
  if (inviteCard) {
    bindMeetingWhen(inviteCard, {
      date: inviteCard.querySelector("#invite-day"),
      start: inviteCard.querySelector("#invite-start"),
      end: inviteCard.querySelector("#invite-end")
    });
    inviteCard.addEventListener("input", () => {
      if (ctx.draft) ctx.draft.meeting = readInvite(form);
    });
    inviteCard.addEventListener("change", () => {
      if (ctx.draft) ctx.draft.meeting = readInvite(form);
    });
    form.querySelector("#invite-remove").onclick = () => {
      if (ctx.draft) ctx.draft.meeting = null;
      inviteCard.remove();
    };
  }
  toInput.addEventListener("input", () => {
    const who = form.querySelector(".invite-who");
    if (!who || !ctx.draft || !ctx.draft.meeting) return;
    const names = addressList(toInput.value).map(recipientLabel);
    const note = ctx.draft.meeting.source === "free"
      ? "Nothing in the thread names a time, so this is a free hour"
      : "Taken from this thread";
    who.textContent = note + (names.length ? " · with " + names.join(", ") : "");
  });
  const helpButton = form.querySelector("#help-write");
  if (helpButton) {
    helpButton.setAttribute("aria-expanded", document.body.dataset.assist === "open" ? "true" : "false");
    helpButton.onclick = () => openAssist();
  }
  // The assistant reads the draft when it is asked something, not on every
  // key: gathering the conversation and writing it out waits for a pause.
  let assistPublish = null;
  form.addEventListener("input", () => {
    clearTimeout(assistPublish);
    assistPublish = setTimeout(() => {
      if (document.body.dataset.assist === "open" || assistPopped()) publishAssistContext();
    }, 200);
  });
  bindColourButtons(form, body, () => { if (ctx.draft) ctx.draft.bodyHtml = body.innerHTML; });
  markDarkInks(body);
  bindPaste(form, body);
  // The caret or selection in the message, kept for the font pickers: a
  // <select> takes focus while its list is open.
  let formatRange = null;
  const keepFormatRange = () => {
    const sel = window.getSelection();
    const write = body.querySelector(".body-write") || body;
    if (sel && sel.rangeCount && write.contains(sel.anchorNode)) formatRange = sel.getRangeAt(0).cloneRange();
  };
  // Put the caret back in the message: where it was, or at the end.
  const caretInMessage = (range) => {
    const write = body.querySelector(".body-write") || body;
    body.focus();
    const sel = window.getSelection();
    if (range && write.contains(range.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(range);
    } else if (!sel || !sel.rangeCount || !sel.anchorNode || !write.contains(sel.anchorNode)) {
      const end = document.createRange();
      end.selectNodeContents(write);
      end.collapse(false);
      sel.removeAllRanges();
      sel.addRange(end);
    }
    return write;
  };
  const afterFormat = (write) => {
    [...body.childNodes].forEach(node => {
      if (node === write) return;
      if (node.nodeType === 1 && node.dataset && node.dataset.sig) return;
      write.appendChild(node);
    });
    tidyLists(write);
    if (body.querySelector("[style*='color']")) markDarkInks(body);
    if (ctx.draft) ctx.draft.bodyHtml = body.innerHTML;
    keepFormatRange();
    showFormatState();
  };
  function runFormat(cmd) {
    if (cmd === "grow" || cmd === "shrink") return stepSize(cmd === "grow" ? 1 : -1);
    if (cmd === "symbol") return insertSymbol();
    if (cmd === "parts") return choosePart();
    const write = caretInMessage(null);
    if (cmd === "link") {
      editLink(write);
      return;
    }
    if (cmd === "availability") {
      insertAvailability(write);
      return;
    } else if (cmd === "insertUnorderedList" || cmd === "insertOrderedList") {
      applyList(write, cmd === "insertOrderedList");
    } else {
      // Alignment and indents as styles, so other mail apps keep them.
      document.execCommand("styleWithCSS", false, /^(justify|indent|outdent)/.test(cmd));
      document.execCommand(cmd, false, null);
    }
    afterFormat(write);
  }
  // Insert or edit a link on the selection, the word under a right-click, or
  // the link the caret is in. From the ribbon's Link button and from "Link…"
  // on the right-click menu (src-tauri/src/linkmenu.rs adds that item).
  async function editLink(write) {
    const sel = window.getSelection();
    let range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    if (!range || !write.contains(range.commonAncestorContainer)) {
      caretInMessage(null);
      range = sel.getRangeAt(0).cloneRange();
    }
    const at = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const existing = at && at.closest("a[href]");
    const link = existing && write.contains(existing) ? existing : null;
    if (link) {
      range = document.createRange();
      range.selectNodeContents(link);
    }
    const shown = range.toString();
    const answer = await linkDialog({
      href: link ? link.getAttribute("href") || "" : linkAddress(shown) ? shown.trim() : "",
      text: shown,
      editing: !!link
    });
    body.focus();
    sel.removeAllRanges();
    sel.addRange(range);
    if (answer === "remove" && link) {
      document.execCommand("unlink", false, null);
    } else if (answer && link) {
      link.setAttribute("href", answer.href);
      if (answer.text !== shown) link.textContent = answer.text;
    } else if (answer && shown && answer.text === shown) {
      document.execCommand("createLink", false, answer.href);
    } else if (answer) {
      document.execCommand("insertHTML", false, `<a href="${esc(answer.href)}">${esc(answer.text)}</a>`);
    }
    afterFormat(write);
  }
  // A symbol from the picker goes in at the caret, in place of what's selected.
  function insertSymbol() {
    keepFormatRange();
    const range = formatRange;
    const own = form.querySelector(".format-bar .symbol-btn");
    openSymbolPicker(own && own.offsetParent ? own : form.querySelector(".format-bar [data-format-more]"), (sign) => {
      const write = caretInMessage(range);
      document.execCommand("insertText", false, sign);
      afterFormat(write);
    }, () => caretInMessage(range));
  }
  function insertPart(part, range) {
    const write = caretInMessage(range);
    document.execCommand("insertHTML", false, partHtml(part.html));
    afterFormat(write);
  }
  function choosePart() {
    keepFormatRange();
    const range = formatRange;
    const write = body.querySelector(".body-write") || body;
    const own = form.querySelector(".format-bar .parts-btn");
    const chosen = range && !range.collapsed && write.contains(range.commonAncestorContainer) ? selectedPartHtml(range, write) : "";
    openPartPicker(own && own.offsetParent ? own : form.querySelector(".format-bar [data-format-more]"), {
      pick: part => insertPart(part, range),
      save: chosen && plainFromHtml(chosen).trim() ? () => {
        const name = window.prompt("Name this Quick Part. Type the name and press F3 to insert it.", "");
        caretInMessage(range);
        if (!name || !name.trim()) return;
        const same = partNamed(name);
        if (same && !window.confirm("Replace the Quick Part " + same.name + "?")) return;
        const kept = upsertPart({ name, html: chosen });
        if (kept) toast("Saved — " + kept, { error: false });
      } : null,
      manage: () => {
        if (popCompose) return toast("Quick Parts are in Settings > Templates in the main window.", { error: false });
        settingsPage = "templates";
        editingTemplate = null;
        setView("settings");
      },
      closed: () => caretInMessage(range)
    });
  }
  bindMentions(form, body, () => afterFormat(body.querySelector(".body-write") || body));
  // F3 swaps the name before the caret for its Quick Part.
  body.addEventListener("keydown", (e) => {
    if (e.key !== "F3" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const sel = window.getSelection();
    const write = body.querySelector(".body-write") || body;
    const node = sel && sel.isCollapsed && sel.anchorNode;
    if (!node || !write.contains(node)) return;
    e.preventDefault();
    const hit = node.nodeType === 3 ? partBefore(node.data.slice(0, sel.anchorOffset)) : null;
    if (!hit) return toast(loadParts().length ? "No Quick Part by that name" : "No Quick Parts yet: select text, then Quick Parts in the format bar", { error: false });
    const range = document.createRange();
    range.setStart(node, sel.anchorOffset - hit.length);
    range.setEnd(node, sel.anchorOffset);
    insertPart(hit.part, range);
  });
  body.linkFromMenu = () => editLink(body.querySelector(".body-write") || body);
  // Share availability (#120): the free times picked go in at the caret.
  async function insertAvailability(write) {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const sender = fromAccountId(formFromValue(form)) || defaultAccountId();
    const html = await availabilityDialog(sender);
    body.focus();
    if (range && write.contains(range.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      caretInMessage(null);
    }
    if (html) document.execCommand("insertHTML", false, html);
    afterFormat(write);
  }
  form.querySelectorAll(".format-bar [data-cmd]").forEach(btn => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.onclick = () => runFormat(btn.dataset.cmd);
  });
  // Font and size, as Outlook's. A size goes in as points, the unit Outlook
  // writes. execCommand only knows sizes 1-7, so 7 marks the text and is
  // swapped for the real size here, and again as typing fills a size picked
  // with nothing selected.
  let pendingSize = 0;
  // Where a size was picked with nothing selected. It holds until the caret
  // moves or something is typed there.
  let sizeCaret = null;
  const swapSizeMarks = (write) => {
    if (!pendingSize) return;
    const marks = write.querySelectorAll('font[size="7"]');
    if (!marks.length) return;
    // Moving the text drops the caret out of it; put it back where it was.
    const sel = window.getSelection();
    const at = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    const keep = at && { sc: at.startContainer, so: at.startOffset, ec: at.endContainer, eo: at.endOffset };
    marks.forEach(font => {
      const span = document.createElement("span");
      span.style.fontSize = pendingSize + "pt";
      font.replaceWith(span);
      while (font.firstChild) span.appendChild(font.firstChild);
    });
    if (keep && write.contains(keep.sc) && write.contains(keep.ec)) {
      const range = document.createRange();
      range.setStart(keep.sc, keep.so);
      range.setEnd(keep.ec, keep.eo);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };
  body.addEventListener("input", () => swapSizeMarks(body.querySelector(".body-write") || body));
  const faceSelect = form.querySelector(".format-bar [data-font-face]");
  const sizeSelect = form.querySelector(".format-bar [data-font-size]");
  // The size of the text at a node, in points: the nearest one set, or 0.
  function sizeAt(node, write) {
    for (let el = node.nodeType === 1 ? node : node.parentElement; el && el !== write; el = el.parentElement) {
      if (/pt$/.test(el.style.fontSize)) return parseFloat(el.style.fontSize);
      if (/px$/.test(el.style.fontSize)) return Math.round(parseFloat(el.style.fontSize) * 0.75 * 2) / 2;
    }
    return 0;
  }
  function caretSize(sel) {
    return sizeCaret && sel.isCollapsed && sel.anchorNode === sizeCaret.node && sel.anchorOffset === sizeCaret.offset ? pendingSize : 0;
  }
  function applySize(write, size) {
    pendingSize = size;
    document.execCommand("styleWithCSS", false, false);
    document.execCommand("fontSize", false, "7");
    swapSizeMarks(write);
    const sel = window.getSelection();
    sizeCaret = sel && sel.isCollapsed ? { node: sel.anchorNode, offset: sel.anchorOffset } : null;
  }
  // One size up or down the list, as Word's buttons do. Where the selection
  // mixes sizes, each keeps its difference from the others.
  function stepSize(dir) {
    const write = caretInMessage(null);
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const step = (size) => (dir > 0 ? FONT_SIZES.find(n => n > size) : FONT_SIZES.filter(n => n < size).pop()) || size;
    const range = sel.getRangeAt(0);
    const texts = [];
    if (!range.collapsed) {
      const walker = document.createTreeWalker(write, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const from = node === range.startContainer ? range.startOffset : 0;
        const to = node === range.endContainer ? range.endOffset : node.data.length;
        if (range.intersectsNode(node) && to > from) texts.push({ node, from, to, size: sizeAt(node, write) || DEFAULT_FONT_SIZE });
      }
    }
    if (!texts.some(t => t.size !== texts[0].size)) {
      applySize(write, step(texts.length ? texts[0].size : caretSize(sel) || sizeAt(sel.anchorNode, write) || DEFAULT_FONT_SIZE));
    } else {
      // Cut the ends to whole text nodes, which stay the same nodes while
      // each run of one size is changed by itself.
      const last = texts[texts.length - 1];
      if (last.to < last.node.data.length) last.node.splitText(last.to);
      if (texts[0].from > 0) texts[0].node = texts[0].node.splitText(texts[0].from);
      const select = (first, end) => {
        const part = document.createRange();
        part.setStart(first, 0);
        part.setEnd(end, end.data.length);
        sel.removeAllRanges();
        sel.addRange(part);
      };
      for (let i = 0; i < texts.length;) {
        let j = i;
        while (j + 1 < texts.length && texts[j + 1].size === texts[i].size) j++;
        select(texts[i].node, texts[j].node);
        applySize(write, step(texts[i].size));
        i = j + 1;
      }
      select(texts[0].node, last.node);
    }
    afterFormat(write);
    keepFormatRange();
    showFormatState();
  }
  // Ctrl+Shift+> and <, as Outlook. Some keyboards have < without Shift.
  body.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey || (e.key !== ">" && e.key !== "<")) return;
    e.preventDefault();
    stepSize(e.key === ">" ? 1 : -1);
  });
  // The selects show the font where the caret is: the nearest chosen one, or
  // what the message goes out in.
  function showFormatState() {
    if (!faceSelect && !sizeSelect) return;
    const sel = window.getSelection();
    const write = body.querySelector(".body-write") || body;
    if (!sel || !sel.anchorNode || !write.contains(sel.anchorNode)) return;
    let face = "";
    const size = caretSize(sel) || sizeAt(sel.anchorNode, write);
    for (let el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement; el && el !== write; el = el.parentElement) {
      if (!face && (el.style.fontFamily || el.getAttribute("face"))) face = el.style.fontFamily || el.getAttribute("face");
    }
    const first = String(face).split(",")[0].replace(/['"]/g, "").trim().toLowerCase();
    const match = FONT_FACES.find(([name]) => name.toLowerCase() === first) || (face ? null : FONT_FACES[0]);
    if (faceSelect) faceSelect.value = match ? match[1] : "";
    if (sizeSelect) {
      const want = size || DEFAULT_FONT_SIZE;
      if (!FONT_SIZES.includes(want) && ![...sizeSelect.options].some(o => Number(o.value) === want)) sizeSelect.insertAdjacentHTML("beforeend", `<option value="${want}">${want}</option>`);
      sizeSelect.value = String(want);
    }
  }
  ["keyup", "mouseup"].forEach(name => body.addEventListener(name, () => { keepFormatRange(); showFormatState(); }));
  body.addEventListener("input", keepFormatRange);
  if (faceSelect) faceSelect.addEventListener("change", () => {
    const write = caretInMessage(formatRange);
    document.execCommand("styleWithCSS", false, true);
    document.execCommand("fontName", false, faceSelect.value);
    afterFormat(write);
  });
  if (sizeSelect) sizeSelect.addEventListener("change", () => {
    const write = caretInMessage(formatRange);
    applySize(write, Number(sizeSelect.value) || DEFAULT_FONT_SIZE);
    afterFormat(write);
  });
  // More formatting (…): alignment, indents, super/subscript, clear.
  const moreBtn = form.querySelector(".format-bar [data-format-more]");
  if (moreBtn) {
    moreBtn.addEventListener("mousedown", (e) => e.preventDefault());
    moreBtn.onclick = () => {
      let menu = document.getElementById("format-more-menu");
      if (menu) { menu.remove(); return; }
      menu = document.createElement("div");
      menu.id = "format-more-menu";
      menu.className = "send-options-menu format-more-menu";
      menu.setAttribute("role", "menu");
      // The size buttons are here when the bar has no room for them.
      const step = form.querySelector(".format-bar .size-step");
      const sizes = step && !step.offsetParent ? `<button type="button" role="menuitem" data-more-cmd="grow"><span></span>Larger text</button><button type="button" role="menuitem" data-more-cmd="shrink"><span></span>Smaller text</button><div class="menu-rule"></div>` : "";
      const signs = form.querySelector(".format-bar .symbol-btn");
      const symbol = signs && !signs.offsetParent ? `<div class="menu-rule"></div><button type="button" role="menuitem" data-more-cmd="symbol"><span></span>Symbol…</button><button type="button" role="menuitem" data-more-cmd="parts"><span></span>Quick Parts…</button>` : "";
      menu.innerHTML = sizes + MORE_FORMATS.map(([cmd, label], i) => (i === 3 || i === 5 || i === 7 ? `<div class="menu-rule"></div>` : "") + `<button type="button" role="menuitem" data-more-cmd="${cmd}"><span></span>${label}</button>`).join("") + symbol;
      document.body.appendChild(menu);
      const at = moreBtn.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(at.left, innerWidth - menu.offsetWidth - 8)) + "px";
      menu.style.top = (at.bottom + 4) + "px";
      const close = () => { menu.remove(); document.removeEventListener("mousedown", outside, true); };
      function outside(ev) { if (!menu.contains(ev.target) && !moreBtn.contains(ev.target)) close(); }
      document.addEventListener("mousedown", outside, true);
      menu.addEventListener("mousedown", (e) => e.preventDefault());
      menu.addEventListener("click", (ev) => {
        const item = ev.target.closest("[data-more-cmd]");
        if (!item) return;
        close();
        runFormat(item.dataset.moreCmd);
      });
    };
  }
  // Format text shows or hides an inline reply's bar, and is remembered.
  const formatToggleBtn = form.querySelector("#format-toggle");
  if (formatToggleBtn) {
    formatToggleBtn.addEventListener("mousedown", (e) => e.preventDefault());
    formatToggleBtn.onclick = () => {
      const bar = form.querySelector(".format-bar");
      if (!bar) return;
      bar.hidden = !bar.hidden;
      formatToggleBtn.setAttribute("aria-pressed", String(!bar.hidden));
      try { localStorage.setItem("mailroom-format-bar", bar.hidden ? "0" : "1"); } catch (e) {}
    };
  }
  function payload() {
    const meeting = readInvite(form);
    if (ctx.draft) ctx.draft.meeting = meeting;
    return {
      from: chosenFrom(),
      to: parseAddresses(toInput.value).join("; "),
      cc: parseAddresses(form.querySelector("#compose-cc").value).join("; "),
      bcc: parseAddresses(form.querySelector("#compose-bcc").value).join("; "),
      attachments: [...form.querySelectorAll("#compose-files [data-name]")].map(el => el.dataset.name),
      subject: subjectInput.value,
      bodyHtml: sentBody(form),
      draftHtml: (form.querySelector(".body-write") || body).innerHTML,
      meeting,
      draftId: ctx.draft && ctx.draft.draftId,
      replyTo: form.dataset.kind === "reply" ? (form.dataset.msg || "") : "",
      replyMode: composeMode(form, ctx),
      sendAt: form.dataset.sendAt || "",
      importance: form.dataset.importance || "",
      readReceipt: form.dataset.receipt === "1",
      followUp: Number(form.dataset.followUp) || 0,
      serverDraftId: (ctx.draft && ctx.draft.serverDraftId) || "",
      files: stagedFilesFor(form, ctx.draft ? ctx.draft.staged : form._staged)
    };
  }
  const discardNow = async () => {
    if (ctx.mode === "pop") {
      const draftId = ctx.draft && ctx.draft.draftId;
      if (!(await writeMailEvent({ type: "discard", draftId }))) return;
      if (ctx.draft) {
        clearTimeout(ctx.draft._saveTimer);
        ctx.draft._closed = true;
        ctx.draft._sentWith = "";
      }
      discardServerDraft(ctx.draft);
      await storeTake("reply");
      closeComposeWindow();
      return;
    }
    if (ctx.draft) {
      clearTimeout(ctx.draft._saveTimer);
      ctx.draft._closed = true;
      ctx.draft._sentWith = "";
    }
    discardServerDraft(ctx.draft);
    if (ctx.mode === "pane") {
      paneCompose = null;
      render();
      return;
    }
    if (ctx.mode === "inline") {
      discardInlineReply();
      return;
    }
    closePop();
  };
  form.querySelector("#cancel").onclick = () => confirmDiscard(discardNow);
  bindDraftAutosave(ctx, form, payload);
  // Closing the compose window asks, as classic Outlook does, unless nothing
  // changed in it (2026-12-15: closing always kept a draft).
  if (ctx.mode === "pop") {
    const revAtOpen = (ctx.draft && ctx.draft._rev) || 0;
    const filesAtOpen = payload().attachments.join("\n");
    window.askCloseCompose = () => {
      if (window.__composeClosing) return;
      const changed = !!ctx.draft && (((ctx.draft._rev || 0) !== revAtOpen) || payload().attachments.join("\n") !== filesAtOpen);
      if (!changed) { closeComposeWindow(); return; }
      confirmCloseCompose({
        save: () => { Promise.resolve(flushOpenDrafts()).finally(() => closeComposeWindow()); },
        discard: discardNow
      });
    };
  }
  const popOut = form.querySelector("#pop-out");
  if (popOut) popOut.onclick = () => { popOutCompose(form, ctx); };
  // Message options: importance and a read receipt.
  const optionsBtn = form.querySelector("#send-options");
  if (ctx.draft && ctx.draft.importance) form.dataset.importance = ctx.draft.importance;
  if (ctx.draft && ctx.draft.readReceipt) form.dataset.receipt = "1";
  if (ctx.draft && ctx.draft.followUp > Date.now()) form.dataset.followUp = String(ctx.draft.followUp);
  const paintOptions = () => {
    if (!optionsBtn) return;
    const level = form.dataset.importance || "";
    optionsBtn.dataset.importance = level;
    const followUp = Number(form.dataset.followUp) || 0;
    optionsBtn.classList.toggle("on", !!level || form.dataset.receipt === "1" || !!followUp);
    const bits = [level === "high" ? "High importance" : level === "low" ? "Low importance" : "", form.dataset.receipt === "1" ? "Read receipt" : "", followUp ? "Follow up " + followUpWhen(followUp) : ""].filter(Boolean);
    optionsBtn.title = bits.length ? "Message options: " + bits.join(", ") : "Message options";
    let tag = form.querySelector(".importance-tag");
    if (!tag) {
      tag = document.createElement("span");
      tag.className = "importance-tag";
      const subject = form.querySelector("#compose-subject");
      if (subject) subject.insertAdjacentElement("afterend", tag);
    }
    tag.hidden = !bits.length;
    tag.textContent = bits.join(" · ");
    if (ctx.draft) { ctx.draft.importance = level; ctx.draft.readReceipt = form.dataset.receipt === "1"; ctx.draft.followUp = followUp; }
  };
  paintOptions();
  if (optionsBtn) {
    const menu = document.createElement("div");
    menu.className = "send-options-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    optionsBtn.insertAdjacentElement("afterend", menu);
    const paintMenu = () => {
      const level = form.dataset.importance || "";
      menu.innerHTML = `<button type="button" role="menuitemcheckbox" data-opt="high" aria-checked="${level === "high"}"><span class="imp-high" aria-hidden="true">!</span>High importance</button><button type="button" role="menuitemcheckbox" data-opt="low" aria-checked="${level === "low"}"><span class="imp-low" aria-hidden="true">↓</span>Low importance</button><button type="button" role="menuitemcheckbox" data-opt="receipt" aria-checked="${form.dataset.receipt === "1"}"><span aria-hidden="true">✓</span>Request a read receipt</button><button type="button" role="menuitemcheckbox" data-opt="followup" aria-checked="${!!Number(form.dataset.followUp)}"><span aria-hidden="true">⏰</span>Remind me if no reply…</button>`;
    };
    const closeMenu = () => { menu.hidden = true; document.removeEventListener("mousedown", outside, true); };
    function outside(ev) { if (!menu.contains(ev.target) && ev.target !== optionsBtn && !optionsBtn.contains(ev.target)) closeMenu(); }
    optionsBtn.onclick = () => {
      if (!menu.hidden) return closeMenu();
      paintMenu();
      menu.hidden = false;
      const at = optionsBtn.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(at.left, innerWidth - menu.offsetWidth - 8)) + "px";
      menu.style.top = (at.bottom + 4) + "px";
      document.addEventListener("mousedown", outside, true);
    };
    menu.addEventListener("click", async (ev) => {
      const btn = ev.target.closest("[data-opt]");
      if (!btn) return;
      const opt = btn.dataset.opt;
      if (opt === "followup") {
        if (Number(form.dataset.followUp)) delete form.dataset.followUp;
        else {
          closeMenu();
          const when = await pickTime("Remind me if no reply", "If nobody you sent this to has answered by then, Mailroom reminds you. It checks while it is open.", followUpPresets(), "Remind me");
          if (!when) return;
          form.dataset.followUp = String(when.getTime());
        }
      } else if (opt === "receipt") {
        if (form.dataset.receipt === "1") delete form.dataset.receipt; else form.dataset.receipt = "1";
      } else if (form.dataset.importance === opt) delete form.dataset.importance;
      else form.dataset.importance = opt;
      paintOptions();
      paintMenu();
      body.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  // Templates: insert one at the caret, or save this message as one.
  const templatesBtn = form.querySelector("#compose-templates");
  if (templatesBtn) {
    const tmenu = document.createElement("div");
    tmenu.className = "send-options-menu templates-menu";
    tmenu.setAttribute("role", "menu");
    tmenu.hidden = true;
    templatesBtn.insertAdjacentElement("afterend", tmenu);
    let savedRange = null;
    const keep = () => {
      const sel = window.getSelection();
      const write = body.querySelector(".body-write") || body;
      if (sel && sel.rangeCount && write.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
    };
    ["keyup", "mouseup", "input"].forEach(n => body.addEventListener(n, keep));
    const closeT = () => { tmenu.hidden = true; document.removeEventListener("mousedown", outsideT, true); };
    function outsideT(ev) { if (!tmenu.contains(ev.target) && !templatesBtn.contains(ev.target)) closeT(); }
    templatesBtn.onclick = () => {
      if (!tmenu.hidden) return closeT();
      keep();
      const list = loadTemplates();
      tmenu.innerHTML = (list.length ? list.map(t => `<button type="button" role="menuitem" data-use-template="${esc(t.id)}"><span></span>${esc(t.name)}</button>`).join("") : `<p class="menu-note">No templates yet.</p>`)
        + `<div class="menu-rule"></div><button type="button" role="menuitem" data-template-save><span></span>Save this message as a template</button><button type="button" role="menuitem" data-template-manage><span></span>Manage templates</button>`;
      tmenu.hidden = false;
      const at = templatesBtn.getBoundingClientRect();
      tmenu.style.left = Math.max(8, Math.min(at.left, innerWidth - tmenu.offsetWidth - 8)) + "px";
      tmenu.style.top = (at.bottom + 4) + "px";
      document.addEventListener("mousedown", outsideT, true);
    };
    tmenu.addEventListener("mousedown", (ev) => ev.preventDefault());
    tmenu.addEventListener("click", (ev) => {
      const use = ev.target.closest("[data-use-template]");
      if (use) {
        const t = loadTemplates().find(x => x.id === use.dataset.useTemplate);
        closeT();
        if (!t) return;
        const write = body.querySelector(".body-write") || body;
        let range = savedRange && write.contains(savedRange.startContainer) ? savedRange : null;
        if (!range) {
          range = document.createRange();
          const first = write.firstElementChild;
          // An empty message: replace the blank first line.
          if (first && !write.textContent.trim() && !write.querySelector("img")) range.selectNodeContents(write);
          else { range.selectNodeContents(write); range.collapse(false); }
        }
        const holder = document.createElement("template");
        holder.innerHTML = htmlFor(t.html);
        range.deleteContents();
        range.insertNode(holder.content);
        const subject = form.querySelector("#compose-subject");
        if (subject && !subject.value.trim() && t.subject) subject.value = t.subject;
        body.dispatchEvent(new Event("input", { bubbles: true }));
        toast("Inserted — " + t.name, { error: false });
        return;
      }
      if (ev.target.closest("[data-template-save]")) {
        closeT();
        const write = body.querySelector(".body-write") || body;
        if (!plainFromHtml(write.innerHTML).trim()) return toast("Write the message first, then save it as a template.", { error: false });
        const name = window.prompt("Name this template", (form.querySelector("#compose-subject") || {}).value || "");
        if (!name || !name.trim()) return;
        if (upsertTemplate({ name, subject: (form.querySelector("#compose-subject") || {}).value || "", html: write.innerHTML })) toast("Saved as a template — " + name.trim(), { error: false });
        return;
      }
      if (ev.target.closest("[data-template-manage]")) {
        closeT();
        settingsPage = "templates";
        editingTemplate = null;
        if (popCompose) { toast("Templates are in Settings in the main window.", { error: false }); return; }
        setView("settings");
      }
    });
  }
  // Signature: put one back after deleting it by mistake, pick another of
  // this account's, or take it out.
  const signatureBtn = form.querySelector("#compose-signature");
  if (signatureBtn) {
    const smenu = document.createElement("div");
    smenu.className = "send-options-menu signature-menu";
    smenu.setAttribute("role", "menu");
    smenu.hidden = true;
    signatureBtn.insertAdjacentElement("afterend", smenu);
    const closeS = () => { smenu.hidden = true; document.removeEventListener("mousedown", outsideS, true); };
    function outsideS(ev) { if (!smenu.contains(ev.target) && !signatureBtn.contains(ev.target)) closeS(); }
    const accountSignatures = () => {
      const fromPick = form.querySelector("#compose-from");
      const id = fromPick ? fromAccountId(fromPick.value) : "";
      return signatures.filter(item => item.account === id && String(item.body || "").trim());
    };
    signatureBtn.onclick = () => {
      if (!smenu.hidden) return closeS();
      const list = accountSignatures();
      const current = body.querySelector("[data-sig]");
      smenu.innerHTML = (list.length
        ? list.map(item => `<button type="button" role="menuitemcheckbox" data-use-signature="${esc(item.id)}" aria-checked="${!!(current && current.dataset.sigId === item.id)}"><span aria-hidden="true">✓</span>${esc(item.name || "Signature")}</button>`).join("")
        : `<p class="menu-note">This account has no signature.</p>`)
        + (current ? `<div class="menu-rule"></div><button type="button" role="menuitem" data-signature-remove><span></span>Remove signature</button>` : "")
        + `<div class="menu-rule"></div><button type="button" role="menuitem" data-signature-manage><span></span>Manage signatures</button>`;
      smenu.hidden = false;
      const at = signatureBtn.getBoundingClientRect();
      smenu.style.left = Math.max(8, Math.min(at.left, innerWidth - smenu.offsetWidth - 8)) + "px";
      smenu.style.top = (at.bottom + 4) + "px";
      document.addEventListener("mousedown", outsideS, true);
    };
    smenu.addEventListener("mousedown", (ev) => ev.preventDefault());
    smenu.addEventListener("click", (ev) => {
      const use = ev.target.closest("[data-use-signature]");
      if (use) {
        const item = accountSignatures().find(x => x.id === use.dataset.useSignature);
        closeS();
        if (!item) return;
        ensureWriteArea(body);
        putComposeSignature(body, signatureSource(item.body)).dataset.sigId = item.id;
        body.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      if (ev.target.closest("[data-signature-remove]")) {
        closeS();
        const sig = body.querySelector("[data-sig]");
        if (sig) sig.remove();
        body.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      if (ev.target.closest("[data-signature-manage]")) {
        closeS();
        settingsPage = "signatures";
        if (popCompose) { toast("Signatures are in Settings in the main window.", { error: false }); return; }
        setView("settings");
      }
    });
  }
  const laterBtn = form.querySelector("#send-later");
  if (laterBtn) laterBtn.onclick = async () => {
    const problem = recipientProblem(form);
    if (problem) { problem.field.setAttribute("aria-invalid", "true"); problem.field.focus(); return toast(problem.text, { error: false }); }
    // Gmail has no scheduled send, so Mailroom holds the message itself (#69).
    const gmail = isGoogleAccount(fromAccountId(formFromValue(form)));
    const note = gmail
      ? "Gmail can't hold a message, so Mailroom keeps it in Outbox and sends it then. Mailroom has to be open at that time; if it isn't, the message goes when Mailroom next opens."
      : "The message waits on Microsoft's server, so Mailroom does not need to be open. Until then it is in Outbox, where you can cancel it.";
    const when = await pickTime("Send later", note, sendLaterPresets(), "Schedule");
    if (!when) return;
    form.dataset.sendAt = utcStamp(when);
    form.requestSubmit();
    delete form.dataset.sendAt;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.querySelector("#compose-files [data-staging]")) {
      toast("Wait a moment. A file is still being attached.", { error: false });
      return;
    }
    // Send later sets this just for the submit; keep it across the check.
    const sendAtChosen = form.dataset.sendAt || "";
    const problem = recipientProblem(form);
    if (problem) {
      problem.field.setAttribute("aria-invalid", "true");
      const box = problem.field.closest(".field, label");
      if (box && box.hidden) box.hidden = false;
      problem.field.focus();
      toast(problem.text, { error: false });
      return;
    }
    if (form.dataset.checking) return;
    form.dataset.checking = "1";
    let go = true;
    try {
      go = await spellingAllowsSend(form, fromSelect.value);
      // A draft save on its way could land between the send's own save
      // and the send, and send older text. Wait, but not forever (#284).
      const sendBtn = form.querySelector('button[type="submit"]');
      const sendLabel = sendBtn ? sendBtn.textContent : "Send";
      if (go && sendBtn) sendBtn.textContent = "Sending…";
      const deadline = Date.now() + draftSendWaitMs;
      while (go && ctx.draft && ctx.draft._saving && Date.now() < deadline) await new Promise(r => setTimeout(r, 100));
      // Never send with the preview where the quoted letter should be.
      if (go && !(await quoteReady(form))) {
        go = false;
        toast("Not sent. The message you are answering could not be loaded, and it would have gone with only its first line quoted. Check the connection, then send again.", { error: true });
      }
      if (!go && sendBtn) sendBtn.textContent = sendLabel;
    } finally { delete form.dataset.checking; }
    if (!go) {
      const write = form.querySelector(".body-write") || form.querySelector("#compose-body");
      if (write) write.focus();
      return;
    }
    if (sendAtChosen) form.dataset.sendAt = sendAtChosen;
    if (ctx.draft) clearTimeout(ctx.draft._saveTimer);
    const fields = payload();
    delete form.dataset.sendAt;
    const closeDraft = () => {
      if (!ctx.draft) return;
      ctx.draft._closed = true;
      ctx.draft._sentWith = fields.serverDraftId || "";
    };
    if (ctx.mode === "pop") {
      if (!(await writeMailEvent({ type: "queued", delay: sendDelay, ...fields }))) return;
      closeDraft();
      await storeTake("reply");
      closeComposeWindow();
      return;
    }
    const message = queueOutgoing(fields, sendDelay);
    if (!message) return;
    closeDraft();
    if (ctx.mode === "inline") replyDraft = null;
    else if (ctx.mode === "pane") paneCompose = null;
    else closePop();
    if (message.pendingSend && !fields.sendAt) toastPending(message);
    else if (!fields.sendAt) toast(fields.meeting ? "Invite sent · " + fields.meeting.title : "Sent from " + (accounts[fromAccountId(fields.from)] || {}).name, { error: false });
    setView("mail");
  };
}

function openCompose(msg) {
  if (msg && msg.id) {
    startReply(msg);
    return;
  }
  const preferred = activeDefaultEmail();
  const fromId = (msg && accountInProfile(msg.account)) ? msg.account : composeAccountId(preferred && preferred.accountId);
  // A mailto: link arrives as fields: to, cc, bcc, subject and bodyHtml.
  const fields = (msg && msg.fields) || {};
  paneCompose = {
    to: fields.to || ((msg && msg.email) ? msg.email : ""),
    from: fromId,
    cc: fields.cc || "",
    bcc: fields.bcc || "",
    attachments: [],
    subject: fields.subject || "",
    bodyHtml: fields.bodyHtml || "<p><br></p>"
  };
  document.body.dataset.open = "1";
  // Words typed so far live in the form, not in the draft, so a second New
  // mail has the same stamp as the first paint. The reading pane would skip
  // the redraw and leave the form that was just removed.
  const openForm = reading.querySelector("form.pane-compose");
  if (openForm) openForm.remove();
  reading.dataset.paint = "";
  if (view !== "mail") setView("mail");
  else renderReading();
  const to = document.getElementById("compose-to");
  if (to && !to.value) to.focus();
  else {
    const subject = document.getElementById("compose-subject");
    if (subject) subject.focus();
  }
}

async function openPopCompose() {
  const kind = params.get("compose") === "reply" ? "reply" : "new";
  const msgId = params.get("msg") || "";
  const saved = await storeRead("compose").then(text => { try { return JSON.parse(text || "null"); } catch (e) { return null; } });
  const legacy = await storeRead("reply").then(text => { try { return JSON.parse(text || "null"); } catch (e) { return null; } });
  let draft = null;
  if (saved && saved.kind === kind && (!msgId || !saved.msgId || saved.msgId === msgId)) draft = saved;
  else if (kind === "reply" && legacy && (!msgId || legacy.msgId === msgId)) draft = Object.assign({ kind: "reply" }, legacy);
  if (saved && (!msgId || saved.msgId === msgId)) adoptPopOriginals(saved.originals);
  if (!draft && kind === "reply") {
    const msg = messageById(msgId);
    if (!msg) {
      popRoot.innerHTML = `<div class="pop-compose"><p>That message is not in this mock.</p></div>`;
      return;
    }
    draft = {
      kind: "reply",
      msgId: msg.id,
      to: msg.email,
      from: msg.account,
      subject: "Re: " + cleanSubject(msg.subject),
      bodyHtml: "<p><br></p>"
    };
  }
  if (!draft) {
    const preferred = activeDefaultEmail();
    draft = {
      kind: "new",
      from: composeAccountId(preferred && preferred.accountId),
      to: "",
      subject: "",
      bodyHtml: "<p><br></p>"
    };
  }
  popRoot.innerHTML = `<div class="pop-compose">${composeMarkup({
    mode: "pop",
    title: kind === "reply" ? "Reply" : "New message",
    msgId: draft.msgId || msgId,
    fromId: composeFromKey(draft.from),
    to: draft.to,
    cc: draft.cc,
    bcc: draft.bcc,
    attachments: draft.attachments,
    subject: draft.subject,
    bodyHtml: draft.bodyHtml,
    meeting: draft.meeting,
    kind,
    openHistory: true
  })}</div>`;
  bindCompose(popRoot, { mode: "pop", kind, draft });
  const toField = document.getElementById("compose-to");
  if (toField && !toField.value.trim()) toField.focus();
  else {
    const write = document.querySelector("#compose-body .body-write") || document.getElementById("compose-body");
    if (write) write.focus();
  }
}

async function refreshOpenComposeFrom() {
  if (!popCompose || !Object.keys(accounts).length) return;
  const select = document.getElementById("compose-from");
  if (!select) return;
  const saved = await storeRead("compose").then(text => { try { return JSON.parse(text || "null"); } catch (e) { return null; } });
  const wanted = composeFromKey(saved && saved.from);
  select.innerHTML = fromOptions(wanted);
  if (!wanted) return;
  select.value = wanted;
  select.dispatchEvent(new Event("change"));
}

function confirmDiscard(done) {
  if (document.getElementById("discard-confirm")) return;
  const layer = document.createElement("div");
  layer.id = "discard-confirm";
  layer.innerHTML = `
    <div class="backdrop dim" data-discard-dismiss></div>
    <form class="dialog" role="dialog" aria-modal="true" aria-label="Discard message">
      <h2>Discard this message?</h2>
      <p class="dialog-note">This draft will be discarded.</p>
      <div class="dialog-actions">
        <button class="ghost" type="button" data-discard-dismiss>Cancel</button>
        <button class="primary danger" type="submit">Discard</button>
      </div>
    </form>`;
  document.body.appendChild(layer);
  let release = () => {};
  const close = () => {
    release();
    layer.remove();
  };
  release = holdFocus(layer.querySelector(".dialog"), {
    onEscape: close,
    first: layer.querySelector(".dialog [data-discard-dismiss]")
  });
  layer.querySelectorAll("[data-discard-dismiss]").forEach(el => {
    el.addEventListener("click", (ev) => {
      ev.preventDefault();
      close();
    });
  });
  layer.querySelector("form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    close();
    done();
  });
}

function confirmCloseCompose({ save, discard }) {
  if (document.getElementById("close-confirm")) return;
  const layer = document.createElement("div");
  layer.id = "close-confirm";
  layer.innerHTML = `
    <div class="backdrop dim" data-close-cancel></div>
    <form class="dialog" role="dialog" aria-modal="true" aria-label="Save draft">
      <h2>Save this draft?</h2>
      <p class="dialog-note">Save keeps it in Drafts. Discard deletes it.</p>
      <div class="dialog-actions">
        <button class="ghost" type="button" data-close-cancel>Cancel</button>
        <button class="ghost danger" type="button" data-close-discard>Discard</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  document.body.appendChild(layer);
  let release = () => {};
  const close = () => {
    release();
    layer.remove();
  };
  release = holdFocus(layer.querySelector(".dialog"), {
    onEscape: close,
    first: layer.querySelector("[data-close-cancel]")
  });
  layer.querySelectorAll("[data-close-cancel]").forEach(el => el.addEventListener("click", (ev) => { ev.preventDefault(); close(); }));
  layer.querySelector("[data-close-discard]").addEventListener("click", (ev) => { ev.preventDefault(); close(); discard(); });
  layer.querySelector("form").addEventListener("submit", (ev) => { ev.preventDefault(); close(); save(); });
}
