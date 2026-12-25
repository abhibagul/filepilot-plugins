// A saved Redis in a tab: its keys (SCAN, by pattern and type) beside the chosen key's value, edited by its type;
// a console as redis-cli; the server's INFO. Every command goes through FilePilotAPI.net (client.js); what shows is
// drawn with FilePilot's plugin kit (FilePilot 0.9.1): the keys as a long list, dialogs, the console as a log.

import { esc } from '../../../shared/html.js';
import { plural, size } from '../../../shared/format.js';
import { cmd, pipeline, productionOf } from './client.js';
import { connections, where } from './saved.js';
import { isWrite, parseLine, showReply } from './resp.js';
import { STYLE, TYPE_COLOR, typeLabel, typeShort } from './style.js';

const PAGE = 100;
const MAX_EDIT = 512 * 1024;
const TYPES = ['string', 'hash', 'list', 'set', 'zset', 'stream'];

/** A key or value as text to show: itself, or "\x00…" when it is bytes. */
export const label = (k) => (typeof k === 'string' ? k : showReply(k));
const isText = (v) => typeof v === 'string';

/** INFO's text as { section: { name: value } }. */
export function parseInfo(text) {
  const out = {};
  let sec = 'info';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      sec = line.slice(1).trim().toLowerCase();
      out[sec] = out[sec] || {};
      continue;
    }
    const i = line.indexOf(':');
    if (i < 0) continue;
    (out[sec] = out[sec] || {})[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

/** "keys=12,expires=3,avg_ttl=0" → { keys: 12, expires: 3, avg_ttl: 0 } */
export const keyspaceOf = (s) => Object.fromEntries(String(s || '').split(',').map((p) => p.split('=')).map(([k, v]) => [k, Number(v)]));

const REFUSED = new Set(['subscribe', 'psubscribe', 'ssubscribe', 'monitor', 'sync', 'psync', 'quit', 'reset', 'hello', 'blpop', 'brpop', 'brpoplpush', 'blmove', 'blmpop', 'bzpopmin', 'bzpopmax', 'bzmpop', 'wait', 'waitaof']);

/** Why the console does not send a command (it would hold or change the connection), or null. */
export function consoleRefusal(args, readOnly) {
  const c = String(args[0] || '').toLowerCase();
  if (!c) return 'Type a command, e.g. GET user:1';
  if (REFUSED.has(c)) return `${c.toUpperCase()} holds the connection or changes how it talks: run it in redis-cli`;
  if ((c === 'xread' || c === 'xreadgroup') && args.some((a) => String(a).toLowerCase() === 'block')) return 'XREAD with BLOCK holds the connection: leave BLOCK out here';
  if (c === 'client' && /^(reply|kill)$/i.test(String(args[1] || ''))) return `CLIENT ${String(args[1]).toUpperCase()} is not sent from here: run it in redis-cli`;
  if (readOnly && isWrite(args)) return 'This connection is read only: commands that change data are not sent';
  return null;
}

/** "field=value" lines (a stream entry, a hash) → [field, value, …]. */
export function fieldsOf(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const i = raw.indexOf('=');
    if (i <= 0) throw new Error(`Write each field as name=value: “${raw.trim()}”`);
    out.push(raw.slice(0, i).trim(), raw.slice(i + 1));
  }
  if (!out.length) throw new Error('Give at least one field as name=value');
  return out;
}

/** Seconds as "3d 4h", "12m 5s". */
export function ttlText(s) {
  if (s === -1) return 'No expiry';
  if (s < 0) return 'Gone';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, (!d && !h && sec) || (!d && !h && !m) ? `${sec}s` : ''].filter(Boolean).join(' ');
}

// ── Each tab's state, by connection ──

const tabs = new Map();
const wsOf = (id) => {
  if (!tabs.has(id)) tabs.set(id, { db: 0, dbs: null, pattern: '', type: '', keys: null, cursor: '0', total: null, sel: null, key: null, view: 'keys', console: { out: [], line: '', pending: null }, info: null, note: null, adding: null, kview: 'list', ns: new Map() });
  return tabs.get(id);
};
/** A saved connection, production also when the server it goes through is. */
async function entryOf(id) {
  const e = (await connections()).find((x) => x.id === id);
  if (!e) return null;
  return { ...e, production: await productionOf(e).catch(() => !!e.production) };
}

async function loadDbs(e, ws) {
  let n = 16;
  try {
    const r = await cmd(e, ['CONFIG', 'GET', 'databases']);
    if (Array.isArray(r) && Number(r[1]) > 0) n = Number(r[1]);
  } catch {
    // CONFIG is often not allowed (managed Redis): the keyspace says which are in use.
  }
  const ks = parseInfo(await cmd(e, ['INFO', 'keyspace'])).keyspace || {};
  ws.dbs = Array.from({ length: Math.min(n, 256) }, (_, i) => ({ i, keys: keyspaceOf(ks[`db${i}`]).keys || 0 }));
}

/** Scan on from ws.cursor until a page of keys is found or the keyspace ends; each key's type. */
async function scanKeys(e, ws, fresh) {
  if (fresh) {
    ws.keys = [];
    ws.cursor = '0';
    ws.total = await cmd(e, ['DBSIZE'], ws.db);
  }
  const want = ws.keys.length + PAGE;
  let rounds = 0;
  const pattern = ws.pattern.trim() || '*';
  do {
    const args = ['SCAN', ws.cursor, 'MATCH', pattern, 'COUNT', '1000'];
    if (ws.type && ws.type !== 'ReJSON-RL') args.push('TYPE', ws.type);
    let r;
    try {
      r = await cmd(e, args, ws.db);
    } catch (err) {
      // Redis before 6 has no SCAN … TYPE: scan everything and keep that type below.
      if (!/syntax/i.test(String(err.message)) || args.length === 6) throw err;
      r = await cmd(e, args.slice(0, 6), ws.db);
    }
    ws.cursor = String(r[0]);
    const found = r[1] || [];
    if (found.length) {
      const types = await pipeline(e, found.map((k) => ['TYPE', k]), ws.db);
      found.forEach((k, i) => {
        const t = types[i] instanceof Error ? '?' : String(types[i]);
        if (!ws.type || t === ws.type) ws.keys.push({ name: k, type: t });
      });
    }
    rounds++;
  } while (ws.cursor !== '0' && ws.keys.length < want && rounds < 50);
}

/** The chosen key: its type, TTL, size and the first page of what it holds. */
async function loadKey(e, ws, name, start = 0) {
  const [type, ttl, mem] = await pipeline(e, [['TYPE', name], ['TTL', name], ['MEMORY', 'USAGE', name]], ws.db);
  const k = { name, type: String(type), ttl: Number(ttl), memory: mem instanceof Error ? null : mem, start, items: [], cursor: '0', count: 0, editing: null };
  ws.key = k;
  if (k.type === 'none') {
    ws.key = null;
    ws.note = { kind: 'warn', text: `${label(name)} is not there anymore (it expired or was deleted)` };
    return;
  }
  const run = (args) => cmd(e, args, ws.db);
  switch (k.type) {
    case 'string': {
      k.count = await run(['STRLEN', name]);
      k.value = k.count > MAX_EDIT ? await run(['GETRANGE', name, '0', String(64 * 1024 - 1)]) : await run(['GET', name]);
      k.text = isText(k.value) ? k.value : showReply(k.value);
      k.json = isText(k.value) && /^\s*[[{]/.test(k.value) && (() => { try { JSON.parse(k.value); return true; } catch { return false; } })();
      break;
    }
    case 'hash':
      k.count = await run(['HLEN', name]);
      await moreItems(e, ws, k);
      break;
    case 'set':
      k.count = await run(['SCARD', name]);
      await moreItems(e, ws, k);
      break;
    case 'list': {
      k.count = await run(['LLEN', name]);
      const r = await run(['LRANGE', name, String(start), String(start + PAGE - 1)]);
      k.items = r.map((v, i) => ({ index: start + i, value: v }));
      break;
    }
    case 'zset': {
      k.count = await run(['ZCARD', name]);
      const r = await run(['ZRANGE', name, String(start), String(start + PAGE - 1), 'WITHSCORES']);
      for (let i = 0; i < r.length; i += 2) k.items.push({ index: start + i / 2, member: r[i], score: r[i + 1] });
      break;
    }
    case 'stream': {
      k.count = await run(['XLEN', name]);
      const r = await run(['XREVRANGE', name, '+', '-', 'COUNT', String(PAGE)]);
      k.items = r.map(([id, f]) => ({ id, fields: f || [] }));
      break;
    }
    default:
      k.other = true;
  }
}

/** The next page of a hash's fields or a set's members (HSCAN, SSCAN). */
async function moreItems(e, ws, k) {
  const want = k.items.length + PAGE;
  let rounds = 0;
  do {
    const r = await cmd(e, [k.type === 'hash' ? 'HSCAN' : 'SSCAN', k.name, k.cursor, 'COUNT', '500'], ws.db);
    k.cursor = String(r[0]);
    const got = r[1] || [];
    if (k.type === 'hash') for (let i = 0; i < got.length; i += 2) k.items.push({ field: got[i], value: got[i + 1] });
    else for (const m of got) k.items.push({ member: m });
    rounds++;
  } while (k.cursor !== '0' && k.items.length < want && rounds < 50);
}

/** Commands run together, all or none (MULTI … EXEC). */
async function atomic(e, ws, list) {
  const r = await pipeline(e, [['MULTI'], ...list, ['EXEC']], ws.db);
  const bad = r.find((x) => x instanceof Error);
  if (bad) throw bad;
  const exec = r[r.length - 1];
  if (!Array.isArray(exec)) throw new Error('Redis did not run the change');
  const failed = exec.find((x) => x instanceof Error);
  if (failed) throw failed;
  return exec;
}

// ── Drawing: FilePilot's plugin kit (a long list, dialogs, a popover, a log, JSON, meters) ──

const ab = (action, html, extra = '') => `<button data-action="${esc(action)}" ${extra}>${html}</button>`;
const ic = (n) => `<i data-icon="${n}"></i>`;
const badge = (t) => `<span class="tb" style="background:${TYPE_COLOR[t] || '#6B7280'}">${esc(typeLabel(t))}</span>`;
/** On production: FilePilot's dialog asks before the change. */
const ask = (e, what) => (e.production ? `data-confirm="${esc(`${what} on ${e.name}? It is marked as production.`)}" data-confirm-label="Change it"` : '');
const can = (e) => !e.readOnly;
const noteOf = (note) => (note ? `<div class="fp-notice ${note.kind === 'error' ? 'error' : note.kind === 'ok' ? 'ok' : 'warn'}">${esc(note.text)}</div>` : '');

/** The keys found, as the kit's long list draws them (only those on screen): a row's id is its place. */
function keyList(ws) {
  const keys = ws.keys || [];
  const sel = ws.key ? keys.findIndex((k) => label(k.name) === label(ws.key.name)) : -1;
  return {
    rows: keys.map((k, i) => ({ id: String(i), label: label(k.name), badge: typeShort(k.type), badgeColor: TYPE_COLOR[k.type] })),
    // One row more while SCAN has more: scrolling near it loads the next page (data-more).
    total: keys.length + (ws.cursor !== '0' ? 1 : 0),
    selected: sel >= 0 ? String(sel) : undefined,
    actions: [{ id: 'key-copy', icon: 'Copy', label: 'Copy the name' }],
  };
}

const SEP = ':';

/**
 * The keys as a tree by namespace (user:1 and user:2 under "user"), as Redis's own tools show them: folders first,
 * then keys, by name. A key's node id is its place in the list (key:<id> as in the list); a namespace's is
 * ns<n>, the same for the tab's life (what is open stays). open: the namespaces above the chosen key.
 */
export function keyTree(ws) {
  const keys = ws.keys || [];
  const idOf = (prefix) => {
    if (!ws.ns.has(prefix)) ws.ns.set(prefix, `ns${ws.ns.size}`);
    return ws.ns.get(prefix);
  };
  const root = { kids: new Map(), leaves: [] };
  const sel = ws.key ? label(ws.key.name) : null;
  let open = [];
  keys.forEach((k, i) => {
    const name = label(k.name);
    const parts = name.split(SEP);
    let at = root;
    let prefix = '';
    const path = [];
    // At most 8 levels; a key ending in ":" stays whole.
    for (let j = 0; j < Math.min(parts.length - 1, 8) && parts.slice(j + 1).join(SEP) !== ''; j++) {
      prefix += parts[j] + SEP;
      if (!at.kids.has(prefix)) at.kids.set(prefix, { id: idOf(prefix), label: `${parts[j]}${SEP}`, kids: new Map(), leaves: [], n: 0 });
      at = at.kids.get(prefix);
      at.n++;
      path.push(at.id);
    }
    at.leaves.push({ id: String(i), label: name.slice(prefix.length), badge: typeShort(k.type), badgeColor: TYPE_COLOR[k.type] });
    if (name === sel) open = path;
  });
  const walk = (at) => [
    ...[...at.kids.values()].sort((a, b) => a.label.localeCompare(b.label)).map((f) => ({ id: f.id, label: f.label, icon: 'Folder', count: f.n.toLocaleString('en'), children: walk(f), actions: [{ id: 'key-copy', icon: 'Copy', label: 'Copy the pattern' }] })),
    ...at.leaves.sort((a, b) => a.label.localeCompare(b.label)),
  ];
  const chosen = sel === null ? -1 : keys.findIndex((k) => label(k.name) === sel);
  return { nodes: walk(root), open, selected: chosen >= 0 ? String(chosen) : '' };
}

/** A namespace node's prefix ("user:"), or null when the id is a key's. */
const prefixOf = (ws, id) => {
  for (const [prefix, nid] of ws.ns) if (nid === id) return prefix;
  return null;
};

function drawSide(e, ws) {
  const dbs = ws.dbs || [{ i: 0, keys: 0 }];
  const keys = ws.keys || [];
  const tree = ws.kview === 'tree' ? keyTree(ws) : null;
  const list = keys.length
    ? `${
        tree
          ? `<fp-tree data-tree="keys" data-action="key" data-folders="toggle" data-row-menu="keymenu" data-lines data-indent="14" selected="${esc(tree.selected)}" data-open="${tree.open.join(',')}" aria-label="Keys"></fp-tree>`
          : '<fp-list data-list="keys" data-action="key" data-more="more" data-row-menu="keymenu" aria-label="Keys"></fp-list>'
      }
      <fp-menu id="keymenu">${ab('key-copy', 'Copy the name', 'data-icon="Copy"')}${can(e) ? `<hr>${ab('key-del', 'Delete…', `data-icon="Trash2" data-confirm="${esc(`Delete this key${e.production ? ` on ${e.name} (production)` : ''}? It cannot be undone.`)}" data-confirm-label="Delete"`)}` : ''}</fp-menu>`
    : `<div class="empty" style="padding:24px 8px"><b>${ws.pattern || ws.type ? 'No keys match' : 'No keys in this database'}</b>${can(e) ? ab('new', `${ic('Plus')} Add a key`, 'class="small"') : ''}</div>`;
  const shown = ws.cursor === '0' ? `${plural(keys.length, 'key')}` : `${keys.length.toLocaleString('en')}+ keys`;
  return `<div class="side" data-resize="keys" data-resize-min="220" data-resize-max="560">
    <div class="top">
      <div class="fp-row"><select name="db" data-action="db" aria-label="Database">${dbs.map((d) => `<option value="${d.i}" ${d.i === ws.db ? 'selected' : ''}>db${d.i}${d.keys ? ` · ${d.keys.toLocaleString('en')}` : ''}</option>`).join('')}</select>
      <select name="ktype" data-action="search" aria-label="Type"><option value="">All types</option>${TYPES.map((t) => `<option value="${t}" ${ws.type === t ? 'selected' : ''}>${esc(typeLabel(t))}</option>`).join('')}</select>
      ${can(e) ? ab('new', ic('Plus'), 'class="icon small" aria-label="Add a key" data-tip="Add a key"') : ''}</div>
      <div class="fp-row"><input name="pattern" value="${esc(ws.pattern)}" placeholder="Pattern, e.g. user:*" data-submit="search" aria-label="Key pattern" style="flex:1">${ab('search', ic('Search'), 'class="icon small" aria-label="Find keys"')}</div>
    </div>
    <div class="klist">${list}</div>
    <div class="foot"><span>${shown}${ws.total !== null ? ` of ${ws.total.toLocaleString('en')}` : ''}</span><span class="fp-spacer" style="flex:1"></span>${ws.cursor !== '0' ? ab('more', 'Load more', 'class="small"') : ''}<fp-segmented name="kview" value="${ws.kview}" data-action="kview" data-size="small" aria-label="Show the keys">list::List,tree::FolderTree</fp-segmented>${ab('refresh', ic('RefreshCw'), 'class="icon small quiet" aria-label="Scan again" data-tip="Scan again"')}</div>
  </div>`;
}

function drawKey(e, ws, note) {
  const k = ws.key;
  if (!k) return `<div class="empty"><b>Choose a key</b><span>Its value shows here, to read or change. Find keys by pattern (user:*) and type on the left; right-click a key for more.</span></div>`;
  const ro = !can(e);
  const head = `<div class="head">${badge(k.type)}<h2>${esc(label(k.name))}</h2><span style="flex:1"></span>
    ${ab('reload-key', ic('RefreshCw'), 'class="icon small quiet" aria-label="Read it again" data-tip="Read it again"')}
    ${ro ? '' : ab('rename', ic('PencilLine'), 'class="icon small quiet" aria-label="Rename" data-tip="Rename"')}
    ${ro ? '' : ab('del-key', ic('Trash2'), `class="icon small quiet" aria-label="Delete the key" data-confirm="${esc(`Delete ${label(k.name)}${e.production ? ` on ${e.name} (production)` : ''}? It cannot be undone.`)}" data-confirm-label="Delete"`)}</div>`;
  const what = { string: 'bytes', hash: 'fields', list: 'items', set: 'members', zset: 'members', stream: 'entries' }[k.type] || 'items';
  // When it expires: changed in a small form under its button (the kit's popover).
  const ttl = ro
    ? ''
    : `<button class="small quiet" data-popover="ttl" aria-label="Change when it expires">${ic('Timer')} Change</button>
      <fp-popover id="ttl"><label class="fp-field"><span>Expire in (seconds)</span><input name="ttl" value="${k.ttl > 0 ? k.ttl : ''}" placeholder="Empty: never" data-submit="ttl-save" data-pattern="^\\d*$" data-error="A whole number of seconds"></label>
      <div class="fp-row" style="justify-content:flex-end">${ab('ttl-save', 'Set', `class="primary small" ${ask(e, 'Change when this key expires')}`)}</div></fp-popover>`;
  const meta = `<div class="meta"><span>${what === 'bytes' ? 'Length' : 'Size'} <b>${Number(k.count).toLocaleString('en')}</b> ${what}</span>${k.memory !== null ? `<span>Memory <b>${size(k.memory)}</b></span>` : ''}<span>TTL <b>${esc(ttlText(k.ttl))}</b></span>${ttl}</div>`;
  const renaming = k.renaming
    ? `<fp-dialog heading="Rename ${esc(label(k.name))}" open data-close="rename-cancel" data-size="sm">${note}
        <label class="fp-field"><span>New name</span><input name="newname" value="${esc(label(k.name))}" data-submit="rename-save" data-required spellcheck="false"></label>
        <footer>${ab('rename-cancel', 'Cancel', 'class="quiet"')}${ab('rename-save', 'Rename', `class="primary" ${ask(e, 'Rename this key')}`)}</footer></fp-dialog>`
    : '';
  const body = (DRAW[k.type] || drawOther)(e, ws, k, ro);
  return `${head}${meta}${body}${renaming}`;
}

function drawString(e, ws, k, ro) {
  const big = k.count > MAX_EDIT;
  const bytes = !isText(k.value);
  const note = big ? `<div class="fp-notice warn">${ic('TriangleAlert')}<span>${size(k.count)}: the first 64 KB are shown, to read only.</span></div>` : bytes ? `<div class="fp-notice info">${ic('Binary')}<span>Not text: shown as Redis shows bytes, to read only.</span></div>` : '';
  const edit = !(ro || big || bytes);
  // JSON reads as a tree too (the kit's JSON view, with expand, collapse and copy); it is changed as text.
  const views = k.json ? `<fp-segmented name="sview" value="${k.sview === 'tree' ? 'tree' : 'text'}" data-action="sview" data-size="small">text:Text,tree:JSON tree</fp-segmented>` : '';
  if (k.json && k.sview === 'tree') return `${note}${views}<fp-json data-json="value" data-open="2" data-tools></fp-json>`;
  return `${note}${views}<textarea class="val" name="value" ${edit ? '' : 'readonly'} spellcheck="false" aria-label="Value">${esc(k.text)}</textarea>
    ${edit ? `<div class="fp-row">${ab('str-save', 'Save', `class="primary" ${ask(e, 'Save this value')}`)}${k.json ? ab('str-pretty', `${ic('Braces')} Format JSON`, 'class="quiet"') : ''}</div>` : ''}`;
}

function pager(k) {
  if (k.type === 'hash' || k.type === 'set') return k.cursor !== '0' ? `<div>${ab('more-items', `Load ${PAGE} more`, 'class="small"')}</div>` : '';
  if (k.type === 'stream') return k.count > k.items.length ? `<div class="fp-muted fp-small">The newest ${k.items.length} of ${k.count.toLocaleString('en')} entries.</div>` : '';
  if (k.count <= PAGE) return '';
  return `<fp-pager data-action="page" from="${k.start + 1}" to="${Math.min(k.count, k.start + PAGE)}" total="${k.count}" size="${PAGE}"></fp-pager>`;
}

const rowActs = (e, i, ro, what) => (ro ? '' : `${ab(`item-edit:${i}`, ic('Pencil'), 'class="icon small quiet" aria-label="Change"')}${ab(`item-del:${i}`, ic('X'), `class="icon small quiet" aria-label="Remove" data-confirm="${esc(`Remove this ${what}${e.production ? ` on ${e.name} (production)` : ''}?`)}" data-confirm-label="Remove"`)}`);
const cell = (v) => `<td>${esc(label(v))}</td>`;
const editCell = (name, v, area) => (area ? `<td><textarea name="${name}" rows="3" spellcheck="false">${esc(label(v))}</textarea></td>` : `<td><input name="${name}" value="${esc(label(v))}" spellcheck="false"></td>`);
const saveActs = (e) => `<td class="act">${ab('item-save', ic('Check'), `class="icon small primary" aria-label="Save" ${ask(e, 'Save this change')}`)}${ab('item-cancel', ic('X'), 'class="icon small quiet" aria-label="Cancel"')}</td>`;

function drawItems(e, ws, k, ro) {
  const ed = k.editing;
  const add = ro ? '' : drawItemAdd(e, k);
  let head;
  let rows;
  if (k.type === 'hash') {
    head = '<th>Field</th><th>Value</th><th></th>';
    rows = k.items.map((x, i) => (ed && ed.i === i ? `<tr>${editCell('ed_field', x.field)}${editCell('ed_value', x.value, true)}${saveActs(e)}</tr>` : `<tr>${cell(x.field)}${cell(x.value)}<td class="act">${rowActs(e, i, ro || !isText(x.field) || !isText(x.value), 'field')}</td></tr>`));
  } else if (k.type === 'list') {
    head = '<th>#</th><th>Item</th><th></th>';
    rows = k.items.map((x, i) => (ed && ed.i === i ? `<tr><td class="n">${x.index}</td>${editCell('ed_value', x.value, true)}${saveActs(e)}</tr>` : `<tr><td class="n">${x.index}</td>${cell(x.value)}<td class="act">${rowActs(e, i, ro || !isText(x.value), 'item')}</td></tr>`));
  } else if (k.type === 'set') {
    head = '<th>Member</th><th></th>';
    rows = k.items.map((x, i) => `<tr>${cell(x.member)}<td class="act">${ro ? '' : ab(`item-del:${i}`, ic('X'), `class="icon small quiet" aria-label="Remove" data-confirm="${esc(`Remove this member${e.production ? ` on ${e.name} (production)` : ''}?`)}" data-confirm-label="Remove"`)}</td></tr>`);
  } else if (k.type === 'zset') {
    head = '<th>#</th><th>Score</th><th>Member</th><th></th>';
    rows = k.items.map((x, i) => (ed && ed.i === i ? `<tr><td class="n">${x.index}</td>${editCell('ed_score', x.score)}${editCell('ed_value', x.member)}${saveActs(e)}</tr>` : `<tr><td class="n">${x.index}</td><td style="width:1%;white-space:nowrap">${esc(label(x.score))}</td>${cell(x.member)}<td class="act">${rowActs(e, i, ro || !isText(x.member), 'member')}</td></tr>`));
  } else {
    head = '<th>ID</th><th>Fields</th><th></th>';
    rows = k.items.map((x, i) => `<tr><td style="width:1%;white-space:nowrap">${esc(label(x.id))}</td><td>${x.fields.map((f, j) => (j % 2 ? `${esc(label(f))}<br>` : `<b>${esc(label(f))}</b> = `)).join('')}</td><td class="act">${ro ? '' : ab(`item-del:${i}`, ic('X'), `class="icon small quiet" aria-label="Delete the entry" data-confirm="${esc(`Delete entry ${label(x.id)}${e.production ? ` on ${e.name} (production)` : ''}?`)}" data-confirm-label="Delete"`)}</td></tr>`);
  }
  const table = k.items.length ? `<div class="fp-table-box"><table class="items"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<div class="fp-muted">Empty.</div>';
  return `${add}${table}${pager(k)}`;
}

function drawItemAdd(e, k) {
  const f = (name, lbl, ph, grow = 1) => `<div class="fp-field" style="flex:${grow} 1 120px"><label>${lbl}</label><input name="${name}" placeholder="${esc(ph)}" spellcheck="false"></div>`;
  const parts = {
    hash: [f('add_field', 'Field', 'email'), f('add_value', 'Value', 'ada@example.com', 2)],
    list: [f('add_value', 'Item', 'a value', 2), `<div class="fp-field" style="flex:0 0 auto"><label>At</label><fp-segmented name="add_end" value="right">right:The end,left:The start</fp-segmented></div>`],
    set: [f('add_value', 'Member', 'a member', 2)],
    zset: [f('add_score', 'Score', '1', 0), f('add_value', 'Member', 'a member', 2)],
    stream: [`<div class="fp-field" style="flex:2 1 200px"><label>Fields</label><textarea name="add_value" rows="2" placeholder="event=signup&#10;user=42" spellcheck="false"></textarea></div>`],
  }[k.type];
  if (!parts) return '';
  return `<details><summary>${k.type === 'stream' ? 'Add an entry' : `Add ${k.type === 'hash' ? 'a field' : k.type === 'list' ? 'an item' : 'a member'}`}</summary><div class="fp-row" style="align-items:flex-end;margin-top:8px">${parts.join('')}${ab('item-add', 'Add', `class="primary" ${ask(e, 'Add this')}`)}</div></details>`;
}

const drawOther = (e, ws, k) => `<div class="fp-notice info">${ic('Info')}<span>${esc(typeLabel(k.type))} is a module's type: use the console for it (e.g. JSON.GET ${esc(label(k.name))}).</span></div>`;

const DRAW = { string: drawString, hash: drawItems, list: drawItems, set: drawItems, zset: drawItems, stream: drawItems };

/** A new key, in a dialog over the tab. */
function drawAdd(e, ws, note) {
  const a = ws.adding;
  const t = a.type || 'string';
  const box = (lbl, ph, hint) => `<label class="fp-field"><span>${lbl}</span><textarea class="val" name="n_value" style="min-height:140px" placeholder="${esc(ph)}" spellcheck="false">${esc(a.value || '')}</textarea>${hint ? `<small class="fp-hint">${hint}</small>` : ''}</label>`;
  const val = {
    string: box('Value', '', ''),
    hash: box('Fields', 'name=Ada\nemail=ada@example.com', 'One field a line: name=value'),
    list: box('Items', 'first\nsecond', 'One item a line'),
    set: box('Members', 'red\ngreen', 'One member a line'),
    zset: box('Members', '10 ada\n7 grace', 'One a line: the score, a space, the member'),
    stream: box('First entry', 'event=signup\nuser=42', 'One field a line: name=value'),
  }[t];
  return `<fp-dialog heading="New key in db${ws.db}" open data-close="add-cancel" data-size="lg">${note}
      <div class="fp-row" style="align-items:flex-end;flex-wrap:nowrap">
        <label class="fp-field" style="flex:2 1 200px"><span>Key</span><input name="n_name" value="${esc(a.name || '')}" placeholder="user:1001" data-required spellcheck="false"></label>
        <label class="fp-field" style="flex:1 1 120px"><span>Type</span><select name="n_type" data-action="add-type">${TYPES.map((x) => `<option value="${x}" ${x === t ? 'selected' : ''}>${esc(typeLabel(x))}</option>`).join('')}</select></label>
        <label class="fp-field" style="flex:1 1 120px"><span>Expire in (seconds)</span><input name="n_ttl" value="${esc(a.ttl || '')}" placeholder="Empty: never" data-pattern="^\\d*$" data-error="A whole number of seconds"></label>
      </div>
      ${val}
      <footer>${ab('add-cancel', 'Cancel', 'class="quiet"')}${ab('add-save', 'Add the key', `class="primary" ${ask(e, 'Add this key')}`)}</footer>
    </fp-dialog>`;
}

/** The console's lines, for the kit's log: each command, then its answer (errors stand out; find and Errors only above). */
function consoleLines(ws) {
  return ws.console.out.flatMap((x) => [{ text: `db${x.db}> ${x.line}`, level: 'info' }, x.error ? { text: x.text, level: 'error' } : { text: x.text }]);
}

function drawConsole(e, ws) {
  const c = ws.console;
  const out = c.out.length
    ? '<fp-log data-log="console" data-tools aria-label="Answers"></fp-log>'
    : `<div class="out fp-muted">Commands as in redis-cli, e.g. HGETALL user:1 or SCAN 0 MATCH session:* COUNT 100. Quote words with spaces: SET greeting "hello world".${e.readOnly ? ' This connection is read only: commands that change data are not sent.' : ''}</div>`;
  const pending = c.pending ? `<div class="fp-notice warn">${ic('TriangleAlert')}<span>${esc(c.pending)} changes data on ${esc(e.name)}, a production connection.</span>${ab('run-production', 'Run it', `class="danger small" data-confirm="${esc(`Run ${c.pending} on ${e.name} (production)?`)}" data-confirm-label="Run it"`)}${ab('run-cancel', 'Cancel', 'class="quiet small"')}</div>` : '';
  return `${out}${pending}
    <div class="cline"><input name="line" value="${esc(c.line)}" placeholder="db${ws.db}> GET key" data-submit="run" data-autofocus spellcheck="false" aria-label="Command">${ab('run', `${ic('Play')} Run`, 'class="primary"')}${c.out.length ? ab('console-clear', ic('Eraser'), 'class="icon quiet" aria-label="Clear" data-tip="Clear"') : ''}</div>`;
}

function drawServer(e, ws) {
  const info = ws.info;
  if (!info) return '<fp-skeleton lines="6"></fp-skeleton>';
  const s = info.server || {};
  const m = info.memory || {};
  const st = info.stats || {};
  const cl = info.clients || {};
  const hits = Number(st.keyspace_hits || 0);
  const misses = Number(st.keyspace_misses || 0);
  const days = Math.floor(Number(s.uptime_in_seconds || 0) / 86400);
  const stat = (v, l) => `<div class="fp-stat"><span class="fp-stat-value">${esc(v)}</span><span class="fp-stat-label">${esc(l)}</span></div>`;
  const stats = [
    stat(`${s.valkey_version ? 'Valkey' : 'Redis'} ${s.valkey_version || s.redis_version || '?'}`, `${s.redis_mode || 'standalone'}${s.os ? ` · ${String(s.os).split(' ')[0]}` : ''}`),
    stat(days ? `${days} days` : ttlText(Number(s.uptime_in_seconds || 0)), 'Up for'),
    stat(m.used_memory_human || '?', 'Memory used'),
    stat(cl.connected_clients || '0', 'Clients connected'),
    stat(st.instantaneous_ops_per_sec || '0', 'Commands a second'),
  ].join('');
  // Memory against its limit, and how often reads find their key: the kit's meters.
  const mb = (b) => Math.round((Number(b) / 1048576) * 10) / 10;
  const used = Number(m.used_memory || 0);
  const max = Number(m.maxmemory || 0);
  const meters = [
    max ? `<fp-meter value="${mb(used)}" max="${mb(max)}" unit="MB" tone="${used / max > 0.9 ? 'error' : used / max > 0.75 ? 'warn' : 'brand'}">Memory (${esc(m.maxmemory_policy || 'noeviction')} when full)</fp-meter>` : '',
    hits + misses ? `<fp-meter value="${Math.round((hits / (hits + misses)) * 100)}" max="100" unit="%" tone="ok">Reads that found their key (hits)</fp-meter>` : '',
  ].filter(Boolean).join('');
  const ks = Object.entries(info.keyspace || {}).map(([db, v]) => ({ db, ...keyspaceOf(v) }));
  const keyspace = ks.length ? `<div class="fp-table-box"><table class="items"><thead><tr><th>Database</th><th>Keys</th><th>With an expiry</th></tr></thead><tbody>${ks.map((x) => `<tr><td>${esc(x.db)}</td><td>${(x.keys || 0).toLocaleString('en')}</td><td>${(x.expires || 0).toLocaleString('en')}</td></tr>`).join('')}</tbody></table></div>` : '';
  const slow = (ws.slowlog || []).length
    ? `<details><summary>Slow commands (${ws.slowlog.length})</summary><div class="fp-table-box" style="margin-top:8px"><table class="items"><thead><tr><th>When</th><th>Took</th><th>Command</th></tr></thead><tbody>${ws.slowlog.map((x) => `<tr><td style="white-space:nowrap">${esc(new Date(Number(x[1]) * 1000).toLocaleString())}</td><td style="white-space:nowrap">${(Number(x[2]) / 1000).toFixed(1)} ms</td><td>${esc((x[3] || []).map(label).join(' '))}</td></tr>`).join('')}</tbody></table></div></details>`
    : '';
  const sections = Object.entries(info)
    .filter(([k]) => k !== 'keyspace')
    .map(([k, v]) => `<details><summary>${esc(k[0].toUpperCase() + k.slice(1))}</summary><dl class="fp-props" style="margin-top:6px">${Object.entries(v).map(([n, x]) => `<dt>${esc(n)}</dt><dd>${esc(x)}</dd>`).join('')}</dl></details>`)
    .join('');
  return `<div class="fp-row" style="justify-content:flex-end">${ab('server-refresh', `${ic('RefreshCw')} Read again`, 'class="small"')}</div><div class="tiles">${stats}</div>${meters ? `<div class="fp-card fp-stack">${meters}</div>` : ''}${keyspace}${slow}${sections}`;
}

FilePilotAPI.registerPanel('browser', {
  title: 'Redis',
  icon: 'Zap',
  async render(ctx) {
    const id = ctx && ctx.state && ctx.state.conn;
    const e = await entryOf(id);
    if (!e) return `${STYLE}<div class="fp-fill"><div class="rx"><div class="empty"><b>This connection is no longer saved</b>Open it again from the Redis panel.</div></div></div>`;
    const ws = wsOf(id);
    let error = null;
    try {
      if (!ws.dbs) await loadDbs(e, ws);
      if (!ws.keys) await scanKeys(e, ws, true);
      if (ws.view === 'server' && !ws.info) {
        ws.info = parseInfo(await cmd(e, ['INFO', 'everything']).catch(() => cmd(e, ['INFO'])));
        ws.slowlog = await cmd(e, ['SLOWLOG', 'GET', '10']).catch(() => []);
      }
    } catch (err) {
      error = String(err.message || err);
    }
    if (error && !ws.keys) {
      return `${STYLE}<div class="fp-fill"><div class="rx"><div class="empty"><b>Could not reach ${esc(e.name)}</b><span>${esc(error)}</span>${ab('retry', 'Try again', 'class="primary"')}</div></div></div>`;
    }
    // A message shows in the dialog that is open, else above the view.
    const note = noteOf(ws.note || (error ? { kind: 'error', text: error } : null));
    const inDialog = ws.view === 'keys' && (ws.adding || (ws.key && ws.key.renaming));
    const view = ws.view === 'console' ? drawConsole(e, ws) : ws.view === 'server' ? drawServer(e, ws) : drawKey(e, ws, inDialog ? note : '');
    const adding = ws.adding ? drawAdd(e, ws, note) : '';
    const serverName = e.via ? ((await FilePilotAPI.net.servers().catch(() => [])).find((x) => x.id === e.via) || {}).name : null;
    const tab = (v, t) => `<button data-action="view:${v}" aria-selected="${ws.view === v}">${t}</button>`;
    const flags = `${e.production ? '<span class="fp-badge warn">Production</span>' : ''}${e.readOnly ? '<span class="fp-badge info">Read only</span>' : ''}`;
    const k = ws.key;
    return {
      html: `${STYLE}<div class="fp-fill"><div class="rx">${drawSide(e, ws)}<div class="main">
      <div class="bar"><span class="who"><span class="dot"></span><span class="fp-truncate">${esc(e.name)}</span><span class="fp-muted fp-small fp-truncate" style="font-weight:400">${esc(where(e, serverName))}</span>${flags}</span>
      <div class="fp-tabs" role="tablist">${tab('keys', 'Keys')}${tab('console', 'Console')}${tab('server', 'Server')}</div></div>
      <div class="body">${inDialog ? '' : note}${view}</div></div></div>${adding}</div>`,
      lists: ws.keys && ws.keys.length && ws.kview !== 'tree' ? { keys: keyList(ws) } : undefined,
      trees: ws.keys && ws.keys.length && ws.kview === 'tree' ? { keys: { nodes: keyTree(ws).nodes, actions: [{ id: 'key-copy', icon: 'Copy', label: 'Copy the name' }] } } : undefined,
      logs: ws.view === 'console' && ws.console.out.length ? { console: { lines: consoleLines(ws), follow: true } } : undefined,
      json: ws.view === 'keys' && k && k.json && k.sview === 'tree' ? { value: JSON.parse(k.value) } : undefined,
    };
  },

  async onAction(action, values, ctx) {
    const id = ctx && ctx.state && ctx.state.conn;
    const e = await entryOf(id);
    if (!e) return;
    const ws = wsOf(id);
    ws.note = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    const k = ws.key;
    const run = (args) => cmd(e, args, ws.db);
    const say = (text) => (ws.note = { kind: 'ok', text });
    const mustWrite = () => {
      if (e.readOnly) throw new Error('This connection is read only');
    };
    if (typeof values.line === 'string') ws.console.line = values.line;
    if (typeof values.pattern === 'string') ws.pattern = values.pattern;
    if (ws.adding) Object.assign(ws.adding, { name: values.n_name ?? ws.adding.name, value: values.n_value ?? ws.adding.value, ttl: values.n_ttl ?? ws.adding.ttl });
    try {
      switch (verb) {
        case 'retry':
          ws.dbs = null;
          ws.keys = null;
          break;
        case 'view':
          ws.view = arg;
          if (arg === 'server') ws.info = null;
          break;
        case 'db':
          ws.db = Number(values.db) || 0;
          ws.type = String(values.ktype ?? ws.type);
          ws.key = null;
          ws.adding = null;
          await scanKeys(e, ws, true);
          break;
        case 'search':
          ws.type = String(values.ktype ?? ws.type);
          await scanKeys(e, ws, true);
          break;
        case 'more':
          await scanKeys(e, ws, false);
          break;
        case 'refresh':
          await loadDbs(e, ws);
          await scanKeys(e, ws, true);
          if (k) await loadKey(e, ws, k.name, k.start);
          break;
        case 'key': {
          const x = (ws.keys || [])[Number(arg)];
          if (!x) break;
          ws.adding = null;
          ws.view = 'keys';
          await loadKey(e, ws, x.name);
          break;
        }
        case 'reload-key':
          if (k) await loadKey(e, ws, k.name, k.start);
          break;
        case 'page': {
          if (!k) break;
          const n = Number(arg);
          await loadKey(e, ws, k.name, Math.max(0, n > 0 ? (n - 1) * PAGE : k.start + (arg === 'next' ? PAGE : -PAGE)));
          break;
        }
        // A key's row: its button, or its right-click menu (values.context: the row, its place in the list).
        case 'key-copy': {
          // A namespace: its pattern (user:*), for the search box or a workflow block.
          const prefix = prefixOf(ws, arg || values.context);
          if (prefix !== null) {
            await FilePilotAPI.ui.copy(`${prefix}*`);
            return { toast: { text: `Copied ${prefix}*`, tone: 'ok' } };
          }
          const x = (ws.keys || [])[Number(arg || values.context)];
          if (!x) break;
          await FilePilotAPI.ui.copy(label(x.name));
          return { toast: { text: `Copied ${label(x.name)}`, tone: 'ok' } };
        }
        case 'key-del': {
          mustWrite();
          const prefix = prefixOf(ws, values.context);
          if (prefix !== null) {
            ws.note = { kind: 'warn', text: `Keys are deleted one at a time here. For every key under ${prefix}, use the workflow block “Redis: delete keys matching” with ${prefix}*.` };
            break;
          }
          const x = (ws.keys || [])[Number(values.context)];
          if (!x) break;
          await run(['UNLINK', x.name]).catch(() => run(['DEL', x.name]));
          ws.keys = (ws.keys || []).filter((y) => label(y.name) !== label(x.name));
          if (ws.total) ws.total--;
          if (k && label(k.name) === label(x.name)) ws.key = null;
          say(`Deleted ${label(x.name)}`);
          break;
        }
        case 'kview':
          ws.kview = values.kview === 'tree' ? 'tree' : 'list';
          break;
        case 'sview':
          if (k) k.sview = values.sview === 'tree' ? 'tree' : 'text';
          break;
        case 'more-items':
          if (k) await moreItems(e, ws, k);
          break;

        // ── Changes to the chosen key ──
        case 'str-save': {
          mustWrite();
          const v = String(values.value ?? '');
          try {
            await run(['SET', k.name, v, 'KEEPTTL']);
          } catch (err) {
            // Redis before 6: set it and put its expiry back.
            if (!/syntax/i.test(String(err.message))) throw err;
            const pttl = await run(['PTTL', k.name]);
            await run(['SET', k.name, v]);
            if (pttl > 0) await run(['PEXPIRE', k.name, String(pttl)]);
          }
          await loadKey(e, ws, k.name);
          say('Saved');
          break;
        }
        case 'str-pretty':
          k.text = JSON.stringify(JSON.parse(String(values.value ?? k.text)), null, 2);
          k.value = k.text;
          break;
        case 'ttl-save': {
          mustWrite();
          const t = String(values.ttl ?? '').trim();
          if (!t || t === '-1') await run(['PERSIST', k.name]);
          else if (!(Number(t) > 0)) throw new Error('Give the seconds until it expires (a whole number), or leave it empty');
          else await run(['EXPIRE', k.name, String(Math.floor(Number(t)))]);
          await loadKey(e, ws, k.name, k.start);
          say(t && t !== '-1' ? `Expires in ${ttlText(Math.floor(Number(t)))}` : 'It no longer expires');
          break;
        }
        case 'rename':
          k.renaming = true;
          break;
        case 'rename-cancel':
          k.renaming = false;
          break;
        case 'rename-save': {
          mustWrite();
          const to = String(values.newname || '');
          if (!to) throw new Error('Give the new name');
          if (to === label(k.name)) {
            k.renaming = false;
            break;
          }
          if (!(await run(['RENAMENX', k.name, to]))) throw new Error(`${to} is already there: delete it first, or choose another name`);
          await scanKeys(e, ws, true);
          await loadKey(e, ws, to);
          say(`Renamed to ${to}`);
          break;
        }
        case 'del-key': {
          mustWrite();
          await run(['UNLINK', k.name]).catch(() => run(['DEL', k.name]));
          ws.keys = (ws.keys || []).filter((x) => label(x.name) !== label(k.name));
          if (ws.total) ws.total--;
          ws.key = null;
          say(`Deleted ${label(k.name)}`);
          break;
        }
        case 'item-edit':
          k.editing = { i: Number(arg) };
          break;
        case 'item-cancel':
          k.editing = null;
          break;
        case 'item-save': {
          mustWrite();
          const x = k.items[k.editing.i];
          const v = String(values.ed_value ?? '');
          if (k.type === 'hash') {
            const f = String(values.ed_field ?? x.field);
            if (!f) throw new Error('Give the field a name');
            if (f === x.field) await run(['HSET', k.name, f, v]);
            else await atomic(e, ws, [['HDEL', k.name, x.field], ['HSET', k.name, f, v]]);
          } else if (k.type === 'list') {
            await run(['LSET', k.name, String(x.index), v]);
          } else if (k.type === 'zset') {
            const s = String(values.ed_score ?? x.score).trim();
            if (!Number.isFinite(Number(s)) && !/^[+-]?inf$/i.test(s)) throw new Error('The score is a number');
            if (v === x.member) await run(['ZADD', k.name, s, v]);
            else await atomic(e, ws, [['ZREM', k.name, x.member], ['ZADD', k.name, s, v]]);
          }
          await loadKey(e, ws, k.name, k.start);
          say('Saved');
          break;
        }
        case 'item-del': {
          mustWrite();
          const x = k.items[Number(arg)];
          if (!x) break;
          if (k.type === 'hash') await run(['HDEL', k.name, x.field]);
          else if (k.type === 'set') await run(['SREM', k.name, x.member]);
          else if (k.type === 'zset') await run(['ZREM', k.name, x.member]);
          else if (k.type === 'stream') await run(['XDEL', k.name, x.id]);
          else if (k.type === 'list') {
            // A list's item by its place: marked, then that mark removed, together.
            const mark = `__filepilot_removed_${Date.now()}_${Math.random().toString(36).slice(2)}`;
            await atomic(e, ws, [['LSET', k.name, String(x.index), mark], ['LREM', k.name, '1', mark]]);
          }
          await loadKey(e, ws, k.name, k.start);
          if (!ws.key) {
            ws.keys = (ws.keys || []).filter((y) => label(y.name) !== label(k.name));
            ws.note = { kind: 'ok', text: `That was the last one: ${label(k.name)} is gone` };
          } else say('Removed');
          break;
        }
        case 'item-add': {
          mustWrite();
          const v = String(values.add_value ?? '');
          if (k.type === 'hash') {
            const f = String(values.add_field || '');
            if (!f) throw new Error('Give the field a name');
            await run(['HSET', k.name, f, v]);
          } else if (k.type === 'list') await run([values.add_end === 'left' ? 'LPUSH' : 'RPUSH', k.name, v]);
          else if (k.type === 'set') {
            if (!(await run(['SADD', k.name, v]))) throw new Error('That member is already there');
          } else if (k.type === 'zset') {
            const s = String(values.add_score || '').trim();
            if (!s || !Number.isFinite(Number(s))) throw new Error('Give the score (a number)');
            await run(['ZADD', k.name, s, v]);
          } else if (k.type === 'stream') await run(['XADD', k.name, '*', ...fieldsOf(v)]);
          await loadKey(e, ws, k.name, k.start);
          say('Added');
          break;
        }

        // ── A new key ──
        case 'new':
          mustWrite();
          ws.view = 'keys';
          ws.adding = { type: 'string', name: '', value: '', ttl: '' };
          break;
        case 'add-type':
          ws.adding.type = String(values.n_type || 'string');
          break;
        case 'add-cancel':
          ws.adding = null;
          break;
        case 'add-save': {
          mustWrite();
          const a = ws.adding;
          a.type = String(values.n_type || a.type);
          const name = String(a.name || '');
          if (!name) throw new Error('Give the key a name');
          if (await run(['EXISTS', name])) throw new Error(`${name} is already there`);
          const ttl = String(a.ttl || '').trim();
          if (ttl && !(Number(ttl) > 0)) throw new Error('Give the seconds until it expires, or leave it empty');
          const lines = String(a.value || '').split(/\r?\n/).filter((l) => l !== '');
          let make;
          if (a.type === 'string') make = ['SET', name, String(a.value || '')];
          else if (a.type === 'hash') make = ['HSET', name, ...fieldsOf(a.value)];
          else if (a.type === 'stream') make = ['XADD', name, '*', ...fieldsOf(a.value)];
          else {
            if (!lines.length) throw new Error('Give at least one line');
            if (a.type === 'list') make = ['RPUSH', name, ...lines];
            else if (a.type === 'set') make = ['SADD', name, ...lines];
            else
              make = ['ZADD', name, ...lines.flatMap((l) => {
                const m = /^\s*(\S+)\s+(.*)$/.exec(l);
                if (!m || !Number.isFinite(Number(m[1]))) throw new Error(`Write each member as its score, a space, the member: “${l}”`);
                return [m[1], m[2]];
              })];
          }
          await atomic(e, ws, ttl ? [make, ['EXPIRE', name, String(Math.floor(Number(ttl)))]] : [make]);
          ws.adding = null;
          await scanKeys(e, ws, true);
          await loadKey(e, ws, name);
          say(`Added ${name}`);
          break;
        }

        // ── Console ──
        case 'run':
        case 'run-production': {
          const line = verb === 'run-production' ? ws.console.pending : String(values.line ?? ws.console.line).trim();
          ws.console.pending = null;
          if (!line) break;
          const args = parseLine(line);
          const why = consoleRefusal(args, e.readOnly);
          if (why) {
            ws.console.out.push({ db: ws.db, line, text: why, error: true });
            break;
          }
          if (String(args[0]).toLowerCase() === 'select') {
            ws.db = Number(args[1]) || 0;
            ws.key = null;
            await scanKeys(e, ws, true);
            ws.console.out.push({ db: ws.db, line, text: 'OK' });
            ws.console.line = '';
            break;
          }
          if (e.production && isWrite(args) && verb !== 'run-production') {
            ws.console.pending = line;
            break;
          }
          try {
            const r = await run(args);
            ws.console.out.push({ db: ws.db, line, text: showReply(r) });
          } catch (err) {
            ws.console.out.push({ db: ws.db, line, text: `(error) ${err.message}`, error: true });
          }
          ws.console.out = ws.console.out.slice(-50);
          ws.console.line = '';
          if (isWrite(args)) ws.keys = null;
          break;
        }
        case 'run-cancel':
          ws.console.pending = null;
          break;
        case 'console-clear':
          ws.console.out = [];
          break;
        case 'server-refresh':
          ws.info = null;
          break;
      }
    } catch (err) {
      ws.note = { kind: 'error', text: String((err && err.message) || err) };
    }
  },
});
