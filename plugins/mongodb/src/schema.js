// The Schema tab: what a sample of documents holds, field by field; validation rules made from it.

import { dateMs, typeOf } from './ejson.js';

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
export function analyze(docs) {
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
export function buckets(nums) {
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
export function jsonSchemaOf(fields) {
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
