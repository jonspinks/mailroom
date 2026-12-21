// The page's scripts (js/, #212) are classic scripts that share one global
// scope, loaded in the order index.html lists them. That keeps every name
// working across files, except while the page loads: code that runs then
// must not read a name that is only declared further on. A top-level const,
// let or class read before its line has run throws (the temporal dead zone),
// and a name from a file that hasn't loaded yet isn't there at all. Caught
// somewhere, that is quiet and does damage: in 2026-11 the Safe senders list
// loaded empty that way and the next add saved over it (#115).
//
// So this reads the scripts, as a parser sees them, and follows what runs at
// load time: each file's top-level code, and the functions it calls, however
// deep. A function's body counts only when it is called then: directly, or
// handed to something that calls it now (forEach, new Promise), but not
// when it is handed to something that calls it later (addEventListener) or
// only stored. A timer or a promise (setTimeout, then) is in between: it
// waits for its own file to finish, but can run before the next one loads,
// so for it only names from later files count. It can't see which branch an if takes,
// so it errs towards finding too much. It also finds a name declared in two
// files: the second file then fails to load, or replaces the first's.
//
// The statement that starts the app is marked "load-order: start". What it
// reaches depends on saved settings and the window, so for it only names
// from later files count; the browser tests cover the rest. So a script moved
// out of app.js goes before app.js in index.html, never after.
//
//   node load-order.mjs        (run.mjs runs it first, too)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as acorn from "acorn";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The scripts index.html loads from files, in order. Inline ones run first
// and declare nothing the files use.
export function pageScripts(html) {
  return [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map(m => m[1]);
}

// Calls that keep a function for later instead of running it now.
const LATER = new Set([
  "addEventListener", "addListener", "listen", "once",
  "MutationObserver", "ResizeObserver", "IntersectionObserver", "PerformanceObserver"
]);
// Calls that may run it as soon as this file is done, before the next loads.
const SOON = new Set([
  "setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback", "queueMicrotask",
  "then", "catch", "finally"
]);

function calledName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") return callee.property.name;
  return "";
}

const isFunction = node => node && (node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression");

// The names a binding pattern declares.
function patternNames(node, out = []) {
  if (!node) return out;
  if (node.type === "Identifier") out.push(node.name);
  else if (node.type === "ObjectPattern") node.properties.forEach(p => patternNames(p.type === "RestElement" ? p.argument : p.value, out));
  else if (node.type === "ArrayPattern") node.elements.forEach(e => patternNames(e, out));
  else if (node.type === "RestElement") patternNames(node.argument, out);
  else if (node.type === "AssignmentPattern") patternNames(node.left, out);
  return out;
}

// Every name declared inside a function (or the top level), not counting
// the functions nested in it. Blocks are ignored: close enough here.
function localNames(body, out = new Set()) {
  const visit = node => {
    if (!node || typeof node.type !== "string") return;
    switch (node.type) {
      case "VariableDeclaration": node.declarations.forEach(d => patternNames(d.id).forEach(n => out.add(n))); break;
      case "FunctionDeclaration": out.add(node.id.name); return;
      case "ClassDeclaration": out.add(node.id.name); break;
      case "CatchClause": patternNames(node.param).forEach(n => out.add(n)); break;
      case "FunctionExpression": case "ArrowFunctionExpression": return;
    }
    for (const key in node) {
      if (key === "type" || key === "loc") continue;
      const value = node[key];
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value.type === "string") visit(value);
    }
  };
  (Array.isArray(body) ? body : [body]).forEach(visit);
  return out;
}

function topLevelNames(stmt) {
  if (stmt.type === "FunctionDeclaration") return [[stmt.id.name, "function"]];
  if (stmt.type === "ClassDeclaration") return [[stmt.id.name, "class"]];
  if (stmt.type === "VariableDeclaration") return stmt.declarations.flatMap(d => patternNames(d.id).map(n => [n, stmt.kind]));
  return [];
}

// files: [{ name, code }] in load order. Returns one line per problem.
export function loadOrderProblems(files) {
  const parsed = files.map(f => {
    const marks = [];
    const onComment = (block, text, start) => { if (/\bload-order: start\b/.test(text)) marks.push(start); };
    const ast = acorn.parse(f.code, { ecmaVersion: "latest", sourceType: "script", locations: true, onComment });
    return { ...f, ast, marks };
  });
  const owner = new Map();
  const problems = [];
  parsed.forEach((f, file) => f.ast.body.forEach((stmt, index) => {
    topLevelNames(stmt).forEach(([name, kind]) => {
      const prev = owner.get(name);
      if (prev && prev.file !== file) problems.push(`${name} is declared in both ${files[prev.file].name}:${prev.line} and ${f.name}:${stmt.loc.start.line}`);
      if (!prev) owner.set(name, { file, index, kind, line: stmt.loc.start.line, node: stmt });
    });
  }));

  parsed.forEach((f, file) => {
    let followed = new Set();
    const reported = new Set();
    let index = 0;
    let line = 0; // where the top-level statement being followed starts
    let starting = false;
    let via = [];
    let at = f.name; // the file the code being walked is in
    const where = node => `${at}:${node.loc.start.line}`;

    const read = (name, node) => {
      const o = owner.get(name);
      if (!o) return;
      const later = o.file > file;
      const below = !starting && o.file === file && o.index >= index && o.kind !== "function" && o.kind !== "var";
      if (!later && !below) return;
      const key = where(node) + " " + name;
      if (reported.has(key)) return;
      reported.add(key);
      const chain = via.length ? ` (from ${f.name}:${line} → ${via.join(" → ")})` : "";
      problems.push(`${where(node)} reads ${name} while the page loads${chain}, but it is declared at ${files[o.file].name}:${o.line}, which has not run yet`);
    };

    // Run a top-level function's body, once per statement: it was called now.
    const follow = (name, locals) => {
      if (locals.has(name)) return;
      const o = owner.get(name);
      if (!o || o.kind !== "function" || o.file > file || followed.has(name)) return;
      followed.add(name);
      via.push(name + "()");
      const was = at;
      at = parsed[o.file].name;
      runFunction(o.node, new Set());
      at = was;
      via.pop();
    };

    const runFunction = (fn, outer) => {
      const locals = new Set(outer);
      fn.params.forEach(p => patternNames(p).forEach(n => locals.add(n)));
      fn.params.forEach(p => walk(p, locals, true));
      if (fn.body.type === "BlockStatement") localNames(fn.body.body, locals);
      walk(fn.body, locals);
    };

    // pattern: walking a binding, where only defaults and computed keys read.
    const walk = (node, locals, pattern = false) => {
      if (!node || typeof node.type !== "string") return;
      switch (node.type) {
        case "Identifier":
          if (!pattern && !locals.has(node.name)) read(node.name, node);
          return;
        case "FunctionDeclaration": case "FunctionExpression": case "ArrowFunctionExpression":
          return; // runs when called, not when defined
        case "Literal": case "TemplateElement": case "MetaProperty": case "ThisExpression": case "Super":
        case "BreakStatement": case "ContinueStatement": case "EmptyStatement": case "DebuggerStatement":
          return;
        case "LabeledStatement": walk(node.body, locals); return;
        case "MemberExpression":
          walk(node.object, locals);
          if (node.computed) walk(node.property, locals);
          return;
        case "Property":
          if (node.computed) walk(node.key, locals);
          walk(node.value, locals, pattern);
          return;
        case "UnaryExpression":
          if (node.operator === "typeof" && node.argument.type === "Identifier") return; // a guard
          walk(node.argument, locals);
          return;
        case "VariableDeclarator":
          walk(node.id, locals, true);
          walk(node.init, locals);
          return;
        case "AssignmentPattern":
          walk(node.left, locals, pattern);
          walk(node.right, locals);
          return;
        case "CatchClause":
          walk(node.param, locals, true);
          walk(node.body, locals);
          return;
        case "ClassDeclaration": case "ClassExpression":
          walk(node.superClass, locals);
          node.body.body.forEach(member => {
            if (member.computed) walk(member.key, locals);
            if (member.type === "StaticBlock") member.body.forEach(s => walk(s, locals));
            else if (member.type === "PropertyDefinition" && member.static) walk(member.value, locals);
          });
          return;
        case "CallExpression": case "NewExpression": {
          const later = LATER.has(calledName(node.callee));
          const soon = SOON.has(calledName(node.callee));
          if (isFunction(node.callee)) runFunction(node.callee, locals);
          else {
            walk(node.callee, locals);
            if (node.callee.type === "Identifier") follow(node.callee.name, locals);
          }
          node.arguments.forEach(arg => {
            if (!isFunction(arg)) walk(arg, locals);
            if (later) return;
            // What a timer runs is followed afresh: a function already
            // followed as a timer's must still be followed when called now.
            const was = [starting, followed];
            if (soon && !starting) { starting = true; followed = new Set(); }
            if (isFunction(arg)) runFunction(arg, locals);
            else if (arg.type === "Identifier") follow(arg.name, locals);
            starting = was[0]; followed = was[1];
          });
          return;
        }
      }
      for (const key in node) {
        if (key === "type" || key === "loc" || key === "start" || key === "end") continue;
        const value = node[key];
        if (Array.isArray(value)) value.forEach(v => walk(v, locals, pattern));
        else if (value && typeof value.type === "string") walk(value, locals, pattern);
      }
    };

    // Names declared in blocks at the top level (for loops and the like) are
    // that block's own. Top-level names are this file's: they never count as
    // local, so a read of one below its line is found.
    const topLocals = localNames(f.ast.body.filter(s => s.type !== "VariableDeclaration" && s.type !== "FunctionDeclaration" && s.type !== "ClassDeclaration"));
    // A statement with a "load-order: start" comment between it and the one
    // before starts the app. It runs before the rest of its own file, as it
    // always has, and which of that it reaches depends on saved settings and
    // the window, which only the browser tests see. Every file before it must
    // have loaded, though: a read from a later file is still found.
    f.ast.body.forEach((stmt, i) => {
      index = i;
      line = stmt.loc.start.line;
      via = [];
      followed = new Set();
      const after = i ? f.ast.body[i - 1].end : 0;
      starting = f.marks.some(at => at >= after && at < stmt.start);
      walk(stmt, topLocals);
    });
  });
  return problems;
}

// import() resolves a relative path against the script that asks, which is
// in js/, not against the page as fetch and everything else do (2026-12-20:
// pdf.js was looked for in js/vendor/ once app.js moved there).
export function relativeImports(files) {
  const problems = [];
  const visit = (node, name) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "ImportExpression" && node.source.type === "Literal" && !/^[a-z][a-z0-9+.-]*:/i.test(String(node.source.value))) {
      problems.push(`${name}:${node.loc.start.line} imports "${node.source.value}", which resolves against js/, not the page: use new URL(path, location.href)`);
    }
    for (const key in node) {
      const value = node[key];
      if (Array.isArray(value)) value.forEach(v => visit(v, name));
      else if (value && typeof value.type === "string") visit(value, name);
    }
  };
  files.forEach(f => visit(acorn.parse(f.code, { ecmaVersion: "latest", sourceType: "script", locations: true }), f.name));
  return problems;
}

// A few cases with known answers, so the check can't quietly stop finding.
export function selfTest() {
  const cases = [
    // #115: a top-level call reads a Set declared further down.
    [[["a.js", "let list = load();\nfunction load() { return LABELS.has('x'); }\nconst LABELS = new Set();"]], 1],
    // The same across files.
    [[["a.js", "let list = load();\nfunction load() { return LABELS.has('x'); }"], ["b.js", "const LABELS = new Set();"]], 1],
    // Called later: a click handler, a stored function.
    [[["a.js", "document.addEventListener('click', () => LABELS.has('x'));\nconst f = () => LABELS;"], ["b.js", "const LABELS = new Set();"]], 0],
    // A timer can run before the next file loads, but not before its own ends.
    [[["a.js", "setTimeout(load, 0);\nfunction load() { return LABELS; }"], ["b.js", "const LABELS = new Set();"]], 1],
    [[["a.js", "setTimeout(() => load(), 0);\nfunction load() { return LABELS; }\nconst LABELS = new Set();"]], 0],
    // The same function on a timer and called now: the call still counts.
    [[["a.js", "[1].forEach(() => { setTimeout(load, 0); load(); });\nfunction load() { return LABELS; }\nconst LABELS = new Set();"]], 1],
    // Called now through forEach, and a function from a later file.
    [[["a.js", "[1].forEach(n => later(n));"], ["b.js", "function later() {}"]], 1],
    // A local of the same name is not the global.
    [[["a.js", "[1].forEach(LABELS => LABELS);\nfunction g(LABELS) { return LABELS; }\ng();"], ["b.js", "const LABELS = 1;"]], 0],
    // Declared in two files.
    [[["a.js", "function same() {}"], ["b.js", "const same = 1;"]], 1],
    // Earlier files and hoisted functions are fine.
    [[["a.js", "const A = 1;"], ["b.js", "const B = A + f();\nfunction f() { return A; }"]], 0]
  ];
  cases.forEach(([files, want], n) => {
    const got = loadOrderProblems(files.map(([name, code]) => ({ name, code })));
    if (got.length !== want) throw new Error(`load-order self-test ${n + 1}: want ${want} problem(s), got ${got.length}: ${got.join("; ")}`);
  });
  const imports = relativeImports([{ name: "a.js", code: "import('./x.mjs'); import('vendor/y.mjs'); import(new URL('./z.mjs', location.href).href);" }]);
  if (imports.length !== 2) throw new Error(`load-order self-test: want 2 relative imports, got ${imports.length}`);
}

// For each script, the last const or let it declares at the top level: if
// the browser can read it, that script loaded and ran at least that far.
export function scriptEnds() {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  return pageScripts(html).map(name => {
    const ast = acorn.parse(fs.readFileSync(path.join(root, name), "utf8"), { ecmaVersion: "latest", sourceType: "script" });
    const names = ast.body.filter(s => s.type === "VariableDeclaration" && s.kind !== "var").flatMap(topLevelNames).map(([n]) => n);
    return { name, binding: names[names.length - 1] || "" };
  });
}

export function checkPage() {
  selfTest();
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const names = pageScripts(html);
  if (!names.length) throw new Error("index.html loads no scripts");
  const files = names.map(name => ({ name, code: fs.readFileSync(path.join(root, name), "utf8") }));
  return [...loadOrderProblems(files), ...relativeImports(files)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkPage();
  problems.forEach(p => console.log("  " + p));
  console.log(problems.length ? `\nload order: ${problems.length} problem(s)` : "load order: ok");
  process.exit(problems.length ? 1 : 0);
}
