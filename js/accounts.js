// Accounts: adding, changing and removing them, signing in, and the banner
// that asks for it again, moved from app.js (#212). It loads before app.js.

function savedAccountRecords() {
  try {
    const parsed = JSON.parse(localStorage.getItem("mailroom-accounts") || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function rememberAccount(id) {
  if (!inDesktop() || !accounts[id] || isSampleEmail(accounts[id].email)) return;
  const acct = accounts[id];
  const email = String(acct.email || "").toLowerCase();
  const rows = savedAccountRecords().filter(item => item.id !== id && String(item.email || "").toLowerCase() !== email);
  rows.push({
    id,
    name: acct.name,
    email: acct.email,
    yourName: personName(acct),
    cls: acct.cls,
    emails: acct.emails,
    calendars: acct.calendars,
    provider: acct.provider === "google" ? "google" : "microsoft",
    profile: acct.profile === "personal" || acct.profile === "work" ? acct.profile : "",
    aliases: aliasList(acct)
  });
  localStorage.setItem("mailroom-accounts", JSON.stringify(rows));
}

function forgetAccount(id, email) {
  if (!inDesktop()) return;
  const address = String(email || "").toLowerCase();
  const rows = savedAccountRecords().filter(item => item.id !== id && String(item.email || "").toLowerCase() !== address);
  localStorage.setItem("mailroom-accounts", JSON.stringify(rows));
}

function installAccount(record) {
  if (!record || !record.id || accounts[record.id] || isSampleEmail(record.email)) return;
  const cls = record.cls || "work";
  accounts[record.id] = {
    name: record.name || "Account",
    email: record.email || "",
    cls,
    yourName: personName(record),
    emails: record.emails || [{ id: "mail-" + record.id, address: record.email || "" }],
    calendars: record.calendars || [{ id: "cal-" + record.id, name: "Calendar", cls }],
    provider: record.provider === "google" ? "google" : "microsoft",
    profile: record.profile === "personal" || record.profile === "work" ? record.profile : "",
    aliases: Array.isArray(record.aliases) ? record.aliases : []
  };
}

function nextAccountColor() {
  const used = new Set(Object.values(accounts).map(acct => acct.cls));
  const free = accountPalette.find(([cls]) => !used.has(cls));
  return free ? free[0] : "plum";
}

function accountIdFor(name) {
  let id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "account";
  const base = id;
  let n = 2;
  while (accounts[id]) {
    id = base + "-" + n;
    n += 1;
  }
  return id;
}

function syncAccountChoices() {
  const select = document.getElementById("search-account");
  if (!select) return;
  if (searchAccount && !accountInProfile(searchAccount)) searchAccount = "";
  const current = searchAccount;
  select.innerHTML = `<option value="">Any account</option>` + profileEntries().map(([id, acct]) =>
    `<option value="${esc(id)}"${id === current ? " selected" : ""}>${esc(acct.name)}</option>`
  ).join("");
}

function addAccount(fields) {
  const yourName = String(fields.yourName || "").trim();
  const email = String(fields.email || "").trim();
  let name = String(fields.name || "").trim();
  let cls = fields.cls;
  if (!yourName) return "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter an email address.";
  if (!name) name = email;
  if (emailInUse(email)) return "That email is already on an account.";
  if (!accountPalette.some(([id]) => id === cls)) cls = nextAccountColor();
  const id = accountIdFor(name);
  const emailId = "mail-" + id;
  const calId = "cal-" + id;
  accounts[id] = {
    name,
    email,
    cls,
    yourName,
    emails: [{ id: emailId, address: email }],
    calendars: [{ id: calId, name: "Calendar", cls }]
  };
  syncAccountChoices();
  return { id };
}

function dropWhere(list, id) {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].account === id) list.splice(i, 1);
  }
}

function removeAccount(id) {
  const acct = accounts[id];
  if (!acct) return;
  if (acct.signedIn) {
    authProblem = "";
    const job = tauriInvoke("sign_out", { email: acct.email });
    if (job && job.catch) job.catch(() => {});
  }
  consentAgain.delete(id);
  delete directorySync[id];
  forgetAccount(id, acct.email);
  (acct.calendars || []).forEach(cal => hiddenCal.delete(cal.id));
  hiddenCal.delete(id);
  delete accounts[id];
  collapsedSections.delete(id);
  [...collapsedFolders].forEach(key => {
    if (String(key).startsWith(id + "\n")) collapsedFolders.delete(key);
  });
  rememberMailCollapse();
  signatures = signatures.filter(item => item.account !== id);
  rememberSignatures();
  dropWhere(messages, id);
  // Its queued mail goes with it: a later account given the same id must
  // never send it.
  rememberOutbox();
  saveFollowUps(loadFollowUps().filter(item => item.account !== id));
  dropWhere(events, id);
  dropWhere(allday, id);
  dropWhere(contacts, id);
  favorites = favorites.filter(item => item.account !== id);
  rememberFavorites();
  if (folderPick === "fav" && account === id) folderPick = "folder";
  if (account === id) account = "all";
  if (contactAccount === id) contactAccount = "all";
  if (searchAccount === id) searchAccount = "";
  if (replyDraft && !messages.some(m => m.id === replyDraft.draftId || m.id === replyDraft.msgId)) replyDraft = null;
  const visible = conversations();
  if (!visible.some(c => c.messages.some(m => m.id === selected))) {
    selected = visible[0]?.latest.id || null;
    expanded.clear();
      folded.clear();
  }
  if (!contacts.some(c => c.id === selectedContact)) selectedContact = contacts[0]?.id || null;
  settleDefaults();
  rememberDefaults();
  syncAccountChoices();
  refreshAuthBanner();
  toast(acct.name + " removed", { error: false });
  render();
  if (!Object.keys(accounts).length) openAddAccountPopup();
}

function confirmRemoveAccount(id) {
  const acct = accounts[id];
  if (!acct) return;
  popRoot.innerHTML = `
    <div class="backdrop" id="backdrop"></div>
    <form class="dialog" id="remove-account">
      <h2>Remove ${esc(acct.name)}?</h2>
      <p class="dialog-note">Mail, calendars, and contacts on this account are removed with it.</p>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="cancel">Cancel</button>
        <button class="primary danger" type="submit">Remove</button>
      </div>
    </form>`;
  document.getElementById("backdrop").onclick = closePop;
  popRoot.querySelector("#cancel").onclick = closePop;
  document.getElementById("remove-account").onsubmit = (e) => {
    e.preventDefault();
    closePop();
    removeAccount(id);
  };
}

function renderAccountList(body) {
  const several = Object.keys(accounts).length > 1;
  const email = activeDefaultEmail();
  const calendar = activeDefaultCalendar();
  body.innerHTML = `
    <div class="acct-defaults client-id-block" id="client-id-block" hidden>
      <label class="acct-default" for="client-id">Client id</label>
      <span class="client-id-row">
        <input id="client-id" autocomplete="off" spellcheck="false" aria-label="Client id">
        <button class="ghost" type="button" id="save-client-id" disabled>Save</button>
      </span>
      <span class="field-hint">The Entra application id for this computer. Not a secret.</span>
      <p class="form-error" id="client-id-error" hidden></p>
    </div>
    <div class="acct-defaults client-id-block" id="google-client-block" hidden>
      <label class="acct-default" for="google-client-id">Google client</label>
      <span class="client-id-row">
        <input id="google-client-id" autocomplete="off" spellcheck="false" aria-label="Google client ID" placeholder="Client ID">
        <input id="google-client-secret" autocomplete="off" spellcheck="false" aria-label="Google client secret" placeholder="Client secret">
        <button class="ghost" type="button" id="save-google-client" disabled>Save</button>
      </span>
      <span class="field-hint">Google accounts sign in through your own OAuth client in Google Cloud, of the Desktop app type. Paste its client ID and secret, or paste the whole JSON file Google lets you download into the Client ID box.</span>
      <p class="form-error" id="google-client-error" hidden></p>
    </div>
    ${several ? `
      <div class="acct-defaults global-defaults">
        <label class="acct-default">Default email
          <select id="default-email">
            ${allEmails().map(row => `<option value="${esc(row.id)}"${email && row.id === email.id ? " selected" : ""}>${esc(row.acct.name)} · ${esc(row.address)}</option>`).join("")}
          </select>
          <span class="field-hint">Used for new mail.</span>
        </label>
        <label class="acct-default">Default calendar
          <select id="default-calendar">
            ${allCalendars().map(row => `<option value="${esc(row.id)}"${calendar && row.id === calendar.id ? " selected" : ""}>${esc(row.acct.name)} · ${esc(row.name)}</option>`).join("")}
          </select>
          <span class="field-hint">New events and invites go here.</span>
        </label>
        <div class="dialog-actions defaults-actions">
          <button class="ghost" type="button" id="defaults-discard" disabled>Discard</button>
          <button class="primary" type="button" id="defaults-save" disabled>Save</button>
        </div>
      </div>` : ""}
    <div class="settings-actions">
      <button class="primary" type="button" id="add-account-page">Add account</button>
    </div>
    <div class="acct-cards">
      ${Object.keys(accounts).length ? "" : `<p class="empty-accounts">No accounts.</p>`}
      ${Object.entries(accounts).map(([id, acct]) => `
        <div class="acct-card account-card">
          <button class="acct-open" type="button" data-open-account="${esc(id)}">
            <span class="dot ${acct.cls}" aria-hidden="true"></span>
            <span class="acct-copy">
              <span class="who">${esc(acct.name)}</span>
              <span class="meta">${esc(personName(acct))}</span>
              <span class="meta">${esc((acct.emails && acct.emails[0] && acct.emails[0].address) || acct.email || "")}</span>
            </span>
          </button>
          <div class="seg profile-seg" role="group" aria-label="Profile for ${esc(acct.name)}">
            <button type="button" data-account-profile="${esc(id)}" data-profile="work" aria-pressed="${accountProfile(id) === "work"}">Work</button>
            <button type="button" data-account-profile="${esc(id)}" data-profile="personal" aria-pressed="${accountProfile(id) === "personal"}">Personal</button>
          </div>
          <span class="acct-actions">
            ${accountNeedsSignIn(id) ? `<button class="primary" type="button" data-sign-in="${esc(id)}">Sign in</button>` : ""}
            <button class="ghost" type="button" data-remove="${esc(id)}">Remove</button>
          </span>
        </div>
      `).join("")}
    </div>`;
  body.querySelector("#add-account-page").onclick = () => { settingsPage = "add-account"; render(); };
  body.querySelectorAll("[data-open-account]").forEach(btn => {
    btn.onclick = () => openAccount(btn.dataset.openAccount);
  });
  body.querySelectorAll("[data-sign-in]").forEach(btn => {
    btn.onclick = () => signInAccount(btn.dataset.signIn);
  });
  body.querySelectorAll("[data-remove]").forEach(btn => {
    btn.onclick = () => confirmRemoveAccount(btn.dataset.remove);
  });
  body.querySelectorAll("[data-account-profile]").forEach(btn => {
    btn.onclick = () => setAccountProfile(btn.dataset.accountProfile, btn.dataset.profile);
  });
  const emailSelect = body.querySelector("#default-email");
  const calendarSelect = body.querySelector("#default-calendar");
  const saveDefaults = body.querySelector("#defaults-save");
  const discardDefaults = body.querySelector("#defaults-discard");
  if (emailSelect && calendarSelect && saveDefaults && discardDefaults) {
    const paintDefaults = () => {
      const dirty = emailSelect.value !== defaultEmailId || calendarSelect.value !== defaultCalendarId;
      saveDefaults.disabled = !dirty;
      discardDefaults.disabled = !dirty;
    };
    emailSelect.onchange = paintDefaults;
    calendarSelect.onchange = paintDefaults;
    discardDefaults.onclick = () => {
      emailSelect.value = defaultEmailId;
      calendarSelect.value = defaultCalendarId;
      paintDefaults();
    };
    saveDefaults.onclick = () => {
      defaultEmailId = emailSelect.value;
      defaultCalendarId = calendarSelect.value;
      settleDefaults();
      rememberDefaults();
      emailSelect.value = defaultEmailId;
      calendarSelect.value = defaultCalendarId;
      paintDefaults();
      toast("Defaults saved", { error: false });
    };
    paintDefaults();
  }
  bindClientId(body);
}

function bindGoogleClient(body) {
  const block = body.querySelector("#google-client-block");
  if (!block || !inDesktop()) return;
  block.hidden = false;
  const id = body.querySelector("#google-client-id");
  const secret = body.querySelector("#google-client-secret");
  const note = body.querySelector("#google-client-error");
  const button = body.querySelector("#save-google-client");
  let accepted = "";
  const paint = () => {
    const same = id.value.trim() === accepted && !secret.value.trim();
    button.disabled = same || !id.value.trim();
    button.textContent = same && accepted ? "Saved" : "Save";
  };
  id.addEventListener("input", paint);
  secret.addEventListener("input", paint);
  Promise.resolve(tauriInvoke("google_client_id")).then(saved => {
    if (!document.body.contains(id)) return;
    accepted = saved || "";
    id.value = accepted;
    paint();
  }).catch(() => {});
  button.onclick = async () => {
    note.hidden = true;
    button.disabled = true;
    try {
      accepted = await tauriInvoke("save_google_client", { id: id.value.trim(), secret: secret.value.trim() }) || id.value.trim();
      if (!document.body.contains(id)) return;
      id.value = accepted;
      secret.value = "";
      toast("Google client saved", { error: false });
    } catch (err) {
      if (!document.body.contains(note)) return;
      note.hidden = false;
      note.textContent = String(err && err.message || err);
    } finally {
      if (document.body.contains(button)) paint();
    }
  };
}

function bindClientId(body) {
  bindGoogleClient(body);
  const block = body.querySelector("#client-id-block");
  if (!block || !inDesktop()) return;
  block.hidden = false;
  const input = body.querySelector("#client-id");
  const note = body.querySelector("#client-id-error");
  const button = body.querySelector("#save-client-id");
  let accepted = "";
  function paintSave() {
    const same = input.value.trim() === accepted && accepted !== "";
    button.disabled = same;
    button.textContent = same ? "Saved" : "Save";
  }
  input.addEventListener("input", paintSave);
  const loaded = tauriInvoke("client_id");
  if (loaded && loaded.then) {
    loaded.then(id => {
      if (!document.body.contains(input)) return;
      accepted = id || "";
      input.value = accepted;
      paintSave();
    }).catch(() => { if (document.body.contains(button)) paintSave(); });
  }
  button.onclick = async () => {
    note.hidden = true;
    button.disabled = true;
    try {
      const saved = await tauriInvoke("save_client_id", { id: input.value.trim() });
      if (!document.body.contains(input)) return;
      accepted = saved || input.value.trim();
      input.value = accepted;
      if (authProblem === "Microsoft sign-in is not set up on this computer yet.") {
        authProblem = "";
        refreshAuthBanner();
      }
      toast("Client id saved", { error: false });
    } catch (err) {
      if (!document.body.contains(note)) return;
      note.hidden = false;
      note.textContent = String(err && err.message || err);
    } finally {
      if (document.body.contains(button)) paintSave();
    }
  };
}

function addAccountFormHtml() {
  const picked = nextAccountColor();
  return `
    <form class="add-account" id="add-account" novalidate data-provider="microsoft">
      <div class="field">Account type
        <div class="seg provider-seg" role="group" aria-label="Account type">
          <button type="button" data-provider="microsoft" aria-pressed="true">Microsoft 365 or Outlook.com</button>
          <button type="button" data-provider="google" aria-pressed="false">Google</button>
        </div>
      </div>
      <label class="field">Your name
        <input name="yourName" value="" autocomplete="name" placeholder="Your name">
        <span class="field-hint">The name on mail you send.</span>
      </label>
      <label class="field">Email address
        <input name="email" type="email" autocomplete="off">
      </label>
      <label class="field">Account name
        <input name="name" autocomplete="off">
        <span class="field-hint">Shown in the folder list. Leave this blank to use the email address.</span>
      </label>
      <div class="field">Colour
        <div class="swatches" role="radiogroup" aria-label="Colour">
          ${accountPalette.map(([cls, label]) => `
            <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === picked ? "true" : "false"}" aria-label="${label}" data-color="${cls}"></button>
          `).join("")}
        </div>
      </div>
      <p class="form-error" id="account-error" hidden></p>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="account-cancel">Cancel</button>
        <button class="primary" type="submit">Sign in</button>
      </div>
    </form>`;
}

function bindAddAccountForm(root, opts) {
  opts = opts || {};
  root.querySelectorAll(".swatch").forEach(btn => {
    btn.onclick = () => {
      root.querySelectorAll(".swatch").forEach(el => el.setAttribute("aria-checked", el === btn ? "true" : "false"));
    };
  });
  const cancel = root.querySelector("#account-cancel");
  if (cancel) cancel.onclick = () => {
    if (opts.onCancel) opts.onCancel();
    else { settingsPage = "accounts"; render(); }
  };
  const form = root.querySelector("#add-account");
  if (!form) return;
  // Sign-in needs your own app's client id: an Entra app for Microsoft, a
  // Google Cloud OAuth client for Google. On a new install, ask for it first,
  // in the same form.
  const offerClientStep = () => {
    if (!inDesktop()) return;
    const google = form.dataset.provider === "google";
    const existing = form.querySelector("#client-id-step");
    if (existing) existing.remove();
    Promise.resolve(tauriInvoke(google ? "google_client_id" : "client_id")).then(id => {
      if (String(id || "").trim() || form.querySelector("#client-id-step") || !document.body.contains(form)) return;
      if ((form.dataset.provider === "google") !== google) return;
      const anchor = form.querySelector(".provider-seg").closest(".field");
      anchor.insertAdjacentHTML("afterend", google ? `<div class="client-id-step" id="client-id-step" data-provider="google">
        <label class="field">Google client ID
          <input name="clientId" id="first-client-id" autocomplete="off" spellcheck="false" placeholder="1234-abc.apps.googleusercontent.com">
        </label>
        <label class="field">Client secret
          <input name="clientSecret" id="first-client-secret" autocomplete="off" spellcheck="false" placeholder="GOCSPX-…">
          <span class="field-hint">First, the one-time setup: Mailroom signs in through an OAuth client of the Desktop app kind that you make in Google Cloud, with the Gmail and Calendar APIs turned on. Paste its client ID and secret, or paste the whole downloaded JSON file into the first box. The <a href="https://github.com/jonspinks/mailroom/blob/main/docs/index.html#install" target="_blank" rel="noopener">About page</a> has the steps.</span>
        </label>
      </div>` : `<div class="client-id-step" id="client-id-step" data-provider="microsoft">
        <label class="field">Microsoft app (client) ID
          <input name="clientId" id="first-client-id" autocomplete="off" spellcheck="false" placeholder="00000000-0000-0000-0000-000000000000">
          <span class="field-hint">First, the one-time setup: Mailroom signs in through an app you register in Microsoft Entra, with no secret. Paste its Application (client) ID. The <a href="https://github.com/jonspinks/mailroom/blob/main/docs/index.html#install" target="_blank" rel="noopener">About page</a> has the steps.</span>
        </label>
      </div>`);
    }).catch(() => {});
  };
  form.querySelectorAll(".provider-seg [data-provider]").forEach(btn => {
    btn.onclick = () => {
      form.dataset.provider = btn.dataset.provider;
      form.querySelectorAll(".provider-seg [data-provider]").forEach(other => other.setAttribute("aria-pressed", other === btn ? "true" : "false"));
      offerClientStep();
    };
  });
  offerClientStep();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    const color = root.querySelector(".swatch[aria-checked='true']").dataset.color;
    const fields = {
      yourName: data.get("yourName"),
      name: data.get("name"),
      email: data.get("email"),
      cls: color
    };
    const note = root.querySelector("#account-error");
    const showError = (text) => {
      if (!note) return;
      note.hidden = false;
      note.textContent = text;
    };
    if (note) note.hidden = true;
    const desktop = !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
    if (!desktop) {
      const result = addAccount(fields);
      if (typeof result === "string") {
        showError(result);
        return;
      }
      toast("Account added", { error: false });
      if (opts.onAdded) opts.onAdded(result.id);
      else openAccount(result.id);
      return;
    }
    const yourName = String(fields.yourName || "").trim();
    const email = String(fields.email || "").trim();
    if (!yourName) { showError("Enter your name."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError("Enter an email address."); return; }
    if (emailInUse(email)) { showError("That email is already on an account."); return; }
    const provider = form.dataset.provider === "google" ? "google" : "microsoft";
    const step = form.querySelector("#client-id-step");
    if (step) {
      const raw = String(form.querySelector("#first-client-id").value || "").trim();
      if (!raw) { showError("Paste your app's client ID first."); form.querySelector("#first-client-id").focus(); return; }
      try {
        if (provider === "google") {
          const secret = String((form.querySelector("#first-client-secret") || {}).value || "").trim();
          await tauriInvoke("save_google_client", { id: raw, secret });
        } else {
          await tauriInvoke("save_client_id", { id: raw });
        }
      } catch (err) {
        showError(String(err && err.message || err || "That client ID could not be saved."));
        return;
      }
      step.remove();
    }
    const submit = e.target.querySelector("[type=submit]");
    submit.disabled = true;
    submit.textContent = provider === "google" ? "Waiting for Google…" : "Waiting for Microsoft…";
    try {
      const status = await tauriInvoke("sign_in", { loginHint: String(fields.email || "").trim(), provider });
      if (!status || !status.signedIn) throw new Error("The sign-in could not be saved on this computer.");
      // Sign-in is done; the first sync can take a while, so say so.
      submit.textContent = "Signed in. Loading your mail…";
      const signedEmail = (status && status.email) || fields.email;
      const inbox = await tauriInvoke("sync_inbox", { email: signedEmail, since: syncSinceIso() });
      const mailbox = (inbox && inbox.email) || signedEmail;
      const result = addAccount({ ...fields, email: mailbox });
      if (typeof result !== "string" && accounts[result.id]) {
        accounts[result.id].provider = provider;
        accounts[result.id].profile = provider === "google" ? "personal" : "work";
      }
      if (typeof result === "string") {
        authProblem = "";
        const job = tauriInvoke("sign_out", { email: mailbox });
        if (job && job.catch) job.catch(() => {});
        refreshAuthBanner();
        showError(result);
        return;
      }
      authProblem = "";
      accounts[result.id].signedIn = true;
      applySignIn(status);
      rememberAccount(result.id);
      refreshAuthBanner();
      fillAccountMail(result.id, inbox);
      await loadCachedDrafts(result.id);
      // The address book fills in behind; the mail is ready now.
      Promise.resolve(syncAccountDirectory(result.id, false)).catch(() => {});
      toast("Account added", { error: false });
      activeProfile = accountProfile(result.id);
      rememberActiveProfile();
      account = result.id;
      box = "inbox";
      folderPick = "folder";
      selected = messages.find(item => item.account === result.id)?.id || null;
      if (opts.onAdded) opts.onAdded(result.id);
      else setView("mail");
    } catch (err) {
      const message = String(err && err.message || err);
      if (Object.keys(accounts).length) {
        authProblem = message;
        refreshAuthBanner();
      }
      showError(message);
    } finally {
      if (document.body.contains(submit)) {
        submit.disabled = false;
        submit.textContent = "Sign in";
      }
    }
  };
}

function renderAddAccount(body) {
  body.innerHTML = addAccountFormHtml();
  bindAddAccountForm(body);
}

let addAccountKey = null;

function closeAddAccountPopup() {
  if (addAccountKey) document.removeEventListener("keydown", addAccountKey);
  addAccountKey = null;
  if (popRoot.querySelector("#add-account-popup")) closePop();
}

function openAddAccountPopup() {
  if (!inDesktop() || sideWindow || Object.keys(accounts).length) return;
  if (popRoot.querySelector("#add-account-popup")) return;
  if (addAccountKey) document.removeEventListener("keydown", addAccountKey);
  popRoot.innerHTML = `
    <div class="backdrop dim" id="backdrop"></div>
    <div class="dialog add-account-dialog" id="add-account-popup" role="dialog" aria-modal="true" aria-labelledby="add-account-title">
      <h2 id="add-account-title">Add an account</h2>
      ${addAccountFormHtml()}
    </div>`;
  addAccountKey = (ev) => {
    if (ev.key === "Escape") closeAddAccountPopup();
  };
  document.addEventListener("keydown", addAccountKey);
  document.getElementById("backdrop").onclick = closeAddAccountPopup;
  bindAddAccountForm(popRoot, {
    onCancel: closeAddAccountPopup,
    onAdded: () => {
      closeAddAccountPopup();
      setView("mail");
    }
  });
  const email = popRoot.querySelector("[name=email]");
  if (email) email.focus();
}

function openAccount(id) {
  if (!accounts[id]) {
    settingsPage = "accounts";
    render();
    return;
  }
  settingsAccountId = id;
  settingsPage = "account";
  render();
}

function accountDraft(acct) {
  return {
    yourName: acct.yourName || "",
    name: acct.name || "",
    cls: acct.cls,
    emailId: (acct.emails && acct.emails[0] && acct.emails[0].id) || "",
    email: (acct.emails && acct.emails[0] && acct.emails[0].address) || acct.email || "",
    calendars: (acct.calendars || []).map(cal => ({ id: cal.id, name: cal.name, cls: cal.cls }))
  };
}

function readAccountDraft(form) {
  const email = form.email;
  return {
    yourName: form.yourName.value,
    name: form.name.value,
    cls: form.querySelector("[data-account-colour] .swatch[aria-checked='true']").dataset.color,
    emailId: email.dataset.emailId,
    email: email.value,
    calendars: [...form.querySelectorAll("[data-cal-row]")].map(row => ({
      id: row.dataset.calId,
      name: row.querySelector("input").value,
      cls: row.querySelector(".swatch[aria-checked='true']").dataset.color
    }))
  };
}

function saveAccount(id, draft) {
  const acct = accounts[id];
  if (!acct) return "That account is gone.";
  const yourName = String(draft.yourName || "").trim();
  let name = String(draft.name || "").trim();
  if (!yourName) return "Enter your name.";
  if (!accountPalette.some(([cls]) => cls === draft.cls)) draft.cls = acct.cls;
  const address = String(draft.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return "Enter an email address.";
  if (!name) name = address;
  if (emailInUse(address, id)) return "That email is already on an account.";
  const emailId = draft.emailId || ((acct.emails[0] && acct.emails[0].id) || "mail-" + id);
  const calendars = (draft.calendars || []).map((cal, index) => {
    const previous = String(cal.id || "");
    const nextId = previous.startsWith("new-") ? "cal-" + id + "-" + Date.now() + "-" + index : previous;
    if (nextId !== previous && hiddenCal.has(previous)) {
      hiddenCal.delete(previous);
      hiddenCal.add(nextId);
    }
    return {
      id: nextId,
      name: String(cal.name || "").trim(),
      cls: calendarPalette.some(([cls]) => cls === cal.cls) ? cal.cls : nextCalendarColor(id),
      colourChosen: true
    };
  });
  if (!calendars.length) return "Add a calendar.";
  for (const cal of calendars) {
    if (!cal.name) return "Enter a calendar name.";
  }
  acct.yourName = yourName;
  acct.name = name;
  acct.cls = draft.cls;
  acct.emails = [{ id: emailId, address }];
  acct.calendars = calendars;
  settleDefaults();
  rememberDefaults();
  syncAccountChoices();
  rememberAccount(id);
  return "";
}

function renderAccountSettings(body, draft) {
  const acct = accounts[settingsAccountId];
  if (!acct) {
    settingsPage = "accounts";
    renderAccountList(body);
    return;
  }
  const current = draft || accountDraft(acct);
  const colour = accountPalette.some(([cls]) => cls === current.cls) ? current.cls : acct.cls;
  body.innerHTML = `
    <form class="add-account account-form" id="account-form">
      <label class="field">Your name
        <input name="yourName" value="${esc(current.yourName)}" autocomplete="name">
        <span class="field-hint">The name on mail you send.</span>
      </label>
      <label class="field">Email address
        <input name="email" type="email" data-email-id="${esc(current.emailId)}" value="${esc(current.email)}" autocomplete="off">
      </label>
      <label class="field">Account name
        <input name="name" value="${esc(current.name)}" autocomplete="off">
        <span class="field-hint">Shown in the folder list. Leave this blank to use the email address.</span>
      </label>
      <div class="field">Colour
        <div class="swatches" role="radiogroup" aria-label="Colour" data-account-colour>
          ${accountPalette.map(([cls, label]) => `
            <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === colour ? "true" : "false"}" aria-label="${label}" data-color="${cls}"></button>
          `).join("")}
        </div>
      </div>
      <h2>Calendars</h2>
      <p class="field-hint cal-hint">Hide a calendar to take it off the week. Its events stay.</p>
      ${current.calendars.map(cal => {
        const shown = !hiddenCal.has(cal.id);
        return `
        <div class="stack-row cal-row${shown ? "" : " is-hidden"}" data-cal-row data-cal-id="${esc(cal.id)}">
          <input value="${esc(cal.name)}" aria-label="Calendar name" autocomplete="off">
          <div class="swatches" role="radiogroup" aria-label="Calendar colour">
            ${calendarPalette.map(([cls, label]) => `
              <button class="swatch ${cls}" type="button" role="radio" aria-checked="${cls === cal.cls ? "true" : "false"}" aria-label="${label}" data-color="${cls}"></button>
            `).join("")}
          </div>
          <button class="ghost cal-vis" type="button" data-cal-vis aria-pressed="${shown ? "true" : "false"}"><span class="vis-hide">Hide</span><span class="vis-show">Show</span></button>
        </div>`;
      }).join("")}
      ${inDesktop() && current.signedIn ? "" : `<button class="ghost" type="button" id="add-calendar">Add calendar</button>`}
      <p class="form-error" id="account-error" hidden></p>
      <div class="dialog-actions">
        ${accountNeedsSignIn(settingsAccountId) ? `<button class="primary" type="button" id="account-sign-in">Sign in</button>` : ""}
        <button class="ghost" type="button" id="account-cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  body.querySelectorAll("[role=radiogroup]").forEach(group => {
    group.querySelectorAll(".swatch").forEach(btn => {
      btn.onclick = () => {
        group.querySelectorAll(".swatch").forEach(el => el.setAttribute("aria-checked", el === btn ? "true" : "false"));
      };
    });
  });
  body.querySelector("#account-cancel").onclick = () => { settingsPage = "accounts"; render(); };
  const accountSignIn = body.querySelector("#account-sign-in");
  if (accountSignIn) accountSignIn.onclick = () => signInAccount(settingsAccountId);
  const addCalendarRow = body.querySelector("#add-calendar");
  if (addCalendarRow) addCalendarRow.onclick = () => {
    const next = readAccountDraft(body.querySelector("#account-form"));
    const used = new Set(next.calendars.map(cal => cal.cls));
    const free = calendarPalette.find(([cls]) => !used.has(cls));
    next.calendars.push({ id: "new-cal-" + Date.now(), name: "", cls: free ? free[0] : "plum", colourChosen: true });
    renderAccountSettings(body, next);
  };
  body.querySelectorAll("[data-cal-vis]").forEach(btn => {
    btn.onclick = () => {
      const row = btn.closest("[data-cal-row]");
      const calId = row.dataset.calId;
      if (hiddenCal.has(calId)) hiddenCal.delete(calId);
      else hiddenCal.add(calId);
      const shown = !hiddenCal.has(calId);
      btn.setAttribute("aria-pressed", shown ? "true" : "false");
      row.classList.toggle("is-hidden", !shown);
    };
  });
  body.querySelector("#account-form").onsubmit = (e) => {
    e.preventDefault();
    const error = saveAccount(settingsAccountId, readAccountDraft(e.target));
    const note = document.getElementById("account-error");
    if (error) {
      note.hidden = false;
      note.textContent = error;
      return;
    }
    toast("Account saved", { error: false });
    settingsPage = "accounts";
    render();
  };
}

let authProblem = "";
let signingIn = false;
const CONSENT_AGAIN = "Sign in again to read the calendar and contacts.";
const SEND_AGAIN = "Sign in again to send mail.";
const ANSWER_AGAIN = "Sign in again to answer invites.";
const consentAgain = new Set();
const sendConsent = new Set();
const answerConsent = new Set();
const directorySync = {};
// Microsoft or Google stopped refreshing an account's sign-in (expired
// token, or the tenant wants fresh multi-factor sign-in). auth.rs says so
// as "Microsoft wants you to sign in to sam@example.com again."
const SIGN_IN_AGAIN = /\b(?:Microsoft|Google) wants you to sign in to (\S+@\S+) again\./;
const signInExpired = new Set();

// Turns that sentence, wherever it surfaced, into the account's sign-in
// prompt. Says whether it did.
function noteSignInExpired(err) {
  const found = SIGN_IN_AGAIN.exec(String(err && err.message || err || ""));
  const match = found && accountByEmail(found[1]);
  if (!match) return false;
  const fresh = !signInExpired.has(match[0]);
  signInExpired.add(match[0]);
  if (SIGN_IN_AGAIN.test(authProblem)) authProblem = "";
  if (fresh && view === "settings" && settingsPage === "accounts") render();
  return true;
}

function accountNeedsSignIn(id) {
  const acct = accounts[id];
  return !!(inDesktop() && acct && (!acct.signedIn || signInExpired.has(id) || consentAgain.has(id) || sendConsent.has(id) || answerConsent.has(id)));
}

function recordDirectory(accountId, kind, err) {
  if (!accountId) return;
  const before = consentAgain.has(accountId);
  if (!directorySync[accountId]) directorySync[accountId] = {};
  if (!err) directorySync[accountId][kind] = "ok";
  else {
    const message = String(err && err.message || err);
    noteSyncProblem(err);
    directorySync[accountId][kind] = message === CONSENT_AGAIN ? "consent" : "error";
  }
  const state = directorySync[accountId];
  const values = [state.contacts, state.calendar];
  if (values.some(value => value === "consent")) consentAgain.add(accountId);
  else if (state.contacts === "ok" && state.calendar === "ok") consentAgain.delete(accountId);
  if (authProblem === CONSENT_AGAIN && consentAgain.size === 0) authProblem = "";
  refreshAuthBanner();
  if (before !== consentAgain.has(accountId) && view === "settings" && settingsPage === "accounts") render();
}

function accountByEmail(email) {
  const key = String(email || "").toLowerCase();
  if (!key) return null;
  return Object.entries(accounts).find(([, acct]) => String(acct.email || "").toLowerCase() === key) || null;
}

function signedAccountsFrom(status) {
  if (status && Array.isArray(status.accounts) && status.accounts.length) return status.accounts;
  if (status && status.email) return [{ email: status.email, name: status.name || "" }];
  return [];
}

function applySignIn(status) {
  signedAccountsFrom(status).forEach(item => {
    const match = accountByEmail(item.email);
    if (match) {
      match[1].signedIn = true;
      if (item.provider) match[1].provider = item.provider === "google" ? "google" : "microsoft";
    }
  });
}

function applySavedSignIns(status) {
  const signed = new Map(signedAccountsFrom(status).map(item => [String(item.email || "").toLowerCase(), item]).filter(([email]) => email));
  Object.values(accounts).forEach(acct => {
    const item = signed.get(String(acct.email || "").toLowerCase());
    acct.signedIn = !!item;
    if (item && item.provider) acct.provider = item.provider === "google" ? "google" : "microsoft";
  });
}

async function signInAccount(id) {
  if (signingIn || !inDesktop()) return;
  const acct = accounts[id];
  if (!acct || !accountNeedsSignIn(id)) return;
  const hint = String(acct.email || "").trim();
  if (!hint) return;
  signingIn = true;
  document.querySelectorAll("[data-sign-in], #account-sign-in").forEach(btn => {
    btn.disabled = true;
    if (btn.dataset.signIn === id || btn.id === "account-sign-in") btn.textContent = "Waiting for " + providerName(id) + "…";
  });
  let status = null;
  try {
    status = await tauriInvoke("sign_in", { loginHint: hint, provider: isGoogleAccount(id) ? "google" : "microsoft" });
    if (!status || !status.signedIn) throw new Error("The sign-in could not be saved on this computer.");
    document.querySelectorAll("[data-sign-in], #account-sign-in").forEach(btn => {
      if (btn.dataset.signIn === id || btn.id === "account-sign-in") btn.textContent = "Signed in. Loading mail…";
    });
    const inbox = await tauriInvoke("sync_inbox", { email: String(status.email || hint), since: syncSinceIso() });
    const email = String((inbox && inbox.email) || status.email || hint);
    let match = accountByEmail(email);
    if (!match) {
      const created = addAccount({
        yourName: String((status && status.name) || "").trim() || personName(acct),
        name: acct.name || (status && status.name) || email,
        email,
        cls: acct.cls || "work"
      });
      if (typeof created === "string") throw new Error(created);
      rememberAccount(created.id);
      match = accountByEmail(email);
    }
    if (!match) throw new Error("That mailbox is not on this computer.");
    applySignIn(status);
    authProblem = "";
    sendConsent.delete(match[0]);
    answerConsent.delete(match[0]);
    signInExpired.delete(match[0]);
    signInExpired.delete(id);
    messages.forEach(item => {
      if (item.account !== match[0] || !item.pendingSend) return;
      item.sendError = "";
      item.sending = false;
      item.sendAt = Date.now();
      item.time = "Sending";
    });
    rememberOutbox();
    if (messages.some(item => item.pendingSend)) armPendingTimer();
    match[1].signedIn = true;
    fillAccountMail(match[0], inbox);
    await loadCachedDrafts(match[0]);
    await syncAccountDirectory(match[0], false);
    account = match[0];
    box = "inbox";
    folderPick = "folder";
    selected = messages.find(item => item.account === match[0])?.id || null;
    expanded.clear();
    folded.clear();
    refreshAuthBanner();
    toast("Signed in", { error: false });
    tickPendingSends();
    setView("mail");
  } catch (err) {
    if (status && status.signedIn) applySignIn(status);
    authProblem = String(err && err.message || err);
    refreshAuthBanner();
    render();
  } finally {
    signingIn = false;
  }
}

function unsignedAccountLabel(pending) {
  const names = pending.map(acct => acct.name || "Account");
  if (names.length === 1) return names[0] + " is not signed in.";
  if (names.length === 2) return names[0] + " and " + names[1] + " are not signed in.";
  return names.slice(0, -1).join(", ") + ", and " + names[names.length - 1] + " are not signed in.";
}

function authBannerState() {
  const pending = Object.values(accounts).filter(acct => !acct.signedIn);
  const needsConsent = [...consentAgain].some(id => accounts[id] && accounts[id].signedIn);
  const hasAccounts = Object.keys(accounts).length > 0;
  const expired = [...signInExpired].filter(id => accounts[id]).map(id => accounts[id].name || accounts[id].email || "An account");
  if (expired.length) return { text: expired.length === 1 ? expired[0] + " needs you to sign in again." : expired.join(" and ") + " need you to sign in again.", problem: true, link: true };
  if (sendConsent.size) return { text: SEND_AGAIN, problem: true, link: true };
  if (answerConsent.size) return { text: ANSWER_AGAIN, problem: true, link: true };
  if (hasAccounts && authProblem && authProblem !== CONSENT_AGAIN && authProblem !== SEND_AGAIN && authProblem !== ANSWER_AGAIN) return { text: authProblem, problem: true, link: false };
  if (pending.length) return { text: unsignedAccountLabel(pending), problem: false, link: true };
  if (needsConsent) return { text: CONSENT_AGAIN, problem: true, link: true };
  return { text: "", problem: false, link: false };
}

function refreshAuthBanner() {
  const banner = document.getElementById("auth-banner");
  if (!banner) return;
  noteSignInExpired(authProblem);
  const state = inDesktop() ? authBannerState() : { text: "", problem: false, link: false };
  banner.hidden = !state.text;
  banner.classList.toggle("problem", !!state.problem);
  banner.replaceChildren();
  if (state.text && state.link) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "auth-link";
    link.textContent = state.text;
    link.onclick = () => showSettings("accounts");
    banner.appendChild(link);
  } else if (state.text) {
    const words = document.createElement("span");
    words.className = "auth-text";
    words.textContent = state.text;
    banner.appendChild(words);
  }
  // A refused action or a sync error stays until something succeeds, which
  // may be never (2026-11-18: "Microsoft couldn't do that (401)" all day).
  // Those can be closed; a sign-in that is needed cannot.
  if (state.text && !state.link) {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "auth-close";
    close.title = "Dismiss";
    close.setAttribute("aria-label", "Dismiss");
    close.textContent = "×";
    close.onclick = () => {
      authProblem = "";
      refreshAuthBanner();
    };
    banner.appendChild(close);
  }
  document.body.classList.toggle("has-auth-banner", !!state.text);
}
