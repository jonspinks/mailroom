// The AI assistant: the Ask bar over the mail, Help me write beside a
// draft (in the pane or its own window), and the assistants' settings,
// moved from app.js (#212). It loads before app.js, which still opens the
// assistant's window and hands it the draft from compose.

// grokShut and claudeShut: why the keyring would not say whether a key is
// saved (locked, or not answering). Empty when it answered.
let aiKeys = { grok: false, claude: false, grokAdded: "", claudeAdded: "", grokShut: "", claudeShut: "" };

function applyAiStatus(status) {
  if (!status) return;
  const had = aiConfigured();
  aiKeys = {
    grok: !!status.grok,
    claude: !!status.claude,
    grokAdded: status.grok && status.grokAdded ? String(status.grokAdded) : "",
    claudeAdded: status.claude && status.claudeAdded ? String(status.claudeAdded) : "",
    grokShut: !status.grok && status.grokShut ? String(status.grokShut) : "",
    claudeShut: !status.claude && status.claudeShut ? String(status.claudeShut) : ""
  };
  // With only one assistant set up, that is the one to use.
  if (!aiKeys[aiProvider] && aiKeys[aiProvider === "claude" ? "grok" : "claude"]) aiProvider = aiProvider === "claude" ? "grok" : "claude";
  paintAssistantButtons();
  // Translate is on the message's toolbar only with a key.
  if (had !== aiConfigured() && view === "mail" && !assistWindow && currentConversation()) renderReading();
}

// The assistant's buttons — the main window's top bar, the compose
// formatting bar and the short reply's bar — show once a key is saved.
function aiConfigured() {
  return inDesktop() && !!(aiKeys.grok || aiKeys.claude);
}

function assistantButtonHtml(extraClass) {
  return `<button class="assistant-btn${extraClass ? " " + extraClass : ""}" type="button" id="help-write" data-assistant-btn${aiConfigured() ? "" : " hidden"} tabindex="-1" title="Help me write" aria-expanded="${document.body.dataset.assist === "open" ? "true" : "false"}" aria-label="Help me write with ${assistantName(aiProvider)}">${assistantLogo(aiProvider)}</button>`;
}

function paintAssistantButtons() {
  const on = aiConfigured();
  document.querySelectorAll("[data-assistant-btn]").forEach(btn => {
    btn.hidden = !on;
    btn.setAttribute("aria-label", "Help me write with " + assistantName(aiProvider));
    btn.title = "Help me write with " + assistantName(aiProvider);
    btn.innerHTML = assistantLogo(aiProvider);
  });
}

function assistantAddedText(iso) {
  const date = new Date(iso || "");
  if (!iso || Number.isNaN(date.getTime())) return "";
  const hm = String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
  return "Added " + date.getDate() + " " + monthNames[date.getMonth()] + " " + date.getFullYear() + " at " + hm;
}

function assistantSavedCopy(provider) {
  const iso = provider === "claude" ? aiKeys.claudeAdded : aiKeys.grokAdded;
  return assistantAddedText(iso) || "Saved on this computer.";
}

// Under a field with no key showing: "Not saved." only when the keyring
// said so. A keyring that is locked or not answering may hold one.
function assistantMissingCopy(provider) {
  return (provider === "claude" ? aiKeys.claudeShut : aiKeys.grokShut) || "Not saved.";
}
let aiProvider = "grok";
let askAnswer = "";
// Ask across mail (2026-10-23): the question, kept apart from the search
// words, and what the ask is doing while it gathers.
let askQuestion = "";
let askStatus = "";
const ASK_LIMIT = 100;
let askBusy = false;
let askSerial = 0;
let askedQuery = "";
let assistTurns = [];
let assistBusy = false;
let assistSerial = 0;
let assistLive = "";

function loadAiProvider() {
  try {
    const saved = localStorage.getItem("mailroom-ai-provider");
    if (saved === "claude" || saved === "grok") aiProvider = saved;
  } catch (e) {}
}
loadAiProvider();

function rememberAiProvider(provider) {
  if (provider !== "grok" && provider !== "claude") return;
  aiProvider = provider;
  try { localStorage.setItem("mailroom-ai-provider", provider); } catch (e) {}
  // Every button and the panel's title show the one now chosen.
  paintAssistantButtons();
  const title = document.getElementById("assist-title");
  if (title && document.body.dataset.assist === "open") title.innerHTML = assistantLogo(aiProvider) + "<span>" + esc(assistantName(aiProvider)) + "</span>";
}

function assistantName(provider) {
  return provider === "claude" ? "Claude" : "Grok";
}

function grokLogo(size) {
  const n = size || 16;
  return `<svg width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815"/></svg>`;
}

function claudeLogo(size) {
  const n = size || 16;
  return `<svg width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true"><path fill="#D97757" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>`;
}

function assistantLogo(provider, size) {
  return provider === "claude" ? claudeLogo(size) : grokLogo(size);
}

function plainMail(m, max) {
  const raw = String(m.body || "").trim();
  const html = raw && !raw.includes("<") ? "" : String(m.bodyHtml || m.body || "");
  const text = html
    ? html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim()
    : raw;
  return (text || String(m.preview || "").trim()).slice(0, max || 1500);
}

function mailExcerpt(m) {
  return {
    from: m.from || "",
    email: m.email || "",
    date: [m.date, m.time].filter(Boolean).join(" "),
    subject: m.subject || "",
    body: plainMail(m)
  };
}

function plainToParagraphs(text) {
  const parts = String(text || "").trim().split(/\n{2,}/).filter(part => part.trim());
  if (!parts.length) return "<p><br></p>";
  return parts.map(part => "<p>" + esc(part).replace(/\n/g, "<br>") + "</p>").join("");
}

function askSources() {
  const matched = filtered().filter(m => !m.draft && !m.pendingSend);
  const pool = matched.length ? matched : messages.filter(m => inSearchScope(m) && !m.draft && !m.pendingSend);
  return pool.slice().sort((a, b) => (b.seq || 0) - (a.seq || 0)).slice(0, 20);
}

function askCardHtml() {
  if (!askAnswer) return "";
  return `<div class="ask-card" id="ask-card"><div class="ask-card-bar"><span>Answer</span><button type="button" class="linkish" id="ask-copy-md">Copy</button><button type="button" class="linkish" id="ask-dismiss">Close</button></div><div class="ask-copy">${markdownShown(askAnswer)}</div></div>`;
}

function bindAskCard() {
  const btn = document.getElementById("ask-dismiss");
  if (btn) btn.onclick = () => { askAnswer = ""; render(); };
  const copy = document.getElementById("ask-copy-md");
  if (copy) copy.onclick = () => copyMarkdownText(askAnswer);
}

function syncAskQuery() {
  const next = query.trim();
  if (next === askedQuery) return;
  askedQuery = next;
  askSerial += 1;
  askBusy = false;
  askAnswer = "";
}

function askBarHtml() {
  if (!query.trim()) return "";
  const wide = deeperTargets().length > 0;
  const note = askBusy ? (askStatus || "Asking…")
    : wide ? "Ask about everything that matches in every folder, on Microsoft's server too, with the text of PDF attachments."
    : "Ask about the mail already on this computer.";
  const pick = provider => aiKeys[provider] || !(aiKeys.grok || aiKeys.claude);
  const options = ["claude", "grok"].filter(pick).map(p => `<option value="${p}"${aiProvider === p ? " selected" : ""}>${assistantName(p)}</option>`).join("");
  return `<div class="deeper ask-bar" id="ask-bar"><p id="ask-note">${esc(note)}</p><div class="ask-row"><input id="ask-question" type="text" autocomplete="off" placeholder="Your question — e.g. How much did I spend in total?" value="${esc(askQuestion)}"${askBusy ? " disabled" : ""} aria-label="Question about these results"><select id="ask-provider" aria-label="Assistant"${askBusy ? " disabled" : ""}>${options}</select><button type="button" id="ask-mail">${askBusy ? "Stop" : "Ask"}</button></div></div>`;
}

function paintAsk() {
  const old = document.getElementById("ask-bar");
  if (old) old.remove();
  const html = askBarHtml();
  if (!html) return;
  const anchor = document.getElementById("search-deeper-bar") || document.getElementById("search-summary");
  if (anchor) anchor.insertAdjacentHTML("afterend", html);
  const select = document.getElementById("ask-provider");
  if (select) select.onchange = () => rememberAiProvider(select.value);
  const btn = document.getElementById("ask-mail");
  if (btn) btn.onclick = () => { if (askBusy) stopAsk(); else askAboutMail(); };
  const field = document.getElementById("ask-question");
  if (field) {
    field.oninput = () => { askQuestion = field.value; };
    field.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); askAboutMail(); } };
  }
}

function setAskStatus(text) {
  askStatus = text;
  const note = document.getElementById("ask-note");
  if (note) note.textContent = text;
}

// Everything that matches the search, from Microsoft's search (bodies
// included, every folder in scope, older mail too), newest first, up to the
// limit; then matches on this computer the server didn't return. With the
// count of what was left out.
async function gatherAskMail(serial) {
  const seen = new Set();
  const found = [];
  let more = false;
  const q = serverSearchQuery();
  // Every folder of the accounts in scope: "all my mail with them" means
  // Inbox, Archive and the rest, whichever folder is open.
  const seenAccounts = new Set();
  const everywhere = deeperTargets().filter(t => !seenAccounts.has(t.id) && seenAccounts.add(t.id)).map(t => ({ ...t, folderId: "" }));
  for (const target of everywhere) {
    let next = "";
    do {
      const page = await tauriInvoke("search_mail", {
        email: target.email, query: q, folderId: target.folderId, folder_id: target.folderId,
        from: searchFrom, to: searchTo, files: searchFiles, nextLink: next, next_link: next
      });
      if (serial !== askSerial) return null;
      ((page && page.messages) || []).forEach(item => {
        if (!item || !item.id || seen.has(item.id)) return;
        seen.add(item.id);
        found.push({ account: target.id, email: target.email, item });
      });
      next = String((page && (page.nextLink || page.next_link)) || "");
      setAskStatus("Searching… " + found.length + " found");
      if (found.length >= ASK_LIMIT && next) more = true;
    } while (next && found.length < ASK_LIMIT * 2);
  }
  const local = filtered().filter(m => !m.draft && !m.pendingSend && !seen.has(m.id) && (m.bodyHtml || m.body));
  const rows = found.map(f => ({
    id: f.item.id, account: f.account, email: f.email, hasFiles: !!f.item.hasAttachments,
    seq: Date.parse(f.item.received) || 0,
    note: { from: f.item.fromName || "", email: f.item.fromEmail || "", date: String(f.item.received || "").slice(0, 10), subject: f.item.subject || "", body: plainMail({ body: "", bodyHtml: f.item.bodyHtml || "", preview: f.item.preview || "" }, 60000) }
  })).concat(local.map(m => ({
    id: m.id, account: m.account, email: (accounts[m.account] || {}).email || "", hasFiles: messageHasFile(m) && serverMessage(m),
    seq: m.seq || 0,
    note: { from: m.from || "", email: m.email || "", date: [m.date, m.time].filter(Boolean).join(" "), subject: m.subject || "", body: plainMail(m, 60000) }
  })));
  rows.sort((a, b) => b.seq - a.seq);
  const kept = rows.slice(0, ASK_LIMIT);
  return { rows: kept, omitted: Math.max(0, rows.length - kept.length), more };
}

// The text of the PDFs on the gathered messages, read on this computer.
async function readAskPdfs(rows, serial) {
  const byEmail = new Map();
  rows.filter(r => r.hasFiles && r.email).forEach(r => {
    if (!byEmail.has(r.email)) byEmail.set(r.email, []);
    byEmail.get(r.email).push(r.id);
  });
  if (!byEmail.size) return { read: 0, unreadable: 0 };
  let read = 0, unreadable = 0;
  setAskStatus("Reading PDF attachments…");
  for (const [email, ids] of byEmail) {
    let texts = [];
    try { texts = await tauriInvoke("pdf_texts", { email, messageIds: ids, message_ids: ids }) || []; } catch (e) { texts = []; }
    if (serial !== askSerial) return null;
    texts.forEach(t => {
      const row = rows.find(r => r.id === (t.messageId || t.message_id));
      if (!row) return;
      if (t.unreadable) { unreadable += 1; return; }
      read += 1;
      row.note.attachments = (row.note.attachments ? row.note.attachments + "\n" : "") + "[" + (t.name || "PDF") + "]\n" + t.text;
    });
  }
  return { read, unreadable };
}

// ---- Translate a message (2.5) ----
// The open message in your language, above the original, by the assistant
// that has a key. Kept until Mailroom closes, never saved. The answer was
// shaped by whoever wrote the mail, so it is only ever shown as text.
const TRANSLATE_KEY = "mailroom-translate-to";
const TRANSLATE_LANGUAGES = ["ar", "zh-Hans", "zh-Hant", "cs", "da", "nl", "en", "fi", "fr", "de", "el", "he", "hi", "hu", "id", "it", "ja", "ko", "no", "pl", "pt", "ro", "ru", "es", "sv", "th", "tr", "uk", "vi"];
const translations = new Map();

function languageName(code) {
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || ""; } catch (e) { return ""; }
}

function translateLanguage() {
  let saved = "";
  try { saved = localStorage.getItem(TRANSLATE_KEY) || ""; } catch (e) {}
  return languageName(TRANSLATE_LANGUAGES.includes(saved) ? saved : navigator.language || "en") || "English";
}

function translateSettingHtml() {
  let saved = "";
  try { saved = localStorage.getItem(TRANSLATE_KEY) || ""; } catch (e) {}
  const system = languageName(navigator.language || "en") || "English";
  return `<label class="field">Translate into
      <select id="translate-to"><option value="">This computer's language (${esc(system)})</option>${TRANSLATE_LANGUAGES.map(code => [code, languageName(code)]).sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => `<option value="${code}"${code === saved ? " selected" : ""}>${esc(name)}</option>`).join("")}</select>
      <span class="field-hint">For Translate, under More on an open message.</span>
    </label>`;
}

function translationStamp(m) {
  const t = translations.get(m.id);
  return t ? [t.state, t.language, stampText(t.text)].join(":") : "";
}

function translationHtml(m) {
  const t = translations.get(m.id);
  if (!t) return "";
  const who = assistantName(t.provider);
  const hide = `<button type="button" class="linkish" data-translation-hide="${esc(m.id)}">${t.state === "busy" ? "Cancel" : "Hide"}</button>`;
  if (t.state === "busy") return `<section class="translation" aria-label="Translation"><p class="translation-head"><span role="status">${esc(who)} is translating this into ${esc(t.language)}…</span>${hide}</p></section>`;
  if (t.state === "failed") return `<section class="translation" aria-label="Translation"><p class="translation-head"><span class="form-error">${esc(t.text)}</span><button type="button" class="linkish" data-translate="${esc(m.id)}">Try again</button>${hide}</p></section>`;
  return `<section class="translation" aria-label="Translation">
      <p class="translation-head"><span>Translated into ${esc(t.language)} by ${esc(who)}</span>${hide}</p>
      <div class="translation-text" dir="auto">${esc(t.text)}</div>
      ${t.cut ? `<p class="translation-cut">This message is long, so only the first part was translated.</p>` : ""}
    </section>`;
}

// The words as the reading pane shows them, so nothing hidden is sent.
function translatableText(m) {
  const card = reading.querySelector(`.thread-card[data-pick="${CSS.escape(m.id)}"]`);
  const letter = card && card.querySelector(".letter");
  return String((letter && letter.innerText) || plainMail(m, 20000)).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function translateMessage(m) {
  if (!m || !aiConfigured()) return;
  const before = translations.get(m.id);
  const language = translateLanguage();
  if (before && (before.state === "busy" || (before.state === "done" && before.language === language))) return;
  const text = translatableText(m);
  if (!text) { toast("There is no text to translate.", { error: false }); return; }
  const job = { state: "busy", language, provider: aiProvider, text: "", cut: false };
  translations.set(m.id, job);
  renderReading();
  try {
    const answer = await tauriInvoke("translate_mail", { provider: job.provider, language, text });
    Object.assign(job, { state: "done", text: String(answer && answer.text || ""), cut: !!(answer && answer.cut) });
  } catch (err) {
    Object.assign(job, { state: "failed", text: String(err && (err.message || err) || "That could not be translated.") });
  }
  // Hidden while it was on its way: nothing to show.
  if (translations.get(m.id) === job && view === "mail") renderReading();
}

function bindTranslations() {
  reading.querySelectorAll("[data-translation-hide]").forEach(btn => { btn.onclick = () => { translations.delete(btn.dataset.translationHide); renderReading(); }; });
  reading.querySelectorAll("[data-translate]").forEach(btn => { btn.onclick = () => translateMessage(messageById(btn.dataset.translate)); });
}

async function refreshAiKeys() {
  if (!inDesktop()) return;
  try {
    const status = await tauriInvoke("ai_status");
    applyAiStatus(status);
  } catch (e) {}
}

function aiChannel(onText) {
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
    const give = (message) => {
      const text = message && message.text;
      if (typeof text === "string") onText(text);
    };
    if (event.index === next) {
      give(event.message);
      next += 1;
      while (Object.prototype.hasOwnProperty.call(waiting, next)) {
        give(waiting[next]);
        delete waiting[next];
        next += 1;
      }
      if (next === ended && internals.unregisterCallback) internals.unregisterCallback(id);
    } else waiting[event.index] = event.message;
  });
  return { toJSON() { return "__CHANNEL__:" + id; } };
}

// Stop the answer this button belongs to ("ask" or "assist"), not one that
// happens to be running beside it.
function cancelAi(what) {
  const call = tauriInvoke("cancel_ai", { what: what || null });
  if (call && typeof call.catch === "function") call.catch(() => {});
}

function showAskLive(text) {
  askAnswer = text;
  const copy = document.querySelector("#ask-card .ask-copy");
  if (copy) copy.innerHTML = markdownShown(text);
  else if (view === "mail") render();
}

function stopAsk() {
  if (!askBusy) return;
  askSerial += 1;
  askBusy = false;
  askStatus = "";
  cancelAi("ask");
  if (view === "mail") render();
}

async function askAboutMail() {
  if (!query.trim()) return;
  if (!inDesktop()) {
    toast("Ask works in the desktop app.", { error: false });
    return;
  }
  const provider = document.getElementById("ask-provider") ? document.getElementById("ask-provider").value : aiProvider;
  rememberAiProvider(provider);
  const serial = ++askSerial;
  askBusy = true;
  askAnswer = "";
  renderList();
  try {
    const status = await tauriInvoke("ai_status");
    if (serial !== askSerial) return;
    applyAiStatus(status);
    if (!aiKeys[provider]) {
      toast(provider === "claude" ? "Save a Claude key in Settings." : "Save a Grok key in Settings.", { error: false });
      return;
    }
    const question = (askQuestion.trim() || query.trim());
    let notes, omitted = 0, pdfs = { read: 0, unreadable: 0 };
    if (deeperTargets().length) {
      const gathered = await gatherAskMail(serial);
      if (!gathered || serial !== askSerial) return;
      if (!gathered.rows.length) {
        toast("Nothing matched that search.", { error: false });
        return;
      }
      pdfs = await readAskPdfs(gathered.rows, serial);
      if (!pdfs || serial !== askSerial) return;
      notes = gathered.rows.map(r => r.note);
      omitted = gathered.omitted;
    } else {
      const sources = askSources();
      if (!sources.length) {
        toast("There is no mail on this computer to ask about.", { error: false });
        return;
      }
      notes = sources.map(mailExcerpt);
    }
    setAskStatus("Asking " + assistantName(provider) + " about " + notes.length + (notes.length === 1 ? " message" : " messages") + "…");
    const result = await tauriInvoke("ask_mail", {
      provider,
      question,
      messages: notes,
      omitted,
      onChunk: aiChannel((text) => { if (serial === askSerial) showAskLive(text); })
    });
    if (serial !== askSerial) return;
    const text = String(result && result.text || "").trim();
    const bits = [notes.length + (notes.length === 1 ? " message" : " messages")];
    if (pdfs.read) bits.push(pdfs.read + (pdfs.read === 1 ? " PDF" : " PDFs"));
    if (pdfs.unreadable) bits.push(pdfs.unreadable + " PDF" + (pdfs.unreadable === 1 ? "" : "s") + " couldn't be read (scanned or locked)");
    if (omitted) bits.push(omitted + " older matches not read (" + ASK_LIMIT + " at most)");
    // The connection dropped part way: what arrived is shown, and said to be part.
    const part = result && result.incomplete ? "\n\nThe connection dropped before the answer finished. This is as far as it got." : "";
    askAnswer = text ? text + part + "\n\nFrom " + bits.join(" · ") + "." : "";
    if (!askAnswer) toast("No answer came back.", { error: true });
  } catch (err) {
    if (serial !== askSerial) return;
    toast(String(err && (err.message || err) || "Ask did not finish."), { error: true });
  } finally {
    if (serial === askSerial) {
      askBusy = false;
      askStatus = "";
      if (view === "mail") render();
    }
  }
}

function assistOwner() {
  if (assistWindow) return params.get("owner") === "compose" ? "compose" : "main";
  return document.body.dataset.compose === "pop" ? "compose" : "main";
}

function assistPopped() {
  return !!storedItem("mailroom-assist-pop");
}

function loadAssistTurns() {
  assistTurns = [];
  try {
    const saved = JSON.parse(localStorage.getItem("mailroom-assist") || "");
    if (!saved || !Array.isArray(saved.turns)) return;
    assistTurns = saved.turns.filter(turn => turn && (turn.role === "user" || turn.role === "assistant") && String(turn.text || "").trim()).slice(-24).map(turn => ({
      role: turn.role,
      text: String(turn.text),
      failed: !!turn.failed
    }));
  } catch (e) {}
}

function saveAssistTurns() {
  try { localStorage.setItem("mailroom-assist", JSON.stringify({ turns: assistTurns.slice(-24) })); } catch (e) {}
}

function readFormContext(form) {
  const body = form.querySelector("#compose-body");
  let draft = "";
  if (body) {
    ensureWriteArea(body);
    const write = body.querySelector(".body-write") || body;
    draft = String(write.innerText || "").replace(/\u00a0/g, " ").trim();
  }
  const subject = (form.querySelector("#compose-subject") || {}).value || "";
  const to = (form.querySelector("#compose-to") || {}).value || "";
  const thread = form.dataset.kind === "reply" ? historyMessages(form.dataset.msg || "").slice(0, 20).map(mailExcerpt) : [];
  return { to: String(to).trim(), subject: String(subject).trim(), draft, thread };
}

function assistContext() {
  if (assistWindow) {
    try {
      const saved = JSON.parse(localStorage.getItem("mailroom-assist-context") || "");
      if (saved && saved.owner === assistOwner()) {
        return {
          to: String(saved.to || ""),
          subject: String(saved.subject || ""),
          draft: String(saved.draft || ""),
          thread: Array.isArray(saved.thread) ? saved.thread : []
        };
      }
    } catch (e) {}
    return { to: "", subject: "", draft: "", thread: [] };
  }
  const form = document.getElementById("compose-form");
  if (!form) return { to: "", subject: "", draft: "", thread: [] };
  return readFormContext(form);
}

function publishAssistContext() {
  if (assistWindow) return;
  const form = document.getElementById("compose-form");
  if (!form) return;
  const ctx = readFormContext(form);
  ctx.owner = assistOwner();
  try { localStorage.setItem("mailroom-assist-context", JSON.stringify(ctx)); } catch (e) {}
}

function assistLogHtml() {
  if (!assistTurns.length && !assistBusy) {
    return `<div class="assist-empty"><p>What do you need help with?</p><p>Ask for a draft, a rewrite, or a shorter reply. Nothing is sent until you press Send on the message.</p></div>`;
  }
  const turns = assistTurns.map((turn, index) => {
    if (turn.role === "user") return `<div class="assist-turn user">${esc(turn.text)}</div>`;
    return `<div class="assist-turn assistant"><div>${markdownShown(turn.text)}</div>${turn.failed ? `<button type="button" class="assist-insert" data-assist-retry="${index}">Try again</button>` : `<button type="button" class="assist-insert" data-assist-copy="${index}">Copy</button><button type="button" class="assist-insert" data-assist-insert="${index}">Insert</button>`}</div>`;
  }).join("");
  const live = !assistBusy ? "" : assistLive
    ? `<div class="assist-turn assistant"><div>${markdownShown(assistLive)}</div></div>`
    : `<div class="assist-turn assistant pending">Writing…</div>`;
  return turns + live;
}

function paintAssistChrome() {
  const title = document.getElementById("assist-title");
  if (title) title.innerHTML = assistantLogo(aiProvider) + "<span>" + esc(assistantName(aiProvider)) + "</span>";
  const pop = document.getElementById("assist-pop");
  if (pop) pop.hidden = !!assistWindow;
  const panel = document.getElementById("assist");
  if (panel) panel.setAttribute("aria-busy", assistBusy ? "true" : "false");
  const send = document.getElementById("assist-send");
  if (send) {
    send.disabled = false;
    send.textContent = assistBusy ? "Stop" : "Send";
    send.setAttribute("aria-label", assistBusy ? "Stop" : "Send to the assistant");
  }
  const fresh = document.getElementById("assist-new");
  if (fresh) fresh.hidden = assistBusy || !assistTurns.length;
}

function paintAssistLog() {
  const log = document.getElementById("assist-log");
  if (!log) return;
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.innerHTML = assistLogHtml();
  if (stick) log.scrollTop = log.scrollHeight;
}

function paintAssist() {
  paintAssistChrome();
  paintAssistLog();
}

function markHelpExpanded(open) {
  document.querySelectorAll("#help-write, #assist-top").forEach(btn => btn.setAttribute("aria-expanded", open ? "true" : "false"));
}

function closeAssist() {
  if (assistWindow) return;
  delete document.body.dataset.assist;
  markHelpExpanded(false);
}

function assistQuery() {
  return "assist=1&owner=" + assistOwner() + "&d=" + Date.now();
}

async function focusAssistWindow() {
  publishAssistContext();
  const query = assistQuery();
  if (inDesktop()) {
    try {
      const pending = tauriInvoke("pop_assist", { query });
      if (!pending || !pending.then) {
        try { localStorage.removeItem("mailroom-assist-pop"); } catch (err) {}
        toast("Could not pop out", { error: true });
        return;
      }
      await pending;
    } catch (e) {
      try { localStorage.removeItem("mailroom-assist-pop"); } catch (err) {}
      toast("Could not pop out", { error: true });
    }
    return;
  }
  const base = location.href.split("?")[0];
  const child = window.open(base + "?" + query, "mailroom-assist", "popup=yes,width=420,height=720");
  if (child) child.focus();
  else {
    try { localStorage.removeItem("mailroom-assist-pop"); } catch (err) {}
    toast("Could not pop out", { error: true });
  }
}

async function popAssist() {
  if (assistWindow) return;
  publishAssistContext();
  saveAssistTurns();
  const owner = assistOwner();
  try { localStorage.setItem("mailroom-assist-pop", owner); } catch (e) {}
  const query = assistQuery();
  if (inDesktop()) {
    try {
      const pending = tauriInvoke("pop_assist", { query });
      if (!pending || !pending.then) {
        try { localStorage.removeItem("mailroom-assist-pop"); } catch (err) {}
        toast("Could not pop out", { error: true });
        return;
      }
      await pending;
    } catch (e) {
      try { localStorage.removeItem("mailroom-assist-pop"); } catch (err) {}
      toast("Could not pop out", { error: true });
      return;
    }
  } else {
    const base = location.href.split("?")[0];
    const child = window.open(base + "?" + query, "mailroom-assist", "popup=yes,width=420,height=720");
    if (!child) {
      try { localStorage.removeItem("mailroom-assist-pop"); } catch (err) {}
      toast("Could not pop out", { error: true });
      return;
    }
  }
  closeAssist();
}

{
  const topAssist = document.getElementById("assist-top");
  if (topAssist) topAssist.onclick = () => openAssist();
}

function openAssist() {
  if (assistWindow) {
    const input = document.getElementById("assist-input");
    if (input) input.focus();
    return;
  }
  if (assistPopped()) {
    focusAssistWindow();
    return;
  }
  if (document.body.dataset.assist === "open") {
    closeAssist();
    return;
  }
  document.body.dataset.assist = "open";
  markHelpExpanded(true);
  paintAssist();
  publishAssistContext();
  const input = document.getElementById("assist-input");
  if (input) input.focus();
}

function insertAssistText(text, quiet) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  const form = document.getElementById("compose-form");
  if (!form) {
    if (!quiet) toast("Open a message to insert this.", { error: false });
    return false;
  }
  const body = form.querySelector("#compose-body");
  if (!body) return false;
  ensureWriteArea(body);
  const write = body.querySelector(".body-write") || body;
  write.focus();
  const sel = window.getSelection();
  const inside = sel && sel.rangeCount && write.contains(sel.anchorNode);
  if (!inside && sel) {
    const range = document.createRange();
    range.selectNodeContents(write);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  const empty = !String(write.textContent || "").replace(/\u00a0/g, " ").trim();
  if (empty && sel) {
    const range = document.createRange();
    range.selectNodeContents(write);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  document.execCommand("insertHTML", false, looksLikeMarkdown(clean) ? markdownHtml(clean, false, true) : plainToParagraphs(clean));
  body.dispatchEvent(new Event("input", { bubbles: true }));
  if (!quiet) toast("Inserted into the message.", { error: false });
  return true;
}

function requestAssistInsert(text) {
  const clean = String(text || "").trim();
  if (!clean) return;
  if (!assistWindow) {
    insertAssistText(clean, false);
    return;
  }
  const stamp = Date.now();
  try {
    localStorage.setItem("mailroom-assist-insert", JSON.stringify({ text: clean, owner: assistOwner(), stamp }));
  } catch (e) {
    toast("Open a message to insert this.", { error: false });
    return;
  }
  let settled = false;
  const finish = (ok) => {
    if (settled) return;
    settled = true;
    window.removeEventListener("storage", wait);
    toast(ok ? "Inserted into the message." : "Open a message to insert this.", { error: false });
  };
  function wait(ev) {
    if (!ev || ev.key !== "mailroom-assist-insert-result") return;
    let payload;
    try { payload = JSON.parse(ev.newValue || ""); } catch (err) { return; }
    if (!payload || payload.stamp !== stamp) return;
    finish(!!payload.ok);
  }
  window.addEventListener("storage", wait);
  setTimeout(() => finish(false), 800);
}

function onAssistInsert(raw) {
  if (assistWindow) return;
  let payload;
  try { payload = JSON.parse(raw || ""); } catch (e) { return; }
  if (!payload || payload.owner !== assistOwner()) return;
  const ok = insertAssistText(payload.text, true);
  try {
    localStorage.setItem("mailroom-assist-insert-result", JSON.stringify({ stamp: payload.stamp, ok: !!ok }));
  } catch (e) {}
}

async function sendAssistTurn(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed || assistBusy) return;
  if (!inDesktop()) {
    toast("Help me write works in the desktop app.", { error: false });
    return;
  }
  const provider = aiProvider === "claude" ? "claude" : "grok";
  const serial = ++assistSerial;
  assistBusy = true;
  assistLive = "";
  paintAssist();
  try {
    const status = await tauriInvoke("ai_status");
    if (serial !== assistSerial) return;
    applyAiStatus(status);
    if (!aiKeys[provider]) {
      toast(provider === "claude" ? "Save a Claude key in Settings." : "Save a Grok key in Settings.", { error: false });
      return;
    }
    assistTurns.push({ role: "user", text: trimmed });
    if (assistTurns.length > 24) assistTurns = assistTurns.slice(-24);
    saveAssistTurns();
    const field = document.getElementById("assist-input");
    if (field) field.value = "";
    paintAssist();
    await runAssist(serial, provider);
  } finally {
    if (serial === assistSerial) {
      assistBusy = false;
      assistLive = "";
      paintAssist();
    }
  }
}

async function retryAssist() {
  if (assistBusy) return;
  const last = assistTurns[assistTurns.length - 1];
  if (!last || !last.failed) return;
  assistTurns.pop();
  saveAssistTurns();
  const provider = aiProvider === "claude" ? "claude" : "grok";
  const serial = ++assistSerial;
  assistBusy = true;
  assistLive = "";
  paintAssist();
  try {
    await runAssist(serial, provider);
  } finally {
    if (serial === assistSerial) {
      assistBusy = false;
      assistLive = "";
      paintAssist();
    }
  }
}

function stopAssist() {
  if (!assistBusy) return;
  const partial = String(assistLive || "").trim();
  assistSerial += 1;
  assistBusy = false;
  assistLive = "";
  cancelAi("assist");
  if (partial) {
    assistTurns.push({ role: "assistant", text: partial });
    if (assistTurns.length > 24) assistTurns = assistTurns.slice(-24);
    saveAssistTurns();
  }
  paintAssist();
}

function clearAssist() {
  if (assistBusy) stopAssist();
  assistTurns = [];
  assistLive = "";
  saveAssistTurns();
  paintAssist();
}

let assistPaint = 0;
function showAssistLive(text) {
  const first = !assistLive;
  assistLive = text;
  if (first) {
    paintAssist();
    return;
  }
  if (assistPaint) return;
  assistPaint = setTimeout(() => {
    assistPaint = 0;
    if (assistBusy) paintAssist();
  }, 60);
}

async function runAssist(serial, provider) {
  publishAssistContext();
  const ctx = assistContext();
  try {
    const result = await tauriInvoke("assist_mail", {
      provider,
      turns: assistTurns.filter(turn => !turn.failed).map(turn => ({ role: turn.role, text: turn.text })),
      to: ctx.to || "",
      subject: ctx.subject || "",
      draft: ctx.draft || "",
      thread: Array.isArray(ctx.thread) ? ctx.thread : [],
      onChunk: aiChannel((text) => { if (serial === assistSerial) showAssistLive(text); })
    });
    if (serial !== assistSerial) return;
    const reply = String((result && result.text) || assistLive || "").trim();
    if (!reply) {
      assistTurns.push({ role: "assistant", failed: true, text: "No answer came back." });
      saveAssistTurns();
      return;
    }
    assistTurns.push({ role: "assistant", text: reply });
    if (result && result.incomplete) assistTurns.push({ role: "assistant", failed: true, text: "The connection dropped before the answer finished. This is as far as it got." });
    if (assistTurns.length > 24) assistTurns = assistTurns.slice(-24);
    saveAssistTurns();
  } catch (err) {
    if (serial !== assistSerial) return;
    assistTurns.push({ role: "assistant", failed: true, text: String(err && (err.message || err) || "Help me write did not finish.") });
    saveAssistTurns();
  }
}

function bindAssist() {
  loadAssistTurns();
  paintAssist();
  const form = document.getElementById("assist-form");
  const input = document.getElementById("assist-input");
  const pop = document.getElementById("assist-pop");
  const close = document.getElementById("assist-close");
  if (pop) pop.onclick = () => popAssist();
  if (close) close.onclick = () => {
    if (assistWindow) closeComposeWindow();
    else closeAssist();
  };
  if (form) form.onsubmit = (ev) => {
    ev.preventDefault();
    if (assistBusy) { stopAssist(); return; }
    const field = document.getElementById("assist-input");
    sendAssistTurn(field ? field.value : "");
  };
  if (input) input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      if (form) form.requestSubmit();
    }
  });
  const fresh = document.getElementById("assist-new");
  if (fresh) fresh.onclick = () => clearAssist();
  const log = document.getElementById("assist-log");
  if (log) log.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-assist-retry]")) { retryAssist(); return; }
    const copy = ev.target.closest("[data-assist-copy]");
    if (copy) {
      const turn = assistTurns[Number(copy.dataset.assistCopy)];
      if (turn) copyMarkdownText(turn.text);
      return;
    }
    const btn = ev.target.closest("[data-assist-insert]");
    if (!btn) return;
    const turn = assistTurns[Number(btn.dataset.assistInsert)];
    if (turn && turn.role === "assistant") requestAssistInsert(turn.text);
  });
  if (assistWindow && input) input.focus();
}

function assistantField(provider, label, hint) {
  const saved = !!aiKeys[provider];
  return `<form id="${provider}-key-form">
      <label class="field">${label}
        <span class="client-id-row">
          <input id="${provider}-key" type="password" autocomplete="off" spellcheck="false" aria-label="${label} key">
          <button class="ghost" type="submit" id="save-${provider}-key">Save</button>
        </span>
        <span class="field-hint">${hint}</span>
      </label>
      <p class="form-error" id="${provider}-key-error" hidden></p>
    </form>
    <div class="key-added" id="${provider}-key-added"${saved ? "" : " hidden"}>
      <span id="${provider}-key-state">${esc(saved ? assistantSavedCopy(provider) : "")}</span>
      <button class="ghost" type="button" id="clear-${provider}-key">Remove</button>
    </div>
    <span class="field-hint" id="${provider}-key-missing"${saved ? " hidden" : ""}>${esc(assistantMissingCopy(provider))}</span>`;
}

function paintAssistantState() {
  ["grok", "claude"].forEach(provider => {
    const saved = !!aiKeys[provider];
    const line = document.getElementById(provider + "-key-added");
    const state = document.getElementById(provider + "-key-state");
    const missing = document.getElementById(provider + "-key-missing");
    const input = document.getElementById(provider + "-key");
    const button = document.getElementById("save-" + provider + "-key");
    if (state) state.textContent = saved ? assistantSavedCopy(provider) : "";
    if (line) line.hidden = !saved;
    if (missing) missing.hidden = saved;
    if (missing) missing.textContent = assistantMissingCopy(provider);
    if (button && input) button.disabled = !input.value.trim();
  });
}

function bindAssistantKey(provider, label) {
  const form = document.getElementById(provider + "-key-form");
  const input = document.getElementById(provider + "-key");
  const button = document.getElementById("save-" + provider + "-key");
  const note = document.getElementById(provider + "-key-error");
  const clear = document.getElementById("clear-" + provider + "-key");
  if (!form || !input) return;
  input.addEventListener("input", () => {
    if (note) note.hidden = true;
    if (button) button.disabled = !input.value.trim();
  });
  if (button) button.disabled = true;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const key = input.value.trim();
    if (!key) {
      if (note) {
        note.hidden = false;
        note.textContent = "Enter a key.";
      }
      return;
    }
    if (!inDesktop()) {
      input.value = "";
      if (button) button.disabled = true;
      toast("API keys are saved in the desktop app.", { error: false });
      return;
    }
    if (button) button.disabled = true;
    try {
      const status = await tauriInvoke("save_ai_key", { provider, key });
      input.value = "";
      applyAiStatus(status);
      if (note) note.hidden = true;
      paintAssistantState();
      toast(label + " key saved", { error: false });
    } catch (err) {
      if (note) {
        note.hidden = false;
        note.textContent = String(err && (err.message || err) || "That key could not be saved.");
      }
      if (button) button.disabled = !input.value.trim();
    }
  };
  if (clear) clear.onclick = async () => {
    if (!confirm("Remove the " + label + " key from this computer?")) return;
    if (!inDesktop()) return;
    try {
      const status = await tauriInvoke("clear_ai_key", { provider });
      applyAiStatus(status);
      paintAssistantState();
      toast(label + " key removed", { error: false });
    } catch (err) {
      toast(String(err && (err.message || err) || "That key could not be removed."), { error: true });
    }
  };
}

function renderAssistants(body) {
  const pick = provider => `<button class="assistant-pick" type="button" data-ai="${provider}" aria-pressed="${aiProvider === provider}" aria-label="${assistantName(provider)}">${assistantLogo(provider, 18)}<span>${assistantName(provider)}</span></button>`;
  body.innerHTML = `
    <p class="field-hint">Help me write fills in a message for you to edit. Ask answers questions about mail already on this computer. Translate puts an open message into your language. Each sends what it needs to the provider you choose, xAI for Grok or Anthropic for Claude: your question or draft and short excerpts of the messages involved, or the text of the message to translate. Nothing is sent until you use one. A key stays on this computer and is not shown again.</p>
    <div class="assistant-picks" role="radiogroup" aria-label="Assistant">
      ${pick("grok")}
      ${pick("claude")}
    </div>
    ${assistantField("grok", "Grok", "Paste a key from the xAI console. Uses grok-4.7.")}
    ${assistantField("claude", "Claude", "Paste a key from the Claude console. Uses claude-opus-5-5.")}
    ${translateSettingHtml()}
  `;
  body.querySelector("#translate-to").onchange = (ev) => { try { localStorage.setItem(TRANSLATE_KEY, ev.target.value); } catch (e) {} };
  body.querySelectorAll("[data-ai]").forEach(btn => {
    btn.onclick = () => {
      rememberAiProvider(btn.dataset.ai);
      body.querySelectorAll("[data-ai]").forEach(item => {
        item.setAttribute("aria-pressed", item === btn ? "true" : "false");
      });
    };
  });
  bindAssistantKey("grok", "Grok");
  bindAssistantKey("claude", "Claude");
  if (inDesktop()) {
    refreshAiKeys().then(() => {
      if (settingsPage === "assistants") paintAssistantState();
    });
  }
}
