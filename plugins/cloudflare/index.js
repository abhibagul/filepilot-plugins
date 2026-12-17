// Cloudflare: clear the cache after uploading.
// Settings → Plugins → Cloudflare: an API token with "Zone → Cache Purge",
// the zone ID, and (for the right-click menu) the website's address and the
// server folder it is served from.

FilePilotAPI.registerSetting('token', { label: 'API token (permission: Zone → Cache Purge)', type: 'password' });
FilePilotAPI.registerSetting('zone', { label: 'Zone ID (Cloudflare dashboard → your site → Overview)', type: 'text' });
FilePilotAPI.registerSetting('site', { label: 'Website address, e.g. https://example.com', type: 'text' });
FilePilotAPI.registerSetting('root', { label: 'Server folder of the website, e.g. /var/www/html', type: 'text' });

const API = 'https://api.cloudflare.com/client/v4';
/** Cloudflare purges at most 30 addresses per request. */
const BATCH = 30;

async function setting(key) {
  return ((await FilePilotAPI.getSetting(key)) || '').trim();
}

async function purge(zone, body) {
  const token = await setting('token');
  if (!token) throw new Error('Set your Cloudflare API token in Settings → Plugins → Cloudflare');
  if (!/^[0-9a-f]{32}$/i.test(zone)) throw new Error('The zone ID should be 32 letters and digits (Cloudflare dashboard → your site → Overview)');
  const res = await FilePilotAPI.http(`${API}/zones/${zone}/purge_cache`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = {};
  try {
    data = JSON.parse(res.body);
  } catch (_) {
    // Not JSON: use the status.
  }
  if (!res.ok || data.success === false) {
    const why = (data.errors || []).map((e) => e.message).join('; ');
    throw new Error(`Cloudflare: ${why || `answered ${res.status}`}`);
  }
}

/** Clear these addresses, in batches. Returns how many. */
async function purgeUrls(zone, urls) {
  const clean = [...new Set(urls.map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)))];
  if (clean.length === 0) throw new Error('No addresses to clear (they start with https://)');
  for (let i = 0; i < clean.length; i += BATCH) await purge(zone, { files: clean.slice(i, i + BATCH) });
  return clean.length;
}

/** The address of a file on the server, from the website settings. */
function urlOf(site, root, path) {
  const p = path.replace(/\\/g, '/');
  const r = root.replace(/\\/g, '/').replace(/\/+$/, '');
  if (r && !(p === r || p.startsWith(`${r}/`))) return null;
  const rest = r ? p.slice(r.length) : p;
  const encoded = rest
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return site.replace(/\/+$/, '') + (encoded.startsWith('/') ? encoded : `/${encoded}`);
}

FilePilotAPI.registerStep('purge', async (params, ctx) => {
  const zone = (params.zone || '').trim() || (await setting('zone'));
  if (params.what === 'urls') {
    const n = await purgeUrls(zone, String(params.urls || '').split(/\r?\n/));
    await ctx.log(`Cleared ${n} address(es) from Cloudflare's cache`);
    return `Cleared ${n} address(es)`;
  }
  await purge(zone, { purge_everything: true });
  await ctx.log("Cleared Cloudflare's whole cache");
  return 'Cleared everything';
});

FilePilotAPI.registerCommand('purge-files', async (ctx) => {
  const site = await setting('site');
  const root = await setting('root');
  if (!site) throw new Error('Set the website address in Settings → Plugins → Cloudflare first');
  const urls = [];
  for (const f of ctx.files) {
    if (f.isDir) throw new Error('Choose files, not folders: Cloudflare clears single addresses (or everything, with the workflow step)');
    const url = urlOf(site, root, f.path);
    if (!url) throw new Error(`${f.path} is not inside the website folder ${root}`);
    urls.push(url);
  }
  const n = await purgeUrls(await setting('zone'), urls);
  return `Cleared ${n} address(es) from Cloudflare's cache`;
});

// For the tests (not used by FilePilot).
if (typeof module !== 'undefined') module.exports = { urlOf };
