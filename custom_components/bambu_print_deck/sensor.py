"""Bambu Print Deck sensors.

  sensor.print_deck_filament        grams in stock (unopened + part rolls); attributes carry everything the
                                     dashboard needs: per-colour summary, spools, jobs, daily series
  sensor.print_deck_used_today/_week/_month/_year
  sensor.print_deck_used_<colour>   running total per colour (total_increasing, so HA long-term
                                     statistics give hourly/daily/monthly change for free)
  sensor.print_deck_<printer>_used  running total per printer
"""
from __future__ import annotations

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfMass
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import dt as dt_util

from .const import DOMAIN, SIGNAL_NEW_COLOUR, SIGNAL_UPDATE
from .ledger import slug

BIG = frozenset({"reorder", "costs", "success", "maintenance", "printer_hours", "week", "spoolman", "colours", "spools", "jobs", "series", "monthly", "colour_info", "printer_totals", "materials", "current", "printers", "low"})


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    deck = hass.data[DOMAIN][entry.entry_id]
    ents = [Summary(deck), *(Window(deck, n, d) for n, d in (("today", 1), ("week", 7), ("month", 30), ("year", 365)))]
    ents += [PrinterUsed(deck, p["name"], p["entry_id"]) for p in deck.printers]
    ents += [MaintenanceDue(deck, p["name"], p["entry_id"]) for p in deck.printers]
    ents += [Cost(deck, "month", 30), Cost(deck, "year", 365)]
    ents += [ColourUsed(deck, k) for k in sorted(deck.ledger.data["totals"])]
    add(ents)

    @callback
    def new_colours(keys):
        add([ColourUsed(deck, k) for k in keys])

    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_NEW_COLOUR, new_colours))


class Base(SensorEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, deck):
        self.deck = deck
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, deck.entry.entry_id)}, name="Bambu Print Deck",
                                            manufacturer="Bambu Print Deck", model="Filament ledger")

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_UPDATE, self.async_write_ha_state))

    @property
    def led(self):
        return self.deck.ledger


class Grams(Base):
    _attr_device_class = SensorDeviceClass.WEIGHT
    _attr_native_unit_of_measurement = UnitOfMass.GRAMS
    _attr_suggested_display_precision = 0


class Summary(Grams):
    """Grams in stock. The big attributes are kept out of the recorder."""
    _unrecorded_attributes = BIG
    _attr_icon = "mdi:printer-3d-nozzle"
    _attr_name = "Filament in stock"
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, deck):
        super().__init__(deck)
        self._attr_unique_id = f"{deck.entry.entry_id}_filament"
        self.entity_id = "sensor.print_deck_filament_in_stock"

    @property
    def native_value(self):
        return sum(r["stock_g"] for r in self.led.summary(dt_util.now().date()))

    @property
    def extra_state_attributes(self):
        today = dt_util.now().date()
        rows = self.led.summary(today)
        spools = sorted(self.led.data["spools"].values(), key=lambda s: (not s.get("loaded"), s.get("location", ""), s["colour"]))
        return {
            "colours": rows,
            "spools": [s for s in spools if not s.get("finished")][:200],
            "jobs": list(reversed(self.led.data["jobs"][-60:])),
            "current": self.led.data["current"],
            "series": self.led.daily_series(today, 90),
            "monthly": self.led.monthly_series(today, 24),
            "colour_info": self.led.data["colour_info"],
            "printer_totals": self.led.data["printer_totals"],
            "materials": self.led.colours.materials(),
            "printers": [p["name"] for p in self.deck.printers],
            "full_rolls": sum(r["full_rolls"] for r in rows),
            "part_rolls": sum(r["part_rolls"] for r in rows),
            "full_spools": sum(r["full_spools"] for r in rows),
            "empty_spools": sum(r["empty_spools"] for r in rows),
            "low": [r["key"] for r in rows if r["full_rolls"] == 0 and r["used_month_g"] > 0 and r["part_g"] < 250],
            "reorder": [r["key"] for r in self.led.reorder(today, int(self.deck.opts.get("reorder_days", 14)))],
            "costs": {n: self.led.cost_window(today, d) for n, d in (("week", 7), ("month", 30), ("year", 365))},
            "currency": self.deck.opts.get("currency", "£"),
            "success": self.led.success(today, 30),
            "maintenance": {p["name"]: self.led.maintenance(p["name"]) for p in self.deck.printers},
            "printer_hours": self.led.data["printer_hours"],
            "week": self.led.week_report(today),
            "spoolman": (None if not self.deck.spoolman else {"ok": self.deck.spoolman.ok, "error": self.deck.spoolman.error,
                                                                "linked": len(self.deck.spoolman.map)}),
        }


class Window(Grams):
    _attr_icon = "mdi:chart-bar"
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, deck, name, days):
        super().__init__(deck)
        self.days = days
        self._attr_name = "Used " + ("today" if days == 1 else "last %d days" % days)
        self._attr_unique_id = f"{deck.entry.entry_id}_used_{name}"
        self.entity_id = f"sensor.print_deck_used_{name}"

    @property
    def native_value(self):
        w = self.led.window_usage(dt_util.now().date(), self.days)
        return round(sum(g for k, g in w.items() if not k.startswith("printer:")), 1)

    @property
    def extra_state_attributes(self):
        w = self.led.window_usage(dt_util.now().date(), self.days)
        return {"by_colour": {k: g for k, g in sorted(w.items(), key=lambda kv: -kv[1]) if not k.startswith("printer:")},
                "by_printer": {k[8:]: g for k, g in w.items() if k.startswith("printer:")}}


class ColourUsed(Grams):
    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_icon = "mdi:circle-slice-8"

    def __init__(self, deck, key):
        super().__init__(deck)
        self.key = key
        info = deck.ledger.data["colour_info"].get(key, {})
        self._attr_name = "Used %s %s" % (info.get("material", "").replace("Bambu ", ""), info.get("colour", key))
        self._attr_unique_id = f"{deck.entry.entry_id}_colour_{key}"
        self.entity_id = f"sensor.print_deck_used_{key}"

    @property
    def native_value(self):
        return round(self.led.data["totals"].get(self.key, 0.0), 1)

    @property
    def extra_state_attributes(self):
        info = self.led.data["colour_info"].get(self.key, {})
        return {"hex": info.get("hex"), "material": info.get("material"), "colour": info.get("colour"),
                "code": info.get("code")}


class PrinterUsed(Grams):
    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_icon = "mdi:printer-3d"

    def __init__(self, deck, printer, source_entry):
        super().__init__(deck)
        self.printer = printer
        self._attr_name = f"{printer} filament used"
        self._attr_unique_id = f"{deck.entry.entry_id}_printer_{source_entry}"   # stable if the name changes
        self.entity_id = f"sensor.print_deck_{slug(printer)}_used"

    @property
    def native_value(self):
        return round(self.led.data["printer_totals"].get(self.printer, 0.0), 1)


class MaintenanceDue(Base):
    _attr_icon = "mdi:wrench-clock"
    _attr_native_unit_of_measurement = "tasks"

    def __init__(self, deck, printer, source_entry):
        super().__init__(deck)
        self.printer = printer
        self._attr_name = f"{printer} maintenance due"
        self._attr_unique_id = f"{deck.entry.entry_id}_maint_{source_entry}"
        self.entity_id = f"sensor.print_deck_{slug(printer)}_maintenance_due"

    @property
    def native_value(self):
        return sum(1 for t in self.led.maintenance(self.printer) if t["due"])

    @property
    def extra_state_attributes(self):
        return {"printer": self.printer, "hours": round(self.led.data["printer_hours"].get(self.printer, 0.0), 1),
                "tasks": self.led.maintenance(self.printer)}


class Cost(Base):
    _attr_icon = "mdi:cash"
    _attr_device_class = SensorDeviceClass.MONETARY
    _attr_suggested_display_precision = 2

    def __init__(self, deck, name, days):
        super().__init__(deck)
        self.days = days
        self._attr_name = "Printing cost " + ("last 30 days" if days == 30 else "last 12 months")
        self._attr_unique_id = f"{deck.entry.entry_id}_cost_{name}"
        self.entity_id = f"sensor.print_deck_cost_{name}"
        cur = deck.opts.get("currency", "£")
        self._attr_native_unit_of_measurement = {"£": "GBP", "$": "USD", "€": "EUR"}.get(cur, cur)

    @property
    def native_value(self):
        return self.led.cost_window(dt_util.now().date(), self.days)["total"]

    @property
    def extra_state_attributes(self):
        return self.led.cost_window(dt_util.now().date(), self.days)
