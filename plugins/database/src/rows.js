// A table's rows: reading a page of them, and saving changes made in the grid (with undo).

import { likeAnywhere } from './values.js';
import { qi, tableRef } from './sql.js';
import { q, rowsOf } from './open.js';
import { engineOf, searchWhere } from './describe.js';
import { CHANGES, nodeOf } from './workspace.js';

export async function loadRows(e, tab, d) {
  const engine = engineOf(e);
  const conds = [];
  const params = [];
  const s = searchWhere(engine, d.columns, tab.search);
  if (s.sql) {
    conds.push(`(${s.sql})`);
    params.push(...s.params);
  }
  for (const f of tab.filters) {
    if (f.raw) conds.push(`(${f.raw})`);
    else if (f.contains !== undefined) {
      conds.push(`${engine === 'postgres' ? `${qi(engine, f.column)}::text ILIKE` : engine === 'mysql' ? `CAST(${qi(engine, f.column)} AS CHAR) LIKE` : `${qi(engine, f.column)} LIKE`} ? ESCAPE '!'`);
      params.push(likeAnywhere(f.contains));
    } else if (f.isNull) conds.push(`${qi(engine, f.column)} IS NULL`);
    else {
      conds.push(`${qi(engine, f.column)} = ?`);
      params.push(f.value);
    }
  }
  const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
  // Unsorted, a database may give rows in any order (PostgreSQL moves an edited row to the end): pages would
  // repeat or skip rows. In key order instead, which its index gives fast.
  const keyOrder = d.rowid ? 'rowid' : d.pk.length ? d.pk.map((k) => qi(engine, k)).join(', ') : '';
  const order = tab.sort ? ` ORDER BY ${qi(engine, tab.sort.column)} ${tab.sort.dir === 'desc' ? 'DESC' : 'ASC'}` : keyOrder ? ` ORDER BY ${keyOrder}` : '';
  const pick = d.rowid ? `rowid AS ${qi(engine, '__rowid')}, *` : '*';
  const sql = `SELECT ${pick} FROM ${tableRef(engine, tab.table)}${where}${order}`;
  const r = await q(e, `${sql} LIMIT ${tab.size + 1} OFFSET ${tab.page * tab.size}`, params.length ? params : null, tab.size + 1);
  const res = r[r.length - 1] || { columns: [], rows: [] };
  return { sql, params, columns: res.columns, rows: res.rows.slice(0, tab.size), more: res.rows.length > tab.size };
}

/** The WHERE that finds one row by its key. */
export function keyWhere(engine, d, columns, row) {
  const keys = d.rowid ? ['__rowid'] : d.pk;
  const parts = [];
  const params = [];
  for (const k of keys) {
    const i = columns.findIndex((c) => c.name === k);
    if (i < 0) throw new Error(`The key column ${k} is not in the rows shown`);
    const v = row[i];
    if (v !== null && typeof v === 'object') throw new Error('This row’s key is binary: change it with SQL');
    const col = qi(engine, d.rowid ? 'rowid' : k);
    parts.push(v === null ? `${col} IS NULL` : `${col} = ?`);
    if (v !== null) params.push(v);
  }
  return { sql: parts.join(' AND '), params };
}

/** A value as SQL text, to show (never run: running binds values). */
export function shownLiteral(v, engine) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  // MySQL reads \\ in a string as an escape (as FilePilot writes values there): doubled.
  const s = engine === 'mysql' ? String(v).replace(/\\/g, '\\\\') : String(v);
  return `'${s.replace(/'/g, "''")}'`;
}

/** Columns written by hand: not generated ones, nor a key the database numbers itself (Duplicate row copies it). */
const writableColumn = (d, name) => {
  const c = d.columns.find((x) => x.name === name);
  return !!name && !(c && (c.generated || (c.auto && d.pk.includes(name))));
};
/** A value as it was, whole (not a long text cut short, nor binary data): only then can it be written back. */
export const whole = (v) => v === null || typeof v !== 'object';

/** The statements the grid's changes make: [{ sql, params }]. */
export function changeStatements(engine, tab, d, changes) {
  const ref = tableRef(engine, tab.table);
  const shown = tab.shown;
  const names = tab.gridCols;
  const limit = engine === 'mysql' ? ' LIMIT 1' : '';
  const out = [];
  for (const u of changes.updates || []) {
    const row = shown.rows[u.row];
    if (!row) continue;
    const k = keyWhere(engine, d, shown.columns, row);
    const sets = Object.entries(u.values || {}).map(([c, v]) => [names[Number(c)], v]).filter(([n]) => n && !d.columns.find((x) => x.name === n && x.generated));
    if (!sets.length) continue;
    const before = {};
    for (const [n] of sets) before[n] = row[shown.columns.findIndex((c) => c.name === n)];
    // The row's key once changed (a key column edited too): where the undo finds it.
    const key = keyOf(d, shown.columns, row);
    const newKey = { ...key };
    for (const [n, v] of sets) if (n in newKey) newKey[n] = v;
    out.push({ sql: `UPDATE ${ref} SET ${sets.map(([n]) => `${qi(engine, n)} = ?`).join(', ')} WHERE ${k.sql}${limit}`, params: [...sets.map(([, v]) => v), ...k.params], undo: !Object.values(before).every(whole) ? null : { kind: 'update', key: newKey, before, summary: `Changed ${sets.map(([n]) => n).join(', ')} of ${keyText(key)}` } });
  }
  for (const ins of changes.inserts || []) {
    const sets = Object.entries(ins.values || {}).map(([c, v]) => [names[Number(c)], v]).filter(([n]) => writableColumn(d, n));
    // A value shown cut short (long text, binary data) cannot be written whole: not a part of it.
    const cut = sets.find(([, v]) => !whole(v));
    if (cut) throw new Error(`A new row holds ${cut[0]} too long (or binary) to copy here: add that row with SQL`);
    const given = Object.fromEntries(sets);
    const key = d.pk.length && d.pk.every((k) => given[k] !== undefined && given[k] !== null) ? Object.fromEntries(d.pk.map((k) => [k, given[k]])) : null;
    const undo = { kind: 'insert', key, auto: !key && d.pk.length === 1 ? d.pk[0] : null, summary: 'Added a row' };
    // PostgreSQL gives no last id: the new key is asked for, to undo the row later.
    const ret = engine === 'postgres' && undo.auto ? ` RETURNING ${qi(engine, undo.auto)}` : '';
    if (sets.length) out.push({ sql: `INSERT INTO ${ref} (${sets.map(([n]) => qi(engine, n)).join(', ')}) VALUES (${sets.map(() => '?').join(', ')})${ret}`, params: sets.map(([, v]) => v), undo });
    else out.push({ sql: engine === 'mysql' ? `INSERT INTO ${ref} () VALUES ()` : `INSERT INTO ${ref} DEFAULT VALUES${ret}`, params: [], undo });
  }
  for (const r of changes.deletes || []) {
    const row = shown.rows[r];
    if (!row) continue;
    const k = keyWhere(engine, d, shown.columns, row);
    const all = {};
    // Put back as it was: its own columns, not generated ones (the database makes those again).
    shown.columns.forEach((c, i) => c.name !== '__rowid' && !d.columns.find((x) => x.name === c.name && x.generated) && (all[c.name] = row[i]));
    out.push({ sql: `DELETE FROM ${ref} WHERE ${k.sql}${limit}`, params: k.params, undo: !Object.values(all).every(whole) ? null : { kind: 'delete', row: all, summary: `Deleted ${keyText(keyOf(d, shown.columns, row))}` } });
  }
  return out;
}

/** A shown row's key as { column: value } (SQLite's rowid as "rowid"). */
function keyOf(d, columns, row) {
  const keys = d.rowid ? ['__rowid'] : d.pk;
  const out = {};
  for (const k of keys) out[k === '__rowid' ? 'rowid' : k] = row[columns.findIndex((c) => c.name === k)];
  return out;
}

const keyText = (key) => Object.entries(key || {}).map(([k, v]) => `${k} ${v === null ? 'NULL' : v}`).join(', ') || 'a row';

/** The rows a statement changed: as counted, or those it gave back (INSERT … RETURNING). */
export const rowsChanged = (r) => r.rowsAffected || (r.rows ? r.rows.length : 0);

/** The WHERE of a row by its key { column: value } (SQLite's rowid as "rowid"). */
function keyMatch(engine, key) {
  const ks = Object.keys(key);
  return { sql: ks.map((k) => (key[k] === null ? `${qi(engine, k)} IS NULL` : `${qi(engine, k)} = ?`)).join(' AND '), params: ks.filter((k) => key[k] !== null).map((k) => key[k]) };
}

/** A row's values now (only `cols`, by its key): { found, values }. */
export async function rowNow(e, ref, key, cols) {
  const engine = engineOf(e);
  const w = keyMatch(engine, key);
  const r = await q(e, `SELECT ${cols.map((c) => qi(engine, c)).join(', ')} FROM ${ref} WHERE ${w.sql} LIMIT 1`, w.params.length ? w.params : null, 1);
  const row = rowsOf(r)[0];
  return row ? { found: true, values: Object.fromEntries(cols.map((c, i) => [c, row[i]])) } : { found: false, values: {} };
}

/**
 * The saved statements as changes to undo later (newest first, the last CHANGES), each with the row's values
 * as saved (read back), so Undo can tell when someone changed the row since and leave it be.
 */
export async function rememberChanges(ws, tab, stmts, results, e, d) {
  const at = Math.floor(Date.now() / 1000);
  const ref = tableRef(engineOf(nodeOf(ws, tab.node).entry), tab.table);
  const add = [];
  stmts.forEach((st, i) => {
    const u = st.undo;
    const r = results[i];
    if (!u || (r && rowsChanged(r) === 0)) return;
    const ch = { at, node: tab.node, table: tab.table.name, ref, kind: u.kind, summary: u.summary, v: 2 };
    if (u.kind === 'update') Object.assign(ch, { key: u.key, before: u.before });
    else if (u.kind === 'delete') ch.row = u.row;
    else if (u.kind === 'insert') {
      const newId = r && (r.lastInsertId || (r.rows && r.rows[0] && r.rows[0][0] !== null && r.rows[0][0] !== undefined ? r.rows[0][0] : null));
      const key = u.key || (u.auto && newId ? { [u.auto]: newId } : null);
      if (!key) return;
      ch.key = key;
      ch.summary = `Added ${keyText(key)}`;
    }
    add.push(ch);
  });
  // How each changed row reads now (its own columns: not generated ones), the first 50.
  const own = (d ? d.columns : []).filter((c) => !c.generated).map((c) => c.name);
  for (const ch of add.filter((x) => x.kind !== 'delete').slice(0, 50)) {
    const cols = ch.kind === 'update' ? Object.keys(ch.before) : own;
    if (!cols.length) continue;
    const now = await rowNow(e, ref, ch.key, cols).catch(() => null);
    if (now && now.found) ch.after = now.values;
  }
  ws.changes = [...add.reverse(), ...(ws.changes || [])].slice(0, CHANGES);
}

export function previewOf(stmts, engine) {
  return stmts.map((s) => { let i = 0; return s.sql.replace(/\?/g, () => shownLiteral(s.params[i++], engine)) + ';'; }).join('\n');
}

/** Run the statements together: all of them, or none. */
export async function runTogether(e, stmts) {
  const engine = engineOf(e);
  const begin = engine === 'mysql' ? 'START TRANSACTION' : 'BEGIN';
  const sql = [begin, ...stmts.map((s) => s.sql), 'COMMIT'].join(';\n') + ';';
  const params = stmts.flatMap((s) => s.params);
  try {
    const r = await q(e, sql, params.length ? params : null, 1);
    return r.slice(1, 1 + stmts.length);
  } catch (err) {
    await q(e, 'ROLLBACK').catch(() => {});
    throw err;
  }
}
