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
  const VERSION = "0.5.1";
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
  const colourName = (attrs) => {
    if (!attrs) return "";
    const cols = (attrs.cols && attrs.cols.length ? attrs.cols : [attrs.color]).map((c) => String(c || "").replace("#", "").toUpperCase()).map((c) => c.length === 6 ? c + "FF" : c);
    const hit = COLOURS && COLOURS[(attrs.filament_id || "") + "|" + cols.join("/")];
    if (hit) return hit.name;
    const legacy = window.BAMBU_COLORS && window.BAMBU_COLORS[(attrs.filament_id || "") + "|#" + cols.join("/#")];
    return legacy ? legacy[0] : "";
  };

  const BASE_CSS = `
    :host { --bf-accent: var(--primary-color, #03a9f4); --bf-red: #ff3b30; --bf-amber: #ffb020; --bf-green: #2ecc71;
            --bf-muted: var(--secondary-text-color, #8a8f98); --bf-line: rgba(127,127,127,.18); --bf-tile: rgba(127,127,127,.08); }
    ha-card { padding: 14px 16px; overflow: hidden; }
    .row { display: flex; align-items: center; gap: 10px; }
    .between { justify-content: space-between; }
    .wrap { flex-wrap: wrap; }
    .muted { color: var(--bf-muted); }
    .small { font-size: 12px; }
    .big { font-size: 26px; font-weight: 700; line-height: 1; }
    .title { font-size: 17px; font-weight: 600; }
    .pill { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--bf-tile); white-space: nowrap; }
    .pill.on { background: color-mix(in srgb, var(--bf-accent) 22%, transparent); color: var(--bf-accent); }
    .pill.warn { background: color-mix(in srgb, var(--bf-amber) 22%, transparent); color: var(--bf-amber); }
    .pill.bad { background: color-mix(in srgb, var(--bf-red) 22%, transparent); color: var(--bf-red); }
    .pill.ok { background: color-mix(in srgb, var(--bf-green) 22%, transparent); color: var(--bf-green); }
    [data-e] { cursor: pointer; }
    [data-e]:hover { filter: brightness(1.15); }
    .tile { background: var(--bf-tile); border-radius: 12px; padding: 8px 10px; }
    .tabs { display: flex; gap: 6px; flex-wrap: wrap; }
    .tab { border: 0; cursor: pointer; padding: 6px 12px; border-radius: 999px; background: var(--bf-tile); color: inherit; font: inherit; font-size: 13px; }
    .tab.sel { background: var(--bf-accent); color: var(--text-primary-color, #fff); }
    button.mini { border: 0; cursor: pointer; width: 26px; height: 26px; border-radius: 8px; background: var(--bf-tile); color: inherit; font-size: 16px; line-height: 1; }
    button.mini:hover { background: var(--bf-accent); color: #fff; }
    .sw { width: 18px; height: 18px; border-radius: 50%; border: 2px solid rgba(255,255,255,.25); flex: none; box-shadow: 0 0 0 1px rgba(0,0,0,.3); }
    .bar { height: 6px; border-radius: 3px; background: var(--bf-line); overflow: hidden; }
    .bar > i { display: block; height: 100%; border-radius: 3px; transition: width .6s ease; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; font-weight: 500; color: var(--bf-muted); font-size: 12px; padding: 6px 6px; border-bottom: 1px solid var(--bf-line); }
    td { padding: 7px 6px; border-bottom: 1px solid var(--bf-line); vertical-align: middle; }
    td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
    input, select { font: inherit; color: inherit; background: var(--bf-tile); border: 1px solid var(--bf-line); border-radius: 8px; padding: 6px 8px; }
    .btn { border: 0; cursor: pointer; padding: 7px 14px; border-radius: 10px; background: var(--bf-accent); color: var(--text-primary-color, #fff); font: inherit; font-weight: 600; }
    .btn.ghost { background: var(--bf-tile); color: inherit; }
    .empty { padding: 24px; text-align: center; color: var(--bf-muted); }
    @keyframes bf-spin { to { transform: rotate(360deg); } }
    @keyframes bf-rise { from { transform: scaleY(0); } to { transform: scaleY(1); } }
    .chart rect.b { transform-box: fill-box; transform-origin: bottom; }
    @keyframes bf-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
    @keyframes bf-glow { 0%,100% { box-shadow: 0 0 0 2px var(--bf-red), 0 0 10px 2px rgba(255,59,48,.55); } 50% { box-shadow: 0 0 0 2px var(--bf-red), 0 0 18px 5px rgba(255,59,48,.85); } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `;

  class Base extends HTMLElement {
    constructor() { super(); this.attachShadow({ mode: "open" }); this._sig = ""; this.ui = {}; }
    setConfig(c) { this.config = c || {}; this._sig = ""; }
    set hass(h) {
      this._hass = h;
      const sig = this.signature();
      if (sig !== this._sig) { this._sig = sig; this.paint(); }
    }
    get hass() { return this._hass; }
    st(id) { return this._hass && this._hass.states[id]; }
    val(id, d = "") { const s = this.st(id); return s ? s.state : d; }
    attr(id, a, d) { const s = this.st(id); return s && s.attributes[a] !== undefined ? s.attributes[a] : d; }
    paint() {
      if (!this._hass) return;
      this.shadowRoot.innerHTML = `<style>${BASE_CSS}${this.css ? this.css() : ""}</style><ha-card>${this.render()}</ha-card>`;
      const root = this.shadowRoot.querySelector("ha-card");
      root.addEventListener("click", (ev) => this.onClick(ev));
      root.addEventListener("change", (ev) => this.onChange && this.onChange(ev));
      this.afterPaint && this.afterPaint(root);
    }
    rerender() { this._sig = ""; this.hass = this._hass; }
    onClick(ev) {
      const a = ev.composedPath().find((n) => n.dataset && (n.dataset.act || n.dataset.e));
      if (!a) return;
      if (a.dataset.act) { ev.stopPropagation(); this.act(a.dataset.act, a.dataset, ev); return; }
      ev.stopPropagation();          // the page around this card must not open it a second time
      const e = new Event("hass-more-info", { bubbles: true, composed: true });
      e.detail = { entityId: a.dataset.e };
      this.dispatchEvent(e);
    }
    act() {}
    call(domain, service, data) { return this._hass.callService(domain, service, data); }
    getCardSize() { return 6; }
  }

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
      if (this.st(ext)) out.push({ id: ext, ams: 0, slot: 0, ext: true });
      return out;
    }
    signature() {
      if (!this._hass) return "";
      const ids = ["print_status", "print_progress", "remaining_time", "end_time", "current_layer", "total_layer_count", "task_name",
        "nozzle_temperature", "nozzle_target_temperature", "bed_temperature", "bed_target_temperature", "chamber_temperature",
        "cooling_fan_speed", "aux_fan_speed", "chamber_fan_speed", "heatbreak_fan_speed", "active_tray", "speed_profile"].map((k) => this.e(k));
      ids.push(this.e("online", "binary_sensor"), this.e("hms_errors", "binary_sensor"), this.e("cover_image", "image"), this.e("gcode_file_downloaded"));
      const tr = this.trays().map((t) => { const s = this.st(t.id); return t.id + (s ? s.state + JSON.stringify([s.attributes.color, s.attributes.remain, s.attributes.active, s.attributes.empty]) : ""); });
      const hum = [1, 2, 3, 4].map((n) => this.val(this.e(`ams_${n}_humidity`)) + this.val(this.e(`ams_${n}_drying`, "binary_sensor")));
      return ids.map((i) => this.val(i)).join("|") + tr.join("|") + hum.join("|") + (COLOURS ? "c" : "");
    }
    css() {
      return `
        .grid { display: grid; grid-template-columns: minmax(170px, 230px) 1fr; gap: 14px; align-items: center; }
        @media (max-width: 520px) { .grid { grid-template-columns: 1fr; } }
        svg.machine { width: 100%; height: auto; display: block; }
        .spin { animation: bf-spin var(--sp, 1s) linear infinite; transform-box: fill-box; transform-origin: center; }
        .pulse { animation: bf-pulse 1.2s ease-in-out infinite; }
        .head { transition: transform .4s; }
        .moving .head { animation: bf-move 3.2s ease-in-out infinite; }
        @keyframes bf-move { 0%,100% { transform: translate(-34px, 0); } 25% { transform: translate(18px, -2px); } 50% { transform: translate(34px, 0); } 75% { transform: translate(-10px, -2px); } }
        .ring { position: relative; width: 96px; height: 96px; flex: none; }
        .ring svg { transform: rotate(-90deg); }
        .ring .c { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; }
        .ring .c b { font-size: 22px; }
        .temps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
        .temps .tile b { font-size: 16px; }
        .heating b { color: var(--bf-amber); }
        .hot b { color: #ff6a3d; }
        .ams { margin-top: 12px; }
        .slots { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 6px; }
        .slot { position: relative; border-radius: 12px; padding: 8px 6px 7px; background: var(--bf-tile); text-align: center; min-width: 0; transition: transform .2s; }
        .slot:hover { transform: translateY(-2px); }
        .slot.use { animation: bf-glow 1.6s ease-in-out infinite; background: color-mix(in srgb, var(--bf-red) 10%, transparent); }
        .slot .spool { width: 42px; height: 42px; margin: 0 auto 4px; display: block; }
        .slot .nm { font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .slot .sub { font-size: 10px; color: var(--bf-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .slot .tag { position: absolute; top: -7px; left: 50%; transform: translateX(-50%); background: var(--bf-red); color: #fff; font-size: 9px; font-weight: 800; padding: 1px 6px; border-radius: 6px; letter-spacing: .5px; }
        .job { margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
        .alert { margin-top: 10px; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, var(--bf-red) 15%, transparent); color: var(--bf-red); font-size: 13px; }
      `;
    }
    render() {
      const P = (k) => this.e(k);
      const status = this.val(P("print_status"), "unknown");
      const online = this.val(this.e("online", "binary_sensor"), "on") !== "off" && status !== "offline" && status !== "unavailable";
      const printing = PRINTING.includes(status);
      const paused = status === "pause";
      const prog = num(this.val(P("print_progress")));
      const noz = num(this.val(P("nozzle_temperature"))), nozT = num(this.val(P("nozzle_target_temperature")));
      const bed = num(this.val(P("bed_temperature"))), bedT = num(this.val(P("bed_target_temperature")));
      const ch = this.val(P("chamber_temperature"), "");
      const fan = (k) => num(this.val(P(k)));
      const act = this.st(P("active_tray"));
      const actCol = act && act.attributes.color ? hex6(act.attributes.color) : "#888";
      const actName = act && act.state && !["unknown", "unavailable", "none"].includes(act.state) ? act.state : "";
      const heatingN = nozT > 0 && noz < nozT - 3, heatingB = bedT > 0 && bed < bedT - 2;
      const pill = !online ? ["bad", "Offline"] : paused ? ["warn", "Paused"] : printing ? ["on", statusText(status)] :
        status === "finish" ? ["ok", "Finished"] : status === "failed" ? ["bad", "Failed"] : ["", statusText(status)];
      const hrs = num(this.val(P("remaining_time")));
      const left = hrs > 0 ? (hrs >= 1 ? Math.floor(hrs) + "h " : "") + Math.round((hrs % 1) * 60) + "m" : "";
      const end = this.val(P("end_time"));
      const endTxt = end && !["unknown", "unavailable"].includes(end) ? new Date(end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
      const hms = this.val(this.e("hms_errors", "binary_sensor")) === "on";
      const task = this.val(P("task_name"));
      const C = 2 * Math.PI * 42;
      return `
        <div class="row between">
          <div class="row" style="min-width:0">
            ${this.thumb(printing || paused)}
            <div style="min-width:0">
              <div class="title">${esc(this.config.name || this.config.printer.split("_")[0].toUpperCase())}</div>
              ${task && !["unknown", "unavailable", ""].includes(task) ? `<div class="small muted job" data-e="${P("task_name")}">${esc(task)}</div>` : ""}
            </div>
          </div>
          <span class="pill ${pill[0]}" data-e="${P("print_status")}">${esc(pill[1])}</span>
        </div>
        <div class="grid" style="margin-top:8px">
          ${this.machine({ printing: printing && !paused, prog, noz, nozT, bed, bedT, actCol, heatingN, heatingB,
                           fan: fan("cooling_fan_speed"), aux: fan("aux_fan_speed"), chamber: fan("chamber_fan_speed"), hb: fan("heatbreak_fan_speed") })}
          <div>
            <div class="row" style="gap:14px">
              <div class="ring" data-e="${P("print_progress")}">
                <svg viewBox="0 0 96 96" width="96" height="96">
                  <circle cx="48" cy="48" r="42" fill="none" stroke="var(--bf-line)" stroke-width="8"/>
                  <circle cx="48" cy="48" r="42" fill="none" stroke="${paused ? "var(--bf-amber)" : "var(--bf-accent)"}" stroke-width="8" stroke-linecap="round"
                    stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - prog / 100)}" style="transition:stroke-dashoffset .8s"/>
                </svg>
                <div class="c"><div><b>${Math.round(prog)}%</b><div class="small muted">${printing || paused ? "done" : "last"}</div></div></div>
              </div>
              <div style="min-width:0">
                ${printing || paused ? `
                  <div data-e="${P("remaining_time")}"><span class="big">${left || "–"}</span> <span class="muted small">left</span></div>
                  <div class="small muted" style="margin-top:4px" data-e="${P("end_time")}">Done at <b style="color:var(--primary-text-color)">${endTxt || "–"}</b></div>
                  <div class="small muted" style="margin-top:2px" data-e="${P("current_layer")}">Layer ${esc(this.val(P("current_layer"), "–"))} / ${esc(this.val(P("total_layer_count"), "–"))}</div>`
                : `<div class="big" style="font-size:20px">${online ? "Ready" : "Offline"}</div>
                   <div class="small muted" style="margin-top:4px">${online ? "Nothing printing" : "Check power and network"}</div>`}
                ${actName && actName !== "?" && (printing || paused) ? `<div class="row small" style="margin-top:6px;gap:6px" data-e="${P("active_tray")}"><span class="sw" style="background:${actCol};width:12px;height:12px"></span><span class="job">${esc(colourName(act.attributes) || actName)}</span></div>` : ""}
              </div>
            </div>
            <div class="temps">
              <div class="tile ${heatingN ? "heating" : noz > 60 ? "hot" : ""}" data-e="${P("nozzle_temperature")}"><div class="small muted">Nozzle</div><b>${Math.round(noz)}°</b><span class="small muted">${nozT ? " / " + Math.round(nozT) + "°" : ""}</span></div>
              <div class="tile ${heatingB ? "heating" : bed > 40 ? "hot" : ""}" data-e="${P("bed_temperature")}"><div class="small muted">Bed</div><b>${Math.round(bed)}°</b><span class="small muted">${bedT ? " / " + Math.round(bedT) + "°" : ""}</span></div>
              <div class="tile" data-e="${P("chamber_temperature")}"><div class="small muted">Chamber</div><b>${ch && !["unknown", "unavailable"].includes(ch) ? Math.round(num(ch)) + "°" : "–"}</b></div>
            </div>
          </div>
        </div>
        ${hms ? `<div class="alert" data-e="${this.e("hms_errors", "binary_sensor")}">⚠ Printer alert: ${esc(this.attr(this.e("hms_errors", "binary_sensor"), "1-Error", "tap for details"))}</div>` : ""}
        ${this.amsHtml(printing)}
      `;
    }
    thumb(active) {
      const img = this.st(this.e("cover_image", "image"));
      const dl = this.val(this.e("gcode_file_downloaded"));
      if (!active || !img || !img.attributes.entity_picture || ["unavailable", "unknown"].includes(img.state) || dl === "off" || dl === "False") return "";
      return `<img src="${img.attributes.entity_picture}" data-e="${img.entity_id}" onerror="this.remove()" style="width:46px;height:46px;border-radius:10px;object-fit:contain;background:rgba(127,127,127,.12);flex:none">`;
    }
    machine(m) {
      const nozGlow = m.noz > 60 ? Math.min(1, (m.noz - 40) / 220) : 0;
      const bedGlow = m.bed > 35 ? Math.min(1, (m.bed - 25) / 80) : 0;
      const fanSp = (p) => p > 0 ? Math.max(0.25, 1.6 - p / 70) + "s" : null;
      const fanG = (x, y, r, p, id) => `<g data-e="${this.e(id)}"><circle cx="${x}" cy="${y}" r="${r + 2}" fill="rgba(127,127,127,.15)"/>
        <g class="${p > 0 ? "spin" : ""}" style="--sp:${fanSp(p)}">${[0, 72, 144, 216, 288].map((a) => `<path d="M${x} ${y} q ${r * 0.9} ${-r * 0.2} ${r * 0.35} ${-r}" fill="${p > 0 ? "var(--bf-accent)" : "#777"}" transform="rotate(${a} ${x} ${y})" opacity=".85"/>`).join("")}
        <circle cx="${x}" cy="${y}" r="${r * 0.22}" fill="#ccc"/></g></g>`;
      const h = Math.max(0, Math.min(1, m.prog / 100));
      return `
        <svg class="machine ${m.printing ? "moving" : ""}" viewBox="0 0 220 190" aria-label="printer">
          <defs>
            <radialGradient id="ng"><stop offset="0" stop-color="#ffb347" stop-opacity="${nozGlow}"/><stop offset="1" stop-color="#ff4500" stop-opacity="0"/></radialGradient>
            <linearGradient id="bg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ff5a2a" stop-opacity="${bedGlow}"/><stop offset="1" stop-color="#ff5a2a" stop-opacity="0"/></linearGradient>
          </defs>
          <rect x="8" y="8" width="160" height="172" rx="14" fill="rgba(127,127,127,.10)" stroke="rgba(127,127,127,.35)"/>
          <rect x="18" y="30" width="140" height="6" rx="3" fill="rgba(127,127,127,.45)"/>
          <!-- spool -->
          <g data-e="${this.e("active_tray")}">
            <g transform="translate(192 40)">
              <g class="${m.printing ? "spin" : ""}" style="--sp:4s">
                <circle r="22" fill="${m.actCol}" stroke="rgba(0,0,0,.35)" stroke-width="2"/>
                <circle r="22" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="1" stroke-dasharray="3 4"/>
                <circle r="8" fill="#222" stroke="#999" stroke-width="2"/>
                <rect x="-1.5" y="-21" width="3" height="10" fill="rgba(255,255,255,.35)"/>
              </g>
            </g>
            <path d="M192 62 C 192 90, 120 20, ${m.printing ? 100 : 88} 34" fill="none" stroke="${m.actCol}" stroke-width="2.4" opacity=".9"/>
          </g>
          <!-- toolhead -->
          <g class="head" data-e="${this.e("nozzle_temperature")}">
            <g transform="translate(88 33)">
              <circle cx="0" cy="40" r="26" fill="url(#ng)" class="${m.heatingN ? "pulse" : ""}"/>
              <rect x="-20" y="0" width="40" height="30" rx="6" fill="#3a3f47" stroke="#6b717b"/>
              <rect x="-7" y="30" width="14" height="8" fill="${m.noz > 60 ? "#ff7a45" : "#9aa0a6"}" class="${m.heatingN ? "pulse" : ""}"/>
              <path d="M-5 38 L5 38 L0 46 Z" fill="${m.noz > 150 ? "#ffcc33" : "#c0c4c9"}"/>
              ${fanG(0, 15, 9, m.fan, "cooling_fan_speed")}
            </g>
          </g>
          <!-- bed and part -->
          <g data-e="${this.e("bed_temperature")}">
            <rect x="26" y="${150 - 30}" width="124" height="34" fill="url(#bg)" class="${m.heatingB ? "pulse" : ""}"/>
            <rect x="26" y="150" width="124" height="8" rx="3" fill="${m.bed > 40 ? "#c4573a" : "#5d636b"}" class="${m.heatingB ? "pulse" : ""}"/>
          </g>
          <g data-e="${this.e("print_progress")}">
            <rect x="66" y="${150 - 46 * h}" width="44" height="${46 * h}" rx="3" fill="${m.actCol}" opacity=".9" style="transition:all .8s"/>
          </g>
          ${fanG(150, 92, 10, m.aux, "aux_fan_speed")}
          ${fanG(26, 92, 8, m.chamber, "chamber_fan_speed")}
          <rect x="18" y="166" width="140" height="6" rx="3" fill="rgba(127,127,127,.35)"/>
        </svg>`;
    }
    amsHtml(printing) {
      const trays = this.trays();
      if (!trays.length) return "";
      const groups = {};
      trays.forEach((t) => {
        if (t.ext) {
          const s = this.st(t.id);
          if (!s || s.attributes.empty || ["?", "unknown", "unavailable", "Empty", "empty"].includes(s.state)) return;   // nothing on the external holder
        }
        (groups[t.ext ? "ext" : t.ams] = groups[t.ext ? "ext" : t.ams] || []).push(t);
      });
      return Object.keys(groups).map((g) => {
        const hum = g === "ext" ? null : this.st(this.e(`ams_${g}_humidity`));
        const rh = hum ? num(hum.state, -1) : -1;
        const drying = g !== "ext" && this.val(this.e(`ams_${g}_drying`, "binary_sensor")) === "on";
        const rhCls = rh >= 50 ? "bad" : rh >= 40 ? "warn" : "ok";
        return `<div class="ams">
          <div class="row between small">
            <span class="muted">${g === "ext" ? "External spool" : "AMS " + g}</span>
            <span class="row" style="gap:6px">
              ${drying ? `<span class="pill on" data-e="${this.e(`ams_${g}_remaining_drying_time`)}">Drying ${esc(this.val(this.e(`ams_${g}_remaining_drying_time`)))} min</span>` : ""}
              ${rh >= 0 ? `<span class="pill ${rhCls}" data-e="${hum.entity_id}">💧 ${Math.round(rh)}%${rh >= 50 ? " dry it" : ""}</span>` : ""}
            </span>
          </div>
          <div class="slots" style="${g === "ext" ? "grid-template-columns:repeat(4,1fr)" : ""}">
            ${groups[g].map((t) => this.slotHtml(t, printing)).join("")}
          </div></div>`;
      }).join("");
    }
    slotHtml(t, printing) {
      const s = this.st(t.id);
      const a = s ? s.attributes : {};
      if (!s || a.empty || ["unknown", "unavailable", "Empty", "empty"].includes(s.state)) {
        return `<div class="slot" data-e="${t.id}"><svg class="spool" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="var(--bf-line)" stroke-width="3" stroke-dasharray="4 4"/></svg><div class="nm muted">Empty</div><div class="sub">${t.ext ? "Ext" : "Slot " + t.slot}</div></div>`;
      }
      const col = hex6(a.color);
      const rem = num(a.remain, -1);
      const use = !!a.active;
      const cname = colourName(a);
      const fill = rem >= 0 ? Math.max(4, rem) : 60;
      return `<div class="slot ${use ? "use" : ""}" data-e="${t.id}" title="${esc((a.name || s.state) + (cname ? " · " + cname : ""))}">
        ${use ? `<span class="tag">IN USE</span>` : ""}
        <svg class="spool" viewBox="0 0 40 40"><g class="${use && printing ? "spin" : ""}" style="--sp:3s">
          <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(127,127,127,.35)" stroke-width="1.5"/>
          <circle cx="20" cy="20" r="${7 + 10 * fill / 100}" fill="${col}"/>
          <circle cx="20" cy="20" r="6" fill="#222" stroke="#aaa" stroke-width="1.5"/>
          <rect x="19" y="3" width="2" height="7" fill="rgba(255,255,255,.4)"/></g></svg>
        <div class="nm">${esc(cname || a.type || s.state)}</div>
        <div class="sub">${esc((a.name || "").replace("Bambu ", ""))}</div>
        ${rem >= 0 ? `<div class="bar" style="margin-top:4px"><i style="width:${rem}%;background:${rem < 15 ? "var(--bf-red)" : rem < 30 ? "var(--bf-amber)" : col}"></i></div><div class="sub">${rem}%</div>` : `<div class="sub">? left</div>`}
      </div>`;
    }
    getCardSize() { return 7; }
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
    afterPaint(root) {
      root.querySelectorAll("[data-act-change]").forEach((el) => el.addEventListener("change", (ev) => {
        ev.stopPropagation();
        const k = el.dataset.actChange;
        if (k === "mat") this.ui.mat = el.value;
        if (k === "addMat") this.ui.addMat = el.value;
        this.rerender();
      }));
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
      `;
    }
    buckets(A) {
      const ci = A.colour_info || {};
      const p = this.ui.period;
      if (p === "day" || p === "week") {
        const s = A.series || { dates: [], colours: [] };
        if (p === "day") {
          const n = 30, start = Math.max(0, s.dates.length - n);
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
        <div class="small muted">${trend === null ? "Tap a bar for the colour breakdown." : `This ${per}: <b class="${trend > 0 ? "up" : "down"}">${trend > 0 ? "▲" : "▼"} ${Math.abs(trend)}%</b> vs last ${per} (${fmt(last)} vs ${fmt(prev)}).`}</div>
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
        </div>`;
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
