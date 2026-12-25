// The site: finding its root from a file, reading wp-config.php.

import { isStop } from '../../../shared/errors.js';

export const name = (p) => String(p).replace(/[/\\]+$/, '').split(/[/\\]/).pop();
const sepOf = (p) => (String(p).includes('/') || !String(p).includes('\\') ? '/' : '\\');
export const join = (dir, ...parts) => [String(dir).replace(/[/\\]+$/, ''), ...parts].join(sepOf(dir));
export const parentOf = (p) => {
  const s = String(p).replace(/[/\\]+$/, '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i > 0 ? s.slice(0, i) : i === 0 ? '/' : s;
};
export const today = () => new Date().toISOString().slice(0, 10);
export const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const https = (url) => (url && /^https:\/\//.test(url) ? url : null);

// ── The site ────────────────────────────────────────────────────────────

/** A path as one shell word: '…' with any ' inside escaped; ~/ stays the home folder. */
export function quote(s) {
  const t = String(s);
  if (t.startsWith('~/')) return `"$HOME"/${quote(t.slice(2))}`;
  return `'${t.replace(/'/g, `'\\''`)}'`;
}

/** The site's folder from what was right-clicked: the folder itself, or the one around wp-config.php, wp-content, wp-admin or wp-includes. */
export function rootOf(file) {
  if (!file.isDir) return parentOf(file.path);
  return ['wp-content', 'wp-admin', 'wp-includes'].includes(name(file.path).toLowerCase()) ? parentOf(file.path) : file.path;
}

/** 1.0's rule, kept for its tests: the folder of a wp-config.php, or the folder. */
export const folderOf = (file) => (file.isDir ? file.path : parentOf(file.path) || '/');

export const isSite = (entries) => {
  const names = new Set(entries.map((e) => e.name));
  return names.has('wp-includes') && names.has('wp-load.php');
};

/**
 * The WordPress site that was right-clicked: its folder, what is in it and
 * its web address. Says so when the folder is not a WordPress site.
 */
export async function siteOf(ctx) {
  if (ctx.files.length !== 1) throw new Error('Choose one WordPress site (its folder)');
  const clicked = ctx.files[0];
  const root = rootOf(clicked);
  const entries = await ctx.list(root);
  if (!isSite(entries)) {
    throw new Error(`${name(root) || root} is not a WordPress site: right-click the folder that has wp-admin, wp-content and wp-config.php in it`);
  }
  // Its web address: of the folder, or of what was clicked inside it.
  let url = clicked.url || null;
  if (url && clicked.path !== root) url = url.replace(/\/[^/]*\/?$/, '');
  url = url ? url.replace(/\/+$/, '') : null;
  return { root, entries, url, label: url ? url.replace(/^https?:\/\//, '') : name(root) };
}

/** wp-config.php: in the site's folder, or (as WordPress allows) the one above it. */
export async function readConfig(ctx, site) {
  const here = !site.entries || site.entries.some((e) => e.name === 'wp-config.php');
  const path = here ? join(site.root, 'wp-config.php') : join(parentOf(site.root), 'wp-config.php');
  try {
    return { path, text: await ctx.readText(path) };
  } catch (e) {
    if (isStop(e)) throw e;
    return { path, text: '' };
  }
}

/** A define() from wp-config.php: true, false, a string, or undefined (not set, or commented out). */
export function defined(config, key) {
  const re = new RegExp(`^[ \\t]*define\\s*\\(\\s*['"]${key}['"]\\s*,\\s*(true|false|'[^']*'|"[^"]*"|\\d+)\\s*\\)`, 'mi');
  const m = String(config).match(re);
  if (!m) return undefined;
  const v = m[1];
  if (/^true$/i.test(v)) return true;
  if (/^false$/i.test(v)) return false;
  if (/^\d+$/.test(v)) return Number(v) !== 0;
  return v.slice(1, -1);
}

/** A header field of a plugin's main file or a theme's style.css ("Version: 1.2"). */
export function header(text, field) {
  const m = String(text).slice(0, 8192).match(new RegExp(`^[ \\t/*#@]*${field}:[ \\t]*(.+)$`, 'mi'));
  return m ? m[1].replace(/\s*\*\/.*$/, '').trim() : '';
}

/** Whether version a is older than b ("6.7.1" < "6.8"). */
export function older(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return false;
}
