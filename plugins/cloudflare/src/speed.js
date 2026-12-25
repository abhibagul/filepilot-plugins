// A site's traffic, its speed settings and the cache rules FilePilot adds for folders.

import { tokenOf } from './accounts.js';
import { API, cf } from './api.js';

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
export async function siteStats(/** @type {Zone} */ zone) {
  const day = (/** @type {number} */ back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
  const data = await gql(zone.accountId, STATS_QUERY, { zone: zone.id, since: day(6), until: day(0) });
  const groups = (data && data.viewer && data.viewer.zones && data.viewer.zones[0] && data.viewer.zones[0].httpRequests1dGroups) || [];
  /** @type {Stats} */
  const total = { requests: 0, cachedRequests: 0, bytes: 0, cachedBytes: 0, threats: 0 };
  for (const g of groups) for (const k of /** @type {(keyof Stats)[]} */ (Object.keys(total))) total[k] += Number((g.sum || {})[k]) || 0;
  return total;
}

export const bytesText = (/** @type {number} */ n) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
};
export const countText = (/** @type {number} */ n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n));

/** Browser cache times people pick (Cloudflare's browser_cache_ttl values, in seconds; 0: what your server says). */
export const BROWSER_TTL = [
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
export async function folderRules(/** @type {Zone} */ zone) {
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
export function folderPath(/** @type {string} */ input) {
  let p = input.trim().replace(/^https?:\/\/[^/]+/i, '').replace(/[?#].*$/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  if (!p.endsWith('/')) p = `${p}/`;
  if (!/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(p) || p.includes('"')) throw new Error('A folder is a path like /assets/ or /wp-content/uploads/');
  return p;
}

/** Add a rule: Cloudflare caches every file under this folder. Other rules of the site are left as they are. */
export async function addFolderRule(/** @type {Zone} */ zone, /** @type {string} */ folder) {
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

export async function removeFolderRule(/** @type {Zone} */ zone, /** @type {string} */ ruleId) {
  const { rulesetId, rules } = await folderRules(zone);
  // Only a rule FilePilot made.
  if (!rulesetId || !rules.some((r) => r.id === ruleId)) return;
  await cf(zone.accountId, `/zones/${zone.id}/rulesets/${rulesetId}/rules/${ruleId}`, { method: 'DELETE' });
}

/** What Cloudflare's cache-status header says, in words. */
export function cacheVerdict(/** @type {Record<string, string>} */ headers) {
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
export async function setZoneSetting(/** @type {Zone} */ zone, /** @type {string} */ name, /** @type {unknown} */ value) {
  try {
    const r = await cf(zone.accountId, `/zones/${zone.id}/settings/${name}`, { method: 'PATCH', body: { value } });
    return r && r.value;
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    throw new Error(/not allowed/.test(text) ? 'The token may not change this setting: give it Zone → Zone Settings → Edit' : text);
  }
}

/** A zone setting's value, or '' when the token may not read it. */
export async function zoneSetting(/** @type {Zone} */ zone, /** @type {string} */ name) {
  try {
    const r = await cf(zone.accountId, `/zones/${zone.id}/settings/${name}`);
    return r && r.value !== undefined && r.value !== null ? String(r.value) : '';
  } catch (_) {
    return '';
  }
}
