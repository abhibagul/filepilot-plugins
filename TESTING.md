# Testing FilePilot's own plugins with the real services

The tests in `scripts/test-plugins.mjs` check each plugin's logic and the
requests it builds. This list is for the part only a real account can show:
does the service accept them? Run it for each new version of a plugin, in
FilePilot with the plugin installed from **Settings → Plugins**.

Write down anything that does not match "You should see", with the message
FilePilot shows and the plugin's log (**Settings → Plugins → the plugin →
Log**).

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

## WordPress helper (1.1.0)

Set up: a WordPress test or staging site (these steps change it). Best: one
reachable over SFTP with WP-CLI (`wp --info` works over SSH), and the same
site (or another) over plain FTP. In the connection's settings, set its
Website (address and the folder it is served from). Optional: a caching
plugin such as LiteSpeed Cache or WP Super Cache, and an outdated plugin.

Check:

1. Plugins: WordPress helper shows the WordPress logo, version 1.1.0. Install
   or update it.
   You should see: it asks for reading and saving files, the internet and
   SSH; the review says its commands "work on the folder around what you
   choose".
2. Over FTP, right-click the site's folder → **WordPress helper** →
   **Check this site**.
   You should see: a bar while it reads plugins and themes; then the
   WordPress version, the updates (compare with Dashboard → Updates),
   plugins not on WordPress.org, and notes (debug mode, readme.html).
   **Open the dashboard** opens /wp-admin/.
3. Right-click `wp-config.php`, then `wp-content` → Check this site.
   You should see: the same result both times.
4. Right-click a folder that is not a WordPress site → Check this site.
   You should see: "… is not a WordPress site: right-click the folder that
   has wp-admin, wp-content and wp-config.php in it".
5. In `wp-config.php` turn on `WP_DEBUG` and `WP_DEBUG_LOG` and open a page
   that makes a PHP warning (or wait for one). Check this site.
   You should see: "Debug mode is on"; on a connection marked production, in
   red. If `https://site/wp-content/debug.log` opens in a browser: "Anyone
   can read debug.log", in red.
6. **Show PHP errors**.
   You should see: errors grouped by message with ×counts, fatal errors
   first, each with its plugin or theme and file:line. With no debug.log:
   what to add to wp-config.php.
7. Over FTP, **Maintenance mode…** → On, 15 minutes, a message under More
   options → Save.
   You should see: the facts say "Off now"; the site (in a private window,
   logged out) shows "Back soon" and your message; the result says until
   when. Open Maintenance mode again: "On until …", Off chosen. Save: the
   site opens again.
8. Maintenance mode on for 15 minutes and wait 16 minutes.
   You should see: the site opens again by itself.
9. Over SFTP, **Back up the database…**, keep the name.
   You should see: FilePilot asks once to run commands on the server; then
   "Database backed up" with its size; `~/wp-backups/…sql.gz` exists.
   Try a name inside the site's folder: it refuses ("anyone could download").
10. **Update…** on a site with an outdated plugin.
    You should see: the dialog lists what has updates; with Back up first and
    Maintenance mode on, the progress card goes through the backup and each
    update; the result lists them; the site works and is not in maintenance
    mode afterwards.
11. **Clear caches**.
    You should see: "Caches cleared: object cache, transients, permalinks"
    and the caching plugin's name if one is active.
12. Over FTP, Back up the database / Update / Clear caches.
    You should see: "This needs SSH: open the site over an SFTP connection".
13. A server without WP-CLI → Clear caches.
    You should see: "WP-CLI (the wp command) is not on this server".
14. New workflow: **WordPress: maintenance mode** On (the site's folder, 15
    minutes) → a Sync step → **WordPress: maintenance mode** Off →
    **WordPress: check for PHP errors** (15 minutes, stop the workflow).
    Run it.
    You should see: the site is closed during the sync and open after it; the
    check passes, or stops the run listing the new fatal errors. A test run
    runs only the check. In the builder the blocks show the WordPress logo.

## Programs: PuTTY connector, Open in Terminal, Editor over SSH, Compare files (1.0.0)

These need FilePilot 0.8.0 (the "programs" permission). Use an SFTP connection with a
password, one with a key (an OpenSSH key and a `.ppk`), and one on another port.

1. Install **PuTTY connector**. Its install review lists “Open programs on this computer”.
2. Right-click a server folder → **Open in PuTTY**. FilePilot asks once to allow `putty.exe`
   and shows the command line with “(a file with the password)”, never the password.
   Allow: PuTTY opens signed in, without a host key question, in that folder.
3. Right-click it again: no question this time. Plugins → PuTTY connector → Permissions lists
   putty.exe under “Programs it may open”; Remove it and the question comes back.
4. On the key connection (both key kinds): PuTTY signs in with the key. Right-click a file:
   PuTTY opens in its folder. Right-click the empty space of the file list: in the folder you are in.
5. On an FTP connection and on this computer, Open in PuTTY is not offered.
6. Settings → Test settings says which PuTTY it found; set a wrong path and open: it says so.
7. **Open in Terminal**: Windows Terminal (or a console window) with ssh, in the folder, with a
   folder whose name has spaces, a quote and a semicolon. Key connection: no password asked.
8. **Editor over SSH**: VS Code opens the folder over Remote - SSH; on the other-port
   connection too. With Cursor chosen in the settings, Cursor opens.
9. **Compare files**: local folder on the left, server folder on the right, a file with the same
   name in both: right-click the server one → Compare with the other side → WinMerge shows both,
   the server side read-only. Select two local files → Compare these two. Select one: the
   command is not offered.
10. In a workflow, none of these is offered (they are commands only).

## Tor (1.0.0)

Needs FilePilot 0.8.0. Have Tor Browser, or the Tor Expert Bundle, on the computer.

1. Install **Tor**. Its review lists “Send your connections through a proxy” and “Open programs”.
2. Open the Tor panel → **Turn Tor on**. With Tor Browser open: “Tor is on” at once, with the
   address servers see. With it closed: FilePilot asks once to allow tor.exe, shows “Starting Tor…
   n%”, then “Tor is on”. The Plugins view → Tor → Permissions lists tor.exe.
3. Connect to an SFTP server: the status bar says “via Tor”, the connection list marks it **Tor**.
   On the server, `echo $SSH_CLIENT` shows a Tor address, not yours.
4. **New address**: another address; the open connection still works (it moved onto it).
5. Switch **All connections** off and only one connection on: the others connect directly (no
   mark), that one through Tor. A cloud connection (S3, Drive) switched on works through Tor too.
6. Quit Tor Browser (or stop its Tor) while Tor is on: the connections it carries fail to connect
   (“Through Tor (127.0.0.1:…)”), they never connect directly.
7. **Turn off**: open connections reconnect directly; the marks go away.
8. Close FilePilot with Tor on, open it again: Tor comes back on by itself; FilePilot's own tor.exe
   is not left running after FilePilot closes (Task Manager).
9. A workflow with **Tor: check it is on** before an upload: with Tor off the run stops at it.
10. Turn the plugin off in the Plugins view: its route ends and its tor.exe stops.

## Git - FilePilot (1.0.0)

Needs FilePilot 0.8.0 and git (on this computer; on the server for SFTP folders).

1. Install it. Its review lists “Read the Git history of folders you open”.
2. Open a local Git repository: the Git bar shows the branch, ↑/↓, uncommitted changes and the
   last commit. Open a subfolder: the bar stays. Open a folder that is not a repository: no bar.
3. **History**: commits with search and author filter; choose one: message, files with +/−,
   **Compare** opens the side-by-side view; the GitHub (or GitLab…) links open the right pages.
4. The **Git** activity-bar panel lists recent commits of the repository in the pane in front.
5. Right-click a renamed file → **History of this file**: commits from before the rename too.
   **Compare with an earlier version…**: pick a commit, see then and now.
6. On an SFTP server with a repository (and git installed there): the same bar and history.
   On an FTP connection: no bar.
7. A repository whose origin has a token (`https://user:token@…`): the token is never shown.
8. Viewing alone changes nothing: `git status` before and after is the same.
9. **Changes** tab: uncommitted files; Compare shows the last commit and now. On a server it warns
   that these are edits made on the server.
10. **Branches** tab: Switch asks first (the exact `git switch` command), then the bar shows the
    new branch. With uncommitted changes, Switch is greyed out.
11. Push a commit from elsewhere; press ↻ in the bar: ↓1 and **Pull**; Pull asks first, then the
    bar is up to date. Decline: nothing pulled.
12. A workflow: Git: check the repository → Git: pull (server folder) → a message step with
    “Deployed {gitShortCommit}: {gitMessage}” after Git: current commit. The token picker offers the
    git values; the run log lists each git command; no question during the run.
13. Git: commit changes with “Backup {date}” and Push on; Git: tag this commit “deploy-{date}”.


## Database explorer (1.0.0)

Needs FilePilot 0.9.0. A MySQL / MariaDB database on a server you reach with SFTP (a hosting
account's database), and if you can a PostgreSQL one and a SQLite file.

1. Install it. Its review lists “Open databases”, “Read the files you run it on” and “Save files
   next to them”.
2. On the SFTP server, right-click the site's `wp-config.php` → **Open this site's database**.
   FilePilot asks once to allow reaching databases through that server, then a tab opens with the
   site's tables. The Databases panel lists it; Settings → Plugins does not show the password.
3. A table: rows page by page; sort by a column; **Search all columns** and **WHERE** narrow them.
   **Edit** a row, change one field, Save: only that field changes (check in SQL). **NULL** sets
   NULL. **+ Row** adds one (empty fields take their default); the bin icon deletes after asking.
4. **Structure**: columns, keys, indexes, and How it is made. **Open in SQL** puts it in the editor.
5. **SQL**: `SELECT …; UPDATE …` gives a table and “n rows changed”; Recent keeps them. On a server
   marked production, SQL that changes data asks for a second click; a SELECT does not.
6. **Export** CSV, JSON and SQL of a searched table: the file holds the matching rows of all pages.
   **Back up**: a `.sql.gz` file; Import it into an empty database: the same tables and rows.
   Import a mysqldump file too. Stop on the progress card ends a long one.
7. **Find and replace** the site's address (Count first, then Replace): the site still works,
   widgets and theme settings included.
8. **Add a database** by hand, directly (a cloud database) and through a server; a wrong password
   says so; Change its settings fixes it.
9. On a server whose SSH does not allow forwarding (`AllowTcpForwarding no`): opening says so.
10. **Open a SQLite file** from this computer; right-click a `.sqlite` file on a server → Open in
    Database explorer; change a row; **Save to server** puts it back.
11. Workflows: **Database: back up** into a folder on this computer, then upload `{dbBackupFile}`;
    **Database: run SQL** with “Stop the workflow when it finds no rows”.

## Containers for Docker (1.0.0)

Needs FilePilot 0.9.0 and a server with Docker that you reach with SFTP (your user in the
`docker` group, or allowed `sudo` without a password for docker).

1. Install it. Its review lists “Run commands on the server you run it on”.
2. Connect to the server and open the **Docker** panel: FilePilot asks once to allow SSH commands,
   then the containers show with state, health and ports. A server without Docker: it says so.
   Without permission for Docker: it says how to fix it.
3. **Restart**, **Stop**, **Start** a container (production servers ask first); the CPU and memory
   button shows each one's use.
4. The **shell** button: the SSH terminal opens a new tab inside the container.
5. The **log** button: a tab with the last lines; Find marks a word; **Details** lists its folders
   (Open shows a bind-mounted one in the file pane) and environment (passwords hidden).
6. **All** → Compose: **Update** pulls and recreates; Down asks first. Images: pull one, remove an
   unused one. Disk and clean-up: Remove dangling images says how much was freed.
7. Workflows: **Docker Compose: update a project** after an upload; **Docker: run a command in a
   container** (`php artisan migrate --force`) gives `{dockerOutput}`.
