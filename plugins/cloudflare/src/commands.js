// Right-click and command palette: clear these files and folders, is it cached, clear a whole site.

import { plural } from '../../../shared/format.js';
import { setting } from './accounts.js';
import { findZone, listZones, purgeEverything } from './api.js';
import { clearSet, setSiteOption, siteOptions } from './clears.js';
import { cacheVerdict } from './speed.js';
import { resolveChosen } from './places.js';
import { remember } from './history.js';

FilePilotAPI.registerCommand('purge-files', async (ctx) => {
  const chosen = ctx.files;
  if (chosen.length === 0) throw new Error('Choose the files or folders to clear');
  const zones = await listZones();
  if (!zones.length) throw new Error('Your tokens reach no sites: give them access to your sites in Cloudflare');
  const located = await resolveChosen(ctx, zones, 'Clear cache');
  if (!located) return;

  // One group per site: a selection may hold several (shared hosting).
  /** @type {Map<string, { zone: Zone, files: string[], folders: string[] }>} */
  const groups = new Map();
  /** @type {{ text: string, status: 'error' }[]} */
  const problems = [];
  for (const l of located) {
    if (l.missing) problems.push({ text: `${l.f.name}: no token reaches ${l.missing}`, status: 'error' });
    else if (!l.zone || !l.url) problems.push({ text: `${l.f.path} is not inside a site’s folder`, status: 'error' });
    else {
      const g = groups.get(l.zone.id) || { zone: l.zone, files: [], folders: [] };
      (l.f.isDir ? g.folders : g.files).push(l.url);
      groups.set(l.zone.id, g);
    }
  }
  if (!groups.size) throw new Error(problems.map((p) => p.text).join('; '));
  const total = [...groups.values()].reduce((n, g) => n + g.files.length + g.folders.length, 0);
  const via = `Right-click${ctx.server ? ` · ${ctx.server}` : ''}`;
  let done = 0;
  let files = 0;
  let folders = 0;
  /** @type {{ text: string, status: 'ok' }[]} */
  const cleared = [];
  for (const g of groups.values()) {
    const tag = groups.size > 1 ? `${g.zone.name}: ` : '';
    const opts = await siteOptions(g.zone.id);
    // Files from a production connection make the site a production site.
    if (ctx.connection && ctx.connection.production && !opts.production) await setSiteOption(g.zone.id, 'production', true);
    await clearSet(g.zone, g.files, g.folders, opts, (d, t, text) => ctx.progress(done + Math.min(d, t), total + t, text || `Clearing on ${g.zone.name}`));
    cleared.push(...g.files.map((u) => ({ text: tag + u, status: /** @type {'ok'} */ ('ok') })));
    cleared.push(...g.folders.map((u) => ({ text: `${tag}everything under ${u.replace(/\/?$/, '/')}`, status: /** @type {'ok'} */ ('ok') })));
    files += g.files.length;
    folders += g.folders.length;
    done += g.files.length + g.folders.length;
    await remember(g.zone, [g.files.length && plural(g.files.length, 'file'), g.folders.length && plural(g.folders.length, 'folder')].filter(Boolean).join(' and '), via);
  }
  const names = [...groups.values()].map((g) => g.zone.name);
  const notLive = [...groups.values()].filter((g) => g.zone.status !== 'active').map((g) => g.zone.name);
  return {
    title: 'Cache cleared',
    status: problems.length || notLive.length ? 'warn' : 'ok',
    message: notLive.length
      ? `Cleared, but ${notLive.join(', ')} ${notLive.length === 1 ? 'is' : 'are'} not live on Cloudflare yet: visitors don’t go through Cloudflare, so nothing changes for them.`
      : `Visitors to ${names.join(', ')} now get the new ${files === 1 && !folders ? 'file' : 'files'}.`,
    stats: [
      ...(files ? [{ label: files === 1 ? 'File' : 'Files', value: String(files) }] : []),
      ...(folders ? [{ label: folders === 1 ? 'Folder (all inside)' : 'Folders (all inside)', value: String(folders) }] : []),
      ...(groups.size > 1 ? [{ label: 'Sites', value: String(groups.size) }] : []),
    ],
    details: [...cleared, ...problems],
  };
});

// ── Right-click: is it cached? ────────────────────────────────────────────

FilePilotAPI.registerCommand('cache-status', async (ctx) => {
  const files = ctx.files.filter((f) => !f.isDir).slice(0, 25);
  if (!files.length) throw new Error('Choose files (up to 25): their cache status is checked one by one');
  const zones = await listZones();
  if (!zones.length) throw new Error('Your tokens reach no sites: give them access to your sites in Cloudflare');
  const located = await resolveChosen({ ...ctx, files }, zones, 'Check');
  if (!located) return;
  /** @type {{ text: string, status: 'ok' | 'warn' | 'error' }[]} */
  const details = [];
  let cached = 0;
  for (const [i, l] of located.entries()) {
    if (!(await ctx.progress(i, located.length, l.f.name))) break;
    if (!l.url) {
      details.push({ text: `${l.f.name}: ${l.missing ? `no token reaches ${l.missing}` : 'not inside a site’s folder'}`, status: 'error' });
      continue;
    }
    try {
      // HEAD: Cloudflare answers with the cache status, without sending the file.
      const res = await FilePilotAPI.http(l.url, { method: 'HEAD', headers: { 'User-Agent': 'FilePilot cache check' } });
      const v = cacheVerdict(res.headers);
      if (v.cached) cached++;
      details.push({ text: `${l.url}: ${res.status >= 400 ? `your site answered ${res.status}. ` : ''}${v.text}`, status: res.status >= 400 ? 'error' : v.status });
    } catch (e) {
      details.push({ text: `${l.url}: ${e instanceof Error ? e.message : String(e)}`, status: 'error' });
    }
  }
  return {
    title: 'Cache status',
    status: details.some((d) => d.status === 'error') ? 'warn' : 'ok',
    message: 'Checked just now. A check counts as a visit, so a MISS is usually cached for the next one.',
    stats: [
      { label: 'Cached', value: String(cached) },
      { label: 'Not cached', value: String(details.length - cached) },
    ],
    details,
  };
});

// ── Command palette: clear a whole site ───────────────────────────────────

FilePilotAPI.registerCommand('purge-site', async (ctx) => {
  const zones = await listZones();
  if (!zones.length) throw new Error('Your tokens reach no sites: give them access to your sites in Cloudflare');
  const main = await setting('zone');
  const answer = await ctx.ask({
    title: 'Clear everything Cloudflare keeps?',
    message: 'Visitors get fresh copies of every file. The first visits after this are slower, while Cloudflare fills its cache again.',
    submit: 'Clear everything',
    fields: [{ key: 'zone', label: 'Site', type: 'select', options: zones.map((z) => ({ value: z.id, label: z.name })), default: main || zones[0].id }],
  });
  if (!answer) return;
  const zone = await findZone(String(answer.zone));
  await purgeEverything(zone);
  await remember(zone, 'Everything', 'Command palette');
  return `Cleared everything Cloudflare keeps for ${zone.name}`;
});
