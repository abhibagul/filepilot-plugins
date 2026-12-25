// WordPress.org: the newest versions of WordPress, plugins and themes.

import { notStopped } from '../../../shared/errors.js';
import { eachAtOnce } from '../../../shared/async.js';
import { header, join, older } from './site.js';

async function latestWordPress() {
  const r = await FilePilotAPI.http('https://api.wordpress.org/core/version-check/1.7/');
  if (!r.ok) throw new Error(`WordPress.org answered ${r.status}`);
  const offer = (JSON.parse(r.body).offers || [])[0];
  return offer ? String(offer.current || offer.version) : null;
}

/**
 * What WordPress.org knows of these plugins ({ "dir/file.php": { Version } })
 * or themes ({ slug: { Version } }): `updates`, and `known` (all it has).
 */
async function updatesFor(kind, list) {
  if (!Object.keys(list).length) return { updates: {}, known: {} };
  const body =
    kind === 'plugins'
      ? `plugins=${encodeURIComponent(JSON.stringify({ plugins: list, active: [] }))}&all=true`
      : `themes=${encodeURIComponent(JSON.stringify({ themes: list, active: '' }))}&all=true`;
  const r = await FilePilotAPI.http(`https://api.wordpress.org/${kind}/update-check/1.1/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!r.ok) throw new Error(`WordPress.org answered ${r.status}`);
  const data = JSON.parse(r.body || '{}');
  const asMap = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { updates: asMap(data[kind]), known: { ...asMap(data[kind]), ...asMap(data.no_update) } };
}

/** The site's plugins, from their main files' headers: [{ file, slug, name, version }]. One that cannot be read is left out. */
export async function pluginsOf(ctx, site) {
  let entries = [];
  try {
    entries = await ctx.list(join(site.root, 'wp-content', 'plugins'));
  } catch (e) {
    notStopped(e);
    return [];
  }
  const found = await eachAtOnce(entries, 6, async (e) => {
    try {
      if (e.isDir) {
        if (e.name.startsWith('.')) return null;
        // The main file is usually <folder>/<folder>.php; else the first .php with a header.
        const files = (await ctx.list(e.path)).filter((f) => !f.isDir && /\.php$/i.test(f.name));
        files.sort((a, b) => (a.name === `${e.name}.php` ? -1 : b.name === `${e.name}.php` ? 1 : 0));
        for (const f of files.slice(0, 6)) {
          const text = await ctx.readText(f.path);
          const title = header(text, 'Plugin Name');
          if (title) return { file: `${e.name}/${f.name}`, slug: e.name, name: title, version: header(text, 'Version') };
        }
      } else if (/\.php$/i.test(e.name) && e.name !== 'index.php') {
        const text = await ctx.readText(e.path);
        const title = header(text, 'Plugin Name');
        if (title) return { file: e.name, slug: e.name.replace(/\.php$/i, ''), name: title, version: header(text, 'Version') };
      }
    } catch (err) {
      notStopped(err);
    }
    return null;
  });
  return found.filter(Boolean);
}

/** The site's themes, from their style.css: [{ slug, name, version }]. */
export async function themesOf(ctx, site) {
  let entries = [];
  try {
    entries = await ctx.list(join(site.root, 'wp-content', 'themes'));
  } catch (e) {
    notStopped(e);
    return [];
  }
  const found = await eachAtOnce(
    entries.filter((x) => x.isDir && !x.name.startsWith('.')),
    6,
    async (e) => {
      try {
        const text = await ctx.readText(join(e.path, 'style.css'));
        const title = header(text, 'Theme Name');
        return title ? { slug: e.name, name: title, version: header(text, 'Version') } : null;
      } catch (err) {
        notStopped(err);
        return null;
      }
    },
  );
  return found.filter(Boolean);
}

/** Plugins and themes with updates, and WordPress's own: { version, latest, lines, notListed }. */
export async function updatesOf(ctx, site, plugins, themes, version) {
  const lines = [];
  // The three questions to WordPress.org at once.
  const [latest, p, t] = await Promise.all([
    latestWordPress(),
    updatesFor('plugins', Object.fromEntries(plugins.map((x) => [x.file, { Name: x.name, Version: x.version }]))),
    updatesFor('themes', Object.fromEntries(themes.map((x) => [x.slug, { Theme: x.name, Version: x.version }]))),
  ]);
  // "?": the version could not be read, so nothing can be said about it.
  if (latest && version !== '?' && older(version, latest)) {
    const sameBranch = version.split('.').slice(0, 2).join('.') === latest.split('.').slice(0, 2).join('.');
    lines.push(`WordPress ${version} → ${latest}${sameBranch ? ' (security and bug fixes: update soon)' : ''}`);
  }
  for (const x of plugins) {
    const u = p.updates[x.file];
    if (u && u.new_version && older(x.version, u.new_version)) lines.push(`Plugin ${x.name} ${x.version} → ${u.new_version}`);
  }
  for (const x of themes) {
    const u = t.updates[x.slug];
    if (u && u.new_version && older(x.version, u.new_version)) lines.push(`Theme ${x.name} ${x.version} → ${u.new_version}`);
  }
  return { latest, lines, notListed: plugins.filter((x) => !p.known[x.file]) };
}

export const wpVersion = async (ctx, site) => ((await ctx.readText(join(site.root, 'wp-includes', 'version.php'))).match(/\$wp_version\s*=\s*'([^']+)'/) || [])[1] || '?';
