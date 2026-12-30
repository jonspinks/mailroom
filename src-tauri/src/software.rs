//! Settings > Software: the installed version, checking GitHub for a newer
//! one, updating with scripts/mailroom-update, and restarting.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Instant;

/// The update script this copy started, and when.
static RUNNING: Mutex<Option<(Child, Instant)>> = Mutex::new(None);

/// The clone Mailroom runs from: the binary is src-tauri/target/<profile>/
/// inside it.
pub fn repo_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    exe.ancestors()
        .find(|dir| dir.join(".git").exists() && dir.join("scripts").join("mailroom-update").exists())
        .map(Path::to_path_buf)
}

/// Why there is nothing to update here. A copy from a package (the AUR's
/// mailroom, in /usr/bin) is updated by the package manager, not by git.
fn not_a_clone() -> String {
    let packaged = std::env::current_exe().map(|exe| exe.starts_with("/usr/")).unwrap_or(false);
    if packaged {
        "Mailroom was installed as a package, so update it with your package manager (on Arch: yay -Syu).".into()
    } else {
        "Mailroom is not running from a copy it can update.".into()
    }
}

fn git(repo: &Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new("git")
        .args(args)
        .current_dir(repo)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "git could not be run.".to_string())?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.lines().last().unwrap_or("git failed.").trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub current: String,
    pub latest: String,
    /// Changes on GitHub not yet here.
    pub behind: usize,
    /// Their titles, newest first.
    pub changes: Vec<String>,
    /// Edits in the clone would stop a clean update.
    pub local_changes: bool,
    /// The clone already holds `latest`, but it was never built: the update
    /// was interrupted, or its build failed.
    pub unfinished: bool,
    /// An update is being built now, perhaps started before Mailroom was
    /// closed and opened again.
    pub building: bool,
    /// Why a newer release than `latest` was passed over (unsigned, another
    /// key), when one was. Empty otherwise.
    #[serde(default)]
    pub refused: String,
    pub repo: String,
}

/// The newest signed release this copy may move to, from
/// scripts/mailroom-release (#96): Some((tag, version)), None when up to
/// date, or the reason it refused (unsigned, another key, not a
/// fast-forward). The updater runs the same script, so the two agree.
/// With it comes what the script said about a newer release it would not
/// take: it still answers with the older one it trusts, so that reason is on
/// stderr beside a success.
fn signed_release_said(repo: &Path) -> Result<(Option<(String, String)>, String), String> {
    let out = Command::new(repo.join("scripts").join("mailroom-release"))
        .arg("latest")
        .current_dir(repo)
        .env("MAILROOM_DIR", repo)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "The release check could not be run.".to_string())?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.lines().last().unwrap_or("The release check failed.").trim().to_string());
    }
    Ok((release_line(&String::from_utf8_lossy(&out.stdout)), refusal_line(&String::from_utf8_lossy(&out.stderr))))
}

/// The last thing the script said on stderr, as one short line.
fn refusal_line(text: &str) -> String {
    text.lines().map(str::trim).rfind(|line| !line.is_empty()).unwrap_or("").chars().take(300).collect()
}

/// "v2.1.2 2.1.2" → ("v2.1.2", "2.1.2"); anything else is no release.
fn release_line(text: &str) -> Option<(String, String)> {
    let mut parts = text.split_whitespace();
    let (tag, version) = (parts.next()?, parts.next()?);
    (parts.next().is_none() && tag.strip_prefix('v') == Some(version) && is_version(version)).then(|| (tag.to_string(), version.to_string()))
}

/// 2.10.0 is newer than 2.9.1. False when either is not a version.
fn newer(a: &str, b: &str) -> bool {
    let parts = |v: &str| v.split('.').map(|p| p.parse::<u32>().ok()).collect::<Option<Vec<_>>>();
    match (parts(a), parts(b)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// The version the clone was moved to, when that is a release newer than the
/// one running. The updater moves the clone first and builds second, so a
/// build that was interrupted or failed leaves it there, with nothing on
/// GitHub newer than it. A clone between releases, being worked on, is not
/// an update.
fn unbuilt_release(repo: &Path, current: &str) -> Option<String> {
    let conf = git(repo, &["show", "HEAD:src-tauri/tauri.conf.json"]).ok()?;
    let conf: serde_json::Value = serde_json::from_str(&conf).ok()?;
    let version = conf.get("version")?.as_str().filter(|v| is_version(v))?;
    let tagged = git(repo, &["rev-parse", "--verify", "--quiet", &format!("refs/tags/v{version}^{{commit}}")]).ok()?;
    let head = git(repo, &["rev-parse", "HEAD"]).ok()?;
    (tagged == head && newer(version, current)).then(|| version.to_string())
}

/// Whether some copy's update script holds the lock (scripts/mailroom-update).
fn building() -> bool {
    let lock = log_path().with_file_name("update.lock");
    lock.exists()
        && Command::new("flock")
            .args(["-n", "-E", "75"])
            .arg(&lock)
            .arg("true")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|s| s.code() == Some(75))
}

pub fn check(current: &str) -> Result<UpdateStatus, String> {
    let repo = repo_dir().ok_or_else(not_a_clone)?;
    let (release, refused) = signed_release_said(&repo)?;
    let mut status = status_of(&repo, current, release)?;
    status.building = building();
    status.refused = refused;
    Ok(status)
}

fn status_of(repo: &Path, current: &str, release: Option<(String, String)>) -> Result<UpdateStatus, String> {
    let unbuilt = unbuilt_release(repo, current);
    let upstream = match &release {
        Some((tag, _)) => format!("{tag}^{{commit}}"),
        None => "HEAD".to_string(),
    };
    // Counted from the release that is running, when the clone is past it.
    let running = format!("refs/tags/v{current}^{{commit}}");
    let base = if unbuilt.is_some() && git(repo, &["rev-parse", "--verify", "--quiet", &running]).is_ok() { running } else { "HEAD".to_string() };
    let mut behind: usize = git(repo, &["rev-list", "--count", &format!("{base}..{upstream}")])?.parse().unwrap_or(0);
    if unbuilt.is_some() {
        behind = behind.max(1);
    }
    let changes = if behind > 0 {
        git(repo, &["log", "--format=%s", "-n", "15", &format!("{base}..{upstream}")])?
            .lines()
            .filter(|l| !l.starts_with("Mark version"))
            .map(String::from)
            .collect()
    } else {
        Vec::new()
    };
    let unfinished = release.is_none() && unbuilt.is_some();
    let latest = release.map(|(_, version)| version).or(unbuilt).unwrap_or_default();
    // Copies from before 2.9.11 still track Tauri's generated schemas, and a
    // build rewrites them. They are not edits that would stop an update.
    let local_changes = !git(repo, &["status", "--porcelain", "--untracked-files=no", "--", ".", ":!src-tauri/gen/schemas"])?.is_empty();
    Ok(UpdateStatus {
        current: current.to_string(),
        latest: if latest.is_empty() { current.to_string() } else { latest },
        behind,
        changes,
        local_changes,
        unfinished,
        building: false,
        refused: String::new(),
        repo: repo.display().to_string(),
    })
}

/// One change already in this copy, for "What's new" (2026-11-09).
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    /// The day it landed, YYYY-MM-DD.
    pub date: String,
    pub title: String,
    /// The version its title names, as in "Print a message (1.1.0)".
    pub version: String,
    /// Its pull request on GitHub; 0 if none.
    pub pr: u32,
}

/// The newest changes on this copy's branch, newest first. Each pull
/// request is one squashed commit whose title ends "(x.y.z) (#n)".
pub fn whats_new(limit: usize) -> Result<Vec<Change>, String> {
    let repo = repo_dir().ok_or("Mailroom is not running from a copy with its history.")?;
    let log = git(&repo, &["log", "--first-parent", "-n", &limit.to_string(), "--format=%cs%x09%s", "HEAD"])?;
    Ok(log.lines().filter_map(change_from).collect())
}

fn change_from(line: &str) -> Option<Change> {
    let (date, subject) = line.split_once('\t')?;
    let subject = subject.trim();
    if subject.is_empty() || subject.starts_with("Merge ") || subject.starts_with("Mark version") {
        return None;
    }
    let (rest, pr) = match subject.rsplit_once(" (#") {
        Some((rest, tail)) if tail.ends_with(')') => match tail[..tail.len() - 1].parse::<u32>() {
            Ok(n) => (rest.trim_end(), n),
            Err(_) => (subject, 0),
        },
        _ => (subject, 0),
    };
    let (title, version) = match rest.rsplit_once(" (") {
        Some((head, tail)) if tail.ends_with(')') && is_version(&tail[..tail.len() - 1]) => (head.trim_end(), tail[..tail.len() - 1].to_string()),
        _ => (rest, String::new()),
    };
    Some(Change { date: date.trim().to_string(), title: title.to_string(), version, pr })
}

fn is_version(text: &str) -> bool {
    let parts: Vec<&str> = text.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
}

pub fn log_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".local/state/mailroom/update.log")
}

/// Start the update script on its own. It builds, then closes this copy and
/// starts the new one; if the build fails, this copy keeps running.
pub fn update() -> Result<(), String> {
    let repo = repo_dir().ok_or_else(not_a_clone)?;
    let log = log_path();
    if let Some(dir) = log.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    // Check first: a second click must not empty the running update's log.
    let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((child, _)) = running.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return Err("An update is already running.".into());
        }
    }
    if building() {
        return Err("An update is already being built. Mailroom restarts when it is done.".into());
    }
    let out = std::fs::File::create(&log).map_err(|_| "The update log could not be written.".to_string())?;
    let err = out.try_clone().map_err(|_| "The update log could not be written.".to_string())?;
    let child = Command::new("setsid")
        .arg(repo.join("scripts").join("mailroom-update"))
        .env("MAILROOM_DIR", &repo)
        // The script stops exactly this process, after checking its program file.
        .env("MAILROOM_PID", std::process::id().to_string())
        .current_dir(&repo)
        .stdin(Stdio::null())
        .stdout(out)
        .stderr(err)
        .spawn()
        .map_err(|_| "The update could not be started.".to_string())?;
    *running = Some((child, Instant::now()));
    Ok(())
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    /// "idle", "fetch", "build", "restart", "done" or "failed".
    pub stage: String,
    /// The crate being compiled, when building.
    pub detail: String,
    pub elapsed: u64,
    /// How long the last update took to build, in seconds; 0 when unknown.
    pub estimate: u64,
}

/// Where the running update has got to, read from its log.
pub fn progress() -> UpdateProgress {
    let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    let Some((child, started)) = running.as_mut() else {
        return UpdateProgress { stage: "idle".into(), ..Default::default() };
    };
    let exited = child.try_wait().ok().flatten();
    let log = std::fs::read_to_string(log_path()).unwrap_or_default();
    let estimate = std::fs::read_to_string(log_path().with_file_name("update-seconds"))
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0);
    let (stage, detail) = progress_in(&log, exited.map(|s| s.success()));
    UpdateProgress { stage, detail, elapsed: started.elapsed().as_secs(), estimate }
}

/// The stage and current crate from the script's log; `exited` is whether it
/// finished cleanly, once it has.
fn progress_in(log: &str, exited: Option<bool>) -> (String, String) {
    if exited == Some(false) {
        return ("failed".into(), String::new());
    }
    let mut stage = "fetch";
    let mut detail = String::new();
    for line in log.lines().map(str::trim) {
        if line.starts_with("Building Mailroom") {
            stage = "build";
        } else if line.starts_with("Restarting Mailroom") {
            stage = "restart";
        } else if let Some(rest) = line.strip_prefix("Compiling ") {
            detail = rest.split_whitespace().next().unwrap_or("").to_string();
        }
    }
    if exited == Some(true) {
        stage = "done";
    }
    (stage.into(), if stage == "build" { detail } else { String::new() })
}

/// The end of the last update's log, to show what went wrong.
pub fn update_log() -> String {
    let text = std::fs::read_to_string(log_path()).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(20)..].join("\n")
}

/// Start a fresh copy once this one has exited, then exit.
pub fn restart(app: &tauri::AppHandle) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|_| "Mailroom could not find itself.".to_string())?;
    let pid = std::process::id().to_string();
    Command::new("setsid")
        .args(["sh", "-c", "while kill -0 \"$1\" 2>/dev/null; do sleep 0.2; done; exec \"$2\"", "mailroom-restart", &pid])
        .arg(&exe)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Mailroom could not restart.".to_string())?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{change_from, Change};

    #[test]
    fn a_passed_over_release_gives_its_reason() {
        assert_eq!(super::refusal_line(""), "");
        assert_eq!(super::refusal_line("fetching\n\nv9.9.9 is not signed by a key this copy trusts.\n\n"), "v9.9.9 is not signed by a key this copy trusts.");
        assert_eq!(super::refusal_line(&"x".repeat(900)).len(), 300);
    }

    #[test]
    fn whats_new_reads_squashed_pull_request_titles() {
        let c = |date: &str, title: &str, version: &str, pr| Change { date: date.into(), title: title.into(), version: version.into(), pr };
        assert_eq!(change_from("2026-11-09\tPrint a message (1.1.0) (#20)"), Some(c("2026-11-09", "Print a message", "1.1.0", 20)));
        assert_eq!(change_from("2026-11-08\trand 0.10; no build warnings (#12)"), Some(c("2026-11-08", "rand 0.10; no build warnings", "", 12)));
        assert_eq!(change_from("2026-11-08\tMailroom 1.0.0"), Some(c("2026-11-08", "Mailroom 1.0.0", "", 0)));
        // A bracket that is not a version stays in the title.
        assert_eq!(change_from("2026-11-08\tDependencies: tauri (Linux) (#14)"), Some(c("2026-11-08", "Dependencies: tauri (Linux)", "", 14)));
        assert_eq!(change_from("2026-11-08\tMerge branch 'x'"), None);
        assert_eq!(change_from("no tab here"), None);
    }

    #[test]
    fn versions_are_compared_as_numbers() {
        assert!(super::newer("2.10.0", "2.9.1"));
        assert!(super::newer("2.3.8", "2.3.4"));
        assert!(!super::newer("2.3.8", "2.3.8"));
        assert!(!super::newer("2.3.4", "2.3.8"));
        assert!(!super::newer("", "2.3.8"));
    }

    // The updater moves the clone, then builds. Closed in between, Mailroom
    // kept running 2.3.4 and said it was the latest (2026-12-26).
    #[test]
    fn an_update_that_was_never_built_is_still_offered() {
        let repo = std::env::temp_dir().join(format!("mailroom-unbuilt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&repo);
        std::fs::create_dir_all(repo.join("src-tauri")).unwrap();
        let git = |args: &[&str]| {
            let same = ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false"];
            super::git(&repo, &[&same[..], args].concat()).unwrap()
        };
        git(&["init", "-q"]);
        let commit = |version: &str, title: &str| {
            std::fs::write(repo.join("src-tauri/tauri.conf.json"), format!("{{ \"version\": \"{version}\", \"n\": \"{title}\" }}")).unwrap();
            git(&["add", "-A"]);
            git(&["commit", "-qm", title]);
        };
        commit("1.0.0", "First (1.0.0) (#1)");
        git(&["tag", "v1.0.0"]);
        let status = super::status_of(&repo, "1.0.0", None).unwrap();
        assert_eq!((status.behind, status.unfinished, status.latest.as_str()), (0, false, "1.0.0"));

        commit("1.0.1", "Second (1.0.1) (#2)");
        commit("1.0.2", "Third (1.0.2) (#3)");
        // Being worked on, with no release here: nothing to offer.
        let status = super::status_of(&repo, "1.0.0", None).unwrap();
        assert_eq!((status.behind, status.unfinished), (0, false));

        git(&["tag", "v1.0.2"]);
        let status = super::status_of(&repo, "1.0.0", None).unwrap();
        assert_eq!((status.behind, status.unfinished, status.latest.as_str()), (2, true, "1.0.2"));
        assert_eq!(status.changes, vec!["Third (1.0.2) (#3)", "Second (1.0.1) (#2)"]);
        // Built and running, it is up to date.
        let status = super::status_of(&repo, "1.0.2", None).unwrap();
        assert_eq!((status.behind, status.unfinished), (0, false));

        // A newer release has come since: that one is offered, with all of it.
        commit("1.0.3", "Fourth (1.0.3) (#4)");
        git(&["tag", "v1.0.3"]);
        git(&["checkout", "-q", "v1.0.2"]);
        let status = super::status_of(&repo, "1.0.0", Some(("v1.0.3".into(), "1.0.3".into()))).unwrap();
        assert_eq!((status.behind, status.unfinished, status.latest.as_str()), (3, false, "1.0.3"));
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn a_release_line_is_a_tag_and_its_version() {
        assert_eq!(super::release_line("v2.1.2 2.1.2\n"), Some(("v2.1.2".into(), "2.1.2".into())));
        assert_eq!(super::release_line(""), None);
        assert_eq!(super::release_line("v2.1.2 2.1.3"), None);
        assert_eq!(super::release_line("v2.1 2.1"), None);
        assert_eq!(super::release_line("v2.1.2 2.1.2 extra"), None);
    }

    #[test]
    fn progress_follows_the_log() {
        let log = "2026-10-23 mailroom-update\nFetching the new version…\n";
        assert_eq!(super::progress_in(log, None), ("fetch".into(), "".into()));
        let log = format!("{log}Building Mailroom 0.26.0 (release)…\n   Compiling serde v1.0.0\n   Compiling mailroom v0.26.0 (/x)\n");
        assert_eq!(super::progress_in(&log, None), ("build".into(), "mailroom".into()));
        assert_eq!(super::progress_in(&log, Some(false)).0, "failed");
        let log = format!("{log}    Finished `release` profile\nRestarting Mailroom…\n");
        assert_eq!(super::progress_in(&log, None), ("restart".into(), "".into()));
        assert_eq!(super::progress_in(&log, Some(true)).0, "done");
    }
}
