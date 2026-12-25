// WordPress helper: built by scripts/bundle.mjs from plugins/wordpress/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── shared/errors.js (errorText, isStop, notStopped) ──────────────────────────

// Errors as people read them.

/** The message of an error (or of whatever was thrown). */
const errorText = (e) => String((e && e.message) || e);

/** Whether a run ended because the person pressed Stop (FilePilot's "Stopped…" error). */
const isStop = (e) => /^Stopped/.test(errorText(e));

/** In a catch: let Stop through (the run ends), and go on after any other error. */
const notStopped = (e) => {
  if (isStop(e)) throw e;
};

// ── plugins/wordpress/src/site.js ─────────────────────────────────────────────

// The site: finding its root from a file, reading wp-config.php.

const name = (p) => String(p).replace(/[/\\]+$/, '').split(/[/\\]/).pop();
const sepOf = (p) => (String(p).includes('/') || !String(p).includes('\\') ? '/' : '\\');
const join = (dir, ...parts) => [String(dir).replace(/[/\\]+$/, ''), ...parts].join(sepOf(dir));
const parentOf = (p) => {
  const s = String(p).replace(/[/\\]+$/, '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i > 0 ? s.slice(0, i) : i === 0 ? '/' : s;
};
const today = () => new Date().toISOString().slice(0, 10);
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const https = (url) => (url && /^https:\/\//.test(url) ? url : null);

// ── The site ────────────────────────────────────────────────────────────

/** A path as one shell word: '…' with any ' inside escaped; ~/ stays the home folder. */
function quote(s) {
  const t = String(s);
  if (t.startsWith('~/')) return `"$HOME"/${quote(t.slice(2))}`;
  return `'${t.replace(/'/g, `'\\''`)}'`;
}

/** The site's folder from what was right-clicked: the folder itself, or the one around wp-config.php, wp-content, wp-admin or wp-includes. */
function rootOf(file) {
  if (!file.isDir) return parentOf(file.path);
  return ['wp-content', 'wp-admin', 'wp-includes'].includes(name(file.path).toLowerCase()) ? parentOf(file.path) : file.path;
}

/** 1.0's rule, kept for its tests: the folder of a wp-config.php, or the folder. */
const folderOf = (file) => (file.isDir ? file.path : parentOf(file.path) || '/');

const isSite = (entries) => {
  const names = new Set(entries.map((e) => e.name));
  return names.has('wp-includes') && names.has('wp-load.php');
};

/**
 * The WordPress site that was right-clicked: its folder, what is in it and
 * its web address. Says so when the folder is not a WordPress site.
 */
async function siteOf(ctx) {
  if (ctx.files.length !== 1) throw new Error('Choose one WordPress site (its folder)');
  const clicked = ctx.files[0];
  const root = rootOf(clicked);
  const entries = await ctx.list(root);
  if (!isSite(entries)) {
    throw new Error(`${name(root) || root} is not a WordPress site: right-click the folder that has wp-admin, wp-content and wp-config.php in it`);
  }
  // Its web address: of the folder, or of what was clicked inside it.
  let url = clicked.url || null;
  if (url && clicked.path !== root) url = url.replace(/\/[^/]*\/?$/, '');
  url = url ? url.replace(/\/+$/, '') : null;
  return { root, entries, url, label: url ? url.replace(/^https?:\/\//, '') : name(root) };
}

/** wp-config.php: in the site's folder, or (as WordPress allows) the one above it. */
async function readConfig(ctx, site) {
  const here = !site.entries || site.entries.some((e) => e.name === 'wp-config.php');
  const path = here ? join(site.root, 'wp-config.php') : join(parentOf(site.root), 'wp-config.php');
  try {
    return { path, text: await ctx.readText(path) };
  } catch (e) {
    if (isStop(e)) throw e;
    return { path, text: '' };
  }
}

/** A define() from wp-config.php: true, false, a string, or undefined (not set, or commented out). */
function defined(config, key) {
  const re = new RegExp(`^[ \\t]*define\\s*\\(\\s*['"]${key}['"]\\s*,\\s*(true|false|'[^']*'|"[^"]*"|\\d+)\\s*\\)`, 'mi');
  const m = String(config).match(re);
  if (!m) return undefined;
  const v = m[1];
  if (/^true$/i.test(v)) return true;
  if (/^false$/i.test(v)) return false;
  if (/^\d+$/.test(v)) return Number(v) !== 0;
  return v.slice(1, -1);
}

/** A header field of a plugin's main file or a theme's style.css ("Version: 1.2"). */
function header(text, field) {
  const m = String(text).slice(0, 8192).match(new RegExp(`^[ \\t/*#@]*${field}:[ \\t]*(.+)$`, 'mi'));
  return m ? m[1].replace(/\s*\*\/.*$/, '').trim() : '';
}

/** Whether version a is older than b ("6.7.1" < "6.8"). */
function older(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return false;
}

// ── plugins/wordpress/src/maintenance.js ──────────────────────────────────────

// Maintenance mode, the way WordPress does it.

// ── Maintenance mode, the way WordPress does it ──────────────────────────
// WordPress shows its "briefly unavailable" page while .maintenance exists
// and time() - $upgrading < 600 seconds. Setting $upgrading ahead makes it
// last as long as asked, then end by itself; 0 ends it at once.

const FOREVER = 4102444800; // 2100-01-01

function maintenanceText(untilSeconds) {
  if (!untilSeconds) return '<?php $upgrading = 0; // FilePilot: maintenance mode off\n';
  const note = untilSeconds >= FOREVER ? 'until it is turned off' : `until ${new Date(untilSeconds * 1000).toISOString()}`;
  return `<?php $upgrading = ${untilSeconds - 600}; // FilePilot: maintenance mode ${note}\n`;
}

/** When maintenance mode ends (seconds), from .maintenance's text; 0 when it is off. */
function maintenanceUntil(text, nowSeconds = Date.now() / 1000) {
  const m = String(text || '').match(/\$upgrading\s*=\s*(\d+)/);
  if (!m) return 0;
  const until = Number(m[1]) + 600;
  return until > nowSeconds ? until : 0;
}

const PAGE_MARK = "Made by FilePilot's WordPress helper";

/** The page visitors see instead of WordPress's plain one (wp-content/maintenance.php). */
function maintenancePage(message) {
  const safe = String(message).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);
  return `<?php
// ${PAGE_MARK}: shown while the site is in maintenance mode.
http_response_code(503);
header('Retry-After: 600');
header('Content-Type: text/html; charset=utf-8');
?><!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Back soon</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f6f7f7;color:#1d2327}main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}</style>
</head><body><main><h1>Back soon</h1><p>${safe}</p></main></body></html>
`;
}

/** Whether maintenance mode is on. Read even when the listing has no .maintenance: many FTP servers hide dot files. */
async function readMaintenance(ctx, site) {
  try {
    const text = await ctx.readText(join(site.root, '.maintenance'));
    return { until: maintenanceUntil(text), exists: true };
  } catch (e) {
    notStopped(e);
    return { until: 0, exists: false };
  }
}

/** Turns maintenance mode on (for `minutes`; 0: until turned off) or off; when it ends (seconds), 0 for off. */
async function setMaintenance(ctx, root, on, minutes = 30, message = '') {
  const until = !on ? 0 : minutes > 0 ? Math.floor(Date.now() / 1000) + minutes * 60 : FOREVER;
  await ctx.writeFile(join(root, '.maintenance'), maintenanceText(until));
  if (on && message) {
    const page = join(root, 'wp-content', 'maintenance.php');
    let current = '';
    try {
      current = await ctx.readText(page);
    } catch (e) {
      if (isStop(e)) throw e;
    }
    // Never over a page someone else made.
    if (!current || current.includes(PAGE_MARK)) await ctx.writeFile(page, maintenancePage(message));
  }
  return until;
}

// ── plugins/wordpress/src/debug-log.js ────────────────────────────────────────

// PHP errors (debug.log).

const LEVELS = [
  { re: /^PHP (Fatal|Parse|Catchable fatal) error/i, kind: 'Fatal error', status: 'error', rank: 0 },
  { re: /^PHP Warning/i, kind: 'Warning', status: 'warn', rank: 1 },
  { re: /^PHP Notice/i, kind: 'Notice', status: undefined, rank: 2 },
  { re: /^PHP Deprecated/i, kind: 'Deprecated', status: undefined, rank: 3 },
];

/** Where an error comes from: a plugin, a theme, or WordPress. */
function sourceOf(path) {
  const p = String(path).replace(/\\/g, '/');
  const plugin = p.match(/\/wp-content\/(?:mu-)?plugins\/([^/]+)/);
  if (plugin) return `plugin ${plugin[1].replace(/\.php$/, '')}`;
  const theme = p.match(/\/wp-content\/themes\/([^/]+)/);
  if (theme) return `theme ${theme[1]}`;
  if (/\/wp-(includes|admin)\//.test(p)) return 'WordPress';
  return '';
}

/**
 * debug.log → errors grouped by message: [{ kind, status, message, where,
 * source, count, last }], worst and most frequent first. Lines without a
 * date (stack traces) are left out.
 */
function parseLog(text, sinceMs = 0) {
  const groups = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\[(\d{2})-(\w{3})-(\d{4}) (\d{2}:\d{2}:\d{2})(?: ([\w/+:-]+))?\] (.*)$/);
    if (!m) continue;
    const at = Date.parse(`${m[1]} ${m[2]} ${m[3]} ${m[4]}${!m[5] || m[5] === 'UTC' ? ' UTC' : ''}`) || 0;
    if (sinceMs && at && at < sinceMs) continue;
    const body = m[6];
    const level = LEVELS.find((l) => l.re.test(body));
    if (!level) continue;
    const rest = body.replace(/^PHP [\w ]+?:\s+/, '');
    const place = rest.match(/ in (\/?[^ ]+\.php)(?: on line |:)(\d+)/);
    const message = rest.replace(/ in \/?[^ ]+\.php(?: on line |:)\d+.*$/, '').replace(/\s+/g, ' ').slice(0, 220);
    const k = `${level.kind}|${message}|${place ? place[1] + place[2] : ''}`;
    const g = groups.get(k) || { kind: level.kind, status: level.status, rank: level.rank, message, where: place ? `${name(place[1])}:${place[2]}` : '', source: place ? sourceOf(place[1]) : '', count: 0, last: 0 };
    g.count++;
    g.last = Math.max(g.last, at);
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank || b.count - a.count || b.last - a.last);
}

const errorLine = (g) =>
  `${g.count > 1 ? `×${g.count} ` : ''}${g.kind}: ${g.message}${g.source || g.where ? ` (${[g.source, g.where].filter(Boolean).join(', ')})` : ''}${
    g.last ? ` · last ${new Date(g.last).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}` : ''
  }`;

/** Most bytes of debug.log read over a file connection; beyond, only its end over SSH. */
const LOG_LIMIT = 10 * 1048576;

async function readLog(ctx, site, config) {
  const custom = defined(config, 'WP_DEBUG_LOG');
  const standard = join(site.root, 'wp-content', 'debug.log');
  const path = typeof custom === 'string' && custom ? custom : standard;
  let entry = null;
  if (path === standard) {
    try {
      entry = (await ctx.list(join(site.root, 'wp-content'))).find((e) => e.name === 'debug.log') || null;
    } catch (e) {
      notStopped(e);
    }
    if (!entry) return { path, missing: true };
    if (entry.size <= LOG_LIMIT) return { path, size: entry.size, text: await ctx.readText(path) };
  }
  // Too big, or kept elsewhere: its end, over SSH.
  try {
    const text = String(await ctx.ssh(`tail -c 2000000 ${quote(path)} 2>/dev/null || echo FILEPILOT_NO_LOG`));
    if (text.includes('FILEPILOT_NO_LOG')) return { path, missing: true };
    return { path, size: entry ? entry.size : text.length, text, tail: !!entry };
  } catch (e) {
    notStopped(e);
    return { path, size: entry ? entry.size : 0, tooBig: !!entry, missing: !entry };
  }
}

// ── shared/format.js (plural, size) ───────────────────────────────────────────

// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

/** A file's size: "640 bytes", "12 KB", "3.4 MB", "2.1 GB". */
const size = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

// ── plugins/wordpress/src/wp-cli.js ───────────────────────────────────────────

// WP-CLI over SSH: database backups, caches, updates.

/** WP-CLI in a folder; a clear message when wp isn't installed. */
function wp(folder, args) {
  if (!folder || !String(folder).trim()) throw new Error('Give the WordPress folder');
  return `cd ${quote(String(folder).trim())} && { command -v wp >/dev/null 2>&1 || { echo FILEPILOT_NO_WP; exit 0; }; } && wp ${args}`;
}

async function ssh(ctx, command) {
  try {
    return String(await ctx.ssh(command));
  } catch (e) {
    notStopped(e);
    if (/no server to run commands/i.test(errorText(e))) throw new Error('This needs SSH: open the site over an SFTP connection (FTP and this computer cannot run commands)');
    throw e;
  }
}

async function run(ctx, folder, args) {
  const out = await ssh(ctx, wp(folder, args));
  if (out.includes('FILEPILOT_NO_WP')) throw new Error('WP-CLI (the wp command) is not on this server: see https://wp-cli.org, or ask your host');
  if (/^Error:/m.test(out)) throw new Error(out.match(/^Error:.*$/m)[0]);
  return out.trim();
}

/** JSON that WP-CLI printed (after any warnings), or the fallback. */
function json(out, fallback) {
  const s = String(out);
  const at = s.search(/[[{]/);
  if (at < 0) return fallback;
  try {
    return JSON.parse(s.slice(at));
  } catch (_) {
    return fallback;
  }
}

/** Cache plugins, and how WP-CLI empties each. */
const CACHE_PLUGINS = {
  'litespeed-cache': 'litespeed-purge all',
  'w3-total-cache': 'w3-total-cache flush all',
  'wp-super-cache': 'super-cache flush',
  'wp-rocket': 'rocket clean --confirm',
  'wp-fastest-cache': 'fastest-cache clear all',
  autoptimize: 'autoptimize clear',
  'sg-cachepress': 'sg purge',
  breeze: 'breeze purge --cache=all',
  elementor: 'elementor flush-css',
};

async function clearCaches(ctx, folder) {
  const done = [];
  const failed = [];
  const attempt = async (label, args) => {
    try {
      await run(ctx, folder, args);
      done.push(label);
    } catch (e) {
      notStopped(e);
      if (/needs SSH|WP-CLI/.test(errorText(e))) throw e;
      failed.push(`${label}: ${errorText(e)}`);
    }
  };
  await attempt('object cache', 'cache flush');
  await attempt('transients', 'transient delete --all');
  await attempt('permalinks', 'rewrite flush');
  const active = new Set(String(await run(ctx, folder, 'plugin list --status=active --field=name')).split(/\s+/).filter(Boolean));
  for (const [plugin, args] of Object.entries(CACHE_PLUGINS)) if (active.has(plugin)) await attempt(plugin, args);
  return { done, failed };
}

/** The backup's path: never inside the site's folder (anyone could download it there). */
function backupPath(file, root) {
  const f = String(file || '').trim();
  if (!/\.sql(\.gz)?$/.test(f)) throw new Error('The backup file should end in .sql or .sql.gz');
  const r = String(root || '').trim().replace(/\/+$/, '');
  if (r && (f === r || f.startsWith(`${r}/`))) throw new Error('Not inside the site’s folder: anyone could download the database from there. Save it in your home folder (~/…)');
  return f;
}

/** Exports the database to `file` (.sql, or .sql.gz packed); its size in bytes. */
async function exportDatabase(ctx, folder, file) {
  if (!folder || !String(folder).trim()) throw new Error('Give the WordPress folder');
  const sql = file.replace(/\.gz$/, '');
  // The real folders, as the server has them (~, links): the backup's never inside the site's.
  const real = String(await ssh(ctx, `mkdir -p ${quote(parentOf(file))} && cd ${quote(parentOf(file))} && pwd -P && cd ${quote(String(folder).trim())} && pwd -P`))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('/'));
  if (real.length === 2 && (real[0] === real[1] || real[0].startsWith(`${real[1].replace(/\/+$/, '')}/`))) {
    throw new Error(`${file} is inside the site’s folder (${real[1]}): anyone could download the database from there. Save it in your home folder, outside the site (~/wp-backups/…)`);
  }
  await run(ctx, folder, `db export ${quote(sql)} --quiet`);
  if (file.endsWith('.gz')) await ssh(ctx, `gzip -f ${quote(sql)}`);
  return Number((await ssh(ctx, `wc -c < ${quote(file)}`)).trim()) || 0;
}

const siteSlug = (site) => (site.url ? site.url.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '-') : name(site.root) || 'wordpress');

/** Updates waiting, from WP-CLI. */
async function pending(ctx, folder) {
  // Four questions at once (each its own SSH command).
  const [v, c, p, t] = await Promise.all([
    run(ctx, folder, 'core version'),
    run(ctx, folder, 'core check-update --format=json'),
    run(ctx, folder, 'plugin list --update=available --fields=name,title,version,update_version --format=json'),
    run(ctx, folder, 'theme list --update=available --fields=name,title,version,update_version --format=json'),
  ]);
  const version = v.split('\n').pop().trim();
  const core = json(c, []);
  const plugins = json(p, []);
  const themes = json(t, []);
  return { version, core: Array.isArray(core) ? core : [], plugins: Array.isArray(plugins) ? plugins : [], themes: Array.isArray(themes) ? themes : [] };
}

const listNames = (items) => items.map((x) => `${x.title || x.name} ${x.version} → ${x.update_version}`).join(', ');

/**
 * Updates what was chosen: a database backup first (no updates without it
 * when asked for), WordPress's maintenance mode while it works (WP-CLI;
 * always off again at the end), then each update on its own.
 */
async function update(ctx, folder, todo, { backup, maintenance, file }) {
  const steps = [];
  if (backup) steps.push({ label: 'Database backup', backup: true, run: async () => `${file} (${size(await exportDatabase(ctx, folder, file))})` });
  if (todo.core) steps.push({ label: `WordPress ${todo.version} → ${todo.core}`, run: async () => (await run(ctx, folder, 'core update'), await run(ctx, folder, 'core update-db'), 'updated') });
  for (const p of todo.plugins) steps.push({ label: `${p.title || p.name} ${p.version} → ${p.update_version}`, run: async () => (await run(ctx, folder, `plugin update ${quote(p.name)}`), 'updated') });
  for (const t of todo.themes) steps.push({ label: `Theme ${t.title || t.name} ${t.version} → ${t.update_version}`, run: async () => (await run(ctx, folder, `theme update ${quote(t.name)}`), 'updated') });
  if (steps.some((s) => !s.backup)) {
    steps.push({ label: 'Translations', extra: true, run: async () => (await run(ctx, folder, 'language core update && wp language plugin update --all && wp language theme update --all'), 'updated') });
  }
  /** @type {any[]} */
  const details = [];
  let updated = 0;
  let failed = 0;
  let stopped = false;
  let closed = false;
  try {
    for (const [i, s] of steps.entries()) {
      if (!(await ctx.progress(i, steps.length, s.label))) {
        stopped = true;
        break;
      }
      if (maintenance && !s.backup && !closed) {
        await run(ctx, folder, 'maintenance-mode activate');
        closed = true;
      }
      try {
        const out = await s.run();
        details.push({ text: `${s.label}: ${out}`, status: 'ok' });
        if (!s.backup && !s.extra) updated++;
        await ctx.log(`${s.label}: ${out}`);
      } catch (e) {
        if (isStop(e)) {
          stopped = true;
          break;
        }
        failed++;
        details.push({ text: `${s.label}: ${errorText(e)}`, status: 'error' });
        await ctx.log(`${s.label}: ${errorText(e)}`);
        if (s.backup) {
          details.push({ text: 'Nothing was updated: the backup did not work', status: 'error' });
          break;
        }
      }
    }
  } finally {
    if (closed) await run(ctx, folder, 'maintenance-mode deactivate').catch(() => {});
  }
  return { updated, failed, stopped, details };
}

// ── shared/async.js (eachAtOnce) ──────────────────────────────────────────────

// Work on many things, a few at a time.

/**
 * fn on each item, `limit` at a time (a server answers several requests sooner than one after another, and
 * is not crowded by all at once); the results in the items' order.
 */
async function eachAtOnce(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ── plugins/wordpress/src/updates.js ──────────────────────────────────────────

// WordPress.org: the newest versions of WordPress, plugins and themes.

async function latestWordPress() {
  const r = await FilePilotAPI.http('https://api.wordpress.org/core/version-check/1.7/');
  if (!r.ok) throw new Error(`WordPress.org answered ${r.status}`);
  const offer = (JSON.parse(r.body).offers || [])[0];
  return offer ? String(offer.current || offer.version) : null;
}

/**
 * What WordPress.org knows of these plugins ({ "dir/file.php": { Version } })
 * or themes ({ slug: { Version } }): `updates`, and `known` (all it has).
 */
async function updatesFor(kind, list) {
  if (!Object.keys(list).length) return { updates: {}, known: {} };
  const body =
    kind === 'plugins'
      ? `plugins=${encodeURIComponent(JSON.stringify({ plugins: list, active: [] }))}&all=true`
      : `themes=${encodeURIComponent(JSON.stringify({ themes: list, active: '' }))}&all=true`;
  const r = await FilePilotAPI.http(`https://api.wordpress.org/${kind}/update-check/1.1/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!r.ok) throw new Error(`WordPress.org answered ${r.status}`);
  const data = JSON.parse(r.body || '{}');
  const asMap = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { updates: asMap(data[kind]), known: { ...asMap(data[kind]), ...asMap(data.no_update) } };
}

/** The site's plugins, from their main files' headers: [{ file, slug, name, version }]. One that cannot be read is left out. */
async function pluginsOf(ctx, site) {
  let entries = [];
  try {
    entries = await ctx.list(join(site.root, 'wp-content', 'plugins'));
  } catch (e) {
    notStopped(e);
    return [];
  }
  const found = await eachAtOnce(entries, 6, async (e) => {
    try {
      if (e.isDir) {
        if (e.name.startsWith('.')) return null;
        // The main file is usually <folder>/<folder>.php; else the first .php with a header.
        const files = (await ctx.list(e.path)).filter((f) => !f.isDir && /\.php$/i.test(f.name));
        files.sort((a, b) => (a.name === `${e.name}.php` ? -1 : b.name === `${e.name}.php` ? 1 : 0));
        for (const f of files.slice(0, 6)) {
          const text = await ctx.readText(f.path);
          const title = header(text, 'Plugin Name');
          if (title) return { file: `${e.name}/${f.name}`, slug: e.name, name: title, version: header(text, 'Version') };
        }
      } else if (/\.php$/i.test(e.name) && e.name !== 'index.php') {
        const text = await ctx.readText(e.path);
        const title = header(text, 'Plugin Name');
        if (title) return { file: e.name, slug: e.name.replace(/\.php$/i, ''), name: title, version: header(text, 'Version') };
      }
    } catch (err) {
      notStopped(err);
    }
    return null;
  });
  return found.filter(Boolean);
}

/** The site's themes, from their style.css: [{ slug, name, version }]. */
async function themesOf(ctx, site) {
  let entries = [];
  try {
    entries = await ctx.list(join(site.root, 'wp-content', 'themes'));
  } catch (e) {
    notStopped(e);
    return [];
  }
  const found = await eachAtOnce(
    entries.filter((x) => x.isDir && !x.name.startsWith('.')),
    6,
    async (e) => {
      try {
        const text = await ctx.readText(join(e.path, 'style.css'));
        const title = header(text, 'Theme Name');
        return title ? { slug: e.name, name: title, version: header(text, 'Version') } : null;
      } catch (err) {
        notStopped(err);
        return null;
      }
    },
  );
  return found.filter(Boolean);
}

/** Plugins and themes with updates, and WordPress's own: { version, latest, lines, notListed }. */
async function updatesOf(ctx, site, plugins, themes, version) {
  const lines = [];
  // The three questions to WordPress.org at once.
  const [latest, p, t] = await Promise.all([
    latestWordPress(),
    updatesFor('plugins', Object.fromEntries(plugins.map((x) => [x.file, { Name: x.name, Version: x.version }]))),
    updatesFor('themes', Object.fromEntries(themes.map((x) => [x.slug, { Theme: x.name, Version: x.version }]))),
  ]);
  // "?": the version could not be read, so nothing can be said about it.
  if (latest && version !== '?' && older(version, latest)) {
    const sameBranch = version.split('.').slice(0, 2).join('.') === latest.split('.').slice(0, 2).join('.');
    lines.push(`WordPress ${version} → ${latest}${sameBranch ? ' (security and bug fixes: update soon)' : ''}`);
  }
  for (const x of plugins) {
    const u = p.updates[x.file];
    if (u && u.new_version && older(x.version, u.new_version)) lines.push(`Plugin ${x.name} ${x.version} → ${u.new_version}`);
  }
  for (const x of themes) {
    const u = t.updates[x.slug];
    if (u && u.new_version && older(x.version, u.new_version)) lines.push(`Theme ${x.name} ${x.version} → ${u.new_version}`);
  }
  return { latest, lines, notListed: plugins.filter((x) => !p.known[x.file]) };
}

const wpVersion = async (ctx, site) => ((await ctx.readText(join(site.root, 'wp-includes', 'version.php'))).match(/\$wp_version\s*=\s*'([^']+)'/) || [])[1] || '?';

// ── plugins/wordpress/src/commands.js ─────────────────────────────────────────

// Right-click commands on a WordPress site.

/** A command; a failure becomes a result that says what to do. */
function command(id, work) {
  FilePilotAPI.registerCommand(id, async (ctx) => {
    try {
      return await work(ctx);
    } catch (e) {
      if (isStop(e)) return { status: 'warn', title: 'Stopped' };
      return { status: 'error', title: 'It did not work', message: errorText(e) };
    }
  });
}

command('check', async (ctx) => {
  const site = await siteOf(ctx);
  /** @type {any[]} */
  const details = [];
  let problems = 0;
  const warn = (text) => (problems++, details.push({ text, status: 'warn' }));
  const bad = (text) => (problems++, details.push({ text, status: 'error' }));

  await ctx.progress(1, 6, 'WordPress version');
  const version = await wpVersion(ctx, site);
  const config = await readConfig(ctx, site);
  await ctx.progress(2, 6, 'Plugins');
  const plugins = await pluginsOf(ctx, site);
  await ctx.progress(3, 6, 'Themes');
  const themes = await themesOf(ctx, site);

  await ctx.progress(4, 6, 'Asking WordPress.org for the newest versions');
  let updates = null;
  try {
    const u = await updatesOf(ctx, site, plugins, themes, version);
    updates = u.lines.length;
    for (const line of u.lines) warn(line);
    if (u.notListed.length) details.push(`Not on WordPress.org (updated elsewhere): ${u.notListed.map((x) => x.name).join(', ')}`);
  } catch (e) {
    notStopped(e);
    details.push({ text: `WordPress.org could not be asked for the newest versions: ${errorText(e)}`, status: 'warn' });
  }

  await ctx.progress(5, 6, 'Settings and logs');
  if (!config.text) warn('wp-config.php could not be read');
  if (defined(config.text, 'WP_DEBUG') === true) {
    const shown = defined(config.text, 'WP_DEBUG_DISPLAY') !== false;
    const text = `Debug mode is on (WP_DEBUG)${shown ? ': visitors may see PHP errors' : ''}`;
    if (shown && ctx.connection && ctx.connection.production) bad(text);
    else warn(text);
  }
  const maintenance = await readMaintenance(ctx, site);
  if (maintenance.until) warn(`Maintenance mode is on${maintenance.until >= FOREVER ? '' : ` until ${clock(maintenance.until * 1000)}`}: visitors see “back soon”`);
  let content = [];
  try {
    content = await ctx.list(join(site.root, 'wp-content'));
  } catch (e) {
    notStopped(e);
  }
  const log = content.find((e) => e.name === 'debug.log');
  if (log) {
    if (log.size > 50 * 1048576) warn(`debug.log is ${size(log.size)}: Show PHP errors says what fills it; then delete it`);
    else details.push(`debug.log: ${size(log.size)} (Show PHP errors)`);
    if (https(site.url)) {
      try {
        const r = await FilePilotAPI.http(`${site.url}/wp-content/debug.log`, { method: 'HEAD' });
        if (r.status === 200) bad(`Anyone can read debug.log at ${site.url}/wp-content/debug.log: move it (WP_DEBUG_LOG) or block it`);
      } catch (e) {
        notStopped(e);
      }
    }
  }
  if (site.entries.some((e) => e.name === 'readme.html')) details.push('readme.html tells everyone the WordPress version (you may delete it)');
  if (config.text && defined(config.text, 'DISALLOW_FILE_EDIT') !== true) details.push('Admins can edit PHP files in the dashboard (DISALLOW_FILE_EDIT is not set)');
  await ctx.progress(6, 6, 'Done');

  if (!problems && updates === 0) details.unshift({ text: 'WordPress, plugins and themes are up to date', status: 'ok' });
  const others = problems - (updates || 0);
  return {
    title: `${site.label}: ${updates === null ? 'updates unknown' : updates ? plural(updates, 'update', 'updates') : 'up to date'}${others > 0 ? `, ${plural(others, 'problem', 'problems')}` : ''}`,
    message: `WordPress ${version}`,
    status: details.some((d) => d.status === 'error') ? 'error' : problems || updates === null ? 'warn' : 'ok',
    stats: [
      { label: 'WordPress', value: version },
      { label: 'Updates', value: updates === null ? '?' : updates },
      { label: 'Plugins', value: plugins.length },
      { label: 'Themes', value: themes.length },
    ],
    details,
    link: https(site.url) ? { label: 'Open the dashboard', url: `${site.url}/wp-admin/` } : undefined,
  };
});

command('maintenance', async (ctx) => {
  const site = await siteOf(ctx);
  const now = await readMaintenance(ctx, site);
  const answer = await ctx.ask({
    title: 'Maintenance mode',
    facts: [site.label, now.until ? (now.until >= FOREVER ? 'On now' : `On until ${clock(now.until * 1000)}`) : 'Off now'],
    message: 'Visitors see a “back soon” page while it is on. It turns itself off when the time is up, so the site is never left closed by mistake.',
    submit: 'Save',
    fields: [
      {
        key: 'mode',
        label: 'Maintenance mode',
        type: 'select',
        style: 'buttons',
        default: now.until ? 'off' : 'on',
        options: [
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ],
      },
      {
        key: 'minutes',
        label: 'Turns itself off after',
        type: 'select',
        style: 'cards',
        default: '30',
        options: [
          { value: '15', label: '15 minutes' },
          { value: '30', label: '30 minutes' },
          { value: '60', label: '1 hour' },
          { value: '240', label: '4 hours' },
          { value: '0', label: 'Never', hint: 'Until you turn it off' },
        ],
        showIf: { key: 'mode', is: ['on'] },
      },
      {
        key: 'message',
        label: 'Message for visitors',
        type: 'text',
        default: 'We are updating the site and will be back in a few minutes.',
        help: 'On a simple page of its own (wp-content/maintenance.php), unless the site already has one. Empty: WordPress’s own page.',
        showIf: { key: 'mode', is: ['on'] },
        more: true,
      },
    ],
  });
  if (!answer) return;
  const on = answer.mode === 'on';
  const until = await setMaintenance(ctx, site.root, on, Number(answer.minutes) || 0, on ? String(answer.message || '').trim() : '');
  if (!on) return { title: 'Maintenance mode is off', message: `${site.label} is open to visitors again.` };
  return {
    title: 'Maintenance mode is on',
    message: until >= FOREVER ? `${site.label} shows “back soon” until you turn it off.` : `${site.label} shows “back soon” until ${clock(until * 1000)}, then opens again by itself.`,
    link: https(site.url) ? { label: 'See the site', url: site.url } : undefined,
  };
});

command('errors', async (ctx) => {
  const site = await siteOf(ctx);
  const config = await readConfig(ctx, site);
  const log = await readLog(ctx, site, config.text);
  if (log.missing) {
    const logging = defined(config.text, 'WP_DEBUG') === true && defined(config.text, 'WP_DEBUG_LOG');
    return {
      title: 'No PHP errors written down',
      message: logging
        ? 'There is no debug.log: no errors since it was last emptied.'
        : "WordPress does not write errors to a log on this site. To see them, add to wp-config.php:\ndefine( 'WP_DEBUG', true );\ndefine( 'WP_DEBUG_LOG', true );\ndefine( 'WP_DEBUG_DISPLAY', false );",
    };
  }
  if (log.tooBig) return { status: 'warn', title: `debug.log is ${size(log.size)}`, message: 'Too big to read over this connection. Over SFTP its end is read; or delete it and look again later.' };
  const groups = parseLog(log.text);
  const day = Date.now() - 86400000;
  const count = (kind) => groups.filter((g) => g.kind === kind).reduce((n, g) => n + g.count, 0);
  const details = groups.slice(0, 60).map((g) => (g.status ? { text: errorLine(g), status: g.status } : errorLine(g)));
  if (groups.length > 60) details.push(`…and ${groups.length - 60} more kinds of messages`);
  if (log.tail) details.unshift(`Only the end of debug.log (${size(log.size)}) was read`);
  const fatal = count('Fatal error');
  return {
    title: groups.length ? `${site.label}: ${plural(fatal, 'fatal error', 'fatal errors')}, ${plural(count('Warning'), 'warning', 'warnings')}` : `${site.label}: no PHP errors`,
    message: `${log.path} · ${size(log.size)}`,
    status: fatal ? 'error' : count('Warning') ? 'warn' : 'ok',
    stats: [
      { label: 'Fatal errors', value: fatal },
      { label: 'Warnings', value: count('Warning') },
      { label: 'Notices', value: count('Notice') + count('Deprecated') },
      { label: 'Last 24 hours', value: groups.filter((g) => g.last >= day).reduce((n, g) => n + g.count, 0) },
    ],
    details,
  };
});

command('backup-db', async (ctx) => {
  const site = await siteOf(ctx);
  const answer = await ctx.ask({
    title: 'Back up the database',
    facts: [site.label, 'WP-CLI over SSH'],
    submit: 'Back up',
    fields: [
      {
        key: 'file',
        label: 'Save it as',
        type: 'text',
        default: `~/wp-backups/${siteSlug(site)}-${today()}.sql.gz`,
        help: 'On the server, outside the site (anyone could download it from inside). .gz makes it about 5 times smaller.',
        required: true,
      },
    ],
  });
  if (!answer) return;
  const file = backupPath(answer.file, site.root);
  await ctx.progress(0, 0, 'Exporting the database');
  const bytes = await exportDatabase(ctx, site.root, file);
  await ctx.log(`Database of ${site.label} exported to ${file} (${size(bytes)})`);
  return { title: 'Database backed up', message: `${file} on the server. Download it to keep a copy somewhere else too.`, stats: [{ label: 'Size', value: size(bytes) }] };
});

command('clear-cache', async (ctx) => {
  const site = await siteOf(ctx);
  await ctx.progress(0, 0, 'Clearing caches');
  const { done, failed } = await clearCaches(ctx, site.root);
  return {
    title: failed.length ? 'Some caches were not cleared' : 'Caches cleared',
    status: failed.length ? 'warn' : 'ok',
    message: `${site.label}: ${done.join(', ') || 'nothing cleared'}`,
    details: failed.length ? failed.map((text) => ({ text, status: 'error' })) : undefined,
  };
});

command('update', async (ctx) => {
  const site = await siteOf(ctx);
  await ctx.progress(0, 0, 'Looking for updates');
  const waiting = await pending(ctx, site.root);
  const core = waiting.core[0] ? String(waiting.core[0].version) : '';
  if (!core && !waiting.plugins.length && !waiting.themes.length) {
    return { title: `${site.label} is up to date`, message: `WordPress ${waiting.version}, its plugins and themes have no updates.` };
  }
  const fields = [];
  if (core) fields.push({ key: 'core', label: `WordPress ${waiting.version} → ${core}`, type: 'toggle', default: true });
  if (waiting.plugins.length) fields.push({ key: 'plugins', label: plural(waiting.plugins.length, 'plugin', 'plugins'), type: 'toggle', default: true, help: listNames(waiting.plugins) });
  if (waiting.themes.length) fields.push({ key: 'themes', label: plural(waiting.themes.length, 'theme', 'themes'), type: 'toggle', default: true, help: listNames(waiting.themes) });
  fields.push(
    { key: 'backup', label: 'Back up the database first', type: 'toggle', default: true },
    { key: 'file', label: 'Backup file', type: 'text', default: `~/wp-backups/${siteSlug(site)}-${today()}-before-update.sql.gz`, showIf: { key: 'backup', is: [true] }, more: true },
    { key: 'maintenance', label: 'Maintenance mode while updating', type: 'toggle', default: true, help: 'Visitors see “back soon” for the minute it takes, not a half-updated site.', more: true },
  );
  const answer = await ctx.ask({ title: 'Update WordPress', facts: [site.label, `WordPress ${waiting.version}`], submit: 'Update', fields });
  if (!answer) return;
  const todo = { version: waiting.version, core: answer.core ? core : '', plugins: answer.plugins ? waiting.plugins : [], themes: answer.themes ? waiting.themes : [] };
  if (!todo.core && !todo.plugins.length && !todo.themes.length) return { title: 'Nothing chosen', message: 'Nothing was updated.' };
  const file = answer.backup ? backupPath(answer.file, site.root) : '';
  const r = await update(ctx, site.root, todo, { backup: !!answer.backup, maintenance: answer.maintenance !== false, file });
  return {
    title: r.stopped ? `Stopped after ${plural(r.updated, 'update', 'updates')}` : r.failed ? `${plural(r.updated, 'update', 'updates')} done, ${r.failed} failed` : `${plural(r.updated, 'update', 'updates')} done`,
    status: r.failed ? (r.updated ? 'warn' : 'error') : r.stopped ? 'warn' : 'ok',
    message: `${site.label}${answer.maintenance !== false ? ': maintenance mode is off again' : ''}`,
    stats: [
      { label: 'Updated', value: r.updated },
      { label: 'Failed', value: r.failed },
    ],
    details: r.details,
    link: https(site.url) ? { label: 'Open the site', url: site.url } : undefined,
  };
});

// ── plugins/wordpress/src/steps.js ────────────────────────────────────────────

// Workflow blocks.

/** A step's site from its "site" folder field (any connection). */
async function stepSite(params, ctx) {
  if (!params.site || !params.site.path) throw new Error('Choose the WordPress site’s folder');
  const entries = await ctx.list(params.site.path);
  if (!isSite(entries)) throw new Error(`${params.site.path} is not a WordPress site’s folder (no wp-includes and wp-load.php)`);
  return { root: params.site.path, entries, url: null, label: name(params.site.path) };
}

FilePilotAPI.registerStep('maintenance', async (params, ctx) => {
  if (!(params.site && params.site.path) && params.folder) {
    throw new Error('This block changed in WordPress helper 1.1: choose the site’s folder under “WordPress site” (it now works over FTP too)');
  }
  const on = params.mode !== 'off';
  const site = await stepSite(params, ctx);
  const until = await setMaintenance(ctx, site.root, on, Number(params.minutes ?? 30) || 0, on ? String(params.message || '').trim() : '');
  return on ? `Maintenance mode on${until >= FOREVER ? '' : ` until ${clock(until * 1000)}`}` : 'Maintenance mode off';
});

FilePilotAPI.registerStep('db-backup', async (params, ctx) => {
  const folder = String(params.folder || '').trim();
  const file = backupPath(params.file, folder);
  const bytes = await exportDatabase(ctx, folder, file);
  await ctx.log(`Database exported to ${file}`);
  return { message: `Exported to ${file}`, stats: [{ label: 'Size', value: size(bytes) }] };
});

FilePilotAPI.registerStep('clear-cache', async (params, ctx) => {
  const { done, failed } = await clearCaches(ctx, params.folder);
  if (failed.length) return { status: 'warn', message: `Cleared ${done.join(', ')}; not: ${failed.join('; ')}` };
  return `Caches cleared: ${done.join(', ')}`;
});

FilePilotAPI.registerStep('update', async (params, ctx) => {
  const folder = String(params.folder || '').trim();
  const waiting = await pending(ctx, folder);
  const what = params.what || 'all';
  const todo = {
    version: waiting.version,
    core: (what === 'all' || what === 'core') && waiting.core[0] ? String(waiting.core[0].version) : '',
    plugins: what === 'all' || what === 'plugins' ? waiting.plugins : [],
    themes: what === 'all' || what === 'themes' ? waiting.themes : [],
  };
  if (!todo.core && !todo.plugins.length && !todo.themes.length) return 'Nothing to update';
  const file = params.backup !== false ? backupPath(params.file || `~/wp-backups/${name(folder) || 'wordpress'}-${today()}-before-update.sql.gz`, folder) : '';
  const r = await update(ctx, folder, todo, { backup: params.backup !== false, maintenance: params.maintenance !== false, file });
  return {
    status: r.failed || r.stopped ? 'error' : 'ok',
    message: `${plural(r.updated, 'update', 'updates')} done${r.failed ? `, ${r.failed} failed` : ''}`,
    details: r.details,
  };
});

FilePilotAPI.registerStep('errors', async (params, ctx) => {
  const site = await stepSite(params, ctx);
  const config = await readConfig(ctx, site);
  const log = await readLog(ctx, site, config.text);
  if (log.missing) return 'No PHP errors written down (no debug.log)';
  if (log.tooBig) return { status: 'warn', message: `debug.log is ${size(log.size)}: too big to read over this connection` };
  const minutes = Number(params.minutes) || 60;
  const groups = parseLog(log.text, Date.now() - minutes * 60000);
  const found = groups.filter((g) => g.kind === 'Fatal error' || (params.warnings && g.kind === 'Warning'));
  const since = minutes >= 1440 ? plural(Math.round(minutes / 1440), 'day', 'days') : minutes >= 60 ? plural(Math.round(minutes / 60), 'hour', 'hours') : `${minutes} minutes`;
  const what = params.warnings ? 'fatal errors or warnings' : 'fatal errors';
  if (!found.length) return `No ${what} in the last ${since}`;
  return {
    status: params.fail ? 'error' : 'warn',
    message: `${plural(found.reduce((n, g) => n + g.count, 0), 'PHP error', 'PHP errors')} in the last ${since}`,
    details: found.slice(0, 30).map((g) => ({ text: errorLine(g), status: g.status || 'warn' })),
  };
});

FilePilotAPI.registerStep('check', async (params, ctx) => {
  const site = await stepSite(params, ctx);
  const version = await wpVersion(ctx, site);
  const plugins = await pluginsOf(ctx, site);
  const themes = await themesOf(ctx, site);
  const u = await updatesOf(ctx, site, plugins, themes, version);
  if (!u.lines.length) return `WordPress ${version}, its plugins and themes are up to date`;
  return {
    status: params.fail ? 'error' : 'warn',
    message: `${plural(u.lines.length, 'update', 'updates')} waiting`,
    details: u.lines.map((text) => ({ text, status: 'warn' })),
  };
});

// ── plugins/wordpress/src/main.js ─────────────────────────────────────────────

// WordPress helper. Right-click a WordPress site's folder (or its
// wp-config.php, wp-content or wp-admin):
//   - Check this site, Maintenance mode and Show PHP errors work on any
//     connection (FTP too): they read the site's files, and maintenance mode
//     writes WordPress's own .maintenance file.
//   - Back up the database, Update and Clear caches need SSH and WP-CLI.

if (typeof module !== 'undefined') {
  module.exports = { quote, wp, folderOf, rootOf, defined, header, older, maintenanceText, maintenanceUntil, parseLog, sourceOf, backupPath, json, FOREVER };
}
