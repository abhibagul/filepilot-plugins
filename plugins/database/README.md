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

## In a database's tab

- **Tables** on the left (filter them), with their row counts; MySQL's databases and PostgreSQL's
  schemas to choose from.
- **Rows**: page through them, sort by a column, search every column, or filter with your own
  `WHERE`. **Edit**, **add** and **delete** rows of tables with a primary key (SQLite: any table).
- **Structure**: columns, types, defaults, indexes, and how the table is made.
- **SQL**: run one or more statements; each gives a table of rows or what it changed. Recent
  queries are kept.
- **Export** rows as CSV, JSON or SQL; **Back up** the whole database as a `.sql.gz` file;
  **Import** a `.sql` or `.sql.gz` file (mysqldump and pg_dump files work, triggers included).
- **Find and replace** an old web address in every text column. WordPress's serialized settings
  (widgets, theme options) keep working: their lengths are written again.

On a server marked **production**, saving, deleting, importing and running SQL are confirmed first.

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
