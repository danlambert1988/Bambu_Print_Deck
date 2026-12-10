"""Bambu Print Deck's built-in automations. Each one is a switch (switch.print_deck_auto_<key>) so it can be turned
on and off from the Bambu Print Deck page; settings (who to notify, which extractor) live in the integration's
options. Nothing here needs a YAML automation."""
from __future__ import annotations

import logging
import re

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .const import PRINTING

_LOGGER = logging.getLogger(__name__)

CONF_NOTIFY = "notify"            # list of notify service names (e.g. mobile_app_dans_phone); empty = every phone
CONF_FUME = "fume_entity"         # switch / fan / light to run while any printer prints
CONF_FUME_OFF = "fume_off_minutes"
CONF_POWER = "power_entity"       # optional switch that powers the printers (shown on the page, locked while printing)
CONF_LOW = "low_spool_pct"
CONF_HUMID = "humidity_pct"

AUTOS = {
    "finished": ("Print finished", "Notify when a print finishes, with a picture of the model.", True),
    "failed": ("Print failed or error", "Notify when a print fails or the printer raises an error.", True),
    "first_layer": ("First layer check", "Notify with a camera snapshot once the first layer is down.", True),
    "spool_low": ("Spool running low", "Notify when the spool feeding a print drops below the low level.", True),
    "humidity": ("AMS too damp", "Notify (at most once a day per AMS) when AMS humidity is high.", True),
    "maintenance": ("Maintenance due", "Notify when a printer is due a service, from its print hours.", True),
    "reorder": ("Time to reorder", "Notify when a colour you use will run out within your reorder window.", True),
    "weekly": ("Weekly report", "Sunday 6pm: prints, success rate, grams, cost and anything due.", True),
    "fume": ("Fume extractor", "Run your extractor while any printer prints, then off after a delay.", False),
    "lights": ("Chamber lights", "Chamber light on while printing (for the camera), off when it ends.", False),
}


class DeckAutomations:
    def __init__(self, hass: HomeAssistant, deck):
        self.hass = hass
        self.deck = deck
        self._fume_off = None
        self._warned: dict = {}
        self.last_notification: dict | None = None

    # ---------------------------------------------------------------- state
    @property
    def data(self) -> dict:
        d = self.deck.ledger.data.setdefault("autos", {})
        for k, (_, _, default) in AUTOS.items():
            d.setdefault(k, {"on": default, "last": None})
        return d

    @property
    def opts(self) -> dict:
        return {**self.deck.entry.data, **self.deck.entry.options}

    def on(self, key: str) -> bool:
        return bool(self.data[key]["on"])

    def set(self, key: str, value: bool) -> None:
        self.data[key]["on"] = bool(value)
        self.deck.save()

    def ran(self, key: str) -> None:
        self.data[key]["last"] = dt_util.now().isoformat()
        self.deck.save()

    # ---------------------------------------------------------------- helpers
    def targets(self) -> list:
        chosen = [t for t in (self.opts.get(CONF_NOTIFY) or []) if t]
        if chosen:
            return chosen
        return sorted(s for s in self.hass.services.async_services().get("notify", {}) if s.startswith("mobile_app_"))

    def notify(self, title: str, message: str, image: str | None = None, tag: str | None = None) -> None:
        targets = self.targets()
        data = {}
        if image:
            data["image"] = image
        if tag:
            data["tag"] = tag
        for t in targets:
            self._svc("notify", t, {"title": title, "message": message, **({"data": data} if data else {})})
        if not targets:
            self._svc("persistent_notification", "create", {"title": title, "message": message})
        self.last_notification = {"title": title, "message": message, "targets": targets}

    def _svc(self, domain: str, service: str, data: dict) -> None:
        if not self.hass.services.has_service(domain, service):
            _LOGGER.warning("Bambu Print Deck: %s.%s is not available", domain, service)
            return

        async def run() -> None:
            try:
                await self.hass.services.async_call(domain, service, data, blocking=True)
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Bambu Print Deck: %s.%s failed: %s", domain, service, err)

        self.hass.async_create_task(run())

    @staticmethod
    def find(p: dict, domain: str, key: str) -> str | None:
        for e in p["entities"]:
            if e["id"].startswith(domain + ".") and (e["key"] == key or e["id"].endswith("_" + key)):
                return e["id"]
        return None

    def picture(self, p: dict, kind: str) -> str | None:
        eid = self.find(p, "image", "cover_image") if kind == "cover" else self.find(p, "camera", "camera")
        if not eid:
            return None
        st = self.hass.states.get(eid)
        if kind == "cover":
            return st.attributes.get("entity_picture") if st else None
        return f"/api/camera_proxy/{eid}"

    def watch_ids(self, p: dict) -> list:
        ids = [x for x in (self.find(p, "sensor", "current_layer"), self.find(p, "binary_sensor", "hms_errors"),
                           self.find(p, "sensor", "active_tray")) if x]
        ids += [e["id"] for e in p["entities"] if re.match(r"^sensor\..*_ams_\d+_humidity$", e["id"])]
        return ids

    # ---------------------------------------------------------------- events
    @callback
    def status_changed(self, p: dict, old: str, new: str) -> None:
        name = p["name"]
        task = self.deck.task(p) or "Print"
        started = new in PRINTING and old not in PRINTING
        if started:
            self._warned.pop(("low", name), None)
            if self.on("lights"):
                for e in p["entities"]:
                    if e["id"].startswith("light."):
                        self._call("light", "turn_on", e["id"])
                self.ran("lights")
            self._fume_check()
        if new == "finish" and old != "finish" and self.on("finished"):
            self.notify(f"{name}: print finished", f"{task} is done. The plate is ready to take off.",
                        self.picture(p, "cover"), tag=f"bf_{p['prefix']}")
            self.ran("finished")
        if new == "failed" and old != "failed" and self.on("failed"):
            self.notify(f"{name}: print failed", f"{task} stopped with an error. Check the printer.",
                        self.picture(p, "camera"), tag=f"bf_{p['prefix']}")
            self.ran("failed")
        if new not in PRINTING and old in PRINTING:
            if self.on("lights"):
                for e in p["entities"]:
                    if e["id"].startswith("light."):
                        self._call("light", "turn_off", e["id"])
            self._fume_check()

    @callback
    def other_changed(self, p: dict, eid: str, new, old) -> None:
        name = p["name"]
        printing = self.deck.printing(p)
        if eid == self.find(p, "sensor", "current_layer") and printing and self.on("first_layer"):
            try:
                was, now = int(float(old.state)) if old else 0, int(float(new.state))
            except (TypeError, ValueError):
                return
            if was < 2 <= now:
                self.notify(f"{name}: first layer done", "Here's how the first layer looks.",
                            self.picture(p, "camera"), tag=f"bf_{p['prefix']}_layer")
                self.ran("first_layer")
        elif eid == self.find(p, "binary_sensor", "hms_errors") and new.state == "on" and (not old or old.state != "on") \
                and self.on("failed"):
            err = new.attributes.get("1-Error") or "The printer reported a problem."
            self.notify(f"{name}: printer alert", str(err), self.picture(p, "camera"), tag=f"bf_{p['prefix']}_hms")
            self.ran("failed")
        elif eid == self.find(p, "sensor", "active_tray") and printing and self.on("spool_low"):
            try:
                remain = int(new.attributes.get("remain"))
            except (TypeError, ValueError):
                return
            low = int(self.opts.get(CONF_LOW, 10))
            if 0 <= remain <= low and not self._warned.get(("low", name)):
                self._warned[("low", name)] = True
                self.notify(f"{name}: spool running low", f"{new.state} is at {remain}%. Have the next spool ready.",
                            tag=f"bf_{p['prefix']}_low")
                self.ran("spool_low")
        elif "_humidity" in eid and self.on("humidity"):
            try:
                rh = float(new.state)
            except (TypeError, ValueError):
                return
            limit = float(self.opts.get(CONF_HUMID, 50))
            day = dt_util.now().date().isoformat()
            if rh >= limit and self._warned.get(("rh", eid)) != day:
                self._warned[("rh", eid)] = day
                ams = re.search(r"_ams_(\d+)_", eid)
                self.notify(f"{name}: AMS {ams.group(1) if ams else ''} is damp",
                            f"Humidity is {rh:.0f}%. Dry the filament or change the desiccant.", tag=f"bf_rh_{eid}")
                self.ran("humidity")

    # ---------------------------------------------------------------- care, stock and reports
    def maintenance_check(self, p: dict) -> None:
        if not self.on("maintenance"):
            return
        due = [t for t in self.deck.ledger.maintenance(p["name"]) if t["due"]]
        told = self.data["maintenance"].setdefault("told", {})
        fresh = [t for t in due if t["key"] not in told.get(p["name"], [])]
        if fresh:
            told[p["name"]] = sorted(set(told.get(p["name"], [])) | {t["key"] for t in fresh})
            self.notify(f"{p['name']}: maintenance due", "; ".join(t["name"] for t in fresh) + ".", tag=f"bf_{p['prefix']}_care")
            self.ran("maintenance")

    def maintenance_done(self, printer: str, key: str) -> None:
        told = self.data["maintenance"].setdefault("told", {})
        told[printer] = [k for k in told.get(printer, []) if k != key]

    def reorder_check(self, rows: list) -> None:
        if not self.on("reorder"):
            return
        told = self.data["reorder"].setdefault("told", [])
        fresh = [r for r in rows if r["key"] not in told]
        told[:] = [k for k in told if k in {r["key"] for r in rows}] + [r["key"] for r in fresh]
        if fresh:
            names = ", ".join(f"{r['material'].replace('Bambu ', '')} {r['colour']}" for r in fresh)
            self.notify("Time to reorder filament", f"Running low: {names}. They're on your Print Deck shopping list.",
                        tag="bf_reorder")
            self.ran("reorder")

    def weekly_report(self) -> None:
        if not self.on("weekly"):
            return
        led = self.deck.ledger
        today = dt_util.now().date()
        r = led.week_report(today)
        cur = self.opts.get("currency", "£")
        due = sum(1 for p in self.deck.printers for t in led.maintenance(p["name"]) if t["due"])
        low = len(led.reorder(today, int(self.opts.get("reorder_days", 14))))
        if not r["prints"]:
            msg = "No prints this week."
        else:
            rate = f", {round(100 * r['done'] / r['prints'])}% succeeded" if r["prints"] else ""
            msg = (f"{r['prints']} prints{rate}. {r['grams']} g of filament over {r['hours']} h, about {cur}{r['cost']:.2f}"
                   + (f". Most used: {r['top']}" if r["top"] else "") + ".")
        if due:
            msg += f" {due} maintenance job{'s' if due > 1 else ''} due."
        if low:
            msg += f" {low} colour{'s' if low > 1 else ''} to reorder."
        self.notify("Your printing week", msg, tag="bf_weekly")
        self.ran("weekly")

    # ---------------------------------------------------------------- fume extractor
    def _fume_check(self) -> None:
        ent = self.opts.get(CONF_FUME)
        if not ent or not self.on("fume"):
            return
        any_printing = any(self.deck.printing(p) for p in self.deck.printers)
        if any_printing:
            if self._fume_off:
                self._fume_off()
                self._fume_off = None
            st = self.hass.states.get(ent)
            if not st or st.state != "on":
                self._call("homeassistant", "turn_on", ent)
                self.ran("fume")
        elif not self._fume_off:
            delay = float(self.opts.get(CONF_FUME_OFF, 10)) * 60

            @callback
            def _off(_now) -> None:
                self._fume_off = None
                if not any(self.deck.printing(p) for p in self.deck.printers):
                    self._call("homeassistant", "turn_off", ent)

            self._fume_off = async_call_later(self.hass, delay, _off)

    def _call(self, domain: str, service: str, entity_id: str) -> None:
        self._svc(domain, service, {"entity_id": entity_id})

    def stop(self) -> None:
        if self._fume_off:
            self._fume_off()
            self._fume_off = None
