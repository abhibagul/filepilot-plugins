// Workflow blocks.

import { plural, size } from '../../../shared/format.js';
import { clock, isSite, name, readConfig, today } from './site.js';
import { FOREVER, setMaintenance } from './maintenance.js';
import { pluginsOf, themesOf, updatesOf, wpVersion } from './updates.js';
import { errorLine, parseLog, readLog } from './debug-log.js';
import { backupPath, clearCaches, exportDatabase, pending, update } from './wp-cli.js';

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
