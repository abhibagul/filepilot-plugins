// Workflow steps.

import { plural } from '../../../shared/format.js';
import { cellText } from './values.js';
import { changesData, fileName, qi } from './sql.js';
import { entryByName } from './saved.js';
import { connect, q } from './open.js';
import { engineOf, tables } from './describe.js';
import { snapName } from './workspace.js';
import { noTransactionOn } from './transactions.js';
import { copySite, findReplace, nodeFor, notTheSame } from './copy-replace.js';
import { placeHandle, snapshotNode } from './backups.js';
import { wpPrefixOf } from './wordpress.js';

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
