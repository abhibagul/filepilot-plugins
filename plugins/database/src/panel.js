// The database tab's panel: drawing it and what its buttons do.

import { plural } from '../../../shared/format.js';
import { changesData, countFor, formatSql, onlyRowChanges, qi, splitSql, tableRef, transactionAfter, withoutWhere } from './sql.js';
import { addEntry } from './saved.js';
import { connect, first, letGo, opened, q } from './open.js';
import { describe, engineOf } from './describe.js';
import { BIG_CHANGE, HISTORY, PAGE_SIZES, SQL_ROWS, TOOL_TABS, loadNodes, newQueryTab, nodeOf, nodeTables, openTableTab, saveWs, toolTab, wsEntries, wsKey, wsOf } from './workspace.js';
import { changeStatements, loadRows, previewOf, rememberChanges, rowsChanged, runTogether } from './rows.js';
import { LOST_TX, connectionMark, stillMarked, tableKey, txTabOn } from './transactions.js';
import { prefixOf } from './draw.js';
import { renderBrowser } from './browser.js';
import { ROWS_ONLY, VIEW_ONLY, cascadesOf, dataChanged } from './table-tab.js';
import { changedTable } from './query-tab.js';
import { findReplace } from './copy-replace.js';
import { backupFirst } from './backups.js';
import { moreActions } from './actions.js';
import { findSiteDbs, readForm, saveFound } from './side-panel.js';

FilePilotAPI.registerPanel('browser', {
  title: 'Database',
  icon: 'Database',
  render: renderBrowser,
  async onAction(action, values, ctx) {
    const state = (ctx && ctx.state) || {};
    const ws = wsOf(wsKey(state));
    const list = await wsEntries(state);
    if (ws.nodes === null) await loadNodes(ws, list);
    ws.note = null;
    const say = (kind, text) => (ws.note = { kind, text });
    let tab = ws.tabs.find((t) => t.id === ws.active) || null;
    // The table shown beside the active one: its grid's actions are its own.
    if (values.grid === 'beside' && tab && tab.beside) tab = ws.tabs.find((t) => t.id === tab.beside) || tab;
    if (tab && tab.kind === 'query' && typeof values.sql === 'string') tab.sql = values.sql;
    if (typeof values.qtables === 'string') ws.quickText = values.qtables;
    if (tab && tab.kind === 'replace') {
      if (typeof values.find === 'string') tab.find = values.find;
      if (typeof values.repl === 'string') tab.repl = values.repl;
      if (typeof values.onlyPrefix === 'boolean') tab.onlyPrefix = values.onlyPrefix;
    }
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    const curNode = () => nodeOf(ws, (tab && tab.node) || ws.current) || (ws.nodes || []).find((n) => !n.error) || null;
    try {
      // An SQL tab's open transaction holds the connection every tab of its database shares: another change
      // now would join it (or, in MySQL, commit it). Refused until it is committed or rolled back.
      const here = curNode();
      const open = here && here.entry ? txTabOn(here.entry.id) : null;
      const txTab = open && open !== tab ? open : null;
      // These close the connection (and the transaction on it), or move the tab's transaction to another.
      if (/^(refresh-all|retry)$/.test(verb)) {
        const busy = list.map((x) => txTabOn(x.id)).find(Boolean);
        if (busy) throw new Error(`${busy.label} has a transaction open: Commit or Roll back there first`);
      }
      if (verb === 'qnode' && tab && tab.txOpen) throw new Error('This tab has a transaction open on its database: Commit or Roll back first');
      if (txTab && !VIEW_ONLY.has(verb) && !/^(run|run-sel|run-anyway|commit|rollback)$/.test(verb) && !(verb === 'tool' && arg !== 'import')) throw new Error(`${txTab.label} has a transaction open on this database: Commit or Roll back there first`);
      if (txTab && /^(run|run-sel|run-anyway)$/.test(verb) && changesData(String(values.sql || ''))) throw new Error(`${txTab.label} has a transaction open on this database: Commit or Roll back there first, or run this there`);
      switch (verb) {
        case 'node': {
          const n = nodeOf(ws, arg);
          if (!n) break;
          if (n.error) {
            ws.current = n.key;
            break;
          }
          ws.expanded[n.key] = !(ws.expanded[n.key] && ws.current === n.key);
          ws.current = n.key;
          break;
        }
        case 'open': {
          const [nodeKey, idx] = [arg.slice(0, arg.lastIndexOf('#')), Number(arg.slice(arg.lastIndexOf('#') + 1))];
          const n = nodeOf(ws, nodeKey);
          const t = n && (ws.tables[n.key] || [])[idx];
          if (t) openTableTab(ws, n, t);
          break;
        }
        case 'all-tables':
          ws.allTables = { ...(ws.allTables || {}), [arg]: true };
          break;
        case 'tab':
          ws.active = arg;
          if (ws.tabs.find((t) => t.id === arg)) ws.current = ws.tabs.find((t) => t.id === arg).node || ws.current;
          break;
        case 'close': {
          const closing = ws.tabs.find((t) => t.id === arg);
          if (closing && closing.kind === 'query' && closing.txOpen) {
            const cn = nodeOf(ws, closing.node);
            if (cn && (await stillMarked(cn.entry, closing.txMark))) await q(cn.entry, 'ROLLBACK').catch(() => {});
            closing.txOpen = false;
            say('info', `${closing.label} was closed and its transaction rolled back: nothing it changed was kept.`);
          }
          const at = ws.tabs.findIndex((t) => t.id === arg);
          ws.tabs = ws.tabs.filter((t) => t.id !== arg);
          if (ws.active === arg) ws.active = (ws.tabs[Math.min(at, ws.tabs.length - 1)] || {}).id || null;
          break;
        }
        case 'new-query': {
          const n = curNode();
          newQueryTab(ws, n ? n.key : null, n && engineOf(n.entry) === 'mysql' ? `SELECT *\nFROM ${(ws.tables[n.key] || [])[0] ? qi('mysql', ws.tables[n.key][0].name) : 'my_table'}\nLIMIT 100;` : 'SELECT 1;');
          break;
        }
        case 'refresh-all': {
          for (const e of list) await letGo(e.id);
          ws.nodes = null;
          ws.tables = {};
          for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
          break;
        }
        case 'retry': {
          await letGo(arg);
          ws.nodes = null;
          break;
        }
        case 'scan': {
          const server = state.server || (list[0] && list[0].via);
          if (!server) break;
          ws.found = await findSiteDbs(server);
          say('ok', ws.found.length ? `Found ${plural(ws.found.length, 'more database')} on this server.` : 'No other sites’ databases found on this server.');
          break;
        }
        case 'found': {
          const f = (ws.found || [])[Number(arg)];
          const server = state.server || (list[0] && list[0].via);
          if (!f || !server) break;
          const e = await saveFound(server, f);
          ws.found = ws.found.filter((x) => x !== f);
          ws.nodes = null;
          await loadNodes(ws, await wsEntries(state));
          const n = (ws.nodes || []).find((x) => x.entry.id === e.id && !x.error);
          if (n) {
            ws.expanded[n.key] = true;
            ws.current = n.key;
          }
          break;
        }
        case 'view':
          if (tab) tab.view = arg;
          break;
        case 'search':
          if (tab) {
            tab.search = String(values.search || '').trim();
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'filter-open':
          if (tab) tab.filterOpen = !tab.filterOpen;
          break;
        case 'filter-add': {
          if (!tab) break;
          const op = String(values.fop || '=');
          const v = String(values.fval || '');
          if (op === 'raw') {
            if (!v.trim()) throw new Error('Write the condition, e.g. id > 100');
            tab.filters.push({ raw: v.trim() });
          } else if (op === 'null') tab.filters.push({ column: String(values.fcol), isNull: true });
          else if (op === 'contains') tab.filters.push({ column: String(values.fcol), contains: v });
          else tab.filters.push({ column: String(values.fcol), value: v });
          tab.filterOpen = false;
          tab.page = 0;
          tab.loads += 1;
          break;
        }
        case 'unfilter':
          if (tab) {
            tab.filters.splice(Number(arg), 1);
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'grid-size':
        case 'size':
          if (tab) {
            tab.size = PAGE_SIZES.includes(Number(values.size)) ? Number(values.size) : 100;
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'grid-page':
        case 'page':
          if (tab) {
            tab.page = (arg || values.dir) === 'prev' ? Math.max(0, tab.page - 1) : tab.page + 1;
            tab.loads += 1;
          }
          break;
        case 'reload-tab':
          if (tab) {
            if (tab.table && ws.descs) delete ws.descs[`${tab.node}#${tab.table.name}`];
            tab.desc = null;
            tab.rels = null;
            tab.into = null;
            tab.triggers = null;
            tab.links = null;
            tab.items = null;
            tab.open = {};
            tab.loads = (tab.loads || 0) + 1;
          }
          break;
        case 'grid-sort': {
          if (!tab) break;
          if (tab.kind === 'query') tab.sort[tab.resultIdx] = { column: Number(values.column), dir: values.dir === 'desc' ? 'desc' : 'asc' };
          else {
            tab.sort = { column: String(values.name), dir: values.dir === 'desc' ? 'desc' : 'asc' };
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        }
        case 'grid-filter':
          if (tab && tab.kind === 'table') {
            tab.filters.push(values.isNull === 'true' ? { column: String(values.name), isNull: true } : { column: String(values.name), value: String(values.value) });
            tab.page = 0;
            tab.loads += 1;
          }
          break;
        case 'grid-preview':
        case 'grid-save': {
          if (!tab || tab.kind !== 'table') break;
          const e = curNode().entry;
          const d = tab.desc || (tab.desc = await describe(e, tab.table));
          const changes = JSON.parse(String(values.changes || '{}'));
          // Changes are by row number: of the rows the grid was given. Rows read again since are others.
          if (changes.version && changes.version !== `${tab.id}:${tab.shownKey || tab.loads}`) throw new Error('The rows were read again since these changes were made, so nothing was saved: make them again');
          const stmts = changeStatements(engineOf(e), tab, d, changes);
          if (verb === 'grid-preview') {
            tab.preview = previewOf(stmts, engineOf(e)) || '(nothing to change)';
            return true;
          }
          if (!stmts.length) break;
          if (e.readOnly) throw new Error('This database is open read only: turn Read only off in its overview to change it');
          const deletes = stmts.filter((x) => /^DELETE /.test(x.sql)).length;
          // Rows other tables point to ON DELETE CASCADE take theirs with them: those tables backed up too.
          // Asked again (not the kept ones): it is about to delete.
          const cascades = deletes ? await cascadesOf(e, tab.table, ws.tables[tab.node] || []).catch(() => []) : [];
          if (deletes >= 10 || cascades.length) await backupFirst(ws, tab.node, `before deleting ${plural(deletes, 'row')} of ${tab.table.name}`, [tableKey(e, tab.table), ...cascades.map((c) => tableKey(e, { schema: c.schema, name: c.table }))]);
          const results = await runTogether(e, stmts);
          await rememberChanges(ws, tab, stmts, results, e, d);
          const missed = results.filter((r) => r && rowsChanged(r) === 0).length;
          tab.preview = null;
          tab.loads += 1;
          say(missed ? 'warn' : 'ok', missed ? `Saved, but ${plural(missed, 'row')} had changed meanwhile and stayed as it was. The rows are read again.` : `Saved ${plural(stmts.length, 'change')}.`);
          break;
        }
        case 'qnode':
          if (tab && tab.kind === 'query') tab.node = String(values.qnode || tab.node);
          break;
        case 'run':
        case 'run-sel':
        case 'explain':
        case 'run-anyway': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          if (!n) throw new Error('Choose a database on the left first');
          const picked = verb === 'run-anyway' ? tab.ranSel : verb !== 'run' ? String(values.sql_selection || '').trim() : '';
          let sql = picked || String(tab.sql || '').trim();
          if (!sql) throw new Error('Write SQL to run');
          const engine = engineOf(n.entry);
          if (verb === 'explain') {
            const one = splitSql(sql, engine)[0];
            if (!one || !/^(select|with|update|delete|insert)\b/i.test(one.code)) throw new Error('Explain works on a SELECT, UPDATE, DELETE or INSERT');
            sql = `${engine === 'sqlite' ? 'EXPLAIN QUERY PLAN' : 'EXPLAIN'} ${one.sql}`;
          }
          tab.ranSel = picked || '';
          const info = opened.get(n.entry.id) ? opened.get(n.entry.id).info : null;
          // EXPLAIN (without ANALYZE) shows the plan only.
          const changes = verb !== 'explain' && changesData(sql, engine);
          if (changes && n.entry.readOnly) throw new Error('This database is open read only: unlock it in the overview to change data');
          // The tab's transaction: still on the connection it began on (else the server rolled it back with that one)?
          if (tab.txOpen && !(await stillMarked(n.entry, tab.txMark))) {
            tab.txOpen = false;
            tab.txMark = null;
            throw new Error(`${LOST_TX} Nothing was run now: run it again to run it without one, or tick Transaction first.`);
          }
          const stmts = splitSql(sql, engine);
          const opening = verb !== 'explain' && tab.tx && !tab.txOpen && changes;
          const after = transactionAfter(stmts, engine, tab.txOpen || opening);
          if (engine === 'mysql' && (tab.txOpen || opening) && after.ddlInside) throw new Error('MySQL saves (commits) an open transaction at once when it runs CREATE, ALTER, DROP, RENAME, TRUNCATE or LOCK TABLES: Commit or Roll back first (or untick Transaction), then run it');
          // Before changing rows: how many, and a word when it is every row or production.
          if (verb !== 'run-anyway' && changes) {
            const bare = withoutWhere(sql);
            // Counted where the SQL will run: its database (MySQL) or schema (PostgreSQL).
            const pre0 = engine === 'mysql' && n.where ? `USE ${qi('mysql', n.where)};\n` : engine === 'postgres' && n.where ? `SET search_path TO ${qi('postgres', n.where)}, public;\n` : '';
            const countSql = countFor(sql);
            let count = null;
            if (countSql) count = Number(first((await q(n.entry, pre0 + countSql).catch(() => [])).slice(pre0 ? 1 : 0)));
            const many = count !== null && !Number.isNaN(count) && count >= BIG_CHANGE;
            if (bare.length || many || (info && info.production)) {
              tab.pending = { count: Number.isNaN(count) ? null : count, bare: bare.length > 0, production: !!(info && info.production) };
              break;
            }
          }
          const risky = tab.pending && (tab.pending.bare || (tab.pending.count || 0) >= BIG_CHANGE);
          tab.pending = null;
          if (risky && !tab.txOpen) {
            const target = changedTable(sql);
            await backupFirst(ws, n.key, `before ${sql.replace(/\s+/g, ' ').slice(0, 40)}`, target ? [tableKey(n.entry, target.includes('.') ? { schema: target.split('.')[0], name: target.split('.').pop() } : { schema: n.where, name: target })] : undefined);
          }
          // In the same call as the SQL: a new connection (after an idle one was closed) gets it too.
          let pre = engine === 'mysql' && n.where ? `USE ${qi('mysql', n.where)};\n` : engine === 'postgres' && n.where ? `SET search_path TO ${qi('postgres', n.where)}, public;\n` : '';
          if (opening) pre += engine === 'mysql' ? 'START TRANSACTION;\n' : 'BEGIN;\n';
          // A transaction this run leaves open (the tab's, or a BEGIN of its own): its connection marked first.
          const wasOpen = !!tab.txOpen;
          const mark = wasOpen ? tab.txMark : after.open ? await connectionMark(n.entry) : null;
          if (verb !== 'explain') ws.history = [sql, ...(ws.history || []).filter((h) => h !== sql)].slice(0, HISTORY);
          const t0 = Date.now();
          // What runs now, for Stop (pressed while this waits: data-while-busy).
          ws.running = { entry: n.entry.id, tab: tab.id };
          try {
            const skip = (pre.match(/;\n/g) || []).length;
            // In a transaction, a long result is counted further before FilePilot gives up on it (and the connection with it).
            const res = (await q(n.entry, pre + sql, null, after.open || wasOpen ? 5000 : SQL_ROWS)).slice(skip);
            tab.txOpen = after.open;
            tab.txMark = after.open ? mark : null;
            tab.results = res.filter((r) => r.columns.length);
            // The statement each result came from (to export it), when each statement gave one.
            tab.resultSql = res.length === stmts.length ? res.map((r, k) => (r.columns.length ? stmts[k].sql : null)).filter((x, k) => res[k].columns.length) : null;
            tab.messages = res.map((r, k) => ({ text: r.columns.length ? `Statement ${k + 1}: ${plural(r.rowCount, 'row')}` : `Statement ${k + 1}: ${plural(r.rowsAffected, 'row')} changed${r.lastInsertId ? `, new id ${r.lastInsertId}` : ''}` }));
            tab.resultIdx = 0;
            tab.timing = `${Date.now() - t0} ms`;
            if (changes) {
              ws.tables = {};
              for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
            }
            // A result far too long ends its connection (FilePilot opens another): the transaction went with it.
            if (tab.txOpen && !(await stillMarked(n.entry, mark))) {
              tab.txOpen = false;
              tab.txMark = null;
              tab.messages.push({ text: LOST_TX, bad: true });
              say('error', LOST_TX);
            }
          } catch (err) {
            tab.results = [];
            tab.resultSql = null;
            const stopped = /^Stopped/.test(String((err && err.message) || err));
            // Still on the connection the transaction began on? Stop, a lost connection or a too long result end it.
            const lost = (wasOpen || after.open) && mark !== null && !(await stillMarked(n.entry, mark));
            // A transaction this run began (Transaction ticked, or its own BEGIN) failed with it: rolled back, or
            // PostgreSQL would refuse everything after on this connection (every tab of this database shares it).
            const began = !wasOpen && after.open;
            if (began && !lost) await q(n.entry, 'ROLLBACK').catch(() => {});
            if (lost || began) {
              tab.txOpen = false;
              tab.txMark = null;
            }
            const why = (err && err.message) || String(err);
            tab.messages = stopped
              ? [{ text: `Stopped after ${((Date.now() - t0) / 1000).toFixed(1)} s: the server cancelled the query.${lost ? ` ${LOST_TX}` : began ? ' Nothing was kept: the transaction it began was rolled back.' : tab.txOpen ? ' The transaction is still open: Commit or Roll back.' : changes ? ' Rows it changed before stopping stay changed, unless it ran in a transaction.' : ''}`, bad: lost }]
              : [{ text: `${why}${lost ? ` ${LOST_TX}` : began ? ' Nothing was kept: the transaction was rolled back.' : tab.txOpen && engine === 'postgres' ? ' PostgreSQL now refuses everything in this transaction: Roll back.' : ''}`, bad: true }];
            if (stopped) say(lost ? 'error' : 'info', lost ? LOST_TX : 'Stopped.');
            tab.timing = `${Date.now() - t0} ms`;
          } finally {
            ws.running = null;
          }
          tab.sort = {};
          tab.ran = (tab.ran || 0) + 1;
          break;
        }
        case 'stop': {
          // Comes while Run still waits: cancel what it waits for, on the server.
          const r = ws.running;
          const o = r && opened.get(r.entry);
          if (!o) break;
          const took = await FilePilotAPI.db.cancel(o.handle).catch(() => false);
          if (!took) say('info', 'Asked to stop: it stops at the end of the statement running now.');
          break;
        }
        case 'history':
          if (tab && tab.kind === 'query') tab.sql = (ws.history || [])[Number(arg)] || tab.sql;
          break;
        case 'format':
          if (tab && tab.kind === 'query') tab.sql = formatSql(tab.sql || '');
          break;
        case 'tx':
          if (!tab || tab.kind !== 'query') break;
          if (tab.txOpen) throw new Error('Commit or roll back first');
          tab.tx = !tab.tx;
          break;
        case 'commit':
        case 'rollback': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          if (!tab.txOpen) throw new Error('No transaction is open in this tab');
          if (!(await stillMarked(n.entry, tab.txMark))) {
            tab.txOpen = false;
            tab.txMark = null;
            throw new Error(`${LOST_TX}${verb === 'commit' ? ' Nothing was committed: run its SQL again to make the changes.' : ''}`);
          }
          try {
            await q(n.entry, verb === 'commit' ? 'COMMIT' : 'ROLLBACK');
            say('ok', verb === 'commit' ? 'Committed: the changes are saved.' : 'Rolled back: nothing was changed.');
          } catch (err) {
            // A commit that fails (a constraint checked at the end) ends the transaction with nothing kept.
            if (verb === 'commit') await q(n.entry, 'ROLLBACK').catch(() => {});
            throw new Error(`${verb === 'commit' ? 'The commit failed, so nothing was saved' : 'Rolling back failed'}: ${(err && err.message) || err}`);
          } finally {
            tab.txOpen = false;
            tab.txMark = null;
          }
          ws.tables = {};
          for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
          break;
        }
        case 'snip-save': {
          if (!tab || tab.kind !== 'query') break;
          const sql = String(tab.sql || '').trim();
          if (!sql) throw new Error('Write SQL to keep');
          const name = String(values.snipname || '').trim() || sql.replace(/\s+/g, ' ').slice(0, 50);
          ws.snippets = [{ name, sql }, ...(ws.snippets || []).filter((x) => x.name !== name)].slice(0, 50);
          say('ok', `Kept “${name}” in Saved.`);
          break;
        }
        case 'snip':
          if (tab && tab.kind === 'query' && ws.snippets && ws.snippets[Number(arg)]) tab.sql = ws.snippets[Number(arg)].sql;
          break;
        case 'snip-del':
          if (ws.snippets) ws.snippets.splice(Number(arg), 1);
          break;
        case 'result':
          if (tab && tab.kind === 'query') tab.resultIdx = Number(arg);
          break;
        case 'export-result': {
          if (!tab || tab.kind !== 'query') break;
          const n = nodeOf(ws, tab.node) || curNode();
          const engine = engineOf(n.entry);
          // Exporting runs the statement again: only the one that gave this result, and only one that changes nothing.
          const stmt = tab.resultSql && tab.resultSql[Math.min(tab.resultIdx || 0, tab.resultSql.length - 1)];
          if (!stmt) throw new Error('Export works on the result of a SELECT: run it in a tab of its own, then export');
          if (changesData(stmt, engine)) throw new Error('That result came from SQL that changes data, and exporting runs it again: export a SELECT');
          const o = await connect(n.entry);
          if (engine === 'mysql' && n.where) await q(n.entry, `USE ${qi('mysql', n.where)}`);
          else if (engine === 'postgres' && n.where) await q(n.entry, `SET search_path TO ${qi('postgres', n.where)}, public`);
          const r = await FilePilotAPI.db.export(o.handle, { sql: stmt, format: 'csv', name: 'result' });
          if (r) say('ok', `Exported ${plural(r.rows, 'row')} to ${r.path}.`);
          break;
        }
        case 'export': {
          if (!tab || tab.kind !== 'table') break;
          const e = curNode().entry;
          const o = await connect(e);
          const rows = tab.shown || (await loadRows(e, tab, tab.desc || (tab.desc = await describe(e, tab.table))));
          const engine = engineOf(e);
          const sql = rows.sql.replace(/^SELECT rowid AS [^,]+, \*/, 'SELECT *');
          const r = await FilePilotAPI.db.export(o.handle, { sql, params: rows.params.length ? rows.params : undefined, format: arg, table: arg === 'sql' ? (engine === 'postgres' ? `${tab.table.schema}.${tab.table.name}` : tab.table.name) : undefined, name: tab.table.name });
          if (r) say('ok', `Exported ${plural(r.rows, 'row')} to ${r.path}.`);
          break;
        }
        case 'create-to-sql':
          if (tab && tab.desc) newQueryTab(ws, tab.node, tab.desc.create);
          break;
        case 'empty-table':
        case 'drop-table': {
          if (!tab || tab.kind !== 'table') break;
          const e = curNode().entry;
          const engine = engineOf(e);
          const t = tab.table;
          if (e.readOnly) throw new Error('This database is open read only');
          // SQLite empties with DELETE, which takes rows of tables pointing here ON DELETE CASCADE with it.
          const cascades = engine === 'sqlite' ? await cascadesOf(e, t, ws.tables[tab.node] || []).catch(() => []) : [];
          await backupFirst(ws, tab.node, `before ${verb === 'drop-table' ? 'deleting' : 'emptying'} ${t.name}`, [tableKey(e, t), ...cascades.map((c) => c.table)]);
          await q(e, verb === 'drop-table' ? `DROP TABLE ${tableRef(engine, t)}` : engine === 'sqlite' ? `DELETE FROM ${tableRef(engine, t)}` : `TRUNCATE TABLE ${tableRef(engine, t)}`);
          say('ok', verb === 'drop-table' ? `Deleted the table ${t.name}.` : `Emptied ${t.name}.`);
          delete ws.tables[tab.node];
          if (verb === 'drop-table') ws.tabs = ws.tabs.filter((x) => x !== tab), (ws.active = (ws.tabs[0] || {}).id || null);
          else tab.loads += 1;
          break;
        }
        case 'tool': {
          const n = curNode();
          if (!n || n.error) throw new Error('Choose a database on the left first');
          const e = n.entry;
          const o = await connect(e);
          const engine = engineOf(e);
          if (engine === 'mysql' && n.where) await q(e, `USE ${qi('mysql', n.where)}`);
          if (arg === 'backup' || arg === 'backup-table') {
            const only = arg === 'backup-table' && tab && tab.kind === 'table' ? [engine === 'postgres' && tab.table.schema !== 'public' ? `${tab.table.schema}.${tab.table.name}` : tab.table.name] : undefined;
            const r = await FilePilotAPI.db.dump(o.handle, { tables: only, name: only ? only[0] : n.label });
            if (r) say('ok', `Backed up ${plural(r.tables, 'table')} and ${plural(r.rows, 'row')} to ${r.path}.${r.notes.length ? ' ' + r.notes.join(' ') : ''}`);
          } else if (arg === 'import') {
            if (e.readOnly) throw new Error('This database is open read only');
            const shot = await backupFirst(ws, n.key, 'before an import');
            const r = await FilePilotAPI.db.import(o.handle, { keepGoing: false });
            if (!r && shot) say('info', 'Nothing imported.');
            if (r) {
              say(r.failed ? 'error' : 'ok', `Ran ${plural(r.statements, 'statement')} from ${r.path.split(/[\\/]/).pop()}${r.failed ? `; ${r.failed} failed` : ''}.`);
              ws.tables = {};
              for (const t of ws.tabs) if (t.kind === 'table') ((t.desc = null), (t.loads += 1));
            }
          } else if (arg === 'replace') toolTab(ws, 'replace', n.key, `Find and replace · ${n.label}`);
          else if (arg === 'add') toolTab(ws, 'add', n.key, 'Add a database');
          else if (TOOL_TABS[arg]) toolTab(ws, arg, n.key, `${TOOL_TABS[arg]} · ${n.label}`);
          break;
        }
        case 'replace-dry':
        case 'replace-run': {
          if (!tab || tab.kind !== 'replace') break;
          const n = nodeOf(ws, tab.node);
          const list2 = await nodeTables(ws, n);
          const prefix = n.entry.prefix || prefixOf(list2);
          if (verb === 'replace-run') {
            if (n.entry.readOnly) throw new Error('This database is open read only');
            await backupFirst(ws, n.key, `before replacing ${String(tab.find || '').slice(0, 30)}`);
          }
          tab.report = await findReplace(n.entry, n.where, list2, { find: tab.find || '', repl: tab.repl || '', prefix: tab.onlyPrefix !== false ? prefix : '' }, verb === 'replace-dry');
          if (verb === 'replace-run') say('ok', `Replaced ${plural(tab.report.total, 'value')}.`);
          break;
        }
        case 'add-save': {
          const f = readForm(values);
          if (!f.name) f.name = f.database || f.host || 'Database';
          if (!f.via && !f.host) throw new Error('Give the address of the database server, or reach it through a saved server');
          await addEntry(f, String(values.password || ''));
          ws.tabs = ws.tabs.filter((t) => t.kind !== 'add');
          ws.active = (ws.tabs[0] || {}).id || null;
          ws.nodes = null;
          break;
        }
        case 'add-cancel':
          ws.tabs = ws.tabs.filter((t) => t.kind !== 'add');
          ws.active = (ws.tabs[0] || {}).id || null;
          break;
        default:
          if (!(await moreActions(ws, tab, verb, arg, values, { say, curNode, state, list }))) break;
          break;
      }
    } catch (err) {
      say('error', err.message || String(err));
    }
    // SQL that may change data counts too (Run, Run selection, Run it, Commit, Roll back; a tool tab opened does not).
    const sqlChanges = /^(run|run-sel|run-anyway)$/.test(verb) ? changesData(String(values.sql || '')) : verb === 'commit' || verb === 'rollback';
    const ranSql = /^(run|run-sel|run-anyway)$/.test(verb);
    if (sqlChanges || (!VIEW_ONLY.has(verb) && !(verb === 'tool' && arg !== 'import') && !ranSql)) dataChanged(ws, ranSql ? onlyRowChanges(String(values.sql || '')) : ROWS_ONLY.has(verb));
    await saveWs(wsKey(state), ws);
    return true;
  },
});
