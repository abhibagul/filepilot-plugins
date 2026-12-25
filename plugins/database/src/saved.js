// Saved databases: the list in the side panel, kept in the settings (passwords as secrets).

import { letGo } from './open.js';
import { workspaces } from './workspace.js';

/** @type {Array<any> | null} */
let saved = null;

export async function entries() {
  if (saved) return saved;
  try {
    const v = JSON.parse((await FilePilotAPI.getSetting('databases')) || '[]');
    saved = Array.isArray(v) ? v : [];
  } catch {
    saved = [];
  }
  return saved;
}

export async function store() {
  await FilePilotAPI.saveSetting('databases', JSON.stringify(saved || []));
}

const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function addEntry(e, password) {
  const list = await entries();
  // The same database again: update it.
  const same = list.find((x) => x.engine === e.engine && (x.via || null) === (e.via || null) && (x.host || '') === (e.host || '') && Number(x.port || 0) === Number(e.port || 0) && (x.user || '') === (e.user || '') && (x.database || '') === (e.database || '') && (x.file || '') === (e.file || '') && (x.connection || null) === (e.connection || null));
  const entry = same ? Object.assign(same, e, { id: same.id }) : { ...e, id: newId() };
  if (!same) list.unshift(entry);
  if (password !== undefined && entry.engine !== 'sqlite') await FilePilotAPI.saveSecret(`pw-${entry.id}`, String(password));
  await store();
  return entry;
}

export async function removeEntry(id) {
  const list = await entries();
  saved = list.filter((x) => x.id !== id);
  await FilePilotAPI.saveSecret(`pw-${id}`, '');
  await store();
  for (const w of workspaces.values()) w.nodes = null;
  await letGo(id);
}

export async function entryByName(name) {
  const list = await entries();
  const n = String(name || '').trim().toLowerCase();
  if (!n) throw new Error('Name the database, as it is saved in Database explorer');
  const e = list.find((x) => x.id === name) || list.find((x) => x.name.toLowerCase() === n) || list.find((x) => (x.database || '').toLowerCase() === n);
  if (!e) throw new Error(`No database named “${name}” in Database explorer. Saved: ${list.map((x) => x.name).join(', ') || 'none yet'}`);
  return e;
}
