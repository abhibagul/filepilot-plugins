// Build each plugin's index.js from its modules: plugins/<folder>/src/*.js
// (its entry is src/main.js) and the helpers several plugins share,
// shared/*.js. FilePilot runs one file, so the modules are joined into one
// readable script (comments kept): every import line and `export` word is
// taken out, and the modules follow each other, the ones a module needs
// first. Shared helpers a plugin does not use are left out of its file.
//
// The modules share one scope once joined, so this also checks what a
// bundler would otherwise hide:
// - two modules may not declare the same top-level name;
// - a module must import what it uses of another module;
// - what it imports must be exported there;
// - nothing at the top level may go unused (dead code), and no import either.
//
//   node scripts/bundle.mjs              build every plugin that has src/
//   node scripts/bundle.mjs docker git   only those
//   node scripts/bundle.mjs --check      fail when an index.js is not what its modules build
//
// Modules use a small part of JavaScript's module syntax: `import { a, b }
// from './x.js'` (relative paths), `export` before a declaration, and
// `export { a, b }`. No default exports, `* as`, renaming or dynamic import.
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ── Reading JavaScript: tokens with their nesting depth ───────────────────

const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
// After these words an expression starts, so "/" begins a regular expression.
const BEFORE_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

/**
 * The tokens of a file: { t: 'id' | 'num' | 'str' | 'tmpl' | 're' | 'p' | 'c', v, s, e, d }.
 * `d` is the depth of ( [ { around the token; an opening bracket and its
 * closing one have the same depth.
 */
export function tokenize(src, file = 'module') {
  const out = [];
  const stack = []; // '(' '[' '{' or '${' (a template's expression)
  let i = 0;
  let prev = null; // the last token that was not a comment
  const fail = (why) => {
    const line = src.slice(0, i).split('\n').length;
    throw new Error(`${file}:${line}: ${why}`);
  };
  const push = (t, s, e, v = src.slice(s, e), d = stack.length) => {
    const tok = { t, v, s, e, d };
    out.push(tok);
    if (t !== 'c') prev = tok;
    return tok;
  };
  const regexAllowed = () => {
    if (!prev) return true;
    if (prev.t === 'id') return BEFORE_EXPR.has(prev.v);
    if (prev.t === 'p') return ![')', ']'].includes(prev.v);
    if (prev.t === 'tmpl') return prev.v.endsWith('${');
    return false;
  };
  /** The rest of a template literal from i (just after ` or }), until ` or ${. */
  const templatePart = (start) => {
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') { i++; push('tmpl', start, i); return; }
      if (ch === '$' && src[i + 1] === '{') {
        i += 2;
        push('tmpl', start, i);
        stack.push('${');
        return;
      }
      i++;
    }
    fail('a template literal is not closed');
  };
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '﻿' || ch === ' ') { i++; continue; }
    const s = i;
    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      push('c', s, i);
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) fail('a comment is not closed');
      i = end + 2;
      push('c', s, i);
      continue;
    }
    if (ch === "'" || ch === '"') {
      i++;
      while (i < src.length && src[i] !== ch) {
        if (src[i] === '\\') i++;
        else if (src[i] === '\n') fail('a string runs past the end of its line');
        i++;
      }
      if (i >= src.length) fail('a string is not closed');
      i++;
      push('str', s, i);
      continue;
    }
    if (ch === '`') {
      i++;
      templatePart(s);
      continue;
    }
    if (/[A-Za-z_$#\u0080-￿]/.test(ch)) {
      i++;
      while (i < src.length && /[\w$\u0080-￿]/.test(src[i])) i++;
      push('id', s, i);
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1]))) {
      i++;
      while (i < src.length && /[\w.]/.test(src[i])) i++;
      push('num', s, i);
      continue;
    }
    if (ch === '/' && regexAllowed()) {
      i++;
      let inClass = false;
      while (i < src.length) {
        const c = src[i];
        if (c === '\\') { i += 2; continue; }
        if (c === '\n') fail('a regular expression runs past the end of its line');
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
        i++;
      }
      i++;
      while (i < src.length && /[a-z]/.test(src[i])) i++;
      push('re', s, i);
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      push('p', s, i + 1, ch, stack.length);
      stack.push(ch);
      i++;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      const open = stack.pop();
      if (open === '${' && ch === '}') {
        i++;
        templatePart(i - 1);
        continue;
      }
      if (open !== { ')': '(', ']': '[', '}': '{' }[ch]) fail(`"${ch}" does not close "${open ?? 'anything'}"`);
      push('p', s, i + 1, ch, stack.length);
      i++;
      continue;
    }
    const p = PUNCT.find((x) => src.startsWith(x, i)) || ch;
    i += p.length;
    push('p', s, i, p);
  }
  if (stack.length) fail(`"${stack[stack.length - 1]}" is not closed`);
  return out;
}

// ── A module: what it imports, exports and declares ───────────────────────

/** The names a binding pattern declares, from the token after const/let/var (or a parameter list). */
function patternNames(code, from, until) {
  const names = [];
  for (let k = from; k < until; k++) {
    const t = code[k];
    if (t.t !== 'id') continue;
    const before = code[k - 1];
    const after = code[k + 1];
    if (before && before.t === 'p' && (before.v === '.' || before.v === '?.')) continue;
    if (after && after.t === 'p' && after.v === ':') continue; // a key: { key: name }
    if (before && before.t === 'p' && before.v === '=') {
      // a default value: skip the expression up to the next , or closing bracket at its depth
      const d = t.d;
      while (k + 1 < until && !(code[k + 1].d <= d && code[k + 1].t === 'p' && [',', ')', ']', '}'].includes(code[k + 1].v))) k++;
      continue;
    }
    names.push(t.v);
  }
  return names;
}

/**
 * Read a module's source: its imports, exports, top-level declarations (with
 * the range each takes, comments before it included), other top-level
 * statements, and the parts the bundle leaves out (imports, `export`).
 */
export function parseModule(src, file) {
  const toks = tokenize(src, file);
  const code = toks.filter((t) => t.t !== 'c');
  const fail = (tok, why) => {
    const line = src.slice(0, tok ? tok.s : 0).split('\n').length;
    throw new Error(`${file}:${line}: ${why}`);
  };
  const imports = []; // { names, from, tok }
  const exports = new Set();
  const decls = []; // { names, start, end, kind }
  const statements = []; // { start, end } of other top-level code
  const cut = []; // [start, end) ranges the bundle leaves out
  const declaredAt = new Set(); // where top-level names are declared (not uses of them)
  const lineEnd = (pos) => {
    // Past the statement's ; and the end of its line (when only spaces follow).
    let k = pos;
    while (k < src.length && (src[k] === ' ' || src[k] === '\t')) k++;
    if (src[k] === '\r') k++;
    if (src[k] === '\n') return k + 1;
    return pos;
  };
  const semicolon = (k, what) => {
    // The index of the ; that ends a statement starting at k (at depth 0).
    for (let j = k; j < code.length; j++) {
      const t = code[j];
      if (t.d === 0 && t.t === 'p' && t.v === ';') return j;
      if (t.d === 0 && j > k && t.t === 'id' && ['import', 'export', 'function', 'const', 'let', 'var', 'class'].includes(t.v) && src.slice(code[j - 1].e, t.s).includes('\n')) {
        fail(code[k], `end ${what} with a semicolon`);
      }
    }
    fail(code[k], `end ${what} with a semicolon`);
  };
  /** Index of the token closing the bracket that opens at index k. */
  const closing = (k) => {
    const d = code[k].d;
    const want = { '(': ')', '[': ']', '{': '}' }[code[k].v];
    for (let j = k + 1; j < code.length; j++) if (code[j].d === d && code[j].v === want && code[j].t === 'p') return j;
    fail(code[k], `"${code[k].v}" is not closed`);
  };
  let k = 0;
  while (k < code.length) {
    const t = code[k];
    if (t.d !== 0) { k++; continue; }
    if (t.t === 'id' && t.v === 'import' && !(code[k + 1]?.v === '(' || code[k + 1]?.v === '.')) {
      if (code[k + 1]?.t === 'str') {
        // import './x.js': a module that only registers things
        const from = code[k + 1].v.slice(1, -1);
        if (!from.startsWith('.')) fail(t, `only modules of this repository can be imported (a path starting with ./ or ../), not "${from}"`);
        let end = k + 1;
        if (code[end + 1]?.v === ';') end++;
        imports.push({ names: [], from, tok: t });
        cut.push([t.s, lineEnd(code[end].e)]);
        k = end + 1;
        continue;
      }
      if (code[k + 1]?.v !== '{') fail(t, 'import names in braces: import { a, b } from "./x.js"');
      const close = closing(k + 1);
      const names = [];
      for (let j = k + 2; j < close; j++) {
        const n = code[j];
        if (n.t === 'p' && n.v === ',') continue;
        if (n.t !== 'id' || code[j + 1]?.v === 'as') fail(n, 'import names as they are (no "as")');
        names.push(n.v);
      }
      if (code[close + 1]?.v !== 'from' || code[close + 2]?.t !== 'str') fail(t, 'import … from "./x.js"');
      const from = code[close + 2].v.slice(1, -1);
      if (!from.startsWith('.')) fail(t, `only modules of this repository can be imported (a path starting with ./ or ../), not "${from}"`);
      let end = close + 2;
      if (code[end + 1]?.v === ';') end++;
      imports.push({ names, from, tok: t });
      cut.push([t.s, lineEnd(code[end].e)]);
      k = end + 1;
      continue;
    }
    let isExport = false;
    if (t.t === 'id' && t.v === 'export') {
      const n = code[k + 1];
      if (n?.v === '{') {
        const close = closing(k + 1);
        for (let j = k + 2; j < close; j++) {
          const x = code[j];
          if (x.t === 'p' && x.v === ',') continue;
          if (x.t !== 'id' || code[j + 1]?.v === 'as') fail(x, 'export names as they are (no "as")');
          exports.add(x.v);
        }
        if (code[close + 1]?.v === 'from') fail(t, 'export … from is not supported: import, then export');
        let end = close;
        if (code[end + 1]?.v === ';') end++;
        cut.push([t.s, lineEnd(code[end].e)]);
        k = end + 1;
        continue;
      }
      if (!n || !['function', 'async', 'const', 'let', 'var', 'class'].includes(n.v)) fail(t, 'export a function, class, const or let (no default exports)');
      let after = n.s;
      cut.push([t.s, after]);
      isExport = true;
      k++;
    }
    const d = code[k];
    const start = isExport ? t : code[k];
    if (d.t === 'id' && (d.v === 'function' || (d.v === 'async' && code[k + 1]?.v === 'function'))) {
      let j = d.v === 'async' ? k + 2 : k + 1;
      if (code[j]?.v === '*') j++;
      const name = code[j];
      if (name?.t !== 'id') fail(d, 'a top-level function needs a name');
      const open = code.findIndex((x, idx) => idx > j && x.d === 0 && x.v === '(');
      const params = closing(open);
      const body = params + 1;
      if (code[body]?.v !== '{') fail(d, 'a function body was expected');
      const end = closing(body);
      declaredAt.add(name.s);
      decls.push({ names: [name.v], start: start.s, end: code[end].e, kind: 'function', exported: isExport });
      if (isExport) exports.add(name.v);
      k = end + 1;
      continue;
    }
    if (d.t === 'id' && d.v === 'class') {
      const name = code[k + 1];
      if (name?.t !== 'id') fail(d, 'a top-level class needs a name');
      let j = k + 2;
      while (j < code.length && !(code[j].d === 0 && code[j].v === '{')) j++;
      const end = closing(j);
      declaredAt.add(name.s);
      decls.push({ names: [name.v], start: start.s, end: code[end].e, kind: 'class', exported: isExport });
      if (isExport) exports.add(name.v);
      k = end + 1;
      continue;
    }
    if (d.t === 'id' && ['const', 'let', 'var'].includes(d.v)) {
      const end = semicolon(k, `the declaration of ${code[k + 1]?.v ?? '…'}`);
      // Declarators: a name or a pattern, each followed by = … up to a , at depth 0.
      const names = [];
      let j = k + 1;
      while (j < end) {
        const x = code[j];
        if (x.t === 'id') {
          names.push(x.v);
          declaredAt.add(x.s);
          j++;
        } else if (x.v === '{' || x.v === '[') {
          const close = closing(j);
          const inPattern = patternNames(code, j + 1, close);
          names.push(...inPattern);
          for (let q = j + 1; q < close; q++) if (code[q].t === 'id' && inPattern.includes(code[q].v)) declaredAt.add(code[q].s);
          j = close + 1;
        } else fail(x, 'a declaration name was expected');
        while (j < end && !(code[j].d === 0 && code[j].v === ',')) j++;
        j++;
      }
      decls.push({ names, start: start.s, end: code[end].e, kind: d.v, exported: isExport });
      if (isExport) for (const n of names) exports.add(n);
      k = end + 1;
      continue;
    }
    if (isExport) fail(t, 'export a function, class, const or let');
    // Any other statement (a call, an if, …): it runs when the plugin loads.
    let end;
    if (d.t === 'id' && ['if', 'for', 'while', 'try', 'switch'].includes(d.v)) {
      // to the end of its last block or its ;
      let j = k + 1;
      for (;;) {
        while (j < code.length && code[j].d !== 0) j++;
        if (j >= code.length) { end = code.length - 1; break; }
        const x = code[j];
        if (x.v === '(' || x.v === '{' || x.v === '[') { j = closing(j) + 1; if (x.v === '{' && !['else', 'catch', 'finally'].includes(code[j]?.v)) { end = j - 1; break; } continue; }
        if (x.v === ';') { end = j; break; }
        j++;
      }
    } else end = semicolon(k, 'this statement');
    statements.push({ start: start.s, end: code[end].e, tok: start });
    k = end + 1;
  }
  return { file, src, toks, code, imports, exports, decls, statements, cut, declaredAt };
}

const KEYWORDS = new Set('await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield'.split(' '));

/**
 * Where a module's local names hold: each name bound below the top level
 * (parameters, declarations in blocks and loops, catch) with the part of the
 * module it holds in. `free(start, end)`: the identifiers in that range that
 * refer to a name not bound there: the module's own top-level names, its
 * imports, or names it should import (property names, object keys, method
 * names and keywords are left out).
 */
export function scopes(mod) {
  if (mod.scopesInfo) return mod.scopesInfo;
  const { code } = mod;
  const match = new Array(code.length).fill(-1);
  const parent = new Array(code.length).fill(-1);
  const stack = [];
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    parent[k] = stack.length ? stack[stack.length - 1] : -1;
    if (t.t !== 'p') continue;
    if (t.v === '(' || t.v === '[' || t.v === '{') stack.push(k);
    else if (t.v === ')' || t.v === ']' || t.v === '}') {
      const o = stack.pop();
      match[o] = k;
      match[k] = o;
      parent[k] = parent[o];
    }
  }
  const bound = []; // { n, s, e }
  const bind = (names, from, to) => {
    for (const n of names) bound.push({ n, s: code[from].s, e: code[to].e });
  };
  /** The last token of an arrow function's body, which starts at j (the depth of the arrow: d). */
  const bodyEnd = (j, d) => {
    if (code[j]?.v === '{') return match[j];
    for (let x = j; x < code.length; x++) {
      const t = code[x];
      if (t.d < d || (t.d === d && t.t === 'p' && (t.v === ',' || t.v === ';'))) return x - 1;
    }
    return code.length - 1;
  };
  /** The names a declaration (const/let/var at k) declares, to the end of its declarators. */
  const declared = (k) => {
    const names = [];
    const d = code[k].d;
    let j = k + 1;
    for (;;) {
      const x = code[j];
      if (!x) break;
      if (x.t === 'id') names.push(x.v);
      else if (x.v === '{' || x.v === '[') {
        names.push(...patternNames(code, j + 1, match[j]));
        j = match[j];
      }
      // to the next declarator, or the end
      j++;
      while (j < code.length && !(code[j].d < d || (code[j].d === d && code[j].t === 'p' && [',', ';'].includes(code[j].v)) || (code[j].d === d && ['of', 'in'].includes(code[j].v)))) j++;
      if (code[j]?.v === ',' && code[j].d === d) {
        j++;
        continue;
      }
      break;
    }
    return names;
  };
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    const before = code[k - 1];
    const afterDot = before && (before.v === '.' || before.v === '?.');
    if (t.t === 'p' && t.v === '(') {
      const c = match[k];
      const next = code[c + 1];
      const b1 = code[k - 1];
      const b2 = code[k - 2];
      if (next?.v === '=>') bind(patternNames(code, k + 1, c), k, bodyEnd(c + 2, t.d));
      else if (b1?.v === 'catch' && next?.v === '{') bind(patternNames(code, k + 1, c), k, match[c + 1]);
      else if (next?.v === '{' && (b1?.v === 'function' || (b1?.t === 'id' && b2?.v === 'function') || b1?.v === '*')) {
        bind(patternNames(code, k + 1, c), k, match[c + 1]);
        if (b1?.t === 'id' && b2?.v === 'function' && b2.d > 0) bind([b1.v], k, match[c + 1]); // a named function expression
      } else if (next?.v === '{' && b1 && (b1.t === 'id' || b1.t === 'str' || b1.v === ']') && !['if', 'while', 'for', 'switch', 'with', 'catch'].includes(b1.v)) {
        bind(patternNames(code, k + 1, c), k, match[c + 1]); // a method
      }
      continue;
    }
    if (t.t !== 'id' || afterDot) continue;
    if (code[k + 1]?.v === '=>' && !KEYWORDS.has(t.v)) {
      bind([t.v], k, bodyEnd(k + 2, t.d));
      continue;
    }
    if (t.d === 0) continue; // top-level names: the module's own
    if (t.v === 'const' || t.v === 'let' || t.v === 'var') {
      const p = parent[k];
      if (p < 0) continue;
      let end;
      if (code[p].v === '(' && code[p - 1]?.v === 'for') {
        const c = match[p];
        if (code[c + 1]?.v === '{') end = match[c + 1];
        else {
          end = c + 1;
          while (end < code.length - 1 && !(code[end].d <= code[p].d && code[end].v === ';')) end++;
        }
        bind(declared(k), p, end);
      } else bind(declared(k), p, match[p]);
      continue;
    }
    if ((t.v === 'function' || t.v === 'class') && code[k + 1]?.t === 'id') {
      const p = parent[k];
      const isStatement = !before || ['{', '}', ';', ')'].includes(before.v) || before.v === 'async';
      if (isStatement && p >= 0) bind([code[k + 1].v], p, match[p]);
    }
  }
  const byName = new Map();
  for (const b of bound) {
    if (!byName.has(b.n)) byName.set(b.n, []);
    byName.get(b.n).push(b);
  }
  const boundAt = (n, pos) => (byName.get(n) || []).some((b) => pos >= b.s && pos < b.e);
  /** Whether the identifier at k refers to a name (not a property, key, method name or keyword). */
  const isRef = (k) => {
    const t = code[k];
    if (t.t !== 'id' || KEYWORDS.has(t.v) || t.v.startsWith('#')) return false;
    const before = code[k - 1];
    const after = code[k + 1];
    if (before && (before.v === '.' || before.v === '?.')) return false;
    if (after?.v === ':' && before && (before.v === '{' || before.v === ',')) return false; // a key
    if (after?.v === '(' && code[match[k + 1] + 1]?.v === '{') return false; // a method or function name
    return true;
  };
  const inCut = (t) => mod.cut.some(([s, e]) => t.s >= s && t.e <= e);
  const free = (start = 0, end = Infinity) => {
    const out = [];
    for (let k = 0; k < code.length; k++) {
      const t = code[k];
      if (t.s < start || t.e > end || !isRef(k) || inCut(t) || mod.declaredAt.has(t.s) || boundAt(t.v, t.s)) continue;
      out.push({ ...t, k });
    }
    return out;
  };
  mod.scopesInfo = { free, boundAt };
  return mod.scopesInfo;
}

// ── A plugin's bundle ─────────────────────────────────────────────────────

const rel = (p) => relative(root, p).replace(/\\/g, '/');

/**
 * Join a plugin's modules into its index.js. `read(path)` gives a module's
 * text (the files on disk by default). Returns { code, modules, warnings }.
 */
export async function bundle(entry, { read = (p) => readFile(p, 'utf8'), title = '' } = {}) {
  const mods = new Map(); // absolute path → parsed module
  const order = [];
  const visit = async (path, from) => {
    if (mods.has(path)) return;
    let src;
    try {
      src = String(await read(path)).replace(/\r\n/g, '\n');
    } catch {
      throw new Error(`${from ? `${rel(from)}: ` : ''}${rel(path)} is not there`);
    }
    const mod = parseModule(src, rel(path));
    mod.path = path;
    mod.shared = rel(path).startsWith('shared/');
    mods.set(path, mod);
    for (const im of mod.imports) {
      im.path = resolve(dirname(path), im.from);
      await visit(im.path, path);
    }
    order.push(mod); // after what it imports
  };
  await visit(resolve(entry));
  const errors = [];

  for (const mod of order) {
    mod.top = new Set(mod.decls.flatMap((d) => d.names));
    mod.declOf = new Map(mod.decls.flatMap((d) => d.names.map((n) => [n, d])));
    for (const n of mod.exports) if (!mod.top.has(n)) errors.push(`${mod.file}: exports "${n}", which it does not declare`);
    if (mod.shared && mod.statements.length) errors.push(`${mod.file}: a shared module may only declare things (no code that runs when it loads)`);
  }
  // Imports: of exported names.
  for (const mod of order) {
    mod.imported = new Map(); // name → module
    for (const im of mod.imports) {
      const target = mods.get(im.path);
      for (const n of im.names) {
        if (!target.exports.has(n)) errors.push(`${mod.file}: imports "${n}" from ${target.file}, which does not export it`);
        if (mod.imported.has(n) || mod.top.has(n)) errors.push(`${mod.file}: "${n}" is imported twice, or imported and declared`);
        mod.imported.set(n, target);
      }
    }
  }
  if (errors.length) throw new Error([...new Set(errors)].join('\n'));

  /** The declaration a name in a module stands for, as modules resolve names: its own, or the one it imported. */
  const resolveName = (mod, n) => {
    if (mod.declOf.has(n)) return { mod, decl: mod.declOf.get(n) };
    const target = mod.imported.get(n);
    if (target && target.declOf.has(n)) return { mod: target, decl: target.declOf.get(n) };
    return null;
  };

  // What is used: everything in the plugin's own modules, and in the shared
  // ones what that reaches (the rest of a shared module is left out).
  const kept = new Set(); // decl objects
  const queue = [];
  const keep = (found) => {
    if (!found || kept.has(found.decl)) return;
    kept.add(found.decl);
    queue.push(found);
  };
  for (const mod of order) {
    if (!mod.shared) for (const decl of mod.decls) keep({ mod, decl });
    for (const s of mod.statements) for (const r of scopes(mod).free(s.start, s.end)) keep(resolveName(mod, r.v));
  }
  while (queue.length) {
    const { mod, decl } = queue.shift();
    for (const r of scopes(mod).free(decl.start, decl.end)) if (!decl.names.includes(r.v)) keep(resolveName(mod, r.v));
  }

  // Top-level names: each declared once in the joined file.
  const owner = new Map(); // name → module (any module declaring it, for the messages below)
  const joined = new Map();
  for (const mod of order) {
    for (const decl of mod.decls) {
      for (const n of decl.names) {
        if (!owner.has(n) || owner.get(n).shared) owner.set(n, mod);
        if (!kept.has(decl)) continue;
        if (joined.has(n)) errors.push(`${mod.file}: "${n}" is also declared in ${joined.get(n).file} (the modules share one scope once joined: rename one)`);
        else joined.set(n, mod);
      }
    }
  }
  // What each module refers to: other modules' names must be imported.
  const uses = new Map(); // decl → how many times it is referred to
  const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=', '++', '--']);
  for (const mod of order) {
    const used = new Set();
    for (const r of scopes(mod).free()) {
      const n = r.v;
      const found = resolveName(mod, n);
      if (found) uses.set(found.decl, (uses.get(found.decl) || 0) + 1);
      const line = () => mod.src.slice(0, r.s).split('\n').length;
      if (mod.imported.has(n)) {
        used.add(n);
        // Only the module that declares a name may change it (as with modules: an import is read-only).
        const before = mod.code[r.k - 1];
        const after = mod.code[r.k + 1];
        if ((after?.t === 'p' && ASSIGN.has(after.v)) || (before?.t === 'p' && (before.v === '++' || before.v === '--'))) {
          errors.push(`${mod.file}:${line()}: changes "${n}", which it imported: only ${mod.imported.get(n).file} may (export a function there that does)`);
        }
        continue;
      }
      if (mod.top.has(n)) continue;
      const other = owner.get(n);
      if (other && other !== mod) errors.push(`${mod.file}:${line()}: uses "${n}" from ${other.file} without importing it`);
    }
    for (const n of mod.imported.keys()) if (!used.has(n)) errors.push(`${mod.file}: imports "${n}" but does not use it`);
  }
  // Dead code in the plugin's own modules: a top-level name nothing refers to.
  for (const mod of order) {
    if (mod.shared) continue;
    for (const decl of mod.decls) {
      if (!uses.get(decl)) errors.push(`${mod.file}: "${decl.names.join('", "')}" ${decl.names.length > 1 ? 'are' : 'is'} never used`);
    }
  }
  if (errors.length) throw new Error([...new Set(errors)].join('\n'));

  // The text: each module without its imports and `export` words, shared
  // modules without what this plugin does not use.
  const parts = [];
  for (const mod of order) {
    const cuts = [...mod.cut];
    if (mod.shared) {
      const used = mod.decls.filter((d) => kept.has(d));
      if (!used.length) continue;
      // A left-out declaration goes with the comments and blank lines before it.
      let prevEnd = mod.decls.length ? firstDeclStart(mod) : 0;
      for (const decl of mod.decls) {
        if (!kept.has(decl)) cuts.push([prevEnd, decl.end]);
        prevEnd = decl.end;
      }
    }
    let text = applyCuts(mod.src, cuts);
    text = text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    const names = mod.shared ? ` (${mod.decls.filter((d) => kept.has(d)).flatMap((d) => d.names).join(', ')})` : '';
    parts.push(`// ── ${mod.file}${names} ${'─'.repeat(Math.max(3, 74 - mod.file.length - names.length))}\n\n${text}\n`);
  }
  const head = [
    `// ${title ? `${title}: ` : ''}built by scripts/bundle.mjs from ${rel(dirname(resolve(entry)))}/ and shared/.`,
    '// Change those modules, not this file, then run: node scripts/bundle.mjs',
    "'use strict';",
    '',
  ].join('\n');
  return { code: `${head}\n${parts.join('\n')}`, modules: order.map((m) => m.file) };
}

/** Where a module's first declaration starts, its comment included: after the module's own header comment. */
function firstDeclStart(mod) {
  const first = mod.decls[0];
  // Back up over the comments directly above it (no blank line between).
  let start = first.start;
  const comments = mod.toks.filter((t) => t.t === 'c' && t.e <= start);
  for (let c = comments.length - 1; c >= 0; c--) {
    const gap = mod.src.slice(comments[c].e, start);
    if (/\n\s*\n/.test(gap) || /\S/.test(gap)) break;
    start = comments[c].s;
  }
  return start;
}

function applyCuts(src, cuts) {
  const sorted = [...cuts].sort((a, b) => a[0] - b[0]);
  let out = '';
  let at = 0;
  for (const [s, e] of sorted) {
    if (s < at) continue;
    out += src.slice(at, s);
    at = e;
  }
  return out + src.slice(at);
}

// ── Command line ──────────────────────────────────────────────────────────

/** The plugin folders built from src/: those under plugins/ by name, drafts (unlisted) as drafts/<name>. */
export async function bundledPlugins() {
  const out = [];
  for (const [base, prefix] of [
    ['plugins', ''],
    ['drafts', 'drafts/'],
  ]) {
    const dir = join(root, base);
    let entries = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {}
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      try {
        if ((await stat(join(dir, d.name, 'src', 'main.js'))).isFile()) out.push(prefix + d.name);
      } catch {}
    }
  }
  return out.sort();
}

/** Build one plugin: { file, code, current } (current: what index.js holds now). */
export async function buildPlugin(folder) {
  const dir = folder.startsWith('drafts/') ? join(root, folder) : join(root, 'plugins', folder);
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  const { code } = await bundle(join(dir, 'src', 'main.js'), { title: manifest.name });
  const file = join(dir, manifest.entry || 'index.js');
  let current = null;
  try {
    current = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
  } catch {}
  return { file, code, current };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const wanted = args.filter((a) => !a.startsWith('--'));
  const folders = wanted.length ? wanted : await bundledPlugins();
  let stale = 0;
  for (const folder of folders) {
    try {
      const { file, code, current } = await buildPlugin(folder);
      if (check) {
        if (current !== code) {
          stale++;
          console.error(`${rel(file)} is not what plugins/${folder}/src builds: run node scripts/bundle.mjs ${folder}`);
        }
      } else if (current !== code) {
        await writeFile(file, code);
        console.log(`${rel(file)}  ${code.split('\n').length} lines`);
      } else console.log(`${rel(file)}  unchanged`);
    } catch (e) {
      stale++;
      console.error(`plugins/${folder}:\n${e.message}`);
    }
  }
  if (stale) process.exit(1);
}
