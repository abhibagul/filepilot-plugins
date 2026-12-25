# FilePilot plugin catalogue

This is the official plugin catalogue of [FilePilot](https://github.com/abhibagul/filepilot-ftp-client). FilePilot's **Settings → Plugins** lists the plugins in this repository's `registry.json` and can install and update them. Plugin authors add their plugin with a pull request; maintainers review it and merge.

Users can also point Settings at another catalogue URL, for example a private one for their company built from a copy of this repository.

```
filepilot-plugins/
├── registry.json                     ← the catalogue FilePilot reads
├── plugins/                          ← FilePilot's own plugins (see below)
│   └── <folder>/src/*.js             ← a plugin's code, in modules (src/main.js first)
├── shared/                           ← helpers several plugins use (HTML, counts and sizes, errors, a few at a time)
├── scripts/bundle.mjs                ← builds each plugin's index.js from src/ and shared/
├── scripts/build-plugins.mjs         ← zips plugins/ into dist/ and updates their entries
├── scripts/test-plugins.mjs          ← tests of the plugins in plugins/
├── scripts/validate-registry.mjs     ← checks every entry
└── .github/workflows/validate.yml    ← runs the tests and the check on each pull request
```

## FilePilot's own plugins

| Folder | Plugin | Asks for | Adds |
|---|---|---|---|
| `plugins/cloudflare` | Cloudflare cache purge | internet | Workflow step "Clear Cloudflare cache"; right-click "Clear from Cloudflare cache" |
| `plugins/image-tools` | Image tools | read and write files | Resize/convert workflow step; right-click web copies, WebP copies and thumbnails |
| `plugins/wordpress` | WordPress helper | SSH commands | Database backup, maintenance mode and cache steps; right-click status and cache on `wp-config.php` |
| `plugins/putty` | PuTTY connector | open programs | Right-click "Open in PuTTY" on SFTP folders: signed in, in that folder |
| `plugins/tor` | Tor | internet, open programs, route connections | The Tor panel: chosen connections (or all) through Tor, a new address on demand; workflow blocks |
| `plugins/git` | Git - FilePilot | run git (read; changes confirmed) | A Git bar above Git folders, a History tab with compare, file history, links to GitHub/GitLab/Bitbucket |
| `plugins/docker` | Containers for Docker | SSH commands | The Docker side panel (a server's containers) and a tab per server: overview, containers, Compose projects, images, volumes and clean-up; a container's files in the file pane; workflow blocks |
| `plugins/database` | Database explorer | open databases, read and write files | MySQL, MariaDB, PostgreSQL and SQLite through SSH or directly: tables, rows, SQL, exports, backups, imports, find and replace; right-click "Open this site's database"; workflow blocks |

`drafts/` holds plugins that are ready but not in the catalogue yet (Open in Terminal, Editor over SSH, Compare files); move one into `plugins/` to list it.

Each folder has a README for users. To change one:

```sh
node scripts/bundle.mjs                   # index.js again from src/ (after changing src/ or shared/)
node --test scripts/test-plugins.mjs scripts/tests/*.test.mjs   # the plugins' tests
node scripts/build-plugins.mjs            # dist/<id>-<version>.zip and their registry entries
node scripts/validate-registry.mjs --local  # check the entries against dist/ before release
```

To try the catalogue before publishing it, run `node scripts/serve-local.mjs` and, in FilePilot started with `npm run tauri dev`, set **Plugins → ⋯ → Plugin catalogue…** to `http://127.0.0.1:8787/registry.json` (development builds only; released FilePilot takes https catalogues only).

### A plugin's code

FilePilot runs one file, the plugin's `index.js`. The plugins here are written as modules in `src/` (its entry is `src/main.js`) and use the helpers in `shared/`; `node scripts/bundle.mjs` joins them into `index.js`, a readable file with their comments, which is what the zip holds and what reviewers read. Never change `index.js` by hand: the tests and `build-plugins.mjs` refuse one that is not what its modules build.

Modules use plain `import { a, b } from './x.js'` (paths in this repository), `import './x.js'` for a module that only registers things, `export` before a declaration and `export { a, b }`. Once joined they share one scope, so the bundler also refuses: two modules declaring the same top-level name, a module using another's name without importing it, importing what is not exported or not used, changing an imported name (export a function that does), and top-level code nothing uses. What a plugin does not use of `shared/` is left out of its file. A plugin from someone else may keep a single `index.js` and no `src/`.

Raise `version` in the plugin's `manifest.json` for every change. Then publish a GitHub release named `<folder>-v<version>` (for example `cloudflare-v1.0.1`) with the zip from `dist/` attached, and merge the registry change after the release exists, because FilePilot and the `validate` check download from the release.

FilePilot reads `https://raw.githubusercontent.com/abhibagul/filepilot-plugins/main/registry.json`.

## The catalogue format

```json
{
  "schema": 1,
  "plugins": [
    {
      "id": "com.example.backblaze-tools",
      "name": "Backblaze tools",
      "version": "1.2.0",
      "description": "Lifecycle rules and hidden-file cleanup for B2 buckets.",
      "author": "Jane Doe",
      "homepage": "https://github.com/janedoe/filepilot-backblaze-tools",
      "download": "https://github.com/janedoe/filepilot-backblaze-tools/releases/download/v1.2.0/plugin.zip",
      "sha256": "9f2c…64 hex characters…",
      "tags": ["cloud", "panel"],
      "min_app_version": "0.1.2",
      "permissions": ["network"],
      "adds": ["Workflow step “Apply lifecycle rules”"],
      "verified": false
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Must equal `id` in the plugin's `manifest.json`. Letters, digits, `.`, `_`, `-` only. |
| `name`, `version` | yes | Shown in the catalogue. FilePilot offers an update when `version` is higher than the installed one. |
| `download` | yes | An `https://` link to a zip of the plugin, normally a GitHub release asset. |
| `sha256` | yes | SHA-256 of that zip. FilePilot refuses to install a download that does not match. |
| `description`, `author`, `homepage`, `tags` | no | Shown in the catalogue; `homepage` gets a "Source" link. |
| `min_app_version` | no | Older FilePilot versions show the plugin but do not install it. |
| `permissions` | no | Must list every entry of `permissions` in the plugin's `manifest.json`: `"network"`, `"files:read"`, `"files:write"` or `"ssh"`. Shown to the user before installing; a download asking for more is refused. |
| `adds` | no | Short lines saying what the plugin adds to FilePilot, shown on its store page. `build-plugins.mjs` writes them from the manifest. |
| `verified` | no | Set by maintainers only, after reviewing the code of that exact version. |

Entries without a valid `id`, `name`, https `download` or 64-character `sha256` are ignored by FilePilot.

## What FilePilot does when you click Install

1. Downloads the zip (https only, 25 MB at most).
2. Checks its SHA-256 against the catalogue. A different file is never installed.
3. Unpacks it into a temporary folder, rejecting paths that would leave that folder and archives that unpack to more than 100 MB.
4. Finds `manifest.json` at the top of the zip, or inside its only folder.
5. Checks that the manifest's `id` is the one the catalogue promised, and that the manifest asks for no permission the catalogue does not list.
6. Replaces any older version in the plugins folder and reloads plugins.

Before installing, FilePilot tells the user whether the plugin was reviewed and which permissions it asks for.

## What a plugin can do

Each plugin runs in its own isolated worker. It has no access to the FilePilot window, saved connections, passwords or other plugins. It can only:

- add the connection type its manifest declares (`protocol`), and see the files the user opens through it;
- add the panels its manifest declares (`panels`); their HTML is cleaned of scripts, frames and forms before it is shown;
- add the workflow steps, right-click commands and previews its manifest declares (`contributes`);
- keep its own settings and show notifications;
- connect to public internet addresses, only with `"network"` (never to this computer or the local network);
- read the files the user chose for a command or step, only with `"files:read"`, and write next to them, only with `"files:write"`;
- run commands over SSH on the server a command or step was used on, only with `"ssh"`, after the user agrees once for that server. FilePilot asks again before every change on a server marked as production.

## Publishing a plugin (for authors)

1. Build your plugin folder: `manifest.json` plus its entry script. See *Settings → Plugins → Creator Guide* in FilePilot.
2. Zip the folder and attach the zip to a GitHub release of your repository.
3. Compute its checksum:
   - macOS/Linux: `shasum -a 256 plugin.zip`
   - Windows: `Get-FileHash plugin.zip -Algorithm SHA256`
4. Open a pull request adding your entry to `registry.json`. Use a new `version` and `sha256` for every release, because a changed zip under the same hash is refused.

The `validate` check must pass before a pull request can be merged.

## Reviewing (for maintainers)

- The check confirms the download works, the hash matches and the manifest id is right.
- To mark an entry `"verified": true`, read the plugin's code for that exact zip. Look for network calls to unexpected hosts (especially sending what users type into its settings or panels), and obfuscated code.
- A new version of a verified plugin is a new review. Leave `verified` false until it has been reviewed.
