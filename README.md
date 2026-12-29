# Mailroom — unified mail for Omarchy

Every inbox you have, Microsoft 365, Outlook.com and Gmail, in one fast
desktop window that looks like the rest of your Omarchy desktop. With the
calendar, the Join button and the keyboard shortcuts you already know from
Outlook.

![Mailroom in Omarchy's Tokyo Night theme: a work inbox, a meeting invite and the conversation it belongs to](screenshots/1-mail.png)

## What you get

On Linux, your work mail lives in a browser tab, your personal mail in
another, and the calendar in a third, and none of them feel like part of
your desktop. Mailroom is a native client that talks to Microsoft Graph and
the Gmail API directly, so it gets Focused Inbox, categories, rules, Teams
meetings and the rest, not a lowest-common-denominator IMAP view.

**A restomod, not a replica.** The layout, the shortcuts and the Join
button you know from Outlook, rebuilt as a native Linux app that wears your
Omarchy theme. Mail, Calendar and People are tabs. Flagged and Snoozed sit
in Favorites and reach across every folder and account. Join appears on a
meeting ten minutes before it starts. Settings > Appearance holds the theme,
zoom, density, preview lines and folder list.

**All your accounts, one window.** Sign in to as many Microsoft 365,
Outlook.com and Gmail accounts as you have. Group them into Work and
Personal, flip between the two, see every inbox at once with All, or put
both calendars side by side.

**Mail that reads properly.** Conversations, newest first, with your own
replies in place. After you delete, archive or move, the next conversation
opens. Quoted history and legal footers fold away. Designed
newsletters turn dark from the colours they declare, and a sun
button shows the original. PDFs open in a built-in viewer. Remote pictures
stay blocked unless the sender is on your safe list, and the HTML is
sanitised before it is ever shown. Dates follow this computer.

**A calendar you can live in.** Work week, week and month, every calendar in
its own colour. Answer invites, drag a meeting to move it (Escape puts it
back), and edit one occurrence or the whole series, which asks only when you
save or delete. A full day shows how many more. See who's free and when
(Microsoft), join Teams, Zoom, Google Meet or Webex from the reminder or the
event itself, and search the server as well as this computer, so an event
next spring is found. A Microsoft account can add a calendar, and Save
makes just one.

![The work week: work and personal calendars together, with the morning stand-up and Thursday's launch review](screenshots/2-calendar.png)

**New in 2.9.** Act on every conversation you selected. Undo is a stack, so a
later notice does not eat it, and an error stays until you dismiss it.
Delete, archive or move opens the next conversation. The search field and
Ctrl+K are the same search. Dates follow this computer. Escape cancels a
calendar drag, a series asks only when you save or delete, and a full day
shows how many more. A Gmail message set to send later still goes if
Mailroom was quit, the next time you open it.

**New in 3.0.** The list is scanned by subject, and the type is large enough for a day of reading. A subject is 15px, the letter is 16px, and an unread subject is the full colour of the text. The open row is a quiet wash of the accent. The message, the reply and the address chips have more room. Compact and roomy stay a choice.

**New in 3.1.** A folder catches up through one mail provider. When the server has forgotten the sync link, Mailroom clears it and fills the folder again.

**New in 3.2.** The folder list, signatures and account calendars are their own scripts. The window still calls the app in one place.

**New in 3.2.1.** The tray and the single-instance check keep reading the bus when a message has a header they do not recognise.

**New in 3.2.2.** The Outbox, a meeting guessed from a thread, flags, offline actions and the event form are their own scripts too.

**New in 3.3.** A popped-out message, a compose window and the assistant cannot sign out or install an update. Only the main window can.

**New in 3.4.** A saved mailbox that will not open is set aside, and Mailroom fills a fresh one from the server. The old second copy of the inbox is no longer written.

**New in 3.4.1.** Each conversation is a quiet card. The subject is larger, the preview is quieter, and the open row carries a bar in the accent colour. The letter, the reply, and calendar titles have more room.

**New in 3.5.** The calendar asks for the short preview, not the whole event, and loads the notes when you open it. Arrow keys move the cursor without redrawing the grid.

**New in 3.5.1.** Mailroom's own theme is rounder: cards at 12px, controls at 8px. Following Omarchy still stops at the window's own corners.

**New in 3.6.** A question focuses Cancel, not the button that deletes. Tab stays inside the question, and Escape closes it and puts the focus back. A menu moves with the arrow keys the same way.

**New in 3.7.** An assistant answer appears as it is written. Stop keeps what has arrived. A failure stays in the chat with Try again.

**New in 3.8.** Opening a message groups the list once, not once for the row, again for the letter, and again for the paint.

**New in 3.8.1.** Copy as Markdown puts a letter on the clipboard the way Slack renders it. An assistant answer is drawn the same way. The list subject is 14.5px again, so more of it fits.

**New in 3.9.** A paint that does not change the folders leaves them in place, so opening a message no longer drops the keyboard focus there.

**New in 3.10.** A long list keeps the rows near where you are, and lets go of the ones that have scrolled past.

**New in 3.10.1.** Choosing a message no longer recounts the inbox for the bar, and the list header is measured only when it changes.

**New in 3.10.2.** A mail check that finds nothing leaves the list and the folders as they are.

**New in 3.10.3.** Choosing a message no longer groups the whole list again. A folder change or a mark-as-read still does, once.

**New in 3.10.4.** Marking several conversations read looks each one up once.

**New in 3.10.5.** A calendar paint puts every event on its day in one pass.

**New in 3.10.6.** A message is found by its id. Opening, flagging and replying no longer walk the whole list to find it.

**New in 3.10.7.** A calendar paint no longer binds a click on every event. The calendar listens once.

**New in 3.10.8.** A list paint no longer binds a click on every row. The list listens once.

**New in 3.10.9.** Dragging an event listens once. A calendar paint does not bind it again.

**New in 3.10.10.** A list paint builds a row again only when that row changed.

**New in 3.10.11.** A few opened letters stay. An older one is read again from the cache.

**New in 3.10.12.** The calendar list is kept for an hour. A refresh asks only for what changed.

**New in 3.10.20.** Mail, Calendar and People are named together, or not at all. Opening Calendar no longer widens the folder pane.

**New in 3.10.19.** The search field is taller, and the folder header has more room between the views, the account switch and New mail. A collapsed folder pane keeps the same icon size.

**New in 3.10.18.** Send is the same size in new mail, an inline reply and a popped-out reply. It was a 24px button beside 32px icons.

**New in 3.10.17.** A United States holiday stays in the all-day row. It was drawing as a timed block from 19:00 to midnight on Plan2 and Engrained.

**New in 3.10.16.** A folder row has more room, and the open one carries the same accent wash and bar as the open message.

**New in 3.10.15.** Collapsing the folder pane stays collapsed in Mail, Calendar, People and Settings.

**New in 3.10.14.** Saved sign-ins and assistant keys use keyring 4. The unused zbus 4.4 line is gone.

**New in 3.10.13.** A calendar note is cut to the last whole line from the hour height, not by measuring the row. A note with a rule is measured once.

**An assistant that knows your mail.** Add your own Claude or Grok API key
in Settings > Assistants and Mailroom gains three helpers:

- **Help me write.** A panel beside the message you're writing (or its own
  window). Ask for a first draft, a rewrite or a shorter reply. It reads the
  conversation you're answering, and asks a question back when your request
  is vague. Nothing is sent until you press Send.
- **Ask your mail.** Search, then ask a question about the results: "When
  is the launch review, and what should I bring?" or "How much did I spend
  with Northgate this year?". It reads up to a hundred matching messages,
  plus the text of their PDF attachments, answers from what it found, and
  says what it left out.
- **Translate.** Puts an open message into your language, above the
  original. It's under More.

Your key, your provider. Keys are kept in the system keyring. Requests go
straight from your machine to Anthropic or xAI, carrying only the
conversation you're working on, the results you asked about or the message
you're translating. The
assistant has no tools, so it can't send, move or delete anything, and its
answers are shown as plain text, never run as markup.

![Help me write with Claude: a request, a draft, "Shorter", and a shorter draft beside the reply, each ready to insert](screenshots/7-write.png)

![An answer drawn from the conversation and its attachment](screenshots/3-ask.png)

**Writing that behaves.** Undo send, send later, server drafts saved as you
type, templates, per-account signatures (pasted Outlook signatures keep
their look), pictures inline at the size you pick, files dragged in from a
file manager, pasted text in the message's own font or as it was
copied, Markdown turned into formatting, spelling checked before it goes.
Reply-all builds To and Cc the way Outlook does. Enter never sends.
Contact lists from Outlook work in To.

![Replying inline to everyone, with the original under it](screenshots/4-reply.png)

**Organised your way.** Archive, move, pin, snooze, or flag with a due date,
a note, Mark complete, and "remind me if nobody answers". A late flag turns
red. Select several conversations and act on all of them. Quick Steps do
several of those at once, and one Undo puts them back (Ctrl+Shift+1 to 9).
Categories, rules, automatic replies and search folders on Microsoft
accounts. @mentions, Quick Parts and quiet hours. Chosen senders and subject
words can always alert you, with a sound. Report phishing on a Microsoft
account. An expired sign-in asks you to sign in again. One search box for
mail, people and calendar, also opened with Ctrl+K, that understands
"3 march".

**Built for Omarchy.** Mailroom follows your Omarchy theme, font and window
corners, live. One click makes it the mail app: email links open here,
Super+Shift+E opens it, and an envelope with your unread count sits in the
bar. It still runs on any Linux desktop; the Omarchy parts only appear on
Omarchy.

![The same inbox twice: Mailroom's own Outlook-like light look on the left, following Omarchy's Tokyo Night on the right](screenshots/6-looks.png)

![Settings: following Tokyo Night, the mail-app keys and the bar widget](screenshots/5-omarchy.png)

**Private by design.** Mailroom talks straight from your machine to
Microsoft, Google and (only if you add a key) your AI provider. There is no
Mailroom server. Sign-in tokens live in the system keyring, and the mail
cache is a private SQLite file in your home folder.

**Keeps up with Outlook.** [FEATURES.md](FEATURES.md) lays Mailroom next to
the new Outlook, feature by feature. Every week a job reads Microsoft's
"What's new" pages and roadmap and opens an issue for anything Outlook has
that Mailroom doesn't.

## Checked every week

[![CI](https://github.com/jonspinks/mailroom/actions/workflows/ci.yml/badge.svg)](https://github.com/jonspinks/mailroom/actions/workflows/ci.yml)
[![Weekly stability](https://github.com/jonspinks/mailroom/actions/workflows/stability.yml/badge.svg)](https://github.com/jonspinks/mailroom/actions/workflows/stability.yml)
[![Security](https://github.com/jonspinks/mailroom/actions/workflows/security.yml/badge.svg)](https://github.com/jonspinks/mailroom/actions/workflows/security.yml)
[![CodeQL](https://github.com/jonspinks/mailroom/actions/workflows/codeql.yml/badge.svg)](https://github.com/jonspinks/mailroom/actions/workflows/codeql.yml)
[![Weekly Outlook check](https://github.com/jonspinks/mailroom/actions/workflows/outlook-parity.yml/badge.svg)](https://github.com/jonspinks/mailroom/actions/workflows/outlook-parity.yml)

- **Every change:** the Rust tests, Clippy's correctness lints, a check that
  a page script does not call a missing name, and the browser tests,
  including hostile-mail cases (script, CSS tricks, tracking pixels) against
  the real Content Security Policy.
- **Weekly stability:** the full suites against the latest Rust and freshly
  updated dependencies, the browser tests three times over to catch flaky
  ones, and a release build.
- **Weekly security:** RustSec and npm advisories, a secret scan of the whole
  history, and GitHub CodeQL. Dependabot proposes dependency updates.
- **Weekly Outlook check:** see above.

## Works with

Microsoft 365 work or school accounts, Outlook.com / Hotmail / Live, and
Gmail or Google Workspace. Categories, rules, automatic replies, send later,
contacts and who's free are Microsoft-only for now. You register your own
free Microsoft and Google app to sign in with: it takes about ten minutes,
once, and the steps are under [Sign in](#sign-in).

## Build

Linux only. Install [Rust](https://rustup.rs) 1.92 or newer and WebKitGTK 4.1. On Arch:

```
sudo pacman -S --needed webkit2gtk-4.1 base-devel curl wget file openssl appmenu-gtk-module libappindicator-gtk3 librsvg xdotool hunspell-en_ca
```

On Debian or Ubuntu:

```
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev hunspell-en-ca
```

Spell check needs the Canadian English dictionary, `hunspell-en_ca` on Arch and `hunspell-en-ca` on Debian and Ubuntu, which the commands above install. For another language, add its dictionary as well, such as `hunspell-en_gb` or `hunspell-en_us` on Arch, `hunspell-en-gb` or `hunspell-en-us` on Debian and Ubuntu. Choose the language in Settings > Mail.

British Columbia and Alberta stopped changing the clocks on 1 November 2026, and Manitoba moved to a permanent offset. The calendar follows this computer’s time zone. Those provinces need tzdata 2026b or later, so a weekly meeting stays on the hour it was booked.

Then, from a clone of this repository:

```
cargo build --manifest-path src-tauri/Cargo.toml
./src-tauri/target/debug/mailroom
```

The page is `index.html`, `styles.css` and the scripts in `js/`, which `index.html` loads in order. Each build copies them into `dist/`.

For everyday use, build the release version. It starts faster and is much smaller than the debug build:

```
cargo build --release --manifest-path src-tauri/Cargo.toml
```

Point the launcher at `src-tauri/target/release/mailroom`. After pulling a new version, run the same command, or `scripts/mailroom-update`, which also restarts Mailroom.

## Install for everyday use

Keep a clone just for running Mailroom, apart from any clone you work in:

```
git clone https://github.com/jonspinks/mailroom.git ~/.local/opt/mailroom
cargo build --release --manifest-path ~/.local/opt/mailroom/src-tauri/Cargo.toml
ln -s ~/.local/opt/mailroom/scripts/mailroom-update ~/.local/bin/mailroom-update
```

Point the launcher entry at `~/.local/opt/mailroom/src-tauri/target/release/mailroom`, and add `--hidden` to start it in the tray at login. Settings > Software, or `mailroom-update`, updates it from then on.

### Signed releases

An update installs only a **release tag signed with Mailroom's release key**.
The key's public half is pinned in [`release-signers`](release-signers), and
`scripts/mailroom-release` checks each new tag against the copy of that file
you already have, never the one just downloaded. So a release that swapped in
another key, an unsigned tag, a tag that isn't a fast-forward of what you run,
or a tag whose version doesn't match its build is refused, and Settings >
Software says why. A new key only arrives in a release signed by the old one.

To check a release by hand:

```
git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile=release-signers verify-tag v2.9.11
```

Running your own fork? Put your own SSH key in `release-signers` and sign
your tags (`git tag -s`, with `gpg.format ssh`).

## On Omarchy

Mailroom notices when it runs on [Omarchy](https://omarchy.org) (it looks for `~/.local/state/omarchy/current/theme/colors.toml`). Nowhere else does any of this happen.

- Titles use Omarchy's monospace font and the window corners follow Hyprland's; lists, folders and buttons keep Mailroom's font so they read easily (Settings > Omarchy can put the monospace everywhere, or nowhere). Where a theme is soft, its text is lifted until it reads as clearly as Mailroom's own theme. Messages and compose keep a reading font.
- Settings > Appearance gains the theme **Omarchy (theme name)**, chosen for you the first time. Mailroom takes the theme's colours from `omarchy-theme-color` and changes when you switch theme, font or corners.
- There is no GTK titlebar, as Omarchy draws its own on floating workspaces. Pop-out windows are titled New message and Assistant, so a window rule can float them.
- **Settings > Omarchy** can make Mailroom the mail app: it installs a desktop entry and icon, takes `mailto:` links, and adds a marked block to `~/.config/hypr/bindings.lua` so Super+Shift+E opens Mailroom and Super+Shift+Alt+E starts a new message. The same page undoes it.
- It can also put an envelope with your unread count in Omarchy's bar (the shell plugin in `omarchy/plugin`). Click to open Mailroom on this workspace; click again to go to it on another workspace, or to hide it when it is already in front. Right-click to check for mail.

From a terminal, `mailroom mailto:someone@example.com`, `mailroom --compose`, `mailroom --check-mail`, `mailroom /path/to/invite.ics` and `mailroom /path/to/message.eml` work on any desktop, and reach a Mailroom that is already running. Mailroom takes .ics and .eml files only when no other app has been chosen for them.

## Tests

`cargo test --manifest-path src-tauri/Cargo.toml` runs the Rust tests. The browser tests drive the page against a fake backend, so they never touch a real account:

```
cd e2e && npm install && node run.mjs
```

They need Chrome or Chromium (`CHROME` can point at one). GitHub runs both on every push.

The scripts in `js/` share one global scope and run in the order `index.html` lists them. Before the browser tests, `run.mjs` checks that nothing run while the page loads reads a name that is declared further on (`node e2e/load-order.mjs` runs the check on its own). A script moved out of `app.js` goes before it.

To show the Mailroom logo in the app launcher, install the icon. The desktop entry uses `Icon=io.github.jonspinks.mailroom`.

```
install -Dm644 src-tauri/icons/icon.svg ~/.local/share/icons/hicolor/scalable/apps/io.github.jonspinks.mailroom.svg
for s in 32 128 256 512; do rsvg-convert -w $s -h $s src-tauri/icons/icon.svg -o ~/.local/share/icons/hicolor/${s}x${s}/apps/io.github.jonspinks.mailroom.png; done
```

## Sign in

Register a public client in Microsoft Entra. Do not create a client secret.

- Supported accounts: any organisational directory and personal Microsoft accounts.
- Platform: Mobile and desktop applications. Redirect URI `http://localhost`.
- Allow public client flows.
- Delegated permissions: `offline_access`, `User.Read`, `Mail.Read`, `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`, `Contacts.Read`, `Contacts.ReadWrite`, `MailboxSettings.ReadWrite`.

In the app, open Settings, save the application id, and add the account. A browser opens for Microsoft sign-in.

### Google accounts

Gmail and Google Calendar sign in through an OAuth client you make in the [Google Cloud console](https://console.cloud.google.com/):

- Create a project and turn on the Gmail API and the Google Calendar API.
- Set up the OAuth consent screen. Audience: External (personal Gmail) or Internal (one Workspace). Add yourself as a test user, and add the scopes `gmail.modify`, `calendar.events` and `calendar.calendarlist.readonly`.
- Create an OAuth client of the Desktop app type.

In the app, add an account, choose Google, and paste the client ID and secret (or the downloaded JSON file). An External app in Testing is signed out by Google every seven days; publish it to stay signed in, and pass the unverified-app warning once.

Gmail labels show as folders. A message lives in one: the Inbox while it is there, its label once archived, Archive when it has none. Categories, rules, automatic replies, send later, contacts and who's free stay Microsoft-only for now.

## How it was made

Mailroom was first written with xAI's Grok 4.7 and finished with
Anthropic's Claude Opus 5.5. The weekly Outlook check runs on Claude too.

## Not affiliated

Mailroom is an independent project. It is not made, endorsed or supported
by Microsoft or Google. Microsoft, Outlook and Microsoft 365 are trademarks
of Microsoft; Gmail is a trademark of Google.

## Licence

MIT. See [LICENSE](LICENSE).
