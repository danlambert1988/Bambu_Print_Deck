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
// Outline icons, drawn to match the concept art (thin strokes, rounded ends).
const LINE = {
  printer: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16M8 8v9h8V8"/><path d="M11 12h2"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>',
  rails: '<path d="M3 9h18M3 15h18"/><rect x="2" y="7" width="3" height="10" rx="1"/><rect x="19" y="7" width="3" height="10" rx="1"/><rect x="9" y="7.5" width="6" height="3" rx="1"/>',
  nozzle: '<path d="M7 3h10v5H7zM8 8l1.5 7h5L16 8M10.5 15l1.5 4 1.5-4"/>',
  tube: '<path d="M4 20c0-6 4-6 8-8s8-2 8-8"/><circle cx="4" cy="20" r="1.5"/><circle cx="20" cy="4" r="1.5"/>',
  filter: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 4v16M12 4v16M16 4v16M4 8h16M4 12h16M4 16h16"/>',
  checkc: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16.5 9.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  drop: '<path d="M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5"/><path d="M14.5 6.5L17 4l3 3-2.5 2.5"/>',
  cartl: '<path d="M3 4h2.5l2.2 11h10.6L20.5 8H7"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  chart: '<path d="M5 20V12M10 20V6M15 20v-9M20 20V9"/>',
  spoolz: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 10c0 1.7 3.6 3 8 3s8-1.3 8-3M4 14c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><rect x="8" y="6" width="8" height="3"/><path d="M8.5 13h1M12 13h0M15.5 13h0M8.5 16.5h0M12 16.5h0M15.5 16.5h0"/>',
  fanl: '<circle cx="12" cy="12" r="1.6"/><path d="M12 10.4c-1-3.4 0-6.4 2.6-6.4 2.4 0 2.6 3.2-.9 6.9M13.6 12c3.4-1 6.4 0 6.4 2.6 0 2.4-3.2 2.6-6.9-.9M12 13.6c1 3.4 0 6.4-2.6 6.4-2.4 0-2.6-3.2.9-6.9M10.4 12c-3.4 1-6.4 0-6.4-2.6 0-2.4 3.2-2.6 6.9.9"/>',
  bulbl: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  lockl: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  refreshl: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/>',
  cam2: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M8 6l1.5-2h5L16 6"/><circle cx="12" cy="12.5" r="3.5"/>',
  cloudl: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z"/>',
};
const CARE = { plate: ["sparkle", "Clean plate"], rails: ["rails", "Lubricate rails"], nozzle: ["nozzle", "Check nozzle"],
               ams: ["tube", "AMS feeders"], filter: ["filter", "Carbon filter"] };
const line = (k, s = 20, w = 1.7) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" style="flex:none" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${LINE[k]}</svg>`;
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
  .top { position: sticky; top: 0; z-index: 4; display: flex; align-items: center; gap: 18px; padding: 0 26px; height: 74px;
         background: rgba(5,8,11,.72); backdrop-filter: blur(12px); border-bottom: 1px solid rgba(255,255,255,.06); }
  .brand { display: flex; align-items: center; gap: 14px; font-size: 28px; font-weight: 700; letter-spacing: .3px; white-space: nowrap; }
  .brand img { width: 42px; height: 42px; }
  .tabs { display: flex; gap: 10px; margin-left: 44px; height: 100%; overflow-x: auto; }
  .tab { border: 0; background: none; color: #90a4ae; font: inherit; font-size: 16px; letter-spacing: 3px; text-transform: uppercase;
         padding: 0 20px; cursor: pointer; border-bottom: 3px solid transparent; height: 100%; white-space: nowrap; transition: color .2s; }
  .tab:hover { color: #eceff1; }
  .tab.sel { color: #4db6ac; border-bottom-color: #4db6ac; font-weight: 600; }
  main { padding: 18px 22px 40px; max-width: 2000px; margin: 0 auto; box-sizing: border-box; }
  .card { background: var(--pd-card-bg); border: 1px solid rgba(255,255,255,.08); border-radius: 22px; padding: 16px 18px; box-sizing: border-box; }
  .lab { color: #90a4ae; font-size: 11px; letter-spacing: 2.5px; text-transform: uppercase; }
  .h { color: #eceff1; font-size: 15px; letter-spacing: 4px; text-transform: uppercase; font-weight: 600; margin: 0 0 12px; }
  .muted { color: #90a4ae; } .small { font-size: 12px; }
  .row { display: flex; align-items: center; gap: 10px; } .between { justify-content: space-between; } .wrap { flex-wrap: wrap; }
  .tiles { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
  .tile { cursor: pointer; padding: 18px 22px; }
  .tile .lab { font-size: 12.5px; letter-spacing: 3.5px; }
  .tile .v { font-size: 34px; font-weight: 700; margin-top: 6px; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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
  .chd { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; gap: 10px; align-items: center; }
  .pico { width: 46px; height: 46px; border-radius: 12px; display: grid; place-items: center; color: #cfd8dc;
          background: linear-gradient(160deg, rgba(255,255,255,.1), rgba(0,0,0,.25)); border: 1px solid rgba(255,255,255,.1); }
  .chd .who { min-width: 0; } .chd .nm { font-size: 21px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chd .pill { display: inline-flex; margin-top: 4px; }
  .chd .cl { color: #b0bec5; align-self: start; }
  .pill.dot::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; margin-right: 6px; align-self: center; }
  .pill.dot { display: inline-flex; align-items: center; }
  .tg { display: flex; align-items: center; gap: 5px; padding: 7px 8px; border-radius: 12px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.03);
        cursor: pointer; font-size: 9.5px; letter-spacing: .4px; text-transform: uppercase; color: #cfd8dc; min-width: 0; }
  .tg span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tg.dis { opacity: .4; cursor: default; }
  .sw.sm { width: 30px; height: 17px; } .sw.sm::after { width: 11px; height: 11px; } .sw.sm.on::after { left: 16px; }
  .btn .sq { width: 11px; height: 11px; border-radius: 2px; background: #ff5252; flex: none; }
  .btn.danger { color: #fff; }
  .cc .btn { font-size: 10.5px; letter-spacing: .6px; text-transform: uppercase; justify-content: center; white-space: nowrap; padding: 9px 8px; }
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
  .task { display: grid; grid-template-columns: 26px minmax(0, 1fr) minmax(80px, 1.2fr) 80px 66px; gap: 12px; align-items: center;
          padding: 11px 14px; border: 1px solid rgba(255,255,255,.07); background: rgba(0,0,0,.15); border-radius: 14px; margin-top: 8px; font-size: 13px; }
  .task .bar { height: 7px; } .task .ti { color: #cfd8dc; display: grid; } .task .tn { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar { height: 5px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: hidden; }
  .bar > i { display: block; height: 100%; border-radius: 4px; transition: width .8s; }
  .autos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  @media (max-width: 700px) { .autos { grid-template-columns: 1fr; } }
  .auto .ai { color: #cfd8dc; display: grid; place-items: center; }
  .auto { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; gap: 14px; align-items: center; padding: 11px 16px;
          border: 1px solid rgba(255,255,255,.08); background: rgba(0,0,0,.15); border-radius: 14px; }
  .auto ha-icon { --mdc-icon-size: 24px; color: #cfd8dc; }
  .auto b { font-size: 14px; } .auto .d { font-size: 12px; color: #90a4ae; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .auto .m { font-size: 10px; color: #607d8b; margin-top: 2px; }
  /* filament */
  .ftop { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)) minmax(0, 2.1fr); gap: 14px; margin-bottom: 16px; align-items: stretch; }
  .ftile .fv { font-size: 40px; font-weight: 700; line-height: 1; white-space: nowrap; }
  .shopcard { padding: 14px 18px; } .shopl { margin-top: 4px; }
  .shopl .shoprow { padding: 4px 0; grid-template-columns: 20px minmax(0, 1fr) auto; }
  .shopl .shoprow .ball { width: 18px; height: 18px; }
  .shopl .shoprow .t { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .shopl .shoprow .t small { font-weight: 400; color: #90a4ae; margin-left: 6px; }
  .shopl .btn.buy { padding: 3px 10px; font-size: 12px; }
  .btn.buy { background: rgba(38,166,154,.9); border-color: #4db6ac; color: #fff; text-transform: none; letter-spacing: 0; font-size: 13px; padding: 6px 12px; }
  .roll .cnt { display: inline-flex; align-items: center; gap: 3px; color: #cfd8dc; font-size: 14px; margin-right: 6px; }
  .fmain { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1.04fr); gap: 14px; align-items: start; }
  @media (max-width: 1250px) { .ftop { grid-template-columns: repeat(2, minmax(0, 1fr)); } .ftop .shopcard { grid-column: 1 / -1; } .fmain { grid-template-columns: 1fr; } }
  .shoprow { display: grid; grid-template-columns: 26px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 7px 0; border-top: 1px solid rgba(255,255,255,.06); }
  .shoprow:first-of-type { border-top: 0; }
  .shoprow .t { font-weight: 600; font-size: 14px; } .shoprow .s { font-size: 12px; color: #90a4ae; }
  .ball { width: 22px; height: 22px; border-radius: 50%; border: 1px solid rgba(255,255,255,.3); flex: none;
          background-image: radial-gradient(circle at 35% 30%, rgba(255,255,255,.35), transparent 45%), repeating-radial-gradient(circle, rgba(0,0,0,.08) 0 1px, transparent 1px 3px); }
  .ball.big { width: 46px; height: 46px; box-shadow: inset 0 -4px 8px rgba(0,0,0,.35); }
  .grp { margin-top: 4px; }
  .grp h4 { margin: 16px 0 4px; color: #cfd8dc; font-size: 13px; letter-spacing: 3px; text-transform: uppercase; }
  .grp:first-child h4 { margin-top: 0; }
  .srow { display: grid; grid-template-columns: 50px minmax(0, 1.3fr) minmax(0, 1fr) 150px minmax(130px, 1fr) 110px; gap: 12px; align-items: center;
          padding: 9px 4px; border-top: 1px solid rgba(255,255,255,.06); }
  .srow .nm { font-size: 18px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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
  .pr { display: grid; grid-template-columns: 46px 88px minmax(0, 1fr); gap: 10px; align-items: center; padding: 12px; border: 1px solid rgba(255,255,255,.07);
        background: rgba(0,0,0,.15); border-radius: 16px; margin-top: 10px; }
  .pr .who b { display: block; font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pr .who { border-right: 1px solid rgba(255,255,255,.08); padding-right: 8px; }
  .amsc { display: inline-block; font-size: 11px; padding: 2px 6px; margin: 4px 0; border-radius: 6px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.06); color: #b0bec5; }
  .pr .who .small { display: block; }
  .rws { display: grid; gap: 10px; }
  .rings { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
  .ring { text-align: center; font-size: 13px; color: #cfd8dc; cursor: pointer; }
  .ring svg { width: 100%; max-width: 62px; height: auto; display: block; margin: 0 auto 2px; }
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
  .gallery { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  @media (max-width: 900px) { .gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .ctile .cv { font-size: 44px; font-weight: 700; margin-top: 6px; line-height: 1.1; }
  .ctile .cic { color: #4db6ac; }
  .hleg { display: flex; flex-wrap: wrap; gap: 6px 18px; justify-content: center; font-size: 11.5px; letter-spacing: .5px; text-transform: uppercase; color: #cfd8dc; margin: 4px 0 6px; }
  .hleg i { display: inline-block; width: 16px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: 3px; }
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
        <div class="brand"><img src="/bambu_print_deck_static/logo.png" onerror="this.style.display='none'" alt=""><span>Bambu Print Deck</span></div>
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
    const tile = (l, v, s, e, extra = "") => `<div class="card tile" title="${esc(String(s).replace(/<[^>]+>/g, ""))}" ${e ? `data-e="${e}"` : ""} ${extra}><div class="lab">${l}</div><div class="v">${v}</div></div>`;
    return `<div class="tiles">
        ${tile("Printing", `${printing.length}/${ps.length}`, ps.filter((p) => this.val(this.one(p, "binary_sensor", "online")) === "off").length ? "some offline" : "all online")}
        ${tile("Next to finish", next ? `${fmtH(next.h)} ${esc(next.p.name)}` : "–", next ? "then the plate's ready" : "nothing printing", next ? `sensor.${next.p.prefix}_remaining_time` : "")}
        ${tile("Used today", kg(today), "all printers", "sensor.print_deck_used_today")}
        ${tile("Filament in stock", (stock / 1000).toFixed(1) + " kg", `${(A.full_rolls || 0) + (A.full_spools || 0)} full · ${A.part_rolls || 0} part rolls`, this.summary())}
        ${tile("Cost 30 days", this.money(((A.costs || {}).month || {}).total), "filament + electricity", "sensor.print_deck_cost_month")}
        ${tile("Running low", `${low}`, low ? "on the shopping list" : "nothing to buy", "", `data-tab-go="filament"`)}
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
    const wk = (act, on, icon, title, sub, dis, extra = "") => `<div class="wk ${on ? "on" : ""} ${dis ? "dis" : ""}" data-act="${act}" ${extra}>${line({ bulb: "bulbl", fan: "fanl", lock: "lockl", refresh: "refreshl" }[icon] || icon, 30, 1.5)}
        <div class="grow"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</div>${act === "refresh" ? "" : `<div class="sw ${on ? "on" : ""} ${dis ? "dis" : ""}"></div>`}</div>`;
    const armedPower = this.armed === "power";
    return `<div class="card" style="margin-bottom:14px"><div class="h">Workshop</div><div class="shop">
        ${wk("lights", anyOn, "bulb", "All lights on", "")}
        ${fume ? wk("fume", fOn, "fan", "Fume extractor", "", false, `data-id="${fume}"`) : wk("settings", false, "fan", "Fume extractor", "pick it in settings")}
        ${power ? wk("power", pOn, "lock", "Printers power", busy ? "locked while printing" : armedPower ? "tap again to confirm" : "locked while printing", busy && pOn, `data-id="${power}"`) : wk("settings", false, "lock", "Printers power", "pick the switch in settings")}
        ${wk("refresh", false, "refresh", "Refresh all", "")}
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
    const tog = (e, icon, lbl) => { if (!e) return `<div class="tg dis">${line(icon, 15)}<span>${lbl}</span><i class="sw sm dis"></i></div>`; const on = this.val(e.id) === "on"; const un = this.val(e.id) === "unavailable";
      return `<div class="tg ${un ? "dis" : ""}" data-act="toggle" data-id="${e.id}">${line(icon, 15)}<span>${lbl}</span><i class="sw sm ${on ? "on" : ""}"></i></div>`; };
    const sp = speed && this.st(speed.id);
    const wifi = num(S("wi_fi_signal"), NaN);
    const hrs = num(S("total_usage"), NaN);
    const fw = this.val(this.one(p, "binary_sensor", "firmware")) === "on";
    const door = this.val(this.one(p, "binary_sensor", "door")) === "on";
    const cell = (l, v, e, c = "") => `<div ${e ? `data-e="${e}"` : ""}><div class="lab">${l}</div><b style="${c}">${v}</b></div>`;
    const U = (x) => String(x).toUpperCase();
    const fanRows = fans.map((e) => { const s = this.st(e.id) || { state: "off", attributes: {} }; const pc = s.state === "on" ? (s.attributes.percentage ?? 100) : 0;
      return `<div class="fan"><span data-e="${e.id}" class="row" style="gap:6px"><span class="${pc ? "go" : ""}" style="--sp:${pc ? Math.max(.25, 1.6 - pc / 70) : 1}s">${line("fanl", 15, 1.5)}</span>${/cool/i.test(e.id) ? "Part" : /aux/i.test(e.id) ? "Aux" : /chamber/i.test(e.id) ? "Chamber" : esc(titleCase((e.key || "").replace(/_?fan$/, "")))}</span>
        <input type="range" min="0" max="100" step="10" value="${pc}" data-act="fan" data-id="${e.id}" ${s.state === "unavailable" ? "disabled" : ""}><b style="text-align:right">${pc} %</b></div>`; }).join("");
    return `<div class="card cc">
      <div class="chd"><span class="pico">${line("printer", 30, 1.4)}</span><div class="who"><div class="nm">${esc(p.name)}</div>
          <span class="pill dot ${!(pause || stop) ? "" : this.pillCls(status)}" data-e="sensor.${p.prefix}_print_status">${esc(!(pause || stop) && !printing ? "View only" : this.label(status))}</span></div>
        <span class="cl" title="${esc(titleCase(S("mqtt_connection_mode")) || "")}">${line("cloudl", 20, 1.5)}</span></div>
      <div class="grp two">
        ${paused && resume ? `<button class="btn on" data-act="press" data-id="${resume.id}">${svg("play", 14)}Resume</button>`
          : `<button class="btn" data-act="press" data-id="${pause ? pause.id : ""}" ${pause && status === "running" ? "" : "disabled"}>${svg("pause", 14)}Pause print</button>`}
        <button class="btn danger ${armed ? "armed" : ""}" data-act="stop" data-id="${stop ? stop.id : ""}" data-p="${p.prefix}" ${stop && printing ? "" : "disabled"}><span class="sq"></span>${armed ? "Tap again" : "Stop print"}</button>
      </div>
      <div class="grp two">${tog(light, "bulbl", "Chamber light")}${tog(camSw, "cam2", "Camera")}</div>
      ${sp ? `<div class="grp"><div class="seg">${(sp.attributes.options || []).map((o) => `<button class="${sp.state === o ? "sel" : ""}" data-act="select" data-id="${speed.id}" data-v="${esc(o)}" ${sp.state === "unavailable" ? "disabled" : ""}>${esc(titleCase(o))}</button>`).join("")}</div></div>` : ""}
      ${fanRows ? `<div class="grp">${fanRows}</div>` : ""}
      <div class="info">
        ${cell("Speed", bad(S("speed_profile")) ? "–" : esc(U(titleCase(S("speed_profile")))), `sensor.${p.prefix}_speed_profile`)}
        ${cell("Wi-Fi", isNaN(wifi) ? "–" : wifi + " dBm", `sensor.${p.prefix}_wi_fi_signal`, isNaN(wifi) ? "" : `color:${wifi > -60 ? "#4db6ac" : wifi > -72 ? "#ffb74d" : "#ff5252"}`)}
        ${cell("Print hours", isNaN(hrs) ? "–" : Math.round(hrs).toLocaleString() + " h", `sensor.${p.prefix}_total_usage`)}
        ${cell("Nozzle", bad(S("nozzle_size")) ? "–" : esc(S("nozzle_size") + " mm " + (bad(S("nozzle_type")) ? "" : titleCase(S("nozzle_type")).toLowerCase().replace(" steel", "").replace("stainless", "stainless"))), `sensor.${p.prefix}_nozzle_type`)}
        ${cell("Connection", bad(S("mqtt_connection_mode")) ? "–" : esc(/local/i.test(S("mqtt_connection_mode")) ? "LAN" : U(titleCase(S("mqtt_connection_mode")))), `sensor.${p.prefix}_mqtt_connection_mode`)}
        ${cell("Firmware", fw ? "UPDATE READY" : "UP TO DATE", this.one(p, "binary_sensor", "firmware"), fw ? "color:#ffb74d" : "")}
        ${cell("Door", door ? "OPEN" : "CLOSED", this.one(p, "binary_sensor", "door"), door ? "color:#ffb74d" : "")}
        ${cell("Airduct", bad(S("airduct_mode")) ? "–" : esc(U(titleCase(S("airduct_mode")))), `sensor.${p.prefix}_airduct_mode`)}
      </div>
      ${!(pause || stop) ? `<div class="note" title="This printer's firmware only accepts commands signed by Bambu's own apps. ha-bambulab gives full control when the printer is in LAN-only Developer Mode.">${line("cloudl", 15, 1.5)}View only: light and camera. Pause, stop, speed and fans need Developer Mode.</div>` : blocked ? `<div class="note">${svg("cloud", 14)}The printer is refusing some commands from Home Assistant</div>` : ""}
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
      ${tasks.length ? tasks.map((t) => `<div class="task"><span class="ti">${line(CARE[t.key] ? CARE[t.key][0] : "wrench", 22, 1.5)}</span><span class="tn" title="${esc(t.name)}">${esc(CARE[t.key] ? CARE[t.key][1] : t.name)}</span>
        <div class="bar"><i style="width:${Math.max(2, t.pct)}%;background:${t.due ? "#ff5252" : t.pct >= 80 ? "#ffb74d" : "#4db6ac"}"></i></div>
        <span style="text-align:right">${Math.round(t.since_h)} / ${t.every_h} h</span>
        <button class="btn" style="padding:7px 10px" data-act="maint" data-p="${esc(sel.name)}" data-t="${t.key}">Done</button></div>`).join("")
        : `<div class="small muted">Counting starts from this printer's next print.</div>`}
      ${fresh ? `<div class="small muted" style="margin-top:10px">Counting from today. Did you service something recently? Leave it; if a job is overdue, it'll tell you as the hours add up.</div>` : ""}
    </div>`;
  }
  autosHtml() {
    const b = this.builtins(), o = this.autos();
    const AI = { finished: "checkc", failed: "bell", first_layer: "layers", spool_low: "spoolz", humidity: "drop", maintenance: "wrench",
                 reorder: "cartl", weekly: "chart", fume: "fanl", lights: "bulbl" };
    const ico = (id) => { const k = Object.keys(AI).find((k) => id.endsWith("_" + k)); return k ? line(AI[k], 26, 1.4) : line("checkc", 26, 1.4); };
    const row = (id, title, desc, meta, on) => `<div class="auto" title="${esc(meta)}"><span class="ai">${ico(id)}</span>
      <div style="min-width:0"><b>${esc(title)}</b><div class="d">${esc(desc)}</div></div>
      <div class="sw ${on ? "on" : ""}" data-act="toggle" data-id="${id}"></div></div>`;
    return `<div class="card"><div class="row between"><div class="h" style="margin:0">Automations</div>
        <button class="btn" data-act="settings">${svg("cog", 14)}Settings</button></div>
      <div class="autos" style="margin-top:12px">
        ${b.map((id) => { const s = this.st(id); const A = s.attributes;
          return row(id, A.friendly_name.replace(/^Bambu Print Deck /, ""), A.needs_setup ? "Pick your extractor in Settings first" : A.description,
            `Last ran: ${ago(A.last_ran)}${A.notifies ? " · " + A.notifies.map((n) => n.replace(/^mobile_app_/, "").replace(/_/g, " ")).join(", ") : ""}`, s.state === "on"); }).join("")}
        ${o.map((id) => { const s = this.st(id);
          return row(id, s.attributes.friendly_name || id, "Your automation", `Last ran: ${ago(s.attributes.last_triggered)}`, s.state === "on"); }).join("")}
      </div></div>`;
  }
  // ---------------------------------------------------------------- FILAMENT
  filamentHtml() {
    const A = this.A();
    const rows = (A.colours || []).slice().sort((a, b) => (a.material || "").localeCompare(b.material || "") || b.stock_g - a.stock_g);
    const reorder = new Set(A.reorder || []);
    const shop = rows.filter((r) => reorder.has(r.key));
    const full = (A.full_rolls || 0) + (A.full_spools || 0);
    const tile = (l, ic, v, s, col = "#4db6ac") => `<div class="card ftile"><div class="lab">${l}</div><div class="row" style="margin-top:10px;gap:12px"><span style="color:${col}">${line(ic, 36, 2)}</span><span class="fv">${v}</span></div>${s ? `<div class="small muted" style="margin-top:6px">${s}</div>` : ""}</div>`;
    const groups = [];
    rows.forEach((r) => { const g = groups[groups.length - 1]; if (!g || g.m !== r.material) groups.push({ m: r.material, rows: [r] }); else g.rows.push(r); });
    const sm = A.spoolman;
    const shopHtml = `<div class="card shopcard"><div class="row between"><div class="h" style="margin:0">Shopping list</div>${sm ? `<span class="pill ${sm.ok ? "on" : "bad"}" data-act="sync">Spoolman ${sm.ok ? "· " + sm.linked : "offline"}</span>` : ""}</div>
          <div class="shopl">${shop.length ? shop.slice(0, 4).map((r) => `<div class="shoprow"><span class="ball" style="background-color:${r.hex}"></span>
            <div class="t" title="${r.days_left == null ? "" : "runs out in about " + r.days_left + " days"}">${esc(r.material.replace("Bambu ", ""))} ${esc(r.colour)}<small>${r.days_left != null ? "~" + r.days_left + " d · " : ""}${r.stock_g ? r.stock_g + " g left" : "empty"}</small></div>
            <button class="btn buy" data-act="ordered" data-k="${r.key}">${line("cartl", 14, 1.8)}Ordered</button></div>`).join("") + (shop.length > 4 ? `<div class="small muted">+${shop.length - 4} more in your to-do list</div>` : "")
            : `<div class="small muted" style="padding:10px 0">Nothing to buy right now.</div>`}</div></div>`;
    return `<div class="ftop">
        ${tile("In stock", "spoolz", (num(this.val(this.summary())) / 1000).toFixed(1) + '<span style="font-size:24px"> kg</span>', "")}
        ${tile("Full rolls", "spoolz", full, `${A.full_rolls || 0} unopened · ${A.full_spools || 0} loaded`)}
        ${tile("Part rolls", "spoolz", A.part_rolls || 0, A.empty_spools ? `${A.empty_spools} empty spool${A.empty_spools > 1 ? "s" : ""} still loaded` : "")}
        ${tile("Used 30 days", "chart", kg(num(this.val("sensor.print_deck_used_month"))).replace(/ (k?g)$/, '<span style="font-size:24px"> $1</span>'), "", "#ffb74d")}
        ${shopHtml}
      </div>
      <div class="fmain">
        <div class="card"><div class="row between" style="margin-bottom:6px"><span></span><button class="btn" data-act="addtoggle">${this.ui.add ? "Close" : "+ Add filament"}</button></div>
          ${this.ui.add ? this.addHtml(A) : ""}
          ${groups.length ? groups.map((g) => `<div class="grp"><h4>${esc(g.m || "Other")}</h4>${g.rows.map((r) => this.stockRow(r, reorder.has(r.key))).join("")}</div>`).join("")
            : `<div class="empty">No filament yet. Spools in your AMS appear here on their own; add unopened rolls with + Add filament.</div>`}
        </div>
        <div class="card"><div class="h">Spools by printer</div>${this.deck.printers.map((p) => this.ringsHtml(p)).join("")}</div>
      </div>`;
  }
  stockRow(r, low) {
    const fullN = (r.full_rolls || 0) + (r.full_spools || 0);
    const maxN = Math.max(1, fullN, r.part_rolls || 0);
    return `<div class="srow">
      <span class="ball big" style="background-color:${r.hex}"></span>
      <div style="min-width:0" ${this.st("sensor.print_deck_used_" + r.key) ? `data-e="sensor.print_deck_used_${r.key}"` : ""}><div class="nm">${esc(r.colour)}</div><div class="code">${r.code ? "Bambu " + r.code : esc(r.material)}</div></div>
      <div class="where">${(r.where || []).map((w) => `<span class="tag">${esc(w)}</span>`).join("")}${r.empty_spools ? `<span class="tag warn">empty spool loaded</span>` : ""}${!(r.where || []).length ? `<span class="tag">on the shelf</span>` : ""}</div>
      <div class="roll" title="Spools open (in an AMS or on the shelf) · unopened rolls"><span class="cnt">${line("spoolz", 20, 1.7)}×${(r.full_spools || 0) + (r.part_rolls || 0)}</span><button data-act="roll" data-k="${r.key}" data-d="-1" ${r.full_rolls ? "" : "disabled"}>−</button><b>${r.full_rolls || 0}</b><button data-act="roll" data-k="${r.key}" data-d="1">+</button></div>
      <div class="fpw"><div class="fp">FULL (${fullN})<div class="bar"><i style="width:${100 * fullN / maxN}%;background:#4db6ac"></i></div></div>
        <div class="fp">PART (${r.part_rolls || 0})<div class="bar"><i style="width:${100 * (r.part_rolls || 0) / maxN}%;background:#80cbc4"></i></div></div></div>
      <div class="tot"><b>${kg(r.stock_g)}</b><span class="${low ? "red" : ""}">${r.days_left == null ? (low ? "running low" : "not used yet") : "runs out in " + r.days_left + " d"}</span></div>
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
          <circle cx="27" cy="27" r="16" fill="${col}" stroke="${empty ? "#455a64" : "rgba(255,255,255,.25)"}" ${empty ? 'stroke-dasharray="3 3"' : ""}/>
          ${empty ? "" : `<circle cx="27" cy="27" r="12.5" fill="none" stroke="rgba(0,0,0,.18)"/><circle cx="27" cy="27" r="9" fill="none" stroke="rgba(0,0,0,.15)"/>
          <circle cx="22" cy="21" r="7" fill="rgba(255,255,255,.18)"/><circle cx="27" cy="27" r="3.5" fill="#111"/>`}</svg><span style="${own ? "color:#b39ddb" : ""}">${empty ? "–" : rem >= 0 ? (own ? "≈" : "") + rem + "%" : "?"}</span></div>`;
    };
    const ams = {};
    trays.forEach((id) => { const n = id.match(/_ams_(\d+)_/)[1]; (ams[n] = ams[n] || []).push(id); });
    const keys = Object.keys(ams);
    return `<div class="pr"><span class="pico">${line("printer", 30, 1.4)}</span><div class="who"><b>${esc(p.name)}</b>
        <span class="amsc">${keys.length ? keys.map((n) => "AMS" + n).join(" · ") : "No AMS"}</span>
        <span class="small" style="color:${online ? "#81c784" : "#90a4ae"}">● ${online ? "Online" : "Offline"}</span></div>
      <div class="rws">${keys.map((n) => `<div class="rings">${ams[n].map(ring).join("")}</div>`).join("") || `<span class="small muted">No AMS</span>`}</div></div>`;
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
    const cost = (k, l) => { const c = C[k] || {}; return `<div class="card ctile" data-e="sensor.print_deck_cost_${k === "year" ? "year" : "month"}"><div class="row between"><div class="lab">Cost ${l}</div><span class="cic">${line("calc", 30, 1.5)}</span></div>
      <div class="cv">${this.money(c.total)}</div>
      <div class="lab" style="margin-top:6px;font-size:11px;letter-spacing:1.5px">${this.money(c.filament)} filament · ${this.money(c.energy)} power</div></div>`; };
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
      ${this.slot("usage", { type: "custom:print-deck-usage", entity: this.summary(), layout: "deck" })}
      <div class="sbot">
        ${hum.length ? this.humHtml(hum) : "<div></div>"}
        <div class="card"><div class="h">Print history</div>${jobs.length ? `<div class="gallery">${jobs.map((j) => `<div class="shot">
            ${this.shotImg(j)}
            <div class="cap"><b title="${esc(j.task || "")}">${esc((j.task || "Print").replace(/_/g, " "))}</b>
              <div class="muted" style="margin-top:3px">${esc(j.printer)} · ${new Date(j.end).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toUpperCase()} ${new Date(j.end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
              <div class="muted" style="margin-top:2px"><span title="${j.grams ? "" : "The printer didn't report a weight for this print"}">${j.grams ? Math.round(j.grams) + " g" : "– g"}</span>${j.cost !== undefined ? " · " + this.money(j.cost) : ""}</div>
              <div class="row between" style="margin-top:8px"><span class="row" style="gap:4px">${Object.keys(j.by_colour || {}).slice(0, 4).map((k) => `<span style="width:13px;height:13px;border-radius:50%;background:${(ci[k] || {}).hex || "#888"};border:1px solid rgba(255,255,255,.25)"></span>`).join("")}</span>
                <span class="pill ${j.status === "finish" ? "ok" : j.status === "failed" ? "bad" : "warn"}">${j.status === "finish" ? "Done" : titleCase(j.status)}</span></div></div></div>`).join("")}</div>`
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
  // AMS humidity, last 7 days, drawn like the concept: coloured zones for good / warning / too humid.
  humHtml(hum) {
    const H = this._hum;
    if (!H || Date.now() - H.t > 10 * 60000) this.loadHum(hum);
    const PAL = ["#26d4b7", "#ffc94d", "#4aa3ff", "#c77dff", "#2ee6a6", "#ff8a65", "#90caf9", "#f48fb1", "#a5d6a7", "#ffe082"];
    const W = 760, Ht = 250, padL = 52, padR = 92, padT = 10, x0 = padL, x1 = W - padR;
    const start = Date.now() - 7 * 864e5, span = 7 * 864e5;
    const X = (t) => x0 + (x1 - x0) * Math.max(0, Math.min(1, (t - start) / span));
    // Zoomed to the readings (5% steps) so the lines spread out; the warning zones are drawn where they fall.
    const all = hum.flatMap((h) => ((H && H.data[h.entity]) || []).map((p) => parseFloat(p.s)).filter((v) => isFinite(v)));
    let lo = all.length ? Math.floor((Math.min(...all) - 2) / 5) * 5 : 20, hi = all.length ? Math.ceil((Math.max(...all) + 2) / 5) * 5 : 60;
    lo = Math.max(0, lo); hi = Math.min(100, Math.max(hi, lo + 15));
    const Y = (v) => padT + Ht - Ht * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo);
    const series = hum.map((h, i) => {
      const pts = ((H && H.data[h.entity]) || []).map((p) => [p.lu * 1000, parseFloat(p.s)]).filter((p) => isFinite(p[1]));
      return { ...h, col: PAL[i % PAL.length], d: pts.map((p, j) => (j ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("") };
    });
    const days = []; for (let i = 0; i <= 7; i++) days.push(start + i * 864e5);
    const ticks = []; for (let v = lo; v <= hi; v += 5) ticks.push(v);
    const zone = (a, b, fill) => { const y1 = Y(Math.min(b, hi)), y2 = Y(Math.max(a, lo)); return y2 - y1 > 1 ? `<rect x="${x0}" y="${y1}" width="${x1 - x0}" height="${y2 - y1}" fill="${fill}"/>` : ""; };
    const lx = x1 + 6 + (padR - 10) / 2;
    const tag = (a, b, txt, sub, bg, fg) => { const y1 = Y(Math.min(b, hi)), y2 = Y(Math.max(a, lo)); if (y2 - y1 < 22) return "";
      const m = (y1 + y2) / 2; return `${bg ? `<rect x="${x1 + 6}" y="${y1 + 2}" width="${padR - 10}" height="${y2 - y1 - 4}" rx="6" fill="${bg}"/>` : ""}
        <text x="${lx}" y="${m - 1}" fill="${fg}">${txt}</text><text x="${lx}" y="${m + 12}" fill="${fg}" font-size="9.5" letter-spacing="1">${sub}</text>`; };
    return `<div class="card"><div class="h" style="font-size:17px;letter-spacing:4px">AMS humidity</div>
      <div class="hleg">${series.map((s) => `<span><i style="background:${s.col}"></i>${esc(s.name)}</span>`).join("")}</div>
      <svg viewBox="0 0 ${W} ${padT + Ht + 30}" style="width:100%;height:auto;display:block">
        ${zone(50, 100, "rgba(255,82,82,.16)")}${zone(40, 50, "rgba(255,183,77,.14)")}${zone(0, 40, "rgba(77,182,172,.05)")}
        ${ticks.map((v) => `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(255,255,255,.06)"/><text x="${x0 - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="#90a4ae">${v}%</text>`).join("")}
        <text x="14" y="${padT + Ht / 2}" transform="rotate(-90 14 ${padT + Ht / 2})" text-anchor="middle" font-size="11" letter-spacing="1.5" fill="#90a4ae">RELATIVE HUMIDITY</text>
        ${days.map((t) => `<text x="${X(t)}" y="${padT + Ht + 20}" text-anchor="middle" font-size="12" fill="#b0bec5">${new Date(t).toLocaleDateString([], { day: "numeric", month: "short" })}</text>`).join("")}
        ${series.map((s) => s.d ? `<path d="${s.d}" fill="none" stroke="${s.col}" stroke-width="2" stroke-linejoin="round"/>` : "").join("")}
        <g font-size="11" text-anchor="middle">
          ${tag(50, 100, "&gt; 50%", "TOO HUMID", "rgba(255,82,82,.18)", "#ff8a80")}
          ${tag(40, 50, "40 – 50%", "WARNING", "rgba(255,183,77,.18)", "#ffcc80")}
          ${tag(0, 40, "&lt; 40%", "GOOD", "", "#80cbc4")}
        </g>
      </svg>${H ? "" : `<div class="small muted">Loading the last 7 days…</div>`}</div>`;
  }
  loadHum(hum) {
    if (this._humBusy) return;
    this._humBusy = true;
    this._hass.callWS({ type: "history/history_during_period", start_time: new Date(Date.now() - 7 * 864e5).toISOString(), entity_ids: hum.map((h) => h.entity),
      minimal_response: true, no_attributes: true, significant_changes_only: false })
      .then((data) => { this._hum = { t: Date.now(), data }; this._sig = ""; this.draw(); })
      .catch((e) => { console.error("Print Deck humidity", e); this._hum = { t: Date.now(), data: {} }; })
      .finally(() => { this._humBusy = false; });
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
