# Mailroom: notes for Claude

## Version numbers

Every pull request that changes how the app behaves bumps the version. That
includes bug fixes, security fixes and dependency updates that ship in the app.
Bump the third digit (2.2.6 → 2.2.7) unless the owner asks for a larger bump.

- Bump once per pull request, not once per commit. If the PR already raises the
  version above main's, leave it.
- A PR that only changes tests, CI, docs or these notes needs no bump.
- Put the new version in the PR title, for example "… (2.2.7)". PR titles appear
  in the app's What's new list, so write them for end users.

The version is in six places. Change all of them together:

- `src-tauri/Cargo.toml`: `version = "…"` under `[package]`
- `src-tauri/Cargo.lock`: the `version` line under `name = "mailroom"`
- `src-tauri/tauri.conf.json`: `"version"`
- `js/app.js`: `const APP_VERSION = "…";`
- `index.html`: `#app-version` and `#settings-version`
- `docs/index.html`: the meta description, the sidebar, "What this version is"
  and the footer

Don't find-and-replace the old version across `js/`. An SVG path in the compose
toolbar (`js/compose.js`) contains the same digits (for example `2.2.6`). Edit
the `APP_VERSION` line in `js/app.js` only. Afterwards run `git grep -n '<old version>'`: the only
match left should be that SVG path.
