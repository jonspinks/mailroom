//! Moving an install from its old name. Up to 0.35 this app was Nowtlook:
//! its folders, keyring items and webview data carried that name. Up to
//! 0.36 its id was com.engrained.mailroom, which named the webview data. The first
//! Mailroom to start moves them across, before the webview opens (it reads
//! its saved settings from the data folder). Each step only runs while the
//! old thing exists and the new one does not, so it is safe on every start.

use crate::auth::Vault;
use std::path::{Path, PathBuf};

pub const OLD_NAME: &str = "nowtlook";
const NEW_NAME: &str = "mailroom";
/// The Tauri identifier names the webview's folders: Nowtlook's, then
/// Mailroom's first, then this one.
const OLD_IDS: [&str; 2] = ["com.engrained.mailroom", "com.engrained.nowtlook"];
const NEW_ID: &str = "io.github.jonspinks.mailroom";

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".into()))
}

fn data_home() -> PathBuf {
    match std::env::var("XDG_DATA_HOME") {
        Ok(dir) if dir.starts_with('/') => PathBuf::from(dir),
        _ => home().join(".local").join("share"),
    }
}

/// Folder pairs to move: the app's own, then the webview's (named after the
/// Tauri identifier).
fn folder_pairs(home: &Path, data: &Path) -> Vec<(PathBuf, PathBuf)> {
    let mut pairs = Vec::new();
    for base in [home.join(".config"), home.join(".local").join("state"), home.join(".cache")] {
        pairs.push((base.join(OLD_NAME), base.join(NEW_NAME)));
    }
    // The newer old id first: where both exist, it holds the newer data.
    for old_id in OLD_IDS {
        pairs.push((data.join(old_id), data.join(NEW_ID)));
        pairs.push((home.join(".cache").join(old_id), home.join(".cache").join(NEW_ID)));
    }
    pairs
}

/// Move each old folder to its new name when only the old one exists. A
/// rename on the same filesystem is atomic, so mail.db and its journal move
/// together. Returns what moved, for the log.
fn move_folders(pairs: &[(PathBuf, PathBuf)]) -> Vec<String> {
    let mut moved = Vec::new();
    for (old, new) in pairs {
        if old.is_dir() && !new.exists() && std::fs::rename(old, new).is_ok() {
            moved.push(format!("{} -> {}", old.display(), new.display()));
        }
    }
    moved
}

/// A copy of the old app still running would keep writing to the old
/// folders (and mail.db) while we move them. Leave everything for next time.
fn old_app_running() -> bool {
    let me = std::process::id().to_string();
    let Ok(procs) = std::fs::read_dir("/proc") else { return false };
    procs.flatten().any(|entry| {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        name.chars().all(|c| c.is_ascii_digit())
            && name != me
            && std::fs::read_to_string(entry.path().join("comm")).map(|comm| comm.trim() == OLD_NAME).unwrap_or(false)
    })
}

/// Move what the keyring holds under the old service name to the new one,
/// through the same store the rest of the app uses. A keyring that is not
/// there, not ready or left locked moves nothing and stops nothing: the old
/// items stay where they are, and the next start asks again.
fn move_keyring(old_name: &str, new_name: &str) -> usize {
    use crate::auth::Service;
    let Ok(users) = crate::auth::keyring_users(old_name) else { return 0 };
    move_secrets(&users, &Service(old_name), &Service(new_name))
}

/// Copy each secret saved under the old name to the new one (a save reads
/// it back), then delete the old item. Where the new one already exists it
/// wins and the old item just goes. Anything that can't be read or saved
/// now is left for a later start.
fn move_secrets(users: &[String], old: &dyn Vault, new: &dyn Vault) -> usize {
    let mut moved = 0;
    for user in users {
        match new.get(user) {
            Ok(Some(_)) => {}
            Ok(None) => {
                let Ok(Some(secret)) = old.get(user) else { continue };
                if new.set(user, &secret).is_err() {
                    continue;
                }
                new.mark_used();
            }
            Err(_) => continue,
        }
        if old.delete(user).is_ok() {
            moved += 1;
        }
    }
    moved
}

/// Everything that has to happen before the webview starts.
pub fn before_start() {
    if old_app_running() {
        eprintln!("mailroom: Nowtlook is still running, so its settings were not moved yet");
        return;
    }
    let moved = move_folders(&folder_pairs(&home(), &data_home()));
    let secrets = move_keyring(OLD_NAME, NEW_NAME);
    if !moved.is_empty() || secrets > 0 {
        let note = format!("moved from Nowtlook: {}; {} keyring item(s)", moved.join(", "), secrets);
        eprintln!("mailroom: {note}");
        log(&note);
    }
}

/// A line in ~/.local/state/mailroom/mailroom.log, which the old name's log
/// becomes.
fn log(note: &str) {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let dir = home().join(".local").join("state").join(NEW_NAME);
    let old_log = dir.join(format!("{OLD_NAME}.log"));
    let new_log = dir.join(format!("{NEW_NAME}.log"));
    if old_log.is_file() && !new_log.exists() {
        let _ = std::fs::rename(&old_log, &new_log);
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    if std::fs::create_dir_all(&dir).is_ok() {
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).mode(0o600).open(new_log) {
            let _ = writeln!(file, "{stamp} {note}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_move_once_and_never_over_new_ones() {
        let root = std::env::temp_dir().join(format!("mailroom-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let home = root.join("home");
        let data = home.join(".local/share");
        std::fs::create_dir_all(home.join(".config/nowtlook")).unwrap();
        std::fs::write(home.join(".config/nowtlook/mail.db"), "db").unwrap();
        std::fs::create_dir_all(data.join("com.engrained.nowtlook/localstorage")).unwrap();
        // Both names in state: the new one is kept as it is.
        std::fs::create_dir_all(home.join(".local/state/nowtlook")).unwrap();
        std::fs::create_dir_all(home.join(".local/state/mailroom")).unwrap();
        std::fs::write(home.join(".local/state/mailroom/keep"), "new").unwrap();

        let pairs = folder_pairs(&home, &data);
        let moved = move_folders(&pairs);
        assert_eq!(moved.len(), 2, "{moved:?}");
        assert_eq!(std::fs::read_to_string(home.join(".config/mailroom/mail.db")).unwrap(), "db");
        assert!(!home.join(".config/nowtlook").exists());
        assert!(data.join("io.github.jonspinks.mailroom/localstorage").is_dir());
        assert!(home.join(".local/state/nowtlook").is_dir(), "old state left beside a new one");
        assert_eq!(std::fs::read_to_string(home.join(".local/state/mailroom/keep")).unwrap(), "new");
        assert!(move_folders(&pairs).is_empty(), "nothing moves twice");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_first_mailroom_id_moves_to_the_new_one() {
        let root = std::env::temp_dir().join(format!("mailroom-migrate-id-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let home = root.join("home");
        let data = home.join(".local/share");
        std::fs::create_dir_all(data.join("com.engrained.mailroom/localstorage")).unwrap();
        std::fs::write(data.join("com.engrained.mailroom/localstorage/keep"), "0.36").unwrap();
        // An older Nowtlook folder left behind never wins over it.
        std::fs::create_dir_all(data.join("com.engrained.nowtlook/localstorage")).unwrap();
        move_folders(&folder_pairs(&home, &data));
        assert_eq!(std::fs::read_to_string(data.join("io.github.jonspinks.mailroom/localstorage/keep")).unwrap(), "0.36");
        assert!(!data.join("com.engrained.mailroom").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn old_secrets_move_once_and_wait_for_a_keyring_that_is_not_ready() {
        use crate::auth::{FakeVault, Shut};
        let users = vec!["tokens".to_string(), "both".to_string()];
        let (old, new) = (FakeVault::default(), FakeVault::default());
        old.held.borrow_mut().insert("tokens".into(), "secret-1".into());
        old.held.borrow_mut().insert("both".into(), "stale".into());
        new.held.borrow_mut().insert("both".into(), "current".into());
        // Not ready, or locked: nothing moves, nothing is lost, no panic.
        for why in [Shut::Away, Shut::Locked] {
            new.down.set(Some(why));
            assert_eq!(move_secrets(&users, &old, &new), 0);
            new.down.set(None);
            old.down.set(Some(why));
            assert_eq!(move_secrets(&users, &old, &new), 0);
            old.down.set(None);
            assert_eq!(old.held.borrow().len(), 2, "an old item went before it was moved");
            assert_eq!(new.held.borrow().get("tokens"), None);
        }
        // The next start, with the keyring open, moves them.
        assert_eq!(move_secrets(&users, &old, &new), 2);
        assert_eq!(new.held.borrow().get("tokens").map(String::as_str), Some("secret-1"));
        assert_eq!(new.held.borrow().get("both").map(String::as_str), Some("current"), "the new name's own item wins");
        assert!(old.held.borrow().is_empty());
        assert!(new.used(), "a keyring that took them is this machine's");
        // What is left to find under the old name is all that is asked for.
        let left: Vec<String> = old.held.borrow().keys().cloned().collect();
        assert_eq!(move_secrets(&left, &old, &new), 0, "nothing moves twice");
    }

    #[test]
    fn a_missing_keyring_does_not_stop_the_start() {
        // As on CI: no Secret Service. Nothing to move, and no error.
        if crate::auth::keyring_users("mailroom-test-old").is_err() {
            assert_eq!(move_keyring("mailroom-test-old", "mailroom-test-new"), 0);
        }
    }

    /// Needs the session keyring, so not run by default:
    ///   cargo test keyring_items_move -- --ignored
    #[test]
    #[ignore]
    fn keyring_items_move() {
        use crate::auth::Service;
        let (old, new) = (Service("mailroom-test-old"), Service("mailroom-test-new"));
        old.set("tokens", "secret-1").unwrap();
        old.set("both", "stale").unwrap();
        new.set("both", "current").unwrap();
        assert_eq!(move_keyring(old.0, new.0), 2);
        assert_eq!(new.get("tokens"), Ok(Some("secret-1".to_string())));
        assert_eq!(new.get("both"), Ok(Some("current".to_string())));
        assert_eq!(old.get("tokens"), Ok(None));
        assert_eq!(old.get("both"), Ok(None));
        assert_eq!(move_keyring(old.0, new.0), 0);
        let _ = new.delete("tokens");
        let _ = new.delete("both");
    }
}
