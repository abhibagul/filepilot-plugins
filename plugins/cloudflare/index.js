// @ts-check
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

FilePilotAPI.registerSetting('token', {
  label: 'API token',
  type: 'password',
  required: true,
  group: 'Account',
  placeholder: 'Paste your Cloudflare API token',
  help: 'A custom token with Zone → Zone → Read and Zone → Cache Purge → Purge, for the sites you want. Add Zone → Zone Settings → Edit to pause caching and switch Under attack from FilePilot. More accounts: the Cloudflare panel → Tokens.',
  link: { label: 'Create a token', url: TOKEN_PAGE },
});
FilePilotAPI.registerSetting('zone', {
  label: 'Main site',
  type: 'select',
  group: 'Account',
  help: 'Used by workflow steps that name no site.',
  options: async () => (await listZones()).map((z) => ({ value: z.id, label: z.name })),
});

// ── Accounts (tokens) ────────────────────────────────────────────────────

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
  zoneCache = null;
  return { id, label: name };
}

async function removeAccount(/** @type {string} */ id) {
  if (id === MAIN) await FilePilotAPI.saveSetting('token', '');
  else await FilePilotAPI.saveSecret(`token.${id}`, '');
  /** @type {Account[]} */
  const saved = await readJson('accounts', []);
  await FilePilotAPI.saveSetting('accounts', JSON.stringify(saved.filter((a) => a.id !== id)));
  zoneCache = null;
}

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
async function purgeList(/** @type {Zone} */ zone, /** @type {string[]} */ lines, /** @type {'files' | 'prefixes'} */ kind = 'files', /** @type {Progress} */ progress = async () => true) {
  const isUrl = (/** @type {string} */ u) => /^https?:\/\/[^\s/]+/i.test(u) && !/\s/.test(u);
  const urls = [...new Set(lines.map((u) => u.trim()).filter(isUrl))];
  const skipped = lines.map((u) => u.trim()).filter((u) => u && !isUrl(u));
  if (urls.length === 0) throw new Error('No addresses to clear: they start with https://');
  const keys = kind === 'prefixes' ? [...new Set(urls.map(prefixOf))] : urls;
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

// ── Where files are: web roots, learned folders ──────────────────────────

const norm = (/** @type {string} */ p) => p.replace(/\\/g, '/').replace(/\/+$/, '');
const plural = (/** @type {number} */ n, /** @type {string} */ word) => `${n} ${word}${n === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;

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

// ── The last clears ──────────────────────────────────────────────────────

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

// ── Workflow step ─────────────────────────────────────────────────────────

FilePilotAPI.registerStep('purge', async (params, ctx) => {
  const zone = await findZone(String(params.zone || ''));
  if (params.what === 'urls' || params.what === 'folders') {
    const folders = params.what === 'folders';
    const { cleared, skipped } = await purgeList(zone, String(params.urls || '').split(/\r?\n/), folders ? 'prefixes' : 'files', (done, total, text) =>
      ctx.progress(done, total, text || `Clearing ${folders ? 'folders' : 'addresses'} on ${zone.name}`),
    );
    for (const s of skipped) await ctx.log(`Left out (not an address): ${s}`);
    const what = plural(cleared.length, folders ? 'folder' : 'address');
    await remember(zone, what, 'Workflow');
    return { message: `Cleared ${what} on ${zone.name}`, details: cleared };
  }
  await purgeEverything(zone);
  await remember(zone, 'Everything', 'Workflow');
  await ctx.log(`Cleared everything Cloudflare keeps for ${zone.name}`);
  return `Cleared everything on ${zone.name}`;
});

// ── Right-click: clear these files and folders ────────────────────────────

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

FilePilotAPI.registerCommand('purge-files', async (ctx) => {
  const chosen = ctx.files;
  if (chosen.length === 0) throw new Error('Choose the files or folders to clear');
  const zones = await listZones();
  if (!zones.length) throw new Error('Your tokens reach no sites: give them access to your sites in Cloudflare');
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
      if (!website) return;
    } else {
      // This computer, or a folder outside the connection's website: which site is it?
      const rest = norm(f.path).slice(root === '/' ? 0 : root.length) || '/';
      const answer = await ctx.ask({
        title: `Which site is ${f.isDir ? 'this folder' : 'this file'} on?`,
        message: `FilePilot remembers it for this folder and the folders inside it${ctx.server ? ` on ${ctx.server}` : ''}.`,
        submit: 'Clear cache',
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
      if (!answer) return;
      const address = String(answer.address || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^/\s]+/i.test(address)) throw new Error('The website address starts with https://');
      /** @type {Learned[]} */
      const learned = await readJson('folders', []);
      const entry = { conn, server: ctx.server, root: norm(String(answer.root || '')) || '/', address, zoneId: String(answer.zone) };
      await FilePilotAPI.saveSetting('folders', JSON.stringify([...learned.filter((l) => !(l.conn === conn && l.root === entry.root)), entry]));
    }
    located = await locateAll(chosen, zones, conn, website);
  }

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
    if (g.files.length) {
      const r = await purgeList(g.zone, g.files, 'files', (d, _t, text) => ctx.progress(done + d, total, text || `Clearing on ${g.zone.name}`));
      cleared.push(...r.cleared.map((u) => ({ text: tag + u, status: /** @type {'ok'} */ ('ok') })));
      files += r.cleared.length;
      done += g.files.length;
    }
    if (g.folders.length) {
      const r = await purgeList(g.zone, g.folders, 'prefixes', (d, _t, text) => ctx.progress(done + d, total, text || `Clearing folders on ${g.zone.name}`));
      cleared.push(...r.cleared.map((p) => ({ text: `${tag}everything under https://${p}`, status: /** @type {'ok'} */ ('ok') })));
      folders += r.cleared.length;
      done += g.folders.length;
    }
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

// ── The panel ─────────────────────────────────────────────────────────────

const esc = (/** @type {unknown} */ s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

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
let settingsFor = '';

const icon = (/** @type {string} */ name) => `<i data-icon="${name}"></i>`;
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

async function readSiteSettings(/** @type {Zone} */ zone) {
  settingsFor = zone.id;
  try {
    const r = await cf(zone.accountId, `/zones/${zone.id}/settings/development_mode`);
    devMode = r && r.value === 'on' ? 'on' : 'off';
  } catch (_) {
    devMode = '';
  }
  try {
    const r = await cf(zone.accountId, `/zones/${zone.id}/settings/security_level`);
    level = r && typeof r.value === 'string' ? r.value : '';
  } catch (_) {
    level = '';
  }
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

/** One site's page. */
async function siteView(/** @type {Zone} */ zone) {
  if (settingsFor !== zone.id) await readSiteSettings(zone);
  const s = stateOf(zone);
  /** @type {Clear[]} */
  const history = (await readJson('history', [])).filter((/** @type {Clear} */ h) => h.zone === zone.name).slice(0, 6);
  /** @type {Learned[]} */
  const learned = (await readJson('folders', [])).filter((/** @type {Learned} */ l) => l.zoneId === zone.id);
  const live = zone.status === 'active' && !zone.paused;
  const tile = (/** @type {string} */ action, /** @type {string} */ ic, /** @type {string} */ label, /** @type {boolean} */ on, extra = '') =>
    `<button class="${on ? 'primary' : ''}" data-action="${action}" ${extra} style="height:56px;flex-direction:column;gap:4px;padding:0 4px;min-width:0;font-size:11.5px">${icon(ic)}${label}</button>`;
  const settingRow = (/** @type {string} */ title, /** @type {string} */ sub, /** @type {string} */ control) =>
    `<li><div class="fp-item-main"><span class="fp-item-title">${title}</span><span class="fp-item-sub" style="white-space:normal">${sub}</span></div>${control}</li>`;
  const noRight = '<span class="fp-small fp-muted" style="max-width:120px;text-align:right">The token needs Zone Settings → Edit</span>';
  const underAttack = level === 'under_attack';
  const confirmAll = `data-confirm="Clear everything Cloudflare keeps for ${esc(zone.name)}? Visitors get fresh files; the first visits are slower." data-confirm-label="Clear everything"`;
  return `<div class="fp-stack" style="gap:14px">
    ${back}
    <div class="fp-stack" style="gap:6px">
      <h1 style="overflow-wrap:anywhere">${esc(zone.name)}</h1>
      <div class="fp-row" style="gap:8px">${s.badge}<span class="fp-small fp-soft">${esc([zone.plan, zone.cfAccount].filter(Boolean).join(' · '))}</span></div>
    </div>
    ${say()}
    ${
      zone.status !== 'active'
        ? `<div class="fp-notice warn">${icon('TriangleAlert')}<div>Visitors don’t go through Cloudflare yet: the domain’s nameservers still point to your host. Until they do, clearing the cache changes nothing for them. <a href="${FINISH_SETUP}">How to finish</a></div></div>`
        : ''
    }
    ${zone.paused ? `<div class="fp-notice info">${icon('Info')}<div>Cloudflare is paused for this site in your Cloudflare dashboard: visitors reach your server directly.</div></div>` : ''}
    <div class="fp-stack" style="gap:8px">
      <h3>Clear cache</h3>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">
        ${tile('purge-all', 'RefreshCw', 'Everything', false, confirmAll)}
        ${tile('mode:pages', 'FileText', 'Pages', clearMode === 'pages')}
        ${tile('mode:folder', 'Folder', 'A folder', clearMode === 'folder')}
      </div>
      ${
        clearMode === 'pages'
          ? `<div class="fp-field"><label>Page or file addresses, one per line</label><textarea name="urls" placeholder="https://${esc(zone.name)}/&#10;https://${esc(zone.name)}/css/site.css"></textarea></div>
             <button data-action="purge-pages">${icon('Send')} Clear these</button>`
          : `<div class="fp-field"><label>Folder address</label><input name="folder" placeholder="https://${esc(zone.name)}/blog/"><span class="fp-hint">Clears every file under it.</span></div>
             <button data-action="purge-folder">${icon('Send')} Clear this folder</button>`
      }
    </div>
    <div class="fp-stack" style="gap:8px">
      <h3>Site settings</h3>
      <ul class="fp-list">
        ${settingRow(
          'Pause caching',
          devMode === 'on' ? 'On: your changes show at once; it ends by itself after 3 hours' : 'Development Mode: changes show at once, for 3 hours',
          devMode ? `<button class="fp-switch" role="switch" aria-checked="${devMode === 'on'}" aria-label="Pause caching" data-action="dev-${devMode === 'on' ? 'off' : 'on'}"></button>` : noRight,
        )}
        ${settingRow(
          'Under attack',
          underAttack ? 'On: visitors see a check page first' : 'Check every visitor first, while the site is flooded',
          level
            ? `<button class="fp-switch" role="switch" aria-checked="${underAttack}" aria-label="Under attack" data-action="attack-${underAttack ? 'off' : 'on'}"${
                underAttack ? '' : ` data-confirm="Turn on Under attack for ${esc(zone.name)}? Every visitor sees a check page for a few seconds; turn it off when the attack is over." data-confirm-label="Turn on"`
              }></button>`
            : noRight,
        )}
      </ul>
      ${live ? '' : '<p class="fp-small fp-muted">These take effect once the site is live on Cloudflare.</p>'}
    </div>
    <div class="fp-stack" style="gap:8px">
      <h3>Files on your servers</h3>
      <p class="fp-small fp-soft">Right-click files on a connection whose website is <b>https://${esc(zone.name)}</b> (its settings → Website), or in a folder named after the site.${learned.length ? ' Also these folders:' : ''}</p>
      ${
        learned.length
          ? `<ul class="fp-list">${learned
              .map((l) => `<li><div class="fp-item-main"><span class="fp-item-title">${esc(l.server || 'This computer')}</span><span class="fp-item-sub">${esc(l.root)}</span></div><button class="small quiet" data-action="forget:${esc(encodeURIComponent(l.conn))}:${esc(encodeURIComponent(l.root))}">Forget</button></li>`)
              .join('')}</ul>`
          : ''
      }
    </div>
    <div class="fp-stack" style="gap:8px">
      <h3>Last clears</h3>
      ${
        history.length
          ? `<ul class="fp-list">${history
              .map((h) => `<li><span class="fp-tile ok">${icon('CircleCheck')}</span><div class="fp-item-main"><span class="fp-item-title">${esc(h.what)}</span><span class="fp-item-sub">${esc(h.via)}</span></div><span class="fp-small fp-muted">${esc(ago(h.at))}</span></li>`)
              .join('')}</ul>`
          : '<p class="fp-small fp-muted">Nothing cleared here yet.</p>'
      }
    </div>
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
          notice = { kind: 'ok', text: `Cleared everything Cloudflare keeps for ${zone.name}` };
        } else if (action === 'purge-pages' || action === 'purge-folder') {
          const folders = action === 'purge-folder';
          const lines = folders ? [String(values.folder || '')] : String(values.urls || '').split(/\r?\n/);
          const { cleared, skipped } = await purgeList(zone, lines, folders ? 'prefixes' : 'files');
          const what = plural(cleared.length, folders ? 'folder' : 'address');
          await remember(zone, what, 'Cloudflare panel');
          notice = { kind: 'ok', text: `Cleared ${what}${skipped.length ? `; left out ${skipped.length} line(s) that are not addresses` : ''}` };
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
      const which = action.startsWith('dev-') ? 'pause caching' : action.startsWith('attack-') ? 'switch Under attack' : '';
      notice = { kind: 'error', text: which && /not allowed/.test(text) ? `The token may not ${which}: give it Zone → Zone Settings → Edit` : text };
    }
  },
});

// For the tests (not used by FilePilot).
if (typeof module !== 'undefined') module.exports = { urlOf, guessRoot, prefixOf, explain, zoneForHost, fromPath };
