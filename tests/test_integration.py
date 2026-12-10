"""End-to-end in a real Home Assistant core: fake ha-bambulab entities, Bambu Print Deck set up through its
config flow, one print run, stock services. Needs pytest-homeassistant-custom-component."""
import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant.core import HomeAssistant  # noqa: E402
from homeassistant.helpers import entity_registry as er  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402

DOMAIN = "bambu_print_deck"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


def tray(remain, uuid="A" * 32):
    return {"name": "Bambu PLA Matte", "type": "PLA", "filament_id": "GFA01", "color": "#000000FF",
            "cols": ["000000FF"], "remain": remain, "remain_enabled": True, "tray_uuid": uuid,
            "tray_weight": "1000", "active": True, "empty": False}


async def setup_printer(hass: HomeAssistant):
    src = MockConfigEntry(domain="bambu_lab", title="P1S_TEST", entry_id="src1")
    src.add_to_hass(hass)
    reg = er.async_get(hass)
    for key, uid, eid in (("print_status", "T_print_status", "sensor.p1s_t_print_status"),
                          ("print_weight", "T_print_weight", "sensor.p1s_t_print_weight"),
                          ("active_tray", "T_active_tray", "sensor.p1s_t_active_tray"),
                          ("tray", "T_AMS_tray_1", "sensor.p1s_t_ams_1_tray_1")):
        reg.async_get_or_create("sensor", "bambu_lab", uid, suggested_object_id=eid.split(".")[1],
                                config_entry=src, translation_key=key)
    hass.states.async_set("sensor.p1s_t_print_status", "idle")
    hass.states.async_set("sensor.p1s_t_ams_1_tray_1", "Bambu PLA Matte", tray(80))
    hass.states.async_set("sensor.p1s_t_print_weight", "0")
    hass.states.async_set("sensor.p1s_t_active_tray", "Bambu PLA Matte", tray(80))


async def test_print_run_and_stock(hass: HomeAssistant):
    await setup_printer(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] == "form"
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    assert result["type"] == "form" and result["step_id"] == "automations"
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] == "create_entry"
    await hass.async_block_till_done()

    hass.states.async_set("sensor.p1s_t_print_status", "running")
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_ams_1_tray_1", "Bambu PLA Matte", tray(77))
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_print_weight", "28.0")
    hass.states.async_set("sensor.p1s_t_print_status", "finish")
    await hass.async_block_till_done()

    used = hass.states.get("sensor.print_deck_used_bambu_pla_matte_charcoal")
    assert used is not None and float(used.state) == 28.0
    assert float(hass.states.get("sensor.print_deck_used_today").state) == 28.0

    await hass.services.async_call(DOMAIN, "add_stock", {"material": "Bambu PLA Matte", "colour": "Charcoal",
                                                         "rolls": 2}, blocking=True)
    await hass.async_block_till_done()
    summ = hass.states.get("sensor.print_deck_filament_in_stock")
    row = summ.attributes["colours"][0]
    assert row["full_rolls"] == 2 and row["part_rolls"] == 1 and row["part_g"] == 770
    assert summ.attributes["jobs"][0]["grams"] == 28.0 and summ.attributes["jobs"][0]["exact"]


async def test_fleet_websocket(hass: HomeAssistant, hass_ws_client):
    from homeassistant.setup import async_setup_component
    await setup_printer(hass)
    assert await async_setup_component(hass, "websocket_api", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "bambu_print_deck/fleet"})
    msg = await ws.receive_json()
    assert msg["success"]
    p = msg["result"]["printers"][0]
    assert p["prefix"] == "p1s_t" and p["name"] == "P1S"
    assert any(e["id"] == "sensor.p1s_t_ams_1_tray_1" for e in p["entities"])


async def test_automations(hass: HomeAssistant):
    from homeassistant.setup import async_setup_component
    calls = []
    hass.services.async_register("notify", "mobile_app_test_phone", lambda c: calls.append(dict(c.data)))
    assert await async_setup_component(hass, "homeassistant", {})
    assert await async_setup_component(hass, "input_boolean", {"input_boolean": {"extractor": {}}})
    await setup_printer(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    assert hass.states.get("switch.print_deck_auto_finished").state == "on"
    assert hass.states.get("switch.print_deck_auto_fume").state == "off"
    hass.config_entries.async_update_entry(entry, options={**entry.options, "fume_entity": "input_boolean.extractor", "fume_off_minutes": 0})
    await hass.async_block_till_done()
    await hass.services.async_call("switch", "turn_on", {"entity_id": "switch.print_deck_auto_fume"}, blocking=True)
    hass.states.async_set("sensor.p1s_t_print_status", "running")
    await hass.async_block_till_done()
    assert hass.states.get("input_boolean.extractor").state == "on"
    hass.states.async_set("sensor.p1s_t_print_status", "finish")
    await hass.async_block_till_done()
    assert calls and "finished" in calls[-1]["title"]
    assert hass.states.get("switch.print_deck_auto_finished").attributes["last_ran"]


async def test_options_flow(hass: HomeAssistant):
    await setup_printer(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    r = await hass.config_entries.options.async_init(entry.entry_id)
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"printers": ["src1"]})
    assert r["step_id"] == "names"
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"src1": "Big P1S"})
    assert r["step_id"] == "automations"
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"fume_off_minutes": 5, "low_spool_pct": 15, "humidity_pct": 45})
    assert r["type"] == "create_entry"
    await hass.async_block_till_done()
    assert entry.options["names"] == {"src1": "Big P1S"} and entry.options["low_spool_pct"] == 15
    assert "Big P1S" in hass.states.get("sensor.print_deck_p1s_used").attributes["friendly_name"]
