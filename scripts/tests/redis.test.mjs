// Redis explorer (a draft, built only on FilePilotAPI.net): run as FilePilot runs it, connected for real over TCP
// to a small Redis stand-in in this file (RESP2, the commands the plugin sends), and, with FP_REDIS=host:port
// (and FP_REDIS_PASSWORD), to a real Redis: e.g.
//   docker run -d --name fp-redis -p 6380:6379 redis:7 --requirepass fp-test-pw
//   FP_REDIS=127.0.0.1:6380 FP_REDIS_PASSWORD=fp-test-pw node --test scripts/tests/redis.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import netMod from 'node:net';
import vm from 'node:vm';
import { loadPlugin, nodeNet } from '../harness.mjs';

const dir = new URL('../../drafts/redis/', import.meta.url);
const words = (html) =>
  String(html)
    .replace(/<style>[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What a person sees: the HTML's words, then the kit's parts FilePilot draws from render()'s data (the keys as a
 * long list: each key's type and name; the console as a log).
 */
const seen = (p, html) =>
  [
    words(html),
    ...Object.values(p.record.parts.lists || {}).flatMap((l) => l.rows.map((r) => (typeof r === 'string' ? r : `${r.badge ? `${r.badge} ` : ''}${r.label}`))),
    ...Object.values(p.record.parts.logs || {}).flatMap((l) => (Array.isArray(l) ? l : l.lines).map((x) => (typeof x === 'string' ? x : x.text))),
  ].join(' ');

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => Promise.resolve(null);
  vm.runInNewContext(code, { module, TextEncoder, TextDecoder, FilePilotAPI: new Proxy({ net: {} }, { get: (t, k) => (k in t ? t[k] : noop) }) });
  return module.exports;
}
const H = await helpers();

// ── A small Redis: RESP2 over TCP, the commands the plugin sends ──

const enc = new TextEncoder();
function reply(v) {
  if (v === null || v === undefined) return '$-1\r\n';
  if (v instanceof Error) return `-${v.message}\r\n`;
  if (typeof v === 'number') return `:${v}\r\n`;
  if (v && v.status) return `+${v.status}\r\n`;
  if (Array.isArray(v)) return `*${v.length}\r\n${v.map(reply).join('')}`;
  const s = String(v);
  return `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
}
const OK = { status: 'OK' };
const glob = (p) => new RegExp(`^${String(p).replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);

/** A database's keys; SCAN walks them in the order they came, so keys deleted while scanning skip none (as in Redis). */
class KeySpace extends Map {
  order = [];
  set(k, v) {
    if (!this.has(k)) this.order.push(k);
    return super.set(k, v);
  }
}

function fakeRedis({ password = null } = {}) {
  const dbs = Array.from({ length: 16 }, () => new KeySpace());
  const expires = Array.from({ length: 16 }, () => new Map());
  const seen = [];
  const typeOf = (v) => (typeof v === 'string' ? 'string' : v.kind);
  // db0: a little shop.
  const d0 = dbs[0];
  d0.set('greeting', 'hello');
  d0.set('config:json', '{"a":1,"b":[1,2]}');
  d0.set('user:1', { kind: 'hash', m: new Map([['name', 'Ada'], ['email', 'ada@example.com']]) });
  d0.set('queue:jobs', { kind: 'list', a: ['one', 'two', 'three'] });
  d0.set('tags', { kind: 'set', s: new Set(['red', 'green']) });
  d0.set('board', { kind: 'zset', z: new Map([['ada', 10], ['grace', 7]]) });
  d0.set('events', { kind: 'stream', e: [{ id: '1-0', f: ['event', 'signup', 'user', '1'] }] });
  for (let i = 0; i < 150; i++) d0.set(`cache:page:${i}`, `<html>${i}</html>`);
  expires[0].set('greeting', Date.now() + 3600_000);
  dbs[2].set('other', 'x');

  const server = netMod.createServer((sock) => {
    let buf = Buffer.alloc(0);
    let db = 0;
    let authed = !password;
    let multi = null;
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const parsed = parse(buf);
        if (!parsed) break;
        buf = buf.subarray(parsed.used);
        const args = parsed.args;
        seen.push(args.join(' '));
        const c = args[0].toUpperCase();
        if (!authed && c !== 'AUTH') {
          sock.write(reply(new Error('NOAUTH Authentication required.')));
          continue;
        }
        if (c === 'MULTI') {
          multi = [];
          sock.write(reply(OK));
          continue;
        }
        if (c === 'EXEC') {
          const list = multi || [];
          multi = null;
          sock.write(reply(list.map((a) => run(a))));
          continue;
        }
        if (multi) {
          multi.push(args);
          sock.write(reply({ status: 'QUEUED' }));
          continue;
        }
        if (c === 'AUTH') {
          const ok = args[args.length - 1] === password;
          authed = authed || ok;
          sock.write(reply(ok || !password ? OK : new Error('WRONGPASS invalid username-password pair or user is disabled.')));
          continue;
        }
        if (c === 'SELECT') {
          db = Number(args[1]);
          sock.write(reply(OK));
          continue;
        }
        sock.write(reply(run(args)));
      }
    });
    sock.on('error', () => {});

    function run(args) {
      const c = args[0].toUpperCase();
      const m = dbs[db];
      const ex = expires[db];
      const k = args[1];
      const get = (kind) => {
        const v = m.get(k);
        if (v === undefined) return undefined;
        if (typeOf(v) !== kind) throw new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
        return v;
      };
      try {
        switch (c) {
          case 'PING': return { status: 'PONG' };
          case 'CLIENT': return OK;
          case 'CONFIG': return ['databases', '16'];
          case 'INFO': return `# Server\r\nredis_version:7.2.4\r\nredis_mode:standalone\r\nos:Linux\r\nuptime_in_seconds:90061\r\n\r\n# Clients\r\nconnected_clients:3\r\n\r\n# Memory\r\nused_memory_human:1.20M\r\nmaxmemory:0\r\n\r\n# Stats\r\ninstantaneous_ops_per_sec:12\r\nkeyspace_hits:90\r\nkeyspace_misses:10\r\n\r\n# Keyspace\r\n${dbs.map((x, i) => (x.size ? `db${i}:keys=${x.size},expires=${expires[i].size},avg_ttl=0\r\n` : '')).join('')}`;
          case 'SLOWLOG': return [[1, 1766491200, 15000, ['KEYS', '*']]];
          case 'DBSIZE': return m.size;
          case 'SCAN': {
            const at = Number(args[1]);
            const opt = (n) => { const i = args.findIndex((a) => a.toUpperCase() === n); return i > 0 ? args[i + 1] : null; };
            const re = glob(opt('MATCH') || '*');
            // Real Redis gives about COUNT a call; this one fewer, so that pages show.
            const count = Math.min(60, Number(opt('COUNT') || 10));
            const type = opt('TYPE');
            const page = [...new Set(m.order.slice(at, at + count))];
            const next = at + count >= m.order.length ? 0 : at + count;
            return [String(next), page.filter((x) => m.has(x) && re.test(x) && (!type || typeOf(m.get(x)) === type))];
          }
          case 'TYPE': return { status: m.has(k) ? typeOf(m.get(k)) : 'none' };
          case 'TTL': return !m.has(k) ? -2 : ex.has(k) ? Math.ceil((ex.get(k) - Date.now()) / 1000) : -1;
          case 'PTTL': return !m.has(k) ? -2 : ex.has(k) ? ex.get(k) - Date.now() : -1;
          case 'MEMORY': return 72;
          case 'EXISTS': return args.slice(1).filter((x) => m.has(x)).length;
          case 'GET': { const v = get('string'); return v ?? null; }
          case 'STRLEN': return Buffer.byteLength(get('string') ?? '');
          case 'GETRANGE': return (get('string') ?? '').slice(Number(args[2]), Number(args[3]) + 1);
          case 'SET': {
            m.set(k, args[2]);
            if (!args.slice(3).some((a) => a.toUpperCase() === 'KEEPTTL')) ex.delete(k);
            return OK;
          }
          case 'INCR': { const n = Number(m.get(k) ?? 0) + 1; m.set(k, String(n)); return n; }
          case 'EXPIRE': if (!m.has(k)) return 0; ex.set(k, Date.now() + Number(args[2]) * 1000); return 1;
          case 'PEXPIRE': if (!m.has(k)) return 0; ex.set(k, Date.now() + Number(args[2])); return 1;
          case 'PERSIST': return ex.delete(k) ? 1 : 0;
          case 'RENAMENX': {
            if (!m.has(k)) throw new Error('ERR no such key');
            if (m.has(args[2])) return 0;
            m.set(args[2], m.get(k));
            m.delete(k);
            if (ex.has(k)) { ex.set(args[2], ex.get(k)); ex.delete(k); }
            return 1;
          }
          case 'UNLINK':
          case 'DEL': { let n = 0; for (const x of args.slice(1)) if (m.delete(x)) { ex.delete(x); n++; } return n; }
          case 'FLUSHDB': m.clear(); ex.clear(); return OK;
          case 'HLEN': return get('hash')?.m.size ?? 0;
          case 'HSCAN': { const v = get('hash'); return ['0', v ? [...v.m].flat() : []]; }
          case 'HSET': {
            let v = get('hash');
            if (!v) m.set(k, (v = { kind: 'hash', m: new Map() }));
            let n = 0;
            for (let i = 2; i < args.length; i += 2) { if (!v.m.has(args[i])) n++; v.m.set(args[i], args[i + 1]); }
            return n;
          }
          case 'HDEL': { const v = get('hash'); let n = 0; for (const f of args.slice(2)) if (v?.m.delete(f)) n++; if (v && !v.m.size) m.delete(k); return n; }
          case 'LLEN': return get('list')?.a.length ?? 0;
          case 'LRANGE': { const a = get('list')?.a ?? []; const s = Number(args[2]); const e = Number(args[3]); return a.slice(s, e < 0 ? a.length + e + 1 : e + 1); }
          case 'LSET': { const v = get('list'); if (!v || Number(args[2]) >= v.a.length) throw new Error('ERR index out of range'); v.a[Number(args[2])] = args[3]; return OK; }
          case 'LREM': { const v = get('list'); const i = v ? v.a.indexOf(args[3]) : -1; if (i < 0) return 0; v.a.splice(i, 1); if (!v.a.length) m.delete(k); return 1; }
          case 'RPUSH':
          case 'LPUSH': {
            let v = get('list');
            if (!v) m.set(k, (v = { kind: 'list', a: [] }));
            for (const x of args.slice(2)) c === 'RPUSH' ? v.a.push(x) : v.a.unshift(x);
            return v.a.length;
          }
          case 'SCARD': return get('set')?.s.size ?? 0;
          case 'SSCAN': return ['0', [...(get('set')?.s ?? [])]];
          case 'SADD': { let v = get('set'); if (!v) m.set(k, (v = { kind: 'set', s: new Set() })); let n = 0; for (const x of args.slice(2)) if (!v.s.has(x)) { v.s.add(x); n++; } return n; }
          case 'SREM': { const v = get('set'); let n = 0; for (const x of args.slice(2)) if (v?.s.delete(x)) n++; if (v && !v.s.size) m.delete(k); return n; }
          case 'ZCARD': return get('zset')?.z.size ?? 0;
          case 'ZRANGE': { const z = [...(get('zset')?.z ?? [])].sort((a, b) => a[1] - b[1]); return z.slice(Number(args[2]), Number(args[3]) + 1).flatMap(([mm, s]) => [mm, String(s)]); }
          case 'ZADD': { let v = get('zset'); if (!v) m.set(k, (v = { kind: 'zset', z: new Map() })); let n = 0; for (let i = 2; i < args.length; i += 2) { if (!v.z.has(args[i + 1])) n++; v.z.set(args[i + 1], Number(args[i])); } return n; }
          case 'ZREM': { const v = get('zset'); let n = 0; for (const x of args.slice(2)) if (v?.z.delete(x)) n++; return n; }
          case 'XLEN': return get('stream')?.e.length ?? 0;
          case 'XREVRANGE': return [...(get('stream')?.e ?? [])].reverse().map((x) => [x.id, x.f]);
          case 'XADD': { let v = get('stream'); if (!v) m.set(k, (v = { kind: 'stream', e: [] })); const id = `${Date.now()}-${v.e.length}`; v.e.push({ id, f: args.slice(3) }); return id; }
          case 'XDEL': { const v = get('stream'); const before = v.e.length; v.e = v.e.filter((x) => !args.slice(2).includes(x.id)); return before - v.e.length; }
          default: return new Error(`ERR unknown command '${args[0]}'`);
        }
      } catch (err) {
        return err;
      }
    }
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({ port: server.address().port, dbs, expires, seen, stop: () => new Promise((r) => { server.close(r); }) }),
    ),
  );
}

/** One command from a RESP buffer: { args, used }, or null until it is whole. */
function parse(buf) {
  const s = buf.toString('latin1');
  if (!s.startsWith('*')) return null;
  let at = s.indexOf('\r\n');
  if (at < 0) return null;
  const n = Number(s.slice(1, at));
  at += 2;
  const args = [];
  for (let i = 0; i < n; i++) {
    const e = s.indexOf('\r\n', at);
    if (e < 0) return null;
    const len = Number(s.slice(at + 1, e));
    const from = e + 2;
    if (buf.length < from + len + 2) return null;
    args.push(buf.subarray(from, from + len).toString('utf8'));
    at = from + len + 2;
  }
  return { args, used: at };
}

/** The plugin, connected to `port` on this computer whatever host a connection names. */
async function plugin(port, { settings = {}, secrets = {}, connections = [], production } = {}) {
  const net = nodeNet({ to: (s) => ({ ...s, host: '127.0.0.1', port, tls: false }), production });
  const p = await loadPlugin({ dir, net, settings, secrets, connections, globals: { TextEncoder, TextDecoder } });
  return { p, net };
}
const saved = (list) => ({ connections: JSON.stringify(list) });
const place = (id) => ({ state: { conn: id } });

// ── The protocol, on its own ──

test('commands are written as RESP, binary safe; lines are read as redis-cli reads them', () => {
  const bytes = H.encode(['SET', 'k', 'héllo']);
  assert.equal(new TextDecoder().decode(bytes), '*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$6\r\nhéllo\r\n');
  assert.deepEqual([...H.parseLine('SET greeting "hello world"')], ['SET', 'greeting', 'hello world']);
  // \xHH is a byte, as redis-cli sends it: \xff is 255, not ÿ.
  const typed = [...H.parseLine(`HSET u name 'Ada L' note "a\\"b\\n" raw "\\xffA"`)].map((x) => (typeof x === 'string' ? x : Array.from(x)));
  assert.deepEqual(typed, ['HSET', 'u', 'name', 'Ada L', 'note', 'a"b\n', 'raw', [0xff, 0x41]]);
  assert.equal(Array.from(H.encode(H.parseLine('SET k "\\xff"'))).slice(-3).join(), '255,13,10');
  assert.throws(() => H.parseLine('GET "open'), /not closed/);
  assert.equal(H.showReply(['a', 3, null, ['x']]), '1) "a"\n2) (integer) 3\n3) (nil)\n4) 1) "x"');
  assert.equal(H.showReply([]), '(empty array)');
  const bin = H.bulkText(new Uint8Array([0xff, 0x00, 0x41]));
  assert.ok(typeof bin === 'object' && bin.length === 3);
  assert.equal(H.showReply(bin), '"\\xff\\x00A"');
  assert.equal(H.bulkText(new TextEncoder().encode('héllo')), 'héllo');
  assert.ok(H.isWrite(['set', 'a', 'b']) && H.isWrite(['FLUSHALL']) && !H.isWrite(['GET', 'a']) && !H.isWrite(['SCAN', '0']));
});

test('the console refuses what would hold the connection, and changes on a read-only connection', () => {
  assert.match(H.consoleRefusal(['SUBSCRIBE', 'news'], false), /holds the connection/);
  assert.match(H.consoleRefusal(['blpop', 'q', '0'], false), /redis-cli/);
  assert.match(H.consoleRefusal(['XREAD', 'BLOCK', '0', 'STREAMS', 's', '$'], false), /BLOCK/);
  assert.match(H.consoleRefusal(['HELLO', '3'], false), /redis-cli/);
  assert.match(H.consoleRefusal(['DEL', 'a'], true), /read only/);
  assert.equal(H.consoleRefusal(['GET', 'a'], true), null);
  assert.equal(H.consoleRefusal(['XREAD', 'STREAMS', 's', '0'], false), null);
  assert.deepEqual([...H.fieldsOf('event=signup\nuser=42\n')], ['event', 'signup', 'user', '42']);
  assert.throws(() => H.fieldsOf('nope'), /name=value/);
  assert.equal(H.ttlText(-1), 'No expiry');
  assert.equal(H.ttlText(90061), '1d 1h 1m');
  assert.equal(H.ttlText(45), '45s');
  const info = H.parseInfo('# Server\r\nredis_version:7.2.4\r\n\r\n# Keyspace\r\ndb0:keys=3,expires=1,avg_ttl=0\r\n');
  assert.equal(info.server.redis_version, '7.2.4');
  assert.deepEqual({ ...H.keyspaceOf(info.keyspace.db0) }, { keys: 3, expires: 1, avg_ttl: 0 });
});

// ── The side panel ──

test('needs FilePilot 0.9.1: says so when FilePilotAPI.net is missing', async () => {
  const p = await loadPlugin({ dir, globals: { TextEncoder, TextDecoder } });
  assert.match(words(await p.renderPanel('redis')), /needs FilePilot 0.9.1 or later/);
});

test('a new connection: tested, saved with its password in the keychain, opened in a tab; refused passwords said plainly', async () => {
  const r = await fakeRedis({ password: 'pw' });
  const { p, net } = await plugin(r.port);
  try {
    let html = (await p.panelAction('redis', 'add', {}, {})).html;
    assert.match(words(html), /New connection Reach it Directly from this computer/);
    const form = { via: '', host: 'cache.example.com', port: '6380', user: '', password: 'wrong', tls: false, insecureTls: false, label: 'cache', production: false, readOnly: false };
    html = (await p.panelAction('redis', 'form-test', form, {})).html;
    assert.match(words(html), /Redis did not accept the user name or password/);
    html = (await p.panelAction('redis', 'form-test', { ...form, password: 'pw' }, {})).html;
    assert.match(words(html), /Connected: Redis 7\.2\.4/);
    assert.equal(Object.keys(p.record.secrets).filter((k) => k.startsWith('pw-test-')).length, 0, 'the test password is not kept');
    await p.panelAction('redis', 'form-save', { ...form, password: 'pw' }, {});
    const list = JSON.parse(p.record.settings.connections);
    assert.equal(list.length, 1);
    assert.equal(list[0].name, 'cache');
    assert.equal(list[0].port, 6380);
    assert.ok(!JSON.stringify(list).includes('"pw"'), 'no password in the settings');
    assert.equal(p.record.secrets[`pw-${list[0].id}`], 'pw');
    assert.deepEqual(p.record.tabs.at(-1), { panelId: 'browser', title: 'cache', state: { conn: list[0].id }, folder: null });
    assert.match(words(await p.renderPanel('redis')), /Saved connections cache cache\.example\.com:6380/);
    // Typed, tested, then saved with the box empty (FilePilot draws it empty again after Test): kept.
    await p.panelAction('redis', 'add', {}, {});
    html = (await p.panelAction('redis', 'form-test', { ...form, label: 'second', password: 'pw' }, {})).html;
    assert.match(html, /name="password" value="" placeholder="As typed/);
    await p.panelAction('redis', 'form-save', { ...form, label: 'second', password: '' }, {});
    const second = JSON.parse(p.record.settings.connections).find((x) => x.name === 'second');
    assert.equal(p.record.secrets[`pw-${second.id}`], 'pw');
    assert.match(words(await p.renderPanel('browser', place(second.id))), /second/);
    assert.doesNotMatch(words(await p.renderPanel('browser', place(second.id))), /Could not reach/);
    assert.ok(p.record.net.some((s) => s.host === 'cache.example.com' && s.port === 6380 && !s.tls));
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('through a saved SSH server: listed by name, and production when that server is', async () => {
  const r = await fakeRedis();
  const servers = [{ id: 'profile-prod-web', name: 'prod-web', protocol: 'sftp', production: true }];
  const { p, net } = await plugin(r.port, { connections: servers, settings: saved([{ id: 'c1', name: 'live cache', host: '127.0.0.1', port: 6379, via: 'profile-prod-web' }]) });
  try {
    const form = (await p.panelAction('redis', 'add', {}, {})).html;
    assert.match(words(form), /Through prod-web \(SSH\) · production/);
    await p.panelAction('redis', 'form-cancel', {}, {});
    assert.match(words(await p.renderPanel('redis')), /127\.0\.0\.1:6379 through prod-web/);
    const html = await p.renderPanel('browser', place('c1'));
    assert.match(words(html), /live cache .* Production/);
    assert.equal(p.record.net[0].via, 'profile-prod-web');
    // Changes ask first (FilePilot's dialog): the buttons say so.
    await p.panelAction('browser', 'key:0', {}, place('c1'));
    assert.match(await p.renderPanel('browser', place('c1')), /data-confirm="[^"]*on live cache\? It is marked as production\./);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

// ── The tab ──

test('keys by pattern and type, page by page; databases with their counts', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }]) });
  try {
    let html = await p.renderPanel('browser', place('c1'));
    let w = seen(p, html);
    assert.match(w, /db0 · 157/);
    assert.match(w, /db2 · 1/);
    assert.match(w, /120\+ keys of 157/, 'a page of keys, more to load');
    assert.match(w, /Load more/);
    // The kit's long list: a row for each key, one more while SCAN has more (scrolling to it runs data-more).
    assert.match(html, /<fp-list data-list="keys" data-action="key" data-more="more" data-row-menu="keymenu"/);
    assert.equal(p.record.parts.lists.keys.rows.length, 120);
    assert.equal(p.record.parts.lists.keys.total, 121);
    assert.deepEqual(p.record.warnings, []);
    html = (await p.panelAction('browser', 'more', {}, place('c1'))).html;
    assert.match(words(html), /157 keys of 157/);
    assert.equal(p.record.parts.lists.keys.total, 157);
    html = (await p.panelAction('browser', 'search', { pattern: 'user:*', ktype: '' }, place('c1'))).html;
    w = seen(p, html);
    assert.match(w, /hash user:1/);
    assert.match(w, /1 key of 157/);
    html = (await p.panelAction('browser', 'search', { pattern: '', ktype: 'zset' }, place('c1'))).html;
    assert.match(seen(p, html), /zset board/);
    assert.ok(r.seen.some((s) => /^SCAN 0 MATCH \* COUNT 1000 TYPE zset$/.test(s)));
    html = (await p.panelAction('browser', 'db', { db: '2', ktype: '' }, place('c1'))).html;
    assert.match(seen(p, html), /string other/);
    assert.ok(r.seen.includes('SELECT 2'));
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('keys as a tree by namespace, in their types’ colours; a namespace’s menu copies its pattern', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }]) });
  const act = (a, v = {}) => p.panelAction('browser', a, v, place('c1')).then((x) => x.html);
  try {
    let html = await p.renderPanel('browser', place('c1'));
    // The list: each key's type in its colour.
    const row = p.record.parts.lists.keys.rows.find((x) => x.label === 'user:1');
    assert.deepEqual([row.badge, row.badgeColor], ['hash', '#8A4FD3']);
    await act('search', { pattern: 'cache:page:1*', ktype: '' });
    html = await act('kview', { kview: 'tree' });
    assert.match(html, /<fp-tree data-tree="keys" data-action="key" data-folders="toggle"/);
    assert.equal(p.record.parts.lists, undefined);
    const nodes = p.record.parts.trees.keys.nodes;
    // cache: → page: → 1, 10, 100 …: folders by name, keys under them with only their own part.
    assert.equal(nodes.length, 1);
    assert.deepEqual([nodes[0].label, nodes[0].count], ['cache:', '61']);
    const page = nodes[0].children[0];
    assert.equal(page.label, 'page:');
    assert.equal(page.children.length, 61);
    assert.ok(page.children.every((x) => /^1\d*$/.test(x.label) && x.badge === 'string' && x.badgeColor === '#2F6FDB'));
    // A key chosen: chosen in the tree, its namespaces open.
    const leaf = page.children.find((x) => x.label === '12');
    html = await act(`key:${leaf.id}`);
    assert.match(words(html), /string cache:page:12/);
    assert.match(html, new RegExp(`selected="${leaf.id}" data-open="${nodes[0].id},${page.id}"`));
    // A namespace's menu: Copy gives its pattern; Delete says how to delete them all.
    const shown = await p.panelAction('browser', 'key-copy', { context: page.id }, place('c1'));
    assert.deepEqual(p.record.ui.at(-1), { kind: 'copy', asked: 'cache:page:*' });
    assert.equal(shown.toast.text, 'Copied cache:page:*');
    html = await act('key-del', { context: page.id });
    assert.match(words(html), /delete keys matching” with cache:page:\*/);
    assert.ok(r.dbs[0].has('cache:page:12'), 'nothing deleted');
    // Back to the list.
    await act('kview', { kview: 'list' });
    assert.equal(p.record.parts.trees, undefined);
    assert.deepEqual(p.record.warnings, []);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('a string: read, saved keeping its expiry, TTL set and removed, renamed, deleted', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }]) });
  try {
    await p.renderPanel('browser', place('c1'));
    await p.panelAction('browser', 'search', { pattern: 'greeting', ktype: '' }, place('c1'));
    let html = (await p.panelAction('browser', 'key:0', {}, place('c1'))).html;
    let w = words(html);
    assert.match(w, /string greeting Length 5 bytes Memory 72 bytes TTL 5\dm|string greeting Length 5 bytes Memory 72 bytes TTL 1h/);
    assert.match(html, />hello<\/textarea>/);
    html = (await p.panelAction('browser', 'str-save', { value: 'hi there' }, place('c1'))).html;
    assert.equal(r.dbs[0].get('greeting'), 'hi there');
    assert.ok(r.seen.includes('SET greeting hi there KEEPTTL'));
    assert.ok(r.expires[0].has('greeting'), 'still expires');
    html = (await p.panelAction('browser', 'ttl-save', { ttl: '' }, place('c1'))).html;
    assert.ok(!r.expires[0].has('greeting'));
    assert.match(words(html), /It no longer expires/);
    html = (await p.panelAction('browser', 'ttl-save', { ttl: '90' }, place('c1'))).html;
    assert.match(words(html), /Expires in 1m 30s/);
    html = (await p.panelAction('browser', 'rename', {}, place('c1'))).html;
    assert.match(html, /<fp-dialog heading="Rename greeting" open data-close="rename-cancel"/);
    html = (await p.panelAction('browser', 'rename-save', { newname: 'tags' }, place('c1'))).html;
    // The message shows in the dialog, still open.
    assert.match(html, /<fp-dialog[^>]*>\s*<div class="fp-notice error">tags is already there/);
    html = (await p.panelAction('browser', 'rename-save', { newname: 'salute' }, place('c1'))).html;
    assert.ok(r.dbs[0].has('salute') && !r.dbs[0].has('greeting'));
    assert.match(words(html), /Renamed to salute/);
    html = (await p.panelAction('browser', 'del-key', {}, place('c1'))).html;
    assert.ok(!r.dbs[0].has('salute'));
    assert.match(words(html), /Deleted salute Choose a key/);
    // JSON is offered formatted.
    await p.panelAction('browser', 'search', { pattern: 'config:*', ktype: '' }, place('c1'));
    html = (await p.panelAction('browser', 'key:0', {}, place('c1'))).html;
    assert.match(words(html), /Format JSON/);
    html = (await p.panelAction('browser', 'str-pretty', { value: '{"a":1,"b":[1,2]}' }, place('c1'))).html;
    assert.match(html, /\{\n {2}&quot;a&quot;: 1,|\{\n {2}"a": 1,/);
    // Or read as a tree: the kit's JSON view, with its value as data.
    html = (await p.panelAction('browser', 'sview', { sview: 'tree' }, place('c1'))).html;
    assert.match(html, /<fp-json data-json="value" data-open="2" data-tools>/);
    assert.equal(typeof p.record.parts.json.value, 'object');
    assert.deepEqual(p.record.warnings, []);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('hashes, lists, sets, sorted sets and streams: changed a row at a time', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }]) });
  const at = (name) => p.panelAction('browser', 'search', { pattern: name, ktype: '' }, place('c1')).then(() => p.panelAction('browser', 'key:0', {}, place('c1')));
  const act = (a, v = {}) => p.panelAction('browser', a, v, place('c1')).then((x) => x.html);
  try {
    await p.renderPanel('browser', place('c1'));
    // Hash: a field changed, renamed (together), added, removed.
    let html = (await at('user:1')).html;
    assert.match(words(html), /Field Value name Ada email ada@example\.com/);
    await act('item-edit:0');
    await act('item-save', { ed_field: 'name', ed_value: 'Ada Lovelace' });
    assert.equal(r.dbs[0].get('user:1').m.get('name'), 'Ada Lovelace');
    await act('item-edit:0');
    await act('item-save', { ed_field: 'full_name', ed_value: 'Ada Lovelace' });
    assert.deepEqual([...r.dbs[0].get('user:1').m.keys()].sort(), ['email', 'full_name']);
    assert.ok(r.seen.includes('MULTI') && r.seen.includes('HDEL user:1 name'));
    await act('item-add', { add_field: 'city', add_value: 'London' });
    assert.equal(r.dbs[0].get('user:1').m.get('city'), 'London');
    await act('item-del:0');
    assert.equal(r.dbs[0].get('user:1').m.size, 2);
    // List: set by place, removed by place, pushed.
    html = (await at('queue:jobs')).html;
    assert.match(words(html), /0 one 1 two 2 three/);
    await act('item-edit:1');
    await act('item-save', { ed_value: 'TWO' });
    assert.deepEqual(r.dbs[0].get('queue:jobs').a, ['one', 'TWO', 'three']);
    await act('item-del:0');
    assert.deepEqual(r.dbs[0].get('queue:jobs').a, ['TWO', 'three']);
    await act('item-add', { add_value: 'zero', add_end: 'left' });
    assert.deepEqual(r.dbs[0].get('queue:jobs').a, ['zero', 'TWO', 'three']);
    // Set.
    await at('tags');
    html = await act('item-add', { add_value: 'red' });
    assert.match(words(html), /That member is already there/);
    await act('item-add', { add_value: 'blue' });
    assert.ok(r.dbs[0].get('tags').s.has('blue'));
    await act('item-del:0');
    assert.ok(!r.dbs[0].get('tags').s.has('red'));
    // Sorted set: a score changed, a member renamed (together).
    html = (await at('board')).html;
    assert.match(words(html), /0 7 grace 1 10 ada/);
    await act('item-edit:0');
    html = await act('item-save', { ed_score: 'lots', ed_value: 'grace' });
    assert.match(words(html), /The score is a number/);
    await act('item-save', { ed_score: '12', ed_value: 'grace' });
    assert.equal(r.dbs[0].get('board').z.get('grace'), 12);
    await act('item-edit:1');
    await act('item-save', { ed_score: '12', ed_value: 'hopper' });
    assert.ok(!r.dbs[0].get('board').z.has('grace') && r.dbs[0].get('board').z.get('hopper') === 12);
    // Stream: an entry added, one deleted.
    html = (await at('events')).html;
    assert.match(words(html), /1-0 event = signup user = 1/);
    await act('item-add', { add_value: 'event=login\nuser=2' });
    assert.equal(r.dbs[0].get('events').e.length, 2);
    await act('item-del:1');
    assert.deepEqual(r.dbs[0].get('events').e.map((x) => x.id).includes('1-0'), false);
    // The last member removed: the key is gone.
    await at('tags');
    await act('item-del:0');
    html = await act('item-del:0');
    assert.match(words(html), /That was the last one: tags is gone/);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('a new key of each type, with an expiry, all or nothing', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }]) });
  const act = (a, v = {}) => p.panelAction('browser', a, v, place('c1')).then((x) => x.html);
  try {
    await p.renderPanel('browser', place('c1'));
    let html = await act('new');
    assert.match(html, /<fp-dialog heading="New key in db0" open data-close="add-cancel" data-size="lg">/);
    html = await act('add-save', { n_name: 'tags', n_type: 'string', n_value: 'x', n_ttl: '' });
    assert.match(html, /<fp-dialog[^>]*>\s*<div class="fp-notice error">tags is already there/);
    html = await act('add-save', { n_name: 'session:9', n_type: 'hash', n_value: 'user=9\ncart=3', n_ttl: '600' });
    assert.deepEqual([...r.dbs[0].get('session:9').m], [['user', '9'], ['cart', '3']]);
    assert.ok(r.expires[0].has('session:9'));
    assert.match(words(html), /Added session:9 hash session:9 Size 2 fields/);
    assert.ok(!/<fp-dialog heading="New key/.test(html), 'the dialog is closed');
    await act('new');
    await act('add-type', { n_type: 'zset', n_name: 'top' });
    html = await act('add-save', { n_name: 'top', n_type: 'zset', n_value: '10 ada\nseven grace', n_ttl: '' });
    assert.match(seen(p, html), /Write each member as its score/);
    assert.ok(!r.dbs[0].has('top'));
    await act('add-save', { n_name: 'top', n_type: 'zset', n_value: '10 ada\n7 grace hopper', n_ttl: '' });
    assert.deepEqual([...r.dbs[0].get('top').z], [['ada', 10], ['grace hopper', 7]]);
    await act('new');
    await act('add-save', { n_name: 'jobs', n_type: 'list', n_value: 'a\nb', n_ttl: '' });
    assert.deepEqual(r.dbs[0].get('jobs').a, ['a', 'b']);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('the console: answers as redis-cli shows them; SELECT moves the tab; production asks before a change', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'live', host: '127.0.0.1', port: 6379, production: true }]) });
  const act = (a, v = {}) => p.panelAction('browser', a, v, place('c1')).then((x) => x.html);
  try {
    await p.renderPanel('browser', place('c1'));
    await act('view:console');
    let html = await act('run', { line: 'HGETALL user:1' });
    assert.match(seen(p, html), /db0> HGETALL user:1 .*unknown command/);
    // The kit's log: each command, then its answer; errors as errors.
    assert.match(html, /<fp-log data-log="console" data-tools/);
    assert.deepEqual(p.record.parts.logs.console.lines.map((l) => l.level ?? null), ['info', 'error']);
    html = await act('run', { line: 'LRANGE queue:jobs 0 -1' });
    assert.equal(p.record.parts.logs.console.lines.at(-1).text, '1) "one"\n2) "two"\n3) "three"');
    html = await act('run', { line: 'MONITOR' });
    assert.match(seen(p, html), /MONITOR holds the connection/);
    // A change on production: asked (FilePilot's dialog on the button), then run.
    html = await act('run', { line: 'SET greeting "hi all"' });
    assert.match(words(html), /SET greeting "hi all" changes data on live, a production connection/);
    assert.equal(r.dbs[0].get('greeting'), 'hello');
    assert.match(html, /data-action="run-production"[^>]*data-confirm="Run SET greeting/);
    html = await act('run-production');
    assert.equal(r.dbs[0].get('greeting'), 'hi all');
    assert.match(seen(p, html), /db0> SET greeting "hi all" OK/);
    html = await act('run', { line: 'SELECT 2' });
    assert.match(seen(p, html), /string other/);
    html = await act('run', { line: 'GET other' });
    assert.match(seen(p, html), /db2> GET other "x"/);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('read only: no change buttons, and the console sends nothing that changes data', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'replica', host: '127.0.0.1', port: 6379, readOnly: true }]) });
  try {
    await p.renderPanel('browser', place('c1'));
    await p.panelAction('browser', 'search', { pattern: 'user:1', ktype: '' }, place('c1'));
    const html = (await p.panelAction('browser', 'key:0', {}, place('c1'))).html;
    assert.ok(!/data-action="(del-key|rename|item-edit|item-del|ttl-save|new)"/.test(html));
    await p.panelAction('browser', 'view:console', {}, place('c1'));
    const out = (await p.panelAction('browser', 'run', { line: 'DEL user:1' }, place('c1'))).html;
    assert.match(seen(p, out), /read only/);
    assert.ok(r.dbs[0].has('user:1'));
    assert.ok(!r.seen.includes('DEL user:1'));
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('the server view: version, memory, clients, hit rate, keyspace, slow commands', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }]) });
  try {
    await p.renderPanel('browser', place('c1'));
    const html = (await p.panelAction('browser', 'view:server', {}, place('c1'))).html;
    const w = words(html);
    assert.match(w, /Redis 7\.2\.4 standalone · Linux/);
    assert.match(w, /1 days Up for/);
    assert.match(w, /1\.20M Memory used/);
    assert.match(w, /3 Clients connected/);
    // How often reads find their key: the kit's meter.
    assert.match(html, /<fp-meter value="90" max="100" unit="%" tone="ok">Reads that found their key \(hits\)<\/fp-meter>/);
    assert.match(w, /db0 157 1/);
    assert.match(w, /Slow commands \(1\) .* 15\.0 ms KEYS \*/);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

// ── Workflow blocks ──

test('blocks: run a command, delete the keys a pattern finds; production only when the workflow may', async () => {
  const r = await fakeRedis();
  const list = [{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }, { id: 'c2', name: 'live', host: '127.0.0.1', port: 6379, production: true }];
  const { p, net } = await plugin(r.port, { settings: saved(list) });
  try {
    let s = await p.runStep('command', { connection: 'local', database: '', command: 'INCR deploys' });
    assert.equal(s.values.redisResult, '(integer) 1');
    s = await p.runStep('command', { connection: 'local', command: 'GET greeting' });
    assert.equal(s.values.redisResult, 'hello');
    await assert.rejects(p.runStep('command', { connection: 'local', command: 'SUBSCRIBE x' }), /holds the connection/);
    await assert.rejects(p.runStep('command', { connection: 'nope', command: 'PING' }), /No connection named “nope”.*Saved: local, live/);
    await assert.rejects(p.runStep('command', { connection: 'live', command: 'FLUSHDB' }), /live is a production connection/);
    assert.equal(r.dbs[0].size > 0, true);
    s = await p.runStep('command', { connection: 'live', command: 'GET greeting' });
    assert.equal(s.values.redisResult, 'hello', 'reading production is fine');
    s = await p.runStep('delete', { connection: 'local', pattern: 'cache:page:*' });
    assert.equal(s.values.redisCount, '150');
    assert.match(s.message, /Deleted 150 keys matching cache:page:\* on local \(db0\)/);
    assert.ok(![...r.dbs[0].keys()].some((k) => k.startsWith('cache:page:')));
    await assert.rejects(p.runStep('delete', { connection: 'local', pattern: '*' }), /every key/);
    await assert.rejects(p.runStep('delete', { connection: 'live', pattern: 'user:*' }), /production/);
    s = await p.runStep('delete', { connection: 'live', pattern: 'user:*' }, { allowProduction: true });
    assert.equal(s.values.redisCount, '1');
    s = await p.runStep('command', { connection: 'local', database: '2', command: 'DBSIZE' });
    assert.equal(s.values.redisResult, '(integer) 1');
  } finally {
    net.closeAll();
    await r.stop();
  }
});

test('blocks: Stop ends deleting between batches', async () => {
  const r = await fakeRedis();
  const { p, net } = await plugin(r.port, { settings: saved([{ id: 'c1', name: 'local', host: '127.0.0.1', port: 6379 }]) });
  try {
    await assert.rejects(p.runStep('delete', { connection: 'local', pattern: 'cache:*' }, { stopAfter: 0 }), /Stopped after deleting 0 keys/);
    assert.equal([...r.dbs[0].keys()].filter((k) => k.startsWith('cache:')).length, 150);
  } finally {
    net.closeAll();
    await r.stop();
  }
});

// ── A real Redis (FP_REDIS=host:port, FP_REDIS_PASSWORD) ──

const live = process.env.FP_REDIS;
test('live: against a real Redis', { skip: !live && 'set FP_REDIS=host:port (and FP_REDIS_PASSWORD) to run' }, async () => {
  const [host, port] = String(live).split(':');
  const net = nodeNet({ to: (s) => ({ ...s, host, port: Number(port) }) });
  const p = await loadPlugin({ dir, net, settings: saved([{ id: 'live', name: 'docker', host, port: Number(port), hasPassword: !!process.env.FP_REDIS_PASSWORD }]), secrets: process.env.FP_REDIS_PASSWORD ? { 'pw-live': process.env.FP_REDIS_PASSWORD } : {}, globals: { TextEncoder, TextDecoder } });
  const act = (a, v = {}) => p.panelAction('browser', a, v, place('live')).then((x) => x.html);
  const ns = `fptest:${Date.now()}`;
  try {
    // Keys made with a block, in database 3 so nothing else is touched.
    await p.runStep('command', { connection: 'docker', database: '3', command: `HSET ${ns}:user name Ada city London` });
    await p.runStep('command', { connection: 'docker', database: '3', command: `RPUSH ${ns}:list a b c` });
    await p.runStep('command', { connection: 'docker', database: '3', command: `ZADD ${ns}:z 1 one 2 two` });
    await p.runStep('command', { connection: 'docker', database: '3', command: `XADD ${ns}:s * event signup` });
    await p.runStep('command', { connection: 'docker', database: '3', command: `SET ${ns}:bin "\\xff\\x00A"` });
    await p.renderPanel('browser', place('live'));
    await act('db', { db: '3', ktype: '' });
    let html = await act('search', { pattern: `${ns}:*`, ktype: '' });
    assert.match(words(html), /5 keys/);
    html = await act('search', { pattern: `${ns}:user`, ktype: '' });
    html = await act('key:0');
    assert.match(words(html), /hash .*Field Value (name Ada city London|city London name Ada)/);
    await act('item-add', { add_field: 'lang', add_value: 'héllo wörld' });
    let s = await p.runStep('command', { connection: 'docker', database: '3', command: `HGET ${ns}:user lang` });
    assert.equal(s.values.redisResult, 'héllo wörld');
    await act('search', { pattern: `${ns}:list`, ktype: '' });
    await act('key:0');
    await act('item-del:1');
    s = await p.runStep('command', { connection: 'docker', database: '3', command: `LRANGE ${ns}:list 0 -1` });
    assert.equal(s.values.redisResult, '1) "a"\n2) "c"');
    await act('search', { pattern: `${ns}:bin`, ktype: '' });
    html = await act('key:0');
    assert.match(words(html), /Not text/);
    assert.match(html, /&quot;\\xff\\x00A&quot;|"\\xff\\x00A"/);
    await act('ttl-save', { ttl: '120' });
    s = await p.runStep('command', { connection: 'docker', database: '3', command: `TTL ${ns}:bin` });
    assert.ok(Number(s.values.redisResult.replace('(integer) ', '')) > 100);
    html = await act('view:server');
    assert.match(words(html), /(Redis|Valkey) \d+\.\d+/);
    await act('view:console');
    html = await act('run', { line: `ZRANGE ${ns}:z 0 -1 WITHSCORES` });
    assert.match(p.record.parts.logs.console.lines.at(-1).text, /^1\) "one"\n2\) "1"/);
    // Large values come back whole (many reads of the connection).
    const big = 'x'.repeat(300000);
    await p.runStep('command', { connection: 'docker', database: '3', command: `SET ${ns}:big ${big}` });
    s = await p.runStep('command', { connection: 'docker', database: '3', command: `STRLEN ${ns}:big` });
    assert.equal(s.values.redisResult, '(integer) 300000');
    s = await p.runStep('delete', { connection: 'docker', database: '3', pattern: `${ns}:*` });
    assert.equal(s.values.redisCount, '6');
  } finally {
    net.closeAll();
  }
});
