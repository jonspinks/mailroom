// Signatures and the colour of a pasted signature, moved from app.js (#310).

let signatures = [
  {
    id: "sig-timberworks",
    name: "Timberworks",
    account: "timberworks",
    scope: "new",
    body: "<p><strong>Jon</strong><br>Timberworks<br><a href=\"mailto:jon@timberworks.example\">jon@timberworks.example</a></p>"
  },
  {
    id: "sig-personal",
    name: "Personal",
    account: "personal",
    scope: "all",
    body: "<p>Jon<br><a href=\"mailto:jon@personal.example\">jon@personal.example</a></p>"
  }
];

function appliedSignatureItem(accountId, kind) {
  return signatures.find(item => item.account === accountId && String(item.body || "").trim() && (item.scope === "all" || kind === "new")) || null;
}

function scopeLabel(scope) {
  return scope === "all" ? "All emails" : "New messages only";
}

function ensureWriteArea(body) {
  if (body.querySelector(".body-write")) return;
  const write = document.createElement("div");
  write.className = "body-write";
  const nodes = [...body.childNodes];
  body.prepend(write);
  nodes.forEach(node => {
    if (node.nodeType === 1 && node.dataset && node.dataset.sig) return;
    write.appendChild(node);
  });
  if (!write.childNodes.length) write.innerHTML = "<p><br></p>";
}

function paintComposeSignature(form, replace) {
  const body = form.querySelector("#compose-body");
  if (!body) return;
  ensureWriteArea(body);
  const item = appliedSignatureItem(fromAccountId(form.querySelector("#compose-from").value), form.dataset.kind);
  const sig = body.querySelector("[data-sig]");
  if (!item) {
    if (sig) sig.remove();
    return;
  }
  if (!sig || replace) putComposeSignature(body, signatureSource(item.body)).dataset.sigId = item.id;
}

// Put a signature at the end of the message, in place of any there now.
function putComposeSignature(body, html) {
  let sig = body.querySelector("[data-sig]");
  if (!sig) {
    sig = document.createElement("div");
    sig.className = "body-sig";
    sig.dataset.sig = "1";
    // Typing inside the signature would vanish: it is drawn separately and
    // replaced from its saved copy when the message is sent.
    sig.contentEditable = "false";
    body.appendChild(sig);
  }
  mountSignature(sig, html);
  return sig;
}

function signatureSource(raw) {
  // A received message can carry its own data-sig-src, so this is as
  // untrusted as any mail body.
  return sanitizeMailHtml(raw, true);
}

const colourSamples = new Map();
function colourSample(value) {
  const raw = String(value || "").trim();
  if (!raw || /^(transparent|none|inherit|initial|unset|currentcolor)$/i.test(raw)) return null;
  if (colourSamples.has(raw)) return colourSamples.get(raw);
  const found = sampleColour(raw);
  if (colourSamples.size > 500) colourSamples.clear();
  colourSamples.set(raw, found);
  return found;
}

// Colours are read on a detached canvas (#105): no node in the page, no
// style recalculation. A colour the canvas can't read (a newer CSS colour
// function, say) still goes through a probe in the page, as before.
let colourCanvas = null;
function canvasColour(raw) {
  if (colourCanvas === null) {
    try { colourCanvas = document.createElement("canvas").getContext("2d") || false; } catch (e) { colourCanvas = false; }
  }
  if (!colourCanvas) return undefined;
  const read = sentinel => {
    colourCanvas.fillStyle = sentinel;
    colourCanvas.fillStyle = raw;
    return String(colourCanvas.fillStyle);
  };
  const first = read("#010203");
  if (first !== read("#040506")) return undefined;
  let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(first);
  if (m) return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: 1 };
  m = first.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
  return undefined;
}

function sampleColour(raw) {
  const quick = canvasColour(raw);
  if (quick !== undefined) return quick;
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;left:-9999px;top:0";
  probe.style.backgroundColor = raw;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const match = computed.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
  if (!match) return null;
  return { r: +match[1], g: +match[2], b: +match[3], a: match[4] == null ? 1 : +match[4] };
}

function isPaperColour(value) {
  const sample = colourSample(value);
  if (!sample || sample.a < 0.35) return false;
  const max = Math.max(sample.r, sample.g, sample.b);
  const min = Math.min(sample.r, sample.g, sample.b);
  const light = (max + min) / 510;
  const sat = max === min ? 0 : (max - min) / max;
  return light >= 0.86 && sat <= 0.22;
}

function isDarkInk(value) {
  const sample = colourSample(value);
  if (!sample || sample.a < 0.35) return false;
  const max = Math.max(sample.r, sample.g, sample.b);
  const min = Math.min(sample.r, sample.g, sample.b);
  return (max + min) / 510 < 0.62;
}

function hasVisibleBorder(style) {
  return ["Top", "Right", "Bottom", "Left"].some(side => {
    const width = parseFloat(style["border" + side + "Width"]);
    const kind = style["border" + side + "Style"];
    return width > 0 && kind && kind !== "none" && kind !== "hidden";
  });
}

function msoBorderToCss(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const match = text.match(/^(solid|dashed|dotted|double|inset|outset)\s+(\S+)\s+([\d.]+)\s*(px|pt)$/i);
  if (!match) return "";
  return match[3] + match[4] + " " + match[1].toLowerCase() + " " + match[2];
}

function visibleBorderValue(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text || text === "none" || text === "hidden" || text === "0" || text === "0px" || text === "0pt") return false;
  return !/^(0(px|pt)?\s+)?(none|hidden)\b/.test(text);
}

function promoteMsoBorders(raw) {
  const order = [];
  const map = new Map();
  String(raw || "").split(";").forEach(part => {
    const index = part.indexOf(":");
    if (index < 0) return;
    const key = part.slice(0, index).trim().toLowerCase();
    const val = part.slice(index + 1).trim();
    if (!key || !val) return;
    if (!map.has(key)) order.push(key);
    map.set(key, val);
  });
  let changed = false;
  const setBorder = (key, css) => {
    if (!css || visibleBorderValue(map.get(key))) return;
    map.set(key, css);
    if (!order.includes(key)) order.push(key);
    changed = true;
  };
  setBorder("border", msoBorderToCss(map.get("mso-border-alt")));
  ["top", "right", "bottom", "left"].forEach(side => {
    setBorder("border-" + side, msoBorderToCss(map.get("mso-border-" + side + "-alt")));
  });
  if (!changed) return raw;
  return order.map(key => key + ":" + map.get(key)).join(";");
}

function buttonLike(node) {
  const tag = node.tagName || "";
  if (!/^(A|SPAN|TD|P|DIV)$/.test(tag)) return false;
  const text = (node.textContent || "").replace(/\s+/g, " ").trim();
  if (!text || text.length > 48) return false;
  if (tag !== "A" && tag !== "SPAN" && [...node.querySelectorAll("a,span")].some(el => (el.textContent || "").replace(/\s+/g, " ").trim() === text)) return false;
  const style = node.style;
  const pad = ["Top", "Right", "Bottom", "Left"].some(side => parseFloat(style["padding" + side]) >= 4);
  const radius = parseFloat(style.borderRadius) > 0;
  const block = style.display === "inline-block" || style.display === "block";
  return radius || (pad && (block || tag === "A" || tag === "TD"));
}

function ensureFillBorder(node) {
  if (!buttonLike(node)) return;
  const attr = node.getAttribute("bgcolor") || "";
  if (attr && !node.style.backgroundColor && !isPaperColour(attr)) node.style.backgroundColor = attr;
  const bg = node.style.backgroundColor;
  if (!bg || isPaperColour(bg)) return;
  if (hasVisibleBorder(node.style)) return;
  node.style.border = "1px solid " + bg;
}

function vmlAttr(text, name) {
  const match = String(text || "").match(new RegExp(name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match ? (match[1] || match[2] || match[3] || "") : "";
}

function liftVmlButtons(doc) {
  const comments = [];
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach(comment => {
    const text = comment.nodeValue || "";
    if (!/<\s*v:(?:round)?rect\b/i.test(text)) return;
    const center = text.match(/<center[^>]*>([\s\S]*?)<\/center>/i);
    const label = (center ? center[1] : text).replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
    if (!label || label.length > 48) return;
    const exists = [...doc.body.querySelectorAll("a,span,td,p,div")].some(el => (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase() === label.toLowerCase());
    if (exists) return;
    const fill = vmlAttr(text, "fillcolor");
    const stroke = vmlAttr(text, "strokecolor");
    const href = vmlAttr(text, "href").trim();
    const link = href && !/^\s*javascript:/i.test(href);
    const el = doc.createElement(link ? "a" : "span");
    if (link) el.setAttribute("href", href);
    el.textContent = label;
    const bg = fill && !/^none$/i.test(fill) && !isPaperColour(fill) ? fill : "";
    const edge = stroke && !/^none$/i.test(stroke) ? stroke : (bg || "#8a8886");
    const bits = ["display:inline-block", "padding:8px 16px", "text-decoration:none", "border-radius:4px", "border:1px solid " + edge];
    if (bg) bits.push("background-color:" + bg, "color:#ffffff");
    el.setAttribute("style", bits.join(";"));
    const parent = comment.parentNode;
    if (parent && parent.nodeType === 1) parent.insertBefore(el, comment);
    else doc.body.appendChild(el);
  });
}

function restoreSignatureBoxes(doc) {
  if (!doc || !doc.body) return;
  liftVmlButtons(doc);
  doc.body.querySelectorAll("[style]").forEach(node => {
    const raw = node.getAttribute("style") || "";
    const next = promoteMsoBorders(raw);
    if (next !== raw) node.setAttribute("style", next);
  });
  doc.body.querySelectorAll("*").forEach(ensureFillBorder);
}

function signatureFromClipboard(raw) {
  const full = String(raw || "");
  const styles = full.match(/<style[\s\S]*?<\/style>/gi) || [];
  let body = htmlFragment(full);
  styles.forEach(tag => {
    if (!body.includes(tag)) body = tag + body;
  });
  const doc = new DOMParser().parseFromString(signatureSource(body), "text/html");
  restoreSignatureBoxes(doc);
  const styleHtml = [...doc.querySelectorAll("style")].map(node => {
    const html = node.outerHTML;
    node.remove();
    return html;
  }).join("");
  return styleHtml + doc.body.innerHTML;
}

function signatureDark() {
  const theme = document.documentElement.dataset.theme || "dark";
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function signatureCss(css, dark) {
  if (typeof CSSStyleSheet !== "function" || typeof CSSRule === "undefined") return "";
  const safe = String(css || "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!--|-->/g, "")
    .replace(/@import[^;]+;/gi, "");
  let sheet;
  try {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(safe);
  } catch (e) {
    return "";
  }
  const write = rules => [...rules].map(rule => {
    if (rule.type === CSSRule.STYLE_RULE) {
      if (dark) {
        const style = rule.style;
        const bg = style.getPropertyValue("background-color");
        const shorthand = style.getPropertyValue("background");
        if ((bg && isPaperColour(bg)) || (shorthand && isPaperColour(shorthand))) {
          style.removeProperty("background");
          style.removeProperty("background-color");
          style.removeProperty("background-image");
        }
        const kept = style.getPropertyValue("background-color") && !isPaperColour(style.getPropertyValue("background-color"));
        const ink = style.getPropertyValue("color");
        if (ink && isDarkInk(ink) && !kept && !hasVisibleBorder(style)) style.removeProperty("color");
        if (!style.length) return "";
      }
      [...rule.style].forEach(prop => {
        const value = rule.style.getPropertyValue(prop);
        if (/url\(/i.test(value) && stripRemoteStyle(prop + ":" + value).blocked) rule.style.removeProperty(prop);
      });
      if (!rule.style.length) return "";
      const sel = String(rule.selectorText || "").trim();
      if (!sel || /[{}]/.test(sel)) return "";
      return sel + "{" + rule.style.cssText + "}";
    }
    if (rule.type === CSSRule.MEDIA_RULE) return "@media " + rule.conditionText + "{" + write(rule.cssRules) + "}";
    if (rule.type === CSSRule.SUPPORTS_RULE) return "@supports " + rule.conditionText + "{" + write(rule.cssRules) + "}";
    if (rule.type === CSSRule.FONT_FACE_RULE) return rule.cssText;
    return "";
  }).join("");
  return write(sheet.cssRules);
}

// Style blocks removed on the parsed tree, never by pattern: a regex over
// markup can cut a comment open and bring what it hid back to life.
function signatureSendable(raw) {
  const doc = new DOMParser().parseFromString(signatureSource(raw), "text/html");
  doc.querySelectorAll("style").forEach(node => node.remove());
  return doc.body ? doc.body.innerHTML : "";
}

function paintMountedSignature(el) {
  const raw = el._mailSig || "";
  const dark = signatureDark();
  if (!String(raw).trim()) {
    delete el.dataset.sigSrc;
    el.innerHTML = "";
    el.classList.add("empty");
    const root = el.shadowRoot || el.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{color:inherit}</style>Nothing to preview";
    return;
  }
  el.classList.remove("empty");
  el.dataset.sigSrc = encodeURIComponent(raw);
  el.innerHTML = signatureSendable(raw);
  const root = el.shadowRoot || el.attachShadow({ mode: "open" });
  const doc = new DOMParser().parseFromString(signatureSource(raw), "text/html");
  restoreSignatureBoxes(doc);
  const css = [...doc.querySelectorAll("style")].map(node => node.textContent || "").join("\n");
  doc.querySelectorAll("script, style, iframe, object, embed, link, meta, base").forEach(node => node.remove());
  doc.querySelectorAll("*").forEach(node => {
    [...node.attributes].forEach(attr => {
      if (/^on/i.test(attr.name)) node.removeAttribute(attr.name);
      if ((attr.name === "href" || attr.name === "src") && /^\s*javascript:/i.test(attr.value)) node.removeAttribute(attr.name);
    });
  });
  if (dark) adaptSignatureForDark(doc);
  const scoped = signatureCss(css, dark);
  // "<" as a CSS escape: one pass of removing "</style" can leave another.
  const block = scoped ? "<style>" + scoped.replace(/</g, "\\3c ") + "</style>" : "";
  const frame = "<style>:host{display:block;max-width:100%}table{max-width:100%}img{max-width:100%;height:auto}</style>";
  const ink = dark ? "<style>:host{color:#fff}a{color:#9cccf5}</style>" : "";
  root.innerHTML = frame + block + doc.body.innerHTML + ink;
}

function adaptSignatureForDark(doc) {
  const walk = (node, onFill) => {
    if (!node || node.nodeType !== 1) return;
    const style = node.style;
    const bgAttr = node.getAttribute("bgcolor") || "";
    const fill = style.backgroundColor || bgAttr;
    const paper = fill && isPaperColour(fill);
    const solid = fill && !paper && colourSample(fill) && colourSample(fill).a >= 0.35;
    if (paper) {
      style.removeProperty("background");
      style.removeProperty("background-color");
      style.removeProperty("background-image");
    }
    if (bgAttr && isPaperColour(bgAttr)) node.removeAttribute("bgcolor");
    if (node.hasAttribute("background")) node.removeAttribute("background");
    const keepInk = onFill || !!solid || hasVisibleBorder(style);
    if (!keepInk && style.color && isDarkInk(style.color)) style.removeProperty("color");
    if (!String(node.getAttribute("style") || "").trim()) node.removeAttribute("style");
    [...node.children].forEach(child => walk(child, onFill || !!solid));
  };
  if (doc.body) walk(doc.body, false);
}

function mountSignature(el, raw) {
  el._mailSig = String(raw || "");
  paintMountedSignature(el);
}

function storedSignatureSource(el) {
  const encoded = el.getAttribute("data-sig-src") || "";
  if (!encoded) return el._mailSig || "";
  try { return decodeURIComponent(encoded); } catch (e) { return el._mailSig || ""; }
}

function mountReadSignatures(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll(".body-sig[data-sig-src]").forEach(el => {
    if (el.closest("#compose-body")) return;
    // Only your own unsent mail carries a signature to draw. In received
    // mail the attribute is the sender's, and drawing it would load their
    // pictures past the remote-content block.
    const card = el.closest("[data-pick]");
    const owner = card && messages.find(m => m.id === card.dataset.pick);
    if (!owner || !(owner.draft || owner.pendingSend || messageBox(owner) === "drafts" || messageBox(owner) === "outbox")) return;
    const raw = storedSignatureSource(el);
    if (!raw || (el.shadowRoot && el._mailSig === raw)) return;
    mountSignature(el, raw);
  });
}

function inSignature(node) {
  return !!(node && node.closest && node.closest(".body-sig"));
}

// A signature drawn live (compose, or a received data-sig-src) styles itself
// in a shadow root. One that arrived as plain mail HTML, like your own in
// Sent Items, takes the message's stylesheet like the rest of the mail.
function inMountedSignature(node) {
  const sig = node && node.closest && node.closest(".body-sig");
  return !!(sig && (sig.shadowRoot || sig._mailSig != null));
}

function refreshSignatures() {
  document.querySelectorAll(".sig-live, .body-sig").forEach(el => {
    if (el._mailSig != null) paintMountedSignature(el);
  });
  // A theme change turns designed mail over, or back (turnMailOver).
  const reading = document.getElementById("reading");
  if (reading && typeof fitWideMail === "function") fitWideMail(reading);
}
