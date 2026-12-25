# Changes

## 1.1.1

- **Clear after changes**: when one site cannot be cleared (its token refused), the other sites are still cleared, and the result says which one was not.
- **Warm-up** after clearing a whole site follows a sitemap index (WordPress's wp-sitemap.xml, Yoast's sitemap_index.xml) to its pages; before, only the home page was loaded. Pages load four at a time.
- The **check cache status** block says an address that does not answer, or answers 4xx or 5xx, and still checks the others.
- Its code is now made of modules (in `src/`), built into the one file FilePilot runs.

## 1.1.0

- **All your sites, in several Cloudflare accounts**: one token per account (the panel → Tokens), sites listed together and grouped by account; each site uses the token that reaches it.
- **A panel that holds many sites**: a list with search; a page per site (clear everything, pages or a folder; pause caching; Under attack; last clears); a table of every site when the panel is opened in a tab.
- **Right-click finds the site by itself**: from the connection's website (connection settings → Website), from the site's name in the path (shared hosting), or a folder it learned. Two connections with the same folder never mix up. Folders clear everything under them.
- **Clear after changes**, per site: files you upload, delete or rename are cleared by themselves a few seconds later (asks for the new permission “Know which files you upload, delete or rename”).
- **Ten workflow blocks**: clear (everything, addresses, folders), clear only what the workflow changed, warm up, check cache status, check the site is live, pause caching, Under attack, Always Online, browser cache time, cache everything in a folder.
- **Clears what visitors open**: a folder's index page by the folder's address, www. and non-www, and optionally ?v= copies; **warm-up** after clearing.
- **Production sites** say so before Clear everything and Under attack (marked by themselves from production connections).
- A token that stops working is said soon after FilePilot starts.
- **A calmer site page**: Clear, Settings and Activity tabs, with explanations on hover.
- **Check Cloudflare cache status** (right-click): HIT, MISS, DYNAMIC… in plain words.
- **Traffic** of the last 7 days on each site's page, and **speed settings**: Always Online, browser cache time, cache everything in a folder (only FilePilot's own cache rules are ever changed).
- Its logo on the panel's button in the left bar.
- **Not live yet** is explained: a site whose nameservers don't point to Cloudflare yet.
- **Test settings** says what each token reaches, or which permission is missing.
- Up to 100 addresses per request, and when Cloudflare says "too many requests" it waits and tries again.
- Tokens are kept in your system's keychain.
- Needs FilePilot 0.7.0. Your token, main site and workflows of 1.0 keep working.

## 1.0.0

- First version: clear everything or chosen addresses, from a workflow step or the right-click menu.
