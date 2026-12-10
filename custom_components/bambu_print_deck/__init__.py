"""Bambu Print Deck: filament usage, spools and stock across every Bambu Lab printer in Home Assistant.

Builds on the ha-bambulab integration (bambu_lab): it reads that integration's entities and never talks
to a printer itself.
"""
from __future__ import annotations

import json
import logging
import re
from pathlib import Path

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import Event, HomeAssistant, ServiceCall, callback
from homeassistant.helpers import config_validation as cv, device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import (CONF_ENERGY, CONF_NAMES, CONF_PRICE_ENTITY, CONF_PRICE_KG, CONF_PRICE_KWH, CONF_PRINTERS,
                    CONF_SPOOLMAN, DOMAIN, ENDED, PRINTING, SIGNAL_NEW_COLOUR, SIGNAL_UPDATE, STORE_VERSION)
from .automations import DeckAutomations
from .ledger import Colours, Ledger

_LOGGER = logging.getLogger(__name__)
PLATFORMS = [Platform.SENSOR, Platform.SWITCH, Platform.TODO]
PHOTO_DIR = "bambu_print_deck/photos"        # under the config folder, served only to signed-in users
KEEP_PHOTOS = 300
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

KEYS = {"print_status": "status", "print_weight": "weight", "active_tray": "active", "task_name": "task",
        "subtask_name": "task", "print_progress": "progress", "total_usage_hours": "hours"}
TRAYS = {"tray", "external_spool"}


def slot_label(entity_id: str) -> str:
    m = re.search(r"_ams_(\d+)_tray_(\d+)$", entity_id)
    if m:
        return "AMS%s T%s" % m.groups()
    m = re.search(r"_ams_(\d+)_", entity_id)
    return "External" if "externalspool" in entity_id else ("AMS%s" % m.group(1) if m else entity_id)


def resolve_printers(hass: HomeAssistant, entry_ids: list, names: dict) -> list:
    """For each chosen ha-bambulab entry: its status, weight, task, active-tray and tray entities."""
    reg = er.async_get(hass)
    dreg = dr.async_get(hass)
    out = []
    for eid in entry_ids:
        p = {"entry_id": eid, "trays": {}, "entities": []}
        for ent in er.async_entries_for_config_entry(reg, eid):
            if ent.platform != "bambu_lab" or ent.disabled_by:
                continue
            p["entities"].append({"id": ent.entity_id, "key": ent.translation_key or "",
                                  "name": ent.name or ent.original_name or "", "cat": ent.entity_category or ""})
            if ent.translation_key in KEYS:
                p[KEYS[ent.translation_key]] = ent.entity_id
                if ent.translation_key == "print_status" and ent.device_id:
                    dev = dreg.async_get(ent.device_id)
                    p["device"] = (dev.name_by_user or dev.name) if dev else eid
            elif ent.translation_key in TRAYS:
                p["trays"][ent.entity_id] = slot_label(ent.entity_id)
        if "status" in p:
            if not p.get("device"):
                src = hass.config_entries.async_get_entry(eid)
                p["device"] = src.title if src else eid
            p["prefix"] = p["status"].removeprefix("sensor.").removesuffix("_print_status")
            p["model"] = str(p.get("device") or eid).split("_")[0].upper()
            out.append(p)
    # Default names: the model ("P1S"), plus the serial's last 4 when two printers share a model.
    models = [str(p.get("device") or p["entry_id"]).split("_")[0].upper() for p in out]
    for p, model in zip(out, models):
        dev = str(p.get("device") or p["entry_id"])
        p["name"] = names.get(p["entry_id"]) or (model if models.count(model) == 1 else "%s %s" % (model, dev[-4:].upper()))
    return out


class PrintDeck:
    def __init__(self, hass: HomeAssistant, entry: ConfigEntry):
        self.hass = hass
        self.entry = entry
        self.store = Store(hass, STORE_VERSION, f"{DOMAIN}.{entry.entry_id}")
        self.ledger: Ledger | None = None
        self.printers: list = []
        self.unsubs: list = []
        self.known_colours: set = set()
        self.autos = DeckAutomations(hass, self)
        self.spoolman = None
        self._tasks: set = set()
        self._covers: dict = {}                  # model preview kept from the start of each print

    async def start(self) -> None:
        raw = await self.hass.async_add_executor_job((Path(__file__).parent / "frontend" / "bambu_colors.json").read_text)
        self.ledger = Ledger(Colours(json.loads(raw)), await self.store.async_load())
        opts = {**self.entry.data, **self.entry.options}
        self.opts = opts
        self.ledger.prices = {"_default": float(opts.get(CONF_PRICE_KG, 20.0)), **(opts.get("material_prices") or {})}
        self.printers = resolve_printers(self.hass, opts.get(CONF_PRINTERS, []), opts.get(CONF_NAMES, {}))
        names = self.ledger.data.setdefault("printer_names", {})      # entry_id -> name it was logged under
        renamed = False
        for p in self.printers:
            was = names.get(p["entry_id"])
            if was and was != p["name"]:
                self.ledger.rename_printer(was, p["name"])
                renamed = True
            names[p["entry_id"]] = p["name"]
        self.known_colours = set(self.ledger.data["totals"])
        if renamed:
            self.save()
        watch = []
        for p in self.printers:
            watch += [p["status"], *p["trays"], *self.autos.watch_ids(p)] + ([p["hours"]] if p.get("hours") else [])
            self.scan(p, printing=False)               # baseline: register spools, no usage
            self.sync_hours(p)
            st = self.hass.states.get(p["status"])
            if st and st.state in PRINTING and p["name"] not in self.ledger.data["current"]:
                self.ledger.job_start(p["name"], self.task(p), dt_util.now(), self.progress(p))
                self._bg(self._remember_cover(p))
        if opts.get(CONF_ENERGY):
            self.unsubs.append(async_track_state_change_event(self.hass, [opts[CONF_ENERGY]], self._energy))
        if opts.get(CONF_SPOOLMAN):
            from .spoolman import Spoolman
            self.spoolman = Spoolman(self.hass, opts[CONF_SPOOLMAN], self.ledger)
            self._bg(self.spoolman.sync_spools())
        self.unsubs.append(async_track_state_change_event(self.hass, sorted(set(watch)), self._changed))
        self.unsubs.append(async_track_time_change(self.hass, self._weekly, hour=18, minute=0, second=0))
        self.autos._fume_check()
        self.unsubs.append(async_track_time_change(self.hass, self._midnight, hour=0, minute=0, second=5))
        self.save()

    def stop(self) -> None:
        self.autos.stop()
        for t in list(self._tasks):
            t.cancel()
        for u in self.unsubs:
            u()
        self.unsubs.clear()

    # ------------------------------------------------------------------ helpers
    def state(self, entity_id):
        return self.hass.states.get(entity_id) if entity_id else None

    def task(self, p) -> str:
        st = self.state(p.get("task"))
        return st.state if st and st.state not in ("unknown", "unavailable") else ""

    def progress(self, p) -> float:
        st = self.state(p.get("progress"))
        try:
            return float(st.state)
        except (AttributeError, TypeError, ValueError):
            return 0.0

    def sync_hours(self, p) -> None:
        """Print hours from the printer's own counter when it has one (maintenance runs off these)."""
        st = self.state(p.get("hours"))
        try:
            hrs = float(st.state)
        except (AttributeError, TypeError, ValueError):
            hrs = None
        self.ledger.set_hours(p["name"], hrs)

    def printing(self, p) -> bool:
        st = self.state(p["status"])
        return bool(st and st.state in PRINTING)

    def scan(self, p, printing: bool) -> None:
        now = dt_util.now()
        present = []
        for eid, slot in p["trays"].items():
            st = self.state(eid)
            if st is None:
                continue
            self.ledger.observe_tray(p["name"], slot, dict(st.attributes), now, printing)
            u = st.attributes.get("tray_uuid")
            present.append(u if u and u != "0" * 32 else "manual:%s:%s" % (p["name"], slot))
        self.ledger.unload_missing(p["name"], present)

    def save(self) -> None:
        self.store.async_delay_save(lambda: self.ledger.data, 10)
        new = set(self.ledger.data["totals"]) - self.known_colours
        if new:
            self.known_colours |= new
            async_dispatcher_send(self.hass, SIGNAL_NEW_COLOUR, sorted(new))
        async_dispatcher_send(self.hass, SIGNAL_UPDATE)

    # ------------------------------------------------------------------ events
    @callback
    def _changed(self, event: Event) -> None:
        eid = event.data["entity_id"]
        new, old = event.data.get("new_state"), event.data.get("old_state")
        if new is None:
            return
        now = dt_util.now()
        for p in self.printers:
            if eid == p["status"]:
                was = old.state if old else ""
                if new.state in PRINTING and was not in PRINTING and p["name"] in self.ledger.data["current"]:
                    pass                                   # back from a dropout (offline/unavailable) mid-print: same job
                elif new.state in PRINTING and was not in PRINTING:
                    self.ledger.job_start(p["name"], self.task(p), now, 0.0)
                    self._bg(self._remember_cover(p))
                elif new.state in ENDED and p["name"] in self.ledger.data["current"]:
                    self.scan(p, printing=True)        # catch the last drop before closing the job
                    w = self.state(p.get("weight"))
                    try:
                        exact = float(w.state) if w else None
                    except (TypeError, ValueError):
                        exact = None
                    act = self.feeding(p)
                    status = "failed" if new.state == "failed" else ("cancelled" if new.state == "idle" else "finish")
                    cur = self.ledger.data["current"].get(p["name"])
                    if cur is not None and not cur.get("task"):
                        cur["task"] = self.task(p)
                    job = self.ledger.job_end(p["name"], status, now, exact, dict(act.attributes) if act else None)
                    self.sync_hours(p)
                    if job:
                        self._job_ended(p, job)
                self.save()
                self._auto(self.autos.status_changed, p, old.state if old else "", new.state)
                return
            if eid == p.get("hours"):
                self.sync_hours(p)                     # printer came online (or its counter moved): care clocks use it
                self.save()
                return
            if eid in p["trays"]:
                self.ledger.observe_tray(p["name"], p["trays"][eid], dict(new.attributes), now, self.printing(p))
                self.save()
                return
            if eid in self.autos.watch_ids(p):
                self._auto(self.autos.other_changed, p, eid, new, old)
                return

    def feeding(self, p: dict):
        """The tray that fed the print: the printer's active-tray sensor, or failing that (some printers report
        'Empty' there while printing) whichever AMS tray says it is active."""
        act = self.state(p.get("active"))
        if act and act.attributes.get("tray_uuid") is not None and act.state not in ("Empty", "unknown", "unavailable", "?"):
            return act
        for tid in p["trays"]:
            st = self.state(tid)
            if st and st.attributes.get("active") and not st.attributes.get("empty"):
                return st
        return act

    # ------------------------------------------------------------------ after a print
    def _bg(self, coro) -> None:
        t = self.hass.async_create_background_task(coro, "bambu_print_deck")
        self._tasks.add(t)
        t.add_done_callback(self._tasks.discard)

    def _job_ended(self, p: dict, job: dict) -> None:
        self._bg(self._photo(p, job))
        if self.spoolman:
            self._bg(self.spoolman.book_job(job))
        self._auto(self.autos.maintenance_check, p)
        self.check_reorder()

    def check_reorder(self) -> None:
        from .const import CONF_REORDER_DAYS
        self._auto(self.autos.reorder_check, self.ledger.reorder(dt_util.now().date(), int(self.opts.get(CONF_REORDER_DAYS, 14))))

    async def _cover(self, p: dict) -> bytes | None:
        """The slicer's preview of the model on the plate (ha-bambulab's cover image), drawn in the filament colour."""
        ent = next((e["id"] for e in p["entities"] if e["id"].startswith("image.") and (e.get("key") == "cover_image" or "cover" in e["id"])), None)
        if not ent:
            return None
        try:
            from homeassistant.components.image import async_get_image
            img = await async_get_image(self.hass, ent, timeout=15)
            return img.content or None
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("Bambu Print Deck: no cover for %s: %s", p["name"], err)
            return None

    async def _remember_cover(self, p: dict) -> None:
        """Kept from the start of a print in case the printer has moved on by the time it ends."""
        if (data := await self._cover(p)):
            self._covers[p["name"]] = data

    async def _photo(self, p: dict, job: dict) -> None:
        """Keep the model preview (shown on the history card) and a camera picture of the finished plate (shown on tap)."""
        cover = await self._cover(p) or self._covers.pop(p["name"], None)
        self._covers.pop(p["name"], None)
        shot = None
        cam = next((e["id"] for e in p["entities"] if e["id"].startswith("camera.")), None)
        if cam:
            try:
                from homeassistant.components.camera import async_get_image
                shot = (await async_get_image(self.hass, cam, timeout=20)).content
            except Exception as err:  # noqa: BLE001
                _LOGGER.debug("Bambu Print Deck: no photo for %s: %s", job.get("id"), err)
        if not cover and not shot:
            return
        folder = Path(self.hass.config.path(PHOTO_DIR))

        def write() -> None:
            folder.mkdir(parents=True, exist_ok=True)
            if shot:
                (folder / f"{job['id']}.jpg").write_bytes(shot)
            if cover:
                (folder / f"{job['id']}.cover").write_bytes(cover)
            for pat in ("*.jpg", "*.cover"):
                files = sorted(folder.glob(pat), key=lambda f: f.stat().st_mtime)
                for old in files[:-KEEP_PHOTOS]:
                    old.unlink(missing_ok=True)

        await self.hass.async_add_executor_job(write)
        job["photo"] = bool(shot)
        job["cover"] = bool(cover)
        self.save()

    def price_kwh(self) -> float:
        ent = self.opts.get(CONF_PRICE_ENTITY)
        if ent:
            st = self.state(ent)
            try:
                v = float(st.state)
                return v / 100.0 if v > 5 else v           # pence -> pounds when a tariff sensor reports pence
            except (AttributeError, TypeError, ValueError):
                pass
        return float(self.opts.get(CONF_PRICE_KWH, 0.25))

    @callback
    def _energy(self, event: Event) -> None:
        new, old = event.data.get("new_state"), event.data.get("old_state")
        try:
            delta = float(new.state) - float(old.state)
        except (AttributeError, TypeError, ValueError):
            return
        unit = (new.attributes.get("unit_of_measurement") or "kWh").lower()
        if unit == "wh":
            delta /= 1000.0
        if not 0 < delta < 5:                              # meter resets and jumps are not usage
            return
        printing = [p["name"] for p in self.printers if self.printing(p)]
        if printing:
            self.ledger.add_energy(printing, delta, self.price_kwh(), dt_util.now())
            self.save()

    @callback
    def _weekly(self, now) -> None:
        if now.weekday() == 6:                             # Sunday 18:00
            self._auto(self.autos.weekly_report)

    def _auto(self, fn, *args) -> None:
        try:
            fn(*args)
        except Exception:  # noqa: BLE001 - an automation must never stop the filament ledger
            _LOGGER.exception("Bambu Print Deck automation failed")

    @callback
    def _midnight(self, _now) -> None:
        for p in self.printers:
            self.sync_hours(p)
        self.check_reorder()
        async_dispatcher_send(self.hass, SIGNAL_UPDATE)


ADD_STOCK = vol.Schema({vol.Required("material"): cv.string, vol.Required("colour"): cv.string,
                        vol.Optional("rolls", default=1): vol.Coerce(int),
                        vol.Optional("roll_g", default=1000): vol.Coerce(float),
                        vol.Optional("hex"): cv.string})
ADJUST = vol.Schema({vol.Required("spool_id"): cv.string, vol.Optional("remain_g"): vol.Coerce(float),
                     vol.Optional("finished", default=False): cv.boolean})


CARD_URL = "/bambu_print_deck_static"
PHOTO_URL = "/api/bambu_print_deck/photo"


class PhotoView(HomeAssistantView):
    """Finished-plate photos. Signed-in users only (the panel asks for short-lived signed links)."""
    url = PHOTO_URL + "/{job_id}"
    name = "api:bambu_print_deck:photo"
    requires_auth = True

    async def get(self, request, job_id: str):
        from aiohttp import web
        kind = request.query.get("kind", "photo")
        if not re.fullmatch(r"[a-z0-9_]+-\d{14}", job_id) or kind not in ("photo", "cover"):
            return web.Response(status=404)
        hass = request.app["hass"]
        f = Path(hass.config.path(PHOTO_DIR)) / f"{job_id}.{'jpg' if kind == 'photo' else 'cover'}"
        if not await hass.async_add_executor_job(f.exists):
            return web.Response(status=404)
        data = await hass.async_add_executor_job(f.read_bytes)
        ctype = "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
        return web.Response(body=data, content_type=ctype, headers={"Cache-Control": "private, max-age=86400"})


@websocket_api.websocket_command({vol.Required("type"): "bambu_print_deck/photos", vol.Required("jobs"): [str]})
@callback
def ws_photos(hass: HomeAssistant, connection, msg) -> None:
    from datetime import timedelta
    from homeassistant.components.http.auth import async_sign_path
    def sign(j: str, kind: str) -> str:
        return async_sign_path(hass, f"{PHOTO_URL}/{j}?kind={kind}", timedelta(hours=1), refresh_token_id=connection.refresh_token_id)
    urls = {j: {"photo": sign(j, "photo"), "cover": sign(j, "cover")} for j in msg["jobs"][:100] if re.fullmatch(r"[a-z0-9_]+-\d{14}", j)}
    connection.send_result(msg["id"], urls)
PANEL_URL = "print-deck"


@websocket_api.websocket_command({vol.Required("type"): "bambu_print_deck/printers"})
@callback
def ws_printers(hass: HomeAssistant, connection, msg) -> None:  # noqa: D401
    """The panel asks once: every tracked printer and every one of its ha-bambulab entities."""
    decks = list(hass.data.get(DOMAIN, {}).values())
    printers = []
    if decks:
        printers = [{"name": p["name"], "prefix": p["prefix"], "model": p["model"], "entry_id": p["entry_id"],
                     "entities": p["entities"]} for p in decks[0].printers]
    opts = decks[0].opts if decks else {}
    connection.send_result(msg["id"], {"printers": printers, "summary": "sensor.print_deck_filament_in_stock",
                                       "fume": opts.get("fume_entity"), "power": opts.get("power_entity"),
                                       "currency": opts.get("currency", "£")})


@websocket_api.websocket_command({vol.Required("type"): "bambu_print_deck/rename", vol.Required("printer"): str,
                                  vol.Required("name"): vol.All(str, vol.Strip, vol.Length(min=1, max=40))})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_rename(hass: HomeAssistant, connection, msg) -> None:
    """The pencil on a printer card: saves the new name in the integration's options (history moves with it)."""
    decks = list(hass.data.get(DOMAIN, {}).values())
    p = next((p for d in decks for p in d.printers if p["prefix"] == msg["printer"]), None)
    if not decks or p is None:
        connection.send_error(msg["id"], "not_found", "Printer not found")
        return
    entry = decks[0].entry
    names = {**(entry.options.get(CONF_NAMES) or entry.data.get(CONF_NAMES) or {}), p["entry_id"]: msg["name"]}
    taken = {q["name"].casefold() for q in decks[0].printers if q["entry_id"] != p["entry_id"]}
    if msg["name"].casefold() in taken:
        connection.send_error(msg["id"], "name_taken", "Another printer already has that name")
        return
    hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_PRINTERS: decks[0].opts.get(CONF_PRINTERS, []),
                                                           CONF_NAMES: names})            # the update listener reloads
    connection.send_result(msg["id"], {"name": msg["name"]})


async def async_setup(hass: HomeAssistant, config) -> bool:
    """Serve the dashboard cards and load them on every dashboard, so there's no resource to add by hand."""
    websocket_api.async_register_command(hass, ws_printers)
    websocket_api.async_register_command(hass, ws_photos)
    websocket_api.async_register_command(hass, ws_rename)
    if getattr(hass, "http", None) is None:
        return True
    try:
        from homeassistant.components.http import StaticPathConfig
        from homeassistant.components.frontend import add_extra_js_url

        hass.http.register_view(PhotoView())
        await hass.http.async_register_static_paths(
            [StaticPathConfig(CARD_URL, str(Path(__file__).parent / "frontend"), False)])
        version = json.loads(await hass.async_add_executor_job((Path(__file__).parent / "manifest.json").read_text))["version"]
        add_extra_js_url(hass, f"{CARD_URL}/print-deck-card.js?v={version}")
        hass.data[f"{DOMAIN}_version"] = version
    except Exception:  # noqa: BLE001 - the cards are a convenience; the sensors work without them
        _LOGGER.exception("Bambu Print Deck: could not register the dashboard cards")
    return True


def _deck(hass: HomeAssistant) -> PrintDeck:
    decks = list(hass.data.get(DOMAIN, {}).values())
    if not decks:
        raise vol.Invalid("Bambu Print Deck is not set up")
    return decks[0]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    deck = PrintDeck(hass, entry)
    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = deck
    await deck.start()

    async def add_stock(call: ServiceCall) -> None:
        f = _deck(hass)
        f.ledger.add_stock(call.data["material"], call.data["colour"], call.data["rolls"], call.data["roll_g"],
                           dt_util.now(), call.data.get("hex"))
        f.save()
        f.check_reorder()

    async def remove_stock(call: ServiceCall) -> None:
        f = _deck(hass)
        f.ledger.add_stock(call.data["material"], call.data["colour"], -abs(call.data["rolls"]),
                           call.data["roll_g"], dt_util.now())
        f.save()

    async def adjust_spool(call: ServiceCall) -> None:
        f = _deck(hass)
        f.ledger.adjust_spool(call.data["spool_id"], call.data.get("remain_g"), call.data["finished"])
        f.save()

    hass.services.async_register(DOMAIN, "add_stock", add_stock, ADD_STOCK)
    hass.services.async_register(DOMAIN, "remove_stock", remove_stock, ADD_STOCK)
    hass.services.async_register(DOMAIN, "adjust_spool", adjust_spool, ADJUST)

    async def maintenance_done(call: ServiceCall) -> None:
        f = _deck(hass)
        f.ledger.mark_done(call.data["printer"], call.data["task"])
        f.autos.maintenance_done(call.data["printer"], call.data["task"])
        f.save()

    async def spoolman_sync(call: ServiceCall) -> None:
        f = _deck(hass)
        if f.spoolman:
            await f.spoolman.sync_spools()
            f.save()

    hass.services.async_register(DOMAIN, "maintenance_done", maintenance_done,
                                 vol.Schema({vol.Required("printer"): cv.string, vol.Required("task"): cv.string}))
    hass.services.async_register(DOMAIN, "spoolman_sync", spoolman_sync)

    await _register_panel(hass)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_reload))
    return True


async def _register_panel(hass: HomeAssistant) -> None:
    """The Bambu Print Deck sidebar page: Live, Controls, Filament, Stats. Finds every printer itself."""
    if getattr(hass, "http", None) is None or "frontend" not in hass.config.components:
        return
    try:
        from homeassistant.components import frontend, panel_custom

        if PANEL_URL in hass.data.get(frontend.DATA_PANELS, {}):
            return
        version = hass.data.get(f"{DOMAIN}_version", "0")
        await panel_custom.async_register_panel(
            hass, webcomponent_name="print-deck-panel", frontend_url_path=PANEL_URL,
            module_url=f"{CARD_URL}/print-deck-panel.js?v={version}", sidebar_title="Bambu Print Deck",
            sidebar_icon="mdi:printer-3d-nozzle", require_admin=False, embed_iframe=False,
            config={"version": version})
    except Exception:  # noqa: BLE001
        _LOGGER.exception("Bambu Print Deck: could not add the sidebar page")


async def _reload(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    deck = hass.data[DOMAIN].pop(entry.entry_id, None)
    if deck:
        deck.stop()
        await deck.store.async_save(deck.ledger.data)
    if not hass.data[DOMAIN]:
        try:
            from homeassistant.components import frontend
            frontend.async_remove_panel(hass, PANEL_URL)
        except Exception:  # noqa: BLE001
            pass
        for s in ("add_stock", "remove_stock", "adjust_spool", "maintenance_done", "spoolman_sync"):
            hass.services.async_remove(DOMAIN, s)
    return ok


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Deleting the integration deletes its logged data too, so a reinstall starts clean."""
    await Store(hass, STORE_VERSION, f"{DOMAIN}.{entry.entry_id}").async_remove()
