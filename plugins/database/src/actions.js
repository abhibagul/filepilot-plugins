// What the tool tabs' buttons do.

import { plural } from '../../../shared/format.js';
import { cellText, size } from './values.js';
import { qi, tableRef } from './sql.js';
import { alterColumnSql, columnLine, createTableSql, csvInserts, groupInserts, matchColumns, schemaDiff, undoStatements } from './schema-sql.js';
import { entries, store } from './saved.js';
import { connect, letGo, q, rowsOf } from './open.js';
import { describe, engineOf, serverOf } from './describe.js';
import { newQueryTab, nodeOf, nodeTables, openTableTab, snapName } from './workspace.js';
import { rowNow, runTogether, whole } from './rows.js';
import { noTransactionOn, tableKey } from './transactions.js';
import { routineSql } from './diagram.js';
import { copySite, nodeFor, notTheSame, wpSite } from './copy-replace.js';
import { backupFirst, placeHandle, schemaOf, snapshotNode } from './backups.js';
import { mysqlQuoted, quickPick, tableForm, writable } from './tool-tabs.js';
import { wpAction } from './wp-actions.js';

/** Every other action of the server tab: the tool tabs, the structure, quick open. */
export async function moreActions(ws, tab, verb, arg, values, { say, curNode, list }) {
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
