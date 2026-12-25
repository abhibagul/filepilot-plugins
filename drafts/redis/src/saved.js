// Saved connections, kept in the settings; passwords as secrets (pw-<id>).

let saved = null;

export async function connections() {
  if (saved) return saved;
  try {
    const v = JSON.parse((await FilePilotAPI.getSetting('connections')) || '[]');
    saved = Array.isArray(v) ? v : [];
  } catch {
    saved = [];
  }
  return saved;
}

const store = () => FilePilotAPI.saveSetting('connections', JSON.stringify(saved || []));
const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function addConnection(e, password) {
  const list = await connections();
  const same = e.id ? list.find((x) => x.id === e.id) : null;
  const entry = same ? Object.assign(same, e) : { ...e, id: newId() };
  if (!same) list.unshift(entry);
  if (password !== undefined && password !== null && password !== '') {
    await FilePilotAPI.saveSecret(`pw-${entry.id}`, String(password));
    entry.hasPassword = true;
  }
  await store();
  return entry;
}

export async function removeConnection(id) {
  saved = (await connections()).filter((x) => x.id !== id);
  await FilePilotAPI.saveSecret(`pw-${id}`, '');
  await store();
}

export async function byName(name) {
  const list = await connections();
  const n = String(name || '').trim().toLowerCase();
  const e = list.find((x) => x.id === name) || list.find((x) => String(x.name || '').toLowerCase() === n);
  if (!e) throw new Error(`No connection named “${name}” in Redis explorer. Saved: ${list.map((x) => x.name).join(', ') || 'none yet'}`);
  return e;
}

/** "cache.example.com:6380", or "127.0.0.1:6379 through prod-web". */
export const where = (e, serverName) => `${e.host || '127.0.0.1'}:${e.port || 6379}${e.via ? ` through ${serverName || 'a saved server'}` : ''}`;
