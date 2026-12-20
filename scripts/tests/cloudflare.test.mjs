// Cloudflare 1.1: run as FilePilot runs it, against a fake Cloudflare API.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/cloudflare/', import.meta.url);
const SHOP = 'a'.repeat(32);
const BLOG = 'b'.repeat(32);

/** Cloudflare's API as far as the plugin uses it, recording each call. */
function fakeCloudflare({ token = 't0k', zones = [{ id: SHOP, name: 'shop.example.com' }, { id: BLOG, name: 'blog.example.net' }], refuse = null } = {}) {
  const calls = [];
  let dev = 'off';
  const answer = (status, body) => ({ status, ok: status < 400, body: JSON.stringify(body) });
  const ok = (result) => answer(200, { success: true, errors: [], result });
  const http = (url, o = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/client\/v4/, '');
    calls.push({ method: o.method || 'GET', path, body: o.body ? JSON.parse(o.body) : undefined });
    if (o.headers?.Authorization !== `Bearer ${token}`) return answer(400, { success: false, errors: [{ code: 6003, message: 'Invalid request headers' }] });
    if (refuse && refuse(path, o)) return answer(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] });
    if (path === '/zones') return ok(zones.map((z) => ({ ...z, status: 'active', paused: false, plan: { name: 'Free Website' } })));
    let m = path.match(/^\/zones\/(\w+)\/purge_cache$/);
    if (m) return zones.some((z) => z.id === m[1]) ? ok({ id: m[1] }) : answer(404, { success: false, errors: [{ code: 7003, message: 'Could not route' }] });
    m = path.match(/^\/zones\/(\w+)\/settings\/development_mode$/);
    if (m) {
      if (o.method === 'PATCH') dev = JSON.parse(o.body).value;
      return ok({ id: 'development_mode', value: dev });
    }
    return answer(404, { success: false, errors: [] });
  };
  return { http, calls, purges: () => calls.filter((c) => c.path.endsWith('/purge_cache')) };
}

test('settings: a token with a link to make one, the main site filled from Cloudflare', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k' } });
  const token = plugin.settings().find((s) => s.key === 'token');
  assert.equal(token.type, 'password');
  assert.equal(token.required, true);
  assert.deepEqual(await plugin.settingChoices('zone'), [
    { value: BLOG, label: 'blog.example.net' },
    { value: SHOP, label: 'shop.example.com' },
  ]);
});

test('Test settings: the sites the token reaches, or what is wrong', async () => {
  const cf = fakeCloudflare();
  const good = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k', zone: SHOP } });
  const r = await good.check();
  assert.equal(r.ok, true);
  assert.equal(r.message, 'Connected: the token reaches 2 sites');
  assert.deepEqual(r.details, ['blog.example.net: active · Free Website', 'shop.example.com: active · Free Website · main site']);

  const wrong = await loadPlugin({ dir, http: cf.http, settings: { token: 'typo' } });
  assert.deepEqual(await wrong.check(), { ok: false, message: 'Cloudflare does not accept this API token: check it was copied whole, or create a new one', details: [] });

  const none = await loadPlugin({ dir, http: fakeCloudflare({ zones: [] }).http, settings: { token: 't0k' } });
  assert.equal((await none.check()).message, 'The token works but reaches no sites');

  const empty = await loadPlugin({ dir, http: cf.http });
  assert.match((await empty.check()).message, /Add your Cloudflare API token/);
});

test('step: everything on a site named in the step, or the main site', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k', zone: SHOP } });
  assert.equal((await plugin.runStep('purge', { what: 'everything', zone: 'https://www.blog.example.net/' })).message, 'Cleared everything on blog.example.net');
  assert.equal((await plugin.runStep('purge', { what: 'everything', zone: '' })).message, 'Cleared everything on shop.example.com');
  assert.deepEqual(
    cf.purges().map((c) => [c.path, c.body]),
    [
      [`/zones/${BLOG}/purge_cache`, { purge_everything: true }],
      [`/zones/${SHOP}/purge_cache`, { purge_everything: true }],
    ],
  );
  await assert.rejects(plugin.runStep('purge', { what: 'everything', zone: 'other.org' }), /does not reach other\.org: it reaches blog\.example\.net, shop\.example\.com/);
});

test('step: addresses 30 at a time, lines that are not addresses left out and logged', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k', zone: SHOP } });
  const urls = Array.from({ length: 31 }, (_, i) => `https://shop.example.com/${i}.css`);
  const r = await plugin.runStep('purge', { what: 'urls', urls: [...urls, 'not an address', urls[0]].join('\n') });
  assert.equal(r.message, 'Cleared 31 addresses on shop.example.com');
  assert.deepEqual(r.log, ['Left out (not an address): not an address']);
  assert.deepEqual(cf.purges().map((c) => c.body.files.length), [30, 1]);
  assert.deepEqual(r.progress.map((p) => [p.done, p.total]), [[0, 31], [30, 31]]);
});

test('right-click: asks once which site a folder is, then remembers it', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k' } });
  const first = await plugin.runCommand('purge-files', ['/var/www/shop.example.com/public/css/a b.css'], {
    server: 'Shop server',
    answers: { zone: SHOP, address: 'https://shop.example.com', root: '/var/www/shop.example.com/public' },
  });
  // It guessed the site from the folder's name, and the web root from the usual folder names (not the file's own folder).
  assert.equal(first.asked[0].fields[0].default, SHOP);
  assert.equal(first.asked[0].fields[2].default, '/var/www/shop.example.com/public');
  assert.match(first.asked[0].fields[2].help, /a b\.css is at https:\/\/shop\.example\.com\/css\/a b\.css/);
  assert.deepEqual(first.outcome.stats, [{ label: 'Address cleared', value: '1' }]);
  assert.deepEqual(cf.purges()[0].body, { files: ['https://shop.example.com/css/a%20b.css'] });

  const again = await plugin.runCommand('purge-files', ['/var/www/shop.example.com/public/js/app.js', '/var/www/other/x.js'], { server: 'Shop server' });
  assert.deepEqual(again.asked, []);
  assert.equal(again.outcome.status, 'warn');
  assert.deepEqual(again.outcome.details, [
    { text: 'https://shop.example.com/js/app.js', status: 'ok' },
    { text: '/var/www/other/x.js is not inside /var/www/shop.example.com/public', status: 'error' },
  ]);
  // Cancelled: nothing cleared, nothing said.
  const cancelled = await plugin.runCommand('purge-files', ['/srv/blog/index.html'], { answers: null });
  assert.equal(cancelled.outcome, undefined);
  assert.equal(cf.purges().length, 2);
});

test('right-click: settings of version 1.0 keep working without a question', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k', zone: SHOP, site: 'https://shop.example.com/', root: '/var/www/html' } });
  const r = await plugin.runCommand('purge-files', ['/var/www/html/index.php']);
  assert.deepEqual(r.asked, []);
  assert.deepEqual(cf.purges()[0].body, { files: ['https://shop.example.com/index.php'] });
});

test('right-click: folders are refused, saying what to do instead', async () => {
  const plugin = await loadPlugin({ dir, http: fakeCloudflare().http, settings: { token: 't0k' } });
  await assert.rejects(plugin.runCommand('purge-files', [{ path: '/var/www/html', isDir: true }]), /Choose files, not folders/);
});

test('palette: clear a whole site after asking which', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k', zone: BLOG } });
  const r = await plugin.runCommand('purge-site', [], { answers: {} });
  assert.equal(r.asked[0].fields[0].default, BLOG);
  assert.equal(r.message, 'Cleared everything Cloudflare keeps for blog.example.net');
  assert.equal((await plugin.runCommand('purge-site', [], { answers: null })).message, undefined);
  assert.equal(cf.purges().length, 1);
});

test('panel: connect with a token, see the sites, clear everything, Development Mode', async () => {
  const cf = fakeCloudflare();
  const plugin = await loadPlugin({ dir, http: cf.http });
  assert.match(await plugin.renderPanel('sites'), /Connect Cloudflare/);
  let { html } = await plugin.panelAction('sites', 'save-token', { token: 't0k' });
  assert.match(html, /Connected: the token reaches 2 sites/);
  // The first site became the main site; the others are a click away.
  assert.match(html, /blog\.example\.net/);
  assert.match(html, new RegExp(`data-action="show:${SHOP}"`));
  assert.match(html, /Development Mode/);
  ({ html } = await plugin.panelAction('sites', 'purge-all'));
  assert.match(html, /Cleared everything Cloudflare keeps for blog\.example\.net/);
  assert.match(html, /Cloudflare panel/);
  ({ html } = await plugin.panelAction('sites', 'dev-on'));
  assert.match(html, /Development Mode is on/);
  assert.match(html, /Turn off/);
  ({ html } = await plugin.panelAction('sites', 'save-folder', { address: 'https://blog.example.net', root: '/srv/blog/' }));
  assert.match(html, /Saved: right-click files in that folder/);
  assert.deepEqual(JSON.parse(plugin.record.settings.sites)[BLOG], { address: 'https://blog.example.net', root: '/srv/blog', server: null });
});

test('panel: says plainly what the token may not do', async () => {
  const cf = fakeCloudflare({ refuse: (path, o) => path.endsWith('development_mode') && o.method === 'PATCH' });
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k', zone: SHOP } });
  const { html } = await plugin.panelAction('sites', 'dev-on');
  assert.match(html, /may not change Development Mode: give it Zone → Zone Settings → Edit/);
  const limited = await loadPlugin({ dir, http: fakeCloudflare({ refuse: (path) => path === '/zones' }).http, settings: { token: 't0k' } });
  assert.match(await limited.renderPanel('sites'), /not allowed to do this/);
});

test('panel: text from Cloudflare is shown as text, never as HTML', async () => {
  const cf = fakeCloudflare({ zones: [{ id: SHOP, name: '<img src=x onerror=alert(1)>.com' }] });
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k' } });
  const html = await plugin.renderPanel('sites');
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
});

test('right-click: the web root it suggests', async () => {
  const cf = fakeCloudflare({ zones: [{ id: SHOP, name: 'example.com' }] });
  const plugin = await loadPlugin({ dir, http: cf.http, settings: { token: 't0k' } });
  const suggested = async (path) => (await plugin.runCommand('purge-files', [path], { answers: null })).asked[0].fields[2].default;
  assert.equal(await suggested('/home/u1/domains/example.com/public_html/wp-content/themes/a/style.css'), '/home/u1/domains/example.com/public_html');
  assert.equal(await suggested('/var/www/html/index.php'), '/var/www/html');
  assert.equal(await suggested('/srv/sites/example.com/assets/app.js'), '/srv/sites/example.com');
  assert.equal(await suggested('/data/x/app.js'), '/data/x');
});
