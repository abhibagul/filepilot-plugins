// Drawing the tool tabs: WordPress, staging, changes, backups, CSV, compare, users, activity, new table, quick open.

import { plural } from '../../../shared/format.js';
import { btn, esc, icon, notice } from '../../../shared/html.js';
import { size } from './values.js';
import { tableRef } from './sql.js';
import { entries } from './saved.js';
import { first, opened, q, rowsOf } from './open.js';
import { engineOf } from './describe.js';
import { nodeOf, nodeTables, nodesTables, snapName } from './workspace.js';
import { engineLabel, serverName } from './draw.js';
import { nodeFor, wpSite } from './copy-replace.js';
import { COMMON_TYPES } from './backups.js';
import { wpCleanups, wpPrefixOf } from './wordpress.js';

const table = (head, rows) => `<div class="fp-table-box"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}" class="fp-muted">None.</td></tr>`}</tbody></table></div>`;
const when = (secs) => {
  const d = new Date(secs * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export async function drawWordPress(ws, tab, production) {
  const n = nodeOf(ws, tab.node);
  const e = n.entry;
  const engine = engineOf(e);
  const list = await nodeTables(ws, n);
  const p = wpPrefixOf(list);
  if (!p) return `<div class="dbx-empty"><b>No WordPress here</b><span>This database has no WordPress tables.</span></div>`;
  const ref = (name) => tableRef(engine, { db: n.where, schema: n.where, name });
  const opt = async (name) => first(await q(e, `SELECT option_value FROM ${ref(p + 'options')} WHERE option_name = ?`, [name]).catch(() => []));
  const [siteurl, home, template, stylesheet, backup] = await Promise.all([opt('siteurl'), opt('home'), opt('template'), opt('stylesheet'), opt('_filepilot_active_plugins')]);
  const users = rowsOf(await q(e, `SELECT u.ID, u.user_login, u.user_email, m.meta_value FROM ${ref(p + 'users')} u LEFT JOIN ${ref(p + 'usermeta')} m ON m.user_id = u.ID AND m.meta_key = ? ORDER BY u.ID LIMIT 200`, [`${p}capabilities`], 200).catch(() => []));
  const themes = rowsOf(await q(e, `SELECT SUBSTRING(option_name, 12) FROM ${ref(p + 'options')} WHERE option_name LIKE 'theme\\_mods\\_%' ORDER BY 1`).catch(() => [])).map((x) => String(x[0]));
  const plugins = String((await opt('active_plugins')) || '');
  const active = (plugins.match(/s:\d+:"([^"]+)"/g) || []).map((x) => x.replace(/^s:\d+:"|"$/g, ''));
  const auto = tab.autoload || null;
  const role = (caps) => (String(caps || '').match(/"([a-z_]+)";b:1/) || [])[1] || '';
  const cleanups = wpCleanups(engine, p, ref).filter((c) => !c.needs || list.some((t) => t.name === p + c.needs));
  const counts = tab.counts || {};
  const ro = !!e.readOnly;
  const dis = ro ? 'disabled title="This database is read only"' : '';
  return `<div class="dbx-over">
    <div><div class="dbx-cap" style="padding:0">WordPress tools</div><h2>${esc(n.label)}</h2><span class="fp-muted">Tables start with ${esc(p)} · ${plural(list.length, 'table')}${production ? ' · production' : ''} · FilePilot backs the database up before each change.</span></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Globe')} The site's address</div>
      <div class="fp-row"><div class="fp-field" style="flex:1"><label for="wpsite">WordPress address (siteurl)</label><input id="wpsite" name="siteurl" value="${esc(siteurl || '')}"></div><div class="fp-field" style="flex:1"><label for="wphome">Site address (home)</label><input id="wphome" name="home" value="${esc(home || '')}"></div></div>
      <div class="fp-row">${btn('wp:address', 'Save the two addresses', `class="primary" ${dis}`)}${btn('wp:moved', 'The site moved: change it everywhere…', dis)}</div></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Users')} Users</div>
      ${table(['', 'Login', 'Email', 'Role', 'New password'], users.map((u) => `<tr><td class="fp-mono">${esc(u[0])}</td><td>${esc(u[1])}</td><td>${esc(u[2])}</td><td>${esc(role(u[3]))}</td><td><div class="fp-row" style="flex-wrap:nowrap"><input type="password" name="pw:${esc(u[0])}" placeholder="New password" autocomplete="new-password" style="min-width:140px">${btn(`wp:password:${u[0]}`, 'Set', dis)}</div></td></tr>`))}
      <details><summary>Add an administrator (when you are locked out)</summary><div class="fp-row" style="padding-top:8px"><input name="newlogin" placeholder="Login" style="flex:1"><input name="newemail" placeholder="Email" style="flex:1"><input type="password" name="newpw" placeholder="Password" autocomplete="new-password" style="flex:1">${btn('wp:admin', 'Add', `class="primary" ${dis}`)}</div></details>
      <span class="fp-hint">Passwords are stored as WordPress accepts them; WordPress makes them stronger at the next sign-in.</span></div>

    <div class="fp-card"><div class="fp-card-title">${icon('ShieldAlert')} Rescue a broken site</div>
      <div class="fp-between"><span>${plural(active.length, 'plugin')} on${backup ? ' · FilePilot turned plugins off earlier' : ''}</span><span class="fp-row">${active.length ? btn('wp:plugins-off', 'Turn all plugins off', `class="danger" data-confirm="Turn every plugin off? WordPress shows the site without them; turn them back on here." data-confirm-label="Turn off" ${dis}`) : ''}${backup ? btn('wp:plugins-on', 'Turn them back on', `class="primary" ${dis}`) : ''}</span></div>
      <div class="fp-between"><span>Theme: <b>${esc(stylesheet || '')}</b>${template && template !== stylesheet ? ` (child of ${esc(template)})` : ''}</span><span class="fp-row"><select name="theme" aria-label="Theme" style="width:auto">${themes.map((t) => `<option ${t === stylesheet ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${btn('wp:theme', 'Switch theme', dis)}</span></div>
      <span class="fp-hint">Themes listed are those this site has used. A child theme needs its parent: switch to the parent if the site stays blank.</span></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Sparkles')} Clean up</div>
      ${table(['What', 'How many', ''], cleanups.map((c) => `<tr><td>${esc(c.title)}</td><td class="num">${counts[c.id] === undefined ? '' : Number(counts[c.id]).toLocaleString('en')}</td><td>${btn(`wp:clean:${c.id}`, 'Clean', `${counts[c.id] ? '' : 'disabled'} data-confirm="Remove these for good? FilePilot backs the database up first." data-confirm-label="Clean" ${dis}`)}</td></tr>`))}
      <div class="fp-row">${btn('wp:count', `${icon('Search')} Count them`, 'class="primary"')}</div></div>

    <div class="fp-card"><div class="fp-card-title">${icon('Gauge')} Speed</div>
      ${auto ? `<span>Loaded on every page: <b>${size(auto.total)}</b> in ${plural(auto.count, 'setting')}${auto.total > 900 * 1024 ? ' — over 900 KB slows the site down' : ''}.</span>${table(['Setting', 'Size', ''], auto.top.map((o) => `<tr><td class="fp-mono">${esc(o[0])}</td><td class="num">${size(Number(o[1]))}</td><td>${btn(`wp:noload:${o[0]}`, 'Stop loading it always', dis)}</td></tr>`))}` : ''}
      <div class="fp-row">${btn('wp:autoload', 'Show what loads on every page')}${engine === 'mysql' ? btn('wp:optimize', 'Optimize tables', `${dis} data-confirm="Optimize every table of this site? Each is rebuilt: on a large table the site may slow down for a while." data-confirm-label="Optimize"`) + btn('wp:repair', 'Repair tables', `${dis} data-confirm="Check and repair every table of this site?" data-confirm-label="Repair"`) : ''}</div>
      ${tab.maint ? `<pre class="dbx-pre">${esc(tab.maint)}</pre>` : ''}</div>
  </div>`;
}

/** The databases a site can be copied into: every other saved one of the same kind, here or on other servers. */
async function stagingTargets(ws, src) {
  const engine = engineOf(src.entry);
  const out = [];
  const seen = new Set([src.key]);
  for (const n of (ws.nodes || []).filter((x) => !x.error && engineOf(x.entry) === engine)) if (!seen.has(n.key)) (seen.add(n.key), out.push({ key: n.key, label: n.label, where: `${(await serverName(n.entry.via)) || n.entry.host || 'this computer'}` }));
  for (const e of (await entries()).filter((x) => engineOf(x) === engine && engine !== 'sqlite')) {
    if (!e.database) continue;
    const n = nodeFor(e, e.database);
    if (!seen.has(n.key)) (seen.add(n.key), out.push({ key: n.key, label: n.label, where: `${(e.via && (await serverName(e.via))) || e.host || 'directly'}` }));
  }
  return out;
}

export async function drawStaging(ws, tab, production) {
  const src = nodeOf(ws, tab.node);
  const site = tab.site || (tab.site = await wpSite(src));
  if (!site.prefix) return '<div class="dbx-empty"><b>No WordPress here</b><span>This database has no WordPress tables to copy.</span></div>';
  const targets = await stagingTargets(ws, src);
  const pick = targets.length
    ? `<select name="target" data-action="staging-pick" aria-label="Copy into"><option value="">Choose the staging database…</option>${targets.map((t) => `<option value="${esc(t.key)}" ${t.key === tab.target ? 'selected' : ''}>${esc(t.label)} · ${esc(t.where)}</option>`).join('')}</select>`
    : '<span class="fp-muted">Save the staging database first (+ next to Databases, or Also on this server).</span>';
  const t = tab.targetSite;
  const note = !tab.target ? '' : !t ? '' : t.prefix && t.prefix !== site.prefix ? `<div class="fp-notice warn">Its WordPress tables start with ${esc(t.prefix)}, these with ${esc(site.prefix)}: set $table_prefix = '${esc(site.prefix)}' in the staging site's wp-config.php first.</div>` : t.prefix ? `<span class="fp-hint">It has a WordPress at ${esc(t.home || '?')}: its ${esc(site.prefix)} tables are replaced by these, and its address is kept.</span>` : '<span class="fp-hint">No WordPress there yet: give the address the staging site will have.</span>';
  const r = tab.result;
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Copy to staging</div><h2>${esc(src.label)}</h2><span class="fp-muted">${esc([site.home, `tables starting with ${site.prefix}`, production ? 'production' : ''].filter(Boolean).join(' · '))}</span></div>
    <div class="fp-card"><div class="fp-card-title">${icon('Layers')} Into</div>${pick}
      <div class="fp-field"><label for="tohome">The staging site's address</label><input id="tohome" name="tohome" value="${esc(tab.toHome || '')}" placeholder="https://staging.${esc(String(site.home || 'example.com').replace(/^https?:\/\//, ''))}"></div>${note}
      <label class="fp-check"><input type="checkbox" name="hide" ${tab.hide !== false ? 'checked' : ''}> Ask search engines not to index the staging site</label>
      <ol class="fp-hint" style="margin:0;padding-left:18px"><li>The staging database is backed up first (Backups FilePilot made can put it back).</li><li>This site's tables are copied into it, replacing tables with the same names.</li><li>The address is put right everywhere, also inside saved settings and page builders' data.</li></ol>
      <div class="fp-row">${btn('staging-run', `${icon('Layers')} Copy to staging`, `class="danger" ${tab.target ? '' : 'disabled'}`)}</div></div>
    ${r ? notice({ kind: r.failed ? 'warn' : 'ok', text: `Copied ${plural(r.tables, 'table')} into ${r.into}${r.failed ? ` (${r.failed} statements failed)` : ''}; ${r.from} became ${r.to} in ${plural(r.replaced, 'place')}${r.hidden ? '; search engines are asked to stay away' : ''}.${r.multisite ? ' A multisite: also set DOMAIN_CURRENT_SITE (and PATH_CURRENT_SITE) in the staging site’s wp-config.php to its own address.' : ''}` }) : ''}</div>`;
}

export async function drawChanges(ws) {
  const list = ws.changes || [];
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Saved changes</div><h2>Undo what was saved</h2><span class="fp-muted">The changes saved from the grids of this tab, newest first (the last 100). Undo writes the old values back.</span></div>
    ${table(['When', 'Table', 'Change', ''], list.map((c, i) => `<tr><td class="fp-muted">${esc(when(c.at))}</td><td class="fp-mono">${esc(c.table)}</td><td>${esc(c.summary)}</td><td>${c.undone ? '<span class="fp-muted">undone</span>' : btn(`undo:${i}`, 'Undo', 'data-confirm="Write the old values back?" data-confirm-label="Undo"')}</td></tr>`))}</div>`;
}

export async function drawBackups(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const shots = await FilePilotAPI.db.snapshots(snapName(n)).catch(() => []);
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Backups FilePilot made</div><h2>${esc(n.label)}</h2><span class="fp-muted">Before imports, find and replace, clean-ups and bulk deletes, FilePilot backs the database up by itself (the newest 20 are kept, on this computer).</span></div>
    <label class="fp-check"><input type="checkbox" name="autoBackup" data-action="auto-backup" ${ws.autoBackup !== false ? 'checked' : ''}> Back up by itself before risky changes</label>
    <div class="fp-row">${btn('backup-now', `${icon('Archive')} Back up now`, 'class="primary"')}</div>
    ${table(['Made', 'Before', 'Size', ''], shots.map((s) => `<tr><td>${esc(when(s.made))}</td><td>${esc(s.label)}</td><td class="num">${size(s.size)}</td><td>${btn(`restore:${s.file}`, 'Restore', n.entry.readOnly ? 'disabled' : '')}</td></tr>`))}</div>`;
}

export function drawCsv(ws, tab) {
  const c = tab.csv;
  if (!c) return `<div class="dbx-empty"><b>Import rows from a CSV file</b><span>Excel and Sheets save CSV: File → Save as / Download → CSV.</span>${btn('csv-pick', 'Choose a CSV file', 'class="primary"')}</div>`;
  const cols = tab.tableCols || [];
  const maps = c.columns
    .map((name, i) => `<tr><td class="fp-mono">${esc(name)}</td><td><select name="map:${i}" aria-label="Column for ${esc(name)}"><option value="">(leave out)</option>${cols.map((t) => `<option ${tab.map[i] === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td><td class="fp-muted fp-truncate">${esc((c.rows[0] || [])[i] ?? '')}</td></tr>`)
    .join('');
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Import into ${esc(tab.target)}</div><h2>${esc(c.name)}</h2><span class="fp-muted">${plural(c.rows.length, 'row')} · match each of its columns to the table's</span></div>
    ${table(['In the file', 'Into the column', 'First row'], [maps])}
    <label class="fp-check"><input type="checkbox" name="skipKnown" ${tab.skipKnown !== false ? 'checked' : ''}> Leave out rows whose key is already there</label>
    <div class="fp-row">${btn('csv-run', `Import ${plural(c.rows.length, 'row')}`, 'class="primary"')}${btn('csv-pick', 'Another file')}</div>${tab.result ? notice(tab.result) : ''}</div>`;
}

export function drawCompare(ws, tab) {
  const others = (ws.nodes || []).filter((x) => !x.error && x.key !== tab.node && engineOf(x.entry) === engineOf(nodeOf(ws, tab.node).entry));
  const pick = `<select name="other" aria-label="Compare with">${others.map((x) => `<option value="${esc(x.key)}" ${x.key === tab.other ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`;
  const head = `<div><div class="dbx-cap" style="padding:0">Compare and copy</div><h2>${esc(nodeOf(ws, tab.node).label)}</h2></div>`;
  if (!others.length) return `<div class="dbx-over">${head}<span class="fp-muted">Open another database of the same kind in this tab (Also on this server, or + next to Databases) to compare with it or copy into it.</span></div>`;
  const res = tab.diff || [];
  const label = { 'only-a': 'only here', 'only-b': 'only there', columns: 'columns differ', rows: 'row counts differ', same: 'the same' };
  return `<div class="dbx-over">${head}
    <div class="fp-row"><span>With</span>${pick}${btn('compare-run', `${icon('GitCompareArrows')} Compare`, 'class="primary"')}${btn('copy-to', 'Copy this database into it…', 'class="danger"')}${btn('copy-from', 'Copy it into this one…', 'class="danger"')}</div>
    ${tab.diff ? table(['Table', 'Difference', 'Here', 'There'], res.filter((d) => d.kind !== 'same' || tab.showSame).map((d) => `<tr><td class="fp-mono">${esc(d.table)}</td><td>${esc(label[d.kind])}${(d.diffs || []).map((x) => `<div class="fp-muted fp-mono" style="font-size:11px">${esc(x.column)}: ${esc(x.a || '—')} → ${esc(x.b || '—')}</div>`).join('')}</td><td class="num">${d.rowsA ?? ''}</td><td class="num">${d.rowsB ?? ''}</td></tr>`)) : ''}
    ${tab.diff ? `<span class="fp-muted">${plural(res.filter((d) => d.kind === 'same').length, 'table')} the same.</span>` : ''}</div>`;
}

export async function drawUsers(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const e = n.entry;
  const engine = engineOf(e);
  if (engine === 'sqlite') return `<div class="dbx-empty"><b>SQLite has no users</b></div>`;
  let rows = [];
  let problem = null;
  try {
    rows = engine === 'mysql' ? rowsOf(await q(e, 'SELECT User, Host FROM mysql.user ORDER BY User, Host')) : rowsOf(await q(e, 'SELECT rolname, CASE WHEN rolcanlogin THEN \'login\' ELSE \'role\' END FROM pg_roles WHERE rolname NOT LIKE \'pg\\_%\' ORDER BY 1'));
  } catch (err) {
    problem = 'This login may not see the server’s users (usual on shared hosting): manage them in your host’s panel.';
  }
  const grants = tab.grants ? `<pre class="dbx-pre">${esc(tab.grants)}</pre>` : '';
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Users and permissions</div><h2>${esc(info(e) || engineLabel(e))}</h2></div>
    ${problem ? `<div class="fp-notice warn">${esc(problem)}</div>` : table(['User', engine === 'mysql' ? 'From' : 'Kind', ''], rows.map((r) => `<tr><td class="fp-mono">${esc(r[0])}</td><td class="fp-mono">${esc(r[1])}</td><td><span class="fp-row">${btn(`grants:${r[0]}@${r[1]}`, 'Permissions')}${btn(`dropuser:${r[0]}@${r[1]}`, 'Remove', `class="danger" data-confirm="Remove the user ${esc(r[0])}?" data-confirm-label="Remove"`)}</span></td></tr>`))}
    ${grants}
    <div class="fp-card"><div class="fp-card-title">Add a user</div><div class="fp-row"><input name="uname" placeholder="Name" style="flex:1">${engine === 'mysql' ? '<input name="uhost" value="localhost" placeholder="From (host)" style="width:140px">' : ''}<input type="password" name="upw" placeholder="Password" autocomplete="new-password" style="flex:1">
      <select name="uaccess" aria-label="Access"><option value="all">Everything in ${esc(n.where || 'this database')}</option><option value="read">Read only in ${esc(n.where || 'this database')}</option></select>${btn('adduser', 'Add', 'class="primary"')}</div></div></div>`;
}

const info = (e) => (opened.get(e.id) ? opened.get(e.id).info.server : '');

export async function drawActivity(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const e = n.entry;
  const engine = engineOf(e);
  if (engine === 'sqlite') return `<div class="dbx-empty"><b>A SQLite file runs nothing by itself</b></div>`;
  const r = engine === 'mysql' ? await q(e, 'SHOW FULL PROCESSLIST').catch(() => []) : await q(e, "SELECT pid, usename, datname, state, now() - query_start, query FROM pg_stat_activity WHERE pid <> pg_backend_pid() ORDER BY query_start").catch(() => []);
  const rows = rowsOf(r);
  const upSecs = engine === 'mysql' ? Number((rowsOf(await q(e, "SHOW GLOBAL STATUS LIKE 'Uptime'").catch(() => []))[0] || [])[1]) : 0;
  const body =
    engine === 'mysql'
      ? rows.filter((x) => String(x[4]) !== 'Daemon').map((x) => `<tr><td class="fp-mono">${esc(x[0])}</td><td>${esc(x[1])}</td><td>${esc(x[3] || '')}</td><td>${esc(x[4])}</td><td class="num">${esc(x[5])} s</td><td class="fp-mono fp-truncate" style="max-width:420px" title="${esc(x[7] || '')}">${esc(x[7] || '')}</td><td>${String(x[4]) === 'Query' && !/PROCESSLIST/i.test(String(x[7] || '')) ? btn(`kill:${x[0]}`, 'Stop', 'class="danger" data-confirm="Stop this query?" data-confirm-label="Stop"') : ''}</td></tr>`)
      : rows.map((x) => `<tr><td class="fp-mono">${esc(x[0])}</td><td>${esc(x[1])}</td><td>${esc(x[2] || '')}</td><td>${esc(x[3] || '')}</td><td class="num">${esc(String(x[4] || '').replace(/\.\d+$/, ''))}</td><td class="fp-mono fp-truncate" style="max-width:420px" title="${esc(x[5] || '')}">${esc(x[5] || '')}</td><td>${x[3] === 'active' ? btn(`kill:${x[0]}`, 'Stop', 'class="danger" data-confirm="Stop this query?" data-confirm-label="Stop"') : ''}</td></tr>`);
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">Running now</div><h2>${esc(info(e) || engineLabel(e))}</h2><span class="fp-muted">${upSecs ? `Up ${Math.floor(upSecs / 86400)} days · ` : ''}${plural(rows.length, 'connection')} this login can see</span></div>
    <div class="fp-row">${btn('activity', `${icon('RefreshCw')} Read again`)}</div>
    ${table(['Id', 'User', 'Database', 'Doing', 'For', 'Query', ''], body)}</div>`;
}

export function drawNewTable(ws, tab) {
  const engine = engineOf(nodeOf(ws, tab.node).entry);
  const types = COMMON_TYPES[engine] || [];
  // What was typed stays when the tab is drawn again (Show the SQL).
  const f = tab.form || {};
  const val = (k, dflt) => esc(f[k] !== undefined ? f[k] : dflt);
  const on = (k, dflt) => ((f[k] !== undefined ? f[k] === true : dflt) ? 'checked' : '');
  const count = Math.max(6, Number(tab.cols) || 6);
  const rows = Array.from({ length: count }, (_, i) => `<tr><td><input name="c${i}name" placeholder="${i === 0 ? 'id' : ''}" value="${val(`c${i}name`, i === 0 ? 'id' : '')}"></td><td><input name="c${i}type" list="dbx-types" value="${val(`c${i}type`, i === 0 ? (engine === 'postgres' ? 'bigint' : engine === 'sqlite' ? 'INTEGER' : 'bigint unsigned') : '')}"></td><td><input type="checkbox" name="c${i}null" ${on(`c${i}null`, i !== 0)} aria-label="May be empty"></td><td><input name="c${i}def" placeholder="(none)" value="${val(`c${i}def`, '')}"></td></tr>`).join('');
  return `<div class="dbx-over"><div><div class="dbx-cap" style="padding:0">New table</div><h2>in ${esc(nodeOf(ws, tab.node).label)}</h2></div>
    <div class="fp-field" style="max-width:360px"><label for="tname">Name</label><input id="tname" name="tname" placeholder="my_table" value="${val('tname', '')}"></div>
    <datalist id="dbx-types">${types.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    ${table(['Column', 'Type', 'May be empty', 'Default'], [rows])}
    <div class="fp-row">${btn('newtable-more', '+ More columns', 'class="dbx-ghost"')}</div>
    <label class="fp-check"><input type="checkbox" name="autoId" ${on('autoId', true)}> The first column is the key, numbered by itself</label>
    <div class="fp-row">${btn('newtable-preview', 'Show the SQL')}${btn('newtable-run', 'Create the table', 'class="primary"')}</div>${tab.sqlPreview ? `<pre class="dbx-pre">${esc(tab.sqlPreview)}</pre>` : ''}</div>`;
}

/** Ctrl+P: the tables of the databases in this tab, to open by typing part of a name (FilePilot filters as you type). */
export async function drawQuick(ws) {
  const items = [];
  const nodes = (ws.nodes || []).filter((x) => !x.error).slice(0, 40);
  await nodesTables(ws, nodes);
  for (const n of nodes) {
    (await nodeTables(ws, n)).forEach((t, i) =>
      items.push(`<button class="dbx-qi" data-action="qopen:${esc(n.key)}#${i}" data-filter-item="quick" data-filter-text="${esc(`${n.label} ${t.name}`)}"><span class="dbx-ti" aria-hidden="true">${t.type === 'view' ? '◫' : '▦'}</span><span>${esc(t.name)}</span><small>${esc(n.label)}</small></button>`),
    );
  }
  return `<div class="dbx-quick" role="dialog" aria-label="Open a table"><div class="dbx-qbox">
    <div class="dbx-qhead"><input type="search" name="qtables" value="${esc(ws.quickText || '')}" placeholder="Open a table: type part of its name, then Enter" data-filter="quick" data-submit="quick-open" data-autofocus aria-label="Table name">${btn('quick', '×', 'class="dbx-ghost" aria-label="Close" title="Close (Ctrl+P)"')}</div>
    <div class="dbx-qlist">${items.slice(0, 600).join('')}<span class="fp-muted" data-filter-empty="quick" style="padding:10px">No table by that name.</span></div></div></div>`;
}

/** The first table of the tab whose database and name hold every word typed (an exact name first). */
export function quickPick(ws, text) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const all = [];
  for (const n of (ws.nodes || []).filter((x) => !x.error)) (ws.tables[n.key] || []).forEach((t) => all.push({ n, t, hay: `${n.label} ${t.name}`.toLowerCase() }));
  return all.find((x) => x.t.name.toLowerCase() === words.join(' ')) || all.find((x) => words.every((w) => x.hay.includes(w))) || null;
}

/** The WordPress of a tool tab's database. */
export async function wpOf(ws, tab) {
  const n = nodeOf(ws, tab.node);
  if (!n || n.error) throw new Error('That database is not open now');
  const e = n.entry;
  const engine = engineOf(e);
  const list = await nodeTables(ws, n);
  const p = wpPrefixOf(list);
  if (!p) throw new Error('This database has no WordPress tables');
  return { n, e, engine, p, list, ref: (name) => tableRef(engine, { db: n.where, schema: n.where, name }) };
}

/** What loads on every page of the site: options WordPress loads always. */
export async function readAutoload(e, options) {
  const on = "('yes', 'on', 'auto', 'auto-on')";
  const tot = rowsOf(await q(e, `SELECT COUNT(*), COALESCE(SUM(LENGTH(option_value)), 0) FROM ${options} WHERE autoload IN ${on}`))[0] || [0, 0];
  const top = rowsOf(await q(e, `SELECT option_name, LENGTH(option_value) FROM ${options} WHERE autoload IN ${on} ORDER BY 2 DESC LIMIT 15`));
  return { count: Number(tot[0]), total: Number(tot[1]), top: top.map((r) => [String(r[0]), Number(r[1])]) };
}

export const writable = (n) => {
  if (n && n.entry && n.entry.readOnly) throw new Error('This database is open read only: turn Read only off in its overview to change it');
};

/** The New table form's values, kept to draw it again. */
export const tableForm = (values) => Object.fromEntries(Object.entries(values).filter(([k]) => /^(tname|autoId|c\d+(name|type|null|def))$/.test(k)));

/** Text as a MySQL quoted string, by the session's sql_mode (account names and passwords take no other form of value). */
export async function mysqlQuoted(e, text) {
  const mode = String(first(await q(e, 'SELECT @@SESSION.sql_mode').catch(() => [])) || '');
  const s = String(text);
  return `'${(/NO_BACKSLASH_ESCAPES/i.test(mode) ? s : s.replace(/\\/g, '\\\\')).replace(/'/g, "''")}'`;
}
