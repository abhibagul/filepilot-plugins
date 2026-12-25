// SQL tabs, and the find and replace tab.

import { plural } from '../../../shared/format.js';
import { btn, esc, icon } from '../../../shared/html.js';
import { statementsOf } from './sql.js';
import { BIG_CHANGE, nodeOf } from './workspace.js';
import { prefixOf } from './draw.js';
import { wordsOf } from './relations.js';

export async function drawQueryTab(ws, tab, production) {
  const okNodes = (ws.nodes || []).filter((x) => !x.error);
  const pick = okNodes.length > 1 ? `<label class="fp-muted" for="qnode">in</label><select id="qnode" name="qnode" data-action="qnode" style="width:auto">${okNodes.map((x) => `<option value="${esc(x.key)}" ${x.key === tab.node ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>` : `<span class="fp-muted">in <b class="fp-mono" style="color:var(--fp-text)">${esc((nodeOf(ws, tab.node) || {}).label || '')}</b></span>`;
  const results = tab.results || [];
  const which = results.length ? Math.min(tab.resultIdx, results.length) : 0;
  const segs = results.length ? `<div class="dbx-seg" role="tablist" aria-label="Results">${results.map((r, i) => btn(`result:${i}`, results.length > 1 ? `Result ${i + 1}` : 'Result', `role="tab" aria-selected="${which === i}"`)).join('')}${btn(`result:${results.length}`, 'Messages', `role="tab" aria-selected="${which === results.length}"`)}</div>` : '';
  let out = '';
  const grids = {};
  if (tab.ran && results.length && which < results.length) {
    const r = results[which];
    const so = tab.sort[which];
    let rows = r.rows;
    if (so) rows = [...rows].sort((a, b) => { const x = a[so.column], y = b[so.column]; return (x === y ? 0 : x === null ? -1 : y === null ? 1 : x > y ? 1 : -1) * (so.dir === 'desc' ? -1 : 1); });
    grids.result = { columns: r.columns.map((c) => ({ name: c.name, type: c.type })), rows, version: `${tab.id}:${tab.ran}:${which}`, sort: so || null, empty: 'No rows.', status: `${plural(r.rowCount, 'row')}${r.truncated ? ` (showing ${r.rows.length}: add LIMIT, or export)` : ''}` };
    out = `<fp-grid data-grid="result"></fp-grid>`;
  } else if (tab.ran) {
    out = `<div class="dbx-msgs">${tab.messages.map((m) => `<div class="${m.bad ? 'bad' : ''}">${esc(m.text)}</div>`).join('')}</div>`;
  } else out = `<div class="dbx-empty"><span>Write SQL above and press Run (Ctrl+Enter).</span></div>`;
  const pending = tab.pending ? pendingNote(tab.pending) : '';
  const node = nodeOf(ws, tab.node);
  const words = node && !node.error ? await wordsOf(ws, node).catch(() => []) : [];
  const recent = (ws.history || []).length ? `<details class="dbx-menu"><summary>Recent</summary><div style="left:0;right:auto;width:440px">${ws.history.map((h, k) => btn(`history:${k}`, esc(h.replace(/\s+/g, ' ').slice(0, 90)), 'class="fp-mono" style="font-size:11.5px"')).join('')}</div></details>` : '';
  const snips = ws.snippets || [];
  const kept = `<details class="dbx-menu"><summary>Saved</summary><div style="left:0;right:auto;width:360px">${snips.map((x, k) => `<div class="dbx-snip">${btn(`snip:${k}`, esc(x.name), `title="${esc(x.sql.slice(0, 300))}"`)}${btn(`snip-del:${k}`, '×', `class="dbx-ghost" aria-label="Forget ${esc(x.name)}"`)}</div>`).join('') || '<span class="fp-muted" style="padding:6px 8px">None yet.</span>'}<div class="dbx-snip-new"><input name="snipname" placeholder="Name this SQL" data-submit="snip-save" aria-label="Name">${btn('snip-save', 'Keep')}</div></div></details>`;
  const tx = tab.txOpen
    ? `<span class="fp-badge warn" title="Changes wait for Commit. Rows it changed stay locked for others (the site too) until Commit or Roll back.">In a transaction</span>${btn('commit', 'Commit', 'class="primary"')}${btn('rollback', 'Roll back')}`
    : `<label class="fp-check" title="Changes wait for Commit or Roll back"><input type="checkbox" name="tx" data-action="tx" ${tab.tx ? 'checked' : ''}> Transaction</label>`;
  return {
    main: `<div class="dbx-bar">${btn('run', `${icon('Play')} Run`, 'class="primary" title="Run all (Ctrl+Enter)"')}${btn('stop', `${icon('Square')} Stop`, 'class="danger" data-while-busy title="Stop the query on the server"')}${btn('run-sel', 'Run selection', 'title="Run what is selected"')}${btn('explain', 'Explain', 'title="How the database will find the rows"')}${btn('format', 'Format', 'class="dbx-ghost" title="Lay the SQL out"')}${pick}${recent}${kept}<span style="flex:1"></span>${tx}${tab.timing ? `<span class="fp-muted">${esc(tab.timing)}</span>` : ''}</div>
      <fp-code class="dbx-sql" name="sql" data-language="sql" data-submit="run" aria-label="SQL" data-resize="sql" data-resize-edge="bottom" data-resize-min="80" data-resize-max="900" data-resize-label="Height of the SQL editor">${esc(tab.sql)}</fp-code>${pending}${segs || results.length ? `<div class="dbx-bar dbx-resbar">${segs}<span style="flex:1"></span>${results.length ? btn('export-result', 'Export CSV') : ''}</div>` : ''}${out}`,
    grids,
    code: { sql: { language: 'sql', completions: words } },
  };
}

/** The word before running SQL that changes many rows, every row, or production. */
function pendingNote(p) {
  const what = p.bare ? 'This changes <b>every row</b> of its table (there is no WHERE).' : p.count !== null && p.count !== undefined ? `This changes <b>${Number(p.count).toLocaleString('en')} rows</b>.` : 'This changes data.';
  return `<div class="dbx-note"><div class="fp-notice warn"><span>${what}${p.production ? ' It is a production server.' : ''}${p.bare || p.count >= BIG_CHANGE ? ' FilePilot backs the table up first.' : ''}</span>${btn('run-anyway', 'Run it', 'class="danger"')}</div></div>`;
}

/** The table an UPDATE, DELETE or INSERT changes, as its bare name. */
export function changedTable(sql) {
  for (const s of statementsOf(sql)) {
    const m = s.match(/^(?:update|delete\s+from|insert\s+(?:ignore\s+)?into|replace\s+into)\s+([`"\w.]+)/i);
    // With its schema or database when it names one (shop.posts).
    if (m) return m[1].replace(/[`"]/g, '');
  }
  return null;
}

export function drawReplaceTab(ws, tab, production) {
  const n = nodeOf(ws, tab.node);
  const e = n ? n.entry : null;
  const prefix = (e && e.prefix) || prefixOf(ws.tables[tab.node] || []);
  const rep = tab.report;
  const report = rep
    ? `<div class="fp-card"><div class="fp-card-title">${rep.dry ? 'Found' : 'Replaced'}: ${plural(rep.total, 'value')} in ${plural(rep.tables.filter((t) => t.count).length, 'table')}</div>
      <div class="fp-table-box"><table><tbody>${rep.tables.filter((t) => t.count || t.skipped).map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.count ? t.count.toLocaleString('en') : ''}</td><td class="fp-muted">${esc(t.skipped || '')}</td></tr>`).join('')}</tbody></table></div>
      ${rep.left ? `<span class="fp-hint">${plural(rep.left, 'value')} ${rep.dry ? 'would be' : 'were'} left as they are: saved by PHP in a form FilePilot cannot read safely (or already damaged), so a replace would break them.</span>` : ''}</div>`
    : '';
  return `<div class="dbx-scroll" style="max-width:760px">
    <h2 style="margin:0">Find and replace in ${esc(n ? n.label : '')}</h2>
    <p class="fp-hint" style="margin:0">Replaces text in every text column, e.g. an old web address after moving a site. WordPress’s saved settings (widgets, theme options) keep working.</p>
    <div class="fp-field"><label for="find">Find</label><input id="find" name="find" value="${esc(tab.find || '')}" placeholder="http://old-site.test"></div>
    <div class="fp-field"><label for="repl">Replace with</label><input id="repl" name="repl" value="${esc(tab.repl || '')}" placeholder="https://www.new-site.com"></div>
    ${prefix ? `<label class="fp-check"><input type="checkbox" name="onlyPrefix" ${tab.onlyPrefix !== false ? 'checked' : ''}> Only tables starting with ${esc(prefix)}</label>` : ''}
    <div class="fp-row">${btn('replace-dry', `${icon('Search')} Count first`)}${btn('replace-run', 'Replace', `class="primary danger" data-confirm="Replace every match in ${esc(n ? n.label : 'the database')}?${ws.autoBackup !== false ? ' FilePilot backs it up first: Backups FilePilot made can put it back.' : ' This cannot be undone.'}${production ? ' This is a production server.' : ''}" data-confirm-label="Replace"`)}</div>
    ${report}</div>`;
}
