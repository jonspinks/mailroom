//! The Outbox and the notes passed between windows.
//!
//! These used to live in the page's localStorage, which gives up at a few
//! megabytes, so one picture in a message could drop the Outbox and the
//! hand-off with it. They are files in the config directory now: one name
//! each, private to this user, and never a path the page can choose.

use std::io::Write;
use std::path::{Path, PathBuf};

const MAX_BYTES: usize = 64 * 1024 * 1024;

fn allowed(key: &str) -> bool {
    matches!(key, "outbox" | "mail-event" | "compose" | "reply" | "read-pop")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Verb {
    Put,
    Read,
    Take,
}

/// Which window may do what with which note. Every window holds the three
/// store commands, so without this a reading window, which cannot send,
/// could queue a send for the main window to make, or read the Outbox.
///
/// - The main window owns the Outbox and takes the queued send.
/// - The compose window leaves a queued send, and picks up the draft it
///   was opened for.
/// - The reading window picks up its message, and leaves a reply for the
///   compose window (clearing an old one first). It never sees the Outbox,
///   a queued send, or a draft.
pub fn permitted(window: &str, verb: Verb, key: &str) -> bool {
    match (window, key) {
        ("main", _) => allowed(key),
        ("compose", "mail-event") => verb == Verb::Put,
        ("compose", "compose" | "reply") => true,
        ("read", "compose") => verb == Verb::Put,
        ("read", "reply") => verb != Verb::Read,
        ("read", "read-pop") => true,
        _ => false,
    }
}

/// The same refusal a wrong name gets: nothing to tell a window that asks
/// for a note that is not its own.
fn checked(window: &str, verb: Verb, key: &str) -> Result<(), String> {
    if permitted(window, verb, key) {
        return Ok(());
    }
    Err(if verb == Verb::Put { "That could not be saved." } else { "That could not be read." }.into())
}

fn dir() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".config").join("mailroom").join("handoff")
}

fn path_in(dir: &Path, key: &str) -> Result<PathBuf, String> {
    if !allowed(key) {
        return Err("That could not be saved.".into());
    }
    Ok(dir.join(key))
}

pub fn put_in(dir: &Path, key: &str, value: &str) -> Result<(), String> {
    let path = path_in(dir, key)?;
    if value.len() > MAX_BYTES {
        return Err("That is too large to keep on this computer.".into());
    }
    if value.is_empty() {
        let _ = std::fs::remove_file(&path);
        return Ok(());
    }
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)
        .map_err(|_| "That could not be saved.".to_string())?;
    let tmp = dir.join(format!(".{key}.tmp"));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(&tmp)
        .map_err(|_| "That could not be saved.".to_string())?;
    file.write_all(value.as_bytes()).map_err(|_| "That could not be saved.".to_string())?;
    file.sync_all().map_err(|_| "That could not be saved.".to_string())?;
    std::fs::rename(&tmp, &path).map_err(|_| "That could not be saved.".to_string())?;
    Ok(())
}

pub fn read_in(dir: &Path, key: &str) -> Result<String, String> {
    let path = path_in(dir, key)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(text),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(_) => Err("That could not be read.".into()),
    }
}

pub fn take_in(dir: &Path, key: &str) -> Result<String, String> {
    let text = read_in(dir, key)?;
    if !text.is_empty() {
        let _ = std::fs::remove_file(path_in(dir, key)?);
    }
    Ok(text)
}

pub fn put(window: &str, key: &str, value: &str) -> Result<(), String> {
    checked(window, Verb::Put, key)?;
    put_in(&dir(), key, value)
}

pub fn read(window: &str, key: &str) -> Result<String, String> {
    checked(window, Verb::Read, key)?;
    read_in(&dir(), key)
}

pub fn take(window: &str, key: &str) -> Result<String, String> {
    checked(window, Verb::Take, key)?;
    take_in(&dir(), key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_named_notes_round_trip_and_a_take_removes_it() {
        let dir = std::env::temp_dir().join(format!("mailroom-handoff-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(put_in(&dir, "../outbox", "x").is_err());
        assert!(put_in(&dir, "tokens", "x").is_err());
        put_in(&dir, "outbox", r#"[{"id":"out-1"}]"#).unwrap();
        assert_eq!(read_in(&dir, "outbox").unwrap(), r#"[{"id":"out-1"}]"#);
        put_in(&dir, "read-pop", "body").unwrap();
        assert_eq!(take_in(&dir, "read-pop").unwrap(), "body");
        assert_eq!(read_in(&dir, "read-pop").unwrap(), "");
        put_in(&dir, "mail-event", "").unwrap();
        assert_eq!(read_in(&dir, "mail-event").unwrap(), "");
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.join("outbox")).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_window_only_reaches_its_own_notes() {
        use Verb::*;
        let may = [
            ("compose", Put, "mail-event"),
            ("compose", Put, "compose"),
            ("compose", Read, "compose"),
            ("compose", Take, "compose"),
            ("compose", Put, "reply"),
            ("compose", Read, "reply"),
            ("compose", Take, "reply"),
            ("read", Put, "compose"),
            ("read", Put, "reply"),
            ("read", Take, "reply"),
            ("read", Put, "read-pop"),
            ("read", Read, "read-pop"),
            ("read", Take, "read-pop"),
        ];
        let keys = ["outbox", "mail-event", "compose", "reply", "read-pop", "tokens", "../outbox", ""];
        for window in ["main", "compose", "read", "assist", "other", ""] {
            for verb in [Put, Read, Take] {
                for key in keys {
                    let expected = if window == "main" { allowed(key) } else { may.contains(&(window, verb, key)) };
                    assert_eq!(permitted(window, verb, key), expected, "{window} {verb:?} {key}");
                }
            }
        }
        // What matters most, by name: a window that cannot send cannot queue
        // a send, and only the main window touches the Outbox.
        assert!(!permitted("read", Put, "mail-event"));
        assert!(!permitted("read", Take, "mail-event"));
        assert!(!permitted("assist", Put, "mail-event"));
        assert!(!permitted("compose", Take, "mail-event"));
        for window in ["compose", "read", "assist"] {
            for verb in [Put, Read, Take] {
                assert!(!permitted(window, verb, "outbox"), "{window} {verb:?}");
            }
        }
        assert!(!permitted("read", Read, "compose") && !permitted("read", Take, "compose") && !permitted("read", Read, "reply"));
        // Refused before any file is touched.
        assert_eq!(put("read", "mail-event", "{}").unwrap_err(), "That could not be saved.");
        assert_eq!(read("compose", "outbox").unwrap_err(), "That could not be read.");
        assert_eq!(take("assist", "read-pop").unwrap_err(), "That could not be read.");
    }
}
