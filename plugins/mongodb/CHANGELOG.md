# Changes

## 1.0.0

- **MongoDB in FilePilot**, drawn the way MongoDB's own tools draw it: Atlas (mongodb+srv://) or your own server, directly or through a saved SSH connection (for a MongoDB that listens only on the server).
- **Documents** as a list (fields fold open, with their types), JSON, or FilePilot's spreadsheet; a filter with sort, projection, skip and limit; pages.
- **Edit in place**: each field's value and type, fields added and removed; saved only if the document is still as it was shown. Insert (one or a list), clone, delete, and update or delete everything a filter finds.
- **Aggregations**: stage cards with a sample of what comes out after each; turn stages off, reorder them; save pipelines (My queries), export them as mongosh, Node.js or Python code, explain them, or make a view.
- **Schema** of a sample (types and how values spread), **indexes** with how often each was used (hide, drop, create, a hint for unused ones), **validation rules** (also made from the schema).
- **Export** (JSON, JSON lines, CSV), **import**, **backups** (.mongo.gz: documents with every type, indexes, validation rules, views) and **restore**, **copy** a database into another.
- **Every change is backed up first** into FilePilot's backups (only the documents changed), and can be put back from Backups.
- Right-click a site's **.env**: Open this site's MongoDB. The MongoDB panel finds the MongoDB the server in front uses.
- **Workflow blocks**: back up, restore a backup, export a query, import a file, copy into another, run a command, check (stop if…).
- Needs FilePilot 0.9.1.
