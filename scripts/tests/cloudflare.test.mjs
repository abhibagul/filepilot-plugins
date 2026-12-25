// Cloudflare 1.1: run as FilePilot runs it, against a fake Cloudflare API
// with two accounts. node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/cloudflare/', import.meta.url);
const SHOP = 'a'.repeat(32);
const BLOG = 'b'.repeat(32);
const NEW = 'c'.repeat(32);
const CLIENT = 'd'.repeat(32);

/** Agency's token reaches three sites (one not live yet), a client's token one more. */
const ACCOUNTS = {
  't-agency': {
    name: 'Agency',
    zones: [
      { id: SHOP, name: 'shop.example.com', status: 'active', plan: 'Pro Website' },
      { id: BLOG, name: 'blog.example.net', status: 'active', plan: 'Free Website' },
      { id: NEW, name: 'stupidboss.in', status: 'pending', plan: 'Free Website' },
    ],
  },
  't-client': { name: 'Client X', zones: [{ id: CLIENT, name: 'clientsite.co', status: 'active', plan: 'Business Website' }] },
};

/** Cloudflare's API as far as the plugin uses it, recording each call and its token. */
function fakeCloudflare({ refuse = null, busy = 0, accounts = ACCOUNTS, site = () => ({ status: 200, headers: { 'cf-ray': 'x', 'cf-cache-status': 'HIT', age: '7200' } }) } = {}) {
  const calls = [];
  const settings = {};
  const rulesets = {};
  let tooMany = busy;
  const answer = (status, body, headers = {}) => ({ status, ok: status < 400, body: JSON.stringify(body), headers });
  const ok = (result) => answer(200, { success: true, errors: [], result });
  const http = (url, o = {}) => {
    const u = new URL(url);
    // A site's own address (a cache check), not the API.
    if (u.hostname !== 'api.cloudflare.com') {
      calls.push({ method: o.method || 'GET', site: url });
      return { ok: true, body: '', ...site(url, o) };
    }
    const path = u.pathname.replace(/^\/client\/v4/, '');
    const token = String(o.headers?.Authorization || '').replace(/^Bearer /, '');
    calls.push({ method: o.method || 'GET', path, token, body: o.body ? JSON.parse(o.body) : undefined });
    const acct = accounts[token];
    if (!acct) return answer(400, { success: false, errors: [{ code: 6003, message: 'Invalid request headers' }] });
    if (refuse && refuse(path, o)) return answer(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] });
    if (path === '/zones') return ok(acct.zones.map((z) => ({ ...z, paused: false, plan: { name: z.plan }, account: { name: acct.name } })));
    if (path === '/graphql') {
      const zone = JSON.parse(o.body).variables.zone;
      return answer(200, { data: { viewer: { zones: [{ httpRequests1dGroups: [
        { sum: { requests: 9000, cachedRequests: 7200, bytes: 2e9, cachedBytes: 1.5e9, threats: 12 } },
        { sum: { requests: 1000, cachedRequests: 800, bytes: 1e8, cachedBytes: 5e7, threats: 0 } },
      ].map((g) => (zone ? g : g)) }] } }, errors: null });
    }
    const rs = path.match(/^\/zones\/(\w+)\/rulesets(?:\/phases\/http_request_cache_settings\/entrypoint|\/(\w+)\/rules(?:\/(\w+))?)$/);
    if (rs) {
      const zone = rs[1];
      if (o.method === 'PUT') rulesets[zone] = { id: `rs${zone.slice(0, 3)}`, rules: JSON.parse(o.body).rules.map((r, i) => ({ ...r, id: `r${i}` })) };
      else if (o.method === 'POST') rulesets[zone].rules.push({ ...JSON.parse(o.body), id: `r${rulesets[zone].rules.length}` });
      else if (o.method === 'DELETE') rulesets[zone].rules = rulesets[zone].rules.filter((r) => r.id !== rs[3]);
      return rulesets[zone] ? ok(rulesets[zone]) : answer(404, { success: false, errors: [{ code: 10003, message: 'Could not find entrypoint ruleset' }] });
    }
    const m = path.match(/^\/zones\/(\w+)\/(purge_cache|settings\/(\w+))$/);
    if (!m || !acct.zones.some((z) => z.id === m[1])) return answer(404, { success: false, errors: [{ code: 7003, message: 'Could not route' }] });
    if (m[2] === 'purge_cache') {
      if (tooMany > 0) {
        tooMany--;
        return answer(429, { success: false, errors: [{ code: 971, message: 'Please wait' }] }, { 'Retry-After': '0' });
      }
      return ok({ id: m[1] });
    }
    const key = `${m[1]}/${m[3]}`;
    if (o.method === 'PATCH') settings[key] = JSON.parse(o.body).value;
    const defaults = { development_mode: 'off', security_level: 'medium', always_online: 'off', browser_cache_ttl: 14400 };
    return ok({ value: settings[key] ?? defaults[m[3]] });
  };
  return { http, calls, rulesets, settings, purges: () => calls.filter((c) => c.path && c.path.endsWith('/purge_cache')) };
}

/** These tests check exact requests: www. and non-www are tested on their own. */
const QUIET = JSON.stringify(Object.fromEntries([SHOP, BLOG, NEW, CLIENT].map((id) => [id, { bothHosts: false }])));

const both = { settings: { siteOpts: QUIET, token: 't-agency', accounts: JSON.stringify([{ id: 'main', label: 'Agency' }, { id: 'x1', label: 'Client X' }]) }, secrets: { 'token.x1': 't-client' } };

test('settings: a token with a link to make one, the main site from every account', async () => {
  const plugin = await loadPlugin({ dir, http: fakeCloudflare().http, ...both });
  const token = plugin.settings().find((s) => s.key === 'token');
  assert.equal(token.type, 'password');
  assert.equal(token.required, true);
  assert.deepEqual(
    (await plugin.settingChoices('zone')).map((c) => c.label),
    ['blog.example.net', 'clientsite.co', 'shop.example.com', 'stupidboss.in'],
  );
});

test('Test settings: sites per account, and which token does not work', async () => {
  const cf = fakeCloudflare();
  const good = await loadPlugin({ dir, http: cf.http, ...both });
  assert.deepEqual(await good.check(), {
    ok: true,
    message: 'Connected: 4 sites in 2 accounts, 1 not live on Cloudflare yet',
    details: ['Agency: 3 sites', 'Client X: 1 site'],
  });
  const halfBroken = await loadPlugin({ dir, http: cf.http, settings: both.settings, secrets: { 'token.x1': 'typo' } });
  const r = await halfBroken.check();
  assert.equal(r.ok, false);
  assert.equal(r.message, '1 token of 2 do not work');
  assert.match(r.details[1], /Client X: Cloudflare does not accept this API token/);
  const none = await loadPlugin({ dir, http: cf.http });
  assert.equal((await none.check()).message, 'No API token yet');
});

test('panel: connect, add a client’s token, sites grouped by account, remove it again', async () => {
  const plugin = await loadPlugin({ dir, http: fakeCloudflare().http });
  assert.match(await plugin.renderPanel('sites'), /Connect Cloudflare/);
  let { html } = await plugin.panelAction('sites', 'add-token', { label: 'Agency', token: 't-agency' });
  assert.match(html, /Agency connected: 3 sites/);
  assert.equal(plugin.record.settings.token, 't-agency');
  assert.equal(plugin.record.settings.zone, BLOG); // the first site, by name, became the main site
  ({ html } = await plugin.panelAction('sites', 'tokens'));
  assert.match(html, /<h1>Tokens<\/h1>/);
  ({ html } = await plugin.panelAction('sites', 'add-token', { label: 'Client X', token: 't-client' }));
  assert.match(html, /Client X connected: 1 site/);
  const id = Object.keys(plugin.record.secrets)[0].slice('token.'.length);
  assert.equal(plugin.record.secrets[`token.${id}`], 't-client'); // in the keychain, not the settings
  ({ html } = await plugin.panelAction('sites', 'list'));
  assert.match(html, /<h3>Agency<\/h3>/);
  assert.match(html, /<h3>Client X<\/h3>/);
  assert.match(html, /<b>4 sites<\/b>/);
  ({ html } = await plugin.panelAction('sites', `remove-token:${id}`));
  assert.deepEqual(plugin.record.secrets, {});
  ({ html } = await plugin.panelAction('sites', 'list'));
  assert.match(html, /<b>3 sites<\/b>/);
});

test('panel: a token that stops working is named, the others keep working', async () => {
  const plugin = await loadPlugin({ dir, http: fakeCloudflare().http, settings: both.settings, secrets: { 'token.x1': 'revoked' } });
  const html = await plugin.renderPanel('sites');
  assert.match(html, /<b>Client X<\/b>: Cloudflare does not accept this API token/);
  assert.match(html, /shop\.example\.com/);
});

test('step: each site is cleared with the token that reaches it', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both, settings: { ...both.settings, zone: SHOP } });
  assert.equal((await plugin.runStep('purge', { what: 'everything', zone: 'https://www.clientsite.co/' })).message, 'Cleared everything on clientsite.co');
  assert.equal((await plugin.runStep('purge', { what: 'everything', zone: '' })).message, 'Cleared everything on shop.example.com');
  assert.deepEqual(
    cf.purges().map((c) => [c.path, c.token]),
    [
      [`/zones/${CLIENT}/purge_cache`, 't-client'],
      [`/zones/${SHOP}/purge_cache`, 't-agency'],
    ],
  );
  await assert.rejects(plugin.runStep('purge', { what: 'everything', zone: 'other.org' }), /No token reaches other\.org/);
});

test('step: 100 addresses a request, folders by prefix, waiting when Cloudflare asks to', async () => {
  const cf = fakeCloudflare({ busy: 2 });
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { siteOpts: QUIET, token: 't-agency', zone: SHOP } });
  const urls = Array.from({ length: 101 }, (_, i) => `https://shop.example.com/${i}.css`);
  const r = await plugin.runStep('purge', { what: 'urls', urls: [...urls, 'hello'].join('\n') });
  assert.equal(r.message, 'Cleared 101 addresses on shop.example.com');
  assert.deepEqual(r.log, ['Left out (not an address): hello']);
  assert.ok(r.progress.some((p) => /asks to wait 0 s/.test(p.text)));
  const f = await plugin.runStep('purge', { what: 'folders', urls: 'https://shop.example.com/blog\nhttps://shop.example.com/img/?v=2' });
  assert.equal(f.message, 'Cleared 2 folders on shop.example.com');
  assert.deepEqual(cf.purges().at(-1).body, { prefixes: ['shop.example.com/blog/', 'shop.example.com/img/'] });
  const stuck = await loadPlugin({ dir, http: fakeCloudflare({ busy: 9 }).http, settings: { siteOpts: QUIET, token: 't-agency', zone: SHOP } });
  await assert.rejects(stuck.runStep('purge', { what: 'everything' }), /limiting requests: wait a minute/);
});

const shop = { id: 'p-shop', name: 'Shop server', website: { url: 'https://shop.example.com', root: '/var/www/html' } };

test('right-click: the connection’s website finds the site, with no question', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const r = await plugin.runCommand('purge-files', ['/var/www/html/css/a b.css', { path: '/var/www/html/img', isDir: true }], { server: 'Shop server', connection: shop });
  assert.deepEqual(r.asked, []);
  assert.deepEqual(
    cf.purges().map((c) => c.body),
    [{ files: ['https://shop.example.com/css/a%20b.css'] }, { prefixes: ['shop.example.com/img/'] }],
  );
  assert.equal(r.outcome.title, 'Cache cleared');
  assert.deepEqual(r.outcome.stats, [
    { label: 'File', value: '1' },
    { label: 'Folder (all inside)', value: '1' },
  ]);
});

test('right-click: two connections with the same folder each use their own website', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const client = { id: 'p-client', name: 'Client server', website: { url: 'https://clientsite.co', root: '/var/www/html' } };
  await plugin.runCommand('purge-files', ['/var/www/html/index.php'], { server: 'Shop server', connection: shop });
  await plugin.runCommand('purge-files', ['/var/www/html/index.php'], { server: 'Client server', connection: client });
  assert.deepEqual(
    cf.purges().map((c) => [c.body.files[0], c.token]),
    [
      ['https://shop.example.com/index.php', 't-agency'],
      ['https://clientsite.co/index.php', 't-client'],
    ],
  );
});

test('right-click: shared hosting, several domains under one login, found by their folders', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const hosting = { id: 'p-h', name: 'hirevarssftp', website: { url: 'https://other-site.com', root: '/home/u1/domains/other-site.com/public_html' } };
  const r = await plugin.runCommand(
    'purge-files',
    ['/home/u1/domains/stupidboss.in/public_html/css/site.css', '/home/u1/domains/clientsite.co/public_html/index.php'],
    { server: 'hirevarssftp', connection: hosting },
  );
  assert.deepEqual(r.asked, []);
  assert.deepEqual(cf.purges().map((c) => c.body.files[0]), ['https://stupidboss.in/css/site.css', 'https://clientsite.co/index.php']);
  // stupidboss.in is not live on Cloudflare yet: cleared, and the result says it changes nothing.
  assert.equal(r.outcome.status, 'warn');
  assert.match(r.outcome.message, /stupidboss\.in is not live on Cloudflare yet/);
  assert.deepEqual(r.outcome.stats.at(-1), { label: 'Sites', value: '2' });
});

test('right-click: a connection without a website: FilePilot asks for it and saves it there', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const bare = { id: 'p-new', name: 'New server', website: null };
  const r = await plugin.runCommand('purge-files', ['/srv/shop/public/js/app.js'], {
    server: 'New server',
    connection: bare,
    website: { url: 'https://shop.example.com', root: '/srv/shop/public' },
  });
  assert.deepEqual(plugin.record.websites, [{ connection: 'New server', url: 'https://shop.example.com', root: '/srv/shop/public' }]);
  assert.deepEqual(cf.purges()[0].body, { files: ['https://shop.example.com/js/app.js'] });
  assert.match(r.outcome.message, /Visitors to shop\.example\.com now get the new file/);
  // Cancelled: nothing cleared, nothing said.
  const cancelled = await plugin.runCommand('purge-files', ['/srv/other/a.js'], { server: 'Other', connection: { id: 'p-o', name: 'Other', website: null }, website: null });
  assert.equal(cancelled.outcome, undefined);
  assert.equal(cf.purges().length, 1);
});

test('right-click: a folder outside the connection’s website: asks once which site, remembers, can be forgotten', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const first = await plugin.runCommand('purge-files', ['/opt/blog/public/post.html'], {
    server: 'Shop server',
    connection: shop,
    answers: { zone: BLOG, address: 'https://blog.example.net', root: '/opt/blog/public' },
  });
  assert.equal(first.asked[0].title, 'Which site is this file on?');
  assert.equal(first.asked[0].fields[2].default, '/opt/blog/public');
  assert.deepEqual(cf.purges()[0].body, { files: ['https://blog.example.net/post.html'] });
  const again = await plugin.runCommand('purge-files', ['/opt/blog/public/a/b.html'], { server: 'Shop server', connection: shop });
  assert.deepEqual(again.asked, []);
  // On another connection, the same folder is not this site.
  const elsewhere = await plugin.runCommand('purge-files', ['/opt/blog/public/a/b.html'], { server: 'Other', connection: { id: 'p-o', name: 'Other', website: shop.website }, answers: null });
  assert.equal(elsewhere.asked.length, 1);
  // The site's page lists the folder (Activity); Forget makes it ask again.
  await plugin.panelAction('sites', `site:${BLOG}`);
  let { html } = await plugin.panelAction('sites', 'tab:activity');
  assert.match(html, /Shop server/);
  const forget = html.match(/data-action="(forget:[^"]+)"/)[1];
  ({ html } = await plugin.panelAction('sites', forget.replace(/&amp;/g, '&')));
  assert.match(html, /Forgotten/);
  assert.equal((await plugin.runCommand('purge-files', ['/opt/blog/public/x.html'], { server: 'Shop server', connection: shop, answers: null })).asked.length, 1);
});

test('right-click: settings of version 1.0 keep working', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { siteOpts: QUIET, token: 't-agency', zone: SHOP, site: 'https://shop.example.com/', root: '/var/www/html' } });
  const r = await plugin.runCommand('purge-files', ['/var/www/html/index.php']);
  assert.deepEqual(r.asked, []);
  // The home page is index.php: its folder's address "/" is cleared with it.
  assert.deepEqual(cf.purges()[0].body, { files: ['https://shop.example.com/index.php', 'https://shop.example.com/'] });
});

test('palette: clear a whole site after asking which', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both, settings: { ...both.settings, zone: CLIENT } });
  const r = await plugin.runCommand('purge-site', [], { answers: {} });
  assert.equal(r.asked[0].fields[0].default, CLIENT);
  assert.equal(r.message, 'Cleared everything Cloudflare keeps for clientsite.co');
  assert.equal(cf.purges()[0].token, 't-client');
});

test('wide view: a table of every site, filtered by state', async () => {
  const plugin = await loadPlugin({ dir, http: fakeCloudflare().http, ...both });
  let html = await plugin.renderPanel('sites');
  assert.match(html, /class="fp-narrow/);
  assert.match(html, /class="fp-wide/);
  assert.equal((html.match(/<tr data-filter-item="sites"/g) || []).length, 4);
  assert.match(html, /<th scope="col">Account<\/th>/);
  ({ html } = await plugin.panelAction('sites', 'table:notlive'));
  assert.equal((html.match(/<tr data-filter-item="sites"/g) || []).length, 1);
  assert.match(html, /stupidboss\.in/);
  // A not-live site has no Clear everything (it would change nothing).
  assert.ok(!html.includes(`data-action="all:${NEW}"`));
});

test('panel: text from Cloudflare is shown as text, never as HTML', async () => {
  const accounts = { 't-agency': { name: '<b>Evil</b>', zones: [{ id: SHOP, name: '<img src=x onerror=alert(1)>.com', status: 'active', plan: 'Free' }] } };
  const plugin = await loadPlugin({ dir, http: fakeCloudflare({ accounts }).http, settings: { siteOpts: QUIET, token: 't-agency' } });
  const html = await plugin.renderPanel('sites');
  assert.ok(!html.includes('<img') && !html.includes('<b>Evil'));
  assert.ok(html.includes('&lt;img'));
});

test('right-click: cache status of files, in words', async () => {
  const statuses = { '/a.css': { 'cf-ray': '1', 'cf-cache-status': 'HIT', age: '7200' }, '/b.html': { 'cf-ray': '1', 'cf-cache-status': 'DYNAMIC' }, '/c.js': {} };
  const cf = fakeCloudflare({ site: (url) => ({ status: 200, headers: statuses[new URL(url).pathname] }) });
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { siteOpts: QUIET, token: 't-agency' } });
  const r = await plugin.runCommand('cache-status', ['/var/www/html/a.css', '/var/www/html/b.html', '/var/www/html/c.js'], { server: 'Shop server', connection: shop });
  assert.deepEqual(r.outcome.stats, [
    { label: 'Cached', value: '1' },
    { label: 'Not cached', value: '2' },
  ]);
  assert.match(r.outcome.details[0].text, /a\.css: Cached \(HIT\), stored 2 h ago/);
  assert.match(r.outcome.details[1].text, /Not cached \(DYNAMIC\): Cloudflare does not cache this kind of file/);
  assert.match(r.outcome.details[2].text, /Not served through Cloudflare/);
  assert.ok(cf.calls.filter((c) => c.site).every((c) => c.method === 'HEAD'));
  assert.equal(cf.purges().length, 0);
});

test('clears what visitors open: folder pages, www. and non-www, versioned copies', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency', siteOpts: JSON.stringify({ [SHOP]: { versions: true } }) } });
  await plugin.runCommand('purge-files', ['/var/www/html/blog/index.html'], { server: 'Shop server', connection: shop });
  const [files, prefixes] = cf.purges().map((c) => c.body);
  assert.deepEqual(files.files.sort(), [
    'https://shop.example.com/blog',
    'https://shop.example.com/blog/',
    'https://shop.example.com/blog/index.html',
    'https://www.shop.example.com/blog',
    'https://www.shop.example.com/blog/',
    'https://www.shop.example.com/blog/index.html',
  ]);
  // ?v= copies: the file's own path as a prefix (no "/" added: not a folder).
  assert.ok(prefixes.prefixes.includes('shop.example.com/blog/index.html'));
  assert.ok(!prefixes.prefixes.some((x) => x.endsWith('index.html/')));
  // A folder on both hosts.
  await plugin.runCommand('purge-files', [{ path: '/var/www/html/img', isDir: true }], { server: 'Shop server', connection: shop });
  assert.deepEqual(cf.purges().at(-1).body.prefixes.sort(), ['shop.example.com/img/', 'www.shop.example.com/img/']);
});

test('warm-up after clearing loads the pages again', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency', siteOpts: JSON.stringify({ [SHOP]: { bothHosts: false, warm: true } }) } });
  await plugin.runCommand('purge-files', ['/var/www/html/a.css'], { server: 'Shop server', connection: shop });
  assert.deepEqual(cf.calls.filter((c) => c.site).map((c) => [c.method, c.site]), [['GET', 'https://shop.example.com/a.css']]);
});

test('site page: three tabs; Clear by default, settings and activity a click away', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { siteOpts: QUIET, token: 't-agency' } });
  let { html } = await plugin.panelAction('sites', `site:${NEW}`);
  assert.match(html, /Not live on Cloudflare yet/);
  assert.match(html, /role="tab" aria-selected="true" data-action="tab:clear">Clear/);
  ({ html } = await plugin.panelAction('sites', `site:${SHOP}`));
  assert.match(html, /data-action="purge-all" data-confirm="Clear everything Cloudflare keeps for shop\.example\.com\?/);
  assert.match(html, /What a clear includes/);
  ({ html } = await plugin.panelAction('sites', 'mode:folder'));
  ({ html } = await plugin.panelAction('sites', 'purge-folder', { folder: 'https://shop.example.com/blog/' }));
  assert.match(html, /Cleared 1 folder/);
  assert.deepEqual(cf.purges().at(-1).body, { prefixes: ['shop.example.com/blog/'] });
  ({ html } = await plugin.panelAction('sites', 'tab:settings'));
  assert.match(html, /<h3>On Cloudflare<\/h3>/);
  assert.match(html, /data-tip="Development Mode: Cloudflare stops caching for 3 hours/);
  assert.match(html, /role="switch" aria-checked="false" aria-label="Pause caching" data-action="dev-on"/);
  ({ html } = await plugin.panelAction('sites', 'dev-on'));
  assert.match(html, /Caching paused for 3 hours/);
  ({ html } = await plugin.panelAction('sites', 'attack-on'));
  ({ html } = await plugin.panelAction('sites', 'attack-off'));
  assert.match(html, /security level back to medium/);
  ({ html } = await plugin.panelAction('sites', 'online-on'));
  assert.match(html, /Always Online is on/);
  ({ html } = await plugin.panelAction('sites', 'browser-ttl', { ttl: '86400' }));
  assert.match(html, /<option value="86400" selected>1 day<\/option>/);
  ({ html } = await plugin.panelAction('sites', 'tab:activity'));
  assert.match(html, /<span class="fp-stat-value">10k<\/span><span class="fp-stat-label">Requests<\/span>/);
  assert.match(html, /80%<\/span><span class="fp-stat-label">From cache/);
  assert.match(html, /Under attack off/);
  ({ html } = await plugin.panelAction('sites', 'list'));
  assert.match(html, /<b>3 sites<\/b>/);
});

test('site page: without the permissions it says what the token needs', async () => {
  const cf = fakeCloudflare({ refuse: (path) => path.includes('/settings/') || path.includes('/rulesets') });
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency' } });
  await plugin.panelAction('sites', `site:${SHOP}`);
  const { html } = await plugin.panelAction('sites', 'tab:settings');
  assert.equal(html.match(/>Not allowed</g).length, 4);
  assert.match(html, /To cache whole folders, give the token Zone → Cache Rules → Edit/);
  assert.ok(!/data-action="(dev|attack|online)-/.test(html));
});

test('site page: folders cached whole, adding and removing only its own rules', async () => {
  const cf = fakeCloudflare();
  cf.rulesets[SHOP] = { id: 'rs1', rules: [{ id: 'mine', description: 'my own rule', expression: 'true', action: 'set_cache_settings' }] };
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency' } });
  await plugin.panelAction('sites', `site:${SHOP}`);
  await plugin.panelAction('sites', 'tab:settings');
  let { html } = await plugin.panelAction('sites', 'rule-add', { rulefolder: 'https://shop.example.com/assets' });
  assert.match(html, /Everything under \/assets\/ is cached now/);
  assert.deepEqual(cf.rulesets[SHOP].rules.map((r) => r.description), ['my own rule', 'FilePilot: cache everything under /assets/']);
  assert.ok(!cf.calls.some((c) => c.method === 'PUT'));
  const id = html.match(/data-action="rule-remove:([^"]+)"/)[1];
  await plugin.panelAction('sites', `rule-remove:${id}`);
  await plugin.panelAction('sites', 'rule-remove:mine');
  assert.deepEqual(cf.rulesets[SHOP].rules.map((r) => r.id), ['mine']);
  await plugin.panelAction('sites', `site:${BLOG}`);
  await plugin.panelAction('sites', 'rule-add', { rulefolder: '/blog' });
  assert.deepEqual(cf.rulesets[BLOG].rules.map((r) => r.description), ['FilePilot: cache everything under /blog/']);
  ({ html } = await plugin.panelAction('sites', 'rule-add', { rulefolder: '/bad"path' }));
  assert.match(html, /A folder is a path like \/assets\//);
});

test('site page: FilePilot options, and a production site asks twice', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency' } });
  await plugin.panelAction('sites', `site:${SHOP}`);
  let { html } = await plugin.panelAction('sites', 'tab:settings');
  assert.match(html, /aria-label="www\. and non-www" data-action="opt:bothHosts:false"/);
  ({ html } = await plugin.panelAction('sites', 'opt:production:true'));
  assert.match(html, /fp-badge warn"[^>]*>Production/);
  ({ html } = await plugin.panelAction('sites', 'tab:clear'));
  assert.match(html, /Clear everything Cloudflare keeps for shop\.example\.com\? This is a production site\./);
  // Clearing files from a production connection marks the site by itself.
  await plugin.runCommand('purge-files', ['/var/www/html/blog/x.css'], { server: 'Live', connection: { ...shop, id: 'p-live', production: true } });
  assert.equal(JSON.parse(plugin.record.settings.siteOpts)[SHOP].production, true);
});

test('when files change: only sites switched on are cleared, renames at their old address, nothing asked', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const ch = (change, path, extra = {}) => ({ change, path, isDir: false, url: path.startsWith('/var/www/html') ? `https://shop.example.com${path.slice(13)}` : null, connection: shop, ...extra });
  assert.equal((await plugin.change([ch('upload', '/var/www/html/a.css')])).message, undefined);
  await plugin.panelAction('sites', `site:${SHOP}`);
  await plugin.panelAction('sites', 'opt:autoClear:true');
  const r = await plugin.change([
    ch('upload', '/var/www/html/a.css'),
    ch('delete', '/var/www/html/old', { isDir: true }),
    ch('rename', '/var/www/html/new.css', { from: '/var/www/html/was.css', fromUrl: 'https://shop.example.com/was.css' }),
    ch('upload', '/srv/unknown/y.js', { connection: { id: 'p-z', name: 'z', website: null } }),
  ]);
  assert.match(r.message, /^cleared .* on shop\.example\.com after your changes$/);
  const bodies = cf.purges().map((c) => c.body);
  assert.deepEqual(bodies[0].files.sort(), ['https://shop.example.com/a.css', 'https://shop.example.com/was.css']);
  assert.deepEqual(bodies[1].prefixes.sort(), ['shop.example.com/old/', 'shop.example.com/was.css/']);
  const { html } = await plugin.panelAction('sites', 'tab:activity');
  assert.match(html, /After upload, delete, rename · Shop server/);
});

test('when files change: a site that cannot be cleared does not keep the others from it', async () => {
  const cf = fakeCloudflare({ refuse: (path) => path === `/zones/${CLIENT}/purge_cache` });
  const siteOpts = JSON.stringify({ [SHOP]: { autoClear: true, bothHosts: false }, [CLIENT]: { autoClear: true, bothHosts: false } });
  const plugin = await loadPlugin({ dir, http: cf.http, ...both, settings: { ...both.settings, siteOpts } });
  const r = await plugin.change([
    { change: 'upload', path: '/home/u1/domains/clientsite.co/public_html/b.js', connection: { id: 'p-h', name: 'h', website: null } },
    { change: 'upload', path: '/var/www/html/a.css', url: 'https://shop.example.com/a.css', connection: shop },
  ]);
  assert.match(r.message, /^cleared 1 file on shop\.example\.com after your changes; not cleared: clientsite\.co: The API token is not allowed/);
  assert.deepEqual(cf.purges().filter((c) => c.path.includes(SHOP)).map((c) => c.body.files), [['https://shop.example.com/a.css']]);
});

test('warm-up of a whole site: the pages of a sitemap index (WordPress, Yoast)', async () => {
  const xml = (locs) => `<?xml version="1.0"?><urlset>${locs.map((l) => `<url><loc>${l}</loc></url>`).join('')}</urlset>`;
  const site = (url) =>
    url.endsWith('/sitemap.xml')
      ? { status: 200, body: xml(['https://shop.example.com/wp-sitemap-posts-post-1.xml', 'https://shop.example.com/wp-sitemap-posts-page-1.xml']) }
      : url.endsWith('-post-1.xml')
        ? { status: 200, body: xml(['https://shop.example.com/hello/', 'https://shop.example.com/news/']) }
        : url.endsWith('-page-1.xml')
          ? { status: 200, body: xml(['https://shop.example.com/about/', 'https://shop.example.com/hello/']) }
          : { status: 200, headers: {} };
  const cf = fakeCloudflare({ site });
  const plugin = await loadPlugin({ dir, http: cf.http, ...both, settings: { ...both.settings, zone: SHOP } });
  const warm = await plugin.runStep('warm-up', { zone: '', pages: 'sitemap' });
  assert.equal(warm.message, 'Warmed up 4 of 4 page(s) on shop.example.com');
  const loaded = cf.calls.filter((c) => c.site && !c.site.endsWith('.xml')).map((c) => c.site).sort();
  assert.deepEqual(loaded, ['https://shop.example.com/', 'https://shop.example.com/about/', 'https://shop.example.com/hello/', 'https://shop.example.com/news/']);
});

test('check cache: an address that does not answer is said, and the others are still checked', async () => {
  const cf = fakeCloudflare({
    site: (url) => {
      if (url.endsWith('/down')) throw new Error('Could not connect');
      return { status: url.endsWith('/gone') ? 404 : 200, headers: { 'cf-ray': '1', 'cf-cache-status': 'HIT' } };
    },
  });
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const r = await plugin.runStep('check-cache', { urls: 'https://shop.example.com/down\nhttps://shop.example.com/gone\nhttps://shop.example.com/a.css' });
  assert.equal(r.message, '1 address not cached, of 3');
  assert.deepEqual(r.outcome.details.map((d) => d.status), ['error', 'error', 'ok']);
  assert.match(r.outcome.details[1].text, /the site answered 404/);
});

test('workflow blocks: clear what earlier steps changed', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both });
  const changed = [
    { change: 'upload', path: '/var/www/html/a.css', isDir: false, url: 'https://shop.example.com/a.css', connection: shop },
    { change: 'upload', path: '/home/u1/domains/clientsite.co/public_html/b.js', isDir: false, url: null, connection: { id: 'p-h', name: 'h', website: null } },
    { change: 'upload', path: '/srv/nowhere/c.js', isDir: false, url: null, connection: { id: 'p-z', name: 'z', website: null } },
  ];
  const r = await plugin.runStep('purge-changed', {}, { changed });
  assert.equal(r.message, 'Cleared 1 file on shop.example.com, 1 file on clientsite.co');
  assert.deepEqual(r.log, ['1 file not on a known site (set its connection’s Website): left out']);
  assert.deepEqual(cf.purges().map((c) => [c.token, c.body.files[0]]), [['t-agency', 'https://shop.example.com/a.css'], ['t-client', 'https://clientsite.co/b.js']]);
  // Only one site; nothing changed earlier.
  assert.equal((await plugin.runStep('purge-changed', { zone: 'clientsite.co' }, { changed })).message, 'Cleared 1 file on clientsite.co');
  assert.equal((await plugin.runStep('purge-changed', {}, { changed: [] })).message, 'Nothing changed on servers earlier in this run: nothing to clear');
});

test('workflow blocks: settings, guards and checks', async () => {
  const cf = fakeCloudflare({ site: (url) => ({ status: 200, headers: url.endsWith('.css') ? { 'cf-ray': '1', 'cf-cache-status': 'HIT' } : { 'cf-ray': '1', 'cf-cache-status': 'MISS' } }) });
  const plugin = await loadPlugin({ dir, http: cf.http, ...both, settings: { ...both.settings, zone: SHOP } });
  assert.equal((await plugin.runStep('check-live', { zone: '' })).message, 'shop.example.com is live on Cloudflare');
  await assert.rejects(plugin.runStep('check-live', { zone: 'stupidboss.in' }), /not live on Cloudflare yet/);
  assert.equal((await plugin.runStep('dev-mode', { zone: '', mode: 'on' })).message, 'Caching paused on shop.example.com for 3 hours');
  assert.equal(cf.settings[`${SHOP}/development_mode`], 'on');
  assert.equal((await plugin.runStep('under-attack', { zone: '', mode: 'on' })).message, 'Under attack is on for shop.example.com');
  assert.equal((await plugin.runStep('under-attack', { zone: '', mode: 'off' })).message, 'Under attack is off for shop.example.com (security level medium)');
  assert.equal((await plugin.runStep('always-online', { zone: 'clientsite.co', mode: 'on' })).message, 'Always Online is on for clientsite.co');
  assert.equal((await plugin.runStep('browser-cache', { zone: '', ttl: '604800' })).message, 'Browser cache on shop.example.com: 1 week');
  assert.equal((await plugin.runStep('folder-cache', { zone: '', folder: '/assets', mode: 'on' })).message, 'Everything under /assets/ on shop.example.com is cached');
  assert.equal((await plugin.runStep('folder-cache', { zone: '', folder: '/assets/', mode: 'off' })).message, '/assets/ on shop.example.com is cached as usual again');
  const check = await plugin.runStep('check-cache', { urls: 'https://shop.example.com/a.css\nhttps://shop.example.com/' });
  assert.equal(check.message, '1 address not cached, of 2');
  assert.equal(check.outcome.status, undefined);
  assert.equal((await plugin.runStep('check-cache', { urls: 'https://shop.example.com/', strict: true })).outcome.status, 'error');
  const warm = await plugin.runStep('warm-up', { zone: '', pages: 'urls', urls: 'https://shop.example.com/\nhttps://shop.example.com/about' });
  assert.equal(warm.message, 'Warmed up 2 of 2 page(s) on shop.example.com');
  // Every block of the manifest has code (the harness checks), and all are listed.
  assert.deepEqual(plugin.manifest.contributes.steps.map((s) => s.id), ['purge', 'purge-changed', 'warm-up', 'check-cache', 'check-live', 'dev-mode', 'under-attack', 'always-online', 'browser-cache', 'folder-cache']);
});
