// Talking to Cloudflare: requests with retries, the sites (zones) of every account, clearing.

import { accounts, setting, tokenOf } from './accounts.js';

export const API = 'https://api.cloudflare.com/client/v4';
/** Cloudflare takes up to 100 addresses or folders per request, on every plan. */
const BATCH = 100;
/** "Too many requests" (the free plan allows about 5 clears a minute): wait and try again, this many times. */
const RETRIES = 3;
export const TOKEN_PAGE = 'https://dash.cloudflare.com/profile/api-tokens';
export const FINISH_SETUP = 'https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/';
/** Sites looked up recently are reused for a minute (the panel draws often). */
const ZONES_FOR_MS = 60_000;
/** The first token is the "API token" setting; others are secrets of their own. */
export const MAIN = 'main';

// ── Talking to Cloudflare ────────────────────────────────────────────────

/** What Cloudflare's answer means for you. */
export function explain(/** @type {number} */ status, /** @type {{ code: number, message: string }[]} */ errors) {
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
export async function cf(/** @type {string} */ accountId, /** @type {string} */ path, /** @type {{ method?: string, body?: unknown, onWait?: (seconds: number) => unknown }} */ options = {}) {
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
export let zoneCache = null;

/** Read the sites again next time (after a token is added or removed). */
export function forgetZones() {
  zoneCache = null;
}

/** The sites all tokens reach, by name; tokens that fail are listed in `problems`. */
export async function loadZones(fresh = false) {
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
export async function listZones(fresh = false) {
  const { zones, problems } = await loadZones(fresh);
  if (!zones.length && problems.length) throw new Error(problems[0].message);
  return zones;
}

/** The site an address's host belongs to ("www.shop.example.com" → shop.example.com or example.com). */
export function zoneForHost(/** @type {Zone[]} */ zones, /** @type {string} */ host) {
  const h = host.toLowerCase().replace(/\.$/, '');
  return zones.filter((z) => h === z.name || h.endsWith(`.${z.name}`)).sort((a, b) => b.name.length - a.name.length)[0] || null;
}

export const hostOf = (/** @type {string} */ url) => {
  try {
    return new URL(url).hostname;
  } catch (_) {
    return '';
  }
};

/** A site by its ID or name ("example.com", "https://www.example.com/"); empty: the main site. */
export async function findZone(/** @type {string} */ wanted) {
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

export async function purgeEverything(/** @type {Zone} */ zone) {
  await cf(zone.accountId, `/zones/${zone.id}/purge_cache`, { method: 'POST', body: { purge_everything: true } });
}

/** A folder's address as Cloudflare clears it by prefix: "shop.example.com/css/" (no scheme, ends with /). */
export function prefixOf(/** @type {string} */ url) {
  const p = url.trim().replace(/^https?:\/\//i, '').replace(/[?#].*$/, '');
  return p.endsWith('/') ? p : `${p}/`;
}

/** @typedef {(done: number, total: number, text?: string) => Promise<boolean>} Progress */

/**
 * Clear these addresses ("files") or everything under these folders
 * ("prefixes"), 100 at a time. What was cleared, and lines that are not addresses.
 */
export async function purgeList(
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
