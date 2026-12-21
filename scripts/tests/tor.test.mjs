// Tor: run as FilePilot runs it, with Tor Browser "open" or tor.exe
// "installed", a fake check.torproject.org, and the route FilePilot gets.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/tor/', import.meta.url);
const plain = (v) => JSON.parse(JSON.stringify(v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => Promise.resolve(null);
  vm.runInNewContext(code, { module, crypto, setTimeout, FilePilotAPI: new Proxy({ platform: 'windows' }, { get: (t, k) => (k in t ? t[k] : noop) }) });
  return module.exports;
}
const H = await helpers();

const CONNECTIONS = [
  { id: 'p1', name: 'Shop', protocol: 'sftp' },
  { id: 'p2', name: 'Bucket', protocol: 's3' },
  { id: 'p3', name: 'Local folder', protocol: 'local' },
];
let exit = 0;
const torCheck = (url, o) => {
  assert.equal(url, 'https://check.torproject.org/api/ip');
  assert.equal(o.viaRoute, true);
  exit++;
  return { status: 200, body: JSON.stringify({ IsTor: true, IP: `185.220.101.${exit}` }) };
};

async function load(extra = {}) {
  return loadPlugin({ dir, http: torCheck, connections: CONNECTIONS, globals: { crypto, setTimeout }, ...extra });
}
const panel = (p) => p.registered.panels.get('tor');

test('Tor Browser open: all connections through its Tor at once, and the address servers see', async () => {
  const p = await load({ proxies: [9150] });
  await panel(p).onAction('on');
  const r = p.record.route;
  assert.equal(r.port, 9150);
  assert.equal(r.host, '127.0.0.1');
  assert.equal(r.all, true);
  assert.match(r.username, /^filepilot-[0-9a-f]{16}$/);
  assert.equal(p.record.reconnects.length, 1);
  const html = await panel(p).render();
  assert.match(html, /Tor is on/);
  assert.match(html, /185\.220\.101\.\d/);
  assert.match(html, /Tor Browser’s Tor/);
  assert.equal(p.record.settings.on, 'true');
});

test('no Tor running: FilePilot starts its own, waits for its circuit, then moves connections', async () => {
  let percent = 10;
  const p = await load({
    programs: ['C:/Users/me/Desktop/Tor Browser/Browser/TorBrowser/Tor/tor.exe'],
    programOutput: () => [`[notice] Bootstrapped ${percent}% (conn): Connecting to a relay`, ...(percent === 100 ? ['[notice] Bootstrapped 100% (done): Done'] : [])],
  });
  await panel(p).onAction('on');
  const bg = p.record.background.tor;
  assert.ok(bg.running);
  assert.deepEqual(plain(bg.args).slice(0, 2), ['--SocksPort', '127.0.0.1:9350']);
  assert.ok(bg.args.includes('--DataDirectory'));
  // The route is set at once: what it carries waits for Tor, never goes without it.
  assert.equal(p.record.route.port, 9350);
  assert.equal(p.record.reconnects.length, 0);
  await wait(900);
  assert.match(await panel(p).render(), /Starting Tor… 10%/);
  percent = 100;
  await wait(1800);
  assert.match(await panel(p).render(), /Tor is on/);
  assert.equal(p.record.reconnects.length, 1);
  await panel(p).onAction('off');
  assert.equal(p.record.route, null);
  assert.equal(p.record.background.tor.running, false);
  assert.match(await panel(p).render(), /Tor is off/);
});

test('no Tor at all: says how to get it, and sets no route', async () => {
  const p = await load({ programs: [] });
  await panel(p).onAction('on');
  assert.equal(p.record.route, null);
  const html = await panel(p).render();
  assert.match(html, /Tor is not on this computer/);
  assert.match(html, /torproject\.org\/download/);
  const tb = await load({ programs: [], settings: { source: 'browser' } });
  await panel(tb).onAction('on');
  assert.match(await panel(tb).render(), /Tor Browser is not open/);
});

test('new address: a new circuit, and the open connections move onto it', async () => {
  const p = await load({ proxies: [9150] });
  await panel(p).onAction('on');
  const first = p.record.route.username;
  await panel(p).onAction('new');
  assert.notEqual(p.record.route.username, first);
  assert.deepEqual(p.record.reconnects.at(-1).renew, true);
  assert.match(await panel(p).render(), /New address/);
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
  await panel(p).onAction('conn:p1');
  assert.deepEqual(plain(p.record.route.connections), ['p2']);
  const html = await panel(p).render();
  assert.match(html, /Local folder<\/div><div class="fp-item-sub">LOCAL · cannot go through Tor/);
  assert.match(html, /Tor service on this computer/);
});

test('it comes back on when FilePilot starts, if it was on', async () => {
  const p = await load({ proxies: [9150], settings: { on: 'true', circuit: 'filepilot-0000000000000000' } });
  await wait(50);
  assert.equal(p.record.route?.username, 'filepilot-0000000000000000');
  assert.match(await panel(p).render(), /Tor is on/);
});

test('workflow blocks: stop unless Tor is on', async () => {
  const off = await load();
  assert.equal((await off.runStep('check')).outcome.status, 'error');
  await assert.rejects(off.runStep('new-address'), /Tor is not on/);
  const on = await load({ proxies: [9150] });
  await panel(on).onAction('on');
  assert.match((await on.runStep('check', {}, { testRun: true })).message, /Through Tor: 185\.220\.101\.\d/);
  const notTor = await load({ proxies: [9150], http: () => ({ status: 200, body: '{"IsTor":false,"IP":"203.0.113.9"}' }) });
  await panel(notTor).onAction('on');
  const r = await notTor.runStep('check');
  assert.equal(r.outcome.status, 'error');
  assert.match(r.message, /Not going through Tor \(servers see 203\.0\.113\.9\)/);
});

test('settings test and Tor’s own words', async () => {
  const p = await load({ proxies: [9150], programs: ['C:/Tor/tor.exe'], settings: { program: 'C:/Tor/tor.exe' } });
  const r = await p.registered.check();
  assert.deepEqual(plain(r.details), ['Tor Browser’s Tor answers (port 9150).', 'Tor program: C:/Tor/tor.exe']);
  const none = await load();
  assert.equal((await none.registered.check()).ok, false);
  assert.deepEqual(plain(H.bootstrap(['x', '[notice] Bootstrapped 45% (loading_descriptors): Loading relay descriptors'])), { percent: 45, text: 'Loading relay descriptors' });
  assert.equal(H.bootstrap(['nothing']), null);
  assert.match(H.torProblem(['[warn] Could not bind to 127.0.0.1:9350: Address already in use']), /port is taken/);
  assert.notEqual(H.newCircuit(), H.newCircuit());
});

test('a Tor already answering on its port (left from before): used, not started again', async () => {
  const p = await load({ proxies: [9350], programs: ['C:/Tor/tor.exe'] });
  await panel(p).onAction('on');
  assert.equal(p.record.background.tor, undefined);
  assert.equal(p.record.route.port, 9350);
  const html = await panel(p).render();
  assert.match(html, /Tor is on/);
  assert.match(html, /already running on this port/);
});
