// Sizes, times and states in words.

import { plural } from '../../../shared/format.js';

const UNITS = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };

/** "1.703MiB", "456MB", "12.3kB", "0B" → bytes. */
export function parseSize(s) {
  const m = String(s || '')
    .trim()
    .match(/^([\d.]+)\s*([kmgt]?i?b?)$/i);
  if (!m) return 0;
  let u = (m[2] || 'b').toLowerCase();
  if (!u.endsWith('b')) u += 'b';
  return Number(m[1]) * (UNITS[u] || 1);
}

/** Bytes for people: "456 MB", "9.6 MB", "114 kB". */
export function human(n) {
  if (!(n > 0)) return '0 B';
  const u = ['B', 'kB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) {
    n /= 1000;
    i++;
  }
  return `${n >= 100 || i === 0 ? Math.round(n) : Number(n.toFixed(1))} ${u[i]}`;
}

/** A length of time in words: "6 minutes", "2 days". */
export function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return plural(s, 'second');
  const m = Math.round(s / 60);
  if (m < 60) return plural(m, 'minute');
  const h = Math.round(m / 60);
  if (h < 48) return plural(h, 'hour');
  const d = Math.round(h / 24);
  if (d < 60) return plural(d, 'day');
  if (d < 730) return plural(Math.round(d / 30), 'month');
  return plural(Math.round(d / 365), 'year');
}

/** Nanoseconds (Docker's health check times) as "5 s" or "2 min". */
export function nsText(ns) {
  const s = Math.round(Number(ns || 0) / 1e9);
  if (!s) return '';
  return s < 120 ? `${s} s` : `${Math.round(s / 60)} min`;
}

const two = (n) => String(n).padStart(2, '0');
/** A date as this computer's clock: "10:38:01", with the day when not today. */
export function clock(d, withSeconds = true) {
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  const t = `${two(x.getHours())}:${two(x.getMinutes())}${withSeconds ? ':' + two(x.getSeconds()) : ''}`;
  const now = new Date();
  return x.toDateString() === now.toDateString() ? t : `${x.toLocaleString('en', { month: 'short' })} ${x.getDate()} ${t}`;
}

/** What is wrong with a container, if anything. */
export function problemOf(c) {
  if (c.health === 'unhealthy') return { kind: 'unhealthy', label: 'unhealthy', tone: 'bad' };
  if (c.state === 'restarting') return { kind: 'restarting', label: 'restarting', tone: 'warn' };
  if (c.state === 'dead') return { kind: 'dead', label: 'dead', tone: 'bad' };
  // Stopped by docker stop (0, or 137 / 143 when killed after its time) is not a problem.
  if (c.state === 'exited' && c.exitCode !== null && ![0, 130, 137, 143].includes(c.exitCode)) return { kind: 'failed', label: `exited (${c.exitCode})`, tone: 'bad' };
  return null;
}

/** A container's colour: ok, warn, bad or off. */
export function toneOf(c) {
  const p = problemOf(c);
  if (p) return p.tone;
  if (c.state === 'running') return 'ok';
  if (c.state === 'paused' || c.health === 'starting') return 'warn';
  return 'off';
}

/** A container's state in a few words: "healthy · 4 min", "up 2 h", "exited (0) · 2 h ago". */
export function shortState(c) {
  const p = problemOf(c);
  if (p) return p.label;
  if (c.state === 'paused') return 'paused';
  const short = (s) =>
    s
      .replace(/^About an? /i, '1 ')
      .replace(/^Less than a second/i, '0 s')
      .replace(/ seconds?/, ' s')
      .replace(/ minutes?/, ' min')
      .replace(/ hours?/, ' h')
      .replace(/ days?/, ' d')
      .replace(/ weeks?/, ' wk')
      .replace(/ months?/, ' mo');
  if (c.state === 'running') {
    const up = /^Up (.+?)(?: \(|$)/i.exec(c.status);
    const t = up ? short(up[1]) : '';
    return c.health === 'healthy' ? `healthy${t ? ` · ${t}` : ''}` : `up${t ? ` ${t}` : ''}`;
  }
  const ago = /\)\s+(.+?) ago/.exec(c.status);
  return `${c.exitCode !== null ? `exited (${c.exitCode})` : c.state}${ago ? ` · ${short(ago[1])} ago` : ''}`;
}
