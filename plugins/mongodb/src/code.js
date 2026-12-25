// "Export to language": a query or pipeline as code for mongosh, Node.js and Python.

import { shellOf, typeOf } from './ejson.js';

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
export function codeOf(lang, db, coll, { pipeline, filter, sort, projection, limit } = {}) {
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
