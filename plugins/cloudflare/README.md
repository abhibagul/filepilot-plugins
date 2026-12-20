# Cloudflare for FilePilot

Clears Cloudflare's cache after you upload, so visitors get the new files instead of old copies. It works for all the sites your Cloudflare token can reach.

## What it adds

- **The Cloudflare panel** (cloud icon in the left bar): your sites and their status, **Clear everything**, clearing chosen addresses, **Development Mode** on or off, and the last clears.
- **Right-click → Clear Cloudflare cache for these files**: clears exactly the addresses of the files you chose on your server. The first time in a folder it asks which site the folder is and remembers it.
- **Command palette → Clear Cloudflare cache of a site…**: clears everything for the site you pick.
- **Workflow step “Clear Cloudflare cache”**: everything, or a list of addresses, for any of your sites. Put it after a Sync or Copy step in a deploy workflow.

## Setting up

1. In Cloudflare: **My Profile → API Tokens → Create Token → Custom token** with these permissions, for the sites you want (Zone Resources):
   - **Zone → Zone → Read**, to list your sites;
   - **Zone → Cache Purge → Purge**, to clear the cache;
   - optional: **Zone → Zone Settings → Edit**, to switch Development Mode from FilePilot.
2. In FilePilot: open the Cloudflare panel and paste the token, or paste it on this plugin's page under **Settings**. Click **Test settings** to see the sites it reaches.
3. Choose your **main site** in Settings: workflow steps that name no site use it.

FilePilot keeps the token in your system's keychain, encrypted with your master password if you set one.

## Which address a file has

For each site you set the **website address** (`https://example.com`) and the **server folder** it is served from (`/var/www/example.com/public`). A file `/var/www/example.com/public/css/site.css` then has the address `https://example.com/css/site.css`. Set them in the panel (**Right-click menu for this site**), or answer the question the first time you right-click a file there.

## Permissions

- **Connect to the internet**: only to `api.cloudflare.com`.

It reads no files: the right-click menu only uses the names of the files you chose.

## When something goes wrong

| FilePilot says | What to do |
|---|---|
| Cloudflare does not accept this API token | Copy the whole token again, or create a new one. |
| The API token is not allowed to do this | Edit the token in Cloudflare: add the permission named, for this site. |
| Your token does not reach example.org | Add the site to the token's Zone Resources. |
| Cloudflare is limiting requests | Wait a minute: Cloudflare limits how often the cache can be cleared. |
