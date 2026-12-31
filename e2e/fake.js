// A stand-in backend. Records every call; returns one account's mail.
(() => {
  const iso = (mins) => new Date(Date.now() - mins * 60000).toISOString().replace(/\.\d+Z$/, "Z");
  const person = (name, email) => ({ name, email });
  const msg = (id, from, email, subject, mins, extra) => Object.assign({
    id, thread: "conv-" + id, subject, fromName: from, fromEmail: email, received: iso(mins),
    preview: subject + " preview", bodyHtml: "<p>" + subject + " body</p>", unread: true, flagged: false,
    hasAttachments: false, files: [], to: [person("Jon", "jon@example.com")], cc: [], bcc: []
  }, extra || {});
  const folders = [
    { id: "f-inbox", parentId: "", name: "Inbox", key: "inbox", unread: 3, total: 3, depth: 0 },
    { id: "f-drafts", parentId: "", name: "Drafts", key: "drafts", unread: 0, total: 0, depth: 0 },
    { id: "f-sent", parentId: "", name: "Sent Items", key: "sent", unread: 0, total: 0, depth: 0 },
    { id: "f-bin", parentId: "", name: "Deleted Items", key: "trash", unread: 0, total: 0, depth: 0 },
    { id: "f-jobs", parentId: "", name: "Jobs", key: "f-jobs", unread: 0, total: 0, depth: 0 },
    { id: "f-kiln", parentId: "f-jobs", name: "Kiln project", key: "f-kiln", unread: 0, total: 0, depth: 1 }
  ];
  // A test's setup can add folders (Junk Email) before the first sync.
  window.__folders = folders;
  window.__inbox = [
    msg("m1", "Ada Lovelace", "ada@example.org", "Kiln schedule", 30),
    msg("m2", "Maya Chen", "maya@example.org", "Pipeline review", 20),
    msg("m3", "Bob Stone", "bob@example.org", "Site plans", 10, { hasAttachments: true, files: [{ id: "a1", name: "plan.pdf", size: 1000, contentType: "application/pdf" }, { id: "a2", name: "old.xlsx", size: 1000, contentType: "application/vnd.ms-excel" }] })
  ];
  window.__calls = [];
  window.__draftSerial = 0;
  // What a command sends down a channel while it runs (helpers.js,
  // tauriChannel), in order, as the app does.
  const channels = new Map();
  const channelSend = (channel, message) => {
    const id = Number(String(channel && channel.toJSON ? channel.toJSON() : channel).split(":")[1]);
    const to = channels.get(id);
    if (to) to.fn({ index: to.sent++, message });
  };
  // Mark all as read and Empty. With no __folderJob they finish at once.
  // __folderJob = { total, step, ms, keep, failAt }: the folder holds `total`,
  // `step` are done every `ms` with progress after each, `keep` of them
  // cannot be changed, and the call fails once `failAt` are done. Stop ends
  // it between steps. The first ones in __cached and __folderMail for the
  // folder (__inbox for the Inbox) are the ones done: deleted from them, or
  // marked read.
  const folderStops = new Set();
  const folderJob = (a, word, quick) => {
    const job = window.__folderJob;
    if (!job) return { [word]: quick, left: 0, stopped: false, error: "" };
    folderStops.delete(a.folderId);
    const key = (folders.find(f => f.id === a.folderId) || {}).key;
    const goal = job.total - (job.keep || 0);
    let done = 0;
    return new Promise(finish => {
      const end = (stopped, error) => {
        const kept = key === "inbox" ? window.__inbox : (window.__cached || {})[key];
        if (kept && word === "deleted") window.__cached[key] = kept.slice(done);
        const next = (window.__folderMail || {})[a.folderId];
        if (next && word === "deleted") window.__folderMail[a.folderId] = next.slice(done);
        if (kept && word === "marked") kept.slice(0, done).forEach(m => { m.unread = false; });
        finish({ [word]: done, left: job.total - done, stopped, error });
      };
      const step = () => {
        if (folderStops.has(a.folderId)) return end(true, "");
        if (job.failAt != null && done >= job.failAt) return end(false, "Microsoft did not finish. Try again.");
        if (done >= goal) return end(false, "");
        done = Math.min(goal, done + (job.step || 1));
        channelSend(a.onProgress, { done, total: job.total });
        setTimeout(step, job.ms || 20);
      };
      channelSend(a.onProgress, { done: 0, total: job.total });
      setTimeout(step, job.ms || 20);
    });
  };
  const answers = {
    account_status: () => window.__fresh && !window.__signedIn ? { configured: !!window.__clientId, googleConfigured: !!window.__googleClient, signedIn: false, email: "", name: "", accounts: [] } : ({ configured: true, googleConfigured: !!window.__google, signedIn: true, email: "jon@example.com", name: "Jon", accounts: [{ email: "jon@example.com", name: "Jon", provider: window.__google ? "google" : "microsoft" }] }),
    google_client_id: () => window.__googleClient || "",
    save_google_client: (a) => { if (!/\.apps\.googleusercontent\.com$/.test(a.id) || !a.secret) return Promise.reject("The Google client ID ends in .apps.googleusercontent.com."); window.__googleClient = a.id; return a.id; },
    client_id: () => window.__fresh ? (window.__clientId || "") : "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    save_client_id: (a) => { if (!/^[0-9a-f-]{36}$/.test(a.id)) return Promise.reject("That is not a client id."); window.__clientId = a.id; return a.id; },
    sign_in: (a) => { window.__signedIn = true; window.__google = a.provider === "google"; return { configured: true, signedIn: true, email: "jon@example.com", name: "Jon", accounts: [{ email: "jon@example.com", name: "Jon", provider: a.provider || "microsoft" }] }; },
    saved_inbox: () => ({ name: "Jon", email: "jon@example.com", messages: [], folders: [], fromCache: true }),
    sync_inbox: () => {
      if (window.__reachLeft) {
        window.__reachLeft -= 1;
        return Promise.reject("Could not reach Google.");
      }
      const base = { name: "Jon", email: "jon@example.com", messages: window.__inbox.map(m => Object.assign({}, m, { bodyHtml: "" })), folders, fromCache: false };
      const payload = window.__inboxDelta ? Object.assign({}, base, window.__inboxDelta) : base;
      return window.__slowSync ? new Promise(r => setTimeout(() => r(payload), window.__slowSync)) : payload;
    },
    backfill_mail: () => {
      const batches = window.__backfill || [];
      const total = window.__inbox.length + batches.reduce((n, b) => n + b.length, 0);
      const batch = batches.shift();
      if (!batch) return { added: 0, have: window.__inbox.length, total, remaining: 0 };
      // A test lets each batch land with window.__backfillNext().
      return new Promise(r => {
        window.__backfillNext = () => {
          window.__inbox.push(...batch);
          r({ added: batch.length, have: window.__inbox.length, total, remaining: total - window.__inbox.length });
        };
      });
    },
    // __cached: box key -> what this computer kept of a folder other than the Inbox.
    cached_folder: (a) => (a.boxKey === "inbox" ? window.__inbox : (window.__cached || {})[a.boxKey] || []),
    search_cached: (a) => {
      const words = (a.words || []).map(word => String(word).toLowerCase()).filter(Boolean);
      const phrases = (a.phrases || []).map(word => String(word).toLowerCase()).filter(Boolean);
      const boxKey = a.boxKey || a.box_key || "";
      const files = a.files || "";
      const before = a.before || "";
      const beforeId = a.beforeId || a.before_id || "";
      let list = (window.__inbox || []).slice();
      if (boxKey) list = list.filter(m => (m.box || "inbox") === boxKey);
      list = list.filter(m => {
        const hay = [m.subject, m.fromName, m.fromEmail, m.preview, (m.files || []).map(file => file.name).join(" "), a.accountName || a.account_name || ""].join(" ").toLowerCase();
        if (words.some(word => !hay.includes(word))) return false;
        if (phrases.some(phrase => !hay.includes(phrase))) return false;
        if ((a.unreadOnly || a.unread_only) && !m.unread) return false;
        if ((a.readOnly || a.read_only) && m.unread) return false;
        if ((a.flaggedOnly || a.flagged_only) && !m.flagged) return false;
        if ((a.inviteOnly || a.invite_only) && !m.invite) return false;
        if (files === "yes" && !m.hasAttachments) return false;
        if (files === "no" && m.hasAttachments) return false;
        if (before && !(m.received < before || (m.received === before && m.id < beforeId))) return false;
        return true;
      });
      list.sort((x, y) => (x.received < y.received ? 1 : x.received > y.received ? -1 : (x.id < y.id ? 1 : x.id > y.id ? -1 : 0)));
      const limit = Number(a.limit) > 0 ? Number(a.limit) : 100;
      const more = list.length > limit;
      const messages = list.slice(0, limit).map(m => Object.assign({}, m, { bodyHtml: "" }));
      return { messages, boxes: messages.map(m => m.box || "inbox"), more };
    },
    cached_body: (a) => { const m = window.__inbox.find(x => x.id === a.messageId); return m ? m.bodyHtml : ""; },
    // __folderMail: folder id -> what the next catch-up of it brings.
    sync_folder: (a) => { const m = (window.__folderMail || {})[a.folderId]; return m ? { messages: m, removed: [], merged: true, more: false } : []; },
    // Server search, 25 a page as Microsoft does; __search is every match.
    search_mail: (a) => {
      const all = window.__search || [];
      const start = a.nextLink ? Number(a.nextLink.split("=")[1]) : 0;
      return { messages: all.slice(start, start + 25), nextLink: start + 25 < all.length ? "skip=" + (start + 25) : "" };
    },
    set_focus: () => null,
    fetch_sizes: () => window.__sizes || [],
    pop_compose: () => (window.__popFail ? Promise.reject("The window could not open.") : null),
    print_page: () => null,
    free_busy: (a) => (a.people || []).map(e => {
      const day = "0".repeat(96).split("");
      const busy = (from, to) => { for (let i = from; i < to; i++) day[i] = "2"; };
      if (e === "jon@example.com") busy(32, 40);
      if (e === "ada@example.org") busy(40, 44);
      return e.endsWith("@other.example") ? { email: e, view: "", error: "Not shared" } : { email: e, view: day.join(""), error: "" };
    }),
    // Both answer in bytes, as the app does since 2.0 (#75): the fixtures
    // keep base64 and data URLs, and are packed here the way lib.rs packs.
    attachment_preview: () => {
      const got = window.__preview || { contentType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" };
      const head = new TextEncoder().encode(got.contentType + "\n");
      const body = Uint8Array.from(atob(got.data), c => c.charCodeAt(0));
      const out = new Uint8Array(head.length + body.length); out.set(head); out.set(body, head.length);
      return out.buffer;
    },
    attached_mail: (a) => ({ id: "eml-" + (a.fileId.startsWith("eml-") ? "bbbbbbbbbbbbbbbbbbbbbbbb" : "aaaaaaaaaaaaaaaaaaaaaaaa"), subject: "RE: 3323 Superior Ct", from: { name: "Victoria Example", email: "victoria@example.com" }, to: [{ name: "", email: "jon@example.com" }], cc: [], replyTo: [], received: "2026-12-01T14:30:00Z", bodyHtml: "<p>Attached body</p>", preview: "Attached body", importance: "", files: [] }),
    inline_images: (a) => {
      const list = (window.__images || {})[a.messageId] || [];
      const parts = list.map(img => { const m = /^data:([^;]+);base64,(.*)$/.exec(img.dataUrl || ""); return { img, type: m ? m[1] : "", bytes: m ? Uint8Array.from(atob(m[2]), c => c.charCodeAt(0)) : new Uint8Array(0) }; });
      const meta = new TextEncoder().encode(JSON.stringify(parts.map(x => ({ id: x.img.id, name: x.img.name, contentId: x.img.contentId || "", inline: !!x.img.inline, contentType: x.type, length: x.bytes.length }))));
      const total = 4 + meta.length + parts.reduce((n, x) => n + x.bytes.length, 0);
      const out = new Uint8Array(total);
      new DataView(out.buffer).setUint32(0, meta.length);
      out.set(meta, 4);
      let at = 4 + meta.length;
      parts.forEach(x => { out.set(x.bytes, at); at += x.bytes.length; });
      return out.buffer;
    },
    pick_download_folder: () => window.__pickFolder === undefined ? "/home/jon/Downloads" : window.__pickFolder,
    // __savedHead: the first bytes that arrived, which say what kind of file it is.
    save_picture: (a) => { window.__savedHead = Array.from(a.subarray(0, 8)); return "/home/jon/Downloads/marking sample.png"; },
    copy_picture: () => null,
    open_link: () => null,
    // The provider's sender checks: passed unless a test says otherwise.
    sender_verified: (a) => {
      const v = (window.__unverified || []).includes(a.messageId) ? false : true;
      return v
    },
    remote_image: (a) => (window.__remote || {})[a.url] || Promise.reject("The picture could not be fetched."),
    pdf_texts: (a) => (window.__pdfs || []).filter(t => (a.messageIds || []).includes(t.messageId)),
    translate_mail: (a) => window.__translateFail ? Promise.reject(window.__translateFail) : new Promise(done => setTimeout(() => done(window.__translation || { text: "In " + a.language, cut: false }), window.__translateSlow || 0)),
    ask_mail: () => ({ text: window.__answer || "Total $2,802.40" }),
    check_spelling: (a) => (window.__misspelt || []).filter(w => a.text.includes(w.word) && !(a.ignore || []).some(n => n.toLowerCase().includes(w.word.toLowerCase()))),
    unsubscribe_options: (a) => (window.__unsub || {})[a.messageId] || { oneClick: "", web: "", mailto: "", mailtoSubject: "" },
    unsubscribe: (a) => ((window.__unsub || {})[a.messageId] || {}).web && !((window.__unsub || {})[a.messageId] || {}).oneClick ? { how: "open", url: window.__unsub[a.messageId].web } : { how: "done", url: "" },
    spelling: () => ({ enabled: true, languages: ["en_US"], installed: window.__dicts || ["en_CA", "en_GB", "en_US", "en_AG"] }),
    set_zoom: () => null,
    set_spelling: (a) => ({ enabled: a.enabled, languages: a.languages, installed: ["en_GB", "en_US"] }),
    conversation_mail: (a) => ({ messages: (window.__thread || []).filter(m => m.thread === a.conversationId), nextLink: "" }),
    sync_contacts: () => [{ id: "c1", name: "Ada Lovelace", email: "ada@example.org", phone: "", title: "", company: "" }],
    update_contact: (a) => ({ id: a.contactId, name: a.name, email: a.address, phone: a.phone, title: a.title, company: a.company }), delete_contact: () => null,
    mark_folder_read: (a) => folderJob(a, "marked", 3), empty_folder: (a) => folderJob(a, "deleted", 2),
    cancel_folder_job: (a) => { folderStops.add(a.folderId); return null; },
    mail_categories: () => [{ name: "Jobs", color: "preset4" }, { name: "Urgent", color: "preset0" }], set_categories: () => null,
    // __categoryTaken: a name the server already has (409).
    create_category: (a) => (a.name === window.__categoryTaken ? Promise.reject("There is already a category called " + a.name + ".") : { name: a.name, color: a.color }),
    mail_aliases: () => window.__aliases || [],
    list_search_folders: () => window.__searchFolders || [],
    save_search_folder: (a) => ({ id: "sf-1", name: a.name, filter: "contains(subject,'" + String(a.query || "").replace(/'/g, "''") + "')" }),
    delete_search_folder: () => null,
    mailbox_zone: () => window.__zone || "Pacific Standard Time",
    set_mailbox_zone: (a) => { window.__zone = a.zone; return null; },
    auto_reply: () => window.__autoReply || { status: "disabled", externalAudience: "none", start: "", end: "", internal: "", external: "" },
    set_auto_reply: (a) => { window.__autoReply = a.reply; return null; },
    ensure_folder: () => "f-snoozed",
    scheduled_sends: () => window.__scheduled || [],
    cancel_scheduled: (a) => { if (window.__cancelError) return Promise.reject(window.__cancelError); window.__scheduled = (window.__scheduled || []).filter(x => x.id !== a.id); return "draft-of-" + a.id; },
    create_folder: (a) => (window.__folderError ? Promise.reject(window.__folderError) : "f-new-" + String(a.name).toLowerCase().replace(/\W+/g, "-")),
    rename_folder: () => (window.__folderError ? Promise.reject(window.__folderError) : null),
    delete_folder: () => (window.__folderError ? Promise.reject(window.__folderError) : null),
    whats_new: () => window.__news || [
      { date: "2026-11-09", title: "Print a message", version: "1.1.0", pr: 20 },
      { date: "2026-11-08", title: "rand 0.10; no build warnings", version: "", pr: 12 },
      { date: "2026-11-08", title: "Mailroom 1.0.0", version: "", pr: 0 }
    ],
    // __updateFail: what scripts/mailroom-release said when it refused (#96).
    check_update: () => window.__updateFail ? Promise.reject(window.__updateFail) : window.__update || { current: "0.13.2", latest: "0.14.0", behind: 3, changes: ["Settings > Software", "Left-click the tray icon"], localChanges: false, repo: "/home/user/src/mailroom" },
    run_update: () => !window.__updateDeclined, update_progress: () => window.__progress || { stage: "idle", detail: "", elapsed: 0, estimate: 0 }, update_log: () => window.__updateLog || "", restart_app: () => null,
    // __ruleFail: rule ids whose save or delete is refused.
    mail_rules: () => window.__rules || [],
    save_rule: (a) => ((window.__ruleFail || []).includes(a.rule.id) ? Promise.reject("Microsoft couldn't do that (500).") : Object.assign({ id: "r" + Math.random().toString(36).slice(2, 6), other: false }, a.rule)),
    delete_rule: (a) => ((window.__ruleFail || []).includes(a.id) ? Promise.reject("Microsoft couldn't do that (500).") : null),
    people: (a) => a.query ? (["wagstaffe", "wag", "wa"].some(q => a.query.toLowerCase().startsWith(q)) ? [{ name: "Wagstaffe, Jane", email: "jane.wagstaffe@timberworks.example" }] : []) : [{ name: "Priya Shah", email: "priya@timberworks.example" }],
    // Contact lists (#17): __lists per address.
    contact_lists: (a) => ((window.__lists || {})[a.email] || []),
    save_contact_list: (a) => a.listId || "new-list",
    delete_contact_list: () => null,
    // One call when a message opens (#104): each part from its own answer.
    open_message: (a) => {
      const parts = { body: ["cached_body", { email: a.email, messageId: a.messageId }], files: ["message_files", { email: a.email, messageId: a.messageId }], verified: ["sender_verified", { email: a.email, messageId: a.messageId, from: a.from }], unsubscribe: ["unsubscribe_options", { email: a.email, messageId: a.messageId }], flagnote: ["flag_note", { email: a.email, messageId: a.messageId }] };
      const out = {};
      return Promise.all((a.want || []).map(async part => {
        const [cmd, args] = parts[part] || [];
        if (!cmd) return;
        try { out[part] = await answers[cmd](args); if (out[part] === undefined) out[part] = null; } catch (err) { out[part] = { error: String(err && err.message || err) }; }
      })).then(() => out);
    },
    // Calendar search on the server (#138): __serverHits are its matches;
    // __farEvent is one of them, which sync_calendar returns once the range
    // asked for reaches it.
    search_events: (a) => (window.__serverHits || []).filter(e => JSON.stringify([e.title, e.location, e.notes, e.attendees]).toLowerCase().includes(String(a.text || "").toLowerCase())),
    sync_calendar: (args) => {
      const d = new Date(); d.setDate(d.getDate() + 1);
      // The day here, not in UTC: in the evening those differ, and on a
      // Saturday that put it in the next week.
      const localDay = x => [x.getFullYear(), x.getMonth() + 1, x.getDate()].map(n => String(n).padStart(2, "0")).join("-");
      const day = localDay(d);
      const at = (h, m) => { const x = new Date(d); x.setHours(h, m || 0, 0, 0); return x.toISOString().replace(/\.\d+Z$/, "Z"); };
      const ev = (id, extra) => Object.assign({ id, calendarId: "AAMkCal1", title: id, start: at(9), end: at(10), allDay: false, showAs: "busy", location: "", notes: "", organizerName: "", organizerEmail: "", attendees: [], response: "", isOrganizer: true, kind: "singleInstance", seriesMasterId: "" }, extra);
      const soon = new Date(Date.now() + 10 * 60000); soon.setSeconds(0, 0);
      const soonEnd = new Date(soon.getTime() + 30 * 60000);
      const z = d => d.toISOString().replace(/\.\d+Z$/, "Z");
      return { calendars: [{ id: "AAMkCal1", name: "Calendar", color: "auto", isDefault: true, teams: true, canEdit: true }].concat(window.__sharedCal ? [{ id: "AAMkShared", name: "Maya Chen", color: "auto", isDefault: false, teams: false, canEdit: false, owner: "maya@example.org", ownerName: "Maya Chen", isShared: true }] : []), events: [
        ev("Zoom call", { id: "zoom-1", start: at(12), end: at(12, 30), location: "https://us02web.zoom.us/j/8812345?pwd=abc" }),
        ev("Meet call", { id: "meet-1", start: at(13), end: at(13, 30), notes: "Join with Google Meet: https://meet.google.com/abc-defg-hij." }),
        ev("Standup soon", { id: "soon-1", start: z(soon), end: z(soonEnd), reminder: window.__noReminder ? null : 15, joinUrl: "https://teams.microsoft.com/l/meetup-join/x" }),
        ev("Single", { start: at(9), end: at(10) }),
        ev("Weekly sync", { id: "occ-1", start: at(11), end: at(11, 30), kind: "occurrence", seriesMasterId: "ser-1" }),
        ev("Their meeting", { id: "inv-1", start: at(14), end: at(15), isOrganizer: false, organizerName: "Maya", organizerEmail: "maya@example.org", attendees: [{ name: "Jon", email: "jon@example.com", status: "none" }] }),
        ev("My meeting", { id: "own-1", start: at(16), end: at(17), isOrganizer: true, organizerName: "Jon", organizerEmail: "jon@example.com", attendees: [{ name: "Eve", email: "eve@example.org", status: "accepted" }] })
      ].concat(window.__farEvent && args && args.start <= window.__farEvent.start && window.__farEvent.start < args.end ? [Object.assign(ev(window.__farEvent.title), window.__farEvent)] : []).concat(window.__span ? [ev("Night shift", { id: "span-1", start: at(22), end: (() => { const x = new Date(d); x.setDate(x.getDate() + 1); x.setHours(2, 0, 0, 0); return x.toISOString().replace(/\.\d+Z$/, "Z"); })() })] : []).concat(window.__allDay ? [ev("Halloween", { id: "hol-1", allDay: true, showAs: "free", start: day + "T00:00:00", end: localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) + "T00:00:00" })] : []).concat(window.__sharedCal ? [ev("Maya's 1:1s", { id: "shared-1", calendarId: "AAMkShared", start: at(9), end: at(9, 30), isOrganizer: false })] : []) };
    },
    // The whole notes of an event: __eventNotes by id, or what the list has.
    event_notes: (a) => (window.__eventNotes || {})[a.eventId] !== undefined ? window.__eventNotes[a.eventId] : (((answers.sync_calendar({}) || {}).events || []).find(e => e.id === a.eventId) || { notes: "" }).notes,
    create_calendar: (a) => ({ id: "AAMkNew1", name: a.name, color: a.color, isDefault: false, teams: false, canEdit: true, owner: a.email, ownerName: "Jon", isShared: false }),
    event_series: () => ({ id: "ser-1", start: "2026-10-01T15:00:00", end: "2026-10-01T15:30:00", allDay: false, recurrence: { pattern: { type: "weekly", interval: 1, daysOfWeek: ["thursday"] }, range: { type: "noEnd", startDate: "2026-10-01" } } }),
    // With __serverKeeps, a new event and a delete are what the next
    // sync_calendar returns, as on a real server.
    save_event: (a) => {
      if (window.__saveEventFail) return Promise.reject(window.__saveEventFail);
      if (window.__serverKeeps && !a.eventId) {
        const id = "made-" + ((window.__made = window.__made || []).length + 1);
        window.__made.push({ id, calendarId: a.calendarId, title: a.fields.subject, start: a.fields.start, end: a.fields.end, allDay: !!a.fields.allDay, showAs: "busy", location: a.fields.location || "", notes: "", organizerName: "", organizerEmail: "", attendees: [], isOrganizer: true });
        return id;
      }
      return a.eventId || "new-ev";
    },
    remove_event: (a) => { if (window.__serverKeeps) (window.__gone = window.__gone || []).push(a.eventId); return null; }, end_series_before: () => true,
    ai_status: () => window.__ai || { grok: false, claude: false }, message_files: (a) => { const m = window.__inbox.find(x => x.id === a.messageId); return m ? m.files : []; },
    message_invite: (a) => a.messageId === "m2" ? window.__invite || { eventId: "ev-1", subject: "Pipeline review", start: "2026-10-22T15:00:00Z", end: "2026-10-22T15:30:00Z", allDay: false, location: "Room 2", response: "", cancelled: false, organizer: false } : null,
    respond_invite: () => null,
    forward_meeting: () => null,
    // MailTips (#203): __mailTips are what Microsoft would say, by address.
    mail_tips: (a) => { (window.__tipAsks = window.__tipAsks || []).push(a.addresses.slice()); return (window.__mailTips || []).filter(t => a.addresses.map(x => x.toLowerCase()).includes(t.address.toLowerCase())); },
    save_draft: (a) => { const id = a.draftId || ("srv-draft-" + (++window.__draftSerial)); return window.__slowSave ? new Promise(r => setTimeout(() => r(id), 1200)) : id; },
    forget_mail: () => null,
    mentioned_mail: () => window.__mentionFail ? Promise.reject(window.__mentionFail) : window.__mentionHang ? new Promise(() => {}) : window.__mentions || [],
    discard_draft: () => null, send_mail: () => (window.__sendHang ? new Promise(() => {}) : window.__sendError ? Promise.reject(window.__sendError) : window.__failSend ? (window.__failSend--, Promise.reject("Microsoft refused that message while listing attachments: Could not find a property named 'contentId'.")) : null), apply_mail: () => (window.__applyFail ? Promise.reject(window.__applyFail) : []), notify_mail: () => null, recent_mail: () => window.__recent || [],
    // Flags (#173): __flagNotes holds Outlook's flag text by message id; __flagFail refuses set_flag.
    flag_note: (a) => (window.__flagNotes || {})[a.messageId] || "",
    flag_notes: () => Object.entries(window.__flagNotes || {}).map(([id, note]) => ({ id, note })),
    set_flag: (a) => (window.__flagFail ? Promise.reject(window.__flagFail) : null),
    put_store: (a) => {
      const key = "mailroom-store:" + a.key;
      if (a.value) localStorage.setItem(key, a.value);
      else localStorage.removeItem(key);
      return true;
    },
    read_store: (a) => localStorage.getItem("mailroom-store:" + a.key) || "",
    take_store: (a) => {
      const key = "mailroom-store:" + a.key;
      const value = localStorage.getItem(key) || "";
      localStorage.removeItem(key);
      return value;
    },
    stage_file: (a) => {
      window.__staged = (window.__staged || 0) + 1;
      const size = a && a.byteLength != null ? a.byteLength : Math.floor(String(a && a.data || "").length * 3 / 4);
      const r = { id: String(window.__staged).padStart(32, "0"), size };
      return window.__slowStage ? new Promise(ok => setTimeout(() => ok(r), 1500)) : r;
    },
    // Omarchy: __omarchy is the look on an Omarchy desktop; null elsewhere.
    omarchy_look: () => window.__omarchy || null,
    mail_app_status: () => window.__mailApp || { omarchy: !!window.__omarchy, mailto: false, keys: false, barWidget: false },
    make_mail_app: () => (window.__mailApp = Object.assign({ omarchy: true, barWidget: false }, window.__mailApp, { mailto: true, keys: true })),
    stop_mail_app: () => (window.__mailApp = Object.assign({ omarchy: true, barWidget: false }, window.__mailApp, { mailto: false, keys: false })),
    add_bar_widget: () => (window.__mailApp = Object.assign({ omarchy: true, mailto: false, keys: false }, window.__mailApp, { barWidget: true })),
    remove_bar_widget: () => (window.__mailApp = Object.assign({ omarchy: true, mailto: false, keys: false }, window.__mailApp, { barWidget: false })),
    report_unread: () => null,
    take_launch_request: () => { const r = window.__launch || null; window.__launch = null; return r; },
    // A message by id, as the server has it (__server: id -> message with
    // parentFolderId). Anything else is a 404: null.
    link_message: (a) => { const m = (window.__server || {})[a.messageId]; return m ? Object.assign({}, m) : null; },
    "plugin:app|version": () => "0.13.2"
  };
  const syncCalendar = answers.sync_calendar;
  answers.sync_calendar = (args) => {
    const r = syncCalendar(args);
    if (!window.__serverKeeps || !r) return r;
    const gone = window.__gone || [];
    return Object.assign({}, r, { events: (r.events || []).filter(e => !gone.includes(e.id)).concat(window.__made || []) });
  };
  window.__TAURI_INTERNALS__ = {
    invoke: (cmd, args, options) => {
      const bytes = args instanceof ArrayBuffer ? new Uint8Array(args) : (ArrayBuffer.isView(args) ? new Uint8Array(args.buffer, args.byteOffset, args.byteLength) : null);
      const headers = {};
      if (bytes && options && options.headers) {
        Object.entries(options.headers).forEach(([key, value]) => { try { headers[key] = decodeURIComponent(value); } catch (e) { headers[key] = String(value); } });
      }
      const recorded = bytes ? Object.assign({ bytes: bytes.byteLength }, headers) : JSON.parse(JSON.stringify(args || {}));
      window.__calls.push([cmd, recorded]);
      const answer = answers[cmd];
      // A test can make a command refuse: window.__fail = { cmd: "reason" }.
      const refused = (window.__fail || {})[cmd];
      const value = refused ? Promise.reject(refused) : answer ? answer(bytes || args || {}, options) : null;
      // A test can make a command answer late, as a real server does.
      const late = (window.__delays || {})[cmd];
      // A refusal held back for a delay isn't unhandled meanwhile.
      if (late && value && typeof value.catch === "function") value.catch(() => {});
      return late ? new Promise(ok => setTimeout(() => ok(value), late)) : Promise.resolve(value);
    },
    transformCallback: (fn) => { const id = channels.size + 1; channels.set(id, { fn, sent: 0 }); return id; }
  };
  try {
    localStorage.setItem("mailroom-send-delay", "0");
  } catch (e) {}
})();
