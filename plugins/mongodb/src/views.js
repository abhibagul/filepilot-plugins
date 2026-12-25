// Drawing the other tabs of a collection (Aggregations, Schema, Indexes, Validation) and the tools.

import { esc } from '../../../shared/html.js';
import { plural, size } from '../../../shared/format.js';
import { isoOf, show } from './ejson.js';
import { b, badge, fieldRows, ic } from './draw.js';

export const STAGE_OPS = ['$match', '$project', '$addFields', '$set', '$unset', '$group', '$sort', '$limit', '$skip', '$unwind', '$lookup', '$count', '$facet', '$bucket', '$sample', '$replaceRoot', '$sortByCount', '$out', '$merge'];

/** The aggregation pipeline: stage cards with their editor and a sample of what comes out after each. */
export function drawAggregations(e, tab) {
  const p = tab.pipeline;
  const stages = p.stages
    .map((s, i) => {
      const preview = p.previews[i];
      const out = !s.on
        ? '<span class="fp-muted">Turned off: the pipeline runs without it.</span>'
        : preview === undefined
          ? `<span class="fp-muted">${b(`agg-preview:${i}`, 'Show what comes out', 'class="lg"')}</span>`
          : preview.err
            ? `<div class="fp-notice error">${esc(preview.err)}</div>`
            : preview.docs.length
              ? preview.docs.map((d) => `<div class="mini">${fieldRows({ open: {} }, `p${i}`, d)}</div>`).join('')
              : '<span class="fp-muted">No documents come out.</span>';
      const count = s.on && preview && !preview.err ? `(${preview.docs.length < 3 ? plural(preview.docs.length, 'document') : 'sample of 3 documents'})` : s.on ? '' : '(stage turned off)';
      return `<section class="stage${s.on ? '' : ' off'}" aria-label="Stage ${i + 1}"><div class="sh"><b>Stage ${i + 1}</b>
        <select name="op_${i}" aria-label="Stage ${i + 1} operator" data-action="agg-op:${i}" style="font-family:var(--code);height:28px;width:auto;min-width:120px">${STAGE_OPS.map((o) => `<option ${o === s.op ? 'selected' : ''}>${o}</option>`).join('')}</select>
        <button class="fp-switch" role="switch" aria-checked="${s.on}" aria-label="Stage ${i + 1} on" data-action="agg-on:${i}"></button>
        <span style="flex:1"></span><span style="color:var(--fp-text-2)">Output after <span style="font-family:var(--code)">${esc(s.op)}</span> stage <span class="fp-muted">${count}</span></span>
        ${b(`agg-up:${i}`, ic('ChevronUp'), `class="ico" aria-label="Move stage ${i + 1} up" ${i ? '' : 'disabled'}`)}${b(`agg-rem:${i}`, ic('Trash2'), `class="ico" aria-label="Remove stage ${i + 1}"`)}</div>
        <div class="sb"><div class="ed"><textarea name="stage_${i}" aria-label="Stage ${i + 1}: ${esc(s.op)}" spellcheck="false" data-submit="agg-run">${esc(s.body)}</textarea></div><div class="out">${out}</div></div></section>`;
    })
    .join('');
  const outs = p.out;
  const result = outs
    ? outs.err
      ? `<div class="fp-notice error">${esc(outs.err)}</div>`
      : `<div class="box" style="padding:12px 16px;display:flex;flex-direction:column;gap:8px"><div class="fp-row"><b>Result</b><span class="fp-muted">${plural(outs.docs.length, 'document')}${outs.docs.length >= 1000 ? ' (the first 1,000)' : ''} · ${outs.ms} ms</span><span style="flex:1"></span>${b('agg-export', `${ic('Download')} Export`, 'class="xs"')}</div>${outs.docs
          .slice(0, 50)
          .map((d, i) => `<div class="doc">${fieldRows(tab, `r${i}`, d)}</div>`)
          .join('')}${outs.docs.length > 50 ? `<span class="fp-muted">${plural(outs.docs.length - 50, 'more document')}: export them to see all.</span>` : ''}</div>`
    : '';
  const code = p.code ? `<div class="box" style="padding:10px 12px;display:flex;flex-direction:column;gap:8px"><div class="fp-row" role="tablist">${['shell', 'node', 'python'].map((l) => b(`agg-code:${l}`, { shell: 'mongosh', node: 'Node.js', python: 'Python' }[l], `role="tab" aria-selected="${p.code.lang === l}" class="quiet"${p.code.lang === l ? ' style="font-weight:600"' : ''}`)).join('')}<span style="flex:1"></span><span class="fp-muted" style="font-size:12px">Select and copy it (Ctrl+C)</span>${b('agg-code-close', ic('X'), 'class="ico" aria-label="Close"')}</div><pre class="code" tabindex="0">${esc(p.code.text)}</pre></div>` : '';
  const saved = (tab.savedPipelines || []).length ? `<select name="pipeline_pick" aria-label="Saved pipelines" data-action="agg-load" style="height:28px;width:auto"><option value="">Saved pipelines…</option>${tab.savedPipelines.map((x, i) => `<option value="${i}">${esc(x.name)}</option>`).join('')}</select>` : '';
  return `<div class="tools"><input name="pipeline_name" value="${esc(p.name)}" placeholder="Untitled pipeline" aria-label="Name of the pipeline" style="font-weight:600;font-size:15px;border-color:transparent;background:transparent;width:220px">${saved}
      <span style="flex:1"></span>${b('agg-run', `${ic('Play')} Run`, 'class="lg primary"')}${b('agg-explain', 'Explain', 'class="lg"')}${b('agg-save', 'Save', 'class="lg"')}${e.readOnly ? '' : b('agg-view', 'Create view', 'class="lg"')}${b('agg-code:shell', 'Export to language', 'class="lg"')}</div>
    <div style="display:flex;align-items:center;gap:10px;color:var(--fp-text-2)"><span class="over">Pipeline</span><span style="font:12px var(--code)">${p.stages.map((s) => (s.on ? esc(s.op) : `<s>${esc(s.op)}</s>`)).join(' → ')}</span></div>
    ${p.err ? `<div class="fp-notice error">${esc(p.err)}</div>` : ''}${stages}
    <div style="display:flex;justify-content:center">${b('agg-add', `${ic('Plus')} Add stage`, 'class="lg" style="border-style:dashed"')}</div>${code}${result}`;
}

const TYPE_COLOR = { ObjectId: '#B45AF2', String: '#00A35C', Int32: '#0498EC', Int64: '#1254B7', Double: '#0498EC', Decimal128: '#083C90', Date: '#FFC010', Boolean: '#FF6960', Object: '#889397', Array: '#C1C7C6', Null: '#5C6C75' };
const pct = (x) => `${Math.round(x * 100)}%`;

/** The schema of a sample: each field's types, and how its values spread. */
export function drawSchema(e, tab) {
  const s = tab.schema;
  let body = '';
  if (!s) body = `<div class="empty"><b>See what the documents hold</b>FilePilot reads a sample of up to 1,000 documents that match the filter.<div style="margin-top:12px">${b('analyze', 'Analyze', 'class="lg primary"')}</div></div>`;
  else if (s.err) body = `<div class="fp-notice error">${esc(s.err)}</div>`;
  else {
    const rows = s.fields
      .map((f) => {
        const parts = [...f.types, ...(f.missing > 0 ? [['Undefined', f.missing]] : [])];
        const bar = parts.map(([t, share]) => `<span title="${esc(t)} ${pct(share)}" style="display:block;width:${(share * 100).toFixed(1)}%;background:${TYPE_COLOR[t] || '#3D4F58'}"></span>`).join('');
        const legend = parts.map(([t, share]) => `<span><i style="background:${TYPE_COLOR[t] || '#3D4F58'}"></i>${esc(t)} ${pct(share)}</span>`).join('');
        let extra = '';
        if (f.values) extra = `<div class="hist" role="img" aria-label="${esc(f.values.map(([v, c]) => `${v} ${pct(c)}`).join(', '))}">${f.values.map(([v, c]) => `<div><b style="height:${Math.max(2, Math.round(c * 30))}px"></b><span title="${esc(v)}">${esc(v || '(empty)')}</span></div>`).join('')}</div>`;
        else if (f.range && f.range.buckets.length > 1) {
          const max = Math.max(...f.range.buckets.map((x) => x[1]));
          extra = `<div class="hist" role="img" aria-label="${esc(f.range.buckets.map(([l, c]) => `${l}: ${c}`).join(', '))}">${f.range.buckets.map(([l, c]) => `<div><b style="height:${Math.max(2, Math.round((c / max) * 30))}px"></b><span>${esc(l)}</span></div>`).join('')}</div>`;
        } else if (f.dates) extra = `<span class="fp-muted" style="font-size:12px">${esc(isoOf({ $date: f.dates.from }).slice(0, 10))} to ${esc(isoOf({ $date: f.dates.to }).slice(0, 10))}</span>`;
        else if (f.distinct) extra = `<span class="fp-muted" style="font-size:12px">${esc(f.distinct)}</span>`;
        return `<div class="fieldrow"><div style="flex:0 1 210px;padding-left:${f.depth * 20}px"><div style="font:600 13px var(--code)">${esc(f.path)}</div><div class="legend">${legend}</div></div>
          <div style="flex:1 1 300px;min-width:0;display:flex;flex-direction:column;gap:6px"><div class="bar">${bar}</div>${extra}</div></div>`;
      })
      .join('');
    body = `<div class="tools"><span>This report is based on a sample of <b>${s.n.toLocaleString('en')}</b> document${s.n === 1 ? '' : 's'}.</span><span style="flex:1"></span>${b('analyze', 'Sample again', 'class="xs"')}${e.readOnly || tab.type === 'view' ? '' : b('schema-rules', 'Make validation rules', 'class="xs"')}</div><div class="box">${rows || '<div class="empty">No fields</div>'}</div>`;
  }
  return `${drawQueryOnly(tab)}${body}`;
}

function drawQueryOnly(tab) {
  return `<div class="qbar"><label for="mx-sfilter">Filter</label><input id="mx-sfilter" name="filter" value="${esc(tab.q.filter)}" placeholder="Type a query: { field: 'value' }" data-submit="analyze" spellcheck="false">${b('reset', 'Reset', 'class="lg"')}${b('analyze', 'Analyze', 'class="lg primary"')}</div>`;
}

const keyChips = (key) =>
  Object.entries(key || {})
    .map(([k, v]) => `<span class="key"><span>${esc(k)}</span><span>${esc(show(v))}</span></span>`)
    .join('');

/** Indexes: their definition, size, how often they were used, their properties; hide, drop, create. */
export function drawIndexes(e, tab) {
  const ix = tab.indexes;
  if (!ix) return '<div class="empty">Loading…</div>';
  if (ix.err) return `<div class="fp-notice error">${esc(ix.err)}</div>`;
  const ro = !!e.readOnly;
  const rows = ix.list
    .map((x) => {
      const props = [x.unique && 'Unique', x.sparse && 'Sparse', x.expireAfterSeconds !== undefined && `TTL ${show(x.expireAfterSeconds)}s`, x.partialFilterExpression && 'Partial', x.hidden && 'Hidden', Object.keys(x.key || {}).length > 1 && 'Compound', Object.values(x.key || {}).some((v) => v === 'text') && 'Text', Object.values(x.key || {}).some((v) => /2d/.test(String(v))) && 'Geo'].filter(Boolean);
      const use = ix.usage[x.name];
      const unused = use && use.ops === 0 && x.name !== '_id_';
      const acts = ro || x.name === '_id_' ? '' : `${b(`${x.hidden ? 'ix-unhide' : 'ix-hide'}:${x.name}`, ic(x.hidden ? 'Eye' : 'EyeOff'), `class="ico" aria-label="${x.hidden ? 'Show' : 'Hide'} ${esc(x.name)}" data-tip="${x.hidden ? 'Show it to queries again' : 'Hide it from queries (it is kept up to date)'}"`)}${b(`ix-drop:${x.name}`, ic('Trash2'), `class="ico" aria-label="Drop ${esc(x.name)}" data-tip="Drop" data-confirm="Drop the index ${esc(x.name)}?${e.production ? ' This connection is marked as production.' : ''} Queries that use it get slower." data-confirm-label="Drop"`)}`;
      return `<tr><td><b>${esc(x.name)}</b><div>${keyChips(x.key)}</div></td><td>${badge('Regular', 'blue')}</td><td style="white-space:nowrap">${ix.sizes[x.name] !== undefined ? size(ix.sizes[x.name]) : ''}</td>
        <td style="color:${unused ? 'var(--t-date)' : 'var(--fp-text-2)'}">${use ? `${use.ops.toLocaleString('en')} since ${esc(use.since)}` : ''}</td><td>${props.map((p) => badge(p)).join(' ')}</td><td style="text-align:right;white-space:nowrap">${acts}</td></tr>`;
    })
    .join('');
  const unused = ix.list.filter((x) => x.name !== '_id_' && ix.usage[x.name] && ix.usage[x.name].ops === 0 && !x.hidden);
  const hint = unused.length
    ? `<div class="note warn" role="note">${ic('Info')}<div style="flex:1"><b>${esc(unused.map((x) => x.name).join(', '))} ${unused.length === 1 ? "wasn't" : "weren't"} used since the server started.</b> ${unused.length === 1 ? 'It takes space and adds work to every write. Hide it first: if nothing slows down, drop it.' : 'They take space and add work to every write. Hide one first: if nothing slows down, drop it.'}</div>${ro ? '' : b(`ix-hide:${unused[0].name}`, 'Hide index', 'class="lg"')}</div>`
    : '';
  const c = tab.creating;
  const form = c
    ? `<div class="box" style="padding:12px 16px;display:flex;flex-direction:column;gap:10px"><b>Create an index</b>
      <label class="fp-field"><span>Keys</span><input name="ix_keys" value="${esc(c.keys)}" placeholder="{ status: 1, createdAt: -1 }" style="font-family:var(--code)" spellcheck="false"></label>
      <div class="fp-row" style="flex-wrap:wrap;gap:16px"><label><input type="checkbox" name="ix_unique" ${c.unique ? 'checked' : ''}> Unique</label><label><input type="checkbox" name="ix_sparse" ${c.sparse ? 'checked' : ''}> Sparse (only documents with the field)</label>
      <label style="display:flex;gap:6px;align-items:center">Remove documents after <input name="ix_ttl" value="${esc(c.ttl)}" placeholder="—" style="width:90px"> seconds</label><label style="display:flex;gap:6px;align-items:center">Name <input name="ix_name" value="${esc(c.name)}" placeholder="from the keys" style="width:180px"></label></div>
      ${c.err ? `<div class="fp-notice error">${esc(c.err)}</div>` : ''}<div class="fp-row">${b('ix-cancel', 'Cancel', 'class="lg"')}${b('ix-create', 'Create index', 'class="lg primary"')}</div></div>`
    : '';
  return `<div class="tools">${ro ? '' : b('ix-new', `${ic('Plus')} Create index`, 'class="lg primary"')}<span style="flex:1"></span>${b('ix-refresh', ic('RefreshCw'), 'class="ico" aria-label="Refresh" data-tip="Refresh"')}</div>${form}
    <div class="box" style="overflow-x:auto"><table class="ix"><thead><tr><th>Name and definition</th><th>Type</th><th>Size</th><th>Usage</th><th>Properties</th><th><span class="fp-muted" style="font-weight:400">${ix.list.length}</span></th></tr></thead><tbody>${rows}</tbody></table></div>${hint}`;
}

/** Validation rules: the collection's validator, its level and action; editable. */
export function drawValidation(e, tab) {
  const v = tab.validation;
  if (!v) return '<div class="empty">Loading…</div>';
  if (v.err && v.text === undefined) return `<div class="fp-notice error">${esc(v.err)}</div>`;
  const ro = !!e.readOnly;
  const sel = (name, value, opts, label) => `<label class="fp-field" style="flex:0 1 220px"><span>${label}</span><select name="${name}" ${ro ? 'disabled' : ''}>${opts.map(([k, l]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `<p class="fp-muted" style="margin:0">Documents inserted or changed must pass these rules (a $jsonSchema or a query). ${v.text.trim() === '{}' ? 'This collection has none.' : ''}</p>
    <textarea name="validator" class="json" spellcheck="false" aria-label="Validation rules" ${ro ? 'readonly' : ''}>${esc(v.text)}</textarea>
    <div class="fp-row" style="flex-wrap:wrap;gap:12px;align-items:flex-end">${sel('vlevel', v.level, [['strict', 'Strict: every insert and update'], ['moderate', 'Moderate: documents that pass already'], ['off', 'Off']], 'Validation level')}${sel('vaction', v.action, [['error', 'Error: refuse the change'], ['warn', 'Warn: allow it, log a warning']], 'When a document fails')}
    <span style="flex:1"></span>${ro ? '' : b('val-save', 'Update rules', `class="lg primary" data-confirm="Change the validation rules of ${esc(tab.coll)}?${e.production ? ' This connection is marked as production.' : ''}" data-confirm-label="Update"`)}</div>
    ${v.err ? `<div class="fp-notice error">${esc(v.err)}</div>` : ''}${v.ok ? `<div class="fp-notice ok">${esc(v.ok)}</div>` : ''}`;
}

/** When no collection is open: the databases with their size. */
export function drawOverview(e, ws) {
  const dbs = ws.dbs || [];
  return `<div class="head"><div class="crumbs"><b>${esc(e.name)}</b></div><nav class="ctabs">${b('noop', 'Databases', 'role="tab" aria-selected="true"')}</nav></div>
    <div class="body">${ws.note ? `<div class="fp-notice ${ws.note.kind === 'error' ? 'error' : ws.note.kind === 'ok' ? 'ok' : ''}">${esc(ws.note.text)}</div>` : ''}
    ${dbs.length ? `<div class="box" style="overflow-x:auto"><table class="ix"><thead><tr><th>Database</th><th>Size on disk</th><th></th></tr></thead><tbody>${dbs
      .map((d, i) => `<tr><td>${b(`node:${i}`, `${ic('Database')} <b>${esc(d.name)}</b>`, 'class="quiet"')}</td><td>${d.sizeOnDisk ? size(d.sizeOnDisk) : ''}</td><td style="text-align:right">${b(`backup-db:${i}`, `${ic('Archive')} Back up`, 'class="xs"')}</td></tr>`)
      .join('')}</tbody></table></div>` : ws.error ? '' : '<div class="empty">Loading…</div>'}
    <p class="fp-muted" style="margin:0">Choose a collection on the left. ${e.readOnly ? 'This connection is read only.' : ''}</p></div>`;
}

/** The tools: FilePilot's backups of this connection, a backup, a restore, a copy, a new collection. */
export function drawTool(e, ws) {
  const t = ws.tool;
  const dbs = (ws.dbs || []).map((d) => d.name);
  const dbSelect = (name, value) => `<select name="${name}">${dbs.map((d) => `<option ${d === value ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>`;
  let body = '';
  if (t.kind === 'backups') {
    const list = t.snapshots || [];
    body = `<p class="fp-muted" style="margin:0">Back up a database into a file you choose (.mongo.gz: collections, indexes, views and every type), or restore one. FilePilot also keeps its own backups of what it changes: the newest 20.</p>
      <div class="fp-row" style="flex-wrap:wrap;gap:8px;align-items:flex-end"><label class="fp-field"><span>Database</span>${dbSelect('tool_db', t.db).replace('<select ', '<select data-action="tool-db" ')}</label>${b('backup-run', `${ic('Archive')} Back up…`, 'class="lg primary"')}${e.readOnly ? '' : b('restore-run', 'Restore a backup…', 'class="lg"')}</div>
      <b>Backups FilePilot made</b>${list.length ? `<div class="box" style="overflow-x:auto"><table class="ix"><thead><tr><th>When</th><th>Before</th><th>Size</th><th></th></tr></thead><tbody>${list
        .map((s, i) => `<tr><td>${esc(new Date(s.made * 1000).toLocaleString('en'))}</td><td>${esc(s.label)}</td><td>${size(s.size)}</td><td style="text-align:right">${e.readOnly ? '' : b(`snap-restore:${i}`, 'Put back', 'class="xs"')}</td></tr>`)
        .join('')}</tbody></table></div>` : '<span class="fp-muted">None yet for this connection.</span>'}`;
  } else if (t.kind === 'copy') {
    body = `<p class="fp-muted" style="margin:0">Copy a database's collections (documents, indexes, views) into another database: on this connection or another saved one. Collections with the same names there are replaced; FilePilot asks first.</p>
      <div class="fp-row" style="flex-wrap:wrap;gap:12px;align-items:flex-end"><label class="fp-field"><span>From</span>${dbSelect('copy_from', t.db)}</label>
      <label class="fp-field"><span>Into connection</span><select name="copy_conn">${(t.conns || []).map((c) => `<option value="${esc(c.id)}" ${c.id === e.id ? 'selected' : ''}>${esc(c.name)}${c.production ? ' · production' : ''}</option>`).join('')}</select></label>
      <label class="fp-field"><span>Into database</span><input name="copy_to" value="${esc(t.to || '')}" placeholder="shop_staging"></label>${b('copy-run', 'Copy…', 'class="lg primary"')}</div>`;
  } else if (t.kind === 'new') {
    body = `<div class="fp-row" style="flex-wrap:wrap;gap:12px;align-items:flex-end"><label class="fp-field"><span>Database</span><input name="new_db" value="${esc(t.db || '')}" list="mx-dbs" placeholder="shop"><datalist id="mx-dbs">${dbs.map((d) => `<option>${esc(d)}</option>`).join('')}</datalist></label>
      <label class="fp-field"><span>Collection</span><input name="new_coll" value="" placeholder="orders"></label>
      <label class="fp-field"><span>Kind</span><select name="new_kind"><option value="collection">Collection</option><option value="capped">Capped (fixed size)</option><option value="timeseries">Time series</option><option value="view">View</option></select></label></div>
      <label class="fp-field"><span>For a capped collection: its size in bytes; for time series: the time field; for a view: the collection it reads and its pipeline</span><input name="new_opt" value="" placeholder="1048576 · timestamp · orders [ { $match: { status: 'paid' } } ]" style="font-family:var(--code)"></label>
      <div class="fp-row">${b('new-create', 'Create', 'class="lg primary"')}</div>`;
  }
  return `<div class="head"><div class="crumbs"><span>${esc(e.name)}</span><span>›</span><b>${esc({ backups: 'Backups', copy: 'Copy a database', new: 'Create a database or collection' }[t.kind])}</b><span style="flex:1"></span>${b('tool-close', ic('X'), 'class="ico" aria-label="Close"')}</div><nav class="ctabs"></nav></div>
    <div class="body">${t.err ? `<div class="fp-notice error">${esc(t.err)}</div>` : ''}${t.ok ? `<div class="fp-notice ok">${esc(t.ok)}</div>` : ''}${body}</div>`;
}

