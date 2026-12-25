// Changing tables: column definitions, ALTER and CREATE TABLE, undoing a change, CSV rows as inserts, comparing two schemas.

import { isTextType, qi } from './sql.js';
import { shownLiteral } from './rows.js';

/**
 * CSV columns matched to a table's by name (case and _ - spaces ignored), else to
 * the one column ending with it (EMAIL → user_email); null where none. A table
 * column is matched once.
 */
export function matchColumns(csvCols, tableCols) {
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
export function schemaDiff(a, b) {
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
export function undoStatements(engine, ch) {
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
export function columnDef(engine, f) {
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
export function defaultLiteral(def, engine) {
  const s = String(def);
  if (/^(-?\d+(\.\d+)?|NULL|TRUE|FALSE|CURRENT_TIMESTAMP(\(\d?\))?|NOW\(\)|CURRENT_DATE)$/i.test(s) || /^'(?:[^']|'')*'$/.test(s)) return s;
  return shownLiteral(s, engine);
}

/** A column's line in a MySQL CREATE TABLE (SHOW CREATE TABLE), to keep what the form does not show. */
export function columnLine(create, name) {
  const q = '`' + String(name).replace(/`/g, '``') + '`';
  const line = String(create || '').split('\n').find((l) => l.trim().startsWith(q + ' '));
  return line ? line.trim().replace(/,$/, '') : '';
}

/**
 * From a column's line, what a change must keep: its character set and collation
 * (part of a text type, so written with it), and ON UPDATE and its comment (written after).
 */
export function keptAttributes(line, type) {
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
export function alterColumnSql(engine, ref, old, f, oldLine = '') {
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
export function createTableSql(engine, ref, cols, autoId, identity = true) {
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
export function csvInserts(engine, ref, rows, map, nullable, skipKnown) {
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
export function groupInserts(stmts, n = 100) {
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
