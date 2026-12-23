# Database explorer

MySQL, MariaDB, PostgreSQL and SQLite, right beside your files. A database only your server can
reach (the usual `localhost:3306` of a hosting account) opens **through that server's SSH
connection**: nothing to install there, no port to open. A database reachable from here (a cloud
database, your host's "remote MySQL") opens directly.

## Open a database

- **Right-click a site's settings file** — `wp-config.php`, `.env`, `configuration.php` (Joomla) —
  and choose **Open this site's database**. The plugin reads the database, user and password from
  it and opens the database through the server you are on.
- **Databases** in the activity bar: **Add a database** by hand (through a saved SFTP connection,
  or directly), or **Open a SQLite file**. Right-click a `.sqlite` or `.db` file to open it too; one
  on a server opens as a copy, and **Save to server** puts your changes back.

Passwords are kept in your system's keychain, never in the plugin's settings.

## The database tab

A server's databases open together in one tab, laid out like a database app:

- **Left**: the server, and every database the login can open, each folding open to show its
  tables (without the site's `wp_` prefix). **Find a table** filters them. **Also on this server**
  finds the other sites' `wp-config.php` and `.env` files there and offers their databases too,
  each with its own login: one click opens them.
- **Right**: tabs for the tables and SQL queries you open, side by side.
- **Rows** are a spreadsheet: click, drag a range, type or double-click to change a cell (Enter,
  Tab, Esc), drag the corner square to fill down, copy and paste (also with Excel), Ctrl+Z,
  right-click to set NULL, show only rows like this, add, duplicate or delete rows. Changes wait,
  marked, until **Save**; **Show SQL** says exactly what will run, and they are saved together
  (all, or none). The bottom panel shows the selected cell's whole value.
- **Zoom** in and out as in Excel: Ctrl + mouse wheel, Ctrl +/−, or the zoom in the status line.
- With no tab open, the database's **overview**: tables, rows, size, the largest tables, quick actions.
  Open tabs and recent queries come back next time.
- Sort by a column, search every column, add filters (is, contains, is NULL, or your own SQL),
  page through 50 to 500 rows at a time; **Structure** shows columns, keys, indexes and how the
  table is made.
- **SQL tabs**: Ctrl+Enter runs; each result shows in the same kind of sheet, with Messages for
  what changed.
- **Export** rows as CSV, JSON or SQL; **Back up** a database as a `.sql.gz` file; **Import** a
  `.sql` or `.sql.gz` file (mysqldump and pg_dump files work, triggers included).
- **Find and replace** an old web address in every text column. WordPress's serialized settings
  (widgets, theme options) keep working: their lengths are written again.
- **Columns get fitting editors**: a list for ENUM columns and for columns pointing to a small
  table (a post's author shows the user's name), dates, yes/no, JSON. **↗** opens the row a value
  points to; WordPress's links are known even though WordPress declares none.
- **Ctrl+P** opens a table by typing part of its name. **☆** pins a table to the top of the list;
  **Beside** shows another open table next to this one.
- **SQL tabs** use FilePilot's editor, completing table and column names. **Run selection**,
  **Explain**, **Format**, **Saved** SQL, and **Transaction** (changes wait for Commit or Roll back).
- **Structure**: add, change and remove columns and indexes; **Tools → New table**.
- **Import CSV** (Excel and Sheets save CSV) into a table: its columns are matched by name, and rows
  whose key is there already can be left out.
- **Tools** at the foot of the list: Find and replace, Backups FilePilot made, Undo saved changes,
  Compare and copy (two databases of the same kind), WordPress tools, Users and permissions, Running now.
- **WordPress tools**: the site's address (or "the site moved", changing it everywhere), a user's
  password, a new administrator when you are locked out, all plugins off and back on, another theme,
  clean-up (revisions, spam, expired transients…), what loads on every page, optimize and repair.
- **Read only** (in a database's overview): the database server itself then refuses changes.

**Safety.** Before imports, find and replace, clean-ups, deleting ten rows or more, column changes,
emptying or deleting a table, FilePilot backs the database (or the table) up by itself on this
computer; **Backups FilePilot made** restores one (the newest 20 are kept; turn it off there). SQL
that changes every row, or 1,000 rows or more, shows how many first. Saved grid changes can be undone.
On a server marked **production**, saving and importing are confirmed first, and SQL that changes
data asks for a second click.

## Workflow blocks

- **Database: back up** — the database as a `.sql.gz` file in a folder on this computer;
  `{dbBackupFile}` for later steps (upload it, keep the newest few).
- **Database: export rows** — a SELECT's rows as CSV or JSON; `{dbExportFile}`.
- **Database: run SQL** — a clean-up or a check; `{dbRows}` and `{dbValue}` (its first value), and it
  can stop the workflow when it finds nothing.

## Good to know

- Through SSH, the server must allow port forwarding (`AllowTcpForwarding`, on by default). If it
  does not, the plugin says so; many hosts then offer remote database access instead.
- Backups made here hold tables, rows, views and MySQL triggers. Stored procedures and PostgreSQL
  functions are not in them (the backup says so when the database has any).
- Needs FilePilot 0.9.0 or later.

Icon: “Database cogs” by Freepik (freepik.com / magnific.com), used with attribution under the Freepik free license.
