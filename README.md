# Mailroom — unified mail for Omarchy

Every inbox you have, Microsoft 365, Outlook.com and Gmail, in one fast
desktop window that looks like the rest of your Omarchy desktop. With the
calendar, the Join button and the keyboard shortcuts you already know from
Outlook.

![Mailroom in Omarchy's Tokyo Night theme: a work inbox, a meeting invite and the conversation it belongs to](screenshots/inbox.png)

## What you get

On Linux, your work mail lives in a browser tab, your personal mail in
another, and the calendar in a third, and none of them feel like part of
your desktop. Mailroom is a native client that talks to Microsoft Graph and
the Gmail API directly, so it gets Focused Inbox, categories, rules, Teams
meetings and the rest, not a lowest-common-denominator IMAP view.

**A restomod, not a replica.** The layout, the shortcuts and the Join
button you know from Outlook, rebuilt as a native Linux app that wears your
Omarchy theme. Mail, Calendar and People are tabs at the top of the folder
pane. The main actions on a message carry a word, the rest sit under More,
and you choose which go where. Ctrl+K is one search for mail, people,
events, folders and commands.

![One search box: typing "launch" offers the two meetings that match and a search of the mail](screenshots/search.png)

**All your accounts, one window.** Sign in to as many Microsoft 365,
Outlook.com and Gmail accounts as you have. Group them into Work and
Personal, flip between the two, see every inbox at once with All, or put
both calendars side by side. Flagged and Snoozed sit in Favorites and reach
across every folder and account. The folder list shows what has something
in it and keeps the rest one click away.

**Mail that reads properly.** Each conversation is a card you scan by its
subject, newest first, with your own replies in place and an unread dot
where the eye starts. After you delete, archive or move, the next
conversation opens. Quoted history and legal footers fold away. Designed
newsletters turn dark from the colours they declare, and a sun button shows
the original. PDFs, saved messages (.eml) and attached emails open in
Mailroom. Remote pictures stay blocked unless the sender is on your safe
list, and the HTML is sanitised before it is ever shown. Copy as Markdown
puts a letter on the clipboard the way a chat app renders it. Zoom the
whole window, or just the text, and pick compact, comfortable or roomy
rows.

**Fast with a full mailbox.** A long list keeps only the rows near where
you are, builds a row again only when it changed, and finds a message by
its id, so thousands of conversations scroll and open without a pause.
Sync asks each server only for what changed, for mail and for the
calendar. A folder opened for the first time shows its attachment names
at once. What you archive, flag or delete while offline waits and reaches
the server when it can.

**A calendar you can live in.** Day, work week, week and month, every
calendar in its own colour. Answer an invite or propose another time, with
your day shown beside it. Drag a meeting to move it (Escape puts it back),
duplicate, copy and paste events, and edit one occurrence or the whole
series, which asks only when you save or delete. See who's free and when
(Microsoft), join Teams, Zoom, Google Meet or Webex from the reminder or
from the event ten minutes before it starts, even when the link is only in
the invitation's notes, and search the server as well
as this computer, so an event next spring is found. Arrow keys move
through the grid. A Microsoft account can add a calendar.

![The work week: work and personal calendars together, with the morning stand-up and Thursday's launch review](screenshots/calendar.png)

![The month: the same calendars, each in its own colour, with the days that hold more saying how many](screenshots/month.png)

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

An answer appears as it is written, Stop keeps what has arrived, and a
failure stays in the chat with Try again. Your key, your provider. Keys are
kept in the system keyring. Requests go straight from your machine to
Anthropic or xAI, carrying only the conversation you're working on, the
results you asked about or the message you're translating. The assistant
has no tools, so it can't send, move or delete anything.

![Help me write with Claude: a request, a draft, "Shorter", and a shorter draft beside the reply, each ready to insert](screenshots/write.png)

![An answer drawn from the conversation and its attachment](screenshots/ask.png)

**Writing that behaves.** Undo send, send later, server drafts saved as you
type, templates, Quick Parts, per-account signatures (pasted Outlook
signatures keep their look), pictures inline at the size you pick, files
dragged in from a file manager, pasted text in the message's own font or as
it was copied, Markdown turned into formatting, symbols, @mentions that add
the person to To, and spelling checked before it goes. MailTips warn above
To about an automatic reply or a full mailbox (Microsoft). Reply-all builds
To and Cc the way Outlook does. Send stays off until there is someone to
send to, and Enter never sends. Contact lists from Outlook work in To.

![Replying inline to everyone, with the original under it](screenshots/reply.png)

**Organised your way.** Archive, move, pin, snooze, or flag with a due date,
a note, Mark complete, and "remind me if nobody answers". A late flag turns
red. Select several conversations and act on all of them. Undo is a stack,
so a later notice does not eat it. A notice that reports a failure stays
until you dismiss it; one that only tells you something goes away by
itself. Emptying Deleted Items or Junk, or marking a whole folder read,
shows its count as it goes, has a Stop button, and says what is left if it
ends early (Microsoft).
Quick Steps do several things at once, and one Undo puts them back
(Ctrl+Shift+1 to 9). Sweep clears a sender's mail from a folder.
Categories, rules, automatic replies and search folders on Microsoft
accounts. Quiet hours keep the night silent, while chosen senders and
subject words can always alert you, with a sound. Report phishing on a
Microsoft account. An expired sign-in asks you to sign in again. Search
understands "3 march".

![Flagged, across every account: each message with its due day and its note, and Mark complete beside it](screenshots/flagged.png)

**Keyboard first.** Outlook's shortcuts, with a list under `?`.
A question focuses Cancel, not the button that deletes. Tab stays inside a
dialog, Escape closes it and puts the focus back where it was, and a menu
moves with the arrow keys.

**Built for Omarchy.** Mailroom follows your Omarchy theme, font and window
corners, live. One click makes it the mail app: email links open here,
Super+Shift+E opens it, and an envelope with your unread count sits in the
bar. It still runs on any Linux desktop; the Omarchy parts only appear on
Omarchy.

![The same inbox twice: Mailroom's own Outlook-like light look on the left, following Omarchy's Tokyo Night on the right](screenshots/looks.png)

![Settings: following Tokyo Night, the mail-app keys and the bar widget](screenshots/omarchy.png)

**Settings in one place.** Every page is listed beside the one you have
open, and stays listed when you have the folder pane collapsed everywhere
else.

![Settings > Appearance: the theme, how many folders show, how roomy the list is and the size of reading text](screenshots/settings.png)

**Private by design.** Mailroom talks straight from your machine to
Microsoft, Google and (only if you add a key) your AI provider. There is no
Mailroom server. Sign-in tokens live in the system keyring. A keyring that
is locked is waited for, and said so, not bypassed; only a computer with no
keyring at all keeps them in a private file. The mail
cache is a private SQLite file in your home folder; one that will not open
is set aside and filled again from the server. A popped-out message, a
compose window and the assistant can only do their own jobs: signing out
and installing an update belong to the main window. An update installs only
a release signed with Mailroom's key. [SECURITY.md](SECURITY.md) has the
threat model and how to report a problem.

**Keeps up with Outlook.** [FEATURES.md](FEATURES.md) lays Mailroom next to
the new Outlook, feature by feature. Every week a job reads Microsoft's
"What's new" pages and roadmap and opens an issue for anything Outlook has
that Mailroom doesn't.

**What changed lately.** Settings > Software lists each release in plain
words, newest first. The same list is the
[commit history](https://github.com/jonspinks/mailroom/commits/main).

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
Gmail or Google Workspace. Categories, rules, automatic replies, contacts
and who's free are Microsoft-only for now. You register your own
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
git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile=release-signers verify-tag v3.10.30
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

Gmail labels show as folders. A message lives in one: the Inbox while it is there, its label once archived, Archive when it has none. Categories, rules, automatic replies, contacts and who's free stay Microsoft-only for now. Send later works: Mailroom holds the message and sends it when the time comes, or the next time it is opened.

## How it was made

Mailroom was first written with xAI's Grok 4.7 and finished with
Anthropic's Claude Opus 5.5. The weekly Outlook check runs on Claude too.

## Not affiliated

Mailroom is an independent project. It is not made, endorsed or supported
by Microsoft or Google. Microsoft, Outlook and Microsoft 365 are trademarks
of Microsoft; Gmail is a trademark of Google.

## Licence

MIT. See [LICENSE](LICENSE).
