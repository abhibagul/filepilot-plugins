// The side panel: saved databases, adding one, the ones found on a server.

import { plural } from '../../../shared/format.js';
import { btn, esc, icon, notice } from '../../../shared/html.js';
import { isLocalHost, parseSiteConfig } from './config.js';
import { addEntry, entries, removeEntry, store } from './saved.js';
import { letGo, opened } from './open.js';
import { workspaces, wsKey, wsOf } from './workspace.js';
import { noTransactionOn, txTabOn } from './transactions.js';
import { engineLabel, serverName, serversList } from './draw.js';

let sideNote = null;
let adding = null;

export async function entryForm(e, via) {
  const servers = await FilePilotAPI.db.servers().catch(() => []);
  const x = e || adding || (via ? { via, host: '127.0.0.1' } : {});
  const engine = x.engine || 'mysql';
  return `<div class="fp-card fp-stack"><div class="fp-card-title">${e ? 'Settings of ' + esc(e.name) : 'Add a database'}</div>
    <div class="fp-field"><label>Name</label><input name="label" value="${esc(x.name || '')}" placeholder="Shop (live)"></div>
    <div class="fp-field"><label>Kind</label><select name="engine">${[
      ['mysql', 'MySQL / MariaDB'],
      ['postgres', 'PostgreSQL (CockroachDB too)'],
    ]
      .map(([k, l]) => `<option value="${k}" ${k === engine ? 'selected' : ''}>${l}</option>`)
      .join('')}</select></div>
    <div class="fp-field"><label>Reach it</label><select name="via"><option value="">Directly from this computer</option>${servers.map((s) => `<option value="${esc(s.id)}" ${s.id === x.via ? 'selected' : ''}>Through ${esc(s.name)} (SSH)${s.production ? ' · production' : ''}</option>`).join('')}</select>
      <div class="fp-hint">Through a server: the database's address is as that server sees it, usually 127.0.0.1.</div></div>
    <div class="fp-row"><div class="fp-field" style="flex:1 1 140px"><label>Address</label><input name="host" value="${esc(x.host || '')}" placeholder="127.0.0.1"></div><div class="fp-field" style="flex:0 0 76px"><label>Port</label><input name="port" value="${esc(x.port || '')}" placeholder="${engine === 'postgres' ? 5432 : 3306}"></div></div>
    <div class="fp-field"><label>User</label><input name="user" value="${esc(x.user || '')}"></div>
    <div class="fp-field"><label>Password</label><input type="password" name="password" value="" placeholder="${e ? 'Unchanged' : ''}"></div>
    <div class="fp-field"><label>Database</label><input name="database" value="${esc(x.database || '')}" placeholder="${engine === 'postgres' ? 'postgres' : 'Optional: choose later'}"></div>
    <div class="fp-field"><label>Encryption (TLS)</label><select name="tls">${[
      ['prefer', 'When the server offers it'],
      ['off', 'Off'],
      ['require', 'Required'],
      ['verify', 'Required, certificate checked'],
    ]
      .map(([k, l]) => `<option value="${k}" ${k === (x.tls || 'prefer') ? 'selected' : ''}>${l}</option>`)
      .join('')}</select></div>
    <div class="fp-row">${btn(e ? 'save-entry' : 'add-save', e ? 'Save' : 'Save and open', 'class="primary"')}${btn(e ? 'edit-cancel-entry' : 'add-cancel', 'Cancel')}</div></div>`;
}

export function readForm(values) {
  const port = Number(values.port);
  return {
    // "label": a field named "name" is taken out of panels (it clashes with forms' own name).
    name: String(values.label || '').trim(),
    engine: values.engine === 'postgres' ? 'postgres' : 'mysql',
    via: String(values.via || '') || null,
    host: String(values.host || '').trim(),
    port: port > 0 && port < 65536 ? port : null,
    user: String(values.user || '').trim(),
    database: String(values.database || '').trim(),
    tls: ['off', 'prefer', 'require', 'verify'].includes(String(values.tls)) ? String(values.tls) : 'prefer',
  };
}

/** The sites' databases on a saved SSH server not saved yet, read from their settings files. */
export async function findSiteDbs(server) {
  const files = await FilePilotAPI.db.findConfigs(server);
  const have = await entries();
  const out = [];
  for (const f of files) {
    const found = parseSiteConfig(f.path.split('/').pop(), f.text);
    if (!found || found.engine === 'sqlite' || !found.database) continue;
    const host = isLocalHost(found.host) ? '127.0.0.1' : found.host;
    const known = have.some((x) => x.via === server && (x.database || '') === found.database && (x.user || '') === found.user) || out.some((x) => x.found.database === found.database && x.found.user === found.user);
    if (!known) out.push({ path: f.path, found: { ...found, host } });
  }
  return out;
}

/** Save a database found on a server, with its own login. */
export async function saveFound(server, f) {
  const name = await serverName(server);
  return addEntry({ name: `${f.found.database} (${name})`, engine: f.found.engine, via: server, host: f.found.host, port: f.found.port || null, user: f.found.user, database: f.found.database, tls: 'prefer', prefix: f.found.prefix || '', from: f.path }, f.found.password);
}

/** The side panel's form, the database it edits (null: a new one), what the last scan found. */
let editing = null;
let sideFound = null;

const SIDE_STYLE = `<style>
.dbs { display: flex; flex-direction: column; gap: 14px; }
.dbs-top { display: flex; gap: 6px; }
.dbs-top > button:first-child { flex: 1; }
.dbs-top > button.dbs-ib { width: 34px; padding: 0; justify-content: center; flex: none; }
.dbs-cap { display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-muted); padding: 0 2px; }
.dbs-cap span { font-family: 'Fira Code', ui-monospace, monospace; letter-spacing: 0; }
.dbs-here { border: 1px solid color-mix(in srgb, var(--fp-brand) 35%, var(--fp-border)); background: color-mix(in srgb, var(--fp-brand) 5%, var(--fp-card)); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.dbs-here-h { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dbs-here-h b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.dbs-here p { margin: 0; font-size: 11.5px; color: var(--fp-text-2); line-height: 1.45; }
.dbs-here > button { width: 100%; }
.dbs-here .dbs-group button.dbs-ib { width: 28px; }
.dbs-here .dbs-group button.dbs-open { width: auto; }
.dbs-here > button.dbs-here-open { height: auto; min-height: 30px; padding: 2px 4px; margin: -2px -4px 0; width: calc(100% + 8px); border: 0; background: transparent; justify-content: flex-start; text-align: left; }
.dbs-here > button.dbs-here-open:hover { background: color-mix(in srgb, var(--fp-brand) 10%, transparent); }
.dbs-here-h small { font-size: 10.5px; color: var(--fp-muted); font-weight: 400; white-space: nowrap; }
.dbs-found { display: flex; flex-direction: column; gap: 4px; }
.dbs-found > div { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; background: var(--fp-card); border: 1px solid var(--fp-border); min-width: 0; }
.dbs-found > div > span { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbs-found b { font: 600 12px 'Fira Code', ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-found small { font-size: 10.5px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-here .dbs-found button { width: auto; height: 26px; padding: 0 10px; flex: none; }
.dbs-group { border: 1px solid var(--fp-border); border-radius: 12px; background: var(--fp-card); overflow: hidden; }
.dbs-gh { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 6px 8px 6px 12px; border: 0; border-radius: 0; background: var(--fp-sunken); border-bottom: 1px solid var(--fp-border); justify-content: flex-start; text-align: left; }
.dbs-gh:hover { background: var(--fp-hover); }
.dbs-gh > span { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
.dbs-gh b { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-gh small { font-size: 10.5px; color: var(--fp-muted); font-weight: 400; }
.dbs-row { display: flex; align-items: center; gap: 2px; padding-right: 4px; min-width: 0; }
.dbs-row + .dbs-row { border-top: 1px solid var(--fp-border); }
.dbs-row:hover { background: var(--fp-hover); }
.dbs-row > button.dbs-open { flex: 1; min-width: 0; height: auto; min-height: 38px; padding: 6px 6px 6px 12px; border: 0; background: transparent; justify-content: flex-start; gap: 9px; text-align: left; font-weight: 400; }
.dbs-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--fp-brand); }
.dbs-dot.pg { background: var(--fp-info); }
.dbs-dot.lite { background: var(--fp-warn); }
.dbs-name { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbs-name b { font: 500 12px 'Fira Code', ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbs-name small { font-size: 10.5px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.dbs-ib { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--fp-muted); justify-content: center; flex: none; }
button.dbs-ib:hover { background: var(--fp-sunken); color: var(--fp-text); }
button.dbs-ib.bad:hover { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 10%, transparent); }
.dbs-empty { border: 1px dashed var(--fp-border-2); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 10px; font-size: 12px; color: var(--fp-text-2); }
.dbs-empty b { color: var(--fp-text); font-size: 13px; }
.dbs-here button.dbx-ghost { height: 28px; border: 0; background: transparent; color: var(--fp-text-2); font-weight: 500; }
.dbs-here button.dbx-ghost:hover { background: var(--fp-hover); color: var(--fp-text); }
.dbs-empty ol { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; line-height: 1.45; }
</style>`;

const dotClass = (e) => (e.engine === 'sqlite' ? 'lite' : e.engine === 'postgres' ? 'pg' : '');

FilePilotAPI.registerPanel('databases', {
  title: 'Databases',
  icon: 'Database',
  async render(ctx) {
    const list = await entries();
    const servers = await serversList();
    const serverOf = (id) => servers.find((s) => s.id === id) || null;
    const here = ctx && ctx.connection && serverOf(ctx.connection.id) ? ctx.connection : null;
    const top = `<div class="dbs-top">${btn('add', `${icon('Plus')} Add a database`, 'class="primary"')}${btn('pick-sqlite', icon('FileCode'), 'class="dbs-ib" aria-label="Open a SQLite file" data-tip="Open a SQLite file"')}</div>`;

    // A form instead of the list: add one, or change a saved one.
    if (editing) {
      const e = editing === 'new' ? null : list.find((x) => x.id === editing);
      return `${SIDE_STYLE}<div class="dbs">${notice(sideNote)}${await entryForm(e, adding && adding.via)}</div>`;
    }

    const row = (e) => {
      const info = opened.get(e.id) ? opened.get(e.id).info : null;
      const sub = e.engine === 'sqlite' ? (e.connection ? `on ${(serverOf(e.connection) || {}).name || 'a server'}` : String(e.file || '').replace(/[\\/][^\\/]*$/, '')) : `${info ? info.server : engineLabel(e)}${e.via ? '' : e.host ? ` · ${e.host}` : ''}`;
      const title = e.engine === 'sqlite' ? String(e.file || e.name).split(/[\\/]/).pop() : e.database || e.name;
      return `<div class="dbs-row">${btn(`open:${e.id}`, `<span class="dbs-dot ${dotClass(e)}"></span><span class="dbs-name"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${e.readOnly ? icon('Lock') : ''}`, `class="dbs-open" title="Open ${esc(e.name)}"`)}
        ${e.engine === 'sqlite' ? '' : btn(`edit:${e.id}`, icon('Settings2'), `class="dbs-ib" aria-label="Settings of ${esc(e.name)}" data-tip="Settings"`)}
        ${btn(`forget:${e.id}`, icon('Trash2'), `class="dbs-ib bad" aria-label="Remove ${esc(e.name)}" data-tip="Remove from the list" data-confirm="Remove ${esc(e.name)} from Database explorer? The database itself stays as it is." data-confirm-label="Remove"`)}</div>`;
    };
    const group = (key, head, es) => `<div class="dbs-group">${head}${es.map(row).join('')}</div>`;

    // Saved: each server with its databases, then those reached directly, then SQLite files.
    const byServer = new Map();
    for (const e of list.filter((x) => x.via)) byServer.set(e.via, [...(byServer.get(e.via) || []), e]);
    const groups = [];
    const serverGroup = (via, es) => {
      const s = serverOf(via);
      return group(via, btn(`open-server:${via}`, `${icon('Server')}<span><b>${esc(s ? s.name : 'A saved server')}</b><small>${plural(es.length, 'database')} · through SSH</small></span>${s && s.production ? '<span class="fp-badge warn">prod</span>' : ''}${icon('ArrowUpRight')}`, `class="dbs-gh" title="Open its databases in a tab"`), es);
    };
    for (const [via, es] of byServer) if (!here || via !== here.id) groups.push(serverGroup(via, es));
    const direct = list.filter((x) => !x.via && x.engine !== 'sqlite');
    if (direct.length) groups.push(group('direct', `<div class="dbs-gh">${icon('Globe')}<span><b>Reached directly</b><small>From this computer</small></span></div>`, direct));
    const lite = list.filter((x) => x.engine === 'sqlite');
    if (lite.length) groups.push(group('sqlite', `<div class="dbs-gh">${icon('FileCode')}<span><b>SQLite files</b><small>${plural(lite.length, 'file')}</small></span></div>`, lite));

    // The server in front: one clear next step for it.
    let hereCard = '';
    if (here) {
      const mine = byServer.get(here.id) || [];
      const found = sideFound && sideFound.server === here.id ? sideFound.items : null;
      const foundList = found === null ? '' : found.length ? `<div class="dbs-found">${found.map((f, i) => `<div><span><b>${esc(f.found.database)}</b><small>${esc(f.found.kind)} · ${esc(f.path.replace(/^\/home\/[^/]+\//, '~/'))}</small></span>${btn(`found-open:${i}`, 'Open')}</div>`).join('')}</div>` : '<p>No other sites’ settings files with a database (wp-config.php, .env, configuration.php) in its home folder.</p>';
      const headInner = `${icon('Server')}<b>${esc(here.name)}</b>${here.production ? '<span class="fp-badge warn">prod</span>' : ''}`;
      hereCard = `<div class="dbs-cap">This server</div><div class="dbs-here">${mine.length ? btn(`open-server:${here.id}`, `${headInner}<small>${plural(mine.length, 'database')}</small>${icon('ArrowUpRight')}`, 'class="dbs-here-h dbs-here-open" title="Open its databases in a tab"') : `<div class="dbs-here-h">${headInner}</div>`}
        ${mine.length ? `<div class="dbs-group">${mine.map(row).join('')}</div>` : '<p>Its sites’ databases open through its SSH connection: nothing to set up on the server.</p>'}
        ${btn('scan-here', `${icon('Search')} ${mine.length ? 'Find more sites’ databases' : 'Find its sites’ databases'}`, mine.length ? '' : 'class="primary"')}
        ${foundList}
        ${btn('add-here', 'Add one by hand', 'class="dbx-ghost"')}</div>`;
    }

    const empty = `<div class="dbs-empty"><b>No databases yet</b><ol>
      <li>Right-click a site’s <span class="fp-mono">wp-config.php</span> or <span class="fp-mono">.env</span> → <b>Open this site’s database</b>.</li>
      <li>Or <b>Add a database</b> by hand: through a saved SSH server, or directly.</li>
      <li>Or open a <b>SQLite file</b> on this computer.</li></ol></div>`;

    return `${SIDE_STYLE}<div class="dbs">${notice(sideNote)}${top}${hereCard}
      ${groups.length ? `<div class="dbs-cap">${here ? 'Other saved' : 'Saved'} <span>${list.filter((x) => !here || x.via !== here.id).length}</span></div>${groups.join('')}` : list.length || here ? '' : empty}</div>`;
  },
  async onAction(action, values, ctx) {
    sideNote = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    try {
      if (verb === 'add') ((editing = 'new'), (adding = {}));
      else if (verb === 'add-here') ((editing = 'new'), (adding = { via: ctx && ctx.connection ? ctx.connection.id : null, host: '127.0.0.1' }));
      else if (verb === 'add-cancel' || verb === 'edit-cancel-entry') ((editing = null), (adding = null));
      else if (verb === 'add-save') {
        const f = readForm(values);
        if (!f.name) f.name = f.database || f.host || 'Database';
        if (!f.via && !f.host) throw new Error('Give the address of the database server, or reach it through a saved server');
        const e = await addEntry(f, String(values.password || ''));
        editing = null;
        adding = null;
        // Saved again with what was typed now: its old connection closed, unless an SQL tab holds a transaction on it.
        if (!txTabOn(e.id)) await letGo(e.id);
        await openTab(ctx, e);
      } else if (verb === 'edit') {
        editing = arg;
        adding = null;
      } else if (verb === 'save-entry') {
        const e = (await entries()).find((x) => x.id === editing);
        if (!e) throw new Error('That database is not saved anymore');
        noTransactionOn(e);
        const f = readForm(values);
        if (!f.via && !f.host) throw new Error('Give the address of the database server, or reach it through a saved server');
        Object.assign(e, f, { name: f.name || e.name });
        // An empty password keeps the saved one.
        if (String(values.password || '')) await FilePilotAPI.saveSecret(`pw-${e.id}`, String(values.password));
        await store();
        await letGo(e.id);
        for (const w of workspaces.values()) w.nodes = null;
        editing = null;
        sideNote = { kind: 'ok', text: `Saved the settings of ${e.name}.` };
      } else if (verb === 'pick-sqlite') {
        const file = await FilePilotAPI.db.pickFile();
        if (!file) return false;
        const e = await addEntry({ name: file.path.split(/[\\/]/).pop(), engine: 'sqlite', file: file.path, connection: null });
        await openTab(ctx, e);
      } else if (verb === 'open') {
        const e = (await entries()).find((x) => x.id === arg);
        if (e) await openTab(ctx, e, true);
      } else if (verb === 'open-server') {
        const e = (await entries()).find((x) => x.via === arg);
        if (e) await openTab(ctx, e);
      } else if (verb === 'scan-here') {
        const server = ctx && ctx.connection && ctx.connection.id;
        if (!server) throw new Error('Open an SSH server first');
        const items = await findSiteDbs(server);
        sideFound = { server, items };
      } else if (verb === 'found-open') {
        const f = sideFound && sideFound.items[Number(arg)];
        if (!f) return true;
        const e = await saveFound(sideFound.server, f);
        sideFound.items = sideFound.items.filter((x) => x !== f);
        for (const w of workspaces.values()) w.nodes = null;
        await openTab(ctx, e, true);
      } else if (verb === 'forget') {
        const e = (await entries()).find((x) => x.id === arg);
        if (e) {
          noTransactionOn(e);
          await removeEntry(e.id);
          if (e.engine === 'sqlite') await FilePilotAPI.db.forgetFile({ connection: e.connection || null, path: e.file }).catch(() => {});
        }
      }
    } catch (err) {
      sideNote = { kind: 'error', text: err.message || String(err) };
    }
    return true;
  },
});

/** A database's tab: all the databases of its server together, or this one alone. */
async function openTab(ctx, e, focus = false) {
  if (!ctx || typeof ctx.openTab !== 'function') throw new Error('Open it from the Databases panel');
  const t = tabFor(e, await serverName(e.via));
  if (focus) wsOf(wsKey(t.state)).focus = e.id;
  await ctx.openTab('browser', t);
}

export function tabFor(e, server) {
  return e.via ? { title: `${server} · databases`, state: { server: e.via } } : { title: e.name, state: { db: e.id } };
}
