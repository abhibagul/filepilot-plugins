// Maintenance mode, the way WordPress does it.

import { isStop, notStopped } from '../../../shared/errors.js';
import { join } from './site.js';

// ── Maintenance mode, the way WordPress does it ──────────────────────────
// WordPress shows its "briefly unavailable" page while .maintenance exists
// and time() - $upgrading < 600 seconds. Setting $upgrading ahead makes it
// last as long as asked, then end by itself; 0 ends it at once.

export const FOREVER = 4102444800; // 2100-01-01

export function maintenanceText(untilSeconds) {
  if (!untilSeconds) return '<?php $upgrading = 0; // FilePilot: maintenance mode off\n';
  const note = untilSeconds >= FOREVER ? 'until it is turned off' : `until ${new Date(untilSeconds * 1000).toISOString()}`;
  return `<?php $upgrading = ${untilSeconds - 600}; // FilePilot: maintenance mode ${note}\n`;
}

/** When maintenance mode ends (seconds), from .maintenance's text; 0 when it is off. */
export function maintenanceUntil(text, nowSeconds = Date.now() / 1000) {
  const m = String(text || '').match(/\$upgrading\s*=\s*(\d+)/);
  if (!m) return 0;
  const until = Number(m[1]) + 600;
  return until > nowSeconds ? until : 0;
}

const PAGE_MARK = "Made by FilePilot's WordPress helper";

/** The page visitors see instead of WordPress's plain one (wp-content/maintenance.php). */
function maintenancePage(message) {
  const safe = String(message).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);
  return `<?php
// ${PAGE_MARK}: shown while the site is in maintenance mode.
http_response_code(503);
header('Retry-After: 600');
header('Content-Type: text/html; charset=utf-8');
?><!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Back soon</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f6f7f7;color:#1d2327}main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.5rem;margin:0 0 .5rem}</style>
</head><body><main><h1>Back soon</h1><p>${safe}</p></main></body></html>
`;
}

/** Whether maintenance mode is on. Read even when the listing has no .maintenance: many FTP servers hide dot files. */
export async function readMaintenance(ctx, site) {
  try {
    const text = await ctx.readText(join(site.root, '.maintenance'));
    return { until: maintenanceUntil(text), exists: true };
  } catch (e) {
    notStopped(e);
    return { until: 0, exists: false };
  }
}

/** Turns maintenance mode on (for `minutes`; 0: until turned off) or off; when it ends (seconds), 0 for off. */
export async function setMaintenance(ctx, root, on, minutes = 30, message = '') {
  const until = !on ? 0 : minutes > 0 ? Math.floor(Date.now() / 1000) + minutes * 60 : FOREVER;
  await ctx.writeFile(join(root, '.maintenance'), maintenanceText(until));
  if (on && message) {
    const page = join(root, 'wp-content', 'maintenance.php');
    let current = '';
    try {
      current = await ctx.readText(page);
    } catch (e) {
      if (isStop(e)) throw e;
    }
    // Never over a page someone else made.
    if (!current || current.includes(PAGE_MARK)) await ctx.writeFile(page, maintenancePage(message));
  }
  return until;
}
