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

- A Cloudflare account (free). A site that is **not live yet** works for most
  checks: add a domain you own in Cloudflare and don't change its
  nameservers; your real site is untouched. A live test site also lets you
  see files change from `HIT` to `MISS` (`cf-cache-status` in the browser's
  Network panel; load a page twice first).
- Tokens (My Profile → API Tokens → Create Token → Custom token), for that
  site under Zone Resources:
  - **Full**: Zone → Zone → Read, Zone → Cache Purge → Purge, Zone → Zone
    Settings → Edit;
  - **Purge only**: without Zone Settings → Edit.
- For several accounts: a second Cloudflare account (or a client's) with its
  own token.

### Tokens and Test

1. Plugins → Cloudflare: **Finish setting up: API token is needed**.
2. Open the Cloudflare panel (cloud icon): **Connect Cloudflare**. Name
   "Agency", paste the Full token → **Connect**.
   You should see: "Agency connected: N sites", your sites in a list.
3. Panel → **Tokens** → **Add a token**: name "Client", the other account's
   token. You should see: both tokens with their number of sites; back on
   the list, the sites grouped under each Cloudflare account's name.
4. Plugin page → Settings → **Test settings**: "Connected: N sites in 2
   accounts" and a line per token. Break one token (Tokens → Remove, add it
   again with a typo): Test says which one does not work; the panel names it
   in red and still lists the other account's sites.
5. Close and reopen FilePilot: the tokens are still there (Windows:
   Credential Manager holds entries starting
   `plugin:com.filepilot.cloudflare:`).

### The list and a site's page

6. With more than 5 sites, type in **Search sites…**: the list narrows as you
   type, by site or account name; "No site matches." when nothing does.
7. A site that is **not live yet**: amber dot, "Not live on Cloudflare yet";
   its page explains the nameservers and links **How to finish**.
8. Click a live site:
   - **Everything** asks first, then "Cleared everything…", listed under Last
     clears;
   - **Pages**: two addresses → **Clear these** → "Cleared 2 addresses";
   - **A folder**: `https://your-site/css/` → "Cleared 1 folder".
   In the browser those files are a `MISS` once.
9. **Pause caching** switch on, then off: matches Cloudflare → Caching →
   Configuration → Development Mode.
10. **Under attack** on (asks first): the site shows Cloudflare's check page.
    Off: "security level back to medium" (or what it was), the site opens
    directly.
11. With the Purge-only token: both rows say "The token needs Zone Settings →
    Edit"; clearing still works.
12. **‹ All sites** goes back to the list.

### The wide view

13. Panel header → ↗ (open in a tab): a table of every site with Account (when
    there are several), Status, Plan, Last cleared, **Open** and **Clear
    everything**. **Needs attention** / **Not live yet** filter it; the
    search box works here too. Not-live sites have no Clear everything.

### Right-click on your servers

14. A connection whose **Website** is set (connection settings → Website,
    e.g. `https://your-site` and `/public_html`): right-click a file in that
    folder → **Clear from Cloudflare cache**. No question; "Cache cleared"
    with the address.
15. Right-click a **folder** there: "Everything under https://your-site/…".
16. Shared hosting: a file under `…/domains/<your-site>/public_html/…` on a
    connection whose website is another domain: found by its folder, no
    question.
17. A connection **without** a website: the first right-click shows
    **Website of <connection>** (FilePilot's own question) with a suggestion.
    Save → it clears, and the connection's settings now hold that website
    (Open in Browser on a file there opens the right address).
18. A folder outside the connection's website (or on this computer): **Which
    site is this file on?** with the site guessed from the folder's name and
    the web root (`public_html`, `public`, `htdocs`…) suggested; the hint
    shows the address the file gets. After that, files there clear without a
    question; the site's page lists the folder with **Forget**.
19. Two connections with the same folder (e.g. `/var/www/html`) and different
    websites: each clears its own site.
20. A file of a not-live site: the result is amber and says nothing changes
    for visitors yet.
21. Cancel any question: nothing is cleared, no message.

### Command palette and workflows

22. Command palette → **Clear Cloudflare cache of a site…**: pick a site of the
    second account → cleared with its own token.
23. Workflow step **Clear Cloudflare cache**: Site empty (the main site),
    `your-site.com`, a site of the second account, `other.org` (fails: "No
    token reaches other.org"); "Only these addresses" with a line `hello`
    (logged as left out); "Everything under these folders".

### Traffic, speed settings and cache rules

26. A live site's page: **Last 7 days** shows requests, % served from cache,
    data from cache and threats (compare with Cloudflare → Analytics). Without
    Zone → Analytics → Read: "The token needs Zone → Analytics → Read".
27. **Always Online** and **Browser cache** (e.g. 1 day): Cloudflare →
    Caching → Configuration shows the same.
28. **Cache everything in a folder**: add `/assets/`. Cloudflare → Caching →
    Cache Rules lists "FilePilot: cache everything under /assets/" next to
    your own rules, which are unchanged. An HTML file there is a `HIT` on its
    second load. **Stop** removes only that rule.

### Clear after upload and cache status

29. Plugins → Cloudflare → update: FilePilot asks to allow **Know which files
    you upload** (the update asks for more, so it is not installed by itself).
30. A site's page → **Clear after I upload** on. Upload a changed file to that
    site (its connection's Website set). A few seconds later: "Cloudflare:
    cleared 1 file on … after your upload"; Last clears says "After upload ·
    <connection>"; the file is a `MISS` once. Upload a folder: "1 folder".
31. Upload to a site with the switch off, or to a folder FilePilot can't tie
    to a site: nothing happens, no question.
32. Right-click a CSS file and an HTML file → **Check Cloudflare cache
    status**: the CSS file "Cached (HIT), stored … ago" (after a visit),
    the HTML "Not cached (DYNAMIC)…" (unless the folder is cached whole);
    a file of a not-live site: "Not served through Cloudflare".

### The site page, what a clear includes, blocks

33. A site's page has three tabs: **Clear** (first), **Settings**, **Activity**.
    Point at a setting's name (or Tab to it): its explanation shows. Nothing
    is cut off in the side panel.
34. Clear `https://your-site/blog/index.html` (or right-click it): Cloudflare
    clears `/blog/index.html`, `/blog/`, `/blog` on `your-site` and
    `www.your-site` (Settings → www. and non-www off: only `your-site`).
    **Versioned copies** on: `…/style.css?v=3` is a `MISS` after clearing
    `…/style.css`.
35. **Warm up after clearing** on, then clear a page: right after, it is a `HIT`
    already. Clear everything: the home page and sitemap pages are `HIT`.
36. **Clear after changes** on: upload, delete and rename a file on the site
    (connection with Website set): each is cleared a few seconds later
    (Activity → Last clears: "After upload, delete, rename · <connection>");
    a renamed file's old address is a `MISS`.
37. Mark a connection as production, right-click a file of the site there →
    Clear: the site gets the **Production** badge; Clear everything says
    "This is a production site."
38. Workflow builder → Blocks: all ten Cloudflare blocks show, with the
    Cloudflare logo. Build: **Check the site is live** → Sync to the site →
    **Clear Cloudflare cache of changed files** (warm up on) → **Check
    Cloudflare cache status**. Run: only the synced files are cleared; a site
    that is not live stops the workflow at the first block.
39. Revoke a token in Cloudflare, restart FilePilot: within half a minute a
    message says the token no longer works.

### Real-API test

40. `CF_TOKEN=… CF_SITE=your-site node --test scripts/live/cloudflare.live.mjs`
    (add `CF_RULES=1` to also add and remove a cache rule). All pass, or
    skipped steps name the missing permission. The same runs in CI weekly
    when the repository has the secrets CF_TOKEN and CF_SITE.

### Limits and updating

24. Clear about 30 times quickly (free plan): the progress card says
    "Cloudflare asks to wait … s…" and carries on, or "Cloudflare is limiting
    requests: wait a minute…".
25. From 1.0 (token, Zone ID, website address and folder set): update to
    1.1.0. The token and main site are kept; right-click in the old folder
    clears without a question; old workflows still run.

## Image tools

Set up: a folder `pics` on this computer with a large phone photo taken upright
(JPEG), a PNG with transparency, a GIF, a `.webp` file and a subfolder `old`
with one more JPEG. Also a folder on a server with two or three images.

Check:

1. Plugins: Image tools shows its own icon (a picture with a pencil), version
   1.1.0. Its page → **Test settings**.
   You should see: "Ready: saves JPEG, PNG and WebP" (Windows).
2. Right-click the phone photo → **Show image sizes**.
   You should see: its pixels the way it is shown (taller than wide), its size,
   and the line marked as worth making smaller.
3. Right-click the photo → **Make web-sized copies**.
   You should see: `photo-web.jpg` next to it, longest side 1600 pixels, the
   right way up, and a result window: 1 web-sized copy, the sizes before and
   after, and "Smaller by".
4. Right-click the PNG → **Convert to WebP**.
   You should see: `image.webp` with the transparency kept.
5. Right-click the `.webp` file → **Convert to WebP**.
   You should see: a result in red: "The copy would replace the original…".
   Nothing changed.
6. Right-click the folder `pics` → **Make thumbnails**.
   You should see: a bar with each image and Stop; a `-thumb` copy of each
   image, also in `old`; the GIF's copy is a PNG; no `photo-web-thumb.jpg`
   (copies are not copied).
7. Right-click `pics` → **Make thumbnails** again.
   You should see: "No images to work on: … already have this copy".
8. Right-click the phone photo → **Image tools** (with its icon, near the
   top) → **Resize or convert…**.
   You should see: the name, pixels, size and kind under the title; size
   tiles that say what it becomes ("1600 × 1200 px", "stays …" when it already
   fits); Save as as a row of buttons; a Quality slider; name and "never
   bigger" under More options. Pick Custom: Width and Height appear. Pick
   PNG: Quality goes away.
   Then right-click `pics` → Resize or convert…, Custom 800 × 800, WebP,
   quality 60, and under More options an empty name → Make copies.
   You should see: a WebP of each image at most 800 pixels; images already
   WebP left out (the result says so). Open it again: it starts with Custom,
   800, WebP, 60.
8a. Select the photo. You should see: the toolbar's plugin button turns into
    "Image tools" with its icon (when it is the only plugin for pictures);
    its menu lists the five commands. Open the preview (eye button): under
    the name, Image tools' commands as buttons.
9. Resize or convert… with Save as "Same kind" and an empty name (More options).
   You should see: "The copies would replace the originals", nothing made.
10. A folder with 30 or more photos → Make web-sized copies, press **Stop**
    after a few.
    You should see: "Stopped: 5 of 30 …" (the numbers it got to), and only
    those copies.
11. A file on a server → Make web-sized copies.
    You should see: the copy appears next to it on the server.
12. New workflow: **Check image sizes** on `pics`, 2560 px and 500 KB, then
    **Resize the images in a folder** on `pics`, 1600 × 1600, WebP. Test run.
    You should see: the check runs and warns about the photo; the resize is
    only said, nothing made.
13. Run it.
    You should see: the warning, then WebP copies; run it again: "No images to
    work on: … already have this copy". In the workflow builder both blocks
    show the plugin's icon.
14. Turn on **Stop the workflow when one is too big** in the check and run.
    You should see: the run stops at the check, listing the big photo.
15. Settings → Plugins → Image tools: quality 30, delete `photo-web.jpg`, make
    web-sized copies again.
    You should see: a smaller file than in step 3.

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
