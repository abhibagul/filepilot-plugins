// Database explorer: the helpers (site settings, serialized values, SQL),
// and the plugin run as FilePilot runs it against a pretend database.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/database/', import.meta.url);

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => {};
  vm.runInNewContext(code, { module, FilePilotAPI: new Proxy({}, { get: () => noop }), TextEncoder, TextDecoder });
  return module.exports;
}
const H = await helpers();
const plain = (v) => JSON.parse(JSON.stringify(v));

test('reads the database of wp-config.php, .env and Joomla', () => {
  const wp = `<?php
define( 'DB_NAME', 'shop_wp' );
define('DB_USER', "shop");
define( 'DB_PASSWORD', 'p\\'a"ss$x' );
define( 'DB_HOST', 'localhost:3307' );
$table_prefix = 'wpx_';`;
  assert.deepEqual(plain(H.parseWpConfig(wp)), { kind: 'WordPress', engine: 'mysql', database: 'shop_wp', user: 'shop', password: `p'a"ss$x`, host: 'localhost', port: 3307, socket: null, prefix: 'wpx_' });
  assert.equal(H.parseWpConfig("define('DB_HOST', 'localhost:/var/run/mysqld/mysqld.sock'); define('DB_NAME','a');").socket, '/var/run/mysqld/mysqld.sock');
  assert.equal(H.parseWpConfig('<?php echo 1;'), null);

  const env = 'APP_NAME=Shop\nDB_CONNECTION=pgsql\nDB_HOST=127.0.0.1\nDB_PORT=5433\nDB_DATABASE="shop db"\nDB_USERNAME=app\nDB_PASSWORD=se#cret # comment\n';
  assert.deepEqual(plain(H.parseEnv(env)), { kind: '.env', engine: 'postgres', host: '127.0.0.1', port: 5433, database: 'shop db', user: 'app', password: 'se#cret' });
  assert.deepEqual(plain(H.parseEnv('DATABASE_URL="mysql://u%40x:p%3Aw@db.example.com:3306/app?serverVersion=8"')), { kind: '.env', engine: 'mysql', user: 'u@x', password: 'p:w', host: 'db.example.com', port: 3306, database: 'app' });
  assert.equal(H.parseEnv('APP_KEY=x'), null);

  const joomla = `<?php class JConfig { public $dbtype = 'mysqli'; public $host = 'localhost'; public $user = 'j'; public $password = 'pw'; public $db = 'joomla'; public $dbprefix = 'jos_'; }`;
  assert.deepEqual(plain(H.parseJoomla(joomla)), { kind: 'Joomla', engine: 'mysql', database: 'joomla', user: 'j', password: 'pw', host: 'localhost', port: null, prefix: 'jos_' });
  assert.equal(H.parseSiteConfig('configuration.php', joomla).kind, 'Joomla');
  assert.equal(H.parseSiteConfig('.env.production', env).engine, 'postgres');
});

test('find and replace keeps serialized values valid', () => {
  const s = 'a:2:{s:3:"url";s:22:"http://old.test/a/b.js";s:4:"list";a:1:{i:0;s:15:"http://old.test";}}';
  const out = H.replaceIn(s, 'http://old.test', 'https://www.new-site.com');
  assert.equal(out, 'a:2:{s:3:"url";s:31:"https://www.new-site.com/a/b.js";s:4:"list";a:1:{i:0;s:24:"https://www.new-site.com";}}');
  assert.ok(H.unserialize(out));
  // Lengths are bytes: é is two.
  assert.equal(H.replaceIn('s:5:"caf_x";', '_x', 'é'), 's:5:"café";');
  // A serialized value inside a serialized string (WordPress does that too).
  const inner = 's:21:"a:1:{i:0;s:4:"abcd";}";';
  assert.equal(H.replaceIn(inner, 'abcd', 'xy'), 's:19:"a:1:{i:0;s:2:"xy";}";');
  // Objects keep their class.
  assert.equal(H.replaceIn('O:8:"stdClass":1:{s:1:"u";s:3:"old";}', 'old', 'newer'), 'O:8:"stdClass":1:{s:1:"u";s:5:"newer";}');
  // Not serialized (or broken): a plain replace.
  assert.equal(H.replaceIn('see http://old.test now', 'http://old.test', 'X'), 'see X now');
  assert.equal(H.replaceIn('s:99:"short";', 'short', 'long'), 's:99:"long";');
  assert.equal(H.likeAnywhere('50%_a!'), '%50!%!_a!!%');
});

test('SQL helpers', () => {
  assert.equal(H.qi('mysql', 'a`b'), '`a``b`');
  assert.equal(H.tableRef('mysql', { db: 'shop', name: 'orders' }), '`shop`.`orders`');
  assert.equal(H.tableRef('postgres', { schema: 'sales', name: 'o"x' }), '"sales"."o""x"');
  assert.equal(H.tableRef('sqlite', { name: 't' }), '"t"');
  assert.equal(H.changesData('SELECT * FROM t WHERE note = \'DELETE ME\''), false);
  assert.equal(H.changesData('-- update\nupdate t set a = 1'), true);
  assert.equal(H.isTextType('longtext'), true);
  assert.equal(H.isTextType('varbinary(20)'), false);
  assert.equal(H.fileName('{database}-{date}.sql.gz', { database: 'shop/x', now: new Date(2026, 11, 22, 9, 5, 7) }), 'shop_x-2026-12-22.sql.gz');
  const w = H.searchWhere('postgres', [{ name: 'a' }, { name: 'b' }], 'x%');
  assert.equal(w.sql, `"a"::text ILIKE ? ESCAPE '!' OR "b"::text ILIKE ? ESCAPE '!'`);
  assert.deepEqual(w.params, ['%x!%%', '%x!%%']);
  assert.deepEqual(plain(H.cellText({ $bytes: 'AA==', size: 2048 })), { text: 'binary, 2.0 KB', kind: 'bin' });
  assert.deepEqual(plain(H.cellText(null)), { text: 'NULL', kind: 'null' });
});

/** A pretend MySQL server: answers the queries the plugin makes. */
function pretendMysql(log) {
  const rows = [
    [1, 'Ana', 'ana@example.com'],
    [2, 'Ben', null],
  ];
  return (sql, params) => {
    log.push({ sql, params });
    if (sql === 'SHOW DATABASES') return { columns: [{ name: 'Database', type: 'VARCHAR' }], rows: [['information_schema'], ['shop'], ['mysql']] };
    if (sql.startsWith('SELECT TABLE_NAME, TABLE_TYPE')) return { columns: [], rows: [['customers', 'BASE TABLE', 2, 16384], ['recent', 'VIEW', null, null]] };
    if (sql.startsWith('SELECT COLUMN_NAME')) return { columns: [], rows: [['id', 'int', 'NO', null, 'PRI', 'auto_increment'], ['name', 'varchar(50)', 'NO', null, '', ''], ['email', 'varchar(100)', 'YES', null, '', '']] };
    if (sql.startsWith('SHOW INDEX')) return { columns: [], rows: [['customers', 0, 'PRIMARY', 1, 'id']] };
    if (sql.startsWith('SHOW CREATE TABLE')) return { columns: [], rows: [['customers', 'CREATE TABLE `customers` (…)']] };
    if (sql.startsWith('SELECT * FROM `shop`.`customers`')) return { columns: [{ name: 'id', type: 'INT' }, { name: 'name', type: 'VARCHAR' }, { name: 'email', type: 'VARCHAR' }], rows };
    if (/^(UPDATE|DELETE|INSERT)/.test(sql)) return { columns: [], rows: [], rowsAffected: 1, lastInsertId: sql.startsWith('INSERT') ? 3 : null };
    if (sql.startsWith('USE ')) return { columns: [], rows: [] };
    return { columns: [], rows: [] };
  };
}

test('a site database from wp-config.php: saved, opened through the server, browsed and edited', async () => {
  const log = [];
  const P = await loadPlugin({
    dir,
    files: { '/srv/site/wp-config.php': "<?php define('DB_NAME', 'shop'); define('DB_USER', 'shop'); define('DB_PASSWORD', 's3cret'); define('DB_HOST', 'localhost'); $table_prefix = 'wp_';" },
    connections: [{ id: 'p-live', name: 'Live', protocol: 'sftp', production: true }],
    database: { query: pretendMysql(log) },
  });
  const r = await P.runCommand('open-site-db', [{ path: '/srv/site/wp-config.php' }], { server: 'Live', connection: { id: 'p-live', name: 'Live', website: null, production: true } });
  assert.equal(r.message, "Opened WordPress's database shop");
  // Saved with the password in the keychain (a secret), not in the settings.
  const saved = JSON.parse(P.record.settings.databases);
  assert.equal(saved.length, 1);
  assert.deepEqual({ engine: saved[0].engine, via: saved[0].via, host: saved[0].host, user: saved[0].user, database: saved[0].database, prefix: saved[0].prefix }, { engine: 'mysql', via: 'p-live', host: '127.0.0.1', user: 'shop', database: 'shop', prefix: 'wp_' });
  assert.ok(!P.record.settings.databases.includes('s3cret'));
  assert.equal(P.record.secrets[`pw-${saved[0].id}`], 's3cret');
  const tab = P.record.tabs[0];
  assert.equal(tab.panelId, 'browser');

  // The tab: opened through the server, the shop database's tables.
  let html = await P.renderPanel('browser', { state: tab.state });
  const opened = P.record.db.opened[0];
  assert.deepEqual({ engine: opened.engine, via: opened.via, host: opened.host, secret: opened.secret, database: opened.database }, { engine: 'mysql', via: 'p-live', host: '127.0.0.1', secret: `pw-${saved[0].id}`, database: 'shop' });
  assert.match(html, /customers/);
  assert.match(html, /production/);
  assert.ok(!/information_schema/.test(html), 'system databases are left out');

  // A table's rows, then edit one: only the changed column, by its key.
  html = (await P.panelAction('browser', 'table:0', {}, { state: tab.state })).html;
  assert.match(html, /ana@example\.com/);
  assert.match(html, /data-action="edit:0"/);
  await P.panelAction('browser', 'edit:0', {}, { state: tab.state });
  log.length = 0;
  html = (await P.panelAction('browser', 'save-row', { 'f:id': '1', 'f:name': 'Ana', 'f:email': 'ana@new.example', 'n:email': false }, { state: tab.state })).html;
  const upd = log.find((x) => x.sql.startsWith('UPDATE'));
  assert.equal(upd.sql, 'UPDATE `shop`.`customers` SET `email` = ? WHERE `id` = ? LIMIT 1');
  assert.deepEqual(plain(upd.params), ['ana@new.example', 1]);
  assert.match(html, /Saved\./);

  // NULL by its box; a new row leaves empty fields to their defaults.
  await P.panelAction('browser', 'edit:1', {}, { state: tab.state });
  log.length = 0;
  await P.panelAction('browser', 'save-row', { 'f:id': '2', 'f:name': 'Ben', 'f:email': '', 'n:email': true }, { state: tab.state });
  assert.equal(log.find((x) => x.sql.startsWith('UPDATE')), undefined, 'already NULL: nothing to save');
  await P.panelAction('browser', 'new-row', {}, { state: tab.state });
  log.length = 0;
  html = (await P.panelAction('browser', 'insert-row', { 'f:id': '', 'f:name': 'Cy', 'f:email': '' }, { state: tab.state })).html;
  const ins = log.find((x) => x.sql.startsWith('INSERT'));
  assert.equal(ins.sql, 'INSERT INTO `shop`.`customers` (`name`) VALUES (?)');
  assert.deepEqual(plain(ins.params), ['Cy']);
  assert.match(html, /Row added \(id 3\)/);

  // Delete by key; search goes in as values, never as SQL.
  log.length = 0;
  await P.panelAction('browser', 'delete:0', {}, { state: tab.state });
  assert.equal(log.find((x) => x.sql.startsWith('DELETE')).sql, 'DELETE FROM `shop`.`customers` WHERE `id` = ? LIMIT 1');
  log.length = 0;
  await P.panelAction('browser', 'apply', { search: "x' OR 1=1 --", filter: '' }, { state: tab.state });
  const sel = log.find((x) => x.sql.startsWith('SELECT * FROM `shop`.`customers`'));
  assert.match(sel.sql, /CAST\(`id` AS CHAR\) LIKE \? ESCAPE '!'/);
  assert.ok(sel.params.every((p) => p === "%x' OR 1=1 --%"));

  // Export these rows: the search's values go with them; back up the database.
  await P.panelAction('browser', 'export:csv', {}, { state: tab.state });
  const ex = P.record.db.exports[0];
  assert.equal(ex.format, 'csv');
  assert.ok(!/LIMIT/.test(ex.sql), 'all pages');
  assert.equal(ex.params.length, 3);
  await P.panelAction('browser', 'backup', {}, { state: tab.state });
  assert.equal(P.record.db.dumps[0].name, 'shop');
});

test('SQL tab: results and changes', async () => {
  const P = await loadPlugin({
    dir,
    connections: [{ id: 'p1', name: 'Dev', protocol: 'sftp' }],
    database: {
      query: (sql) =>
        sql === 'SELECT 1 AS one; UPDATE t SET a = 1'
          ? [{ columns: [{ name: 'one', type: 'BIGINT' }], rows: [[1]] }, { columns: [], rows: [], rowsAffected: 4 }]
          : sql.startsWith('SELECT name, type FROM sqlite_master')
            ? { columns: [], rows: [] }
            : { columns: [], rows: [] },
    },
  });
  // Add a database by hand from the side panel.
  await P.panelAction('databases', 'add', {}, { server: null });
  const r = await P.panelAction('databases', 'add-save', { label: 'Dev db', engine: 'mysql', via: 'p1', host: '', port: '', user: 'root', password: 'pw', database: 'dev', tls: 'prefer' }, { server: null });
  assert.match(r.html, /Dev db/);
  const tab = P.record.tabs[0];
  assert.equal(tab.state.db, JSON.parse(P.record.settings.databases)[0].id);
  await P.renderPanel('browser', { state: tab.state });
  await P.panelAction('browser', 'mode:sql', {}, { state: tab.state });
  const html = (await P.panelAction('browser', 'run-sql', { sql: 'SELECT 1 AS one; UPDATE t SET a = 1' }, { state: tab.state })).html;
  assert.match(html, /Result 1: 1 row/);
  assert.match(html, /Statement 2: 4 rows changed/);
  assert.match(html, /Recent/);
});

test('SQLite files: only those given or chosen; workflow blocks back up and run SQL', async () => {
  const P = await loadPlugin({
    dir,
    files: { '/data/app.sqlite': 'SQLite format 3' },
    database: { query: (sql) => (sql.startsWith('SELECT COUNT') ? { columns: [{ name: 'n', type: 'INTEGER' }], rows: [[0]] } : { columns: [], rows: [] }) },
  });
  const r = await P.runCommand('open-sqlite', [{ path: '/data/app.sqlite' }]);
  assert.match(r.message, /Opened app\.sqlite/);
  assert.equal(P.record.db.opened[0].engine, 'sqlite');
  const e = JSON.parse(P.record.settings.databases)[0];
  assert.equal(e.file, '/data/app.sqlite');

  // Back up into a step's folder; a folder on a server is refused.
  const b = await P.runStep('backup', { database: 'app.sqlite', folder: P.place('C:/backups'), name: '{database}-x.sql.gz' });
  assert.equal(b.values?.dbBackupFile ?? P.record.db.dumps[0].path, 'C:/backups/app.sqlite-x.sql.gz');
  await assert.rejects(P.runStep('backup', { database: 'app.sqlite', folder: P.place('/srv', 'Live') }), /on this computer/);
  await assert.rejects(P.runStep('backup', { database: 'nope', folder: P.place('C:/backups') }), /No database named “nope”/);

  // Run SQL that finds nothing, with "stop": the workflow stops.
  const found = await P.runStep('query', { database: 'app.sqlite', sql: 'SELECT COUNT(*) FROM t WHERE 0', stopIfNone: false });
  assert.match(found.message, /1 row/);
  const none = await P.runStep('query', { database: 'app.sqlite', sql: 'DELETE FROM t WHERE 0', stopIfNone: true });
  assert.equal(none.outcome.status, 'error');
  assert.match(none.message, /found or changed no rows/);
});
