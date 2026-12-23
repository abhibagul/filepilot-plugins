# Changes

## 1.0.0

- MySQL / MariaDB, PostgreSQL (CockroachDB too) and SQLite, through a saved SSH connection or directly.
- **Open this site's database** from `wp-config.php`, `.env` (Laravel, `DATABASE_URL`) and Joomla's `configuration.php`.
- A tab per server: its databases with their tables on the left, tabs for tables and SQL on the right; other sites' databases on the server found in their settings files.
- Rows as a spreadsheet: select, drag, type to edit, fill down, copy and paste, undo, right-click; changes saved together with Show SQL first.
- Sort, search and filter rows, structure, SQL tabs with results in a sheet.
- Export rows (CSV, JSON, SQL), back up (`.sql.gz`), import `.sql` files (mysqldump, pg_dump).
- Find and replace that keeps WordPress's serialized values valid.
- Columns edited with a fitting editor: lists for ENUM and for linked rows (WordPress's links too), dates, yes/no, JSON; ↗ opens the linked row.
- Saved grid changes listed to undo; **Backups FilePilot made** by itself before imports, find and replace, clean-ups, bulk deletes and column changes, to restore.
- SQL tabs with the app's editor (table and column names to complete), Run selection, Explain, Format, Transactions, Saved SQL; SQL that changes every row or 1,000 rows or more is shown first.
- Structure: add, change and remove columns and indexes; New table; Related tables.
- Import a CSV file (Excel, Sheets) into a table, its columns matched by name.
- Read only, held by the server; pinned tables; a table beside another; Ctrl+P to open a table.
- WordPress tools: the site's address, passwords and a new administrator, turn plugins off and on, switch theme, clean-up, what loads on every page, optimize.
- Compare two databases and copy one into another; users and permissions; what runs now.
- SQLite files on this computer and on servers (a copy, saved back on request).
- Workflow blocks: back up, export rows, run SQL.
