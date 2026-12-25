// The look of the database tab.

export const STYLE = `<style>
.dbx { flex: 1; min-height: 0; min-width: 0; display: flex; background: var(--fp-bg); }
.dbx-side { width: 300px; flex: none; display: flex; flex-direction: column; min-height: 0; background: var(--fp-sunken); border-right: 1px solid var(--fp-border); }
.dbx-head { display: flex; align-items: center; gap: 10px; padding: 12px; border-bottom: 1px solid var(--fp-border); }
.dbx-badge { width: 32px; height: 32px; border-radius: 8px; flex: none; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 12px;
  background: color-mix(in srgb, var(--fp-brand) 14%, transparent); color: var(--fp-brand); }
.dbx-head-text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbx-head-text b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-head-text span { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-find { display: flex; gap: 6px; padding: 10px 12px 6px; }
.dbx-find input { flex: 1; min-width: 0; }
.dbx-find button.dbx-ib { width: 30px; height: 30px; flex: none; border: 1px solid var(--fp-border); background: var(--fp-card); }
.dbx-tree { flex: 1; min-height: 0; overflow: auto; padding: 4px 8px 12px; display: flex; flex-direction: column; gap: 1px; }
.dbx-tree > * { flex-shrink: 0; }
.dbx-cap { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--fp-muted); padding: 8px 6px 4px; }
.dbx-tree button { justify-content: flex-start; width: 100%; border: 0; background: transparent; font-weight: 400; text-align: left; }
.dbx-tree button:hover { background: var(--fp-hover); }
.dbx-db { height: 36px; padding: 0 8px; gap: 8px; border-radius: 8px; font-weight: 600 !important; font-size: 13px; }
.dbx-db.cur { background: var(--fp-card) !important; box-shadow: inset 0 0 0 1px var(--fp-border); }
.dbx-chev { width: 12px; color: var(--fp-muted); font-size: 10px; flex: none; }
.dbx-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--fp-border-2); flex: none; }
.dbx-db.cur .dbx-dot { background: var(--fp-brand); }
.dbx-db.err .dbx-dot { background: var(--fp-error); }
.dbx-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.dbx-count { color: var(--fp-muted); font-size: 11px; font-weight: 400; flex: none; }
.dbx-t { height: 30px; padding: 0 10px 0 28px; gap: 8px; border-radius: 6px; font-size: 13px; color: var(--fp-text) !important; }
.dbx-t .dbx-ti { width: 14px; flex: none; color: var(--fp-muted); font-size: 11px; text-align: center; }
.dbx-t.on { background: var(--fp-selected) !important; font-weight: 600; }
.dbx-t span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-num { color: var(--fp-muted); font-size: 11px; font-family: 'Fira Code', ui-monospace, monospace; }
.dbx-err { margin: 2px 8px 6px 30px; font-size: 11.5px; color: var(--fp-error); }
.dbx-found { display: flex; align-items: center; gap: 8px; margin: 2px 0; padding: 6px 8px; border: 1px dashed var(--fp-border-2); border-radius: 8px; }
.dbx-found span { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dbx-found b { font-size: 12px; font-family: 'Fira Code', ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-found small { font-size: 10.5px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-found button { width: auto !important; height: 24px; padding: 0 10px; border: 1px solid var(--fp-border) !important; background: var(--fp-card) !important; font-weight: 600 !important; }
.dbx-foot { display: flex; flex-wrap: wrap; gap: 2px; padding: 8px 10px; border-top: 1px solid var(--fp-border); }
.dbx-foot button, .dbx-ghost { height: 26px; padding: 0 8px; border: 0; background: transparent; color: var(--fp-text-2); font-size: 11.5px; }
.dbx-foot button:hover, .dbx-ghost:hover { background: var(--fp-hover); color: var(--fp-text); }
.dbx-main { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; container-name: dbxmain; }
.dbx-tabs { position: relative; display: flex; align-items: flex-end; gap: 2px; height: 40px; padding: 0 10px; background: var(--fp-tabbar); flex: none; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.dbx-tabs::-webkit-scrollbar { display: none; }
/* The line under the tabs; the tab in front covers it and runs into its panel. */
.dbx-tabs::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--fp-border); min-width: 100%; }
.dbx-tab { position: relative; z-index: 1; display: flex; align-items: center; gap: 2px; height: 33px; padding: 0 4px 0 12px; border: 1px solid transparent; border-bottom: 0; border-radius: 10px 10px 0 0; color: var(--fp-text-2); flex: none; max-width: 260px; }
.dbx-tab:hover:not(.on) { background: color-mix(in srgb, var(--fp-hover) 70%, transparent); }
.dbx-tab.on { background: var(--fp-bg); border-color: var(--fp-border); color: var(--fp-text); height: 34px; box-shadow: 0 1px 0 var(--fp-bg); }
.dbx-tab.on::before { content: ''; position: absolute; left: 0; right: 0; top: -1px; height: 2px; border-radius: 10px 10px 0 0; background: var(--fp-brand); }
.dbx-tab button { border: 0; background: transparent; height: 26px; padding: 0 4px; color: inherit; font-weight: 500; min-width: 0; }
.dbx-tab.on button { font-weight: 600; }
.dbx-tab button:first-child span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-tab .dbx-x { width: 20px; padding: 0; color: var(--fp-muted); }
.dbx-plus { position: relative; z-index: 1; height: 30px; width: 30px; margin-bottom: 2px; padding: 0; border: 0; background: transparent; color: var(--fp-text-2); font-size: 16px; }
.dbx-bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--fp-border); flex-wrap: wrap; flex: none; }
.dbx-bar h2 { font-size: 14px; margin: 0; }
.dbx-seg { display: flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dbx-seg button { height: 24px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--fp-text-2); }
.dbx-seg button[aria-selected="true"] { background: var(--fp-card); color: var(--fp-text); box-shadow: 0 1px 2px rgba(0,0,0,.25); }
.dbx-sep { width: 1px; height: 20px; background: var(--fp-border); }
.dbx-chip { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 2px 0 10px; border-radius: 6px; background: var(--fp-selected); font-size: 12px; }
.dbx-chip button { width: 22px; height: 22px; padding: 0; border: 0; background: transparent; color: var(--fp-text-2); }
.dbx-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.dbx-scroll { flex: 1; min-height: 0; overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 14px; }
.dbx-sql { flex: none; height: 210px; border: 0; border-bottom: 1px solid var(--fp-border); border-radius: 0; padding: 12px 14px; background: var(--fp-bg); color: var(--fp-text);
  font: 13px/1.7 'Fira Code', ui-monospace, monospace; font-variant-ligatures: none; outline: none; }
.dbx-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; color: var(--fp-text-2); text-align: center; }
.dbx-empty b { font-size: 15px; color: var(--fp-text); }
.dbx-danger { display: flex; flex-direction: column; gap: 0; margin-top: 8px; border: 1px solid color-mix(in srgb, var(--fp-error) 55%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--fp-error) 6%, transparent); overflow: hidden; }
.dbx-danger > .dbx-danger-title { display: flex; align-items: center; gap: 6px; padding: 8px 12px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-error); border-bottom: 1px solid color-mix(in srgb, var(--fp-error) 30%, transparent); }
.dbx-danger > .dbx-danger-row { display: flex; align-items: center; gap: 16px; padding: 10px 12px; }
.dbx-danger > .dbx-danger-row + .dbx-danger-row { border-top: 1px solid color-mix(in srgb, var(--fp-error) 18%, transparent); }
.dbx-danger-row > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dbx-danger-row b { font-weight: 600; }
.dbx-danger-row span { color: var(--fp-muted); font-size: 12px; }
.dbx-danger-row button { flex-shrink: 0; min-width: 130px; }
.dbx-pre { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); font: 12px/1.6 'Fira Code', ui-monospace, monospace; white-space: pre-wrap; max-height: 320px; overflow: auto; }
.dbx-msgs { flex: 1; overflow: auto; padding: 12px 14px; font: 12px/1.7 'Fira Code', ui-monospace, monospace; }
.dbx-msgs .bad { color: var(--fp-error); }
details.dbx-menu { position: relative; border: 0; background: transparent; }
details.dbx-menu > summary { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--fp-border); background: var(--fp-card); font-size: 12px; font-weight: 600; display: flex; align-items: center; }
details.dbx-menu > summary::before { display: none; }
details.dbx-menu > div { position: absolute; right: 0; top: 34px; z-index: 20; min-width: 200px; padding: 5px !important; border-radius: 10px; border: 1px solid var(--fp-border); background: var(--fp-card); box-shadow: 0 12px 32px rgba(0,0,0,.35); display: flex; flex-direction: column; }
details.dbx-menu > div button { justify-content: flex-start; border: 0; background: transparent; font-weight: 400; height: 30px; }
details.dbx-menu > div button:hover { background: var(--fp-hover); }
.dbx-note { margin: 8px 12px 0; }
.dbx-over { flex: 1; min-height: 0; overflow: auto; padding: 24px 28px; display: flex; flex-direction: column; gap: 18px; }
.dbx-over h2 { margin: 0; font-size: 20px; }
.dbx-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.dbx-stat { padding: 12px 14px; border-radius: 12px; border: 1px solid var(--fp-border); background: var(--fp-card); display: flex; flex-direction: column; gap: 2px; }
.dbx-stat b { font-size: 18px; }
.dbx-stat span { font-size: 11.5px; color: var(--fp-muted); }
.dbx-actions { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
.dbx-actions button { height: auto; min-height: 64px; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; padding: 10px 14px; text-align: left; border-radius: 12px; }
.dbx-actions button small { font-weight: 400; color: var(--fp-muted); font-size: 11.5px; }
.dbx-bars { display: flex; flex-direction: column; gap: 6px; }
.dbx-barrow { display: grid; grid-template-columns: minmax(160px, 240px) 1fr 70px; align-items: center; gap: 10px; font-size: 12.5px; }
.dbx-barrow button { justify-content: flex-start; height: 26px; border: 0; background: transparent; padding: 0 6px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-barrow button:hover { background: var(--fp-hover); }
.dbx-track { height: 8px; border-radius: 4px; background: var(--fp-sunken); overflow: hidden; }
.dbx-track i { display: block; height: 8px; border-radius: 4px; background: var(--fp-brand); }
.dbx-barrow span:last-child { text-align: right; color: var(--fp-muted); font-family: 'Fira Code', ui-monospace, monospace; font-size: 11.5px; }
.dbx { position: relative; }
.dbx-lock { display: inline-flex; color: var(--fp-muted); flex: none; }
.dbx-foot details.dbx-menu > summary { height: 26px; padding: 0 8px; border: 0; background: transparent; color: var(--fp-text-2); font-size: 11.5px; font-weight: 400; }
.dbx-foot details.dbx-menu > summary:hover { background: var(--fp-hover); color: var(--fp-text); }
details.dbx-menu.dbx-up > div { top: auto; bottom: 32px; left: 0; right: auto; }
.dbx-split { flex: 1; min-height: 0; display: flex; }
.dbx-pane { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dbx-split > .dbx-pane:last-child { border-left: 1px solid var(--fp-border); }
.dbx-resbar { padding: 4px 12px; }
.dbx-snip { display: flex; align-items: center; }
.dbx-snip > button:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-snip > .dbx-ghost { width: 26px; flex: none; justify-content: center; }
.dbx-snip-new { display: flex; gap: 6px; padding: 6px 4px 2px; margin-top: 4px; border-top: 1px solid var(--fp-border); }
.dbx-snip-new input { flex: 1; min-width: 0; }
.dbx-quick { position: absolute; inset: 0; z-index: 40; display: flex; justify-content: center; align-items: flex-start; padding-top: 64px; background: rgba(0,0,0,.35); }
.dbx-qbox { width: min(560px, calc(100% - 32px)); max-height: 60%; display: flex; flex-direction: column; border-radius: 12px; border: 1px solid var(--fp-border); background: var(--fp-card); box-shadow: 0 18px 48px rgba(0,0,0,.45); overflow: hidden; }
.dbx-qhead { display: flex; gap: 6px; padding: 10px; border-bottom: 1px solid var(--fp-border); }
.dbx-qhead input { flex: 1; min-width: 0; }
.dbx-qlist { overflow: auto; padding: 6px; display: flex; flex-direction: column; }
.dbx-qi { flex: none; justify-content: flex-start; gap: 8px; height: 32px; border: 0; background: transparent; font-weight: 400; text-align: left; }
.dbx-qi:hover, .dbx-qi:focus-visible { background: var(--fp-hover); }
.dbx-qi span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-qi small { color: var(--fp-muted); font-size: 11px; }
/* Pages that scroll keep each part whole: never squeezed into a box of its own. */
.dbx-scroll > *, .dbx-over > * { flex-shrink: 0; }
/* Structure: columns and indexes on the left, the table at a glance on the right. */
.dbx-struct { flex: 1; min-height: 0; overflow: auto; padding: 16px; display: flex; gap: 16px; align-items: flex-start; }
.dbx-struct > .dbx-col { flex: 1; }
.dbx-struct > .dbx-col-side { flex: 0 0 320px; }
@container dbxmain (max-width: 1000px) { .dbx-struct { flex-direction: column; align-items: stretch; } .dbx-struct > .dbx-col-side { width: auto !important; flex: none !important; } .dbx-struct > .fp-resize { display: none; } }
.dbx-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.dbx-sec { border: 1px solid var(--fp-border); border-radius: 12px; background: var(--fp-card); min-width: 0; overflow: hidden; }
.dbx-sec-h { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 6px 8px 6px 14px; border-bottom: 1px solid var(--fp-border); }
.dbx-sec-h b { font-size: 13px; }
.dbx-count { font-size: 11px; color: var(--fp-muted); font-family: 'Fira Code', ui-monospace, monospace; }
.dbx-sec-f { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--fp-border); background: var(--fp-sunken); }
.dbx-sec-f input:not([type=checkbox]) { flex: 1; min-width: 0; }
.dbx-tw { overflow-x: auto; }
table.dbx-st { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.dbx-st th { text-align: left; padding: 7px 10px; font-size: 10.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); background: var(--fp-sunken); border-bottom: 1px solid var(--fp-border); white-space: nowrap; }
table.dbx-st td { padding: 6px 10px; border-bottom: 1px solid var(--fp-border); vertical-align: middle; }
table.dbx-st tbody tr:last-child td { border-bottom: 0; }
table.dbx-st tbody tr:hover td { background: var(--fp-hover); }
table.dbx-st code, .dbx-links code, .dbx-chips code { font: 11.5px 'Fira Code', ui-monospace, monospace; }
.dbx-n { width: 34px; color: var(--fp-muted); font: 11px 'Fira Code', ui-monospace, monospace; text-align: right; }
.dbx-cname { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dbx-cname b { font-weight: 600; }
.dbx-type { color: var(--fp-text-2); white-space: nowrap; }
.dbx-yes { color: var(--fp-text-2); }
.dbx-none { color: var(--fp-muted); }
.dbx-warn { color: var(--fp-warn); }
.dbx-extra { font-size: 11px; color: var(--fp-muted); margin-left: 4px; }
.dbx-acts { width: 1%; white-space: nowrap; text-align: right; }
/* The row's buttons stay in view when a narrow table scrolls sideways. */
table.dbx-st td.dbx-acts, table.dbx-st th:last-child { position: sticky; right: 0; z-index: 1; }
table.dbx-st td.dbx-acts { background: var(--fp-card); box-shadow: -8px 0 8px -8px rgba(0,0,0,.18); }
table.dbx-st tbody tr:hover td.dbx-acts { background: var(--fp-hover); }
tr.dbx-editrow td.dbx-acts { background: color-mix(in srgb, var(--fp-brand) 7%, var(--fp-card)) !important; }
.dbx-acts > button + button { margin-left: 4px; }
button.dbx-ib { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--fp-muted); justify-content: center; }
button.dbx-ib:hover { background: var(--fp-sunken); color: var(--fp-text); }
button.dbx-ib.bad:hover { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 10%, transparent); }
tr.dbx-editrow td { background: color-mix(in srgb, var(--fp-brand) 7%, transparent) !important; }
tr.dbx-editrow input:not([type=checkbox]) { width: 100%; min-width: 90px; height: 28px; }
.dbx-rel { display: inline-flex; align-items: center; gap: 2px; font-size: 11px; color: var(--fp-info); }
button.dbx-link { height: auto; padding: 0 2px; border: 0; background: transparent; color: var(--fp-info); font: 500 11.5px 'Fira Code', ui-monospace, monospace; }
button.dbx-link:hover { text-decoration: underline; background: transparent; }
.dbx-chips { display: flex; gap: 4px; flex-wrap: wrap; }
.dbx-chips code { padding: 1px 6px; border-radius: 5px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
details.dbx-def > summary { cursor: pointer; border-bottom: 0; }
details.dbx-def[open] > summary { border-bottom: 1px solid var(--fp-border); }
details.dbx-def .dbx-pre { margin: 12px 14px; max-height: 360px; }
.dbx-facts { display: grid; grid-template-columns: 1fr 1fr; }
.dbx-fact { display: flex; flex-direction: column; gap: 2px; padding: 10px 14px; min-width: 0; border-bottom: 1px solid var(--fp-border); }
.dbx-fact:nth-child(odd) { border-right: 1px solid var(--fp-border); }
.dbx-fact span { font-size: 11px; color: var(--fp-muted); }
.dbx-fact b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-rel-h { padding: 10px 14px 2px; font-size: 10.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); }
ul.dbx-links { list-style: none; margin: 0; padding: 4px 8px 10px; display: flex; flex-direction: column; }
ul.dbx-links li { display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 0 6px; border-radius: 6px; min-width: 0; }
ul.dbx-links li:hover { background: var(--fp-hover); }
.dbx-arrow { color: var(--fp-muted); }
.dbx-rel-note { padding: 8px 14px 10px; border-top: 1px solid var(--fp-border); font-size: 11px; color: var(--fp-muted); }
ul.dbx-links li > * { flex: none; }
ul.dbx-links button.dbx-link { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; }
code.dbx-def-v { display: inline-block; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }
@container dbxmain (max-width: 720px) { table.dbx-st .dbx-n { display: none; } code.dbx-def-v { max-width: 96px; } .dbx-struct { padding: 12px; } }
.dbx-stackbtn { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; }
.dbx-stackbtn button { justify-content: flex-start; }
.dbx-col .dbx-danger { margin-top: 0; }
/* The diagram: boxes (buttons) over a drawing of the lines. */
.dbx-dg { position: relative; flex-shrink: 0; }
svg.dbx-dg-lines { position: absolute; left: 0; top: 0; overflow: visible; }
svg.dbx-dg-lines path { fill: none; stroke: color-mix(in srgb, var(--fp-info) 65%, var(--fp-border)); stroke-width: 1.5; }
svg.dbx-dg-lines path.inf { stroke-dasharray: 5 4; stroke: var(--fp-border-2); }
.dbx-dg-box { position: absolute; border: 1px solid var(--fp-border-2); border-radius: 10px; background: var(--fp-card); box-shadow: 0 2px 6px rgba(0,0,0,.06); overflow: hidden; display: flex; flex-direction: column; }
.dbx-dg-box:hover { border-color: var(--fp-brand); }
.dbx-dg-head { flex: none; display: flex; align-items: center; gap: 6px; width: 100%; height: 32px; padding: 0 10px; border: 0; border-radius: 0; border-bottom: 1px solid var(--fp-border); background: var(--fp-sunken); font-weight: 600; font-size: 12.5px; justify-content: flex-start; text-align: left; }
button.dbx-dg-head:hover { background: var(--fp-selected); }
.dbx-dg-head span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-dg-head small { color: var(--fp-muted); font: 400 10.5px 'Fira Code', ui-monospace, monospace; }
.dbx-dg-row { height: 22px; padding: 0 10px; display: flex; align-items: center; font: 11.5px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dbx-dg-row.key { color: var(--fp-text); font-weight: 600; }
.dbx-dg-row.key::before { content: '🔑'; font-size: 9px; margin-right: 5px; }
.dbx-dg-row.more { color: var(--fp-muted); font-style: italic; }
.dbx-dg-alone { display: flex; flex-wrap: wrap; gap: 6px; }
.dbx-dg-alone button { height: 26px; padding: 0 10px; font: 11.5px 'Fira Code', ui-monospace, monospace; }
li.dbx-rt code { font-weight: 600; }
.dbx-rt-mark { width: 22px; flex: none; color: var(--fp-muted); font-size: 11px; text-align: center; }
.dbx-rt-about { font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
li.dbx-rt-def { display: block !important; padding: 0 6px 8px !important; }
li.dbx-rt-def .dbx-pre { max-height: 300px; }
.dbx-ro { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--fp-border); background: var(--fp-card); }
.dbx-ro > span { flex: 1; color: var(--fp-muted); font-size: 12px; }
</style>`;
