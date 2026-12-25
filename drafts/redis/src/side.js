// The Redis side panel: saved connections and the form to add one.

import { esc } from '../../../shared/html.js';
import { addConnection, connections, removeConnection, where } from './saved.js';
import { close, cmd } from './client.js';

let form = null;
let note = null;

const sb = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;

const SIDE_STYLE = `<style>
.rs { display: flex; flex-direction: column; gap: 10px; }
.rs .row { display: flex; align-items: center; gap: 2px; }
.rs .conn { flex: 1; min-width: 0; height: auto; min-height: 44px; justify-content: flex-start; text-align: left; border: 0; background: transparent; padding: 6px 8px; border-radius: 6px; gap: 10px; font-weight: 400; }
.rs .conn small { margin-top: 2px; }
.rs .conn:hover { background: var(--fp-hover); } .rs .conn b { display: block; font-weight: 600; } .rs .conn small { display: block; color: var(--fp-text-2); font-size: 12px; }
.rs .conn .grow { flex: 1; min-width: 0; } .rs .dot { width: 8px; height: 8px; border-radius: 50%; background: #DC382C; flex: none; }
.rs .cap { font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; color: var(--fp-text-2); }
</style>`;

function readForm(values, prev) {
  const port = Number(values.port);
  return {
    ...prev,
    name: String(values.label || '').trim(),
    host: String(values.host || '').trim(),
    port: port > 0 && port < 65536 ? port : 6379,
    user: String(values.user || '').trim(),
    tls: values.tls === true,
    insecureTls: values.insecureTls === true,
    via: String(values.via || '') || null,
    production: values.production === true,
    readOnly: values.readOnly === true,
  };
}

/** The saved SSH servers a Redis can be reached through. */
const servers = () => FilePilotAPI.net.servers().catch(() => []);

FilePilotAPI.registerPanel('redis', {
  title: 'Redis',
  icon: 'Zap',
  async render() {
    if (!FilePilotAPI.net) return `${SIDE_STYLE}<div class="rs"><div class="fp-notice warn">Redis explorer needs FilePilot 0.9.1 or later (network connections): update FilePilot.</div></div>`;
    const note_ = note ? `<div class="fp-notice ${note.kind}">${esc(note.text)}</div>` : '';
    const list = await connections();
    const srv = await servers();
    const nameOf = (id) => (srv.find((s) => s.id === id) || {}).name;
    if (form) {
      const x = form.draft;
      return `${SIDE_STYLE}<div class="rs">${note_}<div class="fp-card fp-stack"><div class="fp-card-title">${form.id ? `Settings of ${esc(x.name)}` : 'New connection'}</div>
        ${form.test ? `<div class="fp-notice ${form.test.ok ? 'ok' : 'error'}">${esc(form.test.text)}</div>` : ''}
        <div class="fp-field"><label>Reach it</label><select name="via"><option value="">Directly from this computer</option>${srv.map((s) => `<option value="${esc(s.id)}" ${s.id === x.via ? 'selected' : ''}>Through ${esc(s.name)} (SSH)${s.production ? ' · production' : ''}</option>`).join('')}</select><div class="fp-hint">Through a server: for a Redis that listens only there (127.0.0.1).</div></div>
        <div class="fp-row"><div class="fp-field" style="flex:1 1 140px"><label>Host</label><input name="host" value="${esc(x.host || '')}" placeholder="${x.via ? '127.0.0.1' : 'cache.example.com'}"></div><div class="fp-field" style="flex:0 0 80px"><label>Port</label><input name="port" value="${esc(x.port || '')}" placeholder="6379"></div></div>
        <div class="fp-field"><label>User</label><input name="user" value="${esc(x.user || '')}" placeholder="Empty: default" autocomplete="off"></div>
        <div class="fp-field"><label>Password</label><input type="password" name="password" value="" placeholder="${form.password ? 'As typed (type again to change)' : x.hasPassword ? 'Unchanged' : ''}" autocomplete="new-password"></div>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="tls" ${x.tls ? 'checked' : ''}> TLS</label>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="insecureTls" ${x.insecureTls ? 'checked' : ''}> TLS without checking the certificate</label>
        <div class="fp-field"><label>Name</label><input name="label" value="${esc(x.name || '')}" placeholder="cache"></div>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="production" ${x.production ? 'checked' : ''}> Production (asks before changes)</label>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="readOnly" ${x.readOnly ? 'checked' : ''}> Read only</label>
        <div class="fp-row" style="flex-wrap:wrap">${sb('form-save', 'Save &amp; open', 'class="primary"')}${sb('form-test', 'Test')}${sb('form-cancel', 'Cancel', 'class="quiet"')}</div></div></div>`;
    }
    const rows = list
      .map((e) => `<div class="row">${sb(`open:${e.id}`, `<span class="dot"></span><span class="grow"><b class="fp-truncate">${esc(e.name)}</b><small class="fp-truncate">${esc(where(e, nameOf(e.via)))}${e.production ? ' · production' : ''}${e.readOnly ? ' · read only' : ''}</small></span>`, `class="conn" title="Open ${esc(e.name)}"`)}${sb(`edit:${e.id}`, '<i data-icon="Settings2"></i>', `class="quiet icon small" aria-label="Settings of ${esc(e.name)}"`)}${sb(`forget:${e.id}`, '<i data-icon="Trash2"></i>', `class="quiet icon small" aria-label="Remove ${esc(e.name)}" data-confirm="Remove ${esc(e.name)} from Redis explorer? Redis itself stays as it is." data-confirm-label="Remove"`)}</div>`)
      .join('');
    return `${SIDE_STYLE}<div class="rs">${note_}${sb('add', '<i data-icon="Plus"></i> New connection', 'class="primary"')}${list.length ? `<span class="cap">Saved connections</span><div>${rows}</div>` : '<div class="fp-empty"><b>No connections yet</b><span>Add a Redis: on the internet, on your network, or on a server through its SSH connection.</span></div>'}</div>`;
  },

  async onAction(action, values, ctx) {
    note = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    try {
      if (verb === 'add') form = { draft: {} };
      else if (verb === 'edit') {
        const e = (await connections()).find((x) => x.id === arg);
        if (e) form = { id: e.id, draft: { ...e } };
      } else if (verb === 'form-cancel') form = null;
      else if (verb === 'form-test') {
        form.draft = readForm(values, form.draft);
        const probe = { ...form.draft, id: `test-${Date.now()}`, hasPassword: false };
        // The box is drawn empty again after Test: what was typed is kept (in memory only) for Save.
        if (String(values.password || '')) form.password = String(values.password);
        const pw = String(form.password || '');
        if (pw) {
          await FilePilotAPI.saveSecret(`pw-${probe.id}`, pw);
          probe.hasPassword = true;
        } else if (form.id && form.draft.hasPassword) Object.assign(probe, { id: form.id, hasPassword: true });
        try {
          const info = String(await cmd(probe, ['INFO', 'server']));
          const version = (/redis_version:(\S+)/.exec(info) || [])[1] || (/valkey_version:(\S+)/.exec(info) || [])[1] || '';
          form.test = { ok: true, text: `Connected: Redis ${version}` };
        } catch (err) {
          form.test = { ok: false, text: String(err.message || err) };
        } finally {
          await close(probe.id);
          if (probe.id.startsWith('test-')) await FilePilotAPI.saveSecret(`pw-${probe.id}`, '');
        }
      } else if (verb === 'form-save') {
        const f = readForm(values, form.draft);
        if (!f.host && !f.via) throw new Error('Give the host, or reach it through a saved SSH server');
        if (!f.name) f.name = f.host || 'Redis';
        if (form.id) f.id = form.id;
        delete f.test;
        const e = await addConnection(f, String(values.password || form.password || ''));
        form = null;
        await close(e.id);
        await ctx.openTab('browser', { title: e.name, state: { conn: e.id } });
      } else if (verb === 'open') {
        const e = (await connections()).find((x) => x.id === arg);
        if (e) await ctx.openTab('browser', { title: e.name, state: { conn: e.id } });
      } else if (verb === 'forget') {
        await close(arg);
        await removeConnection(arg);
      }
    } catch (err) {
      note = { kind: 'error', text: String((err && err.message) || err) };
    }
  },
});
