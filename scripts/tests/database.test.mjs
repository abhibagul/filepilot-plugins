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
  // Serialized but unreadable (a wrong length, a PHP reference): left as it is, never broken further.
  assert.equal(H.replaceIn('s:99:"short";', 'short', 'long'), 's:99:"short";');
  assert.equal(H.replaceIn('a:1:{i:0;R:1;}http://old', 'http://old', 'X'), 'a:1:{i:0;R:1;}http://old');
  // Plain text that starts like it (no length) is plain text.
  assert.equal(H.replaceIn('s: see http://old', 'http://old', 'X'), 's: see X');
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
  // An UPDATE with no WHERE waits for a second word, then backs its table up and runs.
  const asked = (await P.panelAction('browser', 'run', { sql: 'SELECT 1 AS one; UPDATE t SET a = 1' }, place)).html;
  assert.match(asked, /changes <b>every row<\/b>/);
  assert.ok(!P.record.grids.result, 'nothing ran yet');
  const html = (await P.panelAction('browser', 'run-anyway', { sql: 'SELECT 1 AS one; UPDATE t SET a = 1' }, place)).html;
  const shot = Object.values(P.record.db.snapshots)[0][0];
  assert.match(shot.label, /^before SELECT 1 AS one; UPDATE t SET a = 1/);
  assert.deepEqual(plain(P.record.db.snapshotTables), [['t']], 'only the table it changes');
  assert.match(html, /data-submit="run"/);
  assert.match(html, /<fp-code [^>]*data-resize="sql" data-resize-edge="bottom"/);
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

test('SQL checks before running: every row, how many, the table changed; layout', () => {
  assert.deepEqual(plain(H.withoutWhere("UPDATE t SET note = 'some where'; UPDATE t SET a = (SELECT 1 FROM u WHERE b); UPDATE t SET a = 1 WHERE id = 2")), ["UPDATE t SET note = 'some where'", 'UPDATE t SET a = (SELECT 1 FROM u WHERE b)'], 'a WHERE in a string or a subquery is not the statement’s');
  assert.equal(H.countFor('UPDATE `t` SET a = 1 WHERE b > 2 LIMIT 5'), 'SELECT COUNT(*) FROM (SELECT 1 FROM `t` WHERE b > 2 LIMIT 5) x');
  assert.equal(H.countFor("UPDATE t SET note = 'go somewhere' WHERE id IN (SELECT id FROM u WHERE x = 1)"), 'SELECT COUNT(*) FROM t WHERE id IN (SELECT id FROM u WHERE x = 1)');
  assert.equal(H.countFor('UPDATE t SET a = (SELECT b FROM u WHERE u.id = 1)'), 'SELECT COUNT(*) FROM t');
  assert.equal(H.countFor('delete from t where a = 1'), 'SELECT COUNT(*) FROM t where a = 1');
  assert.equal(H.countFor('update t x set a = 1'), null, 'an alias: not counted');
  assert.equal(H.countFor('UPDATE a JOIN b ON a.id = b.id SET a.x = 1'), null);
  assert.equal(H.countFor('SELECT 1; DELETE FROM t'), null);
  assert.equal(H.changedTable('SELECT 1; update `shop`.`wp_posts` set a = 1'), 'shop.wp_posts', 'with its database: the right one backed up');
  assert.deepEqual(plain(H.statementsOf("update t set a = ';' where b = 1; -- c\nselect 1")), ["update t set a = ';' where b = 1", 'select 1']);
  assert.equal(H.formatSql("select a, 'x where y' from t where a=1 and b=2 order by a; delete from u"), "SELECT a, 'x where y'\nFROM t\nWHERE a=1\n  AND b=2\nORDER BY a;\n\nDELETE FROM u");
});

test('structure: columns, new tables, CSV rows, undo', () => {
  assert.deepEqual(plain(H.enumOptions("enum('a','it''s')")), [{ value: 'a', label: 'a' }, { value: "it's", label: "it's" }]);
  assert.deepEqual(plain(H.alterColumnSql('mysql', '`s`.`t`', null, { name: 'age', type: 'int', nullable: true, def: '' })), ['ALTER TABLE `s`.`t` ADD COLUMN `age` int']);
  // MariaDB shows a text default quoted: kept as it is, not quoted twice.
  assert.deepEqual(plain(H.alterColumnSql('mysql', '`s`.`t`', { name: 'n', type: 'varchar(50)', nullable: false, def: "'x'" }, { name: 'name', type: 'varchar(80)', nullable: false, def: "'x'" })), ["ALTER TABLE `s`.`t` CHANGE COLUMN `n` `name` varchar(80) NOT NULL DEFAULT 'x'"]);
  assert.deepEqual(plain(H.alterColumnSql('postgres', '"public"."t"', { name: 'n', type: 'text', nullable: true, def: null }, { name: 'name', type: 'varchar(80)', nullable: false, def: 'abc' })), [
    'ALTER TABLE "public"."t" ALTER COLUMN "n" TYPE varchar(80) USING "n"::varchar(80)',
    'ALTER TABLE "public"."t" ALTER COLUMN "n" SET NOT NULL',
    `ALTER TABLE "public"."t" ALTER COLUMN "n" SET DEFAULT 'abc'`,
    'ALTER TABLE "public"."t" RENAME COLUMN "n" TO "name"',
  ]);
  assert.deepEqual(plain(H.alterColumnSql('postgres', '"t"', { name: 'n', type: 'text', nullable: true, def: null }, { name: 'n', type: 'text', nullable: true, def: '' })), [], 'nothing changed');
  assert.throws(() => H.alterColumnSql('sqlite', '"t"', { name: 'n', type: 'TEXT', nullable: true, def: null }, { name: 'n', type: 'INTEGER', nullable: true, def: '' }), /only rename/);
  assert.throws(() => H.columnDef('mysql', { name: 'a', type: 'int; DROP TABLE x' }), /not a column type/);
  assert.throws(() => H.columnDef('mysql', { name: 'a', type: 'int -- x', nullable: false }), /not a column type/);
  assert.equal(H.createTableSql('mysql', '`s`.`x`', [{ name: 'id', type: 'bigint unsigned' }, { name: 'title', type: 'varchar(255)', nullable: false, def: "it's" }, { name: '', type: '' }], true), "CREATE TABLE `s`.`x` (\n  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,\n  `title` varchar(255) NOT NULL DEFAULT 'it''s'\n)");
  assert.equal(H.createTableSql('postgres', '"x"', [{ name: 'id', type: 'bigserial' }, { name: 'at', type: 'timestamptz', nullable: true, def: 'now()' }], true), 'CREATE TABLE "x" (\n  "id" bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  "at" timestamptz DEFAULT now()\n)');
  assert.throws(() => H.createTableSql('postgres', '"x"', [{ name: 'id', type: 'uuid' }], true), /whole number/);
  assert.throws(() => H.createTableSql('sqlite', '"x"', [{ name: 'a', type: 'TEXT' }, { name: 'A', type: 'TEXT' }], false), /Two columns/);

  assert.deepEqual(plain(H.matchColumns(['First Name', 'EMAIL', 'zip'], ['first_name', 'email', 'id'])), ['first_name', 'email', null]);
  assert.deepEqual(plain(H.matchColumns(['EMAIL', 'id', 'name'], ['ID', 'user_email', 'first_name', 'last_name'])), ['user_email', 'ID', null], 'a prefixed column; two that fit are left to choose');
  const ins = H.csvInserts('mysql', '`s`.`t`', [['1', 'Ana', 'x'], ['2', '', 'y']], ['id', 'name', null], { name: true }, true);
  assert.equal(ins[0].sql, 'INSERT INTO `s`.`t` (`id`, `name`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `id` = `id`');
  assert.deepEqual(plain(ins.map((x) => x.params)), [['1', 'Ana'], ['2', null]], 'an empty cell is NULL where the column may be empty');
  assert.equal(H.csvInserts('postgres', '"t"', [['1']], ['id'], {}, true)[0].sql, 'INSERT INTO "t" ("id") VALUES (?) ON CONFLICT DO NOTHING');
  assert.equal(H.csvInserts('sqlite', '"t"', [['1']], ['id'], {}, false)[0].sql, 'INSERT INTO "t" ("id") VALUES (?)');
  assert.throws(() => H.csvInserts('sqlite', '"t"', [['1']], [null], {}, true), /Match at least one/);

  assert.deepEqual(plain(H.undoStatements('mysql', { ref: '`s`.`t`', kind: 'update', key: { id: 2 }, before: { name: 'Ben', email: null } })), [{ sql: 'UPDATE `s`.`t` SET `name` = ?, `email` = ? WHERE `id` = ? LIMIT 1', params: ['Ben', null, 2] }]);
  assert.deepEqual(plain(H.undoStatements('postgres', { ref: '"t"', kind: 'delete', row: { id: 2, name: 'Ben' } })), [{ sql: 'INSERT INTO "t" ("id", "name") VALUES (?, ?)', params: [2, 'Ben'] }]);
  assert.deepEqual(plain(H.undoStatements('sqlite', { ref: '"t"', kind: 'insert', key: { rowid: 9 } })), [{ sql: 'DELETE FROM "t" WHERE "rowid" = ?', params: [9] }]);
  assert.deepEqual(plain(H.schemaDiff({ a: { cols: { id: 'int' }, rows: 1 }, b: { cols: { id: 'int' }, rows: 2 } }, { b: { cols: { id: 'bigint' }, rows: 2 }, c: { cols: {}, rows: 0 } })), [
    { table: 'a', kind: 'only-a' },
    { table: 'b', kind: 'columns', diffs: [{ column: 'id', a: 'int', b: 'bigint' }], rowsA: 2, rowsB: 2 },
    { table: 'c', kind: 'only-b' },
  ]);
  assert.equal(H.wpPrefixOf([{ name: 'wp2_options' }, { name: 'wp2_users' }, { name: 'wp2_posts' }]), 'wp2_');
});

/**
 * A pretend MySQL server holding `dbs` ({ database: { table: { cols, rows } } },
 * cols as [name, type, nullable, key, extra]): enough of information_schema and
 * of plain SELECTs for the plugin; changes answer "1 row".
 */
function pretendServer(dbs, log, extra = () => undefined) {
  const tableOf = (sql) => sql.match(/FROM `(\w+)`\.`(\w+)`/);
  const one = (sql, params) => {
    const own = extra(sql, params);
    if (own !== undefined) return own;
    if (sql === 'SHOW DATABASES') return { columns: [{ name: 'Database', type: 'VARCHAR' }], rows: [['information_schema'], ...Object.keys(dbs).map((d) => [d])] };
    if (sql.startsWith('USE ')) return { columns: [], rows: [] };
    if (sql.startsWith('SELECT TABLE_NAME, TABLE_TYPE')) return { columns: [], rows: Object.entries(dbs[params[0]] || {}).map(([t, x]) => [t, 'BASE TABLE', x.rows.length, 16384]) };
    if (sql.startsWith('SELECT COLUMN_NAME, COLUMN_TYPE')) return { columns: [], rows: (dbs[params[0]]?.[params[1]]?.cols || []).map((c) => [c[0], c[1], c[2] ? 'YES' : 'NO', null, c[3] || '', c[4] || '']) };
    if (sql.startsWith('SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE')) return { columns: [], rows: Object.entries(dbs[params[0]] || {}).flatMap(([t, x]) => x.cols.map((c) => [t, c[0], c[1]])) };
    if (sql.startsWith('SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN')) return { columns: [], rows: params.slice(1).flatMap((t) => (dbs[params[0]]?.[t]?.cols || []).map((c) => [t, c[0]])) };
    if (sql.startsWith('SHOW INDEX FROM')) {
      const [, d, t] = sql.match(/`(\w+)`\.`(\w+)`/);
      return { columns: [], rows: (dbs[d]?.[t]?.cols || []).filter((c) => c[3] === 'PRI').map((c) => [t, 0, 'PRIMARY', 1, c[0]]) };
    }
    if (sql.startsWith('SHOW CREATE')) return { columns: [], rows: [['t', 'CREATE TABLE …']] };
    if (sql.includes('KEY_COLUMN_USAGE')) return { columns: [], rows: [] };
    if (sql.startsWith('START TRANSACTION')) {
      // Each statement changes one row; an INSERT of many rows, as many as it carries.
      const stmts = sql.split(';\n').slice(1, -1);
      return [{ columns: [], rows: [] }, ...stmts.map((s) => ({ columns: [], rows: [], rowsAffected: /^INSERT/.test(s) ? (s.match(/\), \(/g) || []).length + 1 : 1, lastInsertId: 7 })), { columns: [], rows: [] }];
    }
    if (/^(UPDATE|DELETE|INSERT|ALTER|CREATE|DROP)/.test(sql)) return { columns: [], rows: [], rowsAffected: 1 };
    if (sql.startsWith('SELECT COUNT(*) FROM `')) {
      const [, d, t] = tableOf(sql);
      return { columns: [{ name: 'n', type: 'BIGINT' }], rows: [[dbs[d]?.[t]?.rows.length ?? 0]] };
    }
    const m = sql.match(/^SELECT (.+?) FROM `(\w+)`\.`(\w+)`/);
    if (m) {
      const x = dbs[m[2]]?.[m[3]];
      if (!x) return { columns: [], rows: [] };
      const names = x.cols.map((c) => c[0]);
      const pick = m[1] === '*' ? names : m[1].split(', ').map((c) => c.replace(/`/g, ''));
      return { columns: pick.map((name) => ({ name, type: 'VARCHAR' })), rows: x.rows.map((r) => pick.map((c) => r[names.indexOf(c)])) };
    }
    return { columns: [], rows: [] };
  };
  return (sql, params) => {
    log.push({ sql, params });
    // Several statements at once (not a transaction of changes): each answered, with its share of the ? values.
    if (!sql.startsWith('START TRANSACTION') && sql.includes(';\n')) {
      let at = 0;
      const parts = sql.split(';\n').map((part) => {
        const n = (part.match(/\?/g) || []).length;
        const mine = params ? params.slice(at, at + n) : null;
        at += n;
        return [part, mine];
      });
      // In turn, as a server runs them (one may take a while, or be stopped).
      return (async () => {
        const out = [];
        for (const [part, mine] of parts) {
          const r = await one(part, mine);
          out.push(Array.isArray(r) ? r[0] : r);
        }
        return out;
      })();
    }
    return one(sql, params);
  };
}

const WP = {
  wp_options: { cols: [['option_id', 'bigint unsigned', false, 'PRI', 'auto_increment'], ['option_name', 'varchar(191)'], ['option_value', 'longtext'], ['autoload', 'varchar(20)']], rows: [[1, 'siteurl', 'https://shop.test', 'yes'], [2, 'home', 'https://shop.test', 'yes'], [3, 'active_plugins', 'a:1:{i:0;s:19:"akismet/akismet.php";}', 'yes'], [4, 'stylesheet', 'twentyfour', 'yes'], [5, 'template', 'twentyfour', 'yes']] },
  wp_users: { cols: [['ID', 'bigint unsigned', false, 'PRI', 'auto_increment'], ['user_login', 'varchar(60)'], ['user_email', 'varchar(100)'], ['display_name', 'varchar(250)']], rows: [[1, 'ana', 'ana@shop.test', 'Ana'], [2, 'ben', 'ben@shop.test', 'Ben']] },
  wp_posts: { cols: [['ID', 'bigint unsigned', false, 'PRI', 'auto_increment'], ['post_author', 'bigint unsigned'], ['post_title', 'text'], ['post_status', "enum('publish','draft')"], ['note', 'varchar(50)', true]], rows: [[10, 1, 'Hello', 'publish', null], [11, 2, 'Soon', 'draft', 'x']] },
};

/** FilePilot with one MySQL login on the server "Dev" (p1) that sees `dbs`; its server tab drawn. */
async function devServer(dbs, extra, more = {}) {
  const log = [];
  const P = await loadPlugin({ dir, connections: [{ id: 'p1', name: 'Dev', protocol: 'sftp' }], database: { query: pretendServer(dbs, log, extra), ...more } });
  await P.panelAction('databases', 'add-save', { label: 'Dev db', engine: 'mysql', via: 'p1', host: '', port: '', user: 'root', password: 'pw', database: Object.keys(dbs)[0], tls: 'prefer' }, { server: null });
  const place = { state: P.record.tabs[0].state };
  const id = JSON.parse(P.record.settings.databases)[0].id;
  const html = await P.renderPanel('browser', place);
  const act = async (action, values = {}) => (await P.panelAction('browser', action, values, place)).html;
  const openTable = (name) => act(html.match(new RegExp(`data-action="(open:[^"]+)"[^>]*data-filter-text="[^"]* ${name}"`))[1]);
  return { P, log, place, id, html, act, openTable };
}

test('grid changes are kept to undo; read only stops changes, as the server does', async () => {
  const { P, log, act, openTable } = await devServer({ shop: WP });
  await openTable('wp_posts');
  const g = P.record.grids.rows;
  // Columns with their editors: a list for ENUM, the users for a WordPress author (a link too).
  assert.deepEqual(plain(g.columns.find((c) => c.name === 'post_status').options), [{ value: 'publish', label: 'publish' }, { value: 'draft', label: 'draft' }]);
  const author = g.columns.find((c) => c.name === 'post_author');
  assert.equal(author.ref, 'wp_users');
  assert.deepEqual(plain(author.options), [{ value: '1', label: 'Ana' }, { value: '2', label: 'Ben' }]);
  assert.equal(g.columns.find((c) => c.name === 'ID').readOnly, true, 'a key numbered by itself');
  assert.equal(g.columns.find((c) => c.name === 'note').nullable, true);

  await act('grid-save', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 1, values: { 2: 'Later' } }], deletes: [0] }) });
  let html = await act('tool:changes');
  assert.match(html, /Changed post_title of ID 11/);
  assert.match(html, /Deleted ID 10/);
  log.length = 0;
  // Newest first: the delete is put back with every value it had.
  html = await act('undo:0');
  assert.equal(log.find((x) => x.sql.startsWith('START TRANSACTION')).sql, 'START TRANSACTION;\nINSERT INTO `shop`.`wp_posts` (`ID`, `post_author`, `post_title`, `post_status`, `note`) VALUES (?, ?, ?, ?, ?);\nCOMMIT;');
  assert.deepEqual(plain(log.find((x) => x.sql.startsWith('START TRANSACTION')).params), [10, 1, 'Hello', 'publish', null]);
  assert.match(html, /Undone: Deleted ID 10/);
  log.length = 0;
  await act('undo:1');
  assert.deepEqual(plain(log.find((x) => x.sql.startsWith('START TRANSACTION')).params), ['Soon', 11]);
  // Kept for next time.
  assert.equal(JSON.parse(P.record.settings['ws:server:p1']).changes.filter((c) => c.undone).length, 2);

  // Read only: opened again as such, nothing offered to change, and refused if sent anyway.
  html = await act('readonly');
  assert.equal(JSON.parse(P.record.settings.databases)[0].readOnly, true);
  html = await openTable('wp_posts');
  assert.equal(P.record.db.opened.at(-1).readOnly, true, 'the server holds the session read only');
  assert.equal(P.record.grids.rows.editable, false);
  assert.equal(P.record.grids.rows.insert, false);
  assert.ok(!/csv-open/.test(html), 'no CSV import');
  html = await act('grid-save', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 0, values: { 2: 'x' } }] }) });
  assert.match(html, /open read only/);
  html = await act('new-query');
  html = await act('run', { sql: 'DELETE FROM wp_posts WHERE ID = 1' });
  assert.match(html, /open read only/);
});

test('links between rows, quick open, pins; a CSV file into a table', async () => {
  const { P, log, act, openTable } = await devServer({ shop: WP }, undefined, { table: { name: 'people.csv', columns: ['User Login', 'EMAIL', 'extra'], rows: [['cy', 'cy@shop.test', '1'], ['dee', '', '2']] } });
  await openTable('wp_posts');
  // ↗ on an author: the users table, showing that user.
  log.length = 0;
  let html = await act('grid-ref', { grid: 'rows', column: '1', name: 'post_author', value: '2' });
  const sel = log.find((x) => x.sql.startsWith('SELECT * FROM `shop`.`wp_users`'));
  assert.match(sel.sql, /WHERE `ID` = \?/);
  assert.deepEqual(plain(sel.params), ['2']);
  assert.match(html, /ID = 2/);

  // Ctrl+P: a box to type in, Enter opens the first table that fits.
  html = await act('quick');
  assert.match(html, /class="dbx-quick"/);
  assert.match(html, /name="qtables"[^>]*data-autofocus/);
  assert.match(html, /data-shortcut="ctrl\+p"/);
  html = await act('quick-open', { qtables: 'opt' });
  assert.ok(!/class="dbx-quick"/.test(html), 'closed');
  assert.match(html, /<h2>wp_options<\/h2>/);
  html = await act('pin');
  assert.match(html, /Pinned/);
  assert.equal(JSON.parse(P.record.settings['ws:server:p1']).pinned[0].endsWith('#wp_options'), true);

  // Import CSV: its columns matched by name, empty cells NULL where allowed, the table backed up first.
  html = await openTable('wp_users');
  html = await act('csv-open');
  html = await act('csv-pick');
  assert.match(html, /people\.csv/);
  assert.match(html, /<option selected>user_login<\/option>/);
  assert.match(html, /<option selected>user_email<\/option>/);
  log.length = 0;
  html = await act('csv-run', { 'map:0': 'user_login', 'map:1': 'user_email', 'map:2': '', skipKnown: true });
  const tx = log.find((x) => x.sql.startsWith('START TRANSACTION'));
  // One INSERT of many rows (the server parses one statement, not one a row).
  assert.equal(tx.sql, 'START TRANSACTION;\nINSERT INTO `shop`.`wp_users` (`user_login`, `user_email`) VALUES (?, ?), (?, ?) ON DUPLICATE KEY UPDATE `user_login` = `user_login`;\nCOMMIT;');
  assert.deepEqual(plain(tx.params), ['cy', 'cy@shop.test', 'dee', ''], 'user_email may not be empty: kept as empty text');
  assert.match(html, /Imported 2 rows into wp_users/);
  assert.deepEqual(plain(P.record.db.snapshotTables), [['wp_users']]);
});

test('WordPress tools, structure changes, new tables', async () => {
  const wpUsers = (sql) => (sql.startsWith('SELECT u.ID') ? { columns: [], rows: [[1, 'ana', 'ana@shop.test', 'a:1:{s:13:"administrator";b:1;}']] } : sql.startsWith('SELECT option_value FROM') ? undefined : undefined);
  const { P, log, act, openTable } = await devServer({ shop: WP }, (sql, params) => {
    const u = wpUsers(sql);
    if (u) return u;
    if (sql.startsWith('SELECT option_value FROM')) return { columns: [], rows: WP.wp_options.rows.filter((r) => r[1] === params[0]).map((r) => [r[2]]) };
    return undefined;
  });
  let html = await act('tool:wp');
  assert.match(html, /value="https:\/\/shop\.test"/);
  assert.match(html, /1 plugin on/);
  assert.match(html, />administrator</);
  html = await act('wp:password:1', { 'pw:1': 'short' });
  assert.match(html, /8 characters or more/);
  log.length = 0;
  html = await act('wp:password:1', { 'pw:1': 'a long new password' });
  const up = log.find((x) => x.sql.startsWith('UPDATE'));
  assert.equal(up.sql, "UPDATE `shop`.`wp_users` SET user_pass = MD5(?), user_activation_key = '' WHERE ID = ?");
  assert.deepEqual(plain(up.params), ['a long new password', 1]);
  assert.deepEqual(plain(P.record.db.snapshotTables.at(-1)), ['wp_users'], 'backed up first');
  log.length = 0;
  html = await act('wp:plugins-off');
  const off = log.find((x) => x.sql.startsWith('START TRANSACTION'));
  assert.match(off.sql, /INSERT INTO `shop`\.`wp_options` \(option_name, option_value, autoload\) VALUES \('_filepilot_active_plugins', \?, 'no'\);\nUPDATE `shop`\.`wp_options` SET option_value = 'a:0:\{\}' WHERE option_name = 'active_plugins'/);
  assert.deepEqual(plain(off.params), ['a:1:{i:0;s:19:"akismet/akismet.php";}']);
  html = await act('wp:address', { siteurl: 'shop.test', home: 'https://shop.test' });
  assert.match(html, /start with http/);
  html = await act('wp:moved', { home: 'https://new.shop.test/' });
  assert.match(html, /value="https:\/\/shop\.test"/, 'the old address to find');
  assert.match(html, /value="https:\/\/new\.shop\.test"/, 'the new one to put');

  // Structure: a column added, one changed (backed up first), an index.
  html = await openTable('wp_posts');
  html = await act('view:structure');
  html = await act('col-add');
  log.length = 0;
  html = await act('col-save', { cname: 'views', ctype: 'int unsigned', cdef: '0', cnull: false });
  assert.equal(log.find((x) => x.sql.startsWith('ALTER')).sql, 'ALTER TABLE `shop`.`wp_posts` ADD COLUMN `views` int unsigned NOT NULL DEFAULT 0');
  html = await act('col-edit:4');
  // Changed in its own row, the keys in its name.
  assert.match(html, /<tr class="dbx-editrow">[\s\S]*?name="cname" value="note"[^>]*data-autofocus/);
  log.length = 0;
  html = await act('col-save', { cname: 'notes', ctype: 'varchar(100)', cdef: '', cnull: true });
  assert.equal(log.find((x) => x.sql.startsWith('ALTER')).sql, 'ALTER TABLE `shop`.`wp_posts` CHANGE COLUMN `note` `notes` varchar(100)');
  assert.deepEqual(plain(P.record.db.snapshotTables.at(-1)), ['wp_posts']);
  log.length = 0;
  html = await act('index-add', { ixcols: 'post_author, post_status', ixunique: false });
  assert.equal(log.find((x) => x.sql.startsWith('CREATE')).sql, 'CREATE INDEX `idx_wp_posts_post_author_post_status` ON `shop`.`wp_posts` (`post_author`, `post_status`)');
  html = await act('index-add', { ixcols: 'nope' });
  assert.match(html, /no column named nope/);

  // A new table: the SQL first (what was typed stays), then made and opened.
  html = await act('tool:newtable');
  html = await act('newtable-preview', { tname: 'notes', c0name: 'id', c0type: 'bigint unsigned', c0null: false, c0def: '', c1name: 'body', c1type: 'text', c1null: true, c1def: '', autoId: true });
  assert.match(html, /CREATE TABLE `shop`\.`notes` \(\n  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,\n  `body` text\n\);/);
  assert.match(html, /name="c1name"[^>]*value="body"/);
  log.length = 0;
  WP.notes = { cols: [['id', 'bigint unsigned', false, 'PRI', 'auto_increment'], ['body', 'text', true]], rows: [] };
  html = await act('newtable-run', { tname: 'notes', c0name: 'id', c0type: 'bigint unsigned', c0null: false, c1name: 'body', c1type: 'text', c1null: true, autoId: true });
  delete WP.notes;
  assert.ok(log.some((x) => x.sql.startsWith('CREATE TABLE `shop`.`notes`')));
  assert.match(html, /Made the table notes/);
  assert.match(html, /<h2>notes<\/h2>/);
});

test('backups FilePilot made, per database; compare and copy two databases of one login', async () => {
  const staging = { wp_options: { cols: WP.wp_options.cols, rows: [] }, wp_users: { cols: [...WP.wp_users.cols.slice(0, 3)], rows: [] } };
  const { P, act, id } = await devServer({ shop: WP, staging });
  let html = await act('tool:backups');
  html = await act('backup-now');
  assert.match(html, /Backed shop up/);
  const name = `shop (${id})`;
  assert.equal(P.record.db.snapshots[name].length, 1, 'kept under the database and its saved entry');
  const file = P.record.db.snapshots[name][0].file;
  assert.match(html, new RegExp(`data-action="restore:${file.replace(/\./g, '\\.')}"`));
  html = await act(`restore:${file}`);
  assert.deepEqual(plain(P.record.db.restored.map((r) => r.name)), [name]);
  assert.equal(P.record.db.snapshots[name][0].label, 'before restoring a backup', 'what it was, in case');
  html = await act('auto-backup', { autoBackup: false });
  assert.match(html, /will not back up by itself/);
  await act(`restore:${file}`);
  assert.equal(P.record.db.snapshots[name].length, 2, 'no backup by itself now');
  await act('auto-backup', { autoBackup: true });

  // Compare with staging, then copy shop into it.
  html = await act('tool:compare');
  const other = `${id}|staging`;
  html = await act('compare-run', { other });
  assert.match(html, /wp_posts<\/td><td>only here/);
  assert.match(html, /display_name: varchar\(250\) → —/);
  const opened = P.record.db.opened.length;
  html = await act('copy-to', { other });
  assert.match(html, /Copied shop into staging/);
  // One login sees both: each side on a handle of its own, closed after.
  const own = P.record.db.opened.slice(opened);
  assert.deepEqual(own.map((o) => o.database), ['shop', 'staging']);
  const copy = P.record.db.copies[0];
  assert.notEqual(copy.from, copy.to);
  assert.ok(P.record.db.closed.includes(copy.from) && P.record.db.closed.includes(copy.to));
  assert.ok(P.record.db.snapshots[`staging (${id})`][0].label.startsWith('before copying shop'), 'staging backed up first');
});

/**
 * A real SQLite engine (Node's own) answering the plugin as FilePilot does:
 * each ? outside strings, names and comments becomes a literal, then every
 * statement runs in turn on one connection.
 */
async function realSqlite(given) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = given || new DatabaseSync(':memory:');
  const literal = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? '1' : '0') : `'${String(v).replace(/'/g, "''")}'`);
  const fill = (sql, params) => {
    if (!params) return sql;
    let i = 0;
    return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\?/g, (m) => (m === '?' ? literal(params[i++]) : m));
  };
  const split = (sql) => sql.split(/;(?=(?:[^'"]|'(?:[^']|'')*'|"(?:[^"]|"")*")*$)/).map((s) => s.trim()).filter(Boolean);
  const query = (sql, params) =>
    split(fill(sql, params)).map((s) => {
      const st = db.prepare(s);
      const cols = st.columns();
      if (cols.length) {
        st.setReturnArrays(true);
        return { columns: cols.map((c) => ({ name: c.name, type: c.declaredType || '' })), rows: st.all() };
      }
      const r = st.run();
      return { columns: [], rows: [], rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) || null };
    });
  const all = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  return { db, query, all };
}

test('against a real SQLite engine: saving, undo, links, SQL checks, structure, new tables, CSV', async () => {
  const S = await realSqlite();
  S.db.exec(`CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT, kind TEXT CHECK (kind IN ('a','b')));
    CREATE TABLE posts (id INTEGER PRIMARY KEY, author INTEGER REFERENCES people(id), title TEXT);
    INSERT INTO people VALUES (1, 'Ana', 'ana@x.test', 'a'), (2, 'Ben', NULL, 'b'), (3, 'Cy', 'cy''s@x.test', 'a');
    INSERT INTO posts VALUES (10, 1, 'Hello'), (11, 2, 'It''s; tricky -- not a comment ?');`);
  const P = await loadPlugin({ dir, files: { '/data/app.sqlite': 'SQLite format 3' }, database: { query: S.query, table: { name: 'more.csv', columns: ['ID', 'Name', 'E-mail'], rows: [['3', 'Cy again', ''], ['4', 'Dee', 'dee@x.test'], ['5', 'Eve', '']] } } });
  await P.runCommand('open-sqlite', [{ path: '/data/app.sqlite' }]);
  const place = { state: P.record.tabs.at(-1).state };
  const act = async (action, values = {}) => (await P.panelAction('browser', action, values, place)).html;
  let html = await P.renderPanel('browser', place);
  const open = (name) => act(html.match(new RegExp(`data-action="(open:[^"]+)"[^>]*data-filter-text="[^"]* ${name}"`))[1]);

  // The grid: save an edit, an added row and a deletion together; then undo each.
  await open('people');
  const cols = P.record.grids.rows.columns.map((c) => c.name);
  const at = (c) => String(cols.indexOf(c));
  html = await act('grid-save', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 1, values: { [at('email')]: "ben's@x.test" } }], inserts: [{ values: { [at('name')]: 'Zed' } }], deletes: [2] }) });
  assert.match(html, /Saved 3 changes/);
  assert.deepEqual(S.all('SELECT id, name, email FROM people ORDER BY id'), [{ id: 1, name: 'Ana', email: 'ana@x.test' }, { id: 2, name: 'Ben', email: "ben's@x.test" }, { id: 4, name: 'Zed', email: null }]);
  await act('tool:changes');
  for (let i = 0; i < 3; i++) await act(`undo:${i}`);
  assert.deepEqual(S.all('SELECT id, name, email, kind FROM people ORDER BY id'), [
    { id: 1, name: 'Ana', email: 'ana@x.test', kind: 'a' },
    { id: 2, name: 'Ben', email: null, kind: 'b' },
    { id: 3, name: 'Cy', email: "cy's@x.test", kind: 'a' },
  ], 'all three undone, the deleted row whole again');

  // A declared foreign key: the authors as a list, ↗ to the person.
  html = await open('posts');
  const author = P.record.grids.rows.columns.find((c) => c.name === 'author');
  assert.equal(author.ref, 'people');
  assert.deepEqual(plain(author.options), [{ value: '1', label: 'Ana' }, { value: '2', label: 'Ben' }, { value: '3', label: 'Cy' }]);
  html = await act('grid-ref', { grid: 'rows', column: '1', name: 'author', value: '2' });
  assert.deepEqual(plain(P.record.grids.rows.rows), [[2, 'Ben', null, 'b']]);

  // SQL: every row asks first; a few rows run at once; Explain; a transaction rolled back.
  html = await act('new-query');
  // The editor completes tables and their columns (SQLite reads them all in one question).
  for (const w of ['people', 'posts', 'author', 'kind']) assert.ok(P.record.code.sql.completions.includes(w), w);
  html = await act('run', { sql: "UPDATE people SET kind = 'b'" });
  assert.match(html, /every row/);
  assert.equal(S.all("SELECT COUNT(*) n FROM people WHERE kind = 'b'")[0].n, 1, 'not run yet');
  html = await act('run-anyway', { sql: "UPDATE people SET kind = 'b'" });
  assert.equal(S.all("SELECT COUNT(*) n FROM people WHERE kind = 'b'")[0].n, 3);
  html = await act('run', { sql: "UPDATE people SET kind = 'a' WHERE id < 3" });
  assert.equal(S.all("SELECT COUNT(*) n FROM people WHERE kind = 'a'")[0].n, 2, 'two rows: run at once');
  html = await act('explain', { sql: 'SELECT * FROM posts WHERE author = 1', sql_selection: '' });
  assert.match(html, /<fp-grid data-grid="result">/);
  assert.ok(P.record.grids.result.rows.some((r) => /SCAN|SEARCH/.test(r.join(' '))), 'a query plan');
  await act('tx');
  html = await act('run', { sql: "UPDATE people SET name = 'Temp' WHERE id = 1" });
  assert.match(html, /In a transaction/);
  assert.equal(S.all('SELECT name FROM people WHERE id = 1')[0].name, 'Temp', 'seen inside the transaction');
  html = await act('rollback');
  assert.equal(S.all('SELECT name FROM people WHERE id = 1')[0].name, 'Ana', 'rolled back');
  // Run selection: only what is selected.
  html = await act('run-sel', { sql: 'SELECT 1 AS a;\nSELECT 2 AS b;', sql_selection: 'SELECT 2 AS b' });
  assert.deepEqual(plain(P.record.grids.result.rows), [[2]]);

  // Structure: who points here (read from each table's foreign keys); add a column, rename it, an index, remove both.
  html = await open('people');
  html = await act('view:structure');
  assert.match(html, /Pointed to by<\/div><ul class="dbx-links"><li><button[^>]*>posts\.author<\/button><span class="dbx-arrow"[^>]*>→<\/span><code>id<\/code>/);
  await act('col-add');
  html = await act('col-save', { cname: 'age', ctype: 'INTEGER', cdef: '0', cnull: false });
  assert.match(html, /Added the column age/);
  assert.equal(S.all("SELECT dflt_value FROM pragma_table_info('people') WHERE name = 'age'")[0].dflt_value, '0');
  html = await act(`col-edit:${S.all("SELECT cid FROM pragma_table_info('people') WHERE name = 'age'")[0].cid}`);
  html = await act('col-save', { cname: 'years', ctype: 'INTEGER', cdef: '0', cnull: false });
  assert.deepEqual(S.all("SELECT name FROM pragma_table_info('people')").map((r) => r.name), ['id', 'name', 'email', 'kind', 'years']);
  html = await act('index-add', { ixcols: 'email', ixunique: true });
  assert.deepEqual(S.all("SELECT name, \"unique\" u FROM pragma_index_list('people')"), [{ name: 'uq_people_email', u: 1 }]);
  html = await act('index-drop:uq_people_email');
  html = await act('col-drop:4');
  assert.equal(S.all("SELECT COUNT(*) n FROM pragma_table_info('people') WHERE name = 'years'")[0].n, 0);

  // A new table, made and opened.
  await act('tool:newtable');
  html = await act('newtable-run', { tname: 'notes', c0name: 'id', c0type: 'INTEGER', c0null: false, c1name: 'body', c1type: 'TEXT', c1null: true, c1def: "it's", autoId: true });
  assert.match(html, /Made the table notes/);
  S.db.exec("INSERT INTO notes DEFAULT VALUES");
  assert.deepEqual(S.all('SELECT * FROM notes'), [{ id: 1, body: "it's" }]);

  // CSV into people: matched by name (E-mail → email), a known id left out, empty cells NULL where allowed.
  html = await open('people');
  await act('csv-open');
  html = await act('csv-pick');
  html = await act('csv-run', { 'map:0': 'id', 'map:1': 'name', 'map:2': 'email', skipKnown: true });
  assert.match(html, /Imported 2 rows into people; left out 1 row whose key was there already/);
  assert.deepEqual(S.all('SELECT id, name, email FROM people WHERE id >= 3 ORDER BY id'), [{ id: 3, name: 'Cy', email: "cy's@x.test" }, { id: 4, name: 'Dee', email: 'dee@x.test' }, { id: 5, name: 'Eve', email: null }]);
});

test('structure: every column and index whole, links both ways, the table at a glance', async () => {
  const { act, openTable } = await devServer({ shop: WP });
  await openTable('wp_posts');
  let html = await act('view:structure');
  assert.match(html, /class="dbx-struct"/);
  // Parts people drag to size (FilePilot draws the handles).
  assert.match(html, /class="dbx-side" data-resize="tables" data-resize-min="200" data-resize-max="560"/);
  assert.match(html, /class="dbx-col dbx-col-side" data-resize="structure-side" data-resize-edge="left"/);
  assert.match(html, /<b>Columns<\/b><span class="dbx-count">5<\/span>/);
  for (const c of ['ID', 'post_author', 'post_title', 'post_status', 'note']) assert.match(html, new RegExp(`<b>${c}</b>`), c);
  assert.match(html, /<b>ID<\/b><span class="fp-badge ok"[^>]*>key<\/span><span class="fp-badge info"[^>]*>auto<\/span>/);
  // WordPress's links: the author points to the users; posts point to themselves (post_parent is not in this table).
  assert.match(html, /Points to<\/div><ul class="dbx-links"><li><code>post_author<\/code><span class="dbx-arrow"[^>]*>⇢<\/span><button data-action="open:[^"]+#\d+" class="dbx-link"[^>]*>wp_users\.ID<\/button>/);
  assert.match(html, /how WordPress links its tables/);
  assert.match(html, /<b>Indexes<\/b><span class="dbx-count">1<\/span>/);
  assert.match(html, /name="ixcols"/);
  assert.match(html, /<b>Definition<\/b>/);
  assert.match(html, /Primary key<\/span><b>ID<\/b>/);
  assert.match(html, /Danger zone/);
  assert.ok(!/<svg/.test(html), 'no drawing too small to read');
  // Adding a column: a new row at the end, its name to type.
  html = await act('col-add');
  assert.match(html, /<td class="dbx-n">\+<\/td>[\s\S]*?name="cname" value=""[^>]*data-autofocus/);
  assert.match(html, /data-action="col-add" disabled/);
  // A related table opens from its link.
  const link = html.match(/data-action="(open:[^"]+)" class="dbx-link"[^>]*>wp_users\.ID/)[1];
  html = await act(link);
  assert.match(html, /<h2>wp_users<\/h2>/);
  // Ctrl+P is a button one can see and press, not a hidden one.
  assert.ok(!/<button[^>]*hidden[^>]*data-shortcut/.test(html));
  assert.match(html, /<button data-action="quick" class="dbx-ib" data-shortcut="ctrl\+p" aria-label="Open a table \(Ctrl\+P\)"/);
});

test('side panel: the server in front, its sites found and opened; settings of a saved database; opening on one database', async () => {
  const log = [];
  const P = await loadPlugin({
    dir,
    connections: [{ id: 'profile-Dev', name: 'Dev', protocol: 'sftp' }, { id: 'profile-Live', name: 'Live', protocol: 'sftp', production: true }],
    database: {
      query: pretendServer({ shop: WP, blog: { wp_options: WP.wp_options } }, log),
      configs: { 'profile-Live': [{ path: '/home/u9/domains/blog.test/public_html/wp-config.php', text: "<?php define('DB_NAME', 'blog'); define('DB_USER', 'bl'); define('DB_PASSWORD', 'pw9'); define('DB_HOST', 'localhost');" }] },
    },
  });
  const live = { server: 'Live', production: true };
  let html = await P.renderPanel('databases', {});
  assert.match(html, /No databases yet/);
  // The server in front, nothing saved for it yet: find its sites' databases.
  html = await P.renderPanel('databases', live);
  assert.match(html, /This server<\/div><div class="dbs-here"><div class="dbs-here-h">[^]*?<b>Live<\/b><span class="fp-badge warn">prod<\/span>/);
  assert.match(html, /data-action="scan-here" class="primary"/);
  html = (await P.panelAction('databases', 'scan-here', {}, live)).html;
  assert.match(html, /<b>blog<\/b><small>WordPress · ~\/domains\/blog\.test\/public_html\/wp-config\.php<\/small>/);
  html = (await P.panelAction('databases', 'found-open:0', {}, live)).html;
  const blog = JSON.parse(P.record.settings.databases)[0];
  assert.deepEqual({ via: blog.via, database: blog.database, user: blog.user }, { via: 'profile-Live', database: 'blog', user: 'bl' });
  assert.equal(P.record.secrets[`pw-${blog.id}`], 'pw9');
  assert.deepEqual(plain(P.record.tabs.at(-1).state), { server: 'profile-Live' });
  // Now it lists its database, and the rest under Other saved.
  await P.panelAction('databases', 'add-save', { label: 'Shop', engine: 'mysql', via: 'profile-Dev', host: '', user: 'root', password: 'pw', database: 'shop', tls: 'prefer' }, {});
  html = await P.renderPanel('databases', live);
  assert.match(html, /data-action="open-server:profile-Live" class="dbs-here-h dbs-here-open"/);
  assert.match(html, /Other saved <span>1<\/span>/);
  assert.match(html, /<b>shop<\/b><small>MySQL/);

  // Settings: changed and saved; an empty password keeps the saved one.
  const shop = JSON.parse(P.record.settings.databases).find((x) => x.database === 'shop');
  html = (await P.panelAction('databases', `edit:${shop.id}`, {}, live)).html;
  assert.match(html, /Settings of Shop/);
  assert.match(html, /data-action="save-entry" class="primary">Save</);
  html = (await P.panelAction('databases', 'save-entry', { label: 'Shop (dev)', engine: 'mysql', via: 'profile-Dev', host: '', user: 'admin', password: '', database: 'shop', tls: 'require' }, live)).html;
  assert.match(html, /Saved the settings of Shop \(dev\)/);
  const after = JSON.parse(P.record.settings.databases).find((x) => x.id === shop.id);
  assert.deepEqual({ name: after.name, user: after.user, tls: after.tls }, { name: 'Shop (dev)', user: 'admin', tls: 'require' });
  assert.equal(P.record.secrets[`pw-${shop.id}`], 'pw', 'the password is kept');
  await P.panelAction('databases', `edit:${shop.id}`, {}, live);
  await P.panelAction('databases', 'save-entry', { label: 'Shop (dev)', engine: 'mysql', via: 'profile-Dev', user: 'admin', password: 'n3w', database: 'shop', tls: 'require' }, live);
  assert.equal(P.record.secrets[`pw-${shop.id}`], 'n3w');

  // A database clicked in the list: its server's tab, on that database.
  await P.panelAction('databases', `open:${blog.id}`, {}, live);
  const place = { state: P.record.tabs.at(-1).state };
  html = await P.renderPanel('browser', place);
  assert.match(html, new RegExp(`class="dbx-db cur" data-action="node:${blog.id}\\|blog"`));
  assert.match(html, /<h2>blog<\/h2>/, 'its overview');
});

test('Stop: pressed while a query runs, the server cancels it and the tab says so', async () => {
  let stop = null;
  const { P, act } = await devServer({ shop: WP }, (sql) => {
    if (/SLEEP/.test(sql)) return new Promise((_, reject) => (stop = () => reject(new Error('Stopped'))));
    return undefined;
  }, { cancel: () => (stop ? (stop(), true) : false) });
  let html = await act('new-query');
  // Beside Run, shown by FilePilot only while something runs.
  assert.match(html, /<button data-action="stop" class="danger" data-while-busy/);
  const running = act('run', { sql: 'SELECT SLEEP(600)' });
  await new Promise((r) => setTimeout(r, 10));
  await act('stop');
  html = await running;
  assert.equal(P.record.db.cancelled.length, 1);
  assert.match(html, /Stopped after \d+\.\d s: the server cancelled the query\./);
  assert.ok(!/class="bad"/.test(html), 'not shown as an error');
  // Nothing runs now: Stop does nothing.
  await act('stop');
  assert.equal(P.record.db.cancelled.length, 1);
});

/**
 * A real PostgreSQL (17, PGlite: PostgreSQL compiled to WebAssembly) answering the
 * plugin as FilePilot does: ? written in as literals, the statements run in turn,
 * values as the app gives them. Runs when PGlite can be loaded: FP_PGLITE=<path to
 * @electric-sql/pglite/dist/index.js>, or the package installed; skipped otherwise.
 */
async function loadPglite() {
  try {
    if (process.env.FP_PGLITE) return (await import(new URL(`file:///${process.env.FP_PGLITE.replace(/\\/g, '/')}`).href)).PGlite;
    return (await import('@electric-sql/pglite')).PGlite;
  } catch {
    return null;
  }
}
const PGlite = await loadPglite();

async function realPostgres() {
  const db = new PGlite();
  const literal = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : `'${String(v).replace(/'/g, "''")}'`);
  const fill = (sql, params) => {
    if (!params) return sql;
    let i = 0;
    return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|::|\?/g, (m) => (m === '?' ? literal(params[i++]) : m));
  };
  const pad = (n) => String(n).padStart(2, '0');
  const value = (v) => {
    if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : String(v);
    if (v instanceof Date) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}:${pad(v.getUTCSeconds())}`;
    if (v instanceof Uint8Array) return { $bytes: Buffer.from(v).toString('base64'), size: v.length };
    if (v !== null && typeof v === 'object') return JSON.stringify(v);
    return v;
  };
  const query = async (sql) => {
    const out = await db.exec(sql, { rowMode: 'array' });
    return out.map((r) => ({ columns: (r.fields || []).map((f) => ({ name: f.name, type: String(f.dataTypeID) })), rows: (r.rows || []).map((row) => row.map(value)), rowsAffected: r.affectedRows || 0 }));
  };
  return { db, query: (sql, params) => query(fill(sql, params)), all: async (sql) => (await db.query(sql)).rows };
}

test('PostgreSQL refuses every change on a read-only session (what FilePilot opens with Read only)', { skip: !PGlite && 'PGlite not available' }, async () => {
  const db = new PGlite();
  await db.exec('CREATE TABLE t (id int PRIMARY KEY); INSERT INTO t VALUES (1);');
  await db.exec('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
  const through = [];
  for (const s of ['INSERT INTO t VALUES (2)', 'UPDATE t SET id = 3', 'DELETE FROM t', 'CREATE TABLE u (id int)', 'ALTER TABLE t ADD COLUMN x int', 'TRUNCATE t', 'DROP TABLE t', 'CREATE INDEX ti ON t (id)', 'CREATE SCHEMA s']) {
    try {
      await db.exec(s);
      through.push(s);
    } catch (err) {
      assert.match(err.message, /read-only transaction/, s);
    }
  }
  assert.deepEqual(through, [], 'nothing gets through');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM t')).rows[0].n, 1, 'reading still works');
});

test('against a real PostgreSQL: saving, undo, links both ways, structure, SQL checks, transactions, CSV, a new table', { skip: !PGlite && 'PGlite not available' }, async () => {
  const S = await realPostgres();
  await S.db.exec(`CREATE TABLE people (id serial PRIMARY KEY, name text NOT NULL, email varchar(100), kind text CHECK (kind IN ('a','b')), joined timestamp DEFAULT '2026-01-02 03:04:05');
    CREATE TABLE posts (id serial PRIMARY KEY, author int REFERENCES people(id), title text);
    INSERT INTO people (name, email, kind) VALUES ('Ana', 'ana@x.test', 'a'), ('Ben', NULL, 'b'), ('Cy', 'cy''s@x.test', 'a');
    INSERT INTO posts (author, title) VALUES (1, 'Hello'), (2, 'It''s; tricky -- not a comment ?');`);
  const P = await loadPlugin({ dir, connections: [{ id: 'p1', name: 'Dev', protocol: 'sftp' }], database: { query: S.query, table: { name: 'more.csv', columns: ['ID', 'Name', 'E-mail'], rows: [['3', 'Cy again', ''], ['4', 'Dee', 'dee@x.test']] } } });
  await P.panelAction('databases', 'add-save', { label: 'pg', engine: 'postgres', via: 'p1', host: '', user: 'postgres', password: 'pw', database: 'postgres', tls: 'prefer' }, {});
  const place = { state: P.record.tabs.at(-1).state };
  const act = async (action, values = {}) => (await P.panelAction('browser', action, values, place)).html;
  let html = await P.renderPanel('browser', place);
  assert.match(html, /data-action="node:[^"]+\|public"/, 'its schema');
  const open = (name) => act(html.match(new RegExp(`data-action="(open:[^"]+)"[^>]*data-filter-text="[^"]* ${name}"`))[1]);
  const people = async () => (await S.all('SELECT id, name, email, kind FROM people ORDER BY id')).map((r) => ({ ...r }));

  // The grid: an edit, an added row and a deletion saved together; then each undone.
  await open('people');
  const cols = P.record.grids.rows.columns.map((c) => c.name);
  assert.deepEqual(cols, ['id', 'name', 'email', 'kind', 'joined']);
  assert.equal(P.record.grids.rows.columns[0].readOnly, true, 'a serial key: numbered by itself');
  const at = (c) => String(cols.indexOf(c));
  html = await act('grid-save', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 1, values: { [at('email')]: "ben's@x.test" } }], inserts: [{ values: { [at('name')]: 'Zed' } }], deletes: [2] }) });
  assert.match(html, /Saved 3 changes/);
  assert.deepEqual(await people(), [{ id: 1, name: 'Ana', email: 'ana@x.test', kind: 'a' }, { id: 2, name: 'Ben', email: "ben's@x.test", kind: 'b' }, { id: 4, name: 'Zed', email: null, kind: null }]);
  html = await act('tool:changes');
  // The added row's key came back (INSERT … RETURNING): all three can be undone.
  assert.match(html, /Added id 4/);
  for (let i = 0; i < 3; i++) await act(`undo:${i}`);
  assert.deepEqual(await people(), [{ id: 1, name: 'Ana', email: 'ana@x.test', kind: 'a' }, { id: 2, name: 'Ben', email: null, kind: 'b' }, { id: 3, name: 'Cy', email: "cy's@x.test", kind: 'a' }]);

  // A declared foreign key, read from pg_constraint: a list, ↗ to the person, and both ways in Structure.
  html = await open('posts');
  const author = P.record.grids.rows.columns.find((c) => c.name === 'author');
  assert.equal(author.ref, 'people');
  assert.deepEqual(plain(author.options), [{ value: '1', label: 'Ana' }, { value: '2', label: 'Ben' }, { value: '3', label: 'Cy' }]);
  html = await act('grid-ref', { grid: 'rows', column: '1', name: 'author', value: '2' });
  assert.deepEqual(plain(P.record.grids.rows.rows.map((r) => r.slice(0, 2))), [[2, 'Ben']]);
  html = await act('view:structure');
  assert.match(html, /Pointed to by<\/div><ul class="dbx-links"><li><button[^>]*>posts\.author<\/button><span class="dbx-arrow"[^>]*>→<\/span><code>id<\/code>/);

  // Structure: add a column, change its type, nullability, default and name; an index in its schema.
  await act('col-add');
  html = await act('col-save', { cname: 'age', ctype: 'integer', cdef: '0', cnull: false });
  assert.match(html, /Added the column age/);
  const age = async () => (await S.all("SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'people' AND column_name IN ('age','years')"))[0];
  assert.deepEqual({ ...(await age()) }, { column_name: 'age', data_type: 'integer', is_nullable: 'NO', column_default: '0' });
  const ageAt = cols.length; // after the five
  html = await act(`col-edit:${ageAt}`);
  html = await act('col-save', { cname: 'years', ctype: 'bigint', cdef: '1', cnull: true });
  assert.deepEqual({ ...(await age()) }, { column_name: 'years', data_type: 'bigint', is_nullable: 'YES', column_default: '1' });
  html = await act('index-add', { ixcols: 'email', ixunique: true });
  assert.equal((await S.all("SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_people_email'"))[0].n, 1);
  html = await act('index-drop:uq_people_email');
  assert.equal((await S.all("SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = 'uq_people_email'"))[0].n, 0);
  // Sorted and filtered by the column, then it is removed: the rows still read (its sort and filter go with it).
  await act('view:data');
  const shownBefore = P.record.grids.rows.rows.length;
  await act('grid-sort', { name: 'years', dir: 'desc' });
  await act('grid-filter', { name: 'years', value: '1' });
  await act('view:structure');
  html = await act(`col-drop:${ageAt}`);
  assert.equal((await S.all("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'people' AND column_name = 'years'"))[0].n, 0);
  html = await act('view:data');
  assert.doesNotMatch(html, /Could not show it/);
  assert.equal(P.record.grids.rows.rows.length, shownBefore, 'the rows shown before the sort and filter by it');

  // SQL: every row asks first; how many is counted first; Explain; a transaction rolled back.
  await act('new-query');
  html = await act('run', { sql: "UPDATE people SET kind = 'b'" });
  assert.match(html, /every row/);
  html = await act('run-anyway', { sql: "UPDATE people SET kind = 'b'" });
  assert.equal((await S.all("SELECT count(*)::int AS n FROM people WHERE kind = 'b'"))[0].n, 3);
  html = await act('run', { sql: "UPDATE people SET kind = 'a' WHERE id < 3" });
  assert.equal((await S.all("SELECT count(*)::int AS n FROM people WHERE kind = 'a'"))[0].n, 2, 'two rows: run at once');
  html = await act('explain', { sql: 'SELECT * FROM posts WHERE author = 1', sql_selection: '' });
  assert.ok(P.record.grids.result.rows.some((r) => /Scan/.test(String(r[0]))), 'a query plan');
  await act('tx');
  html = await act('run', { sql: "UPDATE people SET name = 'Temp' WHERE id = 1" });
  assert.match(html, /In a transaction/);
  html = await act('rollback');
  assert.equal((await S.all('SELECT name FROM people WHERE id = 1'))[0].name, 'Ana', 'rolled back');

  // CSV: E-mail → email, a known id left out (ON CONFLICT DO NOTHING), empty cells NULL where allowed.
  html = await open('people');
  await act('csv-open');
  await act('csv-pick');
  html = await act('csv-run', { 'map:0': 'id', 'map:1': 'name', 'map:2': 'email', skipKnown: true });
  assert.match(html, /Imported 1 row into people; left out 1 row whose key was there already/);
  assert.deepEqual({ ...(await S.all('SELECT id, name, email FROM people WHERE id = 4'))[0] }, { id: 4, name: 'Dee', email: 'dee@x.test' });

  // A new table: its key an identity column.
  await act('tool:newtable');
  html = await act('newtable-run', { tname: 'notes', c0name: 'id', c0type: 'bigint', c0null: false, c1name: 'body', c1type: 'text', c1null: true, c1def: "it's", autoId: true });
  assert.match(html, /Made the table notes/);
  await S.db.exec('INSERT INTO notes DEFAULT VALUES');
  assert.deepEqual((await S.all('SELECT * FROM notes')).map((r) => ({ id: Number(r.id), body: r.body })), [{ id: 1, body: "it's" }]);
});

test('WordPress to staging, end to end between two real databases: copied, the address put right everywhere, staging kept apart', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const LIVE = '/data/live.sqlite';
  const STAGING = '/data/staging.sqlite';
  const dbs = { [LIVE]: await realSqlite(new DatabaseSync(':memory:')), [STAGING]: await realSqlite(new DatabaseSync(':memory:')) };
  const wpTables = (db) => db.exec(`CREATE TABLE wp_options (option_id INTEGER PRIMARY KEY, option_name TEXT, option_value TEXT);
    CREATE TABLE wp_users (ID INTEGER PRIMARY KEY, user_login TEXT);
    CREATE TABLE wp_posts (ID INTEGER PRIMARY KEY, post_content TEXT, guid TEXT);
    CREATE TABLE wp_postmeta (meta_id INTEGER PRIMARY KEY, post_id INTEGER, meta_key TEXT, meta_value TEXT);`);
  wpTables(dbs[LIVE].db);
  wpTables(dbs[STAGING].db);
  const fill = (siteurl, home) => {
    const L = dbs[LIVE].db;
    L.exec('DELETE FROM wp_options; DELETE FROM wp_posts; DELETE FROM wp_postmeta;');
    L.prepare('INSERT INTO wp_options VALUES (?, ?, ?)').run(1, 'siteurl', siteurl);
    L.prepare('INSERT INTO wp_options VALUES (?, ?, ?)').run(2, 'home', home);
    L.prepare('INSERT INTO wp_options VALUES (?, ?, ?)').run(3, 'blog_public', '1');
    // A serialized widget (its lengths count) and page-builder data (JSON-escaped addresses).
    L.prepare('INSERT INTO wp_options VALUES (?, ?, ?)').run(4, 'widget_text', 'a:1:{s:3:"url";s:19:"https://shop.test/x";}');
    L.prepare('INSERT INTO wp_posts VALUES (?, ?, ?)').run(1, 'See https://shop.test/a and https://shop.test/b', 'https://shop.test/?p=1');
    L.prepare('INSERT INTO wp_postmeta VALUES (?, ?, ?, ?)').run(1, 1, '_elementor_data', '[{"url":"https:\\/\\/shop.test\\/x"}]');
  };
  fill('https://shop.test', 'https://shop.test');
  const S = dbs[STAGING].db;
  S.exec("INSERT INTO wp_options VALUES (1, 'siteurl', 'https://staging.shop.test'), (2, 'home', 'https://staging.shop.test'), (3, 'blog_public', '1'), (9, 'staging_only', 'kept?')");
  // FilePilot's copy: each table made again in the other database, its rows with it.
  const copy = async (from, to, o) => {
    const A = dbs[from.file].db;
    const B = dbs[to.file].db;
    for (const t of o.tables) {
      B.exec(`DROP TABLE IF EXISTS "${t}"`);
      B.exec(A.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(t).sql);
      for (const row of A.prepare(`SELECT * FROM "${t}"`).all()) {
        const cols = Object.keys(row);
        B.prepare(`INSERT INTO "${t}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c]));
      }
    }
  };
  const P = await loadPlugin({ dir, files: { [LIVE]: 'SQLite format 3', [STAGING]: 'SQLite format 3' }, database: { query: (sql, params, spec) => dbs[spec.file].query(sql, params), copy } });
  await P.runCommand('open-sqlite', [{ path: LIVE }]);
  await P.runCommand('open-sqlite', [{ path: STAGING }]);
  const opt = (name) => S.prepare('SELECT option_value FROM wp_options WHERE option_name = ?').get(name)?.option_value;

  // The workflow block: staging's own address kept, search engines asked to stay away.
  let r = await P.runStep('staging', { from: 'live.sqlite', to: 'staging.sqlite', address: '', hideFromSearch: true });
  assert.match(r.message, /Copied live\.sqlite into staging\.sqlite: 4 tables, https:\/\/shop\.test became https:\/\/staging\.shop\.test in \d+ places/);
  assert.equal(opt('home'), 'https://staging.shop.test');
  assert.equal(opt('siteurl'), 'https://staging.shop.test');
  assert.equal(opt('blog_public'), '0');
  assert.equal(opt('widget_text'), 'a:1:{s:3:"url";s:27:"https://staging.shop.test/x";}', 'a serialized value, its length put right');
  assert.ok(H.unserialize(opt('widget_text')));
  assert.equal(S.prepare('SELECT post_content FROM wp_posts').get().post_content, 'See https://staging.shop.test/a and https://staging.shop.test/b');
  assert.equal(S.prepare('SELECT meta_value FROM wp_postmeta').get().meta_value, '[{"url":"https:\\/\\/staging.shop.test\\/x"}]', 'page-builder data (JSON-escaped)');
  assert.equal(opt('staging_only'), undefined, 'its wp_options was replaced by live’s');
  // Live is as it was; staging was backed up first.
  assert.equal(dbs[LIVE].db.prepare("SELECT option_value FROM wp_options WHERE option_name = 'home'").get().option_value, 'https://shop.test');
  const stagingId = JSON.parse(P.record.settings.databases).find((x) => x.file === STAGING).id;
  assert.equal(P.record.db.snapshots[`staging.sqlite (${stagingId})`][0].label, 'before a workflow copy');
  assert.deepEqual(plain(P.record.db.copies.at(-1).tables), ['wp_options', 'wp_postmeta', 'wp_posts', 'wp_users']);

  // Staging in a folder of the live site: its address holds the old one, never doubled.
  fill('https://shop.test', 'https://shop.test');
  r = await P.runStep('staging', { from: 'live.sqlite', to: 'staging.sqlite', address: 'https://shop.test/staging', hideFromSearch: false });
  assert.equal(opt('home'), 'https://shop.test/staging');
  assert.equal(opt('widget_text'), 'a:1:{s:3:"url";s:27:"https://shop.test/staging/x";}');
  assert.equal(S.prepare('SELECT post_content FROM wp_posts').get().post_content, 'See https://shop.test/staging/a and https://shop.test/staging/b');
  assert.equal(opt('blog_public'), '1', 'left as live has it when not asked');
  assert.ok(!/__filepilot_address_/.test(JSON.stringify(S.prepare('SELECT * FROM wp_options').all())), 'no placeholder left');

  // WordPress in /wp, the site at the root: siteurl keeps its /wp.
  fill('https://shop.test/wp', 'https://shop.test');
  await P.runStep('staging', { from: 'live.sqlite', to: 'staging.sqlite', address: 'https://staging.shop.test' });
  assert.equal(opt('home'), 'https://staging.shop.test');
  assert.equal(opt('siteurl'), 'https://staging.shop.test/wp');

  // Find and replace, and running a .sql file, as blocks of their own.
  r = await P.runStep('replace', { database: 'staging.sqlite', find: 'https://staging.shop.test', repl: 'https://qa.shop.test', onlyWordPress: true });
  assert.match(r.message, /Replaced https:\/\/staging\.shop\.test in \d+ places of staging\.sqlite \(backed up first\)/);
  // Table by table, with Stop between tables.
  assert.ok(r.progress.some((p) => /^Replacing in wp_postmeta$/.test(p.text)), JSON.stringify(r.progress));
  await assert.rejects(P.runStep('replace', { database: 'staging.sqlite', find: 'https://qa.shop.test', repl: 'https://x.shop.test', onlyWordPress: true }, { stopAfter: 1 }), /^Error: Stopped/);
  assert.equal(S.prepare('SELECT meta_value FROM wp_postmeta').get().meta_value, '[{"url":"https:\\/\\/qa.shop.test\\/x"}]');
  r = await P.runStep('restore', { database: 'staging.sqlite', file: P.place('C:/backups/staging.sql.gz') });
  assert.match(r.message, /^Ran 10 statements of staging\.sql\.gz on staging\.sqlite \(backed up first\)/);
  assert.equal(P.record.db.imports.at(-1).from, 'C:/backups/staging.sql.gz');
  await assert.rejects(P.runStep('restore', { database: 'staging.sqlite', file: P.place('C:/backups/notes.txt') }), /\.sql or \.sql\.gz/);
  await assert.rejects(P.runStep('staging', { from: 'live.sqlite', to: 'live.sqlite' }), /another database/);
});

test('Copy to staging in the server tab: the targets, staging read, backed up, copied, the address put right', async () => {
  const shopWp = { ...WP, wp_options: { ...WP.wp_options, rows: [[1, 'siteurl', 'https://shop.test', 'yes'], [2, 'home', 'https://shop.test', 'yes']] } };
  const stagingWp = { wp_options: { ...WP.wp_options, rows: [[1, 'siteurl', 'https://staging.shop.test', 'yes'], [2, 'home', 'https://staging.shop.test', 'yes']] }, wp_users: WP.wp_users, wp_posts: WP.wp_posts };
  const options = (dbs) => (sql, params) => {
    const m = sql.match(/^SELECT option_value FROM `(\w+)`\.`wp_options` WHERE option_name = \?/);
    if (m) return { columns: [], rows: dbs[m[1]].wp_options.rows.filter((r) => r[1] === params[0]).map((r) => [r[2]]) };
    return undefined;
  };
  const all = { shop: shopWp, staging: stagingWp };
  const { P, log, act, id } = await devServer(all, options(all));
  let html = await act('tool:staging');
  assert.match(html, /<option value="[^"]+\|staging"[^>]*>staging · Dev<\/option>/, 'the other database on the server');
  assert.ok(!/<option value="[^"]+\|shop"/.test(html), 'not itself');
  html = await act('staging-pick', { target: `${id}|staging` });
  assert.match(html, /name="tohome" value="https:\/\/staging\.shop\.test"/);
  assert.match(html, /its wp_ tables are replaced by these, and its address is kept/);
  log.length = 0;
  html = await act('staging-run', { target: `${id}|staging`, tohome: 'https://staging.shop.test', hide: true });
  assert.match(html, /Copied 3 tables into staging; https:\/\/shop\.test became https:\/\/staging\.shop\.test in 0 places; search engines are asked to stay away/);
  assert.equal(P.record.db.snapshots[`staging (${id})`][0].label, 'before copying shop into it');
  const copy = P.record.db.copies.at(-1);
  assert.deepEqual(plain(copy.tables).sort(), ['wp_actionscheduler_actions', 'wp_options', 'wp_postmeta', 'wp_posts', 'wp_users'].filter((t) => t in shopWp).sort());
  assert.notEqual(copy.from, copy.to);
  const sets = log.filter((x) => x.sql.startsWith('UPDATE `staging`.`wp_options` SET option_value = ?')).map((x) => plain(x.params));
  assert.deepEqual(sets, [['https://staging.shop.test', 'home'], ['https://staging.shop.test', 'siteurl'], ['0', 'blog_public']]);
});

test('on a production server every change asks first, and says it is production', () => {
  const html = [
    '<button data-action="col-save" class="primary">Save</button>',
    '<button data-action="col-drop:2" data-confirm="Remove the column x?" data-confirm-label="Remove">Remove</button>',
    '<button data-action="empty-table" data-confirm="Remove every row? This is a production server.">Empty it</button>',
    '<button data-action="wp:password:5">Set</button>',
    '<button data-action="wp:count">Count them</button>',
    '<button data-action="view:structure">Structure</button>',
    '<button data-action="adduser" disabled>Add</button>',
  ].join('');
  const out = H.guardProduction(html);
  assert.match(out, /data-action="col-save" class="primary" data-confirm="Save: This is a production server\. Go ahead\?" data-confirm-label="Save"/);
  assert.match(out, /data-confirm="Remove the column x\? This is a production server\."/);
  assert.equal((out.match(/production server/g) || []).length, 4, 'said once each, not twice where it was already');
  assert.match(out, /<button data-action="wp:count">Count them<\/button>/, 'reading is not asked');
  assert.match(out, /<button data-action="view:structure">Structure<\/button>/);
  assert.match(out, /<button data-action="adduser" disabled>Add<\/button>/);
});

test('the diagram: tables pointed to on the left, the tables pointing to them to the right, no box over another', () => {
  const links = H.wpLinks('wp_').filter((l) => ['wp_posts', 'wp_users', 'wp_postmeta', 'wp_comments', 'wp_commentmeta'].includes(l.table) && ['wp_posts', 'wp_users', 'wp_comments'].includes(l.to));
  const L = H.layoutDiagram(links, { wp_posts: ['ID'], wp_users: ['ID'], wp_comments: ['comment_ID'], wp_postmeta: ['meta_id'], wp_commentmeta: ['meta_id'] });
  const col = Object.fromEntries(L.boxes.map((b) => [b.table, b.x]));
  assert.ok(col.wp_users < col.wp_posts, 'users left of posts (posts point to users)');
  assert.ok(col.wp_posts < col.wp_postmeta && col.wp_posts < col.wp_comments);
  assert.ok(col.wp_comments < col.wp_commentmeta);
  for (const a of L.boxes) for (const b of L.boxes) if (a !== b && a.x === b.x) assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.table} and ${b.table} overlap`);
  // A box's rows: its key, then the columns that link.
  assert.deepEqual(plain(L.boxes.find((b) => b.table === 'wp_comments').rows), ['comment_ID', 'comment_parent', 'comment_post_ID', 'user_id']);
  // A comment's reply: a loop on its own box; others run from one box to another.
  assert.match(H.linkPath(L, links.find((l) => l.column === 'comment_parent')), /^M (\d+) .* \1 \d+$/);
  assert.ok(H.linkPath(L, links.find((l) => l.column === 'post_author')).startsWith('M '));
});

test('against a real SQLite engine: the diagram, a table’s triggers, routines and views', async () => {
  const S = await realSqlite();
  S.db.exec(`CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, author INTEGER REFERENCES people(id), title TEXT, edited TEXT);
    CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT);
    CREATE VIEW recent AS SELECT * FROM posts ORDER BY id DESC;
    CREATE TRIGGER posts_edited AFTER UPDATE ON posts BEGIN UPDATE posts SET edited = 'yes' WHERE id = NEW.id; END;`);
  const P = await loadPlugin({ dir, files: { '/data/app.sqlite': 'SQLite format 3' }, database: { query: S.query } });
  await P.runCommand('open-sqlite', [{ path: '/data/app.sqlite' }]);
  const place = { state: P.record.tabs.at(-1).state };
  const act = async (action, values = {}) => (await P.panelAction('browser', action, values, place)).html;
  let html = await P.renderPanel('browser', place);
  html = await act('tool:diagram');
  assert.match(html, /2 tables linked by 1 link/);
  assert.equal((html.match(/class="dbx-dg-box"/g) || []).length, 2);
  assert.match(html, /<button data-action="open:[^"]+" class="dbx-dg-head" title="Open people">/);
  assert.match(html, /Not linked to others · 2<\/div>[\s\S]*>notes<\/button>[\s\S]*>recent<\/button>/);
  assert.equal((html.match(/<path d="M [^"]+" class=""\/>/g) || []).length, 1, 'one line, solid: a declared foreign key');
  // A table's triggers in its structure, their SQL a click away.
  const open = (name) => act(html.match(new RegExp(`data-action="(open:[^"]+)"[^>]*data-filter-text="[^"]* ${name}"`))[1]);
  await open('posts');
  html = await act('view:structure');
  assert.match(html, /<b>Triggers<\/b><span class="dbx-count">1<\/span>[\s\S]*<b class="fp-mono">posts_edited<\/b><\/td><td>AFTER UPDATE<\/td>/);
  html = await act('trigger-sql:0');
  assert.match(html, /CREATE TRIGGER posts_edited AFTER UPDATE ON posts/);
  // Routines: the trigger and the view, with their definitions.
  html = await act('tool:routines');
  assert.match(html, /<b>Triggers<\/b><span class="dbx-count">1<\/span>/);
  assert.match(html, /<b>Views<\/b><span class="dbx-count">1<\/span>/);
  html = await act('routine-show:1');
  assert.match(html, /CREATE VIEW recent AS SELECT \* FROM posts/);
  html = await act('routine-show:1');
  assert.ok(!/CREATE VIEW recent/.test(html), 'hidden again');
});

test('against a real PostgreSQL: functions, procedures and triggers in Routines', { skip: !PGlite && 'PGlite not available' }, async () => {
  const S = await realPostgres();
  await S.db.exec(`CREATE TABLE orders (id serial PRIMARY KEY, total numeric, changed timestamptz);
    CREATE FUNCTION touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.changed := now(); RETURN NEW; END $$;
    CREATE PROCEDURE archive(days int) LANGUAGE sql AS $$ DELETE FROM orders WHERE changed < now() - make_interval(days => days) $$;
    CREATE TRIGGER orders_touch BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION touch();`);
  const P = await loadPlugin({ dir, connections: [{ id: 'p1', name: 'Dev', protocol: 'sftp' }], database: { query: S.query } });
  await P.panelAction('databases', 'add-save', { label: 'pg', engine: 'postgres', via: 'p1', host: '', user: 'postgres', password: 'pw', database: 'postgres', tls: 'prefer' }, {});
  const place = { state: P.record.tabs.at(-1).state };
  const act = async (action, values = {}) => (await P.panelAction('browser', action, values, place)).html;
  await P.renderPanel('browser', place);
  let html = await act('tool:routines');
  assert.match(html, /<b>Stored procedures<\/b><span class="dbx-count">1<\/span>[\s\S]*<code>archive<\/code><span class="fp-muted dbx-rt-about">\(IN days integer\)<\/span>/);
  assert.match(html, /<b>Functions<\/b><span class="dbx-count">1<\/span>[\s\S]*<code>touch<\/code>/);
  assert.match(html, /<code>orders_touch<\/code><span class="fp-muted dbx-rt-about">on orders<\/span>/);
  assert.match(html, /leave stored procedures and functions out/);
  const i = [...html.matchAll(/data-action="routine-show:(\d+)"/g)].map((m) => m[1]);
  html = await act(`routine-show:${i[1]}`);
  assert.match(html, /CREATE OR REPLACE FUNCTION public\.touch\(\)/);
  // The table's trigger in its structure.
  const page = await P.renderPanel('browser', place);
  html = await act(page.match(/data-action="(open:[^"]+)"[^>]*data-filter-text="[^"]* orders"/)[1]);
  html = await act('view:structure');
  assert.match(html, /<b class="fp-mono">orders_touch<\/b><\/td><td>BEFORE UPDATE<\/td>/);
});

test('fast: a table described in one round trip; rows kept for clicks that change nothing, read again after any change', async () => {
  const { log, act, openTable, html: first } = await devServer({ shop: WP });
  const reads = () => log.filter((x) => /^SELECT \* FROM `shop`\.`wp_posts`/.test(x.sql)).length;
  log.length = 0;
  let html = await openTable('wp_posts');
  // Columns, indexes, definition and links together; the user list for the author column in two more at most.
  assert.equal(log.filter((x) => x.sql.startsWith(`SELECT COLUMN_NAME, COLUMN_TYPE`) && x.sql.includes(';\nSHOW INDEX FROM') && x.sql.includes('KEY_COLUMN_USAGE')).length, 1);
  assert.ok(log.length <= 4, `${log.length} round trips to open a table`);
  assert.equal(reads(), 1);
  // Nothing changes: the rows are not read again.
  await act('pin');
  await act(first.match(/data-action="(node:[^"]+)"/)[1]);
  await act('quick');
  await act('quick');
  await act('view:structure');
  await act('view:data');
  await act('new-query');
  html = await act(html.match(/data-action="(tab:[^"]*wp_posts)"/)[1]);
  assert.equal(reads(), 1, 'no clicks that change nothing read the rows again');
  // The view changes, or data: read again.
  await act('grid-page', { dir: 'next' });
  assert.equal(reads(), 2);
  await act('grid-save', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 0, values: { 2: 'Again' } }] }) });
  assert.equal(reads(), 3, 'after saving');
  const describes = () => log.filter((x) => x.sql.startsWith('SELECT COLUMN_NAME, COLUMN_TYPE')).length;
  const d0 = describes();
  await act('new-query');
  await act('run', { sql: "UPDATE wp_posts SET post_title = 'x' WHERE ID = 10" });
  html = await act(html.match(/data-action="(tab:[^"]*wp_posts)"/)[1]);
  assert.equal(reads(), 4, 'after SQL that changes rows');
  assert.equal(describes(), d0, 'its columns not asked again: only rows changed');
  await act('new-query');
  await act('run', { sql: 'ALTER TABLE wp_posts ADD COLUMN x int' });
  await act(html.match(/data-action="(tab:[^"]*wp_posts)"/)[1]);
  assert.equal(describes(), d0 + 1, 'a table changed: described again');
});

test('versions: queries for the server they run on (MySQL 5.6, MariaDB 10.1, PostgreSQL 9.6 and 10, CockroachDB)', async () => {
  // serverOf reads the version FilePilot gave; unknown: taken as current.
  const ctx = vm.createContext({ module: { exports: {} }, FilePilotAPI: new Proxy({}, { get: () => () => {} }), TextEncoder, TextDecoder });
  vm.runInContext(await readFile(new URL('index.js', dir), 'utf8'), ctx);
  const X = ctx.module.exports;
  const at = (server) => {
    vm.runInContext(`opened.set('x', { handle: 'h', info: { server: ${JSON.stringify(server)} } });`, ctx);
    return X.serverOf({ id: 'x', engine: 'postgres' });
  };
  assert.equal(at('PostgreSQL 9.6.24').atLeast(10), false);
  assert.equal(at('PostgreSQL 12.1').atLeast(12), true);
  assert.equal(at('MariaDB 10.1.48').kind, 'mariadb');
  assert.equal(at('CockroachDB 13.0.0').cockroach, true);
  vm.runInContext("opened.delete('x');", ctx);
  assert.equal(X.serverOf({ id: 'x', engine: 'postgres' }).atLeast(99), true, 'not known yet: as a current server');
});

test('PostgreSQL 9.6: tables listed and described without what it lacks (relispartition, identity and generated columns)', async () => {
  const log = [];
  const P = await loadPlugin({
    dir,
    connections: [{ id: 'p1', name: 'Old', protocol: 'sftp' }],
    database: {
      server: 'PostgreSQL 9.6.24',
      query: (sql) => {
        log.push(sql);
        // What 9.6 does not have.
        if (/relispartition|attidentity|attgenerated|prokind/.test(sql)) throw new Error('column does not exist');
        if (sql.startsWith('SELECT nspname FROM pg_namespace')) return { columns: [], rows: [['public']] };
        if (sql.startsWith('SELECT c.relname')) return { columns: [], rows: [['orders', 'r', 10, 8192]] };
        if (sql.startsWith('SELECT a.attname, format_type')) return { columns: [], rows: [['id', 'integer', false, "nextval('orders_id_seq'::regclass)", '', '']] };
        if (sql.startsWith('SELECT a.attname FROM pg_index')) return { columns: [], rows: [['id']] };
        if (sql.startsWith('SELECT * FROM "public"."orders"')) return { columns: [{ name: 'id', type: 'INT4' }], rows: [[1]] };
        return { columns: [], rows: [] };
      },
    },
  });
  await P.panelAction('databases', 'add-save', { label: 'old', engine: 'postgres', via: 'p1', host: '', user: 'u', password: 'pw', database: 'shop', tls: 'prefer' }, {});
  const place = { state: P.record.tabs.at(-1).state };
  let html = await P.renderPanel('browser', place);
  assert.match(html, />orders</, 'its tables listed');
  html = await P.panelAction('browser', html.match(/data-action="(open:[^"]+)"/)[1], {}, place).then((r) => r.html);
  assert.ok(!/Could not show it/.test(html), 'described');
  assert.equal(P.record.grids.rows.columns[0].readOnly, true, 'a serial key: numbered by itself');
  html = await P.panelAction('browser', 'tool:routines', {}, place).then((r) => r.html);
  assert.ok(log.some((s) => /NOT p\.proisagg AND NOT p\.proiswindow/.test(s)), 'routines asked without prokind');
  await P.panelAction('browser', 'tool:newtable', {}, place);
  html = await P.panelAction('browser', 'newtable-preview', { tname: 'x', c0name: 'id', c0type: 'bigint', c0null: false, autoId: true }, place).then((r) => r.html);
  assert.match(html, /&quot;id&quot; bigserial PRIMARY KEY/, 'a serial, not an identity column');
});

test('MySQL: a column changed keeps its character set, collation, ON UPDATE and comment; a generated one is not changed in the form', () => {
  const create = "CREATE TABLE `t` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `title` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_520_ci NOT NULL DEFAULT '' COMMENT 'it''s the title',\n  `changed` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n)";
  const old = (name, type) => ({ name, type, nullable: false, def: '', auto: false });
  assert.deepEqual(plain(H.alterColumnSql('mysql', '`t`', old('title', 'varchar(100)'), { name: 'title', type: 'varchar(200)', nullable: false, def: "''" }, H.columnLine(create, 'title'))), ["ALTER TABLE `t` CHANGE COLUMN `title` `title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_520_ci NOT NULL DEFAULT '' COMMENT 'it''s the title'"]);
  assert.deepEqual(plain(H.alterColumnSql('mysql', '`t`', old('changed', 'timestamp'), { name: 'changed', type: 'timestamp', nullable: false, def: 'CURRENT_TIMESTAMP' }, H.columnLine(create, 'changed'))), ['ALTER TABLE `t` CHANGE COLUMN `changed` `changed` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP']);
  // A number has no character set.
  assert.ok(!/CHARACTER SET/.test(H.alterColumnSql('mysql', '`t`', old('title', 'varchar(100)'), { name: 'title', type: 'int', nullable: true, def: '' }, H.columnLine(create, 'title'))[0]));
});

test('rows: in key order when not sorted, contains sent as a value, generated columns and numbered keys never written, cut values never put back', async () => {
  const gen = { shop: { wp_t: { cols: [['id', 'int', false, 'PRI', 'auto_increment'], ['name', 'varchar(20)', true], ['upper_name', 'varchar(20)', true, '', 'VIRTUAL GENERATED']], rows: [[1, 'a\\b', 'A\\B'], [2, 'x', 'X']] }, wp_options: WP.wp_options, wp_users: WP.wp_users, wp_posts: WP.wp_posts } };
  const { P, log, act, openTable } = await devServer(gen);
  await openTable('wp_t');
  assert.match(log.find((x) => x.sql.startsWith('SELECT * FROM `shop`.`wp_t`')).sql, /ORDER BY `id` LIMIT/, 'in key order');
  const g = P.record.grids.rows;
  assert.equal(g.columns.find((c) => c.name === 'upper_name').readOnly, true, 'a generated column is not typed in');
  // Duplicate row copies id and the generated value: neither is written.
  await act('grid-preview', { grid: 'rows', changes: JSON.stringify({ inserts: [{ values: { 0: 1, 1: 'a', 2: 'A' } }] }) });
  assert.equal(P.record.grids.rows.preview, "INSERT INTO `shop`.`wp_t` (`name`) VALUES ('a');");
  // MySQL shows a backslash doubled, as FilePilot writes it.
  await act('grid-preview', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 0, values: { 1: 'c:\\new' } }] }) });
  assert.equal(P.record.grids.rows.preview, "UPDATE `shop`.`wp_t` SET `name` = 'c:\\\\new' WHERE `id` = 1 LIMIT 1;");
  // Contains: a value, not text in the SQL.
  log.length = 0;
  await act('filter-add', { fcol: 'name', fop: 'contains', fval: "a\\b'%" });
  const sel = log.find((x) => x.sql.startsWith('SELECT * FROM `shop`.`wp_t`'));
  assert.match(sel.sql, /WHERE CAST\(`name` AS CHAR\) LIKE \? ESCAPE '!'/);
  assert.deepEqual(plain(sel.params), ["%a\\b'!%%"]);
  // A cut-off value (over 256 KB) is never written back by Undo.
  const stmts = H.changeStatements('mysql', { table: { db: 'shop', name: 't' }, shown: { columns: [{ name: 'id' }, { name: 'body' }], rows: [[1, { $text: 'cut…', size: 900000 }]] }, gridCols: ['id', 'body'] }, { columns: [{ name: 'id', auto: true }, { name: 'body' }], pk: ['id'] }, { updates: [{ row: 0, values: { 1: 'new' } }], deletes: [0] });
  assert.equal(stmts[0].undo, null, 'no undo for a change to a cut value');
  assert.equal(stmts[1].undo, null, 'no undo for deleting a row with a cut value');
});

test('SQL tab transactions: one that fails is rolled back; while one is open, other changes wait; closing rolls it back', async () => {
  const { log, act, openTable, html: first } = await devServer({ shop: WP }, (sql) => (sql.endsWith('UPDATE bad SET x = 1 WHERE id = 1') ? Promise.reject(new Error("Table 'bad' doesn't exist")) : undefined));
  let html = await act('new-query');
  await act('tx');
  log.length = 0;
  html = await act('run', { sql: 'UPDATE bad SET x = 1 WHERE id = 1' });
  assert.ok(log.some((x) => x.sql === 'ROLLBACK'), 'the transaction it began is rolled back');
  assert.match(html, /Nothing was kept: the transaction was rolled back/);
  assert.ok(!/In a transaction/.test(html));
  // One that worked stays open: another tab's change waits.
  html = await act('run', { sql: "UPDATE wp_posts SET post_title = 'x' WHERE ID = 10" });
  assert.match(html, /In a transaction/);
  const q1 = html.match(/data-action="tab:(q\d+)"/)[1];
  await openTable('wp_posts');
  html = await act('grid-save', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 0, values: { 2: 'y' } }] }) });
  assert.match(html, /Query 1 has a transaction open on this database: Commit or Roll back there first/);
  // Closing it asks first, then rolls it back.
  assert.match(html, new RegExp(`data-action="close:${q1}"[^>]*data-confirm="Its transaction is still open`));
  log.length = 0;
  html = await act(`close:${q1}`);
  assert.ok(log.some((x) => x.sql === 'ROLLBACK'));
  assert.match(html, /closed and its transaction rolled back/);
  void first;
});

test('find and replace: values it cannot read safely are left, and said; a multisite copy to staging puts its domains right', async () => {
  const S = await realSqlite();
  S.db.exec(`CREATE TABLE wp_options (option_id INTEGER PRIMARY KEY, option_name TEXT, option_value TEXT);
    CREATE TABLE wp_users (ID INTEGER PRIMARY KEY); CREATE TABLE wp_posts (ID INTEGER PRIMARY KEY, post_content TEXT);
    INSERT INTO wp_options VALUES (1, 'home', 'https://shop.test'), (2, 'siteurl', 'https://shop.test'), (3, 'broken', 's:99:"https://shop.test";'), (4, 'fine', 's:17:"https://shop.test";');`);
  const P = await loadPlugin({ dir, files: { '/data/s.sqlite': 'x' }, database: { query: S.query } });
  await P.runCommand('open-sqlite', [{ path: '/data/s.sqlite' }]);
  const place = { state: P.record.tabs.at(-1).state };
  const act = async (a, v = {}) => (await P.panelAction('browser', a, v, place)).html;
  await P.renderPanel('browser', place);
  await act('tool:replace');
  let html = await act('replace-run', { find: 'https://shop.test', repl: 'https://new.test', onlyPrefix: true });
  assert.match(html, /1 value were left as they are: saved by PHP in a form FilePilot cannot read safely/);
  assert.equal(S.db.prepare("SELECT option_value v FROM wp_options WHERE option_name = 'broken'").get().v, 's:99:"https://shop.test";', 'not made worse');
  assert.equal(S.db.prepare("SELECT option_value v FROM wp_options WHERE option_name = 'fine'").get().v, 's:16:"https://new.test";');
  assert.match(html, /Replaced: 3 values/, 'counted: only what was replaced');
});

test('changesData: a locking read and SHOW CREATE change nothing; long table lists are drawn in part', async () => {
  assert.equal(H.changesData('SELECT * FROM t WHERE id = 1 FOR UPDATE'), false);
  assert.equal(H.changesData('SELECT * FROM t FOR NO KEY UPDATE'), false);
  assert.equal(H.changesData('SHOW CREATE TABLE t'), false);
  assert.equal(H.changesData('UPDATE t SET a = 1'), true);
  const many = { shop: Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`t${String(i).padStart(3, '0')}`, { cols: [['id', 'int', false, 'PRI']], rows: [] }])) };
  const { act, html } = await devServer(many);
  assert.equal((html.match(/data-filter-item="tables"/g) || []).length, 400);
  assert.match(html, /Show all 450 tables/);
  const all = await act(html.match(/data-action="(all-tables:[^"]+)"/)[1]);
  assert.equal((all.match(/data-filter-item="tables"/g) || []).length, 450);
});

test('SQL read as each database reads it: changes hidden by quotes, comments and $tag$ bodies are seen; transactions followed', () => {
  // PostgreSQL: # is an operator, not a comment; backslashes are text; DO blocks run statements.
  assert.equal(H.changesData('SELECT a # b FROM t; DROP TABLE x', 'postgres'), true);
  assert.equal(H.changesData("SELECT 'a\\'; DELETE FROM t; SELECT 'b'", 'postgres'), true);
  assert.equal(H.changesData("SELECT $$it's$$; DELETE FROM t; SELECT 'a'", 'postgres'), true);
  assert.equal(H.changesData('DO $$ BEGIN DELETE FROM t; END $$', 'postgres'), true);
  // MySQL: \' inside a string, # comments, -- only with a space.
  assert.equal(H.changesData("SELECT 'x\\'', 'y'; DELETE FROM t; SELECT '", 'mysql'), true);
  assert.equal(H.changesData('SELECT 5--1; DELETE FROM t', 'mysql'), true);
  assert.equal(H.changesData('SELECT a # DELETE FROM t', 'mysql'), false);
  assert.equal(H.changesData("SELECT * FROM log WHERE action = 'DELETE'", 'mysql'), false);
  assert.equal(H.changesData('SELECT * INTO copy FROM t', 'postgres'), true, 'SELECT INTO makes a table');
  // No engine: every reading.
  assert.equal(H.changesData('SELECT 1 # x\nDELETE FROM t'), true);
  // PostgreSQL's E'…' strings: a backslash escapes their quote; in plain '…' it is only a backslash.
  assert.deepEqual(plain(H.splitSql("SELECT E'it\\'s; here'; SELECT 'a\\'; SELECT 2", 'postgres').map((x) => x.sql)), ["SELECT E'it\\'s; here'", "SELECT 'a\\'", 'SELECT 2']);
  assert.equal(H.changesData("SELECT E'\\' ; DROP TABLE t; '", 'postgres'), false, 'all inside one E string');
  const pg = H.splitSql("DO $$ BEGIN RAISE NOTICE 'x;y'; END $$; BEGIN; UPDATE t SET a = 1", 'postgres');
  assert.deepEqual(plain(pg.map((x) => x.sql)), ["DO $$ BEGIN RAISE NOTICE 'x;y'; END $$", 'BEGIN', 'UPDATE t SET a = 1']);
  assert.deepEqual(plain(H.transactionAfter(pg, 'postgres', false)), { open: true, ddlInside: false });
  assert.deepEqual(plain(H.transactionAfter(H.splitSql('UPDATE t SET a = 1; END', 'postgres'), 'postgres', true)), { open: false, ddlInside: false });
  assert.deepEqual(plain(H.transactionAfter(H.splitSql('UPDATE t SET a = 1; ALTER TABLE t ADD b int', 'mysql'), 'mysql', true)), { open: false, ddlInside: true }, 'MySQL commits on ALTER');
  assert.deepEqual(plain(H.transactionAfter(H.splitSql('CREATE PROCEDURE p() BEGIN SELECT 1; END', 'mysql'), 'mysql', false)), { open: false, ddlInside: false });
  assert.deepEqual(plain(H.transactionAfter(H.splitSql('BEGIN NOT ATOMIC SELECT 1; END', 'mysql'), 'mysql', false)), { open: false, ddlInside: false }, "MariaDB's block");
  assert.deepEqual(plain(H.transactionAfter(H.splitSql('ROLLBACK TO SAVEPOINT a', 'postgres'), 'postgres', true)), { open: true, ddlInside: false });
});

test('MySQL: a column changed keeps a default that is an expression, and INVISIBLE', () => {
  const old = { name: 'id', type: 'char(36)', nullable: false, def: 'uuid()', auto: false };
  const line = '`id` char(36) NOT NULL DEFAULT (uuid()) /*!80023 INVISIBLE */ COMMENT \'k\'';
  assert.deepEqual(plain(H.alterColumnSql('mysql', '`t`', old, { ...old, def: 'uuid()' }, line)), ["ALTER TABLE `t` CHANGE COLUMN `id` `id` char(36) NOT NULL DEFAULT (uuid()) /*!80023 INVISIBLE */ COMMENT 'k'"]);
  // MariaDB writes expressions bare, with commas and spaces inside.
  const md = '`a` varchar(20) DEFAULT concat(\'x\',\'y, z\') COMMENT \'c\'';
  assert.match(H.alterColumnSql('mysql', '`t`', { name: 'a', type: 'varchar(20)', nullable: true, def: "concat('x','y, z')" }, { name: 'b', type: 'varchar(20)', nullable: true, def: "concat('x','y, z')" }, md)[0], /`b` varchar\(20\) DEFAULT concat\('x','y, z'\) COMMENT 'c'$/);
  // A default changed by hand is the one written.
  assert.match(H.alterColumnSql('mysql', '`t`', { name: 'n', type: 'int', nullable: true, def: '5' }, { name: 'n', type: 'int', nullable: true, def: '7' }, "`n` int DEFAULT '5'")[0], /DEFAULT 7$/);
});

test('transactions: one whose connection ended is said so, and nothing runs or commits on another; a BEGIN of its own counts; MySQL DDL refused inside', async () => {
  let conn = 41;
  const { log, act, openTable } = await devServer({ shop: WP }, (sql) => {
    if (sql === 'SELECT CONNECTION_ID()') return { columns: [{ name: 'id', type: 'BIGINT' }], rows: [[conn]] };
    if (/SLEEP/.test(sql)) {
      conn += 1;
      return Promise.reject(new Error('Stopped'));
    }
    return undefined;
  });
  let html = await act('new-query');
  await act('tx');
  html = await act('run', { sql: "UPDATE wp_posts SET post_title = 'a' WHERE ID = 10" });
  assert.match(html, /In a transaction/);
  // The connection ended (a server timeout) and FilePilot made another: said, and nothing runs on it.
  conn = 42;
  log.length = 0;
  html = await act('run', { sql: "UPDATE wp_posts SET post_title = 'b' WHERE ID = 10" });
  assert.match(html, /the transaction with it: the server rolled it back, so nothing in it was kept\. Nothing was run now/);
  assert.ok(!log.some((x) => /post_title = 'b'/.test(x.sql)), 'not run outside the transaction');
  assert.ok(!/In a transaction/.test(html));
  // Commit after the connection ended: refused, not "saved".
  html = await act('run', { sql: "UPDATE wp_posts SET post_title = 'c' WHERE ID = 10" });
  assert.match(html, /In a transaction/);
  conn = 43;
  log.length = 0;
  html = await act('commit');
  assert.match(html, /Nothing was committed/);
  assert.ok(!log.some((x) => x.sql === 'COMMIT'));
  // Stop ends the connection: the transaction is said to be gone.
  html = await act('run', { sql: "UPDATE wp_posts SET post_title = 'd' WHERE ID = 10" });
  html = await act('run', { sql: 'UPDATE wp_posts SET note = SLEEP(30) WHERE ID = 10' });
  assert.match(html, /Stopped after .*nothing in it was kept/);
  assert.ok(!/In a transaction/.test(html));
  // MySQL commits a transaction on ALTER: refused inside one.
  html = await act('run', { sql: "UPDATE wp_posts SET post_title = 'e' WHERE ID = 10" });
  html = await act('run', { sql: 'ALTER TABLE wp_posts ADD x int' });
  assert.match(html, /MySQL saves \(commits\) an open transaction at once/);
  await act('rollback');
  // A BEGIN typed in the SQL (Transaction not ticked) holds the connection too.
  await act('tx');
  html = await act('run', { sql: "START TRANSACTION; UPDATE wp_posts SET post_title = 'f' WHERE ID = 10" });
  assert.match(html, /In a transaction/);
  await openTable('wp_posts');
  html = await act('grid-save', { grid: 'rows', changes: JSON.stringify({ updates: [{ row: 0, values: { 2: 'y' } }] }) });
  assert.match(html, /has a transaction open on this database: Commit or Roll back there first/);
  // Read again, or the login changed: not while it is open.
  html = await act('refresh-all');
  assert.match(html, /has a transaction open: Commit or Roll back there first/);
});

test('export of a result runs only the SELECT it came from; grid changes of rows read again since are refused', async () => {
  const { P, act, openTable } = await devServer({ shop: WP });
  await act('new-query');
  let html = await act('run', { sql: "UPDATE wp_posts SET post_title = 'x' WHERE ID = 10;\nSELECT ID, post_title FROM `shop`.`wp_posts`" });
  html = await act('export-result');
  assert.equal(P.record.db.exports.at(-1).sql, 'SELECT ID, post_title FROM `shop`.`wp_posts`', 'not the UPDATE again');
  html = await act('run', { sql: 'CALL make_report()' });
  html = await act('export-result');
  assert.match(html, /Export works on the result of a SELECT|exporting runs it again/);
  await openTable('wp_posts');
  const version = P.record.grids.rows.version;
  await act('grid-page', { dir: 'next' });
  html = await act('grid-save', { grid: 'rows', changes: JSON.stringify({ version, updates: [{ row: 0, values: { 2: 'y' } }] }) });
  assert.match(html, /The rows were read again since these changes were made, so nothing was saved/);
});

test('real SQLite: Undo leaves a row someone changed since; deletes that cascade are said and those tables backed up; long values replaced whole', async () => {
  const S = await realSqlite();
  S.db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, author INTEGER REFERENCES people(id) ON DELETE CASCADE, body TEXT);
    INSERT INTO people VALUES (1, 'Ana'), (2, 'Ben');
    INSERT INTO posts VALUES (10, 1, 'a'), (11, 2, 'b');`);
  // As FilePilot gives values: text over 256 KB cut, with its size.
  const query = (sql, params) => S.query(sql, params).map((r) => ({ ...r, rows: r.rows.map((row) => row.map((v) => (typeof v === 'string' && Buffer.byteLength(v) > 262144 ? { $text: v.slice(0, 262144), size: Buffer.byteLength(v) } : v))) }));
  const P = await loadPlugin({ dir, files: { '/data/app.sqlite': 'SQLite format 3' }, database: { query } });
  await P.runCommand('open-sqlite', [{ path: '/data/app.sqlite' }]);
  const place = { state: P.record.tabs.at(-1).state };
  const act = async (action, values = {}) => (await P.panelAction('browser', action, values, place)).html;
  let html = await P.renderPanel('browser', place);
  const open = (name) => act(html.match(new RegExp(`data-action="(open:[^"]+)"[^>]*data-filter-text="[^"]* ${name}"`))[1]);

  await open('people');
  const g = P.record.grids.rows;
  const peopleTab = g.version.split(':')[0];
  assert.match(g.confirmDelete, /Deleting rows of people also deletes the rows pointing to them in posts/);
  await act('grid-save', { grid: 'rows', changes: JSON.stringify({ version: g.version, updates: [{ row: 0, values: { 1: 'Anna' } }] }) });
  // Someone changes the row after: Undo leaves it.
  S.db.exec("UPDATE people SET name = 'Ann (site)' WHERE id = 1");
  html = await act('tool:changes');
  html = await act('undo:0');
  assert.match(html, /name changed since it was saved \(now Ann \(site\)\).*nothing was changed/);
  assert.equal(S.db.prepare('SELECT name FROM people WHERE id = 1').get().name, 'Ann (site)');
  // As saved: undone.
  S.db.exec("UPDATE people SET name = 'Anna' WHERE id = 1");
  html = await act('undo:0');
  assert.match(html, /Undone/);
  assert.equal(S.db.prepare('SELECT name FROM people WHERE id = 1').get().name, 'Ana');
  // A delete that cascades: posts backed up with people.
  html = await act(`tab:${peopleTab}`);
  const g2 = P.record.grids.rows;
  await act('grid-save', { grid: 'rows', changes: JSON.stringify({ version: g2.version, deletes: [1] }) });
  assert.deepEqual(plain(P.record.db.snapshotTables.at(-1)), ['people', 'posts'], 'posts backed up with people');
  assert.equal(S.db.prepare('SELECT count(*) n FROM posts').get().n, 1);

  // Find and replace in a value longer than a cell: read whole, replaced, written whole.
  const long = `${'x'.repeat(300000)} https://old.test ${'y'.repeat(10)}`;
  S.db.prepare('UPDATE posts SET body = ? WHERE id = 10').run(long);
  await act('tool:replace');
  html = await act('replace-run', { find: 'https://old.test', repl: 'https://new.test' });
  assert.equal(S.db.prepare('SELECT body FROM posts WHERE id = 10').get().body, long.replace('https://old.test', 'https://new.test'));
});

test('workflow blocks that need FilePilot 0.9.1 say so on 0.9.0, before they do anything', async () => {
  const log = [];
  const P = await loadPlugin({ dir, connections: [{ id: 'p1', name: 'Live', protocol: 'sftp' }], database: { query: pretendServer({ shop: WP, dev: WP }, log) } });
  await P.panelAction('databases', 'add-save', { label: 'Shop', engine: 'mysql', via: 'p1', host: '', port: '', user: 'root', password: 'pw', database: 'shop', tls: 'prefer' }, { server: null });
  log.length = 0;
  await assert.rejects(P.runStep('restore', { database: 'Shop', file: P.place('C:/x.sql') }, { without: ['importDatabase'] }), /needs FilePilot 0\.9\.1/);
  await assert.rejects(P.runStep('copy', { from: 'Shop', to: 'Shop', toWhich: 'dev' }, { without: ['copyDatabase'] }), /needs FilePilot 0\.9\.1/);
  await assert.rejects(P.runStep('staging', { from: 'Shop', to: 'Shop', toWhich: 'dev' }, { without: ['copyDatabase'] }), /needs FilePilot 0\.9\.1/);
  assert.deepEqual(log, [], 'nothing asked of the database');
});

test('workflow steps put the shared connection back on their database first (a tab may have moved it with USE)', async () => {
  const log = [];
  const P = await loadPlugin({ dir, connections: [{ id: 'p1', name: 'Live', protocol: 'sftp' }], database: { query: pretendServer({ shop: WP, dev: WP }, log) } });
  await P.panelAction('databases', 'add-save', { label: 'Shop', engine: 'mysql', via: 'p1', host: '', port: '', user: 'root', password: 'pw', database: 'shop', tls: 'prefer' }, { server: null });
  // A tab's SQL moved the connection to dev.
  const place = { state: P.record.tabs[0].state };
  await P.renderPanel('browser', place);
  await P.panelAction('browser', 'node', {}, place);
  log.length = 0;
  const lastUse = () => log.map((x) => x.sql).filter((x) => /^USE /.test(x)).at(-1);
  await P.runStep('backup', { database: 'Shop', folder: P.place('C:/backups'), name: '{database}.sql.gz' });
  assert.equal(lastUse(), 'USE `shop`', 'the backup is of shop, as its file says');
  assert.equal(P.record.db.dumps.at(-1).path, 'C:/backups/shop.sql.gz');
  await P.runStep('backup', { database: 'Shop', which: 'dev', folder: P.place('C:/backups'), name: '{database}.sql.gz' });
  assert.equal(lastUse(), 'USE `dev`');
  await P.runStep('query', { database: 'Shop', sql: 'SELECT 1' });
  assert.equal(lastUse(), 'USE `shop`', 'back on shop after the backup of dev');
});

test('workflow steps: not on a database an SQL tab holds a transaction on; production only when the workflow may', async () => {
  const log = [];
  const P = await loadPlugin({ dir, connections: [{ id: 'p1', name: 'Live', protocol: 'sftp', production: true }], database: { query: pretendServer({ shop: WP }, log) } });
  await P.panelAction('databases', 'add-save', { label: 'Shop', engine: 'mysql', via: 'p1', host: '', port: '', user: 'root', password: 'pw', database: 'shop', tls: 'prefer' }, { server: null });
  await assert.rejects(P.runStep('query', { database: 'Shop', sql: "UPDATE wp_posts SET post_title = 'x'" }), /production server: this workflow may not change production servers/);
  const r = await P.runStep('query', { database: 'Shop', sql: 'SELECT 1' });
  assert.ok(r, 'reading is fine');
  await P.runStep('query', { database: 'Shop', sql: "UPDATE wp_posts SET post_title = 'x'" }, { allowProduction: true });
  // A transaction open in an SQL tab: the step waits for it.
  const place = { state: P.record.tabs[0].state };
  const act = async (action, values = {}) => (await P.panelAction('browser', action, values, place)).html;
  await P.renderPanel('browser', place);
  await act('new-query');
  await act('tx');
  await act('run', { sql: "UPDATE wp_posts SET post_title = 'y' WHERE ID = 10" });
  // Production: Run says so first.
  assert.match(await act('run-anyway'), /In a transaction/);
  await assert.rejects(P.runStep('query', { database: 'Shop', sql: "UPDATE wp_posts SET post_title = 'z'" }, { allowProduction: true }), /has a transaction open on Shop/);
});
