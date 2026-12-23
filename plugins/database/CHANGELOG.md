# Changes

## 1.1.0

- **Safer with your data** (a review of every part that changes a database):
  - An SQL tab's transaction is checked to be still there before each run and before Commit: one the connection took with it (a network break, a server timeout, Stop, a result far too long) is said to be gone, nothing runs outside it, and Commit no longer says "saved" when nothing was. A BEGIN typed in the SQL counts as one too. In MySQL, CREATE, ALTER, DROP and TRUNCATE are refused inside one (MySQL would commit it at once). Reading again, Read only, a database's settings or removing it wait until it is committed or rolled back; so do workflow blocks on that database.
  - Exporting an SQL tab's result runs only the SELECT it came from (before, the whole tab ran again, its UPDATEs too).
  - Grid changes made on rows that were read again since are refused, not written to other rows.
  - Deleting rows that other tables point to ON DELETE CASCADE asks first, saying which tables lose rows (FilePilot 0.9.1), and backs those tables up too.
  - Undo leaves a row someone changed since it was saved, and says what it holds now; a row whose key was changed is found by its new key.
  - Copy to staging, and copying a database, refuse a database saved twice (e.g. once directly and once through SSH): the live site is never "copied" into itself.
  - Find and replace changes values longer than 256 KB too (page builders' data), read whole; leaves ENUM and SET columns alone; values in another encoding are left as they are, never rewritten; an error part way says how far it got.
  - A MySQL column changed keeps a default that is an expression (uuid(), concat(…)), INVISIBLE and SRID.
  - Workflow blocks change a database on a production server only when the workflow may change production servers (FilePilot 0.9.1).
  - One table's backup on PostgreSQL is of that schema's table only.
  - MySQL users and their rights can be added, shown and removed (the names were sent in a form MySQL refuses).
  - Plugins turned back on in WordPress tools keep those turned on since.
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
- **Every common version**: questions asked in the form the server's version knows: PostgreSQL 9.6 and 10 (no identity or generated columns, no procedures), MySQL 5.6 and MariaDB 10.1 (triggers), CockroachDB (tables without sizes, its own schemas hidden); partitions under their table (PostgreSQL 10+).
- Generated columns (MySQL, MariaDB, PostgreSQL 12+, SQLite) and numbered keys are never written (edit, Duplicate row, Undo, CSV).
- Rows not sorted come in key order: pages no longer repeat or skip rows, and an edited row stays in its place (PostgreSQL).
- A MySQL column changed in Structure keeps its character set, collation, ON UPDATE and comment; a generated column is changed with SQL.
- SQL tab transactions: one that fails is rolled back (PostgreSQL would otherwise refuse everything on that connection); while one is open, other changes wait; closing its tab rolls it back; a failed commit says nothing was saved.
- Find and replace leaves values it cannot read safely (PHP references, enums, damaged ones) as they are and says how many, instead of breaking them; counts only what it replaced.
- Copy to staging puts a multisite's domains and paths right too.
- Faster with big databases: Compare counts 50 tables a round trip, CSV rows go in 100 to an INSERT, Ctrl+P lists a server's databases in one question, very long table lists are drawn in part; PostgreSQL indexes on big tables built CONCURRENTLY.
- Fixed: a contains filter and column defaults with a backslash (MySQL); SELECT … FOR UPDATE taken for a change; a table list that failed once kept as empty; a MySQL SET column offered as a single choice; a half-made MySQL user left without rights.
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
