/* Bambu Print Deck cards for Home Assistant.
 *
 *   type: custom:print-deck-printer   printer: p1s_01p00a000000000   name: P1S
 *       Live printer: animated hotend, bed, fans, spool and toolhead, progress ring, temps, AMS slots.
 *   type: custom:print-deck-stock     (entity: sensor.print_deck_filament_in_stock)
 *       Stock per colour (full rolls, part rolls, grams left), add/remove rolls, spool list, job log.
 *   type: custom:print-deck-usage     (entity: sensor.print_deck_filament_in_stock)
 *       Usage by colour per day / week / month / year in g or kg, trends, per printer split.
 *
 * Every value is clickable and opens Home Assistant's own history / more-info dialog.
 * No dependencies: plain custom elements, SVG and CSS.
 */
(() => {
  const VERSION = "0.6.1";
  const SUMMARY = "sensor.print_deck_filament_in_stock";
  // The summary sensor's id can carry an area prefix (sensor.office_bambu_print_deck_...), so find it by what it holds.
  const findSummary = (hass, cfg) => {
    if (cfg && cfg.entity) return cfg.entity;
    if (hass.states[SUMMARY]) return SUMMARY;
    const id = Object.keys(hass.states).find((k) => k.startsWith("sensor.") && k.endsWith("print_deck_filament_in_stock"))
      || Object.keys(hass.states).find((k) => { const a = hass.states[k].attributes; return a && a.colours && a.series && a.monthly; });
    return id || SUMMARY;
  };
  const PRINTING = ["running", "prepare", "slicing", "init"];

  // ------------------------------------------------------------------ shared helpers
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v, d = 0) => { const n = parseFloat(v); return isFinite(n) ? n : d; };
  const hex6 = (c) => "#" + String(c || "808080").replace("#", "").slice(0, 6);
  const isDark = (c) => { const h = hex6(c).slice(1); const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); return (r * 299 + g * 587 + b * 114) / 1000 < 90; };
  const grams = (g, unit) => unit === "kg" || (unit === "auto" && Math.abs(g) >= 1000) ? (g / 1000).toFixed(2) + " kg" : Math.round(g) + " g";
  const STATUS = { running: "Printing", pause: "Paused", finish: "Finished", failed: "Failed", idle: "Idle", prepare: "Preparing",
                   slicing: "Slicing", init: "Starting", offline: "Offline", unknown: "Unknown", unavailable: "Unavailable" };
  const statusText = (s) => STATUS[s] || String(s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  window.__printDeckStatus = statusText;
  const titleCase = (s) => String(s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  let COLOURS = null;  // "GFA01|000000FF" -> {name, code, type}
  const loadColours = () => {
    if (COLOURS) return Promise.resolve(COLOURS);
    const urls = ["/bambu_print_deck_static/bambu_colors.json", "/local/bambu/bambu_colors.json", "bambu_colors.json"];
    const tryUrl = (i) => i >= urls.length ? Promise.resolve({}) :
      fetch(urls[i]).then((r) => r.ok ? r.json() : Promise.reject()).catch(() => tryUrl(i + 1));
    return tryUrl(0).then((d) => {
      COLOURS = {};
      (d.colors || []).forEach((e) => { COLOURS[e.id + "|" + e.colors.map((c) => c.replace("#", "").toUpperCase()).join("/")] = e; });
      return COLOURS;
    });
  };
  window.__printDeckColours = () => loadColours();
  const colourName = (attrs) => {
    if (!attrs) return "";
    const cols = (attrs.cols && attrs.cols.length ? attrs.cols : [attrs.color]).map((c) => String(c || "").replace("#", "").toUpperCase()).map((c) => c.length === 6 ? c + "FF" : c);
    const hit = COLOURS && COLOURS[(attrs.filament_id || "") + "|" + cols.join("/")];
    if (hit) return hit.name;
    const legacy = window.BAMBU_COLORS && window.BAMBU_COLORS[(attrs.filament_id || "") + "|#" + cols.join("/#")];
    return legacy ? legacy[0] : "";
  };

  const BASE_CSS = `
    :host { --bf-accent: var(--pd-accent, #4db6ac); --bf-red: #ff5252; --bf-amber: #ffb74d; --bf-green: #81c784;
            --bf-muted: #90a4ae; --bf-line: rgba(255,255,255,.07); --bf-tile: rgba(255,255,255,.045); --bf-text: #eceff1;
            display: block; color: var(--bf-text); font-variant-numeric: tabular-nums; }
    ha-card { display: block; padding: 16px 18px; overflow: hidden; color: var(--bf-text); border-radius: var(--pd-radius, 22px);
              background: var(--pd-card-bg, linear-gradient(160deg, #15252a, #0b1316)); border: 1px solid rgba(255,255,255,.08);
              box-shadow: none; height: 100%; box-sizing: border-box; }
    .row { display: flex; align-items: center; gap: 10px; }
    .between { justify-content: space-between; }
    .wrap { flex-wrap: wrap; }
    .muted { color: var(--bf-muted); }
    .small { font-size: 12px; }
    .lab { color: var(--bf-muted); font-size: 11px; letter-spacing: 2px; text-transform: uppercase; }
    .big { font-size: 26px; font-weight: 700; line-height: 1; }
    .title { font-size: 13px; font-weight: 600; letter-spacing: 3px; text-transform: uppercase; color: #cfd8dc; }
    .pill { padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase;
            white-space: nowrap; border: 1px solid rgba(255,255,255,.18); color: var(--bf-muted); background: rgba(255,255,255,.04); }
    .pill.on { color: var(--bf-accent); border-color: var(--bf-accent); background: color-mix(in srgb, var(--bf-accent) 14%, transparent); }
    .pill.warn { color: var(--bf-amber); border-color: var(--bf-amber); background: color-mix(in srgb, var(--bf-amber) 14%, transparent); }
    .pill.bad { color: var(--bf-red); border-color: var(--bf-red); background: color-mix(in srgb, var(--bf-red) 14%, transparent); }
    .pill.ok { color: var(--bf-green); border-color: var(--bf-green); background: color-mix(in srgb, var(--bf-green) 14%, transparent); }
    [data-e] { cursor: pointer; }
    [data-e]:hover { filter: brightness(1.15); }
    .tile { background: var(--bf-tile); border: 1px solid var(--bf-line); border-radius: 14px; padding: 8px 10px; }
    .tabs { display: inline-flex; gap: 0; border: 1px solid var(--bf-line); border-radius: 10px; overflow: hidden; }
    .tab { border: 0; cursor: pointer; padding: 6px 12px; background: transparent; color: var(--bf-muted); font: inherit; font-size: 12px;
           letter-spacing: 1px; text-transform: uppercase; }
    .tab.sel { background: color-mix(in srgb, var(--bf-accent) 85%, #000); color: #fff; }
    button.mini { border: 1px solid var(--bf-line); cursor: pointer; width: 24px; height: 24px; border-radius: 7px; background: transparent; color: inherit; font-size: 15px; line-height: 1; }
    button.mini:hover:not([disabled]) { background: var(--bf-accent); color: #fff; }
    button[disabled] { opacity: .35; cursor: default; }
    .sw { width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgba(255,255,255,.35); flex: none; }
    .bar { height: 5px; border-radius: 3px; background: rgba(255,255,255,.07); overflow: hidden; }
    .bar > i { display: block; height: 100%; border-radius: 3px; transition: width .8s ease; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; font-weight: 500; color: var(--bf-muted); font-size: 11px; letter-spacing: 1.5px; text-transform: uppercase; padding: 6px; border-bottom: 1px solid var(--bf-line); }
    td { padding: 8px 6px; border-bottom: 1px solid var(--bf-line); vertical-align: middle; }
    td.n, th.n { text-align: right; }
    input, select { font: inherit; color: inherit; background: rgba(0,0,0,.25); border: 1px solid var(--bf-line); border-radius: 8px; padding: 6px 8px; }
    select option { background: #10191c; }
    .btn { border: 1px solid color-mix(in srgb, var(--bf-accent) 60%, transparent); cursor: pointer; padding: 7px 14px; border-radius: 10px;
           background: color-mix(in srgb, var(--bf-accent) 22%, transparent); color: var(--bf-text); font: inherit; font-weight: 600; font-size: 13px; }
    .btn:hover { background: color-mix(in srgb, var(--bf-accent) 40%, transparent); }
    .btn.ghost { background: transparent; border-color: var(--bf-line); }
    .empty { padding: 24px; text-align: center; color: var(--bf-muted); }
    @keyframes bf-spin { to { transform: rotate(360deg); } }
    @keyframes bf-rise { from { transform: scaleY(0); } to { transform: scaleY(1); } }
    .chart rect.b { transform-box: fill-box; transform-origin: bottom; }
    @keyframes bf-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
    @keyframes bf-glow { 0%,100% { box-shadow: 0 0 10px rgba(255,23,68,.35); } 50% { box-shadow: 0 0 18px rgba(255,23,68,.7); } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `;

  // Patch the live DOM to match new markup instead of replacing it: nothing flickers, animations keep running,
  // images don't reload and the layout never jumps.
  const morph = (a, b) => {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeType !== 1) return;
    if (a.hasAttribute("data-keep")) return;
    for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of [...b.attributes]) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    if ((a.tagName === "INPUT" || a.tagName === "SELECT") && a.getRootNode().activeElement === a) return;
    morphKids(a, b);
  };
  // Children are patched in order, except kept elements (a mounted camera or card): those are matched by key
  // and moved, never patched into something else. Without this, a row appearing or disappearing above a camera
  // (an alert, say) shifts everything by one and leaves the camera stranded in the wrong place.
  const keyOf = (n) => n && n.nodeType === 1 && n.hasAttribute("data-keep")
    ? (n.getAttribute("data-keep") || n.getAttribute("data-camid") || n.getAttribute("data-card") || "keep") : null;
  const morphKids = (a, b) => {
    const kept = new Map();
    for (const n of a.childNodes) { const k = keyOf(n); if (k) kept.set(k, n); }
    let cur = a.firstChild;
    for (const nb of [...b.childNodes]) {
      const k = keyOf(nb);
      if (k) {
        const old = kept.get(k);
        if (old) { kept.delete(k); if (old !== cur) a.insertBefore(old, cur); else cur = cur.nextSibling; }
        else a.insertBefore(nb, cur);
        continue;
      }
      while (cur && keyOf(cur) && ![...b.childNodes].some((x) => keyOf(x) === keyOf(cur))) { const dead = cur; cur = cur.nextSibling; dead.remove(); }
      if (cur && keyOf(cur)) { a.insertBefore(nb, cur); continue; }       // never turn a kept element into something else
      if (cur) { const next = cur.nextSibling; morph(cur, nb); cur = next; }
      else a.appendChild(nb);
    }
    while (cur) { const next = cur.nextSibling; cur.remove(); cur = next; }
  };
  window.__printDeckMorph = morph;
  window.__printDeckMorphKids = morphKids;
  window.__printDeckColourName = (a) => colourName(a);

  class Base extends HTMLElement {
    constructor() { super(); this.attachShadow({ mode: "open" }); this._sig = ""; this.ui = {}; }
    setConfig(c) { this.config = c || {}; this._sig = ""; }
    set hass(h) {
      this._hass = h;
      if (this._cam) this._cam.hass = h;
      const sig = this.signature();
      if (sig !== this._sig) { this._sig = sig; this.paint(); }
    }
    get hass() { return this._hass; }
    st(id) { return this._hass && this._hass.states[id]; }
    val(id, d = "") { const s = this.st(id); return s ? s.state : d; }
    attr(id, a, d) { const s = this.st(id); return s && s.attributes[a] !== undefined ? s.attributes[a] : d; }
    paint() {
      if (!this._hass) return;
      const css = BASE_CSS + (this.css ? this.css() : "");
      const root = this.shadowRoot.querySelector("ha-card");
      if (!root || this._css !== css) {
        this._css = css;
        this.shadowRoot.innerHTML = `<style>${css}</style><ha-card>${this.render()}</ha-card>`;
        const r = this.shadowRoot.querySelector("ha-card");
        r.addEventListener("click", (ev) => this.onClick(ev));
        r.addEventListener("change", (ev) => this.onChange && this.onChange(ev));
        this.afterPaint && this.afterPaint();
        return;
      }
      const t = document.createElement("template");
      t.innerHTML = `<ha-card>${this.render()}</ha-card>`;
      const fresh = t.content.firstElementChild;
      morphKids(root, fresh);
      this.afterPaint && this.afterPaint();
    }
    rerender() { this._sig = ""; this.hass = this._hass; }
    onClick(ev) {
      const a = ev.composedPath().find((n) => n.dataset && (n.dataset.act || n.dataset.e));
      if (!a) return;
      ev.stopPropagation();          // the page around this card must not handle it a second time
      if (a.dataset.act) { this.act(a.dataset.act, a.dataset, ev); return; }
      const e = new Event("hass-more-info", { bubbles: true, composed: true });
      e.detail = { entityId: a.dataset.e };
      this.dispatchEvent(e);
    }
    act() {}
    call(domain, service, data) { return this._hass.callService(domain, service, data); }
    getCardSize() { return 6; }
  }

  const RF_ICON = "<svg width='14' height='14' viewBox='0 0 24 24'><path fill='currentColor' d='M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z'/></svg>";
  // ================================================================== PRINTER
  class PrinterCard extends Base {
    setConfig(c) {
      if (!c || !c.printer) throw new Error("Set printer: the ha-bambulab entity prefix, e.g. p1s_01p00a000000000");
      super.setConfig(c);
      loadColours().then(() => this.rerender());
    }
    e(k, dom = "sensor") { return `${dom}.${this.config.printer}_${k}`; }
    trays() {
      const p = `sensor.${this.config.printer}_`;
      const out = [];
      Object.keys(this._hass.states).forEach((id) => {
        const m = id.startsWith(p) && id.slice(p.length).match(/^ams_(\d+)_tray_(\d+)$/);
        if (m) out.push({ id, ams: +m[1], slot: +m[2] });
      });
      out.sort((a, b) => a.ams - b.ams || a.slot - b.slot);
      const ext = this.e("externalspool_external_spool");
      const es = this.st(ext);
      if (es && !es.attributes.empty && !["?", "unknown", "unavailable", "Empty", "empty"].includes(es.state)) out.push({ id: ext, ams: 0, slot: 0, ext: true });
      return out;
    }
    signature() {
      if (!this._hass) return "";
      const ids = ["print_status", "print_progress", "remaining_time", "end_time", "current_layer", "total_layer_count", "task_name",
        "nozzle_temperature", "nozzle_target_temperature", "bed_temperature", "bed_target_temperature", "chamber_temperature",
        "cooling_fan_speed", "aux_fan_speed", "chamber_fan_speed", "active_tray", "gcode_file_downloaded"].map((k) => this.e(k));
      ids.push(this.e("online", "binary_sensor"), this.e("hms_errors", "binary_sensor"), this.e("door", "binary_sensor"), this.e("cover_image", "image"));
      const cam = this.st(this.e("camera", "camera"));
      const tr = this.trays().map((t) => { const s = this.st(t.id); return s ? s.state + JSON.stringify([s.attributes.color, s.attributes.remain, s.attributes.active, s.attributes.empty]) : ""; });
      const hum = [1, 2, 3, 4].map((n) => this.val(this.e(`ams_${n}_humidity`)) + this.val(this.e(`ams_${n}_drying`, "binary_sensor")));
      return ids.map((i) => this.val(i)).join("|") + tr.join("|") + hum.join("|") + (COLOURS ? "c" : "");
    }
    css() {
      return `
        ha-card { padding: 16px 16px 14px; }
        .hd { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
        .nm { font-size: 22px; font-weight: 700; letter-spacing: .5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .nmw { display: flex; align-items: center; gap: 4px; min-width: 0; }
        .pen { flex: none; width: 24px; height: 24px; border-radius: 50%; border: 0; background: transparent; color: #607d8b; cursor: pointer;
               display: grid; place-items: center; padding: 0; opacity: .7; }
        .pen:hover { color: var(--bf-accent); opacity: 1; background: rgba(77,182,172,.12); }
        .nmx { display: flex; align-items: center; gap: 4px; min-width: 0; flex: 1; }
        .nmx input { min-width: 0; flex: 1; font: 700 17px/1.2 inherit; color: inherit; background: rgba(0,0,0,.35);
                     border: 1px solid rgba(77,182,172,.5); border-radius: 8px; padding: 3px 7px; }
        .nmx button { flex: none; width: 26px; height: 26px; border-radius: 8px; border: 1px solid rgba(255,255,255,.12); background: transparent;
                      color: #b0bec5; cursor: pointer; padding: 0; font-size: 14px; }
        .nmx button.ok { color: var(--bf-accent); border-color: rgba(77,182,172,.5); }
        .nmerr { color: var(--bf-red); font-size: 11px; margin-top: 4px; }
        .job { display: flex; gap: 10px; align-items: center; margin-top: 12px; min-height: 46px; }
        .thumb { width: 56px; height: 56px; border-radius: 14px; flex: none; background: rgba(0,0,0,.35) center / contain no-repeat;
                 border: 1px solid rgba(255,255,255,.08); display: grid; place-items: center; color: #455a64; }
        .jt { min-width: 0; }
        .jt b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 14.5px; line-height: 1.25; word-break: break-word; }
        .jt span { display: block; font-size: 12.5px; color: var(--bf-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .prog { display: flex; align-items: center; gap: 12px; margin-top: 14px; }
        .pct { font-size: 44px; font-weight: 700; line-height: 1; letter-spacing: -1px; }
        .pct small { font-size: 18px; color: var(--bf-muted); margin-left: 1px; }
        .vr { width: 1px; align-self: stretch; background: rgba(255,255,255,.12); }
        .fin b { font-size: 22px; display: block; margin-top: 2px; }
        .fin .ok { color: var(--bf-green); } .fin .bad { color: var(--bf-red); }
        .fin span { font-size: 12px; color: var(--bf-muted); }
        .pbar { height: 8px; border-radius: 4px; background: rgba(255,255,255,.07); margin-top: 12px; overflow: hidden; }
        .pbar i { display: block; height: 100%; border-radius: 4px; background: var(--c, var(--bf-accent)); box-shadow: 0 0 12px var(--c, var(--bf-accent)); transition: width 1s ease; }
        .mid { display: grid; grid-template-columns: 74px 1fr; gap: 10px; align-items: center; margin-top: 14px; }
        svg.machine { width: 74px; height: auto; display: block; }
        .temps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
        .temps > div { border-left: 1px solid rgba(255,255,255,.08); padding-left: 7px; min-width: 0; }
        .temps > div:first-child { border-left: 0; padding-left: 0; }
        .temps .lab { font-size: 9px; letter-spacing: 1.5px; }
        .temps b { font-size: 17px; display: block; margin-top: 2px; }
        .temps b.hot { color: #ff8a65; } .temps b.heat { color: var(--bf-amber); }
        .alert { margin-top: 10px; padding: 7px 10px; border-radius: 12px; font-size: 12px; line-height: 1.3;
                 background: rgba(255,82,82,.12); border: 1px solid rgba(255,82,82,.45); color: #ff8a80; }
        .alert.amber { background: rgba(255,183,77,.1); border-color: rgba(255,183,77,.45); color: var(--bf-amber); }
        .cam { margin-top: 12px; border-radius: 14px; overflow: hidden; aspect-ratio: 16 / 9; background: #000;
               border: 1px solid rgba(255,255,255,.08); --ha-card-border-radius: 0; --ha-card-border-width: 0; }
        .fil { margin-top: 14px; }
        .amsh { display: flex; justify-content: space-between; align-items: center; padding: 7px 10px; margin: 8px 0 4px;
                border-radius: 12px; background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.06); }
        .amsh b { font-size: 13px; letter-spacing: 1.5px; }
        .rh { font-size: 11px; padding: 2px 8px; border-radius: 8px; background: rgba(0,0,0,.3); }
        .rh.ok { color: var(--bf-accent); } .rh.warn { color: var(--bf-amber); } .rh.bad { color: var(--bf-red); }
        .slot { display: grid; grid-template-columns: 20px 1fr 34px 20px; gap: 7px; align-items: center; padding: 7px 4px;
                border-top: 1px solid rgba(255,255,255,.045); border-radius: 12px; }
        .slot:first-of-type { border-top: 0; }
        .slot.use { padding: 7px 8px; margin: 4px -4px; border: 1px solid rgba(255,23,68,.75); background: rgba(255,23,68,.10);
                    animation: bf-glow 2s ease-in-out infinite; }
        .dot { width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgba(255,255,255,.35); }
        .slot.use .dot { box-shadow: 0 0 0 2px #0b1316, 0 0 0 4px #ff1744, 0 0 10px 2px rgba(255,23,68,.6); }
        .dot.none { border: 2px dashed #455a64; background: transparent; box-sizing: border-box; }
        .sl { min-width: 0; }
        .sl .t { font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .sl .t em { font-style: normal; color: #ff5252; font-size: 9px; font-weight: 800; letter-spacing: 1px; border: 1px solid #ff5252;
                    border-radius: 5px; padding: 0 4px; margin-left: 4px; vertical-align: 1px; }
        .sl .bar { margin-top: 6px; height: 5px; }
        .pc { text-align: right; font-weight: 600; font-size: 14px; }
        .rf { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; color: #78909c;
              border: 1px solid transparent; background: transparent; padding: 0; }
        .rf:hover { color: var(--bf-accent); border-color: rgba(77,182,172,.4); }
        .rf.busy { color: var(--bf-accent); animation: bf-spin 1s linear infinite; cursor: default; }
        .rf.off { opacity: .25; cursor: not-allowed; }
        @keyframes bf-spin { to { transform: rotate(360deg); } }
        .pc.tap { cursor: pointer; } .pc.own { color: #b39ddb !important; }
        .sl .note { font-size: 10.5px; margin-top: 3px; color: #90a4ae; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .sl .note.res { color: var(--bf-accent); }
        .fix { margin: 2px 0 8px 29px; padding: 8px; border-radius: 10px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.07); font-size: 11.5px; }
        .fix .row { gap: 6px; margin-top: 6px; flex-wrap: wrap; }
        .fix input { width: 64px; background: rgba(0,0,0,.3); color: inherit; border: 1px solid rgba(255,255,255,.15); border-radius: 7px; padding: 3px 6px; font: inherit; }
        .fix button { background: rgba(77,182,172,.15); color: var(--bf-accent); border: 1px solid rgba(77,182,172,.4); border-radius: 7px; padding: 3px 8px; font: inherit; cursor: pointer; }
        .fix button.q { background: transparent; color: #90a4ae; border-color: rgba(255,255,255,.12); }
        .spin { animation: bf-spin var(--sp, 1s) linear infinite; transform-box: fill-box; transform-origin: center; }
        .pulse { animation: bf-pulse 1.2s ease-in-out infinite; }
        .moving .head { animation: bf-move 3.2s ease-in-out infinite; }
        @keyframes bf-move { 0%,100% { transform: translate(-34px, 0); } 25% { transform: translate(18px, -2px); } 50% { transform: translate(34px, 0); } 75% { transform: translate(-10px, -2px); } }
      `;
    }
    render() {
      const P = (k) => this.e(k);
      const status = this.val(P("print_status"), "unknown");
      const online = this.val(this.e("online", "binary_sensor"), "on") !== "off" && !["offline", "unavailable"].includes(status);
      const printing = PRINTING.includes(status);
      const paused = status === "pause";
      const active = printing || paused;
      const prog = Math.max(0, Math.min(100, num(this.val(P("print_progress")))));
      const noz = num(this.val(P("nozzle_temperature"))), nozT = num(this.val(P("nozzle_target_temperature")));
      const bed = num(this.val(P("bed_temperature"))), bedT = num(this.val(P("bed_target_temperature")));
      const chS = this.val(P("chamber_temperature"), "");
      const act = this.st(P("active_tray"));
      const aa = act ? act.attributes : {};
      const actCol = aa.color ? hex6(aa.color) : "#607d8b";
      const heatingN = nozT > 0 && noz < nozT - 3, heatingB = bedT > 0 && bed < bedT - 2;
      const pill = !online ? ["", "Offline"] : paused ? ["warn", "Paused"] : printing ? ["on", statusText(status)] :
        status === "finish" ? ["ok", "Finished"] : status === "failed" ? ["bad", "Failed"] : ["", status === "idle" ? "Ready" : statusText(status)];
      const pcol = paused ? "var(--bf-amber)" : status === "failed" ? "var(--bf-red)" : status === "finish" ? "var(--bf-green)" : "var(--bf-accent)";
      const hrs = num(this.val(P("remaining_time")));
      const left = hrs > 0 ? (hrs >= 1 ? Math.floor(hrs) + "h " : "") + Math.round((hrs % 1) * 60) + "m left" : "";
      const end = this.val(P("end_time"));
      let endTxt = "–";
      if (end && !["unknown", "unavailable"].includes(end)) {
        const d = new Date(end);
        endTxt = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        if (d.toDateString() !== new Date().toDateString()) endTxt = d.toLocaleDateString([], { weekday: "short" }) + " " + endTxt;
      }
      const task = this.val(P("task_name"));
      const job = task && !["unknown", "unavailable", ""].includes(task) ? task.replace(/_/g, " ") : "";
      const img = this.st(this.e("cover_image", "image"));
      const dl = this.val(P("gcode_file_downloaded"));
      const pic = img && img.attributes.entity_picture && !["unavailable", "unknown"].includes(img.state) && !["off", "False", "unknown", "unavailable", ""].includes(dl) ? img.attributes.entity_picture : "";
      const fil = act && act.state && !["unknown", "unavailable", "none", "?", "Empty"].includes(act.state)
        ? ((act.state || "").replace("Bambu ", "") + (colourName(aa) ? " · " + colourName(aa) : "")) : "";
      // The last print Print Deck logged for this printer: when it ended and what it printed with.
      const SUM = this.st(findSummary(this._hass, {}));
      const lastJob = SUM && this.config.name ? (SUM.attributes.jobs || []).find((j) => j.printer === this.config.name) : null;
      const ciAll = (SUM && SUM.attributes.colour_info) || {};
      const lastCol = lastJob && Object.keys(lastJob.by_colour || {})[0];
      const lastFil = lastCol && ciAll[lastCol] ? `${(ciAll[lastCol].material || "").replace("Bambu ", "")} · ${ciAll[lastCol].colour || ""}` : "";
      const endIso = lastJob && lastJob.task && job && lastJob.task.replace(/_/g, " ") === job ? lastJob.end : null;
      const doneAt = endIso ? new Date(endIso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "–";
      const hms = this.val(this.e("hms_errors", "binary_sensor")) === "on";
      const door = this.val(this.e("door", "binary_sensor")) === "on";
      const tC = (v, t, heating, hot) => `<b class="${heating ? "heat" : hot ? "hot" : ""}">${Math.round(v)}°</b>`;
      let progHtml;
      if (active) {
        progHtml = `<div class="prog"><div class="pct" data-e="${P("print_progress")}">${Math.round(prog)}<small>%</small></div><div class="vr"></div>
            <div class="fin" data-e="${P("end_time")}"><div class="lab">${paused ? "Paused" : "Finish at"}</div><b>${endTxt}</b><span>${left || "&nbsp;"}</span></div></div>
          <div class="pbar" style="--c:${pcol}" data-e="${P("current_layer")}"><i style="width:${prog}%"></i></div>`;
      } else if (status === "finish" || status === "failed") {
        progHtml = `<div class="prog"><div class="pct">${status === "finish" ? 100 : Math.round(prog)}<small>%</small></div><div class="vr"></div>
            <div class="fin" data-e="${P("print_status")}"><div class="lab">${status === "finish" ? "Finished at" : "Stopped at"}</div><b>${doneAt}</b><span class="${status === "finish" ? "ok" : "bad"}">${status === "finish" ? "✓ Complete" : "✕ Failed"}</span></div></div>
          <div class="pbar" style="--c:${pcol}"><i style="width:${status === "finish" ? 100 : prog}%"></i></div>`;
      } else {
        progHtml = `<div class="prog"><div class="pct" style="font-size:28px">${online ? "Ready" : "Offline"}</div><div class="vr"></div>
            <div class="fin"><div class="lab">${online ? "Waiting" : "Check power"}</div><span>${online ? "No active job" : "and network"}</span></div></div>
          <div class="pbar"><i style="width:0"></i></div>`;
      }
      return `
        <div class="hd">${this.nameHtml()}
          <span class="pill ${pill[0]}" data-e="${P("print_status")}">${esc(pill[1])}</span></div>
        ${(this.ui || {}).nmerr ? `<div class="nmerr">${esc(this.ui.nmerr)}</div>` : ""}
        <div class="job">
          <div class="thumb" data-e="${this.e("cover_image", "image")}" style="${pic ? `background-image:url('${pic}')` : ""}">${pic ? "" : "<svg width='20' height='20' viewBox='0 0 24 24'><path fill='currentColor' d='M19 6h-1V2H6v4H5a3 3 0 0 0-3 3v6h4v7h12v-7h4V9a3 3 0 0 0-3-3M8 4h8v2H8zm8 16H8v-5h8z'/></svg>"}</div>
          <div class="jt" data-e="${P("task_name")}"><b title="${esc(job)}">${esc(job || (online ? "No job yet" : "Offline"))}</b><span>${esc(fil || lastFil || (active ? "" : job ? "Last job" : ""))}</span></div>
        </div>
        ${progHtml}
        <div class="mid">
          ${this.machine({ printing: printing && !paused, prog: active ? prog : status === "finish" ? 100 : 0, noz, nozT, bed, bedT, actCol, heatingN, heatingB,
                           fan: num(this.val(P("cooling_fan_speed"))), aux: num(this.val(P("aux_fan_speed"))), chamber: num(this.val(P("chamber_fan_speed"))) })}
          <div class="temps">
            <div data-e="${P("nozzle_temperature")}"><div class="lab">Nozzle</div>${tC(noz, nozT, heatingN, noz > 60)}</div>
            <div data-e="${P("bed_temperature")}"><div class="lab">Bed</div>${tC(bed, bedT, heatingB, bed > 40)}</div>
            <div data-e="${P("chamber_temperature")}"><div class="lab">Chamber</div><b>${chS && !["unknown", "unavailable"].includes(chS) ? Math.round(num(chS)) + "°" : "–"}</b></div>
          </div>
        </div>
        ${hms ? `<div class="alert" data-e="${this.e("hms_errors", "binary_sensor")}">⚠ ${esc(this.attr(this.e("hms_errors", "binary_sensor"), "1-Error", "The printer reports a problem"))}</div>` : ""}
        ${door ? `<div class="alert amber" data-e="${this.e("door", "binary_sensor")}">${active ? "Door open while printing" : "Door open"}</div>` : ""}
        ${this.camHtml()}
        ${this.amsHtml(printing)}`;
    }
    camHtml() {
      if (this.config.camera === false) return "";
      const id = this.e("camera", "camera");
      if (!this.st(id)) return "";
      return `<div class="cam" data-keep data-camid="${id}"></div>`;
    }
    // The camera is Home Assistant's own picture card (live stream where the printer has one), mounted once.
    async afterPaint() {
      this.wireName();
      const box = this.shadowRoot.querySelector(".cam[data-camid]");
      if (!box || box.firstElementChild || this._camBusy) return;
      this._camBusy = true;
      try {
        const id = box.dataset.camid;
        const st = this.st(id);
        const helpers = await window.loadCardHelpers();
        const el = helpers.createCardElement({ type: "picture-entity", entity: id, show_name: false, show_state: false,
          camera_view: st && (st.attributes.supported_features & 2) ? "live" : "auto", aspect_ratio: "16:9" });
        el.hass = this._hass;
        box.appendChild(el);
        this._cam = el;
      } catch (e) { /* no camera */ } finally { this._camBusy = false; }
    }
    machine(m) {
      const nozGlow = m.noz > 60 ? Math.min(1, (m.noz - 40) / 220) : 0;
      const bedGlow = m.bed > 35 ? Math.min(1, (m.bed - 25) / 80) : 0;
      const fanSp = (p) => p > 0 ? Math.max(0.25, 1.6 - p / 70) + "s" : null;
      const id = this.config.printer;
      const fanG = (x, y, r, p) => `<g><circle cx="${x}" cy="${y}" r="${r + 2}" fill="rgba(127,127,127,.15)"/>
        <g class="${p > 0 ? "spin" : ""}" style="--sp:${fanSp(p)}">${[0, 72, 144, 216, 288].map((a) => `<path d="M${x} ${y} q ${r * 0.9} ${-r * 0.2} ${r * 0.35} ${-r}" fill="${p > 0 ? "#4db6ac" : "#607d8b"}" transform="rotate(${a} ${x} ${y})" opacity=".9"/>`).join("")}
        <circle cx="${x}" cy="${y}" r="${r * 0.22}" fill="#cfd8dc"/></g></g>`;
      const h = Math.max(0, Math.min(1, m.prog / 100));
      return `
        <svg class="machine ${m.printing ? "moving" : ""}" viewBox="0 0 220 190" aria-label="printer" data-e="${this.e("nozzle_temperature")}">
          <defs>
            <radialGradient id="ng-${id}"><stop offset="0" stop-color="#ffb347" stop-opacity="${nozGlow}"/><stop offset="1" stop-color="#ff4500" stop-opacity="0"/></radialGradient>
            <linearGradient id="bg-${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ff5a2a" stop-opacity="${bedGlow}"/><stop offset="1" stop-color="#ff5a2a" stop-opacity="0"/></linearGradient>
          </defs>
          <rect x="8" y="8" width="204" height="174" rx="16" fill="rgba(255,255,255,.04)" stroke="rgba(255,255,255,.22)" stroke-width="3"/>
          <rect x="18" y="30" width="184" height="6" rx="3" fill="rgba(255,255,255,.25)"/>
          <g transform="translate(176 22)"><g class="${m.printing ? "spin" : ""}" style="--sp:4s">
            <circle r="14" fill="${m.actCol}" stroke="rgba(0,0,0,.35)" stroke-width="2"/><circle r="5" fill="#222" stroke="#999" stroke-width="2"/>
            <rect x="-1.5" y="-13" width="3" height="7" fill="rgba(255,255,255,.4)"/></g></g>
          <g class="head"><g transform="translate(110 33)">
            <circle cx="0" cy="40" r="30" fill="url(#ng-${id})" class="${m.heatingN ? "pulse" : ""}"/>
            <rect x="-24" y="0" width="48" height="34" rx="7" fill="#37474f" stroke="#78909c" stroke-width="2"/>
            <rect x="-8" y="34" width="16" height="9" fill="${m.noz > 60 ? "#ff7a45" : "#9aa0a6"}" class="${m.heatingN ? "pulse" : ""}"/>
            <path d="M-6 43 L6 43 L0 52 Z" fill="${m.noz > 150 ? "#ffcc33" : "#c0c4c9"}"/>
            ${fanG(0, 17, 11, m.fan)}
          </g></g>
          <rect x="26" y="${152 - 34}" width="168" height="36" fill="url(#bg-${id})" class="${m.heatingB ? "pulse" : ""}"/>
          <rect x="26" y="152" width="168" height="10" rx="4" fill="${m.bed > 40 ? "#c4573a" : "#546e7a"}" class="${m.heatingB ? "pulse" : ""}"/>
          <rect x="82" y="${152 - 52 * h}" width="56" height="${52 * h}" rx="4" fill="${m.actCol}" opacity=".95" style="transition:all .8s"/>
          ${fanG(190, 98, 10, m.aux)}
          ${fanG(30, 98, 9, m.chamber)}
        </svg>`;
    }
    amsHtml(printing) {
      const trays = this.trays();
      if (!trays.length) return "";
      const groups = {};
      trays.forEach((t) => (groups[t.ext ? "ext" : t.ams] = groups[t.ext ? "ext" : t.ams] || []).push(t));
      return `<div class="fil"><div class="lab">Filament</div>${Object.keys(groups).map((g) => {
        const hum = g === "ext" ? null : this.st(this.e(`ams_${g}_humidity`));
        const rh = hum ? num(hum.state, -1) : -1;
        const drying = g !== "ext" && this.val(this.e(`ams_${g}_drying`, "binary_sensor")) === "on";
        const rhCls = rh >= 50 ? "bad" : rh >= 40 ? "warn" : "ok";
        return `<div class="amsh"><b>${g === "ext" ? "EXTERNAL" : "AMS " + g}</b>
            <span class="row" style="gap:6px">${drying ? `<span class="rh ok" data-e="${this.e(`ams_${g}_remaining_drying_time`)}">Drying</span>` : ""}
            ${rh >= 0 ? `<span class="rh ${rhCls}" data-e="${hum.entity_id}">💧 ${Math.round(rh)}%</span>` : ""}</span></div>
          ${groups[g].map((t) => this.slotHtml(t)).join("")}`;
      }).join("")}</div>`;
    }
    // Re-read button: asks the AMS to read the spool's RFID tag again. Not on the spool feeding a print.
    rfHtml(t, use) {
      if (t.ext) return "<span></span>";
      const printing = ["running", "pause", "prepare", "init", "slicing"].includes(this.val(this.e("print_status"), ""));
      const busy = ((this._rf || {})[t.id] || {}).until > Date.now();
      if (use && printing) return `<span class="rf off" title="Can't re-read the spool that's printing">${RF_ICON}</span>`;
      return `<button class="rf ${busy ? "busy" : ""}" data-act="rfid" data-id="${t.id}" title="${busy ? "Reading the tag…" : "Re-read the RFID tag"}">${RF_ICON}</button>`;
    }
    printerName() { return (this.ui || {}).newName || this.config.name || this.config.printer.split("_")[0].toUpperCase(); }
    // Name with a pencil; the pencil turns it into a box (Enter or ✓ saves, Esc or ✕ cancels).
    nameHtml() {
      if (!(this.ui || {}).nmedit) return `<div class="nmw"><div class="nm">${esc(this.printerName())}</div>
        <button class="pen" data-act="nmedit" title="Rename this printer"><svg width="14" height="14" viewBox="0 0 24 24"><path fill="currentColor" d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z"/></svg></button></div>`;
      return `<div class="nmx"><input id="nmin" maxlength="40" value="${esc(this.printerName())}"><button class="ok" data-act="nmsave" title="Save">✓</button><button data-act="nmcancel" title="Cancel">✕</button></div>`;
    }
    wireName() {
      const i = this.shadowRoot.getElementById("nmin");
      if (i && !i._wired) {
        i._wired = true; i.focus(); i.select();
        i.addEventListener("keydown", (ev) => { if (ev.key === "Enter") this.act("nmsave", {}); if (ev.key === "Escape") this.act("nmcancel", {}); });
      }
    }
    rename() {
      const i = this.shadowRoot.getElementById("nmin");
      const name = i ? i.value.trim() : "";
      if (!name || name === this.printerName()) { this.ui.nmedit = false; this.rerender(); return; }
      this._hass.callWS({ type: "bambu_print_deck/rename", printer: this.config.printer, name }).then(() => {
        this.ui.newName = name; this.ui.nmedit = false; this.ui.nmerr = ""; this.rerender();
        this.dispatchEvent(new CustomEvent("print-deck-renamed", { bubbles: true, composed: true, detail: { printer: this.config.printer, name } }));
      }).catch((e) => { this.ui.nmerr = e && e.code === "name_taken" ? "Another printer already has that name" : e && e.code === "unauthorized" ? "Only an admin can rename printers" : "Couldn't save the name"; this.rerender(); });
    }
    // Print Deck's own record of the spool in this tray (by RFID), if it has one.
    deckSpool(a) {
      const S = this.st(findSummary(this._hass, {}));
      const id = a && a.tray_uuid && /[^0]/.test(a.tray_uuid) ? a.tray_uuid : null;
      return id && S ? (S.attributes.spools || []).find((x) => x.id === id) : null;
    }
    act(a, d) {
      this.ui = this.ui || {};
      if (a === "nmedit") { this.ui.nmedit = true; this.ui.nmerr = ""; this.rerender(); return; }
      if (a === "nmcancel") { this.ui.nmedit = false; this.ui.nmerr = ""; this.rerender(); return; }
      if (a === "nmsave") { this.rename(); return; }
      if (a === "fix") { this.ui.fix = this.ui.fix === d.id ? "" : d.id; this.rerender(); return; }
      if (a === "fixset") {
        const g = d.g !== undefined ? +d.g : +((this.shadowRoot.getElementById("fixg") || {}).value || NaN);
        if (!(g >= 0)) return;
        this.call("bambu_print_deck", "adjust_spool", { spool_id: d.id, remain_g: g }).catch((e) => console.error(e));
        this.ui.fix = ""; this.rerender(); return;
      }
      if (a !== "rfid" || ((this._rf || {})[d.id] || {}).until > Date.now()) return;
      const before = num((this.st(d.id) || { attributes: {} }).attributes.remain, -1);
      this._rf = { ...(this._rf || {}), [d.id]: { until: Date.now() + 20000 } };
      this._rfres = { ...(this._rfres || {}) }; delete this._rfres[d.id];
      const done = (text) => { this._rf[d.id] = {}; this._rfres[d.id] = { text, until: Date.now() + 30000 }; this.rerender();
        setTimeout(() => this.rerender(), 30500); };
      this.call("bambu_lab", "read_rfid", { entity_id: d.id }).then(() => setTimeout(() => {
        const s = this.st(d.id), now = s ? num(s.attributes.remain, -1) : -1;
        done(now < 0 ? "Re-read: no reading from the AMS" : now === before ? `Re-read: printer still says ${now}%` : `Re-read: now ${now}% (was ${before < 0 ? "?" : before + "%"})`);
      }, 20000)).catch((e) => { console.error(e); done("Re-read failed: the printer didn't accept it"); });
      this.rerender();
    }
    fixHtml(ds) {
      const w = Math.round(ds.weight_g || 1000);
      return `<div class="fix"><b>What's left on this spool?</b>
        <div class="row"><button data-act="fixset" data-id="${esc(ds.id)}" data-g="${w}">New · ${w} g</button>
          <input id="fixg" type="number" min="0" max="${w}" step="10" placeholder="grams"><button data-act="fixset" data-id="${esc(ds.id)}">Set</button>
          <button class="q" data-act="fix" data-id="${esc(ds.id)}">Cancel</button></div>
        <div class="muted" style="margin-top:6px">Weigh it and take off the empty spool if you want it exact. Print Deck counts down from here.</div></div>`;
    }
    slotHtml(t) {
      const s = this.st(t.id);
      const a = s ? s.attributes : {};
      if (!s || a.empty || ["unknown", "unavailable", "Empty", "empty"].includes(s.state)) {
        return `<div class="slot" data-e="${t.id}"><div class="dot none"></div><div class="sl"><div class="t muted">Empty · slot ${t.slot || "ext"}</div></div><div class="pc"></div>${this.rfHtml(t, false)}</div>`;
      }
      const col = hex6(a.color);
      const ds = this.deckSpool(a);
      const own = !!(ds && ds.own);
      const rem = own ? num(ds.remain_pct, -1) : num(a.remain, -1);
      const use = !!a.active;
      const cname = colourName(a);
      const unknown = !a.name || a.name === "?";
      const mat = unknown ? "Unknown spool (no RFID)" : a.name.replace("Bambu ", "");
      const rc = rem < 0 ? "#607d8b" : rem < 15 ? "var(--bf-red)" : rem < 30 ? "var(--bf-amber)" : "var(--bf-accent)";
      const res = (this._rfres || {})[t.id];
      const note = res && res.until > Date.now() ? `<div class="note res">${esc(res.text)}</div>`
        : own ? `<div class="note">${ds.own_assumed ? "Print Deck count · from full" : "Print Deck count · your figure"}</div>` : "";
      return `<div class="slot ${use ? "use" : ""}" data-e="${t.id}" title="${esc(mat + (cname ? " · " + cname : ""))}">
        <div class="dot" style="background:${col}"></div>
        <div class="sl"><div class="t">${esc(mat)}${cname ? " · " + esc(cname) : ""}${use ? "<em>IN USE</em>" : ""}</div>
          <div class="bar"><i style="width:${rem >= 0 ? rem : 0}%;background:${own ? "#b39ddb" : rc}"></i></div>${note}</div>
        <div class="pc ${ds ? "tap" : ""} ${own ? "own" : ""}" style="color:${rc}" ${ds ? `data-act="fix" data-id="${esc(ds.id)}"` : ""}
          title="${own ? `Counted by Print Deck: ${Math.round(ds.remain_g)} g left (the printer says ${a.remain}%). Tap to correct.` : ds ? "Tap to set what's left" : ""}">${rem >= 0 ? (own ? "≈" : "") + rem + "%" : "?"}</div>${this.rfHtml(t, use)}</div>
        ${ds && (this.ui || {}).fix === ds.id ? this.fixHtml(ds) : ""}`;
    }
    getCardSize() { return 9; }
    static getStubConfig() { return { printer: "", name: "" }; }
  }

  // ================================================================== STOCK
  class StockCard extends Base {
    setConfig(c) { super.setConfig(c); this.ui = { tab: "stock", mat: "", add: false, edit: "" }; loadColours().then(() => this.rerender()); }
    get ent() { return findSummary(this._hass, this.config); }
    signature() { const s = this.st(this.ent); return (s ? s.last_updated : "none") + JSON.stringify(this.ui) + (COLOURS ? "c" : ""); }
    css() {
      return `
        .head { margin-bottom: 10px; }
        .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 10px 0 12px; }
        .stats .tile b { font-size: 20px; display: block; }
        .low td:first-child { box-shadow: inset 3px 0 0 var(--bf-red); }
        .rolls { display: flex; gap: 3px; align-items: center; flex-wrap: wrap; }
        .roll { width: 12px; height: 16px; border-radius: 3px; border: 1px solid rgba(0,0,0,.35); }
        .roll.part { opacity: .55; }
        .addbox { display: grid; grid-template-columns: 1.3fr 1.3fr .6fr .7fr auto; gap: 8px; align-items: end; padding: 10px; border-radius: 12px; background: var(--bf-tile); margin-bottom: 12px; }
        .addbox label { font-size: 11px; color: var(--bf-muted); display: block; margin-bottom: 3px; }
        .addbox input, .addbox select { width: 100%; box-sizing: border-box; }
        @media (max-width: 640px) { .addbox { grid-template-columns: 1fr 1fr; } .stats { grid-template-columns: repeat(2, 1fr); } }
        .spools { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; }
        .sp { padding: 10px; border-radius: 12px; background: var(--bf-tile); }
        .sp.loaded { outline: 1px solid color-mix(in srgb, var(--bf-accent) 50%, transparent); }
        .scroll { max-height: 560px; overflow: auto; }
        :host([full]) .scroll { max-height: none; overflow: visible; }
        .where { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 3px; }
        .chip { font-size: 10px; padding: 1px 7px; border-radius: 6px; background: var(--bf-tile); color: var(--bf-muted); white-space: nowrap; }
        .chip.warn { color: var(--bf-red); background: color-mix(in srgb, var(--bf-red) 14%, transparent); }
        .stats .tile .small { display: block; margin-top: 2px; }
        tr.mat td { background: transparent; color: var(--bf-muted); font-size: 11px; letter-spacing: .1em; text-transform: uppercase; padding-top: 14px; border-bottom: 0; }
      `;
    }
    render() {
      const s = this.st(this.ent);
      if (!s) return `<div class="empty">Bambu Print Deck isn't set up yet.<br><span class="small">Install the integration, restart Home Assistant, then add it under Settings → Devices &amp; services.</span></div>`;
      const A = s.attributes;
      const rows = (A.colours || []).filter((r) => !this.ui.mat || r.material === this.ui.mat)
        .slice().sort((a, b) => (a.material || "").localeCompare(b.material || "") || b.used_month_g - a.used_month_g || b.stock_g - a.stock_g);
      const mats = [...new Set((A.colours || []).map((r) => r.material))].sort();
      const lowSet = new Set(A.reorder || A.low || []);
      const tabs = [["stock", "Stock"], ["spools", "Spools"], ["jobs", "Print log"]];
      return `
        <div class="row between head wrap">
          <div class="title">Filament</div>
          <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${this.ui.tab === k ? "sel" : ""}" data-act="tab" data-v="${k}">${l}</button>`).join("")}</div>
        </div>
        <div class="stats">
          <div class="tile" data-e="${this.ent}"><span class="small muted">In stock</span><b>${grams(num(s.state), "kg")}</b></div>
          <div class="tile"><span class="small muted">Full rolls</span><b>${(A.full_rolls || 0) + (A.full_spools || 0)}</b><span class="small muted">${A.full_rolls || 0} unopened · ${A.full_spools || 0} loaded</span></div>
          <div class="tile"><span class="small muted">Part rolls</span><b>${A.part_rolls || 0}</b><span class="small muted">${A.empty_spools ? A.empty_spools + " empty spool" + (A.empty_spools > 1 ? "s" : "") + " loaded" : "in AMS or on the shelf"}</span></div>
          <div class="tile" data-e="sensor.print_deck_used_month"><span class="small muted">Used 30 days</span><b>${grams(num(this.val("sensor.print_deck_used_month")), "auto")}</b></div>
        </div>
        ${this.ui.tab === "stock" ? this.stockTab(A, rows, mats, lowSet) : this.ui.tab === "spools" ? this.spoolTab(A) : this.jobTab(A)}
      `;
    }
    stockTab(A, rows, mats, lowSet) {
      const allMats = (A.materials || []).length ? A.materials : mats;
      const selMat = this.ui.addMat || allMats.find((m) => m === "Bambu PLA Basic") || allMats[0] || "";
      const choices = Object.values(COLOURS || {}).filter((e) => "Bambu " + e.type === selMat).sort((a, b) => a.name.localeCompare(b.name));
      return `
        <div class="row between wrap" style="margin-bottom:10px">
          <select data-act-change="mat"><option value="">All materials</option>${mats.map((m) => `<option ${m === this.ui.mat ? "selected" : ""}>${esc(m)}</option>`).join("")}</select>
          <button class="btn ${this.ui.add ? "ghost" : ""}" data-act="toggleAdd">${this.ui.add ? "Close" : "+ Add filament"}</button>
        </div>
        ${this.ui.add ? `
          <div class="addbox">
            <div><label>Material</label><select data-act-change="addMat">${allMats.map((m) => `<option ${m === selMat ? "selected" : ""}>${esc(m)}</option>`).join("")}<option value="__other">Other…</option></select></div>
            <div><label>Colour</label>${choices.length ? `<select id="addCol">${choices.map((e) => `<option value="${esc(e.name)}">${esc(e.name)}${e.code ? " (" + e.code + ")" : ""}</option>`).join("")}</select>` : `<input id="addCol" placeholder="Colour name">`}</div>
            <div><label>Rolls</label><input id="addN" type="number" min="1" value="1"></div>
            <div><label>g per roll</label><input id="addG" type="number" min="100" step="50" value="1000"></div>
            <button class="btn" data-act="add">Add</button>
            ${this.ui.addMat === "__other" ? `<div style="grid-column:1/-1"><label>Material name</label><input id="addMatName" placeholder="e.g. eSun PLA+"></div>` : ""}
          </div>` : ""}
        ${rows.length ? `<div class="scroll"><table>
          <tr><th>Colour</th><th>Unopened</th><th class="n">Full</th><th class="n">Part</th><th class="n">Left on part</th><th class="n">Total</th><th class="n">30 days</th><th class="n">Runs out</th></tr>
          ${rows.map((r, i) => `${!this.ui.mat && (i === 0 || rows[i - 1].material !== r.material) ? `<tr class="mat"><td colspan="8">${esc(r.material || "Other")}</td></tr>` : ""}
            <tr class="${lowSet.has(r.key) ? "low" : ""}">
              <td><div class="row" style="gap:8px;flex-wrap:nowrap"><span class="sw" style="background:${r.hex}"></span><div style="min-width:0"><div ${this.colourEnt(r.key)}><b>${esc(r.colour)}</b>${r.code ? ` <span class="small muted">${r.code}</span>` : ""}</div>
                <div class="where">${(r.where || []).map((w) => `<span class="chip">${esc(w)}</span>`).join("")}${r.empty_spools ? `<span class="chip warn">empty spool loaded</span>` : ""}${!(r.where || []).length && !r.full_rolls ? `<span class="chip">on the shelf</span>` : ""}</div></div></div></td>
              <td><div class="row" style="gap:6px">
                <button class="mini" data-act="roll" data-k="${esc(r.key)}" data-d="-1" title="Remove a roll" ${r.full_rolls ? "" : "disabled"}>−</button>
                <div class="rolls">${r.full_rolls > 8 ? `<b>${r.full_rolls}</b>` : Array.from({ length: r.full_rolls }, () => `<span class="roll" style="background:${r.hex}"></span>`).join("") || `<span class="muted small">0</span>`}</div>
                <button class="mini" data-act="roll" data-k="${esc(r.key)}" data-d="1" title="Add a roll">+</button></div></td>
              <td class="n">${r.full_spools || "–"}</td>
              <td class="n">${r.part_rolls || "–"}${r.unknown_part ? `<span class="muted small" title="AMS can't read what's left">*</span>` : ""}</td>
              <td class="n">${grams(r.part_g, "auto")}</td>
              <td class="n"><b>${grams(r.stock_g, "auto")}</b></td>
              <td class="n">${grams(r.used_month_g, "auto")}</td>
              <td class="n">${r.days_left === null || r.days_left === undefined ? '<span class="muted">–</span>' : r.days_left <= 14 ? `<b style="color:var(--bf-red)">${r.days_left} d</b>` : r.days_left + " d"}</td>
            </tr>`).join("")}
        </table></div>
        ${lowSet.size ? `<div class="small" style="margin-top:8px;color:var(--bf-red)">Red edge: on your shopping list (running out soon, or under 250 g left).</div>` : ""}`
        : `<div class="empty">No filament yet. Add your unopened rolls with “+ Add filament”. Spools in your AMS appear here on their own.</div>`}`;
    }
    colourEnt(key) { const id = "sensor.print_deck_used_" + key; return this.st(id) ? `data-e="${id}"` : ""; }
    spoolTab(A) {
      const sp = A.spools || [];
      if (!sp.length) return `<div class="empty">No spools seen yet. Load a spool in an AMS and it shows up here.</div>`;
      return `<div class="spools scroll">${sp.map((s) => {
        const left = s.remain_pct >= 0 ? s.weight_g * s.remain_pct / 100 : null;
        const editing = this.ui.edit === s.id;
        return `<div class="sp ${s.loaded ? "loaded" : ""}">
          <div class="row" style="gap:8px"><span class="sw" style="background:${s.hex}"></span>
            <div style="min-width:0;flex:1"><div class="small" style="font-weight:600">${esc(s.colour_name)}</div><div class="small muted">${esc(s.material)}</div></div>
            <span class="pill ${s.loaded ? "on" : ""}">${esc(s.loaded ? s.location : "Shelf")}</span></div>
          <div class="bar" style="margin:8px 0 4px"><i style="width:${Math.max(0, s.remain_pct)}%;background:${s.hex}"></i></div>
          <div class="row between small"><span>${left === null ? "Unknown left" : Math.round(left) + " g left"}</span><span class="muted">${Math.round(s.used_g || 0)} g printed</span></div>
          ${editing ? `<div class="row" style="margin-top:8px;gap:6px"><input id="eg" type="number" min="0" placeholder="grams left" style="width:90px">
             <button class="btn" data-act="saveSpool" data-id="${esc(s.id)}">Save</button><button class="btn ghost" data-act="finish" data-id="${esc(s.id)}">Used up</button></div>`
            : `<div class="row" style="margin-top:6px;justify-content:flex-end"><button class="tab" data-act="edit" data-id="${esc(s.id)}">Adjust</button></div>`}
        </div>`;
      }).join("")}</div>`;
    }
    jobTab(A) {
      const jobs = A.jobs || [];
      const ci = A.colour_info || {};
      if (!jobs.length) return `<div class="empty">No finished prints logged yet. Each print is logged when it ends, with grams per colour.</div>`;
      return `<div class="scroll"><table>
        <tr><th>When</th><th>Print</th><th>Printer</th><th>Colours</th><th class="n">Grams</th><th class="n">Time</th></tr>
        ${jobs.map((j) => `<tr>
          <td class="small">${new Date(j.end).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
          <td><div class="small" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(j.task || "–")}</div>
              <span class="pill ${j.status === "finish" ? "ok" : j.status === "failed" ? "bad" : "warn"}" style="font-size:10px">${j.status === "finish" ? "Done" : titleCase(j.status)}</span></td>
          <td class="small">${esc(j.printer)}</td>
          <td><div class="row" style="gap:3px">${Object.entries(j.by_colour || {}).map(([k, g]) => `<span class="sw" title="${esc((ci[k] || {}).colour || k)}: ${Math.round(g)} g" style="width:14px;height:14px;background:${(ci[k] || {}).hex || "#888"}"></span>`).join("")}</div></td>
          <td class="n">${Math.round(j.grams || 0)}${j.exact ? "" : `<span class="muted" title="Estimated from spool %">~</span>`}</td>
          <td class="n small">${j.minutes ? (j.minutes >= 60 ? Math.floor(j.minutes / 60) + "h " : "") + (j.minutes % 60) + "m" : "–"}</td></tr>`).join("")}
      </table></div><div class="small muted" style="margin-top:6px">~ means estimated from the AMS spool %, not the exact sliced weight.</div>`;
    }
    onChange(ev) {
      const el = ev.composedPath()[0];
      const k = el && el.dataset && el.dataset.actChange;
      if (!k) return;
      ev.stopPropagation();
      if (k === "mat") this.ui.mat = el.value;
      if (k === "addMat") this.ui.addMat = el.value;
      this.rerender();
    }
    act(a, d) {
      const s = this.st(this.ent);
      const row = s && (s.attributes.colours || []).find((r) => r.key === d.k);
      const q = (sel) => this.shadowRoot.querySelector(sel);
      if (a === "tab") { this.ui.tab = d.v; this.ui.edit = ""; this.rerender(); }
      if (a === "toggleAdd") { this.ui.add = !this.ui.add; this.rerender(); }
      if (a === "roll" && row) this.call("bambu_print_deck", d.d === "1" ? "add_stock" : "remove_stock", { material: row.material, colour: row.colour, rolls: 1, roll_g: row.roll_g || 1000 });
      if (a === "add") {
        const mat = this.ui.addMat === "__other" ? (q("#addMatName") || {}).value : (this.ui.addMat || q(".addbox select").value);
        const col = (q("#addCol") || {}).value;
        if (!mat || !col) return;
        this.call("bambu_print_deck", "add_stock", { material: mat.trim(), colour: col.trim(), rolls: num(q("#addN").value, 1), roll_g: num(q("#addG").value, 1000) });
        this.ui.add = false; this.rerender();
      }
      if (a === "edit") { this.ui.edit = d.id; this.rerender(); }
      if (a === "saveSpool") { const v = q("#eg").value; if (v !== "") this.call("bambu_print_deck", "adjust_spool", { spool_id: d.id, remain_g: num(v) }); this.ui.edit = ""; this.rerender(); }
      if (a === "finish") { this.call("bambu_print_deck", "adjust_spool", { spool_id: d.id, finished: true }); this.ui.edit = ""; this.rerender(); }
    }
    getCardSize() { return 10; }
  }

  // ================================================================== USAGE
  class UsageCard extends Base {
    setConfig(c) { super.setConfig(c); this.ui = { period: "day", unit: "auto", hover: -1 }; }
    get ent() { return findSummary(this._hass, this.config); }
    signature() { const s = this.st(this.ent); return (s ? s.last_updated : "none") + JSON.stringify(this.ui); }
    css() {
      return `
        .chart { position: relative; margin-top: 10px; }
        .chart svg { width: 100%; height: auto; display: block; overflow: visible; }
        .chart rect.b { transition: opacity .2s; }
        .chart g.col:hover rect.b { opacity: .8; }
        .tip { position: absolute; top: 0; pointer-events: none; background: var(--card-background-color, #222); border: 1px solid var(--bf-line); border-radius: 10px; padding: 8px 10px; font-size: 12px; min-width: 150px; box-shadow: 0 6px 20px rgba(0,0,0,.25); z-index: 2; }
        .lead { display: grid; grid-template-columns: 1fr; gap: 6px; }
        .lr { display: grid; grid-template-columns: 22px 1fr 70px 56px; gap: 8px; align-items: center; font-size: 13px; }
        .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 10px; }
        .kpis .tile b { font-size: 19px; display: block; }
        .two { display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; margin-top: 14px; }
        @media (max-width: 700px) { .two { grid-template-columns: 1fr; } .kpis { grid-template-columns: repeat(2, 1fr); } }
        .up { color: var(--bf-red); } .down { color: var(--bf-green); }
        ${this.config.layout === "deck" ? `
        ha-card { background: none !important; border: 0 !important; box-shadow: none !important; padding: 0 !important; }
        .dk { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 14px; }
        @media (max-width: 1250px) { .dk { grid-template-columns: 1fr; } }
        .pane { background: linear-gradient(160deg, rgba(255,255,255,.07), rgba(255,255,255,.02)); border: 1px solid rgba(255,255,255,.08);
                border-radius: 22px; padding: 18px 22px; min-width: 0; }
        .ttl { font-size: 17px; letter-spacing: 4px; text-transform: uppercase; font-weight: 600; color: #eceff1; margin-bottom: 10px; }
        .seg2 { display: inline-flex; border: 1px solid rgba(255,255,255,.15); border-radius: 10px; overflow: hidden; }
        .seg2 button { background: transparent; border: 0; border-left: 1px solid rgba(255,255,255,.1); color: #cfd8dc; font: inherit; font-size: 12px;
                       letter-spacing: 1px; text-transform: uppercase; padding: 6px 16px; cursor: pointer; }
        .seg2 button:first-child { border-left: 0; }
        .seg2 button.sel { background: rgba(38,166,154,.9); color: #fff; font-weight: 700; }
        .legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 26px; margin-top: 6px; font-size: 12.5px; letter-spacing: 1px; text-transform: uppercase; color: #cfd8dc; }
        .legend i { display: inline-block; width: 14px; height: 11px; border-radius: 3px; margin-right: 8px; vertical-align: -1px; }
        .lr2 { display: grid; grid-template-columns: 22px minmax(70px, .9fr) minmax(0, 1.3fr) 70px 48px; gap: 10px; align-items: center; margin: 9px 0; font-size: 13px; cursor: pointer; }
        .lr2.np { grid-template-columns: minmax(70px, .9fr) minmax(0, 1.5fr) 70px 48px; }
        .lr2 .sq { width: 16px; height: 16px; border-radius: 4px; border: 1px solid rgba(255,255,255,.25); }
        .lr2 .nm { text-transform: uppercase; letter-spacing: .5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .lr2 .bar { height: 9px; } .lr2 .bar i { background: var(--bf-accent); }
        .lr2 b { text-align: right; font-weight: 500; } .lr2 .pc { text-align: right; color: #b0bec5; }
        .dz { margin-top: 12px; border: 1px dashed var(--bf-line); border-radius: 12px; }
        .tip { background: rgba(10,18,20,.95); border-color: rgba(255,255,255,.2); }` : ""}
      `;
    }
    buckets(A) {
      const ci = A.colour_info || {};
      const p = this.ui.period;
      if (p === "day" || p === "week") {
        const s = A.series || { dates: [], colours: [] };
        if (p === "day") {
          const n = this.config.layout === "deck" ? 7 : 30, start = Math.max(0, s.dates.length - n);
          return { labels: s.dates.slice(start).map((d) => new Date(d + "T12:00").toLocaleDateString([], { day: "numeric", month: "short" })),
                   cols: s.colours.map((c) => ({ key: c.key, name: c.name, hex: c.hex, g: c.g.slice(start) })) };
        }
        const weeks = 12, labels = [], idx = [];
        for (let w = weeks - 1; w >= 0; w--) {
          const endI = s.dates.length - 1 - w * 7;
          if (endI < 0) continue;
          labels.push(new Date(s.dates[Math.max(0, endI - 6)] + "T12:00").toLocaleDateString([], { day: "numeric", month: "short" }));
          idx.push([Math.max(0, endI - 6), endI]);
        }
        return { labels, cols: s.colours.map((c) => ({ key: c.key, name: c.name, hex: c.hex, g: idx.map(([a, b]) => c.g.slice(a, b + 1).reduce((x, y) => x + y, 0)) })) };
      }
      const m = A.monthly || { months: [], colours: [] };
      const named = (c) => ({ key: c.key, name: ((ci[c.key] || {}).material || "").replace("Bambu ", "") + " " + ((ci[c.key] || {}).colour || c.key), hex: (ci[c.key] || {}).hex || "#888" });
      if (p === "month") {
        const n = 12, st = Math.max(0, m.months.length - n);
        return { labels: m.months.slice(st).map((k) => new Date(k + "-15").toLocaleDateString([], { month: "short", year: "2-digit" })),
                 cols: m.colours.map((c) => ({ ...named(c), g: c.g.slice(st) })) };
      }
      const years = [...new Set(m.months.map((k) => k.slice(0, 4)))];
      return { labels: years, cols: m.colours.map((c) => ({ ...named(c), g: years.map((y) => c.g.filter((_, i) => m.months[i].startsWith(y)).reduce((a, b) => a + b, 0)) })) };
    }
    render() {
      const s = this.st(this.ent);
      if (!s) return `<div class="empty">Bambu Print Deck isn't set up yet.</div>`;
      const A = s.attributes;
      const B = this.buckets(A);
      const top = B.cols.slice(0, 9);
      const rest = B.cols.slice(9);
      if (rest.length) top.push({ key: "other", name: "Other", hex: "#607d8b", g: B.labels.map((_, i) => rest.reduce((a, c) => a + (c.g[i] || 0), 0)) });
      const totals = B.labels.map((_, i) => top.reduce((a, c) => a + (c.g[i] || 0), 0));
      const max = Math.max(10, ...totals);
      const n = B.labels.length || 1;
      const W = 1000, H = 220, padL = 44, bw = (W - padL) / n;
      const unit = this.ui.unit;
      const fmt = (g) => grams(g, unit);
      const ticks = [0, .25, .5, .75, 1].map((f) => f * max);
      const last = totals[totals.length - 1] || 0, prev = totals[totals.length - 2] || 0;
      const trend = prev > 0 ? Math.round((last - prev) / prev * 100) : null;
      const sumCol = top.map((c) => ({ ...c, t: c.g.reduce((a, b) => a + b, 0) })).filter((c) => c.t > 0).sort((a, b) => b.t - a.t);
      const tot = sumCol.reduce((a, c) => a + c.t, 0);
      const W7 = this.st("sensor.print_deck_used_week"), W30 = this.st("sensor.print_deck_used_month"), WY = this.st("sensor.print_deck_used_year");
      const byPrinter = (W30 && W30.attributes.by_printer) || {};
      const pMax = Math.max(1, ...Object.values(byPrinter));
      const hv = this.ui.hover;
      const per = { day: "day", week: "week", month: "month", year: "year" }[this.ui.period];
      if (this.config.layout === "deck") return this.deckHtml(A, B, top, totals, max, unit, fmt, sumCol, tot, byPrinter, hv);
      return `
        <div class="row between wrap">
          <div class="title">Filament usage</div>
          <div class="row wrap" style="gap:10px">
            <div class="tabs">${["day", "week", "month", "year"].map((p) => `<button class="tab ${this.ui.period === p ? "sel" : ""}" data-act="period" data-v="${p}">${titleCase(p)}</button>`).join("")}</div>
            <div class="tabs">${[["auto", "Auto"], ["g", "g"], ["kg", "kg"]].map(([u, l]) => `<button class="tab ${unit === u ? "sel" : ""}" data-act="unit" data-v="${u}">${l}</button>`).join("")}</div>
          </div>
        </div>
        <div class="kpis">
          <div class="tile" data-e="sensor.print_deck_used_today"><span class="small muted">Today</span><b>${fmt(num(this.val("sensor.print_deck_used_today")))}</b></div>
          <div class="tile" data-e="sensor.print_deck_used_week"><span class="small muted">7 days</span><b>${fmt(num(W7 && W7.state))}</b></div>
          <div class="tile" data-e="sensor.print_deck_used_month"><span class="small muted">30 days</span><b>${fmt(num(W30 && W30.state))}</b></div>
          <div class="tile" data-e="sensor.print_deck_used_year"><span class="small muted">12 months</span><b>${fmt(num(WY && WY.state))}</b></div>
        </div>
        ${totals.every((t) => !t) ? `<div class="empty" style="margin-top:12px;border:1px dashed var(--bf-line);border-radius:12px">
            No filament used yet. Every print from now on is counted here, by colour and by printer.</div>` : `<div class="chart">
          <svg viewBox="0 0 ${W} ${H + 24}">
            ${ticks.map((t) => `<line x1="${padL}" x2="${W}" y1="${H - H * t / max}" y2="${H - H * t / max}" stroke="var(--bf-line)"/>
              <text x="${padL - 6}" y="${H - H * t / max + 4}" text-anchor="end" font-size="11" fill="var(--bf-muted)">${t >= 1000 || unit === "kg" ? (t / 1000).toFixed(1) + "k" : Math.round(t)}</text>`).join("")}
            ${B.labels.map((lab, i) => {
              let y = H;
              const bars = top.map((c) => { const v = c.g[i] || 0; if (!v) return ""; const h = H * v / max; y -= h;
                return `<rect class="b" x="${padL + i * bw + bw * .14}" y="${y}" width="${bw * .72}" height="${h}" fill="${c.hex}" rx="2" style="animation: bf-rise .6s ease ${i * 12}ms both"/>`; }).join("");
              const showLab = n <= 14 || i % Math.ceil(n / 10) === 0 || i === n - 1;
              return `<g class="col" data-act="hover" data-i="${i}">
                <rect x="${padL + i * bw}" y="0" width="${bw}" height="${H}" fill="${hv === i ? "rgba(127,127,127,.10)" : "transparent"}"/>${bars}
                ${showLab ? `<text x="${padL + i * bw + bw / 2}" y="${H + 16}" text-anchor="middle" font-size="11" fill="var(--bf-muted)">${esc(lab)}</text>` : ""}</g>`;
            }).join("")}
          </svg>
          ${hv >= 0 && hv < n ? `<div class="tip" style="left:${Math.min(70, (hv / n) * 100)}%">
             <b>${esc(B.labels[hv])}</b> · ${fmt(totals[hv])}
             ${top.filter((c) => c.g[hv] > 0).sort((a, b) => b.g[hv] - a.g[hv]).map((c) => `<div class="row" style="gap:6px;margin-top:4px"><span class="sw" style="width:10px;height:10px;background:${c.hex}"></span><span style="flex:1">${esc(c.name)}</span><b>${fmt(c.g[hv])}</b></div>`).join("")}
           </div>` : ""}
        </div>`}
        ${totals.every((t) => !t) ? "" : `<div class="small muted">${trend === null ? "Tap a bar for the colour breakdown." : `This ${per}: <b class="${trend > 0 ? "up" : "down"}">${trend > 0 ? "▲" : "▼"} ${Math.abs(trend)}%</b> vs last ${per} (${fmt(last)} vs ${fmt(prev)}).`}</div>
        <div class="two">
          <div>
            <div class="small muted" style="margin-bottom:6px">Most used colours (${{ day: "30 days", week: "12 weeks", month: "12 months", year: "all years" }[this.ui.period]})</div>
            ${sumCol.length ? `<div class="lead">${sumCol.map((c) => `
              <div class="lr" ${c.key !== "other" && this.st("sensor.print_deck_used_" + c.key) ? `data-e="sensor.print_deck_used_${c.key}"` : ""}>
                <span class="sw" style="background:${c.hex}"></span>
                <div style="min-width:0"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.name)}</div><div class="bar"><i style="width:${(c.t / sumCol[0].t) * 100}%;background:${c.hex}"></i></div></div>
                <b class="n" style="text-align:right">${fmt(c.t)}</b><span class="muted small" style="text-align:right">${Math.round(c.t / tot * 100)}%</span>
              </div>`).join("")}</div>` : `<div class="empty">No usage yet. It's counted from the next print.</div>`}
          </div>
          <div>
            <div class="small muted" style="margin-bottom:6px">By printer (30 days)</div>
            ${Object.keys(byPrinter).length ? Object.entries(byPrinter).sort((a, b) => b[1] - a[1]).map(([p, g]) => `
              <div style="margin-bottom:8px"><div class="row between small"><span>${esc(p)}</span><b>${fmt(g)}</b></div>
              <div class="bar"><i style="width:${g / pMax * 100}%;background:var(--bf-accent)"></i></div></div>`).join("") : `<div class="small muted">Nothing yet.</div>`}
            <div class="small muted" style="margin:14px 0 6px">All time by printer</div>
            ${Object.entries(A.printer_totals || {}).map(([p, g]) => `<div class="row between small"><span>${esc(p)}</span><b>${fmt(g)}</b></div>`).join("") || `<div class="small muted">Nothing yet.</div>`}
          </div>
        </div>`}`;
    }
    // The Print Deck page's layout: chart on the left, most used colours and printers on the right (as in the concept).
    deckHtml(A, B, top, totals, max, unit, fmt, sumCol, tot, byPrinter, hv) {
      const n = B.labels.length || 1;
      const W = 1000, H = 250, padL = 70, padT = 26, bw = (W - padL) / n;
      const step = [2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((x) => max / x <= 7) || 10000;
      const yMax = Math.max(step, Math.ceil(max / step) * step);
      const ticks = []; for (let t = 0; t <= yMax; t += step) ticks.push(t);
      const y = (v) => padT + H - H * v / yMax;
      const gl = (g) => unit === "kg" ? (g / 1000).toFixed(2) + " kg" : Math.round(g).toLocaleString() + " g";
      const empty = totals.every((t) => !t);
      const ptot = Object.values(byPrinter).reduce((a, b) => a + b, 0);
      const chart = empty ? `<div class="empty dz">No filament used yet. Every print from now on is counted here, by colour and by printer.</div>` : `<div class="chart">
          <svg viewBox="0 0 ${W} ${padT + H + 30}">
            <text x="14" y="${padT + H / 2}" transform="rotate(-90 14 ${padT + H / 2})" text-anchor="middle" font-size="12" letter-spacing="1.5" fill="var(--bf-muted)">FILAMENT (${unit === "kg" ? "KG" : "GRAMS"})</text>
            ${ticks.map((t) => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="rgba(255,255,255,.07)"/>
              <text x="${padL - 8}" y="${y(t) + 4}" text-anchor="end" font-size="13" fill="var(--bf-muted)">${unit === "kg" ? (t / 1000).toFixed(1) + " kg" : t.toLocaleString() + " g"}</text>`).join("")}
            ${B.labels.map((lab, i) => {
              let yy = padT + H;
              const x = padL + i * bw + bw * .2, w = bw * .6;
              const bars = top.map((c) => { const v = c.g[i] || 0; if (!v) return ""; const h = H * v / yMax; yy -= h;
                return `<rect class="b" x="${x}" y="${yy}" width="${w}" height="${h}" fill="${c.hex}" style="animation: bf-rise .6s ease ${i * 30}ms both"/>`; }).join("");
              const showLab = n <= 14 || i % Math.ceil(n / 10) === 0 || i === n - 1;
              return `<g class="col" data-act="hover" data-i="${i}">
                <rect x="${padL + i * bw}" y="${padT}" width="${bw}" height="${H}" fill="${hv === i ? "rgba(127,127,127,.10)" : "transparent"}"/>${bars}
                ${totals[i] ? `<text x="${x + w / 2}" y="${yy - 8}" text-anchor="middle" font-size="14" font-weight="700" fill="#eceff1">${gl(totals[i])}</text>` : ""}
                ${showLab ? `<text x="${padL + i * bw + bw / 2}" y="${padT + H + 22}" text-anchor="middle" font-size="13" fill="#b0bec5">${esc(lab)}</text>` : ""}</g>`;
            }).join("")}
          </svg>
          ${hv >= 0 && hv < n ? `<div class="tip" style="left:${Math.min(68, (hv / n) * 100 + 6)}%;top:24%">
             <b>${esc(B.labels[hv])}</b>
             ${top.filter((c) => c.g[hv] > 0).sort((a, b) => b.g[hv] - a.g[hv]).map((c) => `<div class="row" style="gap:6px;margin-top:4px"><span class="sw" style="width:10px;height:10px;background:${c.hex}"></span><span style="flex:1">${esc(c.name.replace(/^PLA (Matte|Basic) /, ""))}: ${fmt(c.g[hv])}</span></div>`).join("")}
             <div style="margin-top:6px;border-top:1px solid var(--bf-line);padding-top:5px"><b>Total: ${fmt(totals[hv])}</b></div>
           </div>` : ""}
        </div>
        <div class="legend">${top.filter((c) => c.g.some((v) => v > 0)).map((c) => `<span><i style="background:${c.hex}"></i>${esc(c.name.replace(/^(Bambu )?PLA (Matte|Basic) /, ""))}</span>`).join("")}</div>`;
      return `<div class="dk">
        <div class="pane">
          <div class="row between wrap"><div class="ttl">Filament usage</div>
            <div class="row wrap" style="gap:10px">
              <div class="seg2">${["day", "week", "month", "year"].map((p) => `<button class="${this.ui.period === p ? "sel" : ""}" data-act="period" data-v="${p}">${p}</button>`).join("")}</div>
              <div class="seg2">${[["g", "g"], ["kg", "kg"]].map(([u, l]) => `<button class="${(unit === u || (u === "g" && unit === "auto")) ? "sel" : ""}" data-act="unit" data-v="${u}" style="text-transform:none">${l}</button>`).join("")}</div>
            </div></div>
          ${chart}
        </div>
        <div class="pane">
          <div class="ttl">Most used colours</div>
          ${sumCol.length ? sumCol.slice(0, 6).map((c) => `<div class="lr2" ${c.key !== "other" && this.st("sensor.print_deck_used_" + c.key) ? `data-e="sensor.print_deck_used_${c.key}"` : ""}>
              <span class="sq" style="background:${c.hex}"></span><span class="nm">${esc(c.name.replace(/^(Bambu )?PLA (Matte|Basic) /, ""))}</span>
              <div class="bar"><i style="width:${(c.t / sumCol[0].t) * 100}%"></i></div><b>${gl(c.t)}</b><span class="pc">${(c.t / tot * 100).toFixed(1)}%</span></div>`).join("")
            : `<div class="small muted" style="margin:10px 0">Counted from the next print.</div>`}
          <div class="ttl" style="margin-top:18px;padding-top:16px;border-top:1px solid var(--bf-line)">By printer</div>
          ${Object.keys(byPrinter).length ? Object.entries(byPrinter).sort((a, b) => b[1] - a[1]).map(([p, g]) => `<div class="lr2 np">
              <span class="nm">${esc(p)}</span><div class="bar"><i style="width:${(g / Math.max(...Object.values(byPrinter))) * 100}%"></i></div><b>${gl(g)}</b><span class="pc">${(g / ptot * 100).toFixed(1)}%</span></div>`).join("")
            : `<div class="small muted" style="margin:10px 0">Nothing in the last 30 days.</div>`}
        </div></div>`;
    }
    act(a, d) {
      if (a === "period") { this.ui.period = d.v; this.ui.hover = -1; }
      if (a === "unit") this.ui.unit = d.v;
      if (a === "hover") this.ui.hover = this.ui.hover === +d.i ? -1 : +d.i;
      this.rerender();
    }
    getCardSize() { return 9; }
  }

  const define = (n, c) => { if (!customElements.get(n)) customElements.define(n, c); };
  define("print-deck-printer", PrinterCard);
  define("print-deck-stock", StockCard);
  define("print-deck-usage", UsageCard);
  window.customCards = window.customCards || [];
  [["print-deck-printer", "Bambu Print Deck printer", "Live animated printer with AMS slots"],
   ["print-deck-stock", "Bambu Print Deck filament stock", "Rolls, spools and print log"],
   ["print-deck-usage", "Bambu Print Deck usage", "Filament used by colour, day to year"]].forEach(([type, name, description]) => {
    if (!window.customCards.find((c) => c.type === type)) window.customCards.push({ type, name, description, preview: false });
  });
  console.info(`%c PRINT-DECK %c ${VERSION} `, "background:#00ae42;color:#fff;font-weight:700", "background:#222;color:#fff");
})();
