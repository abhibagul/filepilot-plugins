// Snapshots and backups before risky changes.

import { qi, tableRef } from './sql.js';
import { connect, q, rowsOf, specOf } from './open.js';
import { batch, describe, engineOf, tables } from './describe.js';
import { nodeOf, snapName } from './workspace.js';

/** Tables, their columns and exact row counts (up to 200 000 rows), to compare two databases. */
export async function schemaOf(n) {
  const e = n.entry;
  const engine = engineOf(e);
  const list = (await tables(e, n.where || undefined)).filter((t) => t.type === 'table');
  const out = {};
  for (const t of list) out[t.name] = { rows: null, cols: {} };
  let cols = [];
  if (engine === 'mysql') cols = rowsOf(await q(e, 'SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ?', [n.where], 50000));
  else if (engine === 'postgres') cols = rowsOf(await q(e, 'SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = ?', [n.where || 'public'], 50000));
  else for (const t of list) for (const c of (await describe(e, t)).columns) cols.push([t.name, c.name, c.type]);
  for (const [t, c, type] of cols) if (out[String(t)]) out[String(t)].cols[String(c)] = String(type);
  // Exact counts (tables up to 200 000 rows), 50 to a round trip; one by one where the server refuses that.
  const counted = list.slice(0, 300).filter((t) => t.rows === null || t.rows <= 200000);
  for (let i = 0; i < counted.length; i += 50) {
    const part = counted.slice(i, i + 50);
    const stmts = part.map((t) => `SELECT COUNT(*) FROM ${tableRef(engine, t)}`);
    const r = (await batch(e, stmts, null, 1)) || (await Promise.all(stmts.map(async (s) => ((await q(e, s, null, 1).catch(() => []))[0] || { rows: [] }))));
    part.forEach((t, k) => {
      const v = r[k] && r[k].rows && r[k].rows[0] ? Number(r[k].rows[0][0]) : NaN;
      out[t.name].rows = Number.isNaN(v) ? null : v;
    });
  }
  return out;
}

/** Back a database up into FilePilot's backups (Backups FilePilot made lists them). */
export async function snapshotNode(n, label, only) {
  const o = await connect(n.entry);
  if (engineOf(n.entry) === 'mysql' && n.where) await q(n.entry, `USE ${qi('mysql', n.where)}`);
  try {
    return await FilePilotAPI.db.snapshot(o.handle, { name: snapName(n), label, tables: only });
  } catch (err) {
    throw new Error(`FilePilot could not back ${n.label} up first, so nothing was changed: ${(err && err.message) || err}`);
  }
}

/** A handle on just this node's database (a MySQL login sees many; copy() works on the one a handle is in). */
export async function placeHandle(n) {
  if (engineOf(n.entry) !== 'mysql') return { handle: (await connect(n.entry)).handle, own: false };
  const info = await FilePilotAPI.db.open({ ...specOf(n.entry), database: n.where });
  return { handle: info.handle, own: true };
}

export const COMMON_TYPES = {
  mysql: ['int', 'bigint unsigned', 'varchar(255)', 'text', 'longtext', 'decimal(10,2)', 'tinyint(1)', 'datetime', 'date', 'json'],
  postgres: ['integer', 'bigint', 'varchar(255)', 'text', 'numeric(10,2)', 'boolean', 'timestamptz', 'date', 'jsonb', 'uuid'],
  sqlite: ['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB'],
};

/**
 * Back the database (or some tables of it) up on this computer before a risky change,
 * unless the person turned that off. A backup that fails stops the change.
 */
export async function backupFirst(ws, nodeId, label, tables) {
  if (ws.autoBackup === false) return null;
  const n = nodeOf(ws, nodeId);
  return n && n.entry ? snapshotNode(n, label, tables) : null;
}
