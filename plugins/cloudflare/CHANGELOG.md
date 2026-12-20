# Changes

## 1.1.0

- **All your sites**: the plugin lists the sites your token reaches. Choose a main site in Settings, or name a site in a workflow step (`example.com`).
- **A Cloudflare panel**: each site's status, Clear everything (asks first), clear chosen addresses, Development Mode on or off, and the last clears.
- **Right-click learns your folders**: the first time in a folder it asks which site it is, then clears the right addresses by itself. Several sites, on several servers.
- **Folders**: right-click a folder to clear everything under it; also in the panel and the workflow step ("Everything under these folders").
- **I’m Under Attack** on and off in the panel, back to the security level you had.
- Up to 100 addresses per request, and when Cloudflare says "too many requests" it waits as asked and tries again.
- **Command palette**: Clear Cloudflare cache of a site….
- **Test settings** says which sites the token reaches, or exactly which permission is missing.
- The token is kept in your system's keychain.
- Results list the addresses cleared, and any file outside the site's folder.
- Needs FilePilot 0.7.0. Settings and workflows of 1.0 keep working.

## 1.0.0

- First version: clear everything or chosen addresses, from a workflow step or the right-click menu.
