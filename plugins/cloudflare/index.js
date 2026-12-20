// @ts-check
// Cloudflare for FilePilot: clear Cloudflare's cache after you upload.
//
// One API token reaches all your sites. Each site can have its website
// address and the server folder it is served from: right-click a file there
// and FilePilot clears exactly its address; right-click a folder and it
// clears everything under it (a prefix, on every plan since April 2025). The
// panel shows your sites, Development Mode, I'm Under Attack, Clear
// everything and the last clears.

const API = 'https://api.cloudflare.com/client/v4';
/** Cloudflare takes up to 100 addresses or folders per request, on every plan. */
const BATCH = 100;
/** "Too many requests" (the free plan allows about 5 clears a minute): wait and try again, this many times. */
const RETRIES = 3;
const TOKEN_PAGE = 'https://dash.cloudflare.com/profile/api-tokens';
/** Sites looked up recently are reused for a minute (the panel draws often). */
const ZONES_FOR_MS = 60_000;

FilePilotAPI.registerSetting('token', {
  label: 'API token',
  type: 'password',
  required: true,
  group: 'Account',
  placeholder: 'Paste your Cloudflare API token',
  help: 'A custom token with Zone → Zone → Read and Zone → Cache Purge → Purge, for the sites you want. Add Zone → Zone Settings → Edit to switch Development Mode and I’m Under Attack from FilePilot.',
  link: { label: 'Create a token', url: TOKEN_PAGE },
});
FilePilotAPI.registerSetting('zone', {
  label: 'Main site',
  type: 'select',
  group: 'Account',
  help: 'Used by workflow steps that name no site.',
  options: async () => (await listZones()).map((z) => ({ value: z.id, label: z.name })),
});

// ── Talking to Cloudflare ────────────────────────────────────────────────

/** @typedef {{ id: string, name: string, status: string, plan: string, paused: boolean }} Zone */
/** @typedef {{ address?: string, root?: string, server?: string | null }} SiteFolder */

async function setting(/** @type {string} */ key) {
  return ((await FilePilotAPI.getSetting(key)) || '').trim();
}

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
 * A Cloudflare API call: its "result", or a clear error. When Cloudflare
 * says too many requests, it waits as asked and tries again (`onWait` says so).
 */
async function cf(/** @type {string} */ path, /** @type {{ method?: string, body?: unknown, onWait?: (seconds: number) => unknown }} */ options = {}) {
  const token = await setting('token');
  if (!token) throw new Error('Add your Cloudflare API token first (this plugin’s page → Settings)');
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

/** @type {{ at: number, token: string, zones: Zone[] } | null} */
let zoneCache = null;

/** The sites the token reaches (up to 500), by name. */
async function listZones(fresh = false) {
  const token = await setting('token');
  if (!fresh && zoneCache && zoneCache.token === token && Date.now() - zoneCache.at < ZONES_FOR_MS) return zoneCache.zones;
  /** @type {Zone[]} */
  const zones = [];
  for (let page = 1; page <= 10; page++) {
    const result = await cf(`/zones?per_page=50&page=${page}`);
    for (const z of result || []) zones.push({ id: z.id, name: z.name, status: z.status, plan: (z.plan && z.plan.name) || '', paused: !!z.paused });
    if (!result || result.length < 50) break;
  }
  zones.sort((a, b) => a.name.localeCompare(b.name));
  zoneCache = { at: Date.now(), token, zones };
  return zones;
}

/** A site by its ID or name ("example.com", "https://www.example.com/"); empty: the main site. */
async function findZone(/** @type {string} */ wanted) {
  const w = (wanted || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const zones = await listZones();
  if (!w) {
    const main = await setting('zone');
    const z = zones.find((x) => x.id === main) || (zones.length === 1 ? zones[0] : undefined);
    if (!z) {
      throw new Error(zones.length ? 'Choose your main site (this plugin’s page → Settings), or name the site in the step' : 'Your token reaches no sites: give it access to your site in Cloudflare');
    }
    return z;
  }
  const z = zones.find((x) => x.id === w || x.name === w) || zones.find((x) => w.endsWith(`.${x.name}`));
  if (!z) throw new Error(`Your token does not reach ${wanted}: it reaches ${zones.map((x) => x.name).join(', ') || 'no sites'}`);
  return z;
}

async function purgeEverything(/** @type {Zone} */ zone) {
  await cf(`/zones/${zone.id}/purge_cache`, { method: 'POST', body: { purge_everything: true } });
}

/** A folder's address as Cloudflare clears it by prefix: "shop.example.com/css/" (no scheme, ends with /). */
function prefixOf(/** @type {string} */ url) {
  const p = url.trim().replace(/^https?:\/\//i, '').replace(/[?#].*$/, '');
  return p.endsWith('/') ? p : `${p}/`;
}

/** @typedef {(done: number, total: number, text?: string) => Promise<boolean>} Progress */

/**
 * Clear these addresses ("files") or everything under these folders
 * ("prefixes"), 100 at a time. What was cleared, and lines that are not
 * addresses.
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
    await cf(`/zones/${zone.id}/purge_cache`, {
      method: 'POST',
      body: { [kind]: batch },
      onWait: (seconds) => progress(i, keys.length, `Cloudflare asks to wait ${seconds} s before clearing more…`),
    });
    cleared.push(...batch);
  }
  return { cleared, skipped };
}

const purgeUrls = (/** @type {Zone} */ zone, /** @type {string[]} */ lines, /** @type {Progress} */ progress) => purgeList(zone, lines, 'files', progress);

// ── Sites: their address and server folder, and the last clears ──────────

async function readJson(/** @type {string} */ key, /** @type {any} */ fallback) {
  try {
    const v = await FilePilotAPI.getSetting(key);
    return v ? JSON.parse(v) : fallback;
  } catch (_) {
    return fallback;
  }
}

/** @returns {Promise<Record<string, SiteFolder>>} by site (zone) ID */
async function siteFolders() {
  const sites = await readJson('sites', null);
  if (sites && typeof sites === 'object') return sites;
  // Version 1.0 kept one website address and folder: they belong to the main site.
  const [zone, address, root] = [await setting('zone'), await setting('site'), await setting('root')];
  return zone && address ? { [zone]: { address, root } } : {};
}

async function saveSiteFolder(/** @type {string} */ zoneId, /** @type {SiteFolder} */ folder) {
  const sites = await siteFolders();
  sites[zoneId] = folder;
  await FilePilotAPI.saveSetting('sites', JSON.stringify(sites));
}

/** @typedef {{ zone: string, what: string, at: string, via: string }} Clear */

async function remember(/** @type {Zone} */ zone, /** @type {string} */ what, /** @type {string} */ via) {
  /** @type {Clear[]} */
  const list = await readJson('history', []);
  list.unshift({ zone: zone.name, what, at: new Date().toISOString(), via });
  await FilePilotAPI.saveSetting('history', JSON.stringify(list.slice(0, 30)));
}

const norm = (/** @type {string} */ p) => p.replace(/\\/g, '/').replace(/\/+$/, '');
const plural = (/** @type {number} */ n, /** @type {string} */ word) => `${n} ${word}${n === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;

/** The address of a file on the server, from its site's address and folder; null when it is not inside. */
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

/** The site whose folder holds this path on this server (the deepest folder wins). */
function siteFor(/** @type {Record<string, SiteFolder>} */ sites, /** @type {string} */ path, /** @type {string | null} */ server) {
  /** @type {{ id: string, folder: SiteFolder } | null} */
  let best = null;
  for (const [id, folder] of Object.entries(sites)) {
    if (!folder || !folder.address) continue;
    if (folder.server && server && folder.server !== server) continue;
    if (urlOf(folder.address, folder.root || '', path) === null) continue;
    if (!best || norm(folder.root || '').length > norm(best.folder.root || '').length) best = { id, folder };
  }
  return best;
}

/** Folders a website is usually served from. */
const WEB_ROOTS = ['public_html', 'public', 'htdocs', 'httpdocs', 'www', 'html', 'web', 'webroot', 'wwwroot', 'dist', 'build', '_site'];

/**
 * The folder a site is probably served from, for a file in it: the deepest
 * usual web folder (public_html, public, htdocs…) on its path, else the
 * folder named after the site, else the file's own folder.
 */
function guessRoot(/** @type {string} */ path, /** @type {string} */ siteName) {
  const parts = norm(path).split('/');
  parts.pop();
  for (let i = parts.length - 1; i > 0; i--) if (WEB_ROOTS.includes(parts[i].toLowerCase())) return parts.slice(0, i + 1).join('/') || '/';
  if (siteName) {
    const i = parts.findIndex((p) => p.toLowerCase() === siteName.toLowerCase() || p.toLowerCase() === `www.${siteName.toLowerCase()}`);
    if (i > 0) return parts.slice(0, i + 1).join('/');
  }
  return parts.join('/') || '/';
}

const ago = (/** @type {string} */ iso) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!(mins >= 1)) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return new Date(iso).toLocaleDateString();
};

// ── Test settings ─────────────────────────────────────────────────────────

FilePilotAPI.registerCheck(async () => {
  const zones = await listZones(true);
  if (zones.length === 0) {
    return { ok: false, message: 'The token works but reaches no sites', details: ['In Cloudflare, edit the token: Zone Resources → Include → your sites (or All zones).'] };
  }
  const main = await setting('zone');
  return {
    ok: true,
    message: `Connected: the token reaches ${plural(zones.length, 'site')}`,
    details: zones.slice(0, 20).map((z) => `${z.name}: ${z.paused ? 'paused' : z.status}${z.plan ? ` · ${z.plan}` : ''}${z.id === main ? ' · main site' : ''}`),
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

FilePilotAPI.registerCommand('purge-files', async (ctx) => {
  const chosen = ctx.files;
  if (chosen.length === 0) throw new Error('Choose the files or folders to clear');
  const zones = await listZones();
  if (!zones.length) throw new Error('Your token reaches no sites: give it access to your site in Cloudflare');
  const first = chosen[0];
  // A folder counts as a place inside itself when finding its site.
  const probe = first.isDir ? `${norm(first.path)}/x` : first.path;
  let found = siteFor(await siteFolders(), probe, ctx.server);
  if (!found) {
    // The first time in this folder: ask which site it is, and remember.
    const lower = norm(first.path).toLowerCase();
    const guess = zones.find((z) => lower.includes(z.name.toLowerCase()));
    const folder = guessRoot(probe, guess ? guess.name : '');
    const rest = norm(first.path).slice(folder === '/' ? 0 : folder.length) || '/';
    const answer = await ctx.ask({
      title: `Which site ${chosen.length === 1 && first.isDir ? 'is this folder' : chosen.length === 1 ? 'is this file' : 'are these'} on?`,
      message: `FilePilot remembers it for this folder and the folders inside it${ctx.server ? ` on ${ctx.server}` : ''}.`,
      submit: 'Clear cache',
      fields: [
        { key: 'zone', label: 'Site', type: 'select', options: zones.map((z) => ({ value: z.id, label: z.name })), default: (guess || zones[0]).id },
        { key: 'address', label: 'Website address', placeholder: 'https://example.com', help: 'Where visitors open the site.', default: guess ? `https://${guess.name}` : '', required: true },
        {
          key: 'root',
          label: 'Server folder of the site',
          help: `The folder served at the website address (its index.html or index.php is here). With this folder, ${first.name} is at ${guess ? `https://${guess.name}` : 'the website address'}${rest}${first.isDir && !rest.endsWith('/') ? '/' : ''}.`,
          default: folder,
          required: true,
        },
      ],
    });
    if (!answer) return;
    const address = String(answer.address || '').trim();
    if (!/^https?:\/\/[^/\s]+/i.test(address)) throw new Error('The website address starts with https://');
    const entry = { address, root: norm(String(answer.root || '')), server: ctx.server };
    await saveSiteFolder(String(answer.zone), entry);
    found = { id: String(answer.zone), folder: entry };
  }
  const zone = await findZone(found.id);
  const { address = '', root = '' } = found.folder;
  /** @type {string[]} */
  const fileUrls = [];
  /** @type {string[]} */
  const folderUrls = [];
  /** @type {{ text: string, status: 'error' }[]} */
  const outside = [];
  for (const f of chosen) {
    const url = urlOf(address, root, f.path);
    if (!url) outside.push({ text: `${f.path} is not inside ${root}`, status: 'error' });
    else (f.isDir ? folderUrls : fileUrls).push(url);
  }
  if (!fileUrls.length && !folderUrls.length) throw new Error(`${chosen.length === 1 ? 'It is' : 'They are'} not inside ${root}, the folder of ${zone.name}`);
  const total = fileUrls.length + folderUrls.length;
  /** @type {{ text: string, status: 'ok' }[]} */
  const done = [];
  if (fileUrls.length) {
    const { cleared } = await purgeList(zone, fileUrls, 'files', (d, _t, text) => ctx.progress(d, total, text || `Clearing on ${zone.name}`));
    done.push(...cleared.map((text) => ({ text, status: /** @type {'ok'} */ ('ok') })));
  }
  if (folderUrls.length) {
    const { cleared } = await purgeList(zone, folderUrls, 'prefixes', (d, _t, text) => ctx.progress(fileUrls.length + d, total, text || `Clearing folders on ${zone.name}`));
    done.push(...cleared.map((p) => ({ text: `Everything under https://${p}`, status: /** @type {'ok'} */ ('ok') })));
  }
  const parts = [fileUrls.length && plural(fileUrls.length, 'file'), folderUrls.length && plural(folderUrls.length, 'folder')].filter(Boolean).join(' and ');
  await remember(zone, parts, 'Right-click menu');
  return {
    title: 'Cache cleared',
    status: outside.length ? 'warn' : 'ok',
    message: `Visitors to ${zone.name} now get the new ${folderUrls.length ? 'files' : fileUrls.length === 1 ? 'file' : 'files'}.`,
    stats: [
      ...(fileUrls.length ? [{ label: fileUrls.length === 1 ? 'File' : 'Files', value: String(fileUrls.length) }] : []),
      ...(folderUrls.length ? [{ label: folderUrls.length === 1 ? 'Folder (all inside)' : 'Folders (all inside)', value: String(folderUrls.length) }] : []),
    ],
    details: [...done, ...outside],
  };
});

// ── Command palette: clear a whole site ───────────────────────────────────

FilePilotAPI.registerCommand('purge-site', async (ctx) => {
  const zones = await listZones();
  if (!zones.length) throw new Error('Your token reaches no sites: give it access to your site in Cloudflare');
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

/** The site the panel shows, and what it has to say after an action. */
let shown = '';
/** @type {{ kind: 'ok' | 'error' | 'info', text: string } | null} */
let notice = null;
/** Development Mode of the site shown: 'on' or 'off'; '' when the token may not read it. */
let devMode = '';
/** Its security level ('under_attack', 'medium'…); '' when the token may not read it. */
let level = '';
let devFor = '';

const statusBadge = (/** @type {Zone} */ z) =>
  z.paused
    ? '<span class="fp-badge warn">Paused</span>'
    : z.status === 'active'
      ? '<span class="fp-badge ok"><span class="fp-dot ok"></span> Active</span>'
      : `<span class="fp-badge warn">${esc(z.status)}</span>`;

/** Development Mode and the security level of a site (each left out when the token may not read it). */
async function readDevMode(/** @type {Zone} */ zone) {
  devFor = zone.id;
  try {
    const r = await cf(`/zones/${zone.id}/settings/development_mode`);
    devMode = r && r.value === 'on' ? 'on' : 'off';
  } catch (_) {
    devMode = '';
  }
  try {
    const r = await cf(`/zones/${zone.id}/settings/security_level`);
    level = r && typeof r.value === 'string' ? r.value : '';
  } catch (_) {
    level = '';
  }
}

FilePilotAPI.registerPanel('sites', {
  title: 'Cloudflare',
  icon: 'Cloud',
  render: async () => {
    const say = notice
      ? `<div class="fp-notice ${notice.kind}"><i data-icon="${notice.kind === 'error' ? 'CircleAlert' : notice.kind === 'ok' ? 'CircleCheck' : 'Info'}"></i><div>${esc(notice.text)}</div></div>`
      : '';
    if (!(await setting('token'))) {
      return `${say}<div class="fp-empty"><i data-icon="Cloud"></i><h2>Connect Cloudflare</h2>
        <p>Paste an API token with <b>Zone → Zone → Read</b> and <b>Zone → Cache Purge → Purge</b>. FilePilot keeps it in your system’s keychain.</p></div>
        <div class="fp-card"><div class="fp-field"><label>API token</label><input name="token" type="password" placeholder="Paste the token" autocomplete="off">
        <span class="fp-hint"><a href="${TOKEN_PAGE}">Create a token in Cloudflare</a></span></div>
        <button class="primary" data-action="save-token"><i data-icon="Plug"></i> Connect</button></div>`;
    }
    /** @type {Zone[]} */
    let zones;
    try {
      zones = await listZones();
    } catch (e) {
      return `<div class="fp-notice error"><i data-icon="CircleAlert"></i><div>${esc(e instanceof Error ? e.message : e)}</div></div>
        <div class="fp-row"><button data-action="refresh"><i data-icon="RefreshCw"></i> Try again</button><button class="quiet" data-action="forget-token">Use another token</button></div>`;
    }
    if (!zones.length) {
      return `<div class="fp-empty"><i data-icon="CloudOff"></i><h2>No sites for this token</h2><p>In Cloudflare, edit the token: Zone Resources → Include → your sites.</p>
        <div class="fp-row"><button data-action="refresh"><i data-icon="RefreshCw"></i> Refresh</button><button class="quiet" data-action="forget-token">Use another token</button></div></div>`;
    }
    const main = await setting('zone');
    const zone = zones.find((z) => z.id === shown) || zones.find((z) => z.id === main) || zones[0];
    shown = zone.id;
    if (devFor !== zone.id) await readDevMode(zone);
    const folder = (await siteFolders())[zone.id] || {};
    /** @type {Clear[]} */
    const history = (await readJson('history', [])).filter((/** @type {Clear} */ h) => h.zone === zone.name).slice(0, 6);

    const picker =
      zones.length <= 1
        ? ''
        : zones.length <= 6
          ? `<div class="fp-row">${zones.map((z) => `<button class="small ${z.id === zone.id ? 'primary' : 'quiet'}" data-action="show:${esc(z.id)}">${esc(z.name)}</button>`).join('')}</div>`
          : `<div class="fp-row nowrap"><select name="pick">${zones.map((z) => `<option value="${esc(z.id)}"${z.id === zone.id ? ' selected' : ''}>${esc(z.name)}</option>`).join('')}</select><button data-action="pick">Show</button></div>`;
    const dev = devMode
      ? `<hr><div class="fp-between"><div class="fp-stack" style="gap:0;min-width:0"><b>Development Mode</b><span class="fp-small fp-muted">${
          devMode === 'on' ? 'On: Cloudflare is not caching. It turns off by itself after 3 hours.' : 'Off: Cloudflare caches as usual.'
        }</span></div><button class="small" data-action="dev-${devMode === 'on' ? 'off' : 'on'}">${devMode === 'on' ? 'Turn off' : 'Turn on'}</button></div>`
      : '';
    const attack = level
      ? level === 'under_attack'
        ? `<div class="fp-notice warn"><i data-icon="ShieldAlert"></i><div class="fp-stack" style="gap:6px"><div><b>I’m Under Attack is on.</b> Visitors see a check page for a few seconds before the site.</div>
            <button class="small" data-action="attack-off">Turn off</button></div></div>`
        : `<div class="fp-between"><div class="fp-stack" style="gap:0;min-width:0"><b>I’m Under Attack</b><span class="fp-small fp-muted">For a site being flooded: every visitor is checked first.</span></div>
            <button class="small" data-action="attack-on" data-confirm="Turn on I’m Under Attack for ${esc(zone.name)}? Every visitor sees a check page for a few seconds; turn it off when the attack is over." data-confirm-label="Turn on">Turn on</button></div>`
      : '';
    const historyHtml = history.length
      ? `<ul class="fp-list">${history
          .map(
            (h) => `<li><span class="fp-tile ok"><i data-icon="CircleCheck"></i></span><div class="fp-item-main"><span class="fp-item-title">${esc(h.what)}</span>
              <span class="fp-item-sub">${esc(h.via)}</span></div><span class="fp-small fp-muted">${esc(ago(h.at))}</span></li>`,
          )
          .join('')}</ul>`
      : '<p class="fp-small fp-muted">Clears from workflows, the right-click menu and this panel are listed here.</p>';

    return `${say}${picker}
      <div class="fp-card">
        <div class="fp-row nowrap" style="align-items:flex-start"><span class="fp-tile"><i data-icon="Globe"></i></span>
          <div class="fp-stack" style="gap:3px;min-width:0"><h2 style="overflow-wrap:anywhere">${esc(zone.name)}</h2>
          <div class="fp-row" style="gap:6px">${statusBadge(zone)}<span class="fp-small fp-muted">${esc(zone.plan || 'Cloudflare')}${zone.id === main ? ' · main site' : ''}</span></div></div></div>
        <div class="fp-row">
          <button class="danger" data-action="purge-all" data-confirm="Clear everything Cloudflare keeps for ${esc(zone.name)}? Visitors get fresh files; the first visits are slower." data-confirm-label="Clear everything"><i data-icon="RefreshCw"></i> Clear everything</button>
          <button class="quiet" data-action="refresh"><i data-icon="RefreshCw"></i> Refresh</button>
        </div>
        ${dev}
        ${attack ? `<hr>${attack}` : ''}
      </div>
      <details>
        <summary>Clear chosen addresses or folders</summary>
        <div class="fp-stack">
          <div class="fp-field"><label>Clear</label><select name="kind"><option value="files">These addresses</option><option value="prefixes">Everything under these folders</option></select></div>
          <div class="fp-field"><textarea name="urls" placeholder="https://${esc(zone.name)}/css/site.css"></textarea><span class="fp-hint">One per line. Or right-click files and folders on your server.</span></div>
          <button data-action="purge-urls"><i data-icon="Send"></i> Clear these</button>
        </div>
      </details>
      <details${folder.address ? '' : ' open'}>
        <summary>Right-click menu for this site</summary>
        <div class="fp-stack">
          <p class="fp-small fp-soft">Right-click files or folders in the site’s folder on your server → <b>Clear from Cloudflare cache</b>: a file clears its address, a folder everything under it.</p>
          <div class="fp-field"><label>Website address</label><input name="address" value="${esc(folder.address || `https://${zone.name}`)}"></div>
          <div class="fp-field"><label>Server folder of the site</label><input name="root" value="${esc(folder.root || '')}" placeholder="/var/www/html"><span class="fp-hint">${
            folder.server ? `On ${esc(folder.server)}. ` : ''
          }The folder served at that address.</span></div>
          <button data-action="save-folder"><i data-icon="Save"></i> Save</button>
        </div>
      </details>
      <h3>Last clears</h3>
      ${historyHtml}`;
  },
  onAction: async (action, values) => {
    notice = null;
    try {
      if (action === 'save-token') {
        const token = String(values.token || '').trim();
        if (!token) {
          notice = { kind: 'error', text: 'Paste the token first' };
          return;
        }
        await FilePilotAPI.saveSetting('token', token);
        const zones = await listZones(true);
        if (zones.length === 1 || !(await setting('zone'))) {
          if (zones[0]) await FilePilotAPI.saveSetting('zone', zones[0].id);
        }
        notice = { kind: 'ok', text: `Connected: the token reaches ${plural(zones.length, 'site')}` };
      } else if (action === 'forget-token') {
        await FilePilotAPI.saveSetting('token', '');
        zoneCache = null;
      } else if (action === 'refresh') {
        await listZones(true);
        devFor = '';
      } else if (action.startsWith('show:') || action === 'pick') {
        shown = action === 'pick' ? String(values.pick || '') : action.slice(5);
      } else {
        const zone = await findZone(shown);
        if (action === 'purge-all') {
          await purgeEverything(zone);
          await remember(zone, 'Everything', 'Cloudflare panel');
          notice = { kind: 'ok', text: `Cleared everything Cloudflare keeps for ${zone.name}` };
        } else if (action === 'purge-urls') {
          const folders = values.kind === 'prefixes';
          const { cleared, skipped } = await purgeList(zone, String(values.urls || '').split(/\r?\n/), folders ? 'prefixes' : 'files');
          const what = plural(cleared.length, folders ? 'folder' : 'address');
          await remember(zone, what, 'Cloudflare panel');
          notice = { kind: 'ok', text: `Cleared ${what}${skipped.length ? `; left out ${skipped.length} line(s) that are not addresses` : ''}` };
        } else if (action === 'save-folder') {
          const address = String(values.address || '').trim();
          if (address && !/^https?:\/\/[^/\s]+/i.test(address)) throw new Error('The website address starts with https://');
          const old = (await siteFolders())[zone.id] || {};
          await saveSiteFolder(zone.id, { address, root: norm(String(values.root || '')), server: old.server || null });
          notice = { kind: 'ok', text: 'Saved: right-click files or folders there to clear them' };
        } else if (action === 'dev-on' || action === 'dev-off') {
          const r = await cf(`/zones/${zone.id}/settings/development_mode`, { method: 'PATCH', body: { value: action === 'dev-on' ? 'on' : 'off' } });
          devMode = r && r.value === 'on' ? 'on' : 'off';
          notice = { kind: 'ok', text: devMode === 'on' ? 'Development Mode is on: Cloudflare is not caching for 3 hours' : 'Development Mode is off' };
        } else if (action === 'attack-on') {
          // The level before, to go back to it afterwards.
          if (level && level !== 'under_attack') await FilePilotAPI.saveSetting(`level-before-${zone.id}`, level);
          const r = await cf(`/zones/${zone.id}/settings/security_level`, { method: 'PATCH', body: { value: 'under_attack' } });
          level = (r && r.value) || 'under_attack';
          await remember(zone, 'I’m Under Attack on', 'Cloudflare panel');
          notice = { kind: 'ok', text: 'I’m Under Attack is on: visitors are checked before they reach the site' };
        } else if (action === 'attack-off') {
          const before = (await setting(`level-before-${zone.id}`)) || 'medium';
          const r = await cf(`/zones/${zone.id}/settings/security_level`, { method: 'PATCH', body: { value: before } });
          level = (r && r.value) || before;
          await remember(zone, 'I’m Under Attack off', 'Cloudflare panel');
          notice = { kind: 'ok', text: `I’m Under Attack is off (security level back to ${level})` };
        }
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      const which = action.startsWith('dev-') ? 'Development Mode' : action.startsWith('attack-') ? 'I’m Under Attack' : '';
      notice = { kind: 'error', text: which && /not allowed/.test(text) ? `The token may not change ${which}: give it Zone → Zone Settings → Edit` : text };
    }
  },
});

// For the tests (not used by FilePilot).
if (typeof module !== 'undefined') module.exports = { urlOf, siteFor, explain, guessRoot, prefixOf };
