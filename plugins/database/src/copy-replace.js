// A WordPress site copied into another database (addresses changed on the way), and find and replace across tables.

import { plural } from '../../../shared/format.js';
import { enc, likeAnywhere, replaceIn } from './values.js';
import { isTextType, qi, tableRef } from './sql.js';
import { first, q, rowsOf } from './open.js';
import { describe, engineOf, tables } from './describe.js';
import { wpPrefixOf } from './wordpress.js';

// ── A WordPress site copied into another database (production → staging) ──

/** A database by its saved entry and name, as the tab's list shows one. */
export function nodeFor(e, where) {
  const engine = engineOf(e);
  const w = engine === 'sqlite' ? '' : String(where || e.database || (engine === 'postgres' ? 'public' : ''));
  if (engine === 'mysql' && !w) throw new Error(`Name the MySQL database on ${e.name}`);
  return { key: `${e.id}|${w}`, entry: e, where: w, label: engine === 'sqlite' ? e.name.replace(/ \(.*\)$/, '') : engine === 'postgres' ? e.database || w : w };
}

/** A database's WordPress: its table prefix, address and tables (null prefix: none there). */
export async function wpSite(n) {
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
export function addressPairs(fromHome, toHome, fromSite, toSite) {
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
export async function notTheSame(a, b) {
  const [x, y] = [await databaseIdentity(a), await databaseIdentity(b)];
  if (x && y && x === y) throw new Error(`${a.label} and ${b.label} are the same database (saved twice in Database explorer): nothing was copied`);
}

/**
 * Copy the WordPress site of `src` into `dst`: its tables, then the address
 * put right everywhere (serialized values kept valid), staging's own address
 * and the choice to keep search engines away. `copy(tables)` copies (asking
 * first in a panel, not in a workflow), giving its summary or null (declined).
 */
export async function copySite(src, dst, opts, copy) {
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
export async function findReplace(e, where, list, opts, dry) {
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
