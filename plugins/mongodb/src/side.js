// The MongoDB side panel: saved connections, adding one (a connection string or a host, directly or through a
// saved SSH server), the MongoDB the server in front uses (from its sites' settings files), and My queries.

import { esc } from '../../../shared/html.js';
import { plural } from '../../../shared/format.js';
import { addConnection, connections, defaultName, removeConnection, specOf, splitUri, uriParts } from './saved.js';
import { api, letGo, opened } from './open.js';
import { findUris, isLocalHost } from './config.js';
import { workspaces } from './workspace.js';
import { SIDE_STYLE } from './style.js';

const COLORS = [
  ['', 'No colour'],
  ['#00ED64', 'Green'],
  ['#0498EC', 'Blue'],
  ['#FFC010', 'Yellow'],
  ['#DB3030', 'Red'],
  ['#B45AF2', 'Purple'],
];

let form = null; // { id?: string, draft }
let note = null;
let found = null; // { server, items: [{ key, uri, path }] }

const sb = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;
const sic = (n) => `<i data-icon="${n}"></i>`;

function readForm(values, prev) {
  const port = Number(values.port);
  const how = values.how === 'host' ? 'host' : 'uri';
  return {
    ...prev,
    name: String(values.label || '').trim(),
    how,
    uri: how === 'uri' ? String(values.uri || '').trim() : '',
    host: how === 'host' ? String(values.host || '').trim() : '',
    port: how === 'host' && port > 0 && port < 65536 ? port : null,
    user: how === 'host' ? String(values.user || '').trim() : '',
    authSource: String(values.authSource || '').trim(),
    tls: ['on', 'off', 'insecure'].includes(String(values.tls)) ? String(values.tls) : '',
    via: String(values.via || '') || null,
    color: String(values.color || ''),
    production: values.production === true,
    readOnly: values.readOnly === true,
    // The box is drawn empty again after Test: an empty one keeps what was typed (in memory only, never in the page).
    password: typeof values.password === 'string' && values.password !== '' ? values.password : (prev && prev.password) || '',
  };
}

async function drawForm() {
  const servers = await api()
    .servers()
    .catch(() => []);
  const x = form.draft;
  const how = x.how || (x.host && !x.uri ? 'host' : 'uri');
  const sel = (name, value, opts) => `<select name="${name}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${k === (value || '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `<div class="fp-card fp-stack"><div class="fp-card-title">${form.id ? `Settings of ${esc(x.name)}` : 'New connection'}</div>
    ${form.test ? `<div class="fp-notice ${form.test.ok ? 'ok' : 'error'}">${esc(form.test.text)}</div>` : ''}
    <div class="fp-tabs" role="radiogroup" aria-label="How to connect">${[
      ['uri', 'Connection string'],
      ['host', 'Host and port'],
    ]
      .map(([k, l]) => `<label style="flex:1;display:flex;justify-content:center;gap:6px;align-items:center;cursor:pointer"><input type="radio" name="how" value="${k}" ${how === k ? 'checked' : ''} data-action="form-how">${l}</label>`)
      .join('')}</div>
    ${
      how === 'uri'
        ? `<div class="fp-field"><label>Connection string</label><input name="uri" value="${esc(x.uri || '')}" placeholder="mongodb+srv://user:password@cluster0.x1y2z.mongodb.net/" spellcheck="false" style="font-family:'Source Code Pro',ui-monospace,monospace"><div class="fp-hint">From Atlas: Connect → Drivers. A password in it is moved to your system’s keychain.</div></div>`
        : `<div class="fp-row"><div class="fp-field" style="flex:1 1 140px"><label>Host</label><input name="host" value="${esc(x.host || '')}" placeholder="${x.via ? '127.0.0.1' : 'db.example.com'}"></div><div class="fp-field" style="flex:0 0 80px"><label>Port</label><input name="port" value="${esc(x.port || '')}" placeholder="27017"></div></div>
          <div class="fp-field"><label>User</label><input name="user" value="${esc(x.user || '')}" autocomplete="off"></div>`
    }
    <div class="fp-field"><label>Password</label><input type="password" name="password" value="" placeholder="${x.password ? 'As typed (type again to change)' : x.hasPassword ? 'Unchanged' : how === 'uri' ? 'Or in the connection string' : ''}" autocomplete="new-password"></div>
    <details><summary>Advanced</summary><div class="fp-stack" style="padding-top:8px">
      <div class="fp-field"><label>Reach it</label><select name="via"><option value="">Directly from this computer</option>${servers.map((s) => `<option value="${esc(s.id)}" ${s.id === x.via ? 'selected' : ''}>Through ${esc(s.name)} (SSH)${s.production ? ' · production' : ''}</option>`).join('')}</select><div class="fp-hint">Through a server: for a MongoDB that listens only there (127.0.0.1). Atlas is reached directly.</div></div>
      <div class="fp-field"><label>Authentication database</label><input name="authSource" value="${esc(x.authSource || '')}" placeholder="admin"></div>
      <div class="fp-field"><label>TLS</label>${sel('tls', x.tls, [
        ['', 'As the address says (mongodb+srv: on)'],
        ['on', 'On'],
        ['off', 'Off'],
        ['insecure', 'On, without checking the certificate'],
      ])}</div></div></details>
    <div class="fp-field"><label>Name</label><input name="label" value="${esc(x.name || '')}" placeholder="shop-cluster"></div>
    <div class="fp-field"><label>Colour</label>${sel('color', x.color, COLORS)}</div>
    <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="production" ${x.production ? 'checked' : ''} style="margin-top:3px"><span><b>Production</b><br><span class="fp-hint">Asks before changes; workflows need permission.</span></span></label>
    <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="readOnly" ${x.readOnly ? 'checked' : ''} style="margin-top:3px"><span><b>Read only</b><br><span class="fp-hint">No edits, imports or index changes (FilePilot checks).</span></span></label>
    <div class="fp-row" style="flex-wrap:wrap">${sb('form-save', 'Save &amp; connect', 'class="go"')}${sb('form-test', 'Test')}${sb('form-cancel', 'Cancel', 'class="quiet"')}</div></div>`;
}

/** Save the form: a password in the connection string goes to the keychain, not the settings. */
async function saveForm(values) {
  const f = readForm(values, form.draft);
  let password = f.password ? f.password : undefined;
  if (f.how === 'uri') {
    if (!/^mongodb(\+srv)?:\/\//i.test(f.uri)) throw new Error('Paste a connection string starting with mongodb:// or mongodb+srv://');
    const split = splitUri(f.uri);
    f.uri = split.uri;
    if (split.password !== undefined && password === undefined) password = split.password;
    if (f.via && /^mongodb\+srv:/i.test(f.uri)) throw new Error('Atlas (mongodb+srv://) is reached directly: choose Directly from this computer');
  } else if (!f.host && !f.via) throw new Error('Give the host, or reach it through a saved SSH server');
  delete f.password;
  delete f.how;
  if (!f.name) f.name = defaultName(f);
  if (form.id) f.id = form.id;
  return addConnection(f, password);
}

FilePilotAPI.registerPanel('mongodb', {
  title: 'MongoDB',
  icon: 'Database',
  async render(ctx) {
    if (!FilePilotAPI.mongo) return `${SIDE_STYLE}<div class="ms"><div class="fp-notice warn">MongoDB explorer needs FilePilot 0.9.1 or later: update FilePilot.</div></div>`;
    if (form) return `${SIDE_STYLE}<div class="ms">${note ? `<div class="fp-notice ${note.kind}">${esc(note.text)}</div>` : ''}${await drawForm()}</div>`;
    const list = await connections();
    const servers = await api()
      .servers()
      .catch(() => []);
    const serverName = (id) => (servers.find((s) => s.id === id) || {}).name || 'a saved server';
    const rows = list
      .map((e) => {
        const o = opened.get(e.id);
        const p = e.uri ? uriParts(e.uri) : null;
        const sub = [e.via ? `through ${serverName(e.via)}` : p && p.atlas ? 'Atlas' : e.uri ? (p && p.hosts[0]) || '' : `${e.host}${e.port ? `:${e.port}` : ''}`, e.production ? 'production' : '', e.readOnly ? 'read only' : '', o ? 'connected' : ''].filter(Boolean).join(' · ');
        return `<div style="display:flex;align-items:center;gap:2px">${sb(`open:${e.id}`, `<span class="bar" style="background:${esc(e.color || 'var(--fp-border)')}"></span>${sic('Server')}<span class="grow"><b class="fp-truncate">${esc(e.name)}</b><small class="fp-truncate">${esc(sub)}</small></span>`, `class="conn${o ? ' open' : ''}" title="Open ${esc(e.name)}"`)}
          ${sb(`edit:${e.id}`, sic('Settings2'), `class="quiet icon small" aria-label="Settings of ${esc(e.name)}" data-tip="Settings"`)}${sb(`forget:${e.id}`, sic('Trash2'), `class="quiet icon small" aria-label="Remove ${esc(e.name)}" data-tip="Remove from the list" data-confirm="Remove ${esc(e.name)} from MongoDB explorer? The database itself stays as it is." data-confirm-label="Remove"`)}</div>`;
      })
      .join('');
    // The SSH server in front: the MongoDB its sites use.
    const here = ctx && ctx.connection && servers.some((s) => s.id === ctx.connection.id) ? ctx.connection : null;
    let hereCard = '';
    if (here) {
      const items = found && found.server === here.id ? found.items : null;
      hereCard = `<span class="over">On this server · ${esc(here.name)}</span>${
        items === null
          ? `<div class="found"><span>Find the MongoDB this server’s sites use (their .env and settings files).</span>${sb('scan', `${sic('Search')} Find`, '')}</div>`
          : items.length
            ? items.map((x, i) => `<div class="found"><span>${esc(x.key)} in <code>${esc(x.path.replace(/^\/home\/[^/]+\//, '~/'))}</code></span><code>${esc(splitUri(x.uri).uri)}</code>${sb(`found-open:${i}`, 'Open', 'class="go"')}</div>`).join('')
            : '<p class="fp-muted" style="margin:0">No MongoDB address in its sites’ settings files.</p>'
      }`;
    }
    // My queries: saved pipelines of every connection.
    let queries = '';
    for (const e of list) {
      let saved = [];
      try {
        saved = JSON.parse((await FilePilotAPI.getSetting(`pipelines:${e.id}`)) || '[]');
      } catch {
        saved = [];
      }
      queries += saved.slice(0, 20).map((p, i) => sb(`query:${e.id}:${i}`, `${sic('Layers')}<span class="grow"><b class="fp-truncate">${esc(p.name)}</b><small>${esc(`${e.name} · ${p.db}.${p.coll}`)}</small></span>`, 'class="conn"')).join('');
    }
    const empty = !list.length ? `<div class="fp-empty"><b>No connections yet</b><span>Add one: paste an Atlas connection string, or reach a server’s MongoDB through its SSH connection.</span></div>` : '';
    return `${SIDE_STYLE}<div class="ms">${note ? `<div class="fp-notice ${note.kind}">${esc(note.text)}</div>` : ''}
      <div style="display:flex;align-items:center;gap:8px">${sb('add', `${sic('Plus')} New connection`, 'class="go" style="flex:1"')}</div>
      ${list.length ? `<span class="over">Saved connections</span><div>${rows}</div>` : empty}${hereCard}${queries ? `<span class="over">My queries</span><div>${queries}</div>` : ''}</div>`;
  },

  async onAction(action, values, ctx) {
    note = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    const openTab = async (e, state = {}) => ctx.openTab('explorer', { title: e.name, state: { conn: e.id, ...state } });
    try {
      switch (verb) {
        case 'add':
          form = { draft: { how: 'uri' } };
          break;
        case 'edit': {
          const e = (await connections()).find((x) => x.id === arg);
          if (e) form = { id: e.id, draft: { ...e, how: e.uri ? 'uri' : 'host' } };
          break;
        }
        case 'form-how':
          form.draft = readForm(values, form.draft);
          form.draft.how = String(values.how);
          break;
        case 'form-cancel':
          form = null;
          break;
        case 'form-test': {
          form.draft = readForm(values, form.draft);
          const f = { ...form.draft };
          let password = f.password || undefined;
          if (f.how === 'uri') {
            const split = splitUri(f.uri);
            f.uri = split.uri;
            if (password === undefined) password = split.password;
          }
          const spec = specOf({ ...f, id: form.id || 'test', hasPassword: false });
          if (password !== undefined) spec.password = password;
          else if (form.id && f.hasPassword) spec.secret = `pw-${form.id}`;
          let info = null;
          try {
            info = await api().open(spec);
            const dbs = await api().databases(info.handle);
            form.test = { ok: true, text: `Connected: ${info.server} · ${info.topology}${info.tunnel ? ' · through SSH' : ''} · ${plural(dbs.length, 'database')} you can open` };
          } catch (err) {
            form.test = { ok: false, text: String((err && err.message) || err) };
          } finally {
            if (info) await api().close(info.handle).catch(() => {});
          }
          break;
        }
        case 'form-save': {
          const e = await saveForm(values);
          form = null;
          // Opened again with what was typed now.
          await letGo(e.id);
          workspaces.delete(e.id);
          await openTab(e);
          break;
        }
        case 'open': {
          const e = (await connections()).find((x) => x.id === arg);
          if (e) await openTab(e);
          break;
        }
        case 'forget':
          await letGo(arg);
          workspaces.delete(arg);
          await removeConnection(arg);
          break;
        case 'scan': {
          const server = ctx.connection.id;
          const files = await api().findConfigs(server);
          const items = [];
          for (const f of files) for (const x of findUris(f.text)) if (!items.some((y) => y.uri === x.uri)) items.push({ ...x, path: f.path });
          found = { server, items };
          break;
        }
        case 'found-open': {
          const x = found && found.items[Number(arg)];
          if (!x) break;
          const split = splitUri(x.uri);
          const p = uriParts(split.uri);
          // Only the server can reach a MongoDB on its 127.0.0.1: through its SSH connection.
          const local = p && !p.srv && p.hosts.every((h) => isLocalHost(h));
          const e = await addConnection({ name: `${p && p.database ? p.database : 'MongoDB'} (${ctx.connection.name})`, uri: split.uri, via: local ? found.server : null, production: !!ctx.connection.production, from: x.path }, split.password);
          await letGo(e.id);
          workspaces.delete(e.id);
          await openTab(e);
          break;
        }
        case 'query': {
          const [id, n] = arg.split(':');
          const e = (await connections()).find((x) => x.id === id);
          const saved = JSON.parse((await FilePilotAPI.getSetting(`pipelines:${id}`)) || '[]');
          const p = saved[Number(n)];
          if (e && p) {
            // An open tab of this connection shows it at once; else the tab opens with it.
            const ws = workspaces.get(e.id);
            if (ws) ws.want = { db: p.db, coll: p.coll, pipeline: p };
            await openTab(e, { db: p.db, coll: p.coll, pipeline: p });
          }
          break;
        }
        default:
          break;
      }
    } catch (err) {
      note = { kind: 'error', text: String((err && err.message) || err) };
    }
  },
});
