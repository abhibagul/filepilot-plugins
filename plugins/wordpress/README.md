# WordPress helper for FilePilot

Look after WordPress sites from FilePilot. Right-click a site's folder (the one with `wp-admin`,
`wp-content` and `wp-config.php`), or its `wp-config.php`, `wp-content` or `wp-admin` →
**WordPress helper**.

## On any connection (FTP too)

- **Check this site**: the WordPress version against the newest, plugins and themes with updates
  (asked of WordPress.org), plugins that are not on WordPress.org, debug mode left on (red on a
  production connection), a big `debug.log` or one anyone can open on the web, maintenance mode
  left on, and a few safety notes.
- **Maintenance mode…**: visitors see a “back soon” page while you work. It turns itself off after
  15 minutes, 30 minutes, 1 or 4 hours (or never), so a site is never left closed by mistake. It
  uses WordPress's own `.maintenance` file. An optional message gets a simple page of its own
  (`wp-content/maintenance.php`), never over one the site already has.
- **Show PHP errors**: reads `debug.log` and groups the errors by message, worst first, with how
  often, when last, and which plugin or theme they come from. With no log, it says what to add to
  `wp-config.php`.

## With SSH and WP-CLI (SFTP connections)

- **Update…**: lists what has updates (WordPress, plugins, themes) and updates what you choose,
  each on its own, with a database backup first and maintenance mode while it works. No updates
  run when the backup fails, and maintenance mode is always turned off again.
- **Back up the database…**: exports it to a file on the server, `~/wp-backups/…sql.gz` by default.
  Never inside the site's folder, where anyone could download it.
- **Clear caches**: WordPress's object cache, transients and permalinks, and the active cache
  plugins: LiteSpeed Cache, W3 Total Cache, WP Super Cache, WP Rocket, WP Fastest Cache,
  Autoptimize, SiteGround Optimizer, Breeze and Elementor's CSS.

## Workflow blocks

- **Maintenance mode** (any connection), e.g. on before a Sync and off after it; it turns itself
  off if the workflow stops halfway.
- **Check for PHP errors** in the last 15 minutes, hour or day: after an upload, stop the workflow
  (or warn) when the new version throws fatal errors.
- **Check for updates**: warn or stop when WordPress, plugins or themes have updates.
- **Back up the database**, **Update** and **Clear caches** over SSH.

The checks change nothing, so they also run in test runs.

## Permissions

- **Read the files you run it on**: the site's files (version, plugins, themes, `wp-config.php`,
  `debug.log`). On `wp-config.php`, `wp-content` or `wp-admin` it works on the folder around it.
- **Save files next to them**: only `.maintenance` and, with a message, `wp-content/maintenance.php`.
- **Use the internet**: WordPress.org's update service (your plugins' and themes' names and
  versions, as WordPress itself sends them), and the site's own address to see whether `debug.log`
  is public.
- **Run commands on the server you run it on**: only `wp`, and `mkdir`, `gzip`, `wc` and `tail`
  for backups and long logs. FilePilot asks you once per server.

The WordPress logo is a trademark of the WordPress Foundation; this plugin is not made or endorsed
by WordPress.
