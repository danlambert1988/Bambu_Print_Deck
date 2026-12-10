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
    assert result["step_id"] == "costs"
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


async def test_printers_websocket(hass: HomeAssistant, hass_ws_client):
    from homeassistant.setup import async_setup_component
    await setup_printer(hass)
    assert await async_setup_component(hass, "websocket_api", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "bambu_print_deck/printers"})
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
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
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
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    r = await hass.config_entries.options.async_init(entry.entry_id)
    assert r["type"] == "menu"
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"next_step_id": "printers"})
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"printers": ["src1"]})
    assert r["step_id"] == "names"
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"src1": "Big P1S"})
    assert r["type"] == "create_entry"
    await hass.async_block_till_done()
    r = await hass.config_entries.options.async_init(entry.entry_id)
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"next_step_id": "costs"})
    r = await hass.config_entries.options.async_configure(r["flow_id"], {"price_per_kg": 25, "reorder_days": 21})
    assert r["type"] == "create_entry"
    await hass.async_block_till_done()
    assert entry.options["names"] == {"src1": "Big P1S"} and entry.options["reorder_days"] == 21
    assert "Big P1S" in hass.states.get("sensor.print_deck_p1s_used").attributes["friendly_name"]


async def _setup(hass, options=None):
    await setup_printer(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.config_entries.flow.async_configure(result["flow_id"], options or {})
    await hass.async_block_till_done()
    return hass.config_entries.async_entries(DOMAIN)[0]


async def test_energy_cost_todo_and_maintenance(hass: HomeAssistant):
    hass.states.async_set("sensor.printers_energy", "10.0", {"unit_of_measurement": "kWh", "device_class": "energy"})
    await _setup(hass, {"energy_entity": "sensor.printers_energy", "price_per_kwh": 0.30, "price_per_kg": 20})
    hass.states.async_set("sensor.p1s_t_print_status", "running")
    await hass.async_block_till_done()
    hass.states.async_set("sensor.printers_energy", "10.5", {"unit_of_measurement": "kWh"})
    hass.states.async_set("sensor.p1s_t_ams_1_tray_1", "Bambu PLA Matte", tray(70))      # 100 g
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_print_status", "finish")
    await hass.async_block_till_done()
    s = hass.states.get("sensor.print_deck_filament_in_stock")
    job = s.attributes["jobs"][0]
    assert job["kwh"] == 0.5 and job["cost"] == 2.15                                  # £2 filament + £0.15 power
    assert float(hass.states.get("sensor.print_deck_cost_month").state) == 2.15
    assert hass.states.get("sensor.print_deck_p1s_maintenance_due") is not None
    assert hass.states.get("todo.print_deck_shopping_list") is not None
    await hass.services.async_call(DOMAIN, "maintenance_done", {"printer": "P1S", "task": "plate"}, blocking=True)


async def test_spoolman_push(hass: HomeAssistant, aioclient_mock):
    base = "http://spoolman.local:7912/api/v1"
    aioclient_mock.get(f"{base}/info", json={"version": "0.22"})
    aioclient_mock.get(f"{base}/field/spool", json=[{"key": "tag"}])
    aioclient_mock.get(f"{base}/spool", json=[])
    aioclient_mock.get(f"{base}/vendor", json=[{"id": 3, "name": "Bambu Lab"}])
    aioclient_mock.get(f"{base}/filament", json=[])
    aioclient_mock.post(f"{base}/filament", json={"id": 9})
    aioclient_mock.post(f"{base}/spool", json={"id": 42})
    aioclient_mock.patch(f"{base}/spool/42", json={"id": 42})
    aioclient_mock.put(f"{base}/spool/42/use", json={"id": 42})
    entry = await _setup(hass)
    hass.config_entries.async_update_entry(entry, options={**entry.options, "spoolman_url": "http://spoolman.local:7912"})
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_print_status", "running")
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_ams_1_tray_1", "Bambu PLA Matte", tray(78))
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_print_status", "finish")
    await hass.async_block_till_done()
    calls = [(c[0], str(c[1])) for c in aioclient_mock.mock_calls]
    assert ("POST", f"{base}/spool") in calls
    use = [c for c in aioclient_mock.mock_calls if str(c[1]).endswith("/spool/42/use")]
    assert use and use[0][2] == {"use_weight": 20.0}


async def test_history_keeps_model_preview(hass: HomeAssistant, hass_ws_client, tmp_path):
    """At print end the model preview is saved for the history card, and the panel gets signed links for it."""
    from pathlib import Path
    from types import SimpleNamespace
    from unittest.mock import patch
    from homeassistant.setup import async_setup_component
    await setup_printer(hass)
    src = hass.config_entries.async_get_entry("src1")
    er.async_get(hass).async_get_or_create("image", "bambu_lab", "T_cover", suggested_object_id="p1s_t_cover_image",
                                           config_entry=src, translation_key="cover_image")
    assert await async_setup_component(hass, "websocket_api", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 20
    with patch("homeassistant.components.image.async_get_image", return_value=SimpleNamespace(content=png)):
        hass.states.async_set("sensor.p1s_t_print_status", "running")
        await hass.async_block_till_done(wait_background_tasks=True)
        hass.states.async_set("sensor.p1s_t_print_status", "finish")
        await hass.async_block_till_done(wait_background_tasks=True)
    job = hass.states.get("sensor.print_deck_filament_in_stock").attributes["jobs"][0]
    assert job["cover"] and not job.get("photo")
    assert (Path(hass.config.path("bambu_print_deck/photos")) / f"{job['id']}.cover").read_bytes() == png
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "bambu_print_deck/photos", "jobs": [job["id"]]})
    msg = await ws.receive_json()
    urls = msg["result"][job["id"]]
    assert "kind=cover" in urls["cover"] and "kind=photo" in urls["photo"] and "authSig" in urls["cover"]


async def test_rename_from_card(hass: HomeAssistant, hass_ws_client):
    from homeassistant.setup import async_setup_component
    await setup_printer(hass)
    assert await async_setup_component(hass, "websocket_api", {})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_print_status", "running")
    await hass.async_block_till_done()
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "bambu_print_deck/rename", "printer": "p1s_t", "name": "  Workshop P1S "})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"]["name"] == "Workshop P1S"
    await hass.async_block_till_done()
    await ws.send_json({"id": 2, "type": "bambu_print_deck/printers"})
    msg = await ws.receive_json()
    assert msg["result"]["printers"][0]["name"] == "Workshop P1S"
    deck = list(hass.data[DOMAIN].values())[0]
    assert "Workshop P1S" in deck.ledger.data["current"] and "P1S" not in deck.ledger.data["current"]


async def test_dropout_keeps_job_and_finds_feeding_tray(hass: HomeAssistant):
    """offline mid-print is the same job, and an 'Empty' active-tray sensor falls back to the AMS tray marked active."""
    await setup_printer(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"printers": ["src1"]})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_print_status", "running")
    await hass.async_block_till_done()
    deck = list(hass.data[DOMAIN].values())[0]
    started = deck.ledger.data["current"]["P1S"]["start"]
    hass.states.async_set("sensor.p1s_t_print_status", "offline")
    await hass.async_block_till_done()
    hass.states.async_set("sensor.p1s_t_print_status", "running")
    await hass.async_block_till_done()
    assert deck.ledger.data["current"]["P1S"]["start"] == started
    hass.states.async_set("sensor.p1s_t_active_tray", "Empty", {"empty": True})
    hass.states.async_set("sensor.p1s_t_print_weight", "73.2")
    hass.states.async_set("sensor.p1s_t_print_status", "finish")
    await hass.async_block_till_done()
    job = deck.ledger.data["jobs"][-1]
    assert job["grams"] == 73.2 and job["spools"] == {"A" * 32: 73.2}
