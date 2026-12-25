// The explorer tab's workspace: one per saved connection, with its databases, collections and the tabs open.

import { connections, specOf } from './saved.js';
import { api, withConn } from './open.js';

/** conn id → workspace */
export const workspaces = new Map();

export const PAGE = 20;

export function wsOf(id) {
  if (!workspaces.has(id)) workspaces.set(id, { id, dbs: null, error: null, expanded: {}, colls: {}, tabs: [], active: null, note: null, seq: 0 });
  return workspaces.get(id);
}

export async function entryOf(id) {
  return (await connections()).find((x) => x.id === id) || null;
}

/** Run on a saved connection: m(handle) → result. */
export const on = (e, fn) => withConn(e, specOf(e), fn);

export async function loadDbs(ws, e) {
  try {
    ws.dbs = await on(e, (h) => api().databases(h));
    ws.dbs.sort((a, b) => (['admin', 'config', 'local'].includes(a.name) ? 1 : 0) - (['admin', 'config', 'local'].includes(b.name) ? 1 : 0) || a.name.localeCompare(b.name));
    ws.error = null;
  } catch (err) {
    ws.dbs = [];
    ws.error = String((err && err.message) || err);
  }
}

/** A database's collections and views, with their counts (from the metadata: at once). */
export async function loadColls(ws, e, db) {
  const list = await on(e, (h) => api().collections(h, db));
  const colls = list
    .filter((c) => !String(c.name).startsWith('system.'))
    .map((c) => ({ name: c.name, type: c.type || 'collection', options: c.options || {}, count: null }))
    .sort((a, b) => (a.type === 'view') - (b.type === 'view') || a.name.localeCompare(b.name));
  ws.colls[db] = colls;
  // Counts: only for collections (a view would run its pipeline), a few at a time.
  await Promise.all(
    colls
      .filter((c) => c.type !== 'view')
      .slice(0, 200)
      .map(async (c) => {
        c.count = await on(e, (h) => api().count(h, db, c.name, {}, { estimate: true })).catch(() => null);
      }),
  );
  return colls;
}

export function newTab(ws, db, coll) {
  const id = `t${++ws.seq}`;
  const tab = {
    id,
    db,
    coll: coll.name,
    type: coll.type,
    view: 'docs',
    q: { filter: '', sort: '', project: '', limit: PAGE, skip: 0, more: false },
    mode: 'list',
    page: 0,
    docs: null,
    count: null,
    open: {},
    editing: null,
    inserting: null,
    viewing: null,
    bulk: null,
    stats: null,
    pipeline: { name: '', stages: [{ op: '$match', body: '{\n  \n}', on: true }], out: null, previews: {}, code: null },
    schema: null,
    indexes: null,
    creating: null,
    validation: null,
  };
  ws.tabs.push(tab);
  ws.active = id;
  return tab;
}

export const shortCount = (n) => (n === null || n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n >= 1000 ? `${(n / 1e3).toFixed(1)}K` : String(n));
