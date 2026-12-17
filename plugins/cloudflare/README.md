# Cloudflare for FilePilot

Clears Cloudflare's cache after you upload, so visitors get the new files.

- **Workflow step “Clear Cloudflare cache”**: everything, or a list of addresses. Put it after a
  Sync or Copy step in a deploy workflow.
- **Right-click → “Clear Cloudflare cache for these files”**: clears the addresses of the files you
  chose.

## Setting up

In FilePilot, **Settings → Plugins → Cloudflare**:

1. **API token**: Cloudflare dashboard → My Profile → API Tokens → Create Token → “Custom token”
   with the permission **Zone → Cache Purge → Purge** for your zone.
2. **Zone ID**: Cloudflare dashboard → your site → Overview (right-hand column).
3. For the right-click menu: the **website address** (`https://example.com`) and the **server
   folder** the site is served from (`/var/www/html`). `/var/www/html/css/a.css` then becomes
   `https://example.com/css/a.css`.

## Permissions

- **Connect to the internet**: only to `api.cloudflare.com`.

It reads no files: the right-click menu only uses the names of the files you chose.
