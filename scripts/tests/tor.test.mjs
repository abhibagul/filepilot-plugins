// Tor: run as FilePilot runs it, with Tor Browser "open" or tor.exe
// "installed", a fake check.torproject.org and relay list, and the route FilePilot gets.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/tor/', import.meta.url);
const plain = (v) => JSON.parse(JSON.stringify(v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The panel without its hidden parts (the tooltips' drawings): what is on screen. */
function shown(html) {
  let out = '';
  let at = 0;
  for (let start; (start = html.indexOf('<div hidden', at)) !== -1; ) {
    out += html.slice(at, start);
    let depth = 0;
    const tag = /<(\/?)div\b[^>]*>/g;
    tag.lastIndex = start;
    for (let m; (m = tag.exec(html)); ) {
      depth += m[1] ? -1 : 1;
      if (!depth) {
        at = tag.lastIndex;
        break;
      }
    }
  }
  return out + html.slice(at);
}
/** The panel's words, without its markup, style and hidden parts. */
const words = (html) =>
  shown(String(html))
    .replace(/<style>[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,:;!?])/g, '$1')
    .trim();
/** A time as this computer writes it ("10:43", "10:43 AM"). */
const T = '\\d{1,2}:\\d\\d(?: [AP]M)?';

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => Promise.resolve(null);
  vm.runInNewContext(code, { module, crypto, setTimeout, clearTimeout, FilePilotAPI: new Proxy({ platform: 'windows' }, { get: (t, k) => (k in t ? t[k] : noop) }) });
  return module.exports;
}
const H = await helpers();

const CONNECTIONS = () => [
  { id: 'p1', name: 'Shop', protocol: 'sftp', open: true },
  { id: 'p2', name: 'Bucket', protocol: 's3' },
  { id: 'p3', name: 'Local folder', protocol: 'local' },
];
const TB = 'C:/Users/me/Desktop/Tor Browser/Browser/TorBrowser';
let exit = 0;
/** check.torproject.org and the Tor Project's relay list, through the route. */
const web = (url, o) => {
  assert.equal(o.viaRoute, true, `${url} only through Tor`);
  if (url === 'https://check.torproject.org/api/ip') {
    exit++;
    return { status: 200, body: JSON.stringify({ IsTor: true, IP: `185.220.101.${exit}` }) };
  }
  if (url.startsWith('https://onionoo.torproject.org/details?search=185.220.101.')) return { status: 200, body: JSON.stringify({ relays: [{ nickname: 'artikel10', country: 'de', country_name: 'Germany', as: 'AS60729', as_name: 'Stiftung Erneuerbare Freiheit', observed_bandwidth: 31647287, first_seen: '2024-01-01 00:00:00', flags: ['Exit', 'Fast', 'Running', 'Stable', 'Valid'] }] }) };
  return { status: 404, body: '' };
};

async function load(extra = {}) {
  return loadPlugin({ dir, http: web, connections: CONNECTIONS(), globals: { crypto, setTimeout, clearTimeout }, ...extra });
}
const panel = (p) => p.registered.panels.get('tor');
const act = async (p, action, values = {}) => {
  await panel(p).onAction(action, values);
  return panel(p).render();
};

test('Tor Browser open: all connections through its Tor at once, the address servers see and its country', async () => {
  const p = await load({ proxies: [9150] });
  const off = await panel(p).render();
  assert.match(words(off), /Tor Off Connect to Tor/);
  assert.match(words(off), /Tor Browser is open: its Tor is used/);
  assert.match(off, /<img src="data:image\/svg\+xml;base64,/, 'the onion');
  assert.match(words(off), /Tor and the onion logo are trademarks of The Tor Project\. This plugin is not endorsed by it/);
  const html = await act(p, 'on');
  const r = p.record.route;
  assert.equal(r.port, 9150);
  assert.equal(r.host, '127.0.0.1');
  assert.equal(r.all, true);
  assert.match(r.username, /^filepilot-[0-9a-f]{16}$/);
  assert.equal(p.record.reconnects.length, 1);
  assert.match(words(html), new RegExp(`Tor Connected Your connections go through Tor Since ${T} · 2 connections`));
  assert.match(html, /class="tor-ripple on"/, 'green ripples');
  assert.match(words(html), /Servers see 185\.220\.101\.\d+ Germany · exit relay artikel10/);
  assert.match(words(html), /You 2 relays Exit in Germany Servers/);
  // The map: the dotted world, you, the way through two relays to the exit in Germany (its country's point).
  assert.match(html, /<svg class="tor-map" viewBox="0 6 360 142" role="img" aria-label="Map: from you \(placed by your time zone[^"]*\) through 2 Tor relays to the exit in Germany">/);
  assert.match(html, /<path class="tor-land" d="M\d+ \d+h0m4 0h0/);
  assert.match(html, /<circle class="tor-exit" cx="190" cy="39" r="3\.2"\/>/);
  assert.equal((html.match(/class="tor-relay"/g) || []).length, 2);
  // Each point says what it is on hover or keyboard focus: a title, a line under it, a colour, tags, then rows
  // ("Label<tab>value") and a note, never markup.
  const unesc = (x) => x.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const tips = [...html.matchAll(/<span class="tor-spot [ryx]" style="left:[\d.]+%;top:[\d.]+%"([^>]*) tabindex="0"/g)].map((m) => {
    const at = (name) => {
      const v = new RegExp(` data-tip-?${name}="([^"]*)"`).exec(m[1]);
      return v ? unesc(v[1]) : undefined;
    };
    return { title: at('title'), sub: at('sub'), tone: at('tone'), tags: at('tags'), lines: at('').split('\n') };
  });
  assert.deepEqual(tips.map((t) => [t.title, t.sub, t.tone]), [
    ['1st relay', 'Guard · the way in', '#9A63BC'],
    ['2nd relay', 'Middle · in between', '#9A63BC'],
    ['artikel10', 'Exit relay · Germany', 'ok'],
    ['You', 'Where your connection starts', 'info'],
  ]);
  assert.equal(tips[2].tags, 'Fast, Stable', 'only the flags a person can read something into');
  assert.equal(tips[0].tags, undefined);
  assert.deepEqual(tips[0].lines, ['Knows\tyour address', 'Doesn’t know\twhere you connect', 'Tor chose it and does not say which, so it is drawn on the way.']);
  assert.deepEqual(tips[1].lines.slice(0, 2), ['Knows\tonly the relays beside it', 'Doesn’t know\tyour address, where you connect']);
  assert.deepEqual(tips[2].lines.map((l) => l.replace(/185\.220\.101\.\d+/, 'IP')), ['Address\tIP', 'Network\tStiftung Erneuerbare Freiheit (AS60729)', 'Relay since\t2024', 'Speed\t31.6 MB/s', 'Servers see this address.']);
  assert.match(tips[3].lines.at(-1), /^Roughly, by your time zone\. Your address is never looked up/);
  assert.match(html, /aria-label="artikel10\. Exit relay · Germany\. Fast, Stable\. Address: 185\.220\.101\.\d+\. /);
  // FilePilot 0.9.1 shows a drawing of each in its card: the way through Tor with this point lit, and its figures.
  assert.deepEqual([...html.matchAll(/data-tip-part="([^"]+)"/g)].map((m) => m[1]), ['tor-tip-r0', 'tor-tip-r1', 'tor-tip-x', 'tor-tip-y']);
  const exitPart = /<div hidden id="tor-tip-x">[\s\S]*?(?=<span class="tor-spot y")/.exec(html)[0];
  assert.match(exitPart, /<span class="tt-n on t"><span class="tt-c"><svg class="tt-i"[^>]*><path d="M10 4H5v16h5"\/>/, 'the exit lit');
  assert.match(words(exitPart.replace('<div hidden', '<div')), /Servers see 185\.220\.101\.\d+ Speed 32 MB\/s Relay for \d+ years since 2024 Network · AS60729 Stiftung Erneuerbare Freiheit/);
  assert.match(exitPart, /<span class="tt-bar"><i style="width:\d+%"><\/i><\/span>/);
  const guard = /<div hidden id="tor-tip-r0">[\s\S]*?(?=<span class="tor-spot)/.exec(html)[0];
  assert.equal((guard.match(/class="tt-n on t"/g) || []).length, 1, 'the 1st relay lit');
  assert.match(words(guard.replace('<div hidden', '<div')), /Knows your address Doesn’t know where you connect/);
  assert.doesNotMatch(html, /<i data-icon="ArrowRight" class=/, 'the arrows stay icons');
  assert.match(words(html), /Tor Browser’s Tor/);
  assert.match(words(html), /Shop SFTP · open, through Tor/);
  assert.match(words(html), /Bucket S3 · through Tor when opened/);
  assert.equal(p.record.settings.on, 'true');
});

test('no Tor running: FilePilot starts its own, shows how far it got, then moves connections', async () => {
  let percent = 10;
  const p = await load({
    programs: [`${TB}/Tor/tor.exe`],
    programOutput: () => [`[notice] Bootstrapped ${percent}% (conn): Connecting to a relay`, ...(percent === 100 ? ['[notice] Bootstrapped 100% (done): Done'] : [])],
  });
  await panel(p).onAction('on');
  const bg = p.record.background.tor;
  assert.ok(bg.running);
  assert.deepEqual(plain(bg.args).slice(0, 2), ['--SocksPort', '127.0.0.1:9350']);
  // Windows' own separators (Tor takes "C:/…" for a relative path).
  assert.equal(bg.args[bg.args.indexOf('--DataDirectory') + 1], 'C:\\Users\\me\\AppData\\Roaming\\FilePilot\\plugin-data\\com.filepilot.tor\\tor-data');
  assert.ok(!bg.args.includes('--UseBridges') && !bg.args.includes('--ExitNodes'));
  // The route is set at once: what it carries waits for Tor, never goes without it.
  assert.equal(p.record.route.port, 9350);
  assert.equal(p.record.reconnects.length, 0);
  await wait(900);
  const html = await panel(p).render();
  assert.match(words(html), /Tor Connecting Connecting to Tor 10%/);
  assert.match(html, /class="tor-ripple go"/, 'purple ripples');
  assert.match(html, /aria-valuenow="10"/);
  assert.match(words(html), /Starting FilePilot’s own Tor Reaching a first relay Loading the list of relays Building a circuit/);
  assert.match(html, /<li class="now">.*?Reaching a first relay/);
  assert.match(words(html), /Bootstrapped 10% \(conn\): Connecting to a relay/);
  assert.match(words(html), /1 connection waits for Tor/);
  percent = 100;
  await wait(1800);
  assert.match(words(await panel(p).render()), /Your connections go through Tor/);
  assert.equal(p.record.reconnects.length, 1);
  const off = await act(p, 'off');
  assert.equal(p.record.route, null);
  assert.equal(p.record.background.tor.running, false);
  assert.match(words(off), /Connect to Tor/);
});

test('no Tor at all: says how to get it, and sets no route', async () => {
  const p = await load({ programs: [] });
  assert.match(words(await panel(p).render()), /No Tor found yet: install Tor Browser/);
  const html = await act(p, 'on');
  assert.equal(p.record.route, null);
  assert.match(words(html), /Tor is not on this computer/);
  assert.match(html, /torproject\.org\/download/);
  const tb = await load({ programs: [], settings: { source: 'browser' } });
  assert.match(words(await act(tb, 'on')), /Tor Browser is not open/);
});

test('new address: a new circuit, and the open connections move onto it', async () => {
  const p = await load({ proxies: [9150] });
  await panel(p).onAction('on');
  const first = p.record.route.username;
  const html = await act(p, 'new');
  assert.notEqual(p.record.route.username, first);
  assert.deepEqual(p.record.reconnects.at(-1).renew, true);
  assert.match(words(html), /New address/);
  const cmd = await p.runCommand('new', [{ path: 'C:/x', isDir: true }]);
  assert.match(cmd.message, /New Tor address: 185\.220\.101\.\d/);
});

test('chosen connections only, and never ones that cannot go through Tor', async () => {
  const p = await load({ proxies: [9050] });
  await panel(p).onAction('scope');
  await panel(p).onAction('on');
  assert.equal(p.record.route.all, false);
  assert.deepEqual(plain(p.record.route.connections), []);
  await panel(p).onAction('conn:p1');
  await panel(p).onAction('conn:p2');
  assert.deepEqual(plain(p.record.route.connections), ['p1', 'p2']);
  const html = await act(p, 'conn:p1');
  assert.deepEqual(plain(p.record.route.connections), ['p2']);
  assert.match(words(html), /Local folder LOCAL · cannot go through Tor Directly/);
  assert.match(words(html), /Shop SFTP · directly/);
  assert.match(html, /role="switch" aria-checked="true" aria-label="Bucket through Tor" data-action="conn:p2"/);
  assert.match(words(html), /The Tor service on this computer/);
});

test('it comes back on when FilePilot starts, if it was on', async () => {
  const p = await load({ proxies: [9150], settings: { on: 'true', circuit: 'filepilot-0000000000000000' } });
  await wait(50);
  assert.equal(p.record.route?.username, 'filepilot-0000000000000000');
  assert.match(words(await panel(p).render()), /Your connections go through Tor/);
});

test('watching: Tor Browser closed while on, so connections wait (said once); back when it answers again', async () => {
  const proxies = [9150];
  const p = await load({ proxies });
  await panel(p).onAction('on');
  proxies.length = 0;
  let html = await act(p, 'recheck');
  assert.match(words(html), /Tor Waiting for Tor Tor Browser was closed It stopped answering on port 9150\. 1 connection waits: they do not go out with your own address/);
  assert.match(words(html), /Start FilePilot’s own Tor Turn Tor off: connect directly/);
  assert.match(words(html), /Or open Tor Browser again: FilePilot notices within 10 seconds/);
  assert.match(words(html), new RegExp(`What happened ${T} Told you once \\(a notification\\) ${T} Tor stopped answering ${T} Tor is on`));
  assert.match(words(html), /Shop waiting for Tor/);
  assert.equal(p.record.route.port, 9150, 'the route stays: nothing goes out without Tor');
  assert.deepEqual(plain(p.record.notifications), [{ title: 'Tor stopped', body: '1 connection wait for it, without going out with your own address. Open the Tor panel to start another Tor or turn it off.' }]);
  await act(p, 'recheck');
  assert.equal(p.record.notifications.length, 1, 'said once');
  proxies.push(9150);
  const reconnects = p.record.reconnects.length;
  html = await act(p, 'recheck');
  assert.match(words(html), /Tor Connected Tor answers again/);
  assert.equal(p.record.reconnects.length, reconnects + 1);
  await act(p, 'off');
});

test('watching: FilePilot’s own Tor that ended is started again from the panel', async () => {
  const p = await load({ programs: [`${TB}/Tor/tor.exe`], programOutput: () => ['[notice] Bootstrapped 100% (done): Done'] });
  await panel(p).onAction('on');
  await wait(800);
  assert.match(words(await panel(p).render()), /Connected/);
  p.record.background.tor.running = false;
  let html = await act(p, 'recheck');
  assert.match(words(html), /FilePilot’s own Tor stopped/);
  assert.match(words(html), /Start FilePilot’s own Tor again/);
  html = await act(p, 'own');
  assert.ok(p.record.background.tor.running, 'started again');
  await wait(800);
  assert.match(words(await panel(p).render()), /Connected/);
  await act(p, 'off');
});

test('a server that refuses Tor: other addresses tried, then it connects directly while every other stays on Tor', async () => {
  const connections = CONNECTIONS();
  connections[0].failure = 'Through Tor (127.0.0.1:9150): Shop refused the connection (it may block Tor addresses)';
  // Shop refuses every Tor exit; Bucket answers from its second one on.
  let bucketTries = 0;
  const p = await load({
    proxies: [9150],
    connections,
    tryConnection: (id) => (id === 'p2' ? { ok: ++bucketTries >= 2 } : { ok: false, error: 'Through Tor (127.0.0.1:9150): Shop refused the connection (it may block Tor addresses)' }),
  });
  let html = await act(p, 'on');
  assert.match(words(html), /Shop Refused through Tor Try other addresses/);
  html = await act(p, 'try:p1');
  assert.equal(p.record.tries.length, 3);
  assert.equal(new Set(p.record.tries.map((t) => t.circuit)).size, 3, 'a new circuit each time');
  assert.match(words(html), /Tried 3 Tor addresses 185\.220\.101\.\d+ Germany refused 185\.220\.101\.\d+ Germany refused 185\.220\.101\.\d+ Germany refused/);
  assert.match(words(html), /Shop refuses Tor Its host most likely blocks Tor addresses/);
  assert.match(words(html), /Let it connect directly With your own address\. Every other connection stays on Tor, new ones too\. Try 3 more Keep it on Tor/);
  html = await act(p, 'direct');
  assert.deepEqual(plain(p.record.route.except), ['p1']);
  assert.equal(p.record.route.all, true);
  assert.match(words(html), /Shop connects directly now, with your own address/);
  assert.match(words(html), /Shop Directly, after Tor was refused Back on Tor/);
  assert.match(words(html), /All but 1/);
  html = await act(p, 'back:p1');
  assert.deepEqual(plain(p.record.route.except), []);

  // Bucket refused once, then worked: the circuit it worked on stays.
  connections[1].failure = 'Through Tor: refused';
  html = await act(p, 'try:p2');
  assert.match(words(html), /Tried 2 Tor addresses .* refused .* worked Bucket worked through Tor, on the 2nd address/);
  assert.equal(p.record.route.username, p.record.tries.at(-1).circuit);
  html = await act(p, 'keep');
  assert.doesNotMatch(words(html), /Tried/);
  await act(p, 'off');
});

test('an older FilePilot (before 0.9.1): no trying other addresses, and no "all but one"', async () => {
  const connections = CONNECTIONS();
  connections[0].failure = 'Through Tor: refused';
  const p = await load({ proxies: [9150], connections, apiWithout: ['tryConnection'] });
  const html = await act(p, 'on');
  assert.doesNotMatch(html, /Try other addresses/);
  assert.deepEqual(plain(p.record.route.except), []);
  assert.match(words(html), /Your connections go through Tor/);
  await act(p, 'off');
});

test('FilePilot’s own Tor: exit countries and bridges, with Tor Browser’s geoip and bridge program', async () => {
  const p = await load({
    programs: [`${TB}/Tor/tor.exe`, `${TB}/Data/Tor/geoip`, `${TB}/Data/Tor/geoip6`, `${TB}/Tor/PluggableTransports/lyrebird.exe`],
    programOutput: () => ['[notice] Bootstrapped 100% (done): Done'],
    settings: { source: 'own' },
  });
  let html = await act(p, 'own-settings');
  assert.match(words(html), /Tor FilePilot’s own Tor These apply to the Tor FilePilot starts/);
  assert.match(words(html), /Exit country .*Any country: Tor chooses/);
  html = await act(p, 'country-add', { country: 'de' });
  html = await act(p, 'country-add', { country: 'nl' });
  assert.match(words(html), /Germany × Netherlands ×/);
  assert.match(words(html), /Only exits in these countries are used/);
  html = await act(p, 'bridge', { bridge: 'snowflake' });
  assert.match(html, /class="tor-opt on"><input type="radio" name="bridge" value="snowflake"/);
  assert.match(words(html), /Uses the bridge program that came with Tor \(lyrebird\)/);
  html = await act(p, 'own-save');
  assert.deepEqual(JSON.parse(p.record.settings.exitCountries), ['de', 'nl']);
  assert.equal(p.record.settings.bridge, 'snowflake');
  assert.match(words(html), /Saved: used the next time FilePilot starts its own Tor/);
  await panel(p).onAction('on');
  const bg = p.record.background.tor;
  const args = plain(bg.args);
  const at = (k) => args[args.indexOf(k) + 1];
  assert.equal(at('--ExitNodes'), '{de},{nl}');
  assert.match(at('--GeoIPFile'), /Data\/Tor\/geoip$/);
  assert.match(at('--GeoIPv6File'), /Data\/Tor\/geoip6$/);
  assert.equal(at('--UseBridges'), '1');
  // Tor splits that path at spaces ("Tor Browser"): it starts in its own folder, and the path is from there.
  assert.equal(at('--ClientTransportPlugin'), 'meek_lite,obfs4,snowflake,webtunnel exec PluggableTransports/lyrebird.exe');
  assert.equal(args.filter((a) => a === '--Bridge').length, 2);
  assert.match(at('--Bridge'), /^snowflake 192\.0\.2\.3:80 /);
  assert.equal(bg.options.cwd, `${TB}/Tor`);

  // Saved while it runs: it starts again with the new settings.
  await wait(800);
  await panel(p).onAction('own-settings');
  await panel(p).onAction('bridge', { bridge: 'custom' });
  html = await act(p, 'own-save', { bridgeLines: 'nonsense' });
  assert.match(words(html), /Paste at least one bridge line/);
  html = await act(p, 'own-save', { bridgeLines: 'Bridge obfs4 192.0.2.10:443 0123456789ABCDEF0123456789ABCDEF01234567 cert=abc iat-mode=0\n# a note' });
  assert.match(words(html), /Saved: FilePilot’s own Tor starts again with these/);
  assert.deepEqual(
    plain(p.record.background.tor.args).filter((a, i, all) => all[i - 1] === '--Bridge'),
    ['obfs4 192.0.2.10:443 0123456789ABCDEF0123456789ABCDEF01234567 cert=abc iat-mode=0'],
  );
  await wait(800);
  await act(p, 'off');
});

test('exit countries without Tor’s geoip, and bridges without their program: said, nothing started', async () => {
  const p = await load({ programs: ['C:/Tor/tor.exe'], settings: { source: 'own', exitCountries: '["de"]' } });
  assert.match(words(await act(p, 'on')), /Exit countries need Tor’s list of addresses by country \(geoip\)/);
  assert.equal(p.record.background.tor, undefined);
  const q = await load({ programs: ['C:/Tor/tor.exe'], settings: { source: 'own', bridge: 'obfs4' } });
  assert.match(words(await act(q, 'on')), /Bridges need lyrebird/);
  assert.equal(q.record.background.tor, undefined);
});

test('workflow blocks: stop unless Tor is on', async () => {
  const off = await load();
  assert.equal((await off.runStep('check')).outcome.status, 'error');
  await assert.rejects(off.runStep('new-address'), /Tor is not on/);
  const on = await load({ proxies: [9150] });
  await panel(on).onAction('on');
  assert.match((await on.runStep('check', {}, { testRun: true })).message, /Through Tor: 185\.220\.101\.\d/);
  const notTor = await load({ proxies: [9150], http: (url) => (url.includes('onionoo') ? { status: 200, body: '{"relays":[]}' } : { status: 200, body: '{"IsTor":false,"IP":"203.0.113.9"}' }) });
  await panel(notTor).onAction('on');
  const r = await notTor.runStep('check');
  assert.equal(r.outcome.status, 'error');
  assert.match(r.message, /Not going through Tor \(servers see 203\.0\.113\.9\)/);
  assert.match(words(await panel(notTor).render()), /Not a Tor address!/);
  await act(on, 'off');
  await act(notTor, 'off');
});

test('settings test and Tor’s own words', async () => {
  const p = await load({ proxies: [9150], programs: ['C:/Tor/tor.exe'], settings: { program: 'C:/Tor/tor.exe' } });
  const r = await p.registered.check();
  assert.deepEqual(plain(r.details), ['Tor Browser’s Tor answers (port 9150).', 'Tor program: C:/Tor/tor.exe']);
  const none = await load();
  assert.equal((await none.registered.check()).ok, false);
  assert.deepEqual(plain(H.bootstrap(['x', '[notice] Bootstrapped 45% (loading_descriptors): Loading relay descriptors'])), { percent: 45, text: 'Loading relay descriptors', line: 'Bootstrapped 45% (loading_descriptors): Loading relay descriptors' });
  assert.equal(H.bootstrap(['nothing']), null);
  assert.equal(H.bootstrap(['Dec 25 [notice] Bootstrapped 85% (ap_conn_done): Connected to a relay to build circuits\r']).percent, 85, 'Windows line ends');
  assert.match(H.torProblem(['[warn] Could not bind to 127.0.0.1:9350: Address already in use']), /port is taken/);
  assert.match(H.torProblem(['[warn] Managed proxy "lyrebird" failed']), /bridge program did not start/);
  assert.notEqual(H.newCircuit(), H.newCircuit());
});

test('helpers: stages, exit countries, bridge lines and the bridge program’s path', () => {
  assert.deepEqual(plain(H.stagesOf(20, true)).map((s) => s.state), ['done', 'done', 'now', 'next']);
  assert.deepEqual(plain(H.stagesOf(100, false)).map((s) => s.state), ['done', 'done', 'done']);
  assert.deepEqual(plain(H.exitArgs(['DE', 'nl', 'xyz', 'de'])), ['--ExitNodes', '{de},{nl}']);
  assert.deepEqual(plain(H.exitArgs([])), []);
  assert.equal(H.countryName('de'), 'Germany');
  const b = H.parseBridges('Bridge obfs4 192.0.2.10:443 ABC cert=x iat-mode=0\n\n# mine\nwebtunnel [2001:db8::1]:443 DEF url=https://example.org/x\n192.0.2.20:9001 FFF\nhello world');
  assert.deepEqual(plain(b.lines), ['obfs4 192.0.2.10:443 ABC cert=x iat-mode=0', 'webtunnel [2001:db8::1]:443 DEF url=https://example.org/x', '192.0.2.20:9001 FFF']);
  assert.deepEqual(plain(b.bad), ['hello world']);
  assert.equal(H.bridgeLines('obfs4', '').length, 4);
  assert.equal(H.bridgeLines('snowflake', '', { obfs4: [], snowflake: [] }).length, 2, 'the kept ones when the list read has none');
  assert.deepEqual(plain(H.bridgeLines('none', 'x')), []);
  // A plain bridge (no transport) needs no bridge program.
  assert.deepEqual(plain(H.bridgeArgs(['192.0.2.20:9001 FFF'], '')), ['--UseBridges', '1', '--Bridge', '192.0.2.20:9001 FFF']);
  assert.throws(() => H.bridgeArgs(['obfs4 192.0.2.10:443 ABC'], ''), /need lyrebird/);
  assert.throws(() => H.bridgeArgs(['obfs4 192.0.2.10:443 ABC'], 'C:\\Tor Bundle\\lyrebird.exe'), /path has a space/);
  assert.equal(H.pathFrom('C:\\Tor Browser\\Tor', 'C:\\Tor Browser\\Tor\\PluggableTransports\\lyrebird.exe'), 'PluggableTransports\\lyrebird.exe');
  assert.equal(H.pathFrom('/opt/tor', '/usr/bin/lyrebird'), '/usr/bin/lyrebird');
  assert.equal(H.builtinFrom('{"obfs4":["obfs4 192.0.2.1:1 A"],"snowflake":[]}').obfs4.length, 1);
  assert.equal(H.builtinFrom('not json'), null);
  assert.deepEqual(plain(H.routeOf(9150, 'c', 'all', ['p2'], ['p1'])), { label: 'Tor', host: '127.0.0.1', port: 9150, username: 'c', password: 'filepilot', all: true, connections: [], except: ['p1'] });
  assert.deepEqual(plain(H.routeOf(9150, 'c', 'chosen', ['p2'], ['p1'])).except, []);
});

test('the map: you by your time zone only, a country’s point, the curve and its relays', () => {
  // India (standard offset −330 min), New York (300), Sydney (−600), São Paulo (180), London (0).
  assert.deepEqual(plain(H.homePoint('Asia/Calcutta', -330)), { x: 263, y: 62 });
  assert.deepEqual(plain(H.homePoint('America/New_York', 300)), { x: 105, y: 52 });
  assert.deepEqual(plain(H.homePoint('Australia/Sydney', -600)), { x: 330, y: 118 });
  assert.equal(H.homePoint('America/Sao_Paulo', 180).y, 105, 'south of the equator');
  assert.deepEqual(plain(H.homePoint('Europe/London', 0)), { x: 180, y: 40 });
  assert.deepEqual(plain(H.countryPoint('DE')), { x: 190, y: 39 });
  assert.equal(H.countryPoint('zz'), null);
  assert.equal(H.countryPoint('d.'), null, 'only two letters are looked up');
  const a = H.arc({ x: 263, y: 62 }, { x: 190, y: 39 });
  assert.match(a.d, /^M263 62Q226\.5 \d+(\.\d)? 190 39$/);
  assert.equal(a.relays.length, 2);
  assert.ok(a.relays.every((r) => r.y < 62 && r.x < 263 && r.x > 190), 'on the way, bowed upwards');
});

test('a Tor already answering on its port (left from before): used, not started again', async () => {
  const p = await load({ proxies: [9350], programs: ['C:/Tor/tor.exe'] });
  const html = await act(p, 'on');
  assert.equal(p.record.background.tor, undefined);
  assert.equal(p.record.route.port, 9350);
  assert.match(words(html), /Your connections go through Tor/);
  assert.match(words(html), /A Tor that was already running/);
  await act(p, 'off');
});
