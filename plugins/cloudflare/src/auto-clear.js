// After changes on servers: clear the sites that ask for it; a token that stops working, said once.

import { plural } from '../../../shared/format.js';
import { accounts } from './accounts.js';
import { listZones, loadZones } from './api.js';
import { allOptions, clearSet, siteOptions } from './clears.js';
import { locateAll } from './places.js';
import { remember } from './history.js';

/**
 * Files changed on servers (uploaded, deleted, renamed, back from the bin):
 * for the sites with "Clear after I change files" on, their addresses are
 * cleared, a few seconds after the changes stop. A rename clears the old
 * address. Never a question: only what is found by itself.
 */
FilePilotAPI.onChange(async (changes) => {
  const all = await allOptions();
  if (!Object.values(all).some((o) => o && o.autoClear)) return;
  const zones = await listZones();
  /** @type {Map<string, { zone: Zone, files: string[], folders: string[], via: Set<string>, kinds: Set<string> }>} */
  const groups = new Map();
  /** @type {Map<string, any[]>} */
  const byConn = new Map();
  for (const c of changes) {
    // A rename is cleared at its old address (the new one was never cached).
    const item = c.change === 'rename' && c.from ? { ...c, path: c.from, url: c.fromUrl || null, name: c.from.split('/').pop() } : c;
    const conn = c.connection ? c.connection.id || c.connection.name : 'local';
    byConn.set(conn, [...(byConn.get(conn) || []), item]);
  }
  for (const [conn, list] of byConn) {
    for (const l of await locateAll(list, zones, conn, null)) {
      if (!l.zone || !l.url || !(all[l.zone.id] && all[l.zone.id].autoClear)) continue;
      const g = groups.get(l.zone.id) || { zone: l.zone, files: [], folders: [], via: new Set(), kinds: new Set() };
      // A renamed item may have been a folder: its old address is cleared as a folder too.
      if (l.f.isDir || l.f.change === 'rename') g.folders.push(l.url);
      if (!l.f.isDir) g.files.push(l.url);
      if (l.f.connection) g.via.add(l.f.connection.name);
      g.kinds.add(l.f.change || 'upload');
      groups.set(l.zone.id, g);
    }
  }
  if (!groups.size) return;
  /** @type {string[]} */
  const said = [];
  /** @type {string[]} */
  const failed = [];
  for (const g of groups.values()) {
    // One site that cannot be cleared does not keep the others from it.
    try {
      await clearSet(g.zone, g.files, g.folders, await siteOptions(g.zone.id));
    } catch (e) {
      failed.push(`${g.zone.name}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    const what = [g.files.length && plural(g.files.length, 'file'), g.folders.length && !g.kinds.has('rename') && plural(g.folders.length, 'folder')].filter(Boolean).join(' and ') || plural(g.folders.length, 'item');
    const how = [...g.kinds].map((k) => ({ upload: 'upload', delete: 'delete', rename: 'rename', restore: 'restore' })[k] || k).join(', ');
    await remember(g.zone, what, `After ${how}${g.via.size ? ` · ${[...g.via].join(', ')}` : ''}`);
    said.push(`${what} on ${g.zone.name}`);
  }
  if (failed.length && !said.length) throw new Error(`Not cleared after your changes: ${failed.join('; ')}`);
  return `cleared ${said.join(', ')} after your changes${failed.length ? `; not cleared: ${failed.join('; ')}` : ''}`;
});

// ── A token that stops working: said once, soon after FilePilot starts ────

const tokenCheck = typeof setTimeout === 'function' ? setTimeout(async () => {
  try {
    if (!(await accounts()).length) return;
    const { problems } = await loadZones(true);
    for (const p of problems) await FilePilotAPI.notify(`Token “${p.account.label}” no longer works`, `${p.message}. Its sites are not cleared until you fix it (Cloudflare panel → Tokens).`);
  } catch (_) {
    // Offline: said when it is used.
  }
}, 20000) : null;
// (Never keeps a test run waiting.)
if (tokenCheck && typeof (/** @type {any} */ (tokenCheck)).unref === 'function') /** @type {any} */ (tokenCheck).unref();
