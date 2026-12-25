// The explorer tab: one per saved connection. Drawing it, and what its buttons do.

import { esc } from '../../../shared/html.js';
import { plural } from '../../../shared/format.js';
import { EDIT_TYPES, editText, parseQuery, parseShell, same, shellOf, typeOf, updateFor, valueAs } from './ejson.js';
import { analyze, jsonSchemaOf } from './schema.js';
import { codeOf } from './code.js';
import { connections, specOf } from './saved.js';
import { api, connect, opened } from './open.js';
import { PAGE, entryOf, loadColls, loadDbs, newTab, on, wsOf } from './workspace.js';
import { drawDocs, drawHead, drawTree, gridOf } from './draw.js';
import { drawAggregations, drawIndexes, drawOverview, drawSchema, drawTool, drawValidation } from './views.js';
import { STYLE } from './style.js';

/** The name FilePilot keeps a database's own backups under: its connection and database. */
export const snapName = (e, db) => `${e.id}-${db}`;

/** A canonical number ({ $numberLong: '5' }) as a JS number. */
export const num = (v) => (v === null || v === undefined ? 0 : typeof v === 'number' ? v : Number(v.$numberInt ?? v.$numberLong ?? v.$numberDouble ?? v.$numberDecimal ?? v));

const errText = (e) => String((e && e.message) || e);

/** Back up before a change, into FilePilot's own folder; a failed backup stops the change. */
async function backupFirst(e, h, db, coll, filter, label) {
  try {
    await api().snapshot(h, { name: snapName(e, db), db, label, collections: [coll], filter: filter || undefined });
  } catch (err) {
    throw new Error(`Could not back up first, so nothing changed: ${errText(err)}`);
  }
}

export async function loadDocs(e, tab) {
  tab.err = null;
  try {
    const filter = parseQuery(tab.q.filter, 'The filter');
    const sort = tab.q.sort.trim() ? parseQuery(tab.q.sort, 'The sort') : null;
    const projection = tab.q.project.trim() ? parseQuery(tab.q.project, 'The projection') : null;
    const limit = Math.min(1000, Math.max(1, Number(tab.q.limit) || PAGE));
    const skip = Math.max(0, Number(tab.q.skip) || 0) + tab.page * limit;
    tab.docs = await on(e, (h) => api().find(h, tab.db, tab.coll, filter, { sort, projection, limit, skip, maxTimeMS: 60000 }));
    tab.loads = (tab.loads || 0) + 1;
    const empty = !Object.keys(filter).length;
    tab.count = await on(e, (h) => api().count(h, tab.db, tab.coll, filter, empty && tab.type !== 'view' ? { estimate: true } : { maxTimeMS: 5000 })).catch(() => null);
  } catch (err) {
    tab.docs = tab.docs || [];
    tab.err = errText(err);
  }
}

export async function loadStats(e, tab) {
  if (tab.type === 'view') {
    tab.stats = {};
    return;
  }
  try {
    const [r] = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [{ $collStats: { storageStats: {} } }], { limit: 1 }));
    const s = (r && r.storageStats) || {};
    tab.stats = { storageSize: num(s.storageSize), count: num(s.count), avgObjSize: num(s.avgObjSize), nindexes: num(s.nindexes), indexSizes: Object.fromEntries(Object.entries(s.indexSizes || {}).map(([k, v]) => [k, num(v)])) };
  } catch {
    tab.stats = {};
  }
}

export async function loadIndexes(e, tab) {
  try {
    const r = await on(e, (h) => api().command(h, tab.db, { listIndexes: tab.coll }));
    const list = (r.cursor && r.cursor.firstBatch) || [];
    const usage = {};
    const stats = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [{ $indexStats: {} }])).catch(() => []);
    for (const s of stats) usage[s.name] = { ops: num(s.accesses && s.accesses.ops), since: s.accesses && s.accesses.since ? new Date(num(s.accesses.since.$date)).toLocaleDateString('en', { day: 'numeric', month: 'short' }) : '' };
    tab.indexes = { list, usage, sizes: (tab.stats && tab.stats.indexSizes) || {} };
  } catch (err) {
    tab.indexes = { err: errText(err) };
  }
}

export async function loadValidation(e, tab) {
  try {
    const list = await on(e, (h) => api().collections(h, tab.db));
    const c = list.find((x) => x.name === tab.coll) || { options: {} };
    const o = c.options || {};
    tab.validation = { text: shellOf(o.validator || {}), level: o.validationLevel || 'strict', action: o.validationAction || 'error' };
  } catch (err) {
    tab.validation = { err: errText(err) };
  }
}

const pipelinesKey = (e) => `pipelines:${e.id}`;
async function savedPipelines(e) {
  try {
    const v = JSON.parse((await FilePilotAPI.getSetting(pipelinesKey(e))) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** A stage as typed: the operator's value (a document, a number for $limit and $skip), or the whole stage. */
export function stageOf(s) {
  const v = parseShell(s.body);
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && Object.keys(v)[0] === s.op) return v;
  return { [s.op]: v };
}

export function pipelineOf(tab, upTo = Infinity) {
  const out = [];
  tab.pipeline.stages.forEach((s, i) => {
    if (i > upTo || !s.on) return;
    try {
      out.push(stageOf(s));
    } catch (err) {
      throw new Error(`Stage ${i + 1} (${s.op}): ${errText(err)}`);
    }
  });
  return out;
}

/** The documents a page shows, as an edit form: one row a field. */
export function editFields(doc) {
  return Object.keys(doc).map((k) => {
    const t = typeOf(doc[k]);
    return { key: k, type: EDIT_TYPES.includes(t) ? t : 'Object', text: editText(doc[k]), orig: doc[k], state: 'same' };
  });
}

/** The document an edit form makes (keys checked, values read as their type). */
export function docOfFields(fields) {
  const out = {};
  for (const f of fields) {
    if (f.state === 'rem') continue;
    const k = String(f.key || '').trim();
    if (!k) throw new Error('A new field has no name');
    if (k.startsWith('$')) throw new Error(`A field name cannot start with $: ${k}`);
    if (k in out) throw new Error(`Two fields are named ${k}`);
    try {
      out[k] = f.key === '_id' ? f.orig : valueAs(f.type, f.text);
    } catch (err) {
      throw new Error(`${k}: ${errText(err)}`);
    }
  }
  return out;
}

/** What the form says now: its values read into the fields, and each field's state. */
function readEdit(ed, values) {
  ed.fields.forEach((f, n) => {
    if (typeof values[`ev_${n}`] === 'string') f.text = values[`ev_${n}`];
    if (typeof values[`et_${n}`] === 'string') f.type = values[`et_${n}`];
    if (typeof values[`ek_${n}`] === 'string') f.key = values[`ek_${n}`];
    if (f.state === 'add' || f.state === 'rem') return;
    try {
      f.state = same(valueAs(f.type, f.text), f.orig) ? 'same' : 'chg';
    } catch {
      f.state = 'chg';
    }
  });
}

FilePilotAPI.registerPanel('explorer', {
  title: 'MongoDB',
  icon: 'Database',
  async render(ctx) {
    const id = ctx && ctx.state && ctx.state.conn;
    const e = await entryOf(id);
    if (!e) return `${STYLE}<div class="fp-fill"><div class="mx"><div class="empty" style="margin:auto"><b>This connection is no longer saved</b>Open it again from the MongoDB panel.</div></div></div>`;
    const ws = wsOf(id);
    const first = ws.dbs === null;
    if (first) await loadDbs(ws, e);
    // Opened for a collection or a saved pipeline (the side panel, My queries).
    const want = ws.want || (first && ctx.state.db ? ctx.state : null);
    ws.want = null;
    if (want && (ws.dbs || []).some((d) => d.name === want.db)) {
      ws.expanded[want.db] = true;
      if (!ws.colls[want.db]) await loadColls(ws, e, want.db).catch(() => {});
      const c = (ws.colls[want.db] || []).find((x) => x.name === want.coll);
      if (c) {
        ws.tool = null;
        const t = ws.tabs.find((x) => x.db === want.db && x.coll === c.name) || newTab(ws, want.db, c);
        ws.active = t.id;
        if (want.pipeline) {
          t.view = 'agg';
          t.pipeline = { ...t.pipeline, name: want.pipeline.name, stages: want.pipeline.stages.map((s) => ({ ...s })), previews: {}, out: null };
        }
      }
    } else if (first && (ws.dbs || []).length === 1) {
      ws.expanded[ws.dbs[0].name] = true;
      await loadColls(ws, e, ws.dbs[0].name).catch(() => {});
    }
    const info = opened.get(id) ? opened.get(id).info : null;
    const tab = ws.tabs.find((t) => t.id === ws.active) || null;
    let main;
    let grids = null;
    if (ws.tool) main = drawTool(e, ws);
    else if (!tab) main = drawOverview(e, ws);
    else {
      if (tab.stats === null) await loadStats(e, tab);
      if (tab.view === 'docs' && tab.docs === null) await loadDocs(e, tab);
      if (tab.view === 'indexes' && !tab.indexes) await loadIndexes(e, tab);
      if (tab.view === 'validation' && !tab.validation) await loadValidation(e, tab);
      if (tab.view === 'agg' && !tab.savedPipelines) tab.savedPipelines = (await savedPipelines(e)).filter((p) => p.db === tab.db && p.coll === tab.coll);
      const body = { docs: drawDocs, agg: drawAggregations, schema: drawSchema, indexes: drawIndexes, validation: drawValidation }[tab.view](e, tab);
      if (tab.view === 'docs' && tab.mode === 'table' && (tab.docs || []).length) grids = { docs: gridOf(e, tab) };
      const strip = ws.tabs.length > 1 ? `<div class="ctabs" role="tablist" style="padding:0 16px;border-bottom:1px solid var(--lg-line);background:var(--lg-sunken)">${ws.tabs.map((t) => `<span style="display:inline-flex;align-items:center">${`<button data-action="tab:${t.id}" role="tab" aria-selected="${t.id === ws.active}" style="height:32px;margin-right:4px">${esc(t.coll)}</button>`}<button data-action="close:${t.id}" class="ico" aria-label="Close ${esc(t.coll)}" style="width:20px;height:20px;margin-right:12px"><i data-icon="X"></i></button></span>`).join('')}</div>` : '';
      const note = ws.note ? `<div class="fp-notice ${ws.note.kind === 'error' ? 'error' : ws.note.kind === 'ok' ? 'ok' : ''}">${esc(ws.note.text)}</div>` : '';
      main = `${strip}${drawHead(e, tab)}<div class="body">${note}${body}</div>`;
    }
    const html = `${STYLE}<div class="fp-fill"><div class="mx">${drawTree(ws, e, info)}<div class="main">${main}</div></div></div>`;
    return grids ? { html, grids } : html;
  },

  async onAction(action, values, ctx) {
    const id = ctx && ctx.state && ctx.state.conn;
    const e = await entryOf(id);
    if (!e) return;
    const ws = wsOf(id);
    if (ws.dbs === null) await loadDbs(ws, e);
    ws.note = null;
    const tab = ws.tabs.find((t) => t.id === ws.active) || null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    const say = (kind, text) => (ws.note = { kind, text });
    // What was typed, kept with the tab.
    if (tab) {
      for (const k of ['filter', 'sort', 'project']) if (typeof values[k] === 'string') tab.q[k] = values[k];
      if (typeof values.limit === 'string') tab.q.limit = Math.min(1000, Math.max(1, Number(values.limit) || PAGE));
      if (typeof values.skip === 'string') tab.q.skip = Math.max(0, Number(values.skip) || 0);
      if (tab.editing) readEdit(tab.editing, values);
      if (tab.inserting && typeof values.insert === 'string') tab.inserting.text = values.insert;
      if (tab.bulk && typeof values.bulkupdate === 'string') tab.bulk.text = values.bulkupdate;
      const p = tab.pipeline;
      if (typeof values.pipeline_name === 'string') p.name = values.pipeline_name;
      p.stages.forEach((s, n) => {
        if (typeof values[`stage_${n}`] === 'string') s.body = values[`stage_${n}`];
      });
      if (tab.creating) {
        if (typeof values.ix_keys === 'string') tab.creating.keys = values.ix_keys;
        if (typeof values.ix_ttl === 'string') tab.creating.ttl = values.ix_ttl;
        if (typeof values.ix_name === 'string') tab.creating.name = values.ix_name;
        tab.creating.unique = values.ix_unique === true;
        tab.creating.sparse = values.ix_sparse === true;
      }
      if (tab.validation && typeof values.validator === 'string') Object.assign(tab.validation, { text: values.validator, level: String(values.vlevel || tab.validation.level), action: String(values.vaction || tab.validation.action) });
    }
    const reload = async () => {
      if (!tab) return;
      tab.docs = null;
      tab.stats = null;
      await loadDocs(e, tab);
    };
    try {
      switch (verb) {
        // ── The tree, tabs and tools ──
        case 'node': {
          const d = (ws.dbs || [])[Number(arg)];
          if (!d) break;
          ws.expanded[d.name] = !ws.expanded[d.name];
          if (ws.expanded[d.name] && !ws.colls[d.name]) await loadColls(ws, e, d.name);
          break;
        }
        case 'open': {
          const [di, ci] = arg.split('#').map(Number);
          const d = (ws.dbs || [])[di];
          const c = d && (ws.colls[d.name] || [])[ci];
          if (!c) break;
          ws.tool = null;
          const have = ws.tabs.find((t) => t.db === d.name && t.coll === c.name);
          if (have) ws.active = have.id;
          else newTab(ws, d.name, c);
          break;
        }
        case 'tab':
          ws.active = arg;
          ws.tool = null;
          break;
        case 'close': {
          ws.tabs = ws.tabs.filter((t) => t.id !== arg);
          if (ws.active === arg) ws.active = ws.tabs.length ? ws.tabs[ws.tabs.length - 1].id : null;
          break;
        }
        case 'refresh-all':
          ws.dbs = null;
          ws.colls = {};
          await loadDbs(ws, e);
          for (const db of Object.keys(ws.expanded).filter((k) => ws.expanded[k])) await loadColls(ws, e, db).catch(() => {});
          for (const t of ws.tabs) Object.assign(t, { docs: null, stats: null, indexes: null, validation: null });
          break;
        case 'view':
          if (!tab) break;
          tab.view = arg;
          if (arg === 'indexes') tab.indexes = null;
          if (arg === 'validation' && !(tab.validation && tab.validation.fromSchema)) tab.validation = null;
          break;
        case 'tool': {
          const db = tab ? tab.db : (ws.dbs || [])[0] && ws.dbs[0].name;
          if (arg === 'backups') ws.tool = { kind: 'backups', db, snapshots: db ? await api().snapshots(snapName(e, db)) : [] };
          else if (arg === 'copy') ws.tool = { kind: 'copy', db, conns: await connections() };
          break;
        }
        case 'new-coll':
          ws.tool = { kind: 'new', db: tab ? tab.db : '' };
          break;
        case 'tool-close':
          ws.tool = null;
          break;
        case 'tool-db': {
          ws.tool.db = String(values.tool_db || ws.tool.db);
          ws.tool.snapshots = await api().snapshots(snapName(e, ws.tool.db));
          break;
        }

        // ── Documents ──
        case 'find':
          if (!tab) break;
          tab.page = 0;
          tab.editing = null;
          tab.view = tab.view === 'docs' ? 'docs' : tab.view;
          await reload();
          break;
        case 'reset':
          if (!tab) break;
          Object.assign(tab.q, { filter: '', sort: '', project: '', skip: 0, limit: PAGE });
          tab.page = 0;
          if (tab.view === 'schema') tab.schema = null;
          else await reload();
          break;
        case 'more':
          tab.q.more = !tab.q.more;
          break;
        case 'page':
          tab.page = Math.max(0, tab.page + (arg === 'next' ? 1 : -1));
          tab.editing = null;
          await loadDocs(e, tab);
          break;
        case 'mode':
          tab.mode = arg;
          tab.editing = null;
          break;
        case 'fold':
          tab.open[arg] = !tab.open[arg];
          return;
        case 'view-json':
          tab.viewing = Number(arg);
          break;
        case 'view-close':
          tab.viewing = null;
          break;
        case 'edit':
          tab.editing = { i: Number(arg), fields: editFields(tab.docs[Number(arg)]), err: null };
          tab.viewing = null;
          break;
        case 'edit-cancel':
          tab.editing = null;
          break;
        case 'efield-add': {
          const n = Number(arg);
          tab.editing.fields.splice(n + 1, 0, { key: '', type: 'String', text: '', state: 'add' });
          break;
        }
        case 'efield-rem': {
          const f = tab.editing.fields[Number(arg)];
          if (f.state === 'add') tab.editing.fields.splice(Number(arg), 1);
          else if (f.state === 'rem') {
            f.state = 'same';
            readEdit(tab.editing, {});
          } else f.state = 'rem';
          break;
        }
        case 'edit-save': {
          const ed = tab.editing;
          const before = tab.docs[ed.i];
          try {
            const after = docOfFields(ed.fields);
            const u = updateFor(before, after);
            if (!u) {
              tab.editing = null;
              break;
            }
            const r = await on(e, async (h) => {
              await backupFirst(e, h, tab.db, tab.coll, { _id: before._id }, `before an edit of ${tab.coll}`);
              return u.update ? api().updateOne(h, tab.db, tab.coll, u.filter, u.update) : api().replaceOne(h, tab.db, tab.coll, u.filter, u.replacement);
            });
            if (num(r.matched) === 0) {
              ed.err = 'This document changed since it was shown (or was removed), so nothing was saved: Cancel, and open it again.';
              break;
            }
            tab.editing = null;
            say('ok', `Saved: ${plural(u.changes.length, 'field')} changed (the document as it was is in FilePilot's backups).`);
            await reload();
          } catch (err) {
            ed.err = errText(err);
          }
          break;
        }
        case 'delete': {
          const d = tab.docs[Number(arg)];
          const r = await on(e, async (h) => {
            await backupFirst(e, h, tab.db, tab.coll, { _id: d._id }, `before removing a document of ${tab.coll}`);
            return api().deleteOne(h, tab.db, tab.coll, { _id: d._id });
          });
          say(num(r.deleted) ? 'ok' : 'error', num(r.deleted) ? 'Removed (a copy is in FilePilot’s backups).' : 'It was already gone.');
          await reload();
          break;
        }
        case 'clone': {
          const d = { ...tab.docs[Number(arg)] };
          delete d._id;
          tab.inserting = { text: shellOf(d), err: null };
          break;
        }
        case 'insert':
          tab.inserting = { text: '{\n  \n}', err: null };
          break;
        case 'insert-cancel':
          tab.inserting = null;
          break;
        case 'insert-save': {
          try {
            const v = parseShell(tab.inserting.text);
            const list = Array.isArray(v) ? v : [v];
            if (!list.length || list.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) throw new Error('Write a document { … }, or a list [ { … }, { … } ]');
            const r = await on(e, (h) => (list.length === 1 ? api().insertOne(h, tab.db, tab.coll, list[0]) : api().insertMany(h, tab.db, tab.coll, list)));
            tab.inserting = null;
            say('ok', list.length === 1 ? 'Inserted 1 document.' : `Inserted ${plural(num(r.insertedCount), 'document')}.`);
            await reload();
          } catch (err) {
            tab.inserting.err = errText(err);
          }
          break;
        }
        case 'export':
          tab.exporting = !tab.exporting;
          break;
        case 'export-run': {
          tab.exporting = false;
          const all = values.export_all === true;
          const r = await on(e, (h) =>
            api().export(h, tab.db, tab.coll, {
              format: arg,
              filter: all ? {} : parseQuery(tab.q.filter),
              sort: !all && tab.q.sort.trim() ? parseQuery(tab.q.sort, 'The sort') : undefined,
              projection: !all && tab.q.project.trim() ? parseQuery(tab.q.project, 'The projection') : undefined,
              name: tab.coll,
            }),
          );
          if (r) say('ok', `Exported ${plural(r.documents, 'document')} to ${r.path}`);
          break;
        }
        case 'import': {
          const r = await on(e, (h) => api().import(h, tab.db, tab.coll, {}));
          if (r) {
            say(r.failed ? 'error' : 'ok', `Imported ${plural(r.documents, 'document')} from ${r.path.split(/[\\/]/).pop()}${r.failed ? `; ${r.failed} failed (${(r.errors || []).slice(0, 2).map((x) => `line ${x.line}: ${x.message}`).join('; ')})` : ''}.`);
            await reload();
          }
          break;
        }
        case 'bulk': {
          const filter = parseQuery(tab.q.filter);
          const count = await on(e, (h) => api().count(h, tab.db, tab.coll, filter, { maxTimeMS: 15000 }));
          tab.bulk = { kind: arg, text: tab.bulk && tab.bulk.kind === arg ? tab.bulk.text : '{\n  $set: {\n    \n  }\n}', count, err: null };
          break;
        }
        case 'bulk-cancel':
          tab.bulk = null;
          break;
        case 'bulk-run': {
          const bk = tab.bulk;
          try {
            const filter = parseQuery(tab.q.filter);
            let update = null;
            if (bk.kind === 'update') {
              update = parseShell(bk.text);
              const ok = Array.isArray(update) || (update && typeof update === 'object' && Object.keys(update).length && Object.keys(update).every((k) => k.startsWith('$')));
              if (!ok) throw new Error('An update needs operators, e.g. { $set: { status: "paid" } }, or a pipeline [ … ]');
            }
            const r = await on(e, async (h) => {
              await backupFirst(e, h, tab.db, tab.coll, filter, `before ${bk.kind === 'delete' ? 'deleting' : 'updating'} documents of ${tab.coll}`);
              return bk.kind === 'delete' ? api().deleteMany(h, tab.db, tab.coll, filter) : api().updateMany(h, tab.db, tab.coll, filter, update);
            });
            tab.bulk = null;
            say('ok', bk.kind === 'delete' ? `Deleted ${plural(num(r.deleted), 'document')} (copies in FilePilot's backups).` : `Updated ${plural(num(r.modified), 'document')} of ${num(r.matched)} matching (as they were: in FilePilot's backups).`);
            await reload();
          } catch (err) {
            bk.err = errText(err);
          }
          break;
        }

        // ── The table view (FilePilot's spreadsheet) ──
        case 'grid-save': {
          const ch = JSON.parse(String(values.changes || '{}'));
          const docs = tab.docs || [];
          const plans = [];
          for (const up of ch.updates || []) {
            const before = docs[up.row];
            if (!before) continue;
            const after = { ...before };
            for (const [col, v] of Object.entries(up.values || {})) {
              const t = col in before ? typeOf(before[col]) : 'String';
              after[col] = v === null ? null : typeof v === 'boolean' ? v : valueAs(t, String(v));
            }
            const u = updateFor(before, after);
            if (u) plans.push(u);
          }
          const dels = (ch.deletes || []).map((r) => docs[r]).filter(Boolean);
          const ids = [...plans.map((p) => p.filter._id), ...dels.map((d) => d._id)];
          if (!ids.length) break;
          let stale = 0;
          await on(e, async (h) => {
            await backupFirst(e, h, tab.db, tab.coll, { _id: { $in: ids } }, `before changes in the table of ${tab.coll}`);
            for (const p of plans) if (num((await api().updateOne(h, tab.db, tab.coll, p.filter, p.update)).matched) === 0) stale++;
            for (const d of dels) await api().deleteOne(h, tab.db, tab.coll, { _id: d._id });
          });
          say(stale ? 'error' : 'ok', `${plans.length ? `${plural(plans.length - stale, 'document')} changed` : ''}${plans.length && dels.length ? ', ' : ''}${dels.length ? `${plural(dels.length, 'document')} removed` : ''}${stale ? `; ${plural(stale, 'document')} had changed since they were shown and were left as they are` : ''}.`);
          await reload();
          break;
        }
        case 'grid-sort':
          tab.q.sort = `{ ${/^[A-Za-z_$][\w$]*$/.test(String(values.name)) ? values.name : JSON.stringify(String(values.name))}: ${values.dir === 'desc' ? -1 : 1} }`;
          tab.page = 0;
          await loadDocs(e, tab);
          break;
        case 'grid-page':
          tab.page = Math.max(0, tab.page + (values.dir === 'next' ? 1 : -1));
          await loadDocs(e, tab);
          break;

        // ── Aggregations ──
        case 'agg-add':
          tab.pipeline.stages.push({ op: '$match', body: '{\n  \n}', on: true });
          break;
        case 'agg-rem':
          tab.pipeline.stages.splice(Number(arg), 1);
          tab.pipeline.previews = {};
          break;
        case 'agg-up': {
          const n = Number(arg);
          const s = tab.pipeline.stages;
          if (n > 0) [s[n - 1], s[n]] = [s[n], s[n - 1]];
          tab.pipeline.previews = {};
          break;
        }
        case 'agg-on':
          tab.pipeline.stages[Number(arg)].on = !tab.pipeline.stages[Number(arg)].on;
          tab.pipeline.previews = {};
          break;
        case 'agg-op': {
          const n = Number(arg);
          const op = String(values[`op_${n}`] || '');
          if (op) tab.pipeline.stages[n].op = op;
          delete tab.pipeline.previews[n];
          break;
        }
        case 'agg-preview':
        case 'agg-run': {
          const p = tab.pipeline;
          p.err = null;
          try {
            const full = pipelineOf(tab);
            if (verb === 'agg-run') {
              const t0 = Date.now();
              const docs = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, full, { maxTimeMS: 120000 }));
              p.out = { docs, ms: Date.now() - t0 };
            }
            // Each stage's output: a sample of 3 (stages that write, $out and $merge, never run for a preview).
            const upTo = verb === 'agg-preview' ? [Number(arg)] : p.stages.map((_, n) => n);
            for (const n of upTo.slice(0, 12)) {
              if (!p.stages[n].on) continue;
              const part = pipelineOf(tab, n);
              if (part.some((s) => '$out' in s || '$merge' in s)) {
                p.previews[n] = { docs: [], err: 'Writes its result into a collection: run the pipeline to do it.' };
                continue;
              }
              p.previews[n] = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [...part, { $limit: 3 }], { maxTimeMS: 30000 }))
                .then((docs) => ({ docs }))
                .catch((err) => ({ docs: [], err: errText(err) }));
            }
          } catch (err) {
            p.err = errText(err);
          }
          break;
        }
        case 'agg-explain': {
          const plan = await on(e, (h) => api().command(h, tab.db, { explain: { aggregate: tab.coll, pipeline: pipelineOf(tab), cursor: {} }, verbosity: 'queryPlanner' }));
          tab.pipeline.code = { lang: 'explain', text: shellOf(plan.stages || plan.queryPlanner || plan) };
          break;
        }
        case 'agg-code':
          tab.pipeline.code = { lang: arg, text: codeOf(arg, tab.db, tab.coll, { pipeline: pipelineOf(tab) }) };
          break;
        case 'agg-code-close':
          tab.pipeline.code = null;
          break;
        case 'agg-save': {
          const p = tab.pipeline;
          const name = p.name.trim() || `${tab.coll} pipeline`;
          p.name = name;
          const all = (await savedPipelines(e)).filter((x) => !(x.name === name && x.db === tab.db && x.coll === tab.coll));
          all.unshift({ name, db: tab.db, coll: tab.coll, stages: p.stages.map((s) => ({ op: s.op, body: s.body, on: s.on })) });
          await FilePilotAPI.saveSetting(pipelinesKey(e), JSON.stringify(all.slice(0, 100)));
          tab.savedPipelines = all.filter((x) => x.db === tab.db && x.coll === tab.coll);
          say('ok', `Saved “${name}”: it is in My queries in the MongoDB panel.`);
          break;
        }
        case 'agg-load': {
          const x = (tab.savedPipelines || [])[Number(values.pipeline_pick)];
          if (x) tab.pipeline = { ...tab.pipeline, name: x.name, stages: x.stages.map((s) => ({ ...s })), previews: {}, out: null };
          break;
        }
        case 'agg-view': {
          const name = tab.pipeline.name.trim();
          if (!name || /\s/.test(name)) throw new Error('Name the pipeline first (no spaces): the view gets that name');
          await on(e, (h) => api().command(h, tab.db, { create: name, viewOn: tab.coll, pipeline: pipelineOf(tab) }));
          await loadColls(ws, e, tab.db);
          say('ok', `Made the view ${name} on ${tab.coll}.`);
          break;
        }
        case 'agg-export': {
          const r = await on(e, (h) => api().export(h, tab.db, tab.coll, { pipeline: pipelineOf(tab), format: 'json', name: tab.pipeline.name || tab.coll }));
          if (r) say('ok', `Exported ${plural(r.documents, 'document')} to ${r.path}`);
          break;
        }

        // ── Schema ──
        case 'analyze': {
          try {
            const filter = parseQuery(tab.q.filter);
            const docs = await on(e, (h) => api().aggregate(h, tab.db, tab.coll, [{ $match: filter }, { $sample: { size: 1000 } }], { maxTimeMS: 60000 }));
            tab.schema = { fields: analyze(docs), n: docs.length };
          } catch (err) {
            tab.schema = { err: errText(err) };
          }
          tab.view = 'schema';
          break;
        }
        case 'schema-rules':
          tab.validation = { text: shellOf(jsonSchemaOf(tab.schema.fields)), level: 'moderate', action: 'warn', fromSchema: true, ok: 'Made from the sample: check them, then Update rules. Moderate and Warn first, so nothing is refused yet.' };
          tab.view = 'validation';
          break;

        // ── Indexes ──
        case 'ix-refresh':
          tab.stats = null;
          await loadStats(e, tab);
          await loadIndexes(e, tab);
          break;
        case 'ix-new':
          tab.creating = { keys: '{ field: 1 }', unique: false, sparse: false, ttl: '', name: '', err: null };
          break;
        case 'ix-cancel':
          tab.creating = null;
          break;
        case 'ix-create': {
          const c = tab.creating;
          try {
            const key = parseQuery(c.keys, 'The keys');
            if (!Object.keys(key).length) throw new Error('Give at least one field: { field: 1 }');
            const spec = { key, name: c.name.trim() || Object.entries(key).map(([k, v]) => `${k}_${typeof v === 'string' ? v : num(v)}`).join('_') };
            if (c.unique) spec.unique = true;
            if (c.sparse) spec.sparse = true;
            if (String(c.ttl).trim()) spec.expireAfterSeconds = { $numberInt: String(Math.max(0, Math.floor(Number(c.ttl)) || 0)) };
            await on(e, (h) => api().command(h, tab.db, { createIndexes: tab.coll, indexes: [spec] }));
            tab.creating = null;
            say('ok', `Made the index ${spec.name}.`);
            tab.stats = null;
            await loadStats(e, tab);
            await loadIndexes(e, tab);
          } catch (err) {
            c.err = errText(err);
          }
          break;
        }
        case 'ix-hide':
        case 'ix-unhide':
          await on(e, (h) => api().command(h, tab.db, { collMod: tab.coll, index: { name: arg, hidden: verb === 'ix-hide' } }));
          say('ok', verb === 'ix-hide' ? `${arg} is hidden from queries (and kept up to date): if nothing slows down, drop it.` : `${arg} is used by queries again.`);
          await loadIndexes(e, tab);
          break;
        case 'ix-drop':
          await on(e, (h) => api().command(h, tab.db, { dropIndexes: tab.coll, index: arg }));
          say('ok', `Dropped ${arg}.`);
          tab.stats = null;
          await loadStats(e, tab);
          await loadIndexes(e, tab);
          break;

        // ── Validation ──
        case 'val-save': {
          const v = tab.validation;
          v.ok = null;
          v.err = null;
          try {
            const validator = parseQuery(v.text, 'The rules');
            await on(e, (h) => api().command(h, tab.db, { collMod: tab.coll, validator, validationLevel: v.level, validationAction: v.action }));
            v.fromSchema = false;
            v.ok = 'The rules are in place.';
          } catch (err) {
            v.err = errText(err);
          }
          break;
        }

        // ── Tools ──
        case 'backup-db': {
          const d = (ws.dbs || [])[Number(arg)];
          const r = d && (await on(e, (h) => api().backup(h, d.name, { name: d.name })));
          if (r) say('ok', `Backed up ${d.name}: ${plural(r.collections, 'collection')}, ${plural(r.documents, 'document')}, ${plural(r.indexes, 'index', 'indexes')} to ${r.path}`);
          break;
        }
        case 'backup-run': {
          const db = String(values.tool_db || ws.tool.db);
          const r = await on(e, (h) => api().backup(h, db, { name: db }));
          if (r) ws.tool.ok = `Backed up ${db}: ${plural(r.collections, 'collection')}, ${plural(r.views, 'view')}, ${plural(r.documents, 'document')} to ${r.path}`;
          break;
        }
        case 'restore-run': {
          const db = String(values.tool_db || ws.tool.db);
          const r = await on(e, (h) => api().restore(h, db));
          if (r) {
            ws.tool.ok = `Restored ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} into ${db}${r.notes && r.notes.length ? `. ${r.notes.join(' ')}` : ''}`;
            await loadColls(ws, e, db).catch(() => {});
            for (const t of ws.tabs.filter((x) => x.db === db)) Object.assign(t, { docs: null, stats: null, indexes: null });
          }
          break;
        }
        case 'snap-restore': {
          const s = (ws.tool.snapshots || [])[Number(arg)];
          const r = s && (await on(e, (h) => api().restoreSnapshot(h, { name: snapName(e, ws.tool.db), db: ws.tool.db, file: s.file })));
          if (r) {
            ws.tool.ok = `Put back ${plural(r.documents, 'document')} as they were ${new Date(s.made * 1000).toLocaleString('en')}.`;
            for (const t of ws.tabs.filter((x) => x.db === ws.tool.db)) Object.assign(t, { docs: null, stats: null });
          }
          break;
        }
        case 'copy-run': {
          const fromDb = String(values.copy_from || ws.tool.db);
          const toDb = String(values.copy_to || '').trim();
          if (!toDb) throw new Error('Name the database to copy into');
          const target = (await connections()).find((x) => x.id === String(values.copy_conn || e.id)) || e;
          if (target.id === e.id && toDb === fromDb) throw new Error('Copy into another database');
          const a = await connect(e, specOf(e));
          const bConn = await connect(target, specOf(target));
          const r = await api().copy(a.handle, bConn.handle, { fromDb, toDb });
          if (r) ws.tool.ok = `Copied ${plural(r.collections, 'collection')} and ${plural(r.documents, 'document')} into ${toDb} on ${target.name}${r.notes && r.notes.length ? `. ${r.notes.join(' ')}` : ''}`;
          break;
        }
        case 'new-create': {
          const db = String(values.new_db || '').trim();
          const name = String(values.new_coll || '').trim();
          if (!db || !name) throw new Error('Name the database and the collection');
          const kind = String(values.new_kind || 'collection');
          const opt = String(values.new_opt || '').trim();
          const cmd = { create: name };
          if (kind === 'capped') Object.assign(cmd, { capped: true, size: { $numberLong: String(Math.max(4096, Number(opt) || 1048576)) } });
          if (kind === 'timeseries') Object.assign(cmd, { timeseries: { timeField: opt || 'timestamp' } });
          if (kind === 'view') {
            const m = /^(\S+)\s*([\s\S]*)$/.exec(opt);
            if (!m) throw new Error('For a view: the collection it reads, then its pipeline, e.g. orders [ { $match: { status: "paid" } } ]');
            Object.assign(cmd, { viewOn: m[1], pipeline: m[2].trim() ? parseShell(m[2]) : [] });
          }
          await on(e, (h) => api().command(h, db, cmd));
          await loadDbs(ws, e);
          ws.expanded[db] = true;
          const colls = await loadColls(ws, e, db);
          const c = colls.find((x) => x.name === name);
          ws.tool = null;
          if (c) newTab(ws, db, c);
          say('ok', `Made ${kind === 'view' ? 'the view' : 'the collection'} ${db}.${name}.`);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      if (ws.tool) ws.tool.err = errText(err);
      else if (tab) tab.err = errText(err);
      else say('error', errText(err));
    }
  },
});
