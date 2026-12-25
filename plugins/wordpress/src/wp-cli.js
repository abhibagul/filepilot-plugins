// WP-CLI over SSH: database backups, caches, updates.

import { errorText, isStop, notStopped } from '../../../shared/errors.js';
import { size } from '../../../shared/format.js';
import { name, parentOf, quote } from './site.js';

/** WP-CLI in a folder; a clear message when wp isn't installed. */
export function wp(folder, args) {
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
export function json(out, fallback) {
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

export async function clearCaches(ctx, folder) {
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
export function backupPath(file, root) {
  const f = String(file || '').trim();
  if (!/\.sql(\.gz)?$/.test(f)) throw new Error('The backup file should end in .sql or .sql.gz');
  const r = String(root || '').trim().replace(/\/+$/, '');
  if (r && (f === r || f.startsWith(`${r}/`))) throw new Error('Not inside the site’s folder: anyone could download the database from there. Save it in your home folder (~/…)');
  return f;
}

/** Exports the database to `file` (.sql, or .sql.gz packed); its size in bytes. */
export async function exportDatabase(ctx, folder, file) {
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

export const siteSlug = (site) => (site.url ? site.url.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '-') : name(site.root) || 'wordpress');

/** Updates waiting, from WP-CLI. */
export async function pending(ctx, folder) {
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

export const listNames = (items) => items.map((x) => `${x.title || x.name} ${x.version} → ${x.update_version}`).join(', ');

/**
 * Updates what was chosen: a database backup first (no updates without it
 * when asked for), WordPress's maintenance mode while it works (WP-CLI;
 * always off again at the end), then each update on its own.
 */
export async function update(ctx, folder, todo, { backup, maintenance, file }) {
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
