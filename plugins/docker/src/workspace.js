// The workspace of a server's tab: its tabs, kept between restarts, and following what changes.

import { serverKey } from './docker.js';

/** Per server: its open tabs (containers, projects, tools), the one in front, what to say. */
export const spaces = new Map();
/** Where the side panel asked the tab to go (before it opens or comes to the front). */
export const pending = new Map();

export function wsOf(ctx) {
  const k = serverKey(ctx);
  if (!spaces.has(k)) spaces.set(k, { key: k, tabs: [], active: 'overview', note: null, restored: false, collapsed: {}, run: null, since: '1h', lastDraw: null, busy: false });
  return spaces.get(k);
}

export const tabOf = (ws, id) => ws.tabs.find((t) => t.id === id) || null;

export function openTab(ws, id) {
  let t = tabOf(ws, id);
  if (!t) {
    if (id.startsWith('c:')) t = { id, kind: 'container', name: id.slice(2), view: 'log', follow: true, tail: 300, level: 'all', shown: new Set(), path: '/', file: null, samples: [] };
    else if (id.startsWith('p:')) t = { id, kind: 'project', name: id.slice(2), follow: true, yaml: null, base: null, file: null, said: null };
    else if (id === 'storage') t = { id, kind: 'storage', seg: 'images', pullRef: '' };
    else if (id === 'run') t = { id, kind: 'run' };
    else if (id === 'activity') t = { id, kind: 'activity', since: '1h' };
    else return null;
    ws.tabs.push(t);
  }
  ws.active = id;
  return t;
}

export function closeTab(ws, id) {
  const at = ws.tabs.findIndex((t) => t.id === id);
  if (at < 0) return;
  ws.tabs.splice(at, 1);
  if (ws.active === id) ws.active = (ws.tabs[Math.min(at, ws.tabs.length - 1)] || {}).id || 'overview';
}

export async function saveWs(ws) {
  const text = JSON.stringify({ tabs: ws.tabs.map((t) => t.id), active: ws.active });
  if (text === ws.savedText) return;
  ws.savedText = text;
  await FilePilotAPI.saveSetting(`ws:${ws.key}`, text).catch(() => {});
}

export async function restoreWs(ws) {
  ws.restored = true;
  try {
    const saved = JSON.parse((await FilePilotAPI.getSetting(`ws:${ws.key}`)) || 'null');
    if (!saved || !Array.isArray(saved.tabs)) return;
    for (const id of saved.tabs.map(String).slice(0, 30)) openTab(ws, id);
    ws.active = saved.tabs.includes(saved.active) ? String(saved.active) : 'overview';
    ws.savedText = JSON.stringify({ tabs: ws.tabs.map((t) => t.id), active: ws.active });
  } catch {
    /* nothing kept */
  }
}

// Following: the tab in front is drawn again every few seconds while it shows a log or CPU and memory.
const FOLLOW_MS = 5000;
let timer = null;
export let tickAt = 0;
// The overview is read again every 15 s (its CPU and memory lines grow).
const OVERVIEW_MS = 15000;
export const following = (ws) => {
  if (ws.active === 'overview') return true;
  const t = tabOf(ws, ws.active);
  return !!(t && t.follow && (t.kind === 'project' || (t.kind === 'container' && t.view === 'log')));
};
export function keepFollowing() {
  const on = [...spaces.values()].filter(following);
  if (timer || !on.length) return;
  const wait = on.some((ws) => ws.active !== 'overview') ? FOLLOW_MS : OVERVIEW_MS;
  timer = setTimeout(() => {
    timer = null;
    tickAt = Date.now();
    FilePilotAPI.refreshPanel('docker');
  }, wait);
}
