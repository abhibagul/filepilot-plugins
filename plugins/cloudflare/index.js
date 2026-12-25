// Cloudflare: built by scripts/bundle.mjs from plugins/cloudflare/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── shared/format.js (plural) ─────────────────────────────────────────────────

// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

// ── plugins/cloudflare/src/api.js ─────────────────────────────────────────────

// Talking to Cloudflare: requests with retries, the sites (zones) of every account, clearing.

const API = 'https://api.cloudflare.com/client/v4';
/** Cloudflare takes up to 100 addresses or folders per request, on every plan. */
const BATCH = 100;
/** "Too many requests" (the free plan allows about 5 clears a minute): wait and try again, this many times. */
const RETRIES = 3;
const TOKEN_PAGE = 'https://dash.cloudflare.com/profile/api-tokens';
const FINISH_SETUP = 'https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/';
/** Sites looked up recently are reused for a minute (the panel draws often). */
const ZONES_FOR_MS = 60_000;
/** The first token is the "API token" setting; others are secrets of their own. */
const MAIN = 'main';

// ── Talking to Cloudflare ────────────────────────────────────────────────

/** What Cloudflare's answer means for you. */
function explain(/** @type {number} */ status, /** @type {{ code: number, message: string }[]} */ errors) {
  const codes = errors.map((e) => e.code);
  if (status === 429) return 'Cloudflare is limiting requests: wait a minute and try again';
  if (codes.includes(9109) || codes.includes(6003) || codes.includes(6111)) return 'Cloudflare does not accept this API token: check it was copied whole, or create a new one';
  if (codes.includes(10000) || status === 403) return 'The API token is not allowed to do this: give it Zone → Cache Purge → Purge (and Zone → Zone → Read) for this site';
  if (codes.includes(7003) || codes.includes(7000) || status === 404) return 'Cloudflare has no such site for this token';
  const said = errors.map((e) => e.message).filter(Boolean).join('; ');
  return said ? `Cloudflare: ${said}` : `Cloudflare answered ${status}`;
}

/** How long Cloudflare asks to wait before trying again (its Retry-After), in seconds. */
function retryAfter(/** @type {Record<string, string>} */ headers, /** @type {number} */ attempt) {
  const v = Object.entries(headers || {}).find(([k]) => k.toLowerCase() === 'retry-after');
  const n = v ? Number(v[1]) : NaN;
  return Math.min(60, Number.isFinite(n) && n >= 0 ? n : 15 * attempt);
}

/**
 * A Cloudflare API call with an account's token: its "result", or a clear
 * error. When Cloudflare says too many requests, it waits as asked and tries
 * again (`onWait` says so).
 */
async function cf(/** @type {string} */ accountId, /** @type {string} */ path, /** @type {{ method?: string, body?: unknown, onWait?: (seconds: number) => unknown }} */ options = {}) {
  const token = await tokenOf(accountId);
  if (!token) throw new Error('Add your Cloudflare API token first (the Cloudflare panel, or this plugin’s page → Settings)');
  const send = () =>
    FilePilotAPI.http(`${API}${path}`, {
      method: options.method || 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  let res = await send();
  for (let attempt = 1; res.status === 429 && attempt <= RETRIES; attempt++) {
    const wait = retryAfter(res.headers, attempt);
    if (options.onWait) await options.onWait(wait);
    await new Promise((r) => setTimeout(r, wait * 1000));
    res = await send();
  }
  /** @type {any} */
  let data = {};
  try {
    data = JSON.parse(res.body || '{}');
  } catch (_) {
    // Not JSON (a proxy's page): the status says enough.
  }
  if (!res.ok || data.success === false) throw new Error(explain(res.status, Array.isArray(data.errors) ? data.errors : []));
  return data.result;
}

/** @type {{ at: number, key: string, zones: Zone[], problems: { account: Account, message: string }[] } | null} */
let zoneCache = null;

/** Read the sites again next time (after a token is added or removed). */
function forgetZones() {
  zoneCache = null;
}

/** The sites all tokens reach, by name; tokens that fail are listed in `problems`. */
async function loadZones(fresh = false) {
  const list = await accounts();
  const key = JSON.stringify(await Promise.all(list.map(async (a) => [a.id, (await tokenOf(a.id)).slice(-6)])));
  if (!fresh && zoneCache && zoneCache.key === key && Date.now() - zoneCache.at < ZONES_FOR_MS) return zoneCache;
  /** @type {Zone[]} */
  const zones = [];
  /** @type {{ account: Account, message: string }[]} */
  const problems = [];
  for (const a of list) {
    try {
      for (let page = 1; page <= 10; page++) {
        const result = await cf(a.id, `/zones?per_page=50&page=${page}`);
        for (const z of result || []) {
          if (zones.some((x) => x.id === z.id)) continue; // reached by two tokens: the first one is used
          zones.push({
            id: z.id,
            name: z.name,
            status: z.status,
            plan: (z.plan && z.plan.name) || '',
            paused: !!z.paused,
            cfAccount: (z.account && z.account.name) || a.label,
            accountId: a.id,
          });
        }
        if (!result || result.length < 50) break;
      }
    } catch (e) {
      problems.push({ account: a, message: e instanceof Error ? e.message : String(e) });
    }
  }
  zones.sort((x, y) => x.name.localeCompare(y.name));
  zoneCache = { at: Date.now(), key, zones, problems };
  return zoneCache;
}

/** The sites all tokens reach; an error only when no token works at all. */
async function listZones(fresh = false) {
  const { zones, problems } = await loadZones(fresh);
  if (!zones.length && problems.length) throw new Error(problems[0].message);
  return zones;
}

/** The site an address's host belongs to ("www.shop.example.com" → shop.example.com or example.com). */
function zoneForHost(/** @type {Zone[]} */ zones, /** @type {string} */ host) {
  const h = host.toLowerCase().replace(/\.$/, '');
  return zones.filter((z) => h === z.name || h.endsWith(`.${z.name}`)).sort((a, b) => b.name.length - a.name.length)[0] || null;
}

const hostOf = (/** @type {string} */ url) => {
  try {
    return new URL(url).hostname;
  } catch (_) {
    return '';
  }
};

/** A site by its ID or name ("example.com", "https://www.example.com/"); empty: the main site. */
async function findZone(/** @type {string} */ wanted) {
  const w = (wanted || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const zones = await listZones();
  if (!w) {
    const main = await setting('zone');
    const z = zones.find((x) => x.id === main) || (zones.length === 1 ? zones[0] : undefined);
    if (!z) {
      throw new Error(zones.length ? 'Choose your main site (this plugin’s page → Settings), or name the site in the step' : 'Your tokens reach no sites: give them access to your sites in Cloudflare');
    }
    return z;
  }
  const z = zones.find((x) => x.id === w) || zoneForHost(zones, w);
  if (!z) throw new Error(`No token reaches ${wanted}: they reach ${zones.map((x) => x.name).join(', ') || 'no sites'}`);
  return z;
}

async function purgeEverything(/** @type {Zone} */ zone) {
  await cf(zone.accountId, `/zones/${zone.id}/purge_cache`, { method: 'POST', body: { purge_everything: true } });
}

/** A folder's address as Cloudflare clears it by prefix: "shop.example.com/css/" (no scheme, ends with /). */
function prefixOf(/** @type {string} */ url) {
  const p = url.trim().replace(/^https?:\/\//i, '').replace(/[?#].*$/, '');
  return p.endsWith('/') ? p : `${p}/`;
}

/** @typedef {(done: number, total: number, text?: string) => Promise<boolean>} Progress */

/**
 * Clear these addresses ("files") or everything under these folders
 * ("prefixes"), 100 at a time. What was cleared, and lines that are not addresses.
 */
async function purgeList(
  /** @type {Zone} */ zone,
  /** @type {string[]} */ lines,
  /** @type {'files' | 'prefixes'} */ kind = 'files',
  /** @type {Progress} */ progress = async () => true,
  /** Prefixes exactly as given (a file's ?v= copies), not made into folders. */ exact = false,
) {
  const isUrl = (/** @type {string} */ u) => /^https?:\/\/[^\s/]+/i.test(u) && !/\s/.test(u);
  const urls = [...new Set(lines.map((u) => u.trim()).filter(isUrl))];
  const skipped = lines.map((u) => u.trim()).filter((u) => u && !isUrl(u));
  if (urls.length === 0) throw new Error('No addresses to clear: they start with https://');
  const keys = kind === 'prefixes' ? [...new Set(urls.map((u) => (exact ? u.replace(/^https?:\/\//i, '') : prefixOf(u))))] : urls;
  /** @type {string[]} */
  const cleared = [];
  for (let i = 0; i < keys.length; i += BATCH) {
    if (!(await progress(i, keys.length))) break;
    const batch = keys.slice(i, i + BATCH);
    await cf(zone.accountId, `/zones/${zone.id}/purge_cache`, {
      method: 'POST',
      body: { [kind]: batch },
      onWait: (seconds) => progress(i, keys.length, `Cloudflare asks to wait ${seconds} s before clearing more…`),
    });
    cleared.push(...batch);
  }
  return { cleared, skipped };
}

// ── plugins/cloudflare/src/accounts.js ────────────────────────────────────────

// Cloudflare accounts: the API tokens FilePilot keeps, one per account.

/** @typedef {{ id: string, label: string }} Account */
/** @typedef {{ id: string, name: string, status: string, plan: string, paused: boolean, cfAccount: string, accountId: string }} Zone */

async function setting(/** @type {string} */ key) {
  return ((await FilePilotAPI.getSetting(key)) || '').trim();
}

async function readJson(/** @type {string} */ key, /** @type {any} */ fallback) {
  try {
    const v = await FilePilotAPI.getSetting(key);
    return v ? JSON.parse(v) : fallback;
  } catch (_) {
    return fallback;
  }
}

async function tokenOf(/** @type {string} */ accountId) {
  return accountId === MAIN ? await setting('token') : ((await FilePilotAPI.getSecret(`token.${accountId}`)) || '').trim();
}

/** The accounts with a token: the main one (the setting) first. */
async function accounts() {
  /** @type {Account[]} */
  const saved = (await readJson('accounts', [])).filter((/** @type {any} */ a) => a && typeof a.id === 'string');
  /** @type {Account[]} */
  const list = [];
  if (await setting('token')) list.push(saved.find((a) => a.id === MAIN) || { id: MAIN, label: 'Main' });
  for (const a of saved) if (a.id !== MAIN && (await tokenOf(a.id))) list.push(a);
  return list;
}

async function addAccount(/** @type {string} */ label, /** @type {string} */ token) {
  const list = await accounts();
  const id = list.some((a) => a.id === MAIN) ? `a${Date.now().toString(36)}` : MAIN;
  const name = label.trim() || (id === MAIN ? 'Main' : `Account ${list.length + 1}`);
  if (id === MAIN) await FilePilotAPI.saveSetting('token', token);
  else await FilePilotAPI.saveSecret(`token.${id}`, token);
  /** @type {Account[]} */
  const saved = await readJson('accounts', []);
  await FilePilotAPI.saveSetting('accounts', JSON.stringify([...saved.filter((a) => a.id !== id), { id, label: name }]));
  forgetZones();
  return { id, label: name };
}

async function removeAccount(/** @type {string} */ id) {
  if (id === MAIN) await FilePilotAPI.saveSetting('token', '');
  else await FilePilotAPI.saveSecret(`token.${id}`, '');
  /** @type {Account[]} */
  const saved = await readJson('accounts', []);
  await FilePilotAPI.saveSetting('accounts', JSON.stringify(saved.filter((a) => a.id !== id)));
  forgetZones();
}

// ── plugins/cloudflare/src/places.js ──────────────────────────────────────────

// Where files are on the web: a connection's website, web roots, folders learned before; finding the sites of chosen files.

const norm = (/** @type {string} */ p) => p.replace(/\\/g, '/').replace(/\/+$/, '');

/** The address of a file on the server, from a site's address and folder; null when it is not inside. */
function urlOf(/** @type {string} */ address, /** @type {string} */ root, /** @type {string} */ path) {
  const p = norm(path);
  const r = norm(root || '');
  if (r && !(p === r || p.startsWith(`${r}/`))) return null;
  const rest = (r ? p.slice(r.length) : p) || '/';
  const encoded = rest
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return address.replace(/\/+$/, '') + (encoded.startsWith('/') ? encoded : `/${encoded}`);
}

/** Folders a website is usually served from. */
const WEB_ROOTS = ['public_html', 'public', 'htdocs', 'httpdocs', 'www', 'html', 'web', 'webroot', 'wwwroot', 'dist', 'build', '_site'];

/** The folder a site is probably served from, for a file in it (a folder counts as a place inside itself). */
function guessRoot(/** @type {string} */ path, /** @type {string} */ siteName, isDir = false) {
  const parts = norm(path).split('/');
  if (!isDir) parts.pop();
  for (let i = parts.length - 1; i > 0; i--) if (WEB_ROOTS.includes(parts[i].toLowerCase())) return parts.slice(0, i + 1).join('/') || '/';
  if (siteName) {
    const i = parts.findIndex((p) => p.toLowerCase() === siteName.toLowerCase() || p.toLowerCase() === `www.${siteName.toLowerCase()}`);
    if (i > 0) return parts.slice(0, i + 1).join('/');
  }
  return parts.join('/') || '/';
}

/**
 * A site named in the path, as shared hosting lays out several domains
 * (/home/u/domains/example.com/public_html/…): its web address, or null.
 */
function fromPath(/** @type {Zone[]} */ zones, /** @type {string} */ path) {
  const parts = norm(path).split('/');
  for (let i = parts.length - 1; i > 0; i--) {
    const seg = parts[i].toLowerCase();
    const zone = zones.find((z) => seg === z.name || seg === `www.${z.name}`);
    if (!zone) continue;
    // The web root under it (public_html, public…), else the domain's folder itself.
    let root = parts.slice(0, i + 1).join('/');
    for (let j = i + 1; j < parts.length; j++) {
      if (WEB_ROOTS.includes(parts[j].toLowerCase())) {
        root = parts.slice(0, j + 1).join('/');
        break;
      }
    }
    const url = urlOf(`https://${seg}`, root, path);
    return url ? { zone, url } : null;
  }
  return null;
}

/** @typedef {{ conn: string, server: string | null, root: string, address: string, zoneId: string }} Learned */

/** The site of a file in a folder learned earlier on this connection (the deepest folder wins). */
function fromLearned(/** @type {Learned[]} */ learned, /** @type {Zone[]} */ zones, /** @type {string} */ conn, /** @type {string} */ path) {
  /** @type {{ zone: Zone, url: string, depth: number } | null} */
  let best = null;
  for (const l of learned) {
    if (l.conn !== conn) continue;
    const zone = zones.find((z) => z.id === l.zoneId);
    const url = zone ? urlOf(l.address, l.root, path) : null;
    if (zone && url && (!best || norm(l.root).length > best.depth)) best = { zone, url, depth: norm(l.root).length };
  }
  return best;
}

/**
 * Where each chosen file is: its site and address, the host no token
 * reaches (`missing`), or neither.
 */
async function locateAll(/** @type {any[]} */ chosen, /** @type {Zone[]} */ zones, /** @type {string} */ conn, /** @type {{ url: string, root: string } | null} */ website) {
  /** @type {Learned[]} */
  const learned = await readJson('folders', []);
  // Version 1.0 kept one website address and server folder, for any server.
  const [oldSite, oldRoot] = [await setting('site'), await setting('root')];
  return chosen.map((f) => {
    // 1. The connection's website (FilePilot gave the file its address; a website set just now applies here).
    const url = website ? urlOf(website.url, website.root, f.path) : f.url;
    if (url) {
      const zone = zoneForHost(zones, hostOf(url));
      return zone ? { f, zone, url } : { f, missing: hostOf(url) };
    }
    // 2. The site's name in the path; 3. a folder learned before.
    const found = fromPath(zones, f.path) || fromLearned(learned, zones, conn, f.path);
    if (found) return { f, zone: found.zone, url: found.url };
    const old = oldSite ? urlOf(oldSite, oldRoot, f.path) : null;
    const oldZone = old ? zoneForHost(zones, hostOf(old)) : null;
    return old && oldZone ? { f, zone: oldZone, url: old } : { f };
  });
}

/**
 * Each chosen file's site and web address: found by itself, else asked once
 * (the connection's website, or which site a folder is). Null when the
 * person cancels.
 */
async function resolveChosen(/** @type {any} */ ctx, /** @type {Zone[]} */ zones, /** @type {string} */ submit) {
  const chosen = ctx.files;
  const conn = ctx.connection ? ctx.connection.id || ctx.connection.name : 'local';
  /** @type {{ url: string, root: string } | null} */
  let website = null;
  let located = await locateAll(chosen, zones, conn, website);
  const first = located.find((l) => !l.zone && !l.missing);
  if (first) {
    const f = first.f;
    const lower = norm(f.path).toLowerCase();
    const guess = zones.find((z) => lower.includes(z.name.toLowerCase()));
    const root = guessRoot(f.path, guess ? guess.name : '', f.isDir);
    if (ctx.connection && !ctx.connection.website) {
      // The connection has no website yet: FilePilot asks for it and saves it in the connection.
      website = await ctx.askWebsite({ url: guess ? `https://${guess.name}` : '', root });
      if (!website) return null;
    } else {
      // This computer, or a folder outside the connection's website: which site is it?
      const rest = norm(f.path).slice(root === '/' ? 0 : root.length) || '/';
      const answer = await ctx.ask({
        title: `Which site is ${f.isDir ? 'this folder' : 'this file'} on?`,
        message: `FilePilot remembers it for this folder and the folders inside it${ctx.server ? ` on ${ctx.server}` : ''}.`,
        submit,
        fields: [
          { key: 'zone', label: 'Site', type: 'select', options: zones.map((z) => ({ value: z.id, label: z.name })), default: (guess || zones[0]).id },
          { key: 'address', label: 'Website address', placeholder: 'https://example.com', help: 'Where visitors open the site.', default: guess ? `https://${guess.name}` : '', required: true },
          {
            key: 'root',
            label: 'Server folder of the site',
            help: `The folder served at the website address (its index.html or index.php is here). With this folder, ${f.name} is at ${guess ? `https://${guess.name}` : 'the website address'}${rest}.`,
            default: root,
            required: true,
          },
        ],
      });
      if (!answer) return null;
      const address = String(answer.address || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^/\s]+/i.test(address)) throw new Error('The website address starts with https://');
      /** @type {Learned[]} */
      const learned = await readJson('folders', []);
      const entry = { conn, server: ctx.server, root: norm(String(answer.root || '')) || '/', address, zoneId: String(answer.zone) };
      await FilePilotAPI.saveSetting('folders', JSON.stringify([...learned.filter((l) => !(l.conn === conn && l.root === entry.root)), entry]));
    }
    located = await locateAll(chosen, zones, conn, website);
  }
  return located;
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

// ── plugins/cloudflare/src/clears.js ──────────────────────────────────────────

// What a site's clears include (both hosts, versions, the pages that show a file) and warming pages up after.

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
async function allOptions() {
  /** @type {Record<string, Partial<SiteOptions>>} */
  const saved = await readJson('siteOpts', {});
  // Version 1.1 before options: the list of sites cleared after uploads.
  /** @type {Record<string, boolean>} */
  const older = await readJson('autoClear', {});
  for (const [id, on] of Object.entries(older)) if (on && !saved[id]) saved[id] = { autoClear: true };
  return saved;
}

async function siteOptions(/** @type {string} */ zoneId) {
  return /** @type {SiteOptions} */ ({ ...DEFAULT_OPTIONS, ...((await allOptions())[zoneId] || {}) });
}

async function setSiteOption(/** @type {string} */ zoneId, /** @type {keyof SiteOptions} */ key, /** @type {boolean} */ on) {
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
async function clearSet(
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
const WARM_MAX = 30;

/** Pages loaded at once while warming up: quick, without crowding the site. */
const WARM_AT_ONCE = 4;
const WARM_HEADERS = { 'User-Agent': 'FilePilot cache warm-up' };

/**
 * Load pages again right after clearing them, so Cloudflare fetches them
 * now and the first visitor gets them from its cache. Nothing is downloaded
 * twice: only what was cleared (or, for everything, the home page and the
 * sitemap's pages). A few at once; Stop ends it.
 */
async function warmUp(/** @type {Zone} */ zone, /** @type {string[]} */ urls, /** @type {Progress} */ progress = async () => true) {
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
async function sitePages(/** @type {Zone} */ zone) {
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

// ── plugins/cloudflare/src/speed.js ───────────────────────────────────────────

// A site's traffic, its speed settings and the cache rules FilePilot adds for folders.

/** A GraphQL Analytics query with an account's token: its data, or a clear error. */
async function gql(/** @type {string} */ accountId, /** @type {string} */ query, /** @type {Record<string, unknown>} */ variables) {
  const token = await tokenOf(accountId);
  const res = await FilePilotAPI.http(`${API}/graphql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  /** @type {any} */
  let data = {};
  try {
    data = JSON.parse(res.body || '{}');
  } catch (_) {
    // Not JSON.
  }
  const errors = Array.isArray(data.errors) ? data.errors : [];
  if (!res.ok || errors.length || !data.data) {
    const said = errors.map((/** @type {any} */ e) => String(e.message || '')).join('; ');
    if (res.status === 403 || /not authorized|authz|permission/i.test(said)) throw new Error('The token needs Zone → Analytics → Read');
    throw new Error(said ? `Cloudflare: ${said}` : `Cloudflare answered ${res.status}`);
  }
  return data.data;
}

const STATS_QUERY = `query FilePilotSiteStats($zone: string, $since: Date, $until: Date) {
  viewer { zones(filter: { zoneTag: $zone }) {
    httpRequests1dGroups(limit: 8, filter: { date_geq: $since, date_leq: $until }) {
      sum { requests cachedRequests bytes cachedBytes threats }
    }
  } }
}`;

/** @typedef {{ requests: number, cachedRequests: number, bytes: number, cachedBytes: number, threats: number }} Stats */

/** A site's traffic over the last 7 days, added up. */
async function siteStats(/** @type {Zone} */ zone) {
  const day = (/** @type {number} */ back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
  const data = await gql(zone.accountId, STATS_QUERY, { zone: zone.id, since: day(6), until: day(0) });
  const groups = (data && data.viewer && data.viewer.zones && data.viewer.zones[0] && data.viewer.zones[0].httpRequests1dGroups) || [];
  /** @type {Stats} */
  const total = { requests: 0, cachedRequests: 0, bytes: 0, cachedBytes: 0, threats: 0 };
  for (const g of groups) for (const k of /** @type {(keyof Stats)[]} */ (Object.keys(total))) total[k] += Number((g.sum || {})[k]) || 0;
  return total;
}

const bytesText = (/** @type {number} */ n) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
};
const countText = (/** @type {number} */ n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n));

/** Browser cache times people pick (Cloudflare's browser_cache_ttl values, in seconds; 0: what your server says). */
const BROWSER_TTL = [
  [0, 'What your server says'],
  [1800, '30 minutes'],
  [14400, '4 hours'],
  [86400, '1 day'],
  [604800, '1 week'],
  [2678400, '1 month'],
  [31536000, '1 year'],
];

/** The cache rules FilePilot added ("Cache everything in a folder"), told apart by their description. */
const RULE_TAG = 'FilePilot: cache everything under ';

/** @typedef {{ rulesetId: string | null, rules: { id: string, folder: string }[] }} FolderRules */

/** The site's cache rules FilePilot made, and the ruleset they live in. */
async function folderRules(/** @type {Zone} */ zone) {
  try {
    const r = await cf(zone.accountId, `/zones/${zone.id}/rulesets/phases/http_request_cache_settings/entrypoint`);
    return {
      rulesetId: r && r.id ? String(r.id) : null,
      rules: ((r && r.rules) || [])
        .filter((/** @type {any} */ x) => typeof x.description === 'string' && x.description.startsWith(RULE_TAG))
        .map((/** @type {any} */ x) => ({ id: String(x.id), folder: x.description.slice(RULE_TAG.length) })),
    };
  } catch (e) {
    // No cache rules yet: the ruleset is made with the first one.
    if (/no such site/i.test(e instanceof Error ? e.message : '')) return { rulesetId: null, rules: [] };
    throw e;
  }
}

/** "/blog" → "/blog/": a folder of the site, as cache rules match it. */
function folderPath(/** @type {string} */ input) {
  let p = input.trim().replace(/^https?:\/\/[^/]+/i, '').replace(/[?#].*$/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  if (!p.endsWith('/')) p = `${p}/`;
  if (!/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(p) || p.includes('"')) throw new Error('A folder is a path like /assets/ or /wp-content/uploads/');
  return p;
}

/** Add a rule: Cloudflare caches every file under this folder. Other rules of the site are left as they are. */
async function addFolderRule(/** @type {Zone} */ zone, /** @type {string} */ folder) {
  const rule = {
    description: `${RULE_TAG}${folder}`,
    expression: `starts_with(http.request.uri.path, "${folder}")`,
    action: 'set_cache_settings',
    action_parameters: { cache: true },
    enabled: true,
  };
  const { rulesetId, rules } = await folderRules(zone);
  if (rules.some((r) => r.folder === folder)) return;
  if (rulesetId) await cf(zone.accountId, `/zones/${zone.id}/rulesets/${rulesetId}/rules`, { method: 'POST', body: rule });
  // No cache rules yet: this makes the site's list with this one rule (there are none to keep).
  else await cf(zone.accountId, `/zones/${zone.id}/rulesets/phases/http_request_cache_settings/entrypoint`, { method: 'PUT', body: { rules: [rule] } });
}

async function removeFolderRule(/** @type {Zone} */ zone, /** @type {string} */ ruleId) {
  const { rulesetId, rules } = await folderRules(zone);
  // Only a rule FilePilot made.
  if (!rulesetId || !rules.some((r) => r.id === ruleId)) return;
  await cf(zone.accountId, `/zones/${zone.id}/rulesets/${rulesetId}/rules/${ruleId}`, { method: 'DELETE' });
}

/** What Cloudflare's cache-status header says, in words. */
function cacheVerdict(/** @type {Record<string, string>} */ headers) {
  const h = (/** @type {string} */ k) => {
    const e = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === k);
    return e ? String(e[1]) : '';
  };
  const status = h('cf-cache-status').toUpperCase();
  const age = Number(h('age')) || 0;
  const ageText = age >= 3600 ? `${Math.round(age / 3600)} h` : age >= 60 ? `${Math.round(age / 60)} min` : `${age} s`;
  if (!h('cf-ray')) return { status: /** @type {'warn'} */ ('warn'), cached: false, text: 'Not served through Cloudflare (the site is not live on Cloudflare, or the address is wrong)' };
  switch (status) {
    case 'HIT':
      return { status: /** @type {'ok'} */ ('ok'), cached: true, text: `Cached (HIT)${age ? `, stored ${ageText} ago` : ''}` };
    case 'STALE':
    case 'UPDATING':
      return { status: /** @type {'ok'} */ ('ok'), cached: true, text: `Cached (${status}): an older copy while Cloudflare gets a fresh one` };
    case 'REVALIDATED':
      return { status: /** @type {'ok'} */ ('ok'), cached: true, text: 'Cached (REVALIDATED): your server confirmed the copy is current' };
    case 'MISS':
      return { status: /** @type {'warn'} */ ('warn'), cached: false, text: 'Not cached yet (MISS): fetched from your server; the next visit gets it from Cloudflare' };
    case 'EXPIRED':
      return { status: /** @type {'warn'} */ ('warn'), cached: false, text: 'Expired (EXPIRED): fetched fresh from your server' };
    case 'BYPASS':
      return { status: /** @type {'warn'} */ ('warn'), cached: false, text: 'Not cached (BYPASS): your server or a rule says not to' + (h('cache-control') ? ` (cache-control: ${h('cache-control')})` : '') };
    case 'DYNAMIC':
      return { status: /** @type {'warn'} */ ('warn'), cached: false, text: 'Not cached (DYNAMIC): Cloudflare does not cache this kind of file by default (HTML, for one). Cache everything in a folder changes that' };
    default:
      return { status: /** @type {'warn'} */ ('warn'), cached: false, text: status ? `Cache status ${status}` : 'Cloudflare gave no cache status' };
  }
}

/** Set a Cloudflare setting of a site; its value after. */
async function setZoneSetting(/** @type {Zone} */ zone, /** @type {string} */ name, /** @type {unknown} */ value) {
  try {
    const r = await cf(zone.accountId, `/zones/${zone.id}/settings/${name}`, { method: 'PATCH', body: { value } });
    return r && r.value;
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    throw new Error(/not allowed/.test(text) ? 'The token may not change this setting: give it Zone → Zone Settings → Edit' : text);
  }
}

/** A zone setting's value, or '' when the token may not read it. */
async function zoneSetting(/** @type {Zone} */ zone, /** @type {string} */ name) {
  try {
    const r = await cf(zone.accountId, `/zones/${zone.id}/settings/${name}`);
    return r && r.value !== undefined && r.value !== null ? String(r.value) : '';
  } catch (_) {
    return '';
  }
}

// ── plugins/cloudflare/src/history.js ─────────────────────────────────────────

// The last clears, for the panel.

/** @typedef {{ zone: string, what: string, at: string, via: string }} Clear */

async function remember(/** @type {Zone} */ zone, /** @type {string} */ what, /** @type {string} */ via) {
  /** @type {Clear[]} */
  const list = await readJson('history', []);
  list.unshift({ zone: zone.name, what, at: new Date().toISOString(), via });
  await FilePilotAPI.saveSetting('history', JSON.stringify(list.slice(0, 60)));
}

const ago = (/** @type {string} */ iso) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!(mins >= 1)) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return new Date(iso).toLocaleDateString();
};

// ── plugins/cloudflare/src/steps.js ───────────────────────────────────────────

// Workflow steps.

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

// ── plugins/cloudflare/src/commands.js ────────────────────────────────────────

// Right-click and command palette: clear these files and folders, is it cached, clear a whole site.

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

// ── plugins/cloudflare/src/auto-clear.js ──────────────────────────────────────

// After changes on servers: clear the sites that ask for it; a token that stops working, said once.

/**
 * Files changed on servers (uploaded, deleted, renamed, back from the bin):
 * for the sites with "Clear after I change files" on, their addresses are
 * cleared, a few seconds after the changes stop. A rename clears the old
 * address. Never a question: only what is found by itself.
 */
FilePilotAPI.onChange(async (changes) => {
  const all = await allOptions();
  if (!Object.values(all).some((o) => o && o.autoClear)) return;
  const zones = await listZones();
  /** @type {Map<string, { zone: Zone, files: string[], folders: string[], via: Set<string>, kinds: Set<string> }>} */
  const groups = new Map();
  /** @type {Map<string, any[]>} */
  const byConn = new Map();
  for (const c of changes) {
    // A rename is cleared at its old address (the new one was never cached).
    const item = c.change === 'rename' && c.from ? { ...c, path: c.from, url: c.fromUrl || null, name: c.from.split('/').pop() } : c;
    const conn = c.connection ? c.connection.id || c.connection.name : 'local';
    byConn.set(conn, [...(byConn.get(conn) || []), item]);
  }
  for (const [conn, list] of byConn) {
    for (const l of await locateAll(list, zones, conn, null)) {
      if (!l.zone || !l.url || !(all[l.zone.id] && all[l.zone.id].autoClear)) continue;
      const g = groups.get(l.zone.id) || { zone: l.zone, files: [], folders: [], via: new Set(), kinds: new Set() };
      // A renamed item may have been a folder: its old address is cleared as a folder too.
      if (l.f.isDir || l.f.change === 'rename') g.folders.push(l.url);
      if (!l.f.isDir) g.files.push(l.url);
      if (l.f.connection) g.via.add(l.f.connection.name);
      g.kinds.add(l.f.change || 'upload');
      groups.set(l.zone.id, g);
    }
  }
  if (!groups.size) return;
  /** @type {string[]} */
  const said = [];
  /** @type {string[]} */
  const failed = [];
  for (const g of groups.values()) {
    // One site that cannot be cleared does not keep the others from it.
    try {
      await clearSet(g.zone, g.files, g.folders, await siteOptions(g.zone.id));
    } catch (e) {
      failed.push(`${g.zone.name}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    const what = [g.files.length && plural(g.files.length, 'file'), g.folders.length && !g.kinds.has('rename') && plural(g.folders.length, 'folder')].filter(Boolean).join(' and ') || plural(g.folders.length, 'item');
    const how = [...g.kinds].map((k) => ({ upload: 'upload', delete: 'delete', rename: 'rename', restore: 'restore' })[k] || k).join(', ');
    await remember(g.zone, what, `After ${how}${g.via.size ? ` · ${[...g.via].join(', ')}` : ''}`);
    said.push(`${what} on ${g.zone.name}`);
  }
  if (failed.length && !said.length) throw new Error(`Not cleared after your changes: ${failed.join('; ')}`);
  return `cleared ${said.join(', ')} after your changes${failed.length ? `; not cleared: ${failed.join('; ')}` : ''}`;
});

// ── A token that stops working: said once, soon after FilePilot starts ────

const tokenCheck = typeof setTimeout === 'function' ? setTimeout(async () => {
  try {
    if (!(await accounts()).length) return;
    const { problems } = await loadZones(true);
    for (const p of problems) await FilePilotAPI.notify(`Token “${p.account.label}” no longer works`, `${p.message}. Its sites are not cleared until you fix it (Cloudflare panel → Tokens).`);
  } catch (_) {
    // Offline: said when it is used.
  }
}, 20000) : null;
// (Never keeps a test run waiting.)
if (tokenCheck && typeof (/** @type {any} */ (tokenCheck)).unref === 'function') /** @type {any} */ (tokenCheck).unref();

// ── shared/html.js (esc, icon) ────────────────────────────────────────────────

// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** One of FilePilot's icons, by its Lucide name (e.g. "RefreshCw"). */
const icon = (name) => `<i data-icon="${name}"></i>`;

// ── plugins/cloudflare/src/panel.js ───────────────────────────────────────────

// The panel: the list of sites, a site's page (clear, settings, activity), the tokens; a table when it is wide.

/** What the panel shows: the list, a site, the tokens. */
let view = /** @type {'list' | 'site' | 'tokens'} */ ('list');
let shown = '';
/** How a site's page clears: pages (addresses) or a folder. */
let clearMode = /** @type {'pages' | 'folder'} */ ('pages');
/** The wide table's filter. */
let tableFilter = /** @type {'all' | 'attention' | 'notlive'} */ ('all');
/** @type {{ kind: 'ok' | 'error' | 'info', text: string } | null} */
let notice = null;
/** The shown site's settings: 'on' / 'off' and its level, or '' when the token may not read them. */
let devMode = '';
let level = '';
/** Always Online 'on' / 'off', the browser cache time in seconds ('' when unknown). */
let alwaysOnline = '';
let browserTtl = '';
/** @type {FolderRules | null | 'no-right'} */
let rulesState = null;
/** @type {Stats | string | null} the last 7 days, or why there are none */
let statsState = null;
let settingsFor = '';
/** The site page's tab. */
let siteTab = /** @type {'clear' | 'settings' | 'activity'} */ ('clear');
const say = () =>
  notice
    ? `<div class="fp-notice ${notice.kind}">${icon(notice.kind === 'error' ? 'CircleAlert' : notice.kind === 'ok' ? 'CircleCheck' : 'Info')}<div>${esc(notice.text)}</div></div>`
    : '';
const back = `<div class="fp-row"><button class="quiet small" data-action="list">${icon('ChevronLeft')} All sites</button></div>`;

/** A site's state in words, its light and its badge. */
function stateOf(/** @type {Zone} */ z) {
  if (z.paused) return { dot: '', text: 'Paused in Cloudflare', badge: '<span class="fp-badge">Paused</span>' };
  if (z.status !== 'active') return { dot: 'warn', text: 'Not live on Cloudflare yet', badge: '<span class="fp-badge warn">Not live yet</span>' };
  return { dot: 'ok', text: 'Active', badge: '<span class="fp-badge ok"><span class="fp-dot ok"></span> Active</span>' };
}

/** Everything a site's page shows from Cloudflare, read at once. */
async function readSiteSettings(/** @type {Zone} */ zone) {
  settingsFor = zone.id;
  const [dev, lvl, online, ttl, rules, stats] = await Promise.all([
    zoneSetting(zone, 'development_mode'),
    zoneSetting(zone, 'security_level'),
    zoneSetting(zone, 'always_online'),
    zoneSetting(zone, 'browser_cache_ttl'),
    folderRules(zone).catch(() => /** @type {'no-right'} */ ('no-right')),
    zone.status === 'active' ? siteStats(zone).catch((e) => (e instanceof Error ? e.message : String(e))) : Promise.resolve('Traffic shows once the site is live on Cloudflare.'),
  ]);
  devMode = dev === 'on' ? 'on' : dev ? 'off' : '';
  level = lvl;
  alwaysOnline = online;
  browserTtl = ttl;
  rulesState = rules;
  statsState = stats;
}

function connectForm(/** @type {boolean} */ first) {
  return `<div class="fp-card">
    ${first ? '' : '<h2>Add a token</h2><p class="fp-small fp-soft">For another Cloudflare account, e.g. a client’s.</p>'}
    <div class="fp-field"><label>Name</label><input name="label" placeholder="${first ? 'My account' : 'Client name'}"></div>
    <div class="fp-field"><label>API token</label><input name="token" type="password" placeholder="Paste the token" autocomplete="off">
      <span class="fp-hint">Zone → Zone → Read and Zone → Cache Purge → Purge. <a href="${TOKEN_PAGE}">Create a token</a></span></div>
    <button class="primary" data-action="add-token">${icon('Plug')} ${first ? 'Connect' : 'Add token'}</button>
  </div>`;
}

/** The list of sites (side bar), grouped by Cloudflare account when there are several. */
function listView(/** @type {Zone[]} */ zones, /** @type {Clear[]} */ history) {
  const cfAccounts = [...new Set(zones.map((z) => z.cfAccount))];
  const row = (/** @type {Zone} */ z) => {
    const s = stateOf(z);
    const last = history.find((h) => h.zone === z.name);
    const sub = s.dot === 'ok' ? [z.plan, last ? `cleared ${ago(last.at)}` : ''].filter(Boolean).join(' · ') : s.text;
    return `<li data-filter-item="sites" data-filter-text="${esc(`${z.name} ${z.cfAccount} ${s.text}`)}"><button class="fp-item" data-action="site:${esc(z.id)}">
      <span class="fp-dot ${s.dot}"></span>
      <span class="fp-item-main"><span class="fp-item-title">${esc(z.name)}</span><span class="fp-item-sub">${esc(sub)}</span></span>
      <span class="fp-chevron">${icon('ChevronRight')}</span></button></li>`;
  };
  const lists =
    cfAccounts.length > 1
      ? cfAccounts
          .map((a) => {
            const mine = zones.filter((z) => z.cfAccount === a);
            return `<div class="fp-stack" style="gap:6px" data-filter-item="sites" data-filter-text="${esc(`${a} ${mine.map((z) => z.name).join(' ')}`)}"><h3>${esc(a)}</h3><ul class="fp-list">${mine.map(row).join('')}</ul></div>`;
          })
          .join('')
      : `<ul class="fp-list">${zones.map(row).join('')}</ul>`;
  const recent = history.slice(0, 4);
  return `<div class="fp-narrow fp-stack" style="gap:10px">
    ${zones.length > 5 ? '<input type="search" data-filter="sites" placeholder="Search sites…" aria-label="Search sites">' : ''}
    ${lists}
    <p class="fp-small fp-muted" data-filter-empty="sites">No site matches.</p>
    ${
      recent.length
        ? `<h3>Last clears</h3><ul class="fp-list">${recent
            .map((h) => `<li><div class="fp-item-main"><span class="fp-item-title">${esc(h.zone)} · ${esc(h.what)}</span><span class="fp-item-sub">${esc(h.via)}</span></div><span class="fp-small fp-muted">${esc(ago(h.at))}</span></li>`)
            .join('')}</ul>`
        : ''
    }
    <p class="fp-small fp-soft">Right-click files or folders on a server → <b>Clear from Cloudflare cache</b>.</p>
  </div>`;
}

/** The table of all sites (the panel opened wide, in a tab). */
function tableView(/** @type {Zone[]} */ zones, /** @type {Clear[]} */ history) {
  const many = new Set(zones.map((z) => z.cfAccount)).size > 1;
  const attention = (/** @type {Zone} */ z) => z.paused || z.status !== 'active';
  const counts = { all: zones.length, attention: zones.filter(attention).length, notlive: zones.filter((z) => z.status !== 'active').length };
  const pick = zones.filter((z) => (tableFilter === 'all' ? true : tableFilter === 'notlive' ? z.status !== 'active' : attention(z)));
  const chip = (/** @type {'all' | 'attention' | 'notlive'} */ id, /** @type {string} */ label) =>
    `<button class="small ${tableFilter === id ? 'primary' : ''}" data-action="table:${id}">${label} · ${counts[id]}</button>`;
  const rows = pick
    .map((z) => {
      const s = stateOf(z);
      const last = history.find((h) => h.zone === z.name);
      return `<tr data-filter-item="sites" data-filter-text="${esc(`${z.name} ${z.cfAccount} ${s.text}`)}">
        <th scope="row" style="font-weight:600;font-size:12.5px;color:var(--fp-text)">${esc(z.name)}</th>
        ${many ? `<td class="fp-soft">${esc(z.cfAccount)}</td>` : ''}
        <td>${s.badge}</td><td class="fp-soft">${esc(z.plan)}</td>
        <td class="fp-soft">${last ? `${esc(ago(last.at))} · ${esc(last.what)}` : '—'}</td>
        <td class="num"><div class="fp-row nowrap" style="justify-content:flex-end;gap:6px">
          <button class="small" data-action="site:${esc(z.id)}">Open</button>
          ${
            z.status === 'active'
              ? `<button class="small danger" data-action="all:${esc(z.id)}" data-confirm="Clear everything Cloudflare keeps for ${esc(z.name)}? Visitors get fresh files; the first visits are slower." data-confirm-label="Clear everything">Clear everything</button>`
              : ''
          }
        </div></td></tr>`;
    })
    .join('');
  return `<div class="fp-wide fp-stack" style="gap:12px">
    <div class="fp-between"><div class="fp-row">${chip('all', 'All')}${chip('attention', 'Needs attention')}${chip('notlive', 'Not live yet')}</div>
      <input type="search" data-filter="sites" placeholder="Search sites…" aria-label="Search sites" style="max-width:240px"></div>
    <div class="fp-table-box"><table>
      <thead><tr><th scope="col">Site</th>${many ? '<th scope="col">Account</th>' : ''}<th scope="col">Status</th><th scope="col">Plan</th><th scope="col">Last cleared</th><th scope="col" class="num">Actions</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${pick.length ? '' : '<p class="fp-small fp-muted">No site here.</p>'}
    <p class="fp-small fp-muted" data-filter-empty="sites">No site matches.</p>
  </div>`;
}

/**
 * A settings row: a label that explains itself on hover or keyboard focus,
 * and a control at the end. (The tooltip hangs on the row's text box, not
 * on the label, which cuts long words short.)
 */
const row = (/** @type {string} */ label, /** @type {string} */ tip, /** @type {string} */ control) =>
  `<li><div class="fp-item-main tip-start tip-below" tabindex="0" data-tip="${esc(tip)}"><span class="fp-item-title fp-explained">${label}</span></div>${control}</li>`;

const sw = (/** @type {string} */ label, /** @type {boolean} */ on, /** @type {string} */ action, extra = '') =>
  `<button class="fp-switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-action="${action}"${extra}></button>`;

const NEEDS_SETTINGS = '<span class="fp-small fp-muted tip-end tip-below" data-tip="Give the token Zone → Zone Settings → Edit to change this from FilePilot." tabindex="0">Not allowed</span>';

/** The Clear tab: everything, pages or a folder. */
function clearTab(/** @type {Zone} */ zone, /** @type {SiteOptions} */ opts) {
  const tile = (/** @type {string} */ action, /** @type {string} */ ic, /** @type {string} */ label, /** @type {boolean} */ on, extra = '') =>
    `<button class="${on ? 'primary' : ''}" data-action="${action}" ${extra} style="height:52px;flex-direction:column;gap:3px;padding:0 4px;min-width:0;font-size:11.5px">${icon(ic)}${label}</button>`;
  const prod = opts.production ? ' This is a production site.' : '';
  const also = [opts.bothHosts && 'www. and non-www', 'folder pages (/blog/ for /blog/index.html)', opts.versions && '?v= copies', opts.warm && 'then warms them up'].filter(Boolean).join(', ');
  return `<div class="fp-stack" style="gap:10px">
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">
      ${tile('purge-all', 'RefreshCw', 'Everything', false, `data-confirm="Clear everything Cloudflare keeps for ${esc(zone.name)}?${prod} Visitors get fresh files; the first visits are slower." data-confirm-label="Clear everything"`)}
      ${tile('mode:pages', 'FileText', 'Pages', clearMode === 'pages')}
      ${tile('mode:folder', 'Folder', 'A folder', clearMode === 'folder')}
    </div>
    ${
      clearMode === 'pages'
        ? `<textarea name="urls" aria-label="Page or file addresses, one per line" placeholder="https://${esc(zone.name)}/&#10;https://${esc(zone.name)}/css/site.css" style="min-height:58px"></textarea>
           <button data-action="purge-pages">${icon('Send')} Clear these pages</button>`
        : `<input name="folder" aria-label="Folder address" placeholder="https://${esc(zone.name)}/blog/">
           <button data-action="purge-folder">${icon('Send')} Clear this folder</button>`
    }
    <p class="fp-small fp-muted"><span class="fp-explained tip-start tip-below" tabindex="0" data-tip="Clearing a page also clears: ${esc(also)}. Change it under Settings.">What a clear includes</span> · Or right-click files on your server.</p>
  </div>`;
}

/** The Settings tab: Cloudflare's settings of the site, and FilePilot's. */
function settingsTab(/** @type {Zone} */ zone, /** @type {SiteOptions} */ opts) {
  const underAttack = level === 'under_attack';
  const rules = rulesState && rulesState !== 'no-right' ? rulesState.rules : [];
  const ttlSelect =
    browserTtl !== ''
      ? `<select name="ttl" data-action="browser-ttl" aria-label="Browser cache time" style="width:86px;flex-shrink:0;padding:0 6px">${(BROWSER_TTL.some(([v]) => String(v) === browserTtl) ? BROWSER_TTL : [...BROWSER_TTL, [Number(browserTtl), `${browserTtl} s`]])
          .map(([v, label]) => `<option value="${v}"${String(v) === browserTtl ? ' selected' : ''}>${v === 0 ? 'Server’s' : String(label).replace('minutes', 'min')}</option>`)
          .join('')}</select>`
      : NEEDS_SETTINGS;
  const folders =
    rulesState === 'no-right'
      ? `<p class="fp-small fp-muted">To cache whole folders, give the token Zone → Cache Rules → Edit.</p>`
      : `${rules.length ? `<ul class="fp-list">${rules
          .map((r) => `<li><span class="fp-item-main fp-mono">${esc(r.folder)}</span><button class="small quiet" data-action="rule-remove:${esc(r.id)}" data-confirm="Stop caching everything under ${esc(r.folder)} on ${esc(zone.name)}?" data-confirm-label="Stop">Stop</button></li>`)
          .join('')}</ul>` : ''}
        <div class="fp-row nowrap"><input name="rulefolder" placeholder="/assets/" aria-label="Folder to cache whole"><button data-action="rule-add">${icon('Plus')} Add</button></div>`;
  return `<div class="fp-stack" style="gap:14px">
    <div class="fp-stack" style="gap:6px"><h3>On Cloudflare</h3>
      <ul class="fp-list">
        ${row('Pause caching', 'Development Mode: Cloudflare stops caching for 3 hours, so your changes show at once. It ends by itself.', devMode ? sw('Pause caching', devMode === 'on', `dev-${devMode === 'on' ? 'off' : 'on'}`) : NEEDS_SETTINGS)}
        ${row('Under attack', 'Every visitor sees a check page for a few seconds first. For a site being flooded; turning it off goes back to the security level before.', level ? sw('Under attack', underAttack, `attack-${underAttack ? 'off' : 'on'}`, underAttack ? '' : ` data-confirm="Turn on Under attack for ${esc(zone.name)}?${opts.production ? ' This is a production site.' : ''} Every visitor sees a check page for a few seconds; turn it off when the attack is over." data-confirm-label="Turn on"`) : NEEDS_SETTINGS)}
        ${row('Always Online', 'When your server is down, visitors see Cloudflare’s saved copy of your pages.', alwaysOnline ? sw('Always Online', alwaysOnline === 'on', `online-${alwaysOnline === 'on' ? 'off' : 'on'}`) : NEEDS_SETTINGS)}
        ${row('Browser cache', 'How long visitors’ browsers keep files before asking again. “Server’s” follows your server’s own cache headers.', ttlSelect)}
      </ul>
    </div>
    <details${rules.length ? ' open' : ''}><summary><span class="fp-explained" data-tip="Cloudflare normally skips HTML and some other files. A folder here is cached whole, as your server’s cache headers allow. Your other cache rules stay as they are." tabindex="0">Folders cached whole</span>${rules.length ? ` <span class="fp-badge">${rules.length}</span>` : ''}</summary>
      <div class="fp-stack" style="gap:8px">${folders}</div>
    </details>
    <div class="fp-stack" style="gap:6px"><h3>In FilePilot</h3>
      <ul class="fp-list">
        ${row('Clear after changes', 'Files you upload, delete or rename on your servers are cleared from this site a few seconds later (for files FilePilot can tie to the site: the connection’s Website, or the site’s name in the path).', sw('Clear after changes', opts.autoClear, `opt:autoClear:${!opts.autoClear}`))}
        ${row('Warm up after clearing', 'Loads the cleared pages again right away, so the first visitor gets them quickly from Cloudflare.', sw('Warm up after clearing', opts.warm, `opt:warm:${!opts.warm}`))}
        ${row('www. and non-www', `Clears ${esc(zone.name)} and www.${esc(zone.name)} together, as a site usually answers on both.`, sw('www. and non-www', opts.bothHosts, `opt:bothHosts:${!opts.bothHosts}`))}
        ${row('Versioned copies', 'Also clears copies with a query string, like style.css?v=3, which Cloudflare keeps apart.', sw('Versioned copies', opts.versions, `opt:versions:${!opts.versions}`))}
        ${row('Production site', 'Clear everything and Under attack say it is a production site when they ask. Set by itself when you clear files from a connection marked production.', sw('Production site', opts.production, `opt:production:${!opts.production}`))}
      </ul>
    </div>
  </div>`;
}

/** The Activity tab: traffic, the last clears, the folders it learned. */
async function activityTab(/** @type {Zone} */ zone) {
  /** @type {Clear[]} */
  const history = (await readJson('history', [])).filter((/** @type {Clear} */ h) => h.zone === zone.name).slice(0, 8);
  /** @type {Learned[]} */
  const learned = (await readJson('folders', [])).filter((/** @type {Learned} */ l) => l.zoneId === zone.id);
  let stats = '';
  if (typeof statsState === 'string') stats = `<p class="fp-small fp-muted">${esc(statsState)}</p>`;
  else if (statsState) {
    const t = statsState;
    const pct = t.requests ? Math.round((t.cachedRequests / t.requests) * 100) : 0;
    const stat = (/** @type {string} */ value, /** @type {string} */ label, /** @type {string} */ tip) =>
      `<div class="fp-stat" data-tip="${esc(tip)}" tabindex="0"><span class="fp-stat-value">${value}</span><span class="fp-stat-label">${label}</span></div>`;
    stats = `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">
      ${stat(countText(t.requests), 'Requests', 'Every page, file and picture asked for, over the last 7 days.')}
      ${stat(t.requests ? `${pct}%` : '—', 'From cache', 'Requests Cloudflare answered itself, without asking your server.')}
      ${stat(bytesText(t.cachedBytes), 'Data saved', 'Sent by Cloudflare from its cache: your server did not have to send it.')}
      ${stat(countText(t.threats), 'Threats', 'Requests Cloudflare stopped as threats.')}
    </div>`;
  }
  return `<div class="fp-stack" style="gap:14px">
    <div class="fp-stack" style="gap:6px"><h3>Last 7 days</h3>${stats}</div>
    <div class="fp-stack" style="gap:6px"><h3>Last clears</h3>
      ${
        history.length
          ? `<ul class="fp-list">${history
              .map((h) => `<li><div class="fp-item-main"><span class="fp-item-title">${esc(h.what)}</span><span class="fp-item-sub">${esc(h.via)}</span></div><span class="fp-small fp-muted">${esc(ago(h.at))}</span></li>`)
              .join('')}</ul>`
          : '<p class="fp-small fp-muted">Nothing cleared here yet.</p>'
      }
    </div>
    <div class="fp-stack" style="gap:6px"><h3><span class="fp-explained tip-start tip-below" tabindex="0" data-tip="Right-click and automatic clears find this site from a connection’s Website (its settings), or the site’s name in the path. These are folders you told it about.">Folders it learned</span></h3>
      ${
        learned.length
          ? `<ul class="fp-list">${learned
              .map((l) => `<li><div class="fp-item-main"><span class="fp-item-title">${esc(l.server || 'This computer')}</span><span class="fp-item-sub">${esc(l.root)}</span></div><button class="small quiet" data-action="forget:${esc(encodeURIComponent(l.conn))}:${esc(encodeURIComponent(l.root))}">Forget</button></li>`)
              .join('')}</ul>`
          : '<p class="fp-small fp-muted">None: files are found from connections’ websites.</p>'
      }
    </div>
  </div>`;
}

/** One site's page: its name and state, then three tabs. */
async function siteView(/** @type {Zone} */ zone) {
  if (settingsFor !== zone.id) await readSiteSettings(zone);
  const s = stateOf(zone);
  const opts = await siteOptions(zone.id);
  const tab = (/** @type {string} */ id, /** @type {string} */ label) => `<button role="tab" aria-selected="${siteTab === id}" data-action="tab:${id}">${label}</button>`;
  const body = siteTab === 'settings' ? settingsTab(zone, opts) : siteTab === 'activity' ? await activityTab(zone) : clearTab(zone, opts);
  return `<div class="fp-stack" style="gap:12px">
    ${back}
    <div class="fp-stack" style="gap:5px">
      <h1 style="overflow-wrap:anywhere">${esc(zone.name)}</h1>
      <div class="fp-row" style="gap:6px">${s.badge}${opts.production ? '<span class="fp-badge warn" data-tip="Marked as a production site: clearing everything asks twice." tabindex="0">Production</span>' : ''}<span class="fp-small fp-muted">${esc([zone.plan, zone.cfAccount].filter(Boolean).join(' · '))}</span></div>
    </div>
    ${
      zone.status !== 'active'
        ? `<div class="fp-notice warn">${icon('TriangleAlert')}<div><span class="fp-explained" tabindex="0" data-tip="The domain’s nameservers still point to your host, so visitors don’t go through Cloudflare and clearing changes nothing for them.">Not live on Cloudflare yet</span> · <a href="${FINISH_SETUP}">How to finish</a></div></div>`
        : ''
    }
    ${zone.paused ? `<div class="fp-notice info">${icon('Info')}<div>Paused in Cloudflare: visitors reach your server directly.</div></div>` : ''}
    ${say()}
    <div class="fp-tabs" role="tablist" aria-label="${esc(zone.name)}">${tab('clear', 'Clear')}${tab('settings', 'Settings')}${tab('activity', 'Activity')}</div>
    ${body}
  </div>`;
}

/** The tokens: one per Cloudflare account. */
async function tokensView(/** @type {Zone[]} */ zones) {
  const list = await accounts();
  const problems = zoneCache ? zoneCache.problems : [];
  return `<div class="fp-stack" style="gap:12px">
    ${back}
    <h1>Tokens</h1>
    <p class="fp-small fp-soft">One API token per Cloudflare account. The sites of all of them show together; each site uses the token that reaches it.</p>
    ${say()}
    <ul class="fp-list">${list
      .map((a) => {
        const p = problems.find((x) => x.account.id === a.id);
        const n = zones.filter((z) => z.accountId === a.id).length;
        return `<li><span class="fp-tile ${p ? 'error' : 'ok'}">${icon(p ? 'CircleAlert' : 'KeyRound')}</span><div class="fp-item-main"><span class="fp-item-title">${esc(a.label)}</span>
          <span class="fp-item-sub" style="white-space:normal">${esc(p ? p.message : plural(n, 'site'))}</span></div>
          <button class="small danger" data-action="remove-token:${esc(a.id)}" data-confirm="Remove the token “${esc(a.label)}” from FilePilot? Its sites leave the list. The token itself stays in Cloudflare." data-confirm-label="Remove">Remove</button></li>`;
      })
      .join('')}</ul>
    ${connectForm(false)}
  </div>`;
}

FilePilotAPI.registerPanel('sites', {
  title: 'Cloudflare',
  icon: 'Cloud',
  render: async () => {
    if (!(await accounts()).length) {
      view = 'list';
      return `${say()}<div class="fp-empty">${icon('Cloud')}<h2>Connect Cloudflare</h2>
        <p>Paste an API token, and your Cloudflare sites show here. FilePilot keeps the token in your system’s keychain.</p></div>${connectForm(true)}`;
    }
    const { zones, problems } = await loadZones();
    if (view === 'tokens') return tokensView(zones);
    const zone = view === 'site' ? zones.find((z) => z.id === shown) : undefined;
    if (zone) return siteView(zone);
    view = 'list';
    /** @type {Clear[]} */
    const history = await readJson('history', []);
    const broken = problems.length
      ? `<div class="fp-notice error">${icon('CircleAlert')}<div>${problems.map((p) => `<b>${esc(p.account.label)}</b>: ${esc(p.message)}`).join('<br>')}</div></div>`
      : '';
    const top = `<div class="fp-between"><span class="fp-row nowrap" style="gap:7px;min-width:0"><span class="fp-dot ${problems.length ? 'warn' : 'ok'}"></span><span class="fp-truncate" title="${problems.length ? 'Some tokens do not work' : 'Connected to Cloudflare'}"><b>${plural(zones.length, 'site')}</b></span></span>
      <span class="fp-row nowrap" style="gap:2px"><button class="quiet small icon" data-action="refresh" aria-label="Refresh" title="Refresh">${icon('RefreshCw')}</button><button class="quiet small" data-action="tokens">${icon('KeyRound')} Tokens</button></span></div>`;
    if (!zones.length) {
      return `${say()}${top}${broken}<div class="fp-empty">${icon('CloudOff')}<h2>No sites for ${problems.length ? 'working tokens' : 'this token'}</h2><p>In Cloudflare, edit the token: Zone Resources → Include → your sites.</p></div>`;
    }
    return `${say()}${top}${broken}${listView(zones, history)}${tableView(zones, history)}`;
  },
  onAction: async (action, values) => {
    notice = null;
    try {
      if (action === 'add-token') {
        const token = String(values.token || '').trim();
        if (!token) {
          notice = { kind: 'error', text: 'Paste the token first' };
          return;
        }
        const a = await addAccount(String(values.label || ''), token);
        const { zones, problems } = await loadZones(true);
        const p = problems.find((x) => x.account.id === a.id);
        if (p) notice = { kind: 'error', text: `${a.label}: ${p.message}` };
        else {
          notice = { kind: 'ok', text: `${a.label} connected: ${plural(zones.filter((z) => z.accountId === a.id).length, 'site')}` };
          if (!(await setting('zone')) && zones[0]) await FilePilotAPI.saveSetting('zone', zones[0].id);
        }
      } else if (action.startsWith('remove-token:')) {
        await removeAccount(action.slice('remove-token:'.length));
        notice = { kind: 'ok', text: 'Token removed' };
      } else if (action === 'tokens') {
        view = 'tokens';
      } else if (action === 'list') {
        view = 'list';
      } else if (action === 'refresh') {
        await loadZones(true);
        settingsFor = '';
      } else if (action.startsWith('table:')) {
        tableFilter = /** @type {any} */ (action.slice(6));
      } else if (action.startsWith('site:')) {
        view = 'site';
        shown = action.slice(5);
        clearMode = 'pages';
        siteTab = 'clear';
      } else if (action.startsWith('tab:')) {
        siteTab = /** @type {any} */ (action.slice(4));
      } else if (action.startsWith('opt:')) {
        const [, key, value] = action.split(':');
        if (!['autoClear', 'warm', 'bothHosts', 'versions', 'production'].includes(key)) return;
        await setSiteOption(shown, /** @type {keyof SiteOptions} */ (key), value === 'true');
      } else if (action.startsWith('mode:')) {
        clearMode = action === 'mode:folder' ? 'folder' : 'pages';
      } else if (action.startsWith('all:')) {
        const zone = await findZone(action.slice(4));
        await purgeEverything(zone);
        await remember(zone, 'Everything', 'Cloudflare panel');
        notice = { kind: 'ok', text: `Cleared everything Cloudflare keeps for ${zone.name}` };
      } else if (action.startsWith('forget:')) {
        const [, conn, root] = action.split(':').map((x) => decodeURIComponent(x));
        /** @type {Learned[]} */
        const learned = await readJson('folders', []);
        await FilePilotAPI.saveSetting('folders', JSON.stringify(learned.filter((l) => !(l.conn === conn && l.root === root))));
        notice = { kind: 'ok', text: 'Forgotten: right-click there asks again' };
      } else {
        const zone = await findZone(shown);
        if (action === 'purge-all') {
          await purgeEverything(zone);
          await remember(zone, 'Everything', 'Cloudflare panel');
          const opts = await siteOptions(zone.id);
          const warmed = opts.warm ? await warmUp(zone, await sitePages(zone)) : 0;
          notice = { kind: 'ok', text: `Cleared everything Cloudflare keeps for ${zone.name}${opts.warm ? `; warmed up ${plural(warmed, 'page')}` : ''}` };
        } else if (action === 'purge-pages' || action === 'purge-folder') {
          const folders = action === 'purge-folder';
          const lines = (folders ? [String(values.folder || '')] : String(values.urls || '').split(/\r?\n/)).map((u) => u.trim()).filter(Boolean);
          const isUrl = (/** @type {string} */ u) => /^https?:\/\/[^\s/]+/i.test(u) && !/\s/.test(u);
          const urls = lines.filter(isUrl);
          const skipped = lines.length - urls.length;
          if (!urls.length) throw new Error('No addresses to clear: they start with https://');
          await clearSet(zone, folders ? [] : urls, folders ? urls : [], await siteOptions(zone.id));
          const what = plural(urls.length, folders ? 'folder' : 'address', folders ? 'folders' : 'addresses');
          await remember(zone, what, 'Cloudflare panel');
          notice = { kind: 'ok', text: `Cleared ${what}${skipped ? `; left out ${skipped} line(s) that are not addresses` : ''}` };
        } else if (action === 'dev-on' || action === 'dev-off') {
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/development_mode`, { method: 'PATCH', body: { value: action === 'dev-on' ? 'on' : 'off' } });
          devMode = r && r.value === 'on' ? 'on' : 'off';
          await remember(zone, devMode === 'on' ? 'Caching paused (3 h)' : 'Caching on again', 'Cloudflare panel');
          notice = { kind: 'ok', text: devMode === 'on' ? 'Caching paused for 3 hours: your changes show at once' : 'Caching is on again' };
        } else if (action === 'attack-on') {
          if (level && level !== 'under_attack') await FilePilotAPI.saveSetting(`level-before-${zone.id}`, level);
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/security_level`, { method: 'PATCH', body: { value: 'under_attack' } });
          level = (r && r.value) || 'under_attack';
          await remember(zone, 'Under attack on', 'Cloudflare panel');
          notice = { kind: 'ok', text: 'Under attack is on: visitors are checked before they reach the site' };
        } else if (action === 'online-on' || action === 'online-off') {
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/always_online`, { method: 'PATCH', body: { value: action === 'online-on' ? 'on' : 'off' } });
          alwaysOnline = r && r.value === 'on' ? 'on' : 'off';
          notice = { kind: 'ok', text: alwaysOnline === 'on' ? 'Always Online is on' : 'Always Online is off' };
        } else if (action === 'browser-ttl') {
          const ttl = Number(values.ttl);
          if (!BROWSER_TTL.some(([v]) => v === ttl)) throw new Error('Choose a browser cache time from the list');
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/browser_cache_ttl`, { method: 'PATCH', body: { value: ttl } });
          browserTtl = String(r && r.value !== undefined ? r.value : ttl);
          notice = { kind: 'ok', text: `Browser cache: ${(BROWSER_TTL.find(([v]) => v === ttl) || [0, ''])[1]}` };
        } else if (action === 'rule-add') {
          const folder = folderPath(String(values.rulefolder || ''));
          await addFolderRule(zone, folder);
          rulesState = await folderRules(zone);
          await remember(zone, `Cache everything under ${folder}`, 'Cloudflare panel');
          notice = { kind: 'ok', text: `Everything under ${folder} is cached now. Clear that folder to start fresh.` };
        } else if (action.startsWith('rule-remove:')) {
          await removeFolderRule(zone, action.slice('rule-remove:'.length));
          rulesState = await folderRules(zone);
          notice = { kind: 'ok', text: 'That folder is cached as usual again' };
        } else if (action === 'attack-off') {
          const before = (await setting(`level-before-${zone.id}`)) || 'medium';
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/security_level`, { method: 'PATCH', body: { value: before } });
          level = (r && r.value) || before;
          await remember(zone, 'Under attack off', 'Cloudflare panel');
          notice = { kind: 'ok', text: `Under attack is off (security level back to ${level})` };
        }
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      const which = action.startsWith('dev-')
        ? 'pause caching'
        : action.startsWith('attack-')
          ? 'switch Under attack'
          : action.startsWith('online-')
            ? 'switch Always Online'
            : action === 'browser-ttl'
              ? 'change the browser cache'
              : '';
      const rules = action.startsWith('rule-') && /not allowed/.test(text);
      notice = {
        kind: 'error',
        text: rules ? 'The token may not change cache rules: give it Zone → Cache Rules → Edit' : which && /not allowed/.test(text) ? `The token may not ${which}: give it Zone → Zone Settings → Edit` : text,
      };
    }
  },
});

// ── plugins/cloudflare/src/main.js ────────────────────────────────────────────

// Cloudflare for FilePilot: clear Cloudflare's cache after you upload, for
// all your sites, in one or several Cloudflare accounts.
//
// Which site a file belongs to, in this order:
//   1. its connection's website (connection settings → Website), which FilePilot
//      turns into the file's web address;
//   2. the site's name in its path (…/domains/example.com/public_html/…);
//   3. a folder learned earlier on that connection;
//   4. else it asks: the connection's website (saved there by FilePilot), or,
//      when the connection already has another website, the site of that folder.
//
// The panel: a list of sites and a page per site in the side bar; a table of
// all sites when it is wide (opened in a tab).

FilePilotAPI.registerSetting('token', {
  label: 'API token',
  type: 'password',
  required: true,
  group: 'Account',
  placeholder: 'Paste your Cloudflare API token',
  help: 'A custom token with Zone → Zone → Read and Zone → Cache Purge → Purge, for the sites you want. Optional: Zone → Zone Settings → Edit (pause caching, Under attack, Always Online, browser cache), Zone → Analytics → Read (traffic), Zone → Cache Rules → Edit (cache everything in a folder). More accounts: the Cloudflare panel → Tokens.',
  link: { label: 'Create a token', url: TOKEN_PAGE },
});
FilePilotAPI.registerSetting('zone', {
  label: 'Main site',
  type: 'select',
  group: 'Account',
  help: 'Used by workflow steps that name no site.',
  options: async () => (await listZones()).map((z) => ({ value: z.id, label: z.name })),
});

// ── Test settings ─────────────────────────────────────────────────────────

FilePilotAPI.registerCheck(async () => {
  const list = await accounts();
  if (!list.length) return { ok: false, message: 'No API token yet', details: ['Paste a token above, or in the Cloudflare panel.'] };
  const { zones, problems } = await loadZones(true);
  /** @type {string[]} */
  const details = [];
  for (const a of list) {
    const p = problems.find((x) => x.account.id === a.id);
    const n = zones.filter((z) => z.accountId === a.id).length;
    details.push(p ? `${a.label}: ${p.message}` : `${a.label}: ${plural(n, 'site')}`);
  }
  if (problems.length) {
    return { ok: false, message: problems.length === list.length ? (list.length === 1 ? problems[0].message : 'No token works') : `${plural(problems.length, 'token')} of ${list.length} do not work`, details };
  }
  if (!zones.length) return { ok: false, message: 'The token works but reaches no sites', details: [...details, 'In Cloudflare, edit the token: Zone Resources → Include → your sites (or All zones).'] };
  const pending = zones.filter((z) => z.status !== 'active').length;
  return {
    ok: true,
    message: `Connected: ${plural(zones.length, 'site')}${list.length > 1 ? ` in ${list.length} accounts` : ''}${pending ? `, ${pending} not live on Cloudflare yet` : ''}`,
    details,
  };
});

// For the tests (not used by FilePilot).
if (typeof module !== 'undefined') module.exports = { urlOf, guessRoot, prefixOf, explain, zoneForHost, fromPath };
