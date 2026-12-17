# WordPress helper for FilePilot

Works with **WP-CLI** (the `wp` command) on your server, over SSH (SFTP connections).

Right-click a site's `wp-config.php` on a server (it is in the WordPress folder):

- **WordPress: version and updates**: the version, and whether WordPress, plugins or themes have
  updates.
- **WordPress: clear caches**: object cache, transients and rewrite rules.
- **WordPress: maintenance mode on / off**.

Workflow steps: **back up the database** (`wp db export`; follow it with a Copy step to bring the
file home), **maintenance mode** and **clear caches**. The ready-made “WordPress backup” workflow
uses the same commands.

FilePilot asks you once per server before the plugin may run commands there.

## Permissions

- **Run commands on the server you run it on**: only `wp` commands in the folder you chose.

No internet access, and it doesn't read or change your files directly.
