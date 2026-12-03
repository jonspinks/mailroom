//! An email attached to an email (.eml, message/rfc822): parsed here and read
//! in a window of its own, instead of handed to the desktop's default app,
//! which for .eml is usually a text editor showing the raw MIME.

use base64::Engine;
use mail_parser::{Address, MessageParser, MimeHeaders};
use serde::Serialize;
use std::sync::Mutex;

/// Largest attached email read here. Bigger ones are opened outside.
pub const MAX_ATTACHED_BYTES: usize = 40 * 1024 * 1024;
/// Pictures the body shows by `cid:` are put inline up to this much in all.
const MAX_INLINE_TOTAL: usize = 15 * 1024 * 1024;
/// Parsed messages kept for their windows; the oldest goes first.
const KEEP: usize = 8;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AttachedFile {
    pub name: String,
    pub content_type: String,
    pub size: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AttachedMail {
    pub subject: String,
    pub from_name: String,
    pub from_email: String,
    pub to: Vec<Person>,
    pub cc: Vec<Person>,
    /// RFC 3339, or '' when the message has no readable Date.
    pub received: String,
    /// The HTML body (made from the text body when there is no HTML part).
    /// The page cleans it as it does any other message body.
    pub body_html: String,
    pub files: Vec<AttachedFile>,
    /// The file name it was attached as, for the window title.
    pub attached_as: String,
}

fn people(addr: Option<&Address>) -> Vec<Person> {
    addr.map(|a| {
        a.iter()
            .map(|p| Person {
                name: p.name().unwrap_or_default().trim().to_string(),
                email: p.address().unwrap_or_default().trim().to_string(),
            })
            .filter(|p| !p.email.is_empty() || !p.name.is_empty())
            .collect()
    })
    .unwrap_or_default()
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn text_to_html(text: &str) -> String {
    format!("<div style=\"white-space: pre-wrap\">{}</div>", escape(text))
}

fn part_type(part: &mail_parser::MessagePart) -> String {
    part.content_type()
        .map(|t| match t.subtype() {
            Some(sub) => format!("{}/{}", t.ctype(), sub),
            None => t.ctype().to_string(),
        })
        .unwrap_or_default()
        .to_ascii_lowercase()
}

/// Parse the bytes of an attached email.
pub fn parse(bytes: &[u8], attached_as: &str) -> Result<AttachedMail, String> {
    if bytes.len() > MAX_ATTACHED_BYTES {
        return Err("That email is too large to read here. Download it instead.".into());
    }
    let msg = MessageParser::default()
        .parse(bytes)
        .filter(|m| !m.headers().is_empty())
        .ok_or("That attachment is not an email Mailroom can read.")?;
    let from = people(msg.from());
    let first = from.first();
    // body_html() makes HTML out of a text body itself; ours escapes it fully.
    let real_html = msg.html_part(0).is_some_and(|p| p.is_text_html());
    let mut body_html = match msg.body_html(0) {
        Some(html) if real_html => html.into_owned(),
        _ => text_to_html(&msg.body_text(0).unwrap_or_default()),
    };
    // cid: pictures go inline as data: URLs, so the window needs no server.
    let mut total = 0usize;
    let mut files = Vec::new();
    for part in msg.attachments() {
        let kind = part_type(part);
        let data = part.contents();
        let cid = part.content_id().map(|c| c.trim().trim_matches(['<', '>']).to_string()).unwrap_or_default();
        let picture = kind.starts_with("image/") && ["image/png", "image/jpeg", "image/gif", "image/webp"].contains(&kind.as_str());
        if picture && !cid.is_empty() && body_html.contains(&format!("cid:{cid}")) && total + data.len() <= MAX_INLINE_TOTAL {
            total += data.len();
            let url = format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(data));
            body_html = body_html.replace(&format!("cid:{cid}"), &url);
            continue;
        }
        let name = part
            .attachment_name()
            .map(str::to_string)
            .or_else(|| part.message().and_then(|m| m.subject().map(|s| format!("{s}.eml"))))
            .unwrap_or_else(|| "attachment".into());
        files.push(AttachedFile { name, content_type: kind, size: data.len() });
    }
    Ok(AttachedMail {
        subject: msg.subject().unwrap_or_default().trim().to_string(),
        from_name: first.map(|p| p.name.clone()).unwrap_or_default(),
        from_email: first.map(|p| p.email.clone()).unwrap_or_default(),
        to: people(msg.to()),
        cc: people(msg.cc()),
        received: msg.date().map(|d| d.to_rfc3339()).unwrap_or_default(),
        body_html,
        files,
        attached_as: attached_as.trim().to_string(),
    })
}

/// Parsed messages waiting for (or shown in) their window, by token.
static KEPT: Mutex<Vec<(String, AttachedMail)>> = Mutex::new(Vec::new());

/// Keep a parsed message for a window and return its token.
pub fn keep(mail: AttachedMail) -> String {
    let mut raw = [0u8; 16];
    {
        use rand::TryRng;
        rand::rngs::SysRng.try_fill_bytes(&mut raw).expect("the system random source failed");
    }
    let token: String = raw.iter().map(|b| format!("{b:02x}")).collect();
    let mut kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
    kept.push((token.clone(), mail));
    let over = kept.len().saturating_sub(KEEP);
    kept.drain(..over);
    token
}

pub fn kept(token: &str) -> Option<AttachedMail> {
    let kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
    kept.iter().find(|(t, _)| t == token).map(|(_, m)| m.clone())
}

/// A token as `keep` makes them: 32 lowercase hex digits.
pub fn valid_token(token: &str) -> bool {
    token.len() == 32 && token.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

#[cfg(test)]
mod tests {
    use super::*;

    const EML: &[u8] = b"From: Victoria Example <victoria@example.com>\r\n\
To: Demo Person <demo@example.com>, other@example.com\r\n\
Cc: cc@example.com\r\n\
Subject: RE: 3323 Superior Ct\r\n\
Date: Tue, 1 Dec 2026 09:30:00 -0500\r\n\
MIME-Version: 1.0\r\n\
Content-Type: multipart/related; boundary=\"b1\"\r\n\
\r\n\
--b1\r\n\
Content-Type: text/html; charset=utf-8\r\n\
\r\n\
<p>Hello <img src=\"cid:logo1\"></p>\r\n\
--b1\r\n\
Content-Type: image/png\r\n\
Content-ID: <logo1>\r\n\
Content-Transfer-Encoding: base64\r\n\
\r\n\
iVBORw0KGgo=\r\n\
--b1\r\n\
Content-Type: application/pdf; name=\"lease.pdf\"\r\n\
Content-Disposition: attachment; filename=\"lease.pdf\"\r\n\
Content-Transfer-Encoding: base64\r\n\
\r\n\
JVBERi0xLjQ=\r\n\
--b1--\r\n";

    #[test]
    fn an_attached_email_is_read_with_its_headers_body_and_files() {
        let m = parse(EML, "RE_ 3323 Superior Ct.eml").unwrap();
        assert_eq!(m.subject, "RE: 3323 Superior Ct");
        assert_eq!((m.from_name.as_str(), m.from_email.as_str()), ("Victoria Example", "victoria@example.com"));
        assert_eq!(m.to.len(), 2);
        assert_eq!(m.to[0], Person { name: "Demo Person".into(), email: "demo@example.com".into() });
        assert_eq!(m.cc[0].email, "cc@example.com");
        assert!(m.received.starts_with("2026-12-01T09:30:00"), "{}", m.received);
        assert!(m.body_html.contains("<p>Hello"));
        assert!(m.body_html.contains("src=\"data:image/png;base64,iVBORw0KGgo=\""), "cid picture inlined: {}", m.body_html);
        assert_eq!(m.files, vec![AttachedFile { name: "lease.pdf".into(), content_type: "application/pdf".into(), size: 8 }]);
    }

    #[test]
    fn a_plain_text_email_is_shown_escaped() {
        let m = parse(b"From: a@example.com\r\nSubject: hi\r\n\r\n<b>not html</b> & more\r\n", "x.eml").unwrap();
        assert!(m.body_html.contains("&lt;b&gt;not html&lt;/b&gt; &amp; more"), "{}", m.body_html);
        assert!(m.received.is_empty());
    }

    #[test]
    fn what_is_not_an_email_is_refused() {
        assert!(parse(b"", "x.eml").is_err());
        assert!(parse(&vec![b'a'; MAX_ATTACHED_BYTES + 1], "x.eml").is_err());
    }

    #[test]
    fn tokens_are_kept_and_checked() {
        let m = parse(EML, "a.eml").unwrap();
        let t = keep(m.clone());
        assert!(valid_token(&t));
        assert_eq!(kept(&t), Some(m));
        assert!(!valid_token("../x"));
        assert!(!valid_token(&t.to_uppercase()));
        assert_eq!(kept("0".repeat(32).as_str()), None);
    }
}
