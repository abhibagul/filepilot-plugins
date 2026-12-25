// Right-click commands: open a site's database, open an SQLite file.

import { isLocalHost, parseSiteConfig } from './config.js';
import { addEntry } from './saved.js';
import { letGo, opened } from './open.js';
import { txTabOn } from './transactions.js';
import { loadNodes, workspaces, wsEntries, wsKey, wsOf } from './workspace.js';
import { tabFor } from './side-panel.js';

FilePilotAPI.registerCommand('open-site-db', async (ctx) => {
  const file = ctx.files[0];
  if (!file) return { status: 'error', message: 'Choose a site settings file (wp-config.php, .env, configuration.php)' };
  const text = await ctx.readText(file.path);
  const found = parseSiteConfig(file.name, text);
  if (!found) return { status: 'error', message: `${file.name} names no database FilePilot can read (it reads WordPress, Laravel and other .env files, and Joomla)` };
  if (found.engine === 'sqlite') return { status: 'error', message: `This site uses a SQLite file (${found.file}): right-click that file and choose Open in Database explorer` };
  const conn = ctx.connection;
  const local = !conn;
  const sshServer = conn && (await FilePilotAPI.db.servers().catch(() => [])).find((s) => s.id === conn.id);
  let spec;
  if (local) spec = { via: null, host: found.host };
  else if (sshServer) spec = { via: conn.id, host: isLocalHost(found.host) ? '127.0.0.1' : found.host };
  else if (!isLocalHost(found.host)) spec = { via: null, host: found.host };
  else return { status: 'error', message: `${found.kind} uses a database only its server can reach (${found.host}), and ${conn.name} has no SSH. Connect to the server with SFTP to open it, or ask your host for remote database access and add it in the Databases panel.` };
  if (found.socket) await ctx.log(`The site uses the socket ${found.socket}; FilePilot connects over TCP instead (port ${found.port || 3306}).`);
  const where = conn ? conn.name : 'this computer';
  const e = await addEntry(
    {
      name: `${found.database || found.kind} (${where})`,
      engine: found.engine,
      via: spec.via,
      host: spec.host,
      port: found.port || null,
      user: found.user,
      database: found.database,
      tls: 'prefer',
      prefix: found.prefix || '',
      from: file.path,
    },
    found.password,
  );
  // Opened again with what the file says now (its password may have changed): the old connection closed, unless
  // an SQL tab holds a transaction on it.
  if (!txTabOn(e.id)) await letGo(e.id);
  for (const w of workspaces.values()) w.nodes = null;
  const t = tabFor(e, conn ? conn.name : '');
  await ctx.openTab('browser', t);
  const ws = wsOf(wsKey(t.state));
  await loadNodes(ws, await wsEntries(t.state));
  const n = (ws.nodes || []).find((x) => x.entry.id === e.id && !x.error);
  if (n) {
    ws.expanded[n.key] = true;
    ws.current = n.key;
  }
  return { message: `Opened ${found.kind}'s database ${found.database}` };
});

FilePilotAPI.registerCommand('open-sqlite', async (ctx) => {
  const file = ctx.files[0];
  if (!file) return { status: 'error', message: 'Choose a SQLite file' };
  const info = await ctx.openDatabase({ engine: 'sqlite', file: file.path });
  const e = await addEntry({ name: ctx.connection ? `${file.name} (${ctx.connection.name})` : file.name, engine: 'sqlite', file: file.path, connection: ctx.connection ? ctx.connection.id : null });
  if (opened.get(e.id) && opened.get(e.id).handle !== info.handle) await letGo(e.id);
  opened.set(e.id, { handle: info.handle, info });
  await ctx.openTab('browser', tabFor(e, ''));
  return { message: `Opened ${file.name}${ctx.connection ? ' (a copy: Save to server puts changes back)' : ''}` };
});
