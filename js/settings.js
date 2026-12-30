// Settings, page by page, with what they keep: appearance and Omarchy, mail,
// calendar, signatures, rules, automatic replies, safe senders and software
// updates, moved from app.js (#212). It loads before app.js.

let settingsPage = "accounts";
let settingsSigId = "";
let settingsAccountId = "";

function showSettings(page) {
  settingsPage = page;
  setView("settings");
}

function signatureRecord(item) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || "").trim();
  const name = String(item.name || "").trim();
  const account = String(item.account || "").trim();
  const body = signatureSource(String(item.body || ""));
  if (!id || !name || !account || !body.trim()) return null;
  if (id.length > 80 || name.length > 80 || account.length > 80 || body.length > 500000) return null;
  if (inDesktop() && sampleAccountIds.has(account)) return null;
  return { id, name, account, scope: item.scope === "all" ? "all" : "new", body };
}

function writeSignatures(list) {
  const rows = list.map(signatureRecord).filter(Boolean);
  try {
    localStorage.setItem("mailroom-signatures", JSON.stringify(rows));
    return "";
  } catch (e) {
    return "That signature is too large to keep on this computer.";
  }
}

function rememberSignatures() {
  return writeSignatures(signatures);
}

function restoreSignatures() {
  let raw = null;
  try { raw = localStorage.getItem("mailroom-signatures"); } catch (e) { return; }
  if (raw == null) return;
  let parsed = [];
  try { parsed = JSON.parse(raw); } catch (e) { return; }
  if (!Array.isArray(parsed)) return;
  const rows = [];
  parsed.forEach(item => {
    const next = signatureRecord(item);
    if (!next || rows.some(entry => entry.id === next.id)) return;
    rows.push(next);
  });
  signatures = rows;
}

function saveSignature(sig) {
  const name = String(sig.name || "").trim();
  const accountId = sig.account;
  const scope = sig.scope === "all" ? "all" : "new";
  const body = signatureSource(String(sig.body || ""));
  if (!name) return "Enter a name.";
  if (!accounts[accountId]) return "Choose an account.";
  if (!body.trim()) return "Enter the signature.";
  const clash = signatures.some(item => item.id !== sig.id && item.account === accountId && item.name.toLowerCase() === name.toLowerCase());
  if (clash) return "That account already has a signature with this name.";
  const next = { name, account: accountId, scope, body };
  const nextList = signatures.map(item => ({ id: item.id, name: item.name, account: item.account, scope: item.scope, body: item.body }));
  const existing = sig.id && nextList.find(item => item.id === sig.id);
  if (existing) Object.assign(existing, next);
  else nextList.push({ id: "sig-" + Date.now(), ...next });
  const problem = writeSignatures(nextList);
  if (problem) return problem;
  signatures = nextList;
  document.querySelectorAll("#compose-form").forEach(form => paintComposeSignature(form, true));
  return "";
}

function removeSignature(id) {
  const index = signatures.findIndex(item => item.id === id);
  if (index < 0) return;
  const nextList = signatures.filter(item => item.id !== id);
  const problem = writeSignatures(nextList);
  if (problem) {
    toast(problem, { error: true });
    return;
  }
  signatures = nextList;
  document.querySelectorAll("#compose-form").forEach(form => paintComposeSignature(form, true));
  toast("Signature removed", { error: false });
  settingsPage = "signatures";
  render();
}

function bindSignatureField(layer) {
  const body = layer.querySelector("#sig-body");
  const live = layer.querySelector("#sig-live");
  function paint() {
    const html = body.value.trim();
    mountSignature(live, html);
    live.classList.toggle("empty", !html);
  }
  body.addEventListener("input", paint);
  body.addEventListener("paste", (e) => {
    const data = e.clipboardData;
    if (!data) return;
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    if (!html || /<[a-z!/]/i.test(text)) return;
    e.preventDefault();
    const fragment = signatureFromClipboard(html);
    const start = body.selectionStart;
    const end = body.selectionEnd;
    body.value = body.value.slice(0, start) + fragment + body.value.slice(end);
    body.selectionStart = body.selectionEnd = start + fragment.length;
    paint();
  });
  paint();
}

function renderSettings() {
  const body = document.getElementById("settings-body");
  const title = document.getElementById("settings-title");
  const accountTitle = accounts[settingsAccountId] ? accounts[settingsAccountId].name : "Account";
  const titles = { accounts: "Accounts", appearance: "Appearance", "add-account": "Add an account", account: accountTitle, mail: "Mail", calendar: "Calendar", assistants: "Assistants", signatures: "Signatures", signature: settingsSigId ? "Edit signature" : "New signature", "safe-senders": "Safe senders", "auto-reply": "Automatic replies", rules: "Rules", software: "Software", templates: "Templates and Quick Parts", "quick-steps": "Quick Steps", omarchy: "Omarchy" };
  if (title) title.textContent = titles[settingsPage] || "Accounts";
  if (settingsPage === "add-account") renderAddAccount(body);
  else if (settingsPage === "account") renderAccountSettings(body);
  else if (settingsPage === "mail") renderMailSettings(body);
  else if (settingsPage === "appearance") renderAppearanceSettings(body);
  else if (settingsPage === "calendar") renderCalendarSettings(body);
  else if (settingsPage === "assistants") renderAssistants(body);
  else if (settingsPage === "templates") renderTemplates(body);
  else if (settingsPage === "quick-steps") renderSteps(body);
  else if (settingsPage === "signatures") renderSignatureList(body);
  else if (settingsPage === "signature") renderSignatureForm(body);
  else if (settingsPage === "safe-senders") renderSafeSenders(body);
  else if (settingsPage === "auto-reply") renderAutoReplies(body);
  else if (settingsPage === "rules") renderRules(body);
  else if (settingsPage === "software") renderSoftware(body);
  else if (settingsPage === "omarchy") renderOmarchySettings(body);
  else renderAccountList(body);
}

const MAILBOX_ZONES = [
  ["Pacific Time (British Columbia)", "Pacific Time (British Columbia)"],
  ["Mountain Time (Alberta)", "Mountain Time (Alberta)"],
  ["Manitoba", "Manitoba"]
];

function renderCalendarSettings(body) {
  const computer = calendarZone();
  const rows = Object.entries(accounts).filter(([, acct]) => acct.signedIn && acct.email && acct.provider !== "google");
  const length = meetingLength();
  body.innerHTML = `
    <div class="acct-defaults meeting-length-block">
      <label class="acct-default">Default meeting length
        <select id="meeting-length">${MEETING_LENGTHS.map(m => `<option value="${m}"${m === length ? " selected" : ""}>${lengthLabel(m)}</option>`).join("")}</select>
        <span class="field-hint">How long a new event or invite is when you click a time. Dragging across the calendar still sets its own length.</span>
      </label>
      <div class="acct-default work-hours">Working hours
        <span class="work-hours-pick">
          <select id="work-start" aria-label="Working day starts">${WORK_HOUR_CHOICES.map(m => `<option value="${m}"${m === workHours().start ? " selected" : ""}>${esc(clockLabel(m))}</option>`).join("")}</select>
          to
          <select id="work-end" aria-label="Working day ends">${WORK_HOUR_CHOICES.map(m => `<option value="${m}"${m === workHours().end ? " selected" : ""}>${esc(clockLabel(m))}</option>`).join("")}</select>
        </span>
        <span class="field-hint">The hours Share availability offers, Monday to Friday.</span>
      </div>
    </div>
    <p class="field-hint">This computer is set to ${esc(computer)}. New events use that zone. British Columbia and Alberta need tzdata 2026b or later.</p>
    ${rows.length ? rows.map(([id, acct]) => `
      <div class="acct-card zone-card" data-zone-account="${esc(id)}">
        <span class="acct-copy"><span class="who">${esc(acct.name)}</span><span class="meta" data-zone-now>Reading the mailbox time zone…</span></span>
        <label class="acct-default">Mailbox time zone
          <select data-zone-pick aria-label="Mailbox time zone for ${esc(acct.name)}"></select>
        </label>
        <button class="ghost" type="button" data-zone-computer hidden>Use this computer's time zone</button>
      </div>`).join("") : `<p class="empty-accounts">Sign in to a Microsoft account to set its mailbox time zone.</p>`}
  `;
  const workStart = body.querySelector("#work-start");
  const workEnd = body.querySelector("#work-end");
  const saveWork = () => {
    const start = Number(workStart.value);
    const end = Number(workEnd.value);
    if (end <= start) {
      toast("The working day has to end after it starts", { error: true });
      workStart.value = String(workHours().start);
      workEnd.value = String(workHours().end);
      return;
    }
    try {
      localStorage.setItem("mailroom-work-start", String(start));
      localStorage.setItem("mailroom-work-end", String(end));
    } catch (err) {}
    toast("Working hours " + clockLabel(start) + " to " + clockLabel(end), { error: false });
  };
  workStart.onchange = saveWork;
  workEnd.onchange = saveWork;
  body.querySelector("#meeting-length").onchange = (e) => {
    try { localStorage.setItem("mailroom-meeting-length", e.target.value); } catch (err) {}
    toast("New meetings are " + lengthLabel(Number(e.target.value)) + " long", { error: false });
  };
  rows.forEach(([id, acct]) => {
    const card = body.querySelector(`[data-zone-account="${CSS.escape(id)}"]`);
    if (!card) return;
    const note = card.querySelector("[data-zone-now]");
    const pick = card.querySelector("[data-zone-pick]");
    const use = card.querySelector("[data-zone-computer]");
    const paint = zone => {
      const current = String(zone || "").trim();
      const options = MAILBOX_ZONES.slice();
      if (current && !options.some(item => item[0] === current)) options.unshift([current, current]);
      if (computer && !options.some(item => item[0] === computer)) options.push([computer, computer + " (this computer)"]);
      pick.innerHTML = options.map(([value, label]) => `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(label)}</option>`).join("");
      pick.dataset.zone = current;
      note.textContent = current ? "Mailbox time zone: " + current : "No mailbox time zone is set.";
      use.hidden = !current || current === computer;
    };
    pick.onchange = async () => {
      const previous = pick.dataset.zone || "";
      try {
        await tauriInvoke("set_mailbox_zone", { email: acct.email, zone: pick.value });
        paint(pick.value);
        toast("Mailbox time zone updated", { error: false });
      } catch (err) {
        paint(previous);
        toast(String(err && err.message || err || "The time zone could not be saved."), { error: true });
      }
    };
    use.onclick = async () => {
      pick.value = [...pick.options].some(opt => opt.value === computer) ? computer : pick.value;
      if (![...pick.options].some(opt => opt.value === computer)) return;
      pick.onchange();
    };
    if (!inDesktop()) {
      note.textContent = "The mailbox time zone is available once Mailroom is signed in.";
      pick.disabled = true;
      return;
    }
    tauriInvoke("mailbox_zone", { email: acct.email }).then(zone => {
      if (settingsPage === "calendar") paint(zone);
    }).catch(err => {
      if (settingsPage === "calendar") note.textContent = String(err && err.message || err || "The time zone could not be read.");
    });
  });
}

function renderSignatureList(body) {
  const cards = signatures.map(item => {
    const acct = accounts[item.account];
    return `
      <div class="acct-card sig-card">
        <div class="sig-head">
          <span class="acct-copy">
            <span class="who">${esc(item.name)}</span>
            <span class="meta">${esc(acct ? acct.name : "Account")} · ${esc(scopeLabel(item.scope))}</span>
          </span>
          <div class="sig-actions">
            <button class="ghost" type="button" data-edit-sig="${esc(item.id)}">Edit</button>
            <button class="ghost" type="button" data-remove-sig="${esc(item.id)}">Remove</button>
          </div>
        </div>
        <div class="sig-live" data-sig-preview="${esc(item.id)}"></div>
      </div>`;
  }).join("");
  body.innerHTML = `
    ${signatures.length ? `<div class="acct-cards">${cards}</div>` : `<p class="empty-accounts">No signatures.</p>`}
    <div class="settings-actions">
      <button class="primary" type="button" id="add-signature">Add signature</button>
    </div>`;
  body.querySelectorAll("[data-sig-preview]").forEach(el => {
    const item = signatures.find(sig => sig.id === el.dataset.sigPreview);
    if (item) mountSignature(el, item.body);
  });
  body.querySelector("#add-signature").onclick = () => {
    settingsSigId = "";
    settingsPage = "signature";
    render();
  };
  body.querySelectorAll("[data-edit-sig]").forEach(btn => {
    btn.onclick = () => {
      settingsSigId = btn.dataset.editSig;
      settingsPage = "signature";
      render();
    };
  });
  body.querySelectorAll("[data-remove-sig]").forEach(btn => {
    btn.onclick = () => removeSignature(btn.dataset.removeSig);
  });
}

function renderSignatureForm(body) {
  const current = signatures.find(item => item.id === settingsSigId) || { name: "", account: Object.keys(accounts)[0] || "", scope: "new", body: "" };
  body.innerHTML = `
    <form class="add-account" id="sig-form">
      <label class="field">Name
        <input id="sig-name" value="${esc(current.name)}" autocomplete="off">
      </label>
      <label class="field">Account
        <select id="sig-account">${Object.entries(accounts).map(([id, acct]) =>
          `<option value="${esc(id)}"${id === current.account ? " selected" : ""}>${esc(acct.name)}</option>`
        ).join("")}</select>
      </label>
      <label class="field">Use on
        <select id="sig-scope">
          <option value="new"${current.scope === "all" ? "" : " selected"}>New messages only</option>
          <option value="all"${current.scope === "all" ? " selected" : ""}>All emails</option>
        </select>
      </label>
      <label class="field">HTML
        <textarea id="sig-body" rows="6" spellcheck="false">${esc(current.body)}</textarea>
      </label>
      <div class="sig-live empty" id="sig-live"></div>
      <p class="form-error" id="signature-error" hidden></p>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="sig-cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  bindSignatureField(body);
  body.querySelector("#sig-cancel").onclick = () => { settingsPage = "signatures"; render(); };
  body.querySelector("#sig-form").onsubmit = (e) => {
    e.preventDefault();
    const error = saveSignature({
      id: settingsSigId,
      name: body.querySelector("#sig-name").value,
      account: body.querySelector("#sig-account").value,
      scope: body.querySelector("#sig-scope").value,
      body: body.querySelector("#sig-body").value
    });
    const note = document.getElementById("signature-error");
    if (error) {
      note.hidden = false;
      note.textContent = error;
      return;
    }
    toast("Signature saved", { error: false });
    settingsSigId = "";
    settingsPage = "signatures";
    render();
  };
}

// ---- Software: version, updates, restart ----
let updateWaiting = null;
// An update this copy started is still building.
let updateRunning = false;

// What scripts/mailroom-release says when it refuses a release.
const UPDATE_REFUSED = /so it was not installed\.$|release-signers|names no key/;

// Quietly look for a newer version; say so once per version.
async function checkForUpdate(quiet) {
  if (!inDesktop() || sideWindow) return null;
  let status;
  try {
    status = await tauriInvoke("check_update");
  } catch (err) {
    if (!quiet) throw err;
    // A release the signature check refused (#96) is said once, even in the
    // background: it can mean someone tampered with the repository.
    const why = String(err && err.message || err);
    if (UPDATE_REFUSED.test(why)) {
      let told = "";
      try { told = localStorage.getItem("mailroom-update-refused") || ""; } catch (e) {}
      if (told !== why) {
        toast(why, { error: true, label: "Open", run: () => showSettings("software") });
        try { localStorage.setItem("mailroom-update-refused", why); } catch (e) {}
      }
    }
    return null;
  }
  updateWaiting = status && status.behind > 0 ? status : null;
  if (updateWaiting && quiet && !status.building) {
    // An update that stopped half way is said once more: its first notice
    // has been and gone.
    const mark = status.latest + (status.unfinished ? " unfinished" : "");
    let told = "";
    try { told = localStorage.getItem("mailroom-update-told") || ""; } catch (e) {}
    if (told !== mark) {
      toast(status.unfinished ? "The update to Mailroom " + status.latest + " didn't finish · Settings → Software" : "Mailroom " + status.latest + " is available · Settings → Software", { error: false, label: "Open", run: () => showSettings("software") });
      try { localStorage.setItem("mailroom-update-told", mark); } catch (e) {}
    }
  }
  if (view === "settings") renderFolders();
  return status;
}

// What's new (2026-11-09): the latest changes already in this copy, read
// from its git history, newest first. Each pull request is one squashed
// commit, so its title, version and number come straight from there.
const WHATS_NEW_SHOWN = 8;
const MAILROOM_PULLS = "https://github.com/jonspinks/mailroom/pull/";

function whatsNewItem(change) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(change.date || "")
    ? new Date(change.date + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })
    : "";
  const pr = Number(change.pr) > 0 ? Number(change.pr) : 0;
  return `<li>
    <span class="news-title">${esc(change.title || "")}</span>
    <span class="news-meta">${change.version ? `<span class="pill">${esc(change.version)}</span>` : ""}${day ? `<span>${esc(day)}</span>` : ""}${pr ? `<button class="link-btn" type="button" data-news-pr="${pr}">#${pr}</button>` : ""}</span>
  </li>`;
}

function paintWhatsNew(body) {
  const box = body.querySelector("#software-news");
  const list = body.querySelector("#software-history");
  if (!box || !list) return;
  Promise.resolve(tauriInvoke("whats_new")).then(changes => {
    if (!Array.isArray(changes) || !changes.length || !list.isConnected) return;
    const first = changes.slice(0, WHATS_NEW_SHOWN).map(whatsNewItem).join("");
    const rest = changes.slice(WHATS_NEW_SHOWN);
    list.innerHTML = first;
    if (rest.length) {
      list.insertAdjacentHTML("afterend", `<details class="software-earlier"><summary>Earlier changes</summary><ol class="software-history">${rest.map(whatsNewItem).join("")}</ol></details>`);
    }
    box.hidden = false;
    box.querySelectorAll("[data-news-pr]").forEach(btn => {
      btn.onclick = () => {
        const url = MAILROOM_PULLS + Number(btn.dataset.newsPr);
        const pending = tauriInvoke("open_link", { url });
        if (pending && pending.catch) pending.catch(err => toast(String(err && err.message || err), { error: true }));
      };
    });
  }).catch(() => {});
}

function renderSoftware(body) {
  const version = appVersion || APP_VERSION;
  if (!inDesktop()) {
    body.innerHTML = `<p class="field-hint">Mailroom ${esc(version)}.</p>`;
    return;
  }
  body.innerHTML = `
    <section class="software">
      <div class="software-head">
        <span class="mark">${document.querySelector(".brand .mark") ? document.querySelector(".brand .mark").innerHTML : ""}</span>
        <div><h2>Mailroom ${esc(version)}</h2><p class="field-hint" id="software-repo"></p></div>
      </div>
      <div class="software-status" id="software-status"><p class="field-hint">Checking for updates…</p></div>
      <div class="dialog-actions software-actions">
        <button class="ghost" type="button" id="software-check">Check for updates</button>
        <button class="ghost" type="button" id="software-restart">Restart Mailroom</button>
        <button class="primary" type="button" id="software-update" hidden>Update and restart</button>
      </div>
      <section class="software-news" id="software-news" aria-label="What's new" hidden>
        <h3>What's new</h3>
        <ol class="software-history" id="software-history"></ol>
      </section>
      <details class="software-log" id="software-log" hidden><summary>Last update</summary><pre id="software-log-text"></pre></details>
    </section>`;
  paintWhatsNew(body);
  const statusBox = body.querySelector("#software-status");
  const updateBtn = body.querySelector("#software-update");
  const paint = (status) => {
    body.querySelector("#software-repo").textContent = status ? "Installed from " + status.repo.replace(/^\/home\/[^/]+/, "~") : "";
    if (!status) return;
    updateBtn.hidden = !status.behind || status.building;
    if (status.building) {
      statusBox.innerHTML = `<p class="software-new">An update is being built now. Mailroom restarts by itself when it is done.</p>`;
      return;
    }
    // A newer release that failed its signature check was passed over. Say so:
    // "You have the latest version" alone would hide it.
    const refused = status.refused ? `<p class="form-error">A newer release was not accepted: ${esc(status.refused)}</p>` : "";
    if (!status.behind) {
      statusBox.innerHTML = `<p class="software-ok">You have the latest version.</p>${refused}`;
      return;
    }
    statusBox.innerHTML = `
      <p class="software-new">${status.unfinished
        ? `The update to Mailroom ${esc(status.latest)} didn't finish, so ${esc(status.current)} is still running. Update again to finish it.`
        : `Mailroom ${esc(status.latest)} is available${status.behind === 1 ? "" : " (" + status.behind + " changes)"}.`}</p>
      ${status.changes.length ? `<ul class="software-changes">${status.changes.map(c => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
      ${refused}
      ${status.localChanges ? `<p class="form-error">The copy in ${esc(status.repo)} has changes of its own, so the update may stop. The log below will say.</p>` : ""}
      <p class="field-hint">Updating builds the new version, which takes about a minute, then restarts Mailroom. If the build fails, this version keeps running.</p>`;
  };
  const run = async (quiet) => {
    statusBox.innerHTML = `<p class="field-hint">Checking for updates…</p>`;
    try {
      paint(await checkForUpdate(false));
    } catch (err) {
      statusBox.innerHTML = `<p class="form-error">${esc(String(err && err.message || err))}</p>`;
    }
  };
  body.querySelector("#software-check").onclick = () => run(false);
  body.querySelector("#software-restart").onclick = async () => {
    const sure = await chooseDialog("Restart Mailroom?", "Anything still in Outbox goes out after the restart.", [{ value: "yes", label: "Restart", primary: true }]);
    if (sure === "yes") tauriInvoke("restart_app").catch(err => toast(String(err && err.message || err), { error: true }));
  };
  const showLog = (log, open) => {
    const box = body.querySelector("#software-log");
    if (!box || !log) return;
    box.hidden = false;
    box.open = open;
    body.querySelector("#software-log-text").textContent = log;
  };
  // Follow the update until Mailroom restarts, or say why it stopped.
  const follow = () => {
    const checkBtn = body.querySelector("#software-check");
    checkBtn.disabled = true;
    updateBtn.hidden = false;
    updateBtn.disabled = true;
    updateBtn.textContent = "Updating…";
    statusBox.querySelector(".update-progress-block")?.remove();
    statusBox.insertAdjacentHTML("beforeend", `
      <div class="update-progress-block">
        <div class="update-progress" role="progressbar" aria-label="Update progress" aria-valuemin="0" aria-valuemax="100"><span></span></div>
        <p class="field-hint update-progress-text">Starting the update…</p>
      </div>`);
    const bar = statusBox.querySelector(".update-progress");
    const text = statusBox.querySelector(".update-progress-text");
    const tick = async () => {
      if (!document.body.contains(bar)) return;
      let now;
      try { now = await tauriInvoke("update_progress"); } catch (err) { now = null; }
      if (!document.body.contains(bar)) return;
      if (now && (now.stage === "idle" || now.stage === "failed" || now.stage === "done")) checkBtn.disabled = false;
      if (!now || now.stage === "idle" || now.stage === "failed") {
        updateRunning = false;
        bar.closest(".update-progress-block").remove();
        updateBtn.disabled = false;
        updateBtn.textContent = "Update and restart";
        if (now && now.stage === "failed") {
          statusBox.insertAdjacentHTML("beforeend", `<p class="form-error update-progress-block">The update stopped, so this version keeps running. The log below says why.</p>`);
          showLog(await tauriInvoke("update_log").catch(() => ""), true);
        }
        return;
      }
      if (now.stage === "done") {
        updateRunning = false;
        bar.closest(".update-progress-block").innerHTML = `<p class="software-ok">Updated. Restart Mailroom to use the new version.</p>`;
        updateBtn.hidden = true;
        return;
      }
      const guess = now.estimate > 0;
      const share = !guess ? null : now.stage === "fetch" ? 3 : now.stage === "restart" ? 100 : Math.min(95, 5 + 90 * now.elapsed / now.estimate);
      bar.classList.toggle("unknown", share === null);
      bar.firstElementChild.style.width = share === null ? "" : share + "%";
      if (share === null) bar.removeAttribute("aria-valuenow"); else bar.setAttribute("aria-valuenow", String(Math.round(share)));
      const left = guess ? now.estimate - now.elapsed : 0;
      text.textContent = now.stage === "fetch" ? "Getting the new version…"
        : now.stage === "restart" ? "Restarting Mailroom…"
        : "Building the new version" + (now.detail ? " · " + now.detail : "") + (!guess ? "…" : left > 5 ? " · about " + (left >= 90 ? Math.round(left / 60) + " min" : left + " s") + " left" : " · almost done");
      setTimeout(tick, 1000);
    };
    tick();
  };
  updateBtn.onclick = async () => {
    // Mailroom asks in a native dialog of its own (#73), so a script in the
    // page can't start an update; false means the answer was Cancel.
    try {
      if (!(await tauriInvoke("run_update"))) return;
    } catch (err) {
      return toast(String(err && err.message || err), { error: true });
    }
    updateRunning = true;
    body.querySelector("#software-log").hidden = true;
    statusBox.querySelector(".form-error.update-progress-block")?.remove();
    follow();
  };
  tauriInvoke("update_log").then(log => showLog(log, false)).catch(() => {});
  if (updateRunning) {
    statusBox.innerHTML = "";
    follow();
  } else {
    run(true);
  }
}

// ---- Inbox rules ----
let ruleDraft = null;

function ruleFolders(accountId) {
  return ((accounts[accountId] && accounts[accountId].liveFolders) || []).filter(f => f.key !== "drafts" && f.key !== "outbox" && f.key !== "inbox");
}

function ruleSummary(rule, accountId) {
  const when = [rule.from.length ? "from " + rule.from.join(", ") : "", rule.subject.length ? "subject has “" + rule.subject.join("”, “") + "”" : ""].filter(Boolean).join(" and ");
  const folder = ruleFolders(accountId).find(f => f.id === rule.moveTo);
  const sendsOn = (rule.forwardsTo || []).length ? "forward to " + rule.forwardsTo.join(", ") : "";
  const what = [rule.moveTo ? "move to " + (folder ? folder.name : "a folder") : "", rule.markRead ? "mark as read" : "", rule.delete ? "delete" : "", sendsOn].filter(Boolean).join(", ");
  return "When mail is " + (when || "anything") + ": " + (what || "nothing") + (rule.stop ? ". Then stop." : ".") + (rule.other ? " (Has more set in Outlook.)" : "");
}

function renderRules(body) {
  const signed = Object.entries(accounts).filter(([id, a]) => a.signedIn && a.email && !isGoogleAccount(id));
  if (!inDesktop() || !signed.length) {
    const google = Object.keys(accounts).some(isGoogleAccount);
    body.innerHTML = `<p class="field-hint">${google ? "Rules here are for Microsoft accounts. For a Google account, use filters in Gmail's settings." : "Sign in to an account to manage its rules."}</p>`;
    return;
  }
  const draft = ruleDraft;
  ruleDraft = null;
  const chosen = draft && accounts[draft.account] ? draft.account : signed[0][0];
  body.innerHTML = `
    <p class="field-hint">Rules run on Microsoft's servers as mail arrives, so they work with Mailroom closed, and Outlook shows the same rules. Mailroom warns when a rule that is on forwards mail to someone; forwarding set for the whole mailbox in Outlook's settings can't be seen from here.</p>
    <label class="field"${signed.length > 1 ? "" : " hidden"}>Account
      <select id="rule-account">${signed.map(([id, a]) => `<option value="${esc(id)}"${id === chosen ? " selected" : ""}>${esc(a.name)} · ${esc(a.email)}</option>`).join("")}</select>
    </label>
    <div class="rule-tools" id="rule-tools" hidden>
      <label class="check-row rule-all"><input type="checkbox" id="rule-all"> Select all</label>
      <input type="search" id="rule-find" placeholder="Find a rule" aria-label="Find a rule" autocomplete="off" hidden>
    </div>
    <div class="rule-bulk" id="rule-bulk" role="toolbar" aria-label="Selected rules" hidden>
      <span id="rule-count" aria-live="polite"></span>
      <button type="button" class="ghost" data-rule-bulk="on">Turn on</button>
      <button type="button" class="ghost" data-rule-bulk="off">Turn off</button>
      <button type="button" class="ghost danger" data-rule-bulk="delete">Delete</button>
      <button type="button" class="ghost" data-rule-bulk="clear">Clear</button>
    </div>
    <div class="rule-list" id="rule-list"><p class="field-hint">Loading…</p></div>
    <form class="rule-form" id="rule-form">
      <h2>New rule</h2>
      <label class="field">Name<input name="name" autocomplete="off" value="${esc(draft && draft.name || "")}"></label>
      <label class="field">When it is from<input name="from" autocomplete="off" placeholder="name@example.com; another@example.com" value="${esc(draft && draft.from ? draft.from.join("; ") : "")}"></label>
      <label class="field">Or the subject has<input name="subject" autocomplete="off" placeholder="Words, separated by ;"></label>
      <label class="field">Move it to<select name="moveTo"><option value="">Do not move</option></select></label>
      <label class="check-row"><input type="checkbox" name="markRead"> Mark it as read</label>
      <label class="check-row"><input type="checkbox" name="delete"> Delete it</label>
      <label class="check-row"><input type="checkbox" name="stop" checked> Stop processing more rules</label>
      <p class="form-error" id="rule-error" hidden></p>
      <div class="dialog-actions"><button class="primary" type="submit" id="rule-save">Save rule</button></div>
    </form>`;
  const accountSelect = body.querySelector("#rule-account");
  const list = body.querySelector("#rule-list");
  const form = body.querySelector("#rule-form");
  const email = () => accounts[accountSelect.value].email;
  let current = [];
  // Ticked rules, by id; the Find box narrows what Select all and the list show (#175).
  const picked = new Set();
  let bulkBusy = false;
  const tools = body.querySelector("#rule-tools");
  const findBox = body.querySelector("#rule-find");
  const allBox = body.querySelector("#rule-all");
  const bulkBar = body.querySelector("#rule-bulk");
  const countNote = body.querySelector("#rule-count");
  const shownRules = () => {
    const q = findBox.value.trim().toLowerCase();
    if (!q) return current;
    return current.filter(r => (String(r.name || "") + "\n" + ruleSummary(r, accountSelect.value)).toLowerCase().includes(q));
  };
  const paintBulk = () => {
    [...picked].forEach(id => { if (!current.some(r => r.id === id)) picked.delete(id); });
    const shown = shownRules();
    tools.hidden = current.length < 2;
    findBox.hidden = current.length <= 5;
    allBox.checked = shown.length > 0 && shown.every(r => picked.has(r.id));
    allBox.indeterminate = !allBox.checked && shown.some(r => picked.has(r.id));
    bulkBar.hidden = !picked.size;
    if (!bulkBusy) countNote.textContent = picked.size === 1 ? "1 selected" : picked.size + " selected";
    bulkBar.querySelectorAll("button").forEach(b => { b.disabled = bulkBusy; });
  };
  // One rule after another, so a failure names its rule and the rest still run.
  const runBulk = async (rules, work, doing) => {
    bulkBusy = true;
    const failed = [];
    const done = [];
    for (let i = 0; i < rules.length; i++) {
      countNote.textContent = doing + " " + (i + 1) + " of " + rules.length + "…";
      paintBulk();
      try { await work(rules[i]); done.push(rules[i]); } catch (err) { failed.push(rules[i]); }
    }
    bulkBusy = false;
    noteForwardRules(accountSelect.value, current);
    paintList();
    return { done, failed };
  };
  const failNote = failed => failed.length ? " · " + failed.length + " failed: " + failed.map(r => r.name).join(", ") : "";
  const rulesWord = n => n === 1 ? "1 rule" : n + " rules";
  const setEnabled = async (rules, on) => {
    const changing = rules.filter(r => !!r.enabled !== on);
    const { done, failed } = await runBulk(changing, async rule => {
      const next = Object.assign({}, rule, { enabled: on });
      const saved = Object.assign({}, next, await tauriInvoke("save_rule", { email: email(), rule: next }));
      const at = current.indexOf(rule);
      if (at >= 0) current[at] = saved;
    }, on ? "Turning on" : "Turning off");
    return { done, failed, skipped: rules.length - changing.length };
  };
  const bulk = async (kind) => {
    if (bulkBusy) return;
    if (kind === "clear") { picked.clear(); return paintList(); }
    const rules = current.filter(r => picked.has(r.id));
    if (!rules.length) return;
    if (kind === "delete") {
      const sure = await chooseDialog("Delete " + rulesWord(rules.length) + "?", "Deleted rules can't be brought back.", [{ value: "yes", label: "Delete", danger: true }]);
      if (sure !== "yes") return;
      const { done, failed } = await runBulk(rules, async rule => {
        await tauriInvoke("delete_rule", { email: email(), id: rule.id });
        current = current.filter(r => r !== rule);
        picked.delete(rule.id);
      }, "Deleting");
      paintList();
      return toast("Deleted " + rulesWord(done.length) + failNote(failed), { error: failed.length > 0 });
    }
    const on = kind === "on";
    const { done, failed, skipped } = await setEnabled(rules, on);
    if (!done.length && !failed.length) return toast((skipped === 1 ? "That rule is" : "Those rules are") + " already " + (on ? "on." : "off."), { error: false });
    const ids = done.map(r => r.id);
    toast("Turned " + (on ? "on " : "off ") + rulesWord(done.length) + failNote(failed), done.length ? {
      error: failed.length > 0,
      label: "Undo",
      run: async () => {
        const back = await setEnabled(current.filter(r => ids.includes(r.id)), !on);
        toast(back.failed.length ? "Could not undo " + rulesWord(back.failed.length) : "Undone", { error: back.failed.length > 0 });
      }
    } : { error: true });
  };
  bulkBar.querySelectorAll("[data-rule-bulk]").forEach(btn => { btn.onclick = () => bulk(btn.dataset.ruleBulk); });
  allBox.onchange = () => {
    shownRules().forEach(r => { if (allBox.checked) picked.add(r.id); else picked.delete(r.id); });
    paintList();
  };
  findBox.oninput = () => paintList();
  list.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !e.target.matches("input[type=text], input[type=search], textarea")) {
      e.preventDefault();
      shownRules().forEach(r => picked.add(r.id));
      paintList();
    }
  };
  const paintFolders = () => {
    form.querySelector("[name=moveTo]").innerHTML = `<option value="">Do not move</option>` + ruleFolders(accountSelect.value).map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("");
  };
  const paintList = () => {
    const shown = shownRules();
    list.innerHTML = !current.length
      ? `<p class="field-hint">No rules yet.</p>`
      : !shown.length
      ? `<p class="field-hint">No rule matches “${esc(findBox.value.trim())}”.</p>`
      : shown.map(r => { const i = current.indexOf(r); return `<div class="rule-item${picked.has(r.id) ? " picked" : ""}"><input type="checkbox" class="rule-pick" data-rule-pick="${i}"${picked.has(r.id) ? " checked" : ""} aria-label="Select ${esc(r.name)}"><div class="rule-text"><b>${esc(r.name)}</b><small>${esc(ruleSummary(r, accountSelect.value))}</small></div><label class="rule-on"><input type="checkbox" role="switch" data-rule-on="${i}"${r.enabled ? " checked" : ""} aria-label="${esc(r.name)} on"><span>${r.enabled ? "On" : "Off"}</span></label><button type="button" class="ghost" data-rule-delete="${i}">Delete</button></div>`; }).join("");
    paintBulk();
    list.querySelectorAll("[data-rule-pick]").forEach(box => {
      box.onchange = () => {
        const rule = current[Number(box.dataset.rulePick)];
        if (box.checked) picked.add(rule.id); else picked.delete(rule.id);
        box.closest(".rule-item").classList.toggle("picked", box.checked);
        paintBulk();
      };
    });
    list.querySelectorAll("[data-rule-on]").forEach(box => {
      const word = box.nextElementSibling;
      box.onchange = async () => {
        const rule = Object.assign({}, current[Number(box.dataset.ruleOn)], { enabled: box.checked });
        word.textContent = box.checked ? "On" : "Off";
        try { current[Number(box.dataset.ruleOn)] = Object.assign({}, rule, await tauriInvoke("save_rule", { email: email(), rule })); noteForwardRules(accountSelect.value, current); toast(rule.enabled ? "Rule on" : "Rule off", { error: false }); }
        catch (err) { box.checked = !box.checked; word.textContent = box.checked ? "On" : "Off"; toast(String(err && err.message || err), { error: true }); }
      };
    });
    list.querySelectorAll("[data-rule-delete]").forEach(btn => {
      btn.onclick = async () => {
        const rule = current[Number(btn.dataset.ruleDelete)];
        const sure = await chooseDialog("Delete the rule " + rule.name + "?", "", [{ value: "yes", label: "Delete", danger: true }]);
        if (sure !== "yes") return;
        try { await tauriInvoke("delete_rule", { email: email(), id: rule.id }); current = current.filter(r => r !== rule); noteForwardRules(accountSelect.value, current); paintList(); toast("Rule deleted", { error: false }); }
        catch (err) { toast(String(err && err.message || err), { error: true }); }
      };
    });
  };
  const load = async () => {
    paintFolders();
    list.innerHTML = `<p class="field-hint">Loading…</p>`;
    picked.clear();
    findBox.value = "";
    try { current = await tauriInvoke("mail_rules", { email: email() }); noteForwardRules(accountSelect.value, current); paintList(); }
    catch (err) { list.innerHTML = `<p class="form-error">${esc(String(err && err.message || err))}</p>`; }
  };
  accountSelect.onchange = load;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const words = v => String(v || "").split(/[;,]/).map(x => x.trim()).filter(Boolean);
    const rule = {
      name: String(data.get("name") || "").trim(),
      enabled: true,
      from: words(data.get("from")).map(addressEmail),
      subject: String(data.get("subject") || "").split(";").map(x => x.trim()).filter(Boolean),
      moveTo: String(data.get("moveTo") || ""),
      markRead: !!data.get("markRead"),
      delete: !!data.get("delete"),
      stop: !!data.get("stop")
    };
    const note = form.querySelector("#rule-error");
    try {
      current.push(await tauriInvoke("save_rule", { email: email(), rule }));
    } catch (err) {
      note.hidden = false;
      note.textContent = String(err && err.message || err);
      return;
    }
    note.hidden = true;
    form.reset();
    paintList();
    toast("Rule saved", { error: false });
  };
  load();
}

// A rule for mail from this sender, ready to finish in Settings.
function createRuleFrom(id) {
  const msg = messageById(id);
  if (!msg || !msg.email) return;
  ruleDraft = { account: msg.account, from: [msg.email], name: "From " + (msg.from || msg.email) };
  showSettings("rules");
}

// ---- Automatic replies (out of office) ----
const autoRepliesOn = new Map();

function textToHtml(text) {
  return esc(String(text || "")).replace(/\r?\n/g, "<br>");
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n"), "text/html");
  return (doc.body ? doc.body.textContent : "").replace(/\n{3,}/g, "\n\n").trim();
}

function replyActive(reply) {
  if (!reply || reply.status === "disabled") return false;
  if (reply.status !== "scheduled") return true;
  const now = Date.now();
  return Date.parse(reply.start + "Z") <= now && now < Date.parse(reply.end + "Z");
}

// ---- Forwarding rules ----
// A rule that sends mail on to another address is a common sign that an
// account was taken over, and a forgotten one quietly leaks mail; new Outlook
// shows a banner while forwarding is on, and so does Mailroom (Microsoft
// accounts, inbox rules only: mailbox-level forwarding isn't in Graph).
const forwardRules = new Map(); // account id -> [{ id, name, to }]

function forwardSignature(accountId, rule) {
  return [accountId, rule.id, rule.to.map(a => a.toLowerCase()).sort().join(",")].join("|");
}

function dismissedForwards() {
  try {
    const rows = JSON.parse(localStorage.getItem("mailroom-forward-seen") || "[]");
    return new Set(Array.isArray(rows) ? rows : []);
  } catch (e) { return new Set(); }
}

function noteForwardRules(accountId, rules) {
  const on = (rules || []).filter(r => r && r.enabled && Array.isArray(r.forwardsTo) && r.forwardsTo.length)
    .map(r => ({ id: String(r.id || ""), name: String(r.name || ""), to: r.forwardsTo.map(String) }));
  if (on.length) forwardRules.set(accountId, on); else forwardRules.delete(accountId);
  paintForwardBanner();
}

async function checkForwardRules() {
  for (const [id, acct] of Object.entries(accounts)) {
    if (!acct.signedIn || !acct.email || isGoogleAccount(id)) continue;
    try { noteForwardRules(id, await tauriInvoke("mail_rules", { email: acct.email })); } catch (err) {}
  }
}

function paintForwardBanner() {
  const seen = dismissedForwards();
  const shown = [];
  forwardRules.forEach((list, id) => list.forEach(rule => { if (accounts[id] && !seen.has(forwardSignature(id, rule))) shown.push({ id, rule }); }));
  let banner = document.getElementById("forward-banner");
  if (!shown.length) { if (banner) banner.remove(); return; }
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "forward-banner";
    banner.className = "ooo-banner forward-banner";
    banner.setAttribute("role", "alert");
    rows.parentElement.insertBefore(banner, rows);
  }
  const { id, rule } = shown[0];
  const more = shown.length > 1 ? ` <span class="forward-more">(${shown.length - 1} more)</span>` : "";
  banner.innerHTML = `<span>Mail from ${esc(accounts[id].name)} is forwarded to ${esc(rule.to.join(", "))} by the rule “${esc(rule.name || "Untitled")}”.${more}</span><button type="button" class="linkish" id="forward-review">Review rule</button><button type="button" class="linkish" id="forward-dismiss">Dismiss</button>`;
  banner.querySelector("#forward-review").onclick = () => { ruleDraft = { account: id }; showSettings("rules"); };
  banner.querySelector("#forward-dismiss").onclick = () => {
    seen.add(forwardSignature(id, rule));
    try { localStorage.setItem("mailroom-forward-seen", JSON.stringify([...seen])); } catch (e) {}
    paintForwardBanner();
  };
}

async function checkAutoReplies() {
  for (const [id, acct] of Object.entries(accounts)) {
    if (!acct.signedIn || !acct.email || isGoogleAccount(id)) continue;
    try {
      const reply = await tauriInvoke("auto_reply", { email: acct.email });
      if (replyActive(reply)) autoRepliesOn.set(id, reply); else autoRepliesOn.delete(id);
    } catch (err) {}
  }
  paintAutoReplyBanner();
}

function paintAutoReplyBanner() {
  let banner = document.getElementById("ooo-banner");
  if (!autoRepliesOn.size) { if (banner) banner.remove(); return; }
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "ooo-banner";
    banner.className = "ooo-banner";
    rows.parentElement.insertBefore(banner, rows);
  }
  const names = [...autoRepliesOn.keys()].map(id => accounts[id] ? accounts[id].name : id).join(", ");
  banner.innerHTML = `<span>Automatic replies are on for ${esc(names)}.</span><button type="button" class="linkish" id="ooo-off">Turn off</button>`;
  banner.querySelector("#ooo-off").onclick = async () => {
    for (const [id, reply] of [...autoRepliesOn]) {
      try {
        await tauriInvoke("set_auto_reply", { email: accounts[id].email, reply: Object.assign({}, reply, { status: "disabled" }) });
        autoRepliesOn.delete(id);
      } catch (err) { toast(String(err && err.message || err), { error: true }); }
    }
    paintAutoReplyBanner();
    if (!autoRepliesOn.size) toast("Automatic replies are off", { error: false });
  };
}

function renderAutoReplies(body) {
  const signed = Object.entries(accounts).filter(([id, a]) => a.signedIn && a.email && !isGoogleAccount(id));
  if (!inDesktop() || !signed.length) {
    const google = Object.keys(accounts).some(isGoogleAccount);
    body.innerHTML = `<p class="field-hint">${google ? "Automatic replies here are for Microsoft accounts. For a Google account, use the vacation responder in Gmail's settings." : "Sign in to an account to set automatic replies."}</p>`;
    return;
  }
  const local = stamp => { if (!stamp) return ""; const d = new Date(stamp + "Z"); const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
  const utc = value => value ? new Date(value).toISOString().slice(0, 19) : "";
  body.innerHTML = `
    <form id="auto-reply-form" class="auto-reply">
      <label class="field"${signed.length > 1 ? "" : " hidden"}>Account
        <select name="account">${signed.map(([id, a]) => `<option value="${esc(id)}">${esc(a.name)} · ${esc(a.email)}</option>`).join("")}</select>
      </label>
      <fieldset class="auto-status">
        <label><input type="radio" name="status" value="disabled" checked> Off</label>
        <label><input type="radio" name="status" value="alwaysEnabled"> On</label>
        <label><input type="radio" name="status" value="scheduled"> Only between</label>
      </fieldset>
      <div class="auto-when" id="auto-when" hidden>
        <label class="field">Start<input type="datetime-local" name="start"></label>
        <label class="field">End<input type="datetime-local" name="end"></label>
      </div>
      <label class="field">Reply to people in your organisation<textarea name="internal" rows="5"></textarea></label>
      <label class="check-row"><input type="checkbox" name="externalOn"> Also reply to people outside it</label>
      <div id="auto-external" hidden>
        <label class="field">Who<select name="audience"><option value="contactsOnly">Only my contacts</option><option value="all">Everyone</option></select></label>
        <label class="field">Reply outside your organisation<textarea name="external" rows="5"></textarea></label>
      </div>
      <p class="form-error" id="auto-error" hidden></p>
      <div class="dialog-actions"><button class="primary" type="submit" id="auto-save">Save</button></div>
    </form>`;
  const form = body.querySelector("#auto-reply-form");
  const paint = () => {
    const status = form.querySelector("[name=status]:checked").value;
    form.querySelector("#auto-when").hidden = status !== "scheduled";
    form.querySelector("#auto-external").hidden = !form.querySelector("[name=externalOn]").checked;
  };
  form.addEventListener("change", paint);
  const fill = async () => {
    const id = form.querySelector("[name=account]").value;
    const note = form.querySelector("#auto-error");
    note.hidden = true;
    try {
      const reply = await tauriInvoke("auto_reply", { email: accounts[id].email });
      form.querySelector(`[name=status][value="${reply.status}"]`).checked = true;
      form.querySelector("[name=start]").value = local(reply.start);
      form.querySelector("[name=end]").value = local(reply.end);
      form.querySelector("[name=internal]").value = htmlToText(reply.internal);
      form.querySelector("[name=externalOn]").checked = reply.externalAudience !== "none";
      form.querySelector("[name=audience]").value = reply.externalAudience === "all" ? "all" : "contactsOnly";
      form.querySelector("[name=external]").value = htmlToText(reply.external);
    } catch (err) {
      note.hidden = false;
      note.textContent = String(err && err.message || err);
    }
    paint();
  };
  form.querySelector("[name=account]").onchange = fill;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const id = form.querySelector("[name=account]").value;
    const data = new FormData(form);
    const reply = {
      status: data.get("status"),
      externalAudience: data.get("externalOn") ? data.get("audience") : "none",
      start: utc(data.get("start")),
      end: utc(data.get("end")),
      internal: textToHtml(data.get("internal")),
      external: textToHtml(data.get("external"))
    };
    const note = form.querySelector("#auto-error");
    const save = form.querySelector("#auto-save");
    save.disabled = true;
    try {
      await tauriInvoke("set_auto_reply", { email: accounts[id].email, reply });
    } catch (err) {
      save.disabled = false;
      note.hidden = false;
      note.textContent = String(err && err.message || err);
      return;
    }
    save.disabled = false;
    if (replyActive(reply)) autoRepliesOn.set(id, reply); else autoRepliesOn.delete(id);
    paintAutoReplyBanner();
    toast(reply.status === "disabled" ? "Automatic replies are off" : "Automatic replies saved", { error: false });
  };
  paint();
  fill();
}

// After answering an invite in Mail, move the invite to Deleted Items.
let tidyInvites = (() => { try { return localStorage.getItem("mailroom-tidy-invites") !== "off"; } catch (e) { return true; } })();

function themeChoice() {
  if (document.documentElement.dataset.look === "omarchy") return "omarchy";
  const theme = document.documentElement.dataset.theme;
  return theme === "light" || theme === "dark" ? theme : "system";
}

function syncThemeControl() {
  const select = document.getElementById("theme-choice");
  if (select && select.value !== themeChoice()) select.value = themeChoice();
}

function setTheme(theme) {
  const next = theme === "light" || theme === "dark" || (theme === "omarchy" && omarchyLook) ? theme : "system";
  try { localStorage.setItem("mailroom-theme", next); } catch (e) {}
  if (next === "omarchy") paintOmarchyColours();
  else {
    clearOmarchyColours();
    document.documentElement.dataset.theme = next;
  }
  paintOmarchyChrome();
  syncThemeControl();
  refreshSignatures();
}

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if ((document.documentElement.dataset.theme || "dark") === "system") refreshSignatures();
});

// ---- Omarchy -------------------------------------------------------------
// Only on Omarchy: omarchy_look answers null everywhere else, and then none
// of this changes anything. On Omarchy the chrome takes the system monospace
// font and Hyprland's corners, the theme menu can follow the Omarchy theme's
// colours (live, as the theme changes), and Settings > Omarchy can make
// Mailroom the mail app and put the unread count in the bar.

let omarchyLook = null;

// On Omarchy the message list can take the reading font instead of the
// monospace chrome (2.0, #137). Off by default, so the look stays.
let listFont = (() => { try { return localStorage.getItem("mailroom-list-font") === "read" ? "read" : "chrome"; } catch (e) { return "chrome"; } })();
document.documentElement.dataset.listFont = listFont;
function setListFont(value) {
  listFont = value === "read" ? "read" : "chrome";
  document.documentElement.dataset.listFont = listFont;
  try { localStorage.setItem("mailroom-list-font", listFont); } catch (e) {}
}
const OMARCHY_HEX = /^#[0-9a-f]{6}$/;

// Mailroom's colour tokens from an Omarchy palette. Every value is one of
// the palette's hex colours or a color-mix() of them.
// Small grey text (times, previews, counts) has to stay readable on every
// theme, tested or not: start at 70% foreground and step towards the
// foreground until it reaches 4.5:1 on the background and on a selected row.
function hexLuminance(hex) {
  const part = (at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
}

function hexContrast(a, b) {
  const [hi, lo] = [hexLuminance(a), hexLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hexMix(a, b, share) {
  const part = (at) => Math.round(parseInt(a.slice(at, at + 2), 16) * share / 100 + parseInt(b.slice(at, at + 2), 16) * (100 - share) / 100).toString(16).padStart(2, "0");
  return "#" + part(1) + part(3) + part(5);
}

function readableFaint(fg, bg, selection) {
  const grounds = [bg].concat(OMARCHY_HEX.test(selection || "") ? [selection] : []);
  for (let share = 70; share < 100; share += 5) {
    const colour = hexMix(fg, bg, share);
    if (grounds.every(ground => hexContrast(colour, ground) >= 4.5)) return colour;
  }
  return fg;
}

// Text lifted towards white (or black, on a light theme) until it reads at
// least `target`:1 on `ground`. Themes such as Everforest are soft by design
// (7.4:1 for body text); Mailroom's own dark reads about 16:1. Lifting keeps
// the theme's hue, so the text still looks like the theme's (2026-12-05).
function readableOn(colour, ground, target, light) {
  if (!OMARCHY_HEX.test(colour) || !OMARCHY_HEX.test(ground)) return colour;
  const pole = light ? "#000000" : "#ffffff";
  for (let share = 100; share >= 0; share -= 4) {
    const lifted = hexMix(colour, pole, share);
    if (hexContrast(lifted, ground) >= target) return lifted;
  }
  return pole;
}

function omarchyVars(look) {
  const c = (look && look.colors) || {};
  const pick = (...keys) => { for (const key of keys) if (OMARCHY_HEX.test(c[key] || "")) return c[key]; return ""; };
  const bg = pick("background");
  const fg = pick("foreground");
  if (!bg || !fg) return null;
  const light = look.mode === "light";
  const mix = (a, b, share) => `color-mix(in srgb, ${a} ${share}%, ${b})`;
  const accent = pick("accent", "blue") || fg;
  const hue = (...keys) => pick(...keys) || accent;
  // A calendar's tint has to stand clear of a dark grid, not blend into it.
  const soft = (colour) => mix(colour, bg, light ? 14 : 30);
  const ink = (colour) => mix(colour, fg, light ? 62 : 58);
  const lifted = pick("lighter_background") || mix(fg, bg, 8);
  const sunk = pick("dark_background") || bg;
  const edge = pick("muted") || mix(fg, bg, 35);
  // Depth as in Outlook: the folders and the open message sit on the theme's
  // darker ground, the message list on its own background. A light theme
  // keeps one ground (its "dark" background is often a grey band).
  const deep = !light && sunk !== bg && hexLuminance(sunk) < hexLuminance(bg) ? sunk : bg;
  // The panes' grounds set the lift; a hover or selected row is lighter, so
  // there 7:1 is enough (even white reads only about 9.5:1 on Everforest's).
  const reads = (colour, target) => [[bg, target], [deep, target], [pick("selection") || bg, Math.min(target, 7)], [lifted, Math.min(target, 7)]]
    .reduce((c, [g, t]) => readableOn(c, g, t, light), colour);
  const text = reads(fg, 12);
  const muted = reads(hexMix(fg, bg, 82), 7.5);
  const vars = {
    "--bg": deep, "--panel": bg, "--side": deep, "--seam": pick("darker_background") || sunk,
    "--ink": text, "--muted": muted, "--faint": readableFaint(fg, bg, pick("selection")),
    // Plain mail text in dark mode, white in Mailroom's own dark.
    "--mail-ink": reads(pick("bright_foreground", "light_foreground") || fg, 13),
    "--line": mix(edge, bg, 55), "--line-strong": edge,
    "--hover": lifted, "--selected": pick("selection") || mix(accent, bg, 25), "--row-on": pick("selection") || lifted,
    "--search": lifted, "--field": bg, "--soft": lifted, "--seg": sunk, "--seg-on": lifted,
    "--hour-line": mix(edge, bg, 35), "--day-line": mix(edge, bg, 22),
    "--blue": accent, "--blue-ink": mix(accent, fg, 82), "--work": accent, "--work-soft": soft(accent),
    "--on-accent": bg, "--search-icon": mix(fg, bg, 70), "--toast-bg": fg, "--toast-ink": bg,
    "--danger": hue("red"), "--flag": hue("red"),
    "--shadow": light ? "0 8px 24px rgba(0, 0, 0, .16)" : "0 8px 24px rgba(0, 0, 0, .45)",
    // The same depth as Mailroom's own light and dark themes (styles.css).
    "--seam-shade": light ? "4px 0 12px rgba(0, 0, 0, .16)" : "4px 0 14px rgba(0, 0, 0, .55)",
    "--card-shadow": light
      ? "0 0.3px 0.9px rgba(0, 0, 0, .08), 0 1.6px 3.6px rgba(0, 0, 0, .13)"
      : "inset 0 1px 0 rgba(255, 255, 255, .05), 0 1px 2px rgba(0, 0, 0, .45), 0 3px 8px rgba(0, 0, 0, .40)",
    "--chip-shadow": light
      ? "0 1px 2px rgba(0, 0, 0, .10)"
      : "inset 0 1px 0 rgba(255, 255, 255, .06), 0 1px 3px rgba(0, 0, 0, .55)",
    "--stripe": light ? "rgba(255, 255, 255, .55)" : "rgba(255, 255, 255, .12)"
  };
  // Account and category colours, each with its soft fill and its ink.
  const hues = {
    personal: hue("cyan", "green"), plum: hue("magenta"), amber: hue("yellow"), clay: mix(hue("red"), hue("brown", "orange"), 55),
    leaf: hue("green"), orange: hue("orange", "yellow"), pink: mix(hue("red"), hue("magenta"), 50), red: hue("red"),
    gold: hue("bright_yellow", "yellow"), navy: hue("blue"), slate: mix(fg, bg, 60), magenta: hue("bright_magenta", "magenta")
  };
  for (const [name, colour] of Object.entries(hues)) {
    vars["--" + name] = colour;
    vars["--" + name + "-soft"] = soft(colour);
    vars["--" + name + "-ink"] = ink(colour);
  }
  return vars;
}

function omarchyColourKeys() {
  let cached = {};
  try { cached = JSON.parse(localStorage.getItem("mailroom-omarchy-vars") || "{}") || {}; } catch (e) { cached = {}; }
  const sample = omarchyVars({ mode: "dark", colors: { background: "#000000", foreground: "#ffffff" } }) || {};
  return new Set([...Object.keys(sample), ...Object.keys(cached)]);
}

function clearOmarchyColours() {
  const root = document.documentElement;
  omarchyColourKeys().forEach(key => root.style.removeProperty(key));
  delete root.dataset.look;
}

// Omarchy's monospace font and window corners go with its theme. Mailroom's
// own theme has Mailroom's own font and corners, at once (2026-10-25).
// Where Omarchy's monospace goes (Settings > Omarchy): "titles" (the
// default: Mailroom's own font for lists, folders and buttons, which read
// more easily, and the monospace for titles), "all", or "none".
function omarchyFontMode() {
  try { const v = localStorage.getItem("mailroom-omarchy-font"); return v === "all" || v === "none" ? v : "titles"; } catch (e) { return "titles"; }
}

function setOmarchyFontMode(mode) {
  try { localStorage.setItem("mailroom-omarchy-font", mode === "all" || mode === "none" ? mode : "titles"); } catch (e) {}
  paintOmarchyChrome();
}

function paintOmarchyChrome() {
  const root = document.documentElement;
  const look = omarchyLook;
  const font = look && /^[A-Za-z0-9 ._-]{1,80}$/.test(look.font || "") ? `"${look.font}", ui-monospace, monospace` : "";
  const mode = omarchyFontMode();
  if (look && savedTheme() === "omarchy" && font && mode === "titles") root.style.setProperty("--title-font", font);
  else root.style.removeProperty("--title-font");
  if (look && savedTheme() === "omarchy") {
    if (font && mode === "all") root.style.setProperty("--font", font);
    else root.style.removeProperty("--font");
    root.style.setProperty("--r-max", Math.max(0, Math.min(24, Math.round(Number(look.rounding) || 0))) + "px");
  } else {
    root.style.removeProperty("--font");
    root.style.removeProperty("--r-max");
  }
}

function paintOmarchyColours() {
  const vars = omarchyVars(omarchyLook);
  if (!vars) return;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
  root.dataset.theme = omarchyLook.mode === "light" ? "light" : "dark";
  root.dataset.look = "omarchy";
  try {
    localStorage.setItem("mailroom-omarchy-vars", JSON.stringify(vars));
    localStorage.setItem("mailroom-omarchy-mode", root.dataset.theme);
  } catch (e) {}
}

function savedTheme() {
  try { return localStorage.getItem("mailroom-theme") || ""; } catch (e) { return ""; }
}

// Called at start and by the backend whenever the theme, the monospace font
// or Hyprland's corners change.
function applyOmarchyLook(look) {
  if (!look || typeof look !== "object" || !omarchyVars(look)) return;
  const first = !omarchyLook;
  omarchyLook = look;
  const root = document.documentElement;
  root.dataset.omarchy = "1";
  // The first time Mailroom meets Omarchy, it follows the theme; after that
  // the theme menu decides.
  let adopted = true;
  try { adopted = localStorage.getItem("mailroom-omarchy-adopted") === "1"; } catch (e) {}
  if (!adopted && !sideWindow) {
    try { localStorage.setItem("mailroom-omarchy-adopted", "1"); } catch (e) {}
    if (savedTheme() !== "omarchy") {
      try { localStorage.setItem("mailroom-theme", "omarchy"); } catch (e) {}
      toast("Following your Omarchy theme · change it in Settings > Appearance", { error: false });
    }
  }
  if (savedTheme() === "omarchy") paintOmarchyColours();
  paintOmarchyChrome();
  syncThemeControl();
  if (!first) refreshSignatures();
  if (view === "settings") renderFolders();
  if (view === "settings" && (settingsPage === "omarchy" || settingsPage === "appearance")) renderSettings();
  reportUnread(true);
}

async function initOmarchy() {
  if (!inDesktop()) return;
  let look = null;
  try { look = await tauriInvoke("omarchy_look"); } catch (e) { look = null; }
  if (look && typeof look === "object") {
    applyOmarchyLook(look);
    return;
  }
  // Not Omarchy (any more): drop colours the page head painted from cache.
  if (document.documentElement.dataset.look === "omarchy") {
    clearOmarchyColours();
    document.documentElement.dataset.theme = "dark";
    syncThemeControl();
  }
}

function renderOmarchySettings(body) {
  if (!omarchyLook) {
    body.innerHTML = `<p class="field-hint">These settings are for Omarchy.</p>`;
    return;
  }
  const following = themeChoice() === "omarchy";
  const theme = esc(String(omarchyLook.theme || "Omarchy"));
  body.innerHTML = `
    <section class="omarchy-settings">
      <div class="omarchy-card">
        <h3>Theme</h3>
        <p class="field-hint">Following ${theme}, Mailroom takes its colours and window corners, and changes when the theme does. Text is lifted where the theme is soft, so it reads as clearly as Mailroom's own. Mailroom's own keeps Mailroom's colours, font and corners.</p>
        <div class="seg" role="group" aria-label="Colours">
          <button type="button" id="omarchy-theme-follow" aria-pressed="${following}">${theme}</button>
          <button type="button" id="omarchy-theme-own" aria-pressed="${!following}">Mailroom's own</button>
        </div>
      </div>
      <div class="omarchy-card">
        <h3>Monospace font</h3>
        <div class="seg" role="group" aria-label="Where Omarchy's monospace font goes">
          <button type="button" data-omarchy-font="titles" aria-pressed="${omarchyFontMode() === "titles"}">Titles</button>
          <button type="button" data-omarchy-font="all" aria-pressed="${omarchyFontMode() === "all"}">Everywhere</button>
          <button type="button" data-omarchy-font="none" aria-pressed="${omarchyFontMode() === "none"}">Nowhere</button>
        </div>
        <p class="field-hint">Titles keeps Omarchy's monospace for headings and uses Mailroom's font for lists, folders and buttons, which read more easily. Messages keep a reading font either way.</p>${omarchyFontMode() === "all" ? `
        <label class="check-row"><input type="checkbox" id="omarchy-list-font"${listFont === "read" ? " checked" : ""}> Proportional font in the message list</label>` : ""}
      </div>
      <div class="omarchy-card">
        <h3>Mail app</h3>
        <div class="omarchy-state" id="omarchy-mail-state">Checking…</div>
        <p class="field-hint"><kbd>Super</kbd> <kbd>Shift</kbd> <kbd>E</kbd> opens Mailroom and <kbd>Super</kbd> <kbd>Shift</kbd> <kbd>Alt</kbd> <kbd>E</kbd> starts a new message, in place of HEY. Email links open a new message here. The keys are two lines Mailroom adds to ~/.config/hypr/bindings.lua.</p>
        <div class="dialog-actions">
          <button class="primary" type="button" id="omarchy-mail-on" hidden>Make Mailroom the mail app</button>
          <button class="ghost" type="button" id="omarchy-mail-off" hidden>Stop being the mail app</button>
        </div>
      </div>
      <div class="omarchy-card">
        <h3>Bar</h3>
        <div class="omarchy-state" id="omarchy-bar-state">Checking…</div>
        <p class="field-hint">An envelope in Omarchy's bar with your unread count. Click it to open Mailroom here, go to it on another workspace, or hide it when it is in front; right-click to check for new mail.</p>
        <div class="dialog-actions">
          <button class="primary" type="button" id="omarchy-bar-on" hidden>Add to the bar</button>
          <button class="ghost" type="button" id="omarchy-bar-off" hidden>Remove from the bar</button>
        </div>
      </div>
    </section>`;
  body.querySelector("#omarchy-theme-follow").onclick = () => { setTheme("omarchy"); renderSettings(); };
  const listFontBox = body.querySelector("#omarchy-list-font");
  if (listFontBox) listFontBox.onchange = () => setListFont(listFontBox.checked ? "read" : "chrome");
  body.querySelectorAll("[data-omarchy-font]").forEach(btn => { btn.onclick = () => { setOmarchyFontMode(btn.dataset.omarchyFont); renderSettings(); }; });
  body.querySelector("#omarchy-theme-own").onclick = () => { setTheme("dark"); renderSettings(); };
  const paint = (status) => {
    if (!document.body.contains(body.querySelector("#omarchy-mail-state"))) return;
    const mail = !!(status && status.mailto && status.keys);
    const partly = !!(status && (status.mailto || status.keys)) && !mail;
    const mailState = body.querySelector("#omarchy-mail-state");
    mailState.textContent = mail ? "Mailroom is the mail app" : partly ? "Partly set up" : "Not the mail app";
    mailState.classList.toggle("on", mail);
    body.querySelector("#omarchy-mail-on").hidden = mail;
    body.querySelector("#omarchy-mail-on").textContent = partly ? "Finish setting up" : "Make Mailroom the mail app";
    body.querySelector("#omarchy-mail-off").hidden = !(mail || partly);
    const bar = !!(status && status.barWidget);
    const barState = body.querySelector("#omarchy-bar-state");
    barState.textContent = bar ? "In the bar" : "Not in the bar";
    barState.classList.toggle("on", bar);
    body.querySelector("#omarchy-bar-on").hidden = bar;
    body.querySelector("#omarchy-bar-off").hidden = !bar;
  };
  const act = (selector, command, done) => {
    const btn = body.querySelector(selector);
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const status = await tauriInvoke(command);
        paint(status);
        toast(done, { error: false });
        if (command === "add_bar_widget") reportUnread(true);
      } catch (err) {
        toast(String(err && err.message || err), { error: true });
      } finally {
        btn.disabled = false;
      }
    };
  };
  act("#omarchy-mail-on", "make_mail_app", "Mailroom is now the mail app");
  act("#omarchy-mail-off", "stop_mail_app", "Mailroom is no longer the mail app");
  act("#omarchy-bar-on", "add_bar_widget", "Added to the bar");
  act("#omarchy-bar-off", "remove_bar_widget", "Removed from the bar");
  Promise.resolve(tauriInvoke("mail_app_status")).then(paint).catch(() => paint(null));
}

// Message list: Comfortable shows a preview line and the first attachment;
// Compact is two lines a message, with a paperclip for attachments.
const LIST_DENSITIES = ["compact", "comfortable", "roomy"];
let listDensity = (() => { try { const saved = localStorage.getItem("mailroom-list-density"); return LIST_DENSITIES.includes(saved) ? saved : "comfortable"; } catch (e) { return "comfortable"; } })();

// ---- Zoom: the whole app larger or smaller, every window alike (#236) ----
// The app applies it (set_zoom in lib.rs), to windows opened later as well.
// Mailroom in a browser leaves zoom, and its keys, to the browser.
const ZOOMS = [80, 90, 100, 110, 125, 150, 175, 200];
const canZoom = !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);

// Read each time: another window may have changed it.
function savedZoom() {
  try {
    const saved = Number(localStorage.getItem("mailroom-zoom"));
    return ZOOMS.includes(saved) ? saved : 100;
  } catch (e) { return 100; }
}

function setZoom(percent) {
  try { localStorage.setItem("mailroom-zoom", String(percent)); } catch (e) {}
  tauriInvoke("set_zoom", { percent }).catch(() => {});
  paintZoomChoice();
  toast("Zoom " + percent + "%", percent === 100 ? { error: false } : { error: false, label: "Reset", run: () => setZoom(100) });
}

function stepZoom(dir) {
  const at = ZOOMS.indexOf(savedZoom()) + dir;
  setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, at))]);
}

function paintZoomChoice() {
  const select = document.getElementById("app-zoom");
  if (select) select.value = String(savedZoom());
}

const SEND_DELAY_DEFAULT = 10;
const SEND_DELAY_MAX = 120;
let sendDelay = loadSendDelay();

function loadSendDelay() {
  try {
    const raw = localStorage.getItem("mailroom-send-delay");
    if (raw == null || raw === "") return SEND_DELAY_DEFAULT;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > SEND_DELAY_MAX) return SEND_DELAY_DEFAULT;
    return n;
  } catch (e) {
    return SEND_DELAY_DEFAULT;
  }
}

function sendDelayError(value) {
  const text = String(value == null ? "" : value).trim();
  if (!text) return "Enter a number of seconds.";
  if (!/^\d+$/.test(text)) return "Enter a whole number from 0 to 120.";
  const n = Number(text);
  if (n > SEND_DELAY_MAX) return "Enter a whole number from 0 to 120.";
  return "";
}

function rememberSendDelay(seconds) {
  sendDelay = seconds;
  try { localStorage.setItem("mailroom-send-delay", String(seconds)); } catch (e) {}
}

function delayPhrase(seconds) {
  return seconds === 1 ? "1 second" : seconds + " seconds";
}

const MAIL_SYNC_DEFAULT = 365;
const CAL_SYNC_BACK_DEFAULT = 183;
const CAL_SYNC_AHEAD_DEFAULT = 365;
const SYNC_DAYS_MAX = 3650;

function loadSyncDays(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > SYNC_DAYS_MAX) return fallback;
    return n;
  } catch (e) {
    return fallback;
  }
}

let mailSyncDays = loadSyncDays("mailroom-mail-sync-days", MAIL_SYNC_DEFAULT);
let calSyncBack = loadSyncDays("mailroom-cal-sync-back", CAL_SYNC_BACK_DEFAULT);
let calSyncAhead = loadSyncDays("mailroom-cal-sync-ahead", CAL_SYNC_AHEAD_DEFAULT);

function syncDaysError(value) {
  const text = String(value == null ? "" : value).trim();
  if (!/^\d+$/.test(text)) return "Enter a whole number from 1 to 3650.";
  const n = Number(text);
  if (n < 1 || n > SYNC_DAYS_MAX) return "Enter a whole number from 1 to 3650.";
  return "";
}

function syncSinceIso(days) {
  const count = Number.isInteger(days) ? days : mailSyncDays;
  const today = todayDate();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  start.setDate(start.getDate() - count);
  return start.toISOString();
}

function rememberSyncWindow(mailDays, backDays, aheadDays) {
  mailSyncDays = mailDays;
  calSyncBack = backDays;
  calSyncAhead = aheadDays;
  try {
    localStorage.setItem("mailroom-mail-sync-days", String(mailDays));
    localStorage.setItem("mailroom-cal-sync-back", String(backDays));
    localStorage.setItem("mailroom-cal-sync-ahead", String(aheadDays));
  } catch (e) {}
  folderSyncToken += 1;
  calendarSyncToken += 1;
  loadedLiveFolders.clear();
  folderPage.clear();
  searchFoldersLoaded.clear();
  calendarSynced.clear();
  searchPrimed = false;
  invalidateSearchHits();
  if (!inDesktop()) return;
  if (view === "mail") {
    if (account === "all") ensureUnifiedFolder(box);
    else ensureFolderMessages(account, box);
    if (searchActive()) ensureSearchCache();
  } else if (view === "calendar") refreshLiveCalendar();
}

// Settings > Appearance: the theme and every look-and-feel choice on one
// page (1.9.1, #133). The theme used to be a button in the title bar; the
// command bar (Ctrl+K, "Theme: …") still has it too.
function themeNames() {
  const names = { system: "System", light: "Light", dark: "Dark" };
  if (omarchyLook) names.omarchy = "Omarchy (" + String(omarchyLook.theme || "theme").slice(0, 40) + ")";
  return names;
}

function renderAppearanceSettings(body) {
  const theme = themeChoice();
  body.innerHTML = `
    <section class="notify-setting">
      <h2>Theme</h2>
      <label class="field">Colours
        <select id="theme-choice">
          ${Object.entries(themeNames()).map(([value, name]) => `<option value="${value}"${value === theme ? " selected" : ""}>${esc(name)}</option>`).join("")}
        </select>
        <span class="field-hint">System follows your desktop's light or dark setting.${omarchyLook ? " Omarchy follows the Omarchy theme, its font and its corners, as the theme changes." : ""} Also in the command bar (Ctrl+K).</span>
      </label>
    </section>
    ${canZoom ? `<section class="notify-setting">
      <h2>Zoom</h2>
      <label class="field">Size of everything
        <select id="app-zoom">
          ${ZOOMS.map(z => `<option value="${z}"${z === savedZoom() ? " selected" : ""}>${z}%</option>`).join("")}
        </select>
        <span class="field-hint">For every Mailroom window. Ctrl+= and Ctrl+- change it from anywhere, and Ctrl+0 goes back to 100%.</span>
      </label>
    </section>` : ""}
    <section class="notify-setting">
      <h2>Folder list</h2>
      <label class="field">Show
        <select id="folder-list">
          <option value="short"${folderList === "short" ? " selected" : ""}>Short: folders with something in them</option>
          <option value="full"${folderList === "full" ? " selected" : ""}>Full: every folder, as in Outlook</option>
        </select>
        <span class="field-hint">Short always keeps Inbox, Drafts, Sent and Outbox, plus the folder you are in and folders with unread mail. The rest are one click away under More folders.</span>
      </label>
    </section>
    <section class="notify-setting">
      <h2>Message list</h2>
      <label class="field">Density
        <select id="list-density">
          <option value="comfortable"${listDensity === "comfortable" ? " selected" : ""}>Comfortable</option>
          <option value="compact"${listDensity === "compact" ? " selected" : ""}>Compact</option>
          <option value="roomy"${listDensity === "roomy" ? " selected" : ""}>Roomy</option>
        </select>
        <span class="field-hint">Compact shows two lines a message and a paperclip for attachments, so about twice as many fit. Roomy gives each message more air, for a large or touch screen.</span>
      </label>
      <label class="field">Preview text
        <select id="list-preview">
          <option value="none"${listPreview === "none" ? " selected" : ""}>None</option>
          <option value="1"${listPreview === "1" ? " selected" : ""}>1 line</option>
          <option value="2"${listPreview === "2" ? " selected" : ""}>2 lines</option>
        </select>
        <span class="field-hint">The start of each message under its subject. Compact never shows it.</span>
      </label>
    </section>
    <section class="notify-setting">
      <h2>Reading text</h2>
      <label class="field">Size
        <select id="read-size">
          <option value="comfortable"${readSize === "comfortable" ? " selected" : ""}>Comfortable</option>
          <option value="compact"${readSize === "compact" ? " selected" : ""}>Compact</option>
        </select>
        <span class="field-hint">Compact shows mail text at 14 px, close to Outlook, so more fits on screen.</span>
      </label>
    </section>
  `;
  const themeSelect = body.querySelector("#theme-choice");
  themeSelect.onchange = () => setTheme(themeSelect.value);
  const zoomSelect = body.querySelector("#app-zoom");
  if (zoomSelect) zoomSelect.onchange = () => setZoom(Number(zoomSelect.value));
  const folderListSelect = body.querySelector("#folder-list");
  folderListSelect.onchange = () => {
    folderList = folderListSelect.value === "full" ? "full" : "short";
    try { localStorage.setItem("mailroom-folder-list", folderList); } catch (e) {}
    toast(folderList === "full" ? "Full folder list" : "Short folder list", { error: false });
  };
  const densitySelect = body.querySelector("#list-density");
  densitySelect.onchange = () => {
    listDensity = LIST_DENSITIES.includes(densitySelect.value) ? densitySelect.value : "comfortable";
    document.body.dataset.listDensity = listDensity;
    try { localStorage.setItem("mailroom-list-density", listDensity); } catch (e) {}
    toast(listDensity === "compact" ? "Compact message list" : listDensity === "roomy" ? "Roomy message list" : "Comfortable message list", { error: false });
  };
  const previewSelect = body.querySelector("#list-preview");
  previewSelect.onchange = () => {
    listPreview = previewSelect.value === "none" || previewSelect.value === "2" ? previewSelect.value : "1";
    document.body.dataset.listPreview = listPreview;
    try { localStorage.setItem("mailroom-list-preview", listPreview); } catch (e) {}
    toast(listPreview === "none" ? "No preview text" : listPreview === "2" ? "Two lines of preview text" : "One line of preview text", { error: false });
  };
  const readSelect = body.querySelector("#read-size");
  readSelect.onchange = () => {
    readSize = readSelect.value === "compact" ? "compact" : "comfortable";
    document.body.dataset.readSize = readSize;
    try { localStorage.setItem("mailroom-read-size", readSize); } catch (e) {}
    toast(readSize === "compact" ? "Compact reading text" : "Comfortable reading text", { error: false });
  };
}

function renderMailSettings(body) {
  body.innerHTML = `
    <p class="field-hint">After Send, the message waits in Outbox. Undo brings it back as a draft. When the delay ends, it is sent and filed in Sent. Set this to 0 to send straight away. The delay stays on this computer.</p>
    <form id="send-delay-form">
      <label class="field">Send delay
        <span class="client-id-row">
          <input id="send-delay" name="delay" inputmode="numeric" aria-label="Send delay in seconds" autocomplete="off" spellcheck="false" value="${sendDelay}">
          <button class="ghost" type="submit" id="save-send-delay">Save</button>
        </span>
        <span class="field-hint">Seconds.</span>
      </label>
      <p class="form-error" id="send-delay-error" hidden></p>
    </form>
    <section class="notify-setting">
      <h2>Meeting invites</h2>
      <label class="check-row"><input type="checkbox" id="tidy-invites"${tidyInvites ? " checked" : ""}> After answering an invite, move it to Deleted Items</label>
      <p class="field-hint">As Outlook does. The meeting stays on your calendar.</p>
    </section>
    <section class="notify-setting">
      <h2>Mark as read</h2>
      <label class="field">Mark a message as read
        <select id="mark-read-when">
          <option value="open"${markReadWhen === "open" ? " selected" : ""}>When it opens in the reading pane</option>
          <option value="delay"${markReadWhen === "delay" ? " selected" : ""}>After it has been open for 5 seconds</option>
          <option value="leave"${markReadWhen === "leave" ? " selected" : ""}>When I move to another message</option>
          <option value="never"${markReadWhen === "never" ? " selected" : ""}>Never: only when I mark it</option>
        </select>
        <span class="field-hint">As in Outlook. Opening a message in its own window always marks it read. Ctrl+Q marks read whatever this says.</span>
      </label>
    </section>
    <section class="notify-setting">
      <h2>Focused Inbox</h2>
      <label class="check-row"><input type="checkbox" id="focused-on"${focusedInbox ? " checked" : ""}> Sort my Inbox into Focused and Other</label>
      <p class="field-hint">Microsoft sorts it, as in Outlook; for a Google account, Other is Gmail's Promotions, Social, Updates and Forums tabs. New-mail alerts are for Focused only.</p>
    </section>
    <section class="notify-setting">
      <h2>Pasting</h2>
      <label class="field">Paste into a message
        <select id="paste-way">${Object.entries(PASTE_WAYS).map(([key, name]) => `<option value="${key}"${key === pasteWay ? " selected" : ""}>${name}</option>`).join("")}</select>
        <span class="field-hint">Merge keeps bold, links and lists and uses the message's own font. Markdown turns into formatting, unless you keep text only. The button that appears after a paste changes that one, and Ctrl+Shift+V always pastes text only.</span>
      </label>
    </section>
    <section class="notify-setting" id="spelling-setting">
      <h2>Spelling</h2>
      <label class="check-row"><input type="checkbox" id="spell-on"${spellingPref().enabled ? " checked" : ""}> Check spelling as I type</label>
      <label class="check-row"><input type="checkbox" id="spell-send"${spellingPref().beforeSend ? " checked" : ""}> Check spelling before sending</label>
      <label class="field">Language
        <select id="spell-lang" aria-label="Spelling language"><option>Loading…</option></select>
      </label>
      <p class="field-hint" id="spell-note">Right-click a word underlined in red to choose a correction.</p>
    </section>
    <section class="notify-setting">
      <h2>New mail</h2>
      <label class="field">Check for new mail
        <select id="poll-minutes">${POLL_CHOICES.map(n => `<option value="${n}"${n === pollMinutes ? " selected" : ""}>${pollLabel(n)}</option>`).join("")}</select>
        <span class="field-hint">While Mailroom is open. The refresh button above the message list, or F5, checks straight away.</span>
      </label>
      <label class="check-row"><input type="checkbox" id="notify-new-mail"${notifyNewMail ? " checked" : ""}> Show a desktop notification for new mail in the Inbox</label>
      <p class="field-hint">Notifications appear only when the window is not in front.</p>
      ${quietSettingHtml()}
    </section>
    <section class="notify-setting" id="alert-setting">
      <h2>Always alert me for</h2>
      <p class="field-hint">Mail from these senders, or with these words in the subject, always gets its own notification: in any folder, even one a rule moved it to; in Other; and even with the notification above off. Not Junk, Deleted, Sent or Drafts.</p>
      <div class="alert-list" id="alert-list"></div>
      <form class="alert-add" id="alert-add">
        <select name="kind" aria-label="Kind"><option value="sender">From</option><option value="words">Subject has</option>${Object.values(accounts).some(a => a.provider !== "google") ? `<option value="mentions">Mail that mentions me</option>` : ""}</select>
        <input name="value" autocomplete="off" spellcheck="false" aria-label="Sender or words" placeholder="name@example.com, or @example.com">
        <select name="account" aria-label="Account"${Object.keys(accounts).length > 1 ? "" : " hidden"}><option value="">All accounts</option>${Object.entries(accounts).map(([id, a]) => `<option value="${esc(id)}">${esc(a.name || a.email)}</option>`).join("")}</select>
        <button class="ghost" type="submit">Add</button>
      </form>
      <p class="form-error" id="alert-error" hidden></p>
    </section>
    <section class="sync-window">
      <h2>Sync</h2>
      <p class="field-hint">How much is kept on this computer. Search deeper still finds older mail on the server.</p>
      <form id="sync-window-form">
        <label class="field">Mail to keep
          <input id="mail-sync-days" name="mailDays" inputmode="numeric" aria-label="Days of mail to keep" autocomplete="off" spellcheck="false" value="${mailSyncDays}">
          <span class="field-hint">Days of mail. 365 is a year. A busy folder keeps its newest 1,000 messages.</span>
        </label>
        <label class="field">Calendar back
          <input id="cal-sync-back" name="calBack" inputmode="numeric" aria-label="Days of past calendar to keep" autocomplete="off" spellcheck="false" value="${calSyncBack}">
          <span class="field-hint">Days of past events.</span>
        </label>
        <label class="field">Calendar ahead
          <span class="client-id-row">
            <input id="cal-sync-ahead" name="calAhead" inputmode="numeric" aria-label="Days of future calendar to keep" autocomplete="off" spellcheck="false" value="${calSyncAhead}">
            <button class="ghost" type="submit" id="save-sync-window">Save</button>
          </span>
          <span class="field-hint">Days of future events.</span>
        </label>
        <p class="form-error" id="sync-window-error" hidden></p>
      </form>
    </section>
  `;
  bindSpellingSetting(body);
  const focusBox = body.querySelector("#focused-on");
  if (focusBox) focusBox.onchange = () => {
    focusedInbox = focusBox.checked;
    try { localStorage.setItem("mailroom-focused", focusedInbox ? "on" : "off"); } catch (e) {}
    focusTab = "focused";
  };
  const markReadSelect = body.querySelector("#mark-read-when");
  markReadSelect.onchange = () => {
    markReadWhen = MARK_READ_CHOICES.includes(markReadSelect.value) ? markReadSelect.value : "open";
    if (pendingRead) { clearTimeout(pendingRead.timer); pendingRead = null; }
    try { localStorage.setItem("mailroom-mark-read", markReadWhen); } catch (e) {}
  };
  const pasteSelect = body.querySelector("#paste-way");
  pasteSelect.onchange = () => {
    pasteWay = PASTE_WAYS[pasteSelect.value] ? pasteSelect.value : "merge";
    try { localStorage.setItem("mailroom-paste", pasteWay); } catch (e) {}
  };
  const tidyBox = body.querySelector("#tidy-invites");
  tidyBox.onchange = () => {
    tidyInvites = tidyBox.checked;
    try { localStorage.setItem("mailroom-tidy-invites", tidyInvites ? "on" : "off"); } catch (e) {}
  };
  const pollSelect = body.querySelector("#poll-minutes");
  pollSelect.onchange = () => {
    pollMinutes = Number(pollSelect.value);
    try { localStorage.setItem("mailroom-poll-minutes", String(pollMinutes)); } catch (e) {}
    if (inDesktop() && !sideWindow) armMailPolling();
    toast(pollLabel(pollMinutes), { error: false });
  };
  bindAlertSetting(body);
  bindQuietSetting(body);
  const notifyBox = body.querySelector("#notify-new-mail");
  notifyBox.onchange = () => {
    notifyNewMail = notifyBox.checked;
    try { localStorage.setItem("mailroom-notify", notifyNewMail ? "on" : "off"); } catch (e) {}
    toast(notifyNewMail ? "Notifications on" : "Notifications off", { error: false });
  };
  const input = body.querySelector("#send-delay");
  const button = body.querySelector("#save-send-delay");
  const note = body.querySelector("#send-delay-error");
  function paint() {
    const same = input.value.trim() === String(sendDelay) && !sendDelayError(input.value);
    button.disabled = same;
    button.textContent = same ? "Saved" : "Save";
  }
  input.addEventListener("input", () => {
    note.hidden = true;
    paint();
  });
  paint();
  body.querySelector("#send-delay-form").onsubmit = (e) => {
    e.preventDefault();
    const problem = sendDelayError(input.value);
    if (problem) {
      note.hidden = false;
      note.textContent = problem;
      button.disabled = false;
      button.textContent = "Save";
      return;
    }
    rememberSendDelay(Number(input.value.trim()));
    input.value = String(sendDelay);
    note.hidden = true;
    paint();
    toast("Send delay saved", { error: false });
  };
  const mailDays = body.querySelector("#mail-sync-days");
  const backDays = body.querySelector("#cal-sync-back");
  const aheadDays = body.querySelector("#cal-sync-ahead");
  const saveWindow = body.querySelector("#save-sync-window");
  const windowNote = body.querySelector("#sync-window-error");
  function paintWindow() {
    const mail = syncDaysError(mailDays.value) ? null : Number(mailDays.value.trim());
    const back = syncDaysError(backDays.value) ? null : Number(backDays.value.trim());
    const ahead = syncDaysError(aheadDays.value) ? null : Number(aheadDays.value.trim());
    const same = mail === mailSyncDays && back === calSyncBack && ahead === calSyncAhead;
    saveWindow.disabled = same;
    saveWindow.textContent = same ? "Saved" : "Save";
  }
  [mailDays, backDays, aheadDays].forEach(field => {
    field.addEventListener("input", () => {
      windowNote.hidden = true;
      paintWindow();
    });
  });
  paintWindow();
  body.querySelector("#sync-window-form").onsubmit = (e) => {
    e.preventDefault();
    const problem = syncDaysError(mailDays.value) || syncDaysError(backDays.value) || syncDaysError(aheadDays.value);
    if (problem) {
      windowNote.hidden = false;
      windowNote.textContent = problem;
      saveWindow.disabled = false;
      saveWindow.textContent = "Save";
      return;
    }
    rememberSyncWindow(Number(mailDays.value.trim()), Number(backDays.value.trim()), Number(aheadDays.value.trim()));
    mailDays.value = String(mailSyncDays);
    backDays.value = String(calSyncBack);
    aheadDays.value = String(calSyncAhead);
    windowNote.hidden = true;
    paintWindow();
    toast("Sync window saved", { error: false });
  };
}

function renderSafeSenders(body) {
  const fixed = accountSafeSenders();
  const provided = providerSafeSenders();
  const shared = publicAccountDomains();
  const providerMeta = entry => entry === "@gmail.com" ? "Google. Safe while you have a Google account here." : "Microsoft. Safe while you have a Microsoft account here.";
  const rows = fixed.map(entry => `
    <div class="acct-card" data-account-sender="${esc(entry)}">
      <span class="acct-copy"><span class="who">${esc(String(entry).replace(/^@/, ""))}</span><span class="meta">${provided.includes(entry) ? providerMeta(entry) : "Your account. Always safe."}</span></span>
    </div>`).join("") + safeSenders.filter(entry => !fixed.includes(entry)).map(entry => `
    <div class="acct-card">
      <span class="acct-copy"><span class="who">${esc(String(entry).replace(/^@/, ""))}</span></span>
      <button class="ghost" type="button" data-remove-sender="${esc(entry)}">Remove</button>
    </div>`).join("");
  const sharedList = shared.length > 1 ? shared.slice(0, -1).join(", ") + " and " + shared[shared.length - 1] : shared[0] || "";
  const sharedNote = shared.length
    ? `<p class="field-hint" id="safe-sender-shared">${shared.length > 1 ? "Your own addresses at " + esc(sharedList) + " are" : "Your own address at " + esc(sharedList) + " is"} always safe. Other senders there are not, as anyone can have an address there.</p>`
    : "";
  const pictures = remotePictureMode();
  body.innerHTML = `
    <fieldset class="picture-choice">
      <legend>Pictures in messages</legend>
      <label><input type="radio" name="remote-pictures" value="never"${pictures === "never" ? " checked" : ""}> Never</label>
      <label><input type="radio" name="remote-pictures" value="safe"${pictures === "safe" ? " checked" : ""}> Safe senders only</label>
      <label><input type="radio" name="remote-pictures" value="always"${pictures === "always" ? " checked" : ""}> Always</label>
      <p class="field-hint">This computer only. A message can still show its pictures once.</p>
    </fieldset>
    <p class="field-hint">Remote content downloads automatically for these domains, once your mail provider has confirmed the message really came from there. Your accounts' domains are always on the list.</p>
    ${sharedNote}
    <form id="safe-sender-form" class="stack-row">
      <input id="safe-sender-input" name="sender" aria-label="Safe sender domain" placeholder="anthropic.com" autocomplete="off" spellcheck="false">
      <button class="primary" type="submit">Add</button>
    </form>
    <p class="form-error" id="safe-sender-error" hidden></p>
    ${rows ? `<div class="acct-cards">${rows}</div>` : `<p class="empty-accounts">No safe senders.</p>`}
  `;
  body.querySelectorAll("[name=remote-pictures]").forEach(input => {
    input.onchange = () => { if (input.checked) setRemotePictureMode(input.value); };
  });
  body.querySelector("#safe-sender-form").onsubmit = (ev) => {
    ev.preventDefault();
    const input = body.querySelector("#safe-sender-input");
    const key = input.value.trim().toLowerCase();
    const note = body.querySelector("#safe-sender-error");
    const stored = safeSenderKey(key);
    if (!addSafeSender(key)) {
      note.hidden = false;
      const providerOnly = stored && providerSafeSenders().includes(stored) && ![...ownAddresses()].some(address => "@" + organisationalDomain(address) === stored);
      note.textContent = providerOnly ? "That is your mail provider, so it is safe while that account is here."
        : stored && accountSafeSenders().includes(stored) ? "That is one of your accounts, so it is always safe."
        : stored && safeSenders.includes(stored) ? "That domain is already listed." : "Enter a domain like anthropic.com.";
      return;
    }
    render();
  };
  body.querySelectorAll("[data-remove-sender]").forEach(btn => {
    btn.onclick = () => {
      removeSafeSender(btn.dataset.removeSender);
      render();
    };
  });
}

function paintAppVersion(version) {
  const text = String(version || "").trim();
  if (text) appVersion = text;
  const brand = document.getElementById("app-version");
  if (brand) brand.textContent = appVersion;
  const settings = document.getElementById("settings-version");
  if (settings) settings.textContent = appVersion;
}

async function loadAppVersion() {
  paintAppVersion(APP_VERSION);
  if (!inDesktop()) return;
  try {
    const version = await tauriInvoke("plugin:app|version");
    if (version) paintAppVersion(version);
  } catch (e) {}
}
