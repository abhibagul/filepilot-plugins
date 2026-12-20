# Cloudflare for FilePilot

Clears Cloudflare's cache after you upload, so visitors get your new files instead of old copies. It works for all your sites, in one Cloudflare account or several (yours and your clients').

## What it adds

- **The Cloudflare panel** (its logo in the left bar): your sites, grouped by Cloudflare account, with a search box. Click a site for three tabs:
  - **Clear**: everything, some pages, or a folder;
  - **Settings**: on Cloudflare (pause caching, Under attack, Always Online, browser cache time, folders cached whole) and in FilePilot (clear after changes, warm up, www. and non-www, versioned copies, production site). Point at a setting's name for what it does;
  - **Activity**: traffic of the last 7 days, the last clears, the folders it learned.
  Open the panel in a tab (↗) for a table of every site.
- **Right-click → Clear from Cloudflare cache** on files or folders on your server, and **Check Cloudflare cache status**.
- **Clear after changes** (per site): files you upload, delete or rename are cleared by themselves a few seconds later; a renamed file at its old address.
- **Workflow blocks**: Clear Cloudflare cache; Clear Cloudflare cache of changed files (what earlier steps copied, synced, wrote, deleted or renamed); Warm up Cloudflare cache; Check Cloudflare cache status; Check the site is live on Cloudflare; Pause Cloudflare caching; Cloudflare Under attack mode; Cloudflare Always Online; Cloudflare browser cache time; Cache everything in a folder.
- **Command palette → Clear Cloudflare cache of a site…**

## What a clear includes

Visitors reach a page by more than one address, so a clear covers them:

- a folder's index page by the folder's address too: `/blog/index.html` also clears `/blog/` and `/blog`;
- `example.com` and `www.example.com` together (Settings → www. and non-www, on by default);
- with **Versioned copies** on, `style.css?v=3` and other query-string copies too;
- with **Warm up after clearing** on, the cleared pages are loaded again right away (after Clear everything: the home page and up to 30 pages of the sitemap), so the first visitor gets them quickly.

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
- **Know which files you upload, delete or rename**: their paths and web addresses after the change (never their contents), to clear them for the sites where you switched on **Clear after changes**, and for the workflow block that clears what a workflow changed. Nothing happens for other sites.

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
| “Token … no longer works” soon after FilePilot starts | That token was revoked or expired: Cloudflare panel → Tokens, remove it and add a new one. |
| Cloudflare is limiting requests | Cloudflare limits how often the cache can be cleared (the free plan: about 5 times a minute after the first 25). FilePilot waits and tries again a few times. |
