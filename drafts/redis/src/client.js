// A connection to a saved Redis: opened when first needed (signed in, named), one command at a time, the database
// chosen before each command that needs another.

import { RedisError, encode, readReply } from './resp.js';

/** id → { sock, queue, db, send } */
const conns = new Map();

export function net() {
  if (typeof FilePilotAPI === 'undefined' || !FilePilotAPI.net) throw new Error('Redis explorer needs FilePilot 0.9.1 or later (network connections): update FilePilot');
  return FilePilotAPI.net;
}

async function open(e) {
  const sock = await net().connect({ host: e.host || (e.via ? '127.0.0.1' : ''), port: Number(e.port) || 6379, tls: !!e.tls, insecureTls: !!e.insecureTls, via: e.via || undefined });
  const c = { sock, queue: Promise.resolve(), db: 0 };
  c.send = async (args) => {
    await sock.write(encode(args));
    const r = await readReply(sock, { timeout: 30000 });
    if (r instanceof RedisError) throw r;
    return r;
  };
  try {
    const password = e.hasPassword ? await FilePilotAPI.getSecret(`pw-${e.id}`) : null;
    if (password) await c.send(e.user ? ['AUTH', e.user, password] : ['AUTH', password]);
    await c.send(['CLIENT', 'SETNAME', 'filepilot']).catch(() => {});
  } catch (err) {
    await sock.close().catch(() => {});
    throw new Error(/WRONGPASS|invalid password|NOAUTH|invalid username/i.test(String(err.message)) ? 'Redis did not accept the user name or password' : err.message);
  }
  return c;
}

async function conn(e) {
  let c = conns.get(e.id);
  if (!c || c.sock.closed) {
    c = await open(e);
    conns.set(e.id, c);
  }
  return c;
}

/** Run `work(c)` after the commands before it (replies come back in order); a broken connection is dropped. */
async function inTurn(e, db, work) {
  const c = await conn(e);
  const run = async () => {
    if (db !== undefined && db !== null && Number(db) !== c.db) {
      await c.send(['SELECT', String(db)]);
      c.db = Number(db);
    }
    return work(c);
  };
  const p = c.queue.then(run, run);
  c.queue = p.catch(() => {});
  try {
    return await p;
  } catch (err) {
    if (err instanceof RedisError) throw new Error(err.message);
    conns.delete(e.id);
    await c.sock.close().catch(() => {});
    throw err;
  }
}

/** One command (an array of words) in database `db`. */
export const cmd = (e, args, db) => inTurn(e, db, (c) => c.send(args));

/** Several commands sent together, their replies in order: [reply | Error]. */
export const pipeline = (e, list, db) =>
  inTurn(e, db, async (c) => {
    const parts = list.map(encode);
    const all = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
    let at = 0;
    for (const b of parts) {
      all.set(b, at);
      at += b.length;
    }
    await c.sock.write(all);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const r = await readReply(c.sock, { timeout: 30000 });
      out.push(r instanceof RedisError ? new Error(r.message) : r);
    }
    return out;
  });

/** Marked as production: by the person in this plugin, or the SSH server it goes through is. */
export async function productionOf(e) {
  if (e.production) return true;
  if (!e.via) return false;
  const c = await conn(e);
  return !!c.sock.production;
}

export async function close(id) {
  const c = conns.get(id);
  conns.delete(id);
  if (c) await c.sock.close().catch(() => {});
}
