# Changes

## 1.0.0

- MySQL / MariaDB, PostgreSQL (CockroachDB too) and SQLite, through a saved SSH connection or directly.
- **Open this site's database** from `wp-config.php`, `.env` (Laravel, `DATABASE_URL`) and Joomla's `configuration.php`.
- A tab per server: its databases with their tables on the left, tabs for tables and SQL on the right; other sites' databases on the server found in their settings files.
- Rows as a spreadsheet: select, drag, type to edit, fill down, copy and paste, undo, right-click; changes saved together with Show SQL first.
- Sort, search and filter rows, structure, SQL tabs with results in a sheet.
- Export rows (CSV, JSON, SQL), back up (`.sql.gz`), import `.sql` files (mysqldump, pg_dump).
- Find and replace that keeps WordPress's serialized values valid.
- SQLite files on this computer and on servers (a copy, saved back on request).
- Workflow blocks: back up, export rows, run SQL.
