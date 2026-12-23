# Changes

## 1.1.0

- **Structure** laid out to read: every column and index in full (the page scrolls, not boxes inside it); a column changed or added in its own row; the table at a glance, related tables both ways (what it points to and what points to it) as links that open them, actions and the danger zone beside; the definition folded away. One column on narrow tabs.
- **Databases panel** reorganised: the server you are on first, with its databases, **Find its sites' databases** (found and opened right there) and Add one by hand; then the other saved databases by server, those reached directly and SQLite files. A database's **Settings** can be changed (the password stays unless a new one is given). Clicking a database opens its server's tab on that database.
- **Drag to resize**: the table list, the SQL editor's height, the column beside Structure, and the two tables of Beside; FilePilot keeps the sizes. (Needs FilePilot 0.9.1; before that they keep their sizes.)
- **Keyboard shortcuts** (with FilePilot 0.9.1): Ctrl+Alt+D shows the Databases panel; Ctrl+Alt+Shift+D opens the database of the selected wp-config.php or .env.
- **Copy to staging** (WordPress): this site into another database, its address put right everywhere (page builders' JSON-escaped data and a staging folder of the live site too), staging's own address kept, search engines asked to stay away; staging backed up first.
- **Diagram** of the tables and their links; **Routines**: procedures, functions, events, triggers and views with their definitions; a table's **triggers** in Structure.
- **Stop** a running query in an SQL tab (the server cancels it).
- **Workflow blocks**: run a .sql file (restore), copy into another database, find and replace, WordPress: copy a site to staging; each backs the database up first.
- On a **production** server every change asks first.
- On PostgreSQL a row added in the grid can be undone.
- Fixed: an empty bar along the bottom of the database tab. **Ctrl+P** is now a button beside Find a table.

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
