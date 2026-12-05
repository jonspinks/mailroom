//! Desktop notifications for new mail. Clicking one brings Mailroom forward
//! and opens the message.

use tauri::{AppHandle, Manager};

/// Notification servers such as mako read a little markup in the body, so
/// mail text is escaped before it is shown.
pub fn plain(text: &str, max: usize) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut clipped: String = flat.chars().take(max).collect();
    if flat.chars().count() > max {
        clipped.push('…');
    }
    clipped.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// The page function a click calls, with the message id as a JSON string.
pub fn open_script(message_id: &str) -> String {
    let id = serde_json::to_string(message_id).unwrap_or_else(|_| "\"\"".into());
    format!("window.openFromNotification && window.openFromNotification({id});")
}

/// The Mailroom logo, kept on disk so the notification server can show it.
const LOGO: &[u8] = include_bytes!("../icons/128x128.png");

fn logo_path() -> Option<String> {
    let home = std::env::var("HOME").ok()?;
    let dir = std::path::PathBuf::from(home).join(".cache").join("mailroom");
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join("logo-128.png");
    let current = std::fs::read(&path).map(|bytes| bytes == LOGO).unwrap_or(false);
    if !current {
        std::fs::write(&path, LOGO).ok()?;
    }
    Some(path.to_string_lossy().into_owned())
}

/// The freedesktop sound-theme name for new mail. libcanberra falls back
/// from it to "message" in themes without it (the freedesktop theme).
pub const MAIL_SOUND: &str = "message-new-email";
const SOUND_FILE: &str = "/usr/share/sounds/freedesktop/stereo/message.oga";

/// Plays the new-mail sound when the notification server can't (#174):
/// Omarchy's shell lists no "sound" capability and ignores the hint.
fn play_sound() {
    let tries: [(&str, Vec<&str>); 2] = [
        ("canberra-gtk-play", vec!["-i", MAIL_SOUND, "-d", "Mailroom"]),
        ("pw-play", vec![SOUND_FILE]),
    ];
    std::thread::spawn(move || {
        for (program, args) in tries {
            if let Ok(status) = std::process::Command::new(program)
                .args(&args)
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
            {
                if status.success() {
                    return;
                }
            }
        }
    });
}

pub fn new_mail(app: AppHandle, title: &str, body: &str, message_id: &str, sound: bool) -> Result<(), String> {
    let icon = logo_path().unwrap_or_else(|| crate::omarchy::APP_ID.into());
    let mut note = notify_rust::Notification::new();
    note.appname("Mailroom")
        .summary(&plain(title, 80))
        .body(&plain(body, 160))
        .icon(&icon)
        .hint(notify_rust::Hint::DesktopEntry(crate::omarchy::APP_ID.into()))
        .hint(notify_rust::Hint::Category("email.arrived".into()))
        .action("default", "Open");
    if sound {
        note.hint(notify_rust::Hint::SoundName(MAIL_SOUND.into()));
    }
    let handle = note.show().map_err(|_| "Notifications are not available on this desktop.".to_string())?;
    if sound && !notify_rust::get_capabilities().map(|caps| caps.iter().any(|c| c == "sound")).unwrap_or(false) {
        play_sound();
    }
    let message_id = message_id.to_string();
    std::thread::spawn(move || {
        handle.wait_for_action(|action| {
            if action != "default" {
                return;
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
                if !message_id.is_empty() {
                    let _ = window.eval(open_script(&message_id));
                }
            }
        });
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mail_text_cannot_mark_up_the_notification() {
        assert_eq!(plain("<b>Win</b> & more", 80), "&lt;b&gt;Win&lt;/b&gt; &amp; more");
        assert_eq!(plain("one\n\n two", 80), "one two");
        assert_eq!(plain("abcdef", 3), "abc…");
    }

    #[test]
    fn a_click_passes_the_id_as_data() {
        assert_eq!(open_script("AAMk\"); evil(\""), "window.openFromNotification && window.openFromNotification(\"AAMk\\\"); evil(\\\"\");");
    }
}
