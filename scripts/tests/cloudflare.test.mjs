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
function fakeCloudflare({ refuse = null, busy = 0, accounts = ACCOUNTS } = {}) {
  const calls = [];
  const dev = {};
  const level = {};
  let tooMany = busy;
  const answer = (status, body, headers = {}) => ({ status, ok: status < 400, body: JSON.stringify(body), headers });
  const ok = (result) => answer(200, { success: true, errors: [], result });
  const http = (url, o = {}) => {
    const path = new URL(url).pathname.replace(/^\/client\/v4/, '');
    const token = String(o.headers?.Authorization || '').replace(/^Bearer /, '');
    calls.push({ method: o.method || 'GET', path, token, body: o.body ? JSON.parse(o.body) : undefined });
    const acct = accounts[token];
    if (!acct) return answer(400, { success: false, errors: [{ code: 6003, message: 'Invalid request headers' }] });
    if (refuse && refuse(path, o)) return answer(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] });
    if (path === '/zones') return ok(acct.zones.map((z) => ({ ...z, paused: false, plan: { name: z.plan }, account: { name: acct.name } })));
    const m = path.match(/^\/zones\/(\w+)\/(purge_cache|settings\/development_mode|settings\/security_level)$/);
    if (!m || !acct.zones.some((z) => z.id === m[1])) return answer(404, { success: false, errors: [{ code: 7003, message: 'Could not route' }] });
    if (m[2] === 'purge_cache') {
      if (tooMany > 0) {
        tooMany--;
        return answer(429, { success: false, errors: [{ code: 971, message: 'Please wait' }] }, { 'Retry-After': '0' });
      }
      return ok({ id: m[1] });
    }
    const store = m[2].endsWith('development_mode') ? dev : level;
    if (o.method === 'PATCH') store[m[1]] = JSON.parse(o.body).value;
    return ok({ value: store[m[1]] ?? (store === dev ? 'off' : 'medium') });
  };
  return { http, calls, purges: () => calls.filter((c) => c.path.endsWith('/purge_cache')) };
}

const both = { settings: { token: 't-agency', accounts: JSON.stringify([{ id: 'main', label: 'Agency' }, { id: 'x1', label: 'Client X' }]) }, secrets: { 'token.x1': 't-client' } };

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
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency', zone: SHOP } });
  const urls = Array.from({ length: 101 }, (_, i) => `https://shop.example.com/${i}.css`);
  const r = await plugin.runStep('purge', { what: 'urls', urls: [...urls, 'hello'].join('\n') });
  assert.equal(r.message, 'Cleared 101 addresses on shop.example.com');
  assert.deepEqual(r.log, ['Left out (not an address): hello']);
  assert.ok(r.progress.some((p) => /asks to wait 0 s/.test(p.text)));
  const f = await plugin.runStep('purge', { what: 'folders', urls: 'https://shop.example.com/blog\nhttps://shop.example.com/img/?v=2' });
  assert.equal(f.message, 'Cleared 2 folders on shop.example.com');
  assert.deepEqual(cf.purges().at(-1).body, { prefixes: ['shop.example.com/blog/', 'shop.example.com/img/'] });
  const stuck = await loadPlugin({ dir, http: fakeCloudflare({ busy: 9 }).http, settings: { token: 't-agency', zone: SHOP } });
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
  // The site's page lists the folder; Forget makes it ask again.
  let { html } = await plugin.panelAction('sites', `site:${BLOG}`);
  assert.match(html, /Shop server/);
  const forget = html.match(/data-action="(forget:[^"]+)"/)[1];
  ({ html } = await plugin.panelAction('sites', forget.replace(/&amp;/g, '&')));
  assert.match(html, /Forgotten/);
  assert.equal((await plugin.runCommand('purge-files', ['/opt/blog/public/x.html'], { server: 'Shop server', connection: shop, answers: null })).asked.length, 1);
});

test('right-click: settings of version 1.0 keep working', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency', zone: SHOP, site: 'https://shop.example.com/', root: '/var/www/html' } });
  const r = await plugin.runCommand('purge-files', ['/var/www/html/index.php']);
  assert.deepEqual(r.asked, []);
  assert.deepEqual(cf.purges()[0].body, { files: ['https://shop.example.com/index.php'] });
});

test('palette: clear a whole site after asking which', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, ...both, settings: { ...both.settings, zone: CLIENT } });
  const r = await plugin.runCommand('purge-site', [], { answers: {} });
  assert.equal(r.asked[0].fields[0].default, CLIENT);
  assert.equal(r.message, 'Cleared everything Cloudflare keeps for clientsite.co');
  assert.equal(cf.purges()[0].token, 't-client');
});

test('site page: not-live explained, pause caching and Under attack, back to the level before', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency' } });
  let { html } = await plugin.panelAction('sites', `site:${NEW}`);
  assert.match(html, /Not live yet/);
  assert.match(html, /nameservers still point to your host/);
  ({ html } = await plugin.panelAction('sites', `site:${SHOP}`));
  assert.match(html, /role="switch" aria-checked="false" aria-label="Pause caching" data-action="dev-on"/);
  assert.match(html, /data-action="attack-on" data-confirm="Turn on Under attack/);
  ({ html } = await plugin.panelAction('sites', 'dev-on'));
  assert.match(html, /Caching paused for 3 hours/);
  assert.match(html, /aria-checked="true" aria-label="Pause caching"/);
  ({ html } = await plugin.panelAction('sites', 'attack-on'));
  ({ html } = await plugin.panelAction('sites', 'attack-off'));
  assert.match(html, /security level back to medium/);
  ({ html } = await plugin.panelAction('sites', 'mode:folder'));
  assert.match(html, /name="folder"/);
  ({ html } = await plugin.panelAction('sites', 'purge-folder', { folder: 'https://shop.example.com/blog/' }));
  assert.match(html, /Cleared 1 folder/);
  assert.deepEqual(cf.purges().at(-1).body, { prefixes: ['shop.example.com/blog/'] });
  ({ html } = await plugin.panelAction('sites', 'list'));
  assert.match(html, /<b>3 sites<\/b>/);
});

test('site page: without Zone Settings → Edit, it says what the token needs', async () => {
  const cf = fakeCloudflare({ refuse: (path) => path.includes('/settings/') });
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't-agency' } });
  const { html } = await plugin.panelAction('sites', `site:${SHOP}`);
  assert.equal(html.match(/The token needs Zone Settings → Edit/g).length, 2);
  assert.ok(!html.includes('fp-switch'));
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
  const plugin = await loadPlugin({ dir, http: fakeCloudflare({ accounts }).http, settings: { token: 't-agency' } });
  const html = await plugin.renderPanel('sites');
  assert.ok(!html.includes('<img') && !html.includes('<b>Evil'));
  assert.ok(html.includes('&lt;img'));
});
