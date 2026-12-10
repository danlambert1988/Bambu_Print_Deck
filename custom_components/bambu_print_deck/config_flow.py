"""Pick which Bambu Lab printers (from the ha-bambulab integration) Bambu Print Deck tracks."""
from __future__ import annotations

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers import selector

from .automations import CONF_FUME, CONF_FUME_OFF, CONF_HUMID, CONF_LOW, CONF_NOTIFY, CONF_POWER
from .const import (CONF_CURRENCY, CONF_ENERGY, CONF_NAMES, CONF_PRICE_ENTITY, CONF_PRICE_KG, CONF_PRICE_KWH,
                    CONF_PRINTERS, CONF_REORDER_DAYS, CONF_SPOOLMAN, CONF_STORE, DEFAULT_STORE, DOMAIN, SOURCE_DOMAIN)


def cost_schema(cur: dict) -> vol.Schema:
    num = lambda lo, hi, st, unit: selector.NumberSelector(selector.NumberSelectorConfig(  # noqa: E731
        min=lo, max=hi, step=st, unit_of_measurement=unit, mode=selector.NumberSelectorMode.BOX))
    return vol.Schema({
        vol.Optional(CONF_CURRENCY, default=cur.get(CONF_CURRENCY, "£")): selector.SelectSelector(
            selector.SelectSelectorConfig(options=["£", "€", "$"], mode=selector.SelectSelectorMode.LIST)),
        vol.Optional(CONF_PRICE_KG, default=cur.get(CONF_PRICE_KG, 20.0)): num(0, 500, 0.5, "per kg"),
        vol.Optional(CONF_ENERGY, description={"suggested_value": cur.get(CONF_ENERGY)}): selector.EntitySelector(
            selector.EntitySelectorConfig(domain="sensor", device_class="energy")),
        vol.Optional(CONF_PRICE_KWH, default=cur.get(CONF_PRICE_KWH, 0.25)): num(0, 5, 0.001, "per kWh"),
        vol.Optional(CONF_PRICE_ENTITY, description={"suggested_value": cur.get(CONF_PRICE_ENTITY)}): selector.EntitySelector(
            selector.EntitySelectorConfig(domain="sensor")),
        vol.Optional(CONF_REORDER_DAYS, default=cur.get(CONF_REORDER_DAYS, 14)): num(1, 90, 1, "days"),
        vol.Optional(CONF_STORE, default=cur.get(CONF_STORE, DEFAULT_STORE)): str,
    })


def auto_schema(hass, cur: dict) -> vol.Schema:
    phones = sorted(hass.services.async_services().get("notify", {}))
    fields = {
        vol.Optional(CONF_NOTIFY, default=[t for t in cur.get(CONF_NOTIFY, []) if t in phones]): selector.SelectSelector(
            selector.SelectSelectorConfig(options=phones, multiple=True, mode=selector.SelectSelectorMode.DROPDOWN)),
        vol.Optional(CONF_FUME, description={"suggested_value": cur.get(CONF_FUME)}): selector.EntitySelector(
            selector.EntitySelectorConfig(domain=["switch", "fan", "light", "input_boolean"])),
        vol.Optional(CONF_POWER, description={"suggested_value": cur.get(CONF_POWER)}): selector.EntitySelector(
            selector.EntitySelectorConfig(domain=["switch", "input_boolean"])),
        vol.Optional(CONF_FUME_OFF, default=cur.get(CONF_FUME_OFF, 10)): selector.NumberSelector(
            selector.NumberSelectorConfig(min=0, max=120, step=1, unit_of_measurement="min", mode=selector.NumberSelectorMode.BOX)),
        vol.Optional(CONF_LOW, default=cur.get(CONF_LOW, 10)): selector.NumberSelector(
            selector.NumberSelectorConfig(min=1, max=50, step=1, unit_of_measurement="%", mode=selector.NumberSelectorMode.SLIDER)),
        vol.Optional(CONF_HUMID, default=cur.get(CONF_HUMID, 50)): selector.NumberSelector(
            selector.NumberSelectorConfig(min=20, max=80, step=5, unit_of_measurement="%", mode=selector.NumberSelectorMode.SLIDER)),
    }
    return vol.Schema(fields)


def printer_options(hass) -> list:
    return [selector.SelectOptionDict(value=e.entry_id, label=e.title)
            for e in hass.config_entries.async_entries(SOURCE_DOMAIN)]


def schema(hass, default: list) -> vol.Schema:
    return vol.Schema({vol.Required(CONF_PRINTERS, default=default): selector.SelectSelector(
        selector.SelectSelectorConfig(options=printer_options(hass), multiple=True,
                                      mode=selector.SelectSelectorMode.LIST))})


class FlowHandler(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        opts = printer_options(self.hass)
        if not opts:
            return self.async_abort(reason="no_printers")
        if user_input is not None:
            if not user_input[CONF_PRINTERS]:
                return self.async_show_form(step_id="user", data_schema=schema(self.hass, []),
                                            errors={"base": "pick_one"})
            self._printers = user_input[CONF_PRINTERS]
            return await self.async_step_automations()
        return self.async_show_form(step_id="user", data_schema=schema(self.hass, [o["value"] for o in opts]))

    async def async_step_automations(self, user_input=None):
        if user_input is not None:
            self._opts = dict(user_input)
            return await self.async_step_costs()
        return self.async_show_form(step_id="automations", data_schema=auto_schema(self.hass, {}))

    async def async_step_costs(self, user_input=None):
        if user_input is not None:
            return self.async_create_entry(title="Bambu Print Deck", data={CONF_PRINTERS: self._printers, CONF_NAMES: {}},
                                           options={**self._opts, **user_input})
        return self.async_show_form(step_id="costs", data_schema=cost_schema({}))

    @staticmethod
    @callback
    def async_get_options_flow(entry):
        return OptionsFlow()


class OptionsFlow(config_entries.OptionsFlow):
    """A menu: printers and names, automations, costs, Spoolman. Each page saves on its own."""

    def __init__(self):
        self.printers: list = []
        self.names: dict = {}

    @property
    def cur(self) -> dict:
        return {**self.config_entry.data, **self.config_entry.options}

    def _save(self, changes: dict, drop: tuple = ()):
        opts = {k: v for k, v in self.config_entry.options.items() if k not in drop}
        return self.async_create_entry(data={**opts, **changes})

    async def async_step_init(self, user_input=None):
        return self.async_show_menu(step_id="init", menu_options=["printers", "automations", "costs", "spoolman"])

    async def async_step_printers(self, user_input=None):
        if user_input is not None:
            self.printers = user_input[CONF_PRINTERS]
            return await self.async_step_names()
        return self.async_show_form(step_id="printers", data_schema=schema(self.hass, self.cur.get(CONF_PRINTERS, [])))

    async def async_step_names(self, user_input=None):
        cur = self.cur.get(CONF_NAMES, {})
        titles = {o["value"]: o["label"] for o in printer_options(self.hass)}
        if user_input is not None or not self.printers:
            names = {eid: (user_input or {}).get(eid, "").strip() for eid in self.printers if (user_input or {}).get(eid, "").strip()}
            return self._save({CONF_PRINTERS: self.printers, CONF_NAMES: names})
        fields = {vol.Optional(eid, description={"suggested_value": cur.get(eid, "")}): str for eid in self.printers}
        return self.async_show_form(step_id="names", data_schema=vol.Schema(fields),
                                    description_placeholders={"list": ", ".join(titles.get(e, e) for e in self.printers)})

    async def async_step_automations(self, user_input=None):
        if user_input is not None:
            return self._save(user_input, drop=(CONF_FUME, CONF_POWER))
        return self.async_show_form(step_id="automations", data_schema=auto_schema(self.hass, self.cur))

    async def async_step_costs(self, user_input=None):
        if user_input is not None:
            return self._save(user_input, drop=(CONF_ENERGY, CONF_PRICE_ENTITY))
        return self.async_show_form(step_id="costs", data_schema=cost_schema(self.cur))

    async def async_step_spoolman(self, user_input=None):
        errors = {}
        if user_input is not None:
            url = (user_input.get(CONF_SPOOLMAN) or "").strip().rstrip("/")
            if url:
                from .spoolman import Spoolman

                class _L:
                    data: dict = {"spools": {}}
                sm = Spoolman(self.hass, url, _L())
                if not await sm.check():
                    errors["base"] = "spoolman"
            if not errors:
                return self._save({CONF_SPOOLMAN: url} if url else {}, drop=(CONF_SPOOLMAN,))
        return self.async_show_form(step_id="spoolman", errors=errors, data_schema=vol.Schema({
            vol.Optional(CONF_SPOOLMAN, description={"suggested_value": self.cur.get(CONF_SPOOLMAN, "")}): str}))
