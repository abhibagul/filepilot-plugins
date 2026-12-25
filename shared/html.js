// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** One of FilePilot's icons, by its Lucide name (e.g. "RefreshCw"). */
export const icon = (name) => `<i data-icon="${name}"></i>`;

/** A button that runs an action of the panel. `label` is HTML. */
export const btn = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;

/** A note at the top of a panel: { kind: 'error' | 'ok' | 'warn' | 'info', text }, or nothing. */
export const notice = (n) => (n ? `<div class="fp-notice ${n.kind === 'error' ? 'error' : n.kind === 'ok' ? 'ok' : n.kind === 'warn' ? 'warn' : ''}">${esc(n.text)}</div>` : '');
