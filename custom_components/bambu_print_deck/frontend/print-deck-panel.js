/* Bambu Print Deck sidebar page: Live, Controls, Filament, Stats.
 * Finds every printer and every ha-bambulab entity itself (websocket bambu_print_deck/printers), so there is
 * nothing to configure. Redraws by patching the page (no rebuilds), so nothing flickers or jumps.
 */
const TABS = [["live", "Live", "mdi:printer-3d"], ["controls", "Controls", "mdi:tune-variant"],
              ["filament", "Filament", "mdi:printer-3d-nozzle"], ["stats", "Stats", "mdi:chart-bar"]];
const PRINTING = ["running", "prepare", "slicing", "init", "pause"];
const AUTO_RX = /print|bambu|3d|filament|ams|nozzle|spool|plate|fume/i;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const titleCase = (s) => String(s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const num = (v, d = 0) => { const n = parseFloat(v); return isFinite(n) ? n : d; };
const kg = (g) => Math.abs(g) >= 1000 ? (g / 1000).toFixed(2) + " kg" : Math.round(g) + " g";
const ago = (iso) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago";
};
const ICON = {
  check: "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z", pause: "M14 19h4V5h-4M6 19h4V5H6z", play: "M8 5.14v14l11-7z",
  stop: "M18 18H6V6h12z", bulb: "M12 2a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2M9 21a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-1H9z",
  cam: "M4 4h3l2-2h6l2 2h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2m8 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10m0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6",
  fan: "M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2m.5-9c4.5 0 4.6 3.57 2.25 4.75-.99.49-1.43 1.54-1.62 2.47.48.2.9.51 1.22.91 3.7-2 7.68-1.21 7.68 2.37 0 4.5-3.57 4.6-4.75 2.23-.5-.99-1.56-1.43-2.49-1.62-.2.48-.51.89-.91 1.23 1.99 3.69 1.2 7.66-2.38 7.66-4.5 0-4.59-3.59-2.25-4.76.99-.49 1.43-1.53 1.62-2.45-.48-.2-.9-.53-1.22-.93-3.69 1.99-7.65 1.2-7.65-2.38 0-4.5 3.57-4.6 4.75-2.24.49.99 1.55 1.43 2.47 1.62.21-.49.52-.91.93-1.23C9.15 5.85 9.95 2 12.5 2z",
  lock: "M12 17a2 2 0 0 0 2-2 2 2 0 0 0-2-2 2 2 0 0 0-2 2 2 2 0 0 0 2 2m6-9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2h1V6a5 5 0 0 1 10 0v2zm-6-5a3 3 0 0 0-3 3v2h6V6a3 3 0 0 0-3-3",
  power: "M16.56 5.44l-1.45 1.45A5.97 5.97 0 0 1 18 12a6 6 0 0 1-12 0c0-2.17 1.16-4.06 2.88-5.12L7.44 5.44A7.96 7.96 0 0 0 4 12a8 8 0 0 0 16 0c0-2.72-1.36-5.12-3.44-6.56M13 3h-2v10h2",
  refresh: "M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z",
  cloud: "M6.5 20Q4.22 20 2.61 18.43 1 16.85 1 14.58q0-1.95 1.17-3.48 1.18-1.53 3.08-1.95.63-2.3 2.5-3.72Q9.63 4 12 4q2.93 0 4.96 2.04Q19 8.07 19 11q1.73.2 2.86 1.5Q23 13.78 23 15.5q0 1.88-1.31 3.19T18.5 20Z",
  cart: "M17 18a2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2c0-1.11.89-2 2-2M1 2h3.27l.94 2H20a1 1 0 0 1 1 1c0 .17-.05.34-.12.5l-3.58 6.47c-.34.61-1 1.03-1.75 1.03H8.1l-.9 1.63-.03.12a.25.25 0 0 0 .25.25H19v2H7a2 2 0 0 1-2-2c0-.35.09-.68.24-.96l1.36-2.45L3 4H1zm6 16a2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2c0-1.11.89-2 2-2",
  spool: "M12 2C6.5 2 2 4.24 2 7v10c0 2.76 4.5 5 10 5s10-2.24 10-5V7c0-2.76-4.5-5-10-5m0 2c4.42 0 8 1.79 8 3s-3.58 3-8 3-8-1.79-8-3 3.58-3 8-3",
  cog: "M12 15.5A3.5 3.5 0 0 1 8.5 12 3.5 3.5 0 0 1 12 8.5a3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m7.43-2.53c.04-.32.07-.64.07-.97s-.03-.66-.07-1l2.11-1.63c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.39-.31-.61-.22l-2.49 1c-.52-.39-1.06-.73-1.69-.98l-.37-2.65A.506.506 0 0 0 14 2h-4c-.25 0-.46.18-.5.42l-.37 2.65c-.63.25-1.17.59-1.69.98l-2.49-1c-.22-.09-.49 0-.61.22l-2 3.46c-.13.22-.07.49.12.64L4.57 11c-.04.34-.07.67-.07 1s.03.65.07.97l-2.11 1.66c-.19.15-.25.42-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1.01c.52.4 1.06.74 1.69.99l.37 2.65c.04.24.25.42.5.42h4c.25 0 .46-.18.5-.42l.37-2.65c.63-.26 1.17-.59 1.69-.99l2.49 1.01c.22.08.49 0 .61-.22l2-3.46c.12-.22.07-.49-.12-.64z",
};
const svg = (k, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" style="flex:none"><path fill="currentColor" d="${ICON[k]}"/></svg>`;

const CSS = `
  :host { display: block; min-height: 100vh; color: #eceff1; font-variant-numeric: tabular-nums;
    background: radial-gradient(ellipse at 18% 0%, #10262a 0%, #070c0e 55%, #05080b 100%) fixed;
    --pd-accent: #4db6ac; --pd-card-bg: linear-gradient(160deg, rgba(255,255,255,.07), rgba(255,255,255,.02)); --pd-radius: 22px;
    --bf-accent: #4db6ac; --bf-red: #ff5252; --bf-amber: #ffb74d; --bf-green: #81c784; --bf-muted: #90a4ae; --bf-line: rgba(255,255,255,.07);
    --primary-color: #4db6ac; --accent-color: #4db6ac; --primary-text-color: #eceff1; --secondary-text-color: #90a4ae;
    --card-background-color: #0d171a; --ha-card-background: linear-gradient(160deg, rgba(255,255,255,.07), rgba(255,255,255,.02));
    --ha-card-border-radius: 22px; --ha-card-border-color: rgba(255,255,255,.08); --ha-card-border-width: 1px; --ha-card-box-shadow: none;
    --divider-color: rgba(255,255,255,.08); --mdc-theme-primary: #4db6ac; }
  .top { position: sticky; top: 0; z-index: 4; display: flex; align-items: center; gap: 18px; padding: 0 22px; height: 64px;
         background: rgba(5,8,11,.72); backdrop-filter: blur(12px); border-bottom: 1px solid rgba(255,255,255,.06); }
  .brand { display: flex; align-items: center; gap: 12px; font-size: 22px; font-weight: 700; letter-spacing: .3px; white-space: nowrap; }
  .brand img { width: 34px; height: 34px; }
  .tabs { display: flex; gap: 6px; margin-left: 24px; height: 100%; overflow-x: auto; }
  .tab { border: 0; background: none; color: #90a4ae; font: inherit; font-size: 14px; letter-spacing: 2.5px; text-transform: uppercase;
         padding: 0 16px; cursor: pointer; border-bottom: 3px solid transparent; height: 100%; white-space: nowrap; transition: color .2s; }
  .tab:hover { color: #eceff1; }
  .tab.sel { color: #4db6ac; border-bottom-color: #4db6ac; font-weight: 600; }
  main { padding: 18px 22px 40px; max-width: 2000px; margin: 0 auto; box-sizing: border-box; }
  .card { background: var(--pd-card-bg); border: 1px solid rgba(255,255,255,.08); border-radius: 22px; padding: 16px 18px; box-sizing: border-box; }
  .lab { color: #90a4ae; font-size: 11px; letter-spacing: 2.5px; text-transform: uppercase; }
  .h { color: #cfd8dc; font-size: 13px; letter-spacing: 3px; text-transform: uppercase; font-weight: 600; margin: 0 0 12px; }
  .muted { color: #90a4ae; } .small { font-size: 12px; }
  .row { display: flex; align-items: center; gap: 10px; } .between { justify-content: space-between; } .wrap { flex-wrap: wrap; }
  .tiles { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
  .tile { cursor: pointer; padding: 14px 18px; }
  .tile .v { font-size: 30px; font-weight: 700; margin-top: 6px; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile .s { font-size: 12px; color: #90a4ae; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .printers { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; align-items: start; }
  @media (max-width: 1500px) { .tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 1250px) { .printers { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 900px) { .printers, .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .tabs { margin-left: 0; } .brand span { display: none; } }
  @media (max-width: 560px) { .printers, .tiles { grid-template-columns: 1fr; } main { padding: 10px; } }
  .pill { padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase; white-space: nowrap;
          border: 1px solid rgba(255,255,255,.18); color: #90a4ae; background: rgba(255,255,255,.04); }
  .pill.on { color: #4db6ac; border-color: #4db6ac; background: rgba(77,182,172,.14); }
  .pill.warn { color: #ffb74d; border-color: #ffb74d; background: rgba(255,183,77,.14); }
  .pill.bad { color: #ff5252; border-color: #ff5252; background: rgba(255,82,82,.14); }
  .pill.ok { color: #81c784; border-color: #81c784; background: rgba(129,199,132,.14); }
  .btn { border: 1px solid rgba(255,255,255,.12); cursor: pointer; padding: 8px 12px; border-radius: 12px; background: rgba(255,255,255,.04);
         color: #eceff1; font: inherit; font-size: 11px; font-weight: 600; letter-spacing: 1.2px; text-transform: uppercase;
         display: inline-flex; gap: 7px; align-items: center; justify-content: center; transition: background .2s, border-color .2s; }
  .btn:hover:not([disabled]) { background: rgba(77,182,172,.16); border-color: rgba(77,182,172,.6); }
  .btn.on { background: rgba(77,182,172,.2); border-color: #4db6ac; color: #fff; box-shadow: 0 0 14px rgba(77,182,172,.25); }
  .btn.danger { border-color: rgba(255,82,82,.6); color: #ff8a80; }
  .btn.danger.armed { background: #ff5252; color: #fff; animation: arm 1s ease-in-out infinite; }
  .btn[disabled] { opacity: .35; cursor: default; }
  @keyframes arm { 50% { box-shadow: 0 0 0 4px rgba(255,82,82,.35); } }
  .sw { position: relative; width: 40px; height: 22px; border-radius: 11px; background: rgba(255,255,255,.14); cursor: pointer; transition: background .2s; flex: none; }
  .sw::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: left .2s; }
  .sw.on { background: #4db6ac; box-shadow: 0 0 10px rgba(77,182,172,.4); } .sw.on::after { left: 21px; }
  .sw.dis { opacity: .4; cursor: default; }
  /* workshop */
  .shop { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .wk { display: flex; align-items: center; gap: 14px; padding: 14px 18px; border-radius: 18px; border: 1px solid rgba(255,255,255,.1);
        background: rgba(255,255,255,.035); cursor: pointer; transition: all .2s; min-height: 58px; box-sizing: border-box; }
  .wk:hover { border-color: rgba(77,182,172,.5); }
  .wk.on { border-color: #4db6ac; background: rgba(77,182,172,.12); box-shadow: 0 0 18px rgba(77,182,172,.18); }
  .wk.dis { opacity: .5; cursor: default; }
  .wk b { display: block; font-size: 13px; letter-spacing: 2px; text-transform: uppercase; }
  .wk span { font-size: 11px; color: #90a4ae; letter-spacing: 1px; }
  .wk .grow { flex: 1; min-width: 0; }
  @media (max-width: 900px) { .shop { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  /* controls cards */
  .cc .hd { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .cc .nm { font-size: 20px; font-weight: 700; }
  .cc .grp { margin-top: 12px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; border: 1px solid rgba(255,255,255,.12); border-radius: 10px; overflow: hidden; }
  .seg button { border: 0; background: transparent; color: #90a4ae; font: inherit; font-size: 10px; letter-spacing: 1px; text-transform: uppercase;
                padding: 7px 2px; cursor: pointer; border-left: 1px solid rgba(255,255,255,.08); }
  .seg button:first-child { border-left: 0; }
  .seg button.sel { background: rgba(77,182,172,.85); color: #fff; font-weight: 700; }
  .seg button[disabled] { opacity: .35; cursor: default; }
  .fan { display: grid; grid-template-columns: 76px 1fr 38px; gap: 8px; align-items: center; font-size: 11px; letter-spacing: 1px; text-transform: uppercase; color: #cfd8dc; margin-top: 6px; }
  .fan .go { animation: sp var(--sp, 1s) linear infinite; display: inline-flex; }
  @keyframes sp { to { transform: rotate(360deg); } }
  input[type=range] { width: 100%; accent-color: #4db6ac; height: 4px; }
  .info { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
  .info > div { border: 1px solid rgba(255,255,255,.07); background: rgba(0,0,0,.18); border-radius: 12px; padding: 7px 10px; cursor: pointer; min-width: 0; }
  .info .lab { font-size: 9px; letter-spacing: 1.5px; }
  .info b { display: block; font-size: 13px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .note { margin-top: 10px; display: flex; gap: 6px; align-items: center; font-size: 11px; color: #90a4ae; font-style: italic; }
  /* care + automations */
  .lower { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 14px; margin-top: 14px; }
  @media (max-width: 1250px) { .lower { grid-template-columns: 1fr; } }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
  .chip { border: 1px solid rgba(255,255,255,.12); background: transparent; color: #90a4ae; border-radius: 999px; padding: 4px 12px; font: inherit;
          font-size: 11px; letter-spacing: 1px; text-transform: uppercase; cursor: pointer; }
  .chip.sel { color: #fff; border-color: #4db6ac; background: rgba(77,182,172,.2); }
  .task { display: grid; grid-template-columns: minmax(0, 1fr) minmax(80px, 1.2fr) 74px 64px; gap: 12px; align-items: center;
          padding: 10px 12px; border: 1px solid rgba(255,255,255,.07); background: rgba(0,0,0,.15); border-radius: 14px; margin-top: 8px; font-size: 13px; }
  .task .bar { height: 7px; }
  .bar { height: 5px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: hidden; }
  .bar > i { display: block; height: 100%; border-radius: 4px; transition: width .8s; }
  .autos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  @media (max-width: 700px) { .autos { grid-template-columns: 1fr; } }
  .auto { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 10px 14px;
          border: 1px solid rgba(255,255,255,.08); background: rgba(0,0,0,.15); border-radius: 14px; }
  .auto ha-icon { --mdc-icon-size: 24px; color: #cfd8dc; }
  .auto b { font-size: 14px; } .auto .d { font-size: 12px; color: #90a4ae; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .auto .m { font-size: 10px; color: #607d8b; margin-top: 2px; }
  /* filament */
  .ftop { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
  .fmain { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 14px; align-items: start; }
  @media (max-width: 1250px) { .ftop { grid-template-columns: repeat(2, minmax(0, 1fr)); } .fmain { grid-template-columns: 1fr; } }
  .shoprow { display: grid; grid-template-columns: 26px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 7px 0; border-top: 1px solid rgba(255,255,255,.06); }
  .shoprow:first-of-type { border-top: 0; }
  .shoprow .t { font-weight: 600; font-size: 14px; } .shoprow .s { font-size: 12px; color: #90a4ae; }
  .ball { width: 22px; height: 22px; border-radius: 50%; border: 1px solid rgba(255,255,255,.3); flex: none;
          background-image: radial-gradient(circle at 35% 30%, rgba(255,255,255,.35), transparent 45%), repeating-radial-gradient(circle, rgba(0,0,0,.08) 0 1px, transparent 1px 3px); }
  .ball.big { width: 40px; height: 40px; }
  .grp { margin-top: 4px; }
  .grp h4 { margin: 16px 0 4px; color: #cfd8dc; font-size: 13px; letter-spacing: 3px; text-transform: uppercase; }
  .grp:first-child h4 { margin-top: 0; }
  .srow { display: grid; grid-template-columns: 44px minmax(0, 1.4fr) minmax(0, 1fr) 150px minmax(130px, 1fr) 100px; gap: 12px; align-items: center;
          padding: 9px 4px; border-top: 1px solid rgba(255,255,255,.06); }
  .srow .nm { font-size: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .srow .code { font-size: 12px; color: #90a4ae; }
  .where { display: flex; gap: 4px; flex-wrap: wrap; }
  .tag { font-size: 10px; padding: 2px 7px; border-radius: 6px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); color: #b0bec5; white-space: nowrap; letter-spacing: .5px; }
  .tag.warn { color: #ff8a80; border-color: rgba(255,82,82,.4); }
  .roll { display: flex; align-items: center; gap: 6px; }
  .roll button { border: 1px solid rgba(255,255,255,.15); background: rgba(0,0,0,.2); color: #eceff1; width: 24px; height: 24px; border-radius: 7px; cursor: pointer; font-size: 15px; line-height: 1; }
  .roll button:hover:not([disabled]) { background: #4db6ac; }
  .roll b { min-width: 16px; text-align: center; }
  .fp { font-size: 10px; letter-spacing: 1px; color: #90a4ae; white-space: nowrap; display: grid; grid-template-columns: 62px 1fr; gap: 6px; align-items: center; margin: 2px 0; }
  .tot { text-align: right; } .tot b { font-size: 17px; display: block; } .tot span { font-size: 11px; color: #90a4ae; } .tot span.red { color: #ff5252; }
  .pr { display: grid; grid-template-columns: 70px minmax(0, 1fr); gap: 12px; align-items: center; padding: 12px; border: 1px solid rgba(255,255,255,.07);
        background: rgba(0,0,0,.15); border-radius: 16px; margin-top: 10px; }
  .pr .who b { display: block; font-size: 17px; }
  .rings { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
  .ring { text-align: center; font-size: 11px; color: #cfd8dc; cursor: pointer; }
  .ring svg { width: 100%; max-width: 54px; height: auto; display: block; margin: 0 auto 2px; }
  .ring.use svg { filter: drop-shadow(0 0 6px rgba(255,23,68,.9)); }
  .addbox { display: grid; grid-template-columns: 1.3fr 1.3fr .6fr .7fr auto; gap: 8px; align-items: end; padding: 12px; border-radius: 14px; background: rgba(0,0,0,.2); margin-bottom: 10px; }
  .addbox label { font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; color: #90a4ae; display: block; margin-bottom: 3px; }
  .addbox input, .addbox select { width: 100%; box-sizing: border-box; font: inherit; color: inherit; background: rgba(0,0,0,.3); border: 1px solid rgba(255,255,255,.12); border-radius: 8px; padding: 7px 8px; }
  select option { background: #10191c; }
  @media (max-width: 700px) { .srow { grid-template-columns: 40px 1fr 96px; } .srow .where, .srow .roll, .srow .fpw { display: none; } .addbox { grid-template-columns: 1fr 1fr; } }
  /* stats */
  .stop { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 2.2fr); gap: 14px; margin-bottom: 16px; }
  @media (max-width: 1250px) { .stop { grid-template-columns: repeat(3, minmax(0, 1fr)); } .stop .succ { grid-column: 1 / -1; } }
  .succ .rs { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; text-align: center; }
  .succ .rs b { font-size: 13px; letter-spacing: 1px; display: block; margin-bottom: 6px; }
  .sbot { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 14px; margin-top: 14px; align-items: start; }
  @media (max-width: 1250px) { .sbot { grid-template-columns: 1fr; } }
  .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
  .shot { border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,.08); background: rgba(0,0,0,.2); }
  .shot .img { position: relative; aspect-ratio: 4 / 3; background: #0b1215 center / cover no-repeat; display: grid; place-items: center; color: #37474f; }
  .shot .img.cv { background: radial-gradient(circle at 50% 40%, #22383d, #0b1215 75%); }
  .shot .img.cv i { position: absolute; inset: 8%; background: center / contain no-repeat; filter: drop-shadow(0 8px 14px rgba(0,0,0,.55)); }
  .shot .img.tap { cursor: zoom-in; }
  .shot .img .cam { position: absolute; right: 8px; bottom: 8px; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center;
    background: rgba(0,0,0,.55); color: #cfd8dc; border: 1px solid rgba(255,255,255,.12); }
  .lb { position: fixed; inset: 0; z-index: 20; background: rgba(3,6,8,.82); display: grid; place-items: center; padding: 24px; cursor: zoom-out; animation: fade .2s ease; }
  .lb figure { margin: 0; max-width: min(1100px, 94vw); }
  .lb img { width: 100%; max-height: 80vh; object-fit: contain; border-radius: 16px; border: 1px solid rgba(255,255,255,.1); display: block; }
  .lb figcaption { margin-top: 10px; color: #b0bec5; font-size: 13px; letter-spacing: 1.5px; text-transform: uppercase; text-align: center; }
  .shot .cap { padding: 8px 10px 10px; font-size: 12px; }
  .shot .cap b { display: block; font-size: 12px; letter-spacing: 1.5px; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .empty { padding: 40px; text-align: center; color: #90a4ae; }
  .fade { animation: fade .3s ease; } @keyframes fade { from { opacity: 0; transform: translateY(6px); } }
  [data-e] { cursor: pointer; }
`;

class PrintDeckPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.tab = (location.hash || "#live").slice(1);
    if (!TABS.find((t) => t[0] === this.tab)) this.tab = "live";
    this.deck = null;
    this.cards = {};
    this.armed = "";
    this.ui = { care: "", add: false };
    this._sig = "";
  }
  set panel(p) { this._panel = p; }
  set narrow(n) { this._narrow = n; const mb = this.shadowRoot.querySelector("ha-menu-button"); if (mb) mb.narrow = n; }
  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (first) { this.start(); return; }
    Object.values(this.cards).forEach((c) => { c.hass = h; });
    const mb = this.shadowRoot.querySelector("ha-menu-button");
    if (mb) mb.hass = h;
    if (this.deck) this.draw();
  }
  async start() {
    const v = (this._panel && this._panel.config && this._panel.config.version) || "0";
    try { await import(`/bambu_print_deck_static/print-deck-card.js?v=${v}`); } catch (e) { console.error("Print Deck cards", e); }
    try { this.helpers = await window.loadCardHelpers(); } catch (e) { this.helpers = null; }
    try { this.deck = await this._hass.callWS({ type: "bambu_print_deck/printers" }); } catch (e) { this.deck = { printers: [], error: String(e.message || e) }; }
    if (window.__printDeckColours) window.__printDeckColours().then((c) => { this.colours = c; this._sig = ""; this.draw(); });
    this.shell();
    // A printer renamed from its card: the integration reloads, then the new names are fetched for every tab.
    this.addEventListener("print-deck-renamed", () => setTimeout(() => this.refreshPrinters(), 3000));
  }
  async refreshPrinters(tries = 3) {
    try { this.deck = await this._hass.callWS({ type: "bambu_print_deck/printers" }); this._sig = ""; this.draw(); }
    catch (e) { if (tries > 1) setTimeout(() => this.refreshPrinters(tries - 1), 2000); }
  }
  // ---------------------------------------------------------------- lookups
  st(id) { return this._hass.states[id]; }
  val(id, d = "") { const s = this.st(id); return s ? s.state : d; }
  ents(p, domain, key) { return p.entities.filter((e) => e.id.startsWith(domain + ".") && (key === undefined || e.key === key || e.id.endsWith("_" + key))); }
  one(p, domain, key) { const e = this.ents(p, domain, key)[0]; return e ? e.id : `${domain}.${p.prefix}_${key}`; }
  summary() { const id = this.deck.summary; if (this.st(id)) return id; return Object.keys(this._hass.states).find((k) => k.endsWith("print_deck_filament_in_stock")) || id; }
  A() { const s = this.st(this.summary()); return s ? s.attributes : {}; }
  cur() { return this.A().currency || this.deck.currency || "£"; }
  money(v) { return this.cur() + (Number(v) || 0).toFixed(2); }
  status(p) { return this.val(`sensor.${p.prefix}_print_status`, "unknown"); }
  builtins() { return Object.keys(this._hass.states).filter((id) => id.startsWith("switch.") && this.st(id).attributes.bambu_print_deck_auto).sort(); }
  autos() { return Object.keys(this._hass.states).filter((id) => id.startsWith("automation.") && (AUTO_RX.test(id) || AUTO_RX.test(this.st(id).attributes.friendly_name || ""))).sort(); }
  anyPrinting() { return this.deck.printers.some((p) => PRINTING.includes(this.status(p))); }
  label(s) { return (window.__printDeckStatus || titleCase)(s); }
  pillCls(s) { return s === "running" || s === "prepare" ? "on" : s === "pause" ? "warn" : s === "failed" ? "bad" : s === "finish" ? "ok" : ""; }
  // ---------------------------------------------------------------- shell + drawing
  shell() {
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <div class="top"><ha-menu-button></ha-menu-button>
        <div class="brand"><img src="/api/brands/integration/bambu_print_deck/icon.png" onerror="this.style.display='none'" alt=""><span>Bambu Print Deck</span></div>
        <div class="tabs">${TABS.map(([k, l]) => `<button class="tab ${this.tab === k ? "sel" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>
      </div><main id="main"></main>`;
    const mb = this.shadowRoot.querySelector("ha-menu-button");
    mb.hass = this._hass; mb.narrow = this._narrow;
    this.shadowRoot.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => this.go(b.dataset.tab)));
    const main = this.shadowRoot.getElementById("main");
    main.addEventListener("click", (ev) => this.onClick(ev));
    main.addEventListener("change", (ev) => this.onChange(ev));
    this.mount();
  }
  go(tab) {
    this.tab = tab; history.replaceState(null, "", "#" + tab); this.armed = ""; this.lightbox = "";
    this.shadowRoot.querySelectorAll(".tab").forEach((b) => b.classList.toggle("sel", b.dataset.tab === tab));
    this.mount();
  }
  mount() {
    const main = this.shadowRoot.getElementById("main");
    this.cards = {};
    this._sig = "";
    if (!this.deck.printers.length) {
      main.innerHTML = `<div class="empty">No printers yet.<br><span class="small">${this.deck.error ? esc(this.deck.error) : "Settings → Devices &amp; services → Bambu Print Deck → Configure, and tick your printers."}</span></div>`;
      return;
    }
    main.innerHTML = `<div class="fade" id="view"></div>`;
    this.draw();
  }
  // Every redraw renders the tab to markup and patches the live page to match it (no rebuilds, no jumps).
  draw() {
    const view = this.shadowRoot.getElementById("view");
    if (!view) return;
    const html = ({ live: () => this.liveHtml(), controls: () => this.controlsHtml(), filament: () => this.filamentHtml(), stats: () => this.statsHtml() })[this.tab]();
    if (html === this._sig) return;
    this._sig = html;
    const t = document.createElement("template");
    t.innerHTML = `<div>${html}</div>`;
    const morph = window.__printDeckMorph;
    const fresh = t.content.firstElementChild;
    if (!morph || !view.firstChild) { view.innerHTML = html; }
    else if (window.__printDeckMorphKids) window.__printDeckMorphKids(view, fresh);
    else {
      const ac = [...view.childNodes], bc = [...fresh.childNodes];
      for (let i = 0; i < bc.length; i++) { if (i < ac.length) morph(ac[i], bc[i]); else view.appendChild(bc[i]); }
      for (let i = bc.length; i < ac.length; i++) ac[i].remove();
    }
    this.slots(view);
  }
  // Mount cards (printer cards, HA graphs) into their placeholders once; afterwards they update themselves.
  slots(view) {
    view.querySelectorAll("[data-card]").forEach((el) => {
      const key = el.dataset.card;
      if (this.cards[key] && el.firstElementChild === this.cards[key]) return;
      const cfg = JSON.parse(el.dataset.cfg);
      let c;
      if (this.helpers) c = this.helpers.createCardElement(cfg);
      else { c = document.createElement(cfg.type.startsWith("custom:") ? cfg.type.slice(7) : `hui-${cfg.type}-card`); c.setConfig && c.setConfig(cfg); }
      c.hass = this._hass;
      el.innerHTML = "";
      el.appendChild(c);
      this.cards[key] = c;
    });
  }
  slot(key, cfg, style = "") { return `<div data-keep data-card="${esc(key)}" data-cfg='${esc(JSON.stringify(cfg))}' style="${style}"></div>`; }
  // ---------------------------------------------------------------- LIVE
  liveHtml() {
    const ps = this.deck.printers;
    const A = this.A();
    const printing = ps.filter((p) => PRINTING.includes(this.status(p)));
    let next = null;
    printing.forEach((p) => { const h = parseFloat(this.val(`sensor.${p.prefix}_remaining_time`)); if (this.status(p) !== "pause" && isFinite(h) && (!next || h < next.h)) next = { p, h }; });
    const fmtH = (h) => (h >= 1 ? Math.floor(h) + "h " : "") + Math.round((h % 1) * 60) + "m";
    const today = num(this.val("sensor.print_deck_used_today"));
    const stock = num(this.val(this.summary()));
    const low = (A.reorder || []).length;
    const tile = (l, v, s, e, extra = "") => `<div class="card tile" ${e ? `data-e="${e}"` : ""} ${extra}><div class="lab">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
    return `<div class="tiles">
        ${tile("Printing", `${printing.length}<span class="muted" style="font-size:20px">/${ps.length}</span>`, ps.filter((p) => this.val(this.one(p, "binary_sensor", "online")) === "off").length ? "some offline" : "all online")}
        ${tile("Next to finish", next ? `${fmtH(next.h)} <span style="font-size:18px">${esc(next.p.name)}</span>` : "–", next ? "then the plate's ready" : "nothing printing", next ? `sensor.${next.p.prefix}_remaining_time` : "")}
        ${tile("Used today", kg(today), "all printers", "sensor.print_deck_used_today")}
        ${tile("Filament in stock", (stock / 1000).toFixed(1) + " kg", `${(A.full_rolls || 0) + (A.full_spools || 0)} full · ${A.part_rolls || 0} part rolls`, this.summary())}
        ${tile("Cost 30 days", this.money(((A.costs || {}).month || {}).total), "filament + electricity", "sensor.print_deck_cost_month")}
        ${tile("Running low", `<span style="color:${low ? "#ff5252" : "inherit"}">${low}</span>`, low ? "on the shopping list" : "nothing to buy", "", `data-tab-go="filament"`)}
      </div>
      <div class="printers">${ps.map((p) => this.slot("p-" + p.prefix, { type: "custom:print-deck-printer", printer: p.prefix, name: p.name })).join("")}</div>`;
  }
  // ---------------------------------------------------------------- CONTROLS
  controlsHtml() {
    const ps = this.deck.printers;
    const lights = ps.flatMap((p) => this.ents(p, "light").map((e) => e.id));
    const anyOn = lights.some((l) => this.val(l) === "on");
    const fume = this.deck.fume, power = this.deck.power;
    const fOn = fume && this.val(fume) === "on", pOn = power && this.val(power) === "on";
    const busy = this.anyPrinting();
    const wk = (act, on, icon, title, sub, dis, extra = "") => `<div class="wk ${on ? "on" : ""} ${dis ? "dis" : ""}" data-act="${act}" ${extra}>${svg(icon, 26)}
        <div class="grow"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</div>${act === "refresh" ? "" : `<div class="sw ${on ? "on" : ""} ${dis ? "dis" : ""}"></div>`}</div>`;
    const armedPower = this.armed === "power";
    return `<div class="card" style="margin-bottom:14px"><div class="h">Workshop</div><div class="shop">
        ${wk("lights", anyOn, "bulb", anyOn ? "Lights on" : "All lights", anyOn ? "tap to switch all off" : "tap to switch all on")}
        ${fume ? wk("fume", fOn, "fan", "Fume extractor", fOn ? "running" : "off", false, `data-id="${fume}"`) : wk("settings", false, "fan", "Fume extractor", "pick it in settings")}
        ${power ? wk("power", pOn, busy ? "lock" : "power", "Printers power", busy ? "locked while printing" : armedPower ? "tap again to confirm" : pOn ? "on" : "off", busy && pOn, `data-id="${power}"`) : wk("settings", false, "power", "Printers power", "pick the switch in settings")}
        ${wk("refresh", false, "refresh", "Refresh all", "ask every printer for an update")}
      </div></div>
      <div class="printers">${ps.map((p) => this.printerControls(p)).join("")}</div>
      <div class="lower">${this.careHtml()}${this.autosHtml()}</div>`;
  }
  printerControls(p) {
    const status = this.status(p);
    const printing = PRINTING.includes(status);
    const paused = status === "pause";
    const blocked = this.val(this.one(p, "binary_sensor", "hybrid_mqtt_control_blocked")) === "on";
    const btn = (key) => this.ents(p, "button", key)[0];
    const pause = btn("pause"), resume = btn("resume"), stop = btn("stop");
    const light = this.ents(p, "light")[0];
    const camSw = this.ents(p, "switch").find((e) => /camera/.test(e.id) && !/image_sensor/.test(e.id));
    const speed = this.ents(p, "select").find((e) => /speed/.test(e.id));
    const fans = this.ents(p, "fan");
    const S = (k) => this.val(`sensor.${p.prefix}_${k}`);
    const bad = (x) => x === "" || x === "unknown" || x === "unavailable";
    const armed = this.armed === "stop:" + p.prefix;
    const tog = (e, icon, lbl) => { if (!e) return ""; const on = this.val(e.id) === "on"; const un = this.val(e.id) === "unavailable";
      return `<button class="btn ${on ? "on" : ""}" data-act="toggle" data-id="${e.id}" ${un ? "disabled" : ""}>${svg(icon, 15)}${lbl}</button>`; };
    const sp = speed && this.st(speed.id);
    const wifi = num(S("wi_fi_signal"), NaN);
    const hrs = num(S("total_usage"), NaN);
    const fw = this.val(this.one(p, "binary_sensor", "firmware")) === "on";
    const door = this.val(this.one(p, "binary_sensor", "door")) === "on";
    const cell = (l, v, e, c = "") => `<div ${e ? `data-e="${e}"` : ""}><div class="lab">${l}</div><b style="${c}">${v}</b></div>`;
    const fanRows = fans.map((e) => { const s = this.st(e.id) || { state: "off", attributes: {} }; const pc = s.state === "on" ? (s.attributes.percentage ?? 100) : 0;
      return `<div class="fan"><span data-e="${e.id}" class="row" style="gap:5px"><span class="${pc ? "go" : ""}" style="--sp:${pc ? Math.max(.25, 1.6 - pc / 70) : 1}s">${svg("fan", 14)}</span>${/cool/i.test(e.id) ? "Part" : /aux/i.test(e.id) ? "Aux" : /chamber/i.test(e.id) ? "Chamber" : esc(titleCase((e.key || "").replace(/_?fan$/, "")))}</span>
        <input type="range" min="0" max="100" step="10" value="${pc}" data-act="fan" data-id="${e.id}" ${s.state === "unavailable" ? "disabled" : ""}><b style="text-align:right">${pc}%</b></div>`; }).join("");
    return `<div class="card cc">
      <div class="hd"><div class="nm">${esc(p.name)}</div><span class="pill ${this.pillCls(status)}" data-e="sensor.${p.prefix}_print_status">${esc(this.label(status))}</span></div>
      <div class="grp two">
        ${paused && resume ? `<button class="btn on" data-act="press" data-id="${resume.id}">${svg("play", 14)}Resume</button>`
          : `<button class="btn" data-act="press" data-id="${pause ? pause.id : ""}" ${pause && status === "running" ? "" : "disabled"}>${svg("pause", 14)}Pause</button>`}
        <button class="btn danger ${armed ? "armed" : ""}" data-act="stop" data-id="${stop ? stop.id : ""}" data-p="${p.prefix}" ${stop && printing ? "" : "disabled"}>${svg("stop", 14)}${armed ? "Tap again" : "Stop"}</button>
      </div>
      <div class="grp two">${tog(light, "bulb", "Light")}${tog(camSw, "cam", "Camera")}</div>
      ${sp ? `<div class="grp"><div class="seg">${(sp.attributes.options || []).map((o) => `<button class="${sp.state === o ? "sel" : ""}" data-act="select" data-id="${speed.id}" data-v="${esc(o)}" ${sp.state === "unavailable" ? "disabled" : ""}>${esc(titleCase(o))}</button>`).join("")}</div></div>` : ""}
      ${fanRows ? `<div class="grp">${fanRows}</div>` : ""}
      <div class="info">
        ${cell("Speed", bad(S("speed_profile")) ? "–" : esc(titleCase(S("speed_profile"))), `sensor.${p.prefix}_speed_profile`)}
        ${cell("Wi-Fi", isNaN(wifi) ? "–" : wifi + " dBm", `sensor.${p.prefix}_wi_fi_signal`, isNaN(wifi) ? "" : `color:${wifi > -60 ? "#4db6ac" : wifi > -72 ? "#ffb74d" : "#ff5252"}`)}
        ${cell("Print hours", isNaN(hrs) ? "–" : Math.round(hrs).toLocaleString() + " h", `sensor.${p.prefix}_total_usage`)}
        ${cell("Nozzle", bad(S("nozzle_size")) ? "–" : esc(S("nozzle_size") + " mm " + (bad(S("nozzle_type")) ? "" : titleCase(S("nozzle_type")).toLowerCase())), `sensor.${p.prefix}_nozzle_type`)}
        ${cell("Connection", bad(S("mqtt_connection_mode")) ? "–" : esc(titleCase(S("mqtt_connection_mode"))), `sensor.${p.prefix}_mqtt_connection_mode`)}
        ${cell("Firmware", fw ? "Update ready" : "Up to date", this.one(p, "binary_sensor", "firmware"), fw ? "color:#ffb74d" : "")}
        ${cell("Door", door ? "Open" : "Closed", this.one(p, "binary_sensor", "door"), door ? "color:#ffb74d" : "")}
        ${cell("Airduct", bad(S("airduct_mode")) ? "–" : esc(titleCase(S("airduct_mode"))), `sensor.${p.prefix}_airduct_mode`)}
      </div>
      ${!(pause || stop) ? `<div class="note" title="This printer's firmware only accepts commands signed by Bambu's own apps. ha-bambulab gives full control when the printer is in LAN-only Developer Mode.">${svg("cloud", 14)}View only from Home Assistant: light and camera. Pause, stop, speed and fans need the printer's Developer Mode.</div>` : blocked ? `<div class="note">${svg("cloud", 14)}The printer is refusing some commands from Home Assistant</div>` : ""}
    </div>`;
  }
  careHtml() {
    const A = this.A();
    const M = A.maintenance || {};
    const ps = this.deck.printers;
    const sel = ps.find((p) => p.name === this.ui.care) || ps[0];
    const tasks = M[sel.name] || [];
    const hrs = (A.printer_hours || {})[sel.name];
    const fresh = tasks.length && tasks.every((t) => t.since_h < 0.5);
    return `<div class="card"><div class="row between"><div class="h" style="margin:0">Care</div><span class="small muted">${hrs !== undefined ? Math.round(hrs) + " h on the printer's counter" : ""}</span></div>
      <div class="chips" style="margin-top:12px">${ps.map((p) => { const due = (M[p.name] || []).filter((t) => t.due).length;
        return `<button class="chip ${p === sel ? "sel" : ""}" data-act="care" data-p="${esc(p.name)}">${esc(p.name)}${due ? ` · <span style="color:#ffb74d">${due} due</span>` : ""}</button>`; }).join("")}</div>
      ${tasks.length ? tasks.map((t) => `<div class="task"><span>${esc(t.name.replace(/^Clean and lubricate /, "Lubricate ").replace(/^Check the /, "Check ").replace(/ for wear and clogs/, "").replace(/^Replace the /, "Replace "))}</span>
        <div class="bar"><i style="width:${Math.max(2, t.pct)}%;background:${t.due ? "#ff5252" : t.pct >= 80 ? "#ffb74d" : "#4db6ac"}"></i></div>
        <span class="small" style="text-align:right">${Math.round(t.since_h)} / ${t.every_h} h</span>
        <button class="btn" style="padding:6px 8px" data-act="maint" data-p="${esc(sel.name)}" data-t="${t.key}">Done</button></div>`).join("")
        : `<div class="small muted">Counting starts from this printer's next print.</div>`}
      ${fresh ? `<div class="small muted" style="margin-top:10px">Counting from today. Did you service something recently? Leave it; if a job is overdue, it'll tell you as the hours add up.</div>` : ""}
    </div>`;
  }
  autosHtml() {
    const b = this.builtins(), o = this.autos();
    const row = (id, title, desc, meta, on, icon) => `<div class="auto"><ha-icon icon="${icon || "mdi:robot-outline"}"></ha-icon>
      <div style="min-width:0"><b>${esc(title)}</b><div class="d">${esc(desc)}</div><div class="m">${meta}</div></div>
      <div class="sw ${on ? "on" : ""}" data-act="toggle" data-id="${id}"></div></div>`;
    return `<div class="card"><div class="row between"><div class="h" style="margin:0">Automations</div>
        <button class="btn" data-act="settings">${svg("cog", 14)}Settings</button></div>
      <div class="autos" style="margin-top:12px">
        ${b.map((id) => { const s = this.st(id); const A = s.attributes;
          return row(id, A.friendly_name.replace(/^Bambu Print Deck /, ""), A.needs_setup ? "Pick your extractor in Settings first" : A.description,
            `Last ran: ${ago(A.last_ran)}${A.notifies ? " · " + esc(A.notifies.map((n) => n.replace(/^mobile_app_/, "").replace(/_/g, " ")).join(", ")) : ""}`, s.state === "on", A.icon); }).join("")}
        ${o.map((id) => { const s = this.st(id);
          return row(id, s.attributes.friendly_name || id, "Your automation", `Last ran: ${ago(s.attributes.last_triggered)}`, s.state === "on", "mdi:robot"); }).join("")}
      </div></div>`;
  }
  // ---------------------------------------------------------------- FILAMENT
  filamentHtml() {
    const A = this.A();
    const rows = (A.colours || []).slice().sort((a, b) => (a.material || "").localeCompare(b.material || "") || b.stock_g - a.stock_g);
    const reorder = new Set(A.reorder || []);
    const shop = rows.filter((r) => reorder.has(r.key));
    const full = (A.full_rolls || 0) + (A.full_spools || 0);
    const tile = (l, ic, v, s) => `<div class="card"><div class="lab">${l}</div><div class="row" style="margin-top:8px;gap:12px"><span style="color:#4db6ac">${svg(ic, 30)}</span><span style="font-size:34px;font-weight:700">${v}</span></div>${s ? `<div class="small muted" style="margin-top:6px">${s}</div>` : ""}</div>`;
    const groups = [];
    rows.forEach((r) => { const g = groups[groups.length - 1]; if (!g || g.m !== r.material) groups.push({ m: r.material, rows: [r] }); else g.rows.push(r); });
    const sm = A.spoolman;
    return `<div class="ftop">
        ${tile("In stock", "spool", (num(this.val(this.summary())) / 1000).toFixed(1) + '<span style="font-size:20px"> kg</span>', "")}
        ${tile("Full rolls", "spool", full, `${A.full_rolls || 0} unopened · ${A.full_spools || 0} loaded`)}
        ${tile("Part rolls", "spool", A.part_rolls || 0, A.empty_spools ? `${A.empty_spools} empty spool${A.empty_spools > 1 ? "s" : ""} still loaded` : "in AMS or on the shelf")}
        ${tile("Used 30 days", "spool", kg(num(this.val("sensor.print_deck_used_month"))), "")}
      </div>
      <div class="fmain">
        <div class="card"><div class="row between" style="margin-bottom:6px"><span></span><button class="btn" data-act="addtoggle">${this.ui.add ? "Close" : "+ Add filament"}</button></div>
          ${this.ui.add ? this.addHtml(A) : ""}
          ${groups.length ? groups.map((g) => `<div class="grp"><h4>${esc(g.m || "Other")}</h4>${g.rows.map((r) => this.stockRow(r, reorder.has(r.key))).join("")}</div>`).join("")
            : `<div class="empty">No filament yet. Spools in your AMS appear here on their own; add unopened rolls with + Add filament.</div>`}
        </div>
        <div style="display:flex;flex-direction:column;gap:14px">
        <div class="card shopcard"><div class="row between"><div class="h" style="margin:0">Shopping list</div>${sm ? `<span class="pill ${sm.ok ? "on" : "bad"}" data-act="sync">Spoolman ${sm.ok ? "· " + sm.linked : "offline"}</span>` : ""}</div>
          <div style="margin-top:8px">${shop.length ? shop.slice(0, 4).map((r) => `<div class="shoprow"><span class="ball" style="background-color:${r.hex}"></span>
            <div style="min-width:0"><div class="t">${esc(r.material.replace("Bambu ", ""))} ${esc(r.colour)}</div>
            <div class="s">${r.days_left == null ? (r.stock_g ? r.stock_g + " g left" : "empty") : "runs out in about " + r.days_left + " days · " + r.stock_g + " g left"}</div></div>
            <button class="btn on" data-act="ordered" data-k="${r.key}">${svg("cart", 14)}Ordered</button></div>`).join("") + (shop.length > 4 ? `<div class="small muted">+${shop.length - 4} more in your to-do list</div>` : "")
            : `<div class="small muted" style="padding:10px 0">Nothing to buy. Colours appear here when they're under 250 g or will run out within your reorder window.</div>`}</div></div>

          <div class="card"><div class="h">Spools by printer</div>${this.deck.printers.map((p) => this.ringsHtml(p)).join("")}</div>
        </div>
      </div>`;
  }
  stockRow(r, low) {
    const fullN = (r.full_rolls || 0) + (r.full_spools || 0);
    const maxN = Math.max(1, fullN, r.part_rolls || 0);
    return `<div class="srow">
      <span class="ball big" style="background-color:${r.hex}"></span>
      <div style="min-width:0" ${this.st("sensor.print_deck_used_" + r.key) ? `data-e="sensor.print_deck_used_${r.key}"` : ""}><div class="nm">${esc(r.colour)}</div><div class="code">${r.code ? "Bambu " + r.code : esc(r.material)}</div></div>
      <div class="where">${(r.where || []).map((w) => `<span class="tag">${esc(w)}</span>`).join("")}${r.empty_spools ? `<span class="tag warn">empty spool loaded</span>` : ""}${!(r.where || []).length ? `<span class="tag">on the shelf</span>` : ""}</div>
      <div class="roll"><button data-act="roll" data-k="${r.key}" data-d="-1" ${r.full_rolls ? "" : "disabled"}>−</button><b>${r.full_rolls || 0}</b><button data-act="roll" data-k="${r.key}" data-d="1">+</button><span class="small muted">unopened</span></div>
      <div class="fpw"><div class="fp">FULL (${fullN})<div class="bar"><i style="width:${100 * fullN / maxN}%;background:#4db6ac"></i></div></div>
        <div class="fp">PART (${r.part_rolls || 0})<div class="bar"><i style="width:${100 * (r.part_rolls || 0) / maxN}%;background:#80cbc4"></i></div></div></div>
      <div class="tot"><b>${kg(r.stock_g)}</b><span class="${low ? "red" : ""}">${r.days_left == null ? (low ? "running low" : "&nbsp;") : "runs out in " + r.days_left + " d"}</span></div>
    </div>`;
  }
  ringsHtml(p) {
    const trays = Object.keys(this._hass.states).filter((id) => new RegExp(`^sensor\\.${p.prefix}_ams_\\d+_tray_\\d+$`).test(id)).sort();
    const online = this.val(this.one(p, "binary_sensor", "online")) !== "off";
    const ring = (id) => {
      const s = this.st(id); const a = s ? s.attributes : {};
      const empty = !s || a.empty || ["Empty", "unknown", "unavailable"].includes(s.state);
      const ds = !empty && a.tray_uuid && /[^0]/.test(a.tray_uuid) ? (this.A().spools || []).find((x) => x.id === a.tray_uuid) : null;
      const own = !!(ds && ds.own);                 // counted by Print Deck (printer's % stuck, or set by you)
      const rem = own ? num(ds.remain_pct, -1) : num(a.remain, -1);
      const col = empty ? "transparent" : "#" + String(a.color || "607d8b").replace("#", "").slice(0, 6);
      const r = 20, C = 2 * Math.PI * r;
      const pc = rem >= 0 ? rem : 0;
      const rc = own ? "#b39ddb" : rem < 0 ? "#607d8b" : rem < 15 ? "#ff5252" : rem < 30 ? "#ffb74d" : "#4db6ac";
      const name = (empty ? "Empty" : ((a.name || "").replace("Bambu ", "") + ((window.__printDeckColourName && window.__printDeckColourName(a)) ? " · " + window.__printDeckColourName(a) : "")))
        + (own ? ` · Print Deck count: ${Math.round(ds.remain_g)} g (printer says ${a.remain}%)` : "");
      return `<div class="ring ${a.active ? "use" : ""}" data-e="${id}" title="${esc(name)}"><svg viewBox="0 0 54 54">
          <circle cx="27" cy="27" r="${r}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="5"/>
          ${empty ? "" : `<circle cx="27" cy="27" r="${r}" fill="none" stroke="${a.active ? "#ff1744" : rc}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pc / 100)}" transform="rotate(-90 27 27)"/>`}
          <circle cx="27" cy="27" r="14" fill="${col}" stroke="${empty ? "#455a64" : "rgba(255,255,255,.3)"}" ${empty ? 'stroke-dasharray="3 3"' : ""}/>
          ${empty ? "" : `<circle cx="27" cy="27" r="3.5" fill="#111"/>`}</svg><span style="${own ? "color:#b39ddb" : ""}">${empty ? "–" : rem >= 0 ? (own ? "≈" : "") + rem + "%" : "?"}</span></div>`;
    };
    const ams = {};
    trays.forEach((id) => { const n = id.match(/_ams_(\d+)_/)[1]; (ams[n] = ams[n] || []).push(id); });
    return `<div class="pr"><div class="who"><b>${esc(p.name)}</b><span class="small" style="color:${online ? "#81c784" : "#90a4ae"}">● ${online ? "Online" : "Offline"}</span></div>
      <div>${Object.keys(ams).map((n) => `<div class="lab" style="margin:${n === Object.keys(ams)[0] ? 0 : 8}px 0 4px">AMS ${n}</div><div class="rings">${ams[n].map(ring).join("")}</div>`).join("") || `<span class="small muted">No AMS</span>`}</div></div>`;
  }
  addHtml(A) {
    const mats = (A.materials || []).length ? A.materials : ["Bambu PLA Basic"];
    const selMat = this.ui.addMat || mats.find((m) => m === "Bambu PLA Basic") || mats[0];
    const choices = Object.values(this.colours || {}).filter((e) => "Bambu " + e.type === selMat).sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="addbox">
      <div><label>Material</label><select data-act-change="addMat">${mats.map((m) => `<option ${m === selMat ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></div>
      <div><label>Colour</label>${choices.length ? `<select id="addCol">${choices.map((e) => `<option value="${esc(e.name)}">${esc(e.name)}${e.code ? " (" + e.code + ")" : ""}</option>`).join("")}</select>` : `<input id="addCol" placeholder="Colour name">`}</div>
      <div><label>Rolls</label><input id="addN" type="number" min="1" value="1"></div>
      <div><label>g per roll</label><input id="addG" type="number" min="100" step="50" value="1000"></div>
      <button class="btn on" data-act="add">Add</button></div>`;
  }
  // ---------------------------------------------------------------- STATS
  statsHtml() {
    const A = this.A();
    const C = A.costs || {};
    const succ = A.success || {};
    const ps = this.deck.printers;
    const cost = (k, l) => { const c = C[k] || {}; return `<div class="card" data-e="sensor.print_deck_cost_month"><div class="lab">Cost ${l}</div>
      <div style="font-size:36px;font-weight:700;margin-top:6px">${this.money(c.total)}</div>
      <div class="lab" style="margin-top:6px;font-size:10px">${this.money(c.filament)} filament · ${this.money(c.energy)} power</div></div>`; };
    const ringS = (rate) => { const r = 26, Cc = 2 * Math.PI * r; const v = rate == null ? 0 : rate; const col = rate == null ? "#455a64" : rate >= 90 ? "#4db6ac" : rate >= 75 ? "#ffb74d" : "#ff5252";
      return `<svg viewBox="0 0 64 64" width="66" height="66"><circle cx="32" cy="32" r="${r}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="6"/>
        <circle cx="32" cy="32" r="${r}" fill="none" stroke="${col}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${Cc}" stroke-dashoffset="${Cc * (1 - v / 100)}" transform="rotate(-90 32 32)"/>
        <text x="32" y="37" text-anchor="middle" font-size="14" font-weight="700" fill="#eceff1">${rate == null ? "–" : rate + "%"}</text></svg>`; };
    const hum = ps.flatMap((p) => p.entities.filter((e) => /^sensor\..*_ams_\d+_humidity$/.test(e.id)).map((e) => ({ entity: e.id, name: p.name + " AMS " + e.id.match(/_ams_(\d+)_/)[1] })));
    const jobs = (A.jobs || []).slice(0, 12);
    const ci = A.colour_info || {};
    return `<div class="stop">${cost("week", "7 days")}${cost("month", "30 days")}${cost("year", "12 months")}
        <div class="card succ"><div class="lab" style="margin-bottom:8px">Success rate · 30 days</div><div class="rs">${ps.map((p) => { const r = succ[p.name];
          return `<div><b>${esc(p.name)}</b>${ringS(r ? r.rate : null)}<div class="small muted">${r ? `${r.done} done · ${r.failed} failed` : "no prints yet"}</div></div>`; }).join("")}</div></div>
      </div>
      ${this.slot("usage", { type: "custom:print-deck-usage", entity: this.summary() })}
      <div class="sbot">
        ${hum.length ? this.slot("hum", { type: "statistics-graph", title: "AMS humidity", entities: hum, period: "hour", days_to_show: 7, stat_types: ["mean"], chart_type: "line" }) : "<div></div>"}
        <div class="card"><div class="h">Print history</div>${jobs.length ? `<div class="gallery">${jobs.map((j) => `<div class="shot">
            ${this.shotImg(j)}
            <div class="cap"><b title="${esc(j.task || "")}">${esc((j.task || "Print").replace(/_/g, " "))}</b>
              <div class="muted" style="margin-top:3px">${esc(j.printer)} · ${new Date(j.end).toLocaleDateString([], { day: "numeric", month: "short" })} ${new Date(j.end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
              <div class="row between" style="margin-top:6px"><span title="${j.grams ? "" : "The printer didn't report a weight for this print"}">${j.grams ? Math.round(j.grams) + " g" : "– g"}${j.cost !== undefined ? " · " + this.money(j.cost) : ""}</span>
                <span class="row" style="gap:3px">${Object.keys(j.by_colour || {}).slice(0, 4).map((k) => `<span style="width:10px;height:10px;border-radius:50%;background:${(ci[k] || {}).hex || "#888"}"></span>`).join("")}</span></div>
              <div style="margin-top:6px"><span class="pill ${j.status === "finish" ? "ok" : j.status === "failed" ? "bad" : "warn"}">${j.status === "finish" ? "Done" : titleCase(j.status)}</span></div></div></div>`).join("")}</div>`
            : `<div class="empty">Finished prints appear here with a preview of the model. Tap one to see the camera photo of the plate.</div>`}</div>
      </div>${this.lightboxHtml(jobs)}`;
  }
  // History card picture: the model preview if we have one, else the camera photo. Tap opens the camera photo.
  shotImg(j) {
    const u = (this.photos || {})[j.id] || {};
    const cover = j.cover && u.cover, photo = j.photo && u.photo;
    const tap = photo ? `data-act="shot" data-job="${esc(j.id)}"` : "";
    if (cover) return `<div class="img cv ${photo ? "tap" : ""}" ${tap}><i style="background-image:url('${u.cover}')"></i>${photo ? `<span class="cam">${svg("cam", 14)}</span>` : ""}</div>`;
    if (photo) return `<div class="img tap" ${tap} style="background-image:url('${u.photo}')"></div>`;
    return `<div class="img">${svg("cam", 26)}</div>`;
  }
  lightboxHtml(jobs) {
    const j = this.lightbox && jobs.find((x) => x.id === this.lightbox);
    const u = j && (this.photos || {})[j.id];
    if (!u || !u.photo) return "";
    return `<div class="lb" data-act="closeshot"><figure><img src="${u.photo}" alt=""><figcaption>${esc((j.task || "Print").replace(/_/g, " "))} · ${esc(j.printer)} · ${new Date(j.end).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</figcaption></figure></div>`;
  }
  loadPhotos() {
    const jobs = (this.A().jobs || []).filter((j) => (j.photo || j.cover) && j.id && !(this.photos || {})[j.id]).slice(0, 12).map((j) => j.id);
    if (!jobs.length || this._photoBusy) return;
    this._photoBusy = true;
    this._hass.callWS({ type: "bambu_print_deck/photos", jobs }).then((urls) => { this.photos = { ...(this.photos || {}), ...urls }; this._sig = ""; this.draw(); })
      .catch(() => {}).finally(() => { this._photoBusy = false; });
  }
  // ---------------------------------------------------------------- actions
  call(d, s, data) { return this._hass.callService(d, s, data).catch((e) => console.error(e)); }
  onClick(ev) {
    const t = ev.composedPath().find((n) => n.dataset && (n.dataset.act || n.dataset.e || n.dataset.tabGo));
    if (!t || t.disabled || (t.classList && t.classList.contains("dis"))) return;
    if (t.dataset.tabGo) { this.go(t.dataset.tabGo); return; }
    if (t.dataset.e && !t.dataset.act) {
      ev.stopPropagation();
      const e = new Event("hass-more-info", { bubbles: true, composed: true }); e.detail = { entityId: t.dataset.e }; this.dispatchEvent(e); return;
    }
    const id = t.dataset.id;
    const A = this.A();
    const row = (A.colours || []).find((r) => r.key === t.dataset.k);
    switch (t.dataset.act) {
      case "press": if (id) this.call("button", "press", { entity_id: id }); break;
      case "stop":
        if (this.armed === "stop:" + t.dataset.p) { this.armed = ""; if (id) this.call("button", "press", { entity_id: id }); }
        else { this.armed = "stop:" + t.dataset.p; setTimeout(() => { if (this.armed === "stop:" + t.dataset.p) { this.armed = ""; this.draw(); } }, 4000); }
        this.draw(); break;
      case "toggle": case "fume": this.call("homeassistant", "toggle", { entity_id: id }); break;
      case "power":
        if (this.val(id) === "on" && this.anyPrinting()) break;
        if (this.armed === "power") { this.armed = ""; this.call("homeassistant", "toggle", { entity_id: id }); }
        else { this.armed = "power"; setTimeout(() => { if (this.armed === "power") { this.armed = ""; this.draw(); } }, 4000); }
        this.draw(); break;
      case "select": this.call("select", "select_option", { entity_id: id, option: t.dataset.v }); break;
      case "lights": { const ls = this.deck.printers.flatMap((p) => this.ents(p, "light").map((e) => e.id)); const on = ls.some((l) => this.val(l) === "on");
        this.call("light", on ? "turn_off" : "turn_on", { entity_id: ls }); break; }
      case "refresh": this.deck.printers.forEach((p) => { const b = this.ents(p, "button", "force_refresh")[0]; if (b) this.call("button", "press", { entity_id: b.id }); }); break;
      case "shot": this.lightbox = t.dataset.job; this._sig = ""; this.draw(); break;
      case "closeshot": this.lightbox = ""; this._sig = ""; this.draw(); break;
      case "settings": history.pushState(null, "", "/config/integrations/integration/bambu_print_deck"); window.dispatchEvent(new CustomEvent("location-changed")); break;
      case "care": this.ui.care = t.dataset.p; this.draw(); break;
      case "maint": this.call("bambu_print_deck", "maintenance_done", { printer: t.dataset.p, task: t.dataset.t }); break;
      case "ordered": this.call("todo", "update_item", { entity_id: "todo.print_deck_shopping_list", item: t.dataset.k, status: "completed" }); break;
      case "sync": this.call("bambu_print_deck", "spoolman_sync", {}); break;
      case "roll": if (row) this.call("bambu_print_deck", t.dataset.d === "1" ? "add_stock" : "remove_stock", { material: row.material, colour: row.colour, rolls: 1, roll_g: row.roll_g || 1000 }); break;
      case "addtoggle": this.ui.add = !this.ui.add; this.draw(); break;
      case "add": {
        const q = (s) => this.shadowRoot.querySelector(s);
        const mat = this.ui.addMat || (q(".addbox select") || {}).value;
        const col = (q("#addCol") || {}).value;
        if (mat && col) this.call("bambu_print_deck", "add_stock", { material: mat, colour: col, rolls: num(q("#addN").value, 1), roll_g: num(q("#addG").value, 1000) });
        this.ui.add = false; this.draw(); break; }
    }
  }
  onChange(ev) {
    const t = ev.composedPath()[0];
    if (!t || !t.dataset) return;
    if (t.dataset.act === "fan") { const v = parseInt(t.value, 10); this.call("fan", v ? "set_percentage" : "turn_off", v ? { entity_id: t.dataset.id, percentage: v } : { entity_id: t.dataset.id }); }
    if (t.dataset.actChange === "addMat") { this.ui.addMat = t.value; this.draw(); }
  }
}
// the photo links are fetched once the Stats tab is drawn
const _draw = PrintDeckPanel.prototype.draw;
PrintDeckPanel.prototype.draw = function () { _draw.call(this); if (this.tab === "stats" && this.deck) this.loadPhotos(); };
if (!customElements.get("print-deck-panel")) customElements.define("print-deck-panel", PrintDeckPanel);
