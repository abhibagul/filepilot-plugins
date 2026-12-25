// Relations, choices for linked columns, and words to complete in the SQL editor.

import { qi, tableRef } from './sql.js';
import { q, rowsOf } from './open.js';
import { batch, engineOf } from './describe.js';
import { nodeTables } from './workspace.js';
import { wpLinks } from './wordpress.js';

/** column → { table, column } for the table's links: declared foreign keys, and WordPress's. */
export async function relationsOf(e, t, prefix, known) {
  const engine = engineOf(e);
  const out = {};
  // Read with the table's description (describeFast): [column, table, column] rows.
  if (known) for (const x of known) out[String(x[0])] = { table: String(x[1]), column: String(x[2]) };
  else if (engine === 'mysql') {
    const r = await q(e, 'SELECT COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL', [t.db, t.name]).catch(() => []);
    for (const x of rowsOf(r)) out[String(x[0])] = { table: String(x[1]), column: String(x[2]) };
  } else if (engine === 'postgres') {
    const r = await q(e, "SELECT a.attname, cl.relname, af.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_class cl ON cl.oid = c.confrelid JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1] WHERE c.contype = 'f' AND c.conrelid = ?::regclass", [tableRef(engine, t)]).catch(() => []);
    for (const x of rowsOf(r)) out[String(x[0])] = { table: String(x[1]), column: String(x[2]) };
  } else {
    const r = await q(e, `PRAGMA foreign_key_list(${qi(engine, t.name)})`).catch(() => []);
    for (const x of rowsOf(r)) out[String(x[3])] = { table: String(x[2]), column: String(x[4]) };
  }
  if (prefix) for (const l of wpLinks(prefix)) if (l.table === t.name && !out[l.column]) out[l.column] = { table: l.to, column: l.toColumn, inferred: true };
  return out;
}

/** The column that names a row best, in this order. */
const LABELS = ['display_name', 'post_title', 'name', 'title', 'label', 'user_login', 'slug', 'user_email', 'email'];

/** The column names of some tables: { table: [names] } (from what is kept, else one question). */
async function columnNames(ws, n, targets) {
  const e = n.entry;
  const engine = engineOf(e);
  const out = {};
  const ask = [];
  for (const t of targets) {
    const kept = ws.descs && ws.descs[`${n.key}#${t.name}`];
    if (kept) out[t.name] = kept.columns.map((c) => c.name);
    else ask.push(t);
  }
  if (!ask.length) return out;
  const marks = ask.map(() => '?').join(', ');
  let rows = [];
  if (engine === 'mysql') rows = rowsOf(await q(e, `SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME, ORDINAL_POSITION`, [n.where, ...ask.map((t) => t.name)], 5000).catch(() => []));
  else if (engine === 'postgres') rows = rowsOf(await q(e, `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = ? AND table_name IN (${marks}) ORDER BY table_name, ordinal_position`, [n.where || 'public', ...ask.map((t) => t.name)], 5000).catch(() => []));
  else for (const t of ask) for (const c of rowsOf(await q(e, `PRAGMA table_info(${qi(engine, t.name)})`).catch(() => []))) rows.push([t.name, c[1]]);
  for (const [t, c] of rows) (out[String(t)] ||= []).push(String(c));
  return out;
}

/**
 * Choices for every column of a table that points to a small table (200 rows
 * at most), in two round trips at most, kept for the workspace until data changes.
 */
export async function choicesAll(ws, n, list, rels) {
  const e = n.entry;
  const engine = engineOf(e);
  ws.choiceCache = ws.choiceCache || {};
  const out = {};
  const want = [];
  for (const [col, rel] of Object.entries(rels)) {
    const target = list.find((x) => x.name === rel.table);
    if (!target || (target.rows !== null && target.rows > 200)) continue;
    const key = `${n.key}#${rel.table}#${rel.column}`;
    if (key in ws.choiceCache) {
      if (ws.choiceCache[key]) out[col] = ws.choiceCache[key];
    } else want.push({ col, rel, target, key });
  }
  if (!want.length) return out;
  const names = await columnNames(ws, n, [...new Set(want.map((w) => w.target))]);
  const stmts = want.map((w) => {
    const cols = names[w.target.name] || [];
    const label = LABELS.map((x) => cols.find((c) => c.toLowerCase() === x && c !== w.rel.column)).find(Boolean);
    return `SELECT ${qi(engine, w.rel.column)}, ${qi(engine, label || w.rel.column)} FROM ${tableRef(engine, w.target)} ORDER BY 1 LIMIT 201`;
  });
  const results = (await batch(e, stmts, null, 201)) || (await Promise.all(stmts.map(async (s) => (await q(e, s, null, 201).catch(() => []))[0] || { rows: [] })));
  want.forEach((w, i) => {
    const rows = (results[i] && results[i].rows) || [];
    const v = rows.length > 200 ? null : rows.map((x) => ({ value: String(x[0]), label: x[1] === null ? '' : String(x[1]).slice(0, 80) }));
    ws.choiceCache[w.key] = v;
    if (v) out[w.col] = v;
  });
  return out;
}


/** Table and column names of a database, to complete in the SQL editor. */
export async function wordsOf(ws, node) {
  if (ws.words && ws.words[node.key]) return ws.words[node.key];
  const e = node.entry;
  const engine = engineOf(e);
  const list = await nodeTables(ws, node);
  let cols = [];
  if (engine === 'mysql') cols = rowsOf(await q(e, 'SELECT DISTINCT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ?', [node.where], 5000).catch(() => [])).map((x) => String(x[0]));
  else if (engine === 'postgres') cols = rowsOf(await q(e, 'SELECT DISTINCT column_name FROM information_schema.columns WHERE table_schema = ?', [node.where || 'public'], 5000).catch(() => [])).map((x) => String(x[0]));
  // SQLite 3.16+: every table's columns in one question (older ones: table names only).
  else cols = rowsOf(await q(e, "SELECT DISTINCT p.name FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type IN ('table', 'view') AND m.name NOT LIKE 'sqlite_%'", null, 5000).catch(() => [])).map((x) => String(x[0]));
  const words = [...new Set([...list.map((t) => t.name), ...cols])];
  ws.words = ws.words || {};
  ws.words[node.key] = words;
  return words;
}
