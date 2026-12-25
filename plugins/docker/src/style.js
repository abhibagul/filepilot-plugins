// The look of the tab and the side panel.

export const STYLE = `<style>
.dk { flex: 1; min-height: 0; min-width: 0; display: flex; background: var(--fp-bg); position: relative; }
.dk-whale { width: 34px; height: 34px; flex: none; border-radius: 9px; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--fp-info) 15%, transparent); color: var(--fp-info); }
.dk-ht { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dk-ht b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-ht span { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.dk-ib { width: 30px; height: 30px; padding: 0; justify-content: center; flex: none; }
small.bad, span.bad { color: var(--fp-error) !important; } small.warn, span.warn { color: var(--fp-warn) !important; } small.ok, span.ok { color: var(--fp-ok) !important; }
.dk-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; background: var(--fp-border-2); }
.dk-dot.ok { background: var(--fp-ok); } .dk-dot.warn { background: var(--fp-warn); } .dk-dot.bad { background: var(--fp-error); } .dk-dot.info { background: var(--fp-info); } .dk-dot.off { background: var(--fp-muted); }
.dk-main { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; container-name: dkmain; }
.dk-tabs { position: relative; display: flex; align-items: flex-end; gap: 2px; height: 42px; padding: 0 10px; background: var(--fp-tabbar); flex: none; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.dk-tabs::-webkit-scrollbar { display: none; }
.dk-tabs::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--fp-border); min-width: 100%; }
.dk-tab { position: relative; z-index: 1; display: flex; align-items: center; gap: 2px; height: 33px; padding: 0 4px 0 10px; border: 1px solid transparent; border-bottom: 0; border-radius: 10px 10px 0 0; color: var(--fp-text-2); flex: none; max-width: 240px; }
.dk-tab:hover:not(.on) { background: color-mix(in srgb, var(--fp-hover) 70%, transparent); }
.dk-tab.on { background: var(--fp-bg); border-color: var(--fp-border); color: var(--fp-text); height: 34px; box-shadow: 0 1px 0 var(--fp-bg); }
.dk-tab.on::before { content: ''; position: absolute; left: 0; right: 0; top: -1px; height: 2px; border-radius: 10px 10px 0 0; background: var(--fp-brand); }
.dk-tab button { border: 0; background: transparent; height: 26px; padding: 0 4px; color: inherit; font-weight: 500; min-width: 0; gap: 7px; }
.dk-tab.on button { font-weight: 600; }
.dk-tab button:first-child span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-tab .dk-x { width: 20px; padding: 0; color: var(--fp-muted); }
.dk-tab.solo { padding-right: 10px; }
.dk-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.dk-note { margin: 10px 20px 0; }
.dk-mono, .dk-body code, .dk-side code { font-family: 'Fira Code', ui-monospace, monospace; font-size: 11.5px; }
.dk-body code, .dk-side code, .dks code { background: none; border: 0; padding: 0; border-radius: 0; color: inherit; }
.dk-line input.w90 { width: 90px !important; flex: none; } .dk-line input.w220 { width: 220px !important; flex: none; }
.dk-line input.grow { flex: 1; width: auto !important; min-width: 120px; }
.dk-storebar input { width: 320px !important; max-width: 100%; flex: none; }
table.dk-t td.nw, table.dk-t td .two, table.dk-t.nwall td { white-space: nowrap; }
.dk-scroll { flex: 1; min-height: 0; overflow: auto; padding: 24px 28px; display: flex; flex-direction: column; gap: 20px; }
.dk-scroll > * { flex-shrink: 0; }
.dk-hero { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.dk-hero > div { flex: 1; min-width: 260px; }
.dk-eyebrow { font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-muted); }
.dk-hero h1 { margin: 2px 0; font-size: 22px; }
.dk-hero > div > span { color: var(--fp-muted); font-size: 12.5px; }
@container dkmain (max-width: 760px) { .dk-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.dk-sec { border: 1px solid var(--fp-border); border-radius: 12px; overflow: hidden; background: var(--fp-card); min-width: 0; }
.dk-sh { display: flex; align-items: center; gap: 8px; min-height: 42px; box-sizing: border-box; padding: 6px 10px 6px 14px; border-bottom: 1px solid var(--fp-border); background: var(--fp-sunken); font-weight: 600; }
.dk-sh .grow { flex: 1; min-width: 0; }
.dk-sh small { font-weight: 400; font-size: 11.5px; color: var(--fp-muted); }
.dk-sec.bad { border-color: color-mix(in srgb, var(--fp-error) 45%, var(--fp-border)); background: color-mix(in srgb, var(--fp-error) 3%, var(--fp-card)); }
.dk-sec.bad > .dk-sh { background: color-mix(in srgb, var(--fp-error) 9%, var(--fp-card)); border-color: color-mix(in srgb, var(--fp-error) 25%, var(--fp-border)); }
.dk-sec.bad > .dk-sh.red { color: var(--fp-error); }
.dk-li { display: flex; align-items: center; gap: 12px; padding: 11px 14px; min-width: 0; }
.dk-li + .dk-li { border-top: 1px solid var(--fp-border); }
.dk-li > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dk-li .why { font-size: 12px; color: var(--fp-text-2); }
.dk-li code { color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-li > .dk-dot { width: 10px; height: 10px; }
.dk-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
@container dkmain (max-width: 900px) { .dk-two { grid-template-columns: minmax(0, 1fr); } }
.dk-track { height: 8px; border-radius: 4px; background: var(--fp-sunken); overflow: hidden; display: block; min-width: 30px; }
.dk-track i { display: block; height: 100%; border-radius: 4px; background: var(--fp-info); }
.dk-track.thin { height: 6px; }
.dk-ev { display: flex; gap: 12px; padding: 9px 14px; font-size: 12.5px; }
.dk-ev + .dk-ev { border-top: 1px solid var(--fp-border); }
.dk-ev time { width: 44px; flex: none; color: var(--fp-muted); font: 11.5px 'Fira Code', ui-monospace, monospace; }
.dk-ev time.long { width: 96px; }
.dk-ev .dk-dot { margin-top: 5px; }
.dk-ev > span:last-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dk-ev small { color: var(--fp-muted); }
.dk-empty { padding: 14px; color: var(--fp-muted); font-size: 12.5px; }
.dk-chead { flex: none; padding: 16px 20px 12px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; border-bottom: 1px solid var(--fp-border); }
.dk-ring { width: 12px; height: 12px; border-radius: 50%; flex: none; background: currentColor; box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 20%, transparent); color: var(--fp-muted); }
.dk-ring.ok { color: var(--fp-ok); } .dk-ring.warn { color: var(--fp-warn); } .dk-ring.bad { color: var(--fp-error); }
.dk-badge { width: 36px; height: 36px; border-radius: 9px; flex: none; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--fp-info) 15%, transparent); color: var(--fp-info); }
.dk-ttl { flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 1px; }
.dk-ttl h1 { margin: 0; font-size: 19px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dk-ttl > span { font-size: 12px; color: var(--fp-muted); }
.dk-tag { font-size: 11.5px; font-weight: 600; border-radius: 10px; padding: 2px 8px; }
.dk-tag.bad { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 14%, transparent); }
.dk-tag.warn { color: var(--fp-warn); background: color-mix(in srgb, var(--fp-warn) 16%, transparent); }
.dk-tag.ok { color: var(--fp-ok); background: color-mix(in srgb, var(--fp-ok) 14%, transparent); }
button.dk-link { height: auto; min-height: 0; padding: 0; border: 0; background: transparent; color: var(--fp-info); font-weight: 600; font-size: inherit; }
button.dk-link:hover { text-decoration: underline; background: transparent; }
.dk-acts { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
details.dk-menu { position: relative; }
details.dk-menu > summary { list-style: none; height: 30px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--fp-border); background: var(--fp-card); font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 6px; cursor: pointer; }
details.dk-menu > summary::-webkit-details-marker { display: none; }
details.dk-menu > summary::before { display: none; }
details.dk-menu > div { position: absolute; right: 0; top: 34px; z-index: 20; min-width: 210px; padding: 5px; border-radius: 10px; border: 1px solid var(--fp-border); background: var(--fp-card); box-shadow: 0 12px 32px rgba(0,0,0,.3); display: flex; flex-direction: column; }
details.dk-menu > div button { justify-content: flex-start; border: 0; background: transparent; font-weight: 400; height: 30px; }
details.dk-menu > div button:hover { background: var(--fp-hover); }
.dk-segbar { flex: none; display: flex; align-items: center; gap: 10px; padding: 10px 20px; flex-wrap: wrap; }
.dk-seg { display: inline-flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); flex-wrap: wrap; }
.dk-seg button { height: 28px; padding: 0 13px; border: 0; border-radius: 6px; background: transparent; color: var(--fp-text-2); font-weight: 400; }
.dk-seg button[aria-selected="true"] { background: var(--fp-card); color: var(--fp-text); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.18); }
.dk-cbody { flex: 1; min-height: 0; display: flex; gap: 16px; padding: 0 20px 20px; }
.dk-cbody.scroll { overflow: auto; align-items: flex-start; }
.dk-cbody.scroll > * { flex-shrink: 0; }
@container dkmain (max-width: 900px) { .dk-cbody { flex-direction: column; overflow: auto; } .dk-cbody > .dk-aside { width: auto !important; } .dk-cbody > .dk-logcol { min-height: 420px; } }
.dk-logcol { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.dk-cbody.scroll > .dk-logcol { flex-shrink: 1; }
.dk-logbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dk-logbar input[type=search] { flex: 1; min-width: 170px; }
.dk-logbar select { width: auto; }
button.dk-follow.on { border-color: color-mix(in srgb, var(--fp-ok) 60%, transparent); background: color-mix(in srgb, var(--fp-ok) 12%, transparent); color: var(--fp-text); }
button.dk-pill { height: 26px; padding: 0 10px; border-radius: 13px; font-weight: 400; font-size: 12px; }
button.dk-pill[aria-pressed="true"] { background: var(--fp-text); color: var(--fp-bg); border-color: var(--fp-text); }
.dk-log { flex: 1; min-height: 160px; overflow: auto; display: flex; flex-direction: column-reverse; border: 1px solid var(--fp-border); border-radius: 10px; background: var(--fp-sunken); }
.dk-log > div { padding: 8px 0; font: 12px/1.65 'Fira Code', ui-monospace, monospace; }
.dk-ln { display: flex; gap: 12px; padding: 0 12px; }
.dk-ln time { color: var(--fp-muted); flex: none; }
.dk-ln span { white-space: pre-wrap; word-break: break-word; min-width: 0; }
.dk-ln .svc { flex: none; width: 70px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.dk-ln.warn { background: color-mix(in srgb, var(--fp-warn) 12%, transparent); }
.dk-ln.error { background: color-mix(in srgb, var(--fp-error) 12%, transparent); }
.dk-wait { padding: 6px 12px; color: var(--fp-muted); }
.dk-aside { width: 300px; flex: none; display: flex; flex-direction: column; gap: 12px; min-height: 0; overflow: auto; }
.dk-aside > * { flex-shrink: 0; }
.dk-aside.wide { width: 340px; }
.dk-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; padding: 12px 14px; }
.dk-facts > div { display: flex; flex-direction: column; min-width: 0; }
.dk-facts span { color: var(--fp-muted); font-size: 11.5px; }
.dk-facts b { font-weight: 600; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-pad { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; font-size: 12px; }
.dk-pad .dk-hint { color: var(--fp-muted); line-height: 1.45; }
.dk-meter .dk-track { margin-top: 4px; }
.dk-kv { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 8px 14px; padding: 12px 14px; font-size: 12.5px; }
.dk-kv > span:nth-child(odd) { color: var(--fp-muted); }
.dk-kv code { overflow-wrap: anywhere; }
.dk-env { display: flex; align-items: center; gap: 12px; padding: 7px 14px; border-top: 1px solid var(--fp-border); min-width: 0; }
.dk-env code:first-child { width: 230px; flex: none; color: var(--fp-text-2); overflow: hidden; text-overflow: ellipsis; }
.dk-env code:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-env button { height: 24px; font-size: 11.5px; padding: 0 8px; }
.dk-mounts { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; font-size: 12px; }
.dk-mounts > div { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dk-mounts > div > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dk-mounts small { color: var(--fp-muted); }
.dk-mounts button { height: 26px; }
.dk-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--fp-text-2); font-weight: 500; min-width: 0; }
.dk-field small { font-weight: 400; color: var(--fp-muted); }
.dk-field input, .dk-field select { width: 100%; box-sizing: border-box; }
.dk-row2 { display: flex; gap: 8px; } .dk-row2 > * { flex: 1; }
table.dk-t { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.dk-t th { text-align: left; padding: 7px 10px; font-size: 10.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); background: var(--fp-sunken); border-bottom: 1px solid var(--fp-border); white-space: nowrap; }
table.dk-t td { padding: 8px 10px; border-bottom: 1px solid var(--fp-border); vertical-align: middle; }
table.dk-t tbody tr:last-child td { border-bottom: 0; }
table.dk-t tbody tr:hover td { background: var(--fp-hover); }
table.dk-t td.r, table.dk-t th.r { text-align: right; }
table.dk-t td.acts { white-space: nowrap; text-align: right; width: 1%; }
table.dk-t td.acts button + button { margin-left: 4px; }
table.dk-t td.acts button { height: 26px; }
table.dk-t .two { display: flex; flex-direction: column; }
table.dk-t .two small { color: var(--fp-muted); font-size: 11px; }
.dk-tw { overflow-x: auto; }
.dk-foot { padding: 10px 14px; border-top: 1px solid var(--fp-border); font-size: 12px; color: var(--fp-muted); }
.dk-danger { border: 1px solid color-mix(in srgb, var(--fp-error) 50%, transparent); border-radius: 12px; overflow: hidden; background: color-mix(in srgb, var(--fp-error) 4%, var(--fp-card)); }
.dk-danger > .dk-sh { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 9%, var(--fp-card)); border-color: color-mix(in srgb, var(--fp-error) 25%, transparent); }
.dk-danger .dk-li span { color: var(--fp-muted); font-size: 12px; }
.dk-big { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.dk-proj { flex: 1; min-height: 0; display: flex; gap: 16px; padding: 16px 20px 20px; }
.dk-pcol { flex: 1.25 1 0; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.dk-pcol > .dk-sec.grow { flex: 1; min-height: 200px; display: flex; flex-direction: column; }
.dk-pcol > .dk-sec.grow > .dk-log { border: 0; border-radius: 0; }
.dk-yaml { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
.dk-yaml fp-code { flex: 1; min-height: 260px; display: block; }
.dk-yfoot { padding: 10px 14px; border-top: 1px solid var(--fp-border); background: var(--fp-sunken); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dk-yfoot > span { flex: 1; min-width: 200px; font-size: 12px; }
@container dkmain (max-width: 1000px) { .dk-proj { flex-direction: column; overflow: auto; } .dk-proj > * { flex: none !important; } .dk-pcol > .dk-sec.grow { height: 320px; } .dk-yaml fp-code { height: 360px; flex: none; } }
.dk-storebar { flex: none; padding: 14px 20px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dk-store { flex: 1; min-height: 0; overflow: auto; padding: 0 20px 20px; display: flex; gap: 16px; align-items: flex-start; }
.dk-store > .dk-sec { flex: 1; min-width: 0; }
@container dkmain (max-width: 900px) { .dk-store { flex-direction: column; align-items: stretch; } .dk-store > .dk-aside { width: auto; } }
.dk-uses { display: flex; gap: 4px; flex-wrap: wrap; }
.dk-uses span { font-size: 11.5px; padding: 1px 7px; border-radius: 10px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dk-sizebar { display: flex; align-items: center; gap: 8px; min-width: 150px; }
.dk-sizebar .dk-track { flex: 1; height: 7px; }
.dk-sizebar code { width: 64px; text-align: right; }
.dk-run { flex: 1; min-height: 0; overflow: auto; padding: 20px 24px; display: flex; gap: 20px; align-items: flex-start; }
.dk-runmain { flex: 1; min-width: 0; max-width: 780px; display: flex; flex-direction: column; gap: 16px; }
.dk-runmain h1 { margin: 0 0 2px; font-size: 20px; }
.dk-runside { width: 370px; flex: none; position: sticky; top: 0; display: flex; flex-direction: column; gap: 12px; }
@container dkmain (max-width: 1000px) { .dk-run { flex-direction: column; align-items: stretch; } .dk-runside { width: auto; position: static; } }
.dk-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.dk-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.dk-line { display: flex; align-items: center; gap: 8px; font-size: 12px; flex-wrap: wrap; }
.dk-line > span { color: var(--fp-muted); }
.dk-line .w90 { width: 90px; } .dk-line .w220 { width: 220px; } .dk-line .grow { flex: 1; min-width: 120px; }
.dk-line select { width: auto; }
button.dk-sq { width: 30px; padding: 0; justify-content: center; flex: none; }
button.dk-add { height: 28px; padding: 0 10px; border: 1px dashed var(--fp-border-2); background: transparent; font-weight: 400; font-size: 12px; color: var(--fp-text-2); align-self: flex-start; }
pre.dk-cmd { margin: 0; padding: 12px 14px; font: 11.5px/1.7 'Fira Code', ui-monospace, monospace; white-space: pre-wrap; word-break: break-all; background: var(--fp-sunken); }
button.dk-big { height: 38px; justify-content: center; font-size: 13.5px; }
.dk-states { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
.dk-state { background: var(--fp-card); border: 1px solid var(--fp-border); border-radius: 14px; padding: 20px; display: flex; flex-direction: column; gap: 10px; max-width: 560px; }
.dk-state .ic { width: 40px; height: 40px; border-radius: 10px; display: flex; align-items: center; justify-content: center; }
.dk-state .ic.info { background: color-mix(in srgb, var(--fp-info) 15%, transparent); color: var(--fp-info); }
.dk-state .ic.warn { background: color-mix(in srgb, var(--fp-warn) 16%, transparent); color: var(--fp-warn); }
.dk-state .ic.bad { background: color-mix(in srgb, var(--fp-error) 14%, transparent); color: var(--fp-error); }
.dk-state .ic.ok { background: color-mix(in srgb, var(--fp-ok) 14%, transparent); color: var(--fp-ok); }
.dk-state .ic.off { background: var(--fp-sunken); color: var(--fp-text-2); }
.dk-state b { font-size: 14.5px; }
.dk-state > span { color: var(--fp-text-2); line-height: 1.5; }
.dk-state code { display: block; padding: 8px 10px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); overflow-wrap: anywhere; }
.dk-state .dk-acts { margin-top: auto; padding-top: 6px; }
.dks { display: flex; flex-direction: column; gap: 12px; }
.dks-head { display: flex; align-items: center; gap: 9px; }
.dks-box { border: 1px solid var(--fp-border); border-radius: 10px; overflow: hidden; background: var(--fp-card); }
.dks-box.bad { border-color: color-mix(in srgb, var(--fp-error) 40%, var(--fp-border)); background: color-mix(in srgb, var(--fp-error) 4%, var(--fp-card)); }
.dks-title { padding: 8px 10px; font-weight: 600; color: var(--fp-error); }
.dks-r { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 6px 4px 10px; border-top: 1px solid var(--fp-border); }
.dks-box > .dks-r:first-child { border-top: 0; }
.dks-r > .t { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dks-r > .t > span:first-child { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-r > .t small { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.dks-ib { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; justify-content: center; color: var(--fp-text-2); flex: none; }
button.dks-ib:hover { background: var(--fp-hover); color: var(--fp-text); }
.dks-cap { font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-muted); padding: 0 2px; margin-bottom: -6px; }
.dks-cap small { font-weight: 500; letter-spacing: 0; text-transform: none; }
.dks .dk-state { padding: 14px; }
/* v2: the tab's own tools, overview figures, cards, timeline */
.dk-tabtools { margin-left: auto; display: flex; align-items: center; gap: 2px; padding-left: 12px; align-self: center; position: relative; z-index: 1; flex: none; }
button.dk-tt { height: 28px; padding: 0 9px; border: 0; background: transparent; font-weight: 500; font-size: 12px; color: var(--fp-text-2); gap: 6px; }
button.dk-tt:hover { background: var(--fp-hover); color: var(--fp-text); }
@container dkmain (max-width: 820px) { button.dk-tt span { display: none; } }
.dk-facts1 { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.dk-facts1 span { font-size: 11.5px; color: var(--fp-text-2); padding: 2px 9px; border-radius: 10px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dk-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
@container dkmain (max-width: 900px) { .dk-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.dk-kpi { padding: 14px 16px 12px; border: 1px solid var(--fp-border); border-radius: 12px; background: var(--fp-card); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dk-kpi .lbl { font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); }
.dk-kpi .val { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.dk-kpi .val b { font-size: 22px; white-space: nowrap; }
.dk-kpi .val small { color: var(--fp-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dk-kpi .sub { font-size: 11.5px; color: var(--fp-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-kpi .dk-spark { height: 30px; }
.dk-stack { display: flex; height: 10px; border-radius: 5px; overflow: hidden; background: var(--fp-sunken); margin: 10px 0; gap: 2px; }
.dk-stack i { display: block; height: 100%; }
.dk-stack i.ok { background: var(--fp-ok); } .dk-stack i.bad { background: var(--fp-error); } .dk-stack i.warn { background: var(--fp-warn); } .dk-stack i.off { background: var(--fp-border-2); }
svg.dk-spark { display: block; width: 100%; overflow: visible; }
svg.dk-spark polyline { fill: none; stroke-width: 1.8; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
svg.dk-spark .info { stroke: var(--fp-info); } svg.dk-spark .ok { stroke: var(--fp-ok); } svg.dk-spark .violet { stroke: #8b5cf6; } svg.dk-spark .bad { stroke: var(--fp-error); } svg.dk-spark .muted { stroke: var(--fp-muted); }
svg.dk-spark .flat { stroke-dasharray: 3 4; opacity: .55; }
.dk-shead2 { display: flex; align-items: center; gap: 8px; margin-bottom: -8px; font-size: 13.5px; }
.dk-shead2 small { color: var(--fp-muted); font-size: 12px; }
.dk-probs { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
.dk-prob { border: 1px solid var(--fp-border); border-radius: 12px; padding: 14px 16px; display: flex; flex-direction: column; gap: 9px; background: var(--fp-card); min-width: 0; }
.dk-prob.bad { border-color: color-mix(in srgb, var(--fp-error) 40%, var(--fp-border)); background: color-mix(in srgb, var(--fp-error) 5%, var(--fp-card)); }
.dk-prob.warn { border-color: color-mix(in srgb, var(--fp-warn) 45%, var(--fp-border)); background: color-mix(in srgb, var(--fp-warn) 6%, var(--fp-card)); }
.dk-prob .top { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dk-prob .top b { font-size: 14px; }
.dk-prob .top code { margin-left: auto; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-prob p { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--fp-text-2); }
.dk-prob code.last { display: block; padding: 6px 8px; border-radius: 7px; background: var(--fp-sunken); border: 1px solid var(--fp-border); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-hist { display: flex; align-items: center; gap: 10px; font-size: 11.5px; color: var(--fp-muted); }
.dk-hist .sq, .dk-sqs { display: inline-flex; gap: 3px; flex-wrap: wrap; }
.dk-hist i, .dk-sqs i { width: 12px; height: 12px; border-radius: 3px; display: block; background: var(--fp-border-2); }
.dk-hist i.ok, .dk-sqs i.ok { background: var(--fp-ok); } .dk-hist i.bad, .dk-sqs i.bad { background: var(--fp-error); }
.dk-two.wide { grid-template-columns: minmax(0, 1fr) 340px; }
@container dkmain (max-width: 1000px) { .dk-two.wide { grid-template-columns: minmax(0, 1fr); } }
.dk-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; padding: 12px; }
.dk-cards > .dk-empty { grid-column: 1 / -1; }
button.dk-card { display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; gap: 6px; height: auto; padding: 11px 12px; border: 1px solid var(--fp-border); border-radius: 10px; background: var(--fp-card); text-align: left; font-weight: 400; color: var(--fp-text); min-width: 0; white-space: normal; }
button.dk-card:hover { border-color: var(--fp-border-2); background: var(--fp-hover); }
button.dk-card.bad { border-color: color-mix(in srgb, var(--fp-error) 45%, var(--fp-border)); } button.dk-card.warn { border-color: color-mix(in srgb, var(--fp-warn) 50%, var(--fp-border)); }
.dk-card .top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dk-card .top b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-card .grp { font-size: 10.5px; padding: 0 6px; border-radius: 8px; background: color-mix(in srgb, var(--fp-info) 12%, transparent); color: var(--fp-info); flex: none; }
.dk-card .top small { margin-left: auto; font-size: 11px; color: var(--fp-muted); white-space: nowrap; flex: none; }
.dk-card .img { font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-card .port { color: var(--fp-info); }
.dk-card .foot { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 10px; align-items: center; font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); }
.dk-card .dk-spark { height: 18px; }
.dk-tl { display: flex; flex-direction: column; padding: 6px 0; }
.dk-tli { display: flex; gap: 10px; padding: 7px 14px; font-size: 12.5px; position: relative; }
.dk-tli time { width: 40px; flex: none; color: var(--fp-muted); font: 11.5px 'Fira Code', ui-monospace, monospace; }
.dk-tli .dk-dot { margin-top: 5px; box-shadow: 0 0 0 3px var(--fp-card); position: relative; z-index: 1; }
.dk-tli::before { content: ''; position: absolute; left: 67.5px; top: 0; bottom: 0; width: 1px; background: var(--fp-border); }
.dk-tli:first-child::before { top: 12px; }
.dk-tli.more::before { display: none; }
.dk-tli > span:last-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dk-tli small { color: var(--fp-muted); }
.dk-tli.more { padding-left: 64px; }
/* v2: a container */
.dk-lives { flex: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 12px 20px 0; }
@container dkmain (max-width: 820px) { .dk-lives { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.dk-live { display: flex; align-items: flex-end; gap: 10px; padding: 10px 12px; border: 1px solid var(--fp-border); border-radius: 10px; background: var(--fp-card); min-width: 0; }
.dk-live > div { display: flex; flex-direction: column; min-width: 0; flex: none; max-width: 60%; }
.dk-live span { font-size: 10.5px; color: var(--fp-muted); font-weight: 600; text-transform: uppercase; letter-spacing: .05em; }
.dk-live b { font-size: 17px; white-space: nowrap; }
.dk-live small { font-size: 11px; color: var(--fp-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dk-live .dk-spark { flex: 1; height: 34px; min-width: 40px; }
button.dk-files { border-color: color-mix(in srgb, var(--fp-info) 45%, var(--fp-border)); color: var(--fp-info); }
.dk-log.dark { background: #0f1720; border-color: #1f2a36; color: #d4dde6; }
.dk-log.dark .dk-ln time { color: #6f8291; }
.dk-log.dark .dk-ln.warn { background: rgba(245, 182, 92, .12); }
.dk-log.dark .dk-ln.error { background: rgba(248, 113, 113, .14); }
.dk-log.dark .dk-wait { color: #6f8291; }
.dk-log.dark .dk-wait.live { color: #7fd4a6; }
.dk-ln b.code { flex: none; font-weight: 600; color: #7fd4a6; }
.dk-ln b.code.e4 { color: #f5b65c; } .dk-ln b.code.e5 { color: #f87171; }
.dk-mounts > div > span small { color: var(--fp-muted); }
/* v2: a Compose project's services */
.dk-svcbar { flex: none; padding: 14px 20px 0; }
.dk-svcs { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.dk-svc { border: 1px solid var(--fp-border); border-left: 3px solid var(--svc); border-radius: 10px; padding: 10px 12px; background: var(--fp-card); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dk-svc .top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dk-svc .top b { font-weight: 600; }
.dk-svc .top small { color: var(--fp-muted); font-size: 11px; white-space: nowrap; }
.dk-svc .top .port { margin-left: auto; color: var(--fp-info); }
.dk-svc .img { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-svc .mid { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 10px; align-items: center; font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); }
.dk-svc .dk-spark { height: 22px; }
.dk-svc .dk-acts button { height: 26px; padding: 0 8px; font-size: 12px; }
.dk-svc.bad, .dk-svc.warn { background: color-mix(in srgb, var(--fp-error) 4%, var(--fp-card)); }
.dk-yaml .dk-sh small { font-weight: 400; color: var(--fp-warn); }
/* v2: the Docker panel beside the files */
.dks .dk-whale { width: 30px; height: 30px; border-radius: 8px; }
.dks-head .dk-ht { min-width: 0; }
.dks-head button.dks-name { height: auto; min-height: 0; padding: 0; border: 0; background: transparent; justify-content: flex-start; font-size: 13.5px; color: var(--fp-text); min-width: 0; max-width: 100%; }
.dks-head button.dks-name:hover { text-decoration: underline; background: transparent; }
.dks-head button.dks-name b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-find { display: flex; flex-direction: column; gap: 8px; }
.dks-find input { width: 100%; box-sizing: border-box; }
.dks-filters { display: flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dks-filters button { flex: 1; height: 26px; padding: 0 4px; border: 0; border-radius: 6px; background: transparent; font-weight: 400; font-size: 12px; color: var(--fp-text-2); justify-content: center; gap: 4px; min-width: 0; }
.dks-filters button small { color: var(--fp-muted); }
.dks-filters button[aria-pressed="true"] { background: var(--fp-card); color: var(--fp-text); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.15); }
.dks-list { display: flex; flex-direction: column; gap: 12px; }
.dks-group { display: flex; flex-direction: column; gap: 4px; }
.dks-group .dks-cap { margin: 0; padding: 2px 4px 0; }
.dks-group button.dks-gh { height: 26px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; justify-content: flex-start; gap: 6px; font-weight: 600; font-size: 12.5px; color: var(--fp-text); }
.dks-group button.dks-gh:hover, .dks-group button.dks-gh.on { background: var(--fp-hover); }
.dks-group button.dks-gh small { margin-left: auto; font-weight: 500; font-size: 11px; color: var(--fp-muted); }
.dks-title { display: flex; align-items: center; gap: 6px; }
.dks-r { position: relative; }
.dks-r.on { background: var(--fp-selected); box-shadow: inset 2px 0 0 var(--fp-brand); }
.dks-r > button.t { flex: 1; min-width: 0; height: auto; min-height: 0; padding: 2px 0; border: 0; background: transparent; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 0; text-align: left; font-weight: 500; color: var(--fp-text); line-height: 1.3; }
.dks-r > button.t > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-r > button.t > small { font-size: 11px; font-weight: 400; color: var(--fp-muted); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-r > button.t:hover { background: transparent; }
.dks-r > button.t:hover > span { text-decoration: underline; }
.dks-r .mem { font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); flex: none; }
.dks-r .acts { display: none; flex: none; }
.dks-r:hover .acts, .dks-r.on .acts, .dks-r:focus-within .acts { display: flex; }
.dks-r:hover .mem, .dks-r.on .mem, .dks-r:focus-within .mem { display: none; }
.dks-tools { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.dks-tools button.dks-tool { display: flex; height: auto; min-height: 0; padding: 7px 10px; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 1px; border: 1px solid var(--fp-border); border-radius: 8px; background: var(--fp-card); font-weight: 600; font-size: 12.5px; text-align: left; min-width: 0; }
.dks-tools button.dks-tool small { font-weight: 400; font-size: 11px; color: var(--fp-muted); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-tools button.dks-tool:hover { background: var(--fp-hover); }
.dks-tools button.dks-tool.on { border-color: var(--fp-brand); }
button.dks-run { height: 34px; justify-content: center; }
.dks-empty { padding: 8px 4px; color: var(--fp-muted); font-size: 12px; }
</style>`;
