// Values: PHP's serialized form (kept whole by find and replace), cells as text, sizes.

// PHP serialized values (WordPress options and meta): strings carry their
// length in bytes, so a plain text replace breaks them. These read and write
// the format, to replace inside and write the lengths again.

export const enc = new TextEncoder();
// Fatal: bytes that are not UTF-8 make the value unreadable (left as it is), never turned into U+FFFD and written back.
const dec = new TextDecoder('utf-8', { fatal: true });

/** A PHP serialized value read from `s`, or null when it is not one (or has objects PHP wrote itself, C:). */
export function unserialize(s) {
  const b = enc.encode(String(s));
  let i = 0;
  const num = (end) => {
    const j = b.indexOf(end.charCodeAt(0), i);
    if (j < 0) throw 0;
    const t = dec.decode(b.subarray(i, j));
    i = j + 1;
    return t;
  };
  const expect = (ch) => {
    if (b[i] !== ch.charCodeAt(0)) throw 0;
    i += 1;
  };
  const value = () => {
    const t = String.fromCharCode(b[i]);
    i += 1;
    if (t === 'N') {
      expect(';');
      return { t: 'N' };
    }
    expect(':');
    if (t === 'b' || t === 'i' || t === 'd') return { t, v: num(';') };
    if (t === 's') {
      const len = Number(num(':'));
      if (!Number.isInteger(len) || len < 0) throw 0;
      expect('"');
      const v = dec.decode(b.subarray(i, i + len));
      if (i + len > b.length) throw 0;
      i += len;
      expect('"');
      expect(';');
      return { t: 's', v };
    }
    if (t === 'a' || t === 'O') {
      let cls = null;
      if (t === 'O') {
        const len = Number(num(':'));
        expect('"');
        cls = dec.decode(b.subarray(i, i + len));
        i += len;
        expect('"');
        expect(':');
      }
      const n = Number(num(':'));
      expect('{');
      const items = [];
      for (let k = 0; k < n; k++) items.push([value(), value()]);
      expect('}');
      return { t, cls, items };
    }
    throw 0;
  };
  try {
    const v = value();
    return i === b.length ? v : null;
  } catch {
    return null;
  }
}

export function serialize(v) {
  switch (v.t) {
    case 'N':
      return 'N;';
    case 'b':
    case 'i':
    case 'd':
      return `${v.t}:${v.v};`;
    case 's':
      return `s:${enc.encode(v.v).length}:"${v.v}";`;
    default: {
      const body = v.items.map(([k, x]) => serialize(k) + serialize(x)).join('');
      return v.t === 'O' ? `O:${enc.encode(v.cls).length}:"${v.cls}":${v.items.length}:{${body}}` : `a:${v.items.length}:{${body}}`;
    }
  }
}

/** `text` with `find` replaced by `repl`, inside serialized values too (lengths written again). */
export function replaceIn(text, find, repl) {
  const s = String(text);
  if (!find || !s.includes(find)) return s;
  const parsed = /^[aOsbidN][:;]/.test(s) ? unserialize(s) : null;
  // Looks serialized but cannot be read (PHP references R:, enums E:, custom objects C:, or already broken):
  // a plain replace would break its byte lengths and WordPress would lose the setting. Left as it is.
  if (!parsed && /^(a:\d+:\{|O:\d+:"|s:\d+:"|C:\d+:"|E:\d+:")/.test(s)) return s;
  if (!parsed) return s.split(find).join(repl);
  const walk = (v) => {
    if (v.t === 's') return { t: 's', v: replaceIn(v.v, find, repl) };
    if (v.t === 'a' || v.t === 'O') return { ...v, items: v.items.map(([k, x]) => [k, walk(x)]) };
    return v;
  };
  return serialize(walk(parsed));
}

/** A LIKE pattern that finds `text` anywhere (with ESCAPE '!'). */
export function likeAnywhere(text) {
  return `%${String(text).replace(/[!%_]/g, (c) => '!' + c)}%`;
}

/** A value as one line of a cell. */
export function cellText(v) {
  if (v === null || v === undefined) return { text: 'NULL', kind: 'null' };
  if (typeof v === 'object' && '$bytes' in v) return { text: `binary, ${size(v.size)}`, kind: 'bin' };
  if (typeof v === 'object' && '$text' in v) return { text: v.$text.slice(0, 200), kind: 'long' };
  if (typeof v === 'boolean') return { text: v ? 'true' : 'false', kind: 'num' };
  if (typeof v === 'number') return { text: String(v), kind: 'num' };
  return { text: String(v).replace(/\s+/g, ' ').slice(0, 200), kind: 'text' };
}

export function size(n) {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
