// What a site's clears include (both hosts, versions, the pages that show a file) and warming pages up after.

import { eachAtOnce } from '../../../shared/async.js';
import { readJson } from './accounts.js';
import { prefixOf, purgeList } from './api.js';

/**
 * @typedef {{
 *   autoClear: boolean,  // clear files after they change on a server (upload, delete, rename)
 *   warm: boolean,       // load cleared pages again, so the first visitor is quick
 *   bothHosts: boolean,  // example.com and www.example.com both
 *   versions: boolean,   // style.css?v=3 and other query-string copies too
 *   production: boolean, // ask twice before Clear everything and Under attack
 * }} SiteOptions
 */

/** @type {SiteOptions} */
const DEFAULT_OPTIONS = { autoClear: false, warm: false, bothHosts: true, versions: false, production: false };

/** A site's options (FilePilot's own, not Cloudflare's), by site ID. */
export async function allOptions() {
  /** @type {Record<string, Partial<SiteOptions>>} */
  const saved = await readJson('siteOpts', {});
  // Version 1.1 before options: the list of sites cleared after uploads.
  /** @type {Record<string, boolean>} */
  const older = await readJson('autoClear', {});
  for (const [id, on] of Object.entries(older)) if (on && !saved[id]) saved[id] = { autoClear: true };
  return saved;
}

export async function siteOptions(/** @type {string} */ zoneId) {
  return /** @type {SiteOptions} */ ({ ...DEFAULT_OPTIONS, ...((await allOptions())[zoneId] || {}) });
}

export async function setSiteOption(/** @type {string} */ zoneId, /** @type {keyof SiteOptions} */ key, /** @type {boolean} */ on) {
  const all = await allOptions();
  all[zoneId] = { ...(all[zoneId] || {}), [key]: on };
  await FilePilotAPI.saveSetting('siteOpts', JSON.stringify(all));
}

/**
 * The addresses to clear for these, as visitors reach them: a folder's index
 * page under the folder's own address too (/blog/ and /blog for
 * /blog/index.html), and on the site with and without "www." when the site
 * answers on both. Files are cleared by address; with "versions", their
 * ?v=… copies by prefix too.
 */
function expandUrls(/** @type {Zone} */ zone, /** @type {string[]} */ urls, /** @type {SiteOptions} */ opts) {
  /** @type {Set<string>} */
  const files = new Set();
  /** @type {Set<string>} */
  const prefixes = new Set();
  const hostsOf = (/** @type {string} */ host) => {
    const h = host.toLowerCase();
    if (!opts.bothHosts) return [h];
    if (h === zone.name) return [h, `www.${h}`];
    if (h === `www.${zone.name}`) return [h, zone.name];
    return [h];
  };
  for (const raw of urls) {
    let u;
    try {
      u = new URL(raw.trim());
    } catch (_) {
      continue;
    }
    const paths = [u.pathname];
    const index = u.pathname.match(/^(.*\/)index\.(html?|php)$/i);
    if (index) {
      paths.push(index[1]);
      if (index[1] !== '/') paths.push(index[1].replace(/\/$/, ''));
    }
    for (const host of hostsOf(u.hostname)) {
      for (const path of paths) {
        files.add(`${u.protocol}//${host}${path}${u.search}`);
        if (opts.versions) prefixes.add(`${host}${path}`);
      }
    }
  }
  return { files: [...files], prefixes: [...prefixes] };
}

/**
 * Clear these file addresses (with the copies `expandUrls` adds) and
 * everything under these folder addresses (on both hosts when asked); then
 * warm them up when asked. What Cloudflare was sent.
 */
export async function clearSet(
  /** @type {Zone} */ zone,
  /** @type {string[]} */ fileUrls,
  /** @type {string[]} */ folderUrls,
  /** @type {SiteOptions} */ opts,
  /** @type {Progress} */ progress = async () => true,
) {
  const { files, prefixes } = expandUrls(zone, fileUrls, opts);
  for (const f of folderUrls) {
    const p = prefixOf(f);
    const host = p.split('/')[0];
    prefixes.push(p);
    if (opts.bothHosts && host === zone.name) prefixes.push(`www.${p}`);
    if (opts.bothHosts && host === `www.${zone.name}`) prefixes.push(p.slice(4));
  }
  const unique = [...new Set(prefixes)];
  const total = files.length + unique.length;
  /** @type {{ files: string[], prefixes: string[] }} */
  const sent = { files: [], prefixes: [] };
  if (files.length) sent.files = (await purgeList(zone, files, 'files', (d, _t, text) => progress(d, total, text))).cleared;
  // Prefixes are written without the scheme; purgeList takes addresses.
  // Built already: folders end with "/", a file's ?v= copies are its own path.
  if (unique.length) sent.prefixes = (await purgeList(zone, unique.map((x) => `https://${x}`), 'prefixes', (d, _t, text) => progress(files.length + d, total, text), true)).cleared;
  if (opts.warm) await warmUp(zone, [...fileUrls, ...folderUrls], progress);
  return sent;
}

/** At most this many pages are loaded again after a clear. */
export const WARM_MAX = 30;

/** Pages loaded at once while warming up: quick, without crowding the site. */
const WARM_AT_ONCE = 4;
const WARM_HEADERS = { 'User-Agent': 'FilePilot cache warm-up' };

/**
 * Load pages again right after clearing them, so Cloudflare fetches them
 * now and the first visitor gets them from its cache. Nothing is downloaded
 * twice: only what was cleared (or, for everything, the home page and the
 * sitemap's pages). A few at once; Stop ends it.
 */
export async function warmUp(/** @type {Zone} */ zone, /** @type {string[]} */ urls, /** @type {Progress} */ progress = async () => true) {
  const list = [...new Set(urls)].filter((u) => /^https?:\/\//i.test(u)).slice(0, WARM_MAX);
  let ok = 0;
  let done = 0;
  let stopped = false;
  await eachAtOnce(list, WARM_AT_ONCE, async (url) => {
    if (stopped || !(await progress(done, list.length, `Warming up ${zone.name}…`))) {
      stopped = true;
      return;
    }
    try {
      const res = await FilePilotAPI.http(url, { method: 'GET', headers: WARM_HEADERS });
      if (res.status < 400) ok++;
    } catch (_) {
      // A page that does not load is left as it is.
    }
    done++;
  });
  return ok;
}

/** The <loc> addresses of a sitemap: its pages, and the sitemaps it lists (a sitemap index, as WordPress and Yoast make). */
async function sitemap(/** @type {string} */ url) {
  try {
    const res = await FilePilotAPI.http(url, { method: 'GET', headers: WARM_HEADERS });
    if (res.status >= 400) return { pages: [], maps: [] };
    const locs = [...String(res.body || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    const isMap = (/** @type {string} */ u) => /\.xml(\.gz)?(\?|$)/i.test(u);
    return { pages: locs.filter((u) => !isMap(u)), maps: locs.filter(isMap) };
  } catch (_) {
    return { pages: [], maps: [] };
  }
}

/** The pages to warm after clearing everything: the home page and up to 30 pages of the sitemap (through an index, its first 3 sitemaps). */
export async function sitePages(/** @type {Zone} */ zone) {
  const home = `https://${zone.name}/`;
  /** @type {string[]} */
  const pages = [home];
  const add = (/** @type {string[]} */ list) => {
    for (const u of list) if (!pages.includes(u)) pages.push(u);
  };
  // No sitemap: the home page.
  const top = await sitemap(`https://${zone.name}/sitemap.xml`);
  add(top.pages);
  for (const m of top.maps.slice(0, 3)) {
    if (pages.length >= WARM_MAX) break;
    add((await sitemap(m)).pages);
  }
  return pages.slice(0, WARM_MAX);
}
