//! The link that joins an online meeting: Zoom, Google Meet, Teams or Webex.
//!
//! The calendar list leaves the event's own text out (3.5.0), so a link that
//! is only in the notes is found here, while the event is read, and sent to
//! the page as the event's join link. The text is then dropped. The hosts
//! and paths are the page's own `MEETING_LINKS` (js/app.js): keep the two
//! alike. Only https, and only a host that is the service's own.

/// Hosts that belong to `base`: itself, or names under it.
fn host_under(host: &str, base: &str) -> bool {
    let Some(before) = host.strip_suffix(base) else { return false };
    before.is_empty()
        || before
            .strip_suffix('.')
            .is_some_and(|labels| labels.split('.').all(|label| !label.is_empty() && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')))
}

/// An https address as its host and what follows the first slash, both in
/// lower case. An address with no path, a port or a name before @ is none.
fn host_and_path(url: &str) -> Option<(String, String)> {
    let rest = url.get(..8).filter(|scheme| scheme.eq_ignore_ascii_case("https://")).and(url.get(8..))?;
    let (host, path) = rest.split_once('/')?;
    Some((host.to_ascii_lowercase(), path.to_ascii_lowercase()))
}

/// Which service an address joins a meeting of, or none.
pub fn meeting_provider(url: &str) -> Option<&'static str> {
    let (host, path) = host_and_path(url)?;
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
    if (host_under(&host, "zoom.us") || host_under(&host, "zoomgov.com")) && ["j/", "my/", "w/", "wc/", "s/"].iter().any(|start| path.starts_with(start)) {
        return Some("Zoom");
    }
    if host == "meet.google.com" && path.chars().next().is_some_and(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Some("Google Meet");
    }
    if (host == "teams.microsoft.com" && (path.starts_with("l/meetup-join/") || path.starts_with("meet/"))) || (host == "teams.live.com" && path.starts_with("meet/")) {
        return Some("Teams");
    }
    if host_under(&host, "webex.com") {
        let site = path.split_once('/').is_some_and(|(name, rest)| !name.is_empty() && name.chars().all(word) && rest.starts_with("j.php"));
        if site || ["meet", "join", "wbxmjs"].iter().any(|start| path.starts_with(start)) {
            return Some("Webex");
        }
    }
    None
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if let Some(byte) = text.get(i + 1..i + 3).and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The address inside a link that a mail filter rewrote: Microsoft's Safe
/// Links, and Google's own redirect in a description. Anything else is none.
fn unwrapped(url: &str) -> Option<String> {
    let (host, path) = host_and_path(url)?;
    let name = if host_under(&host, "safelinks.protection.outlook.com") {
        "url"
    } else if host == "www.google.com" && path.starts_with("url?") {
        "q"
    } else {
        return None;
    };
    let query = url.split_once('?')?.1;
    let query = query.split('#').next().unwrap_or(query);
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| percent_decode(value))
        .filter(|inner| !inner.chars().any(|c| c.is_whitespace() || c.is_control()))
}

/// No join link is longer than this; a longer one is not kept.
const LINK_MAX: usize = 2000;

/// The first meeting link in a place or in an event's text, plain or HTML.
/// A link in an `href` counts, and one that Safe Links wrapped is unwrapped.
pub fn meeting_link(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut at = 0usize;
    while at + 8 <= bytes.len() {
        if !bytes[at..at + 8].eq_ignore_ascii_case(b"https://") {
            at += 1;
            continue;
        }
        // An h is one byte, so this is the start of a character.
        let rest = &text[at..];
        let end = rest.find(|c: char| c.is_whitespace() || "<>\"'()".contains(c)).unwrap_or(rest.len());
        // HTML writes & as &amp; inside an address.
        let url = rest[..end].trim_end_matches(['.', ',', ';', ':', '!', '?']).replace("&amp;", "&");
        at += end.max(8);
        if url.len() > LINK_MAX * 3 {
            continue;
        }
        let found = if meeting_provider(&url).is_some() { Some(url) } else { unwrapped(&url).filter(|inner| meeting_provider(inner).is_some()) };
        if let Some(link) = found.filter(|link| link.len() <= LINK_MAX) {
            return Some(link);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_four_services_are_known_by_host_and_path() {
        for (url, provider) in [
            ("https://zoom.us/j/99123?pwd=x", "Zoom"),
            ("https://us02web.zoom.us/j/99123", "Zoom"),
            ("https://acme.zoom.us/my/maya", "Zoom"),
            ("https://us02web.zoom.us/w/8123", "Zoom"),
            ("https://zoom.us/wc/8123/join", "Zoom"),
            ("https://zoom.us/s/8123", "Zoom"),
            ("https://agency.zoomgov.com/j/1601234567", "Zoom"),
            ("HTTPS://Zoom.US/J/99123", "Zoom"),
            ("https://meet.google.com/abc-defg-hij", "Google Meet"),
            ("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0?context=%7b%7d", "Teams"),
            ("https://teams.microsoft.com/meet/2901234567890?p=abc", "Teams"),
            ("https://teams.live.com/meet/9312345678901", "Teams"),
            ("https://acme.webex.com/meet/maya", "Webex"),
            ("https://acme.webex.com/join/maya", "Webex"),
            ("https://acme.webex.com/acme/j.php?MTID=m123", "Webex"),
            ("https://acme.webex.com/wbxmjs/joinservice/sites/acme/meeting/download/abc", "Webex"),
            ("https://meetings.acme.webex.com/meet/maya", "Webex"),
        ] {
            assert_eq!(meeting_provider(url), Some(provider), "{url}");
            assert_eq!(meeting_link(url).as_deref(), Some(url), "{url}");
        }
    }

    #[test]
    fn look_alikes_and_other_pages_are_not_meetings() {
        for url in [
            "https://zoom.us.evil.example/j/99123",
            "https://evilzoom.us/j/99123",
            "https://zoom.us@evil.example/j/99123",
            "https://zoom.us:8443/j/99123",
            "https://evil.example/zoom.us/j/99123",
            "https://evil.example/?next=https://zoom.us/j/99123",
            "https://.zoom.us/j/99123",
            "https://a..zoom.us/j/99123",
            "http://zoom.us/j/99123",
            "https://zoom.us/pricing",
            "https://zoom.us",
            "https://zoom.us/j",
            "https://meet.google.com.evil.example/abc-defg-hij",
            "https://meet.google.com/",
            "https://meet.google.com/_x",
            "https://x.meet.google.com/abc-defg-hij",
            "https://teams.microsoft.com/l/channel/19%3a",
            "https://teams.microsoft.com/meet",
            "https://teams.microsoft.com.evil.example/l/meetup-join/x",
            "https://evil.teams.microsoft.com/l/meetup-join/x",
            "https://teams.live.com/l/invite/x",
            "https://webex.com.evil.example/meet/maya",
            "https://notwebex.com/meet/maya",
            "https://acme.webex.com/webappng/sites/acme/dashboard",
            "https://acme.webex.com//j.php",
            "ftp://zoom.us/j/99123",
            "zoom.us/j/99123",
            "",
        ] {
            assert_eq!(meeting_provider(url), None, "{url}");
            assert_eq!(meeting_link(url), None, "{url}");
        }
    }

    #[test]
    fn the_first_meeting_link_in_the_text_is_the_one() {
        assert_eq!(meeting_link(""), None);
        assert_eq!(meeting_link("Agenda: numbers, then lunch. See https://example.com/agenda and http://zoom.us/j/1."), None);
        assert_eq!(
            meeting_link("Notes https://example.com/doc first.\nJoin: https://us02web.zoom.us/j/99123?pwd=x. Or Meet https://meet.google.com/abc-defg-hij").as_deref(),
            Some("https://us02web.zoom.us/j/99123?pwd=x")
        );
        assert_eq!(
            meeting_link("Meet https://meet.google.com/abc-defg-hij, or Zoom https://zoom.us/j/1").as_deref(),
            Some("https://meet.google.com/abc-defg-hij"),
            "the first one, whichever service it is"
        );
        // As Exchange writes a link in a text body, and in brackets.
        assert_eq!(meeting_link("Join Zoom Meeting<https://zoom.us/j/5551234?pwd=Abc>").as_deref(), Some("https://zoom.us/j/5551234?pwd=Abc"));
        assert_eq!(meeting_link("(https://acme.webex.com/meet/maya)!").as_deref(), Some("https://acme.webex.com/meet/maya"));
        assert_eq!(meeting_link("Böhm’s room\u{a0}https://zoom.us/j/7\u{a0}— see you").as_deref(), Some("https://zoom.us/j/7"));
        assert_eq!(meeting_link("https://https://zoom.us/j/7"), None);
        let long = format!("https://zoom.us/j/{}", "9".repeat(LINK_MAX));
        assert_eq!(meeting_link(&format!("{long} https://zoom.us/j/7")).as_deref(), Some("https://zoom.us/j/7"), "an endless link is passed over");
    }

    #[test]
    fn a_link_in_html_is_found_in_its_href() {
        let html = "<html><body><p>Agenda</p><a href=\"https://example.com/doc\">Doc</a><div><a class=\"x\" href=\"https://us02web.zoom.us/j/99123?pwd=x&amp;from=addon\" target=\"_blank\">Join Zoom Meeting</a></div><a href='https://meet.google.com/abc-defg-hij'>Meet</a></body></html>";
        assert_eq!(meeting_link(html).as_deref(), Some("https://us02web.zoom.us/j/99123?pwd=x&from=addon"));
        assert_eq!(meeting_link("<a href='https://acme.webex.com/acme/j.php?MTID=m1'>Join</a>").as_deref(), Some("https://acme.webex.com/acme/j.php?MTID=m1"));
        assert_eq!(meeting_link("<a href=\"https://zoom.us.evil.example/j/1\">https://zoom.us.evil.example/j/1</a>"), None);
    }

    #[test]
    fn a_wrapped_link_is_unwrapped_and_still_has_to_be_a_meeting() {
        let safe = "https://nam02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fus02web.zoom.us%2Fj%2F99123%3Fpwd%3Dx&amp;data=05%7C01%7C&amp;sdata=abc%3D&amp;reserved=0";
        assert_eq!(meeting_link(&format!("<a href=\"{safe}\">Join Zoom Meeting</a>")).as_deref(), Some("https://us02web.zoom.us/j/99123?pwd=x"));
        assert_eq!(
            meeting_link("Join<https://www.google.com/url?q=https://acme.webex.com/meet/maya&sa=D&source=calendar>").as_deref(),
            Some("https://acme.webex.com/meet/maya")
        );
        assert_eq!(meeting_link("https://nam02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fzoom.us.evil.example%2Fj%2F1&data=x"), None);
        assert_eq!(meeting_link("https://nam02.safelinks.protection.outlook.com/?url=http%3A%2F%2Fzoom.us%2Fj%2F1&data=x"), None);
        assert_eq!(meeting_link("https://nam02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fzoom.us%2Fj%2F1%0Ax&data=x"), None);
        assert_eq!(meeting_link("https://safelinks.protection.outlook.com.evil.example/?url=https%3A%2F%2Fzoom.us%2Fj%2F1"), None);
        assert_eq!(meeting_link("https://evil.example/url?q=https%3A%2F%2Fzoom.us%2Fj%2F1"), None, "only the known wrappers are opened");
    }
}
