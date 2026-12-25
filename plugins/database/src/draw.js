// Drawing pieces used by every tab.

export function engineLabel(e) {
  return { mysql: 'MySQL / MariaDB', mariadb: 'MariaDB', postgres: 'PostgreSQL', sqlite: 'SQLite' }[e.engine] || e.engine;
}

/** The saved SSH servers, asked again after 30 seconds (a name changed, a server added). */
let serversKept = null;
export async function serversList() {
  if (!serversKept || Date.now() - serversKept.at > 30000) serversKept = { at: Date.now(), list: await FilePilotAPI.db.servers().catch(() => []) };
  return serversKept.list;
}

export async function serverName(id) {
  if (!id) return '';
  const list = await serversList();
  return (list.find((s) => s.id === id) || {}).name || 'a saved server';
}

export const initials = (s) => String(s || '?').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'DB';
export const shortCount = (n) => (n === null || n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));

/** The table's name without the site's prefix (wp_), when every table has it. */
export function prefixOf(list) {
  const names = list.map((t) => t.name);
  const m = names.length > 2 && names[0].match(/^([a-z0-9]+_)/i);
  return m && names.every((n) => n.startsWith(m[1])) ? m[1] : '';
}
