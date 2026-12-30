// People: contacts, contact lists, the directory, and the names and addresses
// a message is written to, moved from app.js (#212). It loads before app.js,
// which still syncs them.

function filteredContacts() {
  const q = query.trim().toLowerCase();
  return contacts.filter(c => {
    if (!accountInProfile(c.account)) return false;
    if (contactAccount !== "all" && c.account !== contactAccount) return false;
    if (!q) return true;
    return (c.name + c.email + c.company + c.title + accounts[c.account].name).toLowerCase().includes(q);
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function renderContacts() {
  const items = filteredContacts();
  if (!items.some(c => c.id === selectedContact)) selectedContact = items[0]?.id || null;
  listTitle.textContent = contactAccount === "all" ? "All contacts" : accounts[contactAccount].name + " contacts";
  const summary = document.getElementById("search-summary");
  if (summary) { summary.hidden = true; summary.textContent = ""; }
  const tabs = document.getElementById("focus-tabs"); // the Inbox's own
  if (tabs) tabs.hidden = true;
  document.querySelector(".list").setAttribute("aria-label", "Contacts");
  if (!items.length) {
    rows.innerHTML = `<div class="empty">${query.trim() ? "No contacts match." : "No contacts."}</div>`;
    return;
  }
  let letter = "";
  rows.innerHTML = items.map(c => {
    const initial = c.name[0].toUpperCase();
    const head = initial === letter ? "" : `<div class="alpha">${initial}</div>`;
    letter = initial;
    return head + `
      <button class="row" type="button" data-contact="${c.id}" aria-current="${c.id === selectedContact}">
        <span class="avatar" style="background:${esc(c.color)}">${esc(c.initials)}</span>
        <span>
          <span class="who-line"><span class="who">${esc(c.name)}</span><span class="pill ${accounts[c.account].cls}">${esc(accounts[c.account].name)}</span></span>
          <span class="preview">${esc(c.email)}</span>
        </span>
      </button>`;
  }).join("");
  rows.querySelectorAll("[data-contact]").forEach(btn => {
    btn.onclick = () => {
      selectedContact = btn.dataset.contact;
      document.body.dataset.open = "1";
      render();
    };
  });
}

const contactColors = {
  work: "#0f6cbd",
  personal: "#0e7c66",
  plum: "#5b3d8a",
  amber: "#8a5a00",
  clay: "#a33b32"
};

function contactInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function contactAccountDefault() {
  if (accountInProfile(contactAccount)) return contactAccount;
  const email = activeDefaultEmail();
  if (email && accountInProfile(email.accountId)) return email.accountId;
  return profileAccountIds()[0] || "";
}

function openContactForm(existing) {
  const ids = profileAccountIds();
  if (!ids.length) return;
  const chosen = existing ? existing.account : contactAccountDefault();
  const many = ids.length > 1 && !existing;
  popRoot.innerHTML = `
    <div class="backdrop" id="backdrop"></div>
    <form class="dialog" id="contact-form" novalidate>
      <h2>${existing ? "Edit contact" : "New contact"}</h2>
      <p class="form-error" id="contact-error" hidden></p>
      <label class="field"${many ? "" : " hidden"}>Account
        <select name="account">${ids.map(id => `<option value="${esc(id)}"${id === chosen ? " selected" : ""}>${esc(accounts[id].name)}</option>`).join("")}</select>
      </label>
      <label class="field">Name<input name="name" placeholder="Add a name" autocomplete="off" value="${esc(existing ? existing.name : "")}"></label>
      <label class="field">Email<input name="email" type="email" placeholder="name@example.com" autocomplete="off" value="${esc(existing ? existing.email : "")}"></label>
      <label class="field">Phone<input name="phone" type="tel" autocomplete="off" value="${esc(existing ? existing.phone || "" : "")}"></label>
      <label class="field">Title<input name="title" autocomplete="off" value="${esc(existing ? existing.title || "" : "")}"></label>
      <label class="field">Company<input name="company" autocomplete="off" value="${esc(existing ? existing.company || "" : "")}"></label>
      <div class="dialog-actions">
        <button class="ghost" type="button" id="cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  document.getElementById("backdrop").onclick = closePop;
  popRoot.querySelector("#cancel").onclick = closePop;
  const form = document.getElementById("contact-form");
  const nameInput = form.querySelector("[name=name]");
  nameInput.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const note = document.getElementById("contact-error");
    const fail = (text) => { note.hidden = false; note.textContent = text; };
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const accountId = accounts[data.get("account")] ? data.get("account") : chosen;
    if (!name) return fail("Enter a name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter an email address.");
    if (contacts.some(c => c !== existing && String(c.email || "").toLowerCase() === email.toLowerCase())) return fail("That email is already a contact.");
    if (existing) return saveContactEdit(existing, { name, email, phone: String(data.get("phone") || "").trim(), title: String(data.get("title") || "").trim(), company: String(data.get("company") || "").trim() }, form, fail);
    const person = {
      id: "contact-" + Date.now(),
      account: accountId,
      name,
      email,
      phone: String(data.get("phone") || "").trim(),
      title: String(data.get("title") || "").trim(),
      company: String(data.get("company") || "").trim(),
      initials: contactInitials(name),
      color: contactColors[accounts[accountId].cls] || "#0f6cbd"
    };
    if (inDesktop() && !accounts[accountId].signedIn) return fail("That account is not signed in.");
    const place = () => {
      contacts.push(person);
      selectedContact = person.id;
      if (contactAccount !== "all" && contactAccount !== person.account) contactAccount = person.account;
      const q = query.trim().toLowerCase();
      const blob = (person.name + person.email + person.company + person.title + accounts[person.account].name).toLowerCase();
      if (q && !blob.includes(q)) {
        query = "";
        const box = document.getElementById("q");
        if (box) box.value = "";
      }
    };
    if (!inDesktop()) {
      place();
      closePop();
      setView("people");
      toast("Contact added", { error: false });
      return;
    }
    // Closes now; the contact is listed once the server has made it.
    const made = await saveInBackground({ busy: "Adding contact…", failed: "The contact wasn't added" }, async () => {
      const saved = await tauriInvoke("create_contact", {
        email: accounts[accountId].email,
        name,
        address: email,
        phone: person.phone,
        title: person.title,
        company: person.company
      });
      if (saved && saved.id) person.id = saved.id;
      person.live = true;
      if (saved && saved.name) person.name = saved.name;
    }, fail);
    if (!made) return;
    place();
    if (view === "people") render();
    toast("Contact added", { error: false });
  };
}

async function saveContactEdit(person, next, form, fail) {
  const live = inDesktop() && person.live;
  const acct = accounts[person.account];
  if (live && (!acct || !acct.signedIn)) return fail("That account is not signed in.");
  // The change shows at once; a refusal puts the contact back as it was and
  // reopens the form with what was typed.
  const before = { name: person.name, email: person.email, phone: person.phone, title: person.title, company: person.company, initials: person.initials };
  Object.assign(person, next, { initials: contactInitials(next.name) });
  if (!live) {
    closePop();
    render();
    toast("Contact saved", { error: false });
    return;
  }
  const saved = await saveInBackground({
    busy: "Saving contact…",
    failed: "The contact wasn't saved",
    closed: () => render(),
    undo: () => { Object.assign(person, before); render(); }
  }, () => tauriInvoke("update_contact", { email: acct.email, contactId: person.id, name: next.name, address: next.email, phone: next.phone, title: next.title, company: next.company }), fail);
  if (saved) toast("Contact saved", { error: false });
}

async function deleteContact(person) {
  const sure = await chooseDialog("Delete " + person.name + "?", "The contact is removed from " + (accounts[person.account] ? accounts[person.account].name : "this account") + ".", [{ value: "yes", label: "Delete", danger: true }]);
  if (sure !== "yes") return;
  if (inDesktop() && person.live) {
    const acct = accounts[person.account];
    try {
      await tauriInvoke("delete_contact", { email: acct.email, contactId: person.id });
    } catch (err) {
      return toast(String(err && err.message || err), { error: true });
    }
  }
  const at = contacts.indexOf(person);
  if (at >= 0) contacts.splice(at, 1);
  selectedContact = null;
  render();
  toast("Contact deleted", { error: false });
}

function renderContact() {
  const person = contacts.find(c => c.id === selectedContact);
  if (!person || !filteredContacts().some(c => c.id === person.id)) {
    reading.innerHTML = `<div class="empty">Select a contact.</div>`;
    return;
  }
  const rowsFor = [
    ["Email", `<a href="mailto:${esc(person.email)}">${esc(person.email)}</a>`],
    ["Phone", person.phone ? esc(person.phone) : ""],
    ["Title", person.title ? esc(person.title) : ""],
    ["Company", person.company ? esc(person.company) : ""],
    ["Saved in", esc(accounts[person.account].name)]
  ].filter(([, value]) => value);
  reading.innerHTML = `
    <div class="read-head">
      <div class="toolbar">
        ${person.email ? `<button class="icon-btn" type="button" id="mail-contact" title="Mail" aria-label="Mail">${mailIcon}</button>` : ""}
        <button class="icon-btn" type="button" id="edit-contact" title="Edit" aria-label="Edit"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 13.8V16h2.2l7.6-7.6-2.2-2.2L4 13.8zM12.6 5.2l2.2 2.2 1.1-1.1a1 1 0 000-1.4l-.8-.8a1 1 0 00-1.4 0l-1.1 1.1z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg></button>
        <button class="icon-btn" type="button" id="delete-contact" title="Delete" aria-label="Delete"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6.5h11M8 6.4V4.8h4v1.6M7.2 6.5l.5 8.8h4.6l.5-8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
    </div>
    <div class="read-body">
      <div class="from">
        <span class="avatar" style="background:${esc(person.color)}">${esc(person.initials)}</span>
        <div>
          <strong>${esc(person.name)}</strong>
          <span class="pill ${accounts[person.account].cls}">${esc(accounts[person.account].name)}</span>
        </div>
      </div>
      <dl class="card">
        ${rowsFor.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}
      </dl>
    </div>
  `;
  const mailContact = document.getElementById("mail-contact");
  if (mailContact) mailContact.onclick = () => openCompose({ account: person.account, email: person.email });
  const editContact = document.getElementById("edit-contact");
  if (editContact) editContact.onclick = () => openContactForm(person);
  const deleteBtn = document.getElementById("delete-contact");
  if (deleteBtn) deleteBtn.onclick = () => deleteContact(person);
}

// Everyone the mailbox knows is read from every message, and one paint of a
// conversation asks once per recipient. The answer is kept for the rest of
// the turn it was worked out in, and not past a change in what it reads.
let peopleKept = null;

function knownPeople() {
  const stamp = [messages.length, contacts.length, directoryPeople.size, activeProfile, Object.keys(accounts).length].join("\n");
  if (peopleKept && peopleKept.stamp === stamp) return peopleKept.list;
  const list = readKnownPeople();
  const kept = { stamp, list, byEmail: new Map(list.map(person => [person.email.toLowerCase(), person])) };
  peopleKept = kept;
  queueMicrotask(() => { if (peopleKept === kept) peopleKept = null; });
  return list;
}

function readKnownPeople() {
  const own = ownAddresses();
  const byEmail = new Map();
  function add(email, name, source) {
    const trimmed = String(email || "").trim();
    const key = trimmed.toLowerCase();
    if (!key || own.has(key) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) return;
    // A display name is only a name: brackets and quotes in one could pass
    // for an address when it is written back into a recipient field.
    const clean = String(name || "").replace(/[<>"]/g, "").replace(/\s+/g, " ").trim();
    const named = clean && clean.toLowerCase() !== key;
    const existing = byEmail.get(key);
    if (!existing) {
      byEmail.set(key, { email: trimmed, name: named ? clean : "", contact: source === "contact", mail: source === "mail" || source === "sent", directory: source === "directory", sent: source === "sent" });
      return;
    }
    if (source === "contact") existing.contact = true;
    if (source === "directory") existing.directory = true;
    if (source === "mail" || source === "sent") existing.mail = true;
    if (source === "sent") existing.sent = true;
    if (source === "contact" && named) existing.name = clean;
    else if (!existing.name && named) existing.name = clean;
  }
  contacts.forEach(person => { if (accountInProfile(person.account)) add(person.email, person.name, "contact"); });
  directoryPeople.forEach(person => add(person.email, person.name, "directory"));
  messages.forEach(msg => {
    if (!accountInProfile(msg.account)) return;
    const box = messageBox(msg);
    // Junk teaches nothing. People you wrote to rank above people who only
    // wrote to you (or were copied by a stranger).
    if (folderKind(box, msg.account) === "junk") return;
    const source = box === "sent" || box === "outbox" || box === "drafts" ? "sent" : "mail";
    add(msg.email, msg.from, "mail");
    const to = String(msg.to || "").split(/[;,]/).map(part => part.trim()).filter(Boolean);
    to.forEach(email => add(email, to.length === 1 ? msg.toName : "", source));
    String(addressText(msg.cc)).split(/[;,]/).forEach(part => add(part.trim(), "", source));
    String(addressText(msg.bcc)).split(/[;,]/).forEach(part => add(part.trim(), "", source));
    ["toPeople", "ccPeople", "bccPeople"].forEach(key => {
      (msg[key] || []).forEach(person => add(person.email, person.name, source));
    });
  });
  return [...byEmail.values()].map(person => ({
    email: person.email,
    name: person.name || person.email,
    contact: person.contact,
    directory: person.directory,
    sent: person.sent,
    mail: person.mail
  }));
}

// People Microsoft ranks for each account, and directory search results.
const directoryPeople = new Map();
const directorySearched = new Set();

function addDirectory(list) {
  (list || []).forEach(person => {
    const key = String(person.email || "").toLowerCase();
    if (key && !directoryPeople.has(key)) directoryPeople.set(key, { name: person.name || "", email: person.email });
  });
}

async function loadDirectory() {
  for (const id of profileAccountIds()) {
    const acct = accounts[id];
    if (!acct || !acct.signedIn || !acct.email) continue;
    try { addDirectory(await tauriInvoke("people", { email: acct.email, query: "" })); } catch (e) {}
  }
}

// Search the directory for what is being typed, once per query.
async function searchDirectory(query) {
  const q = String(query || "").trim().toLowerCase();
  if (!inDesktop() || q.length < 2 || directorySearched.has(q)) return false;
  directorySearched.add(q);
  let found = false;
  for (const id of profileAccountIds()) {
    const acct = accounts[id];
    if (!acct || !acct.signedIn || !acct.email) continue;
    try {
      const list = await tauriInvoke("people", { email: acct.email, query: q });
      if (list && list.length) { addDirectory(list); found = true; }
    } catch (e) {}
  }
  return found;
}

// Suggestions under a To, Cc or Bcc field (and the contact list dialog).
function bindRecipientSuggest(input, box, assign) {
  // Only the address after the last separator is being typed.
  const split = () => {
    const value = input.value;
    const cut = Math.max(value.lastIndexOf(";"), value.lastIndexOf(","));
    return { before: cut >= 0 ? value.slice(0, cut) : "", typing: value.slice(cut + 1).trim() };
  };
  const close = () => { box.hidden = true; box.innerHTML = ""; };
  function choose(btn) {
    const { before } = split();
    const kept = recipientFieldValue(before);
    input.value = (kept ? kept + "; " : "") + recipientFieldValue(btn.dataset.email) + "; ";
    input.removeAttribute("aria-invalid");
    assign(input.value);
    close();
    input.focus();
  }
  let searchTimer = 0;
  function paint(fromSearch) {
    const q = split().typing.toLowerCase();
    if (!fromSearch && q.length >= 2) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchDirectory(q).then(found => { if (found && split().typing.toLowerCase() === q && document.activeElement === input) paint(true); });
      }, 250);
    }
    const hits = q ? peopleMatches(q, 6).filter(person => person.email.toLowerCase() !== q) : [];
    const lists = q ? listMatches(q, 3) : [];
    if (!hits.length && !lists.length) return close();
    box.hidden = false;
    box.innerHTML = listSuggestHtml(lists) + personSuggestHtml(hits);
    box.querySelectorAll("button").forEach((btn, i) => {
      if (i === 0) btn.classList.add("on");
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.onclick = () => choose(btn);
    });
  }
  input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    assign(input.value);
    paint();
  });
  input.addEventListener("keydown", (e) => {
    const open = !box.hidden && box.querySelector("button");
    if (e.key === "Enter") {
      // Enter picks a suggestion. It never sends the message.
      e.preventDefault();
      if (open) choose(box.querySelector("button.on") || box.querySelector("button"));
      return;
    }
    if (!open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...box.querySelectorAll("button")];
      const at = Math.max(0, items.findIndex(b => b.classList.contains("on")));
      const next = (at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      items.forEach((b, i) => b.classList.toggle("on", i === next));
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  input.addEventListener("blur", () => setTimeout(close, 150));
}

function peopleMatches(query, limit) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return [];
  return knownPeople().filter(person => (person.name + " " + person.email).toLowerCase().includes(needle)).sort((a, b) => {
    const rank = (person) => {
      const start = person.name.toLowerCase().startsWith(needle) || person.email.toLowerCase().startsWith(needle) ? 0 : 1;
      // Saved contacts, then colleagues in the directory, then people you
      // have written to; someone known only from received mail comes last.
      const source = person.contact ? 0 : person.directory ? 1 : person.sent ? 2 : 3;
      return start * 10 + source;
    };
    return rank(a) - rank(b) || a.name.localeCompare(b.name);
  }).slice(0, limit || 6);
}

function personSuggestHtml(hits) {
  return hits.map(person => {
    const note = person.contact ? person.email : person.directory ? person.email + " · Directory" : person.mail ? person.email + " · In your mail" : person.email + " · Directory";
    return `<button type="button" data-email="${esc(person.email)}" data-name="${esc(person.name)}"><span>${esc(person.name)}</span><small>${esc(note)}</small></button>`;
  }).join("");
}

function addressParts(raw) {
  const text = String(raw || "");
  const out = [];
  const re = /(?:"[^"]*"|[^"<,;])*?<[^>]*>|[^,;]+/g;
  let match;
  while ((match = re.exec(text))) {
    const part = match[0].trim();
    if (part) out.push(part);
  }
  // "Wagstaffe, Jane <jane@x.org>": a name with a comma is one address.
  // Rejoin a piece with no @ to the "<address>" piece that follows it.
  const joined = [];
  const bare = part => !part.includes("@") && !/[<>]/.test(part);
  const named = part => /^[^<@]*<[^>]+@[^>]+>$/.test(part);
  for (let i = 0; i < out.length; i++) {
    if (bare(out[i])) {
      // A run of name pieces ("Smith", "Ann", "Jr <ann@x>") is one address.
      let j = i + 1;
      while (j < out.length && bare(out[j])) j++;
      if (j < out.length && named(out[j])) {
        joined.push(out.slice(i, j + 1).join(", "));
        i = j;
        continue;
      }
    }
    joined.push(out[i]);
  }
  return joined;
}

// The address is the last <…> outside quotes: "Kai, <a@x>" <b@y> is b@y.
function addressEmail(part) {
  const text = String(part || "").trim().replace(/^mailto:/i, "");
  const all = [...text.replace(/"[^"]*"/g, "").matchAll(/<([^<>]+)>/g)];
  const wrapped = all.length ? all[all.length - 1] : null;
  const inner = (wrapped ? wrapped[1] : text).trim();
  if (!wrapped) return inner;
  const found = inner.match(/[^\s<>"']+@[^\s<>"']+/);
  return found ? found[0] : inner;
}

function parseAddresses(value) {
  const seen = new Set();
  const out = [];
  addressParts(value).forEach(part => {
    const email = addressEmail(part);
    const key = email.toLowerCase();
    if (!email || seen.has(key)) return;
    seen.add(key);
    out.push(email);
  });
  return out;
}

function addressList(...groups) {
  const own = ownAddresses();
  const seen = new Set();
  const out = [];
  groups.flat().forEach(raw => {
    parseAddresses(raw).forEach(email => {
      const key = email.toLowerCase();
      if (!email || seen.has(key) || own.has(key)) return;
      seen.add(key);
      out.push(email);
    });
  });
  return out;
}

function recipientFieldValue(value) {
  return parseAddresses(value).map(email => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
    const name = String(recipientLabel(email) || "").replace(/[<>"]/g, "").trim();
    if (!name || name.toLowerCase() === email.toLowerCase()) return email;
    // Quote a name with a comma or semicolon so it stays one address.
    const shown = /[,;]/.test(name) ? '"' + name + '"' : name;
    return shown + " <" + email + ">";
  }).join("; ");
}

// ---- Contact lists (2.0, #17) ----
// Outlook's personal contact lists on Microsoft accounts: shown in People,
// edited in a dialog, and offered by name in To, Cc and Bcc, where choosing
// one adds every member, as Outlook does when it expands a list.
let contactLists = [];

async function syncContactLists(accountId) {
  const acct = accounts[accountId];
  if (!acct || !acct.signedIn || isGoogleAccount(accountId)) return;
  try {
    const lists = await tauriInvoke("contact_lists", { email: acct.email });
    contactLists = contactLists.filter(l => l.account !== accountId).concat((lists || []).filter(l => l && l.id).map(l => ({
      account: accountId, id: String(l.id), name: String(l.name || "Contact list"),
      members: (l.members || []).map(m => ({ key: String(m.key || ""), name: String(m.name || ""), kind: String(m.kind || "oneOff"), memberId: String(m.memberId || "") }))
    })));
  } catch (err) {}
}

function memberAddress(list, member) {
  if (member.key.includes("@")) return member.key;
  const found = member.memberId && contacts.find(c => c.account === list.account && c.id === member.memberId);
  return found && found.email ? found.email : "";
}

function listAddresses(list) {
  return [...new Set(list.members.map(m => memberAddress(list, m)).filter(Boolean))];
}

function listsInView() {
  return contactLists.filter(l => accountInProfile(l.account));
}

function listMatches(query, limit) {
  const needle = String(query || "").trim().toLowerCase();
  if (needle.length < 2) return [];
  return listsInView().filter(l => l.name.toLowerCase().includes(needle) && listAddresses(l).length).slice(0, limit || 3);
}

function listSuggestHtml(lists) {
  return lists.map(l => `<button type="button" class="suggest-list" data-email="${esc(listAddresses(l).join("; "))}" data-name="${esc(l.name)}"><span>${esc(l.name)}</span><small>Contact list · ${listAddresses(l).length === 1 ? "1 person" : listAddresses(l).length + " people"}</small></button>`).join("");
}

function listAccounts() {
  return profileAccountIds().filter(id => accounts[id] && accounts[id].signedIn && !isGoogleAccount(id));
}

function openContactListForm(list) {
  const ids = listAccounts();
  if (!list && !ids.length) return toast("Contact lists are for Microsoft accounts.", { error: false });
  const chosen = list ? list.account : (ids.includes(contactAccount) ? contactAccount : ids[0]);
  const removed = new Set();
  popRoot.innerHTML = `
    <div class="backdrop" id="backdrop"></div>
    <form class="dialog contact-list-form" id="contact-list-form" novalidate>
      <h2>${list ? "Contact list" : "New contact list"}</h2>
      <p class="form-error" id="clist-error" hidden></p>
      <label class="field"${!list && ids.length > 1 ? "" : " hidden"}>Account
        <select name="account">${ids.map(id => `<option value="${esc(id)}"${id === chosen ? " selected" : ""}>${esc(accounts[id].name)}</option>`).join("")}</select>
      </label>
      <label class="field">Name<input name="name" autocomplete="off" placeholder="Add a name" value="${esc(list ? list.name : "")}"></label>
      <div class="clist-members" id="clist-members">${list && list.members.length ? list.members.map((m, i) => `<div class="clist-member" data-i="${i}"><span><b>${esc(m.name || memberAddress(list, m) || m.key)}</b> <small>${esc(memberAddress(list, m))}</small></span><button type="button" class="icon-btn" data-drop="${i}" title="Remove" aria-label="Remove ${esc(m.name || m.key)}">✕</button></div>`).join("") : `<p class="field-hint">No one yet.</p>`}</div>
      <label class="field">Add people<span class="suggest-wrap"><input name="add" id="clist-add" autocomplete="off" placeholder="Name or email"><div class="suggest" id="clist-suggest" hidden></div></span></label>
      <div class="dialog-actions">
        ${list ? `<button class="ghost danger" type="button" id="clist-delete">Delete list</button>` : ""}
        <button class="ghost" type="button" id="cancel">Cancel</button>
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`;
  const form = popRoot.querySelector("#contact-list-form");
  const close = () => { popRoot.innerHTML = ""; };
  popRoot.querySelector("#backdrop").onclick = close;
  form.querySelector("#cancel").onclick = close;
  bindRecipientSuggest(form.querySelector("#clist-add"), form.querySelector("#clist-suggest"), () => {});
  form.querySelectorAll("[data-drop]").forEach(btn => {
    btn.onclick = () => {
      const i = Number(btn.dataset.drop);
      removed.add(i);
      btn.closest(".clist-member").remove();
    };
  });
  const fail = (text) => { const e = form.querySelector("#clist-error"); e.textContent = text; e.hidden = false; };
  const del = form.querySelector("#clist-delete");
  // Delete and Save close at once and the server is asked in the background;
  // a refusal brings the form back as it was (2026-12-08).
  if (del) del.onclick = async () => {
    if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "Delete it: click again"; return; }
    const before = contactLists;
    contactLists = contactLists.filter(l => !(l.account === list.account && l.id === list.id));
    const gone = await saveInBackground({
      busy: "Deleting contact list…",
      failed: "The contact list wasn't deleted",
      closed: () => render(),
      undo: () => { contactLists = before; render(); }
    }, () => tauriInvoke("delete_contact_list", { email: accounts[list.account].email, listId: list.id, list_id: list.id }), (text) => {
      del.dataset.sure = "";
      del.textContent = "Delete list";
      fail(text);
    });
    if (gone) toast("Contact list deleted", { error: false });
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const acct = list ? list.account : form.elements.account.value;
    const name = form.elements.name.value.trim();
    if (!name) return fail("Name the contact list.");
    const add = parseAddresses(form.elements.add.value).filter(a => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)).map(a => [String(recipientLabel(a) || a), a]);
    const remove = list ? [...removed].map(i => list.members[i]).filter(Boolean).map(m => [m.key, m.kind]) : [];
    const saved = await saveInBackground({
      busy: list ? "Saving contact list…" : "Making contact list…",
      failed: list ? "The contact list wasn't saved" : "The contact list wasn't made"
    }, () => tauriInvoke("save_contact_list", { email: accounts[acct].email, listId: list ? list.id : "", list_id: list ? list.id : "", name: !list || name !== list.name ? name : null, add, remove }), fail);
    if (!saved) return;
    toast(list ? "Contact list saved" : "Contact list made", { error: false });
    await syncContactLists(acct);
    render();
  };
  form.elements.name.focus();
}
