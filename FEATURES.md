# Mailroom and Outlook, feature by feature

What Mailroom does next to the new Outlook (Windows, web and Mac), area by
area. A weekly check ([outlook-parity.yml](.github/workflows/outlook-parity.yml))
reads Microsoft's own "What's new" pages and the Microsoft 365 roadmap,
compares them with this list, and opens an issue for anything new.

✅ works for every account · **M** Microsoft 365 and Outlook.com only ·
**G** Google only · ➖ not in Mailroom yet

## Accounts

| Outlook | Mailroom |
|---|---|
| Several accounts in one window | ✅ Microsoft 365, Outlook.com and Gmail together, each in its own colour |
| Switch between groups of accounts | ✅ All, Work and Personal in Mail and People; Work, Personal and Both in Calendar. With All, each row carries its account's colour |
| Send as an alias | **M** aliases read from the server |
| Sign in with the provider's own page | ✅ OAuth with PKCE; tokens in the system keyring |

## Reading

| Outlook | Mailroom |
|---|---|
| Conversation view | ✅ newest first, with your replies from Sent |
| Focused Inbox | ✅ Focused and Other, Always move for a sender (Gmail: its inbox tabs) |
| Filters: unread, flagged, mentions… | ✅ Unread, Read, Flagged, Events; Mentions me (**M**) |
| Choose when mail is marked as read | ✅ when opened, after 5 seconds, when you move on, or never (Settings > Mail); opening it in its own window always marks it read |
| Group by date | ✅ Today, Yesterday, weekdays, Last week…; groups (Pinned too) fold to a count and stay folded between runs |
| Message preview lines | ✅ none, 1 line or 2 lines (Settings > Appearance) |
| Density | ✅ Compact, Comfortable or Roomy (Settings > Appearance) |
| Zoom | ✅ 80% to 200% for every window, remembered: Ctrl+=, Ctrl+-, Ctrl+0, Ctrl+K or Settings > Appearance |
| Theme | ✅ System, Light, Dark, or the Omarchy theme (Settings > Appearance, or Ctrl+K) |
| Toolbar | ✅ Reply, Forward, Archive, Delete and Snooze by name; Reply all leads when there is someone else to answer; the rest under More; right-click it (or More › Customise toolbar…) to choose which commands sit on it; Archive, Flag, Pin and Delete on a row as you point at it; earlier messages in a thread keep their own reply arrows |
| Sort by | ✅ Date, From, Subject, Size, Importance, Flag due date, Attachments, either way round, kept per folder; size and due date show on the row; sorts the mail on this computer |
| Dark mode for designed mail | ✅ recoloured colour by colour, sun button for the original |
| Quoted text folded | ✅ Outlook, Gmail and Apple replies; legal footers too |
| Attachment previews | ✅ PDF viewer, pictures; save one, some or all |
| Block remote pictures | ✅ never, always, or safe senders only; your accounts' domains, and gmail.com or microsoft.com while you have that kind of account, are always safe |
| Unsubscribe | ✅ one-click (RFC 8058) or the sender's page |
| Invite clashes | ✅ an invite says what it clashes with |
| Print | ✅ one message, or save it as a PDF (Ctrl+P) |
| Open a saved message (.eml) | ✅ Open with Mailroom: it opens in a message window, with its pictures and attachments; reply or forward from an account |
| Open in new window | ✅ double-click a message; reply, reply all, forward (the compose window replaces it), print |
| Translate | ✅ under More on an open message, with your own Claude or Grok key |
| Immersive reader | ➖ |

## Writing

| Outlook | Mailroom |
|---|---|
| Undo send | ✅ adjustable delay |
| Schedule send | ✅ Tomorrow morning, Monday morning, or a time; waits in Outbox, where it can be cancelled (Gmail: Mailroom holds it and sends it while the app is running, including in the tray; if Mailroom was quit, it sends on the next start) |
| Drafts on the server | ✅ saved while typing |
| Pop-out compose | ✅ keeps the original and its files |
| Reply with meeting | ✅ day, time and place read from the thread |
| Share availability | ✅ pick free half hours from the next five working days (busy times shaded from your calendar); goes in as a list naming the time zone; working hours in Settings > Calendar; no booking link |
| Formatting, colour, highlight | ✅ 12pt Aptos by default, shown as it is sent; Outlook's ribbon order: undo, font, size, larger and smaller text (Ctrl+Shift+> and <), strikethrough, alignment, indents; none in an inline reply until Format text |
| Links | ✅ Link on the ribbon or right-click a word: address and text to display, edit or remove; email addresses become mailto: |
| Symbols | ✅ Symbol on the ribbon: €, °, ½, arrows, dashes and more, found by name, with the last ones used first |
| Paste options | ✅ Merge formatting, Keep source formatting or Keep text only: the usual way in Settings > Mail, and a button after each paste (or Ctrl) to change that one; Ctrl+Shift+V pastes text only; Markdown turns into headings, lists, bold, code and links. Copy as Markdown (a message's menu, or More on the reading pane) puts the letter on the clipboard in that shape |
| Pictures inline or attached | ✅ Small, Medium, Large or Original; pick, paste or drag them in |
| Drag files onto an email | ✅ from a file manager, onto a reply or a new message; pictures ask whether they go in the message or attach |
| Check a file before sending | ✅ click an attached file's name: PDFs and pictures open in the viewer, anything else in its app |
| Signatures | ✅ per account; pasted Outlook signatures keep their look |
| Templates (My Templates) | ✅ |
| Quick Parts | ✅ pieces of text put in at the caret: Quick Parts on the ribbon, or type the name and press F3; save them from selected text; edited beside Templates in Settings; no pictures |
| Editor (spelling) | ✅ Hunspell dictionaries, checked before send |
| Importance, read receipt | ✅ |
| Recipient suggestions | ✅ people you mail, plus the directory (**M**) |
| Recipients as chips | ✅ drag between To, Cc and Bcc; Ctrl+A, Backspace and double-click to change |
| MailTips | ✅ above To as you add people: automatic replies (with their text), people outside your organisation, big lists, full mailboxes, delivery limits and admin tips; the chip is marked (**M**) |
| Send off with no recipients | ✅ Send and Send later stay off until To, Cc or Bcc has someone; Ctrl+Enter goes to To |
| Copilot drafting | ✅ "Help me write" with your own Claude or Grok key; the answer appears as it is written, Stop keeps what has arrived, and a link in an answer shows where it goes |
| Copilot summarise / ask | ✅ "Ask across mail", including PDF attachments |
| @mentions | ✅ when writing: @ and a few letters, then a person; the name goes in as a link and they are added to To. When reading (**M**): an @ on mail that mentions you, a Mentions me filter, and alerts for it |
| Loop components | ➖ |

## Organising

| Outlook | Mailroom |
|---|---|
| Archive, delete, move | ✅ with Undo; Undo is a stack, so Ctrl+Z steps back through the last 20 |
| Report junk, Not junk | ✅ blocks or unblocks the sender (Gmail: Spam label), with Undo |
| Report phishing | **M** asks first, reports to Microsoft and moves to Junk; Undo moves it back (the report stays) |
| Multi-select | ✅ |
| Pin | ✅ (this computer) |
| Snooze | ✅ Later today, Tomorrow, This weekend, Next week |
| Follow-up reminders | ✅ only when nobody has answered |
| Flags | ✅ with a due date (Today, Tomorrow, This week, Next week or any day), a note, and Mark complete; the row shows the due day, red when overdue; the open message shows the note (**M**: Outlook's own flag text; Gmail: star, with the date and note kept on this computer) |
| Categories | **M** tick several in one menu (one save when it closes); New category… with a colour |
| Rules | **M** create from a message, turn off, delete; select several to turn on or off or delete at once; find a rule by name, sender or words |
| Forwarding warning | **M** a banner while a rule that is on forwards mail elsewhere; Review rule or Dismiss |
| Automatic replies | **M** |
| Favourites | ✅ Flagged (across every folder and account in view) and Snoozed (with when each comes back) lead while they hold mail; then any folder, category or search folder you pin. With the folders hidden they stay in the slim column as icons with counts |
| Drag a message onto a category | **M** onto a category in Favorites |
| Suggested folders in Move to | ✅ a "Suggested" group of the folders you move to most |
| Search | ✅ mail, people and calendar in one box; dates in plain words; top results first; in Calendar the box lists events by title, place, people or notes, with the match marked, then more from the server (a year back, two ahead; on a personal Microsoft account the server searches titles only), arrow keys move through them, and the last line searches mail. Enter lists every match in a pane beside the calendar, by date with a line at today, a repeating event once; it stays open while you open them |
| Folder list | ✅ Short (Inbox, Drafts, Sent and Outbox always, plus the folder you are in and anything unread) or Full, as in Outlook (Settings > Appearance); hidden or shown for every view, and folded by itself in a narrow window |
| Mail, Calendar and People | ✅ tabs at the top of the folder pane; a slim column when it is hidden |
| Search folders | **M** |
| Create, rename, delete folders | ✅ from the folder right-click menu, subfolders too; Outlook's own folders stay put (Gmail: labels) |
| Mark all as read; empty Deleted Items or Junk | ✅ from the folder right-click menu. A big folder is worked through to the end: a notice counts as it goes and has Stop, and anything left is said (Gmail empties Trash and Spam by itself) |
| Sort subfolders A to Z | ✅ from a parent folder's right-click menu, with Undo |
| Collapse or expand all accounts | ✅ right-click an account heading, or Alt+click it |
| Quick Steps | ✅ mark, flag, categorize (**M**) and file in one go, from the right-click menu, More, the toolbar, Ctrl+K or Ctrl+Shift+1 to 9; one Undo for all of it |
| Sweep | ✅ delete a sender's mail in a folder: all, all and later ones (**M** rule), all but the latest, or older than 10 days; one Undo |

## Calendar

| Outlook | Mailroom |
|---|---|
| Work week, week, month | ✅ |
| Arrow keys in the grid | ✅ days in Month, half hours in the week views; Page Up/Down, Home/End; Enter opens the event there or a new one |
| Day view | ✅ also from a week's day heading |
| Events over several days | ✅ start and end dates in the editor; opens whole from any of its days |
| Date and time pickers | ✅ the date opens a month; times type freely or pick from half hours, the end list shows each length; moving the start carries the end along |
| Default meeting length | ✅ Settings > Calendar; 45 minutes unless changed |
| Open a .ics file | ✅ Open with Mailroom: pick the calendar, and its events are added at your local time |
| Several calendars, colours, show and hide | ✅ |
| Recurring events and exceptions | ✅ this event, this and following, or all |
| Drag to move | ✅ timed events to another time or day; all-day chips to another day; any event in Month; an event over several days moves as a whole; a repeating one asks this event or the series |
| Duplicate, copy, cut and paste | ✅ Duplicate opens the editor filled in; Ctrl+C / Ctrl+X on an event, Ctrl+V at the grid's place (or right-click a slot). A copy pastes without attendees unless you choose "Paste with attendees…"; a cut is a move; both undo |
| Answer invites | ✅ Accept, Tentative, Decline, in the message or from its right-click menu in the list |
| Forward a meeting | ✅ the invitation itself, with its join link: Microsoft tells the organiser and takes a note; Google adds the person as a guest when the organiser allows it |
| Propose a new time | ✅ Tentative or Decline with another time, from the invite or the event's menu; an answer to your meeting shows the proposed time with Accept proposal (**M**) |
| Join online meetings | ✅ Teams, Zoom, Google Meet and Webex; Join on the event from ten minutes before, and beside the next meeting in the empty reading pane |
| New Teams meeting | **M** |
| Scheduling assistant | **M** each person's day and times that suit everyone |
| Reminders | ✅ desktop notifications |
| Shared calendars | ✅ read-only ones stay read-only |
| Create a new calendar | ✅ (**M**) Add calendar in the folder pane: a name, one of Outlook's colours, and which account |

## People

| Outlook | Mailroom |
|---|---|
| Contacts: add, edit, delete | **M** |
| Contact lists | **M** make, rename and delete them, add and remove people; type a list's name in To to add everyone |
| Contact card | ✅ |
| Directory lookup | **M** |

## On the desktop

| Outlook | Mailroom |
|---|---|
| Notifications | ✅ once per message, Focused only; a burst of 4 or more is one summary that opens the Inbox |
| Quiet hours | ✅ between two times each night, and all day on chosen days (Settings > Mail); one notification afterwards says what is still unread. "Always alert me for" and meeting reminders still come through |
| Always alert me for | ✅ chosen senders (address or @domain) and subject words always get their own notification, optional sound: in any folder (even one a rule moved it to), from Other, with general alerts off; right-click a message to add its sender |
| Works offline | ✅ local cache; Outbox survives a restart; read, flag, archive, delete and move made offline wait (with a clock on the row) and reach the server in order when it can be reached, for up to seven days |
| Keyboard shortcuts | ✅ Outlook's (Ctrl+R, Ctrl+Shift+R, Insert, Ctrl+Q…) |
| Dialogs and menus by keyboard | ✅ a dialog takes the focus, Tab stays inside, Escape closes it and puts the focus back; a question that deletes opens on Cancel; a menu moves with the arrow keys |
| Go to Folder (Ctrl+Y) | ✅ every folder in the profile, Favorites first, type to find |
| Search or run a command (Ctrl+K) | ✅ commands with their shortcuts, folders, events, people, or a search of your mail, from one box |
| Default mail app | ✅ mailto: links (Omarchy) |
| Links to a message | ✅ mailroom://message/… opens one message, even after it was moved; it only opens, and marks nothing read (Omarchy) |
| Follows the desktop theme | ✅ Omarchy colours, font and corners, live; optionally a proportional font in the message list |
| Unread count in the bar | ✅ Omarchy bar widget; click opens, goes to or hides Mailroom |
| Global shortcut | ✅ Super+Shift+E (Omarchy) |
| Tray icon | ✅ |
