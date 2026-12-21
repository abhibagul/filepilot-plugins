# Changes

## 1.1.0

- **Works on the site's folder**: right-click it, or its wp-config.php, wp-content or wp-admin; a folder that is not a WordPress site is said.
- **Check this site** (any connection, FTP too): WordPress, plugin and theme updates from WordPress.org, debug mode left on, a public or huge debug.log, maintenance mode left on.
- **Maintenance mode** over FTP too, with WordPress's own .maintenance file; it turns itself off after the time you choose, and can show your message on a page of its own.
- **Show PHP errors**: debug.log grouped by message, worst first, with counts and the plugin or theme each comes from.
- **Update…** (SSH): choose WordPress, plugins and themes; a database backup first, maintenance mode while it works.
- **Back up the database…** to the home folder, packed (.sql.gz); never inside the site.
- **Clear caches** also empties the active cache plugins (LiteSpeed, W3 Total Cache, WP Super Cache, WP Rocket and others).
- Workflow blocks: Maintenance mode (now on any connection: choose the site's folder), Check for PHP errors, Check for updates, Update.
- Its icon. Needs FilePilot 0.7.0.

## 1.0.0

- Version and updates, clear caches, maintenance mode on and off (WP-CLI over SSH); workflow steps for a database backup, maintenance mode and clearing caches.
