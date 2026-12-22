# Changes

## 1.0.0

- MySQL / MariaDB, PostgreSQL (CockroachDB too) and SQLite, through a saved SSH connection or directly.
- **Open this site's database** from `wp-config.php`, `.env` (Laravel, `DATABASE_URL`) and Joomla's `configuration.php`.
- Tables, rows (page, sort, search, filter, edit, add, delete), structure, SQL with results and history.
- Export rows (CSV, JSON, SQL), back up (`.sql.gz`), import `.sql` files (mysqldump, pg_dump).
- Find and replace that keeps WordPress's serialized values valid.
- SQLite files on this computer and on servers (a copy, saved back on request).
- Workflow blocks: back up, export rows, run SQL.
