// Database explorer: built by scripts/bundle.mjs from plugins/database/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── shared/html.js (esc, icon, btn, notice) ───────────────────────────────────

// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** One of FilePilot's icons, by its Lucide name (e.g. "RefreshCw"). */
const icon = (name) => `<i data-icon="${name}"></i>`;

/** A button that runs an action of the panel. `label` is HTML. */
const btn = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;

/** A note at the top of a panel: { kind: 'error' | 'ok' | 'warn' | 'info', text }, or nothing. */
const notice = (n) => (n ? `<div class="fp-notice ${n.kind === 'error' ? 'error' : n.kind === 'ok' ? 'ok' : n.kind === 'warn' ? 'warn' : ''}">${esc(n.text)}</div>` : '');

// ── plugins/database/src/config.js ────────────────────────────────────────────

// Finding a site's database: wp-config.php, .env, DATABASE_URL, Joomla's configuration.php.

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

// ── plugins/database/src/values.js ────────────────────────────────────────────

// Values: PHP's serialized form (kept whole by find and replace), cells as text, sizes.

// PHP serialized values (WordPress options and meta): strings carry their
// length in bytes, so a plain text replace breaks them. These read and write
// the format, to replace inside and write the lengths again.

const enc = new TextEncoder();
// Fatal: bytes that are not UTF-8 make the value unreadable (left as it is), never turned into U+FFFD and written back.
const dec = new TextDecoder('utf-8', { fatal: true });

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

// ── plugins/database/src/sql.js ───────────────────────────────────────────────

// SQL text: quoting names, telling statements apart, what changes data, formatting.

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

/**
 * SQL as code only: strings, quoted names and comments blanked (same length), read the way `engine` reads them.
 * mysql: \ escapes in strings, # comments, -- with a space after; postgres: \ escapes in E'…', $tag$ … $tag$ bodies blanked
 * (dollar: 'string') or read as code (dollar: 'code', a DO block's statements); sqlite and others: standard SQL.
 */
function sqlCode(sql, engine, dollar = 'string') {
  const s = String(sql);
  let out = '';
  let i = 0;
  const blank = (t) => t.replace(/[^\n]/g, ' ');
  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    // Comments.
    if ((c === '-' && n === '-' && (engine !== 'mysql' || i + 2 >= s.length || /\s/.test(s[i + 2]))) || (c === '#' && engine === 'mysql')) {
      const end = s.indexOf('\n', i);
      const j = end < 0 ? s.length : end;
      out += blank(s.slice(i, j));
      i = j;
      continue;
    }
    if (c === '/' && n === '*') {
      const end = s.indexOf('*/', i + 2);
      const j = end < 0 ? s.length : end + 2;
      out += blank(s.slice(i, j));
      i = j;
      continue;
    }
    // PostgreSQL's $tag$ … $tag$.
    if (c === '$' && engine === 'postgres' && !(i > 0 && /[\w$]/.test(s[i - 1]))) {
      const m = s.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (m) {
        const end = s.indexOf(m[0], i + m[0].length);
        const j = end < 0 ? s.length : end + m[0].length;
        if (dollar === 'code') {
          // The body as code; its own strings and comments as such.
          out += ' '.repeat(m[0].length) + sqlCode(s.slice(i + m[0].length, end < 0 ? s.length : end), engine, dollar) + (end < 0 ? '' : ' '.repeat(m[0].length));
        } else out += s[i] + blank(s.slice(i + 1, j - 1)) + s[j - 1];
        i = j;
        continue;
      }
    }
    // Strings and quoted names: '…', "…", `…` (MySQL), each closing quote doubled inside. A backslash escapes the
    // next sign in MySQL's strings and in PostgreSQL's E'…' ones.
    if (c === "'" || c === '"' || (c === '`' && engine === 'mysql')) {
      const escapes = (engine === 'mysql' && c !== '`') || (engine === 'postgres' && c === "'" && /[eE]/.test(s[i - 1] || '') && !/[\w$]/.test(s[i - 2] || ''));
      let j = i + 1;
      for (; j < s.length; j++) {
        if (escapes && s[j] === '\\') {
          j++;
          continue;
        }
        if (s[j] === c) {
          if (s[j + 1] === c) {
            j++;
            continue;
          }
          break;
        }
      }
      const k = Math.min(j + 1, s.length);
      out += c + blank(s.slice(i + 1, Math.max(i + 1, k - 1))) + (j < s.length ? c : '');
      i = k;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** The statements of an SQL text, split at ; outside strings, names, comments and $tag$ bodies (as `engine` reads them). */
function splitSql(sql, engine) {
  const s = String(sql);
  const code = sqlCode(s, engine);
  const out = [];
  let from = 0;
  for (let i = 0; i <= code.length; i++) {
    if (i === code.length || code[i] === ';') {
      const st = s.slice(from, i);
      const c = code.slice(from, i);
      if (c.trim()) out.push({ sql: st.trim(), code: c.trim() });
      from = i + 1;
    }
  }
  return out;
}

const CHANGE_WORDS = /\b(INSERT|UPDATE|DELETE|REPLACE|UPSERT|MERGE|DROP|ALTER|CREATE|TRUNCATE|RENAME|GRANT|REVOKE|CALL|DO|EXEC|EXECUTE|COPY|LOAD|IMPORT|RESTORE|VACUUM|REINDEX|CLUSTER|REFRESH|COMMENT|SECURITY|REASSIGN|ATTACH|DETACH|OPTIMIZE|REPAIR|HANDLER|LOCK|UNLOCK|FLUSH|PURGE|RESET|DISCARD|INSTALL|UNINSTALL|KILL|INTO|SET)\b/;

/**
 * Does this SQL change anything (as far as its words say)? Read as `engine` reads it; with no engine, every
 * way (a change one reading hides is seen by another). PostgreSQL's $tag$ bodies count both as text and as code.
 */
function changesData(sql, engine) {
  const readings = engine === 'mysql' ? [['mysql']] : engine === 'postgres' ? [['postgres', 'string'], ['postgres', 'code']] : engine === 'sqlite' ? [['sqlite']] : [['mysql'], ['sqlite'], ['postgres', 'string'], ['postgres', 'code']];
  return readings.some(([en, dollar]) => {
    const words = sqlCode(sql, en, dollar)
      .toUpperCase()
      // A locking read (SELECT … FOR UPDATE), MySQL's ON UPDATE in a SHOW, SHOW CREATE and INSERT's ON CONFLICT DO change nothing more.
      .replace(/\bFOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE)\b|\bLOCK\s+IN\s+SHARE\s+MODE\b|\bSHOW\s+CREATE\b/g, ' ');
    return CHANGE_WORDS.test(words);
  });
}

/**
 * Where a transaction stands after these statements, from `open`: BEGIN / START TRANSACTION open one; COMMIT,
 * END (PostgreSQL, SQLite) and ROLLBACK (not ROLLBACK TO) end it; in MySQL CREATE, ALTER, DROP, RENAME,
 * TRUNCATE and LOCK TABLES end it too (committed at once). { open, ddlInside: a MySQL statement that commits it }
 */
function transactionAfter(stmts, engine, open) {
  let ddlInside = false;
  for (const st of stmts) {
    const w = st.code.replace(/\s+/g, ' ').trim().toUpperCase();
    // (MariaDB's BEGIN NOT ATOMIC … END is a block of statements, not a transaction.)
    if (/^(BEGIN( WORK| TRANSACTION| DEFERRED| IMMEDIATE| EXCLUSIVE)*( ISOLATION .*| READ .*| NOT .*| DEFERRABLE.*)?|START TRANSACTION\b.*)$/.test(w) && !/^BEGIN NOT ATOMIC\b/.test(w)) open = true;
    else if (/^(COMMIT|ROLLBACK)( WORK| TRANSACTION)?( AND (NO )?CHAIN)?( (NO )?RELEASE)?$/.test(w) || (engine !== 'mysql' && /^END( WORK| TRANSACTION)?$/.test(w))) open = false;
    else if (engine === 'mysql' && open && /^(CREATE|ALTER|DROP|RENAME|TRUNCATE|LOCK TABLES?|UNLOCK TABLES?|GRANT|REVOKE|INSTALL|UNINSTALL|ANALYZE|OPTIMIZE|REPAIR|LOAD)\b/.test(w) && !/^CREATE TEMPORARY\b|^DROP TEMPORARY\b/.test(w)) {
      ddlInside = true;
      open = false;
    }
  }
  return { open, ddlInside };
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

const KEYWORDS = ['SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'ORDER BY', 'GROUP BY', 'HAVING', 'LIMIT', 'OFFSET', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'JOIN', 'ON', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'UNION ALL', 'UNION', 'AS', 'DISTINCT', 'COUNT', 'SUM', 'MIN', 'MAX', 'AVG', 'IN', 'NOT', 'NULL', 'IS', 'LIKE', 'BETWEEN', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'CREATE TABLE', 'ALTER TABLE', 'DROP TABLE', 'DESC', 'ASC'];

/** SQL laid out: each clause on its line, keywords in capitals (strings and names left as they are). */
function formatSql(sql) {
  const parts = String(sql).split(/('(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`)/);
  const clause = /\b(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|LEFT JOIN|RIGHT JOIN|INNER JOIN|JOIN|UNION ALL|UNION|VALUES|SET)\b/gi;
  return parts
    .map((p, i) => {
      if (i % 2) return p;
      let x = p.replace(/\s+/g, ' ');
      for (const k of KEYWORDS) x = x.replace(new RegExp(`\\b${k.replace(' ', '\\s+')}\\b`, 'gi'), k);
      x = x.replace(clause, (m) => `\n${m.toUpperCase()}`).replace(/\b(AND|OR)\b/g, '\n  $1').replace(/;\s*/g, ';\n\n');
      return x;
    })
    .join('')
    .replace(/\bDELETE\s*\nFROM\b/g, 'DELETE FROM')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .replace(/^\s+|\s+$/g, '');
}

const DML = /^(insert|update|delete|replace)\b/i;

/** Statements of a text (split at ; outside strings), for checks only. */
function statementsOf(sql) {
  return String(sql)
    .split(/;(?=(?:[^'"`]|'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`)*$)/)
    .map((s) => s.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').trim())
    .filter(Boolean);
}

/** Every statement only changes rows (INSERT, UPDATE, DELETE, REPLACE): it can be counted first. */
function onlyRowChanges(sql) {
  const st = statementsOf(sql);
  return st.length > 0 && st.every((s) => DML.test(s));
}

/** The statement with what is inside quotes blanked (same length), so words in strings and names are not taken for SQL. */
const maskQuoted = (s) => s.replace(/'(?:[^'\\]|''|\\.)*'|"(?:[^"]|"")*"|`[^`]*`/g, (m) => m[0] + '_'.repeat(m.length - 2) + m[m.length - 1]);

/** Where `word` stands outside brackets (not in a subquery) in a masked statement; -1 if nowhere. */
function topLevel(masked, word) {
  const re = new RegExp(`\\b${word}\\b`, 'gi');
  let m;
  while ((m = re.exec(masked))) {
    let depth = 0;
    for (let i = 0; i < m.index; i++) depth += masked[i] === '(' ? 1 : masked[i] === ')' ? -1 : 0;
    if (depth === 0) return m.index;
  }
  return -1;
}

/** UPDATE or DELETE that would change every row of its table. */
function withoutWhere(sql) {
  return statementsOf(sql).filter((s) => /^(update|delete)\b/i.test(s) && topLevel(maskQuoted(s), 'where') < 0);
}

/** A single UPDATE or DELETE of one table as a COUNT of the rows it would change (its LIMIT too). */
function countFor(sql) {
  const st = statementsOf(sql);
  if (st.length !== 1) return null;
  const s = st[0];
  const m = maskQuoted(s);
  const head = m.match(/^(?:update|delete\s+from)\s+(\S+)/i);
  if (!head) return null;
  // One table, no alias: UPDATE t SET …, DELETE FROM t [WHERE …].
  if (/^update/i.test(m) ? !/^update\s+\S+\s+set\s/i.test(m) : !/^delete\s+from\s+\S+(\s+(where|order|limit)\b|$)/i.test(m)) return null;
  const w = topLevel(m, 'where');
  if (/\bjoin\b/i.test(m.slice(0, w < 0 ? m.length : w))) return null;
  const lim = m.match(/\slimit\s+(\d+)\s*$/i);
  const end = lim ? m.length - lim[0].length : m.length;
  const table = s.slice(head[0].length - head[1].length, head[0].length);
  const where = w < 0 ? '' : ` ${s.slice(w, end).trim()}`;
  return lim ? `SELECT COUNT(*) FROM (SELECT 1 FROM ${table}${where} LIMIT ${lim[1]}) x` : `SELECT COUNT(*) FROM ${table}${where}`;
}

// ── plugins/database/src/open.js ──────────────────────────────────────────────

// Open databases: one connection each, opened when first needed; running SQL.

/** id → { handle, info } */
const opened = new Map();

function specOf(e) {
  if (e.engine === 'sqlite') return { engine: 'sqlite', file: e.file, connection: e.connection || null, readOnly: e.readOnly || undefined };
  return { readOnly: e.readOnly || undefined, engine: e.engine, host: e.host || (e.via ? '127.0.0.1' : ''), port: e.port || undefined, user: e.user, secret: `pw-${e.id}`, database: e.database || undefined, tls: e.tls || undefined, via: e.via || undefined };
}

/** Databases being opened now: a second call waits for the first. */
const opening = new Map();

async function connect(e, opener) {
  const have = opened.get(e.id);
  if (have) return have;
  if (opening.has(e.id)) return opening.get(e.id);
  const p = (async () => {
    const info = opener ? await opener(specOf(e)) : await FilePilotAPI.db.open(specOf(e));
    const o = { handle: info.handle, info };
    opened.set(e.id, o);
    return o;
  })();
  opening.set(e.id, p);
  try {
    return await p;
  } finally {
    opening.delete(e.id);
  }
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

/** A saved database's connection closed (opened again when next needed). */
async function letGo(id) {
  const o = opened.get(id);
  opened.delete(id);
  if (o) await FilePilotAPI.db.close(o.handle).catch(() => {});
}

const rowsOf = (r) => (r && r[0] ? r[0].rows : []);
const first = (r) => (rowsOf(r)[0] || [])[0];

// ── plugins/database/src/describe.js ──────────────────────────────────────────

// What a database holds: schemas, tables, their columns, keys, indexes and links.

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
    const r = await q(e, "SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'crdb_internal', 'pg_extension') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%' ORDER BY nspname = 'public' DESC, nspname");
    return rowsOf(r).map((x) => String(x[0]));
  }
  return [];
}

const engineOf = (e) => (e.engine === 'mariadb' ? 'mysql' : e.engine);

/**
 * The server a saved database is on, as FilePilot reported it when it opened
 * ("MariaDB 10.11.6", "PostgreSQL 9.6.24", "CockroachDB 13.0.0"): its kind and
 * version. atLeast(major, minor) is true when the version is not known yet:
 * most people run recent servers.
 */
function serverOf(e) {
  const o = opened.get(e.id);
  const s = String((o && o.info && o.info.server) || '');
  const kind = /^MariaDB/i.test(s) ? 'mariadb' : /^MySQL/i.test(s) ? 'mysql' : /^CockroachDB/i.test(s) ? 'cockroach' : /^PostgreSQL/i.test(s) ? 'postgres' : /^SQLite/i.test(s) ? 'sqlite' : engineOf(e);
  const m = s.match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  const v = m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
  const atLeast = (a, b = 0, c = 0) => !v || v[0] > a || (v[0] === a && (v[1] > b || (v[1] === b && v[2] >= c)));
  return { kind, version: v, atLeast, cockroach: kind === 'cockroach', mariadb: kind === 'mariadb' };
}

/** Tables (and views) of a database / schema: [{ name, type, rows, size }]. */
async function tables(e, where) {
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
const MYSQL_CASCADES = "SELECT TABLE_NAME, DELETE_RULE, CONSTRAINT_SCHEMA FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND REFERENCED_TABLE_NAME = ? AND DELETE_RULE IN ('CASCADE', 'SET NULL', 'SET DEFAULT')";
const PG_CASCADES = "SELECT cl.relname, CASE c.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' ELSE 'SET DEFAULT' END, n.nspname FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_namespace n ON n.oid = cl.relnamespace WHERE c.contype = 'f' AND c.confrelid = ?::regclass AND c.confdeltype IN ('c', 'n', 'd')";
const MYSQL_TRIGGERS = 'SELECT TRIGGER_NAME, CONCAT(ACTION_TIMING, \' \', EVENT_MANIPULATION), ACTION_STATEMENT FROM information_schema.TRIGGERS WHERE EVENT_OBJECT_SCHEMA = ? AND EVENT_OBJECT_TABLE = ? ORDER BY ACTION_TIMING DESC, EVENT_MANIPULATION, TRIGGER_NAME';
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
async function batch(e, stmts, params, maxRows) {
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
async function describeKept(ws, nodeKey, e, t) {
  ws.descs = ws.descs || {};
  const k = `${nodeKey}#${t.name}`;
  if (!ws.descs[k]) ws.descs[k] = await describeFast(e, t);
  return ws.descs[k];
}

/** Columns, primary key, indexes and the CREATE statement of a table. */
async function describe(e, t) {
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
function searchWhere(engine, columns, term) {
  if (!term) return { sql: '', params: [] };
  const cols = columns.map((c) => c.name);
  const cast = (c) => (engine === 'mysql' ? `CAST(${qi(engine, c)} AS CHAR)` : engine === 'postgres' ? `${qi(engine, c)}::text` : qi(engine, c));
  const like = engine === 'postgres' ? 'ILIKE' : 'LIKE';
  return { sql: cols.map((c) => `${cast(c)} ${like} ? ESCAPE '!'`).join(' OR '), params: cols.map(() => likeAnywhere(term)) };
}

// ── shared/async.js (eachAtOnce) ──────────────────────────────────────────────

// Work on many things, a few at a time.

/**
 * fn on each item, `limit` at a time (a server answers several requests sooner than one after another, and
 * is not crowded by all at once); the results in the items' order.
 */
async function eachAtOnce(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ── plugins/database/src/saved.js ─────────────────────────────────────────────

// Saved databases: the list in the side panel, kept in the settings (passwords as secrets).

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
  for (const w of workspaces.values()) w.nodes = null;
  await letGo(id);
}

async function entryByName(name) {
  const list = await entries();
  const n = String(name || '').trim().toLowerCase();
  if (!n) throw new Error('Name the database, as it is saved in Database explorer');
  const e = list.find((x) => x.id === name) || list.find((x) => x.name.toLowerCase() === n) || list.find((x) => (x.database || '').toLowerCase() === n);
  if (!e) throw new Error(`No database named “${name}” in Database explorer. Saved: ${list.map((x) => x.name).join(', ') || 'none yet'}`);
  return e;
}

// ── plugins/database/src/workspace.js ─────────────────────────────────────────

// Workspaces: one per open tab (a server's databases, or one database), with its tabs, kept between restarts.

const PAGE_SIZES = [50, 100, 500];
/** Tables drawn in the list per database (the rest on request): a click stays quick with thousands. */
const TREE_MAX = 400;
const SQL_ROWS = 500;
const HISTORY = 20;

// ── Workspaces: one per open tab (a server's databases, or one database) ──

/** Saved grid changes kept for undo, a workspace. */
const CHANGES = 100;

/** SQL changing this many rows or more is shown first, and the table backed up. */
const BIG_CHANGE = 1000;

/** Tool tabs, by kind: their titles. */
const TOOL_TABS = { diagram: 'Diagram', routines: 'Routines', staging: 'Copy to staging', newtable: 'New table', backups: 'Backups', changes: 'Saved changes', compare: 'Compare and copy', wp: 'WordPress', users: 'Users', activity: 'Running now' };

/** The Tools menu at the foot of the list: [tool, label]. */
const TOOL_MENU = [
  ['newtable', 'New table'],
  ['diagram', 'Diagram of the tables'],
  ['routines', 'Routines, triggers and views'],
  ['replace', 'Find and replace'],
  ['staging', 'Copy this site to staging'],
  ['backups', 'Backups FilePilot made'],
  ['changes', 'Undo saved changes'],
  ['compare', 'Compare and copy'],
  ['wp', 'WordPress tools'],
  ['users', 'Users and permissions'],
  ['activity', 'Running now'],
];

/** The mark before a tool tab's title. */
const TAB_MARKS = { diagram: '⊞', routines: 'ƒ', staging: '⇉', replace: '⇄', add: '+', newtable: '+', backups: '⛁', changes: '↶', compare: '≠', wp: 'W', users: '☺', activity: '◔', csv: '⇪' };

/** The name a database's backups are kept under: its name and the saved entry, so two "shop" databases never share them. */
const snapName = (n) => `${n.label} (${n.entry.id})`;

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
  const text = JSON.stringify({ tabs, active: ws.active, seq: ws.seq, history: (ws.history || []).slice(0, HISTORY), pinned: ws.pinned || [], changes: (ws.changes || []).slice(0, CHANGES), snippets: ws.snippets || [], autoBackup: ws.autoBackup !== false });
  // Most clicks change none of it: written only when it did.
  if (text === ws.savedText) return;
  ws.savedText = text;
  await FilePilotAPI.saveSetting(`ws:${key}`, text).catch(() => {});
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
  ws.pinned = Array.isArray(saved.pinned) ? saved.pinned.map(String) : [];
  ws.changes = Array.isArray(saved.changes) ? saved.changes.slice(0, CHANGES) : [];
  ws.snippets = Array.isArray(saved.snippets) ? saved.snippets.filter((x) => x && x.sql).map((x) => ({ name: String(x.name || ''), sql: String(x.sql) })) : [];
  ws.autoBackup = saved.autoBackup !== false;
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

/** Saved databases opened at once: each through a server is an SSH connection of its own, and hosts limit those. */
const OPEN_AT_ONCE = 3;

/**
 * The databases (MySQL), schemas (PostgreSQL) or file (SQLite) each saved database shows. A few are opened at
 * once (one that does not answer does not keep the others waiting); the list keeps their order.
 */
async function loadNodes(ws, list) {
  ws.errors = {};
  const each = await eachAtOnce(list, OPEN_AT_ONCE, async (e) => {
    const engine = engineOf(e);
    try {
      await connect(e);
      if (engine === 'sqlite') return [{ key: `${e.id}|`, entry: e, where: '', label: e.name.replace(/ \(.*\)$/, '') }];
      let places = await containers(e);
      if (engine === 'mysql' && e.database) places = [e.database, ...places.filter((p) => p !== e.database)];
      if (engine === 'postgres' && !places.length) places = ['public'];
      return places.map((p) => ({ key: `${e.id}|${p}`, entry: e, where: p, label: engine === 'postgres' ? (places.length === 1 ? e.database || p : `${e.database || 'postgres'} · ${p}`) : p }));
    } catch (err) {
      ws.errors[e.id] = err.message || String(err);
      return [{ key: `${e.id}|!`, entry: e, where: null, label: e.database || e.name, error: ws.errors[e.id] }];
    }
  });
  const nodes = each.flat();
  ws.nodes = nodes;
  const firstOk = nodes.find((n) => !n.error);
  if (!ws.current || !nodes.some((n) => n.key === ws.current)) ws.current = firstOk ? firstOk.key : null;
  if (firstOk && !Object.keys(ws.expanded).length) ws.expanded[firstOk.key] = true;
}

const nodeOf = (ws, key) => (ws.nodes || []).find((n) => n.key === key) || null;

async function nodeTables(ws, node) {
  if (ws.tables[node.key]) return ws.tables[node.key];
  try {
    return (ws.tables[node.key] = await tables(node.entry, node.where || undefined));
  } catch (err) {
    // Not kept: a timeout is not "no tables"; the next draw asks again.
    ws.note = { kind: 'error', text: `${node.label}: ${err.message || err}` };
    return [];
  }
}

/**
 * The tables of several databases of one MySQL login, or schemas of one
 * PostgreSQL database, in one question (Ctrl+P over a server's databases).
 */
async function nodesTables(ws, nodes) {
  const byEntry = new Map();
  for (const n of nodes) if (!ws.tables[n.key] && !n.error && engineOf(n.entry) === 'mysql') byEntry.set(n.entry, [...(byEntry.get(n.entry) || []), n]);
  for (const [e, ns] of byEntry) {
    if (ns.length < 2) continue;
    const r = await q(e, `SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE, TABLE_ROWS, DATA_LENGTH + INDEX_LENGTH FROM information_schema.TABLES WHERE TABLE_SCHEMA IN (${ns.map(() => '?').join(', ')}) ORDER BY TABLE_SCHEMA, TABLE_NAME`, ns.map((n) => n.where), 20000).catch(() => null);
    if (!r) continue;
    for (const n of ns) ws.tables[n.key] = [];
    for (const x of rowsOf(r)) {
      const n = ns.find((y) => y.where === String(x[0]));
      if (n) ws.tables[n.key].push({ name: String(x[1]), db: n.where, type: /VIEW/i.test(String(x[2])) ? 'view' : 'table', rows: x[3] === null ? null : Number(x[3]), size: x[4] === null ? null : Number(x[4]) });
    }
  }
  for (const n of nodes) if (!n.error) await nodeTables(ws, n);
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

// ── plugins/database/src/rows.js ──────────────────────────────────────────────

// A table's rows: reading a page of them, and saving changes made in the grid (with undo).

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
function shownLiteral(v, engine) {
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
const whole = (v) => v === null || typeof v !== 'object';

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
const rowsChanged = (r) => r.rowsAffected || (r.rows ? r.rows.length : 0);

/** The WHERE of a row by its key { column: value } (SQLite's rowid as "rowid"). */
function keyMatch(engine, key) {
  const ks = Object.keys(key);
  return { sql: ks.map((k) => (key[k] === null ? `${qi(engine, k)} IS NULL` : `${qi(engine, k)} = ?`)).join(' AND '), params: ks.filter((k) => key[k] !== null).map((k) => key[k]) };
}

/** A row's values now (only `cols`, by its key): { found, values }. */
async function rowNow(e, ref, key, cols) {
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
async function rememberChanges(ws, tab, stmts, results, e, d) {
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

function previewOf(stmts, engine) {
  return stmts.map((s) => { let i = 0; return s.sql.replace(/\?/g, () => shownLiteral(s.params[i++], engine)) + ';'; }).join('\n');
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

// ── plugins/database/src/schema-sql.js ────────────────────────────────────────

// Changing tables: column definitions, ALTER and CREATE TABLE, undoing a change, CSV rows as inserts, comparing two schemas.

/**
 * CSV columns matched to a table's by name (case and _ - spaces ignored), else to
 * the one column ending with it (EMAIL → user_email); null where none. A table
 * column is matched once.
 */
function matchColumns(csvCols, tableCols) {
  const norm = (x) => String(x).toLowerCase().replace(/[\s_-]+/g, '');
  const out = csvCols.map((c) => tableCols.find((t) => norm(t) === norm(c)) || null);
  csvCols.forEach((c, i) => {
    if (out[i] || norm(c).length < 3) return;
    const ends = tableCols.filter((t) => norm(t).endsWith(norm(c)) && !out.includes(t));
    if (ends.length === 1) out[i] = ends[0];
  });
  return out;
}

/** What differs between two databases' tables and columns. */
function schemaDiff(a, b) {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  const out = [];
  for (const n of names) {
    if (!a[n]) out.push({ table: n, kind: 'only-b' });
    else if (!b[n]) out.push({ table: n, kind: 'only-a' });
    else {
      const cols = [...new Set([...Object.keys(a[n].cols), ...Object.keys(b[n].cols)])];
      const diffs = cols.filter((c) => a[n].cols[c] !== b[n].cols[c]).map((c) => ({ column: c, a: a[n].cols[c] || null, b: b[n].cols[c] || null }));
      out.push({ table: n, kind: diffs.length ? 'columns' : a[n].rows !== b[n].rows ? 'rows' : 'same', diffs, rowsA: a[n].rows, rowsB: b[n].rows });
    }
  }
  return out;
}

/** The statements that undo one saved change. */
function undoStatements(engine, ch) {
  const ref = ch.ref;
  const where = (key) => {
    const ks = Object.keys(key);
    return { sql: ks.map((k) => (key[k] === null ? `${qi(engine, k)} IS NULL` : `${qi(engine, k)} = ?`)).join(' AND '), params: ks.filter((k) => key[k] !== null).map((k) => key[k]) };
  };
  const limit = engine === 'mysql' ? ' LIMIT 1' : '';
  if (ch.kind === 'update') {
    const w = where(ch.key);
    const cols = Object.keys(ch.before);
    return [{ sql: `UPDATE ${ref} SET ${cols.map((c) => `${qi(engine, c)} = ?`).join(', ')} WHERE ${w.sql}${limit}`, params: [...cols.map((c) => ch.before[c]), ...w.params] }];
  }
  if (ch.kind === 'delete') {
    const cols = Object.keys(ch.row);
    return [{ sql: `INSERT INTO ${ref} (${cols.map((c) => qi(engine, c)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, params: cols.map((c) => ch.row[c]) }];
  }
  if (ch.kind === 'insert' && ch.key) {
    const w = where(ch.key);
    return [{ sql: `DELETE FROM ${ref} WHERE ${w.sql}${limit}`, params: w.params }];
  }
  return [];
}

/** A column's definition for CREATE or ALTER TABLE. */
function columnDef(engine, f) {
  const type = String(f.type || '').trim();
  checkType(type);
  let d = `${qi(engine, f.name)} ${type}`;
  if (f.auto && engine === 'mysql') d += ' NOT NULL AUTO_INCREMENT';
  else if (!f.nullable) d += ' NOT NULL';
  if (f.def !== undefined && f.def !== null && String(f.def) !== '' && !f.auto) d += ` DEFAULT ${defaultLiteral(f.def, engine)}`;
  return d;
}

function checkType(type) {
  // No comment either (--): it would hide the rest of the column's definition (NOT NULL, its default).
  if (!/^[a-z][a-z0-9 _(),'.\[\]-]*$/i.test(type) || type.includes('--')) throw new Error(`“${type}” is not a column type`);
}

/** A default as SQL: numbers, NULL, TRUE, the time functions and a quoted literal (as MariaDB shows them) as they are; other text quoted. */
function defaultLiteral(def, engine) {
  const s = String(def);
  if (/^(-?\d+(\.\d+)?|NULL|TRUE|FALSE|CURRENT_TIMESTAMP(\(\d?\))?|NOW\(\)|CURRENT_DATE)$/i.test(s) || /^'(?:[^']|'')*'$/.test(s)) return s;
  return shownLiteral(s, engine);
}

/** A column's line in a MySQL CREATE TABLE (SHOW CREATE TABLE), to keep what the form does not show. */
function columnLine(create, name) {
  const q = '`' + String(name).replace(/`/g, '``') + '`';
  const line = String(create || '').split('\n').find((l) => l.trim().startsWith(q + ' '));
  return line ? line.trim().replace(/,$/, '') : '';
}

/**
 * From a column's line, what a change must keep: its character set and collation
 * (part of a text type, so written with it), and ON UPDATE and its comment (written after).
 */
function keptAttributes(line, type) {
  let typeTail = '';
  if (isTextType(type)) {
    const cs = line.match(/\bCHARACTER SET (\w+)/i);
    const co = line.match(/\bCOLLATE (\w+)/i);
    if (cs && !/\bCHARACTER SET\b/i.test(type)) typeTail += ` CHARACTER SET ${cs[1]}`;
    if (co && !/\bCOLLATE\b/i.test(type)) typeTail += ` COLLATE ${co[1]}`;
  }
  let end = '';
  // MySQL 8's INVISIBLE and SRID come as version comments (/*!80023 INVISIBLE */); MariaDB writes INVISIBLE.
  for (const c of line.match(/\/\*!\d+ [^*]*\*\//g) || []) end += ` ${c}`;
  if (/\sINVISIBLE\b/.test(line.replace(/\/\*[\s\S]*?\*\//g, ''))) end += ' INVISIBLE';
  const on = line.match(/\bON UPDATE (CURRENT_TIMESTAMP(?:\(\d*\))?)/i);
  if (on && /time|date/i.test(type)) end += ` ON UPDATE ${on[1]}`;
  const cm = line.match(/\bCOMMENT ('(?:[^'\\]|''|\\.)*')/i);
  if (cm) end += ` COMMENT ${cm[1]}`;
  return { typeTail, end, def: defaultClause(line) };
}

/**
 * The column's DEFAULT as SHOW CREATE TABLE writes it, kept whole when the default is not changed: a quoted
 * value, a number or word, or an expression (MySQL 8's (uuid()), MariaDB's uuid() or concat('a', 'b')).
 */
function defaultClause(line) {
  // After the column's name (which may hold the word).
  const body = String(line).replace(/^`(?:[^`]|``)*`/, '');
  const m = /\sDEFAULT\s+/i.exec(body);
  if (!m) return '';
  const rest = body.slice(m.index + m[0].length);
  const quoted = (from) => {
    let j = from + 1;
    for (; j < rest.length; j++) {
      if (rest[j] === '\\') {
        j++;
        continue;
      }
      if (rest[j] === "'") {
        if (rest[j + 1] === "'") {
          j++;
          continue;
        }
        return j;
      }
    }
    return rest.length - 1;
  };
  // A quoted value, with a character set or b'' / x'' before it.
  const q0 = rest.match(/^(_\w+|[bBxXnN])?'/);
  if (q0) return rest.slice(0, quoted(q0[0].length - 1) + 1);
  // An expression: (…) or name(…), its parentheses balanced (quotes inside skipped).
  const p0 = rest.match(/^\w*\(/);
  if (p0) {
    let depth = 0;
    for (let j = p0[0].length - 1; j < rest.length; j++) {
      if (rest[j] === "'") j = quoted(j);
      else if (rest[j] === '(') depth++;
      else if (rest[j] === ')' && --depth === 0) return rest.slice(0, j + 1);
    }
    return '';
  }
  return (rest.match(/^[^\s,]+/) || [''])[0];
}

/** The statements that add a column (old: null) or change one, as each engine can. */
function alterColumnSql(engine, ref, old, f, oldLine = '') {
  if (!f.name) throw new Error('Give the column a name');
  if (!f.type) throw new Error('Give the column a type');
  if (!old) return [`ALTER TABLE ${ref} ADD COLUMN ${columnDef(engine, f)}`];
  const same = (a, b) => String(a ?? '') === String(b ?? '');
  if (engine === 'mysql') {
    const kept = keptAttributes(oldLine, f.type);
    // A default not changed is written as it was (an expression stays one, not turned into text).
    const keepDef = same(f.def, old.def) && kept.def && !(/^NULL$/i.test(kept.def) && !f.nullable);
    return [`ALTER TABLE ${ref} CHANGE COLUMN ${qi(engine, old.name)} ${columnDef(engine, { ...f, type: f.type + kept.typeTail, auto: old.auto, def: keepDef ? '' : f.def })}${keepDef ? ` DEFAULT ${kept.def}` : ''}${kept.end}`];
  }
  if (engine === 'sqlite') {
    if (!same(f.type, old.type) || !!f.nullable !== !!old.nullable || !same(f.def, old.def)) throw new Error('SQLite can only rename a column here: change its type with SQL (a new table, then copy the rows)');
    return f.name === old.name ? [] : [`ALTER TABLE ${ref} RENAME COLUMN ${qi(engine, old.name)} TO ${qi(engine, f.name)}`];
  }
  const col = qi(engine, old.name);
  const out = [];
  if (!same(f.type, old.type)) {
    checkType(f.type);
    out.push(`ALTER TABLE ${ref} ALTER COLUMN ${col} TYPE ${f.type} USING ${col}::${f.type}`);
  }
  if (!!f.nullable !== !!old.nullable) out.push(`ALTER TABLE ${ref} ALTER COLUMN ${col} ${f.nullable ? 'DROP' : 'SET'} NOT NULL`);
  if (!same(f.def, old.def)) out.push(String(f.def ?? '') === '' ? `ALTER TABLE ${ref} ALTER COLUMN ${col} DROP DEFAULT` : `ALTER TABLE ${ref} ALTER COLUMN ${col} SET DEFAULT ${defaultLiteral(f.def, engine)}`);
  if (f.name !== old.name) out.push(`ALTER TABLE ${ref} RENAME COLUMN ${col} TO ${qi(engine, f.name)}`);
  return out;
}

/** CREATE TABLE from the New table form; with autoId the first column is the key, numbered by itself. */
function createTableSql(engine, ref, cols, autoId, identity = true) {
  const named = cols.filter((c) => c.name);
  if (!named.length) throw new Error('Give the table at least one column');
  const seen = new Set();
  for (const c of named) {
    if (seen.has(c.name.toLowerCase())) throw new Error(`Two columns are named ${c.name}`);
    seen.add(c.name.toLowerCase());
    if (!c.type) throw new Error(`Give ${c.name} a type`);
  }
  if (autoId && !/^((tiny|small|medium|big)?int(eger)?|serial|bigserial)(\(\d+\))?( unsigned)?$/i.test(named[0].type)) {
    throw new Error(`A key numbered by itself is a whole number (e.g. ${engine === 'postgres' ? 'bigint' : engine === 'sqlite' ? 'INTEGER' : 'bigint unsigned'}), not ${named[0].type}: change its type, or untick “numbered by itself”`);
  }
  const defs = named.map((c, i) => {
    if (i > 0 || !autoId) return columnDef(engine, c);
    if (engine === 'sqlite') return `${qi(engine, c.name)} INTEGER PRIMARY KEY`;
    // Identity columns are PostgreSQL 10+; before, a serial.
    if (engine === 'postgres' && !identity) return `${qi(engine, c.name)} ${/^(small|big)/i.test(c.type) ? (/^small/i.test(c.type) ? 'smallserial' : 'bigserial') : /serial/i.test(c.type) ? c.type : 'serial'} PRIMARY KEY`;
    if (engine === 'postgres') return `${qi(engine, c.name)} ${/serial/i.test(c.type) ? c.type.replace(/serial/i, 'int').replace(/^int$/i, 'integer') : c.type} GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`;
    return `${columnDef(engine, { ...c, auto: true })} PRIMARY KEY`;
  });
  return `CREATE TABLE ${ref} (\n  ${defs.join(',\n  ')}\n)`;
}

/**
 * A CSV's rows as INSERTs into the columns they were matched to (map: a table
 * column per CSV column, or null). Empty cells are NULL where the column may be
 * empty. skipKnown: rows whose key is there already are left out, not failed.
 */
function csvInserts(engine, ref, rows, map, nullable, skipKnown) {
  const pairs = map.map((col, i) => [col, i]).filter(([col]) => col);
  if (!pairs.length) throw new Error('Match at least one column of the file to the table');
  const cols = pairs.map(([c]) => qi(engine, c));
  const verb = skipKnown && engine === 'sqlite' ? 'INSERT OR IGNORE INTO' : 'INSERT INTO';
  // MySQL's INSERT IGNORE would hide bad values too: only a known key is let pass.
  const tail = !skipKnown ? '' : engine === 'postgres' ? ' ON CONFLICT DO NOTHING' : engine === 'mysql' ? ` ON DUPLICATE KEY UPDATE ${cols[0]} = ${cols[0]}` : '';
  const sql = `${verb} ${ref} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})${tail}`;
  return rows.map((r) => ({
    sql,
    params: pairs.map(([c, i]) => {
      const v = r[i] === undefined || r[i] === null ? '' : String(r[i]);
      return v === '' && nullable[c] ? null : v;
    }),
  }));
}

/**
 * Row inserts of the same table and columns as one INSERT of many rows (n at most each): the server
 * parses one statement, not one a row. The rows it says changed are those added, as before.
 */
function groupInserts(stmts, n = 100) {
  const out = [];
  for (let i = 0; i < stmts.length; i += n) {
    const part = stmts.slice(i, i + n);
    const m = part[0].sql.match(/^([\s\S]*? VALUES )(\([^)]*\))([\s\S]*)$/);
    if (!m || part.some((s) => s.sql !== part[0].sql)) {
      out.push(...part);
      continue;
    }
    out.push({ sql: `${m[1]}${part.map(() => m[2]).join(', ')}${m[3]}`, params: part.flatMap((s) => s.params), rows: part.length });
  }
  return out;
}

// ── plugins/database/src/draw.js ──────────────────────────────────────────────

// Drawing pieces used by every tab.

function engineLabel(e) {
  return { mysql: 'MySQL / MariaDB', mariadb: 'MariaDB', postgres: 'PostgreSQL', sqlite: 'SQLite' }[e.engine] || e.engine;
}

/** The saved SSH servers, asked again after 30 seconds (a name changed, a server added). */
let serversKept = null;
async function serversList() {
  if (!serversKept || Date.now() - serversKept.at > 30000) serversKept = { at: Date.now(), list: await FilePilotAPI.db.servers().catch(() => []) };
  return serversKept.list;
}

async function serverName(id) {
  if (!id) return '';
  const list = await serversList();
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

// ── shared/format.js (plural) ─────────────────────────────────────────────────

// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

// ── plugins/database/src/wordpress.js ─────────────────────────────────────────

// WordPress: its tables' links, its prefix, clean-ups.

/** The values of an ENUM or SET column type: enum('a','b') → choices. */
function enumOptions(type) {
  // ENUM only: a SET holds several of its values ('a,b'), which a list of one cannot give.
  const m = String(type || '').match(/^enum\((.*)\)$/i);
  if (!m) return null;
  const out = [];
  const re = /'((?:[^']|'')*)'/g;
  let x;
  while ((x = re.exec(m[1]))) out.push(x[1].replace(/''/g, "'"));
  return out.map((v) => ({ value: v, label: v }));
}

/** How WordPress's tables point to each other (it declares no foreign keys). */
const WP_LINKS = [
  ['posts', 'post_author', 'users', 'ID'],
  ['posts', 'post_parent', 'posts', 'ID'],
  ['postmeta', 'post_id', 'posts', 'ID'],
  ['comments', 'comment_post_ID', 'posts', 'ID'],
  ['comments', 'user_id', 'users', 'ID'],
  ['comments', 'comment_parent', 'comments', 'comment_ID'],
  ['commentmeta', 'comment_id', 'comments', 'comment_ID'],
  ['usermeta', 'user_id', 'users', 'ID'],
  ['term_relationships', 'object_id', 'posts', 'ID'],
  ['term_relationships', 'term_taxonomy_id', 'term_taxonomy', 'term_taxonomy_id'],
  ['term_taxonomy', 'term_id', 'terms', 'term_id'],
  ['termmeta', 'term_id', 'terms', 'term_id'],
  ['wc_orders', 'customer_id', 'users', 'ID'],
  ['wc_order_addresses', 'order_id', 'wc_orders', 'id'],
  ['wc_orders_meta', 'order_id', 'wc_orders', 'id'],
  ['woocommerce_order_items', 'order_id', 'posts', 'ID'],
  ['woocommerce_order_itemmeta', 'order_item_id', 'woocommerce_order_items', 'order_item_id'],
];

/** WordPress's links for the tables of `prefix`: [{ table, column, to, toColumn }]. */
function wpLinks(prefix) {
  return WP_LINKS.map(([t, c, to, tc]) => ({ table: prefix + t, column: c, to: prefix + to, toColumn: tc }));
}

// ── WordPress ─────────────────────────────────────────────────────────────

/** The WordPress of a database: its table prefix, when its options and users tables are there. */
function wpPrefixOf(list) {
  const names = new Set(list.map((t) => t.name));
  for (const t of list) {
    const m = t.name.match(/^(.*)options$/);
    if (m && names.has(`${m[1]}users`) && names.has(`${m[1]}posts`)) return m[1];
  }
  return null;
}

/** What the clean-up removes, as counts and statements, for WordPress tables of `p`. */
function wpCleanups(engine, prefix, ref) {
  const T = (n) => ref(prefix + n);
  const now = 'UNIX_TIMESTAMP()';
  return [
    {
      id: 'transients',
      title: 'Expired temporary data (transients)',
      count: `SELECT COUNT(*) FROM ${T('options')} WHERE option_name LIKE '\\_transient\\_timeout\\_%' AND option_value < ${now}`,
      run: [
        `DELETE a, b FROM ${T('options')} a JOIN ${T('options')} b ON b.option_name = CONCAT('_transient_', SUBSTRING(a.option_name, 20)) WHERE a.option_name LIKE '\\_transient\\_timeout\\_%' AND a.option_value < ${now}`,
        `DELETE a, b FROM ${T('options')} a JOIN ${T('options')} b ON b.option_name = CONCAT('_site_transient_', SUBSTRING(a.option_name, 25)) WHERE a.option_name LIKE '\\_site\\_transient\\_timeout\\_%' AND a.option_value < ${now}`,
      ],
    },
    { id: 'revisions', title: 'Old revisions of posts and pages', count: `SELECT COUNT(*) FROM ${T('posts')} WHERE post_type = 'revision'`, run: [`DELETE m FROM ${T('postmeta')} m JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.post_type = 'revision'`, `DELETE FROM ${T('posts')} WHERE post_type = 'revision'`] },
    { id: 'drafts', title: 'Automatic drafts', count: `SELECT COUNT(*) FROM ${T('posts')} WHERE post_status = 'auto-draft'`, run: [`DELETE FROM ${T('posts')} WHERE post_status = 'auto-draft'`] },
    { id: 'trash', title: 'Posts in the trash', count: `SELECT COUNT(*) FROM ${T('posts')} WHERE post_status = 'trash'`, run: [`DELETE m FROM ${T('postmeta')} m JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.post_status = 'trash'`, `DELETE FROM ${T('posts')} WHERE post_status = 'trash'`] },
    { id: 'spam', title: 'Spam and trashed comments', count: `SELECT COUNT(*) FROM ${T('comments')} WHERE comment_approved IN ('spam', 'trash')`, run: [`DELETE m FROM ${T('commentmeta')} m JOIN ${T('comments')} c ON c.comment_ID = m.comment_id WHERE c.comment_approved IN ('spam', 'trash')`, `DELETE FROM ${T('comments')} WHERE comment_approved IN ('spam', 'trash')`] },
    { id: 'orphans', title: 'Leftover data of deleted posts', count: `SELECT COUNT(*) FROM ${T('postmeta')} m LEFT JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.ID IS NULL`, run: [`DELETE m FROM ${T('postmeta')} m LEFT JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.ID IS NULL`] },
    {
      id: 'actions',
      title: 'Finished scheduled actions over 30 days old',
      needs: 'actionscheduler_actions',
      count: `SELECT COUNT(*) FROM ${T('actionscheduler_actions')} WHERE status IN ('complete', 'failed', 'canceled') AND scheduled_date_gmt < (UTC_TIMESTAMP() - INTERVAL 30 DAY)`,
      run: [
        `DELETE l FROM ${T('actionscheduler_logs')} l JOIN ${T('actionscheduler_actions')} a ON a.action_id = l.action_id WHERE a.status IN ('complete', 'failed', 'canceled') AND a.scheduled_date_gmt < (UTC_TIMESTAMP() - INTERVAL 30 DAY)`,
        `DELETE FROM ${T('actionscheduler_actions')} WHERE status IN ('complete', 'failed', 'canceled') AND scheduled_date_gmt < (UTC_TIMESTAMP() - INTERVAL 30 DAY)`,
      ],
    },
  ].filter((c) => engine === 'mysql' || c.id === 'revisions' || c.id === 'drafts');
}

/** The serialized capabilities of a WordPress administrator. */
const WP_ADMIN_CAPS = 'a:1:{s:13:"administrator";b:1;}';

// ── plugins/database/src/diagram.js ───────────────────────────────────────────

// The whole database at a glance: its links (a diagram), its routines.

/** Every link between the tables of a database: declared foreign keys, and WordPress's. [{ table, column, to, toColumn, inferred }] */
async function allLinks(n, list) {
  const e = n.entry;
  const engine = engineOf(e);
  let rows = [];
  if (engine === 'mysql') rows = rowsOf(await q(e, 'SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL', [n.where], 5000).catch(() => []));
  else if (engine === 'postgres') rows = rowsOf(await q(e, "SELECT cl.relname, a.attname, cf.relname, af.attname FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_class cf ON cf.oid = c.confrelid JOIN pg_namespace ns ON ns.oid = cl.relnamespace JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1] WHERE c.contype = 'f' AND ns.nspname = ?", [n.where || 'public'], 5000).catch(() => []));
  else for (const t of list.filter((x) => x.type === 'table').slice(0, 200)) for (const f of rowsOf(await q(e, `PRAGMA foreign_key_list(${qi(engine, t.name)})`).catch(() => []))) rows.push([t.name, f[3], f[2], f[4]]);
  const out = rows.map((r) => ({ table: String(r[0]), column: String(r[1]), to: String(r[2]), toColumn: String(r[3]), inferred: false }));
  const names = new Set(list.map((t) => t.name));
  const prefix = wpPrefixOf(list);
  if (prefix) for (const l of wpLinks(prefix)) if (names.has(l.table) && names.has(l.to) && !out.some((o) => o.table === l.table && o.column === l.column)) out.push({ ...l, inferred: true });
  return out.filter((l) => names.has(l.table) && names.has(l.to));
}

/** The primary key columns of each table: { table: [columns] }. */
async function primaryKeys(n, list) {
  const e = n.entry;
  const engine = engineOf(e);
  const out = {};
  let rows = [];
  if (engine === 'mysql') rows = rowsOf(await q(e, "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY TABLE_NAME, ORDINAL_POSITION", [n.where], 5000).catch(() => []));
  else if (engine === 'postgres') rows = rowsOf(await q(e, "SELECT cl.relname, a.attname FROM pg_index i JOIN pg_class cl ON cl.oid = i.indrelid JOIN pg_namespace ns ON ns.oid = cl.relnamespace JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indisprimary AND ns.nspname = ?", [n.where || 'public'], 5000).catch(() => []));
  else for (const t of list.filter((x) => x.type === 'table').slice(0, 200)) for (const c of rowsOf(await q(e, `PRAGMA table_info(${qi(engine, t.name)})`).catch(() => []))) if (Number(c[5]) > 0) rows.push([t.name, c[1]]);
  for (const [t, c] of rows) (out[String(t)] ||= []).push(String(c));
  return out;
}

const BOX_W = 210;
const ROW_H = 22;
const HEAD_H = 32;
const GAP_X = 64;
const GAP_Y = 22;
const ROWS_MAX = 8;

/**
 * Where each linked table goes: the tables pointed to on the left, those
 * pointing to them further right (by the longest chain of links), each column
 * ordered by where its tables' neighbours are. { boxes: [{ table, x, y, h, rows }], width, height }
 */
function layoutDiagram(links, keys) {
  const tables = [...new Set(links.flatMap((l) => [l.table, l.to]))].sort();
  const parents = new Map(tables.map((t) => [t, new Set()]));
  for (const l of links) if (l.table !== l.to) parents.get(l.table).add(l.to);
  // Rank: 0 for tables that point nowhere, else one more than the furthest they point to (cycles cut).
  const rank = new Map();
  const visit = (t, path = new Set()) => {
    if (rank.has(t)) return rank.get(t);
    if (path.has(t)) return 0;
    path.add(t);
    let r = 0;
    for (const p of parents.get(t)) r = Math.max(r, visit(p, path) + 1);
    path.delete(t);
    rank.set(t, r);
    return r;
  };
  tables.forEach((t) => visit(t));
  const cols = [];
  for (const t of tables) (cols[rank.get(t)] ||= []).push(t);
  // Each table's rows: its key, then the columns that link (from or to it).
  const boxRows = (t) => {
    const linked = new Set([...links.filter((l) => l.table === t).map((l) => l.column), ...links.filter((l) => l.to === t).map((l) => l.toColumn)]);
    const all = [...new Set([...(keys[t] || []), ...[...linked].sort()])];
    return all.length > ROWS_MAX ? [...all.slice(0, ROWS_MAX - 1), `+${all.length - ROWS_MAX + 1} more`] : all;
  };
  const pos = new Map();
  const boxes = [];
  let height = 0;
  cols.forEach((col, c) => {
    if (!col) return;
    // Near the tables they point to (their middle), so lines cross less.
    const centre = (t) => {
      const ys = [...parents.get(t)].map((p) => pos.get(p)).filter(Boolean).map((b) => b.y + b.h / 2);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : Infinity;
    };
    if (c > 0) col.sort((a, b) => centre(a) - centre(b) || a.localeCompare(b));
    let y = 0;
    for (const t of col) {
      const rows = boxRows(t);
      const h = HEAD_H + rows.length * ROW_H + 8;
      const box = { table: t, x: c * (BOX_W + GAP_X), y, h, rows };
      pos.set(t, box);
      boxes.push(box);
      y += h + GAP_Y;
    }
    height = Math.max(height, y - GAP_Y);
  });
  return { boxes, width: Math.max(0, cols.length * (BOX_W + GAP_X) - GAP_X), height: Math.max(0, height) };
}

/** The line of a link: from its column in one box to the column it points to in another. */
function linkPath(layout, l) {
  const a = layout.boxes.find((b) => b.table === l.table);
  const b = layout.boxes.find((x) => x.table === l.to);
  if (!a || !b) return '';
  const rowY = (box, col) => {
    const i = box.rows.indexOf(col);
    return box.y + HEAD_H + (i < 0 ? 0 : i) * ROW_H + ROW_H / 2;
  };
  const y1 = rowY(a, l.column);
  const y2 = rowY(b, l.toColumn);
  if (a === b) {
    // To itself (a reply to a comment): a loop on its right.
    const x = a.x + BOX_W;
    return `M ${x} ${y1} C ${x + 40} ${y1}, ${x + 40} ${y2}, ${x} ${y2}`;
  }
  const [x1, x2] = a.x > b.x ? [a.x, b.x + BOX_W] : [a.x + BOX_W, b.x];
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

async function drawDiagram(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const list = await nodeTables(ws, n);
  if (!tab.links) {
    tab.links = await allLinks(n, list);
    tab.keys = await primaryKeys(n, list);
  }
  const links = tab.links;
  const prefix = prefixOf(list);
  const short = (t) => (prefix && t.startsWith(prefix) ? t.slice(prefix.length) : t);
  const openIdx = (t) => list.findIndex((x) => x.name === t);
  const layout = layoutDiagram(links, tab.keys || {});
  const linked = new Set(layout.boxes.map((b) => b.table));
  const alone = list.filter((t) => !linked.has(t.name));
  const head = `<div class="fp-between"><div><div class="dbx-cap" style="padding:0">Diagram</div><h2>${esc(n.label)}</h2><span class="fp-muted">${plural(linked.size, 'table')} linked by ${plural(links.length, 'link')}${links.some((l) => l.inferred) ? ' · dashed: how WordPress links its tables (it declares no foreign keys)' : ''} · click a table to open it</span></div>${btn('reload-tab', `${icon('RefreshCw')} Read again`)}</div>`;
  if (!layout.boxes.length) return `<div class="dbx-over">${head}<div class="dbx-empty" style="flex:none"><b>No links between its tables</b><span>None of them declares a foreign key${prefix ? '' : ''}.</span></div></div>`;
  const PAD = 16;
  const svg = `<svg class="dbx-dg-lines" width="${layout.width + PAD * 2 + 60}" height="${layout.height + PAD * 2}" aria-hidden="true"><g transform="translate(${PAD} ${PAD})">${links.map((l) => `<path d="${linkPath(layout, l)}" class="${l.inferred ? 'inf' : ''}"/>`).join('')}</g></svg>`;
  const boxes = layout.boxes
    .map((b) => {
      const t = list.find((x) => x.name === b.table);
      const i = openIdx(b.table);
      const rows = b.rows.map((c) => `<div class="dbx-dg-row${(tab.keys[b.table] || []).includes(c) ? ' key' : ''}${/^\+\d+ more$/.test(c) ? ' more' : ''}">${esc(c)}</div>`).join('');
      return `<div class="dbx-dg-box" style="left:${b.x + PAD}px;top:${b.y + PAD}px;width:${BOX_W}px;height:${b.h}px">${i < 0 ? `<div class="dbx-dg-head">${esc(short(b.table))}</div>` : btn(`open:${n.key}#${i}`, `<span>${esc(short(b.table))}</span><small>${t && t.rows !== null ? shortCount(t.rows) : ''}</small>`, `class="dbx-dg-head" title="Open ${esc(b.table)}"`)}${rows}</div>`;
    })
    .join('');
  const rest = alone.length ? `<div class="dbx-cap" style="padding:0">Not linked to others · ${alone.length}</div><div class="dbx-dg-alone">${alone.map((t) => btn(`open:${n.key}#${list.indexOf(t)}`, esc(short(t.name)), `title="${esc(t.name)}"`)).join('')}</div>` : '';
  return `<div class="dbx-over">${head}<div class="dbx-dg" style="width:${layout.width + PAD * 2 + 60}px;height:${layout.height + PAD * 2}px">${svg}${boxes}</div>${rest}</div>`;
}

/** A table's triggers: [{ name, when, sql }]. */
async function triggersOf(e, t, known) {
  const engine = engineOf(e);
  if (engine === 'mysql') return (known || rowsOf(await q(e, MYSQL_TRIGGERS, [t.db, t.name]).catch(() => []))).map((r) => ({ name: String(r[0]), when: String(r[1]), sql: String(r[2] || '') }));
  if (engine === 'postgres') return rowsOf(await q(e, 'SELECT tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = ?::regclass AND NOT tgisinternal ORDER BY tgname', [tableRef(engine, t)]).catch(() => [])).map((r) => ({ name: String(r[0]), when: ((String(r[1]).match(/\b(BEFORE|AFTER|INSTEAD OF)\s+([A-Z ]+?)\s+ON\b/) || [])[0] || '').replace(/\s+ON$/, ''), sql: String(r[1] || '') }));
  return rowsOf(await q(e, "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? ORDER BY name", [t.name]).catch(() => [])).map((r) => ({ name: String(r[0]), when: ((String(r[1]).match(/\b(BEFORE|AFTER|INSTEAD OF)\s+(INSERT|UPDATE|DELETE)/i) || [])[0] || '').toUpperCase(), sql: String(r[1] || '') }));
}

/** A database's procedures, functions, events, triggers and views: [{ kind, name, about, sql? }] (MySQL's definitions are read when shown). */
async function routinesOf(n, list) {
  const e = n.entry;
  const engine = engineOf(e);
  const out = [];
  if (engine === 'mysql') {
    for (const r of rowsOf(await q(e, 'SELECT ROUTINE_TYPE, ROUTINE_NAME, DTD_IDENTIFIER, LAST_ALTERED FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE, ROUTINE_NAME', [n.where], 1000).catch(() => []))) out.push({ kind: String(r[0]).toLowerCase(), name: String(r[1]), about: r[2] ? `returns ${r[2]}` : `changed ${String(r[3] || '').slice(0, 16)}` });
    for (const r of rowsOf(await q(e, 'SELECT EVENT_NAME, STATUS, INTERVAL_VALUE, INTERVAL_FIELD, EXECUTE_AT FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? ORDER BY EVENT_NAME', [n.where], 1000).catch(() => []))) out.push({ kind: 'event', name: String(r[0]), about: `${String(r[1]).toLowerCase()} · ${r[2] ? `every ${r[2]} ${String(r[3]).toLowerCase()}` : `at ${r[4]}`}` });
    for (const r of rowsOf(await q(e, 'SELECT TRIGGER_NAME, EVENT_OBJECT_TABLE, ACTION_TIMING, EVENT_MANIPULATION, ACTION_STATEMENT FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY TRIGGER_NAME', [n.where], 1000).catch(() => []))) out.push({ kind: 'trigger', name: String(r[0]), about: `${r[2]} ${r[3]} on ${r[1]}`, sql: String(r[4] || '') });
  } else if (engine === 'postgres') {
    // prokind is PostgreSQL 11+ (procedures came then); before, aggregates and window functions are told by proisagg / proiswindow.
    const sv = serverOf(e);
    const kind = sv.atLeast(11) ? "CASE p.prokind WHEN 'p' THEN 'procedure' ELSE 'function' END" : "'function'";
    const only = sv.atLeast(11) ? "p.prokind IN ('f', 'p')" : 'NOT p.proisagg AND NOT p.proiswindow';
    for (const r of rowsOf(await q(e, `SELECT ${kind}, p.proname, pg_get_function_identity_arguments(p.oid), pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace WHERE ns.nspname = ? AND ${only} ORDER BY 1, 2`, [n.where || 'public'], 1000).catch(() => []))) out.push({ kind: String(r[0]), name: String(r[1]), about: `(${r[2] || ''})`, sql: String(r[3] || '') });
    for (const r of rowsOf(await q(e, "SELECT t.tgname, c.relname, pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = ? AND NOT t.tgisinternal ORDER BY 1", [n.where || 'public'], 1000).catch(() => []))) out.push({ kind: 'trigger', name: String(r[0]), about: `on ${r[1]}`, sql: String(r[2] || '') });
  } else {
    for (const r of rowsOf(await q(e, "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").catch(() => []))) out.push({ kind: 'trigger', name: String(r[0]), about: `on ${r[1]}`, sql: String(r[2] || '') });
  }
  for (const v of list.filter((t) => t.type === 'view')) out.push({ kind: 'view', name: v.name, about: 'a view' });
  return out;
}

/** A routine's definition, as the database writes it (MySQL's by SHOW CREATE, views by their CREATE). */
async function routineSql(n, list, r) {
  const e = n.entry;
  const engine = engineOf(e);
  if (r.sql) return r.sql;
  if (r.kind === 'view') {
    const t = list.find((x) => x.name === r.name);
    return t ? (await describe(e, t)).create : '';
  }
  if (engine === 'mysql') {
    const what = { procedure: 'PROCEDURE', function: 'FUNCTION', event: 'EVENT' }[r.kind];
    const row = rowsOf(await q(e, `SHOW CREATE ${what} ${qi('mysql', n.where)}.${qi('mysql', r.name)}`).catch((err) => [{ rows: [[r.name, '', `-- ${err.message || err}`]] }]))[0] || [];
    // Procedures and functions: the text in column 2; events: column 3.
    return String(row.find((x, i) => i > 0 && typeof x === 'string' && /^\s*(CREATE|--)/i.test(x)) || '');
  }
  return '';
}

const ROUTINE_MARK = { procedure: 'ƒ', function: 'ƒx', event: '⏱', trigger: '⚡', view: '◫' };

async function drawRoutines(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const list = await nodeTables(ws, n);
  if (!tab.items) tab.items = await routinesOf(n, list);
  const items = tab.items;
  tab.open = tab.open || {};
  const kinds = ['procedure', 'function', 'event', 'trigger', 'view'].filter((k) => items.some((r) => r.kind === k));
  const label = { procedure: 'Stored procedures', function: 'Functions', event: 'Scheduled events', trigger: 'Triggers', view: 'Views' };
  const groups = kinds
    .map((k) => `<section class="dbx-sec"><div class="dbx-sec-h"><b>${label[k]}</b><span class="dbx-count">${items.filter((r) => r.kind === k).length}</span></div><ul class="dbx-links">${items
      .map((r, i) => (r.kind !== k ? '' : `<li class="dbx-rt"><span class="dbx-rt-mark" aria-hidden="true">${ROUTINE_MARK[k]}</span><code>${esc(r.name)}</code><span class="fp-muted dbx-rt-about">${esc(r.about || '')}</span><span style="flex:1"></span>${btn(`routine-show:${i}`, tab.open[i] !== undefined ? 'Hide' : 'Definition', 'class="dbx-ghost"')}${btn(`routine-sql:${i}`, 'Open in SQL', 'class="dbx-ghost"')}</li>${tab.open[i] !== undefined ? `<li class="dbx-rt-def"><pre class="dbx-pre">${esc(tab.open[i] || '(empty: this login may not read it)')}</pre></li>` : ''}`))
      .join('')}</ul></section>`)
    .join('');
  const mysql = engineOf(n.entry) === 'mysql';
  return `<div class="dbx-over"><div class="fp-between"><div><div class="dbx-cap" style="padding:0">Routines</div><h2>${esc(n.label)}</h2><span class="fp-muted">${items.length ? plural(items.length, 'item') : 'None'} · procedures, functions${mysql ? ', events' : ''}, triggers and views</span></div>${btn('reload-tab', `${icon('RefreshCw')} Read again`)}</div>
    ${items.some((r) => r.kind === 'procedure' || r.kind === 'function') ? '<div class="fp-notice warn">Backups FilePilot makes leave stored procedures and functions out: keep their definitions (Open in SQL, then save the text) to make them again.</div>' : ''}
    ${groups || `<div class="dbx-empty" style="flex:none"><b>Nothing here</b><span>This database has no stored procedures, functions${mysql ? ', events' : ''}, triggers or views.</span></div>`}</div>`;
}

// ── plugins/database/src/backups.js ───────────────────────────────────────────

// Snapshots and backups before risky changes.

/** Tables, their columns and exact row counts (up to 200 000 rows), to compare two databases. */
async function schemaOf(n) {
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
async function snapshotNode(n, label, only) {
  const o = await connect(n.entry);
  if (engineOf(n.entry) === 'mysql' && n.where) await q(n.entry, `USE ${qi('mysql', n.where)}`);
  try {
    return await FilePilotAPI.db.snapshot(o.handle, { name: snapName(n), label, tables: only });
  } catch (err) {
    throw new Error(`FilePilot could not back ${n.label} up first, so nothing was changed: ${(err && err.message) || err}`);
  }
}

/** A handle on just this node's database (a MySQL login sees many; copy() works on the one a handle is in). */
async function placeHandle(n) {
  if (engineOf(n.entry) !== 'mysql') return { handle: (await connect(n.entry)).handle, own: false };
  const info = await FilePilotAPI.db.open({ ...specOf(n.entry), database: n.where });
  return { handle: info.handle, own: true };
}

const COMMON_TYPES = {
  mysql: ['int', 'bigint unsigned', 'varchar(255)', 'text', 'longtext', 'decimal(10,2)', 'tinyint(1)', 'datetime', 'date', 'json'],
  postgres: ['integer', 'bigint', 'varchar(255)', 'text', 'numeric(10,2)', 'boolean', 'timestamptz', 'date', 'jsonb', 'uuid'],
  sqlite: ['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB'],
};

/**
 * Back the database (or some tables of it) up on this computer before a risky change,
 * unless the person turned that off. A backup that fails stops the change.
 */
async function backupFirst(ws, nodeId, label, tables) {
  if (ws.autoBackup === false) return null;
  const n = nodeOf(ws, nodeId);
  return n && n.entry ? snapshotNode(n, label, tables) : null;
}

// ── plugins/database/src/relations.js ─────────────────────────────────────────

// Relations, choices for linked columns, and words to complete in the SQL editor.

/** column → { table, column } for the table's links: declared foreign keys, and WordPress's. */
async function relationsOf(e, t, prefix, known) {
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
async function choicesAll(ws, n, list, rels) {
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
async function wordsOf(ws, node) {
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

// ── plugins/database/src/table-tab.js ─────────────────────────────────────────

// A table's tab: its rows in the grid, its structure, what links to it.

async function drawTableTab(ws, tab, production, gridId = 'rows') {
  const n = nodeOf(ws, tab.node);
  if (!n) throw new Error('That database is not open anymore');
  const e = n.entry;
  if (!tab.desc) tab.desc = await describeKept(ws, tab.node, e, tab.table);
  const d = tab.desc;
  const isTable = tab.table.type !== 'view';
  const editable = isTable && d.pk.length > 0 && !e.readOnly;
  const list = ws.tables[tab.node] || [];
  if (!tab.rels) {
    tab.rels = await relationsOf(e, tab.table, wpPrefixOf(list) || '', d.links).catch(() => ({}));
    tab.choices = await choicesAll(ws, n, list, tab.rels).catch(() => ({}));
    tab.cascades = editable ? await cascadesOf(e, tab.table, list, d.cascadeRows).catch(() => []) : [];
  }
  const pinned = (ws.pinned || []).includes(`${tab.node}#${tab.table.name}`);
  const chips = tab.filters.map((f, i) => `<span class="dbx-chip">${esc(f.raw ? f.raw : `${f.column} ${f.isNull ? 'is NULL' : f.contains !== undefined ? `contains ${f.contains}` : `= ${f.value}`}`)}${btn(`unfilter:${i}`, '×', `aria-label="Remove filter"`)}</span>`).join('');
  if (gridId === 'beside') {
    const rows = await rowsKept(ws, e, tab, d);
    const hid = rows.columns.map((c) => c.name === '__rowid');
    tab.gridCols = rows.columns.filter((_, i) => !hid[i]).map((c) => c.name);
    return {
      main: `<div class="dbx-bar"><h2 class="fp-truncate">${esc(tab.table.name)}</h2><span style="flex:1"></span>${btn('beside-close', '×', 'aria-label="Close the table beside" title="Close"')}</div><fp-grid data-grid="beside"></fp-grid>`,
      grids: { beside: gridSpec(e, tab, d, rows, rows.columns.filter((_, i) => !hid[i]), hid, editable, isTable, production) },
    };
  }
  const head = `<div class="dbx-bar">${btn('pin', pinned ? '★' : '☆', `class="dbx-ghost" style="font-size:15px;padding:0 4px" title="${pinned ? 'Unpin' : 'Pin to the top of the list'}" aria-label="${pinned ? 'Unpin' : 'Pin'}"`)}<h2>${esc(tab.table.name)}</h2>
    <div class="dbx-seg" role="tablist" aria-label="View">${btn('view:data', 'Data', `role="tab" aria-selected="${tab.view === 'data'}"`)}${btn('view:structure', 'Structure', `role="tab" aria-selected="${tab.view === 'structure'}"`)}</div>
    ${tab.view === 'data' ? `<span class="dbx-sep"></span><input type="search" name="search" value="${esc(tab.search)}" placeholder="Search rows" data-submit="search" style="width:190px" aria-label="Search rows">${chips}${btn('filter-open', '+ Filter')}` : ''}
    <span style="flex:1"></span>
    ${tab.view === 'data' && isTable && !e.readOnly ? btn('csv-open', `${icon('Upload')} Import CSV`) : ''}
    ${tab.view === 'data' ? `<details class="dbx-menu"><summary>Export</summary><div>${btn('export:csv', 'CSV (Excel)')}${btn('export:json', 'JSON')}${btn('export:sql', 'SQL INSERTs')}</div></details>` : ''}
    ${ws.tabs.filter((x) => x.kind === 'table' && x.id !== tab.id).length ? `<details class="dbx-menu"><summary title="Show another open table beside this one">Beside</summary><div>${ws.tabs.filter((x) => x.kind === 'table' && x.id !== tab.id).map((x) => btn(`beside:${x.id}`, esc(x.table.name))).join('')}</div></details>` : ''}
    ${btn('reload-tab', icon('RefreshCw'), 'title="Read again" aria-label="Read again"')}</div>`;
  const filterRow = tab.filterOpen
    ? `<div class="dbx-bar"><label class="fp-muted" for="fcol">Show rows where</label><select id="fcol" name="fcol">${d.columns.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select>
      <select name="fop" aria-label="How"><option value="=">is</option><option value="contains">contains</option><option value="null">is NULL</option><option value="raw">SQL condition…</option></select>
      <input name="fval" placeholder="value" data-submit="filter-add" style="flex:1;max-width:320px" aria-label="Value">${btn('filter-add', 'Add', 'class="primary"')}${btn('filter-open', 'Cancel')}</div>`
    : '';
  if (tab.view === 'structure') return { main: `${head}${await drawStructure(ws, tab, n, d, production, isTable)}`, grids: {} };
  const rows = await rowsKept(ws, e, tab, d);
  const hidden = rows.columns.map((c) => c.name === '__rowid');
  const gridCols = rows.columns.filter((_, i) => !hidden[i]);
  tab.gridCols = gridCols.map((c) => c.name);
  const from = tab.page * tab.size + 1;
  const total = tab.table.rows !== null && !tab.search && !tab.filters.length ? ` of ~${Number(tab.table.rows).toLocaleString('en')}` : '';
  const pager = { text: rows.rows.length ? `Rows ${from.toLocaleString('en')}–${(from + rows.rows.length - 1).toLocaleString('en')}${total}` : '', prev: tab.page > 0, next: rows.more, size: tab.size, sizes: PAGE_SIZES };
  const grid = gridSpec(e, tab, d, rows, gridCols, hidden, editable, isTable, production);
  grid.pager = pager;
  return { main: `${head}${filterRow}<fp-grid data-grid="rows"></fp-grid>`, grids: { rows: grid } };
}

/**
 * A table's rows, read again only when what it shows changed (page, sort,
 * search, filters: tab.loads) or data may have (ws.dataVersion); not for a pin,
 * a click in the list or a tab switched to and back.
 */
async function rowsKept(ws, e, tab, d) {
  // A column removed since (here or with SQL): its sort and filters go with it, else the rows could never be read again.
  const has = (name) => d.columns.some((c) => c.name === name) || (d.rowid && name === 'rowid');
  if (tab.sort && !has(tab.sort.column)) tab.sort = null;
  if (tab.filters.some((f) => !f.raw && !has(f.column))) tab.filters = tab.filters.filter((f) => f.raw || has(f.column));
  const key = `${tab.loads}|${tab.page}|${tab.size}|${ws.dataVersion || 0}`;
  if (!tab.shown || tab.shownKey !== key) {
    tab.shown = await loadRows(e, tab, d);
    tab.shownKey = key;
  }
  return tab.shown;
}

/** Actions that only change what is shown: they leave kept rows, descriptions and choices as they are. */
const VIEW_ONLY = new Set(['node', 'open', 'all-tables', 'tab', 'close', 'new-query', 'view', 'filter-open', 'filter-add', 'unfilter', 'search', 'size', 'page', 'grid-size', 'grid-page', 'grid-sort', 'grid-filter', 'grid-preview', 'grid-ref', 'quick', 'qopen', 'quick-open', 'pin', 'beside', 'beside-close', 'history', 'format', 'snip', 'snip-save', 'snip-del', 'result', 'qnode', 'col-add', 'col-edit', 'col-cancel', 'tx', 'staging-pick', 'routine-show', 'routine-sql', 'trigger-sql', 'csv-open', 'csv-pick', 'scan', 'found', 'export', 'export-result', 'create-to-sql', 'stop', 'backup-now', 'auto-backup', 'activity', 'grants', 'explain', 'reload-tab', 'retry', 'refresh-all', 'add-cancel']);

/** Actions that change rows only, not tables or columns: kept descriptions stay. */
const ROWS_ONLY = new Set(['grid-save', 'undo', 'csv-run', 'replace-run', 'wp', 'kill', 'adduser', 'dropuser', 'grants']);

/**
 * After an action that may have changed data (anything not only shown, and SQL
 * that changes): kept rows and choices are read again, and descriptions too
 * unless only rows changed.
 */
function dataChanged(ws, rowsOnly = false) {
  ws.dataVersion = (ws.dataVersion || 0) + 1;
  ws.choiceCache = {};
  if (!rowsOnly) ws.descs = {};
}

/** The grid of a table's rows: columns with their editors, choices and links. */
function gridSpec(e, tab, d, rows, gridCols, hidden, editable, isTable, production) {
  const from = tab.page * tab.size + 1;
  const desc = (name) => d.columns.find((c) => c.name === name) || {};
  return {
    columns: gridCols.map((c) => {
      const dc = desc(c.name);
      const type = dc.type || c.type;
      const rel = tab.rels && tab.rels[c.name];
      return {
        name: c.name,
        type,
        key: d.pk.includes(c.name),
        nullable: !!dc.nullable,
        mono: /date|time|json|char\(36\)|uuid/i.test(type || ''),
        options: enumOptions(type) || (tab.choices && tab.choices[c.name]) || undefined,
        ref: rel ? rel.table : undefined,
        readOnly: (!!dc.auto && d.pk.includes(c.name)) || !!dc.generated,
      };
    }),
    rows: rows.rows.map((r) => r.filter((_, i) => !hidden[i])),
    // New rows (another page, a sort, data changed): a new version; the same rows keep what waits to be saved.
    version: `${tab.id}:${tab.shownKey || tab.loads}`,
    editable,
    insert: isTable && !e.readOnly,
    delete: editable,
    sort: tab.sort ? { column: tab.gridCols.indexOf(tab.sort.column), dir: tab.sort.dir } : null,
    firstRow: from,
    empty: tab.search || tab.filters.length ? 'No rows match.' : 'This table is empty. Right-click → Add a row.',
    preview: tab.preview,
    confirmSave: production ? `${tab.table.name} is on a production server. Save the changes?` : null,
    confirmDelete: tab.cascades && tab.cascades.length ? `${cascadeWords(tab.table.name, tab.cascades)} Delete them?` : null,
    filterable: true,
    status: e.readOnly ? 'Read only' : !d.pk.length && isTable ? 'No primary key: change rows with SQL' : !isTable ? 'A view: read only' : engineLabel(e),
  };
}

/** Buttons that change a database (FilePilot asks first itself for Restore and Copy to staging). */
const CHANGES_DATA = /^(col-save|col-drop|index-add|index-drop|replace-run|undo|csv-run|dropuser|adduser|kill|newtable-run|empty-table|drop-table|tool:import|wp:(?!count$|autoload$|moved$)[\w:-]+)/;

/**
 * On a production server, every button that changes data asks first: one
 * without a question gets one, one with a question says it is production.
 */
function guardProduction(html) {
  return html.replace(/<button data-action="([^"]+)"([^>]*)>([\s\S]*?)<\/button>/g, (whole, action, attrs, label) => {
    if (!CHANGES_DATA.test(action) || /\bdisabled\b/.test(attrs)) return whole;
    const said = 'This is a production server.';
    const m = attrs.match(/data-confirm="([^"]*)"/);
    if (m) return m[1].includes('production') ? whole : whole.replace(m[0], `data-confirm="${m[1]} ${said}"`);
    const what = label.replace(/<[^>]*>/g, '').trim() || 'Go ahead';
    return `<button data-action="${action}"${attrs} data-confirm="${esc(`${what}: ${said} Go ahead?`)}" data-confirm-label="${esc(what)}">${label}</button>`;
  });
}

/** Empty and Delete, set apart in a red box so nobody presses them by chance. */
function dangerZone(name, production, backs) {
  const prod = production ? ' This is a production server.' : '';
  const safe = backs ? ' FilePilot backs the table up first: Backups can put it back.' : ' This cannot be undone.';
  return `<section class="dbx-danger" aria-label="Danger zone"><div class="dbx-danger-title">${icon('ShieldAlert')} Danger zone</div>
    <div class="dbx-danger-row"><div><b>Empty this table</b><span>Removes every row; the table and its columns stay.</span></div>${btn('empty-table', 'Empty it', `class="danger" data-confirm="Remove every row of ${esc(name)}?${safe}${prod}" data-confirm-label="Empty it"`)}</div>
    <div class="dbx-danger-row"><div><b>Delete this table</b><span>Removes the table and all its rows.</span></div>${btn('drop-table', 'Delete the table', `class="danger" data-confirm="Delete the table ${esc(name)} and all its rows?${safe}${prod}" data-confirm-label="Delete it"`)}</div></section>`;
}

/** The tables whose columns point to `t`: declared foreign keys, and WordPress's links. */
async function relationsInto(e, t, list, prefix, known) {
  const engine = engineOf(e);
  const out = [];
  let r = [];
  if (known) r = known;
  else if (engine === 'mysql') r = rowsOf(await q(e, 'SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE REFERENCED_TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME = ?', [t.db, t.name]).catch(() => []));
  else if (engine === 'postgres') r = rowsOf(await q(e, "SELECT cl.relname, a.attname, af.attname FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1] WHERE c.contype = 'f' AND c.confrelid = ?::regclass", [tableRef(engine, t)]).catch(() => []));
  else for (const x of list.filter((y) => y.type === 'table').slice(0, 80)) for (const f of rowsOf(await q(e, `PRAGMA foreign_key_list(${qi(engine, x.name)})`).catch(() => []))) if (String(f[2]) === t.name) r.push([x.name, f[3], f[4]]);
  for (const x of r) out.push({ table: String(x[0]), column: String(x[1]), toColumn: String(x[2]) });
  if (prefix) for (const l of wpLinks(prefix)) if (l.to === t.name && list.some((y) => y.name === l.table) && !out.some((o) => o.table === l.table && o.column === l.column)) out.push({ table: l.table, column: l.column, toColumn: l.toColumn, inferred: true });
  return out;
}

/**
 * The tables whose rows a delete here changes too: their foreign keys point here ON DELETE CASCADE (their
 * rows deleted, and theirs in turn), SET NULL or SET DEFAULT. [{ table, schema, rule }]
 */
async function cascadesOf(e, t, list, known) {
  const engine = engineOf(e);
  const out = [];
  const seen = new Set([t.name]);
  let todo = [t];
  for (let depth = 0; depth < 5 && todo.length; depth++) {
    const next = [];
    for (const x of todo) {
      let rows = [];
      // The table's own were read with its description (describeFast).
      if (depth === 0 && known) rows = known.map((r) => [String(r[0]), String(r[1]), String(r[2] || '')]);
      else if (engine === 'mysql') rows = rowsOf(await q(e, MYSQL_CASCADES, [x.db || t.db, x.name]).catch(() => [])).map((r) => [String(r[0]), String(r[1]), String(r[2])]);
      else if (engine === 'postgres') rows = rowsOf(await q(e, PG_CASCADES, [tableRef(engine, x)]).catch(() => [])).map((r) => [String(r[0]), String(r[1]), String(r[2])]);
      else {
        // SQLite acts on them only with foreign keys on (FilePilot's connections have them on).
        if (depth === 0 && String(first(await q(e, 'PRAGMA foreign_keys').catch(() => []))) !== '1') return [];
        for (const y of list.filter((z) => z.type === 'table').slice(0, 300)) for (const f of rowsOf(await q(e, `PRAGMA foreign_key_list(${qi(engine, y.name)})`).catch(() => []))) if (String(f[2]) === x.name && /CASCADE|SET NULL|SET DEFAULT/i.test(String(f[6]))) rows.push([y.name, String(f[6]).toUpperCase(), '']);
      }
      for (const [name, rule, where] of rows) {
        if (out.some((o) => o.table === name && o.rule === rule)) continue;
        out.push({ table: name, rule, schema: engine === 'postgres' ? where : undefined, db: engine === 'mysql' ? where : undefined });
        // Rows deleted there delete theirs in turn.
        if (rule === 'CASCADE' && !seen.has(name)) {
          seen.add(name);
          next.push({ name, schema: engine === 'postgres' ? where : undefined, db: engine === 'mysql' ? where : undefined });
        }
      }
    }
    todo = next;
  }
  return out;
}

/** In words: what deleting rows of `name` does to other tables. */
function cascadeWords(name, cascades) {
  const del = [...new Set(cascades.filter((c) => c.rule === 'CASCADE').map((c) => c.table))];
  const nul = [...new Set(cascades.filter((c) => c.rule !== 'CASCADE').map((c) => c.table))];
  const parts = [del.length ? `also deletes the rows pointing to them in ${del.join(', ')}` : '', nul.length ? `${del.length ? 'and ' : 'also '}empties their links in ${nul.join(', ')}` : ''].filter(Boolean);
  return `Deleting rows of ${name} ${parts.join(' ')} (the database does it: ON DELETE ${del.length ? 'CASCADE' : 'SET NULL'}). FilePilot backs those tables up first.`;
}

/** An index's columns: listed by MySQL and SQLite, read from its definition on PostgreSQL. */
const indexColumns = (i) => (i.columns.length ? i.columns : ((String(i.def || '').match(/\(([^)]*)\)\s*$/) || [])[1] || '').split(',').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean));

/**
 * A table's structure, laid out to read: its columns and indexes in full (the
 * page scrolls, never a box inside it), the definition folded away; beside them
 * the table at a glance, the tables it links with, what to do, and the danger zone.
 */
async function drawStructure(ws, tab, n, d, production, isTable) {
  const e = n.entry;
  const engine = engineOf(e);
  const ro = !isTable || !!e.readOnly;
  const list = ws.tables[tab.node] || [];
  if (!tab.into || !tab.triggers) {
    // MySQL: the links into it and its triggers, asked together.
    const both = engine === 'mysql' ? await batch(e, ['SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE REFERENCED_TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME = ?', MYSQL_TRIGGERS], [tab.table.db, tab.table.name, tab.table.db, tab.table.name]) : null;
    tab.into = await relationsInto(e, tab.table, list, wpPrefixOf(list) || '', both && both[0].rows).catch(() => []);
    tab.triggers = await triggersOf(e, tab.table, both && both[1].rows).catch(() => []);
  }
  const rels = tab.rels || {};
  const opener = (name, label, extra = '') => {
    const i = list.findIndex((x) => x.name === name);
    return i < 0 ? `<span class="fp-mono">${esc(label)}</span>` : btn(`open:${n.key}#${i}`, esc(label), `class="dbx-link" title="Open ${esc(name)}" ${extra}`);
  };
  const none = '<span class="dbx-none">—</span>';
  const def = (v) => (v === null || v === undefined || v === '' ? none : /^null$/i.test(String(v)) ? '<span class="dbx-none">NULL</span>' : `<code class="dbx-def-v" title="${esc(v)}">${esc(v)}</code>`);
  const indexed = new Map();
  for (const i of d.indexes) for (const c0 of indexColumns(i)) if (!(i.name === 'PRIMARY' || /_pkey$/.test(i.name))) { const c = c0.replace(/\(\d+\)$/, ''); indexed.set(c, indexed.get(c) || (i.unique ? 'unique' : 'indexed')); }
  const f = tab.colForm;
  const types = `<datalist id="dbx-types">${(COMMON_TYPES[engine] || []).map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`;
  const editRow = (i) => `<tr class="dbx-editrow"><td class="dbx-n">${i === null ? '+' : i + 1}</td>
    <td><input name="cname" value="${esc(f.name || '')}" placeholder="column_name" aria-label="Column name" data-autofocus data-submit="col-save"></td>
    <td><input name="ctype" list="dbx-types" value="${esc(f.type || '')}" placeholder="${esc((COMMON_TYPES[engine] || ['text'])[2] || 'text')}" aria-label="Type" data-submit="col-save"></td>
    <td><label class="fp-check"><input type="checkbox" name="cnull" ${f.nullable !== false ? 'checked' : ''}> NULL</label></td>
    <td><input name="cdef" value="${esc(f.def ?? '')}" placeholder="none" aria-label="Default" data-submit="col-save"></td>
    <td class="dbx-acts">${btn('col-save', i === null ? 'Add' : 'Save', 'class="primary"')}${btn('col-cancel', 'Cancel')}</td></tr>`;
  const colRows = d.columns
    .map((c, i) => {
      if (f && f.index === i) return editRow(i);
      const rel = rels[c.name];
      const badges = [
        d.pk.includes(c.name) ? '<span class="fp-badge ok" title="Primary key">key</span>' : '',
        c.auto ? '<span class="fp-badge info" title="Numbered by itself">auto</span>' : '',
        indexed.get(c.name) ? `<span class="fp-badge" title="In an index">${indexed.get(c.name)}</span>` : '',
        rel ? `<span class="dbx-rel" title="${esc(`${rel.table}.${rel.column}`)} (${rel.inferred ? 'how WordPress links them' : 'a foreign key'})">${rel.inferred ? '⇢' : '→'} ${opener(rel.table, rel.table)}</span>` : '',
      ].join('');
      const extra = String(c.extra || '').replace(/DEFAULT_GENERATED\s*/i, '').replace(/^(auto_increment|identity)$/i, '').trim();
      return `<tr><td class="dbx-n">${i + 1}</td><td><div class="dbx-cname"><b>${esc(c.name)}</b>${badges}${extra ? `<span class="dbx-extra">${esc(extra)}</span>` : ''}</div></td><td><code class="dbx-type">${esc(c.type)}</code></td>
        <td>${c.nullable ? '<span class="dbx-yes">yes</span>' : none}</td><td>${def(c.def)}</td>
        <td class="dbx-acts">${ro ? '' : `${btn(`col-edit:${i}`, icon('Pencil'), `class="dbx-ib" aria-label="Change ${esc(c.name)}" data-tip="Change"`)}${btn(`col-drop:${i}`, icon('Trash2'), `class="dbx-ib bad" aria-label="Remove ${esc(c.name)}" data-tip="Remove" data-confirm="Remove the column ${esc(c.name)} and what it holds? FilePilot backs the table up first." data-confirm-label="Remove"`)}`}</td></tr>`;
    })
    .join('');
  const columns = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Columns</b><span class="dbx-count">${d.columns.length}</span><span style="flex:1"></span>${ro ? '' : btn('col-add', `${icon('Plus')} Add column`, f && f.index === null ? 'disabled' : '')}</div>
    <div class="dbx-tw"><table class="dbx-st"><thead><tr><th class="dbx-n">#</th><th>Name</th><th>Type</th><th>NULL</th><th>Default</th><th></th></tr></thead><tbody>${colRows}${f && f.index === null ? editRow(null) : ''}</tbody></table></div>
    ${f && engine === 'sqlite' && f.index !== null ? '<div class="dbx-sec-f fp-hint">SQLite can only rename a column here; change its type with SQL.</div>' : ''}${types}</section>`;

  const idxRows = d.indexes
    .map((i) => {
      const primary = i.name === 'PRIMARY' || /_pkey$/.test(i.name);
      return `<tr><td><b class="fp-mono">${esc(i.name)}</b></td><td><div class="dbx-chips">${indexColumns(i).map((c) => `<code>${esc(c)}</code>`).join('') || `<code>${esc(i.def || '')}</code>`}</div></td>
        <td>${primary ? '<span class="fp-badge ok">primary</span>' : i.unique ? '<span class="fp-badge">unique</span>' : none}</td>
        <td class="dbx-acts">${primary || ro ? '' : btn(`index-drop:${i.name}`, icon('Trash2'), `class="dbx-ib bad" aria-label="Remove the index ${esc(i.name)}" data-tip="Remove" data-confirm="Remove the index ${esc(i.name)}? Queries that used it get slower; the data stays." data-confirm-label="Remove"`)}</td></tr>`;
    })
    .join('');
  const indexes = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Indexes</b><span class="dbx-count">${d.indexes.length}</span></div>
    <div class="dbx-tw"><table class="dbx-st"><thead><tr><th>Name</th><th>Columns</th><th>Kind</th><th></th></tr></thead><tbody>${idxRows || '<tr><td colspan="4" class="dbx-none">No indexes.</td></tr>'}</tbody></table></div>
    ${ro ? '' : `<div class="dbx-sec-f"><input name="ixcols" placeholder="New index on: email  or  last_name, first_name" data-submit="index-add" aria-label="Columns of a new index"><label class="fp-check"><input type="checkbox" name="ixunique"> Unique</label>${btn('index-add', `${icon('Plus')} Add index`)}</div>`}</section>`;

  const triggers = tab.triggers.length ? `<section class="dbx-sec"><div class="dbx-sec-h"><b>Triggers</b><span class="dbx-count">${tab.triggers.length}</span></div><div class="dbx-tw"><table class="dbx-st"><thead><tr><th>Name</th><th>When</th><th></th></tr></thead><tbody>${tab.triggers.map((t, i) => `<tr><td><b class="fp-mono">${esc(t.name)}</b></td><td>${esc(t.when)}</td><td class="dbx-acts">${btn(`trigger-sql:${i}`, 'Open in SQL', 'class="dbx-ghost"')}</td></tr>`).join('')}</tbody></table></div><div class="dbx-sec-f fp-hint">They run by themselves when rows change; backups FilePilot makes keep MySQL's.</div></section>` : '';
  const definition = d.create ? `<details class="dbx-sec dbx-def"><summary class="dbx-sec-h"><b>Definition</b><span class="dbx-count">${esc(tab.table.type === 'view' ? 'CREATE VIEW' : 'CREATE TABLE')}</span><span style="flex:1"></span></summary><pre class="dbx-pre">${esc(d.create)}</pre><div class="dbx-sec-f">${btn('create-to-sql', `${icon('Code2')} Open in an SQL tab`)}</div></details>` : '';

  const t = tab.table;
  const fact = (k, v) => `<div class="dbx-fact"><span>${k}</span><b>${v}</b></div>`;
  const summary = `<section class="dbx-sec"><div class="dbx-sec-h"><b>${t.type === 'view' ? 'View' : 'Table'}</b><span style="flex:1"></span>${btn('view:data', 'Show rows')}</div><div class="dbx-facts">
    ${fact('Rows', t.rows === null || t.rows === undefined ? '—' : `~${Number(t.rows).toLocaleString('en')}`)}${t.size ? fact('On disk', size(t.size)) : ''}
    ${fact('Primary key', d.pk.length ? esc(d.pk.join(', ')) : '<span class="dbx-warn">none</span>')}${fact('Database', `${esc(n.label)}${e.readOnly ? ' · read only' : ''}`)}</div>
    ${!d.pk.length && isTable ? '<div class="dbx-sec-f fp-hint">Without a primary key, rows are changed with SQL rather than in the grid.</div>' : ''}</section>`;
  const arrow = (r) => `<span class="dbx-arrow" title="${r.inferred ? 'How WordPress links them' : 'A foreign key'}">${r.inferred ? '⇢' : '→'}</span>`;
  const outLinks = Object.entries(rels).map(([c, r]) => `<li><code>${esc(c)}</code>${arrow(r)}${opener(r.table, `${r.table}.${r.column}`)}</li>`);
  const inLinks = (tab.into || []).map((r) => `<li>${opener(r.table, `${r.table}.${r.column}`)}${arrow(r)}<code>${esc(r.toColumn)}</code></li>`);
  const wpNote = [...Object.values(rels), ...(tab.into || [])].some((r) => r.inferred) ? '<div class="dbx-rel-note">⇢ how WordPress links its tables (it declares no foreign keys)</div>' : '';
  const related = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Related tables</b><span class="dbx-count">${outLinks.length + inLinks.length}</span></div>
    ${outLinks.length || inLinks.length ? `${outLinks.length ? `<div class="dbx-rel-h">Points to</div><ul class="dbx-links">${outLinks.join('')}</ul>` : ''}${inLinks.length ? `<div class="dbx-rel-h">Pointed to by</div><ul class="dbx-links">${inLinks.join('')}</ul>` : ''}${wpNote}` : '<div class="dbx-sec-f dbx-none">No links to other tables.</div>'}</section>`;
  const actions = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Actions</b></div><div class="dbx-stackbtn">${btn('tool:backup-table', `${icon('Archive')} Back up this table`)}${d.create ? btn('create-to-sql', `${icon('Code2')} Definition in an SQL tab`) : ''}${btn('tool:backups', `${icon('History')} Backups FilePilot made`)}</div></section>`;

  return `<div class="dbx-struct"><div class="dbx-col">${columns}${indexes}${triggers}${definition}</div>
    <div class="dbx-col dbx-col-side" data-resize="structure-side" data-resize-edge="left" data-resize-min="260" data-resize-max="640" data-resize-label="Width of the column beside">${summary}${related}${actions}${isTable && !e.readOnly ? dangerZone(t.name, production, ws.autoBackup !== false) : ''}</div></div>`;
}

// ── plugins/database/src/query-tab.js ─────────────────────────────────────────

// SQL tabs, and the find and replace tab.

async function drawQueryTab(ws, tab, production) {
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
  const pending = tab.pending ? pendingNote(tab.pending) : '';
  const node = nodeOf(ws, tab.node);
  const words = node && !node.error ? await wordsOf(ws, node).catch(() => []) : [];
  const recent = (ws.history || []).length ? `<details class="dbx-menu"><summary>Recent</summary><div style="left:0;right:auto;width:440px">${ws.history.map((h, k) => btn(`history:${k}`, esc(h.replace(/\s+/g, ' ').slice(0, 90)), 'class="fp-mono" style="font-size:11.5px"')).join('')}</div></details>` : '';
  const snips = ws.snippets || [];
  const kept = `<details class="dbx-menu"><summary>Saved</summary><div style="left:0;right:auto;width:360px">${snips.map((x, k) => `<div class="dbx-snip">${btn(`snip:${k}`, esc(x.name), `title="${esc(x.sql.slice(0, 300))}"`)}${btn(`snip-del:${k}`, '×', `class="dbx-ghost" aria-label="Forget ${esc(x.name)}"`)}</div>`).join('') || '<span class="fp-muted" style="padding:6px 8px">None yet.</span>'}<div class="dbx-snip-new"><input name="snipname" placeholder="Name this SQL" data-submit="snip-save" aria-label="Name">${btn('snip-save', 'Keep')}</div></div></details>`;
  const tx = tab.txOpen
    ? `<span class="fp-badge warn" title="Changes wait for Commit. Rows it changed stay locked for others (the site too) until Commit or Roll back.">In a transaction</span>${btn('commit', 'Commit', 'class="primary"')}${btn('rollback', 'Roll back')}`
    : `<label class="fp-check" title="Changes wait for Commit or Roll back"><input type="checkbox" name="tx" data-action="tx" ${tab.tx ? 'checked' : ''}> Transaction</label>`;
  return {
    main: `<div class="dbx-bar">${btn('run', `${icon('Play')} Run`, 'class="primary" title="Run all (Ctrl+Enter)"')}${btn('stop', `${icon('Square')} Stop`, 'class="danger" data-while-busy title="Stop the query on the server"')}${btn('run-sel', 'Run selection', 'title="Run what is selected"')}${btn('explain', 'Explain', 'title="How the database will find the rows"')}${btn('format', 'Format', 'class="dbx-ghost" title="Lay the SQL out"')}${pick}${recent}${kept}<span style="flex:1"></span>${tx}${tab.timing ? `<span class="fp-muted">${esc(tab.timing)}</span>` : ''}</div>
      <fp-code class="dbx-sql" name="sql" data-language="sql" data-submit="run" aria-label="SQL" data-resize="sql" data-resize-edge="bottom" data-resize-min="80" data-resize-max="900" data-resize-label="Height of the SQL editor">${esc(tab.sql)}</fp-code>${pending}${segs || results.length ? `<div class="dbx-bar dbx-resbar">${segs}<span style="flex:1"></span>${results.length ? btn('export-result', 'Export CSV') : ''}</div>` : ''}${out}`,
    grids,
    code: { sql: { language: 'sql', completions: words } },
  };
}

/** The word before running SQL that changes many rows, every row, or production. */
function pendingNote(p) {
  const what = p.bare ? 'This changes <b>every row</b> of its table (there is no WHERE).' : p.count !== null && p.count !== undefined ? `This changes <b>${Number(p.count).toLocaleString('en')} rows</b>.` : 'This changes data.';
  return `<div class="dbx-note"><div class="fp-notice warn"><span>${what}${p.production ? ' It is a production server.' : ''}${p.bare || p.count >= BIG_CHANGE ? ' FilePilot backs the table up first.' : ''}</span>${btn('run-anyway', 'Run it', 'class="danger"')}</div></div>`;
}

/** The table an UPDATE, DELETE or INSERT changes, as its bare name. */
function changedTable(sql) {
  for (const s of statementsOf(sql)) {
    const m = s.match(/^(?:update|delete\s+from|insert\s+(?:ignore\s+)?into|replace\s+into)\s+([`"\w.]+)/i);
    // With its schema or database when it names one (shop.posts).
    if (m) return m[1].replace(/[`"]/g, '');
  }
  return null;
}

function drawReplaceTab(ws, tab, production) {
  const n = nodeOf(ws, tab.node);
  const e = n ? n.entry : null;
  const prefix = (e && e.prefix) || prefixOf(ws.tables[tab.node] || []);
  const rep = tab.report;
  const report = rep
    ? `<div class="fp-card"><div class="fp-card-title">${rep.dry ? 'Found' : 'Replaced'}: ${plural(rep.total, 'value')} in ${plural(rep.tables.filter((t) => t.count).length, 'table')}</div>
      <div class="fp-table-box"><table><tbody>${rep.tables.filter((t) => t.count || t.skipped).map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.count ? t.count.toLocaleString('en') : ''}</td><td class="fp-muted">${esc(t.skipped || '')}</td></tr>`).join('')}</tbody></table></div>
      ${rep.left ? `<span class="fp-hint">${plural(rep.left, 'value')} ${rep.dry ? 'would be' : 'were'} left as they are: saved by PHP in a form FilePilot cannot read safely (or already damaged), so a replace would break them.</span>` : ''}</div>`
    : '';
  return `<div class="dbx-scroll" style="max-width:760px">
    <h2 style="margin:0">Find and replace in ${esc(n ? n.label : '')}</h2>
    <p class="fp-hint" style="margin:0">Replaces text in every text column, e.g. an old web address after moving a site. WordPress’s saved settings (widgets, theme options) keep working.</p>
    <div class="fp-field"><label for="find">Find</label><input id="find" name="find" value="${esc(tab.find || '')}" placeholder="http://old-site.test"></div>
    <div class="fp-field"><label for="repl">Replace with</label><input id="repl" name="repl" value="${esc(tab.repl || '')}" placeholder="https://www.new-site.com"></div>
    ${prefix ? `<label class="fp-check"><input type="checkbox" name="onlyPrefix" ${tab.onlyPrefix !== false ? 'checked' : ''}> Only tables starting with ${esc(prefix)}</label>` : ''}
    <div class="fp-row">${btn('replace-dry', `${icon('Search')} Count first`)}${btn('replace-run', 'Replace', `class="primary danger" data-confirm="Replace every match in ${esc(n ? n.label : 'the database')}?${ws.autoBackup !== false ? ' FilePilot backs it up first: Backups FilePilot made can put it back.' : ' This cannot be undone.'}${production ? ' This is a production server.' : ''}" data-confirm-label="Replace"`)}</div>
    ${report}</div>`;
}

// ── plugins/database/src/copy-replace.js ──────────────────────────────────────

// A WordPress site copied into another database (addresses changed on the way), and find and replace across tables.

// ── A WordPress site copied into another database (production → staging) ──

/** A database by its saved entry and name, as the tab's list shows one. */
function nodeFor(e, where) {
  const engine = engineOf(e);
  const w = engine === 'sqlite' ? '' : String(where || e.database || (engine === 'postgres' ? 'public' : ''));
  if (engine === 'mysql' && !w) throw new Error(`Name the MySQL database on ${e.name}`);
  return { key: `${e.id}|${w}`, entry: e, where: w, label: engine === 'sqlite' ? e.name.replace(/ \(.*\)$/, '') : engine === 'postgres' ? e.database || w : w };
}

/** A database's WordPress: its table prefix, address and tables (null prefix: none there). */
async function wpSite(n) {
  const engine = engineOf(n.entry);
  const list = await tables(n.entry, n.where || undefined);
  const prefix = wpPrefixOf(list);
  if (!prefix) return { prefix: null, list, home: null, siteurl: null };
  const ref = tableRef(engine, { db: n.where, schema: n.where, name: `${prefix}options` });
  const opt = async (name) => {
    const v = first(await q(n.entry, `SELECT option_value FROM ${ref} WHERE option_name = ?`, [name]).catch(() => []));
    return v === undefined || v === null ? null : String(v).replace(/\/+$/, '');
  };
  return { prefix, list, home: await opt('home'), siteurl: await opt('siteurl') };
}

/** What a site's address is written as in its database: plain, and JSON-escaped (page builders keep https:\/\/…). */
function addressPairs(fromHome, toHome, fromSite, toSite) {
  const pairs = [];
  const add = (a, b) => {
    if (!a || !b || a === b || pairs.some(([x]) => x === a)) return;
    pairs.push([a, b]);
    pairs.push([a.replace(/\//g, '\\/'), b.replace(/\//g, '\\/')]);
  };
  // The longer first: siteurl may be home with /wp.
  const both = [
    [fromSite, toSite],
    [fromHome, toHome],
  ].sort((x, y) => String(y[0] || '').length - String(x[0] || '').length);
  for (const [a, b] of both) add(a, b);
  return pairs;
}

/** What a database is, to tell one saved twice from two databases (null when the server will not say). */
async function databaseIdentity(n) {
  const e = n.entry;
  const engine = engineOf(e);
  if (engine === 'sqlite') return `sqlite|${e.connection || 'local'}|${String(e.file || '').replace(/\\/g, '/').toLowerCase()}`;
  try {
    if (engine === 'mysql') {
      // server_uuid: MySQL 5.6+; MariaDB has none: its host, port, id and data folder instead.
      const uuid = await q(e, 'SELECT @@server_uuid').then(first).catch(() => null);
      const host = uuid ? [uuid] : rowsOf(await q(e, 'SELECT @@hostname, @@port, @@server_id, @@datadir'))[0] || [];
      return `mysql|${host.join('|')}|${String(n.where || '').toLowerCase()}`;
    }
    const r = rowsOf(await q(e, "SELECT current_database(), current_setting('port'), pg_postmaster_start_time()::text"))[0] || [];
    return `postgres|${r.join('|')}|${n.where || 'public'}`;
  } catch {
    return null;
  }
}

/** Refused when two databases are one (the same saved twice, e.g. once directly and once through SSH). */
async function notTheSame(a, b) {
  const [x, y] = [await databaseIdentity(a), await databaseIdentity(b)];
  if (x && y && x === y) throw new Error(`${a.label} and ${b.label} are the same database (saved twice in Database explorer): nothing was copied`);
}

/**
 * Copy the WordPress site of `src` into `dst`: its tables, then the address
 * put right everywhere (serialized values kept valid), staging's own address
 * and the choice to keep search engines away. `copy(tables)` copies (asking
 * first in a panel, not in a workflow), giving its summary or null (declined).
 */
async function copySite(src, dst, opts, copy) {
  if (engineOf(src.entry) !== engineOf(dst.entry)) throw new Error('Both databases must be of the same kind (MySQL with MySQL, PostgreSQL with PostgreSQL)');
  if (src.key === dst.key) throw new Error('Choose another database to copy into');
  await notTheSame(src, dst);
  const from = await wpSite(src);
  if (!from.prefix) throw new Error(`${src.label} has no WordPress tables`);
  const before = await wpSite(dst);
  if (before.prefix && before.prefix !== from.prefix) throw new Error(`${dst.label}'s tables start with ${before.prefix}, ${src.label}'s with ${from.prefix}: set $table_prefix = '${from.prefix}' in the staging site's wp-config.php first, or copy into an empty database`);
  const toHome = String(opts.home || before.home || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/\S+$/i.test(toHome)) throw new Error(`Give the address of the site on ${dst.label} (it starts with http:// or https://)${before.home ? '' : ': it has no WordPress yet to read it from'}`);
  const toSite = before.home && before.siteurl && before.siteurl !== before.home && !opts.home ? before.siteurl : from.siteurl && from.home && from.siteurl.startsWith(from.home) ? toHome + from.siteurl.slice(from.home.length) : toHome;
  const only = from.list.filter((t) => t.type === 'table' && t.name.startsWith(from.prefix)).map((t) => t.name);
  const copied = await copy(only);
  if (!copied) return null;
  const engine = engineOf(dst.entry);
  const list = await tables(dst.entry, dst.where || undefined);
  let replaced = 0;
  const pairs = addressPairs(from.home, toHome, from.siteurl, toSite);
  // Staging in a folder of the same site (https://shop.com/staging): its address holds the old
  // one, so a second pass would find it again. Then each goes through a placeholder first.
  const nested = pairs.some(([, b]) => pairs.some(([a]) => b.includes(a)));
  const steps = nested ? [...pairs.map(([a], i) => [a, `__filepilot_address_${i}__`]), ...pairs.map(([, b], i) => [`__filepilot_address_${i}__`, b])] : pairs;
  for (const [find, repl] of steps) {
    const n = (await findReplace(dst.entry, dst.where, list, { find, repl, prefix: from.prefix }, false)).total;
    if (!nested || !find.startsWith('__filepilot_address_')) replaced += n;
  }
  const ref = tableRef(engine, { db: dst.where, schema: dst.where, name: `${from.prefix}options` });
  const set = (name, value) => q(dst.entry, `UPDATE ${ref} SET option_value = ? WHERE option_name = ?`, [value, name]);
  await set('home', toHome);
  await set('siteurl', toSite);
  if (opts.hideFromSearch !== false) await set('blog_public', '0');
  // A multisite keeps its sites' domain and path apart (wp_blogs, wp_site): put right too.
  const multisite = list.some((t) => t.name === `${from.prefix}blogs`);
  if (multisite) {
    const a = new URL(from.home);
    const b = new URL(toHome);
    const pathOf = (u) => (u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`);
    const [fromPath, toPath] = [pathOf(a), pathOf(b)];
    for (const t of ['blogs', 'site']) {
      const tr = tableRef(engine, { db: dst.where, schema: dst.where, name: `${from.prefix}${t}` });
      await q(dst.entry, `UPDATE ${tr} SET domain = ? WHERE domain = ?`, [b.host, a.host]).catch(() => {});
      const joined = engine === 'sqlite' ? '? || substr(path, ?)' : 'CONCAT(?, SUBSTRING(path, ?))';
      // LIKE with its _ and % taken as they are (a path may have them: /my_site/).
      if (fromPath !== toPath) await q(dst.entry, `UPDATE ${tr} SET path = ${joined} WHERE path LIKE ? ESCAPE '!'`, [toPath, fromPath.length + 1, `${fromPath.replace(/[!%_]/g, (c) => '!' + c)}%`]).catch(() => {});
    }
    // Each site's own home and siteurl (wp_2_options …) were put right by the address replace above.
  }
  return { tables: only.length, statements: copied.statements || 0, failed: copied.failed || 0, replaced, from: from.home, to: toHome, prefix: from.prefix, multisite };
}

/** Characters a part when a value longer than a cell is read whole (4 bytes each at most: under the 256 KB of a cell). */
const PART = 50000;

/**
 * A text value FilePilot gave cut short ({ $text, size }), read whole in parts by its row's key; null when
 * it cannot be (it changed meanwhile, or the parts do not add up).
 */
async function wholeText(e, t, key, keyValue, col, size) {
  const engine = engineOf(e);
  const c = engine === 'postgres' ? `${qi(engine, col)}::text` : engine === 'mysql' ? `CAST(${qi(engine, col)} AS CHAR)` : qi(engine, col);
  const sub = engine === 'mysql' ? 'SUBSTRING' : 'substr';
  const n = Math.ceil(Number(size) / PART) + 1;
  const parts = Array.from({ length: n }, (_, i) => `${sub}(${c}, ${i * PART + 1}, ${PART})`);
  const row = rowsOf(await q(e, `SELECT ${parts.join(', ')} FROM ${tableRef(engine, t)} WHERE ${qi(engine, key)} = ?`, [keyValue], 1))[0];
  if (!row || row.some((p) => p !== null && typeof p !== 'string')) return null;
  const text = row.map((p) => p || '').join('');
  return enc.encode(text).length === Number(size) ? text : null;
}

/** Find (and replace) in every text column; tables without a one-column key are listed as skipped. */
async function findReplace(e, where, list, opts, dry) {
  const find = opts.find;
  if (!find) throw new Error('Write what to find');
  // left: values holding the text, serialized in a way that cannot be read, so left as they are (rather than broken).
  const report = { dry, total: 0, tables: [], left: 0 };
  try {
    await findReplaceIn(e, list, opts, dry, report);
  } catch (err) {
    // Each value is written as it is replaced: say how far it got.
    if (!dry && report.rows) throw new Error(`${(err && err.message) || err}. ${plural(report.rows, 'row')} were changed before this; Backups FilePilot made can put the database back as it was.`);
    throw err;
  }
  void where;
  return report;
}

async function findReplaceIn(e, list, opts, dry, report) {
  const engine = engineOf(e);
  const find = opts.find;
  const all = list.filter((x) => x.type === 'table' && (!opts.prefix || x.name.startsWith(opts.prefix)));
  for (const [ti, t] of all.entries()) {
    // A workflow's progress, table by table; Stop ends it between tables (each value changed is kept).
    if (opts.progress && !(await opts.progress(ti, all.length, `${dry ? 'Looking in' : 'Replacing in'} ${t.name}`))) throw new Error('Stopped');
    const d = await describe(e, t);
    // Text columns: not ENUM or SET ones (a value outside their list is refused), nor generated ones.
    const cols = d.columns.filter((c) => isTextType(c.type) && !/^(enum|set)\(/i.test(c.type) && !c.generated).map((c) => c.name);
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
        for (let i = 0; i < cols.length; i++) {
          const c = cols[i];
          let old = row[i + 1];
          // Longer than a cell (page builders' data): read whole first.
          if (old && typeof old === 'object' && '$text' in old) {
            const full = Number(old.size) <= 16 * 1024 * 1024 ? await wholeText(e, t, key, row[0], c, old.size) : null;
            if (full === null) {
              report.left += 1;
              continue;
            }
            old = full;
          }
          if (typeof old !== 'string' || !old.includes(find)) continue;
          const now = replaceIn(old, find, opts.repl);
          if (now !== old) {
            count += old.split(find).length - 1;
            sets.push(`${qi(engine, c)} = ?`);
            vals.push(now);
          } else if (opts.repl !== find) report.left += 1;
        }
        if (!dry && sets.length) {
          await q(e, `UPDATE ${tableRef(engine, t)} SET ${sets.join(', ')} WHERE ${qi(engine, key)} = ?`, [...vals, row[0]]);
          report.rows = (report.rows || 0) + 1;
        }
      }
      if (rows.length < 200) break;
    }
    report.total += count;
    report.tables.push({ name: t.name, count });
  }
}

// ── plugins/database/src/transactions.js ──────────────────────────────────────

// Transactions of SQL tabs: kept open between runs, noticed when the connection drops.

const LOST_TX = 'The connection to the database ended (a network break, a server timeout, Stop, or a result far too long), and the transaction with it: the server rolled it back, so nothing in it was kept.';

/**
 * A mark of the connection now, to tell later whether a transaction is still on the connection it began on.
 * One that ended is made again by FilePilot without a word, and the server rolled its transaction back.
 */
async function connectionMark(e) {
  const engine = engineOf(e);
  try {
    if (engine === 'mysql') return String(first(await q(e, 'SELECT CONNECTION_ID()')));
    if (engine === 'postgres') return String(first(await q(e, 'SELECT pg_backend_pid()')));
    // SQLite: a number in the connection's own temporary database, set before the transaction (its rollback keeps it).
    const mark = String(1 + Math.floor(Math.random() * 2e9));
    await q(e, `PRAGMA temp.user_version = ${mark}`);
    return mark;
  } catch {
    // Cannot be told (a server that will not say): not checked, rather than said lost.
    return UNMARKED;
  }
}

const UNMARKED = 'unmarked';

/** Is the connection still the one marked? */
async function stillMarked(e, mark) {
  if (mark === null || mark === undefined) return false;
  if (mark === UNMARKED) return true;
  const engine = engineOf(e);
  try {
    const now = first(await q(e, engine === 'mysql' ? 'SELECT CONNECTION_ID()' : engine === 'postgres' ? 'SELECT pg_backend_pid()' : 'PRAGMA temp.user_version'));
    return String(now) === String(mark);
  } catch (err) {
    // PostgreSQL refuses everything in a transaction that failed, until its end: it is still there.
    return /transaction is aborted/i.test(String((err && err.message) || err));
  }
}

/** The SQL tab, in any tab of Database explorer, with a transaction open on this saved database (one connection each). */
function txTabOn(entryId) {
  for (const w of workspaces.values()) for (const t of w.tabs) if (t.kind === 'query' && t.txOpen && (nodeOf(w, t.node) || {}).entry && nodeOf(w, t.node).entry.id === entryId) return t;
  return null;
}

/** Refused while an SQL tab has a transaction open on this database: a change now would join it (or end it). */
function noTransactionOn(e) {
  const t = txTabOn(e.id);
  if (t) throw new Error(`${t.label} in Database explorer has a transaction open on ${e.name}: Commit or Roll back there first`);
}

/** A table as a backup names it: PostgreSQL's outside public with its schema. */
const tableKey = (e, t) => (engineOf(e) === 'postgres' && t.schema && t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name);

// ── plugins/database/src/style.js ─────────────────────────────────────────────

// The look of the database tab.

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
.dbx-find button.dbx-ib { width: 30px; height: 30px; flex: none; border: 1px solid var(--fp-border); background: var(--fp-card); }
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
.dbx-main { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; container-name: dbxmain; }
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
.dbx-sql { flex: none; height: 210px; border: 0; border-bottom: 1px solid var(--fp-border); border-radius: 0; padding: 12px 14px; background: var(--fp-bg); color: var(--fp-text);
  font: 13px/1.7 'Fira Code', ui-monospace, monospace; font-variant-ligatures: none; outline: none; }
.dbx-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; color: var(--fp-text-2); text-align: center; }
.dbx-empty b { font-size: 15px; color: var(--fp-text); }
.dbx-danger { display: flex; flex-direction: column; gap: 0; margin-top: 8px; border: 1px solid color-mix(in srgb, var(--fp-error) 55%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--fp-error) 6%, transparent); overflow: hidden; }
.dbx-danger > .dbx-danger-title { display: flex; align-items: center; gap: 6px; padding: 8px 12px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-error); border-bottom: 1px solid color-mix(in srgb, var(--fp-error) 30%, transparent); }
.dbx-danger > .dbx-danger-row { display: flex; align-items: center; gap: 16px; padding: 10px 12px; }
.dbx-danger > .dbx-danger-row + .dbx-danger-row { border-top: 1px solid color-mix(in srgb, var(--fp-error) 18%, transparent); }
.dbx-danger-row > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dbx-danger-row b { font-weight: 600; }
.dbx-danger-row span { color: var(--fp-muted); font-size: 12px; }
.dbx-danger-row button { flex-shrink: 0; min-width: 130px; }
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
.dbx { position: relative; }
.dbx-lock { display: inline-flex; color: var(--fp-muted); flex: none; }
.dbx-foot details.dbx-menu > summary { height: 26px; padding: 0 8px; border: 0; background: transparent; color: var(--fp-text-2); font-size: 11.5px; font-weight: 400; }
.dbx-foot details.dbx-menu > summary:hover { background: var(--fp-hover); color: var(--fp-text); }
details.dbx-menu.dbx-up > div { top: auto; bottom: 32px; left: 0; right: auto; }
.dbx-split { flex: 1; min-height: 0; display: flex; }
.dbx-pane { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dbx-split > .dbx-pane:last-child { border-left: 1px solid var(--fp-border); }
.dbx-resbar { padding: 4px 12px; }
.dbx-snip { display: flex; align-items: center; }
.dbx-snip > button:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-snip > .dbx-ghost { width: 26px; flex: none; justify-content: center; }
.dbx-snip-new { display: flex; gap: 6px; padding: 6px 4px 2px; margin-top: 4px; border-top: 1px solid var(--fp-border); }
.dbx-snip-new input { flex: 1; min-width: 0; }
.dbx-quick { position: absolute; inset: 0; z-index: 40; display: flex; justify-content: center; align-items: flex-start; padding-top: 64px; background: rgba(0,0,0,.35); }
.dbx-qbox { width: min(560px, calc(100% - 32px)); max-height: 60%; display: flex; flex-direction: column; border-radius: 12px; border: 1px solid var(--fp-border); background: var(--fp-card); box-shadow: 0 18px 48px rgba(0,0,0,.45); overflow: hidden; }
.dbx-qhead { display: flex; gap: 6px; padding: 10px; border-bottom: 1px solid var(--fp-border); }
.dbx-qhead input { flex: 1; min-width: 0; }
.dbx-qlist { overflow: auto; padding: 6px; display: flex; flex-direction: column; }
.dbx-qi { flex: none; justify-content: flex-start; gap: 8px; height: 32px; border: 0; background: transparent; font-weight: 400; text-align: left; }
.dbx-qi:hover, .dbx-qi:focus-visible { background: var(--fp-hover); }
.dbx-qi span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-qi small { color: var(--fp-muted); font-size: 11px; }
/* Pages that scroll keep each part whole: never squeezed into a box of its own. */
.dbx-scroll > *, .dbx-over > * { flex-shrink: 0; }
/* Structure: columns and indexes on the left, the table at a glance on the right. */
.dbx-struct { flex: 1; min-height: 0; overflow: auto; padding: 16px; display: flex; gap: 16px; align-items: flex-start; }
.dbx-struct > .dbx-col { flex: 1; }
.dbx-struct > .dbx-col-side { flex: 0 0 320px; }
@container dbxmain (max-width: 1000px) { .dbx-struct { flex-direction: column; align-items: stretch; } .dbx-struct > .dbx-col-side { width: auto !important; flex: none !important; } .dbx-struct > .fp-resize { display: none; } }
.dbx-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.dbx-sec { border: 1px solid var(--fp-border); border-radius: 12px; background: var(--fp-card); min-width: 0; overflow: hidden; }
.dbx-sec-h { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 6px 8px 6px 14px; border-bottom: 1px solid var(--fp-border); }
.dbx-sec-h b { font-size: 13px; }
.dbx-count { font-size: 11px; color: var(--fp-muted); font-family: 'Fira Code', ui-monospace, monospace; }
.dbx-sec-f { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--fp-border); background: var(--fp-sunken); }
.dbx-sec-f input:not([type=checkbox]) { flex: 1; min-width: 0; }
.dbx-tw { overflow-x: auto; }
table.dbx-st { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.dbx-st th { text-align: left; padding: 7px 10px; font-size: 10.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); background: var(--fp-sunken); border-bottom: 1px solid var(--fp-border); white-space: nowrap; }
table.dbx-st td { padding: 6px 10px; border-bottom: 1px solid var(--fp-border); vertical-align: middle; }
table.dbx-st tbody tr:last-child td { border-bottom: 0; }
table.dbx-st tbody tr:hover td { background: var(--fp-hover); }
table.dbx-st code, .dbx-links code, .dbx-chips code { font: 11.5px 'Fira Code', ui-monospace, monospace; }
.dbx-n { width: 34px; color: var(--fp-muted); font: 11px 'Fira Code', ui-monospace, monospace; text-align: right; }
.dbx-cname { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dbx-cname b { font-weight: 600; }
.dbx-type { color: var(--fp-text-2); white-space: nowrap; }
.dbx-yes { color: var(--fp-text-2); }
.dbx-none { color: var(--fp-muted); }
.dbx-warn { color: var(--fp-warn); }
.dbx-extra { font-size: 11px; color: var(--fp-muted); margin-left: 4px; }
.dbx-acts { width: 1%; white-space: nowrap; text-align: right; }
/* The row's buttons stay in view when a narrow table scrolls sideways. */
table.dbx-st td.dbx-acts, table.dbx-st th:last-child { position: sticky; right: 0; z-index: 1; }
table.dbx-st td.dbx-acts { background: var(--fp-card); box-shadow: -8px 0 8px -8px rgba(0,0,0,.18); }
table.dbx-st tbody tr:hover td.dbx-acts { background: var(--fp-hover); }
tr.dbx-editrow td.dbx-acts { background: color-mix(in srgb, var(--fp-brand) 7%, var(--fp-card)) !important; }
.dbx-acts > button + button { margin-left: 4px; }
button.dbx-ib { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--fp-muted); justify-content: center; }
button.dbx-ib:hover { background: var(--fp-sunken); color: var(--fp-text); }
button.dbx-ib.bad:hover { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 10%, transparent); }
tr.dbx-editrow td { background: color-mix(in srgb, var(--fp-brand) 7%, transparent) !important; }
tr.dbx-editrow input:not([type=checkbox]) { width: 100%; min-width: 90px; height: 28px; }
.dbx-rel { display: inline-flex; align-items: center; gap: 2px; font-size: 11px; color: var(--fp-info); }
button.dbx-link { height: auto; padding: 0 2px; border: 0; background: transparent; color: var(--fp-info); font: 500 11.5px 'Fira Code', ui-monospace, monospace; }
button.dbx-link:hover { text-decoration: underline; background: transparent; }
.dbx-chips { display: flex; gap: 4px; flex-wrap: wrap; }
.dbx-chips code { padding: 1px 6px; border-radius: 5px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
details.dbx-def > summary { cursor: pointer; border-bottom: 0; }
details.dbx-def[open] > summary { border-bottom: 1px solid var(--fp-border); }
details.dbx-def .dbx-pre { margin: 12px 14px; max-height: 360px; }
.dbx-facts { display: grid; grid-template-columns: 1fr 1fr; }
.dbx-fact { display: flex; flex-direction: column; gap: 2px; padding: 10px 14px; min-width: 0; border-bottom: 1px solid var(--fp-border); }
.dbx-fact:nth-child(odd) { border-right: 1px solid var(--fp-border); }
.dbx-fact span { font-size: 11px; color: var(--fp-muted); }
.dbx-fact b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-rel-h { padding: 10px 14px 2px; font-size: 10.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); }
ul.dbx-links { list-style: none; margin: 0; padding: 4px 8px 10px; display: flex; flex-direction: column; }
ul.dbx-links li { display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 0 6px; border-radius: 6px; min-width: 0; }
ul.dbx-links li:hover { background: var(--fp-hover); }
.dbx-arrow { color: var(--fp-muted); }
.dbx-rel-note { padding: 8px 14px 10px; border-top: 1px solid var(--fp-border); font-size: 11px; color: var(--fp-muted); }
ul.dbx-links li > * { flex: none; }
ul.dbx-links button.dbx-link { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; }
code.dbx-def-v { display: inline-block; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }
@container dbxmain (max-width: 720px) { table.dbx-st .dbx-n { display: none; } code.dbx-def-v { max-width: 96px; } .dbx-struct { padding: 12px; } }
.dbx-stackbtn { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; }
.dbx-stackbtn button { justify-content: flex-start; }
.dbx-col .dbx-danger { margin-top: 0; }
/* The diagram: boxes (buttons) over a drawing of the lines. */
.dbx-dg { position: relative; flex-shrink: 0; }
svg.dbx-dg-lines { position: absolute; left: 0; top: 0; overflow: visible; }
svg.dbx-dg-lines path { fill: none; stroke: color-mix(in srgb, var(--fp-info) 65%, var(--fp-border)); stroke-width: 1.5; }
svg.dbx-dg-lines path.inf { stroke-dasharray: 5 4; stroke: var(--fp-border-2); }
.dbx-dg-box { position: absolute; border: 1px solid var(--fp-border-2); border-radius: 10px; background: var(--fp-card); box-shadow: 0 2px 6px rgba(0,0,0,.06); overflow: hidden; display: flex; flex-direction: column; }
.dbx-dg-box:hover { border-color: var(--fp-brand); }
.dbx-dg-head { flex: none; display: flex; align-items: center; gap: 6px; width: 100%; height: 32px; padding: 0 10px; border: 0; border-radius: 0; border-bottom: 1px solid var(--fp-border); background: var(--fp-sunken); font-weight: 600; font-size: 12.5px; justify-content: flex-start; text-align: left; }
button.dbx-dg-head:hover { background: var(--fp-selected); }
.dbx-dg-head span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-dg-head small { color: var(--fp-muted); font: 400 10.5px 'Fira Code', ui-monospace, monospace; }
.dbx-dg-row { height: 22px; padding: 0 10px; display: flex; align-items: center; font: 11.5px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-dg-row.key { color: var(--fp-text); font-weight: 600; }
.dbx-dg-row.key::before { content: '🔑'; font-size: 9px; margin-right: 5px; }
.dbx-dg-row.more { color: var(--fp-muted); font-style: italic; }
.dbx-dg-alone { display: flex; flex-wrap: wrap; gap: 6px; }
.dbx-dg-alone button { height: 26px; padding: 0 10px; font: 11.5px 'Fira Code', ui-monospace, monospace; }
li.dbx-rt code { font-weight: 600; }
.dbx-rt-mark { width: 22px; flex: none; color: var(--fp-muted); font-size: 11px; text-align: center; }
.dbx-rt-about { font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
li.dbx-rt-def { display: block !important; padding: 0 6px 8px !important; }
li.dbx-rt-def .dbx-pre { max-height: 300px; }
.dbx-ro { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--fp-border); background: var(--fp-card); }
.dbx-ro > span { flex: 1; color: var(--fp-muted); font-size: 12px; }
</style>`;

// ── plugins/database/src/tool-tabs.js ─────────────────────────────────────────

// Drawing the tool tabs: WordPress, staging, changes, backups, CSV, compare, users, activity, new table, quick open.

const table = (head, rows) => `<div class="fp-table-box"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}" class="fp-muted">None.</td></tr>`}</tbody></table></div>`;
const when = (secs) => {
  const d = new Date(secs * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

async function drawWordPress(ws, tab, production) {
  const n = nodeOf(ws, tab.node);
  const e = n.entry;
  const engine = engineOf(e);
  const list = await nodeTables(ws, n);
  const p = wpPrefixOf(list);
  if (!p) return `<div class="dbx-empty"><b>No WordPress here</b><span>This database has no WordPress tables.</span></div>`;
  const ref = (name) => tableRef(engine, { db: n.where, schema: n.where, name });
  const opt = async (name) => first(await q(e, `SELECT option_value FROM ${ref(p + 'options')} WHERE option_name = ?`, [name]).catch(() => []));
  const [siteurl, home, template, stylesheet, backup] = await Promise.all([opt('siteurl'), opt('home'), opt('template'), opt('stylesheet'), opt('_filepilot_active_plugins')]);
  const users = rowsOf(await q(e, `SELECT u.ID, u.user_login, u.user_email, m.meta_value FROM ${ref(p + 'users')} u LEFT JOIN ${ref(p + 'usermeta')} m ON m.user_id = u.ID AND m.meta_key = ? ORDER BY u.ID LIMIT 200`, [`${p}capabilities`], 200).catch(() => []));
  const themes = rowsOf(await q(e, `SELECT SUBSTRING(option_name, 12) FROM ${ref(p + 'options')} WHERE option_name LIKE 'theme\\_mods\\_%' ORDER BY 1`).catch(() => [])).map((x) => String(x[0]));
  const plugins = String((await opt('active_plugins')) || '');
  const active = (plugins.match(/s:\d+:"([^"]+)"/g) || []).map((x) => x.replace(/^s:\d+:"|"$/g, ''));
  const auto = tab.autoload || null;
  const role = (caps) => (String(caps || '').match(/"([a-z_]+)";b:1/) || [])[1] || '';
  const cleanups = wpCleanups(engine, p, ref).filter((c) => !c.needs || list.some((t) => t.name === p + c.needs));
  const counts = tab.counts || {};
  const ro = !!e.readOnly;
  const dis = ro ? 'disabled title="This database is read only"' : '';
  return `<div class="dbx-over">
    <div><div class="dbx-cap" style="padding:0">WordPress tools</div><h2>${esc(n.label)}</h2><span class="fp-muted">Tables start with ${esc(p)} · ${plural(list.length, 'table')}${production ? ' · production' : ''} · FilePilot backs the database up before each change.</span></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Globe')} The site's address</div>
      <div class="fp-row"><div class="fp-field" style="flex:1"><label for="wpsite">WordPress address (siteurl)</label><input id="wpsite" name="siteurl" value="${esc(siteurl || '')}"></div><div class="fp-field" style="flex:1"><label for="wphome">Site address (home)</label><input id="wphome" name="home" value="${esc(home || '')}"></div></div>
      <div class="fp-row">${btn('wp:address', 'Save the two addresses', `class="primary" ${dis}`)}${btn('wp:moved', 'The site moved: change it everywhere…', dis)}</div></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Users')} Users</div>
      ${table(['', 'Login', 'Email', 'Role', 'New password'], users.map((u) => `<tr><td class="fp-mono">${esc(u[0])}</td><td>${esc(u[1])}</td><td>${esc(u[2])}</td><td>${esc(role(u[3]))}</td><td><div class="fp-row" style="flex-wrap:nowrap"><input type="password" name="pw:${esc(u[0])}" placeholder="New password" autocomplete="new-password" style="min-width:140px">${btn(`wp:password:${u[0]}`, 'Set', dis)}</div></td></tr>`))}
      <details><summary>Add an administrator (when you are locked out)</summary><div class="fp-row" style="padding-top:8px"><input name="newlogin" placeholder="Login" style="flex:1"><input name="newemail" placeholder="Email" style="flex:1"><input type="password" name="newpw" placeholder="Password" autocomplete="new-password" style="flex:1">${btn('wp:admin', 'Add', `class="primary" ${dis}`)}</div></details>
      <span class="fp-hint">Passwords are stored as WordPress accepts them; WordPress makes them stronger at the next sign-in.</span></div>

    <div class="fp-card"><div class="fp-card-title">${icon('ShieldAlert')} Rescue a broken site</div>
      <div class="fp-between"><span>${plural(active.length, 'plugin')} on${backup ? ' · FilePilot turned plugins off earlier' : ''}</span><span class="fp-row">${active.length ? btn('wp:plugins-off', 'Turn all plugins off', `class="danger" data-confirm="Turn every plugin off? WordPress shows the site without them; turn them back on here." data-confirm-label="Turn off" ${dis}`) : ''}${backup ? btn('wp:plugins-on', 'Turn them back on', `class="primary" ${dis}`) : ''}</span></div>
      <div class="fp-between"><span>Theme: <b>${esc(stylesheet || '')}</b>${template && template !== stylesheet ? ` (child of ${esc(template)})` : ''}</span><span class="fp-row"><select name="theme" aria-label="Theme" style="width:auto">${themes.map((t) => `<option ${t === stylesheet ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${btn('wp:theme', 'Switch theme', dis)}</span></div>
      <span class="fp-hint">Themes listed are those this site has used. A child theme needs its parent: switch to the parent if the site stays blank.</span></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Sparkles')} Clean up</div>
      ${table(['What', 'How many', ''], cleanups.map((c) => `<tr><td>${esc(c.title)}</td><td class="num">${counts[c.id] === undefined ? '' : Number(counts[c.id]).toLocaleString('en')}</td><td>${btn(`wp:clean:${c.id}`, 'Clean', `${counts[c.id] ? '' : 'disabled'} data-confirm="Remove these for good? FilePilot backs the database up first." data-confirm-label="Clean" ${dis}`)}</td></tr>`))}
      <div class="fp-row">${btn('wp:count', `${icon('Search')} Count them`, 'class="primary"')}</div></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Gauge')} Speed</div>
      ${auto ? `<span>Loaded on every page: <b>${size(auto.total)}</b> in ${plural(auto.count, 'setting')}${auto.total > 900 * 1024 ? ' — over 900 KB slows the site down' : ''}.</span>${table(['Setting', 'Size', ''], auto.top.map((o) => `<tr><td class="fp-mono">${esc(o[0])}</td><td class="num">${size(Number(o[1]))}</td><td>${btn(`wp:noload:${o[0]}`, 'Stop loading it always', dis)}</td></tr>`))}` : ''}
      <div class="fp-row">${btn('wp:autoload', 'Show what loads on every page')}${engine === 'mysql' ? btn('wp:optimize', 'Optimize tables', `${dis} data-confirm="Optimize every table of this site? Each is rebuilt: on a large table the site may slow down for a while." data-confirm-label="Optimize"`) + btn('wp:repair', 'Repair tables', `${dis} data-confirm="Check and repair every table of this site?" data-confirm-label="Repair"`) : ''}</div>
      ${tab.maint ? `<pre class="dbx-pre">${esc(tab.maint)}</pre>` : ''}</div>
  </div>`;
}

/** The databases a site can be copied into: every other saved one of the same kind, here or on other servers. */
async function stagingTargets(ws, src) {
  const engine = engineOf(src.entry);
  const out = [];
  const seen = new Set([src.key]);
  for (const n of (ws.nodes || []).filter((x) => !x.error && engineOf(x.entry) === engine)) if (!seen.has(n.key)) (seen.add(n.key), out.push({ key: n.key, label: n.label, where: `${(await serverName(n.entry.via)) || n.entry.host || 'this computer'}` }));
  for (const e of (await entries()).filter((x) => engineOf(x) === engine && engine !== 'sqlite')) {
    if (!e.database) continue;
    const n = nodeFor(e, e.database);
    if (!seen.has(n.key)) (seen.add(n.key), out.push({ key: n.key, label: n.label, where: `${(e.via && (await serverName(e.via))) || e.host || 'directly'}` }));
  }
  return out;
}

async function drawStaging(ws, tab, production) {
  const src = nodeOf(ws, tab.node);
  const site = tab.site || (tab.site = await wpSite(src));
  if (!site.prefix) return '<div class="dbx-empty"><b>No WordPress here</b><span>This database has no WordPress tables to copy.</span></div>';
  const targets = await stagingTargets(ws, src);
  const pick = targets.length
    ? `<select name="target" data-action="staging-pick" aria-label="Copy into"><option value="">Choose the staging database…</option>${targets.map((t) => `<option value="${esc(t.key)}" ${t.key === tab.target ? 'selected' : ''}>${esc(t.label)} · ${esc(t.where)}</option>`).join('')}</select>`
    : '<span class="fp-muted">Save the staging database first (+ next to Databases, or Also on this server).</span>';
  const t = tab.targetSite;
  const note = !tab.target ? '' : !t ? '' : t.prefix && t.prefix !== site.prefix ? `<div class="fp-notice warn">Its WordPress tables start with ${esc(t.prefix)}, these with ${esc(site.prefix)}: set $table_prefix = '${esc(site.prefix)}' in the staging site's wp-config.php first.</div>` : t.prefix ? `<span class="fp-hint">It has a WordPress at ${esc(t.home || '?')}: its ${esc(site.prefix)} tables are replaced by these, and its address is kept.</span>` : '<span class="fp-hint">No WordPress there yet: give the address the staging site will have.</span>';
  const r = tab.result;
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Copy to staging</div><h2>${esc(src.label)}</h2><span class="fp-muted">${esc([site.home, `tables starting with ${site.prefix}`, production ? 'production' : ''].filter(Boolean).join(' · '))}</span></div>
    <div class="fp-card"><div class="fp-card-title">${icon('Layers')} Into</div>${pick}
      <div class="fp-field"><label for="tohome">The staging site's address</label><input id="tohome" name="tohome" value="${esc(tab.toHome || '')}" placeholder="https://staging.${esc(String(site.home || 'example.com').replace(/^https?:\/\//, ''))}"></div>${note}
      <label class="fp-check"><input type="checkbox" name="hide" ${tab.hide !== false ? 'checked' : ''}> Ask search engines not to index the staging site</label>
      <ol class="fp-hint" style="margin:0;padding-left:18px"><li>The staging database is backed up first (Backups FilePilot made can put it back).</li><li>This site's tables are copied into it, replacing tables with the same names.</li><li>The address is put right everywhere, also inside saved settings and page builders' data.</li></ol>
      <div class="fp-row">${btn('staging-run', `${icon('Layers')} Copy to staging`, `class="danger" ${tab.target ? '' : 'disabled'}`)}</div></div>
    ${r ? notice({ kind: r.failed ? 'warn' : 'ok', text: `Copied ${plural(r.tables, 'table')} into ${r.into}${r.failed ? ` (${r.failed} statements failed)` : ''}; ${r.from} became ${r.to} in ${plural(r.replaced, 'place')}${r.hidden ? '; search engines are asked to stay away' : ''}.${r.multisite ? ' A multisite: also set DOMAIN_CURRENT_SITE (and PATH_CURRENT_SITE) in the staging site’s wp-config.php to its own address.' : ''}` }) : ''}</div>`;
}

async function drawChanges(ws) {
  const list = ws.changes || [];
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Saved changes</div><h2>Undo what was saved</h2><span class="fp-muted">The changes saved from the grids of this tab, newest first (the last 100). Undo writes the old values back.</span></div>
    ${table(['When', 'Table', 'Change', ''], list.map((c, i) => `<tr><td class="fp-muted">${esc(when(c.at))}</td><td class="fp-mono">${esc(c.table)}</td><td>${esc(c.summary)}</td><td>${c.undone ? '<span class="fp-muted">undone</span>' : btn(`undo:${i}`, 'Undo', 'data-confirm="Write the old values back?" data-confirm-label="Undo"')}</td></tr>`))}</div>`;
}

async function drawBackups(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const shots = await FilePilotAPI.db.snapshots(snapName(n)).catch(() => []);
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Backups FilePilot made</div><h2>${esc(n.label)}</h2><span class="fp-muted">Before imports, find and replace, clean-ups and bulk deletes, FilePilot backs the database up by itself (the newest 20 are kept, on this computer).</span></div>
    <label class="fp-check"><input type="checkbox" name="autoBackup" data-action="auto-backup" ${ws.autoBackup !== false ? 'checked' : ''}> Back up by itself before risky changes</label>
    <div class="fp-row">${btn('backup-now', `${icon('Archive')} Back up now`, 'class="primary"')}</div>
    ${table(['Made', 'Before', 'Size', ''], shots.map((s) => `<tr><td>${esc(when(s.made))}</td><td>${esc(s.label)}</td><td class="num">${size(s.size)}</td><td>${btn(`restore:${s.file}`, 'Restore', n.entry.readOnly ? 'disabled' : '')}</td></tr>`))}</div>`;
}

function drawCsv(ws, tab) {
  const c = tab.csv;
  if (!c) return `<div class="dbx-empty"><b>Import rows from a CSV file</b><span>Excel and Sheets save CSV: File → Save as / Download → CSV.</span>${btn('csv-pick', 'Choose a CSV file', 'class="primary"')}</div>`;
  const cols = tab.tableCols || [];
  const maps = c.columns
    .map((name, i) => `<tr><td class="fp-mono">${esc(name)}</td><td><select name="map:${i}" aria-label="Column for ${esc(name)}"><option value="">(leave out)</option>${cols.map((t) => `<option ${tab.map[i] === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td><td class="fp-muted fp-truncate">${esc((c.rows[0] || [])[i] ?? '')}</td></tr>`)
    .join('');
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Import into ${esc(tab.target)}</div><h2>${esc(c.name)}</h2><span class="fp-muted">${plural(c.rows.length, 'row')} · match each of its columns to the table's</span></div>
    ${table(['In the file', 'Into the column', 'First row'], [maps])}
    <label class="fp-check"><input type="checkbox" name="skipKnown" ${tab.skipKnown !== false ? 'checked' : ''}> Leave out rows whose key is already there</label>
    <div class="fp-row">${btn('csv-run', `Import ${plural(c.rows.length, 'row')}`, 'class="primary"')}${btn('csv-pick', 'Another file')}</div>${tab.result ? notice(tab.result) : ''}</div>`;
}

function drawCompare(ws, tab) {
  const others = (ws.nodes || []).filter((x) => !x.error && x.key !== tab.node && engineOf(x.entry) === engineOf(nodeOf(ws, tab.node).entry));
  const pick = `<select name="other" aria-label="Compare with">${others.map((x) => `<option value="${esc(x.key)}" ${x.key === tab.other ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`;
  const head = `<div><div class="dbx-cap" style="padding:0">Compare and copy</div><h2>${esc(nodeOf(ws, tab.node).label)}</h2></div>`;
  if (!others.length) return `<div class="dbx-over">${head}<span class="fp-muted">Open another database of the same kind in this tab (Also on this server, or + next to Databases) to compare with it or copy into it.</span></div>`;
  const res = tab.diff || [];
  const label = { 'only-a': 'only here', 'only-b': 'only there', columns: 'columns differ', rows: 'row counts differ', same: 'the same' };
  return `<div class="dbx-over">${head}
    <div class="fp-row"><span>With</span>${pick}${btn('compare-run', `${icon('GitCompareArrows')} Compare`, 'class="primary"')}${btn('copy-to', 'Copy this database into it…', 'class="danger"')}${btn('copy-from', 'Copy it into this one…', 'class="danger"')}</div>
    ${tab.diff ? table(['Table', 'Difference', 'Here', 'There'], res.filter((d) => d.kind !== 'same' || tab.showSame).map((d) => `<tr><td class="fp-mono">${esc(d.table)}</td><td>${esc(label[d.kind])}${(d.diffs || []).map((x) => `<div class="fp-muted fp-mono" style="font-size:11px">${esc(x.column)}: ${esc(x.a || '—')} → ${esc(x.b || '—')}</div>`).join('')}</td><td class="num">${d.rowsA ?? ''}</td><td class="num">${d.rowsB ?? ''}</td></tr>`)) : ''}
    ${tab.diff ? `<span class="fp-muted">${plural(res.filter((d) => d.kind === 'same').length, 'table')} the same.</span>` : ''}</div>`;
}

async function drawUsers(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const e = n.entry;
  const engine = engineOf(e);
  if (engine === 'sqlite') return `<div class="dbx-empty"><b>SQLite has no users</b></div>`;
  let rows = [];
  let problem = null;
  try {
    rows = engine === 'mysql' ? rowsOf(await q(e, 'SELECT User, Host FROM mysql.user ORDER BY User, Host')) : rowsOf(await q(e, 'SELECT rolname, CASE WHEN rolcanlogin THEN \'login\' ELSE \'role\' END FROM pg_roles WHERE rolname NOT LIKE \'pg\\_%\' ORDER BY 1'));
  } catch (err) {
    problem = 'This login may not see the server’s users (usual on shared hosting): manage them in your host’s panel.';
  }
  const grants = tab.grants ? `<pre class="dbx-pre">${esc(tab.grants)}</pre>` : '';
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Users and permissions</div><h2>${esc(info(e) || engineLabel(e))}</h2></div>
    ${problem ? `<div class="fp-notice warn">${esc(problem)}</div>` : table(['User', engine === 'mysql' ? 'From' : 'Kind', ''], rows.map((r) => `<tr><td class="fp-mono">${esc(r[0])}</td><td class="fp-mono">${esc(r[1])}</td><td><span class="fp-row">${btn(`grants:${r[0]}@${r[1]}`, 'Permissions')}${btn(`dropuser:${r[0]}@${r[1]}`, 'Remove', `class="danger" data-confirm="Remove the user ${esc(r[0])}?" data-confirm-label="Remove"`)}</span></td></tr>`))}
    ${grants}
    <div class="fp-card"><div class="fp-card-title">Add a user</div><div class="fp-row"><input name="uname" placeholder="Name" style="flex:1">${engine === 'mysql' ? '<input name="uhost" value="localhost" placeholder="From (host)" style="width:140px">' : ''}<input type="password" name="upw" placeholder="Password" autocomplete="new-password" style="flex:1">
      <select name="uaccess" aria-label="Access"><option value="all">Everything in ${esc(n.where || 'this database')}</option><option value="read">Read only in ${esc(n.where || 'this database')}</option></select>${btn('adduser', 'Add', 'class="primary"')}</div></div></div>`;
}

const info = (e) => (opened.get(e.id) ? opened.get(e.id).info.server : '');

async function drawActivity(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const e = n.entry;
  const engine = engineOf(e);
  if (engine === 'sqlite') return `<div class="dbx-empty"><b>A SQLite file runs nothing by itself</b></div>`;
  const r = engine === 'mysql' ? await q(e, 'SHOW FULL PROCESSLIST').catch(() => []) : await q(e, "SELECT pid, usename, datname, state, now() - query_start, query FROM pg_stat_activity WHERE pid <> pg_backend_pid() ORDER BY query_start").catch(() => []);
  const rows = rowsOf(r);
  const upSecs = engine === 'mysql' ? Number((rowsOf(await q(e, "SHOW GLOBAL STATUS LIKE 'Uptime'").catch(() => []))[0] || [])[1]) : 0;
  const body =
    engine === 'mysql'
      ? rows.filter((x) => String(x[4]) !== 'Daemon').map((x) => `<tr><td class="fp-mono">${esc(x[0])}</td><td>${esc(x[1])}</td><td>${esc(x[3] || '')}</td><td>${esc(x[4])}</td><td class="num">${esc(x[5])} s</td><td class="fp-mono fp-truncate" style="max-width:420px" title="${esc(x[7] || '')}">${esc(x[7] || '')}</td><td>${String(x[4]) === 'Query' && !/PROCESSLIST/i.test(String(x[7] || '')) ? btn(`kill:${x[0]}`, 'Stop', 'class="danger" data-confirm="Stop this query?" data-confirm-label="Stop"') : ''}</td></tr>`)
      : rows.map((x) => `<tr><td class="fp-mono">${esc(x[0])}</td><td>${esc(x[1])}</td><td>${esc(x[2] || '')}</td><td>${esc(x[3] || '')}</td><td class="num">${esc(String(x[4] || '').replace(/\.\d+$/, ''))}</td><td class="fp-mono fp-truncate" style="max-width:420px" title="${esc(x[5] || '')}">${esc(x[5] || '')}</td><td>${x[3] === 'active' ? btn(`kill:${x[0]}`, 'Stop', 'class="danger" data-confirm="Stop this query?" data-confirm-label="Stop"') : ''}</td></tr>`);
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Running now</div><h2>${esc(info(e) || engineLabel(e))}</h2><span class="fp-muted">${upSecs ? `Up ${Math.floor(upSecs / 86400)} days · ` : ''}${plural(rows.length, 'connection')} this login can see</span></div>
    <div class="fp-row">${btn('activity', `${icon('RefreshCw')} Read again`)}</div>
    ${table(['Id', 'User', 'Database', 'Doing', 'For', 'Query', ''], body)}</div>`;
}

function drawNewTable(ws, tab) {
  const engine = engineOf(nodeOf(ws, tab.node).entry);
  const types = COMMON_TYPES[engine] || [];
  // What was typed stays when the tab is drawn again (Show the SQL).
  const f = tab.form || {};
  const val = (k, dflt) => esc(f[k] !== undefined ? f[k] : dflt);
  const on = (k, dflt) => ((f[k] !== undefined ? f[k] === true : dflt) ? 'checked' : '');
  const count = Math.max(6, Number(tab.cols) || 6);
  const rows = Array.from({ length: count }, (_, i) => `<tr><td><input name="c${i}name" placeholder="${i === 0 ? 'id' : ''}" value="${val(`c${i}name`, i === 0 ? 'id' : '')}"></td><td><input name="c${i}type" list="dbx-types" value="${val(`c${i}type`, i === 0 ? (engine === 'postgres' ? 'bigint' : engine === 'sqlite' ? 'INTEGER' : 'bigint unsigned') : '')}"></td><td><input type="checkbox" name="c${i}null" ${on(`c${i}null`, i !== 0)} aria-label="May be empty"></td><td><input name="c${i}def" placeholder="(none)" value="${val(`c${i}def`, '')}"></td></tr>`).join('');
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">New table</div><h2>in ${esc(nodeOf(ws, tab.node).label)}</h2></div>
    <div class="fp-field" style="max-width:360px"><label for="tname">Name</label><input id="tname" name="tname" placeholder="my_table" value="${val('tname', '')}"></div>
    <datalist id="dbx-types">${types.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    ${table(['Column', 'Type', 'May be empty', 'Default'], [rows])}
    <div class="fp-row">${btn('newtable-more', '+ More columns', 'class="dbx-ghost"')}</div>
    <label class="fp-check"><input type="checkbox" name="autoId" ${on('autoId', true)}> The first column is the key, numbered by itself</label>
    <div class="fp-row">${btn('newtable-preview', 'Show the SQL')}${btn('newtable-run', 'Create the table', 'class="primary"')}</div>${tab.sqlPreview ? `<pre class="dbx-pre">${esc(tab.sqlPreview)}</pre>` : ''}</div>`;
}

/** Ctrl+P: the tables of the databases in this tab, to open by typing part of a name (FilePilot filters as you type). */
async function drawQuick(ws) {
  const items = [];
  const nodes = (ws.nodes || []).filter((x) => !x.error).slice(0, 40);
  await nodesTables(ws, nodes);
  for (const n of nodes) {
    (await nodeTables(ws, n)).forEach((t, i) =>
      items.push(`<button class="dbx-qi" data-action="qopen:${esc(n.key)}#${i}" data-filter-item="quick" data-filter-text="${esc(`${n.label} ${t.name}`)}"><span class="dbx-ti" aria-hidden="true">${t.type === 'view' ? '◫' : '▦'}</span><span>${esc(t.name)}</span><small>${esc(n.label)}</small></button>`),
    );
  }
  return `<div class="dbx-quick" role="dialog" aria-label="Open a table"><div class="dbx-qbox">
    <div class="dbx-qhead"><input type="search" name="qtables" value="${esc(ws.quickText || '')}" placeholder="Open a table: type part of its name, then Enter" data-filter="quick" data-submit="quick-open" data-autofocus aria-label="Table name">${btn('quick', '×', 'class="dbx-ghost" aria-label="Close" title="Close (Ctrl+P)"')}</div>
    <div class="dbx-qlist">${items.slice(0, 600).join('')}<span class="fp-muted" data-filter-empty="quick" style="padding:10px">No table by that name.</span></div></div></div>`;
}

/** The first table of the tab whose database and name hold every word typed (an exact name first). */
function quickPick(ws, text) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const all = [];
  for (const n of (ws.nodes || []).filter((x) => !x.error)) (ws.tables[n.key] || []).forEach((t) => all.push({ n, t, hay: `${n.label} ${t.name}`.toLowerCase() }));
  return all.find((x) => x.t.name.toLowerCase() === words.join(' ')) || all.find((x) => words.every((w) => x.hay.includes(w))) || null;
}

/** The WordPress of a tool tab's database. */
async function wpOf(ws, tab) {
  const n = nodeOf(ws, tab.node);
  if (!n || n.error) throw new Error('That database is not open now');
  const e = n.entry;
  const engine = engineOf(e);
  const list = await nodeTables(ws, n);
  const p = wpPrefixOf(list);
  if (!p) throw new Error('This database has no WordPress tables');
  return { n, e, engine, p, list, ref: (name) => tableRef(engine, { db: n.where, schema: n.where, name }) };
}

/** What loads on every page of the site: options WordPress loads always. */
async function readAutoload(e, options) {
  const on = "('yes', 'on', 'auto', 'auto-on')";
  const tot = rowsOf(await q(e, `SELECT COUNT(*), COALESCE(SUM(LENGTH(option_value)), 0) FROM ${options} WHERE autoload IN ${on}`))[0] || [0, 0];
  const top = rowsOf(await q(e, `SELECT option_name, LENGTH(option_value) FROM ${options} WHERE autoload IN ${on} ORDER BY 2 DESC LIMIT 15`));
  return { count: Number(tot[0]), total: Number(tot[1]), top: top.map((r) => [String(r[0]), Number(r[1])]) };
}

const writable = (n) => {
  if (n && n.entry && n.entry.readOnly) throw new Error('This database is open read only: turn Read only off in its overview to change it');
};

/** The New table form's values, kept to draw it again. */
const tableForm = (values) => Object.fromEntries(Object.entries(values).filter(([k]) => /^(tname|autoId|c\d+(name|type|null|def))$/.test(k)));

/** Text as a MySQL quoted string, by the session's sql_mode (account names and passwords take no other form of value). */
async function mysqlQuoted(e, text) {
  const mode = String(first(await q(e, 'SELECT @@SESSION.sql_mode').catch(() => [])) || '');
  const s = String(text);
  return `'${(/NO_BACKSLASH_ESCAPES/i.test(mode) ? s : s.replace(/\\/g, '\\\\')).replace(/'/g, "''")}'`;
}

// ── plugins/database/src/side-panel.js ────────────────────────────────────────

// The side panel: saved databases, adding one, the ones found on a server.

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
    <div class="fp-row">${btn(e ? 'save-entry' : 'add-save', e ? 'Save' : 'Save and open', 'class="primary"')}${btn(e ? 'edit-cancel-entry' : 'add-cancel', 'Cancel')}</div></div>`;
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

/** The sites' databases on a saved SSH server not saved yet, read from their settings files. */
async function findSiteDbs(server) {
  const files = await FilePilotAPI.db.findConfigs(server);
  const have = await entries();
  const out = [];
  for (const f of files) {
    const found = parseSiteConfig(f.path.split('/').pop(), f.text);
    if (!found || found.engine === 'sqlite' || !found.database) continue;
    const host = isLocalHost(found.host) ? '127.0.0.1' : found.host;
    const known = have.some((x) => x.via === server && (x.database || '') === found.database && (x.user || '') === found.user) || out.some((x) => x.found.database === found.database && x.found.user === found.user);
    if (!known) out.push({ path: f.path, found: { ...found, host } });
  }
  return out;
}

/** Save a database found on a server, with its own login. */
async function saveFound(server, f) {
  const name = await serverName(server);
  return addEntry({ name: `${f.found.database} (${name})`, engine: f.found.engine, via: server, host: f.found.host, port: f.found.port || null, user: f.found.user, database: f.found.database, tls: 'prefer', prefix: f.found.prefix || '', from: f.path }, f.found.password);
}

/** The side panel's form, the database it edits (null: a new one), what the last scan found. */
let editing = null;
let sideFound = null;

const SIDE_STYLE = `<style>
.dbs { display: flex; flex-direction: column; gap: 14px; }
.dbs-top { display: flex; gap: 6px; }
.dbs-top > button:first-child { flex: 1; }
.dbs-top > button.dbs-ib { width: 34px; padding: 0; justify-content: center; flex: none; }
.dbs-cap { display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-muted); padding: 0 2px; }
.dbs-cap span { font-family: 'Fira Code', ui-monospace, monospace; letter-spacing: 0; }
.dbs-here { border: 1px solid color-mix(in srgb, var(--fp-brand) 35%, var(--fp-border)); background: color-mix(in srgb, var(--fp-brand) 5%, var(--fp-card)); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.dbs-here-h { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dbs-here-h b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.dbs-here p { margin: 0; font-size: 11.5px; color: var(--fp-text-2); line-height: 1.45; }
.dbs-here > button { width: 100%; }
.dbs-here .dbs-group button.dbs-ib { width: 28px; }
.dbs-here .dbs-group button.dbs-open { width: auto; }
.dbs-here > button.dbs-here-open { height: auto; min-height: 30px; padding: 2px 4px; margin: -2px -4px 0; width: calc(100% + 8px); border: 0; background: transparent; justify-content: flex-start; text-align: left; }
.dbs-here > button.dbs-here-open:hover { background: color-mix(in srgb, var(--fp-brand) 10%, transparent); }
.dbs-here-h small { font-size: 10.5px; color: var(--fp-muted); font-weight: 400; white-space: nowrap; }
.dbs-found { display: flex; flex-direction: column; gap: 4px; }
.dbs-found > div { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; background: var(--fp-card); border: 1px solid var(--fp-border); min-width: 0; }
.dbs-found > div > span { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbs-found b { font: 600 12px 'Fira Code', ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-found small { font-size: 10.5px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-here .dbs-found button { width: auto; height: 26px; padding: 0 10px; flex: none; }
.dbs-group { border: 1px solid var(--fp-border); border-radius: 12px; background: var(--fp-card); overflow: hidden; }
.dbs-gh { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 6px 8px 6px 12px; border: 0; border-radius: 0; background: var(--fp-sunken); border-bottom: 1px solid var(--fp-border); justify-content: flex-start; text-align: left; }
.dbs-gh:hover { background: var(--fp-hover); }
.dbs-gh > span { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
.dbs-gh b { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-gh small { font-size: 10.5px; color: var(--fp-muted); font-weight: 400; }
.dbs-row { display: flex; align-items: center; gap: 2px; padding-right: 4px; min-width: 0; }
.dbs-row + .dbs-row { border-top: 1px solid var(--fp-border); }
.dbs-row:hover { background: var(--fp-hover); }
.dbs-row > button.dbs-open { flex: 1; min-width: 0; height: auto; min-height: 38px; padding: 6px 6px 6px 12px; border: 0; background: transparent; justify-content: flex-start; gap: 9px; text-align: left; font-weight: 400; }
.dbs-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--fp-brand); }
.dbs-dot.pg { background: var(--fp-info); }
.dbs-dot.lite { background: var(--fp-warn); }
.dbs-name { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbs-name b { font: 500 12px 'Fira Code', ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-name small { font-size: 10.5px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.dbs-ib { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--fp-muted); justify-content: center; flex: none; }
button.dbs-ib:hover { background: var(--fp-sunken); color: var(--fp-text); }
button.dbs-ib.bad:hover { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 10%, transparent); }
.dbs-empty { border: 1px dashed var(--fp-border-2); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 10px; font-size: 12px; color: var(--fp-text-2); }
.dbs-empty b { color: var(--fp-text); font-size: 13px; }
.dbs-here button.dbx-ghost { height: 28px; border: 0; background: transparent; color: var(--fp-text-2); font-weight: 500; }
.dbs-here button.dbx-ghost:hover { background: var(--fp-hover); color: var(--fp-text); }
.dbs-empty ol { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; line-height: 1.45; }
</style>`;

const dotClass = (e) => (e.engine === 'sqlite' ? 'lite' : e.engine === 'postgres' ? 'pg' : '');

FilePilotAPI.registerPanel('databases', {
  title: 'Databases',
  icon: 'Database',
  async render(ctx) {
    const list = await entries();
    const servers = await serversList();
    const serverOf = (id) => servers.find((s) => s.id === id) || null;
    const here = ctx && ctx.connection && serverOf(ctx.connection.id) ? ctx.connection : null;
    const top = `<div class="dbs-top">${btn('add', `${icon('Plus')} Add a database`, 'class="primary"')}${btn('pick-sqlite', icon('FileCode'), 'class="dbs-ib" aria-label="Open a SQLite file" data-tip="Open a SQLite file"')}</div>`;

    // A form instead of the list: add one, or change a saved one.
    if (editing) {
      const e = editing === 'new' ? null : list.find((x) => x.id === editing);
      return `${SIDE_STYLE}<div class="dbs">${notice(sideNote)}${await entryForm(e, adding && adding.via)}</div>`;
    }

    const row = (e) => {
      const info = opened.get(e.id) ? opened.get(e.id).info : null;
      const sub = e.engine === 'sqlite' ? (e.connection ? `on ${(serverOf(e.connection) || {}).name || 'a server'}` : String(e.file || '').replace(/[\\/][^\\/]*$/, '')) : `${info ? info.server : engineLabel(e)}${e.via ? '' : e.host ? ` · ${e.host}` : ''}`;
      const title = e.engine === 'sqlite' ? String(e.file || e.name).split(/[\\/]/).pop() : e.database || e.name;
      return `<div class="dbs-row">${btn(`open:${e.id}`, `<span class="dbs-dot ${dotClass(e)}"></span><span class="dbs-name"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${e.readOnly ? icon('Lock') : ''}`, `class="dbs-open" title="Open ${esc(e.name)}"`)}
        ${e.engine === 'sqlite' ? '' : btn(`edit:${e.id}`, icon('Settings2'), `class="dbs-ib" aria-label="Settings of ${esc(e.name)}" data-tip="Settings"`)}
        ${btn(`forget:${e.id}`, icon('Trash2'), `class="dbs-ib bad" aria-label="Remove ${esc(e.name)}" data-tip="Remove from the list" data-confirm="Remove ${esc(e.name)} from Database explorer? The database itself stays as it is." data-confirm-label="Remove"`)}</div>`;
    };
    const group = (key, head, es) => `<div class="dbs-group">${head}${es.map(row).join('')}</div>`;

    // Saved: each server with its databases, then those reached directly, then SQLite files.
    const byServer = new Map();
    for (const e of list.filter((x) => x.via)) byServer.set(e.via, [...(byServer.get(e.via) || []), e]);
    const groups = [];
    const serverGroup = (via, es) => {
      const s = serverOf(via);
      return group(via, btn(`open-server:${via}`, `${icon('Server')}<span><b>${esc(s ? s.name : 'A saved server')}</b><small>${plural(es.length, 'database')} · through SSH</small></span>${s && s.production ? '<span class="fp-badge warn">prod</span>' : ''}${icon('ArrowUpRight')}`, `class="dbs-gh" title="Open its databases in a tab"`), es);
    };
    for (const [via, es] of byServer) if (!here || via !== here.id) groups.push(serverGroup(via, es));
    const direct = list.filter((x) => !x.via && x.engine !== 'sqlite');
    if (direct.length) groups.push(group('direct', `<div class="dbs-gh">${icon('Globe')}<span><b>Reached directly</b><small>From this computer</small></span></div>`, direct));
    const lite = list.filter((x) => x.engine === 'sqlite');
    if (lite.length) groups.push(group('sqlite', `<div class="dbs-gh">${icon('FileCode')}<span><b>SQLite files</b><small>${plural(lite.length, 'file')}</small></span></div>`, lite));

    // The server in front: one clear next step for it.
    let hereCard = '';
    if (here) {
      const mine = byServer.get(here.id) || [];
      const found = sideFound && sideFound.server === here.id ? sideFound.items : null;
      const foundList = found === null ? '' : found.length ? `<div class="dbs-found">${found.map((f, i) => `<div><span><b>${esc(f.found.database)}</b><small>${esc(f.found.kind)} · ${esc(f.path.replace(/^\/home\/[^/]+\//, '~/'))}</small></span>${btn(`found-open:${i}`, 'Open')}</div>`).join('')}</div>` : '<p>No other sites’ settings files with a database (wp-config.php, .env, configuration.php) in its home folder.</p>';
      const headInner = `${icon('Server')}<b>${esc(here.name)}</b>${here.production ? '<span class="fp-badge warn">prod</span>' : ''}`;
      hereCard = `<div class="dbs-cap">This server</div><div class="dbs-here">${mine.length ? btn(`open-server:${here.id}`, `${headInner}<small>${plural(mine.length, 'database')}</small>${icon('ArrowUpRight')}`, 'class="dbs-here-h dbs-here-open" title="Open its databases in a tab"') : `<div class="dbs-here-h">${headInner}</div>`}
        ${mine.length ? `<div class="dbs-group">${mine.map(row).join('')}</div>` : '<p>Its sites’ databases open through its SSH connection: nothing to set up on the server.</p>'}
        ${btn('scan-here', `${icon('Search')} ${mine.length ? 'Find more sites’ databases' : 'Find its sites’ databases'}`, mine.length ? '' : 'class="primary"')}
        ${foundList}
        ${btn('add-here', 'Add one by hand', 'class="dbx-ghost"')}</div>`;
    }

    const empty = `<div class="dbs-empty"><b>No databases yet</b><ol>
      <li>Right-click a site’s <span class="fp-mono">wp-config.php</span> or <span class="fp-mono">.env</span> → <b>Open this site’s database</b>.</li>
      <li>Or <b>Add a database</b> by hand: through a saved SSH server, or directly.</li>
      <li>Or open a <b>SQLite file</b> on this computer.</li></ol></div>`;

    return `${SIDE_STYLE}<div class="dbs">${notice(sideNote)}${top}${hereCard}
      ${groups.length ? `<div class="dbs-cap">${here ? 'Other saved' : 'Saved'} <span>${list.filter((x) => !here || x.via !== here.id).length}</span></div>${groups.join('')}` : list.length || here ? '' : empty}</div>`;
  },
  async onAction(action, values, ctx) {
    sideNote = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    try {
      if (verb === 'add') ((editing = 'new'), (adding = {}));
      else if (verb === 'add-here') ((editing = 'new'), (adding = { via: ctx && ctx.connection ? ctx.connection.id : null, host: '127.0.0.1' }));
      else if (verb === 'add-cancel' || verb === 'edit-cancel-entry') ((editing = null), (adding = null));
      else if (verb === 'add-save') {
        const f = readForm(values);
        if (!f.name) f.name = f.database || f.host || 'Database';
        if (!f.via && !f.host) throw new Error('Give the address of the database server, or reach it through a saved server');
        const e = await addEntry(f, String(values.password || ''));
        editing = null;
        adding = null;
        // Saved again with what was typed now: its old connection closed, unless an SQL tab holds a transaction on it.
        if (!txTabOn(e.id)) await letGo(e.id);
        await openTab(ctx, e);
      } else if (verb === 'edit') {
        editing = arg;
        adding = null;
      } else if (verb === 'save-entry') {
        const e = (await entries()).find((x) => x.id === editing);
        if (!e) throw new Error('That database is not saved anymore');
        noTransactionOn(e);
        const f = readForm(values);
        if (!f.via && !f.host) throw new Error('Give the address of the database server, or reach it through a saved server');
        Object.assign(e, f, { name: f.name || e.name });
        // An empty password keeps the saved one.
        if (String(values.password || '')) await FilePilotAPI.saveSecret(`pw-${e.id}`, String(values.password));
        await store();
        await letGo(e.id);
        for (const w of workspaces.values()) w.nodes = null;
        editing = null;
        sideNote = { kind: 'ok', text: `Saved the settings of ${e.name}.` };
      } else if (verb === 'pick-sqlite') {
        const file = await FilePilotAPI.db.pickFile();
        if (!file) return false;
        const e = await addEntry({ name: file.path.split(/[\\/]/).pop(), engine: 'sqlite', file: file.path, connection: null });
        await openTab(ctx, e);
      } else if (verb === 'open') {
        const e = (await entries()).find((x) => x.id === arg);
        if (e) await openTab(ctx, e, true);
      } else if (verb === 'open-server') {
        const e = (await entries()).find((x) => x.via === arg);
        if (e) await openTab(ctx, e);
      } else if (verb === 'scan-here') {
        const server = ctx && ctx.connection && ctx.connection.id;
        if (!server) throw new Error('Open an SSH server first');
        const items = await findSiteDbs(server);
        sideFound = { server, items };
      } else if (verb === 'found-open') {
        const f = sideFound && sideFound.items[Number(arg)];
        if (!f) return true;
        const e = await saveFound(sideFound.server, f);
        sideFound.items = sideFound.items.filter((x) => x !== f);
        for (const w of workspaces.values()) w.nodes = null;
        await openTab(ctx, e, true);
      } else if (verb === 'forget') {
        const e = (await entries()).find((x) => x.id === arg);
        if (e) {
          noTransactionOn(e);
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
async function openTab(ctx, e, focus = false) {
  if (!ctx || typeof ctx.openTab !== 'function') throw new Error('Open it from the Databases panel');
  const t = tabFor(e, await serverName(e.via));
  if (focus) wsOf(wsKey(t.state)).focus = e.id;
  await ctx.openTab('browser', t);
}

function tabFor(e, server) {
  return e.via ? { title: `${server} · databases`, state: { server: e.via } } : { title: e.name, state: { db: e.id } };
}

// ── plugins/database/src/browser.js ───────────────────────────────────────────

// The database tab: its databases and tables on the left, its tabs, the overview.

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
  // Opened from the side panel on one database: show that one.
  if (ws.focus) {
    const fn = (ws.nodes || []).find((x) => x.entry.id === ws.focus && !x.error);
    if (fn) {
      ws.current = fn.key;
      ws.expanded[fn.key] = true;
      const front = ws.tabs.find((t) => t.id === ws.active);
      if (front && front.node !== fn.key) ws.active = null;
    }
    ws.focus = null;
  }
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
      <span class="dbx-chev">${n.error ? '' : open ? '▾' : '▸'}</span><span class="dbx-dot"></span><span class="dbx-name">${esc(n.label)}</span>${n.entry.readOnly ? `<span class="dbx-lock" title="Read only">${icon('Lock')}</span>` : ''}<span class="dbx-count">${open && !n.error ? `${tbls.length}` : ''}</span></button>`;
    if (n.error) tree += `<div class="dbx-err">${esc(n.error)} ${btn(`retry:${n.entry.id}`, 'Try again', 'class="dbx-ghost"')}</div>`;
    // Very many tables (a WordPress multisite, Magento): the first ones drawn on each click, the rest when asked
    // (Find a table and Ctrl+P still reach every one).
    const shown = ws.allTables && ws.allTables[n.key] ? tbls.length : Math.min(tbls.length, TREE_MAX);
    for (let i = 0; i < shown; i++) {
      const t = tbls[i];
      const on = ws.active === `${n.key}#${t.name}`;
      tree += `<button class="dbx-t${on ? ' on' : ''}" data-action="open:${esc(n.key)}#${i}" data-filter-item="tables" data-filter-text="${esc(`${n.label} ${t.name}`)}" title="${esc(`${n.label}.${t.name}`)}"><span class="dbx-ti" aria-hidden="true">${t.type === 'view' ? '◫' : '▦'}</span><span>${esc(prefix ? t.name.slice(prefix.length) : t.name)}</span><span class="dbx-num">${shortCount(t.rows)}</span></button>`;
    }
    if (shown < tbls.length) tree += btn(`all-tables:${n.key}`, `Show all ${tbls.length.toLocaleString('en')} tables`, 'class="dbx-ghost" style="margin-left:22px"');
  }
  const pins = (ws.pinned || [])
    .map((p) => {
      const at = p.lastIndexOf('#');
      const n = nodeOf(ws, p.slice(0, at));
      const list = n && ws.tables[n.key];
      const i = list ? list.findIndex((t) => t.name === p.slice(at + 1)) : -1;
      return n && i >= 0 ? `<button class="dbx-t${ws.active === p ? ' on' : ''}" data-action="open:${esc(n.key)}#${i}" title="${esc(`${n.label}.${list[i].name}`)}"><span class="dbx-ti" aria-hidden="true" style="color:var(--fp-brand)">★</span><span>${esc(list[i].name)}</span><span class="dbx-num">${esc(n.label.length > 14 ? '' : n.label)}</span></button>` : '';
    })
    .join('');
  if (pins) tree = `<div class="dbx-cap">Pinned</div>${pins}<div class="dbx-cap" style="display:flex;align-items:center">Databases<span style="flex:1"></span>${btn('tool:add', '+', 'class="dbx-ghost" style="width:auto;height:22px;padding:0 8px" title="Add a database" aria-label="Add a database"')}</div>${tree}`;
  let found = '';
  if (server) {
    if (ws.found === null) found = `<div class="dbx-cap">Also on this server</div>${btn('scan', `${icon('Search')} Look for other sites’ databases`, 'class="dbx-ghost" style="justify-content:flex-start"')}`;
    else if (ws.found.length) {
      found = `<div class="dbx-cap">Also on this server</div>${ws.found
        .map((f, i) => `<div class="dbx-found"><span><b>${esc(f.found.database || f.found.file || '?')}</b><small title="${esc(f.path)}">${esc(f.found.kind)} · ${esc(f.path)}</small></span>${btn(`found:${i}`, 'Open', `title="Use the login in ${esc(f.path)}"`)}</div>`)
        .join('')}<span class="fp-muted" style="font-size:11px;padding:4px 6px">Found in the sites’ settings files. Each has its own login.</span>`;
    } else found = `<div class="dbx-cap">Also on this server</div><span class="fp-muted" style="font-size:11.5px;padding:2px 6px">No other sites’ databases found.</span>`;
  }
  const side = `<div class="dbx-side" data-resize="tables" data-resize-min="200" data-resize-max="560" data-resize-label="Width of the table list">
    <div class="dbx-head"><span class="dbx-badge" aria-hidden="true">${esc(initials(serverLabel))}</span><span class="dbx-head-text"><b>${esc(serverLabel)}</b><span>${esc(info ? `${info.server}${info.tunnel ? ' · through SSH' : ''}` : 'Not connected')}</span></span>${production ? '<span class="fp-badge warn">prod</span>' : ''}${btn('refresh-all', icon('RefreshCw'), 'class="dbx-ghost" title="Read again" aria-label="Read again"')}</div>
    <div class="dbx-find"><input type="search" placeholder="Find a table" data-filter="tables" aria-label="Find a table">${btn('quick', icon('Search'), 'class="dbx-ib" data-shortcut="ctrl+p" aria-label="Open a table (Ctrl+P)" data-tip="Open a table · Ctrl+P"')}${btn('new-query', '+ SQL', 'title="New SQL tab"')}</div>
    <div class="dbx-tree">${pins ? '' : `<div class="dbx-cap" style="display:flex;align-items:center">Databases<span style="flex:1"></span>${btn('tool:add', '+', 'class="dbx-ghost" style="width:auto;height:22px;padding:0 8px" title="Add a database" aria-label="Add a database"')}</div>`}${tree || '<span class="fp-muted" style="padding:4px 6px">None yet.</span>'}${found}</div>
    <div class="dbx-foot">${btn('tool:backup', 'Back up')}${btn('tool:import', 'Import', production ? 'data-confirm="This is a production server. Import a file into it?"' : '')}<details class="dbx-menu dbx-up"><summary>Tools</summary><div>${TOOL_MENU.map(([a, l]) => btn(`tool:${a}`, l)).join('')}</div></details></div>
  </div>`;

  // Right: the tabs.
  const tabs = ws.tabs
    .map((t) => {
      const n = nodeOf(ws, t.node);
      const other = n && ws.nodes.filter((x) => !x.error).length > 1 ? `${n.label} › ` : '';
      const label = t.kind === 'table' ? `${other}${t.table.name}` : t.label;
      const ic = t.kind === 'table' ? (t.table.type === 'view' ? '◫' : '▦') : t.kind === 'query' ? '⌘' : TAB_MARKS[t.kind] || '⚙';
      return `<div class="dbx-tab${ws.active === t.id ? ' on' : ''}"><button role="tab" aria-selected="${ws.active === t.id}" data-action="tab:${esc(t.id)}" title="${esc(label)}"><span aria-hidden="true" style="color:var(--fp-muted)">${ic}</span> <span>${esc(label)}</span></button><button class="dbx-x" data-action="close:${esc(t.id)}" aria-label="Close ${esc(label)}"${t.txOpen ? ' data-confirm="Its transaction is still open. Close the tab and roll it back (nothing it changed is kept)?" data-confirm-label="Roll back and close"' : ''}>×</button></div>`;
    })
    .join('');
  const tab = ws.tabs.find((t) => t.id === ws.active) || null;
  let main = '';
  let grids = {};
  let code = {};
  try {
    if (!tab) main = await drawOverview(ws, production);
    else if (tab.kind === 'table') ({ main, grids } = await drawTableTab(ws, tab, production));
    else if (tab.kind === 'query') ({ main, grids, code } = await drawQueryTab(ws, tab, production));
    else if (tab.kind === 'replace') main = drawReplaceTab(ws, tab, production);
    else if (tab.kind === 'add') main = `<div class="dbx-scroll">${await entryForm(null, server)}</div>`;
    else if (tab.kind === 'wp') main = `<div class="dbx-scroll">${await drawWordPress(ws, tab, production)}</div>`;
    else if (tab.kind === 'diagram') main = await drawDiagram(ws, tab);
    else if (tab.kind === 'routines') main = await drawRoutines(ws, tab);
    else if (tab.kind === 'staging') main = `<div class="dbx-scroll">${await drawStaging(ws, tab, production)}</div>`;
    else if (tab.kind === 'changes') main = `<div class="dbx-scroll">${await drawChanges(ws)}</div>`;
    else if (tab.kind === 'backups') main = `<div class="dbx-scroll">${await drawBackups(ws, tab)}</div>`;
    else if (tab.kind === 'csv') main = `<div class="dbx-scroll">${drawCsv(ws, tab)}</div>`;
    else if (tab.kind === 'compare') main = `<div class="dbx-scroll">${drawCompare(ws, tab)}</div>`;
    else if (tab.kind === 'users') main = `<div class="dbx-scroll">${await drawUsers(ws, tab)}</div>`;
    else if (tab.kind === 'activity') main = `<div class="dbx-scroll">${await drawActivity(ws, tab)}</div>`;
    else if (tab.kind === 'newtable') main = `<div class="dbx-scroll">${drawNewTable(ws, tab)}</div>`;
    // A second table beside the first, each its own grid.
    if (tab && tab.kind === 'table' && tab.beside && tab.view === 'data') {
      const other = ws.tabs.find((t) => t.id === tab.beside && t.kind === 'table');
      if (other) {
        const b = await drawTableTab(ws, other, production, 'beside');
        main = `<div class="dbx-split"><div class="dbx-pane" data-resize="beside" data-resize-min="240" data-resize-label="Width of the first table">${main}</div><div class="dbx-pane">${b.main}</div></div>`;
        grids = { ...grids, ...b.grids };
      } else tab.beside = null;
    }
  } catch (err) {
    main = `<div class="dbx-empty"><b>Could not show it</b><span>${esc(err.message || err)}</span>${btn('reload-tab', 'Try again')}</div>`;
  }
  const quick = ws.quick ? await drawQuick(ws) : '';
  const html = `${STYLE}<div class="fp-fill"><div class="dbx">${side}<div class="dbx-main"><div class="dbx-tabs" role="tablist" aria-label="Open tables and queries">${tabs}${btn('new-query', '+', 'class="dbx-plus" aria-label="New SQL tab" title="New SQL tab"')}</div>${ws.note ? `<div class="dbx-note">${notice(ws.note)}</div>` : ''}<div class="dbx-body">${main}</div></div>${quick}</div></div>`;
  return { html: production ? guardProduction(html) : html, grids, code };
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
      ${wpPrefixOf(list) ? act('tool:wp', `${icon('Globe')} WordPress tools`, 'Address, users, rescue, clean-up') + act('tool:staging', `${icon('Layers')} Copy to staging`, 'This site into another database, its address put right') : ''}
      ${act('tool:backups', `${icon('History')} Backups FilePilot made`, 'Restore one made before a change')}
      ${act('tool:diagram', `${icon('Waypoints')} Diagram`, 'Its tables and how they link')}
      ${n.entry.readOnly ? '' : act('tool:newtable', `${icon('Plus')} New table`, 'Columns, types and a key')}
    </div>
    <div class="dbx-ro"><label class="fp-check"><input type="checkbox" data-action="readonly" ${n.entry.readOnly ? 'checked' : ''}> Read only</label><span>${n.entry.readOnly ? 'The server refuses any change to it in this tab, and FilePilot offers none.' : 'For a look without risk: the server itself then refuses changes.'}</span></div>
    ${big.length ? `<div class="dbx-cap" style="padding:0">Largest tables</div><div class="dbx-bars">${big
      .map((t) => {
        const i = list.indexOf(t);
        const v = t.size || t.rows || 0;
        return `<div class="dbx-barrow">${btn(`open:${n.key}#${i}`, esc(prefix ? t.name.slice(prefix.length) : t.name), `title="${esc(t.name)}"`)}<span class="dbx-track"><i style="width:${Math.max(2, Math.round((v / top) * 100))}%"></i></span><span>${t.size ? size(t.size) : shortCount(t.rows)}</span></div>`;
      })
      .join('')}</div>` : ''}
  </div>`;
}

// ── plugins/database/src/wp-actions.js ────────────────────────────────────────

// What the WordPress tab's buttons do.

async function wpAction(ws, tab, arg, values, say) {
  if (!tab || tab.kind !== 'wp') return;
  const { n, e, engine, p, list, ref } = await wpOf(ws, tab);
  const sub = arg.split(':')[0];
  const rest = arg.slice(sub.length + 1);
  const options = ref(`${p}options`);
  const opt = async (name) => first(await q(e, `SELECT option_value FROM ${options} WHERE option_name = ?`, [name]));
  if (!['count', 'autoload', 'moved'].includes(sub)) {
    writable(n);
    if (engine !== 'mysql') throw new Error('WordPress tools change MySQL and MariaDB databases');
  }
  switch (sub) {
    case 'address': {
      const site = String(values.siteurl || '').trim().replace(/\/+$/, '');
      const home = String(values.home || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/\S+$/i.test(site) || !/^https?:\/\/\S+$/i.test(home)) throw new Error('Both addresses start with http:// or https://');
      await backupFirst(ws, n.key, 'before changing the site address', [`${p}options`]);
      await runTogether(e, [
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'siteurl'`, params: [site] },
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'home'`, params: [home] },
      ]);
      say('ok', 'Saved the two addresses. Links inside posts still have the old one: “The site moved” changes those too.');
      return;
    }
    case 'moved': {
      const old = String((await opt('home')) || '');
      const now = String(values.home || '').trim().replace(/\/+$/, '');
      toolTab(ws, 'replace', n.key, `Find and replace · ${n.label}`);
      const rt = ws.tabs.find((t) => t.id === `replace:${n.key}`);
      Object.assign(rt, { find: old, repl: now && now !== old ? now : '', onlyPrefix: true, report: null });
      say('info', now && now !== old ? 'Check the old and new address, press Count first, then Replace.' : 'Write the new address under “Replace with”, press Count first, then Replace.');
      return;
    }
    case 'password': {
      const pw = String(values[`pw:${rest}`] || '');
      if (pw.length < 8) throw new Error('Give a password of 8 characters or more');
      await backupFirst(ws, n.key, 'before setting a password', [`${p}users`]);
      // WordPress takes an MD5 hash and stores a stronger one at the next sign-in.
      const r = await q(e, `UPDATE ${ref(`${p}users`)} SET user_pass = MD5(?), user_activation_key = '' WHERE ID = ?`, [pw, Number(rest)]);
      say(r[0] && r[0].rowsAffected ? 'ok' : 'warn', r[0] && r[0].rowsAffected ? `Set the password of user ${rest}.` : 'That user is not there anymore.');
      return;
    }
    case 'admin': {
      const login = String(values.newlogin || '').trim();
      const email = String(values.newemail || '').trim();
      const pw = String(values.newpw || '');
      if (!/^[A-Za-z0-9_.@-]{3,60}$/.test(login)) throw new Error('A login of 3 to 60 letters, digits and _ . @ -');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Give an email address');
      if (pw.length < 8) throw new Error('Give a password of 8 characters or more');
      if (Number(first(await q(e, `SELECT COUNT(*) FROM ${ref(`${p}users`)} WHERE user_login = ? OR user_email = ?`, [login, email])))) throw new Error('A user with that login or email is there already: set its password above');
      await backupFirst(ws, n.key, 'before adding an administrator', [`${p}users`, `${p}usermeta`]);
      const nice = login.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      try {
        await q(
          e,
          `START TRANSACTION;
INSERT INTO ${ref(`${p}users`)} (user_login, user_pass, user_nicename, user_email, user_url, user_registered, user_activation_key, user_status, display_name) VALUES (?, MD5(?), ?, ?, '', UTC_TIMESTAMP(), '', 0, ?);
SET @fp_user = LAST_INSERT_ID();
INSERT INTO ${ref(`${p}usermeta`)} (user_id, meta_key, meta_value) VALUES (@fp_user, ?, ?);
INSERT INTO ${ref(`${p}usermeta`)} (user_id, meta_key, meta_value) VALUES (@fp_user, ?, '10');
COMMIT;`,
          [login, pw, nice, email, login, `${p}capabilities`, WP_ADMIN_CAPS, `${p}user_level`],
        );
      } catch (err) {
        await q(e, 'ROLLBACK').catch(() => {});
        throw err;
      }
      say('ok', `Added the administrator ${login}: sign in at ${String((await opt('siteurl')) || '').replace(/\/+$/, '')}/wp-login.php.`);
      return;
    }
    case 'plugins-off': {
      const cur = String((await opt('active_plugins')) || '');
      if (!cur || cur === 'a:0:{}') throw new Error('No plugin is on');
      await backupFirst(ws, n.key, 'before turning plugins off', [`${p}options`]);
      await runTogether(e, [
        { sql: `DELETE FROM ${options} WHERE option_name = '_filepilot_active_plugins'`, params: [] },
        { sql: `INSERT INTO ${options} (option_name, option_value, autoload) VALUES ('_filepilot_active_plugins', ?, 'no')`, params: [cur] },
        { sql: `UPDATE ${options} SET option_value = 'a:0:{}' WHERE option_name = 'active_plugins'`, params: [] },
      ]);
      say('ok', 'Turned every plugin off. Turn them back on here once the site works.');
      return;
    }
    case 'plugins-on': {
      let kept = await opt('_filepilot_active_plugins');
      if (!kept) throw new Error('FilePilot has no list of plugins to turn back on');
      // Plugins turned on since (in WordPress) stay on as well.
      const a = unserialize(String(kept));
      const b = unserialize(String((await opt('active_plugins')) || 'a:0:{}'));
      if (a && b && a.t === 'a' && b.t === 'a' && [...a.items, ...b.items].every(([, v]) => v.t === 's')) {
        const names = [...new Set([...a.items, ...b.items].map(([, v]) => v.v))];
        kept = serialize({ t: 'a', items: names.map((v, i) => [{ t: 'i', v: String(i) }, { t: 's', v }]) });
      }
      await runTogether(e, [
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'active_plugins'`, params: [String(kept)] },
        { sql: `DELETE FROM ${options} WHERE option_name = '_filepilot_active_plugins'`, params: [] },
      ]);
      say('ok', 'Turned the plugins back on.');
      return;
    }
    case 'theme': {
      const theme = String(values.theme || '');
      if (!/^[A-Za-z0-9_.-]+$/.test(theme)) throw new Error('Choose a theme');
      await backupFirst(ws, n.key, 'before switching the theme', [`${p}options`]);
      await runTogether(e, [
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'template'`, params: [theme] },
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'stylesheet'`, params: [theme] },
      ]);
      say('ok', `Switched the theme to ${theme}.`);
      return;
    }
    case 'count':
    case 'clean': {
      const cleanups = wpCleanups(engine, p, ref).filter((c) => !c.needs || list.some((t) => t.name === p + c.needs));
      tab.counts = tab.counts || {};
      if (sub === 'clean') {
        const c = cleanups.find((x) => x.id === rest);
        if (!c) return;
        await backupFirst(ws, n.key, `before removing ${c.title.toLowerCase()}`);
        const res = await runTogether(e, c.run.map((sql) => ({ sql, params: [] })));
        tab.counts[c.id] = 0;
        say('ok', `${c.title}: removed ${plural(res.reduce((a, r) => a + ((r && r.rowsAffected) || 0), 0), 'row')}.`);
        ws.tables = {};
        return;
      }
      for (const c of cleanups) tab.counts[c.id] = Number(first(await q(e, c.count).catch(() => []))) || 0;
      return;
    }
    case 'autoload':
      tab.autoload = await readAutoload(e, options);
      return;
    case 'noload':
      await backupFirst(ws, n.key, `before ${rest} stops loading always`, [`${p}options`]);
      await q(e, `UPDATE ${options} SET autoload = 'no' WHERE option_name = ?`, [rest]);
      tab.autoload = await readAutoload(e, options);
      say('ok', `${rest} loads only when WordPress asks for it now.`);
      return;
    case 'optimize':
    case 'repair': {
      const mine = list.filter((t) => t.type === 'table' && t.name.startsWith(p));
      if (!mine.length) return;
      const r = await q(e, `${sub === 'optimize' ? 'OPTIMIZE' : 'REPAIR'} TABLE ${mine.map((t) => tableRef(engine, t)).join(', ')}`, null, 2000);
      tab.maint = rowsOf(r).map((x) => `${String(x[0]).split('.').pop()}: ${x[3]}`).join('\n');
      ws.tables = {};
      return;
    }
    default:
  }
}

// ── plugins/database/src/actions.js ───────────────────────────────────────────

// What the tool tabs' buttons do.

/** Every other action of the server tab: the tool tabs, the structure, quick open. */
async function moreActions(ws, tab, verb, arg, values, { say, curNode, list }) {
  const reloadAll = () => {
    ws.tables = {};
    ws.words = {};
    ws.descs = {};
    ws.choiceCache = {};
    for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.rels = null), (t.into = null), (t.loads += 1));
  };
  switch (verb) {
    // ── Quick open, pins, a table beside another, links between rows
    case 'quick':
      ws.quick = !ws.quick;
      ws.quickText = '';
      return true;
    case 'qopen':
    case 'quick-open': {
      let hit = null;
      if (verb === 'qopen') {
        const n = nodeOf(ws, arg.slice(0, arg.lastIndexOf('#')));
        const t = n && (ws.tables[n.key] || [])[Number(arg.slice(arg.lastIndexOf('#') + 1))];
        if (t) hit = { n, t };
      } else hit = quickPick(ws, ws.quickText);
      if (!hit) {
        if (verb === 'quick-open') say('info', 'No table by that name.');
        return true;
      }
      openTableTab(ws, hit.n, hit.t);
      ws.quick = false;
      ws.quickText = '';
      return true;
    }
    case 'pin': {
      if (!tab || tab.kind !== 'table') return true;
      const key = `${tab.node}#${tab.table.name}`;
      const pins = ws.pinned || [];
      ws.pinned = pins.includes(key) ? pins.filter((x) => x !== key) : [key, ...pins].slice(0, 30);
      return true;
    }
    case 'beside':
      if (tab && tab.kind === 'table' && ws.tabs.some((x) => x.id === arg && x.kind === 'table')) ((tab.beside = arg), (tab.view = 'data'));
      return true;
    case 'beside-close': {
      const front = ws.tabs.find((t) => t.id === ws.active);
      if (front) front.beside = null;
      return true;
    }
    case 'grid-ref': {
      if (!tab || tab.kind !== 'table') return true;
      const rel = (tab.rels || {})[String(values.name)];
      if (!rel) return true;
      const n = nodeOf(ws, tab.node);
      const t = (await nodeTables(ws, n)).find((x) => x.name === rel.table);
      if (!t) throw new Error(`${rel.table} is not in this database`);
      openTableTab(ws, n, t);
      const to = ws.tabs.find((x) => x.id === ws.active);
      Object.assign(to, { filters: [{ column: rel.column, value: String(values.value) }], search: '', page: 0, view: 'data', loads: (to.loads || 0) + 1 });
      return true;
    }
    case 'readonly': {
      const n = curNode();
      if (!n) return true;
      // The connection is opened again, which would end a transaction on it.
      noTransactionOn(n.entry);
      n.entry.readOnly = !n.entry.readOnly;
      await store();
      // The server holds the session to it: open it again.
      await letGo(n.entry.id);
      ws.nodes = null;
      reloadAll();
      say(n.entry.readOnly ? 'ok' : 'warn', n.entry.readOnly ? `${n.entry.name} is open read only: the server refuses any change.` : `${n.entry.name} can be changed again.`);
      return true;
    }

    // ── Structure: columns and indexes
    case 'col-add':
      if (tab && tab.kind === 'table') tab.colForm = { index: null, name: '', type: '', def: '', nullable: true };
      return true;
    case 'col-edit': {
      const c = tab && tab.desc && tab.desc.columns[Number(arg)];
      if (c) tab.colForm = { index: Number(arg), name: c.name, type: c.type, def: c.def === null || c.def === undefined ? '' : String(c.def), nullable: !!c.nullable };
      return true;
    }
    case 'col-cancel':
      if (tab) tab.colForm = null;
      return true;
    case 'col-save': {
      if (!tab || tab.kind !== 'table' || !tab.colForm) return true;
      const n = nodeOf(ws, tab.node);
      writable(n);
      const e = n.entry;
      const engine = engineOf(e);
      const d = tab.desc || (tab.desc = await describe(e, tab.table));
      const old = tab.colForm.index === null ? null : d.columns[tab.colForm.index];
      // A generated column's formula is not in this form: changing it here would drop the formula.
      if (old && old.generated) throw new Error(`${old.name} is worked out by the database (a generated column): change it with SQL, e.g. Definition in an SQL tab`);
      // Kept as typed, should it fail.
      tab.colForm = { ...tab.colForm, name: String(values.cname || '').trim(), type: String(values.ctype || '').trim(), def: String(values.cdef ?? ''), nullable: values.cnull === true || values.cnull === 'true' };
      const stmts = alterColumnSql(engine, tableRef(engine, tab.table), old, tab.colForm, old ? columnLine(d.create, old.name) : '');
      if (stmts.length) {
        if (old) await backupFirst(ws, tab.node, `before changing ${old.name} of ${tab.table.name}`, [tableKey(e, tab.table)]);
        if (engine === 'postgres') await runTogether(e, stmts.map((sql) => ({ sql, params: [] })));
        else for (const sql of stmts) await q(e, sql);
      }
      say('ok', old ? `Changed the column ${tab.colForm.name}.` : `Added the column ${tab.colForm.name}.`);
      tab.colForm = null;
      reloadAll();
      return true;
    }
    case 'col-drop': {
      if (!tab || tab.kind !== 'table') return true;
      const n = nodeOf(ws, tab.node);
      writable(n);
      const e = n.entry;
      const engine = engineOf(e);
      const c = (tab.desc || (tab.desc = await describe(e, tab.table))).columns[Number(arg)];
      if (!c) return true;
      if (tab.desc.columns.length < 2) throw new Error('A table keeps one column at least: delete the table instead');
      await backupFirst(ws, tab.node, `before removing ${c.name} of ${tab.table.name}`, [tableKey(e, tab.table)]);
      await q(e, `ALTER TABLE ${tableRef(engine, tab.table)} DROP COLUMN ${qi(engine, c.name)}`);
      say('ok', `Removed the column ${c.name}.`);
      reloadAll();
      return true;
    }
    case 'index-add': {
      if (!tab || tab.kind !== 'table') return true;
      const n = nodeOf(ws, tab.node);
      writable(n);
      const e = n.entry;
      const engine = engineOf(e);
      const d = tab.desc || (tab.desc = await describe(e, tab.table));
      const cols = String(values.ixcols || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (!cols.length) throw new Error('Name the columns to index, e.g. email or last_name, first_name');
      for (const c of cols) if (!d.columns.some((x) => x.name === c)) throw new Error(`${tab.table.name} has no column named ${c}`);
      const unique = values.ixunique === true || values.ixunique === 'true';
      const name = `${unique ? 'uq' : 'idx'}_${tab.table.name}_${cols.join('_')}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 60);
      // PostgreSQL, a big table: CONCURRENTLY, so it takes writes while the index is built (slower, and a failed one is
      // left invalid, so not for small tables). Not inside a transaction: none is open here.
      const concurrently = engine === 'postgres' && tab.table.rows !== null && tab.table.rows > 10000;
      await q(e, `CREATE ${unique ? 'UNIQUE ' : ''}INDEX ${concurrently ? 'CONCURRENTLY ' : ''}${qi(engine, name)} ON ${tableRef(engine, tab.table)} (${cols.map((c) => qi(engine, c)).join(', ')})`);
      say('ok', `Added the index ${name}.`);
      tab.desc = null;
      return true;
    }
    case 'index-drop': {
      if (!tab || tab.kind !== 'table') return true;
      const n = nodeOf(ws, tab.node);
      writable(n);
      const e = n.entry;
      const engine = engineOf(e);
      const sql = engine === 'mysql' ? `DROP INDEX ${qi(engine, arg)} ON ${tableRef(engine, tab.table)}` : engine === 'postgres' ? `DROP INDEX ${qi(engine, tab.table.schema || 'public')}.${qi(engine, arg)}` : `DROP INDEX ${qi(engine, arg)}`;
      await q(e, sql);
      say('ok', `Removed the index ${arg}.`);
      tab.desc = null;
      return true;
    }

    // ── New table
    case 'newtable-more':
      if (tab && tab.kind === 'newtable') ((tab.form = tableForm(values)), (tab.cols = Math.max(6, Number(tab.cols) || 6) + 4));
      return true;
    case 'newtable-preview':
    case 'newtable-run': {
      if (!tab || tab.kind !== 'newtable') return true;
      tab.form = tableForm(values);
      const n = nodeOf(ws, tab.node);
      const e = n.entry;
      const engine = engineOf(e);
      const name = String(values.tname || '').trim();
      if (!name) throw new Error('Give the table a name');
      if (name.length > 63) throw new Error('A table name of 63 characters at most');
      const cols = [];
      for (let i = 0; i < Math.max(6, Number(tab.cols) || 6); i++) cols.push({ name: String(values[`c${i}name`] || '').trim(), type: String(values[`c${i}type`] || '').trim(), nullable: values[`c${i}null`] === true || values[`c${i}null`] === 'true', def: String(values[`c${i}def`] ?? '') });
      const sql = createTableSql(engine, tableRef(engine, { db: n.where, schema: n.where || 'public', name }), cols, values.autoId === true || values.autoId === 'true', serverOf(e).atLeast(10));
      tab.sqlPreview = `${sql};`;
      if (verb === 'newtable-preview') return true;
      writable(n);
      await q(e, sql);
      ws.tabs = ws.tabs.filter((x) => x !== tab);
      reloadAll();
      const t = (await nodeTables(ws, n)).find((x) => x.name === name);
      if (t) openTableTab(ws, n, t);
      else ws.active = (ws.tabs[0] || {}).id || null;
      say('ok', `Made the table ${name}.`);
      return true;
    }

    // ── Import a CSV file into a table
    case 'csv-open': {
      if (!tab || tab.kind !== 'table') return true;
      writable(nodeOf(ws, tab.node));
      const id = `csv:${tab.id}`;
      if (!ws.tabs.some((x) => x.id === id)) ws.tabs.push({ id, kind: 'csv', label: `Import CSV · ${tab.table.name}`, node: tab.node, table: tab.table, target: tab.table.name, csv: null, map: [], skipKnown: true, result: null });
      ws.active = id;
      return true;
    }
    case 'csv-pick': {
      if (!tab || tab.kind !== 'csv') return true;
      const r = await FilePilotAPI.db.readTable();
      if (!r) return true;
      if (!r.rows.length) throw new Error(`${r.name} has no rows under its first line (the column names)`);
      const d = await describe(nodeOf(ws, tab.node).entry, tab.table);
      tab.tableCols = d.columns.filter((c) => !c.generated).map((c) => c.name);
      tab.nullable = Object.fromEntries(d.columns.map((c) => [c.name, !!c.nullable]));
      tab.csv = r;
      tab.map = matchColumns(r.columns, tab.tableCols);
      tab.result = null;
      return true;
    }
    case 'csv-run': {
      if (!tab || tab.kind !== 'csv' || !tab.csv) return true;
      const n = nodeOf(ws, tab.node);
      writable(n);
      const engine = engineOf(n.entry);
      const c = tab.csv;
      tab.map = c.columns.map((_, i) => String(values[`map:${i}`] ?? tab.map[i] ?? '') || null);
      if (typeof values.skipKnown === 'boolean') tab.skipKnown = values.skipKnown;
      if (engine === 'postgres' && tab.skipKnown !== false && !serverOf(n.entry).atLeast(9, 5)) throw new Error('Leaving out rows already there needs PostgreSQL 9.5 or later: untick it, or import into an empty table');
      const stmts = csvInserts(engine, tableRef(engine, tab.table), c.rows, tab.map, tab.nullable || {}, tab.skipKnown !== false);
      await backupFirst(ws, tab.node, `before importing ${c.name}`, [tableKey(n.entry, tab.table)]);
      const BATCH = 500;
      let added = 0;
      let done = 0;
      try {
        for (; done < stmts.length; done += BATCH) {
          // 500 rows a round trip, as five INSERTs of 100.
          const res = await runTogether(n.entry, groupInserts(stmts.slice(done, done + BATCH)));
          added += res.reduce((a, r) => a + Math.max(0, (r && r.rowsAffected) || 0), 0);
        }
        const skipped = stmts.length - added;
        tab.result = { kind: 'ok', text: `Imported ${plural(added, 'row')} into ${tab.target}${skipped ? `; left out ${plural(skipped, 'row')} whose key was there already` : ''}.` };
      } catch (err) {
        tab.result = { kind: 'error', text: `Rows ${done + 1}–${Math.min(done + BATCH, stmts.length)} were not imported: ${(err && err.message) || err}. ${added ? `The ${plural(added, 'row')} before them were; Backups can put the table back.` : 'Nothing was imported.'}` };
      }
      reloadAll();
      return true;
    }

    // ── Undo, backups
    case 'undo': {
      const ch = (ws.changes || [])[Number(arg)];
      if (!ch || ch.undone) return true;
      const n = nodeOf(ws, ch.node);
      if (!n || n.error) throw new Error('That database is not open in this tab now');
      writable(n);
      const stmts = undoStatements(engineOf(n.entry), ch);
      if (!stmts.length) throw new Error('This change cannot be undone here');
      // Not over what someone changed since: the row must read as it did once saved.
      if (ch.after && (ch.kind === 'update' || ch.kind === 'insert')) {
        const cols = Object.keys(ch.after);
        const now = await rowNow(n.entry, ch.ref, ch.key, cols);
        if (!now.found) throw new Error('That row is not there anymore: nothing was changed');
        const moved = cols.filter((c) => whole(ch.after[c]) && whole(now.values[c]) && JSON.stringify(now.values[c]) !== JSON.stringify(ch.after[c]));
        if (moved.length) throw new Error(`${moved.join(', ')} changed since it was saved (${moved.map((c) => `now ${cellText(now.values[c]).text.slice(0, 40)}`).join('; ')}), and an undo would overwrite that: nothing was changed. Change it by hand if the old value is still wanted.`);
      }
      const res = await runTogether(n.entry, stmts);
      ch.undone = true;
      for (const t of ws.tabs) if (t.kind === 'table' && t.node === ch.node && t.table.name === ch.table) t.loads += 1;
      if (res.some((r) => r && r.rowsAffected === 0)) say('warn', 'The row is not as it was saved anymore: nothing was changed.');
      else say('ok', `Undone: ${ch.summary}.`);
      return true;
    }
    case 'backup-now': {
      const n = nodeOf(ws, tab && tab.node) || curNode();
      if (!n) return true;
      const s = await snapshotNode(n, 'made by hand');
      say('ok', `Backed ${n.label} up (${size(s.size)}).`);
      return true;
    }
    case 'restore': {
      const n = nodeOf(ws, tab && tab.node);
      if (!n) return true;
      writable(n);
      // What it is now, so the restore can be undone too.
      await backupFirst(ws, n.key, 'before restoring a backup');
      const o = await connect(n.entry);
      if (engineOf(n.entry) === 'mysql' && n.where) await q(n.entry, `USE ${qi('mysql', n.where)}`);
      const r = await FilePilotAPI.db.restore(o.handle, { name: snapName(n), file: arg });
      if (!r) {
        say('info', 'Nothing was restored.');
        return true;
      }
      say(r.failed ? 'error' : 'ok', `Restored the backup: ran ${plural(r.statements, 'statement')}${r.failed ? `; ${r.failed} failed` : ''}.`);
      reloadAll();
      return true;
    }
    case 'auto-backup':
      ws.autoBackup = typeof values.autoBackup === 'boolean' ? values.autoBackup : ws.autoBackup === false;
      say(ws.autoBackup ? 'ok' : 'warn', ws.autoBackup ? 'FilePilot backs up by itself before risky changes.' : 'FilePilot will not back up by itself before risky changes in this tab.');
      return true;

    // ── Compare and copy
    case 'compare-run': {
      if (!tab || tab.kind !== 'compare') return true;
      tab.other = String(values.other || tab.other || '');
      const here = nodeOf(ws, tab.node);
      const there = nodeOf(ws, tab.other);
      if (!there) throw new Error('Choose the database to compare with');
      tab.diff = schemaDiff(await schemaOf(here), await schemaOf(there));
      return true;
    }
    case 'copy-to':
    case 'copy-from': {
      if (!tab || tab.kind !== 'compare') return true;
      tab.other = String(values.other || tab.other || '');
      const here = nodeOf(ws, tab.node);
      const there = nodeOf(ws, tab.other);
      if (!there) throw new Error('Choose the database to copy with');
      const [src, dst] = verb === 'copy-to' ? [here, there] : [there, here];
      writable(dst);
      if (src.entry.id === dst.entry.id && engineOf(src.entry) !== 'mysql') throw new Error('These are schemas of one PostgreSQL database: copy between them with SQL');
      await notTheSame(src, dst);
      await backupFirst(ws, dst.key, `before copying ${src.label} into it`);
      const a = await placeHandle(src);
      let b = null;
      let r;
      try {
        b = await placeHandle(dst);
        r = await FilePilotAPI.db.copy(a.handle, b.handle, {});
      } finally {
        for (const h of [a, b]) if (h && h.own) await FilePilotAPI.db.close(h.handle).catch(() => {});
      }
      if (!r) {
        say('info', 'Nothing was copied.');
        return true;
      }
      say(r.failed ? 'error' : 'ok', `Copied ${src.label} into ${dst.label}: ${plural(r.statements, 'statement')}${r.failed ? `, ${r.failed} failed` : ''}.`);
      tab.diff = null;
      reloadAll();
      return true;
    }

    // ── Users and what runs
    case 'grants': {
      if (!tab || tab.kind !== 'users') return true;
      const e = nodeOf(ws, tab.node).entry;
      const at = arg.lastIndexOf('@');
      const [user, host] = [arg.slice(0, at), arg.slice(at + 1)];
      if (engineOf(e) === 'mysql') tab.grants = rowsOf(await q(e, `SHOW GRANTS FOR ${await mysqlQuoted(e, user)}@${await mysqlQuoted(e, host)}`)).map((r) => String(r[0])).join('\n');
      else {
        const rows = rowsOf(await q(e, "SELECT table_schema || '.' || table_name, string_agg(privilege_type, ', ' ORDER BY privilege_type) FROM information_schema.role_table_grants WHERE grantee = ? GROUP BY 1 ORDER BY 1", [user], 500));
        tab.grants = rows.length ? rows.map((r) => `${r[0]}: ${r[1]}`).join('\n') : `${user} has no rights on tables.`;
      }
      tab.grantsOf = user;
      return true;
    }
    case 'dropuser': {
      if (!tab || tab.kind !== 'users') return true;
      const n = nodeOf(ws, tab.node);
      writable(n);
      const at = arg.lastIndexOf('@');
      const [user, host] = [arg.slice(0, at), arg.slice(at + 1)];
      if (user === n.entry.user) throw new Error('That is the user FilePilot signs in with');
      if (engineOf(n.entry) === 'mysql') await q(n.entry, `DROP USER ${await mysqlQuoted(n.entry, user)}@${await mysqlQuoted(n.entry, host)}`);
      else await q(n.entry, `DROP ROLE ${qi('postgres', user)}`);
      tab.grants = null;
      say('ok', `Removed the user ${user}.`);
      return true;
    }
    case 'adduser': {
      if (!tab || tab.kind !== 'users') return true;
      const n = nodeOf(ws, tab.node);
      writable(n);
      const e = n.entry;
      const name = String(values.uname || '').trim();
      const pw = String(values.upw || '');
      const read = values.uaccess === 'read';
      if (!/^[A-Za-z0-9_.-]{1,32}$/.test(name)) throw new Error('A user name of up to 32 letters, digits and _ . -');
      if (pw.length < 12) throw new Error('Give it a password of 12 characters or more');
      if (engineOf(e) === 'mysql') {
        const host = String(values.uhost || 'localhost').trim();
        if (!/^[A-Za-z0-9_.%:-]+$/.test(host)) throw new Error('“From” is a host name, an address or % (anywhere)');
        if (!n.where) throw new Error('Choose a database on the left first');
        const account = `${await mysqlQuoted(e, name)}@${await mysqlQuoted(e, host)}`;
        await q(e, `CREATE USER ${account} IDENTIFIED BY ${await mysqlQuoted(e, pw)}`);
        try {
          await q(e, `GRANT ${read ? 'SELECT, SHOW VIEW' : 'ALL PRIVILEGES'} ON ${qi('mysql', n.where)}.* TO ${account}`);
        } catch (err) {
          // No user left behind without the rights it was made for.
          await q(e, `DROP USER ${account}`).catch(() => {});
          throw new Error(`The user could not be given its rights, so it was not kept: ${(err && err.message) || err}`);
        }
      } else {
        const s = qi('postgres', n.where || 'public');
        const u = qi('postgres', name);
        const rights = read ? 'SELECT' : 'SELECT, INSERT, UPDATE, DELETE';
        const stmts = [`CREATE ROLE ${u} LOGIN PASSWORD ?`, `GRANT USAGE ON SCHEMA ${s} TO ${u}`, `GRANT ${rights} ON ALL TABLES IN SCHEMA ${s} TO ${u}`, `ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT ${rights} ON TABLES TO ${u}`];
        if (!read) stmts.push(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${s} TO ${u}`);
        await runTogether(e, stmts.map((sql, i) => ({ sql, params: i === 0 ? [pw] : [] })));
      }
      say('ok', `Added the user ${name} (${read ? 'read only' : 'reads and changes'} ${n.where || 'this database'}). FilePilot does not keep its password.`);
      return true;
    }
    case 'kill': {
      if (!tab || tab.kind !== 'activity') return true;
      const id = Number(arg);
      if (!Number.isInteger(id) || id <= 0) return true;
      const e = nodeOf(ws, tab.node).entry;
      await q(e, engineOf(e) === 'mysql' ? `KILL QUERY ${id}` : `SELECT pg_cancel_backend(${id})`);
      say('ok', `Asked the server to stop query ${id}.`);
      return true;
    }
    case 'activity':
      return true;

    // ── Routines
    case 'routine-show':
    case 'routine-sql': {
      if (!tab || tab.kind !== 'routines') return true;
      const n = nodeOf(ws, tab.node);
      const r = (tab.items || [])[Number(arg)];
      if (!r) return true;
      tab.open = tab.open || {};
      if (verb === 'routine-show' && tab.open[arg] !== undefined) {
        delete tab.open[arg];
        return true;
      }
      const sql = await routineSql(n, await nodeTables(ws, n), r);
      if (verb === 'routine-sql') newQueryTab(ws, n.key, sql || `-- ${r.name}: this login may not read its definition`);
      else tab.open[arg] = sql;
      return true;
    }
    case 'trigger-sql': {
      if (!tab || tab.kind !== 'table' || !tab.triggers) return true;
      const t = tab.triggers[Number(arg)];
      if (t) newQueryTab(ws, tab.node, t.sql);
      return true;
    }

    // ── Copy to staging
    case 'staging-pick': {
      if (!tab || tab.kind !== 'staging') return true;
      tab.target = String(values.target || '') || null;
      tab.targetSite = null;
      tab.result = null;
      if (typeof values.hide === 'boolean') tab.hide = values.hide;
      if (!tab.target) return true;
      const [id, where] = [tab.target.slice(0, tab.target.indexOf('|')), tab.target.slice(tab.target.indexOf('|') + 1)];
      const e = (await entries()).find((x) => x.id === id);
      if (!e) throw new Error('That database is not saved anymore');
      tab.targetSite = await wpSite(nodeFor(e, where));
      tab.toHome = tab.targetSite.home || '';
      return true;
    }
    case 'staging-run': {
      if (!tab || tab.kind !== 'staging' || !tab.target) return true;
      const src = nodeOf(ws, tab.node);
      const id = tab.target.slice(0, tab.target.indexOf('|'));
      const e = (await entries()).find((x) => x.id === id);
      if (!e) throw new Error('That database is not saved anymore');
      const dst = nodeFor(e, tab.target.slice(tab.target.indexOf('|') + 1));
      writable(dst);
      tab.hide = values.hide !== false;
      tab.toHome = String(values.tohome || tab.toHome || '').trim();
      if (ws.autoBackup !== false) await snapshotNode(dst, `before copying ${src.label} into it`);
      const a = await placeHandle(src);
      let b = null;
      let r;
      try {
        b = await placeHandle(dst);
        r = await copySite(src, dst, { home: tab.toHome, hideFromSearch: tab.hide }, (only) => FilePilotAPI.db.copy(a.handle, b.handle, { tables: only }));
      } finally {
        for (const h of [a, b]) if (h && h.own) await FilePilotAPI.db.close(h.handle).catch(() => {});
      }
      if (!r) {
        say('info', 'Nothing was copied.');
        return true;
      }
      tab.result = { ...r, into: dst.label, hidden: tab.hide };
      tab.targetSite = await wpSite(dst);
      return true;
    }

    // ── WordPress
    case 'wp':
      await wpAction(ws, tab, arg, values, say);
      return true;
    default:
      void list;
      return false;
  }
}

// ── plugins/database/src/panel.js ─────────────────────────────────────────────

// The database tab's panel: drawing it and what its buttons do.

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
    let tab = ws.tabs.find((t) => t.id === ws.active) || null;
    // The table shown beside the active one: its grid's actions are its own.
    if (values.grid === 'beside' && tab && tab.beside) tab = ws.tabs.find((t) => t.id === tab.beside) || tab;
    if (tab && tab.kind === 'query' && typeof values.sql === 'string') tab.sql = values.sql;
    if (typeof values.qtables === 'string') ws.quickText = values.qtables;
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
      // An SQL tab's open transaction holds the connection every tab of its database shares: another change
      // now would join it (or, in MySQL, commit it). Refused until it is committed or rolled back.
      const here = curNode();
      const open = here && here.entry ? txTabOn(here.entry.id) : null;
      const txTab = open && open !== tab ? open : null;
      // These close the connection (and the transaction on it), or move the tab's transaction to another.
      if (/^(refresh-all|retry)$/.test(verb)) {
        const busy = list.map((x) => txTabOn(x.id)).find(Boolean);
        if (busy) throw new Error(`${busy.label} has a transaction open: Commit or Roll back there first`);
      }
      if (verb === 'qnode' && tab && tab.txOpen) throw new Error('This tab has a transaction open on its database: Commit or Roll back first');
      if (txTab && !VIEW_ONLY.has(verb) && !/^(run|run-sel|run-anyway|commit|rollback)$/.test(verb) && !(verb === 'tool' && arg !== 'import')) throw new Error(`${txTab.label} has a transaction open on this database: Commit or Roll back there first`);
      if (txTab && /^(run|run-sel|run-anyway)$/.test(verb) && changesData(String(values.sql || ''))) throw new Error(`${txTab.label} has a transaction open on this database: Commit or Roll back there first, or run this there`);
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
        case 'all-tables':
          ws.allTables = { ...(ws.allTables || {}), [arg]: true };
          break;
        case 'tab':
          ws.active = arg;
          if (ws.tabs.find((t) => t.id === arg)) ws.current = ws.tabs.find((t) => t.id === arg).node || ws.current;
          break;
        case 'close': {
          const closing = ws.tabs.find((t) => t.id === arg);
          if (closing && closing.kind === 'query' && closing.txOpen) {
            const cn = nodeOf(ws, closing.node);
            if (cn && (await stillMarked(cn.entry, closing.txMark))) await q(cn.entry, 'ROLLBACK').catch(() => {});
            closing.txOpen = false;
            say('info', `${closing.label} was closed and its transaction rolled back: nothing it changed was kept.`);
          }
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
          for (const e of list) await letGo(e.id);
          ws.nodes = null;
          ws.tables = {};
          for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
          break;
        }
        case 'retry': {
          await letGo(arg);
          ws.nodes = null;
          break;
        }
        case 'scan': {
          const server = state.server || (list[0] && list[0].via);
          if (!server) break;
          ws.found = await findSiteDbs(server);
          say('ok', ws.found.length ? `Found ${plural(ws.found.length, 'more database')} on this server.` : 'No other sites’ databases found on this server.');
          break;
        }
        case 'found': {
          const f = (ws.found || [])[Number(arg)];
          const server = state.server || (list[0] && list[0].via);
          if (!f || !server) break;
          const e = await saveFound(server, f);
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
          else if (op === 'contains') tab.filters.push({ column: String(values.fcol), contains: v });
          else tab.filters.push({ column: String(values.fcol), value: v });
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
            if (tab.table && ws.descs) delete ws.descs[`${tab.node}#${tab.table.name}`];
            tab.desc = null;
            tab.rels = null;
            tab.into = null;
            tab.triggers = null;
            tab.links = null;
            tab.items = null;
            tab.open = {};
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
          const changes = JSON.parse(String(values.changes || '{}'));
          // Changes are by row number: of the rows the grid was given. Rows read again since are others.
          if (changes.version && changes.version !== `${tab.id}:${tab.shownKey || tab.loads}`) throw new Error('The rows were read again since these changes were made, so nothing was saved: make them again');
          const stmts = changeStatements(engineOf(e), tab, d, changes);
          if (verb === 'grid-preview') {
            tab.preview = previewOf(stmts, engineOf(e)) || '(nothing to change)';
            return true;
          }
          if (!stmts.length) break;
          if (e.readOnly) throw new Error('This database is open read only: turn Read only off in its overview to change it');
          const deletes = stmts.filter((x) => /^DELETE /.test(x.sql)).length;
          // Rows other tables point to ON DELETE CASCADE take theirs with them: those tables backed up too.
          // Asked again (not the kept ones): it is about to delete.
          const cascades = deletes ? await cascadesOf(e, tab.table, ws.tables[tab.node] || []).catch(() => []) : [];
          if (deletes >= 10 || cascades.length) await backupFirst(ws, tab.node, `before deleting ${plural(deletes, 'row')} of ${tab.table.name}`, [tableKey(e, tab.table), ...cascades.map((c) => tableKey(e, { schema: c.schema, name: c.table }))]);
          const results = await runTogether(e, stmts);
          await rememberChanges(ws, tab, stmts, results, e, d);
          const missed = results.filter((r) => r && rowsChanged(r) === 0).length;
          tab.preview = null;
          tab.loads += 1;
          say(missed ? 'warn' : 'ok', missed ? `Saved, but ${plural(missed, 'row')} had changed meanwhile and stayed as it was. The rows are read again.` : `Saved ${plural(stmts.length, 'change')}.`);
          break;
        }
        case 'qnode':
          if (tab && tab.kind === 'query') tab.node = String(values.qnode || tab.node);
          break;
        case 'run':
        case 'run-sel':
        case 'explain':
        case 'run-anyway': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          if (!n) throw new Error('Choose a database on the left first');
          const picked = verb === 'run-anyway' ? tab.ranSel : verb !== 'run' ? String(values.sql_selection || '').trim() : '';
          let sql = picked || String(tab.sql || '').trim();
          if (!sql) throw new Error('Write SQL to run');
          const engine = engineOf(n.entry);
          if (verb === 'explain') {
            const one = splitSql(sql, engine)[0];
            if (!one || !/^(select|with|update|delete|insert)\b/i.test(one.code)) throw new Error('Explain works on a SELECT, UPDATE, DELETE or INSERT');
            sql = `${engine === 'sqlite' ? 'EXPLAIN QUERY PLAN' : 'EXPLAIN'} ${one.sql}`;
          }
          tab.ranSel = picked || '';
          const info = opened.get(n.entry.id) ? opened.get(n.entry.id).info : null;
          // EXPLAIN (without ANALYZE) shows the plan only.
          const changes = verb !== 'explain' && changesData(sql, engine);
          if (changes && n.entry.readOnly) throw new Error('This database is open read only: unlock it in the overview to change data');
          // The tab's transaction: still on the connection it began on (else the server rolled it back with that one)?
          if (tab.txOpen && !(await stillMarked(n.entry, tab.txMark))) {
            tab.txOpen = false;
            tab.txMark = null;
            throw new Error(`${LOST_TX} Nothing was run now: run it again to run it without one, or tick Transaction first.`);
          }
          const stmts = splitSql(sql, engine);
          const opening = verb !== 'explain' && tab.tx && !tab.txOpen && changes;
          const after = transactionAfter(stmts, engine, tab.txOpen || opening);
          if (engine === 'mysql' && (tab.txOpen || opening) && after.ddlInside) throw new Error('MySQL saves (commits) an open transaction at once when it runs CREATE, ALTER, DROP, RENAME, TRUNCATE or LOCK TABLES: Commit or Roll back first (or untick Transaction), then run it');
          // Before changing rows: how many, and a word when it is every row or production.
          if (verb !== 'run-anyway' && changes) {
            const bare = withoutWhere(sql);
            // Counted where the SQL will run: its database (MySQL) or schema (PostgreSQL).
            const pre0 = engine === 'mysql' && n.where ? `USE ${qi('mysql', n.where)};\n` : engine === 'postgres' && n.where ? `SET search_path TO ${qi('postgres', n.where)}, public;\n` : '';
            const countSql = countFor(sql);
            let count = null;
            if (countSql) count = Number(first((await q(n.entry, pre0 + countSql).catch(() => [])).slice(pre0 ? 1 : 0)));
            const many = count !== null && !Number.isNaN(count) && count >= BIG_CHANGE;
            if (bare.length || many || (info && info.production)) {
              tab.pending = { count: Number.isNaN(count) ? null : count, bare: bare.length > 0, production: !!(info && info.production) };
              break;
            }
          }
          const risky = tab.pending && (tab.pending.bare || (tab.pending.count || 0) >= BIG_CHANGE);
          tab.pending = null;
          if (risky && !tab.txOpen) {
            const target = changedTable(sql);
            await backupFirst(ws, n.key, `before ${sql.replace(/\s+/g, ' ').slice(0, 40)}`, target ? [tableKey(n.entry, target.includes('.') ? { schema: target.split('.')[0], name: target.split('.').pop() } : { schema: n.where, name: target })] : undefined);
          }
          // In the same call as the SQL: a new connection (after an idle one was closed) gets it too.
          let pre = engine === 'mysql' && n.where ? `USE ${qi('mysql', n.where)};\n` : engine === 'postgres' && n.where ? `SET search_path TO ${qi('postgres', n.where)}, public;\n` : '';
          if (opening) pre += engine === 'mysql' ? 'START TRANSACTION;\n' : 'BEGIN;\n';
          // A transaction this run leaves open (the tab's, or a BEGIN of its own): its connection marked first.
          const wasOpen = !!tab.txOpen;
          const mark = wasOpen ? tab.txMark : after.open ? await connectionMark(n.entry) : null;
          if (verb !== 'explain') ws.history = [sql, ...(ws.history || []).filter((h) => h !== sql)].slice(0, HISTORY);
          const t0 = Date.now();
          // What runs now, for Stop (pressed while this waits: data-while-busy).
          ws.running = { entry: n.entry.id, tab: tab.id };
          try {
            const skip = (pre.match(/;\n/g) || []).length;
            // In a transaction, a long result is counted further before FilePilot gives up on it (and the connection with it).
            const res = (await q(n.entry, pre + sql, null, after.open || wasOpen ? 5000 : SQL_ROWS)).slice(skip);
            tab.txOpen = after.open;
            tab.txMark = after.open ? mark : null;
            tab.results = res.filter((r) => r.columns.length);
            // The statement each result came from (to export it), when each statement gave one.
            tab.resultSql = res.length === stmts.length ? res.map((r, k) => (r.columns.length ? stmts[k].sql : null)).filter((x, k) => res[k].columns.length) : null;
            tab.messages = res.map((r, k) => ({ text: r.columns.length ? `Statement ${k + 1}: ${plural(r.rowCount, 'row')}` : `Statement ${k + 1}: ${plural(r.rowsAffected, 'row')} changed${r.lastInsertId ? `, new id ${r.lastInsertId}` : ''}` }));
            tab.resultIdx = 0;
            tab.timing = `${Date.now() - t0} ms`;
            if (changes) {
              ws.tables = {};
              for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
            }
            // A result far too long ends its connection (FilePilot opens another): the transaction went with it.
            if (tab.txOpen && !(await stillMarked(n.entry, mark))) {
              tab.txOpen = false;
              tab.txMark = null;
              tab.messages.push({ text: LOST_TX, bad: true });
              say('error', LOST_TX);
            }
          } catch (err) {
            tab.results = [];
            tab.resultSql = null;
            const stopped = /^Stopped/.test(String((err && err.message) || err));
            // Still on the connection the transaction began on? Stop, a lost connection or a too long result end it.
            const lost = (wasOpen || after.open) && mark !== null && !(await stillMarked(n.entry, mark));
            // A transaction this run began (Transaction ticked, or its own BEGIN) failed with it: rolled back, or
            // PostgreSQL would refuse everything after on this connection (every tab of this database shares it).
            const began = !wasOpen && after.open;
            if (began && !lost) await q(n.entry, 'ROLLBACK').catch(() => {});
            if (lost || began) {
              tab.txOpen = false;
              tab.txMark = null;
            }
            const why = (err && err.message) || String(err);
            tab.messages = stopped
              ? [{ text: `Stopped after ${((Date.now() - t0) / 1000).toFixed(1)} s: the server cancelled the query.${lost ? ` ${LOST_TX}` : began ? ' Nothing was kept: the transaction it began was rolled back.' : tab.txOpen ? ' The transaction is still open: Commit or Roll back.' : changes ? ' Rows it changed before stopping stay changed, unless it ran in a transaction.' : ''}`, bad: lost }]
              : [{ text: `${why}${lost ? ` ${LOST_TX}` : began ? ' Nothing was kept: the transaction was rolled back.' : tab.txOpen && engine === 'postgres' ? ' PostgreSQL now refuses everything in this transaction: Roll back.' : ''}`, bad: true }];
            if (stopped) say(lost ? 'error' : 'info', lost ? LOST_TX : 'Stopped.');
            tab.timing = `${Date.now() - t0} ms`;
          } finally {
            ws.running = null;
          }
          tab.sort = {};
          tab.ran = (tab.ran || 0) + 1;
          break;
        }
        case 'stop': {
          // Comes while Run still waits: cancel what it waits for, on the server.
          const r = ws.running;
          const o = r && opened.get(r.entry);
          if (!o) break;
          const took = await FilePilotAPI.db.cancel(o.handle).catch(() => false);
          if (!took) say('info', 'Asked to stop: it stops at the end of the statement running now.');
          break;
        }
        case 'history':
          if (tab && tab.kind === 'query') tab.sql = (ws.history || [])[Number(arg)] || tab.sql;
          break;
        case 'format':
          if (tab && tab.kind === 'query') tab.sql = formatSql(tab.sql || '');
          break;
        case 'tx':
          if (!tab || tab.kind !== 'query') break;
          if (tab.txOpen) throw new Error('Commit or roll back first');
          tab.tx = !tab.tx;
          break;
        case 'commit':
        case 'rollback': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          if (!tab.txOpen) throw new Error('No transaction is open in this tab');
          if (!(await stillMarked(n.entry, tab.txMark))) {
            tab.txOpen = false;
            tab.txMark = null;
            throw new Error(`${LOST_TX}${verb === 'commit' ? ' Nothing was committed: run its SQL again to make the changes.' : ''}`);
          }
          try {
            await q(n.entry, verb === 'commit' ? 'COMMIT' : 'ROLLBACK');
            say('ok', verb === 'commit' ? 'Committed: the changes are saved.' : 'Rolled back: nothing was changed.');
          } catch (err) {
            // A commit that fails (a constraint checked at the end) ends the transaction with nothing kept.
            if (verb === 'commit') await q(n.entry, 'ROLLBACK').catch(() => {});
            throw new Error(`${verb === 'commit' ? 'The commit failed, so nothing was saved' : 'Rolling back failed'}: ${(err && err.message) || err}`);
          } finally {
            tab.txOpen = false;
            tab.txMark = null;
          }
          ws.tables = {};
          for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
          break;
        }
        case 'snip-save': {
          if (!tab || tab.kind !== 'query') break;
          const sql = String(tab.sql || '').trim();
          if (!sql) throw new Error('Write SQL to keep');
          const name = String(values.snipname || '').trim() || sql.replace(/\s+/g, ' ').slice(0, 50);
          ws.snippets = [{ name, sql }, ...(ws.snippets || []).filter((x) => x.name !== name)].slice(0, 50);
          say('ok', `Kept “${name}” in Saved.`);
          break;
        }
        case 'snip':
          if (tab && tab.kind === 'query' && ws.snippets && ws.snippets[Number(arg)]) tab.sql = ws.snippets[Number(arg)].sql;
          break;
        case 'snip-del':
          if (ws.snippets) ws.snippets.splice(Number(arg), 1);
          break;
        case 'result':
          if (tab && tab.kind === 'query') tab.resultIdx = Number(arg);
          break;
        case 'export-result': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          const engine = engineOf(n.entry);
          // Exporting runs the statement again: only the one that gave this result, and only one that changes nothing.
          const stmt = tab.resultSql && tab.resultSql[Math.min(tab.resultIdx || 0, tab.resultSql.length - 1)];
          if (!stmt) throw new Error('Export works on the result of a SELECT: run it in a tab of its own, then export');
          if (changesData(stmt, engine)) throw new Error('That result came from SQL that changes data, and exporting runs it again: export a SELECT');
          const o = await connect(n.entry);
          if (engine === 'mysql' && n.where) await q(n.entry, `USE ${qi('mysql', n.where)}`);
          else if (engine === 'postgres' && n.where) await q(n.entry, `SET search_path TO ${qi('postgres', n.where)}, public`);
          const r = await FilePilotAPI.db.export(o.handle, { sql: stmt, format: 'csv', name: 'result' });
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
          if (e.readOnly) throw new Error('This database is open read only');
          // SQLite empties with DELETE, which takes rows of tables pointing here ON DELETE CASCADE with it.
          const cascades = engine === 'sqlite' ? await cascadesOf(e, t, ws.tables[tab.node] || []).catch(() => []) : [];
          await backupFirst(ws, tab.node, `before ${verb === 'drop-table' ? 'deleting' : 'emptying'} ${t.name}`, [tableKey(e, t), ...cascades.map((c) => c.table)]);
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
            if (e.readOnly) throw new Error('This database is open read only');
            const shot = await backupFirst(ws, n.key, 'before an import');
            const r = await FilePilotAPI.db.import(o.handle, { keepGoing: false });
            if (!r && shot) say('info', 'Nothing imported.');
            if (r) {
              say(r.failed ? 'error' : 'ok', `Ran ${plural(r.statements, 'statement')} from ${r.path.split(/[\\/]/).pop()}${r.failed ? `; ${r.failed} failed` : ''}.`);
              ws.tables = {};
              for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
            }
          } else if (arg === 'replace') toolTab(ws, 'replace', n.key, `Find and replace · ${n.label}`);
          else if (arg === 'add') toolTab(ws, 'add', n.key, 'Add a database');
          else if (TOOL_TABS[arg]) toolTab(ws, arg, n.key, `${TOOL_TABS[arg]} · ${n.label}`);
          break;
        }
        case 'replace-dry':
        case 'replace-run': {
          if (!tab || tab.kind !== 'replace') break;
          const n = nodeOf(ws, tab.node);
          const list2 = await nodeTables(ws, n);
          const prefix = n.entry.prefix || prefixOf(list2);
          if (verb === 'replace-run') {
            if (n.entry.readOnly) throw new Error('This database is open read only');
            await backupFirst(ws, n.key, `before replacing ${String(tab.find || '').slice(0, 30)}`);
          }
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
          if (!(await moreActions(ws, tab, verb, arg, values, { say, curNode, state, list }))) break;
          break;
      }
    } catch (err) {
      say('error', err.message || String(err));
    }
    // SQL that may change data counts too (Run, Run selection, Run it, Commit, Roll back; a tool tab opened does not).
    const sqlChanges = /^(run|run-sel|run-anyway)$/.test(verb) ? changesData(String(values.sql || '')) : verb === 'commit' || verb === 'rollback';
    const ranSql = /^(run|run-sel|run-anyway)$/.test(verb);
    if (sqlChanges || (!VIEW_ONLY.has(verb) && !(verb === 'tool' && arg !== 'import') && !ranSql)) dataChanged(ws, ranSql ? onlyRowChanges(String(values.sql || '')) : ROWS_ONLY.has(verb));
    await saveWs(wsKey(state), ws);
    return true;
  },
});

// ── plugins/database/src/commands.js ──────────────────────────────────────────

// Right-click commands: open a site's database, open an SQLite file.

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
      tls: 'prefer',
      prefix: found.prefix || '',
      from: file.path,
    },
    found.password,
  );
  // Opened again with what the file says now (its password may have changed): the old connection closed, unless
  // an SQL tab holds a transaction on it.
  if (!txTabOn(e.id)) await letGo(e.id);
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
  if (opened.get(e.id) && opened.get(e.id).handle !== info.handle) await letGo(e.id);
  opened.set(e.id, { handle: info.handle, info });
  await ctx.openTab('browser', tabFor(e, ''));
  return { message: `Opened ${file.name}${ctx.connection ? ' (a copy: Save to server puts changes back)' : ''}` };
});

// ── plugins/database/src/steps.js ─────────────────────────────────────────────

// Workflow steps.

/**
 * Before a workflow step changes a database: not while an SQL tab holds a transaction on it, and a production
 * server only when the workflow may change those (FilePilot 0.9.1+ tells steps; FilePilot checks imports itself).
 */
async function stepMayChange(ctx, n) {
  noTransactionOn(n.entry);
  const o = await connect(n.entry);
  if (ctx && ctx.mayChangeProduction === false && o.info && o.info.production) throw new Error(`${n.label} is on a production server: this workflow may not change production servers (turn that on in its settings)`);
}

/**
 * The connection back where a step expects it: its database (MySQL), the default schemas (PostgreSQL). Tabs share
 * the connection and move it (USE, search_path); a step must not back up, read or change another database.
 */
async function atHome(e, which) {
  const engine = engineOf(e);
  const db = String(which || '').trim() || e.database || '';
  if (engine === 'mysql' && db) await q(e, `USE ${qi('mysql', db)}`);
  else if (engine === 'postgres') await q(e, 'RESET search_path');
  return db;
}

/** A call of FilePilot 0.9.1 a block needs: on 0.9.0 it says so, before it does anything. */
function needs091(ctx, call) {
  if (!ctx || typeof ctx[call] !== 'function') throw new Error('This block needs FilePilot 0.9.1 or later: update FilePilot');
}

/** A step's database: by its name in Database explorer, and (MySQL) which database on that server. */
async function stepNode(name, which) {
  const e = await entryByName(name);
  return nodeFor(e, which ? String(which).trim() : e.database);
}

FilePilotAPI.registerStep('restore', async (params, ctx) => {
  needs091(ctx, 'importDatabase');
  const n = await stepNode(params.database, params.which);
  const file = params.file && params.file.path;
  if (!file) throw new Error('Choose the .sql or .sql.gz file to run');
  if (params.file.server) throw new Error('Choose a file on this computer (an earlier step can download it)');
  await stepMayChange(ctx, n);
  const o = await connect(n.entry);
  if (engineOf(n.entry) === 'mysql' && n.where) await q(n.entry, `USE ${qi('mysql', n.where)}`);
  const r = await ctx.importDatabase(o.handle, { from: file, keepGoing: params.keepGoing === true, backupName: snapName(n) });
  for (const er of (r.errors || []).slice(0, 5)) await ctx.log(`Line ${er.line}: ${er.message}`);
  const msg = `Ran ${plural(r.statements, 'statement')} of ${file.split(/[\\/]/).pop()} on ${n.label}${r.failed ? `; ${r.failed} failed` : ''} (backed up first)`;
  return r.failed && params.keepGoing !== true ? { status: 'error', message: msg } : { message: msg, values: { dbStatements: String(r.statements) } };
});

FilePilotAPI.registerStep('copy', async (params, ctx) => {
  needs091(ctx, 'copyDatabase');
  const src = await stepNode(params.from, params.fromWhich);
  const dst = await stepNode(params.to, params.toWhich);
  if (src.key === dst.key) throw new Error('Copy into another database');
  if (src.entry.id === dst.entry.id && engineOf(src.entry) === 'postgres') throw new Error('These are schemas of one PostgreSQL database: copy between them with SQL');
  await notTheSame(src, dst);
  await stepMayChange(ctx, dst);
  const only = String(params.tables || '').split(',').map((x) => x.trim()).filter(Boolean);
  const a = await placeHandle(src);
  let b = null;
  try {
    b = await placeHandle(dst);
    const r = await ctx.copyDatabase(a.handle, b.handle, { tables: only.length ? only : undefined, backupName: snapName(dst) });
    return { status: r.failed ? 'warn' : 'ok', message: `Copied ${only.length ? plural(only.length, 'table') : 'every table'} of ${src.label} into ${dst.label}${r.failed ? `; ${r.failed} statements failed` : ''} (${dst.label} backed up first)`, values: { dbStatements: String(r.statements) } };
  } finally {
    for (const h of [a, b]) if (h && h.own) await FilePilotAPI.db.close(h.handle).catch(() => {});
  }
});

FilePilotAPI.registerStep('replace', async (params, ctx) => {
  const n = await stepNode(params.database, params.which);
  const find = String(params.find || '');
  if (!find) throw new Error('Write what to find');
  const list = await tables(n.entry, n.where || undefined);
  const prefix = params.onlyWordPress === false ? '' : n.entry.prefix || wpPrefixOf(list) || '';
  await stepMayChange(ctx, n);
  await snapshotNode(n, `before replacing ${find.slice(0, 30)}`);
  let total = 0;
  for (const [a, b] of [[find, String(params.repl ?? '')], ...(find.includes('/') ? [[find.replace(/\//g, '\\/'), String(params.repl ?? '').replace(/\//g, '\\/')]] : [])]) total += (await findReplace(n.entry, n.where, list, { find: a, repl: b, prefix, progress: (i, of, text) => ctx.progress(i, of, text) }, false)).total;
  await ctx.log(`${n.label}: ${plural(total, 'value')} replaced${prefix ? ` in the ${prefix} tables` : ''}`);
  return { message: `Replaced ${find} in ${plural(total, 'place')} of ${n.label} (backed up first)`, values: { dbReplaced: String(total) } };
});

FilePilotAPI.registerStep('staging', async (params, ctx) => {
  needs091(ctx, 'copyDatabase');
  const src = await stepNode(params.from, params.fromWhich);
  const dst = await stepNode(params.to, params.toWhich);
  await stepMayChange(ctx, dst);
  const a = await placeHandle(src);
  let b = null;
  try {
    b = await placeHandle(dst);
    const r = await copySite(src, dst, { home: String(params.address || '').trim(), hideFromSearch: params.hideFromSearch !== false }, (only) => ctx.copyDatabase(a.handle, b.handle, { tables: only, backupName: snapName(dst) }));
    return { status: r.failed ? 'warn' : 'ok', message: `Copied ${src.label} into ${dst.label}: ${plural(r.tables, 'table')}, ${r.from} became ${r.to} in ${plural(r.replaced, 'place')}${r.failed ? `; ${r.failed} statements failed` : ''}${r.multisite ? '. A multisite: set DOMAIN_CURRENT_SITE in the staging site’s wp-config.php' : ''}`, values: { dbReplaced: String(r.replaced), dbStagingAddress: r.to } };
  } finally {
    for (const h of [a, b]) if (h && h.own) await FilePilotAPI.db.close(h.handle).catch(() => {});
  }
});

function localFolder(loc, what) {
  if (!loc || !loc.path) throw new Error(`Choose ${what}`);
  if (loc.server) throw new Error(`Choose ${what} on this computer (a later step can upload the file)`);
  return String(loc.path).replace(/[\\/]+$/, '');
}

FilePilotAPI.registerStep('backup', async (params, ctx) => {
  const e = await entryByName(params.database);
  const folder = localFolder(params.folder, 'a folder for the backup');
  const o = await connect(e);
  const db = (await atHome(e, engineOf(e) === 'mysql' ? params.which : '')) || e.name;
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
  if (changesData(sql, engineOf(e))) await stepMayChange(ctx, { entry: e, label: e.name });
  await atHome(e);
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
  await atHome(e);
  const r = await ctx.exportRows(o.handle, { to, sql, format });
  return { message: `Exported ${plural(r.rows, 'row')} of ${e.name} to ${to}`, values: { dbExportFile: to, dbRows: String(r.rows) } };
});

// ── plugins/database/src/main.js ──────────────────────────────────────────────

// Database explorer: MySQL / MariaDB, PostgreSQL and SQLite in FilePilot.
// Databases are reached through a saved SSH connection (so the one only the
// server can reach works) or directly. A side panel lists them; each opens
// in a tab with its tables, their rows (edit, add, delete), their structure,
// an SQL editor, exports, backups and imports, and a find-and-replace that
// keeps WordPress's serialized values intact. Right-click a site's
// wp-config.php or .env to open its database; workflow blocks back up,
// export and run SQL.

if (typeof module !== 'undefined')
  module.exports = { sqlCode, splitSql, transactionAfter, esc, qi, tableRef, splitHost, phpString, parseWpConfig, parseEnv, parseDbUrl, parseJoomla, parseSiteConfig, isLocalHost, unserialize, serialize, replaceIn, likeAnywhere, cellText, size, changesData, isTextType, fileName, searchWhere, keyWhere, groupInserts, columnLine, keptAttributes, serverOf, guardProduction, addressPairs, layoutDiagram, linkPath, enumOptions, wpLinks, wpPrefixOf, formatSql, statementsOf, onlyRowChanges, withoutWhere, countFor, changedTable, matchColumns, schemaDiff, undoStatements, columnDef, defaultLiteral, alterColumnSql, createTableSql, csvInserts, changeStatements };
