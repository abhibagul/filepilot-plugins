// Workflow blocks: run a command; delete the keys a pattern finds (e.g. a cache after a deploy).

import { plural } from '../../../shared/format.js';
import { byName } from './saved.js';
import { close, cmd, productionOf } from './client.js';
import { consoleRefusal } from './explorer.js';
import { isWrite, parseLine, showReply } from './resp.js';

/** A change on a production connection only in a workflow allowed to change production servers. */
async function mayChange(e, ctx, what) {
  if (e.readOnly) throw new Error(`${e.name} is read only in Redis explorer: ${what} is not run`);
  if ((await productionOf(e)) && !(ctx && ctx.mayChangeProduction)) throw new Error(`${e.name} is a production connection: this workflow may not change production servers (its settings)`);
}

const dbOf = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return 0;
  if (!/^\d+$/.test(s)) throw new Error('The database is a number (0, 1, …)');
  return Number(s);
};

FilePilotAPI.registerStep('command', async (params, ctx) => {
  const e = await byName(params.connection);
  const db = dbOf(params.database);
  const line = String(params.command || '').trim();
  const args = parseLine(line);
  const why = consoleRefusal(args, false);
  if (why) throw new Error(why);
  if (String(args[0]).toLowerCase() === 'select') throw new Error('Choose the database in the block’s Database field');
  const writes = isWrite(args);
  try {
    if (writes) await mayChange(e, ctx, line);
    const r = await cmd(e, args, db);
    const text = typeof r === 'string' ? r : showReply(r);
    if (ctx && ctx.log) ctx.log(`${line}\n${showReply(r)}`);
    return { message: `Ran ${String(args[0]).toUpperCase()} on ${e.name}: ${text.length > 120 ? `${text.slice(0, 120)}…` : text}`, values: { redisResult: text } };
  } finally {
    await close(e.id);
  }
});

FilePilotAPI.registerStep('delete', async (params, ctx) => {
  const e = await byName(params.connection);
  const db = dbOf(params.database);
  const pattern = String(params.pattern || '').trim();
  if (!pattern) throw new Error('Give the pattern of the keys to delete, e.g. cache:page:*');
  if (/^\*+$/.test(pattern)) throw new Error('“*” is every key: to empty a database, run FLUSHDB with “Redis: run a command”');
  try {
    await mayChange(e, ctx, `deleting ${pattern}`);
    let cursor = '0';
    let found = 0;
    let deleted = 0;
    do {
      // Stop pressed: the keys deleted so far stay deleted.
      const going = ctx && ctx.progress ? await ctx.progress(found, 0, `${plural(found, 'key')} found`).catch(() => true) : true;
      if (going === false) throw new Error(`Stopped after deleting ${plural(deleted, 'key')}`);
      const r = await cmd(e, ['SCAN', cursor, 'MATCH', pattern, 'COUNT', '1000'], db);
      cursor = String(r[0]);
      const keys = r[1] || [];
      found += keys.length;
      if (keys.length) {
        try {
          deleted += await cmd(e, ['UNLINK', ...keys], db);
        } catch {
          deleted += await cmd(e, ['DEL', ...keys], db);
        }
      }
    } while (cursor !== '0');
    return { message: `Deleted ${plural(deleted, 'key')} matching ${pattern} on ${e.name} (db${db})`, values: { redisCount: String(deleted) } };
  } finally {
    await close(e.id);
  }
});
