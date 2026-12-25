// Drawing pieces used everywhere: icons, dots, charts, cards for when Docker can't be used; production servers confirm changes.

import { btn, esc } from '../../../shared/html.js';

/** A small line of the last readings, scaled from 0 (or the lowest below it) to the highest. */
export function spark(values, { w = 120, h = 30, tone = 'info' } = {}) {
  const v = (values || []).filter((x) => Number.isFinite(x));
  if (v.length < 2) return `<svg class="dk-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline class="${tone} flat" points="0,${h - 2} ${w},${h - 2}"/></svg>`;
  const top = Math.max(...v);
  const low = Math.min(0, ...v);
  const range = top - low || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - low) / range) * (h - 5)).toFixed(1)}`).join(' ');
  return `<svg class="dk-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline class="${tone}" points="${pts}"/></svg>`;
}

/** Small drawings, as the mockups have them (stroke follows the text colour). */
export const SVG = {
  whale:
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 13h18c0 4-3.5 7-8.5 7S2 17 2 13z"/><path d="M5 10h3v3H5zM8 10h3v3H8zM11 10h3v3h-3zM8 7h3v3H8zM11 7h3v3h-3zM11 4h3v3h-3z"/></svg>',
  layers: (s = 15) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true" style="color:var(--fp-info);flex:none"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/></svg>`,
  refresh: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  stop: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
  pause: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  play: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5v14l12-7z"/></svg>',
  shell: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m5 8 4 4-4 4M12 16h7"/></svg>',
  lines: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  down: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  right: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  warn: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="color:var(--fp-error)"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  disk: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
  clock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  folder: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  pull: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="color:var(--fp-muted)"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"/></svg>',
};

export const toneDot = (tone) => `<span class="dk-dot ${esc(tone)}"></span>`;

/** "running for 6 minutes", "exited (0) 3 minutes ago", … from ps's Status. */
export function stateWords(c) {
  const s = c.status;
  if (/^Up /i.test(s)) {
    const t = s
      .replace(/^Up /i, '')
      .replace(/\s*\((healthy|unhealthy|Paused|health: starting)\)/gi, '')
      .trim();
    return c.state === 'paused' ? `paused, up ${t}` : `running for ${t.replace(/^About an? /i, 'about a ')}`;
  }
  return s.charAt(0).toLowerCase() + s.slice(1);
}

// ── Production: changes are confirmed first ───────────────────────────────

const CHANGES = /^(start|stop|restart|pause|unpause|kill|remove|p-(up|update|restart|stop|down|pull)|svc-restart|prune|img-rm|vol-rm|net-rm|yaml-save|yaml-apply|run-go|settings-save|pull)\b/;

export function guardProduction(html) {
  return html.replace(/<button data-action="([^"]+)"([^>]*)>([\s\S]*?)<\/button>/g, (whole, action, attrs, label) => {
    if (!CHANGES.test(action) || /\bdisabled\b/.test(attrs)) return whole;
    const said = 'This is a production server.';
    const m = attrs.match(/data-confirm="([^"]*)"/);
    if (m) return m[1].includes('production') ? whole : whole.replace(m[0], `data-confirm="${m[1]} ${said}"`);
    const what = label.replace(/<[^>]*>/g, '').trim() || action.split(':')[0];
    return `<button data-action="${action}"${attrs} data-confirm="${esc(`${what}: ${said} Go ahead?`)}" data-confirm-label="${esc(what)}">${label}</button>`;
  });
}

// ── When Docker can't be used ─────────────────────────────────────────────

export const ICONS = {
  download: 'M12 3v12m0 0-4-4m4 4 4-4M5 21h14',
  lock: 'M12 15v2m-6 4h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2zm10-10V7a4 4 0 0 0-8 0v4',
  power: 'M18.4 6.6a9 9 0 1 1-12.8 0M12 2v10',
  lines: 'M4 7h16M4 12h16M4 17h10',
  plus: 'M12 5v14M5 12h14',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
};

export function stateCard({ tone, path, title, text, cmd, main, second }) {
  return `<section class="dk-state"><div class="ic ${tone}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg></div>
    <b>${esc(title)}</b><span>${esc(text)}</span>${cmd ? `<code>${esc(cmd)}</code>` : ''}
    <div class="dk-acts">${main || ''}${second || ''}</div></section>`;
}

/** What is wrong, in words, and the one thing that fixes it. */
export function problemCard(problem, server, user) {
  const again = btn('refresh', 'Read again');
  if (problem.kind === 'missing')
    return stateCard({ tone: 'info', path: ICONS.download, title: 'Docker is not installed here', text: `${server} has no docker command (or it is not on the PATH of your SSH user). Install it, then read again.`, cmd: 'curl -fsSL https://get.docker.com | sudo sh', main: btn('term:install', 'Install in the terminal', 'class="primary"'), second: again });
  if (problem.kind === 'denied')
    return stateCard({ tone: 'warn', path: ICONS.lock, title: 'Your user may not use Docker', text: `Docker refused ${user || 'your user'}. Add it to the docker group (then sign in again), or let FilePilot use sudo for docker: Plugins → Containers for Docker → Settings.`, cmd: `sudo usermod -aG docker ${user || '$USER'}`, main: btn('term:group', 'Run it in the terminal', 'class="primary"'), second: again });
  if (problem.kind === 'stopped') return stateCard({ tone: 'bad', path: ICONS.power, title: 'Docker is not running', text: 'It is installed, but its service is stopped: no container can start until it runs.', cmd: 'sudo systemctl start docker', main: btn('term:start', 'Start it in the terminal', 'class="primary"'), second: again });
  if (problem.kind === 'sudo') return stateCard({ tone: 'warn', path: ICONS.lock, title: 'sudo asks for a password', text: 'FilePilot can use sudo for docker only when it needs no password. Add your user to the docker group instead, or allow docker in sudoers without a password.', cmd: `sudo usermod -aG docker ${user || '$USER'}`, main: btn('term:group', 'Run it in the terminal', 'class="primary"'), second: again });
  return stateCard({ tone: 'bad', path: ICONS.alert, title: 'Docker could not be read', text: problem.text, cmd: '', main: again, second: '' });
}

export const noSsh = () =>
  stateCard({ tone: 'off', path: ICONS.lines, title: 'This connection has no SSH', text: 'Docker is reached over SSH. Open the server with an SFTP connection to see its containers.', cmd: '', main: '', second: '' });

export const noContainers = (where) =>
  stateCard({ tone: 'ok', path: ICONS.plus, title: 'No containers yet', text: 'Docker runs here, with nothing in it. Run one from an image, or start a Compose project from its folder.', cmd: '', main: btn(where === 'side' ? 'go:run' : 'tool:run', 'Run a container', 'class="primary"'), second: '' });
