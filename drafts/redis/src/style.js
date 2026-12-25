// The tab's look: FilePilot's panel kit (its parts and tokens), with Redis's red for what is Redis's own.

export const RED = '#DC382C';

/** Each data type's colour (its badge in the key list and the key's head). */
export const TYPE_COLOR = { string: '#2F6FDB', hash: '#8A4FD3', list: '#1F9D6B', set: '#D97A0B', zset: RED, stream: '#0E8C9C', 'ReJSON-RL': '#B58A00' };

export const typeLabel = (t) => ({ zset: 'sorted set', 'ReJSON-RL': 'json' })[t] || t || '?';

/** A type as short as Redis names it (zset), for the badges in the key list and tree. */
export const typeShort = (t) => ({ 'ReJSON-RL': 'json' })[t] || t || '?';

export const STYLE = `<style>
.rx { flex: 1; min-width: 0; display: flex; height: 100%; min-height: 0; font-size: 13px; }
.rx .side { width: 300px; flex: none; display: flex; flex-direction: column; border-right: 1px solid var(--fp-border); background: var(--fp-sunken); min-height: 0; }
.rx .side .top { padding: 10px; display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid var(--fp-border); }
.rx .side .top .fp-row { gap: 6px; flex-wrap: nowrap; }
.rx .side .top input, .rx .side .top select { min-width: 0; }
.rx .side .top select[name=db] { flex: 0 0 96px; width: 96px; }
.rx .side .top select[name=ktype] { flex: 1; width: auto; }
.rx .side .top button.icon { flex: none; }
.rx .klist { flex: 1; display: flex; flex-direction: column; padding: 4px; min-height: 0; }
.rx .klist fp-list { --fp-row-h: 24px; }
.rx .klist .fp-list-row[aria-selected="true"], .rx .klist .fp-tree-row[aria-selected="true"] { background: color-mix(in srgb, ${RED} 14%, transparent); box-shadow: inset 2px 0 0 ${RED}; }
.rx .klist .fp-list-label, .rx .klist .fp-tree-label { font-family: var(--fp-font-mono); font-size: 12px; }
.rx .klist fp-tree { flex: 1; min-height: 0; overflow: auto; }
.rx .klist .fp-badge { order: -1; min-width: 50px; justify-content: center; height: 16px; padding: 0 5px; border-radius: 4px; font-size: 9.5px; letter-spacing: .3px; text-transform: uppercase; }
.rx .tb { flex: none; display: inline-block; min-width: 46px; text-align: center; font-size: 10px; font-weight: 700; letter-spacing: .3px; text-transform: uppercase; color: #fff; border-radius: 4px; padding: 1px 5px; line-height: 15px; }
.rx .foot { padding: 8px 10px; border-top: 1px solid var(--fp-border); display: flex; align-items: center; gap: 8px; color: var(--fp-text-2); font-size: 12px; }
.rx .main { flex: 1; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
.rx .bar { display: flex; align-items: center; gap: 12px; padding: 0 14px; border-bottom: 1px solid var(--fp-border); min-height: 40px; }
.rx .bar .who { display: flex; align-items: center; gap: 8px; min-width: 0; font-weight: 600; }
.rx .bar .who .dot { width: 8px; height: 8px; border-radius: 50%; background: ${RED}; flex: none; }
.rx .bar .fp-tabs { margin-left: auto; }
.rx .body { flex: 1; overflow: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; min-height: 0; }
/* Boxes that scroll sideways keep their height in the column (only the console's output grows). */
.rx .body > * { flex-shrink: 0; }
.rx .body > .out, .rx .body > fp-log { flex-shrink: 1; }
.rx .head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.rx .head h2 { margin: 0; font-size: 15px; font-family: var(--fp-mono, ui-monospace, monospace); font-weight: 600; word-break: break-all; }
.rx .meta { display: flex; gap: 16px; flex-wrap: wrap; color: var(--fp-text-2); font-size: 12px; }
.rx .meta b { color: var(--fp-text); font-weight: 600; }
.rx textarea.val { width: 100%; min-height: 220px; font-family: var(--fp-mono, ui-monospace, monospace); font-size: 12px; resize: vertical; }
.rx table.items { width: 100%; border-collapse: collapse; }
.rx table.items th { text-align: left; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .3px; color: var(--fp-text-2); padding: 6px 8px; border-bottom: 1px solid var(--fp-border); }
.rx table.items td { padding: 5px 8px; border-bottom: 1px solid var(--fp-border); vertical-align: top; font-family: var(--fp-mono, ui-monospace, monospace); font-size: 12px; word-break: break-all; }
.rx table.items td.n { width: 1%; white-space: nowrap; color: var(--fp-text-2); text-align: right; }
.rx table.items td.act { width: 1%; white-space: nowrap; text-align: right; }
.rx table.items tr:hover td { background: var(--fp-hover); }
.rx table.items input, .rx table.items textarea { width: 100%; font-family: var(--fp-mono, ui-monospace, monospace); font-size: 12px; }
.rx .out { font-size: 12px; background: var(--fp-sunken); border: 1px solid var(--fp-border); border-radius: 6px; padding: 10px; flex: 1; min-height: 160px; margin: 0; }
.rx .body > fp-log { flex: 1 1 auto; min-height: 200px; }
.rx fp-log .fp-log-line.info { color: ${RED}; font-weight: 600; margin-top: 6px; }
.rx .cline { display: flex; gap: 8px; }
.rx .cline input { flex: 1; font-family: var(--fp-mono, ui-monospace, monospace); }
.rx .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.rx details { border: 1px solid var(--fp-border); border-radius: 8px; padding: 6px 10px; }
.rx details summary { cursor: pointer; font-weight: 600; }
.rx .empty { margin: auto; text-align: center; color: var(--fp-text-2); display: flex; flex-direction: column; gap: 6px; align-items: center; max-width: 360px; }
.rx .empty b { color: var(--fp-text); font-size: 14px; }
</style>`;
