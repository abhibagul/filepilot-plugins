// Open databases: one connection each, opened when first needed; running SQL.

/** id → { handle, info } */
export const opened = new Map();

export function specOf(e) {
  if (e.engine === 'sqlite') return { engine: 'sqlite', file: e.file, connection: e.connection || null, readOnly: e.readOnly || undefined };
  return { readOnly: e.readOnly || undefined, engine: e.engine, host: e.host || (e.via ? '127.0.0.1' : ''), port: e.port || undefined, user: e.user, secret: `pw-${e.id}`, database: e.database || undefined, tls: e.tls || undefined, via: e.via || undefined };
}

/** Databases being opened now: a second call waits for the first. */
const opening = new Map();

export async function connect(e, opener) {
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
export async function q(e, sql, params, maxRows) {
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
export async function letGo(id) {
  const o = opened.get(id);
  opened.delete(id);
  if (o) await FilePilotAPI.db.close(o.handle).catch(() => {});
}

export const rowsOf = (r) => (r && r[0] ? r[0].rows : []);
export const first = (r) => (rowsOf(r)[0] || [])[0];
