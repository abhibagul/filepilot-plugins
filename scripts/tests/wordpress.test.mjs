// WordPress helper 1.1: run as FilePilot runs it, on a WordPress site in
// memory, with a fake WordPress.org and a fake server for WP-CLI.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/wordpress/', import.meta.url);
const ROOT = '/var/www/site';

/** The plugin's helpers (module.exports), without FilePilot. */
async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => {};
  vm.runInNewContext(code, { module, FilePilotAPI: new Proxy({}, { get: () => noop }) });
  return module.exports;
}
const H = await helpers();

/** "[21-Dec-2026 08:00:00 UTC]", minutes ago. */
function stamp(minutesAgo) {
  const d = new Date(Date.now() - minutesAgo * 60000);
  const mon = d.toLocaleString('en', { month: 'short', timeZone: 'UTC' });
  const p = (n) => String(n).padStart(2, '0');
  return `[${p(d.getUTCDate())}-${mon}-${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC]`;
}

const LOG = [
  `${stamp(3000)} PHP Deprecated:  Function create_function() is deprecated in ${ROOT}/wp-content/themes/old/functions.php on line 4`,
  `${stamp(120)} PHP Warning:  Undefined array key "id" in ${ROOT}/wp-content/plugins/shop/cart.php on line 88`,
  `${stamp(60)} PHP Warning:  Undefined array key "id" in ${ROOT}/wp-content/plugins/shop/cart.php on line 88`,
  `${stamp(5)} PHP Fatal error:  Uncaught Error: Call to undefined function shop_total() in ${ROOT}/wp-content/plugins/shop/checkout.php:12`,
  'Stack trace:',
  '#0 {main}',
  `${stamp(4)} PHP Notice:  Function wp_enqueue_script was called incorrectly in ${ROOT}/wp-includes/functions.php on line 6031`,
].join('\n');

/** A WordPress site: core files, two plugins on WordPress.org and one not, a theme, a debug.log. */
function site(extra = {}) {
  return {
    [`${ROOT}/index.php`]: '<?php',
    [`${ROOT}/wp-load.php`]: '<?php',
    [`${ROOT}/readme.html`]: '<html>',
    [`${ROOT}/wp-admin/index.php`]: '<?php',
    [`${ROOT}/wp-includes/version.php`]: "<?php\n$wp_version = '6.7.1';\n$wp_db_version = 58975;",
    [`${ROOT}/wp-config.php`]: "<?php\ndefine( 'DB_NAME', 'shop' );\ndefine( 'WP_DEBUG', true );\ndefine( 'WP_DEBUG_LOG', true );\n// define( 'DISALLOW_FILE_EDIT', true );\n",
    [`${ROOT}/wp-content/plugins/akismet/class.akismet.php`]: '<?php // no header',
    [`${ROOT}/wp-content/plugins/akismet/akismet.php`]: '<?php\n/*\nPlugin Name: Akismet Anti-spam\nVersion: 5.3\n*/',
    [`${ROOT}/wp-content/plugins/hello.php`]: '<?php\n/**\n * Plugin Name: Hello Dolly\n * Version: 1.7.2\n */',
    [`${ROOT}/wp-content/plugins/shop/shop.php`]: '<?php\n/*\n * Plugin Name: Shop Premium\n * Version: 2.0\n */',
    [`${ROOT}/wp-content/plugins/index.php`]: '<?php // Silence is golden.',
    [`${ROOT}/wp-content/themes/twentytwentyfour/style.css`]: '/*\nTheme Name: Twenty Twenty-Four\nVersion: 1.2\n*/',
    [`${ROOT}/wp-content/debug.log`]: LOG,
    '/var/www/other/index.html': '<html>',
    ...extra,
  };
}

/** WordPress.org and the site's own address, as far as the plugin asks them. */
function web({ down = false, logPublic = true } = {}) {
  const calls = [];
  const http = (url, o = {}) => {
    calls.push({ url, method: o.method || 'GET', body: o.body });
    if (down) return { status: 503, body: '' };
    if (url.includes('/core/version-check/')) return { status: 200, body: JSON.stringify({ offers: [{ current: '6.8', version: '6.8' }] }) };
    if (url.includes('/plugins/update-check/')) {
      const sent = JSON.parse(decodeURIComponent(o.body.split('&')[0].slice('plugins='.length))).plugins;
      assert.deepEqual(Object.keys(sent).sort(), ['akismet/akismet.php', 'hello.php', 'shop/shop.php']);
      return { status: 200, body: JSON.stringify({ plugins: { 'akismet/akismet.php': { slug: 'akismet', new_version: '5.4' } }, no_update: { 'hello.php': { slug: 'hello-dolly', new_version: '1.7.2' } } }) };
    }
    if (url.includes('/themes/update-check/')) return { status: 200, body: JSON.stringify({ themes: [], no_update: { twentytwentyfour: { new_version: '1.2' } } }) };
    if (url === 'https://shop.example.com/wp-content/debug.log') return { status: logPublic ? 200 : 403, body: '' };
    return { status: 404, body: '' };
  };
  return { http, calls };
}

const CONN = (production = false) => ({ id: 'p1', name: 'Shop', website: { url: 'https://shop.example.com', root: ROOT }, production });
const folder = (path = ROOT) => [{ path, isDir: true }];

async function plugin({ files = site(), http = web().http, ssh, noAccess } = {}) {
  return loadPlugin({ dir, files, http, ssh, noAccess });
}

// ── Helpers ─────────────────────────────────────────────────────────────

test('paths, settings, versions and backups', () => {
  assert.equal(H.quote("/var/www/it's"), "'/var/www/it'\\''s'");
  assert.equal(H.quote('~/wp-backups/a.sql'), `"$HOME"/'wp-backups/a.sql'`);
  assert.equal(H.rootOf({ path: '/s/wp-config.php', isDir: false }), '/s');
  assert.equal(H.rootOf({ path: '/s/wp-content', isDir: true }), '/s');
  assert.equal(H.rootOf({ path: '/s', isDir: true }), '/s');
  const cfg = "define('WP_DEBUG', true);\n  define( \"WP_DEBUG_LOG\", '/logs/wp.log' );\n// define('DISALLOW_FILE_EDIT', true);\ndefine('WP_CACHE', 0);";
  assert.equal(H.defined(cfg, 'WP_DEBUG'), true);
  assert.equal(H.defined(cfg, 'WP_DEBUG_LOG'), '/logs/wp.log');
  assert.equal(H.defined(cfg, 'DISALLOW_FILE_EDIT'), undefined);
  assert.equal(H.defined(cfg, 'WP_CACHE'), false);
  assert.equal(H.header('/*\n * Plugin Name: Shop */\n * Version: 2.0.1\n', 'Version'), '2.0.1');
  assert.equal(H.older('6.7.1', '6.8'), true);
  assert.equal(H.older('6.8', '6.8.0'), false);
  assert.equal(H.older('10.0', '9.9'), false);
  assert.throws(() => H.backupPath('/var/www/site/db.sql', '/var/www/site'), /anyone could download/);
  assert.throws(() => H.backupPath('~/db.zip', '/var/www/site'), /\.sql or \.sql\.gz/);
  assert.equal(H.backupPath('~/wp-backups/db.sql.gz', '/var/www/site'), '~/wp-backups/db.sql.gz');
  assert.deepEqual(JSON.parse(JSON.stringify(H.json('Warning: something\n[{"name":"a"}]', []))), [{ name: 'a' }]);
  assert.equal(H.sourceOf('/x/wp-content/mu-plugins/guard.php'), 'plugin guard');
});

test('maintenance mode as WordPress reads it: on for a while, never, off', () => {
  const now = 1_800_000_000;
  const until = now + 1800;
  assert.equal(H.maintenanceUntil(H.maintenanceText(until), now), until);
  assert.equal(H.maintenanceUntil(H.maintenanceText(until), until + 1), 0);
  assert.equal(H.maintenanceUntil(H.maintenanceText(H.FOREVER), now), H.FOREVER);
  assert.equal(H.maintenanceUntil(H.maintenanceText(0), now), 0);
  // What WordPress's own updater leaves behind: $upgrading = time(), over after 10 minutes.
  assert.equal(H.maintenanceUntil(`<?php $upgrading = ${now - 60}; ?>`, now), now + 540);
});

test('PHP errors grouped by message, worst first, with where they come from', () => {
  const groups = H.parseLog(LOG);
  assert.deepEqual(
    JSON.parse(JSON.stringify(groups.map((g) => [g.kind, g.count, g.source, g.where]))),
    [
      ['Fatal error', 1, 'plugin shop', 'checkout.php:12'],
      ['Warning', 2, 'plugin shop', 'cart.php:88'],
      ['Notice', 1, 'WordPress', 'functions.php:6031'],
      ['Deprecated', 1, 'theme old', 'functions.php:4'],
    ],
  );
  assert.equal(groups[0].message, 'Uncaught Error: Call to undefined function shop_total()');
  // Since 30 minutes ago: the fatal error and the notice.
  assert.deepEqual(
    [...H.parseLog(LOG, Date.now() - 30 * 60000).map((g) => g.kind)],
    ['Fatal error', 'Notice'],
  );
});

// ── Check this site ─────────────────────────────────────────────────────

test('Check this site: updates from WordPress.org, debug mode, a public debug.log, over any connection', async () => {
  const w = web();
  const p = await plugin({ http: w.http });
  const r = await p.runCommand('check', folder(), { server: 'Shop', connection: CONN(true) });
  const o = r.outcome;
  assert.equal(o.title, 'shop.example.com: 2 updates, 2 problems');
  assert.equal(o.status, 'error');
  assert.deepEqual(
    o.stats.map((s) => `${s.label}=${s.value}`),
    ['WordPress=6.7.1', 'Updates=2', 'Plugins=3', 'Themes=1'],
  );
  const texts = o.details.map((d) => (typeof d === 'string' ? d : d.text));
  assert.ok(texts.includes('WordPress 6.7.1 → 6.8'));
  assert.ok(texts.includes('Plugin Akismet Anti-spam 5.3 → 5.4'));
  assert.ok(texts.includes('Not on WordPress.org (updated elsewhere): Shop Premium'));
  // A production site showing PHP errors to visitors: red.
  assert.deepEqual(o.details.find((d) => /Debug mode/.test(d.text)), { text: 'Debug mode is on (WP_DEBUG): visitors may see PHP errors', status: 'error' });
  assert.ok(o.details.some((d) => d.status === 'error' && /Anyone can read debug\.log at https:\/\/shop\.example\.com\/wp-content\/debug\.log/.test(d.text)));
  assert.ok(texts.some((t) => /readme\.html/.test(t)));
  assert.ok(texts.some((t) => /DISALLOW_FILE_EDIT/.test(t)));
  assert.deepEqual({ ...o.link }, { label: 'Open the dashboard', url: 'https://shop.example.com/wp-admin/' });
  // One request for all plugins, as WordPress itself asks.
  assert.equal(w.calls.filter((c) => c.url.includes('/plugins/update-check/')).length, 1);
  assert.equal(w.calls.find((c) => c.url.includes('/plugins/update-check/')).method, 'POST');
  // Nothing changed.
  assert.deepEqual(Object.keys(p.record.written), []);
});

test('Check this site: a plugin folder that cannot be read is left out, not the end of the check', async () => {
  const w = web();
  const http = (url, o) => (url.includes('/plugins/update-check/') ? { status: 200, body: JSON.stringify({ plugins: { 'akismet/akismet.php': { new_version: '5.4' } } }) } : w.http(url, o));
  const p = await plugin({ http, noAccess: [`${ROOT}/wp-content/plugins/shop`] });
  const o = (await p.runCommand('check', folder(), { server: 'Shop', connection: CONN() })).outcome;
  assert.equal(o.stats.find((s) => s.label === 'Plugins').value, 2);
  assert.match(o.title, /^shop\.example\.com: 2 updates/);
});

test('Check this site from wp-config.php or wp-content too; not on other folders', async () => {
  const p = await plugin();
  const fromConfig = await p.runCommand('check', [`${ROOT}/wp-config.php`], { server: 'Shop', connection: CONN() });
  assert.match(fromConfig.outcome.title, /^shop\.example\.com: 2 updates/);
  const fromContent = await p.runCommand('check', folder(`${ROOT}/wp-content`), { server: 'Shop', connection: CONN() });
  assert.equal(fromContent.outcome.stats[0].value, '6.7.1');
  const other = await p.runCommand('check', folder('/var/www/other'), { server: 'Shop' });
  assert.equal(other.outcome.status, 'error');
  assert.match(other.outcome.message, /other is not a WordPress site: right-click the folder that has wp-admin/);
});

test('Check this site without the internet still says what it can', async () => {
  const p = await plugin({ http: web({ down: true }).http });
  const r = await p.runCommand('check', folder(), { server: 'Shop' });
  assert.equal(r.outcome.stats[1].value, '?');
  assert.match(r.outcome.title, /updates unknown/);
  assert.ok(r.outcome.details.some((d) => /WordPress\.org could not be asked/.test(d.text)));
});

// ── Maintenance mode ────────────────────────────────────────────────────

test('Maintenance mode: on for 30 minutes with a page of its own, then off', async () => {
  const p = await plugin();
  const before = Math.floor(Date.now() / 1000);
  const on = await p.runCommand('maintenance', folder(), { server: 'Shop', connection: CONN(), answers: { mode: 'on', minutes: '30', message: 'Back at <5>' } });
  const form = on.asked[0];
  assert.deepEqual([...form.facts], ['shop.example.com', 'Off now']);
  assert.equal(form.fields.find((f) => f.key === 'mode').default, 'on');
  const text = new TextDecoder().decode(p.record.written[`${ROOT}/.maintenance`]);
  const until = H.maintenanceUntil(text);
  assert.ok(until >= before + 1800 && until <= before + 1802, text);
  const page = new TextDecoder().decode(p.record.written[`${ROOT}/wp-content/maintenance.php`]);
  assert.match(page, /http_response_code\(503\)/);
  assert.match(page, /Back at &lt;5&gt;/);
  assert.equal(on.outcome.title, 'Maintenance mode is on');
  assert.match(on.outcome.message, /opens again by itself/);

  // Open it again: it says it is on, and offers Off.
  const off = await p.runCommand('maintenance', folder(), { server: 'Shop', connection: CONN(), answers: { mode: 'off' } });
  assert.match(off.asked[0].facts[1], /^On until /);
  assert.equal(off.asked[0].fields.find((f) => f.key === 'mode').default, 'off');
  assert.equal(H.maintenanceUntil(new TextDecoder().decode(p.record.written[`${ROOT}/.maintenance`])), 0);
  assert.equal(off.outcome.title, 'Maintenance mode is off');
});

test('Maintenance mode never writes over a maintenance page someone else made', async () => {
  const p = await plugin({ files: site({ [`${ROOT}/wp-content/maintenance.php`]: '<?php // the agency’s page' }) });
  await p.runCommand('maintenance', [`${ROOT}/wp-config.php`], { server: 'Shop', answers: { mode: 'on', minutes: '0', message: 'Hi' } });
  assert.equal(p.record.written[`${ROOT}/wp-content/maintenance.php`], undefined);
  assert.equal(H.maintenanceUntil(new TextDecoder().decode(p.record.written[`${ROOT}/.maintenance`])), H.FOREVER);
});

// ── Show PHP errors ─────────────────────────────────────────────────────

test('Show PHP errors: counts, worst first, and how to turn the log on when there is none', async () => {
  const p = await plugin();
  const r = await p.runCommand('errors', folder(), { server: 'Shop', connection: CONN() });
  assert.equal(r.outcome.title, 'shop.example.com: 1 fatal error, 2 warnings');
  assert.equal(r.outcome.status, 'error');
  assert.deepEqual(
    r.outcome.stats.map((s) => `${s.label}=${s.value}`),
    ['Fatal errors=1', 'Warnings=2', 'Notices=2', 'Last 24 hours=4'],
  );
  assert.match(r.outcome.details[0].text, /^Fatal error: Uncaught Error: Call to undefined function shop_total\(\) \(plugin shop, checkout\.php:12\) · last /);
  assert.match(r.outcome.details[1].text, /^×2 Warning: Undefined array key "id" \(plugin shop, cart\.php:88\)/);

  const files = site();
  delete files[`${ROOT}/wp-content/debug.log`];
  files[`${ROOT}/wp-config.php`] = "<?php\ndefine( 'WP_DEBUG', false );";
  const none = await (await plugin({ files })).runCommand('errors', folder(), { server: 'Shop' });
  assert.equal(none.outcome.title, 'No PHP errors written down');
  assert.match(none.outcome.message, /define\( 'WP_DEBUG_LOG', true \);/);
});

// ── WP-CLI over SSH ─────────────────────────────────────────────────────

/** A server with WP-CLI: answers by command, and remembers what ran. */
function server({ backupFails = false, active = 'akismet\nlitespeed-cache\n', insideSite = false } = {}) {
  const ran = [];
  const ssh = (cmd) => {
    ran.push(cmd);
    const wpArgs = (cmd.match(/ && wp (.*)$/) || [])[1] || '';
    if (/^wc -c/.test(cmd)) return '1048576\n';
    // The backup's folder and the site's, as the server resolves them (~, links).
    if (/^mkdir/.test(cmd)) return insideSite ? `${ROOT}/backups\n${ROOT}\n` : `/home/shop/wp-backups\n${ROOT}\n`;
    if (/^gzip/.test(cmd)) return '';
    if (wpArgs.startsWith('db export')) return backupFails ? 'Error: Access denied for user' : '';
    if (wpArgs === 'core version') return '6.7.1\n';
    if (wpArgs.startsWith('core check-update')) return '[{"version":"6.8","update_type":"minor","package_url":"x"}]';
    if (wpArgs.startsWith('plugin list --update')) return 'Warning: one plugin has a problem\n[{"name":"akismet","title":"Akismet Anti-spam","version":"5.3","update_version":"5.4"}]';
    if (wpArgs.startsWith('theme list --update')) return '[]';
    if (wpArgs.startsWith('plugin list --status=active')) return active;
    return 'Success: Done.';
  };
  return { ssh, ran, wp: () => ran.map((c) => (c.match(/ && wp (.*)$/) || [])[1]).filter(Boolean) };
}

test('SSH commands on FTP say what they need', async () => {
  const p = await plugin();
  const r = await p.runCommand('clear-cache', folder(), {});
  assert.equal(r.outcome.status, 'error');
  assert.match(r.outcome.message, /This needs SSH: open the site over an SFTP connection/);
  const noWp = await (await plugin({ ssh: () => 'FILEPILOT_NO_WP\n' })).runCommand('clear-cache', folder(), { server: 'Shop' });
  assert.match(noWp.outcome.message, /WP-CLI \(the wp command\) is not on this server/);
});

test('Back up the database: a ~ path that is inside the site on the server is refused (nothing exported)', async () => {
  const s = server({ insideSite: true });
  const p = await plugin({ ssh: s.ssh });
  const r = await p.runCommand('backup-db', folder(), { server: 'Shop', connection: CONN(), answers: { file: '~/site/backups/shop.sql.gz' } });
  assert.equal(r.outcome.status, 'error');
  assert.match(r.outcome.message, /is inside the site’s folder \(\/var\/www\/site\): anyone could download/);
  assert.deepEqual(s.wp(), [], 'no export ran');
});

test('Back up the database: outside the site, packed, with its size', async () => {
  const s = server();
  const p = await plugin({ ssh: s.ssh });
  const inside = await p.runCommand('backup-db', folder(), { server: 'Shop', connection: CONN(), answers: { file: `${ROOT}/db.sql` } });
  assert.match(inside.outcome.message, /anyone could download/);
  const r = await p.runCommand('backup-db', folder(), { server: 'Shop', connection: CONN(), answers: { file: '~/wp-backups/shop.sql.gz' } });
  assert.match(r.asked[0].fields[0].default, /^~\/wp-backups\/shop\.example\.com-\d{4}-\d{2}-\d{2}\.sql\.gz$/);
  assert.deepEqual(s.ran.slice(-4), [`mkdir -p "$HOME"/'wp-backups' && cd "$HOME"/'wp-backups' && pwd -P && cd '${ROOT}' && pwd -P`, `cd '${ROOT}' && { command -v wp >/dev/null 2>&1 || { echo FILEPILOT_NO_WP; exit 0; }; } && wp db export "$HOME"/'wp-backups/shop.sql' --quiet`, `gzip -f "$HOME"/'wp-backups/shop.sql'`, `wc -c < "$HOME"/'wp-backups/shop.sql.gz'`]);
  assert.equal(r.outcome.title, 'Database backed up');
  assert.equal(r.outcome.stats[0].value, '1.0 MB');
});

test('Update: asks what, backs up first, maintenance mode around it, each update on its own', async () => {
  const s = server();
  const p = await plugin({ ssh: s.ssh });
  const r = await p.runCommand('update', folder(), { server: 'Shop', connection: CONN(), answers: { core: true, plugins: true, backup: true, file: '~/b.sql', maintenance: true } });
  const form = r.asked[0];
  assert.deepEqual(
    [...form.fields.map((f) => f.key)],
    ['core', 'plugins', 'backup', 'file', 'maintenance'],
  );
  assert.equal(form.fields[0].label, 'WordPress 6.7.1 → 6.8');
  assert.equal(form.fields[1].help, 'Akismet Anti-spam 5.3 → 5.4');
  const order = s.wp().slice(4);
  assert.deepEqual(order, [
    "db export '~/b.sql'".replace("'~/b.sql'", `"$HOME"/'b.sql'`) + ' --quiet',
    'maintenance-mode activate',
    'core update',
    'core update-db',
    "plugin update 'akismet'",
    'language core update && wp language plugin update --all && wp language theme update --all',
    'maintenance-mode deactivate',
  ]);
  assert.equal(r.outcome.title, '2 updates done');
  assert.equal(r.outcome.status, 'ok');
});

test('Update: no updates without the backup that was asked for; maintenance never left on', async () => {
  const s = server({ backupFails: true });
  const p = await plugin({ ssh: s.ssh });
  const r = await p.runCommand('update', folder(), { server: 'Shop', answers: { core: true, plugins: true, backup: true, file: '~/b.sql', maintenance: true } });
  assert.equal(r.outcome.status, 'error');
  assert.ok(r.outcome.details.some((d) => /Nothing was updated: the backup did not work/.test(d.text)));
  assert.equal(s.wp().filter((a) => /update$|update '/.test(a)).length, 0);
  assert.equal(s.wp().includes('maintenance-mode activate'), false);
});

test('Clear caches: WordPress’s own, and the cache plugins that are active', async () => {
  const s = server();
  const p = await plugin({ ssh: s.ssh });
  const r = await p.runCommand('clear-cache', folder(), { server: 'Shop' });
  assert.equal(r.outcome.title, 'Caches cleared');
  assert.match(r.outcome.message, /object cache, transients, permalinks, litespeed-cache$/);
  assert.ok(s.wp().includes('litespeed-purge all'));
  assert.ok(!s.wp().includes('rocket clean --confirm'));
});

// ── Workflow blocks ─────────────────────────────────────────────────────

test('blocks: maintenance mode on any connection, and what to do with a 1.0 block', async () => {
  const p = await plugin();
  const r = await p.runStep('maintenance', { site: p.place(ROOT, 'Shop'), mode: 'on', minutes: '15' });
  assert.match(r.message, /^Maintenance mode on until /);
  assert.ok(H.maintenanceUntil(new TextDecoder().decode(p.record.written[`${ROOT}/.maintenance`])) > Date.now() / 1000 + 800);
  const off = await p.runStep('maintenance', { site: p.place(ROOT, 'Shop'), mode: 'off' });
  assert.equal(off.message, 'Maintenance mode off');
  await assert.rejects(p.runStep('maintenance', { server: 'Shop', folder: ROOT, mode: 'on' }), /changed in WordPress helper 1\.1/);
  await assert.rejects(p.runStep('maintenance', { site: p.place('/var/www/other', 'Shop') }), /not a WordPress site/);
});

test('blocks: PHP errors since a time and updates waiting, in test runs too', async () => {
  const p = await plugin();
  const fatal = await p.runStep('errors', { site: p.place(ROOT), minutes: '15', fail: true }, { testRun: true });
  assert.equal(fatal.outcome.status, 'error');
  assert.equal(fatal.message, '1 PHP error in the last 15 minutes');
  const warnings = await p.runStep('errors', { site: p.place(ROOT), minutes: '1440', warnings: true });
  assert.equal(warnings.message, '3 PHP errors in the last 1 day');
  assert.equal(warnings.outcome.status, 'warn');
  const quiet = await p.runStep('errors', { site: p.place(ROOT), minutes: '1' });
  assert.equal(quiet.message, 'No fatal errors in the last 1 minutes');
  const check = await p.runStep('check', { site: p.place(ROOT), fail: false }, { testRun: true });
  assert.equal(check.message, '2 updates waiting');
  assert.equal(check.outcome.status, 'warn');
});

test('blocks: update only the plugins, over SSH', async () => {
  const s = server();
  const p = await plugin({ ssh: s.ssh });
  const r = await p.runStep('update', { server: 'Shop', folder: ROOT, what: 'plugins', backup: false, maintenance: false });
  assert.equal(r.message, '1 update done');
  assert.ok(!s.wp().includes('core update'));
  assert.ok(s.wp().includes("plugin update 'akismet'"));
});

test('the manifest: icon, version, permissions, commands on site folders', async () => {
  const m = JSON.parse(await readFile(new URL('manifest.json', dir), 'utf8'));
  assert.equal(m.version, '1.1.1');
  assert.equal(m.icon, 'icon.png');
  assert.equal(m.min_app_version, '0.7.0');
  assert.deepEqual(m.permissions, ['files:read', 'files:write', 'network', 'ssh']);
  assert.deepEqual(
    m.contributes.commands.map((c) => c.id),
    ['check', 'maintenance', 'errors', 'update', 'backup-db', 'clear-cache'],
  );
  for (const c of m.contributes.commands) assert.ok(c.folders && c.parentFolder && c.files === 'wp-config.php', c.id);
  assert.deepEqual(
    m.contributes.steps.filter((s) => s.changes === false).map((s) => s.id),
    ['check', 'errors'],
  );
});
