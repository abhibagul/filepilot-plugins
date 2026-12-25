// Open connections: one each, opened when first needed and again when FilePilot lost it.

/** id → { handle, info } */
export const opened = new Map();
const opening = new Map();

/** FilePilot's MongoDB, or a clear word that this FilePilot has none. */
export function api() {
  if (typeof FilePilotAPI === 'undefined' || !FilePilotAPI.mongo) throw new Error('MongoDB explorer needs FilePilot 0.9.1 or later: update FilePilot');
  return FilePilotAPI.mongo;
}

export async function connect(e, spec) {
  const have = opened.get(e.id);
  if (have) return have;
  if (opening.has(e.id)) return opening.get(e.id);
  const p = (async () => {
    const info = await api().open(spec);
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

/** Run `fn(handle)` on a saved connection; one FilePilot closed (a restart, a sleep) is opened again, once. */
export async function withConn(e, spec, fn) {
  let o = await connect(e, spec);
  try {
    return await fn(o.handle, o.info);
  } catch (err) {
    if (!/not open/i.test(String(err && err.message))) throw err;
    opened.delete(e.id);
    o = await connect(e, spec);
    return fn(o.handle, o.info);
  }
}

export async function letGo(id) {
  const o = opened.get(id);
  opened.delete(id);
  if (o) await api().close(o.handle).catch(() => {});
}
