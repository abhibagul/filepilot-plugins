// PHP errors (debug.log).

import { notStopped } from '../../../shared/errors.js';
import { defined, join, name, quote } from './site.js';

const LEVELS = [
  { re: /^PHP (Fatal|Parse|Catchable fatal) error/i, kind: 'Fatal error', status: 'error', rank: 0 },
  { re: /^PHP Warning/i, kind: 'Warning', status: 'warn', rank: 1 },
  { re: /^PHP Notice/i, kind: 'Notice', status: undefined, rank: 2 },
  { re: /^PHP Deprecated/i, kind: 'Deprecated', status: undefined, rank: 3 },
];

/** Where an error comes from: a plugin, a theme, or WordPress. */
export function sourceOf(path) {
  const p = String(path).replace(/\\/g, '/');
  const plugin = p.match(/\/wp-content\/(?:mu-)?plugins\/([^/]+)/);
  if (plugin) return `plugin ${plugin[1].replace(/\.php$/, '')}`;
  const theme = p.match(/\/wp-content\/themes\/([^/]+)/);
  if (theme) return `theme ${theme[1]}`;
  if (/\/wp-(includes|admin)\//.test(p)) return 'WordPress';
  return '';
}

/**
 * debug.log → errors grouped by message: [{ kind, status, message, where,
 * source, count, last }], worst and most frequent first. Lines without a
 * date (stack traces) are left out.
 */
export function parseLog(text, sinceMs = 0) {
  const groups = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\[(\d{2})-(\w{3})-(\d{4}) (\d{2}:\d{2}:\d{2})(?: ([\w/+:-]+))?\] (.*)$/);
    if (!m) continue;
    const at = Date.parse(`${m[1]} ${m[2]} ${m[3]} ${m[4]}${!m[5] || m[5] === 'UTC' ? ' UTC' : ''}`) || 0;
    if (sinceMs && at && at < sinceMs) continue;
    const body = m[6];
    const level = LEVELS.find((l) => l.re.test(body));
    if (!level) continue;
    const rest = body.replace(/^PHP [\w ]+?:\s+/, '');
    const place = rest.match(/ in (\/?[^ ]+\.php)(?: on line |:)(\d+)/);
    const message = rest.replace(/ in \/?[^ ]+\.php(?: on line |:)\d+.*$/, '').replace(/\s+/g, ' ').slice(0, 220);
    const k = `${level.kind}|${message}|${place ? place[1] + place[2] : ''}`;
    const g = groups.get(k) || { kind: level.kind, status: level.status, rank: level.rank, message, where: place ? `${name(place[1])}:${place[2]}` : '', source: place ? sourceOf(place[1]) : '', count: 0, last: 0 };
    g.count++;
    g.last = Math.max(g.last, at);
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank || b.count - a.count || b.last - a.last);
}

export const errorLine = (g) =>
  `${g.count > 1 ? `×${g.count} ` : ''}${g.kind}: ${g.message}${g.source || g.where ? ` (${[g.source, g.where].filter(Boolean).join(', ')})` : ''}${
    g.last ? ` · last ${new Date(g.last).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}` : ''
  }`;

/** Most bytes of debug.log read over a file connection; beyond, only its end over SSH. */
const LOG_LIMIT = 10 * 1048576;

export async function readLog(ctx, site, config) {
  const custom = defined(config, 'WP_DEBUG_LOG');
  const standard = join(site.root, 'wp-content', 'debug.log');
  const path = typeof custom === 'string' && custom ? custom : standard;
  let entry = null;
  if (path === standard) {
    try {
      entry = (await ctx.list(join(site.root, 'wp-content'))).find((e) => e.name === 'debug.log') || null;
    } catch (e) {
      notStopped(e);
    }
    if (!entry) return { path, missing: true };
    if (entry.size <= LOG_LIMIT) return { path, size: entry.size, text: await ctx.readText(path) };
  }
  // Too big, or kept elsewhere: its end, over SSH.
  try {
    const text = String(await ctx.ssh(`tail -c 2000000 ${quote(path)} 2>/dev/null || echo FILEPILOT_NO_LOG`));
    if (text.includes('FILEPILOT_NO_LOG')) return { path, missing: true };
    return { path, size: entry ? entry.size : text.length, text, tail: !!entry };
  } catch (e) {
    notStopped(e);
    return { path, size: entry ? entry.size : 0, tooBig: !!entry, missing: !entry };
  }
}
