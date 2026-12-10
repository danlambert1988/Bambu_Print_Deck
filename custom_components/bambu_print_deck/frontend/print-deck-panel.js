/* Bambu Print Deck sidebar page: Live, Controls, Filament, Stats.
 * Finds every printer and every ha-bambulab entity itself (websocket bambu_print_deck/printers), so there is
 * nothing to configure. Uses the Bambu Print Deck cards and Home Assistant's own cards (cameras, graphs).
 */
const TABS = [
  ["live", "Live", "mdi:printer-3d"],
  ["controls", "Controls", "mdi:tune-variant"],
  ["filament", "Filament", "mdi:printer-3d-nozzle"],
  ["stats", "Stats", "mdi:chart-bar"],
];
const PRINTING = ["running", "prepare", "slicing", "init", "pause"];
const AUTO_RX = /print|bambu|3d|filament|ams|nozzle|spool|plate|fume/i;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const titleCase = (s) => String(s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const ago = (iso) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago";
};

const CSS = `
  :host { display: block; min-height: 100vh; background: var(--primary-background-color); color: var(--primary-text-color);
          --bf-accent: var(--primary-color, #00ae42); --bf-red: #ff3b30; --bf-amber: #ffb020; --bf-green: #2ecc71;
          --bf-muted: var(--secondary-text-color, #8a8f98); --bf-line: rgba(127,127,127,.18); --bf-tile: rgba(127,127,127,.08); }
  .top { position: sticky; top: 0; z-index: 4; background: var(--app-header-background-color, var(--primary-background-color));
         color: var(--app-header-text-color, var(--primary-text-color)); border-bottom: 1px solid var(--bf-line); }
  .bar { display: flex; align-items: center; gap: 12px; height: 56px; padding: 0 12px; }
  .bar h1 { font-size: 20px; font-weight: 500; margin: 0; flex: 1; display: flex; align-items: center; gap: 10px; }
  .bar h1 img { width: 28px; height: 28px; }
  .tabs { display: flex; gap: 2px; padding: 0 8px; overflow-x: auto; }
  .tab { border: 0; background: none; color: inherit; font: inherit; font-size: 14px; padding: 10px 16px 12px; cursor: pointer;
         border-bottom: 3px solid transparent; display: flex; gap: 8px; align-items: center; opacity: .75; white-space: nowrap; }
  .tab.sel { border-bottom-color: var(--bf-accent); opacity: 1; font-weight: 600; }
  .tab ha-icon { --mdc-icon-size: 20px; }
  main { padding: 16px; max-width: 1800px; margin: 0 auto; box-sizing: border-box; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
  .stat { background: var(--ha-card-background, var(--card-background-color)); border-radius: var(--ha-card-border-radius, 12px);
          padding: 12px 14px; box-shadow: var(--ha-card-box-shadow, none); border: 1px solid var(--bf-line); cursor: pointer; }
  .stat .l { font-size: 12px; color: var(--bf-muted); }
  .stat .v { font-size: 22px; font-weight: 700; margin-top: 2px; }
  .stat .s { font-size: 12px; color: var(--bf-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(470px, 1fr)); gap: 16px; align-items: start; }
  @media (max-width: 500px) { .grid { grid-template-columns: 1fr; } main { padding: 8px; } }
  .stack { display: flex; flex-direction: column; gap: 12px; }
  .full { grid-column: 1 / -1; }
  .masonry { columns: 470px; column-gap: 16px; }
  .masonry > div { break-inside: avoid; margin-bottom: 16px; display: block; }
  .masonry > div > * + * { margin-top: 10px; }
  .masonry ha-card, .masonry > div > * { display: block; }
  @media (max-width: 500px) { .masonry { columns: 1; } }
  .sect { font-size: 13px; letter-spacing: .12em; text-transform: uppercase; color: var(--bf-muted); margin: 22px 4px 10px; }
  ha-card.c { padding: 14px 16px; }
  .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .between { justify-content: space-between; }
  .muted { color: var(--bf-muted); } .small { font-size: 12px; }
  .title { font-size: 17px; font-weight: 600; }
  .pill { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--bf-tile); }
  .pill.on { color: var(--bf-accent); background: color-mix(in srgb, var(--bf-accent) 20%, transparent); }
  .pill.warn { color: var(--bf-amber); background: color-mix(in srgb, var(--bf-amber) 20%, transparent); }
  .pill.bad { color: var(--bf-red); background: color-mix(in srgb, var(--bf-red) 20%, transparent); }
  .btn { border: 0; cursor: pointer; padding: 9px 14px; border-radius: 12px; background: var(--bf-tile); color: inherit; font: inherit;
         font-weight: 600; display: inline-flex; gap: 8px; align-items: center; transition: transform .1s, background .2s; }
  .btn:hover { background: color-mix(in srgb, var(--bf-accent) 18%, transparent); }
  .btn:active { transform: scale(.97); }
  .btn.on { background: var(--bf-accent); color: var(--text-primary-color, #fff); }
  .btn.danger { color: var(--bf-red); }
  .btn.danger.armed { background: var(--bf-red); color: #fff; animation: arm 1s ease-in-out infinite; }
  .btn[disabled] { opacity: .4; cursor: default; }
  @keyframes arm { 50% { box-shadow: 0 0 0 4px rgba(255,59,48,.35); } }
  .btn ha-icon { --mdc-icon-size: 20px; }
  .ctl { display: grid; grid-template-columns: 1fr; gap: 12px; margin-top: 12px; }
  .grp .lab { font-size: 12px; color: var(--bf-muted); margin-bottom: 6px; }
  .fan { display: grid; grid-template-columns: 110px 1fr 44px; gap: 10px; align-items: center; font-size: 13px; }
  .fan .spin { display: inline-block; }
  .fan .spin.go { animation: sp var(--sp, 1s) linear infinite; }
  @keyframes sp { to { transform: rotate(360deg); } }
  input[type=range] { width: 100%; accent-color: var(--bf-accent); }
  .note { margin-top: 10px; padding: 8px 10px; border-radius: 10px; font-size: 12px; background: color-mix(in srgb, var(--bf-amber) 14%, transparent); color: var(--bf-amber); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td, th { padding: 8px 6px; border-bottom: 1px solid var(--bf-line); text-align: left; }
  th { font-weight: 500; color: var(--bf-muted); font-size: 12px; }
  .empty { padding: 40px; text-align: center; color: var(--bf-muted); }
  .switch { position: relative; width: 40px; height: 22px; border-radius: 11px; background: var(--bf-line); cursor: pointer; transition: background .2s; flex: none; }
  .switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: left .2s; }
  .switch.on { background: var(--bf-accent); } .switch.on::after { left: 21px; }
  .bar6 { height: 6px; border-radius: 3px; background: var(--bf-line); overflow: hidden; margin-top: 4px; }
  .bar6 > i { display: block; height: 100%; border-radius: 3px; transition: width .6s; }
  .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
  .shot { border-radius: 12px; overflow: hidden; background: var(--ha-card-background, var(--card-background-color)); border: 1px solid var(--bf-line); }
  .shot .img { aspect-ratio: 4 / 3; background: var(--bf-tile) center / cover no-repeat; display: grid; place-items: center; color: var(--bf-muted); }
  .shot .cap { padding: 8px 10px; font-size: 12px; }
  .kpi { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .fade { animation: fade .25s ease; } @keyframes fade { from { opacity: 0; transform: translateY(4px); } }
`;

class PrintDeckPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.tab = (location.hash || "#live").slice(1);
    if (!TABS.find((t) => t[0] === this.tab)) this.tab = "live";
    this.deck = null;
    this.cards = [];          // elements that need hass
    this.armed = "";
    this._sig = "";
  }
  set panel(p) { this._panel = p; }
  set narrow(n) { if (this._narrow !== n) { this._narrow = n; this.build(); } }
  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (first) this.start();
    this.cards.forEach((c) => { c.hass = h; });
    if (this.deck) {
      const sig = this.signature();
      if (sig !== this._sig) { this._sig = sig; this.refresh(); }
    }
    const mb = this.shadowRoot.querySelector("ha-menu-button");
    if (mb) { mb.hass = h; mb.narrow = this._narrow; }
  }
  async start() {
    const v = (this._panel && this._panel.config && this._panel.config.version) || "0";
    try { await import(`/bambu_print_deck_static/print-deck-card.js?v=${v}`); } catch (e) { console.error("Bambu Print Deck cards", e); }
    try { this.helpers = await window.loadCardHelpers(); } catch (e) { this.helpers = null; }
    try { this.deck = await this._hass.callWS({ type: "bambu_print_deck/printers" }); } catch (e) { this.deck = { printers: [], error: String(e.message || e) }; }
    this.build();
  }
  // ---------------------------------------------------------------- lookups
  st(id) { return this._hass.states[id]; }
  val(id, d = "") { const s = this.st(id); return s ? s.state : d; }
  ents(p, domain, key) { return p.entities.filter((e) => e.id.startsWith(domain + ".") && (key === undefined || e.key === key || e.id.endsWith("_" + key))); }
  one(p, domain, key) { const e = this.ents(p, domain, key)[0]; return e ? e.id : `${domain}.${p.prefix}_${key}`; }
  summary() { const id = this.deck.summary; if (this.st(id)) return id; return Object.keys(this._hass.states).find((k) => k.endsWith("print_deck_filament_in_stock")) || id; }
  builtins() { return Object.keys(this._hass.states).filter((id) => id.startsWith("switch.") && this.st(id).attributes.bambu_print_deck_auto).sort(); }
  sumAttrs() { const s = this.st(this.summary()); return s ? s.attributes : {}; }
  money(v) { const A = this.sumAttrs(); return (A.currency || "£") + (Number(v) || 0).toFixed(2); }
  autos() { return Object.keys(this._hass.states).filter((id) => id.startsWith("automation.") && (AUTO_RX.test(id) || AUTO_RX.test(this.st(id).attributes.friendly_name || ""))).sort(); }
  signature() {
    // Only things the panel itself draws (cards update themselves).
    if (this.tab === "live") return this.deck.printers.map((p) => [this.val(p.prefix ? `sensor.${p.prefix}_print_status` : ""), this.val(`sensor.${p.prefix}_remaining_time`)].join()).join("|") + this.val(this.summary());
    if (this.tab === "controls") {
      const ids = [];
      this.deck.printers.forEach((p) => p.entities.forEach((e) => { if (/^(light|switch|fan|select|button|number)\./.test(e.id)) ids.push(e.id); }));
      ids.push(...this.autos(), ...this.builtins(), this.summary());
      return ids.map((i) => { const s = this.st(i); return s ? s.state + (s.attributes.percentage ?? "") + (s.attributes.last_triggered || "") + (s.attributes.last_ran || "") + (s.attributes.needs_setup ? "n" : "") : ""; }).join("|")
        + this.deck.printers.map((p) => this.val(`sensor.${p.prefix}_print_status`) + this.val(this.one(p, "binary_sensor", "hybrid_mqtt_control_blocked"))).join() + this.armed;
    }
    return "static";
  }
  // ---------------------------------------------------------------- layout
  build() {
    if (!this._hass) return;
    const logo = "/api/brands/integration/bambu_print_deck/icon.png";
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <div class="top">
        <div class="bar">
          <ha-menu-button></ha-menu-button>
          <h1><img src="${logo}" onerror="this.style.display='none'" alt="">Bambu Print Deck</h1>
        </div>
        <div class="tabs">${TABS.map(([k, l, i]) => `<button class="tab ${this.tab === k ? "sel" : ""}" data-tab="${k}"><ha-icon icon="${i}"></ha-icon>${l}</button>`).join("")}</div>
      </div>
      <main id="main"></main>`;
    const mb = this.shadowRoot.querySelector("ha-menu-button");
    mb.hass = this._hass; mb.narrow = this._narrow;
    this.shadowRoot.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => {
      this.tab = b.dataset.tab; history.replaceState(null, "", "#" + this.tab); this.armed = ""; this.build();
    }));
    this.shadowRoot.getElementById("main").addEventListener("click", (ev) => this.onClick(ev));
    this.shadowRoot.getElementById("main").addEventListener("change", (ev) => this.onChange(ev));
    this.renderTab();
  }
  renderTab() {
    const main = this.shadowRoot.getElementById("main");
    this.cards = [];
    if (!this.deck) { main.innerHTML = `<div class="empty">Loading…</div>`; return; }
    if (!this.deck.printers.length) {
      main.innerHTML = `<div class="empty">No printers yet.<br><span class="small">${this.deck.error ? esc(this.deck.error) : "Open Settings → Devices &amp; services → Bambu Print Deck → Configure and tick your printers."}</span></div>`;
      return;
    }
    main.innerHTML = `<div class="fade" id="tab"></div>`;
    const root = main.querySelector("#tab");
    ({ live: () => this.live(root), controls: () => this.controls(root), filament: () => this.filament(root), stats: () => this.stats(root) })[this.tab]();
    this._sig = this.signature();
  }
  refresh() {
    if (this.tab === "live") { const h = this.shadowRoot.getElementById("deckstats"); if (h) h.innerHTML = this.deckStats(); }
    if (this.tab === "controls") { const c = this.shadowRoot.getElementById("ctlroot"); if (c) c.innerHTML = this.controlsHtml(); }
  }
  card(cfg) {
    let el;
    if (this.helpers) el = this.helpers.createCardElement(cfg);
    else { el = document.createElement(cfg.type.startsWith("custom:") ? cfg.type.slice(7) : `hui-${cfg.type}-card`); el.setConfig && el.setConfig(cfg); }
    el.hass = this._hass;
    this.cards.push(el);
    return el;
  }
  // ---------------------------------------------------------------- LIVE
  deckStats() {
    const ps = this.deck.printers;
    const printing = ps.filter((p) => PRINTING.includes(this.val(`sensor.${p.prefix}_print_status`)));
    let next = null;
    printing.forEach((p) => { const h = parseFloat(this.val(`sensor.${p.prefix}_remaining_time`)); if (isFinite(h) && (!next || h < next.h)) next = { p, h }; });
    const sum = this.st(this.summary());
    const A = sum ? sum.attributes : {};
    const low = (A.reorder || A.low || []).length;
    const today = parseFloat(this.val("sensor.print_deck_used_today", "0")) || 0;
    const fmtH = (h) => (h >= 1 ? Math.floor(h) + "h " : "") + Math.round((h % 1) * 60) + "m";
    const offline = ps.filter((p) => this.val(this.one(p, "binary_sensor", "online")) === "off").length;
    return `
      <div class="stat"><div class="l">Printing</div><div class="v">${printing.length} / ${ps.length}</div><div class="s">${offline ? offline + " offline" : "all online"}</div></div>
      <div class="stat" ${next ? `data-e="sensor.${next.p.prefix}_remaining_time"` : ""}><div class="l">Next to finish</div><div class="v">${next ? fmtH(next.h) : "–"}</div><div class="s">${next ? esc(next.p.name) : "nothing printing"}</div></div>
      <div class="stat" data-e="sensor.print_deck_used_today"><div class="l">Used today</div><div class="v">${Math.round(today)} g</div><div class="s">all printers</div></div>
      <div class="stat" ${sum ? `data-e="${sum.entity_id}"` : ""}><div class="l">Filament in stock</div><div class="v">${sum ? (parseFloat(sum.state) / 1000).toFixed(1) + " kg" : "–"}</div><div class="s">${sum ? ((A.full_rolls || 0) + (A.full_spools || 0)) + " full · " + (A.part_rolls || 0) + " part rolls" : ""}</div></div>
      <div class="stat" data-e="sensor.print_deck_cost_month"><div class="l">Cost, last 30 days</div><div class="v">${this.money(((A.costs || {}).month || {}).total)}</div><div class="s">filament + electricity</div></div>
      <div class="stat" data-tab-go="filament"><div class="l">Running low</div><div class="v" style="color:${low ? "var(--bf-red)" : "inherit"}">${low}</div><div class="s">${low ? "colours to reorder" : "nothing to reorder"}</div></div>`;
  }
  live(root) {
    root.innerHTML = `<div class="stats" id="deckstats">${this.deckStats()}</div><div class="masonry" id="g"></div>`;
    const g = root.querySelector("#g");
    this.deck.printers.forEach((p) => {
      const col = document.createElement("div");
      col.appendChild(this.card({ type: "custom:print-deck-printer", printer: p.prefix, name: p.name }));
      const cam = this.ents(p, "camera")[0];
      if (cam) {
        const st = this.st(cam.id);
        const stream = st && (st.attributes.supported_features & 2);
        const c = this.card({ type: "picture-entity", entity: cam.id, camera_view: stream ? "live" : "auto", show_name: false, show_state: false });
        col.appendChild(c);
      }
      g.appendChild(col);
    });
  }
  // ---------------------------------------------------------------- CONTROLS
  controls(root) { root.innerHTML = `<div id="ctlroot">${this.controlsHtml()}</div>`; }
  controlsHtml() {
    const ps = this.deck.printers;
    const lights = ps.flatMap((p) => this.ents(p, "light").map((e) => e.id));
    const anyOn = lights.some((l) => this.val(l) === "on");
    const autos = this.autos();
    return `
      <div class="row" style="margin-bottom:6px">
        <button class="btn ${anyOn ? "on" : ""}" data-act="lights" data-v="${anyOn ? "off" : "on"}"><ha-icon icon="mdi:lightbulb-group"></ha-icon>${anyOn ? "All lights off" : "All lights on"}</button>
        <button class="btn" data-act="refresh"><ha-icon icon="mdi:refresh"></ha-icon>Refresh all printers</button>
      </div>
      <div class="grid">${ps.map((p) => this.printerControls(p)).join("")}</div>
      <div class="sect">Care</div>
      <div class="grid">${this.careHtml()}</div>
      <div class="sect">Bambu Print Deck automations</div>
      <div class="grid">${this.builtins().map((a) => { const s = this.st(a); const A = s.attributes; const on = s.state === "on";
        return `<ha-card class="c"><div class="row between" style="flex-wrap:nowrap">
          <div class="row" style="flex-wrap:nowrap;gap:12px;min-width:0"><ha-icon icon="${A.icon || "mdi:robot"}" style="color:${on ? "var(--bf-accent)" : "var(--bf-muted)"}"></ha-icon>
            <div style="min-width:0"><div style="font-weight:600">${esc(A.friendly_name.replace(/^Bambu Print Deck /, ""))}</div><div class="small muted">${esc(A.description || "")}</div></div></div>
          <div class="switch ${on ? "on" : ""}" data-act="toggle" data-id="${a}"></div></div>
          <div class="row small muted" style="margin-top:8px;justify-content:space-between">
            <span>${A.notifies ? "Notifies: " + esc(A.notifies.map((n) => n.replace(/^mobile_app_/, "").replace(/_/g, " ")).join(", ")) : ""}</span>
            <span>Last ran: ${ago(A.last_ran)}</span></div>
          ${A.needs_setup ? `<div class="note" data-act="settings" style="cursor:pointer">Pick your extractor first: tap here, then Configure.</div>` : ""}
        </ha-card>`; }).join("")}</div>
      <div class="row" style="margin-top:10px"><button class="btn" data-act="settings"><ha-icon icon="mdi:cog"></ha-icon>Settings: phones, extractor, warning levels</button></div>
      ${autos.length ? `<div class="sect">Your other printer automations</div><ha-card class="c"><table>
        <tr><th>Automation</th><th>Last ran</th><th></th><th style="text-align:right">On</th></tr>
        ${autos.map((a) => { const s = this.st(a); return `<tr>
          <td data-e="${a}" style="cursor:pointer">${esc(s.attributes.friendly_name || a)}</td>
          <td class="small muted">${ago(s.attributes.last_triggered)}</td>
          <td><button class="btn" style="padding:5px 10px" data-act="run" data-id="${a}"><ha-icon icon="mdi:play"></ha-icon>Run</button></td>
          <td style="text-align:right"><div class="switch ${s.state === "on" ? "on" : ""}" data-act="toggle" data-id="${a}"></div></td></tr>`; }).join("")}
      </table></ha-card>` : ""}`;
  }
  careHtml() {
    const A = this.sumAttrs();
    const M = A.maintenance || {};
    return this.deck.printers.map((p) => {
      const tasks = M[p.name] || [];
      const hrs = (A.printer_hours || {})[p.name] || 0;
      const due = tasks.filter((t) => t.due).length;
      return `<ha-card class="c"><div class="row between"><div class="title">${esc(p.name)}</div>
        <span class="pill ${due ? "warn" : "on"}">${due ? due + " due" : "All good"} · ${Math.round(hrs)} h printed</span></div>
        ${tasks.map((t) => `<div style="margin-top:10px"><div class="row between small"><span>${esc(t.name)}</span>
          <span class="row" style="gap:8px"><span class="muted">${Math.round(t.since_h)} / ${t.every_h} h</span>
          ${t.due || t.pct >= 80 ? `<button class="btn" style="padding:4px 10px" data-act="maint" data-p="${esc(p.name)}" data-t="${t.key}"><ha-icon icon="mdi:check"></ha-icon>Done</button>` : ""}</span></div>
          <div class="bar6"><i style="width:${t.pct}%;background:${t.due ? "var(--bf-red)" : t.pct >= 80 ? "var(--bf-amber)" : "var(--bf-accent)"}"></i></div></div>`).join("")}
      </ha-card>`;
    }).join("");
  }
  printerControls(p) {
    const status = this.val(`sensor.${p.prefix}_print_status`, "unknown");
    const printing = PRINTING.includes(status);
    const paused = status === "pause";
    const blocked = this.val(this.one(p, "binary_sensor", "hybrid_mqtt_control_blocked")) === "on";
    const btn = (key) => this.ents(p, "button", key)[0];
    const pause = btn("pause"), resume = btn("resume"), stop = btn("stop");
    const otherButtons = this.ents(p, "button").filter((e) => !["pause", "resume", "stop"].includes(e.key));
    const toggles = [...this.ents(p, "light"), ...this.ents(p, "switch")];
    const selects = this.ents(p, "select");
    const fans = this.ents(p, "fan");
    const numbers = this.ents(p, "number");
    const armedStop = this.armed === "stop:" + p.prefix;
    const pill = status === "running" ? "on" : paused ? "warn" : ["failed", "offline"].includes(status) ? "bad" : "";
    const name = (e) => esc(e.name || titleCase(e.key || e.id.split(".")[1].replace(p.prefix + "_", "")));
    return `<ha-card class="c">
      <div class="row between"><div class="title">${esc(p.name)}</div><span class="pill ${pill}" data-e="sensor.${p.prefix}_print_status" style="cursor:pointer">${esc((window.__printDeckStatus || titleCase)(status))}</span></div>
      <div class="ctl">
        ${pause || resume || stop ? `<div class="grp"><div class="lab">Print</div><div class="row">
          ${paused ? (resume ? `<button class="btn on" data-act="press" data-id="${resume.id}"><ha-icon icon="mdi:play"></ha-icon>Resume</button>` : "")
                   : (pause ? `<button class="btn" data-act="press" data-id="${pause.id}" ${status === "running" ? "" : "disabled"}><ha-icon icon="mdi:pause"></ha-icon>Pause</button>` : "")}
          ${stop ? `<button class="btn danger ${armedStop ? "armed" : ""}" data-act="stop" data-id="${stop.id}" data-p="${p.prefix}" ${printing ? "" : "disabled"}><ha-icon icon="mdi:stop"></ha-icon>${armedStop ? "Tap again to stop" : "Stop"}</button>` : ""}
        </div></div>` : ""}
        ${toggles.length ? `<div class="grp"><div class="lab">Switches</div><div class="row">
          ${toggles.map((e) => { const on = this.val(e.id) === "on"; return `<button class="btn ${on ? "on" : ""}" data-act="toggle" data-id="${e.id}" ${this.val(e.id) === "unavailable" ? "disabled" : ""}><ha-icon icon="${e.id.startsWith("light.") ? "mdi:lightbulb" + (on ? "" : "-outline") : /camera/.test(e.id) ? "mdi:cctv" : "mdi:toggle-switch" + (on ? "" : "-off")}"></ha-icon>${name(e)}</button>`; }).join("")}
        </div></div>` : ""}
        ${selects.map((e) => { const s = this.st(e.id); if (!s) return ""; return `<div class="grp"><div class="lab">${name(e)}</div><div class="row">
          ${(s.attributes.options || []).map((o) => `<button class="btn ${s.state === o ? "on" : ""}" data-act="select" data-id="${e.id}" data-v="${esc(o)}" ${s.state === "unavailable" ? "disabled" : ""}>${esc(titleCase(o))}</button>`).join("")}
        </div></div>`; }).join("")}
        ${fans.length ? `<div class="grp"><div class="lab">Fans</div>${fans.map((e) => { const s = this.st(e.id) || { state: "off", attributes: {} }; const pc = s.state === "on" ? (s.attributes.percentage ?? 100) : 0;
          return `<div class="fan"><span data-e="${e.id}" style="cursor:pointer"><span class="spin ${pc ? "go" : ""}" style="--sp:${pc ? Math.max(.25, 1.6 - pc / 70) : 1}s"><ha-icon icon="mdi:fan" style="--mdc-icon-size:18px"></ha-icon></span> ${name(e)}</span>
            <input type="range" min="0" max="100" step="10" value="${pc}" data-act="fan" data-id="${e.id}" ${s.state === "unavailable" ? "disabled" : ""}><b>${pc}%</b></div>`; }).join("")}</div>` : ""}
        ${numbers.map((e) => { const s = this.st(e.id); if (!s) return ""; return `<div class="grp"><div class="lab">${name(e)}</div><div class="row">
          <input type="number" value="${esc(s.state)}" min="${s.attributes.min ?? ""}" max="${s.attributes.max ?? ""}" step="${s.attributes.step ?? 1}" data-act="number" data-id="${e.id}" style="width:110px;padding:6px 8px;border-radius:8px;border:1px solid var(--bf-line);background:var(--bf-tile);color:inherit"> <span class="small muted">${esc(s.attributes.unit_of_measurement || "")}</span></div></div>`; }).join("")}
        ${otherButtons.length ? `<div class="grp"><div class="lab">Actions</div><div class="row">${otherButtons.map((e) => `<button class="btn" data-act="press" data-id="${e.id}"><ha-icon icon="mdi:gesture-tap-button"></ha-icon>${name(e)}</button>`).join("")}</div></div>` : ""}
      </div>
      ${blocked || !(pause || stop) ? `<div class="note">Print controls are limited on this printer${blocked ? ": it's in cloud mode, which blocks local control" : ""}. Turn on LAN Only plus Developer Mode on the printer's screen to get pause, stop, speed and fans here.</div>` : ""}
    </ha-card>`;
  }
  // ---------------------------------------------------------------- FILAMENT / STATS
  filament(root) {
    const A = this.sumAttrs();
    const rows = (A.colours || []).filter((r) => (A.reorder || []).includes(r.key));
    const sm = A.spoolman;
    const top = document.createElement("div");
    top.innerHTML = `
      ${rows.length ? `<ha-card class="c" style="margin-bottom:16px"><div class="row between"><div class="title">Shopping list</div>
        <span class="small muted">Also in your to-do lists as Print Deck shopping list</span></div>
        <table style="margin-top:6px"><tr><th>Colour</th><th>Runs out</th><th>Use</th><th>Left</th><th></th></tr>
        ${rows.map((r) => `<tr><td><span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${r.hex};vertical-align:middle;margin-right:8px"></span>${esc(r.material.replace("Bambu ", ""))} ${esc(r.colour)}</td>
          <td>${r.days_left === null || r.days_left === undefined ? "<b style='color:var(--bf-red)'>now</b>" : "in about " + r.days_left + " days"}</td>
          <td class="small muted">${r.avg_g_day} g a day</td><td>${r.stock_g} g</td>
          <td style="text-align:right"><button class="btn" style="padding:5px 10px" data-act="ordered" data-k="${r.key}"><ha-icon icon="mdi:cart-check"></ha-icon>Ordered</button></td></tr>`).join("")}
        </table></ha-card>` : ""}
      ${sm ? `<div class="row" style="margin-bottom:12px"><span class="pill ${sm.ok ? "on" : "bad"}">Spoolman ${sm.ok ? "connected · " + sm.linked + " spools linked" : "not reachable"}</span>
        <button class="btn" style="padding:5px 10px" data-act="sync"><ha-icon icon="mdi:sync"></ha-icon>Sync now</button></div>` : ""}`;
    root.appendChild(top);
    const g = document.createElement("div");
    g.className = "stack";
    const stock = this.card({ type: "custom:print-deck-stock", entity: this.summary() });
    stock.setAttribute("full", "");
    g.appendChild(stock);
    root.appendChild(g);
  }
  stats(root) {
    root.innerHTML = `<div class="stack" id="s"></div>`;
    const s = root.querySelector("#s");
    const A = this.sumAttrs();
    const C = A.costs || {};
    const head = document.createElement("div");
    const succ = A.success || {};
    head.innerHTML = `<div class="kpi" style="margin-bottom:16px">
      ${[["week", "Last 7 days"], ["month", "Last 30 days"], ["year", "Last 12 months"]].map(([k, l]) => { const c = C[k] || {};
        return `<div class="stat" data-e="sensor.print_deck_cost_month"><div class="l">Cost, ${l.toLowerCase()}</div><div class="v">${this.money(c.total)}</div>
          <div class="s">${this.money(c.filament)} filament · ${this.money(c.energy)} power (${(c.kwh || 0).toFixed(1)} kWh)</div></div>`; }).join("")}
      ${Object.entries(succ).map(([p, r]) => `<div class="stat"><div class="l">${esc(p)} success, 30 days</div>
        <div class="v" style="color:${r.rate >= 90 ? "var(--bf-green)" : r.rate >= 70 ? "var(--bf-amber)" : "var(--bf-red)"}">${r.rate === null ? "–" : r.rate + "%"}</div>
        <div class="s">${r.done} done · ${r.failed} failed · ${r.cancelled} cancelled</div></div>`).join("")}
    </div>`;
    s.appendChild(head);
    s.appendChild(this.card({ type: "custom:print-deck-usage", entity: this.summary() }));
    const ps = this.deck.printers;
    const used = ps.map((p) => Object.keys(this._hass.states).find((k) => k.startsWith("sensor.") && k.includes("print_deck") && k.endsWith("_used") && this._hass.states[k].attributes.friendly_name && this._hass.states[k].attributes.friendly_name.includes(p.name + " filament"))).filter(Boolean);
    const hum = ps.flatMap((p) => p.entities.filter((e) => /^sensor\..*_ams_\d+_humidity$/.test(e.id)).map((e) => ({ entity: e.id, name: p.name + " AMS " + e.id.match(/_ams_(\d+)_/)[1] })));
    const hours = ps.map((p) => p.entities.find((e) => e.key === "total_usage" || e.id.endsWith("_total_usage"))).filter(Boolean);
    const sect = (t) => { const d = document.createElement("div"); d.className = "sect"; d.textContent = t; s.appendChild(d); };
    const grid = () => { const d = document.createElement("div"); d.className = "grid"; s.appendChild(d); return d; };
    if (used.length) {
      sect("Grams per printer per day");
      s.appendChild(this.card({ type: "statistics-graph", title: "Filament used per day", entities: used, period: "day", days_to_show: 30, stat_types: ["change"], chart_type: "bar" }));
    }
    if (hum.length) {
      sect("AMS humidity");
      s.appendChild(this.card({ type: "statistics-graph", title: "Humidity in each AMS (dry filament below 40%)", entities: hum, period: "hour", days_to_show: 7, stat_types: ["mean"], chart_type: "line" }));
    }
    const jobs = (A.jobs || []).slice(0, 24);
    if (jobs.length) {
      sect("Print history");
      const gal = document.createElement("div");
      gal.className = "gallery";
      const ci = A.colour_info || {};
      gal.innerHTML = jobs.map((j) => `<div class="shot"><div class="img" data-job="${esc(j.id || "")}">${j.photo ? "" : '<ha-icon icon="mdi:image-off-outline"></ha-icon>'}</div>
        <div class="cap"><div class="row between"><b style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px">${esc(j.task || "Print")}</b>
          <span class="pill ${j.status === "finish" ? "on" : j.status === "failed" ? "bad" : "warn"}" style="font-size:10px">${j.status === "finish" ? "Done" : titleCase(j.status)}</span></div>
          <div class="muted" style="margin-top:4px">${esc(j.printer)} · ${new Date(j.end).toLocaleDateString([], { day: "numeric", month: "short" })} · ${Math.round(j.grams || 0)} g${j.cost !== undefined ? " · " + this.money(j.cost) : ""}</div>
          <div class="row" style="gap:3px;margin-top:4px">${Object.keys(j.by_colour || {}).map((k) => `<span title="${esc((ci[k] || {}).colour || k)}" style="width:10px;height:10px;border-radius:50%;background:${(ci[k] || {}).hex || "#888"}"></span>`).join("")}</div></div></div>`).join("");
      s.appendChild(gal);
      const want = jobs.filter((j) => j.photo && j.id).map((j) => j.id);
      if (want.length) this._hass.callWS({ type: "bambu_print_deck/photos", jobs: want }).then((urls) => {
        gal.querySelectorAll("[data-job]").forEach((el) => { const u = urls[el.dataset.job]; if (u) el.style.backgroundImage = `url("${u}")`; });
      }).catch(() => {});
    }
    const g = grid();
    if (hours.length) g.appendChild(this.card({ type: "entities", title: "Printer hours", entities: hours.map((h, i) => ({ entity: h.id, name: ps.find((p) => p.entities.includes(h)).name })) }));
    g.appendChild(this.card({ type: "entities", title: "Usage", entities: [
      { entity: "sensor.print_deck_used_today", name: "Today" }, { entity: "sensor.print_deck_used_week", name: "Last 7 days" },
      { entity: "sensor.print_deck_used_month", name: "Last 30 days" }, { entity: "sensor.print_deck_used_year", name: "Last 12 months" }] }));
  }
  // ---------------------------------------------------------------- actions
  call(d, s, data) { return this._hass.callService(d, s, data).catch((e) => console.error(e)); }
  onClick(ev) {
    const t = ev.composedPath().find((n) => n.dataset && (n.dataset.act || n.dataset.e || n.dataset.tabGo));
    if (!t || t.disabled) return;
    if (t.dataset.tabGo) { this.tab = t.dataset.tabGo; history.replaceState(null, "", "#" + this.tab); this.build(); return; }
    if (t.dataset.e && !t.dataset.act) {
      ev.stopPropagation();
      const e = new Event("hass-more-info", { bubbles: true, composed: true }); e.detail = { entityId: t.dataset.e }; this.dispatchEvent(e); return;
    }
    const id = t.dataset.id;
    switch (t.dataset.act) {
      case "press": this.call("button", "press", { entity_id: id }); break;
      case "stop":
        if (this.armed === "stop:" + t.dataset.p) { this.armed = ""; this.call("button", "press", { entity_id: id }); }
        else { this.armed = "stop:" + t.dataset.p; setTimeout(() => { if (this.armed === "stop:" + t.dataset.p) { this.armed = ""; this.refresh(); } }, 4000); }
        this.refresh(); break;
      case "toggle": this.call("homeassistant", "toggle", { entity_id: id }); break;
      case "select": this.call("select", "select_option", { entity_id: id, option: t.dataset.v }); break;
      case "run": this.call("automation", "trigger", { entity_id: id }); break;
      case "maint": this.call("bambu_print_deck", "maintenance_done", { printer: t.dataset.p, task: t.dataset.t }); break;
      case "ordered": this.call("todo", "update_item", { entity_id: "todo.print_deck_shopping_list", item: t.dataset.k, status: "completed" }); break;
      case "sync": this.call("bambu_print_deck", "spoolman_sync", {}); break;
      case "settings": history.pushState(null, "", "/config/integrations/integration/bambu_print_deck"); window.dispatchEvent(new CustomEvent("location-changed")); break;
      case "lights": this.call("light", t.dataset.v === "on" ? "turn_on" : "turn_off", { entity_id: this.deck.printers.flatMap((p) => this.ents(p, "light").map((e) => e.id)) }); break;
      case "refresh": this.deck.printers.forEach((p) => { const b = this.ents(p, "button", "force_refresh")[0]; if (b) this.call("button", "press", { entity_id: b.id }); }); break;
    }
  }
  onChange(ev) {
    const t = ev.composedPath()[0];
    if (!t.dataset) return;
    if (t.dataset.act === "fan") {
      const v = parseInt(t.value, 10);
      this.call("fan", v ? "set_percentage" : "turn_off", v ? { entity_id: t.dataset.id, percentage: v } : { entity_id: t.dataset.id });
    }
    if (t.dataset.act === "number") this.call("number", "set_value", { entity_id: t.dataset.id, value: parseFloat(t.value) });
  }
}
if (!customElements.get("print-deck-panel")) customElements.define("print-deck-panel", PrintDeckPanel);
