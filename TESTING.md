# Testing FilePilot's own plugins with the real services

The tests in `scripts/test-plugins.mjs` check each plugin's logic and the
requests it builds. This list is for the part only a real account can show:
does the service accept them? Run it for each new version of a plugin, in
FilePilot with the plugin installed from **Settings → Plugins**.

Write down anything that does not match "You should see", with the message
FilePilot shows and the plugin's log (**Settings → Plugins → the plugin →
Log**).

## Slack, Teams and Discord messages

Set up:

- Slack: a channel and an incoming webhook for it (api.slack.com → Your apps →
  Incoming Webhooks). The address starts with `https://hooks.slack.com/services/`.
- Teams: a channel and a "Post to a channel when a webhook request is
  received" workflow (Teams → the channel → … → Workflows). Copy its address.
- Discord: a channel → Edit channel → Integrations → Webhooks → New webhook →
  Copy webhook URL.

Check:

1. Paste the three addresses into the plugin's settings.
2. New workflow → add **Post to Slack**, title "FilePilot test", message
   "Hello from {workflow} at {time}", look "Success". Run it.
   You should see: the message in the channel with a green bar, the
   workflow's name and the time filled in.
3. Same with **Post to Microsoft Teams**, look "Warning".
   You should see: a card whose title is in Teams' warning colour.
4. Same with **Post to Discord**, look "Error".
   You should see: an embed with a red bar.
5. Put a Discord address into the Slack step and run it.
   You should see: the step fails with "That doesn't look like a Slack
   webhook (discord.com)" and nothing is posted.
6. Change one letter of the Slack address and run.
   You should see: the step fails with "The webhook answered 404: …"
   (Slack's answer), not a success.
7. **Test run** of a workflow with all three steps.
   You should see: "Would post …" for each, and nothing in the channels.

## Cloudflare cache purge

Set up:

- A site on Cloudflare (a free plan is enough), served from a server you can
  reach with FilePilot.
- An API token: dashboard → My Profile → API Tokens → Create token → Custom,
  permission **Zone → Cache Purge → Purge**, for that zone only.
- The Zone ID: the site's Overview page, right column.

Check:

1. Enter the token, Zone ID, website address (`https://your-site`) and the
   server folder of the website (e.g. `/var/www/html`).
2. Upload a changed CSS file. Right-click it → **Clear Cloudflare cache for
   these files**.
   You should see: "Cleared 1 address(es)"; opening the file's address
   shows the new version (`cf-cache-status: MISS` in the browser's network
   panel on the first load).
3. Right-click a file outside the website folder.
   You should see: "… is not inside the website folder", nothing cleared.
4. New workflow → **Clear Cloudflare cache**, "Everything". Run it.
   You should see: "Cleared everything"; in Cloudflare → Caching →
   Configuration, the purge is done (the next load of any page is a MISS).
5. Change one character of the token and run again.
   You should see: the step fails with "Cloudflare: …" and Cloudflare's own
   message (e.g. "Authentication error").
6. A token without the Cache Purge permission.
   You should see: the step fails, and the message names the permission
   problem rather than "success".

## Image tools

Set up: a folder with a large JPEG photo (a phone photo is fine), a PNG with
transparency, and a GIF.

Check:

1. Right-click the JPEG → **Make web-sized copies**.
   You should see: `photo-web.jpg` next to it, its longest side 1600 pixels
   (the plugin's setting), looking right (not stretched, correct way up),
   and the message "1 copy made, … KB → … KB".
2. Right-click the PNG → **Convert to WebP**.
   You should see: `image.webp`, transparency kept.
3. Select the three files → **Make thumbnails**.
   You should see: a `-thumb` copy of each, longest side 400 pixels; the
   GIF's copy is a PNG.
4. Right-click a `.webp` file → **Convert to WebP**.
   You should see: "The copy would replace the original: add something to
   the name", and the file is unchanged.
5. New workflow → **Resize an image**, the JPEG, width 400, format WebP,
   quality 60. Run it.
   You should see: `photo-small.webp`, 400 pixels wide, clearly smaller in
   bytes than the original.
6. Settings → quality 30, delete `photo-web.jpg`, make web-sized copies
   again.
   You should see: a smaller file than in step 1.
7. A file on a server (not this computer): right-click → Make web-sized
   copies.
   You should see: the copies appear next to it on the server.

## WordPress helper

Set up: a WordPress site on a server you reach over SFTP, with WP-CLI
installed (`wp --info` works over SSH). A test or staging site is best:
these steps change the site.

Check:

1. Open the server, go to the WordPress folder, right-click `wp-config.php`
   → **WordPress: version and updates**.
   You should see: FilePilot asks once whether the plugin may run commands on
   this server; then "WordPress 6.x: …" with the number of plugin and theme
   updates (compare with Dashboard → Updates).
2. Right-click `wp-config.php` → **WordPress: maintenance mode on**.
   You should see: the site shows "Briefly unavailable for scheduled
   maintenance"; then **maintenance mode off** brings it back.
3. **WordPress: clear caches**.
   You should see: a success message; with a caching plugin, its cache is
   emptied.
4. New workflow → **WordPress: back up the database**, server, the WordPress
   folder, file `/tmp/wp-test.sql`. Run it.
   You should see: "Exported to /tmp/wp-test.sql"; the file exists and
   starts with SQL.
5. Mark the server as production (Edit connection → Production), right-click
   → maintenance mode on.
   You should see: FilePilot asks before changing a production server.
6. A server without WP-CLI.
   You should see: "WP-CLI (the wp command) is not installed on this
   server", not a success.
7. Right-click a file that is not `wp-config.php`.
   You should see: no WordPress commands in the menu.
8. Right-click a `wp-config.php` on this computer → version and updates.
   You should see: "WordPress commands work on a server (SFTP), not on this
   computer".
