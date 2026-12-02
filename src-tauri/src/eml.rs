//! A saved message (.eml, RFC 5322 with MIME) opened from the file manager
//! or the command line, read here so the page can show it in a message
//! window. Nothing is sent or fetched: the file is all there is.
//!
//! Its attachments stay here, keyed by the message, until the page asks for
//! one by id; only the last few files opened are kept.

use base64::engine::{general_purpose::GeneralPurpose, DecodePaddingMode, GeneralPurposeConfig};
use base64::Engine;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::sync::Mutex;

use crate::google::{decode_text, decode_words, iso_from_secs};

/// A saved message is at most this big. Outlook and Gmail stop at 25–35 MB
/// of attachments, which base64 makes about a third larger.
pub const MAX_EML_BYTES: u64 = 64 * 1024 * 1024;
/// Pictures drawn in the body travel to the page as data: URLs, up to this
/// many bytes in all; past it they show as files instead. The message goes
/// to its window through local storage, which WebKit caps at 5 MB.
const MAX_INLINE_BYTES: usize = 3 * 1024 * 1024;
const MAX_DEPTH: usize = 12;
const MAX_PARTS: usize = 500;
/// How many opened files keep their attachments.
const KEEP_FILES: usize = 8;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmlPerson {
    pub name: String,
    pub email: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmlFile {
    /// "<message id>:<n>", for `open_file`.
    pub id: String,
    pub name: String,
    pub content_type: String,
    pub size: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmlMessage {
    /// "eml-" and a hash of the file, so opening it twice is one message.
    pub id: String,
    pub subject: String,
    pub from: EmlPerson,
    pub to: Vec<EmlPerson>,
    pub cc: Vec<EmlPerson>,
    pub reply_to: Vec<EmlPerson>,
    /// `YYYY-MM-DDTHH:MM:SSZ`, or empty when the Date header can't be read.
    pub received: String,
    pub body_html: String,
    pub preview: String,
    pub files: Vec<EmlFile>,
    /// "high", "low" or empty.
    pub importance: String,
}

/// An attachment's name and bytes.
type Bytes = (String, Vec<u8>);

struct Kept {
    id: String,
    files: Vec<Bytes>,
}

static KEPT: Mutex<Vec<Kept>> = Mutex::new(Vec::new());

/// An attachment of a file opened earlier: its name and bytes.
pub fn file(id: &str) -> Option<(String, Vec<u8>)> {
    let (message, index) = id.rsplit_once(':')?;
    let index: usize = index.parse().ok()?;
    let kept = KEPT.lock().ok()?;
    kept.iter().find(|k| k.id == message)?.files.get(index).cloned()
}

fn keep(id: &str, files: Vec<(String, Vec<u8>)>) {
    let Ok(mut kept) = KEPT.lock() else { return };
    kept.retain(|k| k.id != id);
    kept.push(Kept { id: id.to_string(), files });
    let extra = kept.len().saturating_sub(KEEP_FILES);
    kept.drain(..extra);
}

/// Read a saved message and keep its attachments for `file`. `None` when it
/// isn't a message: no From, To, Subject or Date header and no body.
pub fn open(bytes: &[u8]) -> Option<EmlMessage> {
    let (message, files) = parse(bytes)?;
    keep(&message.id, files);
    Some(message)
}

// ---- Parts -------------------------------------------------------------------

struct Part<'a> {
    headers: Vec<(String, String)>,
    body: &'a [u8],
}

impl Part<'_> {
    fn header(&self, name: &str) -> &str {
        self.headers.iter().find(|(n, _)| n.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str()).unwrap_or("")
    }
}

/// Headers and body. The headers end at the first empty line; lines that
/// start with a space or tab continue the one before.
fn split_part(bytes: &[u8]) -> Part<'_> {
    let mut headers: Vec<(String, String)> = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let end = bytes[at..].iter().position(|b| *b == b'\n').map(|i| at + i).unwrap_or(bytes.len());
        let line = &bytes[at..end];
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        let next = (end + 1).min(bytes.len());
        if line.is_empty() {
            return Part { headers, body: &bytes[next..] };
        }
        let text = header_text(line);
        if line[0] == b' ' || line[0] == b'\t' {
            if let Some((_, value)) = headers.last_mut() {
                value.push(' ');
                value.push_str(text.trim());
            }
        } else if let Some((name, value)) = text.split_once(':') {
            if headers.len() < 1000 {
                headers.push((name.trim().to_string(), value.trim().to_string()));
            }
        } else if headers.is_empty() {
            // Not a header at all: a part with no headers, all body.
            return Part { headers, body: bytes };
        }
        at = end + 1;
    }
    Part { headers, body: &[] }
}

/// A header line as text: UTF-8 when it is (RFC 6532), else Latin-1.
fn header_text(line: &[u8]) -> String {
    match std::str::from_utf8(line) {
        Ok(text) => text.to_string(),
        Err(_) => line.iter().map(|b| *b as char).collect(),
    }
}

/// The parameters of a structured header (Content-Type, Content-Disposition),
/// names lower-cased. RFC 2231 forms (`name*=utf-8''…`, `name*0*=…`) are
/// joined and decoded under the plain name.
fn params(value: &str) -> Vec<(String, String)> {
    let mut pieces = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut escaped = false;
    for ch in value.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            continue;
        }
        match ch {
            '\\' if quoted => escaped = true,
            '"' => quoted = !quoted,
            ';' if !quoted => pieces.push(std::mem::take(&mut current)),
            _ => current.push(ch),
        }
    }
    pieces.push(current);
    let mut plain: Vec<(String, String)> = Vec::new();
    // name → (section, encoded, text)
    let mut extended: Vec<(String, u32, bool, String)> = Vec::new();
    for piece in pieces.into_iter().skip(1) {
        let Some((key, raw)) = piece.split_once('=') else { continue };
        let key = key.trim().to_ascii_lowercase();
        let raw = raw.trim().to_string();
        if let Some((name, rest)) = key.split_once('*') {
            let encoded = rest.ends_with('*') || rest.is_empty();
            let section = rest.trim_end_matches('*').parse().unwrap_or(0);
            extended.push((name.to_string(), section, encoded, raw));
        } else {
            plain.push((key, raw));
        }
    }
    extended.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut joined: Vec<(String, String)> = Vec::new();
    let mut charset = String::new();
    for (name, section, encoded, raw) in extended {
        let mut text = raw;
        if section == 0 {
            charset.clear();
            if encoded {
                // charset'language'value
                let mut parts = text.splitn(3, '\'');
                if let (Some(cs), Some(_), Some(rest)) = (parts.next(), parts.next(), parts.next()) {
                    charset = cs.to_string();
                    text = rest.to_string();
                }
            }
        }
        let text = if encoded { decode_text(&percent_bytes(&text), &charset) } else { text };
        match joined.iter_mut().find(|(n, _)| *n == name) {
            Some((_, value)) => value.push_str(&text),
            None => joined.push((name, text)),
        }
    }
    for (name, value) in joined {
        plain.retain(|(n, _)| *n != name);
        plain.push((name, value));
    }
    plain
}

fn param(value: &str, name: &str) -> String {
    params(value).into_iter().find(|(n, _)| n == name).map(|(_, v)| v).unwrap_or_default()
}

fn percent_bytes(text: &str) -> Vec<u8> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("zz"), 16) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    out
}

fn mime_type(part: &Part) -> String {
    let value = part.header("Content-Type");
    let kind = value.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if kind.contains('/') { kind } else { "text/plain".into() }
}

const BASE64: GeneralPurpose = GeneralPurpose::new(
    &base64::alphabet::STANDARD,
    GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent).with_decode_allow_trailing_bits(true),
);

/// A part's body with its Content-Transfer-Encoding undone.
fn decoded_body(part: &Part) -> Vec<u8> {
    match part.header("Content-Transfer-Encoding").trim().to_ascii_lowercase().as_str() {
        "base64" => {
            let mut clean: Vec<u8> = part.body.iter().copied().filter(|b| b.is_ascii_alphanumeric() || *b == b'+' || *b == b'/').collect();
            // A stray tail (a truncated file) can't make a whole byte.
            if clean.len() % 4 == 1 {
                clean.pop();
            }
            BASE64.decode(&clean).unwrap_or_default()
        }
        "quoted-printable" => quoted_printable(part.body),
        _ => part.body.to_vec(),
    }
}

fn quoted_printable(body: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(body.len());
    let mut i = 0;
    while i < body.len() {
        let b = body[i];
        if b == b'=' {
            // A soft line break: "=" at the end of a line.
            let rest = &body[i + 1..];
            let trimmed = rest.iter().take_while(|c| **c == b' ' || **c == b'\t').count();
            match rest.get(trimmed) {
                Some(b'\n') => {
                    i += 2 + trimmed;
                    continue;
                }
                Some(b'\r') if rest.get(trimmed + 1) == Some(&b'\n') => {
                    i += 3 + trimmed;
                    continue;
                }
                None => break,
                _ => {}
            }
            let hex = rest.get(..2).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
            if let Some(byte) = hex {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(b);
        i += 1;
    }
    out
}

/// The parts of a multipart body, between its boundary lines.
fn multipart_children<'a>(body: &'a [u8], boundary: &str) -> Vec<&'a [u8]> {
    let open = format!("--{boundary}");
    let mut children = Vec::new();
    let mut start: Option<usize> = None;
    let mut at = 0;
    while at <= body.len() {
        let end = body[at..].iter().position(|b| *b == b'\n').map(|i| at + i).unwrap_or(body.len());
        let line = &body[at..end];
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        let line = trim_end_spaces(line);
        if line.starts_with(open.as_bytes()) {
            let tail = &line[open.len()..];
            let closing = tail == b"--";
            if tail.is_empty() || closing {
                if let Some(from) = start {
                    // The line break before a boundary belongs to it.
                    let mut to = at;
                    if to > from && body[to - 1] == b'\n' {
                        to -= 1;
                        if to > from && body[to - 1] == b'\r' {
                            to -= 1;
                        }
                    }
                    children.push(&body[from..to.max(from)]);
                    if children.len() >= MAX_PARTS {
                        return children;
                    }
                }
                if closing {
                    return children;
                }
                start = Some((end + 1).min(body.len()));
            }
        }
        if end >= body.len() {
            break;
        }
        at = end + 1;
    }
    // No closing boundary (a cut-off file): keep what there is.
    if let Some(from) = start {
        children.push(&body[from..]);
    }
    children
}

fn trim_end_spaces(line: &[u8]) -> &[u8] {
    let mut end = line.len();
    while end > 0 && (line[end - 1] == b' ' || line[end - 1] == b'\t') {
        end -= 1;
    }
    &line[..end]
}

#[derive(Default)]
struct Found {
    html: Option<String>,
    text: Option<String>,
    /// (name, type, bytes)
    files: Vec<(String, String, Vec<u8>)>,
    /// (content id, type, bytes)
    inline: Vec<(String, String, Vec<u8>)>,
    parts: usize,
}

fn walk(bytes: &[u8], out: &mut Found, depth: usize) {
    out.parts += 1;
    if depth > MAX_DEPTH || out.parts > MAX_PARTS {
        return;
    }
    let part = split_part(bytes);
    let mime = mime_type(&part);
    let content_type = part.header("Content-Type");
    if mime.starts_with("multipart/") {
        let boundary = param(content_type, "boundary");
        if boundary.is_empty() {
            return;
        }
        for child in multipart_children(part.body, &boundary) {
            walk(child, out, depth + 1);
        }
        return;
    }
    let disposition = part.header("Content-Disposition");
    let attached = disposition.trim().to_ascii_lowercase().starts_with("attachment");
    let mut name = param(disposition, "filename");
    if name.is_empty() {
        name = param(content_type, "name");
    }
    let name = clean_name(&decode_words(&name));
    let charset = param(content_type, "charset");
    if (mime == "text/html" || mime == "text/plain") && name.is_empty() && !attached {
        let slot = if mime == "text/html" { &mut out.html } else { &mut out.text };
        if slot.is_none() {
            *slot = Some(decode_text(&decoded_body(&part), &charset).replace("\r\n", "\n"));
        }
        return;
    }
    let content_id = part.header("Content-ID").trim().trim_start_matches('<').trim_end_matches('>').trim().to_string();
    let data = decoded_body(&part);
    if mime.starts_with("image/") && !content_id.is_empty() && !attached {
        out.inline.push((content_id, mime, data));
        return;
    }
    let name = if !name.is_empty() {
        name
    } else if mime == "message/rfc822" {
        let inner = split_part(&data);
        let subject = clean_name(&decode_words(inner.header("Subject")));
        format!("{}.eml", if subject.is_empty() { "Attached message" } else { subject.as_str() })
    } else if mime == "text/calendar" || mime == "application/ics" {
        "invite.ics".into()
    } else {
        "Attachment".into()
    };
    out.files.push((name, mime, data));
}

/// A file name to show: no path, no control characters, at most 255.
fn clean_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    base.chars().filter(|c| !c.is_control()).take(255).collect::<String>().trim().to_string()
}

fn parse(bytes: &[u8]) -> Option<(EmlMessage, Vec<Bytes>)> {
    // An mbox "From " line ahead of the headers, as some tools save.
    let bytes = match bytes.strip_prefix(b"From ") {
        Some(_) => bytes.iter().position(|b| *b == b'\n').map(|i| &bytes[i + 1..]).unwrap_or(bytes),
        None => bytes,
    };
    let top = split_part(bytes);
    let known = ["From", "To", "Subject", "Date", "Message-ID", "MIME-Version"];
    if !known.iter().any(|h| !top.header(h).is_empty()) {
        return None;
    }
    let mut found = Found::default();
    walk(bytes, &mut found, 0);
    let mut body_html = match (&found.html, &found.text) {
        (Some(html), _) => html.clone(),
        (None, Some(text)) => crate::graph::text_to_html(text),
        _ => String::new(),
    };
    // Pictures the body draws become data: URLs; the rest are files.
    let mut inline_bytes = 0;
    for (cid, mime, data) in found.inline {
        let shown = ["image/png", "image/gif", "image/jpeg", "image/jpg", "image/webp", "image/bmp"].contains(&mime.as_str());
        let used = cid_used(&body_html, &cid);
        if shown && used && inline_bytes + data.len() <= MAX_INLINE_BYTES && !data.is_empty() {
            inline_bytes += data.len();
            let mime = if mime == "image/jpg" { "image/jpeg".to_string() } else { mime };
            let url = format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&data));
            body_html = replace_cid(&body_html, &cid, &url);
        } else {
            let ext = mime.strip_prefix("image/").unwrap_or("img");
            found.files.push((format!("{}.{ext}", clean_name(cid.split('@').next().unwrap_or("image"))), mime, data));
        }
    }
    let id = {
        let digest = Sha256::digest(bytes);
        let hex: String = digest.iter().take(12).map(|b| format!("{b:02x}")).collect();
        format!("eml-{hex}")
    };
    let files: Vec<EmlFile> = found
        .files
        .iter()
        .enumerate()
        .map(|(i, (name, mime, data))| EmlFile { id: format!("{id}:{i}"), name: name.clone(), content_type: mime.clone(), size: data.len() as i64 })
        .collect();
    let kept: Vec<(String, Vec<u8>)> = found.files.into_iter().map(|(name, _, data)| (name, data)).collect();
    let preview = preview_of(found.text.as_deref().unwrap_or(""), &body_html);
    let importance = top.header("Importance").trim().to_ascii_lowercase();
    let priority = top.header("X-Priority").trim().chars().next().unwrap_or('3');
    let subject = decode_words(top.header("Subject")).trim().to_string();
    let message = EmlMessage {
        id,
        subject: if subject.is_empty() { "(No subject)".into() } else { subject },
        from: people(top.header("From")).into_iter().next().unwrap_or_default(),
        to: people(top.header("To")),
        cc: people(top.header("Cc")),
        reply_to: people(top.header("Reply-To")),
        received: rfc2822_secs(top.header("Date")).map(iso_from_secs).unwrap_or_default(),
        body_html,
        preview,
        files,
        importance: if importance == "high" || priority == '1' || priority == '2' {
            "high".into()
        } else if importance == "low" || priority == '4' || priority == '5' {
            "low".into()
        } else {
            String::new()
        },
    };
    Some((message, kept))
}

fn people(value: &str) -> Vec<EmlPerson> {
    crate::google::people(value).into_iter().map(|p| EmlPerson { name: p.name, email: p.email }).collect()
}

fn cid_used(html: &str, cid: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    lower.contains(&format!("cid:{}", cid.to_ascii_lowercase()))
}

/// Each `cid:<id>` in the body (any case) swapped for `url`.
fn replace_cid(html: &str, cid: &str, url: &str) -> String {
    let needle = format!("cid:{}", cid.to_ascii_lowercase());
    let lower = html.to_ascii_lowercase();
    let mut out = String::with_capacity(html.len() + url.len());
    let mut last = 0;
    let mut from = 0;
    while let Some(found) = lower[from..].find(&needle) {
        let start = from + found;
        let end = start + needle.len();
        // Only a whole id: "cid:a" must not take "cid:ab".
        let whole = html[end..].chars().next().is_none_or(|c| matches!(c, '"' | '\'' | ' ' | '>' | ')'));
        if whole {
            out.push_str(&html[last..start]);
            out.push_str(url);
            last = end;
        }
        from = end;
    }
    out.push_str(&html[last..]);
    out
}

fn preview_of(text: &str, html: &str) -> String {
    let source = if !text.trim().is_empty() {
        text.to_string()
    } else {
        let mut plain = String::new();
        let mut in_tag = false;
        let lower = html.to_ascii_lowercase();
        // Skip a <head> or <style> block, which holds no words to show.
        let start = lower.find("<body").unwrap_or(0);
        for ch in html[start..].chars() {
            match ch {
                '<' => in_tag = true,
                '>' => {
                    in_tag = false;
                    plain.push(' ');
                }
                _ if !in_tag => plain.push(ch),
                _ => {}
            }
        }
        plain.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    };
    source.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect()
}

/// Seconds since 1970 for an RFC 5322 date ("Tue, 1 Dec 2026 09:05:00
/// -0500"), with the obsolete zone names; an unknown zone is taken as UTC.
fn rfc2822_secs(value: &str) -> Option<i64> {
    let value = value.split('(').next().unwrap_or(value);
    let value = value.split_once(',').map(|(_, rest)| rest).unwrap_or(value);
    let mut words = value.split_whitespace();
    let day: u32 = words.next()?.parse().ok()?;
    let month = words.next()?.to_ascii_lowercase();
    let month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
        .iter()
        .position(|m| month.starts_with(m))? as u32
        + 1;
    let mut year: i64 = words.next()?.parse().ok()?;
    if year < 50 {
        year += 2000;
    } else if year < 1000 {
        year += 1900;
    }
    let time = words.next()?;
    let mut clock = time.split(':');
    let hour: i64 = clock.next()?.parse().ok()?;
    let minute: i64 = clock.next()?.parse().ok()?;
    let second: i64 = clock.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    if !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let offset = match words.next().unwrap_or("+0000") {
        zone if zone.starts_with('+') || zone.starts_with('-') => {
            let digits = &zone[1..];
            let hours: i64 = digits.get(..2)?.parse().ok()?;
            let minutes: i64 = digits.get(2..4).and_then(|m| m.parse().ok()).unwrap_or(0);
            let sign = if zone.starts_with('-') { -1 } else { 1 };
            sign * (hours * 3600 + minutes * 60)
        }
        zone => match zone.to_ascii_uppercase().as_str() {
            "EDT" => -4 * 3600,
            "EST" | "CDT" => -5 * 3600,
            "CST" | "MDT" => -6 * 3600,
            "MST" | "PDT" => -7 * 3600,
            "PST" => -8 * 3600,
            _ => 0,
        },
    };
    let date = format!("{year:04}-{month:02}-{day:02}");
    let midnight = crate::google::secs_from_iso(&date)?;
    Some(midnight + hour * 3600 + minute * 60 + second - offset)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIMPLE: &str = "From: \"Stone, Ada\" <ada@example.org>\r\nTo: jon@example.com, Bob <bob@example.org>\r\nSubject: =?UTF-8?B?Q2Fmw6k=?= plans\r\nDate: Tue, 1 Dec 2026 09:05:00 -0500\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nSee you at the caf=C3=A9 at 10 <ok>=\r\n then.\r\n";

    #[test]
    fn a_plain_message_reads_its_headers_and_body() {
        let (m, files) = parse(SIMPLE.as_bytes()).unwrap();
        assert_eq!(m.subject, "Café plans");
        assert_eq!(m.from, EmlPerson { name: "Stone, Ada".into(), email: "ada@example.org".into() });
        assert_eq!(m.to.iter().map(|p| p.email.as_str()).collect::<Vec<_>>(), ["jon@example.com", "bob@example.org"]);
        assert_eq!(m.received, "2026-12-01T14:05:00Z");
        assert_eq!(m.body_html, "<p>See you at the café at 10 &lt;ok&gt; then.<br></p>");
        assert_eq!(m.preview, "See you at the café at 10 <ok> then.");
        assert!(files.is_empty() && m.files.is_empty());
        assert!(m.id.starts_with("eml-") && m.id.len() == 28);
    }

    #[test]
    fn html_wins_inline_pictures_are_drawn_and_files_are_kept() {
        let png = base64::engine::general_purpose::STANDARD.encode(b"\x89PNG fake");
        let raw = format!(
            "From: a@example.org\nSubject: Report\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary=\"outer\"\n\n\
             preamble\n--outer\nContent-Type: multipart/related; boundary=rel\n\n\
             --rel\nContent-Type: multipart/alternative; boundary=\"alt\"\n\n\
             --alt\nContent-Type: text/plain\n\nplain words\n--alt\nContent-Type: text/html; charset=iso-8859-1\nContent-Transfer-Encoding: quoted-printable\n\n<p>na=EFve <img src=3D\"cid:logo@x\"> <img src=3D\"cid:logo@xy\"></p>\n--alt--\n\
             --rel\nContent-Type: image/png\nContent-ID: <logo@x>\nContent-Transfer-Encoding: base64\n\n{png}\n--rel--\n\
             --outer\nContent-Type: application/pdf; name=\"ignored.pdf\"\nContent-Disposition: attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf\nContent-Transfer-Encoding: base64\n\nJVBERi0x\n--outer--\n"
        );
        let (m, files) = parse(raw.as_bytes()).unwrap();
        assert!(m.body_html.starts_with("<p>naïve <img src=\"data:image/png;base64,"), "{}", m.body_html);
        assert!(m.body_html.contains("cid:logo@xy"), "a longer id is left alone");
        assert_eq!(m.preview, "plain words");
        assert_eq!(m.files.len(), 1);
        assert_eq!((m.files[0].name.as_str(), m.files[0].content_type.as_str(), m.files[0].size), ("résumé.pdf", "application/pdf", 6));
        assert_eq!(files[0].1, b"%PDF-1");
        assert_eq!(m.files[0].id, format!("{}:0", m.id));
    }

    #[test]
    fn an_attached_message_is_a_file_named_for_its_subject() {
        let raw = "From: a@example.org\nContent-Type: multipart/mixed; boundary=b\n\n--b\nContent-Type: text/plain\n\nsee attached\n--b\nContent-Type: message/rfc822\n\nSubject: Old thread\nFrom: c@example.org\n\nold\n--b--\n";
        let (m, _) = parse(raw.as_bytes()).unwrap();
        assert_eq!(m.files.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["Old thread.eml"]);
    }

    #[test]
    fn not_a_message_is_refused() {
        assert!(parse(b"just some text\nwith lines\n").is_none());
        assert!(parse(b"").is_none());
    }

    #[test]
    fn a_cut_off_file_keeps_what_it_has() {
        let raw = "From: a@example.org\nContent-Type: multipart/alternative; boundary=z\n\n--z\nContent-Type: text/html\n\n<b>hi</b>";
        assert_eq!(parse(raw.as_bytes()).unwrap().0.body_html, "<b>hi</b>");
    }

    #[test]
    fn dates_in_the_old_forms_read() {
        assert_eq!(rfc2822_secs("1 Dec 26 09:05 EST").map(iso_from_secs).as_deref(), Some("2026-12-01T14:05:00Z"));
        assert_eq!(rfc2822_secs("Mon, 30 Nov 2026 23:59:59 +0000 (UTC)").map(iso_from_secs).as_deref(), Some("2026-11-30T23:59:59Z"));
        assert_eq!(rfc2822_secs("yesterday"), None);
    }

    #[test]
    fn kept_files_are_found_by_id_and_only_the_last_few_stay() {
        let raw = |n: usize| format!("From: a@example.org\nSubject: {n}\nContent-Type: multipart/mixed; boundary=b\n\n--b\nContent-Type: text/plain\n\nhi\n--b\nContent-Type: text/csv\nContent-Disposition: attachment; filename=\"n{n}.csv\"\n\n{n}\n--b--\n");
        let first = open(raw(0).as_bytes()).unwrap();
        assert_eq!(file(&first.files[0].id), Some(("n0.csv".to_string(), b"0".to_vec())));
        for n in 1..=KEEP_FILES {
            open(raw(n).as_bytes()).unwrap();
        }
        assert_eq!(file(&first.files[0].id), None);
        assert_eq!(file("nonsense"), None);
    }
}
