// Database explorer: MySQL / MariaDB, PostgreSQL and SQLite in FilePilot.
// Databases are reached through a saved SSH connection (so the one only the
// server can reach works) or directly. A side panel lists them; each opens
// in a tab with its tables, their rows (edit, add, delete), their structure,
// an SQL editor, exports, backups and imports, and a find-and-replace that
// keeps WordPress's serialized values intact. Right-click a site's
// wp-config.php or .env to open its database; workflow blocks back up,
// export and run SQL.

import { esc } from '../../../shared/html.js';
import { isLocalHost, parseDbUrl, parseEnv, parseJoomla, parseSiteConfig, parseWpConfig, phpString, splitHost } from './config.js';
import { cellText, likeAnywhere, replaceIn, serialize, size, unserialize } from './values.js';
import { changesData, countFor, fileName, formatSql, isTextType, onlyRowChanges, qi, splitSql, sqlCode, statementsOf, tableRef, transactionAfter, withoutWhere } from './sql.js';
import { alterColumnSql, columnDef, columnLine, createTableSql, csvInserts, defaultLiteral, groupInserts, keptAttributes, matchColumns, schemaDiff, undoStatements } from './schema-sql.js';
import { searchWhere, serverOf } from './describe.js';
import { changeStatements, keyWhere } from './rows.js';
import { guardProduction } from './table-tab.js';
import { changedTable } from './query-tab.js';
import { layoutDiagram, linkPath } from './diagram.js';
import { addressPairs } from './copy-replace.js';
import { enumOptions, wpLinks, wpPrefixOf } from './wordpress.js';
import './panel.js';
import './commands.js';
import './steps.js';

if (typeof module !== 'undefined')
  module.exports = { sqlCode, splitSql, transactionAfter, esc, qi, tableRef, splitHost, phpString, parseWpConfig, parseEnv, parseDbUrl, parseJoomla, parseSiteConfig, isLocalHost, unserialize, serialize, replaceIn, likeAnywhere, cellText, size, changesData, isTextType, fileName, searchWhere, keyWhere, groupInserts, columnLine, keptAttributes, serverOf, guardProduction, addressPairs, layoutDiagram, linkPath, enumOptions, wpLinks, wpPrefixOf, formatSql, statementsOf, onlyRowChanges, withoutWhere, countFor, changedTable, matchColumns, schemaDiff, undoStatements, columnDef, defaultLiteral, alterColumnSql, createTableSql, csvInserts, changeStatements };
