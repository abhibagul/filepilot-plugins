// Right-click commands on a WordPress site.

import { errorText, isStop, notStopped } from '../../../shared/errors.js';
import { plural, size } from '../../../shared/format.js';
import { clock, defined, https, join, readConfig, siteOf, today } from './site.js';
import { FOREVER, readMaintenance, setMaintenance } from './maintenance.js';
import { pluginsOf, themesOf, updatesOf, wpVersion } from './updates.js';
import { errorLine, parseLog, readLog } from './debug-log.js';
import { backupPath, clearCaches, exportDatabase, listNames, pending, siteSlug, update } from './wp-cli.js';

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
