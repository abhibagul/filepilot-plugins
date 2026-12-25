// The database tab: its databases and tables on the left, its tabs, the overview.

import { btn, esc, icon, notice } from '../../../shared/html.js';
import { size } from './values.js';
import { opened } from './open.js';
import { TAB_MARKS, TOOL_MENU, TREE_MAX, loadNodes, nodeOf, nodeTables, restoreWs, wsEntries, wsKey, wsOf } from './workspace.js';
import { STYLE } from './style.js';
import { engineLabel, initials, prefixOf, serverName, shortCount } from './draw.js';
import { drawTableTab, guardProduction } from './table-tab.js';
import { drawQueryTab, drawReplaceTab } from './query-tab.js';
import { drawDiagram, drawRoutines } from './diagram.js';
import { wpPrefixOf } from './wordpress.js';
import { drawActivity, drawBackups, drawChanges, drawCompare, drawCsv, drawNewTable, drawQuick, drawStaging, drawUsers, drawWordPress } from './tool-tabs.js';
import { entryForm } from './side-panel.js';

export async function renderBrowser(ctx) {
  const state = (ctx && ctx.state) || {};
  const list = await wsEntries(state);
  const key = wsKey(state);
  const ws = wsOf(key);
  const server = state.server || (list[0] && list[0].via) || null;
  const serverLabel = server ? await serverName(server) : list[0] ? list[0].name : 'Database';
  if (!list.length && !server) return `${STYLE}<div class="fp-fill"><div class="dbx-empty"><b>This database is no longer saved</b><span>Open it again from the Databases panel.</span></div></div>`;
  if (ws.nodes === null) await loadNodes(ws, list);
  if (!ws.restored) await restoreWs(key, ws);
  // Opened from the side panel on one database: show that one.
  if (ws.focus) {
    const fn = (ws.nodes || []).find((x) => x.entry.id === ws.focus && !x.error);
    if (fn) {
      ws.current = fn.key;
      ws.expanded[fn.key] = true;
      const front = ws.tabs.find((t) => t.id === ws.active);
      if (front && front.node !== fn.key) ws.active = null;
    }
    ws.focus = null;
  }
  const first = (ws.nodes || []).find((n) => !n.error);
  const info = first && opened.get(first.entry.id) ? opened.get(first.entry.id).info : null;
  const production = !!(info && info.production);

  // Left: the databases, each opening into its tables.
  let tree = '';
  for (const n of ws.nodes || []) {
    const open = !!ws.expanded[n.key];
    const tbls = open && !n.error ? await nodeTables(ws, n) : [];
    const prefix = prefixOf(tbls);
    tree += `<button class="dbx-db${ws.current === n.key ? ' cur' : ''}${n.error ? ' err' : ''}" data-action="node:${esc(n.key)}" aria-expanded="${open}">
      <span class="dbx-chev">${n.error ? '' : open ? '▾' : '▸'}</span><span class="dbx-dot"></span><span class="dbx-name">${esc(n.label)}</span>${n.entry.readOnly ? `<span class="dbx-lock" title="Read only">${icon('Lock')}</span>` : ''}<span class="dbx-count">${open && !n.error ? `${tbls.length}` : ''}</span></button>`;
    if (n.error) tree += `<div class="dbx-err">${esc(n.error)} ${btn(`retry:${n.entry.id}`, 'Try again', 'class="dbx-ghost"')}</div>`;
    // Very many tables (a WordPress multisite, Magento): the first ones drawn on each click, the rest when asked
    // (Find a table and Ctrl+P still reach every one).
    const shown = ws.allTables && ws.allTables[n.key] ? tbls.length : Math.min(tbls.length, TREE_MAX);
    for (let i = 0; i < shown; i++) {
      const t = tbls[i];
      const on = ws.active === `${n.key}#${t.name}`;
      tree += `<button class="dbx-t${on ? ' on' : ''}" data-action="open:${esc(n.key)}#${i}" data-filter-item="tables" data-filter-text="${esc(`${n.label} ${t.name}`)}" title="${esc(`${n.label}.${t.name}`)}"><span class="dbx-ti" aria-hidden="true">${t.type === 'view' ? '◫' : '▦'}</span><span>${esc(prefix ? t.name.slice(prefix.length) : t.name)}</span><span class="dbx-num">${shortCount(t.rows)}</span></button>`;
    }
    if (shown < tbls.length) tree += btn(`all-tables:${n.key}`, `Show all ${tbls.length.toLocaleString('en')} tables`, 'class="dbx-ghost" style="margin-left:22px"');
  }
  const pins = (ws.pinned || [])
    .map((p) => {
      const at = p.lastIndexOf('#');
      const n = nodeOf(ws, p.slice(0, at));
      const list = n && ws.tables[n.key];
      const i = list ? list.findIndex((t) => t.name === p.slice(at + 1)) : -1;
      return n && i >= 0 ? `<button class="dbx-t${ws.active === p ? ' on' : ''}" data-action="open:${esc(n.key)}#${i}" title="${esc(`${n.label}.${list[i].name}`)}"><span class="dbx-ti" aria-hidden="true" style="color:var(--fp-brand)">★</span><span>${esc(list[i].name)}</span><span class="dbx-num">${esc(n.label.length > 14 ? '' : n.label)}</span></button>` : '';
    })
    .join('');
  if (pins) tree = `<div class="dbx-cap">Pinned</div>${pins}<div class="dbx-cap" style="display:flex;align-items:center">Databases<span style="flex:1"></span>${btn('tool:add', '+', 'class="dbx-ghost" style="width:auto;height:22px;padding:0 8px" title="Add a database" aria-label="Add a database"')}</div>${tree}`;
  let found = '';
  if (server) {
    if (ws.found === null) found = `<div class="dbx-cap">Also on this server</div>${btn('scan', `${icon('Search')} Look for other sites’ databases`, 'class="dbx-ghost" style="justify-content:flex-start"')}`;
    else if (ws.found.length) {
      found = `<div class="dbx-cap">Also on this server</div>${ws.found
        .map((f, i) => `<div class="dbx-found"><span><b>${esc(f.found.database || f.found.file || '?')}</b><small title="${esc(f.path)}">${esc(f.found.kind)} · ${esc(f.path)}</small></span>${btn(`found:${i}`, 'Open', `title="Use the login in ${esc(f.path)}"`)}</div>`)
        .join('')}<span class="fp-muted" style="font-size:11px;padding:4px 6px">Found in the sites’ settings files. Each has its own login.</span>`;
    } else found = `<div class="dbx-cap">Also on this server</div><span class="fp-muted" style="font-size:11.5px;padding:2px 6px">No other sites’ databases found.</span>`;
  }
  const side = `<div class="dbx-side" data-resize="tables" data-resize-min="200" data-resize-max="560" data-resize-label="Width of the table list">
    <div class="dbx-head"><span class="dbx-badge" aria-hidden="true">${esc(initials(serverLabel))}</span><span class="dbx-head-text"><b>${esc(serverLabel)}</b><span>${esc(info ? `${info.server}${info.tunnel ? ' · through SSH' : ''}` : 'Not connected')}</span></span>${production ? '<span class="fp-badge warn">prod</span>' : ''}${btn('refresh-all', icon('RefreshCw'), 'class="dbx-ghost" title="Read again" aria-label="Read again"')}</div>
    <div class="dbx-find"><input type="search" placeholder="Find a table" data-filter="tables" aria-label="Find a table">${btn('quick', icon('Search'), 'class="dbx-ib" data-shortcut="ctrl+p" aria-label="Open a table (Ctrl+P)" data-tip="Open a table · Ctrl+P"')}${btn('new-query', '+ SQL', 'title="New SQL tab"')}</div>
    <div class="dbx-tree">${pins ? '' : `<div class="dbx-cap" style="display:flex;align-items:center">Databases<span style="flex:1"></span>${btn('tool:add', '+', 'class="dbx-ghost" style="width:auto;height:22px;padding:0 8px" title="Add a database" aria-label="Add a database"')}</div>`}${tree || '<span class="fp-muted" style="padding:4px 6px">None yet.</span>'}${found}</div>
    <div class="dbx-foot">${btn('tool:backup', 'Back up')}${btn('tool:import', 'Import', production ? 'data-confirm="This is a production server. Import a file into it?"' : '')}<details class="dbx-menu dbx-up"><summary>Tools</summary><div>${TOOL_MENU.map(([a, l]) => btn(`tool:${a}`, l)).join('')}</div></details></div>
  </div>`;

  // Right: the tabs.
  const tabs = ws.tabs
    .map((t) => {
      const n = nodeOf(ws, t.node);
      const other = n && ws.nodes.filter((x) => !x.error).length > 1 ? `${n.label} › ` : '';
      const label = t.kind === 'table' ? `${other}${t.table.name}` : t.label;
      const ic = t.kind === 'table' ? (t.table.type === 'view' ? '◫' : '▦') : t.kind === 'query' ? '⌘' : TAB_MARKS[t.kind] || '⚙';
      return `<div class="dbx-tab${ws.active === t.id ? ' on' : ''}"><button role="tab" aria-selected="${ws.active === t.id}" data-action="tab:${esc(t.id)}" title="${esc(label)}"><span aria-hidden="true" style="color:var(--fp-muted)">${ic}</span> <span>${esc(label)}</span></button><button class="dbx-x" data-action="close:${esc(t.id)}" aria-label="Close ${esc(label)}"${t.txOpen ? ' data-confirm="Its transaction is still open. Close the tab and roll it back (nothing it changed is kept)?" data-confirm-label="Roll back and close"' : ''}>×</button></div>`;
    })
    .join('');
  const tab = ws.tabs.find((t) => t.id === ws.active) || null;
  let main = '';
  let grids = {};
  let code = {};
  try {
    if (!tab) main = await drawOverview(ws, production);
    else if (tab.kind === 'table') ({ main, grids } = await drawTableTab(ws, tab, production));
    else if (tab.kind === 'query') ({ main, grids, code } = await drawQueryTab(ws, tab, production));
    else if (tab.kind === 'replace') main = drawReplaceTab(ws, tab, production);
    else if (tab.kind === 'add') main = `<div class="dbx-scroll">${await entryForm(null, server)}</div>`;
    else if (tab.kind === 'wp') main = `<div class="dbx-scroll">${await drawWordPress(ws, tab, production)}</div>`;
    else if (tab.kind === 'diagram') main = await drawDiagram(ws, tab);
    else if (tab.kind === 'routines') main = await drawRoutines(ws, tab);
    else if (tab.kind === 'staging') main = `<div class="dbx-scroll">${await drawStaging(ws, tab, production)}</div>`;
    else if (tab.kind === 'changes') main = `<div class="dbx-scroll">${await drawChanges(ws)}</div>`;
    else if (tab.kind === 'backups') main = `<div class="dbx-scroll">${await drawBackups(ws, tab)}</div>`;
    else if (tab.kind === 'csv') main = `<div class="dbx-scroll">${drawCsv(ws, tab)}</div>`;
    else if (tab.kind === 'compare') main = `<div class="dbx-scroll">${drawCompare(ws, tab)}</div>`;
    else if (tab.kind === 'users') main = `<div class="dbx-scroll">${await drawUsers(ws, tab)}</div>`;
    else if (tab.kind === 'activity') main = `<div class="dbx-scroll">${await drawActivity(ws, tab)}</div>`;
    else if (tab.kind === 'newtable') main = `<div class="dbx-scroll">${drawNewTable(ws, tab)}</div>`;
    // A second table beside the first, each its own grid.
    if (tab && tab.kind === 'table' && tab.beside && tab.view === 'data') {
      const other = ws.tabs.find((t) => t.id === tab.beside && t.kind === 'table');
      if (other) {
        const b = await drawTableTab(ws, other, production, 'beside');
        main = `<div class="dbx-split"><div class="dbx-pane" data-resize="beside" data-resize-min="240" data-resize-label="Width of the first table">${main}</div><div class="dbx-pane">${b.main}</div></div>`;
        grids = { ...grids, ...b.grids };
      } else tab.beside = null;
    }
  } catch (err) {
    main = `<div class="dbx-empty"><b>Could not show it</b><span>${esc(err.message || err)}</span>${btn('reload-tab', 'Try again')}</div>`;
  }
  const quick = ws.quick ? await drawQuick(ws) : '';
  const html = `${STYLE}<div class="fp-fill"><div class="dbx">${side}<div class="dbx-main"><div class="dbx-tabs" role="tablist" aria-label="Open tables and queries">${tabs}${btn('new-query', '+', 'class="dbx-plus" aria-label="New SQL tab" title="New SQL tab"')}</div>${ws.note ? `<div class="dbx-note">${notice(ws.note)}</div>` : ''}<div class="dbx-body">${main}</div></div>${quick}</div></div>`;
  return { html: production ? guardProduction(html) : html, grids, code };
}

/** With no tab open: the database in front at a glance, and what to do with it. */
async function drawOverview(ws, production) {
  const n = nodeOf(ws, ws.current) || (ws.nodes || []).find((x) => !x.error);
  if (!n) return `<div class="dbx-empty"><b>No database to show</b><span>Add one with + next to Databases.</span></div>`;
  const list = await nodeTables(ws, n);
  const info = opened.get(n.entry.id) ? opened.get(n.entry.id).info : null;
  const rows = list.reduce((a, t) => a + (t.rows || 0), 0);
  const bytes = list.reduce((a, t) => a + (t.size || 0), 0);
  const prefix = prefixOf(list);
  const big = [...list].filter((t) => t.type === 'table').sort((a, b) => (b.size || b.rows || 0) - (a.size || a.rows || 0)).slice(0, 8);
  const top = Math.max(1, ...big.map((t) => t.size || t.rows || 0));
  const stat = (v, l) => `<div class="dbx-stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  const act = (a, title, sub, extra = '') => btn(a, `<b>${title}</b><small>${sub}</small>`, extra);
  return `<div class="dbx-over">
    <div><div class="dbx-cap" style="padding:0">Database</div><h2>${esc(n.label)}</h2><span class="fp-muted">${esc(info ? info.server : engineLabel(n.entry))}${info && info.tunnel ? ' · through SSH' : ''}${production ? ' · production' : ''}${prefix ? ` · tables start with ${prefix}` : ''}</span></div>
    <div class="dbx-stats">${stat(list.filter((t) => t.type === 'table').length.toLocaleString('en'), 'tables')}${list.some((t) => t.type === 'view') ? stat(list.filter((t) => t.type === 'view').length.toLocaleString('en'), 'views') : ''}${rows ? stat(`~${shortCount(rows)}`, 'rows') : ''}${bytes ? stat(size(bytes), 'on disk') : ''}</div>
    <div class="dbx-actions">
      ${act('new-query', `${icon('Code2')} New SQL tab`, 'Write and run SQL')}
      ${act('tool:backup', `${icon('Archive')} Back up`, 'The whole database to a .sql.gz file')}
      ${act('tool:import', `${icon('Upload')} Import`, 'Run a .sql or .sql.gz file', production ? 'data-confirm="This is a production server. Import a file into it?"' : '')}
      ${act('tool:replace', `${icon('Replace')} Find and replace`, 'E.g. a site’s old address')}
      ${wpPrefixOf(list) ? act('tool:wp', `${icon('Globe')} WordPress tools`, 'Address, users, rescue, clean-up') + act('tool:staging', `${icon('Layers')} Copy to staging`, 'This site into another database, its address put right') : ''}
      ${act('tool:backups', `${icon('History')} Backups FilePilot made`, 'Restore one made before a change')}
      ${act('tool:diagram', `${icon('Waypoints')} Diagram`, 'Its tables and how they link')}
      ${n.entry.readOnly ? '' : act('tool:newtable', `${icon('Plus')} New table`, 'Columns, types and a key')}
    </div>
    <div class="dbx-ro"><label class="fp-check"><input type="checkbox" data-action="readonly" ${n.entry.readOnly ? 'checked' : ''}> Read only</label><span>${n.entry.readOnly ? 'The server refuses any change to it in this tab, and FilePilot offers none.' : 'For a look without risk: the server itself then refuses changes.'}</span></div>
    ${big.length ? `<div class="dbx-cap" style="padding:0">Largest tables</div><div class="dbx-bars">${big
      .map((t) => {
        const i = list.indexOf(t);
        const v = t.size || t.rows || 0;
        return `<div class="dbx-barrow">${btn(`open:${n.key}#${i}`, esc(prefix ? t.name.slice(prefix.length) : t.name), `title="${esc(t.name)}"`)}<span class="dbx-track"><i style="width:${Math.max(2, Math.round((v / top) * 100))}%"></i></span><span>${t.size ? size(t.size) : shortCount(t.rows)}</span></div>`;
      })
      .join('')}</div>` : ''}
  </div>`;
}
