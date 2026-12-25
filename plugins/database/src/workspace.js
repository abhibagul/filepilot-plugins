// Workspaces: one per open tab (a server's databases, or one database), with its tabs, kept between restarts.

import { eachAtOnce } from '../../../shared/async.js';
import { entries } from './saved.js';
import { connect, q, rowsOf } from './open.js';
import { containers, engineOf, tables } from './describe.js';

export const PAGE_SIZES = [50, 100, 500];
/** Tables drawn in the list per database (the rest on request): a click stays quick with thousands. */
export const TREE_MAX = 400;
export const SQL_ROWS = 500;
export const HISTORY = 20;

// ── Workspaces: one per open tab (a server's databases, or one database) ──

/** Saved grid changes kept for undo, a workspace. */
export const CHANGES = 100;

/** SQL changing this many rows or more is shown first, and the table backed up. */
export const BIG_CHANGE = 1000;

/** Tool tabs, by kind: their titles. */
export const TOOL_TABS = { diagram: 'Diagram', routines: 'Routines', staging: 'Copy to staging', newtable: 'New table', backups: 'Backups', changes: 'Saved changes', compare: 'Compare and copy', wp: 'WordPress', users: 'Users', activity: 'Running now' };

/** The Tools menu at the foot of the list: [tool, label]. */
export const TOOL_MENU = [
  ['newtable', 'New table'],
  ['diagram', 'Diagram of the tables'],
  ['routines', 'Routines, triggers and views'],
  ['replace', 'Find and replace'],
  ['staging', 'Copy this site to staging'],
  ['backups', 'Backups FilePilot made'],
  ['changes', 'Undo saved changes'],
  ['compare', 'Compare and copy'],
  ['wp', 'WordPress tools'],
  ['users', 'Users and permissions'],
  ['activity', 'Running now'],
];

/** The mark before a tool tab's title. */
export const TAB_MARKS = { diagram: '⊞', routines: 'ƒ', staging: '⇉', replace: '⇄', add: '+', newtable: '+', backups: '⛁', changes: '↶', compare: '≠', wp: 'W', users: '☺', activity: '◔', csv: '⇪' };

/** The name a database's backups are kept under: its name and the saved entry, so two "shop" databases never share them. */
export const snapName = (n) => `${n.label} (${n.entry.id})`;

/** key → what its tab shows */
export const workspaces = new Map();

export function wsKey(state) {
  return state && state.server ? `server:${state.server}` : `db:${state && state.db}`;
}

/** The saved databases a tab shows: all through its server, or the one it was opened for. */
export async function wsEntries(state) {
  const list = await entries();
  if (state && state.server) return list.filter((e) => e.via === state.server);
  const e = list.find((x) => x.id === (state && state.db));
  if (!e) return [];
  return e.via ? list.filter((x) => x.via === e.via) : [e];
}

export function wsOf(key) {
  if (!workspaces.has(key)) workspaces.set(key, { nodes: null, expanded: {}, tables: {}, tabs: [], active: null, current: null, found: null, note: null, seq: 0, errors: {}, pending: null });
  return workspaces.get(key);
}

/** The tabs a workspace had open, kept for next time (tables by name, queries with their SQL). */
export async function saveWs(key, ws) {
  const tabs = ws.tabs
    .filter((t) => t.kind === 'table' || t.kind === 'query')
    .map((t) => (t.kind === 'table' ? { kind: 'table', node: t.node, name: t.table.name } : { kind: 'query', node: t.node, label: t.label, sql: String(t.sql || '').slice(0, 20000) }));
  const text = JSON.stringify({ tabs, active: ws.active, seq: ws.seq, history: (ws.history || []).slice(0, HISTORY), pinned: ws.pinned || [], changes: (ws.changes || []).slice(0, CHANGES), snippets: ws.snippets || [], autoBackup: ws.autoBackup !== false });
  // Most clicks change none of it: written only when it did.
  if (text === ws.savedText) return;
  ws.savedText = text;
  await FilePilotAPI.saveSetting(`ws:${key}`, text).catch(() => {});
}

export async function restoreWs(key, ws) {
  ws.restored = true;
  let saved;
  try {
    saved = JSON.parse((await FilePilotAPI.getSetting(`ws:${key}`)) || 'null');
  } catch {
    saved = null;
  }
  if (!saved || !Array.isArray(saved.tabs)) return;
  ws.seq = Number(saved.seq) || 0;
  ws.history = Array.isArray(saved.history) ? saved.history.map(String) : [];
  ws.pinned = Array.isArray(saved.pinned) ? saved.pinned.map(String) : [];
  ws.changes = Array.isArray(saved.changes) ? saved.changes.slice(0, CHANGES) : [];
  ws.snippets = Array.isArray(saved.snippets) ? saved.snippets.filter((x) => x && x.sql).map((x) => ({ name: String(x.name || ''), sql: String(x.sql) })) : [];
  ws.autoBackup = saved.autoBackup !== false;
  for (const t of saved.tabs) {
    const n = nodeOf(ws, t.node);
    if (!n || n.error) continue;
    if (t.kind === 'table') {
      const found = (await nodeTables(ws, n)).find((x) => x.name === t.name);
      if (found && !ws.tabs.some((x) => x.id === `${n.key}#${found.name}`)) ws.tabs.push({ id: `${n.key}#${found.name}`, kind: 'table', node: n.key, table: found, page: 0, size: 100, sort: null, search: '', filters: [], view: 'data', loads: 0, preview: null, filterOpen: false });
    } else if (t.kind === 'query') {
      const id = `q${ws.tabs.length + 1}-${Math.random().toString(36).slice(2, 6)}`;
      ws.tabs.push({ id, kind: 'query', label: String(t.label || 'Query'), node: n.key, sql: String(t.sql || ''), results: null, messages: [], resultIdx: 0, ran: 0, pending: null, sort: {} });
    }
  }
  const active = saved.active && ws.tabs.find((x) => x.id === saved.active);
  ws.active = active ? active.id : (ws.tabs[0] || {}).id || null;
}

/** Saved databases opened at once: each through a server is an SSH connection of its own, and hosts limit those. */
const OPEN_AT_ONCE = 3;

/**
 * The databases (MySQL), schemas (PostgreSQL) or file (SQLite) each saved database shows. A few are opened at
 * once (one that does not answer does not keep the others waiting); the list keeps their order.
 */
export async function loadNodes(ws, list) {
  ws.errors = {};
  const each = await eachAtOnce(list, OPEN_AT_ONCE, async (e) => {
    const engine = engineOf(e);
    try {
      await connect(e);
      if (engine === 'sqlite') return [{ key: `${e.id}|`, entry: e, where: '', label: e.name.replace(/ \(.*\)$/, '') }];
      let places = await containers(e);
      if (engine === 'mysql' && e.database) places = [e.database, ...places.filter((p) => p !== e.database)];
      if (engine === 'postgres' && !places.length) places = ['public'];
      return places.map((p) => ({ key: `${e.id}|${p}`, entry: e, where: p, label: engine === 'postgres' ? (places.length === 1 ? e.database || p : `${e.database || 'postgres'} · ${p}`) : p }));
    } catch (err) {
      ws.errors[e.id] = err.message || String(err);
      return [{ key: `${e.id}|!`, entry: e, where: null, label: e.database || e.name, error: ws.errors[e.id] }];
    }
  });
  const nodes = each.flat();
  ws.nodes = nodes;
  const firstOk = nodes.find((n) => !n.error);
  if (!ws.current || !nodes.some((n) => n.key === ws.current)) ws.current = firstOk ? firstOk.key : null;
  if (firstOk && !Object.keys(ws.expanded).length) ws.expanded[firstOk.key] = true;
}

export const nodeOf = (ws, key) => (ws.nodes || []).find((n) => n.key === key) || null;

export async function nodeTables(ws, node) {
  if (ws.tables[node.key]) return ws.tables[node.key];
  try {
    return (ws.tables[node.key] = await tables(node.entry, node.where || undefined));
  } catch (err) {
    // Not kept: a timeout is not "no tables"; the next draw asks again.
    ws.note = { kind: 'error', text: `${node.label}: ${err.message || err}` };
    return [];
  }
}

/**
 * The tables of several databases of one MySQL login, or schemas of one
 * PostgreSQL database, in one question (Ctrl+P over a server's databases).
 */
export async function nodesTables(ws, nodes) {
  const byEntry = new Map();
  for (const n of nodes) if (!ws.tables[n.key] && !n.error && engineOf(n.entry) === 'mysql') byEntry.set(n.entry, [...(byEntry.get(n.entry) || []), n]);
  for (const [e, ns] of byEntry) {
    if (ns.length < 2) continue;
    const r = await q(e, `SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE, TABLE_ROWS, DATA_LENGTH + INDEX_LENGTH FROM information_schema.TABLES WHERE TABLE_SCHEMA IN (${ns.map(() => '?').join(', ')}) ORDER BY TABLE_SCHEMA, TABLE_NAME`, ns.map((n) => n.where), 20000).catch(() => null);
    if (!r) continue;
    for (const n of ns) ws.tables[n.key] = [];
    for (const x of rowsOf(r)) {
      const n = ns.find((y) => y.where === String(x[0]));
      if (n) ws.tables[n.key].push({ name: String(x[1]), db: n.where, type: /VIEW/i.test(String(x[2])) ? 'view' : 'table', rows: x[3] === null ? null : Number(x[3]), size: x[4] === null ? null : Number(x[4]) });
    }
  }
  for (const n of nodes) if (!n.error) await nodeTables(ws, n);
}

export function openTableTab(ws, node, t) {
  const id = `${node.key}#${t.name}`;
  if (!ws.tabs.some((x) => x.id === id)) ws.tabs.push({ id, kind: 'table', node: node.key, table: t, page: 0, size: 100, sort: null, search: '', filters: [], view: 'data', loads: 0, preview: null, filterOpen: false });
  ws.active = id;
  ws.current = node.key;
}

export function newQueryTab(ws, nodeKey, sql) {
  ws.seq += 1;
  const id = `q${ws.seq}`;
  ws.tabs.push({ id, kind: 'query', label: `Query ${ws.seq}`, node: nodeKey, sql: sql || '', results: null, messages: [], resultIdx: 0, ran: 0, pending: null, sort: {} });
  ws.active = id;
}

export function toolTab(ws, kind, nodeKey, label) {
  const id = `${kind}:${nodeKey}`;
  if (!ws.tabs.some((x) => x.id === id)) ws.tabs.push({ id, kind, label, node: nodeKey });
  ws.active = id;
}
