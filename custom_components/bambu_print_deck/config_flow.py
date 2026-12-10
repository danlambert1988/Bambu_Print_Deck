"""Pick which Bambu Lab printers (from the ha-bambulab integration) Bambu Print Deck tracks."""
from __future__ import annotations

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers import selector

from .automations import CONF_FUME, CONF_FUME_OFF, CONF_HUMID, CONF_LOW, CONF_NOTIFY
from .const import CONF_NAMES, CONF_PRINTERS, DOMAIN, SOURCE_DOMAIN


def auto_schema(hass, cur: dict) -> vol.Schema:
    phones = sorted(hass.services.async_services().get("notify", {}))
    fields = {
        vol.Optional(CONF_NOTIFY, default=[t for t in cur.get(CONF_NOTIFY, []) if t in phones]): selector.SelectSelector(
            selector.SelectSelectorConfig(options=phones, multiple=True, mode=selector.SelectSelectorMode.DROPDOWN)),
        vol.Optional(CONF_FUME, description={"suggested_value": cur.get(CONF_FUME)}): selector.EntitySelector(
            selector.EntitySelectorConfig(domain=["switch", "fan", "light", "input_boolean"])),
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
            return self.async_create_entry(title="Bambu Print Deck", data={CONF_PRINTERS: self._printers, CONF_NAMES: {}},
                                           options=dict(user_input))
        return self.async_show_form(step_id="automations", data_schema=auto_schema(self.hass, {}))

    @staticmethod
    @callback
    def async_get_options_flow(entry):
        return OptionsFlow()


class OptionsFlow(config_entries.OptionsFlow):
    """Change the printers, then give each one a short name (shown on the dashboard)."""

    def __init__(self):
        self.printers: list = []
        self.names: dict = {}

    async def async_step_init(self, user_input=None):
        cur = {**self.config_entry.data, **self.config_entry.options}
        if user_input is not None:
            self.printers = user_input[CONF_PRINTERS]
            return await self.async_step_names()
        return self.async_show_form(step_id="init", data_schema=schema(self.hass, cur.get(CONF_PRINTERS, [])))

    async def async_step_names(self, user_input=None):
        cur = {**self.config_entry.data, **self.config_entry.options}.get(CONF_NAMES, {})
        titles = {o["value"]: o["label"] for o in printer_options(self.hass)}
        if user_input is not None:
            self.names = {eid: user_input.get(eid, "").strip() for eid in self.printers if user_input.get(eid, "").strip()}
            return await self.async_step_automations()
        if not self.printers:
            return await self.async_step_automations()
        fields = {vol.Optional(eid, description={"suggested_value": cur.get(eid, "")}): str for eid in self.printers}
        return self.async_show_form(step_id="names", data_schema=vol.Schema(fields),
                                    description_placeholders={"list": ", ".join(titles.get(e, e) for e in self.printers)})

    async def async_step_automations(self, user_input=None):
        cur = {**self.config_entry.data, **self.config_entry.options}
        if user_input is not None:
            keep = {k: v for k, v in self.config_entry.options.items() if k not in user_input}
            keep.pop(CONF_FUME, None)
            return self.async_create_entry(data={**keep, CONF_PRINTERS: self.printers, CONF_NAMES: self.names, **user_input})
        return self.async_show_form(step_id="automations", data_schema=auto_schema(self.hass, cur))
