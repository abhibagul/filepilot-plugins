// WordPress helper. Right-click a WordPress site's folder (or its
// wp-config.php, wp-content or wp-admin):
//   - Check this site, Maintenance mode and Show PHP errors work on any
//     connection (FTP too): they read the site's files, and maintenance mode
//     writes WordPress's own .maintenance file.
//   - Back up the database, Update and Clear caches need SSH and WP-CLI.

import { defined, folderOf, header, older, quote, rootOf } from './site.js';
import { FOREVER, maintenanceText, maintenanceUntil } from './maintenance.js';
import { parseLog, sourceOf } from './debug-log.js';
import { backupPath, json, wp } from './wp-cli.js';
import './commands.js';
import './steps.js';

if (typeof module !== 'undefined') {
  module.exports = { quote, wp, folderOf, rootOf, defined, header, older, maintenanceText, maintenanceUntil, parseLog, sourceOf, backupPath, json, FOREVER };
}
