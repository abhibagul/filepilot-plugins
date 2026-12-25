// Documents as FilePilot gives them (canonical extended JSON: every type kept) and as people read and type them
// (mongosh syntax: { name: 'Mira', _id: ObjectId('…'), createdAt: ISODate('…'), n: NumberLong('5') }).
//
// Numbers typed: 418 is an Int32 (an Int64 when too big), 418.0 or 4.18 a Double, NumberLong('…') an Int64,
// NumberDecimal('…') a Decimal128. So a document shown and saved again keeps its types.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The BSON type of a value: ObjectId, String, Int32, Int64, Double, Decimal128, Date, Boolean, Null, Object, Array, Binary, UUID, Timestamp, Regex… */
export function typeOf(v) {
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
export function dateMs(v) {
  const d = v && v.$date;
  if (isObj(d) && '$numberLong' in d) return Number(d.$numberLong);
  if (typeof d === 'number') return d;
  return Date.parse(String(d));
}

/** "2026-12-24T18:02:11.000+00:00", as MongoDB's tools show a date. */
export function isoOf(v) {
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
export function show(v) {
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
export function shellOf(v, indent = '', step = '  ') {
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
export function shellLine(v) {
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
export function parseShell(text) {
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
export function parseQuery(text, what = 'The filter') {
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
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What changed between a document read and the one to save, field by field (top level): [{ key, kind:
 * 'chg' | 'add' | 'rem', from, to }]. _id never changes.
 */
export function changesOf(before, after) {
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
export function updateFor(before, after) {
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
export function valueAs(type, text) {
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
export function editText(v) {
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
export const EDIT_TYPES = ['String', 'Int32', 'Int64', 'Double', 'Decimal128', 'Boolean', 'Date', 'ObjectId', 'Object', 'Array', 'Null'];

/** A value's text in a table cell (one line). */
export function cellText(v) {
  const t = typeOf(v);
  if (t === 'Object') return `{} ${Object.keys(v).length} field${Object.keys(v).length === 1 ? '' : 's'}`;
  if (t === 'Array') return `[] ${v.length} element${v.length === 1 ? '' : 's'}`;
  if (t === 'String') return String(v);
  if (t === 'Date') return isoOf(v).replace('.000+00:00', '').replace('+00:00', '');
  if (t === 'ObjectId') return v.$oid;
  return show(v);
}

/** A value at a dotted path ("customer.name"); undefined when not there. */
export function at(doc, path) {
  let cur = doc;
  for (const p of String(path).split('.')) {
    if (!isObj(cur) && !Array.isArray(cur)) return undefined;
    cur = cur[p];
  }
  return cur;
}
