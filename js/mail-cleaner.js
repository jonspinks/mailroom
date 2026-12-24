// Mail HTML comes from strangers. It is parsed in an inert document, then
// only safe markup is kept: no scripts or embedded frames, no event handler
// attributes, and no links or sources outside a short list of schemes.
const MAIL_DROP_TAGS = new Set("script iframe frame frameset object embed applet noscript noembed noframes template meta base link svg math input textarea select option video audio source track portal title plaintext xmp listing".split(" "));
const MAIL_UNWRAP_TAGS = new Set(["form", "button"]);
const MAIL_URL_ATTRS = new Set(["href", "src", "background", "poster", "action", "formaction", "cite", "longdesc", "lowsrc", "dynsrc", "data", "codebase", "xlink:href"]);
const MAIL_DROP_ATTRS = new Set(["id", "name", "form", "srcdoc", "ping", "formaction", "action", "http-equiv", "is", "autofocus", "contenteditable", "tabindex"]);
const MAIL_APP_ATTRS = new Set(["data-mail-style", "data-dark-ink", "data-mark-bg"]);
// The only data- attributes a body keeps: the ones Mailroom writes into a
// message it is composing. The reading pane's buttons are found by their
// data- attributes, so any other one in a letter could pass for a button.
// Attributes the editor parks remote addresses in (#72); see parkRemoteHtml.
const PARKED_ATTRS = new Set(["src", "srcset", "poster", "background", "style"]);
// Parked attributes (data-mr-*) are not kept: they turn back into real ones,
// so a body is unparked before it is cleaned (editorHtml), never after.
const MAIL_KEEP_DATA = new Set(["data-quote-start", "data-sig", "data-sig-id", "data-sig-src", "data-picture-id", "data-size"]);
const MAIL_MEDIA_ATTRS = new Set(["src", "background", "poster", "lowsrc", "dynsrc"]);
// Outlook marks where quoted history begins with one of these ids.
const QUOTE_MARKER_IDS = /^(x_)?(divRplyFwdMsg|appendonsend|mail-editor-reference-message-container|OLK_SRC_BODY_SECTION)$/i;

function safeMailUrl(value, media) {
  const raw = String(value || "").trim();
  if (!raw) return true;
  // Browsers skip tabs, newlines and other controls inside a scheme.
  const squashed = raw.replace(/[\u0000- \u007f-\u009f]/g, "").toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(squashed);
  if (!scheme) return !squashed.startsWith("//") || media;
  const name = scheme[1];
  if (name === "http" || name === "https") return true;
  if (media) {
    if (name === "cid") return true;
    return name === "data" && /^data:image\/(png|gif|jpe?g|webp|bmp)[;,]/.test(squashed);
  }
  return name === "mailto" || name === "tel";
}

function safeMailStyle(value) {
  return !/expression\s*\(|javascript:|vbscript:|-moz-binding|behavior\s*:/i.test(String(value || ""));
}

// An element parsed with is="..." keeps that value for life: removing the
// attribute still writes it back out when the letter is serialised (found by
// the DOMPurify cross-check, #213). Such an element is rebuilt without it,
// in its own namespace. The parser takes tag and
// attribute names that createElement and setAttribute refuse in some
// engines, so the attributes move across as nodes, which checks no names,
// and a name that can't be made again becomes a span: one odd letter must
// not stop the reading pane drawing.
function withoutIsValue(el) {
  if (!el.hasAttribute("is")) return el;
  let fresh;
  try {
    fresh = el.ownerDocument.createElementNS(el.namespaceURI, el.localName);
  } catch (e) {
    fresh = el.ownerDocument.createElement("span");
  }
  [...el.attributes].forEach(attr => {
    el.removeAttributeNode(attr);
    if (attr.name.toLowerCase() !== "is") fresh.setAttributeNode(attr);
  });
  fresh.append(...el.childNodes);
  el.replaceWith(fresh);
  return fresh;
}

// A style block is kept as plain CSS and nothing else: no attributes but the
// media it is for, and no "<", so its text can never be read as markup. Old
// mail wraps its CSS in comment marks. The opening one, once escaped, would
// spoil the first rule, so it goes; CSS itself skips the closing one.
function cleanStyleBlock(el) {
  const css = el.textContent.replace(/</g, "\\3c ").replaceAll("\\3c !--", "");
  if (!safeMailStyle(css)) return null;
  const fresh = el.ownerDocument.createElement("style");
  if (el.hasAttribute("media")) fresh.setAttribute("media", el.getAttribute("media"));
  fresh.textContent = css;
  return fresh;
}

const HTML_NS = "http://www.w3.org/1999/xhtml";

function cleanMailNode(node, keepStyle) {
  [...node.children].forEach(found => {
    const tag = found.localName;
    // svg and math go with all they hold, but in very deep markup the parser
    // puts their contents beside them, where they would be read again as HTML.
    if (MAIL_DROP_TAGS.has(tag) || found.namespaceURI !== HTML_NS || (tag === "style" && !keepStyle)) {
      found.remove();
      return;
    }
    if (tag === "style") {
      const block = cleanStyleBlock(found);
      if (block) found.replaceWith(block);
      else found.remove();
      return;
    }
    const child = withoutIsValue(found);
    cleanMailNode(child, keepStyle);
    [...child.attributes].forEach(attr => {
      const name = attr.name.toLowerCase();
      if (name === "id" && QUOTE_MARKER_IDS.test(attr.value)) child.setAttribute("data-quote-start", "");
      // Markers the reading pane writes for itself. From a sender they would
      // be trusted as the app's own (data-mail-style once restored a style
      // that never went through the remote-picture block).
      if (name.startsWith("on") || MAIL_DROP_ATTRS.has(name) || MAIL_APP_ATTRS.has(name) || (name.startsWith("data-") && !MAIL_KEEP_DATA.has(name))) {
        child.removeAttribute(attr.name);
        return;
      }
      if (MAIL_URL_ATTRS.has(name) && !safeMailUrl(attr.value, MAIL_MEDIA_ATTRS.has(name))) {
        child.removeAttribute(attr.name);
        return;
      }
      if (name === "srcset" && !attr.value.split(",").every(part => safeMailUrl(part.trim().split(/\s+/)[0], true))) {
        child.removeAttribute(attr.name);
        return;
      }
      if (name === "style" && !safeMailStyle(attr.value)) {
        child.removeAttribute(attr.name);
        return;
      }
      // Mail stays inside its letter: nothing pinned over the rest of the app.
      // Asked of the parsed style, which reads comments and escapes the way
      // the browser will; the text is checked as well in case it didn't parse.
      if (name === "style") {
        const pinned = /^(fixed|sticky|-webkit-sticky)$/i;
        if (pinned.test(child.style.position)) child.style.removeProperty("position");
        if (pinned.test(child.style.position) || /position\s*:\s*(fixed|sticky)/i.test(child.getAttribute("style") || "")) child.removeAttribute("style");
      }
    });
    if (MAIL_UNWRAP_TAGS.has(tag)) child.replaceWith(...child.childNodes);
  });
}

function sanitizeMailHtml(html, keepStyle) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  if (!doc.body) return "";
  cleanMailNode(doc.body, keepStyle);
  if (!keepStyle) return doc.body.innerHTML;
  // A style block before the body lands in <head>. Keep it with the body.
  const styles = [...doc.head.querySelectorAll("style")]
    .map(cleanStyleBlock)
    .filter(Boolean)
    .map(block => block.outerHTML)
    .join("");
  return styles + doc.body.innerHTML;
}

function htmlFor(s) {
  return sanitizeMailHtml(s, false);
}
