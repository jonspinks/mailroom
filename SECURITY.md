# Security

## Reporting a problem

Please report security problems privately, through GitHub's
[private vulnerability reporting](https://github.com/jonspinks/mailroom/security/advisories/new)
(the **Security** tab, then **Report a vulnerability**). Please don't open a
public issue for one. You'll get an answer, and a fix goes out as a signed
release (see [Updates](#updates)) with a note in the release.

Only the latest release is supported.

## What Mailroom protects against

Mailroom shows mail written by strangers, holds sign-in tokens for your
accounts, and can send mail on your behalf. It is built on the assumption
that any message may be hostile: written to run code, track you, steal
tokens, or steer the AI assistant. Mailroom talks only to Microsoft, Google
and, if you add a key, your AI provider. There is no Mailroom server.

It does not try to protect you from someone who already runs code as your
user on your machine: they can read the keyring and the mail cache as
Mailroom does.

## The controls

**Mail content**
- Every message is cleaned before it is shown, in an inert document that
  never runs anything. Scripts, frames, objects, SVG, MathML, form fields,
  event handlers, `javascript:` links and the like are removed; links and
  sources keep only a short list of URL schemes. Sender CSS is kept
  only after checking, scoped to the message, and cannot cover Mailroom's own
  interface.
- The app runs under a strict Content Security Policy: scripts only from the
  app itself (no inline script), no plugins, no frames, no forms. Even markup
  that got past the cleaner could not run script.
- Remote pictures are blocked until you allow them, per message or per
  sender. A Safe sender only counts when the provider says the mail really
  came from them (DMARC or aligned DKIM; for Exchange, an internal sender).
  Tracking tricks (escaped URLs, CSS backgrounds, hidden pixels) are caught
  by the same blocking.
- When the app itself has to fetch a picture: https only, never to this
  machine or the local network (the address is resolved, checked and pinned),
  a few checked redirects at most, no cookies, a time and size limit, and only
  raster images, recognised by their first bytes.
- Attachments that a browser could run (HTML, SVG, MHT) are never handed to
  another app to open.

**Accounts and keys**
- Sign-in uses OAuth with PKCE and a check of the `state` value, through a
  listener on 127.0.0.1 that lives only for the sign-in. You register your
  own Microsoft and Google apps; no client secret is shared with anyone else.
- Tokens and AI keys are kept in the system keyring (Secret Service). A
  keyring that is locked, or installed but not answering, is waited for:
  Mailroom says so and writes nothing to disk behind it. They go to a file
  only your user can read (mode 0600, in `~/.config/mailroom`) in these
  cases only:
  - the session bus has no Secret Service at all: nothing owns
    `org.freedesktop.secrets` and nothing can be started for it. That is a
    computer with no keyring installed, one whose keyring has been removed
    (noted in `~/.local/state/mailroom/mailroom.log`), or a password
    manager that provides the keyring only while it runs and is closed;
  - the session bus could not be asked, on a computer whose keyring has
    never held a Mailroom secret (`~/.config/mailroom/keyring-used` records
    that it has);
  - a keyring that has never held one is not answering, and the secret is
    already in such a file.

  The file moves into the keyring, and is deleted, the next time the keyring
  answers. The mail cache is a private SQLite file in your home folder.

**The AI assistant** (only if you add a key)
- Mail goes to the model as quoted data between marker lines that the mail
  cannot reproduce, with a standing instruction that nothing inside them is an
  instruction. The assistant proposes; you send.

**Updates**
- Settings > Software installs only a release tag signed with a key listed in
  [`release-signers`](release-signers), read from the version you already
  run. A new key can only arrive in a release signed by the old one. See the
  README for checking a tag by hand.

## How it is checked

- Every change: the Rust and browser test suites, including hostile-mail
  cases (script, CSS tricks, tracking pixels) run against the real Content
  Security Policy.
- Every week: RustSec and npm advisories, a secret scan of the whole history,
  GitHub CodeQL, and Dependabot updates.

## Known limits

- The sign-in listener is on 127.0.0.1, so on a machine shared with other
  users, another local user could try to answer it while it is open (up to
  five minutes). The PKCE verifier and `state` check mean a stray answer cannot sign
  anyone in as you, but it can make your sign-in fail.
- Mail is cleaned in the app's own page, not a separate sandboxed frame. The
  Content Security Policy is the second line of defence.
