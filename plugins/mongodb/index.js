// MongoDB explorer: built by scripts/bundle.mjs from plugins/mongodb/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── plugins/mongodb/src/ejson.js ──────────────────────────────────────────────

// Documents as FilePilot gives them (canonical extended JSON: every type kept) and as people read and type them
// (mongosh syntax: { name: 'Mira', _id: ObjectId('…'), createdAt: ISODate('…'), n: NumberLong('5') }).
//
// Numbers typed: 418 is an Int32 (an Int64 when too big), 418.0 or 4.18 a Double, NumberLong('…') an Int64,
// NumberDecimal('…') a Decimal128. So a document shown and saved again keeps its types.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The BSON type of a value: ObjectId, String, Int32, Int64, Double, Decimal128, Date, Boolean, Null, Object, Array, Binary, UUID, Timestamp, Regex… */
function typeOf(v) {
  if (v === null || v === undefined) return 'Null';
  if (typeof v === 'boolean') return 'Boolean';
  if (typeof v === 'string') return 'String';
  if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) <= 2147483647 ? 'Int32' : 'Double';
  if (Array.isArray(v)) return 'Array';
  if (!isObj(v)) return 'String';
  const k = Object.keys(v);
  if (k.length === 1 || (k.length === 2 && '$binary' in v)) {
    if ('$oid' in v) return 'ObjectId';
    if ('$date' in v) return 'Date';
    if ('$numberInt' in v) return 'Int32';
    if ('$numberLong' in v) return 'Int64';
    if ('$numberDouble' in v) return 'Double';
    if ('$numberDecimal' in v) return 'Decimal128';
    if ('$binary' in v) return String((v.$binary && v.$binary.subType) || '') === '04' ? 'UUID' : 'Binary';
    if ('$timestamp' in v) return 'Timestamp';
    if ('$regularExpression' in v) return 'Regex';
    if ('$minKey' in v) return 'MinKey';
    if ('$maxKey' in v) return 'MaxKey';
    if ('$undefined' in v) return 'Undefined';
    if ('$symbol' in v) return 'Symbol';
    if ('$code' in v) return 'Code';
  }
  return 'Object';
}

/** Milliseconds of a { $date } (canonical { $numberLong } or relaxed ISO text / number). */
function dateMs(v) {
  const d = v && v.$date;
  if (isObj(d) && '$numberLong' in d) return Number(d.$numberLong);
  if (typeof d === 'number') return d;
  return Date.parse(String(d));
}

/** "2026-12-24T18:02:11.000+00:00", as MongoDB's tools show a date. */
function isoOf(v) {
  const ms = dateMs(v);
  if (!Number.isFinite(ms)) return String(v && v.$date);
  return new Date(ms).toISOString().replace('Z', '+00:00');
}

const hex = (b64) => {
  try {
    const bin = atob(String(b64));
    return Array.from(bin, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
};
const b64 = (hexText) => btoa(String(hexText).replace(/[^0-9a-f]/gi, '').replace(/../g, (h) => String.fromCharCode(parseInt(h, 16))));
const uuidText = (v) => hex(v.$binary.base64).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** A number's text as typed back: Doubles always with a point (418.0), so they stay Doubles. */
function doubleText(n) {
  const s = String(n);
  if (s === 'NaN' || s === 'Infinity' || s === '-Infinity') return s;
  return /[.eE]/.test(s) ? s : `${s}.0`;
}

function numOf(v, key) {
  return String(v[key]);
}

/** A value's short text, as a document view shows it (strings in quotes; objects and arrays by their size). */
function show(v) {
  switch (typeOf(v)) {
    case 'String':
      return `'${String(v)}'`;
    case 'Null':
      return 'null';
    case 'Boolean':
      return String(v);
    case 'Int32':
      return typeof v === 'number' ? String(v) : numOf(v, '$numberInt');
    case 'Int64':
      return numOf(v, '$numberLong');
    case 'Double':
      return typeof v === 'number' ? String(v) : numOf(v, '$numberDouble');
    case 'Decimal128':
      return numOf(v, '$numberDecimal');
    case 'ObjectId':
      return `ObjectId('${v.$oid}')`;
    case 'Date':
      return isoOf(v);
    case 'UUID':
      return `UUID('${uuidText(v)}')`;
    case 'Binary':
      return `Binary.createFromBase64('${v.$binary.base64}', ${parseInt(v.$binary.subType, 16) || 0})`;
    case 'Timestamp':
      return `Timestamp({ t: ${v.$timestamp.t}, i: ${v.$timestamp.i} })`;
    case 'Regex':
      return `/${v.$regularExpression.pattern}/${v.$regularExpression.options || ''}`;
    case 'Array':
      return `Array (${v.length})`;
    case 'Object':
      return 'Object';
    default:
      return JSON.stringify(v);
  }
}

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const keyText = (k) => (IDENT.test(k) ? k : JSON.stringify(k));

/** A value in mongosh syntax, to read or edit (parseShell reads it back with the same types). */
function shellOf(v, indent = '', step = '  ') {
  const t = typeOf(v);
  const inner = indent + step;
  switch (t) {
    case 'String':
      return JSON.stringify(v);
    case 'Null':
      return 'null';
    case 'Boolean':
      return String(v);
    case 'Int32':
      return typeof v === 'number' ? String(v) : numOf(v, '$numberInt');
    case 'Double':
      return doubleText(typeof v === 'number' ? v : Number(numOf(v, '$numberDouble')));
    case 'Int64':
      return `NumberLong('${numOf(v, '$numberLong')}')`;
    case 'Decimal128':
      return `NumberDecimal('${numOf(v, '$numberDecimal')}')`;
    case 'ObjectId':
      return `ObjectId('${v.$oid}')`;
    case 'Date':
      return `ISODate('${isoOf(v).replace('+00:00', 'Z')}')`;
    case 'UUID':
      return `UUID('${uuidText(v)}')`;
    case 'Binary':
      return `BinData(${parseInt(v.$binary.subType, 16) || 0}, '${v.$binary.base64}')`;
    case 'Timestamp':
      return `Timestamp(${v.$timestamp.t}, ${v.$timestamp.i})`;
    case 'Regex':
      return `RegExp(${JSON.stringify(v.$regularExpression.pattern)}, ${JSON.stringify(v.$regularExpression.options || '')})`;
    case 'MinKey':
      return 'MinKey()';
    case 'MaxKey':
      return 'MaxKey()';
    case 'Array':
      if (!v.length) return '[]';
      return `[\n${v.map((x) => inner + shellOf(x, inner, step)).join(',\n')}\n${indent}]`;
    case 'Object': {
      const keys = Object.keys(v);
      if (!keys.length) return '{}';
      return `{\n${keys.map((k) => `${inner}${keyText(k)}: ${shellOf(v[k], inner, step)}`).join(',\n')}\n${indent}}`;
    }
    default:
      return JSON.stringify(v);
  }
}

/** One line of mongosh syntax (for filters and short values). */
function shellLine(v) {
  return shellOf(v, '', '')
    .replace(/\n/g, ' ')
    .replace(/\{ /g, '{ ')
    .replace(/\s+/g, ' ')
    .replace(/\{ (?=\})/g, '{')
    .replace(/\[ (?=\])/g, '[');
}

// ── Reading mongosh syntax ──

class ParseError extends Error {}

/** Where a character is, as "line 2, column 7". */
function where(text, i) {
  const before = text.slice(0, i);
  const line = before.split('\n').length;
  return `line ${line}, column ${i - before.lastIndexOf('\n')}`;
}

const int32 = (n) => ({ $numberInt: String(n) });

/** A number typed: Int32, Int64 (whole and too big), or Double (a point or an exponent). */
function numberValue(raw) {
  if (/^-?\d+$/.test(raw)) {
    const big = BigInt(raw);
    if (big >= -2147483648n && big <= 2147483647n) return int32(raw.replace(/^(-?)0+(?=\d)/, '$1'));
    return { $numberLong: big.toString() };
  }
  const n = Number(raw);
  if (Number.isNaN(n)) throw new ParseError(`${raw} is not a number`);
  return { $numberDouble: Number.isFinite(n) ? String(n) : String(n) };
}

function dateValue(arg, text, at) {
  if (arg === undefined) return { $date: { $numberLong: String(Date.now()) } };
  const ms = typeof arg === 'number' ? arg : Date.parse(String(arg));
  if (!Number.isFinite(ms)) throw new ParseError(`Not a date: ${String(arg)} (${where(text, at)})`);
  return { $date: { $numberLong: String(ms) } };
}

/**
 * mongosh syntax (or JSON, or canonical / relaxed extended JSON) to canonical extended JSON. Comments, single and
 * double quotes, keys without quotes, trailing commas; ObjectId, ISODate / new Date, NumberInt, NumberLong, Long,
 * NumberDecimal, Decimal128, UUID, BinData, Timestamp, RegExp and /regex/, MinKey, MaxKey.
 */
function parseShell(text) {
  const src = String(text);
  let i = 0;
  const fail = (what) => {
    throw new ParseError(`${what} (${where(src, i)})`);
  };
  const space = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src.startsWith('//', i)) {
        while (i < src.length && src[i] !== '\n') i++;
      } else if (src.startsWith('/*', i)) {
        const end = src.indexOf('*/', i + 2);
        i = end < 0 ? src.length : end + 2;
      } else return;
    }
  };
  const string = () => {
    const q = src[i++];
    let out = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') {
        const c = src[++i];
        const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };
        if (c === 'u') {
          out += String.fromCharCode(parseInt(src.slice(i + 1, i + 5), 16));
          i += 5;
          continue;
        }
        out += map[c] !== undefined ? map[c] : c;
        i++;
      } else out += src[i++];
    }
    if (src[i] !== q) fail('A text is not closed');
    i++;
    return out;
  };
  const ident = () => {
    const m = /^[A-Za-z_$][A-Za-z0-9_$.]*/.exec(src.slice(i));
    if (!m) fail(`Unexpected ${JSON.stringify(src[i] || 'end')}`);
    i += m[0].length;
    return m[0];
  };
  const args = () => {
    space();
    if (src[i] !== '(') fail('Expected (');
    i++;
    const list = [];
    space();
    while (src[i] !== ')') {
      list.push(raw());
      space();
      if (src[i] === ',') {
        i++;
        space();
      } else if (src[i] !== ')') fail('Expected , or )');
    }
    i++;
    return list;
  };
  // A literal as it is typed (numbers as their text), for the calls that take one.
  const raw = () => {
    space();
    const c = src[i];
    if (c === '"' || c === "'") return string();
    const m = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(src.slice(i));
    if (m) {
      i += m[0].length;
      return Number(m[0]);
    }
    return value();
  };
  const call = (name, at) => {
    const a = args();
    const s = (x) => String(x === undefined ? '' : x);
    switch (name) {
      case 'ObjectId':
      case 'ObjectID': {
        if (a[0] === undefined) fail('ObjectId needs its 24 hexadecimal digits');
        if (!/^[0-9a-fA-F]{24}$/.test(s(a[0]))) fail(`Not an ObjectId: ${s(a[0])} (24 hexadecimal digits)`);
        return { $oid: s(a[0]).toLowerCase() };
      }
      case 'ISODate':
      case 'Date':
        return dateValue(a[0], src, at);
      case 'NumberInt':
      case 'Int32': {
        const n = Number(a[0]);
        if (!Number.isInteger(n) || Math.abs(n) > 2147483647) fail(`Not an Int32: ${s(a[0])}`);
        return int32(n);
      }
      case 'NumberLong':
      case 'Long': {
        if (!/^-?\d+$/.test(s(a[0]).trim())) fail(`Not a whole number: ${s(a[0])}`);
        return { $numberLong: BigInt(s(a[0]).trim()).toString() };
      }
      case 'NumberDecimal':
      case 'Decimal128': {
        if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$|^(NaN|-?Infinity)$/.test(s(a[0]).trim())) fail(`Not a decimal number: ${s(a[0])}`);
        return { $numberDecimal: s(a[0]).trim() };
      }
      case 'Double':
        return { $numberDouble: String(Number(a[0])) };
      case 'UUID': {
        const h = s(a[0]).replace(/-/g, '');
        if (!/^[0-9a-fA-F]{32}$/.test(h)) fail(`Not a UUID: ${s(a[0])}`);
        return { $binary: { base64: b64(h), subType: '04' } };
      }
      case 'BinData':
        return { $binary: { base64: s(a[1]), subType: Number(a[0]).toString(16).padStart(2, '0') } };
      case 'Timestamp': {
        if (a[0] && typeof a[0] === 'object') return { $timestamp: { t: Number(a[0].t && (a[0].t.$numberInt || a[0].t)), i: Number(a[0].i && (a[0].i.$numberInt || a[0].i)) } };
        return { $timestamp: { t: Number(a[0]), i: Number(a[1] || 0) } };
      }
      case 'RegExp':
        return { $regularExpression: { pattern: s(a[0]), options: s(a[1]) } };
      case 'MinKey':
        return { $minKey: 1 };
      case 'MaxKey':
        return { $maxKey: 1 };
      default:
        throw new ParseError(`${name}(…) is not something FilePilot reads (${where(src, at)})`);
    }
  };
  const value = () => {
    space();
    if (i >= src.length) fail('The text ends too soon: a value is missing');
    const c = src[i];
    if (c === '{') {
      i++;
      const out = {};
      space();
      while (src[i] !== '}') {
        if (i >= src.length) fail('The text ends too soon: } is missing');
        const k = src[i] === '"' || src[i] === "'" ? string() : ident();
        space();
        if (src[i] !== ':') fail(`Expected : after ${k}`);
        i++;
        out[k] = value();
        space();
        if (src[i] === ',') {
          i++;
          space();
        } else if (src[i] !== '}') fail('Expected , or }');
      }
      i++;
      return out;
    }
    if (c === '[') {
      i++;
      const out = [];
      space();
      while (src[i] !== ']') {
        if (i >= src.length) fail('The text ends too soon: ] is missing');
        out.push(value());
        space();
        if (src[i] === ',') {
          i++;
          space();
        } else if (src[i] !== ']') fail('Expected , or ]');
      }
      i++;
      return out;
    }
    if (c === '"' || c === "'") return string();
    if (c === '/') {
      // A regular expression: /pattern/flags.
      let j = i + 1;
      let pattern = '';
      while (j < src.length && src[j] !== '/') {
        if (src[j] === '\\') pattern += src[j++];
        pattern += src[j++];
      }
      if (src[j] !== '/') fail('A regular expression is not closed: /');
      const flags = /^[a-z]*/.exec(src.slice(j + 1))[0];
      i = j + 1 + flags.length;
      return { $regularExpression: { pattern, options: flags.split('').sort().join('') } };
    }
    const num = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      return numberValue(num[0].replace(/^\+/, ''));
    }
    const at = i;
    let name = ident();
    if (name === 'new') {
      space();
      name = ident();
      if (name === 'Date' && src.slice(i).trimStart().startsWith('(')) return call('Date', at);
    }
    switch (name) {
      case 'true':
        return true;
      case 'false':
        return false;
      case 'null':
      case 'undefined':
        return null;
      case 'NaN':
        return { $numberDouble: 'NaN' };
      case 'Infinity':
        return { $numberDouble: 'Infinity' };
      default:
        return call(name, at);
    }
  };
  try {
    space();
    if (i >= src.length) throw new ParseError('Nothing typed');
    const v = value();
    space();
    if (i < src.length) fail(`Unexpected ${JSON.stringify(src.slice(i, i + 12))} after the value`);
    return v;
  } catch (e) {
    if (e instanceof ParseError) throw new Error(e.message);
    throw e;
  }
}

/** A filter, sort or projection as typed: empty is {}; it must be an object. */
function parseQuery(text, what = 'The filter') {
  const t = String(text || '').trim();
  if (!t) return {};
  let v;
  try {
    v = parseShell(t);
  } catch (e) {
    throw new Error(`${what}: ${e.message}`);
  }
  if (!isObj(v)) throw new Error(`${what} must be an object: { … }`);
  return v;
}

/** The same value? (canonical JSON compared as text, keys in order: MongoDB compares documents with their order). */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What changed between a document read and the one to save, field by field (top level): [{ key, kind:
 * 'chg' | 'add' | 'rem', from, to }]. _id never changes.
 */
function changesOf(before, after) {
  const out = [];
  for (const k of Object.keys(before)) {
    if (k === '_id') continue;
    if (!(k in after)) out.push({ key: k, kind: 'rem', from: before[k] });
    else if (!same(before[k], after[k])) out.push({ key: k, kind: 'chg', from: before[k], to: after[k] });
  }
  for (const k of Object.keys(after)) if (!(k in before) && k !== '_id') out.push({ key: k, kind: 'add', to: after[k] });
  return out;
}

/**
 * The update that saves `after` over `before`, only if the document is still as it was read: the filter holds
 * its _id and the old value of each field changed (missing for a field added); matched 0 means someone changed
 * it meanwhile. null when nothing changed.
 */
function updateFor(before, after) {
  if (!('_id' in before)) throw new Error('This document has no _id: it cannot be changed by itself');
  if ('_id' in after && !same(before._id, after._id)) throw new Error('The _id of a document cannot change (insert a copy instead)');
  const changes = changesOf(before, after);
  if (!changes.length) return null;
  const filter = { _id: before._id };
  const $set = {};
  const $unset = {};
  for (const c of changes) {
    filter[c.key] = c.kind === 'add' ? { $exists: false } : c.from;
    if (c.kind === 'rem') $unset[c.key] = '';
    else $set[c.key] = c.to;
  }
  // Keys starting with $ or holding dots cannot be compared or set by name: save those by replacing the document.
  if (changes.some((c) => c.key.startsWith('$') || c.key.includes('.'))) return { filter: { _id: before._id }, replacement: { ...after, _id: before._id }, changes };
  const update = {};
  if (Object.keys($set).length) update.$set = $set;
  if (Object.keys($unset).length) update.$unset = $unset;
  return { filter, update, changes };
}

/** A value from the type picked and the text typed (the inline editor and the table). */
function valueAs(type, text) {
  const t = String(text);
  switch (type) {
    case 'String':
      return t;
    case 'Int32': {
      if (!/^-?\d+$/.test(t.trim()) || Math.abs(Number(t)) > 2147483647) throw new Error(`Not an Int32: ${t}`);
      return int32(Number(t.trim()));
    }
    case 'Int64':
      if (!/^-?\d+$/.test(t.trim())) throw new Error(`Not a whole number: ${t}`);
      return { $numberLong: BigInt(t.trim()).toString() };
    case 'Double': {
      const n = Number(t.trim());
      if (t.trim() === '' || Number.isNaN(n)) throw new Error(`Not a number: ${t}`);
      return { $numberDouble: String(n) };
    }
    case 'Decimal128':
      if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t.trim())) throw new Error(`Not a decimal number: ${t}`);
      return { $numberDecimal: t.trim() };
    case 'Boolean':
      if (!/^(true|false)$/i.test(t.trim())) throw new Error('true or false');
      return /^true$/i.test(t.trim());
    case 'Null':
      return null;
    case 'Date': {
      const ms = Date.parse(t.trim().replace(/^ISODate\(['"](.*)['"]\)$/, '$1'));
      if (!Number.isFinite(ms)) throw new Error(`Not a date: ${t} (e.g. 2026-12-24T18:02:11Z)`);
      return { $date: { $numberLong: String(ms) } };
    }
    case 'ObjectId': {
      const h = t.trim().replace(/^ObjectId\(['"](.*)['"]\)$/, '$1');
      if (!/^[0-9a-fA-F]{24}$/.test(h)) throw new Error(`Not an ObjectId: ${t}`);
      return { $oid: h.toLowerCase() };
    }
    default:
      // Objects, arrays and the rest: typed in mongosh syntax.
      return parseShell(t);
  }
}

/** The text an inline editor shows for a value of its type (valueAs reads it back). */
function editText(v) {
  switch (typeOf(v)) {
    case 'String':
      return String(v);
    case 'Null':
      return '';
    case 'Date':
      return isoOf(v).replace('+00:00', 'Z');
    case 'ObjectId':
      return v.$oid;
    case 'Int32':
    case 'Int64':
    case 'Double':
    case 'Decimal128':
    case 'Boolean':
      return show(v);
    default:
      return shellOf(v);
  }
}

/** Types offered in the inline editor's list. */
const EDIT_TYPES = ['String', 'Int32', 'Int64', 'Double', 'Decimal128', 'Boolean', 'Date', 'ObjectId', 'Object', 'Array', 'Null'];

/** A value's text in a table cell (one line). */
function cellText(v) {
  const t = typeOf(v);
  if (t === 'Object') return `{} ${Object.keys(v).length} field${Object.keys(v).length === 1 ? '' : 's'}`;
  if (t === 'Array') return `[] ${v.length} element${v.length === 1 ? '' : 's'}`;
  if (t === 'String') return String(v);
  if (t === 'Date') return isoOf(v).replace('.000+00:00', '').replace('+00:00', '');
  if (t === 'ObjectId') return v.$oid;
  return show(v);
}

/** A value at a dotted path ("customer.name"); undefined when not there. */
function at(doc, path) {
  let cur = doc;
  for (const p of String(path).split('.')) {
    if (!isObj(cur) && !Array.isArray(cur)) return undefined;
    cur = cur[p];
  }
  return cur;
}

// ── plugins/mongodb/src/schema.js ─────────────────────────────────────────────

// The Schema tab: what a sample of documents holds, field by field; validation rules made from it.

const numberOf = (v) => {
  const t = typeOf(v);
  if (typeof v === 'number') return v;
  if (t === 'Int32') return Number(v.$numberInt);
  if (t === 'Int64') return Number(v.$numberLong);
  if (t === 'Double') return Number(v.$numberDouble);
  if (t === 'Decimal128') return Number(v.$numberDecimal);
  return NaN;
};

/**
 * Fields of a sample (top level and one level into objects): [{ path, depth, count, types: [[type, share]],
 * missing, values?: [[text, share]] (few kinds of text), range?: { min, max, buckets: [[label, count]] }, dates? }].
 */
function analyze(docs) {
  const n = docs.length;
  const fields = new Map();
  const seen = (path, depth, v) => {
    let f = fields.get(path);
    if (!f) fields.set(path, (f = { path, depth, count: 0, types: new Map(), texts: new Map(), nums: [], dates: [] }));
    f.count++;
    const t = typeOf(v);
    f.types.set(t, (f.types.get(t) || 0) + 1);
    if (t === 'String' && f.texts.size <= 40) f.texts.set(v, (f.texts.get(v) || 0) + 1);
    if (t === 'Boolean') f.texts.set(String(v), (f.texts.get(String(v)) || 0) + 1);
    const num = numberOf(v);
    if (Number.isFinite(num)) f.nums.push(num);
    if (t === 'Date') f.dates.push(dateMs(v));
    if (t === 'Object' && depth === 0) for (const [k, sub] of Object.entries(v)) seen(`${path}.${k}`, 1, sub);
  };
  for (const d of docs) for (const [k, v] of Object.entries(d)) seen(k, 0, v);
  const out = [];
  for (const f of fields.values()) {
    const parentCount = f.depth ? (fields.get(f.path.slice(0, f.path.lastIndexOf('.'))) || { count: n }).count : n;
    const types = [...f.types.entries()].sort((a, b) => b[1] - a[1]).map(([t, c]) => [t, c / parentCount]);
    const missing = Math.max(0, parentCount - f.count) / (parentCount || 1);
    const field = { path: f.path, depth: f.depth, count: f.count, types, missing };
    const textCount = [...f.texts.values()].reduce((a, b) => a + b, 0);
    if (f.texts.size && f.texts.size <= 12 && textCount === f.count) field.values = [...f.texts.entries()].sort((a, b) => b[1] - a[1]).map(([v, c]) => [v, c / f.count]);
    else if (f.texts.size > 12) field.distinct = f.texts.size > 40 ? `more than 40 different values` : `${f.texts.size} different values`;
    if (f.nums.length >= 2 && f.nums.length === f.count) field.range = buckets(f.nums);
    if (f.dates.length) field.dates = { from: Math.min(...f.dates), to: Math.max(...f.dates) };
    out.push(field);
  }
  // Each nested field after its parent.
  return out.sort((a, b) => {
    const top = (p) => p.split('.')[0];
    const order = (p) => [...fields.keys()].indexOf(top(p));
    return order(a.path) - order(b.path) || a.depth - b.depth;
  });
}

/** Numbers in about 6 even ranges: { min, max, buckets: [[label, count]] }. */
function buckets(nums) {
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (min === max) return { min, max, buckets: [[String(min), nums.length]] };
  const k = Math.min(6, new Set(nums).size);
  const raw = (max - min) / k;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const start = Math.floor(min / step) * step;
  const count = Math.ceil((max - start) / step) || 1;
  const out = Array.from({ length: count }, (_, i) => [`${fmt(start + i * step)}–${fmt(start + (i + 1) * step)}`, 0]);
  for (const v of nums) out[Math.min(count - 1, Math.floor((v - start) / step))][1]++;
  return { min, max, buckets: out };
}

const fmt = (x) => (Math.abs(x) >= 1000 ? `${+(x / 1000).toFixed(1)}k` : String(+x.toFixed(2)));

const BSON_TYPE = { String: 'string', Int32: 'int', Int64: 'long', Double: 'double', Decimal128: 'decimal', Boolean: 'bool', Date: 'date', ObjectId: 'objectId', Object: 'object', Array: 'array', Null: 'null', Binary: 'binData', UUID: 'binData', Timestamp: 'timestamp', Regex: 'regex' };

/**
 * Validation rules ($jsonSchema) from an analysis: each top-level field with the types seen; fields in every
 * document required; a text field with few values limited to them.
 */
function jsonSchemaOf(fields) {
  const properties = {};
  const required = [];
  for (const f of fields.filter((x) => x.depth === 0)) {
    const types = [...new Set(f.types.map(([t]) => BSON_TYPE[t]).filter(Boolean))];
    const p = { bsonType: types.length === 1 ? types[0] : types };
    if (f.values && f.missing === 0 && f.types.length === 1 && f.types[0][0] === 'String' && f.values.length >= 2 && f.values.length <= 8) p.enum = f.values.map(([v]) => v);
    properties[f.path] = p;
    if (f.missing === 0 && f.path !== '_id') required.push(f.path);
  }
  return { $jsonSchema: { bsonType: 'object', ...(required.length ? { required } : {}), properties } };
}

// ── plugins/mongodb/src/code.js ───────────────────────────────────────────────

// "Export to language": a query or pipeline as code for mongosh, Node.js and Python.

/** A value as Python (pymongo / bson). */
function py(v, indent = '') {
  const inner = `${indent}    `;
  const t = typeOf(v);
  switch (t) {
    case 'String':
      return JSON.stringify(v);
    case 'Null':
      return 'None';
    case 'Boolean':
      return v ? 'True' : 'False';
    case 'Int32':
      return typeof v === 'number' ? String(v) : v.$numberInt;
    case 'Int64':
      return `Int64(${v.$numberLong})`;
    case 'Double': {
      const s = typeof v === 'number' ? String(v) : v.$numberDouble;
      return /[.eE]/.test(s) ? s : `${s}.0`;
    }
    case 'Decimal128':
      return `Decimal128(${JSON.stringify(v.$numberDecimal)})`;
    case 'ObjectId':
      return `ObjectId(${JSON.stringify(v.$oid)})`;
    case 'Date': {
      const ms = Number(v.$date && v.$date.$numberLong !== undefined ? v.$date.$numberLong : Date.parse(v.$date));
      return `datetime.fromisoformat(${JSON.stringify(new Date(ms).toISOString().replace('Z', '+00:00'))})`;
    }
    case 'Regex':
      return `Regex(${JSON.stringify(v.$regularExpression.pattern)}, ${JSON.stringify(v.$regularExpression.options || '')})`;
    case 'Array':
      return v.length ? `[\n${v.map((x) => inner + py(x, inner)).join(',\n')}\n${indent}]` : '[]';
    case 'Object': {
      const keys = Object.keys(v);
      return keys.length ? `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${py(v[k], inner)}`).join(',\n')}\n${indent}}` : '{}';
    }
    default:
      return JSON.stringify(v);
  }
}

/** A value as JavaScript for the Node.js driver (new ObjectId(…), new Date(…), Long, Decimal128). */
function js(v, indent = '') {
  return shellOf(v, indent)
    .replace(/ObjectId\('([0-9a-f]{24})'\)/g, "new ObjectId('$1')")
    .replace(/ISODate\('([^']*)'\)/g, "new Date('$1')")
    .replace(/NumberLong\('(-?\d+)'\)/g, "Long.fromString('$1')")
    .replace(/NumberDecimal\('([^']*)'\)/g, "Decimal128.fromString('$1')");
}

/** A pipeline (or, with `find`, a filter and options) of db.collection as code in `lang`: shell, node or python. */
function codeOf(lang, db, coll, { pipeline, filter, sort, projection, limit } = {}) {
  const isFind = !pipeline;
  if (lang === 'python') {
    const uses = new Set();
    const body = isFind ? py(filter || {}) : py(pipeline);
    if (/ObjectId\(/.test(body)) uses.add('ObjectId');
    if (/Int64\(/.test(body)) uses.add('Int64');
    if (/Decimal128\(/.test(body)) uses.add('Decimal128');
    if (/Regex\(/.test(body)) uses.add('Regex');
    const head = [`from pymongo import MongoClient`, uses.size ? `from bson import ${[...uses].sort().join(', ')}` : '', /datetime\./.test(body) ? 'from datetime import datetime' : ''].filter(Boolean).join('\n');
    const call = isFind
      ? `client[${JSON.stringify(db)}][${JSON.stringify(coll)}].find(\n    ${body.replace(/\n/g, '\n    ')}${projection ? `,\n    ${py(projection).replace(/\n/g, '\n    ')}` : ''}\n)${sort ? `.sort([${Object.entries(sort).map(([k, v]) => `(${JSON.stringify(k)}, ${py(v)})`).join(', ')}])` : ''}${limit ? `.limit(${limit})` : ''}`
      : `client[${JSON.stringify(db)}][${JSON.stringify(coll)}].aggregate(${body})`;
    return `${head}\n\nclient = MongoClient("mongodb://…")  # your connection string\nresult = ${call}\n`;
  }
  if (lang === 'node') {
    const body = isFind ? js(filter || {}) : js(pipeline);
    const uses = ['MongoClient', /new ObjectId/.test(body) && 'ObjectId', /Long\./.test(body) && 'Long', /Decimal128\./.test(body) && 'Decimal128'].filter(Boolean);
    const call = isFind ? `.find(${body}${projection ? `, { projection: ${js(projection)} }` : ''})${sort ? `.sort(${js(sort)})` : ''}${limit ? `.limit(${limit})` : ''}` : `.aggregate(${body})`;
    return `import { ${uses.join(', ')} } from 'mongodb';\n\nconst client = new MongoClient('mongodb://…'); // your connection string\nconst result = await client.db(${JSON.stringify(db)}).collection(${JSON.stringify(coll)})${call}.toArray();\n`;
  }
  const target = /^[A-Za-z_$][\w$]*$/.test(coll) ? `db.${coll}` : `db.getCollection(${JSON.stringify(coll)})`;
  const use = `use(${JSON.stringify(db)});\n`;
  if (isFind) return `${use}${target}.find(${shellOf(filter || {})}${projection ? `, ${shellOf(projection)}` : ''})${sort ? `.sort(${shellOf(sort)})` : ''}${limit ? `.limit(${limit})` : ''};\n`;
  return `${use}${target}.aggregate(${shellOf(pipeline)});\n`;
}

// ── plugins/mongodb/src/saved.js ──────────────────────────────────────────────

// Saved connections: the list in the side panel, kept in the settings; passwords as secrets (pw-<id>), never in
// the settings or the connection string kept.

/** @type {Array<any> | null} */
let saved = null;

async function connections() {
  if (saved) return saved;
  try {
    const v = JSON.parse((await FilePilotAPI.getSetting('connections')) || '[]');
    saved = Array.isArray(v) ? v : [];
  } catch {
    saved = [];
  }
  return saved;
}

async function store() {
  await FilePilotAPI.saveSetting('connections', JSON.stringify(saved || []));
}

const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A connection string without its password, and the password: mongodb://user:pw@host → { uri: mongodb://user@host, password: pw }.
 * The password is %-decoded, as the driver reads it.
 */
function splitUri(uri) {
  const text = String(uri || '').trim();
  const m = /^(mongodb(?:\+srv)?:\/\/)([^@/]*)@(.*)$/i.exec(text);
  if (!m) return { uri: text, password: undefined };
  const colon = m[2].indexOf(':');
  if (colon < 0) return { uri: text, password: undefined };
  let password = m[2].slice(colon + 1);
  try {
    password = decodeURIComponent(password);
  } catch {
    // Kept as written.
  }
  return { uri: `${m[1]}${m[2].slice(0, colon)}@${m[3]}`, password };
}

/** What a connection string says, for the form: its user, hosts, database, and whether it is Atlas. */
function uriParts(uri) {
  const m = /^mongodb(\+srv)?:\/\/(?:([^@/:]*)(?::[^@/]*)?@)?([^/?]*)\/?([^?]*)\??(.*)$/i.exec(String(uri || '').trim());
  if (!m) return null;
  let user = m[2] || '';
  try {
    user = decodeURIComponent(user);
  } catch {
    // Kept as written.
  }
  const params = Object.fromEntries(
    m[5]
      .split('&')
      .filter(Boolean)
      .map((p) => p.split('=').map((x) => decodeURIComponent(x || ''))),
  );
  return { srv: !!m[1], user, hosts: m[3].split(',').filter(Boolean), database: m[4] || '', params, atlas: /\.mongodb\.net$/i.test(m[3].split(',')[0] || '') };
}

/** The name a connection is shown by when none was given. */
function defaultName(e) {
  if (e.uri) {
    const p = uriParts(e.uri);
    if (p && p.hosts[0]) return p.atlas ? p.hosts[0].split('.')[0] : p.hosts[0];
  }
  return e.host ? `${e.host}${e.port ? `:${e.port}` : ''}` : 'MongoDB';
}

/** Save a connection (the same one again: updated); `password` given only when typed. */
async function addConnection(e, password) {
  const list = await connections();
  const same = e.id ? list.find((x) => x.id === e.id) : list.find((x) => (x.uri || '') === (e.uri || '') && (x.host || '') === (e.host || '') && Number(x.port || 0) === Number(e.port || 0) && (x.via || null) === (e.via || null) && (x.user || '') === (e.user || ''));
  const entry = same ? Object.assign(same, e, { id: same.id }) : { ...e, id: newId() };
  if (!same) list.unshift(entry);
  if (password !== undefined && password !== null) {
    await FilePilotAPI.saveSecret(`pw-${entry.id}`, String(password));
    entry.hasPassword = String(password) !== '';
  }
  await store();
  return entry;
}

async function removeConnection(id) {
  const list = await connections();
  saved = list.filter((x) => x.id !== id);
  await FilePilotAPI.saveSecret(`pw-${id}`, '');
  await store();
}

/** A saved connection by its name or id (workflow steps name it). */
async function byName(name) {
  const list = await connections();
  const n = String(name || '').trim().toLowerCase();
  if (!n) throw new Error('Name the connection, as it is saved in MongoDB explorer');
  const e = list.find((x) => x.id === name) || list.find((x) => String(x.name || '').toLowerCase() === n);
  if (!e) throw new Error(`No connection named “${name}” in MongoDB explorer. Saved: ${list.map((x) => x.name).join(', ') || 'none yet'}`);
  return e;
}

/** What FilePilotAPI.mongo.open gets for a saved connection. */
function specOf(e) {
  return {
    uri: e.uri || undefined,
    host: e.uri ? undefined : e.host || (e.via ? '127.0.0.1' : undefined),
    port: e.uri ? undefined : e.port || undefined,
    user: e.uri ? undefined : e.user || undefined,
    authSource: e.authSource || undefined,
    secret: e.hasPassword ? `pw-${e.id}` : undefined,
    tls: e.tls || undefined,
    via: e.via || undefined,
    readOnly: e.readOnly || undefined,
    production: e.production || undefined,
  };
}

// ── plugins/mongodb/src/config.js ─────────────────────────────────────────────

// MongoDB addresses in sites' settings files (.env and the like).

const KEYS = /^(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/;

/** The mongodb:// and mongodb+srv:// addresses a settings file holds: [{ key, uri }]. */
function findUris(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = KEYS.exec(line.trim());
    let v = m ? m[2].trim() : '';
    if (!m) {
      // JSON and YAML: "url": "mongodb://…", url: mongodb://…
      const j = /["']?([A-Za-z_][\w.]*)["']?\s*[:=]\s*["']?(mongodb(?:\+srv)?:\/\/[^"'\s,]+)/.exec(line);
      if (j) out.push({ key: j[1], uri: j[2] });
      continue;
    }
    // A quoted value (a comment may follow), or a bare one (a comment after a space).
    const quoted = /^(["'])(.*?)\1/.exec(v);
    v = quoted ? quoted[2] : v.replace(/\s+#.*$/, '');
    if (/^mongodb(\+srv)?:\/\//i.test(v)) out.push({ key: m[1], uri: v });
  }
  return out;
}

/** Only this computer (or the server itself) can reach it: 127.0.0.1, localhost, ::1. */
const isLocalHost = (h) => /^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/i.test(String(h || '').replace(/:\d+$/, ''));

// ── shared/html.js (esc) ──────────────────────────────────────────────────────

// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ── shared/format.js (plural, size) ───────────────────────────────────────────

// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

/** A file's size: "640 bytes", "12 KB", "3.4 MB", "2.1 GB". */
const size = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

// ── plugins/mongodb/src/open.js ───────────────────────────────────────────────

// Open connections: one each, opened when first needed and again when FilePilot lost it.

/** id → { handle, info } */
const opened = new Map();
const opening = new Map();

/** FilePilot's MongoDB, or a clear word that this FilePilot has none. */
function api() {
  if (typeof FilePilotAPI === 'undefined' || !FilePilotAPI.mongo) throw new Error('MongoDB explorer needs FilePilot 0.9.1 or later: update FilePilot');
  return FilePilotAPI.mongo;
}

async function connect(e, spec) {
  const have = opened.get(e.id);
  if (have) return have;
  if (opening.has(e.id)) return opening.get(e.id);
  const p = (async () => {
    const info = await api().open(spec);
    const o = { handle: info.handle, info };
    opened.set(e.id, o);
    return o;
  })();
  opening.set(e.id, p);
  try {
    return await p;
  } finally {
    opening.delete(e.id);
  }
}

/** Run `fn(handle)` on a saved connection; one FilePilot closed (a restart, a sleep) is opened again, once. */
async function withConn(e, spec, fn) {
  let o = await connect(e, spec);
  try {
    return await fn(o.handle, o.info);
  } catch (err) {
    if (!/not open/i.test(String(err && err.message))) throw err;
    opened.delete(e.id);
    o = await connect(e, spec);
    return fn(o.handle, o.info);
  }
}

async function letGo(id) {
  const o = opened.get(id);
  opened.delete(id);
  if (o) await api().close(o.handle).catch(() => {});
}

// ── plugins/mongodb/src/workspace.js ──────────────────────────────────────────

// The explorer tab's workspace: one per saved connection, with its databases, collections and the tabs open.

/** conn id → workspace */
const workspaces = new Map();

const PAGE = 20;

function wsOf(id) {
  if (!workspaces.has(id)) workspaces.set(id, { id, dbs: null, error: null, expanded: {}, colls: {}, tabs: [], active: null, note: null, seq: 0 });
  return workspaces.get(id);
}

async function entryOf(id) {
  return (await connections()).find((x) => x.id === id) || null;
}

/** Run on a saved connection: m(handle) → result. */
const on = (e, fn) => withConn(e, specOf(e), fn);

async function loadDbs(ws, e) {
  try {
    ws.dbs = await on(e, (h) => api().databases(h));
    ws.dbs.sort((a, b) => (['admin', 'config', 'local'].includes(a.name) ? 1 : 0) - (['admin', 'config', 'local'].includes(b.name) ? 1 : 0) || a.name.localeCompare(b.name));
    ws.error = null;
  } catch (err) {
    ws.dbs = [];
    ws.error = String((err && err.message) || err);
  }
}

/** A database's collections and views, with their counts (from the metadata: at once). */
async function loadColls(ws, e, db) {
  const list = await on(e, (h) => api().collections(h, db));
  const colls = list
    .filter((c) => !String(c.name).startsWith('system.'))
    .map((c) => ({ name: c.name, type: c.type || 'collection', options: c.options || {}, count: null }))
    .sort((a, b) => (a.type === 'view') - (b.type === 'view') || a.name.localeCompare(b.name));
  ws.colls[db] = colls;
  // Counts: only for collections (a view would run its pipeline), a few at a time.
  await Promise.all(
    colls
      .filter((c) => c.type !== 'view')
      .slice(0, 200)
      .map(async (c) => {
        c.count = await on(e, (h) => api().count(h, db, c.name, {}, { estimate: true })).catch(() => null);
      }),
  );
  return colls;
}

function newTab(ws, db, coll) {
  const id = `t${++ws.seq}`;
  const tab = {
    id,
    db,
    coll: coll.name,
    type: coll.type,
    view: 'docs',
    q: { filter: '', sort: '', project: '', limit: PAGE, skip: 0, more: false },
    mode: 'list',
    page: 0,
    docs: null,
    count: null,
    open: {},
    editing: null,
    inserting: null,
    viewing: null,
    bulk: null,
    stats: null,
    pipeline: { name: '', stages: [{ op: '$match', body: '{\n  \n}', on: true }], out: null, previews: {}, code: null },
    schema: null,
    indexes: null,
    creating: null,
    validation: null,
  };
  ws.tabs.push(tab);
  ws.active = id;
  return tab;
}

const shortCount = (n) => (n === null || n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n >= 1000 ? `${(n / 1e3).toFixed(1)}K` : String(n));

// ── plugins/mongodb/src/draw.js ───────────────────────────────────────────────

// Drawing the explorer tab: the databases on the left, a collection's header and tabs, its documents.

const b = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;
const ic = (name) => `<i data-icon="${name}"></i>`;
const badge = (text, tone = '') => `<span class="badge ${tone}">${esc(text)}</span>`;

const VALUE_CLASS = { String: 's', Int32: 'num', Int64: 'num', Double: 'num', Decimal128: 'num', ObjectId: 'oid', Date: 'date' };

/** A document's fields as MongoDB's tools draw them; objects and arrays fold open on a click. */
function fieldRows(tab, i, v, path = '', depth = 0) {
  let out = '';
  const keys = Array.isArray(v) ? v.map((_, k) => String(k)) : Object.keys(v);
  for (const k of keys) {
    const val = Array.isArray(v) ? v[Number(k)] : v[k];
    const p = path ? `${path}.${k}` : k;
    const t = typeOf(val);
    const pad = depth ? ` style="padding-left:${depth * 20}px"` : '';
    if (t === 'Object' || t === 'Array') {
      const open = !!tab.open[`${i}:${p}`];
      const label = t === 'Array' ? `Array (${val.length})` : 'Object';
      out += `<div class="f"${pad}>${b(`fold:${i}:${p}`, ic(open ? 'ChevronDown' : 'ChevronRight'), `class="fold" aria-expanded="${open}" aria-label="${open ? 'Fold' : 'Open'} ${esc(k)}"`)}<span class="k">${esc(k)}</span><span class="c">:</span> <span class="other">${label}</span></div>`;
      if (open) out += fieldRows(tab, i, val, p, depth + 1);
    } else {
      out += `<div class="f"${pad}><span class="sp"></span><span class="k">${esc(k)}</span><span class="c">:</span> <span class="${VALUE_CLASS[t] || 'other'}">${esc(show(val))}</span></div>`;
    }
  }
  return out;
}

/** The left side: the connection, its databases, each folding open to its collections. */
function drawTree(ws, e, info) {
  const top = `<div class="conn"><span class="dot" style="${e.color ? `background:${esc(e.color)}` : ''}"></span><div style="flex:1;min-width:0"><b class="fp-truncate">${esc(e.name)}</b><small>${esc(info ? `${info.atlas ? 'Atlas · ' : ''}${info.server.replace('MongoDB ', '')}${info.tunnel ? ' · SSH' : ''}` : 'Connecting…')}${e.readOnly ? ' · read only' : ''}</small></div>${b('refresh-all', ic('RefreshCw'), 'class="ico" aria-label="Refresh" data-tip="Refresh"')}</div>`;
  let tree = '';
  if (ws.error) tree += `<div class="fp-notice error" style="margin:8px">${esc(ws.error)}</div>${b('refresh-all', 'Try again', 'class="lg" style="margin:0 8px"')}`;
  (ws.dbs || []).forEach((d, di) => {
    const open = !!ws.expanded[d.name];
    tree += b(`node:${di}`, `${ic(open ? 'ChevronDown' : 'ChevronRight')}${ic('Database')}<span class="nm">${esc(d.name)}</span><span class="n">${d.sizeOnDisk ? size(d.sizeOnDisk) : ''}</span>`, `aria-expanded="${open}" data-filter-item="colls" data-filter-text="${esc(d.name)}"`);
    if (!open) return;
    const colls = ws.colls[d.name];
    if (!colls) tree += '<div class="fp-muted" style="padding:2px 28px">Loading…</div>';
    else if (!colls.length) tree += '<div class="fp-muted" style="padding:2px 28px;font-size:12px">No collections</div>';
    else
      colls.forEach((c, ci) => {
        const on = ws.tabs.some((t) => t.id === ws.active && t.db === d.name && t.coll === c.name);
        tree += b(`open:${di}#${ci}`, `${ic(c.type === 'view' ? 'Eye' : c.type === 'timeseries' ? 'Clock' : 'Folder')}<span class="nm">${esc(c.name)}</span><span class="n">${c.type === 'view' ? 'view' : shortCount(c.count)}</span>`, `class="coll${on ? ' on' : ''}" data-filter-item="colls" data-filter-text="${esc(`${d.name} ${c.name}`)}" title="${esc(`${d.name}.${c.name}`)}"`);
      });
  });
  return `<aside class="side" aria-label="Databases">${top}
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px 6px"><span class="over">Databases</span>${b('new-coll', ic('Plus'), 'class="ico" aria-label="Create a collection" data-tip="Create a database or collection"')}</div>
    <div style="padding:0 12px 8px"><input data-filter="colls" placeholder="Search" aria-label="Search databases and collections" style="width:100%"></div>
    <nav class="tree">${tree}</nav>
    <div style="margin-top:auto;padding:10px 12px;border-top:1px solid var(--lg-line);display:flex;flex-wrap:wrap;gap:6px">${b('tool:backups', `${ic('Archive')} Backups`, 'class="lg"')}${b('tool:copy', `${ic('Copy')} Copy a database`, 'class="lg"')}</div></aside>`;
}

/** The collection's header: where it is, its figures, its tabs. */
function drawHead(e, tab) {
  const s = tab.stats;
  const stats = s ? [['Storage size', size(s.storageSize || 0)], ['Documents', shortCount(s.count)], ['Avg. size', size(s.avgObjSize || 0)], ['Indexes', String(s.nindexes || 0)]].map(([k, v]) => `<span><span class="over">${k}</span><b>${esc(v)}</b></span>`).join('') : '';
  const isView = tab.type === 'view';
  const views = [['docs', 'Documents', s ? shortCount(s.count) : ''], ['agg', 'Aggregations', ''], ['schema', 'Schema', ''], ...(isView ? [] : [['indexes', 'Indexes', s ? String(s.nindexes || 0) : ''], ['validation', 'Validation', '']])];
  return `<div class="head"><div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px"><div class="crumbs"><span>${esc(e.name)}</span><span>›</span><span>${esc(tab.db)}</span><span>›</span><b>${esc(tab.coll)}</b>${isView ? badge('View') : ''}${e.readOnly ? badge('Read only') : ''}${e.production ? badge('Production', 'red') : ''}</div><div class="stats">${stats}</div></div>
    <nav class="ctabs" role="tablist">${views.map(([k, label, n]) => b(`view:${k}`, `${label}${n ? ` ${badge(n)}` : ''}`, `role="tab" aria-selected="${tab.view === k}"`)).join('')}</nav></div>`;
}

/** The Filter bar, with Sort, Project, Skip and Limit under Options. */
function drawQuery(tab, action = 'find', label = 'Find') {
  const q = tab.q;
  return `<div class="qbar"><label for="mx-filter">Filter</label><input id="mx-filter" name="filter" value="${esc(q.filter)}" placeholder="Type a query: { field: 'value' }" data-submit="${action}" spellcheck="false" autocomplete="off">
    ${b('reset', 'Reset', 'class="lg"')}${b(action, label, 'class="lg primary"')}${b('more', `Options ${ic(q.more ? 'ChevronDown' : 'ChevronRight')}`, 'class="quiet" aria-expanded="' + q.more + '"')}
    ${q.more ? `<div class="qmore"><label class="fp-field"><span>Project</span><input name="project" value="${esc(q.project)}" placeholder="{ field: 1 }" data-submit="${action}"></label><label class="fp-field"><span>Sort</span><input name="sort" value="${esc(q.sort)}" placeholder="{ field: -1 }" data-submit="${action}"></label><label class="fp-field"><span>Skip</span><input name="skip" value="${esc(q.skip || '')}" placeholder="0" data-submit="${action}"></label><label class="fp-field"><span>Limit</span><input name="limit" value="${esc(q.limit)}" placeholder="20" data-submit="${action}"></label></div>` : ''}</div>`;
}

const seg = (tab) =>
  `<div class="seg" role="group" aria-label="View">${[
    ['list', 'List', 'List'],
    ['json', 'JSON', 'Braces'],
    ['table', 'Table', 'Table'],
  ]
    .map(([k, l, i]) => b(`mode:${k}`, ic(i), `aria-pressed="${tab.mode === k}" aria-label="${l} view" data-tip="${l}"`))
    .join('')}</div>`;

/** The document being changed, field by field, with its type; changed fields marked. */
function drawEditing(tab, i, e) {
  const ed = tab.editing;
  const changed = ed.fields.some((f) => f.state !== 'same');
  const rows = ed.fields
    .map((f, n) => {
      const typeList = `<select name="et_${n}" aria-label="Type of ${esc(f.key || 'the new field')}" ${f.key === '_id' ? 'disabled' : ''}>${EDIT_TYPES.map((t) => `<option ${t === f.type ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
      const key = f.state === 'add' ? `<input name="ek_${n}" value="${esc(f.key)}" placeholder="field" aria-label="Name of the new field">` : `<span class="k" title="${esc(f.key)}">${esc(f.key)}</span>`;
      const multi = f.type === 'Object' || f.type === 'Array';
      const value =
        f.key === '_id'
          ? `<span class="oid" style="font:13px var(--code)">${esc(f.text)}</span>`
          : multi
            ? `<textarea name="ev_${n}" rows="${Math.min(8, f.text.split('\n').length)}" aria-label="Value of ${esc(f.key)}" style="font:13px/18px var(--code);min-height:0">${esc(f.text)}</textarea>`
            : `<input name="ev_${n}" value="${esc(f.text)}" aria-label="Value of ${esc(f.key)}" ${f.type === 'Null' ? 'disabled' : ''}>`;
      const tools = f.key === '_id' ? '<span></span>' : `<span style="display:flex;gap:2px">${b(`efield-add:${n}`, ic('Plus'), `class="ico" aria-label="Add a field after ${esc(f.key)}" data-tip="Add a field"`)}${b(`efield-rem:${n}`, ic(f.state === 'rem' ? 'Undo2' : 'Trash2'), `class="ico" aria-label="${f.state === 'rem' ? 'Keep' : 'Remove'} ${esc(f.key)}" data-tip="${f.state === 'rem' ? 'Keep it' : 'Remove'}"`)}</span>`;
      return `<div class="erow ${f.state === 'same' ? '' : f.state}"><span></span>${key}<span class="c">:</span>${value}${typeList}${tools}</div>`;
    })
    .join('');
  return `<article class="doc editing" aria-label="Editing a document">${rows}${ed.err ? `<div class="fp-notice error" style="margin:8px 12px">${esc(ed.err)}</div>` : ''}
    <div class="modbar"><span style="flex:1">${changed ? 'Document modified.' : 'Change a value, its type, or add and remove fields.'}</span>${b('edit-cancel', 'Cancel', 'class="lg"')}${b(`edit-save:${i}`, 'Update', `class="lg primary" ${changed ? '' : 'disabled'}${e.production ? ' data-confirm="Save these changes? This connection is marked as production. FilePilot keeps the document as it was in its backups." data-confirm-label="Update"' : ''}`)}</div></article>`;
}

/** The documents of a collection: list, JSON or table. */
function drawDocs(e, tab) {
  const readOnly = !!e.readOnly || tab.type === 'view';
  const q = drawQuery(tab);
  const total = tab.count;
  const from = tab.q.skip + tab.page * tab.q.limit;
  const docs = tab.docs || [];
  const range = docs.length ? `${(from + 1).toLocaleString('en')} – ${(from + docs.length).toLocaleString('en')}${total !== null && total !== undefined ? ` of ${total.toLocaleString('en')}` : ''}` : total === 0 ? '0 documents' : '';
  const more = total === null || total === undefined ? docs.length === tab.q.limit : from + docs.length < total;
  const tools = `<div class="tools">
    ${readOnly ? '' : `${b('insert', `${ic('Plus')} Add data`, 'class="xs go"')}${b('import', 'Import file', 'class="xs"')}`}
    ${b('export', 'Export data', 'class="xs"')}${readOnly ? '' : `${b('bulk:update', 'Update', 'class="xs"')}${b('bulk:delete', 'Delete', 'class="xs"')}`}
    <span style="flex:1"></span><span style="color:var(--fp-text-2)">${esc(range)}</span>
    ${b('find', ic('RefreshCw'), 'class="ico" aria-label="Refresh" data-tip="Refresh"')}${b('page:prev', ic('ChevronLeft'), `class="ico" aria-label="Previous page" ${tab.page ? '' : 'disabled'}`)}${b('page:next', ic('ChevronRight'), `class="ico" aria-label="Next page" ${more ? '' : 'disabled'}`)}${seg(tab)}</div>`;

  let body = '';
  if (tab.err) body += `<div class="fp-notice error">${esc(tab.err)}</div>`;
  if (tab.bulk) {
    const k = tab.bulk.kind;
    body += `<div class="note warn" style="flex-direction:column;align-items:stretch"><b>${k === 'delete' ? 'Delete the documents that match the filter' : 'Update the documents that match the filter'}</b>
      <span>Filter: <code style="font-family:var(--code)">${esc(tab.q.filter.trim() || '{}')}</code>${tab.bulk.count !== null && tab.bulk.count !== undefined ? ` · <b>${tab.bulk.count.toLocaleString('en')}</b> document${tab.bulk.count === 1 ? '' : 's'}` : ''}</span>
      ${k === 'update' ? `<label class="fp-field"><span>Update</span><textarea name="bulkupdate" class="json" style="min-height:90px" spellcheck="false">${esc(tab.bulk.text)}</textarea></label>` : ''}
      ${tab.bulk.err ? `<div class="fp-notice error">${esc(tab.bulk.err)}</div>` : ''}
      <div class="fp-row">${b('bulk-cancel', 'Cancel', 'class="lg"')}${b('bulk-run', k === 'delete' ? `Delete ${tab.bulk.count ?? ''} documents` : `Update ${tab.bulk.count ?? ''} documents`, `class="lg ${k === 'delete' ? 'danger' : 'primary'}" data-confirm="${k === 'delete' ? 'Delete' : 'Update'} ${tab.bulk.count ?? 'the matching'} documents in ${esc(tab.coll)}?${e.production ? ' This connection is marked as production.' : ''} FilePilot backs them up first." data-confirm-label="${k === 'delete' ? 'Delete' : 'Update'}"`)}</div></div>`;
  }
  if (tab.exporting) {
    body += `<div class="box" style="padding:12px 16px;display:flex;flex-wrap:wrap;gap:8px;align-items:center"><b style="margin-right:8px">Export</b><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="export_all"> The whole collection (not only what the filter finds)</label><span style="flex:1"></span>${b('export-run:json', 'JSON', 'class="lg"')}${b('export-run:jsonl', 'JSON lines', 'class="lg"')}${b('export-run:csv', 'CSV', 'class="lg"')}${b('export', ic('X'), 'class="ico" aria-label="Close"')}</div>`;
  }
  if (tab.inserting) {
    body += `<article class="doc editing" style="padding:12px"><label class="fp-field"><span>Insert a document (mongosh syntax; a list [ … ] inserts several)</span><textarea name="insert" class="json" spellcheck="false">${esc(tab.inserting.text)}</textarea></label>
      ${tab.inserting.err ? `<div class="fp-notice error">${esc(tab.inserting.err)}</div>` : ''}<div class="fp-row" style="margin-top:8px">${b('insert-cancel', 'Cancel', 'class="lg"')}${b('insert-save', 'Insert', 'class="lg primary"')}</div></article>`;
  }
  if (tab.viewing !== null && docs[tab.viewing]) {
    body += `<div class="box" style="padding:10px 12px;display:flex;flex-direction:column;gap:8px"><div class="fp-row"><b style="flex:1">Document as JSON</b><span class="fp-muted" style="font-size:12px">Select and copy it (Ctrl+C)</span>${b('view-close', ic('X'), 'class="ico" aria-label="Close"')}</div><pre class="code" tabindex="0">${esc(shellOf(docs[tab.viewing]))}</pre></div>`;
  }
  if (tab.docs === null && !tab.err) body += '<div class="empty">Loading…</div>';
  else if (!docs.length && !tab.err) body += `<div class="empty"><b>${tab.q.filter.trim() ? 'No documents match' : 'This collection is empty'}</b>${tab.q.filter.trim() ? 'Change the filter, or Reset it.' : readOnly ? '' : 'Add data: insert a document, or import a JSON or CSV file.'}</div>`;
  else if (tab.mode === 'json') body += `<pre class="code" tabindex="0" aria-label="The documents as JSON">${esc(docs.map((d) => shellOf(d)).join(',\n'))}</pre>`;
  else if (tab.mode === 'table') body += '<fp-grid data-grid="docs" style="min-height:360px"></fp-grid>';
  else
    body += docs
      .map((d, i) => {
        if (tab.editing && tab.editing.i === i) return drawEditing(tab, i, e);
        const acts = readOnly
          ? b(`view-json:${i}`, ic('Braces'), 'class="ico" aria-label="View as JSON" data-tip="View as JSON"')
          : [
              b(`edit:${i}`, ic('Pencil'), 'class="ico" aria-label="Edit document" data-tip="Edit"'),
              b(`view-json:${i}`, ic('Braces'), 'class="ico" aria-label="View as JSON" data-tip="View as JSON"'),
              b(`clone:${i}`, ic('Copy'), 'class="ico" aria-label="Clone document" data-tip="Clone"'),
              b(`delete:${i}`, ic('Trash2'), `class="ico" aria-label="Remove document" data-tip="Remove" data-confirm="Remove this document?${e.production ? ' This connection is marked as production.' : ''} FilePilot keeps a copy in its backups." data-confirm-label="Remove"`),
            ].join('');
        return `<article class="doc" tabindex="-1"><div class="acts">${acts}</div>${fieldRows(tab, i, d)}</article>`;
      })
      .join('');
  return `${q}${tools}<div style="display:flex;flex-direction:column;gap:10px">${body}</div>`;
}

const GRID_TYPE = { Date: 'datetime', Boolean: 'boolean', Int32: 'int', Int64: 'bigint', Double: 'double', Decimal128: 'decimal' };
const EDITABLE = new Set(['String', 'Int32', 'Int64', 'Double', 'Decimal128', 'Boolean', 'Date']);

/** The table view's columns: the fields of the page (_id first), at most 40. */
function tableColumns(docs) {
  const names = [];
  for (const d of docs) for (const k of Object.keys(d)) if (!names.includes(k)) names.push(k);
  names.sort((a, b2) => (a === '_id' ? -1 : b2 === '_id' ? 1 : 0));
  return names.slice(0, 40);
}

/** The table view: FilePilot's spreadsheet; plain values change in place (objects and arrays in the list view). */
function gridOf(e, tab) {
  const docs = tab.docs || [];
  const cols = tableColumns(docs);
  const typeOfCol = (k) => {
    const types = new Set(docs.filter((d) => k in d).map((d) => typeOf(d[k])));
    return types.size === 1 ? [...types][0] : 'Mixed';
  };
  const readOnly = !!e.readOnly || tab.type === 'view';
  return {
    columns: cols.map((k) => {
      const t = typeOfCol(k);
      return { name: k, type: GRID_TYPE[t] || 'text', key: k === '_id', mono: true, align: GRID_TYPE[t] && t !== 'Date' && t !== 'Boolean' ? 'right' : 'left', readOnly: readOnly || k === '_id' || !EDITABLE.has(t), nullable: true };
    }),
    rows: docs.map((d) => cols.map((k) => (k in d ? (typeOf(d[k]) === 'Boolean' ? d[k] : d[k] === null ? null : cellText(d[k])) : null))),
    version: `${tab.id}:${tab.loads || 0}`,
    editable: !readOnly,
    delete: !readOnly,
    insert: false,
    firstRow: tab.q.skip + tab.page * tab.q.limit + 1,
    empty: 'No documents',
    confirmSave: e.production ? 'This connection is marked as production. Save the changes?' : null,
    confirmDelete: 'Remove these documents? FilePilot keeps a copy of each in its backups.',
    status: tab.count !== null && tab.count !== undefined ? `${tab.count.toLocaleString('en')} documents` : '',
  };
}

// ── plugins/mongodb/src/views.js ──────────────────────────────────────────────

// Drawing the other tabs of a collection (Aggregations, Schema, Indexes, Validation) and the tools.

const STAGE_OPS = ['$match', '$project', '$addFields', '$set', '$unset', '$group', '$sort', '$limit', '$skip', '$unwind', '$lookup', '$count', '$facet', '$bucket', '$sample', '$replaceRoot', '$sortByCount', '$out', '$merge'];

/** The aggregation pipeline: stage cards with their editor and a sample of what comes out after each. */
function drawAggregations(e, tab) {
  const p = tab.pipeline;
  const stages = p.stages
    .map((s, i) => {
      const preview = p.previews[i];
      const out = !s.on
        ? '<span class="fp-muted">Turned off: the pipeline runs without it.</span>'
        : preview === undefined
          ? `<span class="fp-muted">${b(`agg-preview:${i}`, 'Show what comes out', 'class="lg"')}</span>`
          : preview.err
            ? `<div class="fp-notice error">${esc(preview.err)}</div>`
            : preview.docs.length
              ? preview.docs.map((d) => `<div class="mini">${fieldRows({ open: {} }, `p${i}`, d)}</div>`).join('')
              : '<span class="fp-muted">No documents come out.</span>';
      const count = s.on && preview && !preview.err ? `(${preview.docs.length < 3 ? plural(preview.docs.length, 'document') : 'sample of 3 documents'})` : s.on ? '' : '(stage turned off)';
      return `<section class="stage${s.on ? '' : ' off'}" aria-label="Stage ${i + 1}"><div class="sh"><b>Stage ${i + 1}</b>
        <select name="op_${i}" aria-label="Stage ${i + 1} operator" data-action="agg-op:${i}" style="font-family:var(--code);height:28px;width:auto;min-width:120px">${STAGE_OPS.map((o) => `<option ${o === s.op ? 'selected' : ''}>${o}</option>`).join('')}</select>
        <button class="fp-switch" role="switch" aria-checked="${s.on}" aria-label="Stage ${i + 1} on" data-action="agg-on:${i}"></button>
        <span style="flex:1"></span><span style="color:var(--fp-text-2)">Output after <span style="font-family:var(--code)">${esc(s.op)}</span> stage <span class="fp-muted">${count}</span></span>
        ${b(`agg-up:${i}`, ic('ChevronUp'), `class="ico" aria-label="Move stage ${i + 1} up" ${i ? '' : 'disabled'}`)}${b(`agg-rem:${i}`, ic('Trash2'), `class="ico" aria-label="Remove stage ${i + 1}"`)}</div>
        <div class="sb"><div class="ed"><textarea name="stage_${i}" aria-label="Stage ${i + 1}: ${esc(s.op)}" spellcheck="false" data-submit="agg-run">${esc(s.body)}</textarea></div><div class="out">${out}</div></div></section>`;
    })
    .join('');
  const outs = p.out;
  const result = outs
    ? outs.err
      ? `<div class="fp-notice error">${esc(outs.err)}</div>`
      : `<div class="box" style="padding:12px 16px;display:flex;flex-direction:column;gap:8px"><div class="fp-row"><b>Result</b><span class="fp-muted">${plural(outs.docs.length, 'document')}${outs.docs.length >= 1000 ? ' (the first 1,000)' : ''} · ${outs.ms} ms</span><span style="flex:1"></span>${b('agg-export', `${ic('Download')} Export`, 'class="xs"')}</div>${outs.docs
          .slice(0, 50)
          .map((d, i) => `<div class="doc">${fieldRows(tab, `r${i}`, d)}</div>`)
          .join('')}${outs.docs.length > 50 ? `<span class="fp-muted">${plural(outs.docs.length - 50, 'more document')}: export them to see all.</span>` : ''}</div>`
    : '';
  const code = p.code ? `<div class="box" style="padding:10px 12px;display:flex;flex-direction:column;gap:8px"><div class="fp-row" role="tablist">${['shell', 'node', 'python'].map((l) => b(`agg-code:${l}`, { shell: 'mongosh', node: 'Node.js', python: 'Python' }[l], `role="tab" aria-selected="${p.code.lang === l}" class="quiet"${p.code.lang === l ? ' style="font-weight:600"' : ''}`)).join('')}<span style="flex:1"></span><span class="fp-muted" style="font-size:12px">Select and copy it (Ctrl+C)</span>${b('agg-code-close', ic('X'), 'class="ico" aria-label="Close"')}</div><pre class="code" tabindex="0">${esc(p.code.text)}</pre></div>` : '';
  const saved = (tab.savedPipelines || []).length ? `<select name="pipeline_pick" aria-label="Saved pipelines" data-action="agg-load" style="height:28px;width:auto"><option value="">Saved pipelines…</option>${tab.savedPipelines.map((x, i) => `<option value="${i}">${esc(x.name)}</option>`).join('')}</select>` : '';
  return `<div class="tools"><input name="pipeline_name" value="${esc(p.name)}" placeholder="Untitled pipeline" aria-label="Name of the pipeline" style="font-weight:600;font-size:15px;border-color:transparent;background:transparent;width:220px">${saved}
      <span style="flex:1"></span>${b('agg-run', `${ic('Play')} Run`, 'class="lg primary"')}${b('agg-explain', 'Explain', 'class="lg"')}${b('agg-save', 'Save', 'class="lg"')}${e.readOnly ? '' : b('agg-view', 'Create view', 'class="lg"')}${b('agg-code:shell', 'Export to language', 'class="lg"')}</div>
    <div style="display:flex;align-items:center;gap:10px;color:var(--fp-text-2)"><span class="over">Pipeline</span><span style="font:12px var(--code)">${p.stages.map((s) => (s.on ? esc(s.op) : `<s>${esc(s.op)}</s>`)).join(' → ')}</span></div>
    ${p.err ? `<div class="fp-notice error">${esc(p.err)}</div>` : ''}${stages}
    <div style="display:flex;justify-content:center">${b('agg-add', `${ic('Plus')} Add stage`, 'class="lg" style="border-style:dashed"')}</div>${code}${result}`;
}

const TYPE_COLOR = { ObjectId: '#B45AF2', String: '#00A35C', Int32: '#0498EC', Int64: '#1254B7', Double: '#0498EC', Decimal128: '#083C90', Date: '#FFC010', Boolean: '#FF6960', Object: '#889397', Array: '#C1C7C6', Null: '#5C6C75' };
const pct = (x) => `${Math.round(x * 100)}%`;

/** The schema of a sample: each field's types, and how its values spread. */
function drawSchema(e, tab) {
  const s = tab.schema;
  let body = '';
  if (!s) body = `<div class="empty"><b>See what the documents hold</b>FilePilot reads a sample of up to 1,000 documents that match the filter.<div style="margin-top:12px">${b('analyze', 'Analyze', 'class="lg primary"')}</div></div>`;
  else if (s.err) body = `<div class="fp-notice error">${esc(s.err)}</div>`;
  else {
    const rows = s.fields
      .map((f) => {
        const parts = [...f.types, ...(f.missing > 0 ? [['Undefined', f.missing]] : [])];
        const bar = parts.map(([t, share]) => `<span title="${esc(t)} ${pct(share)}" style="display:block;width:${(share * 100).toFixed(1)}%;background:${TYPE_COLOR[t] || '#3D4F58'}"></span>`).join('');
        const legend = parts.map(([t, share]) => `<span><i style="background:${TYPE_COLOR[t] || '#3D4F58'}"></i>${esc(t)} ${pct(share)}</span>`).join('');
        let extra = '';
        if (f.values) extra = `<div class="hist" role="img" aria-label="${esc(f.values.map(([v, c]) => `${v} ${pct(c)}`).join(', '))}">${f.values.map(([v, c]) => `<div><b style="height:${Math.max(2, Math.round(c * 30))}px"></b><span title="${esc(v)}">${esc(v || '(empty)')}</span></div>`).join('')}</div>`;
        else if (f.range && f.range.buckets.length > 1) {
          const max = Math.max(...f.range.buckets.map((x) => x[1]));
          extra = `<div class="hist" role="img" aria-label="${esc(f.range.buckets.map(([l, c]) => `${l}: ${c}`).join(', '))}">${f.range.buckets.map(([l, c]) => `<div><b style="height:${Math.max(2, Math.round((c / max) * 30))}px"></b><span>${esc(l)}</span></div>`).join('')}</div>`;
        } else if (f.dates) extra = `<span class="fp-muted" style="font-size:12px">${esc(isoOf({ $date: f.dates.from }).slice(0, 10))} to ${esc(isoOf({ $date: f.dates.to }).slice(0, 10))}</span>`;
        else if (f.distinct) extra = `<span class="fp-muted" style="font-size:12px">${esc(f.distinct)}</span>`;
        return `<div class="fieldrow"><div style="flex:0 1 210px;padding-left:${f.depth * 20}px"><div style="font:600 13px var(--code)">${esc(f.path)}</div><div class="legend">${legend}</div></div>
          <div style="flex:1 1 300px;min-width:0;display:flex;flex-direction:column;gap:6px"><div class="bar">${bar}</div>${extra}</div></div>`;
      })
      .join('');
    body = `<div class="tools"><span>This report is based on a sample of <b>${s.n.toLocaleString('en')}</b> document${s.n === 1 ? '' : 's'}.</span><span style="flex:1"></span>${b('analyze', 'Sample again', 'class="xs"')}${e.readOnly || tab.type === 'view' ? '' : b('schema-rules', 'Make validation rules', 'class="xs"')}</div><div class="box">${rows || '<div class="empty">No fields</div>'}</div>`;
  }
  return `${drawQueryOnly(tab)}${body}`;
}

function drawQueryOnly(tab) {
  return `<div class="qbar"><label for="mx-sfilter">Filter</label><input id="mx-sfilter" name="filter" value="${esc(tab.q.filter)}" placeholder="Type a query: { field: 'value' }" data-submit="analyze" spellcheck="false">${b('reset', 'Reset', 'class="lg"')}${b('analyze', 'Analyze', 'class="lg primary"')}</div>`;
}

const keyChips = (key) =>
  Object.entries(key || {})
    .map(([k, v]) => `<span class="key"><span>${esc(k)}</span><span>${esc(show(v))}</span></span>`)
    .join('');

/** Indexes: their definition, size, how often they were used, their properties; hide, drop, create. */
function drawIndexes(e, tab) {
  const ix = tab.indexes;
  if (!ix) return '<div class="empty">Loading…</div>';
  if (ix.err) return `<div class="fp-notice error">${esc(ix.err)}</div>`;
  const ro = !!e.readOnly;
  const rows = ix.list
    .map((x) => {
      const props = [x.unique && 'Unique', x.sparse && 'Sparse', x.expireAfterSeconds !== undefined && `TTL ${show(x.expireAfterSeconds)}s`, x.partialFilterExpression && 'Partial', x.hidden && 'Hidden', Object.keys(x.key || {}).length > 1 && 'Compound', Object.values(x.key || {}).some((v) => v === 'text') && 'Text', Object.values(x.key || {}).some((v) => /2d/.test(String(v))) && 'Geo'].filter(Boolean);
      const use = ix.usage[x.name];
      const unused = use && use.ops === 0 && x.name !== '_id_';
      const acts = ro || x.name === '_id_' ? '' : `${b(`${x.hidden ? 'ix-unhide' : 'ix-hide'}:${x.name}`, ic(x.hidden ? 'Eye' : 'EyeOff'), `class="ico" aria-label="${x.hidden ? 'Show' : 'Hide'} ${esc(x.name)}" data-tip="${x.hidden ? 'Show it to queries again' : 'Hide it from queries (it is kept up to date)'}"`)}${b(`ix-drop:${x.name}`, ic('Trash2'), `class="ico" aria-label="Drop ${esc(x.name)}" data-tip="Drop" data-confirm="Drop the index ${esc(x.name)}?${e.production ? ' This connection is marked as production.' : ''} Queries that use it get slower." data-confirm-label="Drop"`)}`;
      return `<tr><td><b>${esc(x.name)}</b><div>${keyChips(x.key)}</div></td><td>${badge('Regular', 'blue')}</td><td style="white-space:nowrap">${ix.sizes[x.name] !== undefined ? size(ix.sizes[x.name]) : ''}</td>
        <td style="color:${unused ? 'var(--t-date)' : 'var(--fp-text-2)'}">${use ? `${use.ops.toLocaleString('en')} since ${esc(use.since)}` : ''}</td><td>${props.map((p) => badge(p)).join(' ')}</td><td style="text-align:right;white-space:nowrap">${acts}</td></tr>`;
    })
    .join('');
  const unused = ix.list.filter((x) => x.name !== '_id_' && ix.usage[x.name] && ix.usage[x.name].ops === 0 && !x.hidden);
  const hint = unused.length
    ? `<div class="note warn" role="note">${ic('Info')}<div style="flex:1"><b>${esc(unused.map((x) => x.name).join(', '))} ${unused.length === 1 ? "wasn't" : "weren't"} used since the server started.</b> ${unused.length === 1 ? 'It takes space and adds work to every write. Hide it first: if nothing slows down, drop it.' : 'They take space and add work to every write. Hide one first: if nothing slows down, drop it.'}</div>${ro ? '' : b(`ix-hide:${unused[0].name}`, 'Hide index', 'class="lg"')}</div>`
    : '';
  const c = tab.creating;
  const form = c
    ? `<div class="box" style="padding:12px 16px;display:flex;flex-direction:column;gap:10px"><b>Create an index</b>
      <label class="fp-field"><span>Keys</span><input name="ix_keys" value="${esc(c.keys)}" placeholder="{ status: 1, createdAt: -1 }" style="font-family:var(--code)" spellcheck="false"></label>
      <div class="fp-row" style="flex-wrap:wrap;gap:16px"><label><input type="checkbox" name="ix_unique" ${c.unique ? 'checked' : ''}> Unique</label><label><input type="checkbox" name="ix_sparse" ${c.sparse ? 'checked' : ''}> Sparse (only documents with the field)</label>
      <label style="display:flex;gap:6px;align-items:center">Remove documents after <input name="ix_ttl" value="${esc(c.ttl)}" placeholder="—" style="width:90px"> seconds</label><label style="display:flex;gap:6px;align-items:center">Name <input name="ix_name" value="${esc(c.name)}" placeholder="from the keys" style="width:180px"></label></div>
      ${c.err ? `<div class="fp-notice error">${esc(c.err)}</div>` : ''}<div class="fp-row">${b('ix-cancel', 'Cancel', 'class="lg"')}${b('ix-create', 'Create index', 'class="lg primary"')}</div></div>`
    : '';
  return `<div class="tools">${ro ? '' : b('ix-new', `${ic('Plus')} Create index`, 'class="lg primary"')}<span style="flex:1"></span>${b('ix-refresh', ic('RefreshCw'), 'class="ico" aria-label="Refresh" data-tip="Refresh"')}</div>${form}
    <div class="box" style="overflow-x:auto"><table class="ix"><thead><tr><th>Name and definition</th><th>Type</th><th>Size</th><th>Usage</th><th>Properties</th><th><span class="fp-muted" style="font-weight:400">${ix.list.length}</span></th></tr></thead><tbody>${rows}</tbody></table></div>${hint}`;
}

/** Validation rules: the collection's validator, its level and action; editable. */
function drawValidation(e, tab) {
  const v = tab.validation;
  if (!v) return '<div class="empty">Loading…</div>';
  if (v.err && v.text === undefined) return `<div class="fp-notice error">${esc(v.err)}</div>`;
  const ro = !!e.readOnly;
  const sel = (name, value, opts, label) => `<label class="fp-field" style="flex:0 1 220px"><span>${label}</span><select name="${name}" ${ro ? 'disabled' : ''}>${opts.map(([k, l]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `<p class="fp-muted" style="margin:0">Documents inserted or changed must pass these rules (a $jsonSchema or a query). ${v.text.trim() === '{}' ? 'This collection has none.' : ''}</p>
    <textarea name="validator" class="json" spellcheck="false" aria-label="Validation rules" ${ro ? 'readonly' : ''}>${esc(v.text)}</textarea>
    <div class="fp-row" style="flex-wrap:wrap;gap:12px;align-items:flex-end">${sel('vlevel', v.level, [['strict', 'Strict: every insert and update'], ['moderate', 'Moderate: documents that pass already'], ['off', 'Off']], 'Validation level')}${sel('vaction', v.action, [['error', 'Error: refuse the change'], ['warn', 'Warn: allow it, log a warning']], 'When a document fails')}
    <span style="flex:1"></span>${ro ? '' : b('val-save', 'Update rules', `class="lg primary" data-confirm="Change the validation rules of ${esc(tab.coll)}?${e.production ? ' This connection is marked as production.' : ''}" data-confirm-label="Update"`)}</div>
    ${v.err ? `<div class="fp-notice error">${esc(v.err)}</div>` : ''}${v.ok ? `<div class="fp-notice ok">${esc(v.ok)}</div>` : ''}`;
}

/** When no collection is open: the databases with their size. */
function drawOverview(e, ws) {
  const dbs = ws.dbs || [];
  return `<div class="head"><div class="crumbs"><b>${esc(e.name)}</b></div><nav class="ctabs">${b('noop', 'Databases', 'role="tab" aria-selected="true"')}</nav></div>
    <div class="body">${ws.note ? `<div class="fp-notice ${ws.note.kind === 'error' ? 'error' : ws.note.kind === 'ok' ? 'ok' : ''}">${esc(ws.note.text)}</div>` : ''}
    ${dbs.length ? `<div class="box" style="overflow-x:auto"><table class="ix"><thead><tr><th>Database</th><th>Size on disk</th><th></th></tr></thead><tbody>${dbs
      .map((d, i) => `<tr><td>${b(`node:${i}`, `${ic('Database')} <b>${esc(d.name)}</b>`, 'class="quiet"')}</td><td>${d.sizeOnDisk ? size(d.sizeOnDisk) : ''}</td><td style="text-align:right">${b(`backup-db:${i}`, `${ic('Archive')} Back up`, 'class="xs"')}</td></tr>`)
      .join('')}</tbody></table></div>` : ws.error ? '' : '<div class="empty">Loading…</div>'}
    <p class="fp-muted" style="margin:0">Choose a collection on the left. ${e.readOnly ? 'This connection is read only.' : ''}</p></div>`;
}

/** The tools: FilePilot's backups of this connection, a backup, a restore, a copy, a new collection. */
function drawTool(e, ws) {
  const t = ws.tool;
  const dbs = (ws.dbs || []).map((d) => d.name);
  const dbSelect = (name, value) => `<select name="${name}">${dbs.map((d) => `<option ${d === value ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>`;
  let body = '';
  if (t.kind === 'backups') {
    const list = t.snapshots || [];
    body = `<p class="fp-muted" style="margin:0">Back up a database into a file you choose (.mongo.gz: collections, indexes, views and every type), or restore one. FilePilot also keeps its own backups of what it changes: the newest 20.</p>
      <div class="fp-row" style="flex-wrap:wrap;gap:8px;align-items:flex-end"><label class="fp-field"><span>Database</span>${dbSelect('tool_db', t.db).replace('<select ', '<select data-action="tool-db" ')}</label>${b('backup-run', `${ic('Archive')} Back up…`, 'class="lg primary"')}${e.readOnly ? '' : b('restore-run', 'Restore a backup…', 'class="lg"')}</div>
      <b>Backups FilePilot made</b>${list.length ? `<div class="box" style="overflow-x:auto"><table class="ix"><thead><tr><th>When</th><th>Before</th><th>Size</th><th></th></tr></thead><tbody>${list
        .map((s, i) => `<tr><td>${esc(new Date(s.made * 1000).toLocaleString('en'))}</td><td>${esc(s.label)}</td><td>${size(s.size)}</td><td style="text-align:right">${e.readOnly ? '' : b(`snap-restore:${i}`, 'Put back', 'class="xs"')}</td></tr>`)
        .join('')}</tbody></table></div>` : '<span class="fp-muted">None yet for this connection.</span>'}`;
  } else if (t.kind === 'copy') {
    body = `<p class="fp-muted" style="margin:0">Copy a database's collections (documents, indexes, views) into another database: on this connection or another saved one. Collections with the same names there are replaced; FilePilot asks first.</p>
      <div class="fp-row" style="flex-wrap:wrap;gap:12px;align-items:flex-end"><label class="fp-field"><span>From</span>${dbSelect('copy_from', t.db)}</label>
      <label class="fp-field"><span>Into connection</span><select name="copy_conn">${(t.conns || []).map((c) => `<option value="${esc(c.id)}" ${c.id === e.id ? 'selected' : ''}>${esc(c.name)}${c.production ? ' · production' : ''}</option>`).join('')}</select></label>
      <label class="fp-field"><span>Into database</span><input name="copy_to" value="${esc(t.to || '')}" placeholder="shop_staging"></label>${b('copy-run', 'Copy…', 'class="lg primary"')}</div>`;
  } else if (t.kind === 'new') {
    body = `<div class="fp-row" style="flex-wrap:wrap;gap:12px;align-items:flex-end"><label class="fp-field"><span>Database</span><input name="new_db" value="${esc(t.db || '')}" list="mx-dbs" placeholder="shop"><datalist id="mx-dbs">${dbs.map((d) => `<option>${esc(d)}</option>`).join('')}</datalist></label>
      <label class="fp-field"><span>Collection</span><input name="new_coll" value="" placeholder="orders"></label>
      <label class="fp-field"><span>Kind</span><select name="new_kind"><option value="collection">Collection</option><option value="capped">Capped (fixed size)</option><option value="timeseries">Time series</option><option value="view">View</option></select></label></div>
      <label class="fp-field"><span>For a capped collection: its size in bytes; for time series: the time field; for a view: the collection it reads and its pipeline</span><input name="new_opt" value="" placeholder="1048576 · timestamp · orders [ { $match: { status: 'paid' } } ]" style="font-family:var(--code)"></label>
      <div class="fp-row">${b('new-create', 'Create', 'class="lg primary"')}</div>`;
  }
  return `<div class="head"><div class="crumbs"><span>${esc(e.name)}</span><span>›</span><b>${esc({ backups: 'Backups', copy: 'Copy a database', new: 'Create a database or collection' }[t.kind])}</b><span style="flex:1"></span>${b('tool-close', ic('X'), 'class="ico" aria-label="Close"')}</div><nav class="ctabs"></nav></div>
    <div class="body">${t.err ? `<div class="fp-notice error">${esc(t.err)}</div>` : ''}${t.ok ? `<div class="fp-notice ok">${esc(t.ok)}</div>` : ''}${body}</div>`;
}

// ── plugins/mongodb/src/style.js ──────────────────────────────────────────────

// The look: FilePilot's colours (light and dark), MongoDB's own way of drawing documents and controls
// (LeafyGreen, MongoDB's open-source design system: its greens, its type colours, 6 px buttons, 12 px cards).

const STYLE = `<style>
.mx { --lg-green: color-mix(in srgb, #00A35C 80%, var(--fp-text)); --lg-btn: #00684A; --lg-on: #fff; --lg-line: var(--fp-border); --lg-panel: var(--fp-card); --lg-sunken: var(--fp-sunken);
  --t-str: color-mix(in srgb, #00A35C 82%, var(--fp-text)); --t-num: color-mix(in srgb, #0498EC 78%, var(--fp-text)); --t-oid: color-mix(in srgb, #B45AF2 80%, var(--fp-text));
  --t-date: color-mix(in srgb, #C98F00 82%, var(--fp-text)); --t-key: var(--fp-text); --t-muted: var(--fp-text-2);
  --code: 'Source Code Pro', 'Fira Code', ui-monospace, Menlo, monospace; display: flex; flex: 1; min-width: 0; min-height: 100%; font-size: 13px; }
.mx button.lg { height: 28px; padding: 0 12px; border-radius: 6px; font-weight: 500; }
.mx button.lg.primary, .mx button.go { background: var(--lg-btn); border: 1px solid var(--lg-btn); color: var(--lg-on); }
.mx button.lg.primary:hover, .mx button.go:hover { background: #00593F; filter: none; }
.mx button.xs { height: 22px; padding: 0 8px; border-radius: 6px; font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; }
.mx button.ico { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--fp-text-2); justify-content: center; }
.mx button.ico:hover { background: var(--fp-hover); color: var(--fp-text); }
.mx .side { flex: 0 0 248px; border-right: 1px solid var(--lg-line); background: var(--lg-sunken); display: flex; flex-direction: column; min-width: 0; }
.mx .conn { display: flex; align-items: center; gap: 8px; padding: 12px; border-bottom: 1px solid var(--lg-line); }
.mx .conn b { display: block; font-weight: 600; } .mx .conn small { color: var(--fp-text-2); font-size: 12px; }
.mx .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--lg-green); }
.mx .over { font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; color: var(--fp-text-2); }
.mx .tree { padding: 4px 8px 12px; display: flex; flex-direction: column; overflow: auto; }
.mx .tree button { height: 28px; border: 0; background: transparent; justify-content: flex-start; gap: 6px; padding: 0 8px; border-radius: 6px; font-weight: 400; color: var(--fp-text); width: 100%; min-width: 0; }
.mx .tree button:hover { background: var(--fp-hover); }
.mx .tree button.coll { padding-left: 28px; } .mx .tree button.on { background: color-mix(in srgb, #00ED64 14%, var(--fp-card)); font-weight: 600; }
.mx .tree .n { margin-left: auto; color: var(--fp-text-2); font-size: 12px; font-weight: 400; } .mx .tree .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mx .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mx .head { padding: 12px 24px 0; border-bottom: 1px solid var(--lg-line); display: flex; flex-direction: column; gap: 8px; }
.mx .crumbs { font-size: 16px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; } .mx .crumbs b { font-weight: 600; } .mx .crumbs span { color: var(--fp-text-2); }
.mx .stats { display: flex; flex-wrap: wrap; gap: 16px; margin-left: auto; } .mx .stats b { font-weight: 600; margin-left: 6px; }
.mx .ctabs { display: flex; flex-wrap: wrap; gap: 2px; }
.mx .ctabs button { height: 36px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; padding: 0 2px; margin-right: 20px; color: var(--fp-text-2); font-weight: 500; gap: 6px; }
.mx .ctabs button[aria-selected="true"] { color: var(--fp-text); font-weight: 600; border-bottom-color: #00ED64; }
.mx .badge { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 24px; border: 1px solid var(--lg-line); background: var(--lg-sunken); color: var(--fp-text-2); font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; white-space: nowrap; }
.mx .badge.green { color: var(--lg-green); border-color: color-mix(in srgb, #00A35C 45%, transparent); background: color-mix(in srgb, #00ED64 10%, transparent); }
.mx .badge.blue { color: var(--t-num); border-color: color-mix(in srgb, #0498EC 45%, transparent); background: color-mix(in srgb, #0498EC 10%, transparent); }
.mx .badge.yellow { color: var(--t-date); border-color: color-mix(in srgb, #FFC010 45%, transparent); background: color-mix(in srgb, #FFC010 10%, transparent); }
.mx .badge.red { color: var(--fp-error); border-color: color-mix(in srgb, var(--fp-error) 45%, transparent); background: color-mix(in srgb, var(--fp-error) 10%, transparent); }
.mx .body { padding: 16px 24px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.mx .qbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-sunken); }
.mx .qbar label { font-weight: 600; color: var(--fp-text-2); }
.mx .qbar input { flex: 1 1 260px; min-width: 0; height: 28px; border: 0; background: transparent; font-family: var(--code); }
.mx .qmore { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; width: 100%; padding: 4px 0 2px; }
.mx .qmore input { font-family: var(--code); height: 28px; }
.mx .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mx .seg { display: flex; gap: 2px; padding: 2px; border-radius: 6px; border: 1px solid var(--lg-line); background: var(--lg-sunken); }
.mx .seg button { width: 28px; height: 24px; border: 0; padding: 0; background: transparent; color: var(--fp-text-2); justify-content: center; }
.mx .seg button[aria-pressed="true"] { background: var(--fp-card); color: var(--fp-text); box-shadow: 0 1px 2px rgba(0,30,43,.25); }
.mx .doc { position: relative; padding: 12px 16px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); font: 13px/20px var(--code); overflow-wrap: anywhere; }
.mx .doc:hover { box-shadow: 0 4px 10px -4px rgba(0,30,43,.3); } .mx .doc .acts { position: absolute; top: 6px; right: 6px; display: none; gap: 2px; background: var(--lg-panel); border-radius: 6px; }
.mx .doc:hover .acts, .mx .doc:focus-within .acts { display: flex; }
.mx .doc.editing { border-color: #00A35C; padding: 8px 0 0; }
.mx .f { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 4px; min-height: 22px; } .mx .f .k { color: var(--t-key); font-weight: 600; } .mx .f .c { color: var(--fp-text-2); }
.mx .f button.fold { width: 14px; height: 14px; padding: 0; border: 0; background: none; color: var(--fp-text-2); align-self: center; }
.mx .f .sp { width: 14px; flex: none; }
.mx .s { color: var(--t-str); } .mx .num { color: var(--t-num); } .mx .oid { color: var(--t-oid); } .mx .date { color: var(--t-date); } .mx .other { color: var(--fp-text-2); }
.mx .erow { display: grid; grid-template-columns: 14px minmax(90px, 160px) 10px minmax(0, 1fr) 104px 60px; gap: 6px; align-items: center; padding: 2px 12px; min-height: 30px; }
.mx .erow.chg { background: color-mix(in srgb, #FFC010 14%, transparent); } .mx .erow.add { background: color-mix(in srgb, #00ED64 12%, transparent); } .mx .erow.rem { background: color-mix(in srgb, var(--fp-error) 14%, transparent); }
.mx .erow.rem input { text-decoration: line-through; opacity: .7; }
.mx .erow input, .mx .erow select { height: 24px; font-family: var(--code); font-size: 13px; padding: 0 6px; min-width: 0; }
.mx .erow select { font-family: inherit; font-size: 12px; }
.mx .erow .k { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.mx .modbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 16px; margin-top: 8px; font-family: Inter, system-ui, sans-serif; background: color-mix(in srgb, #FFC010 16%, var(--lg-panel)); border-top: 1px solid color-mix(in srgb, #FFC010 40%, transparent); border-radius: 0 0 12px 12px; }
.mx .stage { border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); overflow: hidden; }
.mx .stage.off { opacity: .6; } .mx .stage .sh { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--lg-line); }
.mx .stage .sb { display: flex; flex-wrap: wrap; } .mx .stage .ed { flex: 1 1 360px; min-width: 0; border-right: 1px solid var(--lg-line); }
.mx .stage textarea { width: 100%; min-height: 96px; border: 0; border-radius: 0; background: transparent; font: 13px/20px var(--code); padding: 10px 14px; resize: vertical; }
.mx .stage .out { flex: 1 1 300px; min-width: 0; padding: 10px 12px; display: flex; gap: 8px; overflow-x: auto; align-items: flex-start; }
.mx .mini { flex: 0 0 auto; width: 260px; max-width: 100%; overflow-wrap: anywhere; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--lg-line); background: var(--fp-bg); font: 12px/18px var(--code); }
.mx .fieldrow { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 12px 16px; border-top: 1px solid var(--lg-line); }
.mx .fieldrow:first-child { border-top: 0; } .mx .bar { display: flex; height: 10px; border-radius: 3px; overflow: hidden; background: var(--fp-sunken); }
.mx .legend { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; color: var(--fp-text-2); margin-top: 4px; } .mx .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; vertical-align: 0; }
.mx .hist { display: flex; align-items: flex-end; gap: 4px; height: 46px; } .mx .hist div { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
.mx .hist b { width: 100%; background: #00A35C; opacity: .75; border-radius: 2px; display: block; } .mx .hist span { font-size: 11px; color: var(--fp-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.mx table.ix { border-collapse: collapse; width: 100%; } .mx table.ix th { text-align: left; padding: 8px 12px; color: var(--fp-text-2); font-weight: 600; white-space: nowrap; }
.mx table.ix td { padding: 10px 12px; border-top: 1px solid var(--lg-line); vertical-align: middle; }
.mx .key { display: inline-flex; border: 1px solid var(--lg-line); border-radius: 4px; overflow: hidden; font: 12px var(--code); margin: 4px 4px 0 0; } .mx .key span { padding: 0 6px; } .mx .key span + span { background: var(--fp-sunken); color: var(--fp-text-2); }
.mx .box { border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); }
.mx .note { display: flex; gap: 10px; align-items: flex-start; padding: 12px 16px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); }
.mx .note.warn { border-color: color-mix(in srgb, #FFC010 45%, transparent); background: color-mix(in srgb, #FFC010 10%, var(--lg-panel)); }
.mx pre.code { margin: 0; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--fp-sunken); font: 13px/20px var(--code); overflow: auto; white-space: pre; user-select: text; }
.mx .empty { padding: 40px 16px; text-align: center; color: var(--fp-text-2); }
.mx .empty b { display: block; color: var(--fp-text); font-size: 15px; margin-bottom: 4px; }
.mx textarea.json { width: 100%; min-height: 240px; font: 13px/20px var(--code); }
@media (max-width: 720px) { .mx { flex-direction: column; } .mx .side { flex-basis: auto; border-right: 0; border-bottom: 1px solid var(--lg-line); } }
</style>`;

/** The side panel's look (narrow). */
const SIDE_STYLE = `<style>
.ms { display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.ms .over { font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; color: var(--fp-text-2); }
.ms .conn { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 8px; border-radius: 6px; width: 100%; border: 0; background: transparent; justify-content: flex-start; text-align: left; font-weight: 400; }
.ms .conn:hover { background: var(--fp-hover); } .ms .conn .bar { width: 4px; height: 24px; border-radius: 2px; flex: none; }
.ms .conn b { display: block; font-weight: 600; } .ms .conn small { display: block; font-size: 12px; color: var(--fp-text-2); }
.ms .conn .grow { flex: 1; min-width: 0; overflow: hidden; } .ms .open { background: color-mix(in srgb, #00ED64 12%, var(--fp-card)); }
.ms button.go { background: #00684A; border-color: #00684A; color: #fff; } .ms button.go:hover { background: #00593F; }
.ms .found { padding: 10px 12px; border-radius: 12px; border: 1px dashed var(--fp-border); display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.ms code { font-family: 'Source Code Pro', ui-monospace, monospace; font-size: 12px; overflow-wrap: anywhere; }
</style>`;

// ── plugins/mongodb/src/explorer.js ───────────────────────────────────────────

// The explorer tab: one per saved connection. Drawing it, and what its buttons do.

/** The name FilePilot keeps a database's own backups under: its connection and database. */
const snapName = (e, db) => `${e.id}-${db}`;

/** A canonical number ({ $numberLong: '5' }) as a JS number. */
const num = (v) => (v === null || v === undefined ? 0 : typeof v === 'number' ? v : Number(v.$numberInt ?? v.$numberLong ?? v.$numberDouble ?? v.$numberDecimal ?? v));

const errText = (e) => String((e && e.message) || e);

/** Back up before a change, into FilePilot's own folder; a failed backup stops the change. */
async function backupFirst(e, h, db, coll, filter, label) {
  try {
    await api().snapshot(h, { name: snapName(e, db), db, label, collections: [coll], filter: filter || undefined });
  } catch (err) {
    throw new Error(`Could not back up first, so nothing changed: ${errText(err)}`);
  }
}

async function loadDocs(e, tab) {
  tab.err = null;
  try {
    const filter = parseQuery(tab.q.filter, 'The filter');
    const sort = tab.q.sort.trim() ? parseQuery(tab.q.sort, 'The sort') : null;
    const projection = tab.q.project.trim() ? parseQuery(tab.q.project, 'The projection') : null;
    const limit = Math.min(1000, Math.max(1, Number(tab.q.limit) || PAGE));
    const skip = Math.max(0, Number(tab.q.skip) || 0) + tab.page * limit;
    tab.docs = await on(e, (h) => api().find(h, tab.db, tab.coll, filter, { sort, projection, limit, skip, maxTimeMS: 60000 }));
    tab.loads = (tab.loads || 0) + 1;
    const empty = !Object.keys(filter).length;
    tab.count = await on(e, (h) => api().count(h, tab.db, tab.coll, filter, empty && tab.type !== 'view' ? { estimate: true } : { maxTimeMS: 5000 })).catch(() => null);
  } catch (err) {
    tab.docs = tab.docs || [];
    tab.err = errText(err);
  }
}

async function loadStats(e, tab) {
  if (tab.type === 'view') {
    tab.stats = {};
    return;
  }
  try {
    const [r] = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [{ $collStats: { storageStats: {} } }], { limit: 1 }));
    const s = (r && r.storageStats) || {};
    tab.stats = { storageSize: num(s.storageSize), count: num(s.count), avgObjSize: num(s.avgObjSize), nindexes: num(s.nindexes), indexSizes: Object.fromEntries(Object.entries(s.indexSizes || {}).map(([k, v]) => [k, num(v)])) };
  } catch {
    tab.stats = {};
  }
}

async function loadIndexes(e, tab) {
  try {
    const r = await on(e, (h) => api().command(h, tab.db, { listIndexes: tab.coll }));
    const list = (r.cursor && r.cursor.firstBatch) || [];
    const usage = {};
    const stats = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [{ $indexStats: {} }])).catch(() => []);
    for (const s of stats) usage[s.name] = { ops: num(s.accesses && s.accesses.ops), since: s.accesses && s.accesses.since ? new Date(num(s.accesses.since.$date)).toLocaleDateString('en', { day: 'numeric', month: 'short' }) : '' };
    tab.indexes = { list, usage, sizes: (tab.stats && tab.stats.indexSizes) || {} };
  } catch (err) {
    tab.indexes = { err: errText(err) };
  }
}

async function loadValidation(e, tab) {
  try {
    const list = await on(e, (h) => api().collections(h, tab.db));
    const c = list.find((x) => x.name === tab.coll) || { options: {} };
    const o = c.options || {};
    tab.validation = { text: shellOf(o.validator || {}), level: o.validationLevel || 'strict', action: o.validationAction || 'error' };
  } catch (err) {
    tab.validation = { err: errText(err) };
  }
}

const pipelinesKey = (e) => `pipelines:${e.id}`;
async function savedPipelines(e) {
  try {
    const v = JSON.parse((await FilePilotAPI.getSetting(pipelinesKey(e))) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** A stage as typed: the operator's value (a document, a number for $limit and $skip), or the whole stage. */
function stageOf(s) {
  const v = parseShell(s.body);
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && Object.keys(v)[0] === s.op) return v;
  return { [s.op]: v };
}

function pipelineOf(tab, upTo = Infinity) {
  const out = [];
  tab.pipeline.stages.forEach((s, i) => {
    if (i > upTo || !s.on) return;
    try {
      out.push(stageOf(s));
    } catch (err) {
      throw new Error(`Stage ${i + 1} (${s.op}): ${errText(err)}`);
    }
  });
  return out;
}

/** The documents a page shows, as an edit form: one row a field. */
function editFields(doc) {
  return Object.keys(doc).map((k) => {
    const t = typeOf(doc[k]);
    return { key: k, type: EDIT_TYPES.includes(t) ? t : 'Object', text: editText(doc[k]), orig: doc[k], state: 'same' };
  });
}

/** The document an edit form makes (keys checked, values read as their type). */
function docOfFields(fields) {
  const out = {};
  for (const f of fields) {
    if (f.state === 'rem') continue;
    const k = String(f.key || '').trim();
    if (!k) throw new Error('A new field has no name');
    if (k.startsWith('$')) throw new Error(`A field name cannot start with $: ${k}`);
    if (k in out) throw new Error(`Two fields are named ${k}`);
    try {
      out[k] = f.key === '_id' ? f.orig : valueAs(f.type, f.text);
    } catch (err) {
      throw new Error(`${k}: ${errText(err)}`);
    }
  }
  return out;
}

/** What the form says now: its values read into the fields, and each field's state. */
function readEdit(ed, values) {
  ed.fields.forEach((f, n) => {
    if (typeof values[`ev_${n}`] === 'string') f.text = values[`ev_${n}`];
    if (typeof values[`et_${n}`] === 'string') f.type = values[`et_${n}`];
    if (typeof values[`ek_${n}`] === 'string') f.key = values[`ek_${n}`];
    if (f.state === 'add' || f.state === 'rem') return;
    try {
      f.state = same(valueAs(f.type, f.text), f.orig) ? 'same' : 'chg';
    } catch {
      f.state = 'chg';
    }
  });
}

FilePilotAPI.registerPanel('explorer', {
  title: 'MongoDB',
  icon: 'Database',
  async render(ctx) {
    const id = ctx && ctx.state && ctx.state.conn;
    const e = await entryOf(id);
    if (!e) return `${STYLE}<div class="fp-fill"><div class="mx"><div class="empty" style="margin:auto"><b>This connection is no longer saved</b>Open it again from the MongoDB panel.</div></div></div>`;
    const ws = wsOf(id);
    const first = ws.dbs === null;
    if (first) await loadDbs(ws, e);
    // Opened for a collection or a saved pipeline (the side panel, My queries).
    const want = ws.want || (first && ctx.state.db ? ctx.state : null);
    ws.want = null;
    if (want && (ws.dbs || []).some((d) => d.name === want.db)) {
      ws.expanded[want.db] = true;
      if (!ws.colls[want.db]) await loadColls(ws, e, want.db).catch(() => {});
      const c = (ws.colls[want.db] || []).find((x) => x.name === want.coll);
      if (c) {
        ws.tool = null;
        const t = ws.tabs.find((x) => x.db === want.db && x.coll === c.name) || newTab(ws, want.db, c);
        ws.active = t.id;
        if (want.pipeline) {
          t.view = 'agg';
          t.pipeline = { ...t.pipeline, name: want.pipeline.name, stages: want.pipeline.stages.map((s) => ({ ...s })), previews: {}, out: null };
        }
      }
    } else if (first && (ws.dbs || []).length === 1) {
      ws.expanded[ws.dbs[0].name] = true;
      await loadColls(ws, e, ws.dbs[0].name).catch(() => {});
    }
    const info = opened.get(id) ? opened.get(id).info : null;
    const tab = ws.tabs.find((t) => t.id === ws.active) || null;
    let main;
    let grids = null;
    if (ws.tool) main = drawTool(e, ws);
    else if (!tab) main = drawOverview(e, ws);
    else {
      if (tab.stats === null) await loadStats(e, tab);
      if (tab.view === 'docs' && tab.docs === null) await loadDocs(e, tab);
      if (tab.view === 'indexes' && !tab.indexes) await loadIndexes(e, tab);
      if (tab.view === 'validation' && !tab.validation) await loadValidation(e, tab);
      if (tab.view === 'agg' && !tab.savedPipelines) tab.savedPipelines = (await savedPipelines(e)).filter((p) => p.db === tab.db && p.coll === tab.coll);
      const body = { docs: drawDocs, agg: drawAggregations, schema: drawSchema, indexes: drawIndexes, validation: drawValidation }[tab.view](e, tab);
      if (tab.view === 'docs' && tab.mode === 'table' && (tab.docs || []).length) grids = { docs: gridOf(e, tab) };
      const strip = ws.tabs.length > 1 ? `<div class="ctabs" role="tablist" style="padding:0 16px;border-bottom:1px solid var(--lg-line);background:var(--lg-sunken)">${ws.tabs.map((t) => `<span style="display:inline-flex;align-items:center">${`<button data-action="tab:${t.id}" role="tab" aria-selected="${t.id === ws.active}" style="height:32px;margin-right:4px">${esc(t.coll)}</button>`}<button data-action="close:${t.id}" class="ico" aria-label="Close ${esc(t.coll)}" style="width:20px;height:20px;margin-right:12px"><i data-icon="X"></i></button></span>`).join('')}</div>` : '';
      const note = ws.note ? `<div class="fp-notice ${ws.note.kind === 'error' ? 'error' : ws.note.kind === 'ok' ? 'ok' : ''}">${esc(ws.note.text)}</div>` : '';
      main = `${strip}${drawHead(e, tab)}<div class="body">${note}${body}</div>`;
    }
    const html = `${STYLE}<div class="fp-fill"><div class="mx">${drawTree(ws, e, info)}<div class="main">${main}</div></div></div>`;
    return grids ? { html, grids } : html;
  },

  async onAction(action, values, ctx) {
    const id = ctx && ctx.state && ctx.state.conn;
    const e = await entryOf(id);
    if (!e) return;
    const ws = wsOf(id);
    if (ws.dbs === null) await loadDbs(ws, e);
    ws.note = null;
    const tab = ws.tabs.find((t) => t.id === ws.active) || null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    const say = (kind, text) => (ws.note = { kind, text });
    // What was typed, kept with the tab.
    if (tab) {
      for (const k of ['filter', 'sort', 'project']) if (typeof values[k] === 'string') tab.q[k] = values[k];
      if (typeof values.limit === 'string') tab.q.limit = Math.min(1000, Math.max(1, Number(values.limit) || PAGE));
      if (typeof values.skip === 'string') tab.q.skip = Math.max(0, Number(values.skip) || 0);
      if (tab.editing) readEdit(tab.editing, values);
      if (tab.inserting && typeof values.insert === 'string') tab.inserting.text = values.insert;
      if (tab.bulk && typeof values.bulkupdate === 'string') tab.bulk.text = values.bulkupdate;
      const p = tab.pipeline;
      if (typeof values.pipeline_name === 'string') p.name = values.pipeline_name;
      p.stages.forEach((s, n) => {
        if (typeof values[`stage_${n}`] === 'string') s.body = values[`stage_${n}`];
      });
      if (tab.creating) {
        if (typeof values.ix_keys === 'string') tab.creating.keys = values.ix_keys;
        if (typeof values.ix_ttl === 'string') tab.creating.ttl = values.ix_ttl;
        if (typeof values.ix_name === 'string') tab.creating.name = values.ix_name;
        tab.creating.unique = values.ix_unique === true;
        tab.creating.sparse = values.ix_sparse === true;
      }
      if (tab.validation && typeof values.validator === 'string') Object.assign(tab.validation, { text: values.validator, level: String(values.vlevel || tab.validation.level), action: String(values.vaction || tab.validation.action) });
    }
    const reload = async () => {
      if (!tab) return;
      tab.docs = null;
      tab.stats = null;
      await loadDocs(e, tab);
    };
    try {
      switch (verb) {
        // ── The tree, tabs and tools ──
        case 'node': {
          const d = (ws.dbs || [])[Number(arg)];
          if (!d) break;
          ws.expanded[d.name] = !ws.expanded[d.name];
          if (ws.expanded[d.name] && !ws.colls[d.name]) await loadColls(ws, e, d.name);
          break;
        }
        case 'open': {
          const [di, ci] = arg.split('#').map(Number);
          const d = (ws.dbs || [])[di];
          const c = d && (ws.colls[d.name] || [])[ci];
          if (!c) break;
          ws.tool = null;
          const have = ws.tabs.find((t) => t.db === d.name && t.coll === c.name);
          if (have) ws.active = have.id;
          else newTab(ws, d.name, c);
          break;
        }
        case 'tab':
          ws.active = arg;
          ws.tool = null;
          break;
        case 'close': {
          ws.tabs = ws.tabs.filter((t) => t.id !== arg);
          if (ws.active === arg) ws.active = ws.tabs.length ? ws.tabs[ws.tabs.length - 1].id : null;
          break;
        }
        case 'refresh-all':
          ws.dbs = null;
          ws.colls = {};
          await loadDbs(ws, e);
          for (const db of Object.keys(ws.expanded).filter((k) => ws.expanded[k])) await loadColls(ws, e, db).catch(() => {});
          for (const t of ws.tabs) Object.assign(t, { docs: null, stats: null, indexes: null, validation: null });
          break;
        case 'view':
          if (!tab) break;
          tab.view = arg;
          if (arg === 'indexes') tab.indexes = null;
          if (arg === 'validation' && !(tab.validation && tab.validation.fromSchema)) tab.validation = null;
          break;
        case 'tool': {
          const db = tab ? tab.db : (ws.dbs || [])[0] && ws.dbs[0].name;
          if (arg === 'backups') ws.tool = { kind: 'backups', db, snapshots: db ? await api().snapshots(snapName(e, db)) : [] };
          else if (arg === 'copy') ws.tool = { kind: 'copy', db, conns: await connections() };
          break;
        }
        case 'new-coll':
          ws.tool = { kind: 'new', db: tab ? tab.db : '' };
          break;
        case 'tool-close':
          ws.tool = null;
          break;
        case 'tool-db': {
          ws.tool.db = String(values.tool_db || ws.tool.db);
          ws.tool.snapshots = await api().snapshots(snapName(e, ws.tool.db));
          break;
        }

        // ── Documents ──
        case 'find':
          if (!tab) break;
          tab.page = 0;
          tab.editing = null;
          tab.view = tab.view === 'docs' ? 'docs' : tab.view;
          await reload();
          break;
        case 'reset':
          if (!tab) break;
          Object.assign(tab.q, { filter: '', sort: '', project: '', skip: 0, limit: PAGE });
          tab.page = 0;
          if (tab.view === 'schema') tab.schema = null;
          else await reload();
          break;
        case 'more':
          tab.q.more = !tab.q.more;
          break;
        case 'page':
          tab.page = Math.max(0, tab.page + (arg === 'next' ? 1 : -1));
          tab.editing = null;
          await loadDocs(e, tab);
          break;
        case 'mode':
          tab.mode = arg;
          tab.editing = null;
          break;
        case 'fold':
          tab.open[arg] = !tab.open[arg];
          return;
        case 'view-json':
          tab.viewing = Number(arg);
          break;
        case 'view-close':
          tab.viewing = null;
          break;
        case 'edit':
          tab.editing = { i: Number(arg), fields: editFields(tab.docs[Number(arg)]), err: null };
          tab.viewing = null;
          break;
        case 'edit-cancel':
          tab.editing = null;
          break;
        case 'efield-add': {
          const n = Number(arg);
          tab.editing.fields.splice(n + 1, 0, { key: '', type: 'String', text: '', state: 'add' });
          break;
        }
        case 'efield-rem': {
          const f = tab.editing.fields[Number(arg)];
          if (f.state === 'add') tab.editing.fields.splice(Number(arg), 1);
          else if (f.state === 'rem') {
            f.state = 'same';
            readEdit(tab.editing, {});
          } else f.state = 'rem';
          break;
        }
        case 'edit-save': {
          const ed = tab.editing;
          const before = tab.docs[ed.i];
          try {
            const after = docOfFields(ed.fields);
            const u = updateFor(before, after);
            if (!u) {
              tab.editing = null;
              break;
            }
            const r = await on(e, async (h) => {
              await backupFirst(e, h, tab.db, tab.coll, { _id: before._id }, `before an edit of ${tab.coll}`);
              return u.update ? api().updateOne(h, tab.db, tab.coll, u.filter, u.update) : api().replaceOne(h, tab.db, tab.coll, u.filter, u.replacement);
            });
            if (num(r.matched) === 0) {
              ed.err = 'This document changed since it was shown (or was removed), so nothing was saved: Cancel, and open it again.';
              break;
            }
            tab.editing = null;
            say('ok', `Saved: ${plural(u.changes.length, 'field')} changed (the document as it was is in FilePilot's backups).`);
            await reload();
          } catch (err) {
            ed.err = errText(err);
          }
          break;
        }
        case 'delete': {
          const d = tab.docs[Number(arg)];
          const r = await on(e, async (h) => {
            await backupFirst(e, h, tab.db, tab.coll, { _id: d._id }, `before removing a document of ${tab.coll}`);
            return api().deleteOne(h, tab.db, tab.coll, { _id: d._id });
          });
          say(num(r.deleted) ? 'ok' : 'error', num(r.deleted) ? 'Removed (a copy is in FilePilot’s backups).' : 'It was already gone.');
          await reload();
          break;
        }
        case 'clone': {
          const d = { ...tab.docs[Number(arg)] };
          delete d._id;
          tab.inserting = { text: shellOf(d), err: null };
          break;
        }
        case 'insert':
          tab.inserting = { text: '{\n  \n}', err: null };
          break;
        case 'insert-cancel':
          tab.inserting = null;
          break;
        case 'insert-save': {
          try {
            const v = parseShell(tab.inserting.text);
            const list = Array.isArray(v) ? v : [v];
            if (!list.length || list.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) throw new Error('Write a document { … }, or a list [ { … }, { … } ]');
            const r = await on(e, (h) => (list.length === 1 ? api().insertOne(h, tab.db, tab.coll, list[0]) : api().insertMany(h, tab.db, tab.coll, list)));
            tab.inserting = null;
            say('ok', list.length === 1 ? 'Inserted 1 document.' : `Inserted ${plural(num(r.insertedCount), 'document')}.`);
            await reload();
          } catch (err) {
            tab.inserting.err = errText(err);
          }
          break;
        }
        case 'export':
          tab.exporting = !tab.exporting;
          break;
        case 'export-run': {
          tab.exporting = false;
          const all = values.export_all === true;
          const r = await on(e, (h) =>
            api().export(h, tab.db, tab.coll, {
              format: arg,
              filter: all ? {} : parseQuery(tab.q.filter),
              sort: !all && tab.q.sort.trim() ? parseQuery(tab.q.sort, 'The sort') : undefined,
              projection: !all && tab.q.project.trim() ? parseQuery(tab.q.project, 'The projection') : undefined,
              name: tab.coll,
            }),
          );
          if (r) say('ok', `Exported ${plural(r.documents, 'document')} to ${r.path}`);
          break;
        }
        case 'import': {
          const r = await on(e, (h) => api().import(h, tab.db, tab.coll, {}));
          if (r) {
            say(r.failed ? 'error' : 'ok', `Imported ${plural(r.documents, 'document')} from ${r.path.split(/[\\/]/).pop()}${r.failed ? `; ${r.failed} failed (${(r.errors || []).slice(0, 2).map((x) => `line ${x.line}: ${x.message}`).join('; ')})` : ''}.`);
            await reload();
          }
          break;
        }
        case 'bulk': {
          const filter = parseQuery(tab.q.filter);
          const count = await on(e, (h) => api().count(h, tab.db, tab.coll, filter, { maxTimeMS: 15000 }));
          tab.bulk = { kind: arg, text: tab.bulk && tab.bulk.kind === arg ? tab.bulk.text : '{\n  $set: {\n    \n  }\n}', count, err: null };
          break;
        }
        case 'bulk-cancel':
          tab.bulk = null;
          break;
        case 'bulk-run': {
          const bk = tab.bulk;
          try {
            const filter = parseQuery(tab.q.filter);
            let update = null;
            if (bk.kind === 'update') {
              update = parseShell(bk.text);
              const ok = Array.isArray(update) || (update && typeof update === 'object' && Object.keys(update).length && Object.keys(update).every((k) => k.startsWith('$')));
              if (!ok) throw new Error('An update needs operators, e.g. { $set: { status: "paid" } }, or a pipeline [ … ]');
            }
            const r = await on(e, async (h) => {
              await backupFirst(e, h, tab.db, tab.coll, filter, `before ${bk.kind === 'delete' ? 'deleting' : 'updating'} documents of ${tab.coll}`);
              return bk.kind === 'delete' ? api().deleteMany(h, tab.db, tab.coll, filter) : api().updateMany(h, tab.db, tab.coll, filter, update);
            });
            tab.bulk = null;
            say('ok', bk.kind === 'delete' ? `Deleted ${plural(num(r.deleted), 'document')} (copies in FilePilot's backups).` : `Updated ${plural(num(r.modified), 'document')} of ${num(r.matched)} matching (as they were: in FilePilot's backups).`);
            await reload();
          } catch (err) {
            bk.err = errText(err);
          }
          break;
        }

        // ── The table view (FilePilot's spreadsheet) ──
        case 'grid-save': {
          const ch = JSON.parse(String(values.changes || '{}'));
          const docs = tab.docs || [];
          const plans = [];
          for (const up of ch.updates || []) {
            const before = docs[up.row];
            if (!before) continue;
            const after = { ...before };
            for (const [col, v] of Object.entries(up.values || {})) {
              const t = col in before ? typeOf(before[col]) : 'String';
              after[col] = v === null ? null : typeof v === 'boolean' ? v : valueAs(t, String(v));
            }
            const u = updateFor(before, after);
            if (u) plans.push(u);
          }
          const dels = (ch.deletes || []).map((r) => docs[r]).filter(Boolean);
          const ids = [...plans.map((p) => p.filter._id), ...dels.map((d) => d._id)];
          if (!ids.length) break;
          let stale = 0;
          await on(e, async (h) => {
            await backupFirst(e, h, tab.db, tab.coll, { _id: { $in: ids } }, `before changes in the table of ${tab.coll}`);
            for (const p of plans) if (num((await api().updateOne(h, tab.db, tab.coll, p.filter, p.update)).matched) === 0) stale++;
            for (const d of dels) await api().deleteOne(h, tab.db, tab.coll, { _id: d._id });
          });
          say(stale ? 'error' : 'ok', `${plans.length ? `${plural(plans.length - stale, 'document')} changed` : ''}${plans.length && dels.length ? ', ' : ''}${dels.length ? `${plural(dels.length, 'document')} removed` : ''}${stale ? `; ${plural(stale, 'document')} had changed since they were shown and were left as they are` : ''}.`);
          await reload();
          break;
        }
        case 'grid-sort':
          tab.q.sort = `{ ${/^[A-Za-z_$][\w$]*$/.test(String(values.name)) ? values.name : JSON.stringify(String(values.name))}: ${values.dir === 'desc' ? -1 : 1} }`;
          tab.page = 0;
          await loadDocs(e, tab);
          break;
        case 'grid-page':
          tab.page = Math.max(0, tab.page + (values.dir === 'next' ? 1 : -1));
          await loadDocs(e, tab);
          break;

        // ── Aggregations ──
        case 'agg-add':
          tab.pipeline.stages.push({ op: '$match', body: '{\n  \n}', on: true });
          break;
        case 'agg-rem':
          tab.pipeline.stages.splice(Number(arg), 1);
          tab.pipeline.previews = {};
          break;
        case 'agg-up': {
          const n = Number(arg);
          const s = tab.pipeline.stages;
          if (n > 0) [s[n - 1], s[n]] = [s[n], s[n - 1]];
          tab.pipeline.previews = {};
          break;
        }
        case 'agg-on':
          tab.pipeline.stages[Number(arg)].on = !tab.pipeline.stages[Number(arg)].on;
          tab.pipeline.previews = {};
          break;
        case 'agg-op': {
          const n = Number(arg);
          const op = String(values[`op_${n}`] || '');
          if (op) tab.pipeline.stages[n].op = op;
          delete tab.pipeline.previews[n];
          break;
        }
        case 'agg-preview':
        case 'agg-run': {
          const p = tab.pipeline;
          p.err = null;
          try {
            const full = pipelineOf(tab);
            if (verb === 'agg-run') {
              const t0 = Date.now();
              const docs = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, full, { maxTimeMS: 120000 }));
              p.out = { docs, ms: Date.now() - t0 };
            }
            // Each stage's output: a sample of 3 (stages that write, $out and $merge, never run for a preview).
            const upTo = verb === 'agg-preview' ? [Number(arg)] : p.stages.map((_, n) => n);
            for (const n of upTo.slice(0, 12)) {
              if (!p.stages[n].on) continue;
              const part = pipelineOf(tab, n);
              if (part.some((s) => '$out' in s || '$merge' in s)) {
                p.previews[n] = { docs: [], err: 'Writes its result into a collection: run the pipeline to do it.' };
                continue;
              }
              p.previews[n] = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [...part, { $limit: 3 }], { maxTimeMS: 30000 }))
                .then((docs) => ({ docs }))
                .catch((err) => ({ docs: [], err: errText(err) }));
            }
          } catch (err) {
            p.err = errText(err);
          }
          break;
        }
        case 'agg-explain': {
          const plan = await on(e, (h) => api().command(h, tab.db, { explain: { aggregate: tab.coll, pipeline: pipelineOf(tab), cursor: {} }, verbosity: 'queryPlanner' }));
          tab.pipeline.code = { lang: 'explain', text: shellOf(plan.stages || plan.queryPlanner || plan) };
          break;
        }
        case 'agg-code':
          tab.pipeline.code = { lang: arg, text: codeOf(arg, tab.db, tab.coll, { pipeline: pipelineOf(tab) }) };
          break;
        case 'agg-code-close':
          tab.pipeline.code = null;
          break;
        case 'agg-save': {
          const p = tab.pipeline;
          const name = p.name.trim() || `${tab.coll} pipeline`;
          p.name = name;
          const all = (await savedPipelines(e)).filter((x) => !(x.name === name && x.db === tab.db && x.coll === tab.coll));
          all.unshift({ name, db: tab.db, coll: tab.coll, stages: p.stages.map((s) => ({ op: s.op, body: s.body, on: s.on })) });
          await FilePilotAPI.saveSetting(pipelinesKey(e), JSON.stringify(all.slice(0, 100)));
          tab.savedPipelines = all.filter((x) => x.db === tab.db && x.coll === tab.coll);
          say('ok', `Saved “${name}”: it is in My queries in the MongoDB panel.`);
          break;
        }
        case 'agg-load': {
          const x = (tab.savedPipelines || [])[Number(values.pipeline_pick)];
          if (x) tab.pipeline = { ...tab.pipeline, name: x.name, stages: x.stages.map((s) => ({ ...s })), previews: {}, out: null };
          break;
        }
        case 'agg-view': {
          const name = tab.pipeline.name.trim();
          if (!name || /\s/.test(name)) throw new Error('Name the pipeline first (no spaces): the view gets that name');
          await on(e, (h) => api().command(h, tab.db, { create: name, viewOn: tab.coll, pipeline: pipelineOf(tab) }));
          await loadColls(ws, e, tab.db);
          say('ok', `Made the view ${name} on ${tab.coll}.`);
          break;
        }
        case 'agg-export': {
          const r = await on(e, (h) => api().export(h, tab.db, tab.coll, { pipeline: pipelineOf(tab), format: 'json', name: tab.pipeline.name || tab.coll }));
          if (r) say('ok', `Exported ${plural(r.documents, 'document')} to ${r.path}`);
          break;
        }

        // ── Schema ──
        case 'analyze': {
          try {
            const filter = parseQuery(tab.q.filter);
            const docs = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [{ $match: filter }, { $sample: { size: 1000 } }], { maxTimeMS: 60000 }));
            tab.schema = { fields: analyze(docs), n: docs.length };
          } catch (err) {
            tab.schema = { err: errText(err) };
          }
          tab.view = 'schema';
          break;
        }
        case 'schema-rules':
          tab.validation = { text: shellOf(jsonSchemaOf(tab.schema.fields)), level: 'moderate', action: 'warn', fromSchema: true, ok: 'Made from the sample: check them, then Update rules. Moderate and Warn first, so nothing is refused yet.' };
          tab.view = 'validation';
          break;

        // ── Indexes ──
        case 'ix-refresh':
          tab.stats = null;
          await loadStats(e, tab);
          await loadIndexes(e, tab);
          break;
        case 'ix-new':
          tab.creating = { keys: '{ field: 1 }', unique: false, sparse: false, ttl: '', name: '', err: null };
          break;
        case 'ix-cancel':
          tab.creating = null;
          break;
        case 'ix-create': {
          const c = tab.creating;
          try {
            const key = parseQuery(c.keys, 'The keys');
            if (!Object.keys(key).length) throw new Error('Give at least one field: { field: 1 }');
            const spec = { key, name: c.name.trim() || Object.entries(key).map(([k, v]) => `${k}_${typeof v === 'string' ? v : num(v)}`).join('_') };
            if (c.unique) spec.unique = true;
            if (c.sparse) spec.sparse = true;
            if (String(c.ttl).trim()) spec.expireAfterSeconds = { $numberInt: String(Math.max(0, Math.floor(Number(c.ttl)) || 0)) };
            await on(e, (h) => api().command(h, tab.db, { createIndexes: tab.coll, indexes: [spec] }));
            tab.creating = null;
            say('ok', `Made the index ${spec.name}.`);
            tab.stats = null;
            await loadStats(e, tab);
            await loadIndexes(e, tab);
          } catch (err) {
            c.err = errText(err);
          }
          break;
        }
        case 'ix-hide':
        case 'ix-unhide':
          await on(e, (h) => api().command(h, tab.db, { collMod: tab.coll, index: { name: arg, hidden: verb === 'ix-hide' } }));
          say('ok', verb === 'ix-hide' ? `${arg} is hidden from queries (and kept up to date): if nothing slows down, drop it.` : `${arg} is used by queries again.`);
          await loadIndexes(e, tab);
          break;
        case 'ix-drop':
          await on(e, (h) => api().command(h, tab.db, { dropIndexes: tab.coll, index: arg }));
          say('ok', `Dropped ${arg}.`);
          tab.stats = null;
          await loadStats(e, tab);
          await loadIndexes(e, tab);
          break;

        // ── Validation ──
        case 'val-save': {
          const v = tab.validation;
          v.ok = null;
          v.err = null;
          try {
            const validator = parseQuery(v.text, 'The rules');
            await on(e, (h) => api().command(h, tab.db, { collMod: tab.coll, validator, validationLevel: v.level, validationAction: v.action }));
            v.fromSchema = false;
            v.ok = 'The rules are in place.';
          } catch (err) {
            v.err = errText(err);
          }
          break;
        }

        // ── Tools ──
        case 'backup-db': {
          const d = (ws.dbs || [])[Number(arg)];
          const r = d && (await on(e, (h) => api().backup(h, d.name, { name: d.name })));
          if (r) say('ok', `Backed up ${d.name}: ${plural(r.collections, 'collection')}, ${plural(r.documents, 'document')}, ${plural(r.indexes, 'index', 'indexes')} to ${r.path}`);
          break;
        }
        case 'backup-run': {
          const db = String(values.tool_db || ws.tool.db);
          const r = await on(e, (h) => api().backup(h, db, { name: db }));
          if (r) ws.tool.ok = `Backed up ${db}: ${plural(r.collections, 'collection')}, ${plural(r.views, 'view')}, ${plural(r.documents, 'document')} to ${r.path}`;
          break;
        }
        case 'restore-run': {
          const db = String(values.tool_db || ws.tool.db);
          const r = await on(e, (h) => api().restore(h, db));
          if (r) {
            ws.tool.ok = `Restored ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} into ${db}${r.notes && r.notes.length ? `. ${r.notes.join(' ')}` : ''}`;
            await loadColls(ws, e, db).catch(() => {});
            for (const t of ws.tabs.filter((x) => x.db === db)) Object.assign(t, { docs: null, stats: null, indexes: null });
          }
          break;
        }
        case 'snap-restore': {
          const s = (ws.tool.snapshots || [])[Number(arg)];
          const r = s && (await on(e, (h) => api().restoreSnapshot(h, { name: snapName(e, ws.tool.db), db: ws.tool.db, file: s.file })));
          if (r) {
            ws.tool.ok = `Put back ${plural(r.documents, 'document')} as they were ${new Date(s.made * 1000).toLocaleString('en')}.`;
            for (const t of ws.tabs.filter((x) => x.db === ws.tool.db)) Object.assign(t, { docs: null, stats: null });
          }
          break;
        }
        case 'copy-run': {
          const fromDb = String(values.copy_from || ws.tool.db);
          const toDb = String(values.copy_to || '').trim();
          if (!toDb) throw new Error('Name the database to copy into');
          const target = (await connections()).find((x) => x.id === String(values.copy_conn || e.id)) || e;
          if (target.id === e.id && toDb === fromDb) throw new Error('Copy into another database');
          const a = await connect(e, specOf(e));
          const bConn = await connect(target, specOf(target));
          const r = await api().copy(a.handle, bConn.handle, { fromDb, toDb });
          if (r) ws.tool.ok = `Copied ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} into ${toDb} on ${target.name}${r.notes && r.notes.length ? `. ${r.notes.join(' ')}` : ''}`;
          break;
        }
        case 'new-create': {
          const db = String(values.new_db || '').trim();
          const name = String(values.new_coll || '').trim();
          if (!db || !name) throw new Error('Name the database and the collection');
          const kind = String(values.new_kind || 'collection');
          const opt = String(values.new_opt || '').trim();
          const cmd = { create: name };
          if (kind === 'capped') Object.assign(cmd, { capped: true, size: { $numberLong: String(Math.max(4096, Number(opt) || 1048576)) } });
          if (kind === 'timeseries') Object.assign(cmd, { timeseries: { timeField: opt || 'timestamp' } });
          if (kind === 'view') {
            const m = /^(\S+)\s*([\s\S]*)$/.exec(opt);
            if (!m) throw new Error('For a view: the collection it reads, then its pipeline, e.g. orders [ { $match: { status: "paid" } } ]');
            Object.assign(cmd, { viewOn: m[1], pipeline: m[2].trim() ? parseShell(m[2]) : [] });
          }
          await on(e, (h) => api().command(h, db, cmd));
          await loadDbs(ws, e);
          ws.expanded[db] = true;
          const colls = await loadColls(ws, e, db);
          const c = colls.find((x) => x.name === name);
          ws.tool = null;
          if (c) newTab(ws, db, c);
          say('ok', `Made ${kind === 'view' ? 'the view' : 'the collection'} ${db}.${name}.`);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      if (ws.tool) ws.tool.err = errText(err);
      else if (tab) tab.err = errText(err);
      else say('error', errText(err));
    }
  },
});

// ── plugins/mongodb/src/steps.js ──────────────────────────────────────────────

// Workflow blocks: back up, restore, export a query, import a file, copy into another, run a command, check.

/** A step's connection, open (FilePilot 0.9.1's MongoDB). */
async function stepConn(name) {
  const e = await byName(name);
  return { e, run: (fn) => withConn(e, specOf(e), fn) };
}

function needs(ctx, call) {
  if (!ctx || typeof ctx[call] !== 'function') throw new Error('This block needs FilePilot 0.9.1 or later: update FilePilot');
}

function localPath(loc, what) {
  if (!loc || !loc.path) throw new Error(`Choose ${what}`);
  if (loc.server) throw new Error(`Choose ${what} on this computer (another step can download or upload the file)`);
  return String(loc.path).replace(/[\\/]+$/, '');
}

/** "{database}-{date}.mongo.gz" with its words filled in. */
function fileName(pattern, words) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
  return String(pattern || '')
    .replace(/\{(\w+)\}/g, (m, k) => (k === 'date' ? date : k === 'time' ? time : words[k] !== undefined ? String(words[k]) : m))
    .replace(/[\\/:*?"<>|]+/g, '_');
}

const sep = (folder) => (folder.includes('\\') ? '\\' : '/');
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

FilePilotAPI.registerStep('backup', async (params, ctx) => {
  needs(ctx, 'mongoBackup');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  if (!db) throw new Error('Name the database to back up');
  const folder = localPath(params.folder, 'a folder for the backup');
  let name = fileName(params.name || '{database}-{date}.mongo.gz', { database: db, connection: e.name });
  if (!/\.mongo\.gz$/i.test(name)) name = `${name.replace(/\.gz$/i, '')}.mongo.gz`;
  const to = `${folder}${sep(folder)}${name}`;
  const collections = list(params.collections);
  const r = await run((h) => ctx.mongoBackup(h, { db, to, collections: collections.length ? collections : undefined }));
  return { message: `Backed up ${db} on ${e.name}: ${plural(r.collections, 'collection')}, ${plural(r.documents, 'document')} → ${name}`, values: { mongoBackupFile: to, mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('restore', async (params, ctx) => {
  needs(ctx, 'mongoRestore');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  if (!db) throw new Error('Name the database to restore into');
  const from = localPath(params.file, 'the .mongo.gz backup');
  const r = await run((h) => ctx.mongoRestore(h, { db, from, backupName: snapName(e, db) }));
  return { message: `Restored ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} of ${from.split(/[\\/]/).pop()} into ${db} on ${e.name} (backed up first)`, values: { mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('export', async (params, ctx) => {
  needs(ctx, 'mongoExport');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  const collection = String(params.collection || '').trim();
  if (!db || !collection) throw new Error('Name the database and the collection');
  const format = ['json', 'jsonl', 'csv'].includes(params.format) ? params.format : 'json';
  const filter = parseQuery(params.filter, 'The filter');
  const folder = localPath(params.folder, 'a folder for the file');
  const name = fileName(params.name || `{collection}-{date}.${format}`, { collection, database: db });
  const to = `${folder}${sep(folder)}${name}`;
  const r = await run((h) => ctx.mongoExport(h, { db, collection, to, format, filter }));
  return { message: `Exported ${plural(r.documents, 'document')} of ${db}.${collection} (${e.name}) → ${name}`, values: { mongoExportFile: to, mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('import', async (params, ctx) => {
  needs(ctx, 'mongoImport');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  const collection = String(params.collection || '').trim();
  if (!db || !collection) throw new Error('Name the database and the collection');
  const from = localPath(params.file, 'the JSON or CSV file');
  const r = await run((h) => ctx.mongoImport(h, { db, collection, from, mode: params.mode === 'upsert' ? 'upsert' : 'insert', dropFirst: params.dropFirst === true, backupName: snapName(e, db) }));
  for (const x of (r.errors || []).slice(0, 5)) await ctx.log(`Line ${x.line}: ${x.message}`);
  const msg = `Imported ${plural(r.documents, 'document')} of ${from.split(/[\\/]/).pop()} into ${db}.${collection} (${e.name})${r.failed ? `; ${r.failed} failed` : ''}`;
  return { status: r.failed ? 'warn' : 'ok', message: msg, values: { mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('copy', async (params, ctx) => {
  needs(ctx, 'mongoCopy');
  const src = await stepConn(params.from);
  const dst = await stepConn(params.to);
  const fromDb = String(params.fromDatabase || '').trim();
  const toDb = String(params.toDatabase || '').trim() || fromDb;
  if (!fromDb) throw new Error('Name the database to copy');
  if (src.e.id === dst.e.id && fromDb === toDb) throw new Error('Copy into another database (or another connection)');
  const collections = list(params.collections);
  const r = await src.run(async (a) => dst.run((b) => ctx.mongoCopy(a, { db: fromDb, to: b, toDb, collections: collections.length ? collections : undefined, backupName: snapName(dst.e, toDb) })));
  return { message: `Copied ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} of ${fromDb} (${src.e.name}) into ${toDb} (${dst.e.name}) — backed up first`, values: { mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('command', async (params, ctx) => {
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim() || 'admin';
  let command;
  try {
    command = parseShell(String(params.command || ''));
  } catch (err) {
    throw new Error(`The command: ${err.message}`);
  }
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw new Error('Write the command as a document, e.g. { compact: "orders" }');
  if (ctx && ctx.mayChangeProduction === false && e.production) {
    const name = String(Object.keys(command)[0] || '').toLowerCase();
    if (!['ping', 'dbstats', 'collstats', 'listindexes', 'listcollections', 'count', 'distinct', 'serverstatus', 'buildinfo', 'hello'].includes(name)) throw new Error(`${e.name} is marked as production: this workflow may not change production servers (turn that on in its settings)`);
  }
  const r = await run((h) => FilePilotAPI.mongo.command(h, db, command));
  const text = shellOf(r);
  await ctx.log(text.length > 2000 ? `${text.slice(0, 2000)}…` : text);
  return { message: `Ran ${Object.keys(command)[0]} on ${db} (${e.name})${r.ok !== undefined ? `: ok ${num(r.ok)}` : ''}`, values: { mongoResult: text.slice(0, 20000) } };
});

const CONDITIONS = {
  more: (n, x) => n > x,
  fewer: (n, x) => n < x,
  any: (n) => n > 0,
  none: (n) => n === 0,
};

FilePilotAPI.registerStep('check', async (params, ctx) => {
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  const collection = String(params.collection || '').trim();
  if (!db || !collection) throw new Error('Name the database and the collection');
  const filter = parseQuery(params.filter, 'The filter');
  const n = await run((h) => FilePilotAPI.mongo.count(h, db, collection, filter, { maxTimeMS: 60000 }));
  const when = CONDITIONS[params.when] ? params.when : 'any';
  const limit = Number(params.number) || 0;
  const what = `${plural(n, 'document')} of ${db}.${collection} (${e.name}) match`;
  if (CONDITIONS[when](n, limit)) return { status: 'error', message: `Stopped: ${what}${when === 'more' ? `, more than ${limit}` : when === 'fewer' ? `, fewer than ${limit}` : ''}`, values: { mongoCount: String(n) } };
  return { message: what, values: { mongoCount: String(n) } };
});

// ── plugins/mongodb/src/side.js ───────────────────────────────────────────────

// The MongoDB side panel: saved connections, adding one (a connection string or a host, directly or through a
// saved SSH server), the MongoDB the server in front uses (from its sites' settings files), and My queries.

const COLORS = [
  ['', 'No colour'],
  ['#00ED64', 'Green'],
  ['#0498EC', 'Blue'],
  ['#FFC010', 'Yellow'],
  ['#DB3030', 'Red'],
  ['#B45AF2', 'Purple'],
];

let form = null; // { id?: string, draft }
let note = null;
let found = null; // { server, items: [{ key, uri, path }] }

const sb = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;
const sic = (n) => `<i data-icon="${n}"></i>`;

function readForm(values, prev) {
  const port = Number(values.port);
  const how = values.how === 'host' ? 'host' : 'uri';
  return {
    ...prev,
    name: String(values.label || '').trim(),
    how,
    uri: how === 'uri' ? String(values.uri || '').trim() : '',
    host: how === 'host' ? String(values.host || '').trim() : '',
    port: how === 'host' && port > 0 && port < 65536 ? port : null,
    user: how === 'host' ? String(values.user || '').trim() : '',
    authSource: String(values.authSource || '').trim(),
    tls: ['on', 'off', 'insecure'].includes(String(values.tls)) ? String(values.tls) : '',
    via: String(values.via || '') || null,
    color: String(values.color || ''),
    production: values.production === true,
    readOnly: values.readOnly === true,
    // The box is drawn empty again after Test: an empty one keeps what was typed (in memory only, never in the page).
    password: typeof values.password === 'string' && values.password !== '' ? values.password : (prev && prev.password) || '',
  };
}

async function drawForm() {
  const servers = await api()
    .servers()
    .catch(() => []);
  const x = form.draft;
  const how = x.how || (x.host && !x.uri ? 'host' : 'uri');
  const sel = (name, value, opts) => `<select name="${name}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${k === (value || '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `<div class="fp-card fp-stack"><div class="fp-card-title">${form.id ? `Settings of ${esc(x.name)}` : 'New connection'}</div>
    ${form.test ? `<div class="fp-notice ${form.test.ok ? 'ok' : 'error'}">${esc(form.test.text)}</div>` : ''}
    <div class="fp-tabs" role="radiogroup" aria-label="How to connect">${[
      ['uri', 'Connection string'],
      ['host', 'Host and port'],
    ]
      .map(([k, l]) => `<label style="flex:1;display:flex;justify-content:center;gap:6px;align-items:center;cursor:pointer"><input type="radio" name="how" value="${k}" ${how === k ? 'checked' : ''} data-action="form-how">${l}</label>`)
      .join('')}</div>
    ${
      how === 'uri'
        ? `<div class="fp-field"><label>Connection string</label><input name="uri" value="${esc(x.uri || '')}" placeholder="mongodb+srv://user:password@cluster0.x1y2z.mongodb.net/" spellcheck="false" style="font-family:'Source Code Pro',ui-monospace,monospace"><div class="fp-hint">From Atlas: Connect → Drivers. A password in it is moved to your system’s keychain.</div></div>`
        : `<div class="fp-row"><div class="fp-field" style="flex:1 1 140px"><label>Host</label><input name="host" value="${esc(x.host || '')}" placeholder="${x.via ? '127.0.0.1' : 'db.example.com'}"></div><div class="fp-field" style="flex:0 0 80px"><label>Port</label><input name="port" value="${esc(x.port || '')}" placeholder="27017"></div></div>
          <div class="fp-field"><label>User</label><input name="user" value="${esc(x.user || '')}" autocomplete="off"></div>`
    }
    <div class="fp-field"><label>Password</label><input type="password" name="password" value="" placeholder="${x.password ? 'As typed (type again to change)' : x.hasPassword ? 'Unchanged' : how === 'uri' ? 'Or in the connection string' : ''}" autocomplete="new-password"></div>
    <details><summary>Advanced</summary><div class="fp-stack" style="padding-top:8px">
      <div class="fp-field"><label>Reach it</label><select name="via"><option value="">Directly from this computer</option>${servers.map((s) => `<option value="${esc(s.id)}" ${s.id === x.via ? 'selected' : ''}>Through ${esc(s.name)} (SSH)${s.production ? ' · production' : ''}</option>`).join('')}</select><div class="fp-hint">Through a server: for a MongoDB that listens only there (127.0.0.1). Atlas is reached directly.</div></div>
      <div class="fp-field"><label>Authentication database</label><input name="authSource" value="${esc(x.authSource || '')}" placeholder="admin"></div>
      <div class="fp-field"><label>TLS</label>${sel('tls', x.tls, [
        ['', 'As the address says (mongodb+srv: on)'],
        ['on', 'On'],
        ['off', 'Off'],
        ['insecure', 'On, without checking the certificate'],
      ])}</div></div></details>
    <div class="fp-field"><label>Name</label><input name="label" value="${esc(x.name || '')}" placeholder="shop-cluster"></div>
    <div class="fp-field"><label>Colour</label>${sel('color', x.color, COLORS)}</div>
    <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="production" ${x.production ? 'checked' : ''} style="margin-top:3px"><span><b>Production</b><br><span class="fp-hint">Asks before changes; workflows need permission.</span></span></label>
    <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="readOnly" ${x.readOnly ? 'checked' : ''} style="margin-top:3px"><span><b>Read only</b><br><span class="fp-hint">No edits, imports or index changes (FilePilot checks).</span></span></label>
    <div class="fp-row" style="flex-wrap:wrap">${sb('form-save', 'Save &amp; connect', 'class="go"')}${sb('form-test', 'Test')}${sb('form-cancel', 'Cancel', 'class="quiet"')}</div></div>`;
}

/** Save the form: a password in the connection string goes to the keychain, not the settings. */
async function saveForm(values) {
  const f = readForm(values, form.draft);
  let password = f.password ? f.password : undefined;
  if (f.how === 'uri') {
    if (!/^mongodb(\+srv)?:\/\//i.test(f.uri)) throw new Error('Paste a connection string starting with mongodb:// or mongodb+srv://');
    const split = splitUri(f.uri);
    f.uri = split.uri;
    if (split.password !== undefined && password === undefined) password = split.password;
    if (f.via && /^mongodb\+srv:/i.test(f.uri)) throw new Error('Atlas (mongodb+srv://) is reached directly: choose Directly from this computer');
  } else if (!f.host && !f.via) throw new Error('Give the host, or reach it through a saved SSH server');
  delete f.password;
  delete f.how;
  if (!f.name) f.name = defaultName(f);
  if (form.id) f.id = form.id;
  return addConnection(f, password);
}

FilePilotAPI.registerPanel('mongodb', {
  title: 'MongoDB',
  icon: 'Database',
  async render(ctx) {
    if (!FilePilotAPI.mongo) return `${SIDE_STYLE}<div class="ms"><div class="fp-notice warn">MongoDB explorer needs FilePilot 0.9.1 or later: update FilePilot.</div></div>`;
    if (form) return `${SIDE_STYLE}<div class="ms">${note ? `<div class="fp-notice ${note.kind}">${esc(note.text)}</div>` : ''}${await drawForm()}</div>`;
    const list = await connections();
    const servers = await api()
      .servers()
      .catch(() => []);
    const serverName = (id) => (servers.find((s) => s.id === id) || {}).name || 'a saved server';
    const rows = list
      .map((e) => {
        const o = opened.get(e.id);
        const p = e.uri ? uriParts(e.uri) : null;
        const sub = [e.via ? `through ${serverName(e.via)}` : p && p.atlas ? 'Atlas' : e.uri ? (p && p.hosts[0]) || '' : `${e.host}${e.port ? `:${e.port}` : ''}`, e.production ? 'production' : '', e.readOnly ? 'read only' : '', o ? 'connected' : ''].filter(Boolean).join(' · ');
        return `<div style="display:flex;align-items:center;gap:2px">${sb(`open:${e.id}`, `<span class="bar" style="background:${esc(e.color || 'var(--fp-border)')}"></span>${sic('Server')}<span class="grow"><b class="fp-truncate">${esc(e.name)}</b><small class="fp-truncate">${esc(sub)}</small></span>`, `class="conn${o ? ' open' : ''}" title="Open ${esc(e.name)}"`)}
          ${sb(`edit:${e.id}`, sic('Settings2'), `class="quiet icon small" aria-label="Settings of ${esc(e.name)}" data-tip="Settings"`)}${sb(`forget:${e.id}`, sic('Trash2'), `class="quiet icon small" aria-label="Remove ${esc(e.name)}" data-tip="Remove from the list" data-confirm="Remove ${esc(e.name)} from MongoDB explorer? The database itself stays as it is." data-confirm-label="Remove"`)}</div>`;
      })
      .join('');
    // The SSH server in front: the MongoDB its sites use.
    const here = ctx && ctx.connection && servers.some((s) => s.id === ctx.connection.id) ? ctx.connection : null;
    let hereCard = '';
    if (here) {
      const items = found && found.server === here.id ? found.items : null;
      hereCard = `<span class="over">On this server · ${esc(here.name)}</span>${
        items === null
          ? `<div class="found"><span>Find the MongoDB this server’s sites use (their .env and settings files).</span>${sb('scan', `${sic('Search')} Find`, '')}</div>`
          : items.length
            ? items.map((x, i) => `<div class="found"><span>${esc(x.key)} in <code>${esc(x.path.replace(/^\/home\/[^/]+\//, '~/'))}</code></span><code>${esc(splitUri(x.uri).uri)}</code>${sb(`found-open:${i}`, 'Open', 'class="go"')}</div>`).join('')
            : '<p class="fp-muted" style="margin:0">No MongoDB address in its sites’ settings files.</p>'
      }`;
    }
    // My queries: saved pipelines of every connection.
    let queries = '';
    for (const e of list) {
      let saved = [];
      try {
        saved = JSON.parse((await FilePilotAPI.getSetting(`pipelines:${e.id}`)) || '[]');
      } catch {
        saved = [];
      }
      queries += saved.slice(0, 20).map((p, i) => sb(`query:${e.id}:${i}`, `${sic('Layers')}<span class="grow"><b class="fp-truncate">${esc(p.name)}</b><small>${esc(`${e.name} · ${p.db}.${p.coll}`)}</small></span>`, 'class="conn"')).join('');
    }
    const empty = !list.length ? `<div class="fp-empty"><b>No connections yet</b><span>Add one: paste an Atlas connection string, or reach a server’s MongoDB through its SSH connection.</span></div>` : '';
    return `${SIDE_STYLE}<div class="ms">${note ? `<div class="fp-notice ${note.kind}">${esc(note.text)}</div>` : ''}
      <div style="display:flex;align-items:center;gap:8px">${sb('add', `${sic('Plus')} New connection`, 'class="go" style="flex:1"')}</div>
      ${list.length ? `<span class="over">Saved connections</span><div>${rows}</div>` : empty}${hereCard}${queries ? `<span class="over">My queries</span><div>${queries}</div>` : ''}</div>`;
  },

  async onAction(action, values, ctx) {
    note = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    const openTab = async (e, state = {}) => ctx.openTab('explorer', { title: e.name, state: { conn: e.id, ...state } });
    try {
      switch (verb) {
        case 'add':
          form = { draft: { how: 'uri' } };
          break;
        case 'edit': {
          const e = (await connections()).find((x) => x.id === arg);
          if (e) form = { id: e.id, draft: { ...e, how: e.uri ? 'uri' : 'host' } };
          break;
        }
        case 'form-how':
          form.draft = readForm(values, form.draft);
          form.draft.how = String(values.how);
          break;
        case 'form-cancel':
          form = null;
          break;
        case 'form-test': {
          form.draft = readForm(values, form.draft);
          const f = { ...form.draft };
          let password = f.password || undefined;
          if (f.how === 'uri') {
            const split = splitUri(f.uri);
            f.uri = split.uri;
            if (password === undefined) password = split.password;
          }
          const spec = specOf({ ...f, id: form.id || 'test', hasPassword: false });
          if (password !== undefined) spec.password = password;
          else if (form.id && f.hasPassword) spec.secret = `pw-${form.id}`;
          let info = null;
          try {
            info = await api().open(spec);
            const dbs = await api().databases(info.handle);
            form.test = { ok: true, text: `Connected: ${info.server} · ${info.topology}${info.tunnel ? ' · through SSH' : ''} · ${plural(dbs.length, 'database')} you can open` };
          } catch (err) {
            form.test = { ok: false, text: String((err && err.message) || err) };
          } finally {
            if (info) await api().close(info.handle).catch(() => {});
          }
          break;
        }
        case 'form-save': {
          const e = await saveForm(values);
          form = null;
          // Opened again with what was typed now.
          await letGo(e.id);
          workspaces.delete(e.id);
          await openTab(e);
          break;
        }
        case 'open': {
          const e = (await connections()).find((x) => x.id === arg);
          if (e) await openTab(e);
          break;
        }
        case 'forget':
          await letGo(arg);
          workspaces.delete(arg);
          await removeConnection(arg);
          break;
        case 'scan': {
          const server = ctx.connection.id;
          const files = await api().findConfigs(server);
          const items = [];
          for (const f of files) for (const x of findUris(f.text)) if (!items.some((y) => y.uri === x.uri)) items.push({ ...x, path: f.path });
          found = { server, items };
          break;
        }
        case 'found-open': {
          const x = found && found.items[Number(arg)];
          if (!x) break;
          const split = splitUri(x.uri);
          const p = uriParts(split.uri);
          // Only the server can reach a MongoDB on its 127.0.0.1: through its SSH connection.
          const local = p && !p.srv && p.hosts.every((h) => isLocalHost(h));
          const e = await addConnection({ name: `${p && p.database ? p.database : 'MongoDB'} (${ctx.connection.name})`, uri: split.uri, via: local ? found.server : null, production: !!ctx.connection.production, from: x.path }, split.password);
          await letGo(e.id);
          workspaces.delete(e.id);
          await openTab(e);
          break;
        }
        case 'query': {
          const [id, n] = arg.split(':');
          const e = (await connections()).find((x) => x.id === id);
          const saved = JSON.parse((await FilePilotAPI.getSetting(`pipelines:${id}`)) || '[]');
          const p = saved[Number(n)];
          if (e && p) {
            // An open tab of this connection shows it at once; else the tab opens with it.
            const ws = workspaces.get(e.id);
            if (ws) ws.want = { db: p.db, coll: p.coll, pipeline: p };
            await openTab(e, { db: p.db, coll: p.coll, pipeline: p });
          }
          break;
        }
        default:
          break;
      }
    } catch (err) {
      note = { kind: 'error', text: String((err && err.message) || err) };
    }
  },
});

// ── plugins/mongodb/src/commands.js ───────────────────────────────────────────

// Right-click a site's .env (or another settings file): open the MongoDB it uses.

FilePilotAPI.registerCommand('open-site-mongo', async (ctx) => {
  const file = ctx.files[0];
  if (!file) return { status: 'error', message: 'Choose a settings file (.env)' };
  const text = await ctx.readText(file.path);
  const found = findUris(text);
  if (!found.length) return { status: 'error', message: `${file.name} holds no MongoDB address (mongodb:// or mongodb+srv://)` };
  const x = found[0];
  const split = splitUri(x.uri);
  const p = uriParts(split.uri);
  const conn = ctx.connection;
  const local = p && !p.srv && p.hosts.every((h) => isLocalHost(h));
  let via = null;
  if (conn && local) {
    const ssh = (await api().servers().catch(() => [])).find((s) => s.id === conn.id);
    if (!ssh) return { status: 'error', message: `${file.name} uses a MongoDB only its server can reach (${p.hosts[0]}), and ${conn.name} has no SSH. Connect to the server with SFTP to open it.` };
    via = conn.id;
  }
  const e = await addConnection({ name: `${(p && p.database) || 'MongoDB'} (${conn ? conn.name : 'this computer'})`, uri: split.uri, via, production: !!(conn && conn.production), from: file.path }, split.password);
  await letGo(e.id);
  workspaces.delete(e.id);
  await ctx.openTab('explorer', { title: e.name, state: { conn: e.id } });
  return { message: `Opened ${x.key} of ${file.name}${found.length > 1 ? ` (it has ${found.length} MongoDB addresses: the first)` : ''}` };
});

// ── plugins/mongodb/src/main.js ───────────────────────────────────────────────

// MongoDB explorer: MongoDB in FilePilot, drawn the way MongoDB's own tools draw it (LeafyGreen). Atlas or your own
// server, directly or through a saved SSH connection. A side panel lists connections; each opens in a tab with its
// databases and collections: documents (list, JSON, table; edit in place with types; insert, clone, delete, bulk
// update and delete), aggregation pipelines with each stage's output, schema, indexes and validation rules;
// export, import, backups and copies. Workflow blocks back up, restore, export, import, copy, run commands and check.
// Every change is backed up into FilePilot's backups first. Needs FilePilot 0.9.1 (FilePilotAPI.mongo).

if (typeof module !== 'undefined')
  module.exports = { analyze, buckets, jsonSchemaOf, codeOf, at, cellText, changesOf, editText, parseQuery, parseShell, same, shellLine, shellOf, show, typeOf, updateFor, valueAs, defaultName, specOf, splitUri, uriParts, findUris, isLocalHost, docOfFields, editFields, stageOf, gridOf, tableColumns, fileName };
