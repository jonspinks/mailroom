//! One way to catch a folder up, for Microsoft and for Google.
//!
//! The sync loop asks a `MailSource` for the network and a `MailCache` for
//! the disk. A test supplies both, so the "delta gone, clear the link, fill
//! the folder" path runs without either service (#309).

use crate::graph::{DeltaFill, LiveMessage, MailDelta, MessagePatch};
use crate::store::FolderSyncState;

pub struct FolderCatchUp {
    pub removed: Vec<String>,
    pub changed: Vec<LiveMessage>,
    /// The folder was empty, so this sync replaced it.
    pub replaced: bool,
}

/// What one folder's server can do. Graph and Gmail each implement it.
pub trait MailSource {
    fn trusted(&self, link: &str) -> bool;
    fn pull(&self, email: &str, folder: &str, link: &str) -> Result<MailDelta, String>;
    fn expired(&self, err: &str) -> bool;
    fn confirm_removals(&self, email: &str, folder: &str, since: &str, removed: Vec<String>) -> Vec<String>;
    fn fetch_since(&self, email: &str, folder: &str, since: &str) -> Result<Vec<LiveMessage>, String>;
    fn fetch_empty(&self, email: &str, folder: &str, since: &str) -> Result<Vec<LiveMessage>, String>;
    /// Fill an empty folder. A server whose listing also ends in a sync
    /// link (Graph's delta) returns it, and the folder is not walked a
    /// second time for one. The link is empty when there is none: the
    /// listing has no such link, or the walk stopped before its end.
    fn fill_empty(&self, email: &str, folder: &str, since: &str) -> Result<DeltaFill, String> {
        Ok(DeltaFill { messages: self.fetch_empty(email, folder, since)?, link: String::new() })
    }
    fn extra_removed(&self, email: &str, folder: &str, since: &str) -> Vec<String>;
    fn anchor(&self, email: &str, folder: &str, since: &str);
    fn recount_replace(&self) -> bool;
}

/// The cache the sync loop writes. The app uses SQLite; a test uses memory.
pub trait MailCache {
    fn load_link(&self, email: &str, folder: &str) -> Result<Option<String>, String>;
    fn clear_link(&self, email: &str, folder: &str) -> Result<(), String>;
    fn save_link(&self, email: &str, folder: &str, link: &str) -> Result<(), String>;
    fn state(&self, email: &str, folder: &str) -> Result<FolderSyncState, String>;
    fn patch(&self, email: &str, folder: &str, patches: &[MessagePatch]) -> Result<Vec<LiveMessage>, String>;
    fn apply(&self, email: &str, folder: &str, removed: &[String], changed: &[LiveMessage], link: &str) -> Result<(), String>;
    fn upsert(&self, email: &str, folder: &str, items: &[LiveMessage]) -> Result<(), String>;
    fn replace(&self, email: &str, folder: &str, items: &[LiveMessage]) -> Result<(), String>;
    fn recount(&self, email: &str, folder: &str) -> Result<(), String>;
}

/// Catch one folder up. A stored link is pulled. A link the server has
/// forgotten is cleared and the folder is filled again. An empty folder is
/// replaced; one that already has mail is merged from just before its newest.
pub fn catch_up(
    email: &str,
    folder: &str,
    full_since: &str,
    source: &dyn MailSource,
    cache: &dyn MailCache,
) -> Result<FolderCatchUp, String> {
    if let Some(link) = cache.load_link(email, folder)? {
        if source.trusted(&link) {
            match source.pull(email, folder, &link) {
                Ok(delta) => {
                    let removed = source.confirm_removals(email, folder, full_since, delta.removed);
                    let patched = cache.patch(email, folder, &delta.patched)?;
                    cache.apply(email, folder, &removed, &delta.changed, &delta.link)?;
                    let mut changed = delta.changed;
                    changed.extend(patched);
                    let mut removed = removed;
                    removed.extend(source.extra_removed(email, folder, full_since));
                    return Ok(FolderCatchUp { removed, changed, replaced: false });
                }
                Err(err) if source.expired(&err) => cache.clear_link(email, folder)?,
                Err(err) => return Err(err),
            }
        } else {
            cache.clear_link(email, folder)?;
        }
    }
    let state = cache.state(email, folder)?;
    if let Some(stamp) = state.newest.as_deref().and_then(crate::graph::overlap_stamp) {
        let changed = source.fetch_since(email, folder, &stamp)?;
        cache.upsert(email, folder, &changed)?;
        let removed = source.extra_removed(email, folder, full_since);
        source.anchor(email, folder, full_since);
        return Ok(FolderCatchUp { removed, changed, replaced: false });
    }
    if state.messages == 0 {
        let fill = source.fill_empty(email, folder, full_since)?;
        let changed = fill.messages;
        cache.replace(email, folder, &changed)?;
        if source.recount_replace() {
            cache.recount(email, folder)?;
        }
        // One walk fills the folder and keeps the link. A second walk runs
        // only when that walk did not reach a link, or it was not kept. (#300)
        let kept = !fill.link.is_empty() && source.trusted(&fill.link) && cache.save_link(email, folder, &fill.link).is_ok();
        if !kept {
            source.anchor(email, folder, full_since);
        }
        return Ok(FolderCatchUp { removed: Vec::new(), changed, replaced: true });
    }
    source.anchor(email, folder, full_since);
    Ok(FolderCatchUp { removed: Vec::new(), changed: Vec::new(), replaced: false })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct Mem {
        link: RefCell<Option<String>>,
        cleared: RefCell<bool>,
        state: FolderSyncState,
        applied: RefCell<Option<(Vec<String>, String)>>,
        replaced: RefCell<Vec<LiveMessage>>,
    }

    impl MailCache for Mem {
        fn load_link(&self, _: &str, _: &str) -> Result<Option<String>, String> {
            Ok(self.link.borrow().clone())
        }
        fn clear_link(&self, _: &str, _: &str) -> Result<(), String> {
            *self.link.borrow_mut() = None;
            *self.cleared.borrow_mut() = true;
            Ok(())
        }
        fn save_link(&self, _: &str, _: &str, link: &str) -> Result<(), String> {
            *self.link.borrow_mut() = Some(link.to_string());
            Ok(())
        }
        fn state(&self, _: &str, _: &str) -> Result<FolderSyncState, String> {
            Ok(self.state.clone())
        }
        fn patch(&self, _: &str, _: &str, _: &[MessagePatch]) -> Result<Vec<LiveMessage>, String> {
            Ok(Vec::new())
        }
        fn apply(&self, _: &str, _: &str, removed: &[String], _: &[LiveMessage], link: &str) -> Result<(), String> {
            *self.applied.borrow_mut() = Some((removed.to_vec(), link.to_string()));
            Ok(())
        }
        fn upsert(&self, _: &str, _: &str, _: &[LiveMessage]) -> Result<(), String> {
            Ok(())
        }
        fn replace(&self, _: &str, _: &str, items: &[LiveMessage]) -> Result<(), String> {
            *self.replaced.borrow_mut() = items.to_vec();
            Ok(())
        }
        fn recount(&self, _: &str, _: &str) -> Result<(), String> {
            Ok(())
        }
    }

    struct Fake {
        pull: Result<MailDelta, String>,
        filled: Vec<LiveMessage>,
        anchored: RefCell<bool>,
    }

    /// A server whose fill walk ends in a link, as Graph's delta does.
    struct Walked {
        filled: Result<DeltaFill, String>,
        listed: RefCell<bool>,
        anchored: RefCell<bool>,
    }

    impl MailSource for Walked {
        fn trusted(&self, link: &str) -> bool {
            link.starts_with("https://graph.microsoft.com/")
        }
        fn pull(&self, _: &str, _: &str, _: &str) -> Result<MailDelta, String> {
            Err("Graph refused the request (410 Gone).".into())
        }
        fn expired(&self, err: &str) -> bool {
            crate::errors::refusal_status(err) == Some(410)
        }
        fn confirm_removals(&self, _: &str, _: &str, _: &str, removed: Vec<String>) -> Vec<String> {
            removed
        }
        fn fetch_since(&self, _: &str, _: &str, _: &str) -> Result<Vec<LiveMessage>, String> {
            Ok(Vec::new())
        }
        fn fetch_empty(&self, _: &str, _: &str, _: &str) -> Result<Vec<LiveMessage>, String> {
            *self.listed.borrow_mut() = true;
            Ok(Vec::new())
        }
        fn fill_empty(&self, _: &str, _: &str, _: &str) -> Result<DeltaFill, String> {
            match &self.filled {
                Ok(fill) => Ok(DeltaFill { messages: fill.messages.clone(), link: fill.link.clone() }),
                Err(err) => Err(err.clone()),
            }
        }
        fn extra_removed(&self, _: &str, _: &str, _: &str) -> Vec<String> {
            Vec::new()
        }
        fn anchor(&self, _: &str, _: &str, _: &str) {
            *self.anchored.borrow_mut() = true;
        }
        fn recount_replace(&self) -> bool {
            false
        }
    }

    fn empty_cache(link: Option<&str>) -> Mem {
        Mem {
            link: RefCell::new(link.map(String::from)),
            cleared: RefCell::new(false),
            state: empty_state(),
            applied: RefCell::new(None),
            replaced: RefCell::new(Vec::new()),
        }
    }

    fn walked(filled: Result<DeltaFill, String>) -> Walked {
        Walked { filled, listed: RefCell::new(false), anchored: RefCell::new(false) }
    }

    impl MailSource for Fake {
        fn trusted(&self, link: &str) -> bool {
            link.starts_with("https://graph.microsoft.com/")
        }
        fn pull(&self, _: &str, _: &str, _: &str) -> Result<MailDelta, String> {
            self.pull.clone()
        }
        fn expired(&self, err: &str) -> bool {
            crate::errors::refusal_status(err) == Some(410)
        }
        fn confirm_removals(&self, _: &str, _: &str, _: &str, removed: Vec<String>) -> Vec<String> {
            removed
        }
        fn fetch_since(&self, _: &str, _: &str, _: &str) -> Result<Vec<LiveMessage>, String> {
            Ok(Vec::new())
        }
        fn fetch_empty(&self, _: &str, _: &str, _: &str) -> Result<Vec<LiveMessage>, String> {
            Ok(self.filled.clone())
        }
        fn extra_removed(&self, _: &str, _: &str, _: &str) -> Vec<String> {
            Vec::new()
        }
        fn anchor(&self, _: &str, _: &str, _: &str) {
            *self.anchored.borrow_mut() = true;
        }
        fn recount_replace(&self) -> bool {
            false
        }
    }

    fn empty_state() -> FolderSyncState {
        FolderSyncState { messages: 0, newest: None, delta_link: None }
    }

    fn message(id: &str) -> LiveMessage {
        LiveMessage {
            id: id.into(),
            thread: id.into(),
            subject: "Hello".into(),
            from_name: "Ada".into(),
            from_email: "ada@example.com".into(),
            received: "2026-12-01T12:00:00Z".into(),
            preview: String::new(),
            body_html: String::new(),
            unread: true,
            flagged: false,
            has_attachments: false,
            files: Vec::new(),
            to: Vec::new(),
            cc: Vec::new(),
            bcc: Vec::new(),
            reply_to: Vec::new(),
            categories: Vec::new(),
            importance: String::new(),
            invite: false,
            focus: String::new(),
            size: 0,
            due: String::new(),
        }
    }

    #[test]
    fn a_gone_delta_clears_the_link_and_fills_the_folder() {
        let cache = Mem {
            link: RefCell::new(Some("https://graph.microsoft.com/v1.0/me/messages/delta?$deltatoken=old".into())),
            cleared: RefCell::new(false),
            state: empty_state(),
            applied: RefCell::new(None),
            replaced: RefCell::new(Vec::new()),
        };
        let source = Fake {
            pull: Err("Graph refused the request (410 Gone).".into()),
            filled: vec![message("m1")],
            anchored: RefCell::new(false),
        };
        let caught = catch_up("ada@example.com", "inbox", "2026-07-01T00:00:00Z", &source, &cache).unwrap();
        assert!(*cache.cleared.borrow());
        assert!(cache.link.borrow().is_none());
        assert!(caught.replaced);
        assert_eq!(caught.changed.len(), 1);
        assert_eq!(cache.replaced.borrow()[0].id, "m1");
        assert!(*source.anchored.borrow());
    }

    #[test]
    fn a_refusal_that_mentions_410_in_its_body_keeps_the_link() {
        let cache = Mem {
            link: RefCell::new(Some("https://graph.microsoft.com/v1.0/me/messages/delta?$deltatoken=old".into())),
            cleared: RefCell::new(false),
            state: empty_state(),
            applied: RefCell::new(None),
            replaced: RefCell::new(Vec::new()),
        };
        let source = Fake {
            pull: Err("Graph refused the request (502 Bad Gateway). {\"error\":{\"message\":\"see (410)\"}}".into()),
            filled: Vec::new(),
            anchored: RefCell::new(false),
        };
        let err = match catch_up("ada@example.com", "inbox", "2026-07-01T00:00:00Z", &source, &cache) {
            Err(err) => err,
            Ok(_) => panic!("a 502 should stay an error"),
        };
        assert!(err.contains("(502"));
        assert!(!*cache.cleared.borrow());
        assert!(cache.link.borrow().is_some());
    }

    const WALK_LINK: &str = "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$deltatoken=new";

    #[test]
    fn an_empty_folder_is_filled_by_the_walk_that_finds_its_link() {
        let cache = empty_cache(None);
        let source = walked(Ok(DeltaFill { messages: vec![message("m1"), message("m2")], link: WALK_LINK.into() }));
        let caught = catch_up("ada@example.com", "inbox", "2026-07-01T00:00:00Z", &source, &cache).unwrap();
        assert!(caught.replaced);
        assert_eq!(cache.replaced.borrow().len(), 2);
        assert_eq!(cache.link.borrow().as_deref(), Some(WALK_LINK));
        // No second listing and no second walk.
        assert!(!*source.listed.borrow());
        assert!(!*source.anchored.borrow());
    }

    #[test]
    fn a_walk_that_stopped_early_leaves_no_link() {
        let cache = empty_cache(None);
        let source = walked(Ok(DeltaFill { messages: vec![message("m1")], link: String::new() }));
        catch_up("ada@example.com", "inbox", "2026-07-01T00:00:00Z", &source, &cache).unwrap();
        assert_eq!(cache.replaced.borrow().len(), 1);
        assert!(cache.link.borrow().is_none());
        assert!(*source.anchored.borrow());

        // A link from somewhere else is not kept either.
        let cache = empty_cache(None);
        let source = walked(Ok(DeltaFill { messages: vec![message("m1")], link: "https://example.com/delta".into() }));
        catch_up("ada@example.com", "inbox", "2026-07-01T00:00:00Z", &source, &cache).unwrap();
        assert!(cache.link.borrow().is_none());
        assert!(*source.anchored.borrow());

        // A walk that failed stores nothing and keeps no link.
        let cache = empty_cache(None);
        let source = walked(Err("Could not reach Microsoft Graph.".into()));
        assert!(catch_up("ada@example.com", "inbox", "2026-07-01T00:00:00Z", &source, &cache).is_err());
        assert!(cache.replaced.borrow().is_empty());
        assert!(cache.link.borrow().is_none());
    }

    #[test]
    fn a_gone_link_is_cleared_before_the_walk_fills_the_folder() {
        let cache = empty_cache(Some("https://graph.microsoft.com/v1.0/me/messages/delta?$deltatoken=old"));
        let source = walked(Ok(DeltaFill { messages: vec![message("m1")], link: WALK_LINK.into() }));
        let caught = catch_up("ada@example.com", "inbox", "2026-07-01T00:00:00Z", &source, &cache).unwrap();
        assert!(*cache.cleared.borrow());
        assert!(caught.replaced);
        assert_eq!(cache.link.borrow().as_deref(), Some(WALK_LINK));
    }
}
