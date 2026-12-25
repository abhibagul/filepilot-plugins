# MongoDB explorer

MongoDB in FilePilot, drawn the way MongoDB's own tools draw it (with LeafyGreen, MongoDB's open-source design system): Atlas or your own server, directly or through a saved SSH connection.

## Connect

- **MongoDB** in the activity bar (**Ctrl+Alt+M**) → **New connection**: paste a connection string (Atlas: Connect → Drivers), or give a host and port. A password in the connection string is moved to your system's keychain; it is never kept in the settings.
- **Through a saved SSH server**, for a MongoDB that listens only on the server (127.0.0.1). Atlas is reached directly.
- **Production** asks before changes, and workflows need permission to change it. **Read only**: no edits, imports or index changes (FilePilot checks, not only the plugin).
- Right-click a site's **.env** → **Open this site's MongoDB**, or in the panel, with an SSH server open: **Find** the MongoDB its sites use.

## The tab

- **Left**: the databases, each folding open to its collections and views, with their counts. Search, create a database or collection (capped, time series, view), **Backups** and **Copy a database** at the foot.
- **Documents**: a filter (`{ status: 'paid', total: { $gt: 100 } }`), and under Options sort, projection, skip and limit. As a list (fields fold open), JSON, or a spreadsheet. **Edit** a document in place: each value with its type (String, Int32, Int64, Double, Decimal128, Boolean, Date, ObjectId, Object, Array, Null), add and remove fields; **Update** saves only if the document is still as it was shown. Insert, clone, delete; **Update** and **Delete** everything the filter finds.
- **Aggregations**: stage cards; each shows a sample of what comes out after it. Turn stages off, move them, save the pipeline (My queries in the panel), **Export to language** (mongosh, Node.js, Python), **Explain**, **Create view**.
- **Schema**: the types of each field in a sample of up to 1,000 documents and how their values spread; **Make validation rules** from it.
- **Indexes**: each with its size, how often it was used and its properties; hide one from queries before dropping it; create one (unique, sparse, TTL).
- **Validation**: the rules a collection checks, their level and action.

Typing values: `418` is an Int32, `418.0` a Double, `NumberLong('…')` an Int64, `NumberDecimal('…')` a Decimal128, `ISODate('…')` a date, `ObjectId('…')` an ObjectId. A document shown and saved again keeps its types.

## Safety

Every change (an edit, a delete, a bulk update or delete, an import into a collection, a restore, a copy) is backed up first into FilePilot's own backups: only the documents changed. **Backups** lists them; **Put back** restores one.

## Workflow blocks

- **MongoDB: back up** — a database (or some collections) as a `.mongo.gz` file in a folder; `{mongoBackupFile}`.
- **MongoDB: restore a backup** — e.g. `{mongoBackupFile}`; the database is backed up first.
- **MongoDB: export a query** — JSON, JSON lines or CSV; `{mongoExportFile}`, `{mongoCount}`.
- **MongoDB: import a file** — insert, or replace documents with the same `_id`.
- **MongoDB: copy into another** — e.g. live into staging; the one copied into is backed up first.
- **MongoDB: run a command** — `{mongoResult}`.
- **MongoDB: check (stop if…)** — stops the workflow when too many, too few, any or no documents match.

Needs FilePilot 0.9.1.

MongoDB and the leaf logo are trademarks of MongoDB, Inc.; this plugin is not made or endorsed by MongoDB. The icon is MongoDB's logo.
