# Changes

## 1.1.1

- **Check this site** is quicker on sites with many plugins: plugins and themes are read a few at a time, and WordPress.org is asked its three questions at once. A plugin or theme folder that cannot be read is left out rather than stopping the check.
- **Back up the database** asks the server where the file really goes: a path through ~ or a link that ends inside the site's folder is refused (anyone could download it there), not only one written out in full.
- **Update…** asks WP-CLI what is waiting with four commands at once.
- When wp-includes/version.php could not be read, Check this site no longer reports "WordPress ? → 6.8" as an update.
- Counts of 1,000 or more are written with a thousands separator (1,200 warnings); sizes of a gigabyte or more in GB.
- Its code is now made of modules (in `src/`), built into the one file FilePilot runs.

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
