// What a database holds: schemas, tables, their columns, keys, indexes and links.

import { likeAnywhere } from './values.js';
import { qi, tableRef } from './sql.js';
import { first, opened, q, rowsOf } from './open.js';

/** Databases on a MySQL server, schemas of a PostgreSQL one. */
export async function containers(e) {
  const engine = engineOf(e);
  if (engine === 'mysql') {
    const r = await q(e, 'SHOW DATABASES');
    return rowsOf(r)
      .map((x) => String(x[0]))
      .filter((d) => !['information_schema', 'performance_schema', 'mysql', 'sys'].includes(d));
  }
  if (engine === 'postgres') {
    const r = await q(e, "SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'crdb_internal', 'pg_extension') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%' ORDER BY nspname = 'public' DESC, nspname");
    return rowsOf(r).map((x) => String(x[0]));
  }
  return [];
}

export const engineOf = (e) => (e.engine === 'mariadb' ? 'mysql' : e.engine);

/**
 * The server a saved database is on, as FilePilot reported it when it opened
 * ("MariaDB 10.11.6", "PostgreSQL 9.6.24", "CockroachDB 13.0.0"): its kind and
 * version. atLeast(major, minor) is true when the version is not known yet:
 * most people run recent servers.
 */
export function serverOf(e) {
  const o = opened.get(e.id);
  const s = String((o && o.info && o.info.server) || '');
  const kind = /^MariaDB/i.test(s) ? 'mariadb' : /^MySQL/i.test(s) ? 'mysql' : /^CockroachDB/i.test(s) ? 'cockroach' : /^PostgreSQL/i.test(s) ? 'postgres' : /^SQLite/i.test(s) ? 'sqlite' : engineOf(e);
  const m = s.match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  const v = m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
  const atLeast = (a, b = 0, c = 0) => !v || v[0] > a || (v[0] === a && (v[1] > b || (v[1] === b && v[2] >= c)));
  return { kind, version: v, atLeast, cockroach: kind === 'cockroach', mariadb: kind === 'mariadb' };
}

/** Tables (and views) of a database / schema: [{ name, type, rows, size }]. */
export async function tables(e, where) {
  const engine = engineOf(e);
  if (engine === 'mysql') {
    const r = await q(e, 'SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS, DATA_LENGTH + INDEX_LENGTH FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME', [where]);
    return rowsOf(r).map((x) => ({ name: String(x[0]), db: where, type: /VIEW/i.test(String(x[1])) ? 'view' : 'table', rows: x[2] === null ? null : Number(x[2]), size: x[3] === null ? null : Number(x[3]) }));
  }
  if (engine === 'postgres') {
    const sv = serverOf(e);
    const parts = sv.kind === 'postgres' && sv.atLeast(10) ? ' AND NOT c.relispartition' : '';
    const list = (size) => q(e, `SELECT c.relname, c.relkind, c.reltuples::bigint, ${size ? 'pg_total_relation_size(c.oid)' : 'NULL'} FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relkind IN ('r', 'p', 'v', 'm', 'f')${parts} ORDER BY c.relname`, [where]);
    const r = await list(!sv.cockroach).catch((err) => (sv.cockroach ? Promise.reject(err) : list(false)));
    return rowsOf(r).map((x) => ({ name: String(x[0]), schema: where, type: ['v', 'm'].includes(String(x[1])) ? 'view' : 'table', rows: x[2] === null || Number(x[2]) < 0 ? null : Number(x[2]), size: Number(x[3]) || null }));
  }
  const r = await q(e, "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
  return rowsOf(r).map((x) => ({ name: String(x[0]), type: String(x[1]) === 'view' ? 'view' : 'table', rows: null, size: null }));
}

const MYSQL_COLUMNS = 'SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION';
const MYSQL_LINKS = 'SELECT COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL';
// Ordered without ACTION_ORDER: that column is MySQL 5.7 / MariaDB 10.2 and later.
/** The tables whose foreign keys point to a table ON DELETE CASCADE, SET NULL or SET DEFAULT: [table, rule, database]. */
export const MYSQL_CASCADES = "SELECT TABLE_NAME, DELETE_RULE, CONSTRAINT_SCHEMA FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND REFERENCED_TABLE_NAME = ? AND DELETE_RULE IN ('CASCADE', 'SET NULL', 'SET DEFAULT')";
export const PG_CASCADES = "SELECT cl.relname, CASE c.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' ELSE 'SET DEFAULT' END, n.nspname FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_namespace n ON n.oid = cl.relnamespace WHERE c.contype = 'f' AND c.confrelid = ?::regclass AND c.confdeltype IN ('c', 'n', 'd')";
export const MYSQL_TRIGGERS = 'SELECT TRIGGER_NAME, CONCAT(ACTION_TIMING, \' \', EVENT_MANIPULATION), ACTION_STATEMENT FROM information_schema.TRIGGERS WHERE EVENT_OBJECT_SCHEMA = ? AND EVENT_OBJECT_TABLE = ? ORDER BY ACTION_TIMING DESC, EVENT_MANIPULATION, TRIGGER_NAME';
/** A PostgreSQL table's columns: identity (PostgreSQL 10+) and generated (12+) only where the server has those. */
const pgColumns = (sv) => `SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, pg_get_expr(d.adbin, d.adrelid), ${sv.atLeast(10) ? 'a.attidentity' : "''"}, ${sv.atLeast(12) ? 'a.attgenerated' : "''"} FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = ?::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`;
const PG_KEY = 'SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = ?::regclass AND i.indisprimary';
const PG_INDEXES = 'SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = ? AND tablename = ? ORDER BY indexname';
const PG_LINKS = "SELECT a.attname, cl.relname, af.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_class cl ON cl.oid = c.confrelid JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1] WHERE c.contype = 'f' AND c.conrelid = ?::regclass";

/** A MySQL table described from the rows of COLUMNS, SHOW INDEX and SHOW CREATE. */
function mysqlDescribed(colRows, idxRows, createRows) {
  // Generated columns: "VIRTUAL GENERATED", "STORED GENERATED" (MySQL 5.7+, MariaDB 10.2+), "VIRTUAL", "PERSISTENT" (MariaDB 10.1); not MySQL 8's "DEFAULT_GENERATED".
  const columns = colRows.map((x) => ({ name: String(x[0]), type: String(x[1]), nullable: x[2] === 'YES', def: x[3], key: String(x[4] || ''), extra: String(x[5] || ''), auto: /auto_increment/i.test(String(x[5] || '')), generated: /(^|\s)(VIRTUAL|STORED|PERSISTENT)(\s|$)/i.test(String(x[5] || '')) }));
  const byName = new Map();
  for (const x of idxRows) {
    const k = String(x[2]);
    if (!byName.has(k)) byName.set(k, { name: k, unique: Number(x[1]) === 0, columns: [], names: [] });
    byName.get(k).names.push(x[4] === null || x[4] === undefined ? '' : String(x[4]));
    // A functional index (MySQL 8.0.13+) has no column but an expression; a prefix (meta_key(191)) its length.
    byName.get(k).columns.push(x[4] === null || x[4] === undefined ? `(${x[14] || 'expression'})` : `${x[4]}${x[7] ? `(${x[7]})` : ''}`);
  }
  const pk = byName.get('PRIMARY')?.names || [];
  return { columns, pk, indexes: [...byName.values()], create: String((createRows[0] || [])[1] || '') };
}

/** A PostgreSQL table described from its columns, key and indexes (a view: its definition too). */
function pgDescribed(t, colRows, pkRows, idxRows, viewDef) {
  const engine = 'postgres';
  const pk = pkRows.map((x) => String(x[0]));
  // attidentity 'a' / 'd' (10+), attgenerated 's' (12+).
  const columns = colRows.map((x) => ({ name: String(x[0]), type: String(x[1]), nullable: x[2] === true, def: x[3], key: pk.includes(String(x[0])) ? 'PRI' : '', extra: x[5] === 's' ? 'generated' : x[4] ? 'identity' : '', auto: !!x[4] || /nextval\(/.test(String(x[3] || '')), generated: x[5] === 's' }));
  const indexes = idxRows.map((x) => ({ name: String(x[0]), unique: /UNIQUE/i.test(String(x[1])), columns: [], def: String(x[1]) }));
  const create =
    viewDef !== null && viewDef !== undefined
      ? `CREATE VIEW ${tableRef(engine, t)} AS\n${viewDef}`
      : `CREATE TABLE ${tableRef(engine, t)} (\n${columns.map((c) => `  ${qi(engine, c.name)} ${c.type}${c.def !== null && c.def !== undefined ? ` DEFAULT ${c.def}` : ''}${c.nullable ? '' : ' NOT NULL'}`).join(',\n')}${pk.length ? `,\n  PRIMARY KEY (${pk.map((c) => qi(engine, c)).join(', ')})` : ''}\n);\n${indexes.filter((i) => !/_pkey$/.test(i.name)).map((i) => i.def + ';').join('\n')}`;
  return { columns, pk, indexes, create };
}

/**
 * Several statements in one round trip (the database answers each in turn);
 * null when the server refuses them together, so the caller asks one by one.
 */
export async function batch(e, stmts, params, maxRows) {
  try {
    const r = await q(e, stmts.join(';\n'), params && params.length ? params : null, maxRows);
    return Array.isArray(r) && r.length === stmts.length ? r : null;
  } catch {
    return null;
  }
}

/**
 * A table described in one round trip, with its foreign keys (MySQL and
 * PostgreSQL tables); else as describe() does, a question at a time.
 */
async function describeFast(e, t) {
  const engine = engineOf(e);
  if (t.type !== 'view') {
    if (engine === 'mysql') {
      const ref = tableRef(engine, t);
      const r = await batch(e, [MYSQL_COLUMNS, `SHOW INDEX FROM ${ref}`, `SHOW CREATE TABLE ${ref}`, MYSQL_LINKS, MYSQL_CASCADES], [t.db, t.name, t.db, t.name, t.db, t.name]);
      if (r) return { ...mysqlDescribed(r[0].rows, r[1].rows, r[2].rows), links: r[3].rows, cascadeRows: r[4].rows };
    } else if (engine === 'postgres') {
      const ref = tableRef(engine, t);
      const r = await batch(e, [pgColumns(serverOf(e)), PG_KEY, PG_INDEXES, PG_LINKS, PG_CASCADES], [ref, ref, t.schema || 'public', t.name, ref, ref]);
      if (r) return { ...pgDescribed(t, r[0].rows, r[1].rows, r[2].rows, null), links: r[3].rows, cascadeRows: r[4].rows };
    }
  }
  return describe(e, t);
}

/** A table's description, kept for the workspace (a table opened again, or pointed to, is not asked again). */
export async function describeKept(ws, nodeKey, e, t) {
  ws.descs = ws.descs || {};
  const k = `${nodeKey}#${t.name}`;
  if (!ws.descs[k]) ws.descs[k] = await describeFast(e, t);
  return ws.descs[k];
}

/** Columns, primary key, indexes and the CREATE statement of a table. */
export async function describe(e, t) {
  const engine = engineOf(e);
  if (engine === 'mysql') {
    const cols = await q(e, MYSQL_COLUMNS, [t.db, t.name]);
    const idx = await q(e, `SHOW INDEX FROM ${tableRef(engine, t)}`).catch(() => []);
    const create = await q(e, `SHOW CREATE ${t.type === 'view' ? 'VIEW' : 'TABLE'} ${tableRef(engine, t)}`).catch(() => []);
    return mysqlDescribed(rowsOf(cols), rowsOf(idx), rowsOf(create));
  }
  if (engine === 'postgres') {
    const cols = await q(e, pgColumns(serverOf(e)), [tableRef(engine, t)]);
    const pkr = await q(e, PG_KEY, [tableRef(engine, t)]).catch(() => []);
    const idx = await q(e, PG_INDEXES, [t.schema || 'public', t.name]).catch(() => []);
    const view = t.type === 'view' ? String(first(await q(e, 'SELECT pg_get_viewdef(?::regclass, true)', [tableRef(engine, t)]).catch(() => [])) || '') : null;
    return pgDescribed(t, rowsOf(cols), rowsOf(pkr), rowsOf(idx), view);
  }
  // table_xinfo (SQLite 3.26+) also says which columns are generated (hidden 2 or 3); hidden 1 is a virtual table's own.
  const info = await q(e, `PRAGMA table_xinfo(${qi(engine, t.name)})`).catch(() => q(e, `PRAGMA table_info(${qi(engine, t.name)})`));
  const columns = rowsOf(info)
    .filter((x) => Number(x[6] || 0) !== 1)
    .map((x) => ({ name: String(x[1]), type: String(x[2] || ''), nullable: !x[3], def: x[4], key: Number(x[5]) > 0 ? 'PRI' : '', extra: Number(x[6]) >= 2 ? 'generated' : '', auto: false, generated: Number(x[6]) >= 2, pkOrder: Number(x[5]) }));
  const pk = columns.filter((c) => c.pkOrder > 0).sort((a, b) => a.pkOrder - b.pkOrder).map((c) => c.name);
  const il = await q(e, `PRAGMA index_list(${qi(engine, t.name)})`).catch(() => []);
  const indexes = rowsOf(il).map((x) => ({ name: String(x[1]), unique: Number(x[2]) === 1, columns: [] }));
  const create = String(first(await q(e, 'SELECT sql FROM sqlite_master WHERE name = ?', [t.name])) || '');
  // A table without a primary key is still edited by its rowid (not a WITHOUT ROWID table, nor a view).
  const rowid = !pk.length && t.type !== 'view' && !/WITHOUT\s+ROWID/i.test(create);
  return { columns, pk: rowid ? ['rowid'] : pk, rowid, indexes, create };
}

/** WHERE for the search box: any column contains the text. */
export function searchWhere(engine, columns, term) {
  if (!term) return { sql: '', params: [] };
  const cols = columns.map((c) => c.name);
  const cast = (c) => (engine === 'mysql' ? `CAST(${qi(engine, c)} AS CHAR)` : engine === 'postgres' ? `${qi(engine, c)}::text` : qi(engine, c));
  const like = engine === 'postgres' ? 'ILIKE' : 'LIKE';
  return { sql: cols.map((c) => `${cast(c)} ${like} ? ESCAPE '!'`).join(' OR '), params: cols.map(() => likeAnywhere(term)) };
}
