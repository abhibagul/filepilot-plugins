// MongoDB explorer: run as FilePilot runs it, with an in-memory MongoDB standing in for FilePilotAPI.mongo
// (FilePilot 0.9.1): the side panel, the explorer tab (documents, editing, the table, aggregations, schema,
// indexes, validation), the right-click command and the workflow blocks. The parts that only read and write
// text (extended JSON, connection strings, the schema, code) are checked on their own first.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/mongodb/', import.meta.url);
const plain = (v) => JSON.parse(JSON.stringify(v));
const words = (html) =>
  String(html)
    .replace(/<style>[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => Promise.resolve(null);
  vm.runInNewContext(code, { module, atob, btoa, BigInt, FilePilotAPI: new Proxy({ mongo: {} }, { get: (t, k) => (k in t ? t[k] : noop) }) });
  return module.exports;
}
const H = await helpers();

// ── An in-memory MongoDB, answering as FilePilot's backend does (canonical extended JSON) ──
const oid = (n) => ({ $oid: String(n).padStart(24, '0') });
const int = (n) => ({ $numberInt: String(n) });
const dbl = (n) => ({ $numberDouble: String(n) });
const date = (iso) => ({ $date: { $numberLong: String(Date.parse(iso)) } });
const VALUE_KEYS = ['$oid', '$date', '$numberInt', '$numberLong', '$numberDouble', '$numberDecimal'];
const isValue = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && VALUE_KEYS.includes(Object.keys(v)[0]);
const num = (v) => (typeof v === 'number' ? v : Number(v.$numberInt ?? v.$numberLong ?? v.$numberDouble ?? v.$numberDecimal));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function matches(doc, filter = {}) {
  return Object.entries(filter).every(([k, cond]) => {
    const v = doc[k];
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !isValue(cond) && Object.keys(cond).every((x) => x.startsWith('$'))) {
      return Object.entries(cond).every(([op, arg]) => {
        if (op === '$exists') return (v !== undefined) === arg;
        if (op === '$in') return arg.some((x) => eq(x, v));
        if (op === '$gt') return v !== undefined && num(v) > num(arg);
        if (op === '$ne') return !eq(v, arg);
        throw new Error(`The test's MongoDB does not know ${op}`);
      });
    }
    return eq(v, cond);
  });
}

function fakeMongo() {
  const statuses = ['paid', 'paid', 'pending', 'refunded'];
  const orders = Array.from({ length: 60 }, (_, i) => ({
    _id: oid(i + 1),
    orderNo: `A-${10000 + i}`,
    status: statuses[i % 4],
    total: i % 3 ? dbl(19.5 + i) : int(100 + i),
    customer: { name: `Customer ${i}`, tier: i % 2 ? 'gold' : 'silver' },
    items: [{ sku: 'SKU-1', qty: int(1) }],
    createdAt: date(`2026-12-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`),
    ...(i % 5 === 0 ? { coupon: 'WINTER' } : {}),
  }));
  const data = { shop: { orders, customers: [{ _id: oid(900), name: 'Mira' }] }, analytics: { events: [] } };
  const indexes = [
    { v: int(2), key: { _id: int(1) }, name: '_id_' },
    { v: int(2), key: { status: int(1), createdAt: int(-1) }, name: 'status_1_createdAt_-1' },
    { v: int(2), key: { coupon: int(1) }, name: 'coupon_1', sparse: true },
  ];
  const usage = { _id_: 120, 'status_1_createdAt_-1': 40, coupon_1: 0 };
  const coll = (db, c) => (data[db][c] = data[db][c] || []);
  const setFields = (d, update) => {
    for (const [k, v] of Object.entries(update.$set || {})) d[k] = v;
    for (const k of Object.keys(update.$unset || {})) delete d[k];
  };
  const m = {
    data,
    indexes,
    validator: null,
    commands: [],
    async servers() {
      return [{ id: 'profile-prod-web', name: 'prod-web', production: true }];
    },
    async findConfigs() {
      return [{ path: '/var/www/shop/.env', text: 'APP_NAME=shop\nMONGODB_URI="mongodb://app:s3cret%21@127.0.0.1:27017/shop"\n' }];
    },
    async open(spec) {
      m.lastSpec = spec;
      return { handle: `h-${(m.opens = (m.opens || 0) + 1)}`, server: 'MongoDB 8.0.4', version: '8.0.4', topology: 'standalone', database: null, atlas: /mongodb\.net/.test(spec.uri || ''), tunnel: !!spec.via, readOnly: !!spec.readOnly, production: !!spec.production, name: 'x' };
    },
    async close() {},
    async databases() {
      return [
        { name: 'analytics', sizeOnDisk: 8192, empty: false },
        { name: 'shop', sizeOnDisk: 61_400_000, empty: false },
        { name: 'admin', sizeOnDisk: 40960, empty: false },
      ];
    },
    async collections(h, db) {
      return [...Object.keys(data[db] || {}).map((name) => ({ name, type: 'collection', options: name === 'orders' && m.validator ? { validator: m.validator, validationLevel: 'moderate', validationAction: 'warn' } : {} })), ...(db === 'shop' ? [{ name: 'order_totals', type: 'view', options: { viewOn: 'orders', pipeline: [] } }] : [])];
    },
    async find(h, db, c, filter = {}, o = {}) {
      let list = coll(db, c).filter((d) => matches(d, filter));
      if (o.sort) {
        const [[k, dir]] = Object.entries(o.sort);
        list = [...list].sort((a, b) => (JSON.stringify(a[k]) < JSON.stringify(b[k]) ? -1 : 1) * (num(dir) < 0 ? -1 : 1));
      }
      return plain(list.slice(o.skip || 0, (o.skip || 0) + (o.limit || 20)));
    },
    async count(h, db, c, filter = {}) {
      return coll(db, c).filter((d) => matches(d, filter)).length;
    },
    async aggregate(h, db, c, pipeline) {
      const [first] = pipeline;
      if (first && first.$collStats) return [{ storageStats: { storageSize: int(4_194_304), count: int(coll(db, c).length), avgObjSize: int(1300), nindexes: int(indexes.length), indexSizes: { _id_: int(16384), coupon_1: int(4096) } } }];
      if (first && first.$indexStats) return indexes.map((x) => ({ name: x.name, accesses: { ops: { $numberLong: String(usage[x.name]) }, since: date('2026-12-01T00:00:00Z') } }));
      let list = plain(coll(db, c));
      for (const s of pipeline) {
        if (s.$match) list = list.filter((d) => matches(d, s.$match));
        else if (s.$limit !== undefined) list = list.slice(0, num(s.$limit));
        else if (s.$sample) list = list.slice(0, num(s.$sample.size));
      }
      return list;
    },
    async insertOne(h, db, c, doc) {
      const d = { _id: oid(5000 + coll(db, c).length), ...doc };
      coll(db, c).push(d);
      return { insertedId: d._id };
    },
    async insertMany(h, db, c, docs) {
      for (const doc of docs) await m.insertOne(h, db, c, doc);
      return { insertedCount: docs.length };
    },
    async updateOne(h, db, c, filter, update) {
      const d = coll(db, c).find((x) => matches(x, filter));
      if (d) setFields(d, update);
      return { matched: d ? 1 : 0, modified: d ? 1 : 0, upsertedId: null };
    },
    async updateMany(h, db, c, filter, update) {
      const list = coll(db, c).filter((x) => matches(x, filter));
      for (const d of list) setFields(d, update);
      return { matched: list.length, modified: list.length, upsertedId: null };
    },
    async replaceOne(h, db, c, filter, doc) {
      const list = coll(db, c);
      const i = list.findIndex((x) => matches(x, filter));
      if (i >= 0) list[i] = doc;
      return { matched: i >= 0 ? 1 : 0, modified: i >= 0 ? 1 : 0, upsertedId: null };
    },
    async deleteOne(h, db, c, filter) {
      const list = coll(db, c);
      const i = list.findIndex((x) => matches(x, filter));
      if (i >= 0) list.splice(i, 1);
      return { deleted: i >= 0 ? 1 : 0 };
    },
    async deleteMany(h, db, c, filter) {
      const before = coll(db, c).length;
      data[db][c] = coll(db, c).filter((x) => !matches(x, filter));
      return { deleted: before - data[db][c].length };
    },
    async command(h, db, cmd) {
      m.commands.push(plain(cmd));
      const name = Object.keys(cmd)[0];
      if (name === 'listIndexes') return { cursor: { firstBatch: indexes }, ok: dbl(1) };
      if (name === 'collMod') {
        if (cmd.index) indexes.find((x) => x.name === cmd.index.name).hidden = cmd.index.hidden;
        if (cmd.validator) m.validator = cmd.validator;
        return { ok: dbl(1) };
      }
      if (name === 'createIndexes') {
        indexes.push(...cmd.indexes.map((x) => ({ v: int(2), ...x })));
        return { ok: dbl(1) };
      }
      if (name === 'dropIndexes') {
        indexes.splice(indexes.findIndex((x) => x.name === cmd.index), 1);
        return { ok: dbl(1) };
      }
      if (name === 'create') {
        coll(db, cmd.create);
        return { ok: dbl(1) };
      }
      return { ok: dbl(1) };
    },
    async snapshot(h, o) {
      return { file: `20261225-1200--${o.label}.mongo.gz`, path: 'C:/fp/x.mongo.gz', size: 10, made: 1798200000, label: o.label };
    },
    async snapshots() {
      return [];
    },
    async export(h, db, c, o) {
      return { path: `C:/Users/me/${o.name}.${o.format}`, documents: 15 };
    },
    async import() {
      return { path: 'C:/Users/me/orders.json', documents: 3, failed: 0, errors: [] };
    },
    async backup(h, db) {
      return { path: `C:/Users/me/${db}.mongo.gz`, collections: 2, views: 1, documents: 61, indexes: 2, notes: [] };
    },
    async step(kind, handle, o) {
      return { collections: 2, views: 0, documents: 61, indexes: 2, notes: [], path: o.to, backup: { file: 'b' } };
    },
  };
  return m;
}

/** The plugin with a saved connection (or none), and the test's MongoDB. */
async function setup({ conns = [{ id: 'c1', name: 'shop-cluster', uri: 'mongodb+srv://shop@cluster0.x1y2z.mongodb.net/', hasPassword: true }], mongo = fakeMongo(), extra = {} } = {}) {
  const p = await loadPlugin({ dir, mongo, settings: { connections: JSON.stringify(conns) }, globals: { atob, btoa, BigInt }, connections: [{ id: 'p1', name: 'prod-web', protocol: 'sftp', production: true }], ...extra });
  return { p, mongo };
}
const tabPlace = (conn = 'c1', state = {}) => ({ state: { conn, ...state } });
const act = (p, action, values = {}, place = tabPlace()) => p.panelAction('explorer', action, values, place).then((r) => r.html);
const mongoCalls = (p, call) => p.record.mongo.filter((x) => x.call === call).map((x) => x.args);

test('extended JSON: typed in mongosh syntax, shown and read back with every type; the update that only applies to a document unchanged', () => {
  const d = H.parseShell(`{ _id: ObjectId('6768f1c2a91e4b0d3c8e21a3'), n: 418, x: 418.0, big: 5000000000, l: NumberLong('7'), price: NumberDecimal('9.99'),
    at: ISODate('2026-12-24T18:02:11Z'), u: UUID('123e4567-e89b-12d3-a456-426614174000'), r: /ab+c/i, 'odd key': [1, 'two', null, true], // a comment
  }`);
  assert.deepEqual(plain(d.n), { $numberInt: '418' });
  assert.deepEqual(plain(d.x), { $numberDouble: '418' });
  assert.deepEqual(plain(d.big), { $numberLong: '5000000000' });
  assert.deepEqual(plain(d.at), { $date: { $numberLong: '1798135331000' } });
  assert.equal(H.typeOf(d.u), 'UUID');
  assert.equal(H.show(d._id), "ObjectId('6768f1c2a91e4b0d3c8e21a3')");
  assert.equal(H.show(d.at), '2026-12-24T18:02:11.000+00:00');
  assert.deepEqual(plain(H.parseShell(H.shellOf(d))), plain(d), 'shown and read back: the same types');
  assert.match(H.shellOf(d), /x: 418\.0,/);
  assert.throws(() => H.parseShell('{ a: 1 b: 2 }'), /Expected , or } \(line 1, column 8\)/);
  assert.throws(() => H.parseShell("{ a: ObjectId('zz') }"), /Not an ObjectId/);
  assert.deepEqual(plain(H.parseQuery('')), {});
  assert.throws(() => H.parseQuery('[1]'), /must be an object/);

  // An edit: changed, removed and added fields; the filter holds their old values (or that a new one is missing).
  const before = { _id: oid(1), status: 'paid', coupon: 'X', total: int(5) };
  const u = H.updateFor(before, { _id: oid(1), status: 'refunded', total: int(5), note: 'late' });
  assert.deepEqual(plain(u.filter), { _id: oid(1), status: 'paid', coupon: 'X', note: { $exists: false } });
  assert.deepEqual(plain(u.update), { $set: { status: 'refunded', note: 'late' }, $unset: { coupon: '' } });
  assert.equal(H.updateFor(before, { ...before }), null);
  assert.throws(() => H.updateFor(before, { ...before, _id: oid(2) }), /_id of a document cannot change/);
  // Values as the inline editor types them.
  assert.deepEqual(plain(H.valueAs('Int32', '12')), { $numberInt: '12' });
  assert.deepEqual(plain(H.valueAs('Date', '2026-01-01')), { $date: { $numberLong: '1767225600000' } });
  assert.throws(() => H.valueAs('Int32', '1.5'), /Not an Int32/);
  assert.equal(H.cellText({ a: 1, b: 2 }), '{} 2 fields');
  assert.equal(H.cellText([1]), '[] 1 element');
});

test('connection strings: the password taken out (to the keychain), the parts read; addresses in sites’ settings files', () => {
  assert.deepEqual(plain(H.splitUri('mongodb+srv://shop:p%40ss@cluster0.x1y2z.mongodb.net/shop?retryWrites=true')), { uri: 'mongodb+srv://shop@cluster0.x1y2z.mongodb.net/shop?retryWrites=true', password: 'p@ss' });
  assert.deepEqual(plain(H.splitUri('mongodb://127.0.0.1:27017')), { uri: 'mongodb://127.0.0.1:27017' });
  const parts = H.uriParts('mongodb+srv://shop@cluster0.x1y2z.mongodb.net/shop?authSource=admin');
  assert.deepEqual(plain(parts), { srv: true, user: 'shop', hosts: ['cluster0.x1y2z.mongodb.net'], database: 'shop', params: { authSource: 'admin' }, atlas: true });
  assert.equal(H.defaultName({ uri: 'mongodb+srv://u@cluster0.x1y2z.mongodb.net/' }), 'cluster0');
  assert.deepEqual(plain(H.specOf({ id: 'c1', uri: 'mongodb://h', hasPassword: true, via: 'p1', readOnly: true })), { uri: 'mongodb://h', secret: 'pw-c1', via: 'p1', readOnly: true });
  assert.deepEqual(plain(H.findUris('DB=x\nMONGODB_URI="mongodb://a:b@127.0.0.1/shop" # live\nexport MONGO_URL=mongodb+srv://u@c.mongodb.net\n  "url": "mongodb://h:27017/x",\n')), [
    { key: 'MONGODB_URI', uri: 'mongodb://a:b@127.0.0.1/shop' },
    { key: 'MONGO_URL', uri: 'mongodb+srv://u@c.mongodb.net' },
    { key: 'url', uri: 'mongodb://h:27017/x' },
  ]);
  assert.ok(H.isLocalHost('127.0.0.1:27017') && H.isLocalHost('localhost') && !H.isLocalHost('db.example.com'));
});

test('schema of a sample, validation rules from it, and a pipeline as mongosh, Node.js and Python', () => {
  const docs = [0, 1, 2, 3, 4, 5].map((i) => ({ _id: oid(i), status: i % 2 ? 'paid' : 'pending', total: i % 3 ? dbl(i * 10.5) : int(i), customer: { name: `n${i}` }, ...(i < 2 ? { coupon: 'X' } : {}) }));
  const f = H.analyze(docs);
  const byPath = Object.fromEntries(f.map((x) => [x.path, x]));
  assert.deepEqual(plain(byPath.total.types.map((t) => t[0])), ['Double', 'Int32']);
  assert.equal(Math.round(byPath.coupon.missing * 100), 67);
  assert.deepEqual(plain(byPath.status.values.map((v) => v[0]).sort()), ['paid', 'pending']);
  assert.equal(byPath['customer.name'].depth, 1);
  const rules = H.jsonSchemaOf(f).$jsonSchema;
  assert.deepEqual(plain(rules.required), ['status', 'total', 'customer']);
  assert.deepEqual(plain(rules.properties.status), { bsonType: 'string', enum: ['pending', 'paid'] });
  assert.deepEqual(plain(rules.properties.total.bsonType), ['double', 'int']);
  const pipeline = [H.parseShell('{ $match: { status: "paid", _id: ObjectId("6768f1c2a91e4b0d3c8e21a3") } }'), H.parseShell('{ $limit: 5 }')];
  assert.match(H.codeOf('shell', 'shop', 'orders', { pipeline }), /^use\("shop"\);\ndb\.orders\.aggregate\(\[/);
  assert.match(H.codeOf('node', 'shop', 'orders', { pipeline }), /import \{ MongoClient, ObjectId \} from 'mongodb';[\s\S]*new ObjectId\('6768f1c2a91e4b0d3c8e21a3'\)/);
  assert.match(H.codeOf('python', 'shop', 'orders', { pipeline }), /from bson import ObjectId[\s\S]*"\$limit": 5/);
  assert.match(H.codeOf('python', 'shop', 'my orders', { filter: { a: 1 }, sort: { createdAt: -1 }, limit: 5 }), /client\["shop"\]\["my orders"\]\.find\([\s\S]*\.sort\(\[\("createdAt", -1\)\]\)\.limit\(5\)/);
  // A stage typed as the operator's value, or whole.
  assert.deepEqual(plain(H.stageOf({ op: '$limit', body: '5' })), { $limit: { $numberInt: '5' } });
  assert.deepEqual(plain(H.stageOf({ op: '$match', body: '{ $match: { a: 1 } }' })), { $match: { a: { $numberInt: '1' } } });
  assert.match(H.fileName('{database}-{date}.mongo.gz', { database: 'shop' }), /^shop-\d{4}-\d\d-\d\d\.mongo\.gz$/);
});

test('an older FilePilot: the panel says MongoDB explorer needs 0.9.1', async () => {
  const p = await loadPlugin({ dir, globals: { atob, btoa, BigInt } });
  assert.match(words(await p.renderPanel('mongodb')), /needs FilePilot 0\.9\.1 or later/);
});

test('the side panel: a new connection from an Atlas string (its password to the keychain), tested, saved and opened', async () => {
  const { p, mongo } = await setup({ conns: [] });
  assert.match(words(await p.renderPanel('mongodb')), /No connections yet/);
  await p.panelAction('mongodb', 'add', {}, {});
  const form = await p.renderPanel('mongodb');
  assert.match(words(form), /New connection Connection string Host and port/);
  const values = { how: 'uri', uri: 'mongodb+srv://shop:p%40ss@cluster0.x1y2z.mongodb.net/shop', label: '', color: '#00ED64', production: true, readOnly: false, password: '' };
  const tested = (await p.panelAction('mongodb', 'form-test', values, {})).html;
  assert.match(words(tested), /Connected: MongoDB 8\.0\.4 · standalone · 3 databases you can open/);
  assert.deepEqual(plain(mongo.lastSpec), { uri: 'mongodb+srv://shop@cluster0.x1y2z.mongodb.net/shop', password: 'p@ss', production: true });
  await p.panelAction('mongodb', 'form-save', values, {});
  const saved = JSON.parse(p.record.settings.connections);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].uri, 'mongodb+srv://shop@cluster0.x1y2z.mongodb.net/shop', 'no password in the settings');
  assert.equal(saved[0].name, 'cluster0');
  assert.equal(p.record.secrets[`pw-${saved[0].id}`], 'p@ss');
  assert.deepEqual(plain(p.record.tabs.at(-1)), { panelId: 'explorer', title: 'cluster0', state: { conn: saved[0].id }, folder: null });
  const list = words(await p.renderPanel('mongodb'));
  assert.match(list, /Saved connections cluster0 Atlas · production/);
  // Atlas is never reached through SSH.
  await p.panelAction('mongodb', 'add', {}, {});
  await p.panelAction('mongodb', 'form-save', { ...values, via: 'p1' }, {});
  assert.match(words(await p.renderPanel('mongodb')), /Atlas \(mongodb\+srv:\/\/\) is reached directly/);
});

test('a password typed, then Test, then Save: kept, though the box is drawn empty again after Test', async () => {
  const { p, mongo } = await setup({ conns: [] });
  await p.panelAction('mongodb', 'add', {}, {});
  const values = { how: 'host', host: 'db.example.com', port: '27017', user: 'app', authSource: 'admin', label: 'shop db', tls: '', color: '', production: false, readOnly: false, password: 's3cret' };
  const tested = (await p.panelAction('mongodb', 'form-test', values, {})).html;
  assert.equal(mongo.lastSpec.password, 's3cret');
  // As FilePilot draws it again: the box empty (the password is never put in the page), saying it is kept.
  assert.match(tested, /name="password" value="" placeholder="As typed \(type again to change\)"/);
  assert.ok(!tested.includes('s3cret'));
  await p.panelAction('mongodb', 'form-save', { ...values, password: '' }, {});
  const saved = JSON.parse(p.record.settings.connections);
  assert.equal(p.record.secrets[`pw-${saved[0].id}`], 's3cret');
  assert.ok(!p.record.settings.connections.includes('s3cret'), 'not in the settings');
});

test('the server in front: its sites’ MongoDB found in their .env and opened through its SSH connection', async () => {
  const { p } = await setup({ conns: [] });
  const place = { server: 'prod-web', production: true };
  assert.match(words(await p.renderPanel('mongodb', place)), /On this server · prod-web Find the MongoDB/);
  const html = (await p.panelAction('mongodb', 'scan', {}, place)).html;
  assert.match(words(html), /MONGODB_URI in \/var\/www\/shop\/\.env mongodb:\/\/app@127\.0\.0\.1:27017\/shop Open/);
  await p.panelAction('mongodb', 'found-open:0', {}, place);
  const [e] = JSON.parse(p.record.settings.connections);
  assert.deepEqual([e.uri, e.via, e.production, e.name], ['mongodb://app@127.0.0.1:27017/shop', 'profile-prod-web', true, 'shop (prod-web)']);
  assert.equal(p.record.secrets[`pw-${e.id}`], 's3cret!');
});

test('the explorer: databases and collections, a collection’s documents with their types, a filter, pages', async () => {
  const { p } = await setup();
  let html = await p.renderPanel('explorer', tabPlace());
  assert.match(words(html), /shop-cluster Atlas · 8\.0\.4 .*Databases .*analytics .*shop .*admin/);
  html = await act(p, 'node:1');
  assert.match(words(html), /shop .*customers 1 .*orders 60 .*order_totals view/);
  // Collections before views, by name: customers, orders, order_totals.
  html = await act(p, 'open:1#1');
  const w = words(html);
  assert.match(w, /shop-cluster › shop › orders Storage size 4\.0 MB Documents 60 Avg\. size 1 KB Indexes 3/);
  assert.match(w, /Documents 60 Aggregations Schema Indexes 3 Validation/);
  assert.match(w, /1 – 20 of 60/);
  assert.match(w, /_id : ObjectId\('000000000000000000000001'\) orderNo : 'A-10000' status : 'paid' total : 100 customer : Object items : Array \(1\) createdAt : 2026-12-01T10:00:00\.000\+00:00 coupon : 'WINTER'/);
  // Fold open a nested document.
  html = await act(p, 'fold:0:customer');
  assert.match(words(html), /customer : Object name : 'Customer 0' tier : 'silver'/);
  // A filter in mongosh syntax; its count; the next page.
  html = await act(p, 'find', { filter: "{ status: 'pending' }", sort: '', project: '' });
  assert.deepEqual(plain(mongoCalls(p, 'find').at(-1).slice(1, 4)), ['shop', 'orders', { status: 'pending' }]);
  assert.match(words(html), /1 – 15 of 15/);
  html = await act(p, 'find', { filter: '{ status: ' });
  assert.match(words(html), /The filter: The text ends too soon: a value is missing \(line 1, column 10\)/);
  await act(p, 'reset');
  await act(p, 'page:next');
  assert.equal(mongoCalls(p, 'find').at(-1)[4].skip, 20);
});

test('editing a document in place: changed, added and removed fields, backed up first; refused when it changed meanwhile', async () => {
  const { p, mongo } = await setup();
  await act(p, 'node:1');
  await act(p, 'open:1#1');
  let html = await act(p, 'edit:1');
  assert.match(html, /<div class="erow ">/);
  // The fields: _id, orderNo, status, total, customer, items, createdAt (index 2 is status).
  assert.match(html, /name="ev_2" value="paid"/);
  html = await act(p, 'efield-add:6', { ev_2: 'refunded' });
  assert.match(html, /class="erow chg"/, 'status marked changed');
  assert.match(html, /class="erow add"/);
  html = await act(p, 'efield-rem:3', { ek_7: 'refundReason', ev_7: 'Damaged', et_7: 'String' });
  assert.match(html, /class="erow rem"/);
  assert.match(words(html), /Document modified\./);
  await act(p, 'edit-save:1', {});
  const [snap] = mongoCalls(p, 'snapshot');
  assert.deepEqual(plain(snap[1]), { name: 'c1-shop', db: 'shop', label: 'before an edit of orders', collections: ['orders'], filter: { _id: oid(2) } });
  const [up] = mongoCalls(p, 'updateOne');
  assert.deepEqual(plain(up.slice(1)), ['shop', 'orders', { _id: oid(2), status: 'paid', total: dbl(20.5), refundReason: { $exists: false } }, { $set: { status: 'refunded', refundReason: 'Damaged' }, $unset: { total: '' } }]);
  const saved = mongo.data.shop.orders[1];
  assert.equal(saved.status, 'refunded');
  assert.equal(saved.total, undefined);
  assert.match(words(await p.renderPanel('explorer', tabPlace())), /Saved: 3 fields changed/);

  // Someone else changes it while it is open: nothing saved, said so.
  await act(p, 'edit:2');
  mongo.data.shop.orders[2].status = 'paid-elsewhere';
  html = await act(p, 'edit-save:2', { ev_2: 'refunded' });
  assert.match(words(html), /This document changed since it was shown/);
  assert.equal(mongo.data.shop.orders[2].status, 'paid-elsewhere');
  // A value its type refuses.
  html = await act(p, 'edit-save:2', { ev_3: '1.5', et_3: 'Int32' });
  assert.match(words(html), /total: Not an Int32: 1\.5/);
});

test('insert, clone, remove, and update or delete everything a filter finds (backed up first)', async () => {
  const { p, mongo } = await setup();
  await act(p, 'node:1');
  await act(p, 'open:1#1');
  await act(p, 'insert');
  let html = await act(p, 'insert-save', { insert: "[{ orderNo: 'B-1', status: 'paid' }, { orderNo: 'B-2', status: 'paid' }]" });
  assert.equal(mongoCalls(p, 'insertMany').length, 1);
  assert.match(words(html), /Inserted 2 documents/);
  html = await act(p, 'clone:0');
  assert.match(html, /<textarea name="insert"[^>]*>\{\n {2}orderNo: &quot;A-10000&quot;/);
  await act(p, 'insert-cancel');
  await act(p, 'delete:0');
  assert.deepEqual(plain(mongoCalls(p, 'deleteOne').at(-1).slice(1)), ['shop', 'orders', { _id: oid(1) }]);
  assert.equal(mongoCalls(p, 'snapshot').at(-1)[1].label, 'before removing a document of orders');

  await act(p, 'find', { filter: "{ status: 'refunded' }" });
  html = await act(p, 'bulk:delete');
  assert.match(words(html), /Delete the documents that match the filter Filter: \{ status: 'refunded' \} · 15 documents/);
  html = await act(p, 'bulk-run');
  assert.deepEqual(plain(mongoCalls(p, 'snapshot').at(-1)[1].filter), { status: 'refunded' });
  assert.deepEqual(plain(mongoCalls(p, 'deleteMany').at(-1).slice(3)), [{ status: 'refunded' }]);
  assert.equal(mongo.data.shop.orders.filter((d) => d.status === 'refunded').length, 0);
  await act(p, 'find', { filter: "{ status: 'pending' }" });
  await act(p, 'bulk:update');
  html = await act(p, 'bulk-run', { bulkupdate: '{ status: "x" }' });
  assert.match(words(html), /An update needs operators/);
  await act(p, 'bulk-run', { bulkupdate: '{ $set: { status: "late" } }' });
  assert.equal(mongo.data.shop.orders.filter((d) => d.status === 'late').length, 15);
});

test('the table view: FilePilot’s spreadsheet; plain values change in place, by their type', async () => {
  const { p } = await setup();
  await act(p, 'node:1');
  await act(p, 'open:1#1');
  await act(p, 'mode:table');
  const g = p.record.grids.docs;
  assert.deepEqual(plain(g.columns.map((c) => [c.name, c.type, c.readOnly])), [
    ['_id', 'text', true],
    ['orderNo', 'text', false],
    ['status', 'text', false],
    ['total', 'text', true],
    ['customer', 'text', true],
    ['items', 'text', true],
    ['createdAt', 'datetime', false],
    ['coupon', 'text', false],
  ]);
  assert.deepEqual(plain(g.rows[0].slice(0, 6)), ['000000000000000000000001', 'A-10000', 'paid', '100', '{} 2 fields', '[] 1 element']);
  await act(p, 'grid-save', { grid: 'docs', changes: JSON.stringify({ updates: [{ row: 0, values: { status: 'late', createdAt: '2026-12-31T00:00:00Z' } }], inserts: [], deletes: [1] }) });
  const [up] = mongoCalls(p, 'updateOne');
  assert.deepEqual(plain(up[4]), { $set: { status: 'late', createdAt: { $date: { $numberLong: '1798675200000' } } } });
  assert.deepEqual(plain(mongoCalls(p, 'snapshot').at(-1)[1].filter), { _id: { $in: [oid(1), oid(2)] } });
  assert.equal(mongoCalls(p, 'deleteOne').length, 1);
  await act(p, 'grid-sort', { name: 'orderNo', dir: 'desc' });
  assert.deepEqual(plain(mongoCalls(p, 'find').at(-1)[4].sort), { orderNo: { $numberInt: '-1' } });
});

test('aggregations: stages with their output, run, export to language, save (My queries), a view', async () => {
  const { p } = await setup();
  await act(p, 'node:1');
  await act(p, 'open:1#1');
  let html = await act(p, 'view:agg');
  assert.match(words(html), /Stage 1 .*\$match/);
  await act(p, 'agg-add', { stage_0: "{ status: 'paid' }" });
  await act(p, 'agg-op:1', { op_1: '$limit' });
  html = await act(p, 'agg-run', { stage_1: '2', pipeline_name: 'paid_orders' });
  const runs = mongoCalls(p, 'aggregate').filter((a) => !('$collStats' in a[3][0]));
  assert.deepEqual(plain(runs[0][3]), [{ $match: { status: 'paid' } }, { $limit: { $numberInt: '2' } }]);
  assert.match(words(html), /Result 2 documents/);
  assert.match(words(html), /Output after \$match stage \(sample of 3 documents\)/);
  html = await act(p, 'agg-code:python');
  assert.match(html, /client\[&quot;shop&quot;\]\[&quot;orders&quot;\]\.aggregate/);
  await act(p, 'agg-save');
  const savedPipes = JSON.parse(p.record.settings['pipelines:c1']);
  assert.deepEqual(plain(savedPipes[0].stages.map((s) => s.op)), ['$match', '$limit']);
  assert.match(words(await p.renderPanel('mongodb')), /My queries paid_orders shop-cluster · shop\.orders/);
  html = await act(p, 'agg-on:1');
  assert.match(html, /<s>\$limit<\/s>/);
  await act(p, 'agg-view');
  assert.deepEqual(plain(p.record.mongo.filter((x) => x.call === 'command').at(-1).args[2]), { create: 'paid_orders', viewOn: 'orders', pipeline: [{ $match: { status: 'paid' } }] });
  // A stage that does not read: said with its stage.
  html = await act(p, 'agg-run', { stage_0: '{ status: ' });
  assert.match(words(html), /Stage 1 \(\$match\): The text ends too soon/);
});

test('schema, indexes (usage, hide, create, drop) and validation rules made from the schema', async () => {
  const { p, mongo } = await setup();
  await act(p, 'node:1');
  await act(p, 'open:1#1');
  let html = await act(p, 'view:schema');
  assert.match(words(html), /See what the documents hold/);
  html = await act(p, 'analyze', { filter: '' });
  assert.deepEqual(plain(mongoCalls(p, 'aggregate').at(-1)[3]), [{ $match: {} }, { $sample: { size: 1000 } }]);
  assert.match(words(html), /based on a sample of 60 documents/);
  assert.match(words(html), /total Double 67% Int32 33% 0–25 25–50/);
  html = await act(p, 'schema-rules');
  assert.match(words(html), /Made from the sample/);
  await act(p, 'val-save', { validator: (html.match(/<textarea name="validator"[^>]*>([\s\S]*?)<\/textarea>/) || [])[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), vlevel: 'moderate', vaction: 'warn' });
  const mod = mongo.commands.filter((c) => c.collMod).at(-1);
  assert.equal(mod.validationLevel, 'moderate');
  assert.ok(mod.validator.$jsonSchema.properties.status);

  html = await act(p, 'view:indexes');
  const w = words(html);
  assert.match(w, /status_1_createdAt_-1 status 1 createdAt -1 Regular 40 since Dec 1 Compound/);
  assert.match(w, /coupon_1 coupon 1 Regular 4 KB 0 since Dec 1 Sparse/);
  assert.match(w, /coupon_1 wasn't used since the server started\. It takes space and adds work to every write/);
  html = await act(p, 'ix-hide:coupon_1');
  assert.deepEqual(plain(mongo.commands.filter((c) => c.collMod).at(-1)), { collMod: 'orders', index: { name: 'coupon_1', hidden: true } });
  assert.match(words(html), /Hidden/);
  await act(p, 'ix-new');
  html = await act(p, 'ix-create', { ix_keys: '{ createdAt: -1 }', ix_ttl: '3600', ix_name: '', ix_unique: false, ix_sparse: false });
  assert.deepEqual(plain(mongo.commands.filter((c) => c.createIndexes).at(-1)), { createIndexes: 'orders', indexes: [{ key: { createdAt: { $numberInt: '-1' } }, name: 'createdAt_-1', expireAfterSeconds: { $numberInt: '3600' } }] });
  assert.match(words(html), /Made the index createdAt_-1/);
  await act(p, 'ix-drop:createdAt_-1');
  assert.deepEqual(plain(mongo.commands.filter((c) => c.dropIndexes).at(-1)), { dropIndexes: 'orders', index: 'createdAt_-1' });
});

test('read only and production connections: nothing to change offered; changes asked first', async () => {
  const { p } = await setup({ conns: [{ id: 'c1', name: 'reports', uri: 'mongodb://h/', readOnly: true }] });
  await act(p, 'node:1');
  let html = await act(p, 'open:1#1');
  assert.doesNotMatch(html, /data-action="edit:|data-action="insert"|data-action="bulk:delete"|ix-new/);
  assert.match(html, /data-action="view-json:0"/);
  assert.match(words(html), /Read only/);
  const { p: q } = await setup({ conns: [{ id: 'c2', name: 'live', uri: 'mongodb://h/', production: true }] });
  await act(q, 'node:1', {}, tabPlace('c2'));
  html = await act(q, 'open:1#1', {}, tabPlace('c2'));
  assert.match(html, /data-confirm="Remove this document\? This connection is marked as production\./);
  html = await act(q, 'edit:0', {}, tabPlace('c2'));
  assert.match(html, /data-confirm="Save these changes\? This connection is marked as production\./);
});

test('workflow blocks: back up and export into the folder given, restore, copy, check stops, commands on production only when allowed', async () => {
  const { p, mongo } = await setup({ extra: { files: { '/backups/old.mongo.gz': 'x' } } });
  let r = await p.runStep('backup', { connection: 'shop-cluster', database: 'shop', folder: p.place('/backups') });
  assert.match(r.message, /Backed up shop on shop-cluster: 2 collections, 61 documents → shop-\d{4}-\d\d-\d\d\.mongo\.gz/);
  assert.match(p.record.mongoSteps[0].to, /^\/backups\/shop-\d{4}-\d\d-\d\d\.mongo\.gz$/);
  r = await p.runStep('export', { connection: 'shop-cluster', database: 'shop', collection: 'orders', filter: "{ status: 'paid' }", format: 'csv', folder: p.place('/backups'), name: '{collection}.csv' });
  assert.deepEqual(plain(p.record.mongoSteps.at(-1)), { kind: 'export', handle: 'h-1', db: 'shop', collection: 'orders', to: '/backups/orders.csv', format: 'csv', filter: { status: 'paid' } });
  r = await p.runStep('restore', { connection: 'shop-cluster', database: 'shop', file: p.place('/backups/old.mongo.gz') });
  assert.equal(p.record.mongoSteps.at(-1).backupName, 'c1-shop');
  r = await p.runStep('check', { connection: 'shop-cluster', database: 'shop', collection: 'orders', filter: "{ status: 'pending' }", when: 'more', number: '10' });
  assert.equal(r.outcome.status, 'error');
  assert.match(r.message, /Stopped: 15 documents of shop\.orders \(shop-cluster\) match, more than 10/);
  r = await p.runStep('check', { connection: 'shop-cluster', database: 'shop', collection: 'orders', filter: "{ status: 'pending' }", when: 'none' }, { testRun: true });
  assert.notEqual(r.outcome.status, 'error');
  r = await p.runStep('command', { connection: 'shop-cluster', database: 'shop', command: '{ dbStats: 1 }' });
  assert.match(r.message, /Ran dbStats on shop \(shop-cluster\): ok 1/);
  assert.equal(mongo.commands.at(-1).dbStats.$numberInt, '1');
  await assert.rejects(p.runStep('backup', { connection: 'nope', database: 'shop', folder: p.place('/backups') }), /No connection named “nope”.*Saved: shop-cluster/);

  const { p: live } = await setup({ conns: [{ id: 'c9', name: 'live', uri: 'mongodb://h/', production: true }] });
  await assert.rejects(live.runStep('command', { connection: 'live', database: 'shop', command: '{ compact: "orders" }' }), /marked as production: this workflow may not change production/);
  r = await live.runStep('command', { connection: 'live', database: 'shop', command: '{ compact: "orders" }' }, { allowProduction: true });
  assert.match(r.message, /Ran compact/);
});

test('right-click a site’s .env: its MongoDB opened, through the server’s SSH connection when it listens there', async () => {
  const { p } = await setup({ conns: [], extra: { files: { '/var/www/shop/.env': 'APP=shop\nMONGODB_URI=mongodb://app:pw@127.0.0.1:27017/shop\n' } } });
  const r = await p.runCommand('open-site-mongo', ['/var/www/shop/.env'], { server: 'prod-web' });
  assert.match(r.message || '', /Opened MONGODB_URI of \.env/);
  const [e] = JSON.parse(p.record.settings.connections);
  assert.deepEqual([e.uri, e.via], ['mongodb://app@127.0.0.1:27017/shop', 'profile-prod-web']);
  assert.equal(p.record.tabs.at(-1).panelId, 'explorer');
});
