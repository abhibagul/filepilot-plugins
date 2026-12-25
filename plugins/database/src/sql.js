// SQL text: quoting names, telling statements apart, what changes data, formatting.

/** A name quoted for the engine. */
export function qi(engine, name) {
  const n = String(name);
  return engine === 'mysql' ? '`' + n.replace(/`/g, '``') + '`' : '"' + n.replace(/"/g, '""') + '"';
}

/** A table as SQL: MySQL `db`.`t`, PostgreSQL "schema"."t", SQLite "t". */
export function tableRef(engine, t) {
  if (engine === 'mysql') return t.db ? `${qi(engine, t.db)}.${qi(engine, t.name)}` : qi(engine, t.name);
  if (engine === 'postgres') return `${qi(engine, t.schema || 'public')}.${qi(engine, t.name)}`;
  return qi(engine, t.name);
}

/**
 * SQL as code only: strings, quoted names and comments blanked (same length), read the way `engine` reads them.
 * mysql: \ escapes in strings, # comments, -- with a space after; postgres: \ escapes in E'…', $tag$ … $tag$ bodies blanked
 * (dollar: 'string') or read as code (dollar: 'code', a DO block's statements); sqlite and others: standard SQL.
 */
export function sqlCode(sql, engine, dollar = 'string') {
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
export function splitSql(sql, engine) {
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
export function changesData(sql, engine) {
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
export function transactionAfter(stmts, engine, open) {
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
export function isTextType(type) {
  return /char|text|json|clob|string|enum|set|citext/i.test(String(type)) && !/binary|blob|bytea/i.test(String(type));
}

/** A file name from a pattern: {database}, {date}, {time}. */
export function fileName(pattern, vars) {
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
export function formatSql(sql) {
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
export function statementsOf(sql) {
  return String(sql)
    .split(/;(?=(?:[^'"`]|'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`)*$)/)
    .map((s) => s.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').trim())
    .filter(Boolean);
}

/** Every statement only changes rows (INSERT, UPDATE, DELETE, REPLACE): it can be counted first. */
export function onlyRowChanges(sql) {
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
export function withoutWhere(sql) {
  return statementsOf(sql).filter((s) => /^(update|delete)\b/i.test(s) && topLevel(maskQuoted(s), 'where') < 0);
}

/** A single UPDATE or DELETE of one table as a COUNT of the rows it would change (its LIMIT too). */
export function countFor(sql) {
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
