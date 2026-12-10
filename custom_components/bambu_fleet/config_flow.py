"""Pick which Bambu Lab printers (from the ha-bambulab integration) Bambu Fleet tracks."""
from __future__ import annotations

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import CONF_NAMES, CONF_PRINTERS, DOMAIN, SOURCE_DOMAIN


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
            return self.async_create_entry(title="Bambu Fleet", data={CONF_PRINTERS: user_input[CONF_PRINTERS],
                                                                      CONF_NAMES: {}})
        return self.async_show_form(step_id="user", data_schema=schema(self.hass, [o["value"] for o in opts]))

    @staticmethod
    @callback
    def async_get_options_flow(entry):
        return OptionsFlow()


class OptionsFlow(config_entries.OptionsFlow):
    """Change the printers, then give each one a short name (shown on the dashboard)."""

    def __init__(self):
        self.printers: list = []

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
            names = {eid: user_input.get(eid, "").strip() for eid in self.printers if user_input.get(eid, "").strip()}
            return self.async_create_entry(data={CONF_PRINTERS: self.printers, CONF_NAMES: names})
        fields = {vol.Optional(eid, description={"suggested_value": cur.get(eid, "")}): str for eid in self.printers}
        return self.async_show_form(step_id="names", data_schema=vol.Schema(fields),
                                    description_placeholders={"list": ", ".join(titles.get(e, e) for e in self.printers)})
