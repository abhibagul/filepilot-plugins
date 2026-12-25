// Drawing the explorer tab: the databases on the left, a collection's header and tabs, its documents.

import { esc } from '../../../shared/html.js';
import { size } from '../../../shared/format.js';
import { EDIT_TYPES, cellText, shellOf, show, typeOf } from './ejson.js';
import { shortCount } from './workspace.js';

export const b = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;
export const ic = (name) => `<i data-icon="${name}"></i>`;
export const badge = (text, tone = '') => `<span class="badge ${tone}">${esc(text)}</span>`;

const VALUE_CLASS = { String: 's', Int32: 'num', Int64: 'num', Double: 'num', Decimal128: 'num', ObjectId: 'oid', Date: 'date' };

/** A document's fields as MongoDB's tools draw them; objects and arrays fold open on a click. */
export function fieldRows(tab, i, v, path = '', depth = 0) {
  let out = '';
  const keys = Array.isArray(v) ? v.map((_, k) => String(k)) : Object.keys(v);
  for (const k of keys) {
    const val = Array.isArray(v) ? v[Number(k)] : v[k];
    const p = path ? `${path}.${k}` : k;
    const t = typeOf(val);
    const pad = depth ? ` style="padding-left:${depth * 20}px"` : '';
    if (t === 'Object' || t === 'Array') {
      const open = !!tab.open[`${i}:${p}`];
      const label = t === 'Array' ? `Array (${val.length})` : 'Object';
      out += `<div class="f"${pad}>${b(`fold:${i}:${p}`, ic(open ? 'ChevronDown' : 'ChevronRight'), `class="fold" aria-expanded="${open}" aria-label="${open ? 'Fold' : 'Open'} ${esc(k)}"`)}<span class="k">${esc(k)}</span><span class="c">:</span> <span class="other">${label}</span></div>`;
      if (open) out += fieldRows(tab, i, val, p, depth + 1);
    } else {
      out += `<div class="f"${pad}><span class="sp"></span><span class="k">${esc(k)}</span><span class="c">:</span> <span class="${VALUE_CLASS[t] || 'other'}">${esc(show(val))}</span></div>`;
    }
  }
  return out;
}

/** The left side: the connection, its databases, each folding open to its collections. */
export function drawTree(ws, e, info) {
  const top = `<div class="conn"><span class="dot" style="${e.color ? `background:${esc(e.color)}` : ''}"></span><div style="flex:1;min-width:0"><b class="fp-truncate">${esc(e.name)}</b><small>${esc(info ? `${info.atlas ? 'Atlas · ' : ''}${info.server.replace('MongoDB ', '')}${info.tunnel ? ' · SSH' : ''}` : 'Connecting…')}${e.readOnly ? ' · read only' : ''}</small></div>${b('refresh-all', ic('RefreshCw'), 'class="ico" aria-label="Refresh" data-tip="Refresh"')}</div>`;
  let tree = '';
  if (ws.error) tree += `<div class="fp-notice error" style="margin:8px">${esc(ws.error)}</div>${b('refresh-all', 'Try again', 'class="lg" style="margin:0 8px"')}`;
  (ws.dbs || []).forEach((d, di) => {
    const open = !!ws.expanded[d.name];
    tree += b(`node:${di}`, `${ic(open ? 'ChevronDown' : 'ChevronRight')}${ic('Database')}<span class="nm">${esc(d.name)}</span><span class="n">${d.sizeOnDisk ? size(d.sizeOnDisk) : ''}</span>`, `aria-expanded="${open}" data-filter-item="colls" data-filter-text="${esc(d.name)}"`);
    if (!open) return;
    const colls = ws.colls[d.name];
    if (!colls) tree += '<div class="fp-muted" style="padding:2px 28px">Loading…</div>';
    else if (!colls.length) tree += '<div class="fp-muted" style="padding:2px 28px;font-size:12px">No collections</div>';
    else
      colls.forEach((c, ci) => {
        const on = ws.tabs.some((t) => t.id === ws.active && t.db === d.name && t.coll === c.name);
        tree += b(`open:${di}#${ci}`, `${ic(c.type === 'view' ? 'Eye' : c.type === 'timeseries' ? 'Clock' : 'Folder')}<span class="nm">${esc(c.name)}</span><span class="n">${c.type === 'view' ? 'view' : shortCount(c.count)}</span>`, `class="coll${on ? ' on' : ''}" data-filter-item="colls" data-filter-text="${esc(`${d.name} ${c.name}`)}" title="${esc(`${d.name}.${c.name}`)}"`);
      });
  });
  return `<aside class="side" aria-label="Databases">${top}
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px 6px"><span class="over">Databases</span>${b('new-coll', ic('Plus'), 'class="ico" aria-label="Create a collection" data-tip="Create a database or collection"')}</div>
    <div style="padding:0 12px 8px"><input data-filter="colls" placeholder="Search" aria-label="Search databases and collections" style="width:100%"></div>
    <nav class="tree">${tree}</nav>
    <div style="margin-top:auto;padding:10px 12px;border-top:1px solid var(--lg-line);display:flex;flex-wrap:wrap;gap:6px">${b('tool:backups', `${ic('Archive')} Backups`, 'class="lg"')}${b('tool:copy', `${ic('Copy')} Copy a database`, 'class="lg"')}</div></aside>`;
}

/** The collection's header: where it is, its figures, its tabs. */
export function drawHead(e, tab) {
  const s = tab.stats;
  const stats = s ? [['Storage size', size(s.storageSize || 0)], ['Documents', shortCount(s.count)], ['Avg. size', size(s.avgObjSize || 0)], ['Indexes', String(s.nindexes || 0)]].map(([k, v]) => `<span><span class="over">${k}</span><b>${esc(v)}</b></span>`).join('') : '';
  const isView = tab.type === 'view';
  const views = [['docs', 'Documents', s ? shortCount(s.count) : ''], ['agg', 'Aggregations', ''], ['schema', 'Schema', ''], ...(isView ? [] : [['indexes', 'Indexes', s ? String(s.nindexes || 0) : ''], ['validation', 'Validation', '']])];
  return `<div class="head"><div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px"><div class="crumbs"><span>${esc(e.name)}</span><span>›</span><span>${esc(tab.db)}</span><span>›</span><b>${esc(tab.coll)}</b>${isView ? badge('View') : ''}${e.readOnly ? badge('Read only') : ''}${e.production ? badge('Production', 'red') : ''}</div><div class="stats">${stats}</div></div>
    <nav class="ctabs" role="tablist">${views.map(([k, label, n]) => b(`view:${k}`, `${label}${n ? ` ${badge(n)}` : ''}`, `role="tab" aria-selected="${tab.view === k}"`)).join('')}</nav></div>`;
}

/** The Filter bar, with Sort, Project, Skip and Limit under Options. */
export function drawQuery(tab, action = 'find', label = 'Find') {
  const q = tab.q;
  return `<div class="qbar"><label for="mx-filter">Filter</label><input id="mx-filter" name="filter" value="${esc(q.filter)}" placeholder="Type a query: { field: 'value' }" data-submit="${action}" spellcheck="false" autocomplete="off">
    ${b('reset', 'Reset', 'class="lg"')}${b(action, label, 'class="lg primary"')}${b('more', `Options ${ic(q.more ? 'ChevronDown' : 'ChevronRight')}`, 'class="quiet" aria-expanded="' + q.more + '"')}
    ${q.more ? `<div class="qmore"><label class="fp-field"><span>Project</span><input name="project" value="${esc(q.project)}" placeholder="{ field: 1 }" data-submit="${action}"></label><label class="fp-field"><span>Sort</span><input name="sort" value="${esc(q.sort)}" placeholder="{ field: -1 }" data-submit="${action}"></label><label class="fp-field"><span>Skip</span><input name="skip" value="${esc(q.skip || '')}" placeholder="0" data-submit="${action}"></label><label class="fp-field"><span>Limit</span><input name="limit" value="${esc(q.limit)}" placeholder="20" data-submit="${action}"></label></div>` : ''}</div>`;
}

const seg = (tab) =>
  `<div class="seg" role="group" aria-label="View">${[
    ['list', 'List', 'List'],
    ['json', 'JSON', 'Braces'],
    ['table', 'Table', 'Table'],
  ]
    .map(([k, l, i]) => b(`mode:${k}`, ic(i), `aria-pressed="${tab.mode === k}" aria-label="${l} view" data-tip="${l}"`))
    .join('')}</div>`;

/** The document being changed, field by field, with its type; changed fields marked. */
function drawEditing(tab, i, e) {
  const ed = tab.editing;
  const changed = ed.fields.some((f) => f.state !== 'same');
  const rows = ed.fields
    .map((f, n) => {
      const typeList = `<select name="et_${n}" aria-label="Type of ${esc(f.key || 'the new field')}" ${f.key === '_id' ? 'disabled' : ''}>${EDIT_TYPES.map((t) => `<option ${t === f.type ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
      const key = f.state === 'add' ? `<input name="ek_${n}" value="${esc(f.key)}" placeholder="field" aria-label="Name of the new field">` : `<span class="k" title="${esc(f.key)}">${esc(f.key)}</span>`;
      const multi = f.type === 'Object' || f.type === 'Array';
      const value =
        f.key === '_id'
          ? `<span class="oid" style="font:13px var(--code)">${esc(f.text)}</span>`
          : multi
            ? `<textarea name="ev_${n}" rows="${Math.min(8, f.text.split('\n').length)}" aria-label="Value of ${esc(f.key)}" style="font:13px/18px var(--code);min-height:0">${esc(f.text)}</textarea>`
            : `<input name="ev_${n}" value="${esc(f.text)}" aria-label="Value of ${esc(f.key)}" ${f.type === 'Null' ? 'disabled' : ''}>`;
      const tools = f.key === '_id' ? '<span></span>' : `<span style="display:flex;gap:2px">${b(`efield-add:${n}`, ic('Plus'), `class="ico" aria-label="Add a field after ${esc(f.key)}" data-tip="Add a field"`)}${b(`efield-rem:${n}`, ic(f.state === 'rem' ? 'Undo2' : 'Trash2'), `class="ico" aria-label="${f.state === 'rem' ? 'Keep' : 'Remove'} ${esc(f.key)}" data-tip="${f.state === 'rem' ? 'Keep it' : 'Remove'}"`)}</span>`;
      return `<div class="erow ${f.state === 'same' ? '' : f.state}"><span></span>${key}<span class="c">:</span>${value}${typeList}${tools}</div>`;
    })
    .join('');
  return `<article class="doc editing" aria-label="Editing a document">${rows}${ed.err ? `<div class="fp-notice error" style="margin:8px 12px">${esc(ed.err)}</div>` : ''}
    <div class="modbar"><span style="flex:1">${changed ? 'Document modified.' : 'Change a value, its type, or add and remove fields.'}</span>${b('edit-cancel', 'Cancel', 'class="lg"')}${b(`edit-save:${i}`, 'Update', `class="lg primary" ${changed ? '' : 'disabled'}${e.production ? ' data-confirm="Save these changes? This connection is marked as production. FilePilot keeps the document as it was in its backups." data-confirm-label="Update"' : ''}`)}</div></article>`;
}

/** The documents of a collection: list, JSON or table. */
export function drawDocs(e, tab) {
  const readOnly = !!e.readOnly || tab.type === 'view';
  const q = drawQuery(tab);
  const total = tab.count;
  const from = tab.q.skip + tab.page * tab.q.limit;
  const docs = tab.docs || [];
  const range = docs.length ? `${(from + 1).toLocaleString('en')} – ${(from + docs.length).toLocaleString('en')}${total !== null && total !== undefined ? ` of ${total.toLocaleString('en')}` : ''}` : total === 0 ? '0 documents' : '';
  const more = total === null || total === undefined ? docs.length === tab.q.limit : from + docs.length < total;
  const tools = `<div class="tools">
    ${readOnly ? '' : `${b('insert', `${ic('Plus')} Add data`, 'class="xs go"')}${b('import', 'Import file', 'class="xs"')}`}
    ${b('export', 'Export data', 'class="xs"')}${readOnly ? '' : `${b('bulk:update', 'Update', 'class="xs"')}${b('bulk:delete', 'Delete', 'class="xs"')}`}
    <span style="flex:1"></span><span style="color:var(--fp-text-2)">${esc(range)}</span>
    ${b('find', ic('RefreshCw'), 'class="ico" aria-label="Refresh" data-tip="Refresh"')}${b('page:prev', ic('ChevronLeft'), `class="ico" aria-label="Previous page" ${tab.page ? '' : 'disabled'}`)}${b('page:next', ic('ChevronRight'), `class="ico" aria-label="Next page" ${more ? '' : 'disabled'}`)}${seg(tab)}</div>`;

  let body = '';
  if (tab.err) body += `<div class="fp-notice error">${esc(tab.err)}</div>`;
  if (tab.bulk) {
    const k = tab.bulk.kind;
    body += `<div class="note warn" style="flex-direction:column;align-items:stretch"><b>${k === 'delete' ? 'Delete the documents that match the filter' : 'Update the documents that match the filter'}</b>
      <span>Filter: <code style="font-family:var(--code)">${esc(tab.q.filter.trim() || '{}')}</code>${tab.bulk.count !== null && tab.bulk.count !== undefined ? ` · <b>${tab.bulk.count.toLocaleString('en')}</b> document${tab.bulk.count === 1 ? '' : 's'}` : ''}</span>
      ${k === 'update' ? `<label class="fp-field"><span>Update</span><textarea name="bulkupdate" class="json" style="min-height:90px" spellcheck="false">${esc(tab.bulk.text)}</textarea></label>` : ''}
      ${tab.bulk.err ? `<div class="fp-notice error">${esc(tab.bulk.err)}</div>` : ''}
      <div class="fp-row">${b('bulk-cancel', 'Cancel', 'class="lg"')}${b('bulk-run', k === 'delete' ? `Delete ${tab.bulk.count ?? ''} documents` : `Update ${tab.bulk.count ?? ''} documents`, `class="lg ${k === 'delete' ? 'danger' : 'primary'}" data-confirm="${k === 'delete' ? 'Delete' : 'Update'} ${tab.bulk.count ?? 'the matching'} documents in ${esc(tab.coll)}?${e.production ? ' This connection is marked as production.' : ''} FilePilot backs them up first." data-confirm-label="${k === 'delete' ? 'Delete' : 'Update'}"`)}</div></div>`;
  }
  if (tab.exporting) {
    body += `<div class="box" style="padding:12px 16px;display:flex;flex-wrap:wrap;gap:8px;align-items:center"><b style="margin-right:8px">Export</b><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="export_all"> The whole collection (not only what the filter finds)</label><span style="flex:1"></span>${b('export-run:json', 'JSON', 'class="lg"')}${b('export-run:jsonl', 'JSON lines', 'class="lg"')}${b('export-run:csv', 'CSV', 'class="lg"')}${b('export', ic('X'), 'class="ico" aria-label="Close"')}</div>`;
  }
  if (tab.inserting) {
    body += `<article class="doc editing" style="padding:12px"><label class="fp-field"><span>Insert a document (mongosh syntax; a list [ … ] inserts several)</span><textarea name="insert" class="json" spellcheck="false">${esc(tab.inserting.text)}</textarea></label>
      ${tab.inserting.err ? `<div class="fp-notice error">${esc(tab.inserting.err)}</div>` : ''}<div class="fp-row" style="margin-top:8px">${b('insert-cancel', 'Cancel', 'class="lg"')}${b('insert-save', 'Insert', 'class="lg primary"')}</div></article>`;
  }
  if (tab.viewing !== null && docs[tab.viewing]) {
    body += `<div class="box" style="padding:10px 12px;display:flex;flex-direction:column;gap:8px"><div class="fp-row"><b style="flex:1">Document as JSON</b><span class="fp-muted" style="font-size:12px">Select and copy it (Ctrl+C)</span>${b('view-close', ic('X'), 'class="ico" aria-label="Close"')}</div><pre class="code" tabindex="0">${esc(shellOf(docs[tab.viewing]))}</pre></div>`;
  }
  if (tab.docs === null && !tab.err) body += '<div class="empty">Loading…</div>';
  else if (!docs.length && !tab.err) body += `<div class="empty"><b>${tab.q.filter.trim() ? 'No documents match' : 'This collection is empty'}</b>${tab.q.filter.trim() ? 'Change the filter, or Reset it.' : readOnly ? '' : 'Add data: insert a document, or import a JSON or CSV file.'}</div>`;
  else if (tab.mode === 'json') body += `<pre class="code" tabindex="0" aria-label="The documents as JSON">${esc(docs.map((d) => shellOf(d)).join(',\n'))}</pre>`;
  else if (tab.mode === 'table') body += '<fp-grid data-grid="docs" style="min-height:360px"></fp-grid>';
  else
    body += docs
      .map((d, i) => {
        if (tab.editing && tab.editing.i === i) return drawEditing(tab, i, e);
        const acts = readOnly
          ? b(`view-json:${i}`, ic('Braces'), 'class="ico" aria-label="View as JSON" data-tip="View as JSON"')
          : [
              b(`edit:${i}`, ic('Pencil'), 'class="ico" aria-label="Edit document" data-tip="Edit"'),
              b(`view-json:${i}`, ic('Braces'), 'class="ico" aria-label="View as JSON" data-tip="View as JSON"'),
              b(`clone:${i}`, ic('Copy'), 'class="ico" aria-label="Clone document" data-tip="Clone"'),
              b(`delete:${i}`, ic('Trash2'), `class="ico" aria-label="Remove document" data-tip="Remove" data-confirm="Remove this document?${e.production ? ' This connection is marked as production.' : ''} FilePilot keeps a copy in its backups." data-confirm-label="Remove"`),
            ].join('');
        return `<article class="doc" tabindex="-1"><div class="acts">${acts}</div>${fieldRows(tab, i, d)}</article>`;
      })
      .join('');
  return `${q}${tools}<div style="display:flex;flex-direction:column;gap:10px">${body}</div>`;
}

const GRID_TYPE = { Date: 'datetime', Boolean: 'boolean', Int32: 'int', Int64: 'bigint', Double: 'double', Decimal128: 'decimal' };
const EDITABLE = new Set(['String', 'Int32', 'Int64', 'Double', 'Decimal128', 'Boolean', 'Date']);

/** The table view's columns: the fields of the page (_id first), at most 40. */
export function tableColumns(docs) {
  const names = [];
  for (const d of docs) for (const k of Object.keys(d)) if (!names.includes(k)) names.push(k);
  names.sort((a, b2) => (a === '_id' ? -1 : b2 === '_id' ? 1 : 0));
  return names.slice(0, 40);
}

/** The table view: FilePilot's spreadsheet; plain values change in place (objects and arrays in the list view). */
export function gridOf(e, tab) {
  const docs = tab.docs || [];
  const cols = tableColumns(docs);
  const typeOfCol = (k) => {
    const types = new Set(docs.filter((d) => k in d).map((d) => typeOf(d[k])));
    return types.size === 1 ? [...types][0] : 'Mixed';
  };
  const readOnly = !!e.readOnly || tab.type === 'view';
  return {
    columns: cols.map((k) => {
      const t = typeOfCol(k);
      return { name: k, type: GRID_TYPE[t] || 'text', key: k === '_id', mono: true, align: GRID_TYPE[t] && t !== 'Date' && t !== 'Boolean' ? 'right' : 'left', readOnly: readOnly || k === '_id' || !EDITABLE.has(t), nullable: true };
    }),
    rows: docs.map((d) => cols.map((k) => (k in d ? (typeOf(d[k]) === 'Boolean' ? d[k] : d[k] === null ? null : cellText(d[k])) : null))),
    version: `${tab.id}:${tab.loads || 0}`,
    editable: !readOnly,
    delete: !readOnly,
    insert: false,
    firstRow: tab.q.skip + tab.page * tab.q.limit + 1,
    empty: 'No documents',
    confirmSave: e.production ? 'This connection is marked as production. Save the changes?' : null,
    confirmDelete: 'Remove these documents? FilePilot keeps a copy of each in its backups.',
    status: tab.count !== null && tab.count !== undefined ? `${tab.count.toLocaleString('en')} documents` : '',
  };
}
