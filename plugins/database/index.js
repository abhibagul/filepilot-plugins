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
  views.delete(id);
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

// ── Views (one per open tab) ──────────────────────────────────────────────

/** id → what its tab shows */
const views = new Map();

function viewOf(id) {
  if (!views.has(id)) views.set(id, { where: null, table: null, mode: 'data', page: 0, size: 100, sort: null, dir: 'ASC', search: '', filter: '', edit: null, sql: '', results: null, history: [], note: null, find: '', repl: '', replaceReport: null, onlyPrefix: true, desc: null, list: null, places: null });
  return views.get(id);
}

/** The table a view shows, and its description (cached). */
async function currentTable(e, v) {
  if (!v.table) return null;
  if (!v.desc) v.desc = await describe(e, v.table);
  return v.desc;
}

async function loadRows(e, v) {
  const engine = engineOf(e);
  const d = await currentTable(e, v);
  const t = v.table;
  const s = searchWhere(engine, d.columns, v.search);
  const conds = [];
  const params = [];
  if (s.sql) {
    conds.push(`(${s.sql})`);
    params.push(...s.params);
  }
  if (v.filter.trim()) conds.push(`(${v.filter.trim()})`);
  const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
  const order = v.sort ? ` ORDER BY ${qi(engine, v.sort)} ${v.dir === 'DESC' ? 'DESC' : 'ASC'}` : '';
  const pick = d.rowid ? `rowid AS ${qi(engine, '__rowid')}, *` : '*';
  const sql = `SELECT ${pick} FROM ${tableRef(engine, t)}${where}${order} LIMIT ${v.size + 1} OFFSET ${v.page * v.size}`;
  const r = await q(e, sql, params.length ? params : null, v.size + 1);
  const res = r[r.length - 1] || { columns: [], rows: [] };
  return { sql, where, params, columns: res.columns, rows: res.rows.slice(0, v.size), more: res.rows.length > v.size };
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
    parts.push(v === null ? `${qi(engine, d.rowid ? 'rowid' : k)} IS NULL` : `${qi(engine, d.rowid ? 'rowid' : k)} = ?`);
    if (v !== null) params.push(v);
  }
  return { sql: parts.join(' AND '), params };
}

// ── Drawing ───────────────────────────────────────────────────────────────

const STYLE = `<style>
.db { display: grid; grid-template-columns: minmax(170px, 230px) 1fr; gap: 12px; align-items: start; }
.db-side { position: sticky; top: 0; display: flex; flex-direction: column; gap: 8px; max-height: calc(100vh - 140px); }
.db-tables { overflow: auto; border: 1px solid var(--fp-border); border-radius: 10px; background: var(--fp-card); }
.db-tables button { display: flex; width: 100%; justify-content: space-between; gap: 8px; border: 0; border-radius: 0; background: transparent; padding: 6px 10px; font-size: 12px; text-align: left; color: var(--fp-text); }
.db-tables button:hover { background: var(--fp-hover, rgba(127,127,127,.08)); }
.db-tables button.on { background: color-mix(in srgb, var(--fp-brand) 14%, transparent); font-weight: 600; }
.db-tables .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.db-tables .c { color: var(--fp-muted); font-variant-numeric: tabular-nums; font-size: 11px; }
.db-main { min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.db-grid { max-height: calc(100vh - 260px); }
.db-grid th { position: sticky; top: 0; background: var(--fp-card); z-index: 1; white-space: nowrap; }
.db-grid th button { border: 0; background: transparent; padding: 0; font: inherit; font-weight: 600; color: inherit; }
.db-grid td { max-width: 320px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12px; }
.db-grid td.null { color: var(--fp-muted); font-style: italic; }
.db-grid td.bin { color: var(--fp-muted); }
.db-grid td.num { text-align: right; font-variant-numeric: tabular-nums; }
.db-grid td.act { width: 1%; padding: 2px 6px; }
.db-grid td.act button { padding: 2px 6px; min-height: 0; }
.db-sql { width: 100%; min-height: 140px; font-family: var(--fp-mono, ui-monospace, Consolas, monospace); font-size: 12.5px; }
.db-pre { white-space: pre-wrap; word-break: break-word; font-size: 12px; max-height: 360px; overflow: auto; margin: 0; }
.db-form { display: grid; grid-template-columns: minmax(120px, 200px) 1fr auto; gap: 6px 10px; align-items: center; }
.db-form .t { color: var(--fp-muted); font-size: 11px; }
.db-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.db-head h2 { margin: 0; font-size: 15px; }
@media (max-width: 720px) { .db { grid-template-columns: 1fr; } .db-side { position: static; max-height: none; } }
</style>`;

const btn = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;
const icon = (name) => `<i data-icon="${name}"></i>`;
const notice = (n) => (n ? `<div class="fp-notice ${n.kind === 'error' ? 'error' : n.kind === 'ok' ? 'ok' : ''}">${esc(n.text)}</div>` : '');

function engineLabel(e) {
  return { mysql: 'MySQL / MariaDB', mariadb: 'MariaDB', postgres: 'PostgreSQL', sqlite: 'SQLite' }[e.engine] || e.engine;
}

async function serverName(id) {
  if (!id) return '';
  const list = await FilePilotAPI.db.servers().catch(() => []);
  return (list.find((s) => s.id === id) || {}).name || 'a saved server';
}

function gridHtml(columns, rows, opts = {}) {
  if (!columns.length) return `<div class="fp-empty">${opts.empty || 'No rows'}</div>`;
  const shown = columns.map((c, i) => ({ c, i })).filter(({ c }) => c.name !== '__rowid');
  const head = shown
    .map(({ c }) => {
      if (!opts.sortable) return `<th title="${esc(c.type)}">${esc(c.name)}</th>`;
      const on = opts.sort === c.name;
      return `<th title="${esc(c.type)}"><button data-action="sort:${esc(c.name)}">${esc(c.name)}${on ? (opts.dir === 'DESC' ? ' ▼' : ' ▲') : ''}</button></th>`;
    })
    .join('');
  const body = rows
    .map((r, ri) => {
      const cells = shown
        .map(({ i }) => {
          const t = cellText(r[i]);
          const full = typeof r[i] === 'string' ? r[i].slice(0, 2000) : t.text;
          return `<td class="${t.kind}" title="${esc(full)}">${esc(t.text)}</td>`;
        })
        .join('');
      const acts = opts.editable ? `<td class="act">${btn(`edit:${ri}`, icon('Pencil'), 'title="Edit this row"')}${btn(`delete:${ri}`, icon('Trash2'), `class="danger" title="Delete this row" data-confirm="Delete this row?${opts.production ? ' This database is on a production server.' : ''}" data-confirm-label="Delete"`)}</td>` : '';
      return `<tr>${acts}${cells}</tr>`;
    })
    .join('');
  return `<div class="fp-table-box db-grid"><table><thead><tr>${opts.editable ? '<th></th>' : ''}${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function editForm(d, columns, row, v, production) {
  const isNew = v.edit === 'new';
  const fields = d.columns
    .map((c) => {
      const i = columns.findIndex((x) => x.name === c.name);
      const val = isNew ? null : row[i];
      const big = val !== null && typeof val === 'object';
      const text = val === null || big ? '' : typeof val === 'boolean' ? (val ? 'true' : 'false') : String(val);
      const multiline = !big && (text.length > 80 || text.includes('\n') || /text|json/i.test(c.type));
      const input = big
        ? `<span class="fp-muted">${esc(cellText(val).text)}: change it with SQL</span>`
        : multiline
          ? `<textarea name="f:${esc(c.name)}" rows="3">${esc(text)}</textarea>`
          : `<input name="f:${esc(c.name)}" value="${esc(text)}" placeholder="${isNew && (c.auto || (c.def !== null && c.def !== undefined)) ? esc(c.auto ? 'automatic' : `default: ${c.def}`) : ''}">`;
      const nullBox = c.nullable && !big ? `<label class="fp-check"><input type="checkbox" name="n:${esc(c.name)}" ${val === null && !isNew ? 'checked' : ''}> NULL</label>` : '<span></span>';
      return `<div><div>${esc(c.name)}</div><div class="t">${esc(c.type)}${c.key === 'PRI' ? ' · key' : ''}</div></div>${input}${nullBox}`;
    })
    .join('');
  return `<div class="fp-card"><div class="fp-between"><div class="fp-card-title">${isNew ? 'New row' : 'Edit row'}</div>${btn('edit-cancel', 'Cancel')}</div>
  ${isNew ? '<p class="fp-hint">Empty fields are left out, so their default applies.</p>' : ''}
  <div class="db-form">${fields}</div>
  <div class="fp-row" style="margin-top:10px">${btn(isNew ? 'insert-row' : 'save-row', isNew ? 'Add the row' : 'Save', `class="primary"${production ? ' data-confirm="This database is on a production server. Save the change?" data-confirm-label="Save"' : ''}`)}</div></div>`;
}

async function renderBrowser(ctx) {
  const id = ctx && ctx.state && ctx.state.db;
  const list = await entries();
  const e = list.find((x) => x.id === id);
  if (!e) return `<div class="fp-empty">This database is no longer saved in Database explorer.</div>`;
  const v = viewOf(e.id);
  const engine = engineOf(e);
  let o;
  try {
    o = await connect(e);
  } catch (err) {
    return `${STYLE}<div class="fp-stack"><div class="db-head"><h2>${esc(e.name)}</h2><span class="fp-badge">${esc(engineLabel(e))}</span></div>
      <div class="fp-notice error">${esc(err.message || err)}</div>
      ${e.via ? `<p class="fp-hint">It is reached through ${esc(await serverName(e.via))}: is that connection's login still right, and is the database at ${esc(e.host || '127.0.0.1')}:${esc(e.port || (engine === 'postgres' ? 5432 : 3306))} as the server sees it?</p>` : ''}
      <div class="fp-row">${btn('retry', 'Try again', 'class="primary"')}${btn('edit-entry', 'Change its settings')}</div>
      ${v.editing ? await entryForm(e) : ''}</div>`;
  }
  const info = o.info;
  // Where its tables are: the database (MySQL) or schema (PostgreSQL).
  if (v.places === null) {
    v.places = await containers(e).catch(() => []);
    if (engine === 'mysql') v.where = v.where || e.database || v.places[0] || null;
    if (engine === 'postgres') v.where = v.where || (v.places.includes('public') ? 'public' : v.places[0]) || 'public';
  }
  if (v.list === null) v.list = engine === 'sqlite' || v.where ? await tables(e, v.where).catch((err) => ((v.note = { kind: 'error', text: err.message }), [])) : [];
  const prod = info.production;
  const head = `<div class="db-head"><h2>${esc(e.name)}</h2><span class="fp-badge">${esc(info.server)}</span>${info.tunnel ? `<span class="fp-badge">${icon('Waypoints')} through ${esc(await serverName(e.via))}</span>` : ''}${prod ? '<span class="fp-badge warn">production</span>' : ''}
    <span class="fp-spacer"></span>
    ${btn('mode:sql', `${icon('Code2')} SQL`)}${btn('mode:replace', `${icon('Replace')} Find and replace`)}${btn('backup', `${icon('Archive')} Back up`)}${btn('import', `${icon('Upload')} Import`, prod ? 'data-confirm="This database is on a production server. Import a file into it?"' : '')}${e.connection ? btn('save-back', `${icon('CloudUpload')} Save to server`, 'title="Put the changed copy back on the server" data-confirm="Replace the file on the server with this copy?"') : ''}${btn('refresh', icon('RefreshCw'), 'title="Read again"')}</div>`;

  const picker =
    engine === 'sqlite'
      ? ''
      : `<select name="where" data-action="where">${(v.places || []).map((p) => `<option value="${esc(p)}" ${p === v.where ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`;
  const side = `<div class="db-side">${picker}<input type="search" placeholder="Filter tables" data-filter="tables">
    <div class="db-tables">${
      v.list.length
        ? v.list
            .map((t, i) => `<button data-action="table:${i}" data-filter-item="tables" class="${v.table && v.table.name === t.name && (v.table.db || v.table.schema || '') === (t.db || t.schema || '') ? 'on' : ''}"><span class="n">${t.type === 'view' ? icon('Eye') + ' ' : ''}${esc(t.name)}</span><span class="c">${t.rows !== null ? '~' + Number(t.rows).toLocaleString('en') : ''}</span></button>`)
            .join('')
        : `<div class="fp-empty">${engine === 'mysql' && !v.where ? 'Choose a database' : 'No tables'}</div>`
    }</div>${engine !== 'sqlite' ? btn('new-container', `${icon('Plus')} New ${engine === 'mysql' ? 'database' : 'schema'}`) : ''}</div>`;

  let main = '';
  try {
    main = await renderMain(e, v, prod);
  } catch (err) {
    main = `<div class="fp-notice error">${esc(err.message || err)}</div>`;
  }
  return `${STYLE}<div class="fp-stack">${head}${notice(v.note)}<div class="db">${side}<div class="db-main">${main}</div></div></div>`;
}

async function renderMain(e, v, prod) {
  const engine = engineOf(e);
  if (v.mode === 'sql') return renderSql(e, v, prod);
  if (v.mode === 'replace') return renderReplace(e, v, prod);
  if (!v.table) {
    const total = v.list.reduce((n, t) => n + (t.size || 0), 0);
    return `<div class="fp-card"><div class="fp-card-title">${esc(v.where || e.name)}</div>
      <p class="fp-hint">${plural(v.list.filter((t) => t.type === 'table').length, 'table')}${v.list.some((t) => t.type === 'view') ? `, ${plural(v.list.filter((t) => t.type === 'view').length, 'view')}` : ''}${total ? `, ${size(total)}` : ''}. Choose a table on the left, or write SQL.</p></div>`;
  }
  const d = await currentTable(e, v);
  const t = v.table;
  const tabs = `<div class="fp-tabs" style="min-width:200px">${btn('mode:data', 'Rows', `aria-selected="${v.mode === 'data'}"`)}${btn('mode:structure', 'Structure', `aria-selected="${v.mode === 'structure'}"`)}</div>`;
  const title = `<div class="db-head"><h2 class="fp-truncate">${t.type === 'view' ? icon('Eye') + ' ' : ''}${esc(t.name)}</h2>${t.rows !== null ? `<span class="fp-muted">~${Number(t.rows).toLocaleString('en')} rows${t.size ? `, ${size(t.size)}` : ''}</span>` : ''}<span class="fp-spacer"></span>${tabs}</div>`;
  if (v.mode === 'structure') {
    const cols = d.columns.map((c) => `<tr><td>${esc(c.name)}${c.key === 'PRI' ? ' <span class="fp-badge">key</span>' : ''}</td><td class="fp-mono">${esc(c.type)}</td><td>${c.nullable ? 'yes' : 'no'}</td><td class="fp-mono">${c.def === null || c.def === undefined ? '' : esc(c.def)}</td><td>${esc(c.extra)}</td></tr>`).join('');
    const idx = d.indexes.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.unique ? 'unique' : ''}</td><td class="fp-mono">${esc(i.columns.join(', ') || i.def || '')}</td></tr>`).join('');
    return `${title}<div class="fp-table-box"><table><thead><tr><th>Column</th><th>Type</th><th>Empty (NULL)</th><th>Default</th><th></th></tr></thead><tbody>${cols}</tbody></table></div>
      ${d.indexes.length ? `<div class="fp-card-title">Indexes</div><div class="fp-table-box"><table><tbody>${idx}</tbody></table></div>` : ''}
      ${d.create ? `<div class="fp-card"><div class="fp-between"><div class="fp-card-title">How it is made</div>${btn('create-to-sql', 'Open in SQL')}</div><pre class="db-pre fp-mono">${esc(d.create)}</pre></div>` : ''}
      <div class="fp-row">${btn('export:sql-structure', `${icon('Download')} Back up this ${t.type === 'view' ? 'view' : 'table'}`)}${t.type !== 'view' ? btn('drop-table', `${icon('Trash2')} Delete the table`, `class="danger" data-confirm="Delete the table ${esc(t.name)} and all its rows? This cannot be undone.${prod ? ' This database is on a production server.' : ''}" data-confirm-label="Delete it"`) : ''}${t.type !== 'view' ? btn('empty-table', 'Empty it', `data-confirm="Remove every row of ${esc(t.name)}?${prod ? ' This database is on a production server.' : ''}" data-confirm-label="Empty it" class="danger"`) : ''}</div>`;
  }
  const rows = await loadRows(e, v);
  v.shown = rows;
  const editable = t.type !== 'view' && d.pk.length > 0;
  const editing = v.edit !== null ? editForm(d, rows.columns.length ? rows.columns : d.columns.map((c) => ({ name: c.name, type: c.type })), v.edit === 'new' ? [] : rows.rows[v.edit] || [], v, prod) : '';
  const tools = `<div class="fp-row">
    <input type="search" name="search" value="${esc(v.search)}" placeholder="Search all columns" style="flex:1;min-width:140px">
    <input name="filter" value="${esc(v.filter)}" placeholder="WHERE …  e.g. id > 100" class="fp-mono" style="flex:1;min-width:140px">
    ${btn('apply', 'Show', 'class="primary"')}${v.search || v.filter ? btn('clear', 'Clear') : ''}
    ${editable ? btn('new-row', `${icon('Plus')} Row`) : ''}
  </div>`;
  const exportRow = `<span class="fp-row">${icon('Download')}<span class="fp-muted">Export</span>${btn('export:csv', 'CSV', 'title="These rows (all pages) as CSV"')}${btn('export:json', 'JSON', 'title="These rows (all pages) as JSON"')}${btn('export:sql', 'SQL', 'title="These rows (all pages) as INSERT statements"')}</span>`;
  const pager = `<div class="fp-between"><span class="fp-muted">${rows.rows.length ? `Rows ${(v.page * v.size + 1).toLocaleString('en')}–${(v.page * v.size + rows.rows.length).toLocaleString('en')}` : 'No rows'}${!editable && t.type !== 'view' ? ' · no primary key: change rows with SQL' : ''}</span><span class="fp-row"><select name="size" data-action="size" style="width:auto">${PAGE_SIZES.map((n) => `<option value="${n}" ${n === v.size ? 'selected' : ''}>${n} a page</option>`).join('')}</select>${btn('page:prev', '‹ Back', v.page === 0 ? 'disabled' : '')}${btn('page:next', 'Next ›', rows.more ? '' : 'disabled')}</span></div>`;
  return `${title}${tools}${exportRow}${editing}${gridHtml(rows.columns, rows.rows, { sortable: true, sort: v.sort, dir: v.dir, editable, production: prod, empty: v.search || v.filter ? 'No rows match' : 'This table is empty' })}${pager}`;
}

function renderSql(e, v, prod) {
  const results = (v.results || [])
    .map((r, i) => {
      if (r.error) return `<div class="fp-notice error">${esc(r.error)}</div>`;
      if (r.columns.length) {
        const more = r.truncated ? ` (showing ${plural(r.rows.length, 'row')} of ${r.rowCount >= SQL_ROWS * 20 ? 'many' : r.rowCount.toLocaleString('en')}: add LIMIT, or export)` : '';
        return `<div class="fp-between"><span class="fp-muted">Result ${i + 1}: ${plural(r.rowCount, 'row')}${more}</span>${btn(`export-result:${i}`, `${icon('Download')} Export`, 'title="Run it again into a CSV file (all rows)"')}</div>${gridHtml(r.columns, r.rows, {})}`;
      }
      return `<div class="fp-notice ok">Statement ${i + 1}: ${plural(r.rowsAffected, 'row')} changed${r.lastInsertId ? `, new id ${r.lastInsertId}` : ''}.</div>`;
    })
    .join('');
  const hist = v.history.length
    ? `<div class="fp-card"><div class="fp-card-title">Recent</div><ul class="fp-list">${v.history.map((h, i) => `<li><button class="fp-item" data-action="history:${i}"><span class="fp-item-main fp-mono fp-truncate">${esc(h.replace(/\s+/g, ' ').slice(0, 160))}</span></button></li>`).join('')}</ul></div>`
    : '';
  const back = v.table ? btn('mode:data', `‹ ${esc(v.table.name)}`) : '';
  return `<div class="db-head">${back}<h2>SQL</h2><span class="fp-muted">${esc(engineOf(e) === 'mysql' && v.where ? `in ${v.where}` : '')}</span></div>
    <textarea class="db-sql" name="sql" spellcheck="false" placeholder="SELECT * FROM … LIMIT 100">${esc(v.sql)}</textarea>
    <div class="fp-row">${btn('run-sql', `${icon('Play')} Run`, 'class="primary"')}<span class="fp-hint">Several statements run one after another; each gives a result. Results show up to ${SQL_ROWS} rows.</span></div>
    ${v.pending ? `<div class="fp-notice warn">${icon('TriangleAlert')}<span>This SQL changes data on a production server. ${btn('run-sql-anyway', 'Run it on production', 'class="danger"')}</span></div>` : ''}
    ${results}${hist}`;
}

function renderReplace(e, v, prod) {
  const prefix = e.prefix || '';
  const rep = v.replaceReport;
  const report = rep
    ? `<div class="fp-card"><div class="fp-card-title">${rep.dry ? 'Found' : 'Replaced'}: ${plural(rep.total, 'value')} in ${plural(rep.tables.filter((t) => t.count).length, 'table')}</div>
      <div class="fp-table-box"><table><tbody>${rep.tables
        .filter((t) => t.count || t.skipped)
        .map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.count ? t.count.toLocaleString('en') : ''}</td><td class="fp-muted">${esc(t.skipped || '')}</td></tr>`)
        .join('')}</tbody></table></div></div>`
    : '';
  return `<div class="db-head">${v.table ? btn('mode:data', `‹ ${esc(v.table.name)}`) : ''}<h2>Find and replace</h2></div>
    <p class="fp-hint">Replaces text in every text column of the tables${engineOf(e) === 'mysql' ? ` of ${esc(v.where || '')}` : ''}, e.g. an old web address after moving a site. WordPress's serialized values (widgets, theme settings) keep working: their lengths are written again. Back up first.</p>
    <div class="fp-field"><label>Find</label><input name="find" value="${esc(v.find)}" placeholder="http://old-site.test"></div>
    <div class="fp-field"><label>Replace with</label><input name="repl" value="${esc(v.repl)}" placeholder="https://www.new-site.com"></div>
    ${prefix ? `<label class="fp-check"><input type="checkbox" name="onlyPrefix" ${v.onlyPrefix ? 'checked' : ''}> Only tables starting with ${esc(prefix)}</label>` : ''}
    <div class="fp-row">${btn('replace-dry', `${icon('Search')} Count first`)}${btn('replace-run', `${icon('Replace')} Replace`, `class="primary danger" data-confirm="Replace every “find” in the database? Back up first: this cannot be undone.${prod ? ' This database is on a production server.' : ''}" data-confirm-label="Replace"`)}</div>
    ${report}`;
}

/** Find (and replace) in every text column; tables without a one-column key are listed as skipped. */
async function findReplace(e, v, dry) {
  const engine = engineOf(e);
  const find = v.find;
  if (!find) throw new Error('Write what to find');
  const prefix = e.prefix || '';
  const list = (v.list || []).filter((t) => t.type === 'table' && (!prefix || !v.onlyPrefix || t.name.startsWith(prefix)));
  const report = { dry, total: 0, tables: [] };
  for (const t of list) {
    const d = await describe(e, t);
    const cols = d.columns.filter((c) => isTextType(c.type)).map((c) => c.name);
    if (!cols.length) continue;
    const key = d.rowid ? 'rowid' : d.pk.length === 1 ? d.pk[0] : null;
    if (!key) {
      report.tables.push({ name: t.name, count: 0, skipped: 'no one-column key: not searched' });
      continue;
    }
    const like = engine === 'postgres' ? 'LIKE' : 'LIKE';
    const cast = (c) => (engine === 'postgres' ? `${qi(engine, c)}::text` : qi(engine, c));
    const cond = cols.map((c) => `${cast(c)} ${like} ? ESCAPE '!'`).join(' OR ');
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
          const now = replaceIn(old, find, v.repl);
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
  return report;
}

// ── The side panel: saved databases ───────────────────────────────────────

let sideNote = null;
let adding = null;

async function entryForm(e) {
  const servers = await FilePilotAPI.db.servers().catch(() => []);
  const x = e || adding || {};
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
    const rows = list
      .map(
        (e) => `<li style="padding:0 8px 0 0"><button class="fp-item" data-action="open:${esc(e.id)}" title="Open">${icon(e.engine === 'sqlite' ? 'FileCode' : 'Database')}<span class="fp-item-main"><span class="fp-item-title">${esc(e.name)}</span>
        <span class="fp-item-sub">${esc(entryLabel(e))}${e.via ? ` · through ${esc(name(e.via) || 'a saved server')}` : e.host ? ` · ${esc(e.host)}` : ''}${opened.has(e.id) ? ' · open' : ''}</span></span></button>
        ${btn(`forget:${e.id}`, icon('Trash2'), `title="Remove from the list" data-confirm="Remove ${esc(e.name)} from Database explorer? The database itself stays as it is." data-confirm-label="Remove"`)}</li>`,
      )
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

async function openTab(ctx, e) {
  if (!ctx || typeof ctx.openTab !== 'function') throw new Error('Open it from the Databases panel');
  await ctx.openTab('browser', { title: e.name, state: { db: e.id } });
}

// ── The tab of a database ─────────────────────────────────────────────────

FilePilotAPI.registerPanel('browser', {
  title: 'Database',
  icon: 'Database',
  render: renderBrowser,
  async onAction(action, values, ctx) {
    const id = ctx && ctx.state && ctx.state.db;
    const e = (await entries()).find((x) => x.id === id);
    if (!e) return true;
    const v = viewOf(e.id);
    const engine = engineOf(e);
    v.note = null;
    const say = (kind, text) => (v.note = { kind, text });
    if (typeof values.sql === 'string') v.sql = values.sql;
    if (typeof values.find === 'string') v.find = values.find;
    if (typeof values.repl === 'string') v.repl = values.repl;
    if (typeof values.onlyPrefix === 'boolean') v.onlyPrefix = values.onlyPrefix;
    try {
      if (action === 'retry' || action === 'refresh') {
        if (action === 'retry') {
          const old = opened.get(e.id);
          opened.delete(e.id);
          if (old) await FilePilotAPI.db.close(old.handle).catch(() => {});
        }
        v.places = null;
        v.list = null;
        v.desc = null;
      } else if (action === 'edit-entry') v.editing = true;
      else if (action === 'edit-cancel-entry') v.editing = false;
      else if (action === 'save-entry') {
        const f = readForm(values);
        Object.assign(e, f, { name: f.name || e.name });
        if (values.password) await FilePilotAPI.saveSecret(`pw-${e.id}`, String(values.password));
        await store();
        const o = opened.get(e.id);
        opened.delete(e.id);
        if (o) await FilePilotAPI.db.close(o.handle).catch(() => {});
        v.editing = false;
        v.places = null;
        v.list = null;
      } else if (action === 'where') {
        v.where = String(values.where || '');
        v.list = null;
        v.table = null;
        v.desc = null;
        v.mode = v.mode === 'sql' || v.mode === 'replace' ? v.mode : 'data';
      } else if (action.startsWith('table:')) {
        const t = v.list[Number(action.slice(6))];
        if (t) {
          v.table = t;
          v.desc = null;
          v.mode = 'data';
          v.page = 0;
          v.sort = null;
          v.search = '';
          v.filter = '';
          v.edit = null;
        }
      } else if (action.startsWith('mode:')) {
        v.mode = action.slice(5);
        v.edit = null;
      } else if (action === 'apply') {
        v.search = String(values.search || '').trim();
        v.filter = String(values.filter || '').trim();
        v.page = 0;
      } else if (action === 'clear') {
        v.search = '';
        v.filter = '';
        v.page = 0;
      } else if (action === 'size') {
        v.size = PAGE_SIZES.includes(Number(values.size)) ? Number(values.size) : 100;
        v.page = 0;
      } else if (action === 'page:prev') v.page = Math.max(0, v.page - 1);
      else if (action === 'page:next') v.page += 1;
      else if (action.startsWith('sort:')) {
        const c = action.slice(5);
        if (v.sort === c) v.dir = v.dir === 'ASC' ? 'DESC' : 'ASC';
        else {
          v.sort = c;
          v.dir = 'ASC';
        }
        v.page = 0;
      } else if (action === 'new-row') v.edit = 'new';
      else if (action.startsWith('edit:')) v.edit = Number(action.slice(5));
      else if (action === 'edit-cancel') v.edit = null;
      else if (action === 'save-row' || action === 'insert-row') {
        const d = await currentTable(e, v);
        const t = v.table;
        const shown = v.shown || { columns: [], rows: [] };
        const set = [];
        const params = [];
        for (const c of d.columns) {
          const isNull = values[`n:${c.name}`] === true;
          const raw = values[`f:${c.name}`];
          if (raw === undefined && !isNull) continue;
          if (action === 'insert-row' && !isNull && raw === '') continue;
          if (action === 'save-row') {
            const i = shown.columns.findIndex((x) => x.name === c.name);
            const old = shown.rows[v.edit] ? shown.rows[v.edit][i] : undefined;
            const same = isNull ? old === null : old !== null && old !== undefined && typeof old !== 'object' && String(old) === raw;
            if (same) continue;
          }
          set.push(c.name);
          params.push(isNull ? null : raw);
        }
        if (action === 'insert-row') {
          const sql = set.length ? `INSERT INTO ${tableRef(engine, t)} (${set.map((c) => qi(engine, c)).join(', ')}) VALUES (${set.map(() => '?').join(', ')})` : engine === 'mysql' ? `INSERT INTO ${tableRef(engine, t)} () VALUES ()` : `INSERT INTO ${tableRef(engine, t)} DEFAULT VALUES`;
          const r = await q(e, sql, params.length ? params : null);
          say('ok', `Row added${r[0] && r[0].lastInsertId ? ` (id ${r[0].lastInsertId})` : ''}.`);
        } else if (set.length) {
          const row = shown.rows[v.edit];
          if (!row) throw new Error('That row is not shown anymore');
          const k = keyWhere(engine, d, shown.columns, row);
          const r = await q(e, `UPDATE ${tableRef(engine, t)} SET ${set.map((c) => `${qi(engine, c)} = ?`).join(', ')} WHERE ${k.sql}${engine === 'mysql' ? ' LIMIT 1' : ''}`, [...params, ...k.params]);
          say('ok', r[0] && r[0].rowsAffected ? 'Saved.' : 'Nothing changed (the row may have changed meanwhile).');
        } else say('info', 'Nothing to save: no field changed.');
        v.edit = null;
      } else if (action.startsWith('delete:')) {
        const d = await currentTable(e, v);
        const shown = v.shown || { columns: [], rows: [] };
        const row = shown.rows[Number(action.slice(7))];
        if (!row) throw new Error('That row is not shown anymore');
        const k = keyWhere(engine, d, shown.columns, row);
        const r = await q(e, `DELETE FROM ${tableRef(engine, v.table)} WHERE ${k.sql}${engine === 'mysql' ? ' LIMIT 1' : ''}`, k.params);
        say('ok', r[0] && r[0].rowsAffected ? 'Row deleted.' : 'No row was deleted (it may be gone already).');
        v.edit = null;
      } else if (action === 'run-sql' || action === 'run-sql-anyway') {
        const sql = String(action === 'run-sql-anyway' ? v.pending || '' : v.sql || '').trim();
        v.pending = null;
        if (!sql) throw new Error('Write SQL to run');
        // On production, SQL that changes data is run only after a second click.
        const o = opened.get(e.id);
        if (action === 'run-sql' && o && o.info.production && changesData(sql)) {
          v.pending = sql;
          return true;
        }
        v.history = [sql, ...v.history.filter((h) => h !== sql)].slice(0, HISTORY);
        try {
          v.results = await q(e, sql, null, SQL_ROWS);
          if (changesData(sql)) {
            v.list = null;
            v.desc = null;
            if (/\b(CREATE|DROP)\s+(DATABASE|SCHEMA)\b/i.test(sql)) v.places = null;
          }
        } catch (err) {
          v.results = [{ error: err.message || String(err) }];
        }
      } else if (action.startsWith('history:')) v.sql = v.history[Number(action.slice(8))] || v.sql;
      else if (action === 'create-to-sql') {
        const d = await currentTable(e, v);
        v.sql = d.create;
        v.mode = 'sql';
      } else if (action.startsWith('export:')) {
        const kind = action.slice(7);
        const o = await connect(e);
        if (kind === 'sql-structure') {
          if (engine === 'mysql' && v.where) await q(e, `USE ${qi(engine, v.where)}`);
          const r = await FilePilotAPI.db.dump(o.handle, { tables: [engine === 'postgres' && v.table.schema !== 'public' ? `${v.table.schema}.${v.table.name}` : v.table.name], name: v.table.name });
          if (r) say('ok', `Saved ${v.table.name} (${plural(r.rows, 'row')}) to ${r.path}.`);
        } else {
          const rows = v.shown || (await loadRows(e, v));
          const sql = rows.sql.replace(/ LIMIT \d+ OFFSET \d+$/, '').replace(/^SELECT rowid AS [^,]+, \*/, 'SELECT *');
          const r = await FilePilotAPI.db.export(o.handle, { sql, params: rows.params.length ? rows.params : undefined, format: kind, table: kind === 'sql' ? (engine === 'postgres' ? `${v.table.schema}.${v.table.name}` : v.table.name) : undefined, name: v.table.name });
          if (r) say('ok', `Exported ${plural(r.rows, 'row')} to ${r.path}.`);
        }
      } else if (action.startsWith('export-result:')) {
        const o = await connect(e);
        const last = v.history[0];
        if (!last) throw new Error('Run the SQL first');
        const r = await FilePilotAPI.db.export(o.handle, { sql: last, format: 'csv', name: 'result' });
        if (r) say('ok', `Exported ${plural(r.rows, 'row')} to ${r.path}.`);
      } else if (action === 'backup') {
        const o = await connect(e);
        if (engine === 'mysql' && v.where) await q(e, `USE ${qi(engine, v.where)}`);
        const r = await FilePilotAPI.db.dump(o.handle, { name: v.where || e.database || e.name });
        if (r) say('ok', `Backed up ${plural(r.tables, 'table')} and ${plural(r.rows, 'row')} to ${r.path}.${r.notes.length ? ' ' + r.notes.join(' ') : ''}`);
      } else if (action === 'import') {
        const o = await connect(e);
        if (engine === 'mysql' && v.where) await q(e, `USE ${qi(engine, v.where)}`);
        const r = await FilePilotAPI.db.import(o.handle, { keepGoing: false });
        if (r) {
          say(r.failed ? 'error' : 'ok', `Ran ${plural(r.statements, 'statement')} from ${r.path.split(/[\\/]/).pop()}${r.failed ? `; ${r.failed} failed` : ''}.`);
          v.list = null;
          v.places = null;
          v.desc = null;
        }
      } else if (action === 'save-back') {
        const o = await connect(e);
        const path = await FilePilotAPI.db.saveBack(o.handle);
        say('ok', `Saved to ${path} on the server.`);
      } else if (action === 'new-container') {
        v.mode = 'sql';
        v.sql = engine === 'mysql' ? 'CREATE DATABASE new_database CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;' : 'CREATE SCHEMA new_schema;';
      } else if (action === 'drop-table' || action === 'empty-table') {
        const t = v.table;
        const sql = action === 'drop-table' ? `DROP TABLE ${tableRef(engine, t)}` : engine === 'sqlite' ? `DELETE FROM ${tableRef(engine, t)}` : `TRUNCATE TABLE ${tableRef(engine, t)}`;
        await q(e, sql);
        say('ok', action === 'drop-table' ? `Deleted the table ${t.name}.` : `Emptied ${t.name}.`);
        if (action === 'drop-table') v.table = null;
        v.list = null;
        v.desc = null;
      } else if (action === 'replace-dry' || action === 'replace-run') {
        v.replaceReport = await findReplace(e, v, action === 'replace-dry');
        if (action === 'replace-run') say('ok', `Replaced ${plural(v.replaceReport.total, 'value')}.`);
      }
    } catch (err) {
      say('error', err.message || String(err));
    }
    return true;
  },
});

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
  await ctx.openTab('browser', { title: e.name, state: { db: e.id } });
  return { message: `Opened ${found.kind}'s database ${found.database}` };
});

FilePilotAPI.registerCommand('open-sqlite', async (ctx) => {
  const file = ctx.files[0];
  if (!file) return { status: 'error', message: 'Choose a SQLite file' };
  const info = await ctx.openDatabase({ engine: 'sqlite', file: file.path });
  const e = await addEntry({ name: ctx.connection ? `${file.name} (${ctx.connection.name})` : file.name, engine: 'sqlite', file: file.path, connection: ctx.connection ? ctx.connection.id : null });
  opened.set(e.id, { handle: info.handle, info });
  await ctx.openTab('browser', { title: e.name, state: { db: e.id } });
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
