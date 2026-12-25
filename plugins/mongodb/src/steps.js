// Workflow blocks: back up, restore, export a query, import a file, copy into another, run a command, check.

import { plural } from '../../../shared/format.js';
import { byName, specOf } from './saved.js';
import { withConn } from './open.js';
import { parseQuery, parseShell, shellOf } from './ejson.js';
import { num, snapName } from './explorer.js';

/** A step's connection, open (FilePilot 0.9.1's MongoDB). */
async function stepConn(name) {
  const e = await byName(name);
  return { e, run: (fn) => withConn(e, specOf(e), fn) };
}

function needs(ctx, call) {
  if (!ctx || typeof ctx[call] !== 'function') throw new Error('This block needs FilePilot 0.9.1 or later: update FilePilot');
}

function localPath(loc, what) {
  if (!loc || !loc.path) throw new Error(`Choose ${what}`);
  if (loc.server) throw new Error(`Choose ${what} on this computer (another step can download or upload the file)`);
  return String(loc.path).replace(/[\\/]+$/, '');
}

/** "{database}-{date}.mongo.gz" with its words filled in. */
export function fileName(pattern, words) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
  return String(pattern || '')
    .replace(/\{(\w+)\}/g, (m, k) => (k === 'date' ? date : k === 'time' ? time : words[k] !== undefined ? String(words[k]) : m))
    .replace(/[\\/:*?"<>|]+/g, '_');
}

const sep = (folder) => (folder.includes('\\') ? '\\' : '/');
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

FilePilotAPI.registerStep('backup', async (params, ctx) => {
  needs(ctx, 'mongoBackup');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  if (!db) throw new Error('Name the database to back up');
  const folder = localPath(params.folder, 'a folder for the backup');
  let name = fileName(params.name || '{database}-{date}.mongo.gz', { database: db, connection: e.name });
  if (!/\.mongo\.gz$/i.test(name)) name = `${name.replace(/\.gz$/i, '')}.mongo.gz`;
  const to = `${folder}${sep(folder)}${name}`;
  const collections = list(params.collections);
  const r = await run((h) => ctx.mongoBackup(h, { db, to, collections: collections.length ? collections : undefined }));
  return { message: `Backed up ${db} on ${e.name}: ${plural(r.collections, 'collection')}, ${plural(r.documents, 'document')} → ${name}`, values: { mongoBackupFile: to, mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('restore', async (params, ctx) => {
  needs(ctx, 'mongoRestore');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  if (!db) throw new Error('Name the database to restore into');
  const from = localPath(params.file, 'the .mongo.gz backup');
  const r = await run((h) => ctx.mongoRestore(h, { db, from, backupName: snapName(e, db) }));
  return { message: `Restored ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} of ${from.split(/[\\/]/).pop()} into ${db} on ${e.name} (backed up first)`, values: { mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('export', async (params, ctx) => {
  needs(ctx, 'mongoExport');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  const collection = String(params.collection || '').trim();
  if (!db || !collection) throw new Error('Name the database and the collection');
  const format = ['json', 'jsonl', 'csv'].includes(params.format) ? params.format : 'json';
  const filter = parseQuery(params.filter, 'The filter');
  const folder = localPath(params.folder, 'a folder for the file');
  const name = fileName(params.name || `{collection}-{date}.${format}`, { collection, database: db });
  const to = `${folder}${sep(folder)}${name}`;
  const r = await run((h) => ctx.mongoExport(h, { db, collection, to, format, filter }));
  return { message: `Exported ${plural(r.documents, 'document')} of ${db}.${collection} (${e.name}) → ${name}`, values: { mongoExportFile: to, mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('import', async (params, ctx) => {
  needs(ctx, 'mongoImport');
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  const collection = String(params.collection || '').trim();
  if (!db || !collection) throw new Error('Name the database and the collection');
  const from = localPath(params.file, 'the JSON or CSV file');
  const r = await run((h) => ctx.mongoImport(h, { db, collection, from, mode: params.mode === 'upsert' ? 'upsert' : 'insert', dropFirst: params.dropFirst === true, backupName: snapName(e, db) }));
  for (const x of (r.errors || []).slice(0, 5)) await ctx.log(`Line ${x.line}: ${x.message}`);
  const msg = `Imported ${plural(r.documents, 'document')} of ${from.split(/[\\/]/).pop()} into ${db}.${collection} (${e.name})${r.failed ? `; ${r.failed} failed` : ''}`;
  return { status: r.failed ? 'warn' : 'ok', message: msg, values: { mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('copy', async (params, ctx) => {
  needs(ctx, 'mongoCopy');
  const src = await stepConn(params.from);
  const dst = await stepConn(params.to);
  const fromDb = String(params.fromDatabase || '').trim();
  const toDb = String(params.toDatabase || '').trim() || fromDb;
  if (!fromDb) throw new Error('Name the database to copy');
  if (src.e.id === dst.e.id && fromDb === toDb) throw new Error('Copy into another database (or another connection)');
  const collections = list(params.collections);
  const r = await src.run(async (a) => dst.run((b) => ctx.mongoCopy(a, { db: fromDb, to: b, toDb, collections: collections.length ? collections : undefined, backupName: snapName(dst.e, toDb) })));
  return { message: `Copied ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} of ${fromDb} (${src.e.name}) into ${toDb} (${dst.e.name}) — backed up first`, values: { mongoCount: String(r.documents) } };
});

FilePilotAPI.registerStep('command', async (params, ctx) => {
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim() || 'admin';
  let command;
  try {
    command = parseShell(String(params.command || ''));
  } catch (err) {
    throw new Error(`The command: ${err.message}`);
  }
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw new Error('Write the command as a document, e.g. { compact: "orders" }');
  if (ctx && ctx.mayChangeProduction === false && e.production) {
    const name = String(Object.keys(command)[0] || '').toLowerCase();
    if (!['ping', 'dbstats', 'collstats', 'listindexes', 'listcollections', 'count', 'distinct', 'serverstatus', 'buildinfo', 'hello'].includes(name)) throw new Error(`${e.name} is marked as production: this workflow may not change production servers (turn that on in its settings)`);
  }
  const r = await run((h) => FilePilotAPI.mongo.command(h, db, command));
  const text = shellOf(r);
  await ctx.log(text.length > 2000 ? `${text.slice(0, 2000)}…` : text);
  return { message: `Ran ${Object.keys(command)[0]} on ${db} (${e.name})${r.ok !== undefined ? `: ok ${num(r.ok)}` : ''}`, values: { mongoResult: text.slice(0, 20000) } };
});

const CONDITIONS = {
  more: (n, x) => n > x,
  fewer: (n, x) => n < x,
  any: (n) => n > 0,
  none: (n) => n === 0,
};

FilePilotAPI.registerStep('check', async (params, ctx) => {
  const { e, run } = await stepConn(params.connection);
  const db = String(params.database || '').trim();
  const collection = String(params.collection || '').trim();
  if (!db || !collection) throw new Error('Name the database and the collection');
  const filter = parseQuery(params.filter, 'The filter');
  const n = await run((h) => FilePilotAPI.mongo.count(h, db, collection, filter, { maxTimeMS: 60000 }));
  const when = CONDITIONS[params.when] ? params.when : 'any';
  const limit = Number(params.number) || 0;
  const what = `${plural(n, 'document')} of ${db}.${collection} (${e.name}) match`;
  if (CONDITIONS[when](n, limit)) return { status: 'error', message: `Stopped: ${what}${when === 'more' ? `, more than ${limit}` : when === 'fewer' ? `, fewer than ${limit}` : ''}`, values: { mongoCount: String(n) } };
  return { message: what, values: { mongoCount: String(n) } };
});
