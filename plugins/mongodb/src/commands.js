// Right-click a site's .env (or another settings file): open the MongoDB it uses.

import { findUris, isLocalHost } from './config.js';
import { addConnection, splitUri, uriParts } from './saved.js';
import { api, letGo } from './open.js';
import { workspaces } from './workspace.js';

FilePilotAPI.registerCommand('open-site-mongo', async (ctx) => {
  const file = ctx.files[0];
  if (!file) return { status: 'error', message: 'Choose a settings file (.env)' };
  const text = await ctx.readText(file.path);
  const found = findUris(text);
  if (!found.length) return { status: 'error', message: `${file.name} holds no MongoDB address (mongodb:// or mongodb+srv://)` };
  const x = found[0];
  const split = splitUri(x.uri);
  const p = uriParts(split.uri);
  const conn = ctx.connection;
  const local = p && !p.srv && p.hosts.every((h) => isLocalHost(h));
  let via = null;
  if (conn && local) {
    const ssh = (await api().servers().catch(() => [])).find((s) => s.id === conn.id);
    if (!ssh) return { status: 'error', message: `${file.name} uses a MongoDB only its server can reach (${p.hosts[0]}), and ${conn.name} has no SSH. Connect to the server with SFTP to open it.` };
    via = conn.id;
  }
  const e = await addConnection({ name: `${(p && p.database) || 'MongoDB'} (${conn ? conn.name : 'this computer'})`, uri: split.uri, via, production: !!(conn && conn.production), from: file.path }, split.password);
  await letGo(e.id);
  workspaces.delete(e.id);
  await ctx.openTab('explorer', { title: e.name, state: { conn: e.id } });
  return { message: `Opened ${x.key} of ${file.name}${found.length > 1 ? ` (it has ${found.length} MongoDB addresses: the first)` : ''}` };
});
