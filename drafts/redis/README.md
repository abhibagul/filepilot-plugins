# Redis explorer

Redis and Valkey in FilePilot. This plugin is built only on FilePilot's general network connections (`FilePilotAPI.net`, the `sockets` permission): it speaks Redis's protocol in its own JavaScript, and FilePilot has nothing Redis-specific in it. Use it as an example for a plugin for your own service.

## Connect

- **Redis** in the activity bar (**Ctrl+Alt+R**) → **New connection**: a host and port, a user (Redis 6 ACLs) and password, TLS. The password is kept in your system's keychain.
- **Through a saved SSH server**, for a Redis that listens only on the server (127.0.0.1). FilePilot asks once whether the plugin may use that server.
- An address on this computer or your network (localhost, 192.168…) is asked once, for that address and port.
- **Production** asks before each change; workflows need permission to change production servers. A server marked as production makes its Redis production too. **Read only**: nothing that changes data is sent.

## The tab

- **Left**: the keys of a database, found with SCAN by pattern (`user:*`) and type, with **Load more**; the database to look in; **Add a key** of any type, with an expiry.
- **Keys**: the chosen key's value by its type. Strings (JSON formatted on request), hashes, lists, sets and sorted sets are changed in place, a row at a time; stream entries added and deleted. Its TTL, memory, rename and delete.
- **Console**: commands as in redis-cli, answers shown the same way. Commands that hold the connection (SUBSCRIBE, MONITOR, BLPOP…) are left to redis-cli.
- **Server**: version, uptime, memory, clients, commands a second, hit rate, the keys of each database, slow commands, and all of INFO.

## Workflow blocks

- **Redis: run a command** — e.g. `FLUSHDB`, `INCR deploys`; `{redisResult}`.
- **Redis: delete keys matching** — e.g. `cache:page:*` after a deploy, a batch at a time; `{redisCount}`.

Needs FilePilot 0.9.1.

Redis is a trademark of Redis Ltd.; this plugin is not made or endorsed by Redis. Its icon is FilePilot's own.
