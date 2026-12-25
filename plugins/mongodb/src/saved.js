// Saved connections: the list in the side panel, kept in the settings; passwords as secrets (pw-<id>), never in
// the settings or the connection string kept.

/** @type {Array<any> | null} */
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

export async function store() {
  await FilePilotAPI.saveSetting('connections', JSON.stringify(saved || []));
}

const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A connection string without its password, and the password: mongodb://user:pw@host → { uri: mongodb://user@host, password: pw }.
 * The password is %-decoded, as the driver reads it.
 */
export function splitUri(uri) {
  const text = String(uri || '').trim();
  const m = /^(mongodb(?:\+srv)?:\/\/)([^@/]*)@(.*)$/i.exec(text);
  if (!m) return { uri: text, password: undefined };
  const colon = m[2].indexOf(':');
  if (colon < 0) return { uri: text, password: undefined };
  let password = m[2].slice(colon + 1);
  try {
    password = decodeURIComponent(password);
  } catch {
    // Kept as written.
  }
  return { uri: `${m[1]}${m[2].slice(0, colon)}@${m[3]}`, password };
}

/** What a connection string says, for the form: its user, hosts, database, and whether it is Atlas. */
export function uriParts(uri) {
  const m = /^mongodb(\+srv)?:\/\/(?:([^@/:]*)(?::[^@/]*)?@)?([^/?]*)\/?([^?]*)\??(.*)$/i.exec(String(uri || '').trim());
  if (!m) return null;
  let user = m[2] || '';
  try {
    user = decodeURIComponent(user);
  } catch {
    // Kept as written.
  }
  const params = Object.fromEntries(
    m[5]
      .split('&')
      .filter(Boolean)
      .map((p) => p.split('=').map((x) => decodeURIComponent(x || ''))),
  );
  return { srv: !!m[1], user, hosts: m[3].split(',').filter(Boolean), database: m[4] || '', params, atlas: /\.mongodb\.net$/i.test(m[3].split(',')[0] || '') };
}

/** The name a connection is shown by when none was given. */
export function defaultName(e) {
  if (e.uri) {
    const p = uriParts(e.uri);
    if (p && p.hosts[0]) return p.atlas ? p.hosts[0].split('.')[0] : p.hosts[0];
  }
  return e.host ? `${e.host}${e.port ? `:${e.port}` : ''}` : 'MongoDB';
}

/** Save a connection (the same one again: updated); `password` given only when typed. */
export async function addConnection(e, password) {
  const list = await connections();
  const same = e.id ? list.find((x) => x.id === e.id) : list.find((x) => (x.uri || '') === (e.uri || '') && (x.host || '') === (e.host || '') && Number(x.port || 0) === Number(e.port || 0) && (x.via || null) === (e.via || null) && (x.user || '') === (e.user || ''));
  const entry = same ? Object.assign(same, e, { id: same.id }) : { ...e, id: newId() };
  if (!same) list.unshift(entry);
  if (password !== undefined && password !== null) {
    await FilePilotAPI.saveSecret(`pw-${entry.id}`, String(password));
    entry.hasPassword = String(password) !== '';
  }
  await store();
  return entry;
}

export async function removeConnection(id) {
  const list = await connections();
  saved = list.filter((x) => x.id !== id);
  await FilePilotAPI.saveSecret(`pw-${id}`, '');
  await store();
}

/** A saved connection by its name or id (workflow steps name it). */
export async function byName(name) {
  const list = await connections();
  const n = String(name || '').trim().toLowerCase();
  if (!n) throw new Error('Name the connection, as it is saved in MongoDB explorer');
  const e = list.find((x) => x.id === name) || list.find((x) => String(x.name || '').toLowerCase() === n);
  if (!e) throw new Error(`No connection named “${name}” in MongoDB explorer. Saved: ${list.map((x) => x.name).join(', ') || 'none yet'}`);
  return e;
}

/** What FilePilotAPI.mongo.open gets for a saved connection. */
export function specOf(e) {
  return {
    uri: e.uri || undefined,
    host: e.uri ? undefined : e.host || (e.via ? '127.0.0.1' : undefined),
    port: e.uri ? undefined : e.port || undefined,
    user: e.uri ? undefined : e.user || undefined,
    authSource: e.authSource || undefined,
    secret: e.hasPassword ? `pw-${e.id}` : undefined,
    tls: e.tls || undefined,
    via: e.via || undefined,
    readOnly: e.readOnly || undefined,
    production: e.production || undefined,
  };
}
