# Changes

## 1.0.0

- **Redis and Valkey in FilePilot**, directly (TLS too), on your network, or through a saved SSH server; built only on FilePilot's network connections.
- **Keys** by pattern and type (SCAN, page by page, the next page as you scroll to the end), in any database; or as a tree by namespace (user:1 under user:), each type in its colour; right-click a key to copy its name or delete it, a namespace to copy its pattern; add keys of every type with an expiry.
- **Values by type**: strings (JSON formatted, or read as a tree), hashes, lists, sets, sorted sets changed a row at a time; stream entries added and deleted; TTL, memory, rename, delete.
- **Console** as redis-cli (find in the answers, errors only), **Server** view (memory against its limit, clients, hit rate, keyspace, slow commands, INFO).
- **Production** asks before each change; **read only** sends nothing that changes data.
- **Workflow blocks**: run a command, delete keys matching a pattern.
- Needs FilePilot 0.9.1.
