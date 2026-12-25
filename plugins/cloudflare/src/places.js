// Where files are on the web: a connection's website, web roots, folders learned before; finding the sites of chosen files.

import { readJson, setting } from './accounts.js';
import { hostOf, zoneForHost } from './api.js';

const norm = (/** @type {string} */ p) => p.replace(/\\/g, '/').replace(/\/+$/, '');

/** The address of a file on the server, from a site's address and folder; null when it is not inside. */
export function urlOf(/** @type {string} */ address, /** @type {string} */ root, /** @type {string} */ path) {
  const p = norm(path);
  const r = norm(root || '');
  if (r && !(p === r || p.startsWith(`${r}/`))) return null;
  const rest = (r ? p.slice(r.length) : p) || '/';
  const encoded = rest
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return address.replace(/\/+$/, '') + (encoded.startsWith('/') ? encoded : `/${encoded}`);
}

/** Folders a website is usually served from. */
const WEB_ROOTS = ['public_html', 'public', 'htdocs', 'httpdocs', 'www', 'html', 'web', 'webroot', 'wwwroot', 'dist', 'build', '_site'];

/** The folder a site is probably served from, for a file in it (a folder counts as a place inside itself). */
export function guessRoot(/** @type {string} */ path, /** @type {string} */ siteName, isDir = false) {
  const parts = norm(path).split('/');
  if (!isDir) parts.pop();
  for (let i = parts.length - 1; i > 0; i--) if (WEB_ROOTS.includes(parts[i].toLowerCase())) return parts.slice(0, i + 1).join('/') || '/';
  if (siteName) {
    const i = parts.findIndex((p) => p.toLowerCase() === siteName.toLowerCase() || p.toLowerCase() === `www.${siteName.toLowerCase()}`);
    if (i > 0) return parts.slice(0, i + 1).join('/');
  }
  return parts.join('/') || '/';
}

/**
 * A site named in the path, as shared hosting lays out several domains
 * (/home/u/domains/example.com/public_html/…): its web address, or null.
 */
export function fromPath(/** @type {Zone[]} */ zones, /** @type {string} */ path) {
  const parts = norm(path).split('/');
  for (let i = parts.length - 1; i > 0; i--) {
    const seg = parts[i].toLowerCase();
    const zone = zones.find((z) => seg === z.name || seg === `www.${z.name}`);
    if (!zone) continue;
    // The web root under it (public_html, public…), else the domain's folder itself.
    let root = parts.slice(0, i + 1).join('/');
    for (let j = i + 1; j < parts.length; j++) {
      if (WEB_ROOTS.includes(parts[j].toLowerCase())) {
        root = parts.slice(0, j + 1).join('/');
        break;
      }
    }
    const url = urlOf(`https://${seg}`, root, path);
    return url ? { zone, url } : null;
  }
  return null;
}

/** @typedef {{ conn: string, server: string | null, root: string, address: string, zoneId: string }} Learned */

/** The site of a file in a folder learned earlier on this connection (the deepest folder wins). */
function fromLearned(/** @type {Learned[]} */ learned, /** @type {Zone[]} */ zones, /** @type {string} */ conn, /** @type {string} */ path) {
  /** @type {{ zone: Zone, url: string, depth: number } | null} */
  let best = null;
  for (const l of learned) {
    if (l.conn !== conn) continue;
    const zone = zones.find((z) => z.id === l.zoneId);
    const url = zone ? urlOf(l.address, l.root, path) : null;
    if (zone && url && (!best || norm(l.root).length > best.depth)) best = { zone, url, depth: norm(l.root).length };
  }
  return best;
}

/**
 * Where each chosen file is: its site and address, the host no token
 * reaches (`missing`), or neither.
 */
export async function locateAll(/** @type {any[]} */ chosen, /** @type {Zone[]} */ zones, /** @type {string} */ conn, /** @type {{ url: string, root: string } | null} */ website) {
  /** @type {Learned[]} */
  const learned = await readJson('folders', []);
  // Version 1.0 kept one website address and server folder, for any server.
  const [oldSite, oldRoot] = [await setting('site'), await setting('root')];
  return chosen.map((f) => {
    // 1. The connection's website (FilePilot gave the file its address; a website set just now applies here).
    const url = website ? urlOf(website.url, website.root, f.path) : f.url;
    if (url) {
      const zone = zoneForHost(zones, hostOf(url));
      return zone ? { f, zone, url } : { f, missing: hostOf(url) };
    }
    // 2. The site's name in the path; 3. a folder learned before.
    const found = fromPath(zones, f.path) || fromLearned(learned, zones, conn, f.path);
    if (found) return { f, zone: found.zone, url: found.url };
    const old = oldSite ? urlOf(oldSite, oldRoot, f.path) : null;
    const oldZone = old ? zoneForHost(zones, hostOf(old)) : null;
    return old && oldZone ? { f, zone: oldZone, url: old } : { f };
  });
}

/**
 * Each chosen file's site and web address: found by itself, else asked once
 * (the connection's website, or which site a folder is). Null when the
 * person cancels.
 */
export async function resolveChosen(/** @type {any} */ ctx, /** @type {Zone[]} */ zones, /** @type {string} */ submit) {
  const chosen = ctx.files;
  const conn = ctx.connection ? ctx.connection.id || ctx.connection.name : 'local';
  /** @type {{ url: string, root: string } | null} */
  let website = null;
  let located = await locateAll(chosen, zones, conn, website);
  const first = located.find((l) => !l.zone && !l.missing);
  if (first) {
    const f = first.f;
    const lower = norm(f.path).toLowerCase();
    const guess = zones.find((z) => lower.includes(z.name.toLowerCase()));
    const root = guessRoot(f.path, guess ? guess.name : '', f.isDir);
    if (ctx.connection && !ctx.connection.website) {
      // The connection has no website yet: FilePilot asks for it and saves it in the connection.
      website = await ctx.askWebsite({ url: guess ? `https://${guess.name}` : '', root });
      if (!website) return null;
    } else {
      // This computer, or a folder outside the connection's website: which site is it?
      const rest = norm(f.path).slice(root === '/' ? 0 : root.length) || '/';
      const answer = await ctx.ask({
        title: `Which site is ${f.isDir ? 'this folder' : 'this file'} on?`,
        message: `FilePilot remembers it for this folder and the folders inside it${ctx.server ? ` on ${ctx.server}` : ''}.`,
        submit,
        fields: [
          { key: 'zone', label: 'Site', type: 'select', options: zones.map((z) => ({ value: z.id, label: z.name })), default: (guess || zones[0]).id },
          { key: 'address', label: 'Website address', placeholder: 'https://example.com', help: 'Where visitors open the site.', default: guess ? `https://${guess.name}` : '', required: true },
          {
            key: 'root',
            label: 'Server folder of the site',
            help: `The folder served at the website address (its index.html or index.php is here). With this folder, ${f.name} is at ${guess ? `https://${guess.name}` : 'the website address'}${rest}.`,
            default: root,
            required: true,
          },
        ],
      });
      if (!answer) return null;
      const address = String(answer.address || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^/\s]+/i.test(address)) throw new Error('The website address starts with https://');
      /** @type {Learned[]} */
      const learned = await readJson('folders', []);
      const entry = { conn, server: ctx.server, root: norm(String(answer.root || '')) || '/', address, zoneId: String(answer.zone) };
      await FilePilotAPI.saveSetting('folders', JSON.stringify([...learned.filter((l) => !(l.conn === conn && l.root === entry.root)), entry]));
    }
    located = await locateAll(chosen, zones, conn, website);
  }
  return located;
}
