// The whole database at a glance: its links (a diagram), its routines.

import { plural } from '../../../shared/format.js';
import { btn, esc, icon } from '../../../shared/html.js';
import { qi, tableRef } from './sql.js';
import { q, rowsOf } from './open.js';
import { MYSQL_TRIGGERS, describe, engineOf, serverOf } from './describe.js';
import { nodeOf, nodeTables } from './workspace.js';
import { prefixOf, shortCount } from './draw.js';
import { wpLinks, wpPrefixOf } from './wordpress.js';

/** Every link between the tables of a database: declared foreign keys, and WordPress's. [{ table, column, to, toColumn, inferred }] */
async function allLinks(n, list) {
  const e = n.entry;
  const engine = engineOf(e);
  let rows = [];
  if (engine === 'mysql') rows = rowsOf(await q(e, 'SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL', [n.where], 5000).catch(() => []));
  else if (engine === 'postgres') rows = rowsOf(await q(e, "SELECT cl.relname, a.attname, cf.relname, af.attname FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_class cf ON cf.oid = c.confrelid JOIN pg_namespace ns ON ns.oid = cl.relnamespace JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1] WHERE c.contype = 'f' AND ns.nspname = ?", [n.where || 'public'], 5000).catch(() => []));
  else for (const t of list.filter((x) => x.type === 'table').slice(0, 200)) for (const f of rowsOf(await q(e, `PRAGMA foreign_key_list(${qi(engine, t.name)})`).catch(() => []))) rows.push([t.name, f[3], f[2], f[4]]);
  const out = rows.map((r) => ({ table: String(r[0]), column: String(r[1]), to: String(r[2]), toColumn: String(r[3]), inferred: false }));
  const names = new Set(list.map((t) => t.name));
  const prefix = wpPrefixOf(list);
  if (prefix) for (const l of wpLinks(prefix)) if (names.has(l.table) && names.has(l.to) && !out.some((o) => o.table === l.table && o.column === l.column)) out.push({ ...l, inferred: true });
  return out.filter((l) => names.has(l.table) && names.has(l.to));
}

/** The primary key columns of each table: { table: [columns] }. */
async function primaryKeys(n, list) {
  const e = n.entry;
  const engine = engineOf(e);
  const out = {};
  let rows = [];
  if (engine === 'mysql') rows = rowsOf(await q(e, "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY TABLE_NAME, ORDINAL_POSITION", [n.where], 5000).catch(() => []));
  else if (engine === 'postgres') rows = rowsOf(await q(e, "SELECT cl.relname, a.attname FROM pg_index i JOIN pg_class cl ON cl.oid = i.indrelid JOIN pg_namespace ns ON ns.oid = cl.relnamespace JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indisprimary AND ns.nspname = ?", [n.where || 'public'], 5000).catch(() => []));
  else for (const t of list.filter((x) => x.type === 'table').slice(0, 200)) for (const c of rowsOf(await q(e, `PRAGMA table_info(${qi(engine, t.name)})`).catch(() => []))) if (Number(c[5]) > 0) rows.push([t.name, c[1]]);
  for (const [t, c] of rows) (out[String(t)] ||= []).push(String(c));
  return out;
}

const BOX_W = 210;
const ROW_H = 22;
const HEAD_H = 32;
const GAP_X = 64;
const GAP_Y = 22;
const ROWS_MAX = 8;

/**
 * Where each linked table goes: the tables pointed to on the left, those
 * pointing to them further right (by the longest chain of links), each column
 * ordered by where its tables' neighbours are. { boxes: [{ table, x, y, h, rows }], width, height }
 */
export function layoutDiagram(links, keys) {
  const tables = [...new Set(links.flatMap((l) => [l.table, l.to]))].sort();
  const parents = new Map(tables.map((t) => [t, new Set()]));
  for (const l of links) if (l.table !== l.to) parents.get(l.table).add(l.to);
  // Rank: 0 for tables that point nowhere, else one more than the furthest they point to (cycles cut).
  const rank = new Map();
  const visit = (t, path = new Set()) => {
    if (rank.has(t)) return rank.get(t);
    if (path.has(t)) return 0;
    path.add(t);
    let r = 0;
    for (const p of parents.get(t)) r = Math.max(r, visit(p, path) + 1);
    path.delete(t);
    rank.set(t, r);
    return r;
  };
  tables.forEach((t) => visit(t));
  const cols = [];
  for (const t of tables) (cols[rank.get(t)] ||= []).push(t);
  // Each table's rows: its key, then the columns that link (from or to it).
  const boxRows = (t) => {
    const linked = new Set([...links.filter((l) => l.table === t).map((l) => l.column), ...links.filter((l) => l.to === t).map((l) => l.toColumn)]);
    const all = [...new Set([...(keys[t] || []), ...[...linked].sort()])];
    return all.length > ROWS_MAX ? [...all.slice(0, ROWS_MAX - 1), `+${all.length - ROWS_MAX + 1} more`] : all;
  };
  const pos = new Map();
  const boxes = [];
  let height = 0;
  cols.forEach((col, c) => {
    if (!col) return;
    // Near the tables they point to (their middle), so lines cross less.
    const centre = (t) => {
      const ys = [...parents.get(t)].map((p) => pos.get(p)).filter(Boolean).map((b) => b.y + b.h / 2);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : Infinity;
    };
    if (c > 0) col.sort((a, b) => centre(a) - centre(b) || a.localeCompare(b));
    let y = 0;
    for (const t of col) {
      const rows = boxRows(t);
      const h = HEAD_H + rows.length * ROW_H + 8;
      const box = { table: t, x: c * (BOX_W + GAP_X), y, h, rows };
      pos.set(t, box);
      boxes.push(box);
      y += h + GAP_Y;
    }
    height = Math.max(height, y - GAP_Y);
  });
  return { boxes, width: Math.max(0, cols.length * (BOX_W + GAP_X) - GAP_X), height: Math.max(0, height) };
}

/** The line of a link: from its column in one box to the column it points to in another. */
export function linkPath(layout, l) {
  const a = layout.boxes.find((b) => b.table === l.table);
  const b = layout.boxes.find((x) => x.table === l.to);
  if (!a || !b) return '';
  const rowY = (box, col) => {
    const i = box.rows.indexOf(col);
    return box.y + HEAD_H + (i < 0 ? 0 : i) * ROW_H + ROW_H / 2;
  };
  const y1 = rowY(a, l.column);
  const y2 = rowY(b, l.toColumn);
  if (a === b) {
    // To itself (a reply to a comment): a loop on its right.
    const x = a.x + BOX_W;
    return `M ${x} ${y1} C ${x + 40} ${y1}, ${x + 40} ${y2}, ${x} ${y2}`;
  }
  const [x1, x2] = a.x > b.x ? [a.x, b.x + BOX_W] : [a.x + BOX_W, b.x];
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

export async function drawDiagram(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const list = await nodeTables(ws, n);
  if (!tab.links) {
    tab.links = await allLinks(n, list);
    tab.keys = await primaryKeys(n, list);
  }
  const links = tab.links;
  const prefix = prefixOf(list);
  const short = (t) => (prefix && t.startsWith(prefix) ? t.slice(prefix.length) : t);
  const openIdx = (t) => list.findIndex((x) => x.name === t);
  const layout = layoutDiagram(links, tab.keys || {});
  const linked = new Set(layout.boxes.map((b) => b.table));
  const alone = list.filter((t) => !linked.has(t.name));
  const head = `<div class="fp-between"><div><div class="dbx-cap" style="padding:0">Diagram</div><h2>${esc(n.label)}</h2><span class="fp-muted">${plural(linked.size, 'table')} linked by ${plural(links.length, 'link')}${links.some((l) => l.inferred) ? ' · dashed: how WordPress links its tables (it declares no foreign keys)' : ''} · click a table to open it</span></div>${btn('reload-tab', `${icon('RefreshCw')} Read again`)}</div>`;
  if (!layout.boxes.length) return `<div class="dbx-over">${head}<div class="dbx-empty" style="flex:none"><b>No links between its tables</b><span>None of them declares a foreign key${prefix ? '' : ''}.</span></div></div>`;
  const PAD = 16;
  const svg = `<svg class="dbx-dg-lines" width="${layout.width + PAD * 2 + 60}" height="${layout.height + PAD * 2}" aria-hidden="true"><g transform="translate(${PAD} ${PAD})">${links.map((l) => `<path d="${linkPath(layout, l)}" class="${l.inferred ? 'inf' : ''}"/>`).join('')}</g></svg>`;
  const boxes = layout.boxes
    .map((b) => {
      const t = list.find((x) => x.name === b.table);
      const i = openIdx(b.table);
      const rows = b.rows.map((c) => `<div class="dbx-dg-row${(tab.keys[b.table] || []).includes(c) ? ' key' : ''}${/^\+\d+ more$/.test(c) ? ' more' : ''}">${esc(c)}</div>`).join('');
      return `<div class="dbx-dg-box" style="left:${b.x + PAD}px;top:${b.y + PAD}px;width:${BOX_W}px;height:${b.h}px">${i < 0 ? `<div class="dbx-dg-head">${esc(short(b.table))}</div>` : btn(`open:${n.key}#${i}`, `<span>${esc(short(b.table))}</span><small>${t && t.rows !== null ? shortCount(t.rows) : ''}</small>`, `class="dbx-dg-head" title="Open ${esc(b.table)}"`)}${rows}</div>`;
    })
    .join('');
  const rest = alone.length ? `<div class="dbx-cap" style="padding:0">Not linked to others · ${alone.length}</div><div class="dbx-dg-alone">${alone.map((t) => btn(`open:${n.key}#${list.indexOf(t)}`, esc(short(t.name)), `title="${esc(t.name)}"`)).join('')}</div>` : '';
  return `<div class="dbx-over">${head}<div class="dbx-dg" style="width:${layout.width + PAD * 2 + 60}px;height:${layout.height + PAD * 2}px">${svg}${boxes}</div>${rest}</div>`;
}

/** A table's triggers: [{ name, when, sql }]. */
export async function triggersOf(e, t, known) {
  const engine = engineOf(e);
  if (engine === 'mysql') return (known || rowsOf(await q(e, MYSQL_TRIGGERS, [t.db, t.name]).catch(() => []))).map((r) => ({ name: String(r[0]), when: String(r[1]), sql: String(r[2] || '') }));
  if (engine === 'postgres') return rowsOf(await q(e, 'SELECT tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = ?::regclass AND NOT tgisinternal ORDER BY tgname', [tableRef(engine, t)]).catch(() => [])).map((r) => ({ name: String(r[0]), when: ((String(r[1]).match(/\b(BEFORE|AFTER|INSTEAD OF)\s+([A-Z ]+?)\s+ON\b/) || [])[0] || '').replace(/\s+ON$/, ''), sql: String(r[1] || '') }));
  return rowsOf(await q(e, "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? ORDER BY name", [t.name]).catch(() => [])).map((r) => ({ name: String(r[0]), when: ((String(r[1]).match(/\b(BEFORE|AFTER|INSTEAD OF)\s+(INSERT|UPDATE|DELETE)/i) || [])[0] || '').toUpperCase(), sql: String(r[1] || '') }));
}

/** A database's procedures, functions, events, triggers and views: [{ kind, name, about, sql? }] (MySQL's definitions are read when shown). */
async function routinesOf(n, list) {
  const e = n.entry;
  const engine = engineOf(e);
  const out = [];
  if (engine === 'mysql') {
    for (const r of rowsOf(await q(e, 'SELECT ROUTINE_TYPE, ROUTINE_NAME, DTD_IDENTIFIER, LAST_ALTERED FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE, ROUTINE_NAME', [n.where], 1000).catch(() => []))) out.push({ kind: String(r[0]).toLowerCase(), name: String(r[1]), about: r[2] ? `returns ${r[2]}` : `changed ${String(r[3] || '').slice(0, 16)}` });
    for (const r of rowsOf(await q(e, 'SELECT EVENT_NAME, STATUS, INTERVAL_VALUE, INTERVAL_FIELD, EXECUTE_AT FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? ORDER BY EVENT_NAME', [n.where], 1000).catch(() => []))) out.push({ kind: 'event', name: String(r[0]), about: `${String(r[1]).toLowerCase()} · ${r[2] ? `every ${r[2]} ${String(r[3]).toLowerCase()}` : `at ${r[4]}`}` });
    for (const r of rowsOf(await q(e, 'SELECT TRIGGER_NAME, EVENT_OBJECT_TABLE, ACTION_TIMING, EVENT_MANIPULATION, ACTION_STATEMENT FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY TRIGGER_NAME', [n.where], 1000).catch(() => []))) out.push({ kind: 'trigger', name: String(r[0]), about: `${r[2]} ${r[3]} on ${r[1]}`, sql: String(r[4] || '') });
  } else if (engine === 'postgres') {
    // prokind is PostgreSQL 11+ (procedures came then); before, aggregates and window functions are told by proisagg / proiswindow.
    const sv = serverOf(e);
    const kind = sv.atLeast(11) ? "CASE p.prokind WHEN 'p' THEN 'procedure' ELSE 'function' END" : "'function'";
    const only = sv.atLeast(11) ? "p.prokind IN ('f', 'p')" : 'NOT p.proisagg AND NOT p.proiswindow';
    for (const r of rowsOf(await q(e, `SELECT ${kind}, p.proname, pg_get_function_identity_arguments(p.oid), pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace WHERE ns.nspname = ? AND ${only} ORDER BY 1, 2`, [n.where || 'public'], 1000).catch(() => []))) out.push({ kind: String(r[0]), name: String(r[1]), about: `(${r[2] || ''})`, sql: String(r[3] || '') });
    for (const r of rowsOf(await q(e, "SELECT t.tgname, c.relname, pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = ? AND NOT t.tgisinternal ORDER BY 1", [n.where || 'public'], 1000).catch(() => []))) out.push({ kind: 'trigger', name: String(r[0]), about: `on ${r[1]}`, sql: String(r[2] || '') });
  } else {
    for (const r of rowsOf(await q(e, "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").catch(() => []))) out.push({ kind: 'trigger', name: String(r[0]), about: `on ${r[1]}`, sql: String(r[2] || '') });
  }
  for (const v of list.filter((t) => t.type === 'view')) out.push({ kind: 'view', name: v.name, about: 'a view' });
  return out;
}

/** A routine's definition, as the database writes it (MySQL's by SHOW CREATE, views by their CREATE). */
export async function routineSql(n, list, r) {
  const e = n.entry;
  const engine = engineOf(e);
  if (r.sql) return r.sql;
  if (r.kind === 'view') {
    const t = list.find((x) => x.name === r.name);
    return t ? (await describe(e, t)).create : '';
  }
  if (engine === 'mysql') {
    const what = { procedure: 'PROCEDURE', function: 'FUNCTION', event: 'EVENT' }[r.kind];
    const row = rowsOf(await q(e, `SHOW CREATE ${what} ${qi('mysql', n.where)}.${qi('mysql', r.name)}`).catch((err) => [{ rows: [[r.name, '', `-- ${err.message || err}`]] }]))[0] || [];
    // Procedures and functions: the text in column 2; events: column 3.
    return String(row.find((x, i) => i > 0 && typeof x === 'string' && /^\s*(CREATE|--)/i.test(x)) || '');
  }
  return '';
}

const ROUTINE_MARK = { procedure: 'ƒ', function: 'ƒx', event: '⏱', trigger: '⚡', view: '◫' };

export async function drawRoutines(ws, tab) {
  const n = nodeOf(ws, tab.node);
  const list = await nodeTables(ws, n);
  if (!tab.items) tab.items = await routinesOf(n, list);
  const items = tab.items;
  tab.open = tab.open || {};
  const kinds = ['procedure', 'function', 'event', 'trigger', 'view'].filter((k) => items.some((r) => r.kind === k));
  const label = { procedure: 'Stored procedures', function: 'Functions', event: 'Scheduled events', trigger: 'Triggers', view: 'Views' };
  const groups = kinds
    .map((k) => `<section class="dbx-sec"><div class="dbx-sec-h"><b>${label[k]}</b><span class="dbx-count">${items.filter((r) => r.kind === k).length}</span></div><ul class="dbx-links">${items
      .map((r, i) => (r.kind !== k ? '' : `<li class="dbx-rt"><span class="dbx-rt-mark" aria-hidden="true">${ROUTINE_MARK[k]}</span><code>${esc(r.name)}</code><span class="fp-muted dbx-rt-about">${esc(r.about || '')}</span><span style="flex:1"></span>${btn(`routine-show:${i}`, tab.open[i] !== undefined ? 'Hide' : 'Definition', 'class="dbx-ghost"')}${btn(`routine-sql:${i}`, 'Open in SQL', 'class="dbx-ghost"')}</li>${tab.open[i] !== undefined ? `<li class="dbx-rt-def"><pre class="dbx-pre">${esc(tab.open[i] || '(empty: this login may not read it)')}</pre></li>` : ''}`))
      .join('')}</ul></section>`)
    .join('');
  const mysql = engineOf(n.entry) === 'mysql';
  return `<div class="dbx-over"><div class="fp-between"><div><div class="dbx-cap" style="padding:0">Routines</div><h2>${esc(n.label)}</h2><span class="fp-muted">${items.length ? plural(items.length, 'item') : 'None'} · procedures, functions${mysql ? ', events' : ''}, triggers and views</span></div>${btn('reload-tab', `${icon('RefreshCw')} Read again`)}</div>
    ${items.some((r) => r.kind === 'procedure' || r.kind === 'function') ? '<div class="fp-notice warn">Backups FilePilot makes leave stored procedures and functions out: keep their definitions (Open in SQL, then save the text) to make them again.</div>' : ''}
    ${groups || `<div class="dbx-empty" style="flex:none"><b>Nothing here</b><span>This database has no stored procedures, functions${mysql ? ', events' : ''}, triggers or views.</span></div>`}</div>`;
}
