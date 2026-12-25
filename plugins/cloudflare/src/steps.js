// Workflow steps.

import { plural } from '../../../shared/format.js';
import { setting } from './accounts.js';
import { findZone, listZones, purgeEverything } from './api.js';
import { WARM_MAX, clearSet, siteOptions, sitePages, warmUp } from './clears.js';
import { BROWSER_TTL, addFolderRule, cacheVerdict, folderPath, folderRules, removeFolderRule, setZoneSetting, zoneSetting } from './speed.js';
import { locateAll } from './places.js';
import { remember } from './history.js';

FilePilotAPI.registerStep('purge', async (params, ctx) => {
  const zone = await findZone(String(params.zone || ''));
  const opts = { ...(await siteOptions(zone.id)), warm: !!params.warm };
  if (params.what === 'urls' || params.what === 'folders') {
    const folders = params.what === 'folders';
    const lines = String(params.urls || '').split(/\r?\n/).map((u) => u.trim()).filter(Boolean);
    const isUrl = (/** @type {string} */ u) => /^https?:\/\/[^\s/]+/i.test(u) && !/\s/.test(u);
    for (const s of lines.filter((u) => !isUrl(u))) await ctx.log(`Left out (not an address): ${s}`);
    const urls = lines.filter(isUrl);
    if (!urls.length) throw new Error('No addresses to clear: they start with https://');
    await clearSet(zone, folders ? [] : urls, folders ? urls : [], opts, (done, total, text) => ctx.progress(done, total, text || `Clearing on ${zone.name}`));
    const what = plural(urls.length, folders ? 'folder' : 'address', folders ? 'folders' : 'addresses');
    await remember(zone, what, 'Workflow');
    return { message: `Cleared ${what} on ${zone.name}`, details: urls };
  }
  await purgeEverything(zone);
  await remember(zone, 'Everything', 'Workflow');
  await ctx.log(`Cleared everything Cloudflare keeps for ${zone.name}`);
  if (params.warm) await ctx.log(`Warmed up ${await warmUp(zone, await sitePages(zone))} page(s)`);
  return `Cleared everything on ${zone.name}`;
});

FilePilotAPI.registerStep('purge-changed', async (params, ctx) => {
  const changed = ctx.changed || [];
  if (!changed.length) return 'Nothing changed on servers earlier in this run: nothing to clear';
  const zones = await listZones();
  const only = String(params.zone || '').trim() ? await findZone(String(params.zone)) : null;
  /** @type {Map<string, { zone: Zone, files: string[], folders: string[] }>} */
  const groups = new Map();
  let notFound = 0;
  /** @type {Map<string, any[]>} */
  const byConn = new Map();
  for (const c of changed) {
    const item = c.change === 'rename' && c.from ? { ...c, path: c.from, url: c.fromUrl || null } : c;
    const conn = c.connection ? c.connection.id || c.connection.name : 'local';
    byConn.set(conn, [...(byConn.get(conn) || []), item]);
  }
  for (const [conn, list] of byConn) {
    for (const l of await locateAll(list, zones, conn, null)) {
      if (!l.zone || !l.url) {
        notFound++;
        continue;
      }
      if (only && l.zone.id !== only.id) continue;
      const g = groups.get(l.zone.id) || { zone: l.zone, files: [], folders: [] };
      if (l.f.isDir || l.f.change === 'rename') g.folders.push(l.url);
      if (!l.f.isDir) g.files.push(l.url);
      groups.set(l.zone.id, g);
    }
  }
  if (notFound) await ctx.log(`${plural(notFound, 'file')} not on a known site (set its connection’s Website): left out`);
  if (!groups.size) return 'None of the changed files is on a Cloudflare site';
  const done = [];
  for (const g of groups.values()) {
    const opts = { ...(await siteOptions(g.zone.id)), warm: !!params.warm };
    await clearSet(g.zone, g.files, g.folders, opts, (d, t, text) => ctx.progress(d, t, text || `Clearing on ${g.zone.name}`));
    const what = [g.files.length && plural(g.files.length, 'file'), g.folders.length && plural(g.folders.length, 'folder')].filter(Boolean).join(' and ');
    await remember(g.zone, `${what} changed by the workflow`, 'Workflow');
    done.push(`${what} on ${g.zone.name}`);
  }
  return { message: `Cleared ${done.join(', ')}`, details: [...groups.values()].flatMap((g) => g.files.concat(g.folders)) };
});

FilePilotAPI.registerStep('warm-up', async (params, ctx) => {
  const zone = await findZone(String(params.zone || ''));
  const urls = params.pages === 'urls' ? String(params.urls || '').split(/\r?\n/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)) : await sitePages(zone);
  if (!urls.length) throw new Error('No addresses to warm up: they start with https://');
  const ok = await warmUp(zone, urls, (d, t, text) => ctx.progress(d, t, text));
  return `Warmed up ${ok} of ${Math.min(urls.length, WARM_MAX)} page(s) on ${zone.name}`;
});

FilePilotAPI.registerStep('check-cache', async (params, ctx) => {
  const urls = String(params.urls || '').split(/\r?\n/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)).slice(0, 25);
  if (!urls.length) throw new Error('No addresses to check: they start with https://');
  let notCached = 0;
  /** @type {{ text: string, status: 'ok' | 'warn' | 'error' }[]} */
  const details = [];
  for (const [i, url] of urls.entries()) {
    if (!(await ctx.progress(i, urls.length, url))) break;
    try {
      const res = await FilePilotAPI.http(url, { method: 'HEAD', headers: { 'User-Agent': 'FilePilot cache check' } });
      const v = cacheVerdict(res.headers);
      if (!v.cached) notCached++;
      details.push({ text: `${url}: ${res.status >= 400 ? `the site answered ${res.status}. ` : ''}${v.text}`, status: res.status >= 400 ? 'error' : v.status });
    } catch (e) {
      // An address that does not answer: said, and the others are still checked.
      notCached++;
      details.push({ text: `${url}: ${e instanceof Error ? e.message : String(e)}`, status: 'error' });
    }
  }
  const message = notCached ? `${plural(notCached, 'address', 'addresses')} not cached, of ${details.length}` : `All ${details.length} cached`;
  return { message, details, status: notCached && params.strict ? 'error' : undefined };
});

FilePilotAPI.registerStep('check-live', async (params) => {
  const zone = await findZone(String(params.zone || ''));
  if (zone.paused) throw new Error(`${zone.name} is paused in Cloudflare: visitors reach your server directly`);
  if (zone.status !== 'active') throw new Error(`${zone.name} is not live on Cloudflare yet: its nameservers still point to your host`);
  return `${zone.name} is live on Cloudflare`;
});

FilePilotAPI.registerStep('dev-mode', async (params) => {
  const zone = await findZone(String(params.zone || ''));
  const on = params.mode !== 'off';
  await setZoneSetting(zone, 'development_mode', on ? 'on' : 'off');
  await remember(zone, on ? 'Caching paused (3 h)' : 'Caching on again', 'Workflow');
  return on ? `Caching paused on ${zone.name} for 3 hours` : `Caching is on again on ${zone.name}`;
});

FilePilotAPI.registerStep('under-attack', async (params) => {
  const zone = await findZone(String(params.zone || ''));
  if (params.mode !== 'off') {
    const now = await zoneSetting(zone, 'security_level');
    if (now && now !== 'under_attack') await FilePilotAPI.saveSetting(`level-before-${zone.id}`, now);
    await setZoneSetting(zone, 'security_level', 'under_attack');
    await remember(zone, 'Under attack on', 'Workflow');
    return `Under attack is on for ${zone.name}`;
  }
  const before = (await setting(`level-before-${zone.id}`)) || 'medium';
  await setZoneSetting(zone, 'security_level', before);
  await remember(zone, 'Under attack off', 'Workflow');
  return `Under attack is off for ${zone.name} (security level ${before})`;
});

FilePilotAPI.registerStep('always-online', async (params) => {
  const zone = await findZone(String(params.zone || ''));
  const on = params.mode !== 'off';
  await setZoneSetting(zone, 'always_online', on ? 'on' : 'off');
  return `Always Online is ${on ? 'on' : 'off'} for ${zone.name}`;
});

FilePilotAPI.registerStep('browser-cache', async (params) => {
  const zone = await findZone(String(params.zone || ''));
  const ttl = Number(params.ttl);
  const label = BROWSER_TTL.find(([v]) => v === ttl);
  if (!label) throw new Error('Choose a browser cache time from the list');
  await setZoneSetting(zone, 'browser_cache_ttl', ttl);
  return `Browser cache on ${zone.name}: ${label[1]}`;
});

FilePilotAPI.registerStep('folder-cache', async (params) => {
  const zone = await findZone(String(params.zone || ''));
  const folder = folderPath(String(params.folder || ''));
  try {
    if (params.mode === 'off') {
      const { rules } = await folderRules(zone);
      const rule = rules.find((r) => r.folder === folder);
      if (!rule) return `${folder} on ${zone.name} was not cached whole: nothing to change`;
      await removeFolderRule(zone, rule.id);
      return `${folder} on ${zone.name} is cached as usual again`;
    }
    await addFolderRule(zone, folder);
    return `Everything under ${folder} on ${zone.name} is cached`;
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    throw new Error(/not allowed/.test(text) ? 'The token may not change cache rules: give it Zone → Cache Rules → Edit' : text);
  }
});
