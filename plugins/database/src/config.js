// Finding a site's database: wp-config.php, .env, DATABASE_URL, Joomla's configuration.php.

/** "host:port", "host:/path/to.sock", "[::1]:3306" → { host, port, socket }. */
export function splitHost(raw) {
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
export function phpString(lit) {
  const q = lit[0];
  const body = lit.slice(1, -1);
  if (q === "'") return body.replace(/\\(['\\])/g, '$1');
  return body.replace(/\\(["\\$nrt])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] || c);
}

const PHP_STR = `('(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*")`;

/** WordPress: the database of a wp-config.php. */
export function parseWpConfig(text) {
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
export function parseDbUrl(url) {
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
export function parseEnv(text) {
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
export function parseJoomla(text) {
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
export function parseSiteConfig(fileName, text) {
  const n = String(fileName).toLowerCase();
  if (n === 'wp-config.php') return parseWpConfig(text);
  if (n === 'configuration.php') return parseJoomla(text);
  if (n === '.env' || n.startsWith('.env.')) return parseEnv(text);
  return parseWpConfig(text) || parseJoomla(text) || parseEnv(text);
}

export const isLocalHost = (h) => !h || /^(localhost|127\.0\.0\.1|::1|0\.0\.0\.0)$/i.test(String(h).trim());
