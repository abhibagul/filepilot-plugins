// A table's tab: its rows in the grid, its structure, what links to it.

import { btn, esc, icon } from '../../../shared/html.js';
import { size } from './values.js';
import { qi, tableRef } from './sql.js';
import { first, q, rowsOf } from './open.js';
import { MYSQL_CASCADES, MYSQL_TRIGGERS, PG_CASCADES, batch, describeKept, engineOf } from './describe.js';
import { PAGE_SIZES, nodeOf } from './workspace.js';
import { loadRows } from './rows.js';
import { engineLabel } from './draw.js';
import { triggersOf } from './diagram.js';
import { COMMON_TYPES } from './backups.js';
import { choicesAll, relationsOf } from './relations.js';
import { enumOptions, wpLinks, wpPrefixOf } from './wordpress.js';

export async function drawTableTab(ws, tab, production, gridId = 'rows') {
  const n = nodeOf(ws, tab.node);
  if (!n) throw new Error('That database is not open anymore');
  const e = n.entry;
  if (!tab.desc) tab.desc = await describeKept(ws, tab.node, e, tab.table);
  const d = tab.desc;
  const isTable = tab.table.type !== 'view';
  const editable = isTable && d.pk.length > 0 && !e.readOnly;
  const list = ws.tables[tab.node] || [];
  if (!tab.rels) {
    tab.rels = await relationsOf(e, tab.table, wpPrefixOf(list) || '', d.links).catch(() => ({}));
    tab.choices = await choicesAll(ws, n, list, tab.rels).catch(() => ({}));
    tab.cascades = editable ? await cascadesOf(e, tab.table, list, d.cascadeRows).catch(() => []) : [];
  }
  const pinned = (ws.pinned || []).includes(`${tab.node}#${tab.table.name}`);
  const chips = tab.filters.map((f, i) => `<span class="dbx-chip">${esc(f.raw ? f.raw : `${f.column} ${f.isNull ? 'is NULL' : f.contains !== undefined ? `contains ${f.contains}` : `= ${f.value}`}`)}${btn(`unfilter:${i}`, '×', `aria-label="Remove filter"`)}</span>`).join('');
  if (gridId === 'beside') {
    const rows = await rowsKept(ws, e, tab, d);
    const hid = rows.columns.map((c) => c.name === '__rowid');
    tab.gridCols = rows.columns.filter((_, i) => !hid[i]).map((c) => c.name);
    return {
      main: `<div class="dbx-bar"><h2 class="fp-truncate">${esc(tab.table.name)}</h2><span style="flex:1"></span>${btn('beside-close', '×', 'aria-label="Close the table beside" title="Close"')}</div><fp-grid data-grid="beside"></fp-grid>`,
      grids: { beside: gridSpec(e, tab, d, rows, rows.columns.filter((_, i) => !hid[i]), hid, editable, isTable, production) },
    };
  }
  const head = `<div class="dbx-bar">${btn('pin', pinned ? '★' : '☆', `class="dbx-ghost" style="font-size:15px;padding:0 4px" title="${pinned ? 'Unpin' : 'Pin to the top of the list'}" aria-label="${pinned ? 'Unpin' : 'Pin'}"`)}<h2>${esc(tab.table.name)}</h2>
    <div class="dbx-seg" role="tablist" aria-label="View">${btn('view:data', 'Data', `role="tab" aria-selected="${tab.view === 'data'}"`)}${btn('view:structure', 'Structure', `role="tab" aria-selected="${tab.view === 'structure'}"`)}</div>
    ${tab.view === 'data' ? `<span class="dbx-sep"></span><input type="search" name="search" value="${esc(tab.search)}" placeholder="Search rows" data-submit="search" style="width:190px" aria-label="Search rows">${chips}${btn('filter-open', '+ Filter')}` : ''}
    <span style="flex:1"></span>
    ${tab.view === 'data' && isTable && !e.readOnly ? btn('csv-open', `${icon('Upload')} Import CSV`) : ''}
    ${tab.view === 'data' ? `<details class="dbx-menu"><summary>Export</summary><div>${btn('export:csv', 'CSV (Excel)')}${btn('export:json', 'JSON')}${btn('export:sql', 'SQL INSERTs')}</div></details>` : ''}
    ${ws.tabs.filter((x) => x.kind === 'table' && x.id !== tab.id).length ? `<details class="dbx-menu"><summary title="Show another open table beside this one">Beside</summary><div>${ws.tabs.filter((x) => x.kind === 'table' && x.id !== tab.id).map((x) => btn(`beside:${x.id}`, esc(x.table.name))).join('')}</div></details>` : ''}
    ${btn('reload-tab', icon('RefreshCw'), 'title="Read again" aria-label="Read again"')}</div>`;
  const filterRow = tab.filterOpen
    ? `<div class="dbx-bar"><label class="fp-muted" for="fcol">Show rows where</label><select id="fcol" name="fcol">${d.columns.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select>
      <select name="fop" aria-label="How"><option value="=">is</option><option value="contains">contains</option><option value="null">is NULL</option><option value="raw">SQL condition…</option></select>
      <input name="fval" placeholder="value" data-submit="filter-add" style="flex:1;max-width:320px" aria-label="Value">${btn('filter-add', 'Add', 'class="primary"')}${btn('filter-open', 'Cancel')}</div>`
    : '';
  if (tab.view === 'structure') return { main: `${head}${await drawStructure(ws, tab, n, d, production, isTable)}`, grids: {} };
  const rows = await rowsKept(ws, e, tab, d);
  const hidden = rows.columns.map((c) => c.name === '__rowid');
  const gridCols = rows.columns.filter((_, i) => !hidden[i]);
  tab.gridCols = gridCols.map((c) => c.name);
  const from = tab.page * tab.size + 1;
  const total = tab.table.rows !== null && !tab.search && !tab.filters.length ? ` of ~${Number(tab.table.rows).toLocaleString('en')}` : '';
  const pager = { text: rows.rows.length ? `Rows ${from.toLocaleString('en')}–${(from + rows.rows.length - 1).toLocaleString('en')}${total}` : '', prev: tab.page > 0, next: rows.more, size: tab.size, sizes: PAGE_SIZES };
  const grid = gridSpec(e, tab, d, rows, gridCols, hidden, editable, isTable, production);
  grid.pager = pager;
  return { main: `${head}${filterRow}<fp-grid data-grid="rows"></fp-grid>`, grids: { rows: grid } };
}

/**
 * A table's rows, read again only when what it shows changed (page, sort,
 * search, filters: tab.loads) or data may have (ws.dataVersion); not for a pin,
 * a click in the list or a tab switched to and back.
 */
async function rowsKept(ws, e, tab, d) {
  // A column removed since (here or with SQL): its sort and filters go with it, else the rows could never be read again.
  const has = (name) => d.columns.some((c) => c.name === name) || (d.rowid && name === 'rowid');
  if (tab.sort && !has(tab.sort.column)) tab.sort = null;
  if (tab.filters.some((f) => !f.raw && !has(f.column))) tab.filters = tab.filters.filter((f) => f.raw || has(f.column));
  const key = `${tab.loads}|${tab.page}|${tab.size}|${ws.dataVersion || 0}`;
  if (!tab.shown || tab.shownKey !== key) {
    tab.shown = await loadRows(e, tab, d);
    tab.shownKey = key;
  }
  return tab.shown;
}

/** Actions that only change what is shown: they leave kept rows, descriptions and choices as they are. */
export const VIEW_ONLY = new Set(['node', 'open', 'all-tables', 'tab', 'close', 'new-query', 'view', 'filter-open', 'filter-add', 'unfilter', 'search', 'size', 'page', 'grid-size', 'grid-page', 'grid-sort', 'grid-filter', 'grid-preview', 'grid-ref', 'quick', 'qopen', 'quick-open', 'pin', 'beside', 'beside-close', 'history', 'format', 'snip', 'snip-save', 'snip-del', 'result', 'qnode', 'col-add', 'col-edit', 'col-cancel', 'tx', 'staging-pick', 'routine-show', 'routine-sql', 'trigger-sql', 'csv-open', 'csv-pick', 'scan', 'found', 'export', 'export-result', 'create-to-sql', 'stop', 'backup-now', 'auto-backup', 'activity', 'grants', 'explain', 'reload-tab', 'retry', 'refresh-all', 'add-cancel']);

/** Actions that change rows only, not tables or columns: kept descriptions stay. */
export const ROWS_ONLY = new Set(['grid-save', 'undo', 'csv-run', 'replace-run', 'wp', 'kill', 'adduser', 'dropuser', 'grants']);

/**
 * After an action that may have changed data (anything not only shown, and SQL
 * that changes): kept rows and choices are read again, and descriptions too
 * unless only rows changed.
 */
export function dataChanged(ws, rowsOnly = false) {
  ws.dataVersion = (ws.dataVersion || 0) + 1;
  ws.choiceCache = {};
  if (!rowsOnly) ws.descs = {};
}

/** The grid of a table's rows: columns with their editors, choices and links. */
function gridSpec(e, tab, d, rows, gridCols, hidden, editable, isTable, production) {
  const from = tab.page * tab.size + 1;
  const desc = (name) => d.columns.find((c) => c.name === name) || {};
  return {
    columns: gridCols.map((c) => {
      const dc = desc(c.name);
      const type = dc.type || c.type;
      const rel = tab.rels && tab.rels[c.name];
      return {
        name: c.name,
        type,
        key: d.pk.includes(c.name),
        nullable: !!dc.nullable,
        mono: /date|time|json|char\(36\)|uuid/i.test(type || ''),
        options: enumOptions(type) || (tab.choices && tab.choices[c.name]) || undefined,
        ref: rel ? rel.table : undefined,
        readOnly: (!!dc.auto && d.pk.includes(c.name)) || !!dc.generated,
      };
    }),
    rows: rows.rows.map((r) => r.filter((_, i) => !hidden[i])),
    // New rows (another page, a sort, data changed): a new version; the same rows keep what waits to be saved.
    version: `${tab.id}:${tab.shownKey || tab.loads}`,
    editable,
    insert: isTable && !e.readOnly,
    delete: editable,
    sort: tab.sort ? { column: tab.gridCols.indexOf(tab.sort.column), dir: tab.sort.dir } : null,
    firstRow: from,
    empty: tab.search || tab.filters.length ? 'No rows match.' : 'This table is empty. Right-click → Add a row.',
    preview: tab.preview,
    confirmSave: production ? `${tab.table.name} is on a production server. Save the changes?` : null,
    confirmDelete: tab.cascades && tab.cascades.length ? `${cascadeWords(tab.table.name, tab.cascades)} Delete them?` : null,
    filterable: true,
    status: e.readOnly ? 'Read only' : !d.pk.length && isTable ? 'No primary key: change rows with SQL' : !isTable ? 'A view: read only' : engineLabel(e),
  };
}

/** Buttons that change a database (FilePilot asks first itself for Restore and Copy to staging). */
const CHANGES_DATA = /^(col-save|col-drop|index-add|index-drop|replace-run|undo|csv-run|dropuser|adduser|kill|newtable-run|empty-table|drop-table|tool:import|wp:(?!count$|autoload$|moved$)[\w:-]+)/;

/**
 * On a production server, every button that changes data asks first: one
 * without a question gets one, one with a question says it is production.
 */
export function guardProduction(html) {
  return html.replace(/<button data-action="([^"]+)"([^>]*)>([\s\S]*?)<\/button>/g, (whole, action, attrs, label) => {
    if (!CHANGES_DATA.test(action) || /\bdisabled\b/.test(attrs)) return whole;
    const said = 'This is a production server.';
    const m = attrs.match(/data-confirm="([^"]*)"/);
    if (m) return m[1].includes('production') ? whole : whole.replace(m[0], `data-confirm="${m[1]} ${said}"`);
    const what = label.replace(/<[^>]*>/g, '').trim() || 'Go ahead';
    return `<button data-action="${action}"${attrs} data-confirm="${esc(`${what}: ${said} Go ahead?`)}" data-confirm-label="${esc(what)}">${label}</button>`;
  });
}

/** Empty and Delete, set apart in a red box so nobody presses them by chance. */
function dangerZone(name, production, backs) {
  const prod = production ? ' This is a production server.' : '';
  const safe = backs ? ' FilePilot backs the table up first: Backups can put it back.' : ' This cannot be undone.';
  return `<section class="dbx-danger" aria-label="Danger zone"><div class="dbx-danger-title">${icon('ShieldAlert')} Danger zone</div>
    <div class="dbx-danger-row"><div><b>Empty this table</b><span>Removes every row; the table and its columns stay.</span></div>${btn('empty-table', 'Empty it', `class="danger" data-confirm="Remove every row of ${esc(name)}?${safe}${prod}" data-confirm-label="Empty it"`)}</div>
    <div class="dbx-danger-row"><div><b>Delete this table</b><span>Removes the table and all its rows.</span></div>${btn('drop-table', 'Delete the table', `class="danger" data-confirm="Delete the table ${esc(name)} and all its rows?${safe}${prod}" data-confirm-label="Delete it"`)}</div></section>`;
}

/** The tables whose columns point to `t`: declared foreign keys, and WordPress's links. */
async function relationsInto(e, t, list, prefix, known) {
  const engine = engineOf(e);
  const out = [];
  let r = [];
  if (known) r = known;
  else if (engine === 'mysql') r = rowsOf(await q(e, 'SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE REFERENCED_TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME = ?', [t.db, t.name]).catch(() => []));
  else if (engine === 'postgres') r = rowsOf(await q(e, "SELECT cl.relname, a.attname, af.attname FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1] WHERE c.contype = 'f' AND c.confrelid = ?::regclass", [tableRef(engine, t)]).catch(() => []));
  else for (const x of list.filter((y) => y.type === 'table').slice(0, 80)) for (const f of rowsOf(await q(e, `PRAGMA foreign_key_list(${qi(engine, x.name)})`).catch(() => []))) if (String(f[2]) === t.name) r.push([x.name, f[3], f[4]]);
  for (const x of r) out.push({ table: String(x[0]), column: String(x[1]), toColumn: String(x[2]) });
  if (prefix) for (const l of wpLinks(prefix)) if (l.to === t.name && list.some((y) => y.name === l.table) && !out.some((o) => o.table === l.table && o.column === l.column)) out.push({ table: l.table, column: l.column, toColumn: l.toColumn, inferred: true });
  return out;
}

/**
 * The tables whose rows a delete here changes too: their foreign keys point here ON DELETE CASCADE (their
 * rows deleted, and theirs in turn), SET NULL or SET DEFAULT. [{ table, schema, rule }]
 */
export async function cascadesOf(e, t, list, known) {
  const engine = engineOf(e);
  const out = [];
  const seen = new Set([t.name]);
  let todo = [t];
  for (let depth = 0; depth < 5 && todo.length; depth++) {
    const next = [];
    for (const x of todo) {
      let rows = [];
      // The table's own were read with its description (describeFast).
      if (depth === 0 && known) rows = known.map((r) => [String(r[0]), String(r[1]), String(r[2] || '')]);
      else if (engine === 'mysql') rows = rowsOf(await q(e, MYSQL_CASCADES, [x.db || t.db, x.name]).catch(() => [])).map((r) => [String(r[0]), String(r[1]), String(r[2])]);
      else if (engine === 'postgres') rows = rowsOf(await q(e, PG_CASCADES, [tableRef(engine, x)]).catch(() => [])).map((r) => [String(r[0]), String(r[1]), String(r[2])]);
      else {
        // SQLite acts on them only with foreign keys on (FilePilot's connections have them on).
        if (depth === 0 && String(first(await q(e, 'PRAGMA foreign_keys').catch(() => []))) !== '1') return [];
        for (const y of list.filter((z) => z.type === 'table').slice(0, 300)) for (const f of rowsOf(await q(e, `PRAGMA foreign_key_list(${qi(engine, y.name)})`).catch(() => []))) if (String(f[2]) === x.name && /CASCADE|SET NULL|SET DEFAULT/i.test(String(f[6]))) rows.push([y.name, String(f[6]).toUpperCase(), '']);
      }
      for (const [name, rule, where] of rows) {
        if (out.some((o) => o.table === name && o.rule === rule)) continue;
        out.push({ table: name, rule, schema: engine === 'postgres' ? where : undefined, db: engine === 'mysql' ? where : undefined });
        // Rows deleted there delete theirs in turn.
        if (rule === 'CASCADE' && !seen.has(name)) {
          seen.add(name);
          next.push({ name, schema: engine === 'postgres' ? where : undefined, db: engine === 'mysql' ? where : undefined });
        }
      }
    }
    todo = next;
  }
  return out;
}

/** In words: what deleting rows of `name` does to other tables. */
function cascadeWords(name, cascades) {
  const del = [...new Set(cascades.filter((c) => c.rule === 'CASCADE').map((c) => c.table))];
  const nul = [...new Set(cascades.filter((c) => c.rule !== 'CASCADE').map((c) => c.table))];
  const parts = [del.length ? `also deletes the rows pointing to them in ${del.join(', ')}` : '', nul.length ? `${del.length ? 'and ' : 'also '}empties their links in ${nul.join(', ')}` : ''].filter(Boolean);
  return `Deleting rows of ${name} ${parts.join(' ')} (the database does it: ON DELETE ${del.length ? 'CASCADE' : 'SET NULL'}). FilePilot backs those tables up first.`;
}

/** An index's columns: listed by MySQL and SQLite, read from its definition on PostgreSQL. */
const indexColumns = (i) => (i.columns.length ? i.columns : ((String(i.def || '').match(/\(([^)]*)\)\s*$/) || [])[1] || '').split(',').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean));

/**
 * A table's structure, laid out to read: its columns and indexes in full (the
 * page scrolls, never a box inside it), the definition folded away; beside them
 * the table at a glance, the tables it links with, what to do, and the danger zone.
 */
async function drawStructure(ws, tab, n, d, production, isTable) {
  const e = n.entry;
  const engine = engineOf(e);
  const ro = !isTable || !!e.readOnly;
  const list = ws.tables[tab.node] || [];
  if (!tab.into || !tab.triggers) {
    // MySQL: the links into it and its triggers, asked together.
    const both = engine === 'mysql' ? await batch(e, ['SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE REFERENCED_TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME = ?', MYSQL_TRIGGERS], [tab.table.db, tab.table.name, tab.table.db, tab.table.name]) : null;
    tab.into = await relationsInto(e, tab.table, list, wpPrefixOf(list) || '', both && both[0].rows).catch(() => []);
    tab.triggers = await triggersOf(e, tab.table, both && both[1].rows).catch(() => []);
  }
  const rels = tab.rels || {};
  const opener = (name, label, extra = '') => {
    const i = list.findIndex((x) => x.name === name);
    return i < 0 ? `<span class="fp-mono">${esc(label)}</span>` : btn(`open:${n.key}#${i}`, esc(label), `class="dbx-link" title="Open ${esc(name)}" ${extra}`);
  };
  const none = '<span class="dbx-none">—</span>';
  const def = (v) => (v === null || v === undefined || v === '' ? none : /^null$/i.test(String(v)) ? '<span class="dbx-none">NULL</span>' : `<code class="dbx-def-v" title="${esc(v)}">${esc(v)}</code>`);
  const indexed = new Map();
  for (const i of d.indexes) for (const c0 of indexColumns(i)) if (!(i.name === 'PRIMARY' || /_pkey$/.test(i.name))) { const c = c0.replace(/\(\d+\)$/, ''); indexed.set(c, indexed.get(c) || (i.unique ? 'unique' : 'indexed')); }
  const f = tab.colForm;
  const types = `<datalist id="dbx-types">${(COMMON_TYPES[engine] || []).map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`;
  const editRow = (i) => `<tr class="dbx-editrow"><td class="dbx-n">${i === null ? '+' : i + 1}</td>
    <td><input name="cname" value="${esc(f.name || '')}" placeholder="column_name" aria-label="Column name" data-autofocus data-submit="col-save"></td>
    <td><input name="ctype" list="dbx-types" value="${esc(f.type || '')}" placeholder="${esc((COMMON_TYPES[engine] || ['text'])[2] || 'text')}" aria-label="Type" data-submit="col-save"></td>
    <td><label class="fp-check"><input type="checkbox" name="cnull" ${f.nullable !== false ? 'checked' : ''}> NULL</label></td>
    <td><input name="cdef" value="${esc(f.def ?? '')}" placeholder="none" aria-label="Default" data-submit="col-save"></td>
    <td class="dbx-acts">${btn('col-save', i === null ? 'Add' : 'Save', 'class="primary"')}${btn('col-cancel', 'Cancel')}</td></tr>`;
  const colRows = d.columns
    .map((c, i) => {
      if (f && f.index === i) return editRow(i);
      const rel = rels[c.name];
      const badges = [
        d.pk.includes(c.name) ? '<span class="fp-badge ok" title="Primary key">key</span>' : '',
        c.auto ? '<span class="fp-badge info" title="Numbered by itself">auto</span>' : '',
        indexed.get(c.name) ? `<span class="fp-badge" title="In an index">${indexed.get(c.name)}</span>` : '',
        rel ? `<span class="dbx-rel" title="${esc(`${rel.table}.${rel.column}`)} (${rel.inferred ? 'how WordPress links them' : 'a foreign key'})">${rel.inferred ? '⇢' : '→'} ${opener(rel.table, rel.table)}</span>` : '',
      ].join('');
      const extra = String(c.extra || '').replace(/DEFAULT_GENERATED\s*/i, '').replace(/^(auto_increment|identity)$/i, '').trim();
      return `<tr><td class="dbx-n">${i + 1}</td><td><div class="dbx-cname"><b>${esc(c.name)}</b>${badges}${extra ? `<span class="dbx-extra">${esc(extra)}</span>` : ''}</div></td><td><code class="dbx-type">${esc(c.type)}</code></td>
        <td>${c.nullable ? '<span class="dbx-yes">yes</span>' : none}</td><td>${def(c.def)}</td>
        <td class="dbx-acts">${ro ? '' : `${btn(`col-edit:${i}`, icon('Pencil'), `class="dbx-ib" aria-label="Change ${esc(c.name)}" data-tip="Change"`)}${btn(`col-drop:${i}`, icon('Trash2'), `class="dbx-ib bad" aria-label="Remove ${esc(c.name)}" data-tip="Remove" data-confirm="Remove the column ${esc(c.name)} and what it holds? FilePilot backs the table up first." data-confirm-label="Remove"`)}`}</td></tr>`;
    })
    .join('');
  const columns = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Columns</b><span class="dbx-count">${d.columns.length}</span><span style="flex:1"></span>${ro ? '' : btn('col-add', `${icon('Plus')} Add column`, f && f.index === null ? 'disabled' : '')}</div>
    <div class="dbx-tw"><table class="dbx-st"><thead><tr><th class="dbx-n">#</th><th>Name</th><th>Type</th><th>NULL</th><th>Default</th><th></th></tr></thead><tbody>${colRows}${f && f.index === null ? editRow(null) : ''}</tbody></table></div>
    ${f && engine === 'sqlite' && f.index !== null ? '<div class="dbx-sec-f fp-hint">SQLite can only rename a column here; change its type with SQL.</div>' : ''}${types}</section>`;

  const idxRows = d.indexes
    .map((i) => {
      const primary = i.name === 'PRIMARY' || /_pkey$/.test(i.name);
      return `<tr><td><b class="fp-mono">${esc(i.name)}</b></td><td><div class="dbx-chips">${indexColumns(i).map((c) => `<code>${esc(c)}</code>`).join('') || `<code>${esc(i.def || '')}</code>`}</div></td>
        <td>${primary ? '<span class="fp-badge ok">primary</span>' : i.unique ? '<span class="fp-badge">unique</span>' : none}</td>
        <td class="dbx-acts">${primary || ro ? '' : btn(`index-drop:${i.name}`, icon('Trash2'), `class="dbx-ib bad" aria-label="Remove the index ${esc(i.name)}" data-tip="Remove" data-confirm="Remove the index ${esc(i.name)}? Queries that used it get slower; the data stays." data-confirm-label="Remove"`)}</td></tr>`;
    })
    .join('');
  const indexes = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Indexes</b><span class="dbx-count">${d.indexes.length}</span></div>
    <div class="dbx-tw"><table class="dbx-st"><thead><tr><th>Name</th><th>Columns</th><th>Kind</th><th></th></tr></thead><tbody>${idxRows || '<tr><td colspan="4" class="dbx-none">No indexes.</td></tr>'}</tbody></table></div>
    ${ro ? '' : `<div class="dbx-sec-f"><input name="ixcols" placeholder="New index on: email  or  last_name, first_name" data-submit="index-add" aria-label="Columns of a new index"><label class="fp-check"><input type="checkbox" name="ixunique"> Unique</label>${btn('index-add', `${icon('Plus')} Add index`)}</div>`}</section>`;

  const triggers = tab.triggers.length ? `<section class="dbx-sec"><div class="dbx-sec-h"><b>Triggers</b><span class="dbx-count">${tab.triggers.length}</span></div><div class="dbx-tw"><table class="dbx-st"><thead><tr><th>Name</th><th>When</th><th></th></tr></thead><tbody>${tab.triggers.map((t, i) => `<tr><td><b class="fp-mono">${esc(t.name)}</b></td><td>${esc(t.when)}</td><td class="dbx-acts">${btn(`trigger-sql:${i}`, 'Open in SQL', 'class="dbx-ghost"')}</td></tr>`).join('')}</tbody></table></div><div class="dbx-sec-f fp-hint">They run by themselves when rows change; backups FilePilot makes keep MySQL's.</div></section>` : '';
  const definition = d.create ? `<details class="dbx-sec dbx-def"><summary class="dbx-sec-h"><b>Definition</b><span class="dbx-count">${esc(tab.table.type === 'view' ? 'CREATE VIEW' : 'CREATE TABLE')}</span><span style="flex:1"></span></summary><pre class="dbx-pre">${esc(d.create)}</pre><div class="dbx-sec-f">${btn('create-to-sql', `${icon('Code2')} Open in an SQL tab`)}</div></details>` : '';

  const t = tab.table;
  const fact = (k, v) => `<div class="dbx-fact"><span>${k}</span><b>${v}</b></div>`;
  const summary = `<section class="dbx-sec"><div class="dbx-sec-h"><b>${t.type === 'view' ? 'View' : 'Table'}</b><span style="flex:1"></span>${btn('view:data', 'Show rows')}</div><div class="dbx-facts">
    ${fact('Rows', t.rows === null || t.rows === undefined ? '—' : `~${Number(t.rows).toLocaleString('en')}`)}${t.size ? fact('On disk', size(t.size)) : ''}
    ${fact('Primary key', d.pk.length ? esc(d.pk.join(', ')) : '<span class="dbx-warn">none</span>')}${fact('Database', `${esc(n.label)}${e.readOnly ? ' · read only' : ''}`)}</div>
    ${!d.pk.length && isTable ? '<div class="dbx-sec-f fp-hint">Without a primary key, rows are changed with SQL rather than in the grid.</div>' : ''}</section>`;
  const arrow = (r) => `<span class="dbx-arrow" title="${r.inferred ? 'How WordPress links them' : 'A foreign key'}">${r.inferred ? '⇢' : '→'}</span>`;
  const outLinks = Object.entries(rels).map(([c, r]) => `<li><code>${esc(c)}</code>${arrow(r)}${opener(r.table, `${r.table}.${r.column}`)}</li>`);
  const inLinks = (tab.into || []).map((r) => `<li>${opener(r.table, `${r.table}.${r.column}`)}${arrow(r)}<code>${esc(r.toColumn)}</code></li>`);
  const wpNote = [...Object.values(rels), ...(tab.into || [])].some((r) => r.inferred) ? '<div class="dbx-rel-note">⇢ how WordPress links its tables (it declares no foreign keys)</div>' : '';
  const related = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Related tables</b><span class="dbx-count">${outLinks.length + inLinks.length}</span></div>
    ${outLinks.length || inLinks.length ? `${outLinks.length ? `<div class="dbx-rel-h">Points to</div><ul class="dbx-links">${outLinks.join('')}</ul>` : ''}${inLinks.length ? `<div class="dbx-rel-h">Pointed to by</div><ul class="dbx-links">${inLinks.join('')}</ul>` : ''}${wpNote}` : '<div class="dbx-sec-f dbx-none">No links to other tables.</div>'}</section>`;
  const actions = `<section class="dbx-sec"><div class="dbx-sec-h"><b>Actions</b></div><div class="dbx-stackbtn">${btn('tool:backup-table', `${icon('Archive')} Back up this table`)}${d.create ? btn('create-to-sql', `${icon('Code2')} Definition in an SQL tab`) : ''}${btn('tool:backups', `${icon('History')} Backups FilePilot made`)}</div></section>`;

  return `<div class="dbx-struct"><div class="dbx-col">${columns}${indexes}${triggers}${definition}</div>
    <div class="dbx-col dbx-col-side" data-resize="structure-side" data-resize-edge="left" data-resize-min="260" data-resize-max="640" data-resize-label="Width of the column beside">${summary}${related}${actions}${isTable && !e.readOnly ? dangerZone(t.name, production, ws.autoBackup !== false) : ''}</div></div>`;
}
