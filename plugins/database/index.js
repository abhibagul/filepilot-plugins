// Database explorer: MySQL / MariaDB, PostgreSQL and SQLite in FilePilot.
// Databases are reached through a saved SSH connection (so the one only the
// server can reach works) or directly. A side panel lists them; each opens
// in a tab with its tables, their rows (edit, add, delete), their structure,
// an SQL editor, exports, backups and imports, and a find-and-replace that
// keeps WordPress's serialized values intact. Right-click a site's
// wp-config.php or .env to open its database; workflow blocks back up,
// export and run SQL.

const PAGE_SIZES = [50, 100, 500];
const SQL_ROWS = 500;
const HISTORY = 20;

// ── Helpers (exported for tests) ──────────────────────────────────────────

/** Text for HTML. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** A name quoted for the engine. */
function qi(engine, name) {
  const n = String(name);
  return engine === 'mysql' ? '`' + n.replace(/`/g, '``') + '`' : '"' + n.replace(/"/g, '""') + '"';
}

/** A table as SQL: MySQL `db`.`t`, PostgreSQL "schema"."t", SQLite "t". */
function tableRef(engine, t) {
  if (engine === 'mysql') return t.db ? `${qi(engine, t.db)}.${qi(engine, t.name)}` : qi(engine, t.name);
  if (engine === 'postgres') return `${qi(engine, t.schema || 'public')}.${qi(engine, t.name)}`;
  return qi(engine, t.name);
}

/** "host:port", "host:/path/to.sock", "[::1]:3306" → { host, port, socket }. */
function splitHost(raw) {
  const s = String(raw || '').trim();
  if (!s) return { host: '', port: null, socket: null };
  const v6 = s.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (v6) return { host: v6[1], port: v6[2] ? Number(v6[2]) : null, socket: null };
  const i = s.indexOf(':');
  if (i < 0) return { host: s, port: null, socket: null };
  const host = s.slice(0, i);
  const rest = s.slice(i + 1);
  if (/^\d+$/.test(rest)) return { host, port: Number(rest), socket: null };
  return { host, port: null, socket: rest };
}

/** The value of a PHP string literal ('…' or "…"). */
function phpString(lit) {
  const q = lit[0];
  const body = lit.slice(1, -1);
  if (q === "'") return body.replace(/\\(['\\])/g, '$1');
  return body.replace(/\\(["\\$nrt])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] || c);
}

const PHP_STR = `('(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*")`;

/** WordPress: the database of a wp-config.php. */
function parseWpConfig(text) {
  const src = String(text || '');
  const get = (key) => {
    const m = src.match(new RegExp(`define\\s*\\(\\s*['"]${key}['"]\\s*,\\s*${PHP_STR}\\s*\\)`));
    return m ? phpString(m[1]) : null;
  };
  const name = get('DB_NAME');
  if (name === null) return null;
  const { host, port, socket } = splitHost(get('DB_HOST') || 'localhost');
  const prefix = src.match(new RegExp(`\\$table_prefix\\s*=\\s*${PHP_STR}`));
  return { kind: 'WordPress', engine: 'mysql', database: name, user: get('DB_USER') || '', password: get('DB_PASSWORD') || '', host: host || 'localhost', port, socket, prefix: prefix ? phpString(prefix[1]) : 'wp_' };
}

/** A database address: mysql://user:pass@host:3306/name (Symfony, Prisma, Rails…). */
function parseDbUrl(url) {
  const m = String(url || '').trim().match(/^([a-z0-9+]+):\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([^/:?]*|\[[^\]]+\])(?::(\d+))?(?:\/([^?]*))?/i);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const engine = /^(mysql|mariadb|mysql2|mysqli|pdo-mysql)/.test(scheme) ? 'mysql' : /^(postgres|postgresql|pgsql|pg)/.test(scheme) ? 'postgres' : /^sqlite/.test(scheme) ? 'sqlite' : null;
  if (!engine) return null;
  const dec = (s) => {
    try {
      return decodeURIComponent(s || '');
    } catch {
      return s || '';
    }
  };
  if (engine === 'sqlite') return { kind: 'URL', engine, file: dec(String(url).replace(/^[a-z0-9+]+:\/\/\/?/i, '/').replace(/^\/\/\//, '/')) };
  return { kind: 'URL', engine, user: dec(m[2]), password: dec(m[3]), host: m[4].replace(/^\[|\]$/g, '') || 'localhost', port: m[5] ? Number(m[5]) : null, database: dec(m[6]) };
}

/** Laravel and other .env files: DB_CONNECTION, DB_HOST… or DATABASE_URL. */
function parseEnv(text) {
  const vars = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    vars[m[1]] = v;
  }
  const url = vars.DATABASE_URL || vars.DB_URL;
  if (url) {
    const r = parseDbUrl(url);
    if (r) return { ...r, kind: '.env' };
  }
  if (!vars.DB_DATABASE && !vars.DB_HOST && !vars.DB_NAME) return null;
  const conn = String(vars.DB_CONNECTION || 'mysql').toLowerCase();
  const engine = conn.startsWith('pg') || conn.startsWith('postgres') ? 'postgres' : conn.startsWith('sqlite') ? 'sqlite' : conn === 'mysql' || conn === 'mariadb' ? 'mysql' : null;
  if (!engine) return null;
  if (engine === 'sqlite') return { kind: '.env', engine, file: vars.DB_DATABASE || '' };
  return {
    kind: '.env',
    engine,
    host: vars.DB_HOST || 'localhost',
    port: vars.DB_PORT ? Number(vars.DB_PORT) : null,
    database: vars.DB_DATABASE || vars.DB_NAME || '',
    user: vars.DB_USERNAME || vars.DB_USER || '',
    password: vars.DB_PASSWORD || vars.DB_PASS || '',
  };
}

/** Joomla's configuration.php. */
function parseJoomla(text) {
  const src = String(text || '');
  const get = (key) => {
    const m = src.match(new RegExp(`public\\s+\\$${key}\\s*=\\s*${PHP_STR}`));
    return m ? phpString(m[1]) : null;
  };
  const db = get('db');
  if (db === null) return null;
  const type = String(get('dbtype') || 'mysqli').toLowerCase();
  const { host, port } = splitHost(get('host') || 'localhost');
  return { kind: 'Joomla', engine: type.includes('pgsql') || type.includes('postgres') ? 'postgres' : 'mysql', database: db, user: get('user') || '', password: get('password') || '', host, port, prefix: get('dbprefix') || '' };
}

/** The database a site's settings file names, by its file name. */
function parseSiteConfig(fileName, text) {
  const n = String(fileName).toLowerCase();
  if (n === 'wp-config.php') return parseWpConfig(text);
  if (n === 'configuration.php') return parseJoomla(text);
  if (n === '.env' || n.startsWith('.env.')) return parseEnv(text);
  return parseWpConfig(text) || parseJoomla(text) || parseEnv(text);
}

const isLocalHost = (h) => !h || /^(localhost|127\.0\.0\.1|::1|0\.0\.0\.0)$/i.test(String(h).trim());

// PHP serialized values (WordPress options and meta): strings carry their
// length in bytes, so a plain text replace breaks them. These read and write
// the format, to replace inside and write the lengths again.

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A PHP serialized value read from `s`, or null when it is not one (or has objects PHP wrote itself, C:). */
function unserialize(s) {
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

function serialize(v) {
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
function replaceIn(text, find, repl) {
  const s = String(text);
  if (!find || !s.includes(find)) return s;
  const parsed = /^[aOsbidN][:;]/.test(s) ? unserialize(s) : null;
  if (!parsed) return s.split(find).join(repl);
  const walk = (v) => {
    if (v.t === 's') return { t: 's', v: replaceIn(v.v, find, repl) };
    if (v.t === 'a' || v.t === 'O') return { ...v, items: v.items.map(([k, x]) => [k, walk(x)]) };
    return v;
  };
  return serialize(walk(parsed));
}

/** A LIKE pattern that finds `text` anywhere (with ESCAPE '!'). */
function likeAnywhere(text) {
  return `%${String(text).replace(/[!%_]/g, (c) => '!' + c)}%`;
}

/** A value as one line of a cell. */
function cellText(v) {
  if (v === null || v === undefined) return { text: 'NULL', kind: 'null' };
  if (typeof v === 'object' && '$bytes' in v) return { text: `binary, ${size(v.size)}`, kind: 'bin' };
  if (typeof v === 'object' && '$text' in v) return { text: v.$text.slice(0, 200), kind: 'long' };
  if (typeof v === 'boolean') return { text: v ? 'true' : 'false', kind: 'num' };
  if (typeof v === 'number') return { text: String(v), kind: 'num' };
  return { text: String(v).replace(/\s+/g, ' ').slice(0, 200), kind: 'text' };
}

function size(n) {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

/** Does this SQL change anything (as far as its words say)? */
function changesData(sql) {
  const words = String(sql)
    .replace(/--[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`/g, "''")
    .toUpperCase();
  return /\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|TRUNCATE|RENAME|GRANT|REVOKE|MERGE|CALL|COPY|LOAD|VACUUM|REINDEX|ATTACH|DETACH|SET)\b/.test(words);
}

/** Text columns, where find-and-replace looks. */
function isTextType(type) {
  return /char|text|json|clob|string|enum|set|citext/i.test(String(type)) && !/binary|blob|bytea/i.test(String(type));
}

/** A file name from a pattern: {database}, {date}, {time}. */
function fileName(pattern, vars) {
  const now = vars.now || new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const values = {
    database: vars.database || 'database',
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
  };
  return String(pattern || '{database}-{date}.sql.gz')
    .replace(/\{(database|date|time)\}/g, (_, k) => values[k])
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_');
}

// ── Saved databases ───────────────────────────────────────────────────────

/** @type {Array<any> | null} */
let saved = null;

async function entries() {
  if (saved) return saved;
  try {
    const v = JSON.parse((await FilePilotAPI.getSetting('databases')) || '[]');
    saved = Array.isArray(v) ? v : [];
  } catch {
    saved = [];
  }
  return saved;
}

async function store() {
  await FilePilotAPI.saveSetting('databases', JSON.stringify(saved || []));
}

const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function addEntry(e, password) {
  const list = await entries();
  // The same database again: update it.
  const same = list.find((x) => x.engine === e.engine && (x.via || null) === (e.via || null) && (x.host || '') === (e.host || '') && Number(x.port || 0) === Number(e.port || 0) && (x.user || '') === (e.user || '') && (x.database || '') === (e.database || '') && (x.file || '') === (e.file || '') && (x.connection || null) === (e.connection || null));
  const entry = same ? Object.assign(same, e, { id: same.id }) : { ...e, id: newId() };
  if (!same) list.unshift(entry);
  if (password !== undefined && entry.engine !== 'sqlite') await FilePilotAPI.saveSecret(`pw-${entry.id}`, String(password));
  await store();
  return entry;
}

async function removeEntry(id) {
  const list = await entries();
  saved = list.filter((x) => x.id !== id);
  await FilePilotAPI.saveSecret(`pw-${id}`, '');
  await store();
  const o = opened.get(id);
  opened.delete(id);
  for (const w of workspaces.values()) w.nodes = null;
  if (o) await FilePilotAPI.db.close(o.handle).catch(() => {});
}

async function entryByName(name) {
  const list = await entries();
  const n = String(name || '').trim().toLowerCase();
  if (!n) throw new Error('Name the database, as it is saved in Database explorer');
  const e = list.find((x) => x.id === name) || list.find((x) => x.name.toLowerCase() === n) || list.find((x) => (x.database || '').toLowerCase() === n);
  if (!e) throw new Error(`No database named “${name}” in Database explorer. Saved: ${list.map((x) => x.name).join(', ') || 'none yet'}`);
  return e;
}

// ── Open databases ────────────────────────────────────────────────────────

/** id → { handle, info } */
const opened = new Map();

function specOf(e) {
  if (e.engine === 'sqlite') return { engine: 'sqlite', file: e.file, connection: e.connection || null };
  return { engine: e.engine, host: e.host || (e.via ? '127.0.0.1' : ''), port: e.port || undefined, user: e.user, secret: `pw-${e.id}`, database: e.database || undefined, tls: e.tls || undefined, via: e.via || undefined };
}

async function connect(e, opener) {
  const have = opened.get(e.id);
  if (have) return have;
  const info = opener ? await opener(specOf(e)) : await FilePilotAPI.db.open(specOf(e));
  const o = { handle: info.handle, info };
  opened.set(e.id, o);
  return o;
}

/** Run SQL on a saved database; a connection that went away is opened again, once. */
async function q(e, sql, params, maxRows) {
  let o = await connect(e);
  try {
    return await FilePilotAPI.db.query(o.handle, sql, params || null, { maxRows: maxRows || 1000 });
  } catch (err) {
    if (!/not open/i.test(String(err && err.message))) throw err;
    opened.delete(e.id);
    o = await connect(e);
    return FilePilotAPI.db.query(o.handle, sql, params || null, { maxRows: maxRows || 1000 });
  }
}

const rowsOf = (r) => (r && r[0] ? r[0].rows : []);
const first = (r) => (rowsOf(r)[0] || [])[0];

// ── What a database holds ─────────────────────────────────────────────────

/** Databases on a MySQL server, schemas of a PostgreSQL one. */
async function containers(e) {
  const engine = engineOf(e);
  if (engine === 'mysql') {
    const r = await q(e, 'SHOW DATABASES');
    return rowsOf(r)
      .map((x) => String(x[0]))
      .filter((d) => !['information_schema', 'performance_schema', 'mysql', 'sys'].includes(d));
  }
  if (engine === 'postgres') {
    const r = await q(e, "SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%' ORDER BY nspname = 'public' DESC, nspname");
    return rowsOf(r).map((x) => String(x[0]));
  }
  return [];
}

const engineOf = (e) => (e.engine === 'mariadb' ? 'mysql' : e.engine);

/** Tables (and views) of a database / schema: [{ name, type, rows, size }]. */
async function tables(e, where) {
  const engine = engineOf(e);
  if (engine === 'mysql') {
    const r = await q(e, 'SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS, DATA_LENGTH + INDEX_LENGTH FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME', [where]);
    return rowsOf(r).map((x) => ({ name: String(x[0]), db: where, type: /VIEW/i.test(String(x[1])) ? 'view' : 'table', rows: x[2] === null ? null : Number(x[2]), size: x[3] === null ? null : Number(x[3]) }));
  }
  if (engine === 'postgres') {
    const r = await q(e, "SELECT c.relname, c.relkind, c.reltuples::bigint, pg_total_relation_size(c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relkind IN ('r', 'p', 'v', 'm', 'f') ORDER BY c.relname", [where]);
    return rowsOf(r).map((x) => ({ name: String(x[0]), schema: where, type: ['v', 'm'].includes(String(x[1])) ? 'view' : 'table', rows: Number(x[2]) < 0 ? null : Number(x[2]), size: Number(x[3]) || null }));
  }
  const r = await q(e, "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
  return rowsOf(r).map((x) => ({ name: String(x[0]), type: String(x[1]) === 'view' ? 'view' : 'table', rows: null, size: null }));
}

/** Columns, primary key, indexes and the CREATE statement of a table. */
async function describe(e, t) {
  const engine = engineOf(e);
  if (engine === 'mysql') {
    const cols = await q(e, 'SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION', [t.db, t.name]);
    const columns = rowsOf(cols).map((x) => ({ name: String(x[0]), type: String(x[1]), nullable: x[2] === 'YES', def: x[3], key: String(x[4] || ''), extra: String(x[5] || ''), auto: /auto_increment/i.test(String(x[5] || '')) }));
    const idx = await q(e, `SHOW INDEX FROM ${tableRef(engine, t)}`).catch(() => []);
    const byName = new Map();
    for (const x of rowsOf(idx)) {
      const k = String(x[2]);
      if (!byName.has(k)) byName.set(k, { name: k, unique: Number(x[1]) === 0, columns: [] });
      byName.get(k).columns.push(String(x[4]));
    }
    const create = await q(e, `SHOW CREATE ${t.type === 'view' ? 'VIEW' : 'TABLE'} ${tableRef(engine, t)}`).catch(() => []);
    const pk = byName.get('PRIMARY')?.columns || [];
    return { columns, pk, indexes: [...byName.values()], create: String((rowsOf(create)[0] || [])[1] || '') };
  }
  if (engine === 'postgres') {
    const cols = await q(e, 'SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, pg_get_expr(d.adbin, d.adrelid), a.attidentity FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = ?::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum', [tableRef(engine, t)]);
    const pkr = await q(e, 'SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = ?::regclass AND i.indisprimary', [tableRef(engine, t)]).catch(() => []);
    const pk = rowsOf(pkr).map((x) => String(x[0]));
    const columns = rowsOf(cols).map((x) => ({ name: String(x[0]), type: String(x[1]), nullable: x[2] === true, def: x[3], key: pk.includes(String(x[0])) ? 'PRI' : '', extra: x[4] ? 'identity' : '', auto: !!x[4] || /nextval\(/.test(String(x[3] || '')) }));
    const idx = await q(e, 'SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = ? AND tablename = ? ORDER BY indexname', [t.schema || 'public', t.name]).catch(() => []);
    const indexes = rowsOf(idx).map((x) => ({ name: String(x[0]), unique: /UNIQUE/i.test(String(x[1])), columns: [], def: String(x[1]) }));
    let create = '';
    if (t.type === 'view') create = `CREATE VIEW ${tableRef(engine, t)} AS\n${String(first(await q(e, 'SELECT pg_get_viewdef(?::regclass, true)', [tableRef(engine, t)]).catch(() => [])) || '')}`;
    else create = `CREATE TABLE ${tableRef(engine, t)} (\n${columns.map((c) => `  ${qi(engine, c.name)} ${c.type}${c.def !== null && c.def !== undefined ? ` DEFAULT ${c.def}` : ''}${c.nullable ? '' : ' NOT NULL'}`).join(',\n')}${pk.length ? `,\n  PRIMARY KEY (${pk.map((c) => qi(engine, c)).join(', ')})` : ''}\n);\n${indexes.filter((i) => !/_pkey$/.test(i.name)).map((i) => i.def + ';').join('\n')}`;
    return { columns, pk, indexes, create };
  }
  const info = await q(e, `PRAGMA table_info(${qi(engine, t.name)})`);
  const columns = rowsOf(info).map((x) => ({ name: String(x[1]), type: String(x[2] || ''), nullable: !x[3], def: x[4], key: Number(x[5]) > 0 ? 'PRI' : '', extra: '', auto: false, pkOrder: Number(x[5]) }));
  const pk = columns.filter((c) => c.pkOrder > 0).sort((a, b) => a.pkOrder - b.pkOrder).map((c) => c.name);
  const il = await q(e, `PRAGMA index_list(${qi(engine, t.name)})`).catch(() => []);
  const indexes = rowsOf(il).map((x) => ({ name: String(x[1]), unique: Number(x[2]) === 1, columns: [] }));
  const create = String(first(await q(e, 'SELECT sql FROM sqlite_master WHERE name = ?', [t.name])) || '');
  // A table without a primary key is still edited by its rowid (not a WITHOUT ROWID table, nor a view).
  const rowid = !pk.length && t.type !== 'view' && !/WITHOUT\s+ROWID/i.test(create);
  return { columns, pk: rowid ? ['rowid'] : pk, rowid, indexes, create };
}

/** WHERE for the search box: any column contains the text. */
function searchWhere(engine, columns, term) {
  if (!term) return { sql: '', params: [] };
  const cols = columns.map((c) => c.name);
  const cast = (c) => (engine === 'mysql' ? `CAST(${qi(engine, c)} AS CHAR)` : engine === 'postgres' ? `${qi(engine, c)}::text` : qi(engine, c));
  const like = engine === 'postgres' ? 'ILIKE' : 'LIKE';
  return { sql: cols.map((c) => `${cast(c)} ${like} ? ESCAPE '!'`).join(' OR '), params: cols.map(() => likeAnywhere(term)) };
}

// ── Workspaces: one per open tab (a server's databases, or one database) ──

/** key → what its tab shows */
const workspaces = new Map();

function wsKey(state) {
  return state && state.server ? `server:${state.server}` : `db:${state && state.db}`;
}

/** The saved databases a tab shows: all through its server, or the one it was opened for. */
async function wsEntries(state) {
  const list = await entries();
  if (state && state.server) return list.filter((e) => e.via === state.server);
  const e = list.find((x) => x.id === (state && state.db));
  if (!e) return [];
  return e.via ? list.filter((x) => x.via === e.via) : [e];
}

function wsOf(key) {
  if (!workspaces.has(key)) workspaces.set(key, { nodes: null, expanded: {}, tables: {}, tabs: [], active: null, current: null, found: null, note: null, seq: 0, errors: {}, pending: null });
  return workspaces.get(key);
}

/** The tabs a workspace had open, kept for next time (tables by name, queries with their SQL). */
async function saveWs(key, ws) {
  const tabs = ws.tabs
    .filter((t) => t.kind === 'table' || t.kind === 'query')
    .map((t) => (t.kind === 'table' ? { kind: 'table', node: t.node, name: t.table.name } : { kind: 'query', node: t.node, label: t.label, sql: String(t.sql || '').slice(0, 20000) }));
  await FilePilotAPI.saveSetting(`ws:${key}`, JSON.stringify({ tabs, active: ws.active, seq: ws.seq, history: (ws.history || []).slice(0, HISTORY) })).catch(() => {});
}

async function restoreWs(key, ws) {
  ws.restored = true;
  let saved;
  try {
    saved = JSON.parse((await FilePilotAPI.getSetting(`ws:${key}`)) || 'null');
  } catch {
    saved = null;
  }
  if (!saved || !Array.isArray(saved.tabs)) return;
  ws.seq = Number(saved.seq) || 0;
  ws.history = Array.isArray(saved.history) ? saved.history.map(String) : [];
  for (const t of saved.tabs) {
    const n = nodeOf(ws, t.node);
    if (!n || n.error) continue;
    if (t.kind === 'table') {
      const found = (await nodeTables(ws, n)).find((x) => x.name === t.name);
      if (found && !ws.tabs.some((x) => x.id === `${n.key}#${found.name}`)) ws.tabs.push({ id: `${n.key}#${found.name}`, kind: 'table', node: n.key, table: found, page: 0, size: 100, sort: null, search: '', filters: [], view: 'data', loads: 0, preview: null, filterOpen: false });
    } else if (t.kind === 'query') {
      const id = `q${ws.tabs.length + 1}-${Math.random().toString(36).slice(2, 6)}`;
      ws.tabs.push({ id, kind: 'query', label: String(t.label || 'Query'), node: n.key, sql: String(t.sql || ''), results: null, messages: [], resultIdx: 0, ran: 0, pending: null, sort: {} });
    }
  }
  const active = saved.active && ws.tabs.find((x) => x.id === saved.active);
  ws.active = active ? active.id : (ws.tabs[0] || {}).id || null;
}

/** The databases (MySQL), schemas (PostgreSQL) or file (SQLite) each saved database shows. */
async function loadNodes(ws, list) {
  const nodes = [];
  ws.errors = {};
  for (const e of list) {
    const engine = engineOf(e);
    try {
      await connect(e);
      if (engine === 'sqlite') nodes.push({ key: `${e.id}|`, entry: e, where: '', label: e.name.replace(/ \(.*\)$/, '') });
      else {
        let places = await containers(e);
        if (engine === 'mysql' && e.database) places = [e.database, ...places.filter((p) => p !== e.database)];
        if (engine === 'postgres' && !places.length) places = ['public'];
        for (const p of places) {
          const label = engine === 'postgres' ? (places.length === 1 ? e.database || p : `${e.database || 'postgres'} · ${p}`) : p;
          nodes.push({ key: `${e.id}|${p}`, entry: e, where: p, label });
        }
      }
    } catch (err) {
      ws.errors[e.id] = err.message || String(err);
      nodes.push({ key: `${e.id}|!`, entry: e, where: null, label: e.database || e.name, error: ws.errors[e.id] });
    }
  }
  ws.nodes = nodes;
  const firstOk = nodes.find((n) => !n.error);
  if (!ws.current || !nodes.some((n) => n.key === ws.current)) ws.current = firstOk ? firstOk.key : null;
  if (firstOk && !Object.keys(ws.expanded).length) ws.expanded[firstOk.key] = true;
}

const nodeOf = (ws, key) => (ws.nodes || []).find((n) => n.key === key) || null;

async function nodeTables(ws, node) {
  if (!ws.tables[node.key]) ws.tables[node.key] = await tables(node.entry, node.where || undefined).catch((err) => ((ws.note = { kind: 'error', text: err.message }), []));
  return ws.tables[node.key];
}

function openTableTab(ws, node, t) {
  const id = `${node.key}#${t.name}`;
  if (!ws.tabs.some((x) => x.id === id)) ws.tabs.push({ id, kind: 'table', node: node.key, table: t, page: 0, size: 100, sort: null, search: '', filters: [], view: 'data', loads: 0, preview: null, filterOpen: false });
  ws.active = id;
  ws.current = node.key;
}

function newQueryTab(ws, nodeKey, sql) {
  ws.seq += 1;
  const id = `q${ws.seq}`;
  ws.tabs.push({ id, kind: 'query', label: `Query ${ws.seq}`, node: nodeKey, sql: sql || '', results: null, messages: [], resultIdx: 0, ran: 0, pending: null, sort: {} });
  ws.active = id;
}

function toolTab(ws, kind, nodeKey, label) {
  const id = `${kind}:${nodeKey}`;
  if (!ws.tabs.some((x) => x.id === id)) ws.tabs.push({ id, kind, label, node: nodeKey });
  ws.active = id;
}

// ── A table's rows ────────────────────────────────────────────────────────

async function loadRows(e, tab, d) {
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
    else if (f.isNull) conds.push(`${qi(engine, f.column)} IS NULL`);
    else {
      conds.push(`${qi(engine, f.column)} = ?`);
      params.push(f.value);
    }
  }
  const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
  const order = tab.sort ? ` ORDER BY ${qi(engine, tab.sort.column)} ${tab.sort.dir === 'desc' ? 'DESC' : 'ASC'}` : '';
  const pick = d.rowid ? `rowid AS ${qi(engine, '__rowid')}, *` : '*';
  const sql = `SELECT ${pick} FROM ${tableRef(engine, tab.table)}${where}${order}`;
  const r = await q(e, `${sql} LIMIT ${tab.size + 1} OFFSET ${tab.page * tab.size}`, params.length ? params : null, tab.size + 1);
  const res = r[r.length - 1] || { columns: [], rows: [] };
  return { sql, params, columns: res.columns, rows: res.rows.slice(0, tab.size), more: res.rows.length > tab.size };
}

/** The WHERE that finds one row by its key. */
function keyWhere(engine, d, columns, row) {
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
function shownLiteral(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** The statements the grid's changes make: [{ sql, params }]. */
function changeStatements(engine, tab, d, changes) {
  const ref = tableRef(engine, tab.table);
  const shown = tab.shown;
  const names = tab.gridCols;
  const limit = engine === 'mysql' ? ' LIMIT 1' : '';
  const out = [];
  for (const u of changes.updates || []) {
    const row = shown.rows[u.row];
    if (!row) continue;
    const k = keyWhere(engine, d, shown.columns, row);
    const sets = Object.entries(u.values || {}).map(([c, v]) => [names[Number(c)], v]).filter(([n]) => n);
    if (!sets.length) continue;
    out.push({ sql: `UPDATE ${ref} SET ${sets.map(([n]) => `${qi(engine, n)} = ?`).join(', ')} WHERE ${k.sql}${limit}`, params: [...sets.map(([, v]) => v), ...k.params] });
  }
  for (const ins of changes.inserts || []) {
    const sets = Object.entries(ins.values || {}).map(([c, v]) => [names[Number(c)], v]).filter(([n]) => n);
    if (sets.length) out.push({ sql: `INSERT INTO ${ref} (${sets.map(([n]) => qi(engine, n)).join(', ')}) VALUES (${sets.map(() => '?').join(', ')})`, params: sets.map(([, v]) => v) });
    else out.push({ sql: engine === 'mysql' ? `INSERT INTO ${ref} () VALUES ()` : `INSERT INTO ${ref} DEFAULT VALUES`, params: [] });
  }
  for (const r of changes.deletes || []) {
    const row = shown.rows[r];
    if (!row) continue;
    const k = keyWhere(engine, d, shown.columns, row);
    out.push({ sql: `DELETE FROM ${ref} WHERE ${k.sql}${limit}`, params: k.params });
  }
  return out;
}

function previewOf(stmts) {
  return stmts.map((s) => { let i = 0; return s.sql.replace(/\?/g, () => shownLiteral(s.params[i++])) + ';'; }).join('\n');
}

/** Run the statements together: all of them, or none. */
async function runTogether(e, stmts) {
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

// ── Drawing ───────────────────────────────────────────────────────────────

const STYLE = `<style>
.dbx { flex: 1; min-height: 0; min-width: 0; display: flex; background: var(--fp-bg); }
.dbx-side { width: 300px; flex: none; display: flex; flex-direction: column; min-height: 0; background: var(--fp-sunken); border-right: 1px solid var(--fp-border); }
.dbx-head { display: flex; align-items: center; gap: 10px; padding: 12px; border-bottom: 1px solid var(--fp-border); }
.dbx-badge { width: 32px; height: 32px; border-radius: 8px; flex: none; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 12px;
  background: color-mix(in srgb, var(--fp-brand) 14%, transparent); color: var(--fp-brand); }
.dbx-head-text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbx-head-text b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-head-text span { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-find { display: flex; gap: 6px; padding: 10px 12px 6px; }
.dbx-find input { flex: 1; min-width: 0; }
.dbx-tree { flex: 1; min-height: 0; overflow: auto; padding: 4px 8px 12px; display: flex; flex-direction: column; gap: 1px; }
.dbx-tree > * { flex-shrink: 0; }
.dbx-cap { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--fp-muted); padding: 8px 6px 4px; }
.dbx-tree button { justify-content: flex-start; width: 100%; border: 0; background: transparent; font-weight: 400; text-align: left; }
.dbx-tree button:hover { background: var(--fp-hover); }
.dbx-db { height: 36px; padding: 0 8px; gap: 8px; border-radius: 8px; font-weight: 600 !important; font-size: 13px; }
.dbx-db.cur { background: var(--fp-card) !important; box-shadow: inset 0 0 0 1px var(--fp-border); }
.dbx-chev { width: 12px; color: var(--fp-muted); font-size: 10px; flex: none; }
.dbx-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--fp-border-2); flex: none; }
.dbx-db.cur .dbx-dot { background: var(--fp-brand); }
.dbx-db.err .dbx-dot { background: var(--fp-error); }
.dbx-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.dbx-count { color: var(--fp-muted); font-size: 11px; font-weight: 400; flex: none; }
.dbx-t { height: 30px; padding: 0 10px 0 28px; gap: 8px; border-radius: 6px; font-size: 13px; color: var(--fp-text) !important; }
.dbx-t .dbx-ti { width: 14px; flex: none; color: var(--fp-muted); font-size: 11px; text-align: center; }
.dbx-t.on { background: var(--fp-selected) !important; font-weight: 600; }
.dbx-t span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-num { color: var(--fp-muted); font-size: 11px; font-family: 'Fira Code', ui-monospace, monospace; }
.dbx-err { margin: 2px 8px 6px 30px; font-size: 11.5px; color: var(--fp-error); }
.dbx-found { display: flex; align-items: center; gap: 8px; margin: 2px 0; padding: 6px 8px; border: 1px dashed var(--fp-border-2); border-radius: 8px; }
.dbx-found span { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbx-found b { font-size: 12px; font-family: 'Fira Code', ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-found small { font-size: 10.5px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-found button { width: auto !important; height: 24px; padding: 0 10px; border: 1px solid var(--fp-border) !important; background: var(--fp-card) !important; font-weight: 600 !important; }
.dbx-foot { display: flex; flex-wrap: wrap; gap: 2px; padding: 8px 10px; border-top: 1px solid var(--fp-border); }
.dbx-foot button, .dbx-ghost { height: 26px; padding: 0 8px; border: 0; background: transparent; color: var(--fp-text-2); font-size: 11.5px; }
.dbx-foot button:hover, .dbx-ghost:hover { background: var(--fp-hover); color: var(--fp-text); }
.dbx-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.dbx-tabs { position: relative; display: flex; align-items: flex-end; gap: 2px; height: 40px; padding: 0 10px; background: var(--fp-tabbar); flex: none; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.dbx-tabs::-webkit-scrollbar { display: none; }
/* The line under the tabs; the tab in front covers it and runs into its panel. */
.dbx-tabs::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--fp-border); min-width: 100%; }
.dbx-tab { position: relative; z-index: 1; display: flex; align-items: center; gap: 2px; height: 33px; padding: 0 4px 0 12px; border: 1px solid transparent; border-bottom: 0; border-radius: 10px 10px 0 0; color: var(--fp-text-2); flex: none; max-width: 260px; }
.dbx-tab:hover:not(.on) { background: color-mix(in srgb, var(--fp-hover) 70%, transparent); }
.dbx-tab.on { background: var(--fp-bg); border-color: var(--fp-border); color: var(--fp-text); height: 34px; box-shadow: 0 1px 0 var(--fp-bg); }
.dbx-tab.on::before { content: ''; position: absolute; left: 0; right: 0; top: -1px; height: 2px; border-radius: 10px 10px 0 0; background: var(--fp-brand); }
.dbx-tab button { border: 0; background: transparent; height: 26px; padding: 0 4px; color: inherit; font-weight: 500; min-width: 0; }
.dbx-tab.on button { font-weight: 600; }
.dbx-tab button:first-child span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-tab .dbx-x { width: 20px; padding: 0; color: var(--fp-muted); }
.dbx-plus { position: relative; z-index: 1; height: 30px; width: 30px; margin-bottom: 2px; padding: 0; border: 0; background: transparent; color: var(--fp-text-2); font-size: 16px; }
.dbx-bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--fp-border); flex-wrap: wrap; flex: none; }
.dbx-bar h2 { font-size: 14px; margin: 0; }
.dbx-seg { display: flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dbx-seg button { height: 24px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--fp-text-2); }
.dbx-seg button[aria-selected="true"] { background: var(--fp-card); color: var(--fp-text); box-shadow: 0 1px 2px rgba(0,0,0,.25); }
.dbx-sep { width: 1px; height: 20px; background: var(--fp-border); }
.dbx-chip { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 2px 0 10px; border-radius: 6px; background: var(--fp-selected); font-size: 12px; }
.dbx-chip button { width: 22px; height: 22px; padding: 0; border: 0; background: transparent; color: var(--fp-text-2); }
.dbx-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.dbx-scroll { flex: 1; min-height: 0; overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 14px; }
.dbx-sql { flex: none; height: 210px; resize: vertical; border: 0; border-bottom: 1px solid var(--fp-border); border-radius: 0; padding: 12px 14px; background: var(--fp-bg); color: var(--fp-text);
  font: 13px/1.7 'Fira Code', ui-monospace, monospace; font-variant-ligatures: none; outline: none; }
.dbx-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; color: var(--fp-text-2); text-align: center; }
.dbx-empty b { font-size: 15px; color: var(--fp-text); }
.dbx-pre { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); font: 12px/1.6 'Fira Code', ui-monospace, monospace; white-space: pre-wrap; max-height: 320px; overflow: auto; }
.dbx-msgs { flex: 1; overflow: auto; padding: 12px 14px; font: 12px/1.7 'Fira Code', ui-monospace, monospace; }
.dbx-msgs .bad { color: var(--fp-error); }
details.dbx-menu { position: relative; border: 0; background: transparent; }
details.dbx-menu > summary { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--fp-border); background: var(--fp-card); font-size: 12px; font-weight: 600; display: flex; align-items: center; }
details.dbx-menu > summary::before { display: none; }
details.dbx-menu > div { position: absolute; right: 0; top: 34px; z-index: 20; min-width: 200px; padding: 5px !important; border-radius: 10px; border: 1px solid var(--fp-border); background: var(--fp-card); box-shadow: 0 12px 32px rgba(0,0,0,.35); display: flex; flex-direction: column; }
details.dbx-menu > div button { justify-content: flex-start; border: 0; background: transparent; font-weight: 400; height: 30px; }
details.dbx-menu > div button:hover { background: var(--fp-hover); }
.dbx-note { margin: 8px 12px 0; }
.dbx-over { flex: 1; min-height: 0; overflow: auto; padding: 24px 28px; display: flex; flex-direction: column; gap: 18px; }
.dbx-over h2 { margin: 0; font-size: 20px; }
.dbx-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.dbx-stat { padding: 12px 14px; border-radius: 12px; border: 1px solid var(--fp-border); background: var(--fp-card); display: flex; flex-direction: column; gap: 2px; }
.dbx-stat b { font-size: 18px; }
.dbx-stat span { font-size: 11.5px; color: var(--fp-muted); }
.dbx-actions { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
.dbx-actions button { height: auto; min-height: 64px; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; padding: 10px 14px; text-align: left; border-radius: 12px; }
.dbx-actions button small { font-weight: 400; color: var(--fp-muted); font-size: 11.5px; }
.dbx-bars { display: flex; flex-direction: column; gap: 6px; }
.dbx-barrow { display: grid; grid-template-columns: minmax(160px, 240px) 1fr 70px; align-items: center; gap: 10px; font-size: 12.5px; }
.dbx-barrow button { justify-content: flex-start; height: 26px; border: 0; background: transparent; padding: 0 6px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-barrow button:hover { background: var(--fp-hover); }
.dbx-track { height: 8px; border-radius: 4px; background: var(--fp-sunken); overflow: hidden; }
.dbx-track i { display: block; height: 8px; border-radius: 4px; background: var(--fp-brand); }
.dbx-barrow span:last-child { text-align: right; color: var(--fp-muted); font-family: 'Fira Code', ui-monospace, monospace; font-size: 11.5px; }
</style>`;

const btn = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;
const icon = (name) => `<i data-icon="${name}"></i>`;
const notice = (n) => (n ? `<div class="fp-notice ${n.kind === 'error' ? 'error' : n.kind === 'ok' ? 'ok' : n.kind === 'warn' ? 'warn' : ''}">${esc(n.text)}</div>` : '');

function engineLabel(e) {
  return { mysql: 'MySQL / MariaDB', mariadb: 'MariaDB', postgres: 'PostgreSQL', sqlite: 'SQLite' }[e.engine] || e.engine;
}

async function serverName(id) {
  if (!id) return '';
  const list = await FilePilotAPI.db.servers().catch(() => []);
  return (list.find((s) => s.id === id) || {}).name || 'a saved server';
}

const initials = (s) => String(s || '?').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'DB';
const shortCount = (n) => (n === null || n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));

/** The table's name without the site's prefix (wp_), when every table has it. */
function prefixOf(list) {
  const names = list.map((t) => t.name);
  const m = names.length > 2 && names[0].match(/^([a-z0-9]+_)/i);
  return m && names.every((n) => n.startsWith(m[1])) ? m[1] : '';
}

async function renderBrowser(ctx) {
  const state = (ctx && ctx.state) || {};
  const list = await wsEntries(state);
  const key = wsKey(state);
  const ws = wsOf(key);
  const server = state.server || (list[0] && list[0].via) || null;
  const serverLabel = server ? await serverName(server) : list[0] ? list[0].name : 'Database';
  if (!list.length && !server) return `${STYLE}<div class="fp-fill"><div class="dbx-empty"><b>This database is no longer saved</b><span>Open it again from the Databases panel.</span></div></div>`;
  if (ws.nodes === null) await loadNodes(ws, list);
  if (!ws.restored) await restoreWs(key, ws);
  const first = (ws.nodes || []).find((n) => !n.error);
  const info = first && opened.get(first.entry.id) ? opened.get(first.entry.id).info : null;
  const production = !!(info && info.production);

  // Left: the databases, each opening into its tables.
  let tree = '';
  for (const n of ws.nodes || []) {
    const open = !!ws.expanded[n.key];
    const tbls = open && !n.error ? await nodeTables(ws, n) : [];
    const prefix = prefixOf(tbls);
    tree += `<button class="dbx-db${ws.current === n.key ? ' cur' : ''}${n.error ? ' err' : ''}" data-action="node:${esc(n.key)}" aria-expanded="${open}">
      <span class="dbx-chev">${n.error ? '' : open ? '▾' : '▸'}</span><span class="dbx-dot"></span><span class="dbx-name">${esc(n.label)}</span><span class="dbx-count">${open && !n.error ? `${tbls.length}` : ''}</span></button>`;
    if (n.error) tree += `<div class="dbx-err">${esc(n.error)} ${btn(`retry:${n.entry.id}`, 'Try again', 'class="dbx-ghost"')}</div>`;
    for (let i = 0; i < tbls.length; i++) {
      const t = tbls[i];
      const on = ws.active === `${n.key}#${t.name}`;
      tree += `<button class="dbx-t${on ? ' on' : ''}" data-action="open:${esc(n.key)}#${i}" data-filter-item="tables" data-filter-text="${esc(`${n.label} ${t.name}`)}" title="${esc(`${n.label}.${t.name}`)}"><span class="dbx-ti" aria-hidden="true">${t.type === 'view' ? '◫' : '▦'}</span><span>${esc(prefix ? t.name.slice(prefix.length) : t.name)}</span><span class="dbx-num">${shortCount(t.rows)}</span></button>`;
    }
  }
  let found = '';
  if (server) {
    if (ws.found === null) found = `<div class="dbx-cap">Also on this server</div>${btn('scan', `${icon('Search')} Look for other sites’ databases`, 'class="dbx-ghost" style="justify-content:flex-start"')}`;
    else if (ws.found.length) {
      found = `<div class="dbx-cap">Also on this server</div>${ws.found
        .map((f, i) => `<div class="dbx-found"><span><b>${esc(f.found.database || f.found.file || '?')}</b><small title="${esc(f.path)}">${esc(f.found.kind)} · ${esc(f.path)}</small></span>${btn(`found:${i}`, 'Open', `title="Use the login in ${esc(f.path)}"`)}</div>`)
        .join('')}<span class="fp-muted" style="font-size:11px;padding:4px 6px">Found in the sites’ settings files. Each has its own login.</span>`;
    } else found = `<div class="dbx-cap">Also on this server</div><span class="fp-muted" style="font-size:11.5px;padding:2px 6px">No other sites’ databases found.</span>`;
  }
  const side = `<div class="dbx-side">
    <div class="dbx-head"><span class="dbx-badge" aria-hidden="true">${esc(initials(serverLabel))}</span><span class="dbx-head-text"><b>${esc(serverLabel)}</b><span>${esc(info ? `${info.server}${info.tunnel ? ' · through SSH' : ''}` : 'Not connected')}</span></span>${production ? '<span class="fp-badge warn">prod</span>' : ''}${btn('refresh-all', icon('RefreshCw'), 'class="dbx-ghost" title="Read again" aria-label="Read again"')}</div>
    <div class="dbx-find"><input type="search" placeholder="Find a table" data-filter="tables" aria-label="Find a table">${btn('new-query', '+ SQL', 'title="New SQL tab"')}</div>
    <div class="dbx-tree"><div class="dbx-cap" style="display:flex;align-items:center">Databases<span style="flex:1"></span>${btn('tool:add', '+', 'class="dbx-ghost" style="width:auto;height:22px;padding:0 8px" title="Add a database" aria-label="Add a database"')}</div>${tree || '<span class="fp-muted" style="padding:4px 6px">None yet.</span>'}${found}</div>
    <div class="dbx-foot">${btn('tool:backup', 'Back up')}${btn('tool:import', 'Import', production ? 'data-confirm="This is a production server. Import a file into it?"' : '')}${btn('tool:replace', 'Find and replace')}</div>
  </div>`;

  // Right: the tabs.
  const tabs = ws.tabs
    .map((t) => {
      const n = nodeOf(ws, t.node);
      const other = n && ws.nodes.filter((x) => !x.error).length > 1 ? `${n.label} › ` : '';
      const label = t.kind === 'table' ? `${other}${t.table.name}` : t.label;
      const ic = t.kind === 'table' ? (t.table.type === 'view' ? '◫' : '▦') : t.kind === 'query' ? '⌘' : '⚙';
      return `<div class="dbx-tab${ws.active === t.id ? ' on' : ''}"><button role="tab" aria-selected="${ws.active === t.id}" data-action="tab:${esc(t.id)}" title="${esc(label)}"><span aria-hidden="true" style="color:var(--fp-muted)">${ic}</span> <span>${esc(label)}</span></button><button class="dbx-x" data-action="close:${esc(t.id)}" aria-label="Close ${esc(label)}">×</button></div>`;
    })
    .join('');
  const tab = ws.tabs.find((t) => t.id === ws.active) || null;
  let main = '';
  let grids = {};
  try {
    if (!tab) main = await drawOverview(ws, production);
    else if (tab.kind === 'table') ({ main, grids } = await drawTableTab(ws, tab, production));
    else if (tab.kind === 'query') ({ main, grids } = drawQueryTab(ws, tab, production));
    else if (tab.kind === 'replace') main = drawReplaceTab(ws, tab, production);
    else if (tab.kind === 'add') main = `<div class="dbx-scroll">${await entryForm(null, server)}</div>`;
  } catch (err) {
    main = `<div class="dbx-empty"><b>Could not show it</b><span>${esc(err.message || err)}</span>${btn('reload-tab', 'Try again')}</div>`;
  }
  const html = `${STYLE}<div class="fp-fill"><div class="dbx">${side}<div class="dbx-main"><div class="dbx-tabs" role="tablist" aria-label="Open tables and queries">${tabs}${btn('new-query', '+', 'class="dbx-plus" aria-label="New SQL tab" title="New SQL tab"')}</div>${ws.note ? `<div class="dbx-note">${notice(ws.note)}</div>` : ''}<div class="dbx-body">${main}</div></div></div></div>`;
  return { html, grids };
}

/** With no tab open: the database in front at a glance, and what to do with it. */
async function drawOverview(ws, production) {
  const n = nodeOf(ws, ws.current) || (ws.nodes || []).find((x) => !x.error);
  if (!n) return `<div class="dbx-empty"><b>No database to show</b><span>Add one with + next to Databases.</span></div>`;
  const list = await nodeTables(ws, n);
  const info = opened.get(n.entry.id) ? opened.get(n.entry.id).info : null;
  const rows = list.reduce((a, t) => a + (t.rows || 0), 0);
  const bytes = list.reduce((a, t) => a + (t.size || 0), 0);
  const prefix = prefixOf(list);
  const big = [...list].filter((t) => t.type === 'table').sort((a, b) => (b.size || b.rows || 0) - (a.size || a.rows || 0)).slice(0, 8);
  const top = Math.max(1, ...big.map((t) => t.size || t.rows || 0));
  const stat = (v, l) => `<div class="dbx-stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  const act = (a, title, sub, extra = '') => btn(a, `<b>${title}</b><small>${sub}</small>`, extra);
  return `<div class="dbx-over">
    <div><div class="dbx-cap" style="padding:0">Database</div><h2>${esc(n.label)}</h2><span class="fp-muted">${esc(info ? info.server : engineLabel(n.entry))}${info && info.tunnel ? ' · through SSH' : ''}${production ? ' · production' : ''}${prefix ? ` · tables start with ${prefix}` : ''}</span></div>
    <div class="dbx-stats">${stat(list.filter((t) => t.type === 'table').length.toLocaleString('en'), 'tables')}${list.some((t) => t.type === 'view') ? stat(list.filter((t) => t.type === 'view').length.toLocaleString('en'), 'views') : ''}${rows ? stat(`~${shortCount(rows)}`, 'rows') : ''}${bytes ? stat(size(bytes), 'on disk') : ''}</div>
    <div class="dbx-actions">
      ${act('new-query', `${icon('Code2')} New SQL tab`, 'Write and run SQL')}
      ${act('tool:backup', `${icon('Archive')} Back up`, 'The whole database to a .sql.gz file')}
      ${act('tool:import', `${icon('Upload')} Import`, 'Run a .sql or .sql.gz file', production ? 'data-confirm="This is a production server. Import a file into it?"' : '')}
      ${act('tool:replace', `${icon('Replace')} Find and replace`, 'E.g. a site’s old address')}
    </div>
    ${big.length ? `<div class="dbx-cap" style="padding:0">Largest tables</div><div class="dbx-bars">${big
      .map((t) => {
        const i = list.indexOf(t);
        const v = t.size || t.rows || 0;
        return `<div class="dbx-barrow">${btn(`open:${n.key}#${i}`, esc(prefix ? t.name.slice(prefix.length) : t.name), `title="${esc(t.name)}"`)}<span class="dbx-track"><i style="width:${Math.max(2, Math.round((v / top) * 100))}%"></i></span><span>${t.size ? size(t.size) : shortCount(t.rows)}</span></div>`;
      })
      .join('')}</div>` : ''}
  </div>`;
}

async function drawTableTab(ws, tab, production) {
  const n = nodeOf(ws, tab.node);
  if (!n) throw new Error('That database is not open anymore');
  const e = n.entry;
  const engine = engineOf(e);
  if (!tab.desc) tab.desc = await describe(e, tab.table);
  const d = tab.desc;
  const isTable = tab.table.type !== 'view';
  const editable = isTable && d.pk.length > 0;
  const chips = tab.filters.map((f, i) => `<span class="dbx-chip">${esc(f.raw ? f.raw : `${f.column} ${f.isNull ? 'is NULL' : `= ${f.value}`}`)}${btn(`unfilter:${i}`, '×', `aria-label="Remove filter"`)}</span>`).join('');
  const head = `<div class="dbx-bar"><h2>${esc(tab.table.name)}</h2>
    <div class="dbx-seg" role="tablist" aria-label="View">${btn('view:data', 'Data', `role="tab" aria-selected="${tab.view === 'data'}"`)}${btn('view:structure', 'Structure', `role="tab" aria-selected="${tab.view === 'structure'}"`)}</div>
    ${tab.view === 'data' ? `<span class="dbx-sep"></span><input type="search" name="search" value="${esc(tab.search)}" placeholder="Search rows" data-submit="search" style="width:190px" aria-label="Search rows">${chips}${btn('filter-open', '+ Filter')}` : ''}
    <span style="flex:1"></span>
    ${tab.view === 'data' ? `<details class="dbx-menu"><summary>Export</summary><div>${btn('export:csv', 'CSV (Excel)')}${btn('export:json', 'JSON')}${btn('export:sql', 'SQL INSERTs')}</div></details>` : ''}
    ${btn('reload-tab', icon('RefreshCw'), 'title="Read again" aria-label="Read again"')}</div>`;
  const filterRow = tab.filterOpen
    ? `<div class="dbx-bar"><label class="fp-muted" for="fcol">Show rows where</label><select id="fcol" name="fcol">${d.columns.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select>
      <select name="fop" aria-label="How"><option value="=">is</option><option value="contains">contains</option><option value="null">is NULL</option><option value="raw">SQL condition…</option></select>
      <input name="fval" placeholder="value" data-submit="filter-add" style="flex:1;max-width:320px" aria-label="Value">${btn('filter-add', 'Add', 'class="primary"')}${btn('filter-open', 'Cancel')}</div>`
    : '';
  if (tab.view === 'structure') {
    const cols = d.columns.map((c) => `<tr><td>${esc(c.name)}${c.key === 'PRI' ? ' <span class="fp-badge">key</span>' : ''}</td><td class="fp-mono">${esc(c.type)}</td><td>${c.nullable ? 'yes' : 'no'}</td><td class="fp-mono">${c.def === null || c.def === undefined ? '' : esc(c.def)}</td><td>${esc(c.extra)}</td></tr>`).join('');
    const idx = d.indexes.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.unique ? 'unique' : ''}</td><td class="fp-mono">${esc(i.columns.join(', ') || i.def || '')}</td></tr>`).join('');
    return {
      main: `${head}<div class="dbx-scroll"><div class="fp-table-box"><table><thead><tr><th>Column</th><th>Type</th><th>Empty (NULL)</th><th>Default</th><th></th></tr></thead><tbody>${cols}</tbody></table></div>
        ${d.indexes.length ? `<h3>Indexes</h3><div class="fp-table-box"><table><tbody>${idx}</tbody></table></div>` : ''}
        ${d.create ? `<div class="fp-between"><h3>How it is made</h3>${btn('create-to-sql', 'Open in an SQL tab')}</div><pre class="dbx-pre">${esc(d.create)}</pre>` : ''}
        <div class="fp-row">${btn('tool:backup-table', 'Back up this table')}${isTable ? btn('empty-table', 'Empty it', `class="danger" data-confirm="Remove every row of ${esc(tab.table.name)}?${production ? ' This is a production server.' : ''}" data-confirm-label="Empty it"`) + btn('drop-table', 'Delete the table', `class="danger" data-confirm="Delete the table ${esc(tab.table.name)} and all its rows? This cannot be undone.${production ? ' This is a production server.' : ''}" data-confirm-label="Delete it"`) : ''}</div></div>`,
      grids: {},
    };
  }
  const rows = await loadRows(e, tab, d);
  tab.shown = rows;
  const hidden = rows.columns.map((c) => c.name === '__rowid');
  const gridCols = rows.columns.filter((_, i) => !hidden[i]);
  tab.gridCols = gridCols.map((c) => c.name);
  const typeOf = (name) => (d.columns.find((c) => c.name === name) || {}).type;
  const from = tab.page * tab.size + 1;
  const total = tab.table.rows !== null && !tab.search && !tab.filters.length ? ` of ~${Number(tab.table.rows).toLocaleString('en')}` : '';
  const pager = { text: rows.rows.length ? `Rows ${from.toLocaleString('en')}–${(from + rows.rows.length - 1).toLocaleString('en')}${total}` : '', prev: tab.page > 0, next: rows.more, size: tab.size, sizes: PAGE_SIZES };
  const grid = {
    columns: gridCols.map((c) => {
      const type = typeOf(c.name) || c.type;
      return { name: c.name, type, key: d.pk.includes(c.name), mono: /date|time|json|char\(36\)|uuid/i.test(type || '') };
    }),
    rows: rows.rows.map((r) => r.filter((_, i) => !hidden[i])),
    version: `${tab.id}:${tab.loads}`,
    editable,
    insert: isTable,
    delete: editable,
    sort: tab.sort ? { column: tab.gridCols.indexOf(tab.sort.column), dir: tab.sort.dir } : null,
    firstRow: from,
    empty: tab.search || tab.filters.length ? 'No rows match.' : 'This table is empty. Right-click → Add a row.',
    preview: tab.preview,
    confirmSave: production ? `${tab.table.name} is on a production server. Save the changes?` : null,
    filterable: true,
    status: !editable && isTable ? 'No primary key: change rows with SQL' : !isTable ? 'A view: read only' : engineLabel(e),
    pager,
  };
  return { main: `${head}${filterRow}<fp-grid data-grid="rows"></fp-grid>`, grids: { rows: grid } };
}

function drawQueryTab(ws, tab, production) {
  const okNodes = (ws.nodes || []).filter((x) => !x.error);
  const pick = okNodes.length > 1 ? `<label class="fp-muted" for="qnode">in</label><select id="qnode" name="qnode" data-action="qnode" style="width:auto">${okNodes.map((x) => `<option value="${esc(x.key)}" ${x.key === tab.node ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>` : `<span class="fp-muted">in <b class="fp-mono" style="color:var(--fp-text)">${esc((nodeOf(ws, tab.node) || {}).label || '')}</b></span>`;
  const results = tab.results || [];
  const which = results.length ? Math.min(tab.resultIdx, results.length) : 0;
  const segs = results.length ? `<div class="dbx-seg" role="tablist" aria-label="Results">${results.map((r, i) => btn(`result:${i}`, results.length > 1 ? `Result ${i + 1}` : 'Result', `role="tab" aria-selected="${which === i}"`)).join('')}${btn(`result:${results.length}`, 'Messages', `role="tab" aria-selected="${which === results.length}"`)}</div>` : '';
  let out = '';
  const grids = {};
  if (tab.ran && results.length && which < results.length) {
    const r = results[which];
    const so = tab.sort[which];
    let rows = r.rows;
    if (so) rows = [...rows].sort((a, b) => { const x = a[so.column], y = b[so.column]; return (x === y ? 0 : x === null ? -1 : y === null ? 1 : x > y ? 1 : -1) * (so.dir === 'desc' ? -1 : 1); });
    grids.result = { columns: r.columns.map((c) => ({ name: c.name, type: c.type })), rows, version: `${tab.id}:${tab.ran}:${which}`, sort: so || null, empty: 'No rows.', status: `${plural(r.rowCount, 'row')}${r.truncated ? ` (showing ${r.rows.length}: add LIMIT, or export)` : ''}` };
    out = `<fp-grid data-grid="result"></fp-grid>`;
  } else if (tab.ran) {
    out = `<div class="dbx-msgs">${tab.messages.map((m) => `<div class="${m.bad ? 'bad' : ''}">${esc(m.text)}</div>`).join('')}</div>`;
  } else out = `<div class="dbx-empty"><span>Write SQL above and press Run (Ctrl+Enter).</span></div>`;
  const pending = tab.pending ? `<div class="dbx-note">${'<div class="fp-notice warn"><span>This SQL changes data on a production server.</span>' + btn('run-anyway', 'Run it on production', 'class="danger"') + '</div>'}</div>` : '';
  return {
    main: `<div class="dbx-bar">${btn('run', `${icon('Play')} Run`, 'class="primary"')}<span class="fp-muted" style="font-size:11.5px">Ctrl+Enter</span>${pick}${(ws.history || []).length ? `<details class="dbx-menu"><summary>Recent</summary><div style="left:0;right:auto;width:440px">${ws.history.map((h, k) => btn(`history:${k}`, esc(h.replace(/\s+/g, ' ').slice(0, 90)), 'class="fp-mono" style="font-size:11.5px"')).join('')}</div></details>` : ''}<span style="flex:1"></span>${tab.timing ? `<span class="fp-muted">${esc(tab.timing)}</span>` : ''}${segs}${results.length ? btn('export-result', 'Export CSV') : ''}</div>
      <textarea class="dbx-sql" name="sql" data-submit="run" spellcheck="false" aria-label="SQL" placeholder="SELECT * FROM … LIMIT 100">${esc(tab.sql)}</textarea>${pending}${out}`,
    grids,
  };
}

function drawReplaceTab(ws, tab, production) {
  const n = nodeOf(ws, tab.node);
  const e = n ? n.entry : null;
  const prefix = (e && e.prefix) || prefixOf(ws.tables[tab.node] || []);
  const rep = tab.report;
  const report = rep
    ? `<div class="fp-card"><div class="fp-card-title">${rep.dry ? 'Found' : 'Replaced'}: ${plural(rep.total, 'value')} in ${plural(rep.tables.filter((t) => t.count).length, 'table')}</div>
      <div class="fp-table-box"><table><tbody>${rep.tables.filter((t) => t.count || t.skipped).map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.count ? t.count.toLocaleString('en') : ''}</td><td class="fp-muted">${esc(t.skipped || '')}</td></tr>`).join('')}</tbody></table></div></div>`
    : '';
  return `<div class="dbx-scroll" style="max-width:760px">
    <h2 style="margin:0">Find and replace in ${esc(n ? n.label : '')}</h2>
    <p class="fp-hint" style="margin:0">Replaces text in every text column, e.g. an old web address after moving a site. WordPress’s saved settings (widgets, theme options) keep working. Back up first.</p>
    <div class="fp-field"><label for="find">Find</label><input id="find" name="find" value="${esc(tab.find || '')}" placeholder="http://old-site.test"></div>
    <div class="fp-field"><label for="repl">Replace with</label><input id="repl" name="repl" value="${esc(tab.repl || '')}" placeholder="https://www.new-site.com"></div>
    ${prefix ? `<label class="fp-check"><input type="checkbox" name="onlyPrefix" ${tab.onlyPrefix !== false ? 'checked' : ''}> Only tables starting with ${esc(prefix)}</label>` : ''}
    <div class="fp-row">${btn('replace-dry', `${icon('Search')} Count first`)}${btn('replace-run', 'Replace', `class="primary danger" data-confirm="Replace every match in ${esc(n ? n.label : 'the database')}? Back up first: this cannot be undone.${production ? ' This is a production server.' : ''}" data-confirm-label="Replace"`)}</div>
    ${report}</div>`;
}

/** Find (and replace) in every text column; tables without a one-column key are listed as skipped. */
async function findReplace(e, where, list, opts, dry) {
  const engine = engineOf(e);
  const find = opts.find;
  if (!find) throw new Error('Write what to find');
  const report = { dry, total: 0, tables: [] };
  for (const t of list.filter((x) => x.type === 'table' && (!opts.prefix || x.name.startsWith(opts.prefix)))) {
    const d = await describe(e, t);
    const cols = d.columns.filter((c) => isTextType(c.type)).map((c) => c.name);
    if (!cols.length) continue;
    const key = d.rowid ? 'rowid' : d.pk.length === 1 ? d.pk[0] : null;
    if (!key) {
      report.tables.push({ name: t.name, count: 0, skipped: 'no one-column key: not searched' });
      continue;
    }
    const cast = (c) => (engine === 'postgres' ? `${qi(engine, c)}::text` : qi(engine, c));
    const cond = cols.map((c) => `${cast(c)} LIKE ? ESCAPE '!'`).join(' OR ');
    let last = null;
    let count = 0;
    for (;;) {
      const params = cols.map(() => likeAnywhere(find));
      const after = last === null ? '' : ` AND ${qi(engine, key)} > ?`;
      if (last !== null) params.push(last);
      const r = await q(e, `SELECT ${qi(engine, key)}, ${cols.map((c) => qi(engine, c)).join(', ')} FROM ${tableRef(engine, t)} WHERE (${cond})${after} ORDER BY ${qi(engine, key)} LIMIT 200`, params, 200);
      const rows = rowsOf(r);
      if (!rows.length) break;
      for (const row of rows) {
        last = row[0];
        const sets = [];
        const vals = [];
        cols.forEach((c, i) => {
          const old = row[i + 1];
          if (typeof old !== 'string' || !old.includes(find)) return;
          count += old.split(find).length - 1;
          const now = replaceIn(old, find, opts.repl);
          if (now !== old) {
            sets.push(`${qi(engine, c)} = ?`);
            vals.push(now);
          }
        });
        if (!dry && sets.length) await q(e, `UPDATE ${tableRef(engine, t)} SET ${sets.join(', ')} WHERE ${qi(engine, key)} = ?`, [...vals, row[0]]);
      }
      if (rows.length < 200) break;
    }
    report.total += count;
    report.tables.push({ name: t.name, count });
  }
  void where;
  return report;
}

FilePilotAPI.registerPanel('browser', {
  title: 'Database',
  icon: 'Database',
  render: renderBrowser,
  async onAction(action, values, ctx) {
    const state = (ctx && ctx.state) || {};
    const ws = wsOf(wsKey(state));
    const list = await wsEntries(state);
    if (ws.nodes === null) await loadNodes(ws, list);
    ws.note = null;
    const say = (kind, text) => (ws.note = { kind, text });
    const tab = ws.tabs.find((t) => t.id === ws.active) || null;
    if (tab && tab.kind === 'query' && typeof values.sql === 'string') tab.sql = values.sql;
    if (tab && tab.kind === 'replace') {
      if (typeof values.find === 'string') tab.find = values.find;
      if (typeof values.repl === 'string') tab.repl = values.repl;
      if (typeof values.onlyPrefix === 'boolean') tab.onlyPrefix = values.onlyPrefix;
    }
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    const curNode = () => nodeOf(ws, (tab && tab.node) || ws.current) || (ws.nodes || []).find((n) => !n.error) || null;
    try {
      switch (verb) {
        case 'node': {
          const n = nodeOf(ws, arg);
          if (!n) break;
          if (n.error) {
            ws.current = n.key;
            break;
          }
          ws.expanded[n.key] = !(ws.expanded[n.key] && ws.current === n.key);
          ws.current = n.key;
          break;
        }
        case 'open': {
          const [nodeKey, idx] = [arg.slice(0, arg.lastIndexOf('#')), Number(arg.slice(arg.lastIndexOf('#') + 1))];
          const n = nodeOf(ws, nodeKey);
          const t = n && (ws.tables[n.key] || [])[idx];
          if (t) openTableTab(ws, n, t);
          break;
        }
        case 'tab':
          ws.active = arg;
          if (ws.tabs.find((t) => t.id === arg)) ws.current = ws.tabs.find((t) => t.id === arg).node || ws.current;
          break;
        case 'close': {
          const at = ws.tabs.findIndex((t) => t.id === arg);
          ws.tabs = ws.tabs.filter((t) => t.id !== arg);
          if (ws.active === arg) ws.active = (ws.tabs[Math.min(at, ws.tabs.length - 1)] || {}).id || null;
          break;
        }
        case 'new-query': {
          const n = curNode();
          newQueryTab(ws, n ? n.key : null, n && engineOf(n.entry) === 'mysql' ? `SELECT *\nFROM ${(ws.tables[n.key] || [])[0] ? qi('mysql', ws.tables[n.key][0].name) : 'my_table'}\nLIMIT 100;` : 'SELECT 1;');
          break;
        }
        case 'refresh-all': {
          for (const e of list) {
            const o = opened.get(e.id);
            opened.delete(e.id);
            if (o) await FilePilotAPI.db.close(o.handle).catch(() => {});
          }
          ws.nodes = null;
          ws.tables = {};
          for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
          break;
        }
        case 'retry': {
          const o = opened.get(arg);
          opened.delete(arg);
          if (o) await FilePilotAPI.db.close(o.handle).catch(() => {});
          ws.nodes = null;
          break;
        }
        case 'scan': {
          const server = state.server || (list[0] && list[0].via);
          if (!server) break;
          const files = await FilePilotAPI.db.findConfigs(server);
          const have = await entries();
          ws.found = [];
          for (const f of files) {
            const found = parseSiteConfig(f.path.split('/').pop(), f.text);
            if (!found || found.engine === 'sqlite' || !found.database) continue;
            const host = isLocalHost(found.host) ? '127.0.0.1' : found.host;
            const known = have.some((x) => x.via === server && (x.database || '') === found.database && (x.user || '') === found.user) || ws.found.some((x) => x.found.database === found.database && x.found.user === found.user);
            if (!known) ws.found.push({ path: f.path, found: { ...found, host } });
          }
          say('ok', ws.found.length ? `Found ${plural(ws.found.length, 'more database')} on this server.` : 'No other sites’ databases found on this server.');
          break;
        }
        case 'found': {
          const f = (ws.found || [])[Number(arg)];
          const server = state.server || (list[0] && list[0].via);
          if (!f || !server) break;
          const name = await serverName(server);
          const e = await addEntry({ name: `${f.found.database} (${name})`, engine: f.found.engine, via: server, host: f.found.host, port: f.found.port || null, user: f.found.user, database: f.found.database, tls: 'prefer', prefix: f.found.prefix || '', from: f.path }, f.found.password);
          ws.found = ws.found.filter((x) => x !== f);
          ws.nodes = null;
          await loadNodes(ws, await wsEntries(state));
          const n = (ws.nodes || []).find((x) => x.entry.id === e.id && !x.error);
          if (n) {
            ws.expanded[n.key] = true;
            ws.current = n.key;
          }
          break;
        }
        case 'view':
          if (tab) tab.view = arg;
          break;
        case 'search':
          if (tab) {
            tab.search = String(values.search || '').trim();
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'filter-open':
          if (tab) tab.filterOpen = !tab.filterOpen;
          break;
        case 'filter-add': {
          if (!tab) break;
          const op = String(values.fop || '=');
          const v = String(values.fval || '');
          if (op === 'raw') {
            if (!v.trim()) throw new Error('Write the condition, e.g. id > 100');
            tab.filters.push({ raw: v.trim() });
          } else if (op === 'null') tab.filters.push({ column: String(values.fcol), isNull: true });
          else if (op === 'contains') {
            const engine = engineOf(curNode().entry);
            tab.filters.push({ raw: `${engine === 'postgres' ? `${qi(engine, String(values.fcol))}::text ILIKE` : `${qi(engine, String(values.fcol))} LIKE`} ${shownLiteral(likeAnywhere(v))} ESCAPE '!'` });
          } else tab.filters.push({ column: String(values.fcol), value: v });
          tab.filterOpen = false;
          tab.page = 0;
          tab.loads += 1;
          break;
        }
        case 'unfilter':
          if (tab) {
            tab.filters.splice(Number(arg), 1);
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'grid-size':
        case 'size':
          if (tab) {
            tab.size = PAGE_SIZES.includes(Number(values.size)) ? Number(values.size) : 100;
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'grid-page':
        case 'page':
          if (tab) {
            tab.page = (arg || values.dir) === 'prev' ? Math.max(0, tab.page - 1) : tab.page + 1;
            tab.loads += 1;
          }
          break;
        case 'reload-tab':
          if (tab) {
            tab.desc = null;
            tab.loads = (tab.loads || 0) + 1;
          }
          break;
        case 'grid-sort': {
          if (!tab) break;
          if (tab.kind === 'query') tab.sort[tab.resultIdx] = { column: Number(values.column), dir: values.dir === 'desc' ? 'desc' : 'asc' };
          else {
            tab.sort = { column: String(values.name), dir: values.dir === 'desc' ? 'desc' : 'asc' };
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        }
        case 'grid-filter':
          if (tab && tab.kind === 'table') {
            tab.filters.push(values.isNull === 'true' ? { column: String(values.name), isNull: true } : { column: String(values.name), value: String(values.value) });
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'grid-preview':
        case 'grid-save': {
          if (!tab || tab.kind !== 'table') break;
          const e = curNode().entry;
          const d = tab.desc || (tab.desc = await describe(e, tab.table));
          const stmts = changeStatements(engineOf(e), tab, d, JSON.parse(String(values.changes || '{}')));
          if (verb === 'grid-preview') {
            tab.preview = previewOf(stmts) || '(nothing to change)';
            return true;
          }
          if (!stmts.length) break;
          const results = await runTogether(e, stmts);
          const missed = results.filter((r) => r && r.rowsAffected === 0).length;
          tab.preview = null;
          tab.loads += 1;
          say(missed ? 'warn' : 'ok', missed ? `Saved, but ${plural(missed, 'row')} had changed meanwhile and stayed as it was. The rows are read again.` : `Saved ${plural(stmts.length, 'change')}.`);
          break;
        }
        case 'qnode':
          if (tab && tab.kind === 'query') tab.node = String(values.qnode || tab.node);
          break;
        case 'run':
        case 'run-anyway': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          if (!n) throw new Error('Choose a database on the left first');
          const sql = String(tab.sql || '').trim();
          if (!sql) throw new Error('Write SQL to run');
          const info = opened.get(n.entry.id) ? opened.get(n.entry.id).info : null;
          if (verb === 'run' && info && info.production && changesData(sql)) {
            tab.pending = true;
            break;
          }
          tab.pending = null;
          const engine = engineOf(n.entry);
          // In the same call as the SQL: a new connection (after an idle one was closed) gets it too.
          const pre = engine === 'mysql' && n.where ? `USE ${qi('mysql', n.where)};\n` : engine === 'postgres' && n.where ? `SET search_path TO ${qi('postgres', n.where)}, public;\n` : '';
          ws.history = [sql, ...(ws.history || []).filter((h) => h !== sql)].slice(0, HISTORY);
          const t0 = Date.now();
          try {
            const res = (await q(n.entry, pre + sql, null, SQL_ROWS)).slice(pre ? 1 : 0);
            tab.results = res.filter((r) => r.columns.length);
            tab.messages = res.map((r, k) => ({ text: r.columns.length ? `Statement ${k + 1}: ${plural(r.rowCount, 'row')}` : `Statement ${k + 1}: ${plural(r.rowsAffected, 'row')} changed${r.lastInsertId ? `, new id ${r.lastInsertId}` : ''}` }));
            tab.resultIdx = tab.results.length ? 0 : 0;
            if (!tab.results.length) tab.resultIdx = 0;
            tab.timing = `${Date.now() - t0} ms`;
            if (changesData(sql)) {
              ws.tables = {};
              for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
            }
          } catch (err) {
            tab.results = [];
            tab.messages = [{ text: err.message || String(err), bad: true }];
            tab.timing = `${Date.now() - t0} ms`;
          }
          tab.sort = {};
          tab.ran = (tab.ran || 0) + 1;
          break;
        }
        case 'history':
          if (tab && tab.kind === 'query') tab.sql = (ws.history || [])[Number(arg)] || tab.sql;
          break;
        case 'result':
          if (tab && tab.kind === 'query') tab.resultIdx = Number(arg);
          break;
        case 'export-result': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          const o = await connect(n.entry);
          const r = await FilePilotAPI.db.export(o.handle, { sql: tab.sql, format: 'csv', name: 'result' });
          if (r) say('ok', `Exported ${plural(r.rows, 'row')} to ${r.path}.`);
          break;
        }
        case 'export': {
          if (!tab || tab.kind !== 'table') break;
          const e = curNode().entry;
          const o = await connect(e);
          const rows = tab.shown || (await loadRows(e, tab, tab.desc || (tab.desc = await describe(e, tab.table))));
          const engine = engineOf(e);
          const sql = rows.sql.replace(/^SELECT rowid AS [^,]+, \*/, 'SELECT *');
          const r = await FilePilotAPI.db.export(o.handle, { sql, params: rows.params.length ? rows.params : undefined, format: arg, table: arg === 'sql' ? (engine === 'postgres' ? `${tab.table.schema}.${tab.table.name}` : tab.table.name) : undefined, name: tab.table.name });
          if (r) say('ok', `Exported ${plural(r.rows, 'row')} to ${r.path}.`);
          break;
        }
        case 'create-to-sql':
          if (tab && tab.desc) newQueryTab(ws, tab.node, tab.desc.create);
          break;
        case 'empty-table':
        case 'drop-table': {
          if (!tab || tab.kind !== 'table') break;
          const e = curNode().entry;
          const engine = engineOf(e);
          const t = tab.table;
          await q(e, verb === 'drop-table' ? `DROP TABLE ${tableRef(engine, t)}` : engine === 'sqlite' ? `DELETE FROM ${tableRef(engine, t)}` : `TRUNCATE TABLE ${tableRef(engine, t)}`);
          say('ok', verb === 'drop-table' ? `Deleted the table ${t.name}.` : `Emptied ${t.name}.`);
          delete ws.tables[tab.node];
          if (verb === 'drop-table') ws.tabs = ws.tabs.filter((x) => x !== tab), (ws.active = (ws.tabs[0] || {}).id || null);
          else tab.loads += 1;
          break;
        }
        case 'tool': {
          const n = curNode();
          if (!n || n.error) throw new Error('Choose a database on the left first');
          const e = n.entry;
          const o = await connect(e);
          const engine = engineOf(e);
          if (engine === 'mysql' && n.where) await q(e, `USE ${qi('mysql', n.where)}`);
          if (arg === 'backup' || arg === 'backup-table') {
            const only = arg === 'backup-table' && tab && tab.kind === 'table' ? [engine === 'postgres' && tab.table.schema !== 'public' ? `${tab.table.schema}.${tab.table.name}` : tab.table.name] : undefined;
            const r = await FilePilotAPI.db.dump(o.handle, { tables: only, name: only ? only[0] : n.label });
            if (r) say('ok', `Backed up ${plural(r.tables, 'table')} and ${plural(r.rows, 'row')} to ${r.path}.${r.notes.length ? ' ' + r.notes.join(' ') : ''}`);
          } else if (arg === 'import') {
            const r = await FilePilotAPI.db.import(o.handle, { keepGoing: false });
            if (r) {
              say(r.failed ? 'error' : 'ok', `Ran ${plural(r.statements, 'statement')} from ${r.path.split(/[\\/]/).pop()}${r.failed ? `; ${r.failed} failed` : ''}.`);
              ws.tables = {};
              for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
            }
          } else if (arg === 'replace') toolTab(ws, 'replace', n.key, `Find and replace · ${n.label}`);
          else if (arg === 'add') toolTab(ws, 'add', n.key, 'Add a database');
          break;
        }
        case 'replace-dry':
        case 'replace-run': {
          if (!tab || tab.kind !== 'replace') break;
          const n = nodeOf(ws, tab.node);
          const list2 = await nodeTables(ws, n);
          const prefix = n.entry.prefix || prefixOf(list2);
          tab.report = await findReplace(n.entry, n.where, list2, { find: tab.find || '', repl: tab.repl || '', prefix: tab.onlyPrefix !== false ? prefix : '' }, verb === 'replace-dry');
          if (verb === 'replace-run') say('ok', `Replaced ${plural(tab.report.total, 'value')}.`);
          break;
        }
        case 'add-save': {
          const f = readForm(values);
          if (!f.name) f.name = f.database || f.host || 'Database';
          if (!f.via && !f.host) throw new Error('Give the address of the database server, or reach it through a saved server');
          await addEntry(f, String(values.password || ''));
          ws.tabs = ws.tabs.filter((t) => t.kind !== 'add');
          ws.active = (ws.tabs[0] || {}).id || null;
          ws.nodes = null;
          break;
        }
        case 'add-cancel':
          ws.tabs = ws.tabs.filter((t) => t.kind !== 'add');
          ws.active = (ws.tabs[0] || {}).id || null;
          break;
        default:
          break;
      }
    } catch (err) {
      say('error', err.message || String(err));
    }
    await saveWs(wsKey(state), ws);
    return true;
  },
});

// ── The side panel: saved databases ───────────────────────────────────────

let sideNote = null;
let adding = null;

async function entryForm(e, via) {
  const servers = await FilePilotAPI.db.servers().catch(() => []);
  const x = e || adding || (via ? { via, host: '127.0.0.1' } : {});
  const engine = x.engine || 'mysql';
  return `<div class="fp-card fp-stack"><div class="fp-card-title">${e ? 'Settings of ' + esc(e.name) : 'Add a database'}</div>
    <div class="fp-field"><label>Name</label><input name="label" value="${esc(x.name || '')}" placeholder="Shop (live)"></div>
    <div class="fp-field"><label>Kind</label><select name="engine">${[
      ['mysql', 'MySQL / MariaDB'],
      ['postgres', 'PostgreSQL (CockroachDB too)'],
    ]
      .map(([k, l]) => `<option value="${k}" ${k === engine ? 'selected' : ''}>${l}</option>`)
      .join('')}</select></div>
    <div class="fp-field"><label>Reach it</label><select name="via"><option value="">Directly from this computer</option>${servers.map((s) => `<option value="${esc(s.id)}" ${s.id === x.via ? 'selected' : ''}>Through ${esc(s.name)} (SSH)${s.production ? ' · production' : ''}</option>`).join('')}</select>
      <div class="fp-hint">Through a server: the database's address is as that server sees it, usually 127.0.0.1.</div></div>
    <div class="fp-row"><div class="fp-field" style="flex:1 1 140px"><label>Address</label><input name="host" value="${esc(x.host || '')}" placeholder="127.0.0.1"></div><div class="fp-field" style="flex:0 0 76px"><label>Port</label><input name="port" value="${esc(x.port || '')}" placeholder="${engine === 'postgres' ? 5432 : 3306}"></div></div>
    <div class="fp-field"><label>User</label><input name="user" value="${esc(x.user || '')}"></div>
    <div class="fp-field"><label>Password</label><input type="password" name="password" value="" placeholder="${e ? 'Unchanged' : ''}"></div>
    <div class="fp-field"><label>Database</label><input name="database" value="${esc(x.database || '')}" placeholder="${engine === 'postgres' ? 'postgres' : 'Optional: choose later'}"></div>
    <div class="fp-field"><label>Encryption (TLS)</label><select name="tls">${[
      ['prefer', 'When the server offers it'],
      ['off', 'Off'],
      ['require', 'Required'],
      ['verify', 'Required, certificate checked'],
    ]
      .map(([k, l]) => `<option value="${k}" ${k === (x.tls || 'prefer') ? 'selected' : ''}>${l}</option>`)
      .join('')}</select></div>
    <div class="fp-row">${btn(e ? 'save-entry' : 'add-save', 'Save and open', 'class="primary"')}${btn(e ? 'edit-cancel-entry' : 'add-cancel', 'Cancel')}</div></div>`;
}

function readForm(values) {
  const port = Number(values.port);
  return {
    // "label": a field named "name" is taken out of panels (it clashes with forms' own name).
    name: String(values.label || '').trim(),
    engine: values.engine === 'postgres' ? 'postgres' : 'mysql',
    via: String(values.via || '') || null,
    host: String(values.host || '').trim(),
    port: port > 0 && port < 65536 ? port : null,
    user: String(values.user || '').trim(),
    database: String(values.database || '').trim(),
    tls: ['off', 'prefer', 'require', 'verify'].includes(String(values.tls)) ? String(values.tls) : 'prefer',
  };
}

function entryLabel(e) {
  if (e.engine === 'sqlite') return e.connection ? `SQLite file on a server` : 'SQLite file';
  return `${engineLabel(e)}${e.database ? ' · ' + e.database : ''}`;
}

FilePilotAPI.registerPanel('databases', {
  title: 'Databases',
  icon: 'Database',
  async render(ctx) {
    const list = await entries();
    const servers = await FilePilotAPI.db.servers().catch(() => []);
    const name = (id) => (servers.find((s) => s.id === id) || {}).name;
    // Databases reached through a server open together, in that server's tab.
    const groups = new Map();
    for (const e of list) {
      const k = e.via ? `server:${e.via}` : `db:${e.id}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    const forget = (e) => btn(`forget:${e.id}`, icon('Trash2'), `class="fp-btn" title="Remove ${esc(e.name)} from the list" aria-label="Remove ${esc(e.name)}" data-confirm="Remove ${esc(e.name)} from Database explorer? The database itself stays as it is." data-confirm-label="Remove" style="height:26px;padding:0 6px;border:0;background:transparent"`);
    const rows = [...groups.entries()]
      .map(([k, es]) => {
        const e = es[0];
        if (k.startsWith('server:'))
          return `<li style="flex-direction:column;align-items:stretch;padding:0"><button class="fp-item" data-action="open:${esc(e.id)}" title="Open">${icon('Server')}<span class="fp-item-main"><span class="fp-item-title">${esc(name(e.via) || 'A saved server')}</span><span class="fp-item-sub">${plural(es.length, 'database')} · through SSH</span></span></button>
            ${es.map((x) => `<div style="display:flex;align-items:center;gap:6px;padding:0 8px 4px 40px;font-size:12px"><span class="fp-mono fp-truncate" style="flex:1">${esc(x.database || x.name)}</span><span class="fp-muted" style="font-size:11px">${esc(engineLabel(x))}</span>${forget(x)}</div>`).join('')}</li>`;
        return `<li style="padding:0 8px 0 0"><button class="fp-item" data-action="open:${esc(e.id)}" title="Open">${icon(e.engine === 'sqlite' ? 'FileCode' : 'Database')}<span class="fp-item-main"><span class="fp-item-title">${esc(e.name)}</span><span class="fp-item-sub">${esc(entryLabel(e))}${e.host ? ` · ${esc(e.host)}` : ''}</span></span></button>${forget(e)}</li>`;
      })
      .join('');
    const server = ctx && ctx.connection;
    return `<div class="fp-stack">
      ${notice(sideNote)}
      <div class="fp-row">${btn('add', `${icon('Plus')} Add a database`, 'class="primary"')}${btn('pick-sqlite', `${icon('FileCode')} Open a SQLite file`)}</div>
      ${adding ? await entryForm(null) : ''}
      ${list.length ? `<ul class="fp-list">${rows}</ul>` : `<div class="fp-empty">No databases yet.<br>Add one, or right-click a site's <span class="fp-mono">wp-config.php</span> or <span class="fp-mono">.env</span> and choose <b>Open this site's database</b>.</div>`}
      ${server ? `<p class="fp-hint">${icon('Server')} ${esc(server.name)} is open: right-click its site's settings file (wp-config.php, .env) to open the database it names, or ${btn('add-here', 'add one through it')}.</p>` : ''}
    </div>`;
  },
  async onAction(action, values, ctx) {
    sideNote = null;
    try {
      if (action === 'add') adding = {};
      else if (action === 'add-here') adding = { via: ctx && ctx.connection ? ctx.connection.id : null, host: '127.0.0.1' };
      else if (action === 'add-cancel') adding = null;
      else if (action === 'add-save') {
        const f = readForm(values);
        if (!f.name) f.name = f.database || f.host || 'Database';
        if (!f.via && !f.host) throw new Error('Give the address of the database server, or reach it through a saved server');
        const e = await addEntry(f, String(values.password || ''));
        adding = null;
        opened.delete(e.id);
        await openTab(ctx, e);
      } else if (action === 'pick-sqlite') {
        const file = await FilePilotAPI.db.pickFile();
        if (!file) return false;
        const e = await addEntry({ name: file.path.split(/[\\/]/).pop(), engine: 'sqlite', file: file.path, connection: null });
        await openTab(ctx, e);
      } else if (action.startsWith('open:')) {
        const e = (await entries()).find((x) => x.id === action.slice(5));
        if (e) await openTab(ctx, e);
      } else if (action.startsWith('forget:')) {
        const e = (await entries()).find((x) => x.id === action.slice(7));
        if (e) {
          await removeEntry(e.id);
          if (e.engine === 'sqlite') await FilePilotAPI.db.forgetFile({ connection: e.connection || null, path: e.file }).catch(() => {});
        }
      }
    } catch (err) {
      sideNote = { kind: 'error', text: err.message || String(err) };
    }
    return true;
  },
});

/** A database's tab: all the databases of its server together, or this one alone. */
async function openTab(ctx, e) {
  if (!ctx || typeof ctx.openTab !== 'function') throw new Error('Open it from the Databases panel');
  await ctx.openTab('browser', tabFor(e, await serverName(e.via)));
}

function tabFor(e, server) {
  return e.via ? { title: `${server} · databases`, state: { server: e.via } } : { title: e.name, state: { db: e.id } };
}

// ── Commands ──────────────────────────────────────────────────────────────

FilePilotAPI.registerCommand('open-site-db', async (ctx) => {
  const file = ctx.files[0];
  if (!file) return { status: 'error', message: 'Choose a site settings file (wp-config.php, .env, configuration.php)' };
  const text = await ctx.readText(file.path);
  const found = parseSiteConfig(file.name, text);
  if (!found) return { status: 'error', message: `${file.name} names no database FilePilot can read (it reads WordPress, Laravel and other .env files, and Joomla)` };
  if (found.engine === 'sqlite') return { status: 'error', message: `This site uses a SQLite file (${found.file}): right-click that file and choose Open in Database explorer` };
  const conn = ctx.connection;
  const local = !conn;
  const sshServer = conn && (await FilePilotAPI.db.servers().catch(() => [])).find((s) => s.id === conn.id);
  let spec;
  if (local) spec = { via: null, host: found.host };
  else if (sshServer) spec = { via: conn.id, host: isLocalHost(found.host) ? '127.0.0.1' : found.host };
  else if (!isLocalHost(found.host)) spec = { via: null, host: found.host };
  else return { status: 'error', message: `${found.kind} uses a database only its server can reach (${found.host}), and ${conn.name} has no SSH. Connect to the server with SFTP to open it, or ask your host for remote database access and add it in the Databases panel.` };
  if (found.socket) await ctx.log(`The site uses the socket ${found.socket}; FilePilot connects over TCP instead (port ${found.port || 3306}).`);
  const where = conn ? conn.name : 'this computer';
  const e = await addEntry(
    {
      name: `${found.database || found.kind} (${where})`,
      engine: found.engine,
      via: spec.via,
      host: spec.host,
      port: found.port || null,
      user: found.user,
      database: found.database,
      tls: spec.via ? 'prefer' : 'prefer',
      prefix: found.prefix || '',
      from: file.path,
    },
    found.password,
  );
  opened.delete(e.id);
  for (const w of workspaces.values()) w.nodes = null;
  const t = tabFor(e, conn ? conn.name : '');
  await ctx.openTab('browser', t);
  const ws = wsOf(wsKey(t.state));
  await loadNodes(ws, await wsEntries(t.state));
  const n = (ws.nodes || []).find((x) => x.entry.id === e.id && !x.error);
  if (n) {
    ws.expanded[n.key] = true;
    ws.current = n.key;
  }
  return { message: `Opened ${found.kind}'s database ${found.database}` };
});

FilePilotAPI.registerCommand('open-sqlite', async (ctx) => {
  const file = ctx.files[0];
  if (!file) return { status: 'error', message: 'Choose a SQLite file' };
  const info = await ctx.openDatabase({ engine: 'sqlite', file: file.path });
  const e = await addEntry({ name: ctx.connection ? `${file.name} (${ctx.connection.name})` : file.name, engine: 'sqlite', file: file.path, connection: ctx.connection ? ctx.connection.id : null });
  opened.set(e.id, { handle: info.handle, info });
  await ctx.openTab('browser', tabFor(e, ''));
  return { message: `Opened ${file.name}${ctx.connection ? ' (a copy: Save to server puts changes back)' : ''}` };
});

// ── Workflow steps ────────────────────────────────────────────────────────

function localFolder(loc, what) {
  if (!loc || !loc.path) throw new Error(`Choose ${what}`);
  if (loc.server) throw new Error(`Choose ${what} on this computer (a later step can upload the file)`);
  return String(loc.path).replace(/[\\/]+$/, '');
}

FilePilotAPI.registerStep('backup', async (params, ctx) => {
  const e = await entryByName(params.database);
  const folder = localFolder(params.folder, 'a folder for the backup');
  const o = await connect(e);
  let db = e.database || e.name;
  if (engineOf(e) === 'mysql' && params.which) {
    db = String(params.which).trim();
    await q(e, `USE ${qi('mysql', db)}`);
  }
  const name = fileName(params.name || '{database}-{date}.sql.gz', { database: db });
  const to = `${folder}/${/\.(sql|gz)$/i.test(name) ? name : name + '.sql.gz'}`;
  const r = await ctx.dumpDatabase(o.handle, { to, data: params.structureOnly !== true });
  for (const n of r.notes || []) await ctx.log(n);
  return { message: `Backed up ${e.name}: ${plural(r.tables, 'table')}, ${plural(r.rows, 'row')} to ${to}`, values: { dbBackupFile: to, dbRows: String(r.rows) } };
});

FilePilotAPI.registerStep('query', async (params, ctx) => {
  const e = await entryByName(params.database);
  const sql = String(params.sql || '').trim();
  if (!sql) throw new Error('Write the SQL to run');
  const results = await q(e, sql, null, 100);
  const last = results[results.length - 1] || { columns: [], rows: [], rowsAffected: 0, rowCount: 0 };
  const rows = last.columns.length ? last.rowCount : results.reduce((n, r) => n + (r.rowsAffected || 0), 0);
  const value = last.rows[0] && last.rows[0][0] !== undefined ? cellText(last.rows[0][0]).text : '';
  if (params.stopIfNone === true && Number(rows) === 0) return { status: 'error', message: `${e.name}: the SQL found or changed no rows, so the workflow stops here` };
  await ctx.log(last.columns.length ? `${plural(last.rowCount, 'row')}${value ? `; first value: ${value}` : ''}` : `${plural(rows, 'row')} changed`);
  return { message: `${e.name}: ${last.columns.length ? plural(rows, 'row') : `${plural(rows, 'row')} changed`}`, values: { dbRows: String(rows), dbValue: value } };
});

FilePilotAPI.registerStep('export', async (params, ctx) => {
  const e = await entryByName(params.database);
  const sql = String(params.sql || '').trim();
  if (!sql) throw new Error('Write the SELECT whose rows to export');
  const folder = localFolder(params.folder, 'a folder for the file');
  const format = ['csv', 'json'].includes(params.format) ? params.format : 'csv';
  const name = fileName(params.name || `export-{date}.${format}`, { database: e.database || e.name });
  const to = `${folder}/${name.toLowerCase().endsWith('.' + format) || name.toLowerCase().endsWith('.gz') ? name : name + '.' + format}`;
  const o = await connect(e);
  const r = await ctx.exportRows(o.handle, { to, sql, format });
  return { message: `Exported ${plural(r.rows, 'row')} of ${e.name} to ${to}`, values: { dbExportFile: to, dbRows: String(r.rows) } };
});

if (typeof module !== 'undefined')
  module.exports = { esc, qi, tableRef, splitHost, phpString, parseWpConfig, parseEnv, parseDbUrl, parseJoomla, parseSiteConfig, isLocalHost, unserialize, serialize, replaceIn, likeAnywhere, cellText, size, changesData, isTextType, fileName, searchWhere, keyWhere };
