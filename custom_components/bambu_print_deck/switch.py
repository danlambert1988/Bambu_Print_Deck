"""One switch per built-in automation, so each can be turned on and off from the Bambu Print Deck page."""
from __future__ import annotations

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .automations import AUTOS, CONF_FUME
from .const import DOMAIN, SIGNAL_UPDATE

ICONS = {"finished": "mdi:check-circle-outline", "failed": "mdi:alert-circle-outline", "first_layer": "mdi:layers-outline",
         "spool_low": "mdi:printer-3d-nozzle-alert", "humidity": "mdi:water-percent-alert", "fume": "mdi:air-filter",
         "lights": "mdi:lightbulb-auto", "maintenance": "mdi:wrench-clock", "reorder": "mdi:cart-arrow-down",
         "weekly": "mdi:calendar-week"}


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    deck = hass.data[DOMAIN][entry.entry_id]
    add([AutoSwitch(deck, k) for k in AUTOS])


class AutoSwitch(SwitchEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, deck, key: str):
        self.deck = deck
        self.key = key
        name, desc, _ = AUTOS[key]
        self._attr_name = name
        self._attr_icon = ICONS.get(key)
        self._attr_unique_id = f"{deck.entry.entry_id}_auto_{key}"
        self.entity_id = f"switch.print_deck_auto_{key}"
        self.desc = desc
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, deck.entry.entry_id)}, name="Bambu Print Deck",
                                            manufacturer="Bambu Print Deck", model="Filament ledger")

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_UPDATE, self.async_write_ha_state))

    @property
    def is_on(self) -> bool:
        return self.deck.autos.on(self.key)

    @property
    def extra_state_attributes(self):
        a = {"description": self.desc, "last_ran": self.deck.autos.data[self.key].get("last"), "bambu_print_deck_auto": True}
        if self.key == "fume":
            a["needs_setup"] = not self.deck.autos.opts.get(CONF_FUME)
        if self.key in ("finished", "failed", "first_layer", "spool_low", "humidity", "maintenance", "reorder", "weekly"):
            a["notifies"] = self.deck.autos.targets() or ["Home Assistant notifications"]
        return a

    async def async_turn_on(self, **kwargs) -> None:
        self.deck.autos.set(self.key, True)
        if self.key == "fume":
            self.deck.autos._fume_check()

    async def async_turn_off(self, **kwargs) -> None:
        self.deck.autos.set(self.key, False)
