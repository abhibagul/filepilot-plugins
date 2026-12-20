# Cloudflare for FilePilot

Clears Cloudflare's cache after you upload, so visitors get your new files instead of old copies. It works for all your sites, in one Cloudflare account or several (yours and your clients').

## What it adds

- **The Cloudflare panel** (its logo in the left bar): all your sites, grouped by Cloudflare account, with a search box. Click a site for its page:
  - its traffic over the last 7 days: requests, how much came from Cloudflare's cache, data saved, threats stopped;
  - clear everything, some pages or a folder;
  - pause caching while you work (Development Mode), **Under attack**, **Always Online**, and how long browsers keep files;
  - **cache everything in a folder** (HTML too, which Cloudflare normally skips);
  - **Clear after I upload**: files you upload to the site are cleared by themselves a few seconds later;
  - the last clears.
  Open the panel in a tab (↗) for a table of every site.
- **Right-click → Check Cloudflare cache status**: is the file cached (HIT), not yet (MISS), or never (DYNAMIC, BYPASS), and why, in plain words.
- **Right-click → Clear from Cloudflare cache** on files or folders on your server: a file clears its own address, a folder everything under it. FilePilot finds the site by itself (below).
- **Command palette → Clear Cloudflare cache of a site…**
- **Workflow step “Clear Cloudflare cache”**: everything, some addresses, or everything under some folders, for any of your sites. Put it after a Sync or Copy step in a deploy workflow.

## Setting up

1. In Cloudflare: **My Profile → API Tokens → Create Token → Custom token**, with these permissions for the sites you want (Zone Resources):
   - **Zone → Zone → Read**, to list your sites;
   - **Zone → Cache Purge → Purge**, to clear the cache;
   - optional: **Zone → Zone Settings → Edit** (pause caching, Under attack, Always Online, browser cache), **Zone → Analytics → Read** (traffic), **Zone → Cache Rules → Edit** (cache everything in a folder). Without them those parts say what the token needs.
2. In FilePilot, open the Cloudflare panel and paste the token (or on this plugin's page → **Settings**). **Test settings** says which sites it reaches.
3. More accounts: the panel → **Tokens** → **Add a token**, one per Cloudflare account. Each site uses the token that reaches it.

FilePilot keeps tokens in your system's keychain, encrypted with your master password if you set one.

## How a file finds its site

1. **The connection's website.** In the connection's settings, **Website** holds the site's address and the server folder it is served from (Open in Browser uses it too). `/var/www/html/css/site.css` then is `https://example.com/css/site.css`. Two connections with the same folder each use their own website.
2. **The site's name in the path**, as shared hosting keeps several domains under one login: `/home/you/domains/example.com/public_html/…` belongs to `example.com`.
3. **A folder you told it about.** The first time neither works, it asks: for a connection without a website, FilePilot asks for the website and saves it in the connection; otherwise, which site the folder is. A site's page lists the folders it learned, with **Forget**.

## Permissions

- **Connect to the internet**: to `api.cloudflare.com`, and to your own sites' addresses when you check a file's cache status.
- **Know which files you upload**: their paths and web addresses after an upload, to clear them for the sites where you switched on **Clear after I upload**. It is told nothing else, and nothing happens for other sites.

It reads no files: it only uses their names and addresses.

## When something goes wrong

| FilePilot says | What to do |
|---|---|
| Not live on Cloudflare yet | The domain's nameservers still point to your host, so visitors don't go through Cloudflare and clearing changes nothing for them. Finish adding the site in Cloudflare. |
| Cloudflare does not accept this API token | Copy the whole token again, or create a new one. |
| The API token is not allowed to do this | Edit the token in Cloudflare: add the permission named, for this site. |
| No token reaches example.org | Add the site to a token's Zone Resources, or add a token for its account. |
| The token needs Zone Settings → Edit | Add that permission to pause caching and switch Under attack. |
| Cache everything in a folder: “give the token Zone → Cache Rules → Edit” | Add that permission. FilePilot adds and removes only its own rules; your other cache rules stay. |
| Cloudflare is limiting requests | Cloudflare limits how often the cache can be cleared (the free plan: about 5 times a minute after the first 25). FilePilot waits and tries again a few times. |
