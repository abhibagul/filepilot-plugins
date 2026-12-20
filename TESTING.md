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

## Cloudflare (1.1.0)

### Set up

- A test site on Cloudflare (the free plan is enough), served from a server
  you reach with FilePilot. Best a site where clearing the cache and the
  check page of I'm Under Attack do no harm.
- Two API tokens (Cloudflare → My Profile → API Tokens → Create Token →
  Custom token), for that site under Zone Resources:
  - **Full**: Zone → Zone → Read, Zone → Cache Purge → Purge,
    Zone → Zone Settings → Edit;
  - **Purge only**: Zone → Zone → Read, Zone → Cache Purge → Purge.
- In the browser, the developer tools' Network panel shows each file's
  `cf-cache-status`: `HIT` (from Cloudflare's cache) or `MISS`/`EXPIRED`
  (fresh from your server). Load a page twice first, so its files are `HIT`.

### Settings and Test

1. Plugins → Cloudflare. The page says **Finish setting up: API token is
   needed**, the sidebar row says *Finish setting up*.
2. Settings → paste the Full token → **Test settings**.
   You should see: "Connected: the token reaches N sites" and one line per
   site with its status and plan. The notice at the top goes away.
3. **Main site**: the list shows your sites (press ↻ if it was empty
   before the token). Choose the test site.
4. Change one character of the token → Test.
   You should see: "Cloudflare does not accept this API token…".
5. A token for no site (Zone Resources: another account's site, or none).
   You should see: "The token works but reaches no sites" and how to fix it.
6. Close FilePilot, open it again: the token is still there. It is in the
   system keychain (Windows: Credential Manager → Windows Credentials →
   `plugin:com.filepilot.cloudflare:token.com.filepilot.credentials`), not
   in the settings database.

### The panel (cloud icon in the left bar)

7. With no token: **Connect Cloudflare**, paste a token → **Connect**.
   You should see: "Connected: …", your sites as buttons (or a list above
   six), the main site's card with its status and plan.
8. **Clear everything** → it asks first ("Clear everything Cloudflare keeps
   for …?") → confirm.
   You should see: "Cleared everything…", the button spins while it works,
   and **Last clears** lists "Everything · Cloudflare panel · Just now".
   In the browser, the next load of the page's files is a `MISS`, then `HIT`.
9. **Clear chosen addresses or folders** → "These addresses", paste
   `https://your-site/css/site.css` → **Clear these**.
   Then "Everything under these folders" with `https://your-site/css/`.
   You should see: "Cleared 1 address", then "Cleared 1 folder"; only those
   files are a `MISS` afterwards.
10. **Development Mode → Turn on**.
    You should see: the line says it is on; in Cloudflare → Caching →
    Configuration, Development Mode is on. **Turn off** turns it off.
11. **I'm Under Attack → Turn on** (asks first).
    You should see: the amber notice "I'm Under Attack is on"; visiting the
    site shows Cloudflare's check page. **Turn off**: "security level back
    to medium" (or whatever it was before); the site opens straight away.
12. With the Purge-only token: 10 and 11 are not shown (the token may not
    read them), or turning them on says "The token may not change … give it
    Zone → Zone Settings → Edit". Clearing still works.

### Right-click on your server

13. Connect to the server, go to a file of the site (e.g. `…/css/site.css`)
    → right-click → **Clear from Cloudflare cache**.
    The first time it asks **Which site is this file on?**:
    - the site is chosen if the folder's path has its name;
    - the server folder suggested is the web root (`public_html`,
      `public`, `htdocs`, `www`, `html`…), not the file's own folder;
    - the hint says the address the file gets. Check it is right.
    → **Clear cache**.
    You should see: the result window "Cache cleared" with the address;
    in the browser that file is a `MISS`.
14. Right-click another file of the same site.
    You should see: no question this time, straight to the result.
15. Right-click a **folder** of the site (e.g. `css`).
    You should see: "Folder (all inside): 1", "Everything under
    https://your-site/css/"; every file in it is a `MISS` afterwards.
16. Select files of the site and one outside its folder → right-click.
    You should see: the result is amber, the outside one is listed as
    "… is not inside …", the others are cleared.
17. Cancel the question (step 13 on a new folder → Cancel).
    You should see: nothing happens, no message.
18. Panel → **Right-click menu for this site**: the address and folder from
    step 13 are there. Change them → **Save** → right-click again: the new
    folder is used.

### Command palette and workflows

19. Command palette → **Clear Cloudflare cache of a site…** → pick the site
    → **Clear everything**. You should see: "Cleared everything…".
20. New workflow → **Clear Cloudflare cache**:
    - "Everything", Site empty → clears the main site;
    - Site `your-site.com` (or `https://www.your-site.com/`) → that site;
    - Site `other.org` → the step fails: "Your token does not reach
      other.org: it reaches …";
    - "Only these addresses" with two addresses and a line `hello` → "Cleared
      2 addresses", the run log says "Left out (not an address): hello";
    - "Everything under these folders" with `https://your-site/blog/`.
21. A workflow with a Copy or Sync step to the site, then **Clear Cloudflare
    cache** → run it: the new files are live without waiting.

### Limits (free plan)

22. Clear 30 times quickly (e.g. a workflow with a loop, or the panel).
    You should see: after about 25, the progress card says "Cloudflare asks
    to wait … s before clearing more…" and then carries on; if Cloudflare
    keeps refusing: "Cloudflare is limiting requests: wait a minute and try
    again".

### Update from 1.0

23. With Cloudflare 1.0 installed and set up (token, Zone ID, website address,
    server folder), update to 1.1.0.
    You should see: right-click on a file in that folder clears it without a
    question; Settings shows the old zone as the main site; workflows with
    the old step still run.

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
