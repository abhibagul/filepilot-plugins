// The look: FilePilot's colours (light and dark), MongoDB's own way of drawing documents and controls
// (LeafyGreen, MongoDB's open-source design system: its greens, its type colours, 6 px buttons, 12 px cards).

export const STYLE = `<style>
.mx { --lg-green: color-mix(in srgb, #00A35C 80%, var(--fp-text)); --lg-btn: #00684A; --lg-on: #fff; --lg-line: var(--fp-border); --lg-panel: var(--fp-card); --lg-sunken: var(--fp-sunken);
  --t-str: color-mix(in srgb, #00A35C 82%, var(--fp-text)); --t-num: color-mix(in srgb, #0498EC 78%, var(--fp-text)); --t-oid: color-mix(in srgb, #B45AF2 80%, var(--fp-text));
  --t-date: color-mix(in srgb, #C98F00 82%, var(--fp-text)); --t-key: var(--fp-text); --t-muted: var(--fp-text-2);
  --code: 'Source Code Pro', 'Fira Code', ui-monospace, Menlo, monospace; display: flex; flex: 1; min-width: 0; min-height: 100%; font-size: 13px; }
.mx button.lg { height: 28px; padding: 0 12px; border-radius: 6px; font-weight: 500; }
.mx button.lg.primary, .mx button.go { background: var(--lg-btn); border: 1px solid var(--lg-btn); color: var(--lg-on); }
.mx button.lg.primary:hover, .mx button.go:hover { background: #00593F; filter: none; }
.mx button.xs { height: 22px; padding: 0 8px; border-radius: 6px; font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; }
.mx button.ico { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--fp-text-2); justify-content: center; }
.mx button.ico:hover { background: var(--fp-hover); color: var(--fp-text); }
.mx .side { flex: 0 0 248px; border-right: 1px solid var(--lg-line); background: var(--lg-sunken); display: flex; flex-direction: column; min-width: 0; }
.mx .conn { display: flex; align-items: center; gap: 8px; padding: 12px; border-bottom: 1px solid var(--lg-line); }
.mx .conn b { display: block; font-weight: 600; } .mx .conn small { color: var(--fp-text-2); font-size: 12px; }
.mx .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--lg-green); }
.mx .over { font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; color: var(--fp-text-2); }
.mx .tree { padding: 4px 8px 12px; display: flex; flex-direction: column; overflow: auto; }
.mx .tree button { height: 28px; border: 0; background: transparent; justify-content: flex-start; gap: 6px; padding: 0 8px; border-radius: 6px; font-weight: 400; color: var(--fp-text); width: 100%; min-width: 0; }
.mx .tree button:hover { background: var(--fp-hover); }
.mx .tree button.coll { padding-left: 28px; } .mx .tree button.on { background: color-mix(in srgb, #00ED64 14%, var(--fp-card)); font-weight: 600; }
.mx .tree .n { margin-left: auto; color: var(--fp-text-2); font-size: 12px; font-weight: 400; } .mx .tree .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mx .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mx .head { padding: 12px 24px 0; border-bottom: 1px solid var(--lg-line); display: flex; flex-direction: column; gap: 8px; }
.mx .crumbs { font-size: 16px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; } .mx .crumbs b { font-weight: 600; } .mx .crumbs span { color: var(--fp-text-2); }
.mx .stats { display: flex; flex-wrap: wrap; gap: 16px; margin-left: auto; } .mx .stats b { font-weight: 600; margin-left: 6px; }
.mx .ctabs { display: flex; flex-wrap: wrap; gap: 2px; }
.mx .ctabs button { height: 36px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; padding: 0 2px; margin-right: 20px; color: var(--fp-text-2); font-weight: 500; gap: 6px; }
.mx .ctabs button[aria-selected="true"] { color: var(--fp-text); font-weight: 600; border-bottom-color: #00ED64; }
.mx .badge { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 24px; border: 1px solid var(--lg-line); background: var(--lg-sunken); color: var(--fp-text-2); font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; white-space: nowrap; }
.mx .badge.green { color: var(--lg-green); border-color: color-mix(in srgb, #00A35C 45%, transparent); background: color-mix(in srgb, #00ED64 10%, transparent); }
.mx .badge.blue { color: var(--t-num); border-color: color-mix(in srgb, #0498EC 45%, transparent); background: color-mix(in srgb, #0498EC 10%, transparent); }
.mx .badge.yellow { color: var(--t-date); border-color: color-mix(in srgb, #FFC010 45%, transparent); background: color-mix(in srgb, #FFC010 10%, transparent); }
.mx .badge.red { color: var(--fp-error); border-color: color-mix(in srgb, var(--fp-error) 45%, transparent); background: color-mix(in srgb, var(--fp-error) 10%, transparent); }
.mx .body { padding: 16px 24px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.mx .qbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-sunken); }
.mx .qbar label { font-weight: 600; color: var(--fp-text-2); }
.mx .qbar input { flex: 1 1 260px; min-width: 0; height: 28px; border: 0; background: transparent; font-family: var(--code); }
.mx .qmore { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; width: 100%; padding: 4px 0 2px; }
.mx .qmore input { font-family: var(--code); height: 28px; }
.mx .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mx .seg { display: flex; gap: 2px; padding: 2px; border-radius: 6px; border: 1px solid var(--lg-line); background: var(--lg-sunken); }
.mx .seg button { width: 28px; height: 24px; border: 0; padding: 0; background: transparent; color: var(--fp-text-2); justify-content: center; }
.mx .seg button[aria-pressed="true"] { background: var(--fp-card); color: var(--fp-text); box-shadow: 0 1px 2px rgba(0,30,43,.25); }
.mx .doc { position: relative; padding: 12px 16px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); font: 13px/20px var(--code); overflow-wrap: anywhere; }
.mx .doc:hover { box-shadow: 0 4px 10px -4px rgba(0,30,43,.3); } .mx .doc .acts { position: absolute; top: 6px; right: 6px; display: none; gap: 2px; background: var(--lg-panel); border-radius: 6px; }
.mx .doc:hover .acts, .mx .doc:focus-within .acts { display: flex; }
.mx .doc.editing { border-color: #00A35C; padding: 8px 0 0; }
.mx .f { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 4px; min-height: 22px; } .mx .f .k { color: var(--t-key); font-weight: 600; } .mx .f .c { color: var(--fp-text-2); }
.mx .f button.fold { width: 14px; height: 14px; padding: 0; border: 0; background: none; color: var(--fp-text-2); align-self: center; }
.mx .f .sp { width: 14px; flex: none; }
.mx .s { color: var(--t-str); } .mx .num { color: var(--t-num); } .mx .oid { color: var(--t-oid); } .mx .date { color: var(--t-date); } .mx .other { color: var(--fp-text-2); }
.mx .erow { display: grid; grid-template-columns: 14px minmax(90px, 160px) 10px minmax(0, 1fr) 104px 60px; gap: 6px; align-items: center; padding: 2px 12px; min-height: 30px; }
.mx .erow.chg { background: color-mix(in srgb, #FFC010 14%, transparent); } .mx .erow.add { background: color-mix(in srgb, #00ED64 12%, transparent); } .mx .erow.rem { background: color-mix(in srgb, var(--fp-error) 14%, transparent); }
.mx .erow.rem input { text-decoration: line-through; opacity: .7; }
.mx .erow input, .mx .erow select { height: 24px; font-family: var(--code); font-size: 13px; padding: 0 6px; min-width: 0; }
.mx .erow select { font-family: inherit; font-size: 12px; }
.mx .erow .k { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.mx .modbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 16px; margin-top: 8px; font-family: Inter, system-ui, sans-serif; background: color-mix(in srgb, #FFC010 16%, var(--lg-panel)); border-top: 1px solid color-mix(in srgb, #FFC010 40%, transparent); border-radius: 0 0 12px 12px; }
.mx .stage { border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); overflow: hidden; }
.mx .stage.off { opacity: .6; } .mx .stage .sh { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--lg-line); }
.mx .stage .sb { display: flex; flex-wrap: wrap; } .mx .stage .ed { flex: 1 1 360px; min-width: 0; border-right: 1px solid var(--lg-line); }
.mx .stage textarea { width: 100%; min-height: 96px; border: 0; border-radius: 0; background: transparent; font: 13px/20px var(--code); padding: 10px 14px; resize: vertical; }
.mx .stage .out { flex: 1 1 300px; min-width: 0; padding: 10px 12px; display: flex; gap: 8px; overflow-x: auto; align-items: flex-start; }
.mx .mini { flex: 0 0 auto; width: 260px; max-width: 100%; overflow-wrap: anywhere; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--lg-line); background: var(--fp-bg); font: 12px/18px var(--code); }
.mx .fieldrow { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 12px 16px; border-top: 1px solid var(--lg-line); }
.mx .fieldrow:first-child { border-top: 0; } .mx .bar { display: flex; height: 10px; border-radius: 3px; overflow: hidden; background: var(--fp-sunken); }
.mx .legend { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; color: var(--fp-text-2); margin-top: 4px; } .mx .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; vertical-align: 0; }
.mx .hist { display: flex; align-items: flex-end; gap: 4px; height: 46px; } .mx .hist div { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
.mx .hist b { width: 100%; background: #00A35C; opacity: .75; border-radius: 2px; display: block; } .mx .hist span { font-size: 11px; color: var(--fp-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.mx table.ix { border-collapse: collapse; width: 100%; } .mx table.ix th { text-align: left; padding: 8px 12px; color: var(--fp-text-2); font-weight: 600; white-space: nowrap; }
.mx table.ix td { padding: 10px 12px; border-top: 1px solid var(--lg-line); vertical-align: middle; }
.mx .key { display: inline-flex; border: 1px solid var(--lg-line); border-radius: 4px; overflow: hidden; font: 12px var(--code); margin: 4px 4px 0 0; } .mx .key span { padding: 0 6px; } .mx .key span + span { background: var(--fp-sunken); color: var(--fp-text-2); }
.mx .box { border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); }
.mx .note { display: flex; gap: 10px; align-items: flex-start; padding: 12px 16px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--lg-panel); }
.mx .note.warn { border-color: color-mix(in srgb, #FFC010 45%, transparent); background: color-mix(in srgb, #FFC010 10%, var(--lg-panel)); }
.mx pre.code { margin: 0; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--lg-line); background: var(--fp-sunken); font: 13px/20px var(--code); overflow: auto; white-space: pre; user-select: text; }
.mx .empty { padding: 40px 16px; text-align: center; color: var(--fp-text-2); }
.mx .empty b { display: block; color: var(--fp-text); font-size: 15px; margin-bottom: 4px; }
.mx textarea.json { width: 100%; min-height: 240px; font: 13px/20px var(--code); }
@media (max-width: 720px) { .mx { flex-direction: column; } .mx .side { flex-basis: auto; border-right: 0; border-bottom: 1px solid var(--lg-line); } }
</style>`;

/** The side panel's look (narrow). */
export const SIDE_STYLE = `<style>
.ms { display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.ms .over { font-size: 12px; font-weight: 600; letter-spacing: .4px; text-transform: uppercase; color: var(--fp-text-2); }
.ms .conn { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 8px; border-radius: 6px; width: 100%; border: 0; background: transparent; justify-content: flex-start; text-align: left; font-weight: 400; }
.ms .conn:hover { background: var(--fp-hover); } .ms .conn .bar { width: 4px; height: 24px; border-radius: 2px; flex: none; }
.ms .conn b { display: block; font-weight: 600; } .ms .conn small { display: block; font-size: 12px; color: var(--fp-text-2); }
.ms .conn .grow { flex: 1; min-width: 0; overflow: hidden; } .ms .open { background: color-mix(in srgb, #00ED64 12%, var(--fp-card)); }
.ms button.go { background: #00684A; border-color: #00684A; color: #fff; } .ms button.go:hover { background: #00593F; }
.ms .found { padding: 10px 12px; border-radius: 12px; border: 1px dashed var(--fp-border); display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.ms code { font-family: 'Source Code Pro', ui-monospace, monospace; font-size: 12px; overflow-wrap: anywhere; }
</style>`;
