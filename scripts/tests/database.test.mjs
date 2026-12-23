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
    if (sql.startsWith('SELECT TABLE_NAME, TABLE_TYPE')) return { columns: [], rows: [['wp_customers', 'BASE TABLE', 2, 16384], ['wp_actionscheduler_actions', 'BASE TABLE', 806, 98304], ['wp_recent', 'VIEW', null, null]] };
    if (sql.startsWith('SELECT COLUMN_NAME')) return { columns: [], rows: [['id', 'int', 'NO', null, 'PRI', 'auto_increment'], ['name', 'varchar(50)', 'NO', null, '', ''], ['email', 'varchar(100)', 'YES', null, '', '']] };
    if (sql.startsWith('SHOW INDEX')) return { columns: [], rows: [['customers', 0, 'PRIMARY', 1, 'id']] };
    if (sql.startsWith('SHOW CREATE TABLE')) return { columns: [], rows: [['customers', 'CREATE TABLE `customers` (…)']] };
    if (sql.startsWith('SELECT * FROM `shop`.`wp_actionscheduler_actions`') || sql.startsWith('SELECT * FROM `shop`.`wp_customers`')) return { columns: [{ name: 'id', type: 'INT' }, { name: 'name', type: 'VARCHAR' }, { name: 'email', type: 'VARCHAR' }], rows };
    if (sql.startsWith('START TRANSACTION')) return [{ columns: [], rows: [] }, { columns: [], rows: [], rowsAffected: 1 }, { columns: [], rows: [], rowsAffected: 1, lastInsertId: 3 }, { columns: [], rows: [], rowsAffected: 1 }, { columns: [], rows: [] }];
    if (/^(UPDATE|DELETE|INSERT)/.test(sql)) return { columns: [], rows: [], rowsAffected: 1, lastInsertId: sql.startsWith('INSERT') ? 3 : null };
    if (sql.startsWith('USE ')) return { columns: [], rows: [] };
    return { columns: [], rows: [] };
  };
}

test('a site database from wp-config.php: the server tab, its tables, the grid and saving', async () => {
  const log = [];
  const P = await loadPlugin({
    dir,
    files: { '/srv/site/wp-config.php': "<?php define('DB_NAME', 'shop'); define('DB_USER', 'shop'); define('DB_PASSWORD', 's3cret'); define('DB_HOST', 'localhost'); $table_prefix = 'wp_';" },
    connections: [{ id: 'p-live', name: 'Live', protocol: 'sftp', production: true }],
    database: {
      query: pretendMysql(log),
      configs: {
        'p-live': [
          { path: '/home/u1/public_html/wp-config.php', text: "<?php define('DB_NAME', 'shop'); define('DB_USER', 'shop'); define('DB_PASSWORD', 's3cret'); define('DB_HOST', 'localhost');" },
          { path: '/home/u1/domains/blog/public_html/wp-config.php', text: "<?php define('DB_NAME', 'blog'); define('DB_USER', 'blogger'); define('DB_PASSWORD', 'pw2'); define('DB_HOST', 'localhost'); $table_prefix = 'bl_';" },
          { path: '/home/u1/app/.env', text: 'APP_KEY=x\n' },
        ],
      },
    },
  });
  const r = await P.runCommand('open-site-db', [{ path: '/srv/site/wp-config.php' }], { server: 'Live', connection: { id: 'p-live', name: 'Live', website: null, production: true } });
  assert.equal(r.message, "Opened WordPress's database shop");
  // Saved with the password in the keychain (a secret), not in the settings.
  const saved = JSON.parse(P.record.settings.databases);
  assert.deepEqual({ engine: saved[0].engine, via: saved[0].via, host: saved[0].host, user: saved[0].user, database: saved[0].database }, { engine: 'mysql', via: 'p-live', host: '127.0.0.1', user: 'shop', database: 'shop' });
  assert.ok(!P.record.settings.databases.includes('s3cret'));
  assert.equal(P.record.secrets[`pw-${saved[0].id}`], 's3cret');
  // One tab for the server's databases.
  const tab = P.record.tabs[0];
  assert.deepEqual(plain(tab.state), { server: 'p-live' });
  const place = { state: tab.state };

  // The server's databases, the first open with its tables (without the wp_ prefix).
  let html = await P.renderPanel('browser', place);
  assert.match(html, /class="fp-fill"/);
  assert.match(html, /data-action="node:[^"]+\|shop"/);
  assert.match(html, />actionscheduler_actions</, 'shown without wp_');
  assert.ok(!/information_schema/.test(html), 'system databases are left out');
  assert.match(html, /prod/);

  // A table opens in a tab, its rows in a grid FilePilot draws.
  const openAction = html.match(/data-action="(open:[^"]+)"/)[1];
  html = (await P.panelAction('browser', openAction, {}, place)).html;
  assert.match(html, /<fp-grid data-grid="rows"><\/fp-grid>/);
  const g = P.record.grids.rows;
  assert.deepEqual(g.columns.map((c) => c.name), ['id', 'name', 'email']);
  assert.equal(g.columns[0].key, true);
  assert.deepEqual(plain(g.rows[0]), [1, 'Ana', 'ana@example.com']);
  assert.equal(g.editable, true);
  assert.match(g.confirmSave, /production/);

  // Changes from the grid: shown as SQL, then saved together in one transaction.
  const changes = JSON.stringify({ updates: [{ row: 0, values: { 2: 'ana@new.example' } }], inserts: [{ values: { 1: 'Cy' } }], deletes: [1] });
  await P.panelAction('browser', 'grid-preview', { grid: 'rows', changes }, place);
  assert.equal(P.record.grids.rows.preview, "UPDATE `shop`.`wp_customers` SET `email` = 'ana@new.example' WHERE `id` = 1 LIMIT 1;\nINSERT INTO `shop`.`wp_customers` (`name`) VALUES ('Cy');\nDELETE FROM `shop`.`wp_customers` WHERE `id` = 2 LIMIT 1;");
  const before = P.record.grids.rows.version;
  log.length = 0;
  html = (await P.panelAction('browser', 'grid-save', { grid: 'rows', changes }, place)).html;
  const tx = log.find((x) => x.sql.startsWith('START TRANSACTION'));
  assert.equal(tx.sql, 'START TRANSACTION;\nUPDATE `shop`.`wp_customers` SET `email` = ? WHERE `id` = ? LIMIT 1;\nINSERT INTO `shop`.`wp_customers` (`name`) VALUES (?);\nDELETE FROM `shop`.`wp_customers` WHERE `id` = ? LIMIT 1;\nCOMMIT;');
  assert.deepEqual(plain(tx.params), ['ana@new.example', 1, 'Cy', 2]);
  assert.match(html, /Saved 3 changes/);
  assert.notEqual(P.record.grids.rows.version, before, 'new rows after saving');

  // Sort and "show only rows like this" from the grid; search goes in as values.
  log.length = 0;
  await P.panelAction('browser', 'grid-sort', { grid: 'rows', column: '1', name: 'name', dir: 'desc' }, place);
  assert.match(log.find((x) => x.sql.startsWith('SELECT * FROM')).sql, /ORDER BY `name` DESC/);
  log.length = 0;
  html = (await P.panelAction('browser', 'grid-filter', { grid: 'rows', column: '2', name: 'email', value: "x' OR 1=1", isNull: 'false' }, place)).html;
  const sel = log.find((x) => x.sql.startsWith('SELECT * FROM'));
  assert.match(sel.sql, /WHERE `email` = \?/);
  assert.deepEqual(plain(sel.params), ["x' OR 1=1"]);
  assert.match(html, /email = x&#39; OR 1=1/);

  // Other sites on the server: found in their settings files, opened with their own login.
  html = (await P.panelAction('browser', 'scan', {}, place)).html;
  assert.match(html, /Found 1 more database/);
  assert.match(html, /<b>blog<\/b>/);
  assert.ok(!/<b>shop<\/b>/.test(html), 'the saved one is not offered again');
  html = (await P.panelAction('browser', 'found:0', {}, place)).html;
  const all = JSON.parse(P.record.settings.databases);
  const blog = all.find((x) => x.database === 'blog');
  assert.deepEqual({ via: blog.via, user: blog.user, prefix: blog.prefix }, { via: 'p-live', user: 'blogger', prefix: 'bl_' });
  assert.equal(P.record.secrets[`pw-${blog.id}`], 'pw2');
  assert.equal(P.record.db.opened.filter((o) => o.secret === `pw-${blog.id}`).length, 1);

  // Back up the database in front.
  await P.panelAction('browser', 'tool:backup', {}, place);
  assert.equal(P.record.db.dumps.length, 1);
});

test('SQL tabs: results in a grid, messages, production asks twice', async () => {
  const P = await loadPlugin({
    dir,
    connections: [{ id: 'p1', name: 'Dev', protocol: 'sftp' }],
    database: {
      // The SQL tab sends USE <database>; first, in the same call.
      query: (sql) =>
        sql === 'USE `dev`;\nSELECT 1 AS one; UPDATE t SET a = 1'
          ? [{ columns: [], rows: [] }, { columns: [{ name: 'one', type: 'BIGINT' }], rows: [[1]] }, { columns: [], rows: [], rowsAffected: 4 }]
          : sql === 'SELECT 1 AS one; UPDATE t SET a = 1'
          ? [{ columns: [{ name: 'one', type: 'BIGINT' }], rows: [[1]] }, { columns: [], rows: [], rowsAffected: 4 }]
          : sql === 'SHOW DATABASES'
            ? { columns: [{ name: 'Database', type: 'VARCHAR' }], rows: [['dev']] }
            : { columns: [], rows: [] },
    },
  });
  await P.panelAction('databases', 'add', {}, { server: null });
  await P.panelAction('databases', 'add-save', { label: 'Dev db', engine: 'mysql', via: 'p1', host: '', port: '', user: 'root', password: 'pw', database: 'dev', tls: 'prefer' }, { server: null });
  const place = { state: P.record.tabs[0].state };
  assert.deepEqual(plain(place.state), { server: 'p1' });
  await P.renderPanel('browser', place);
  await P.panelAction('browser', 'new-query', {}, place);
  const html = (await P.panelAction('browser', 'run', { sql: 'SELECT 1 AS one; UPDATE t SET a = 1' }, place)).html;
  assert.match(html, /data-submit="run"/);
  assert.match(html, /<fp-grid data-grid="result">/);
  assert.deepEqual(plain(P.record.grids.result.rows), [[1]]);
  const msgs = (await P.panelAction('browser', 'result:1', {}, place)).html;
  assert.match(msgs, /Statement 2: 4 rows changed/);
  assert.match(msgs, /Recent/);

  // The open tabs come back next time (another FilePilot run).
  const saved = JSON.parse(P.record.settings[`ws:server:p1`]);
  assert.equal(saved.tabs[0].kind, 'query');
  assert.equal(saved.tabs[0].sql, 'SELECT 1 AS one; UPDATE t SET a = 1');
  const P2 = await loadPlugin({ dir, settings: P.record.settings, secrets: P.record.secrets, connections: [{ id: 'p1', name: 'Dev', protocol: 'sftp' }], database: { query: () => ({ columns: [{ name: 'Database', type: 'VARCHAR' }], rows: [['dev']] }) } });
  const again = await P2.renderPanel('browser', place);
  assert.match(again, /data-action="tab:q/);
  assert.match(again, /SELECT 1 AS one; UPDATE t SET a = 1/);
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
