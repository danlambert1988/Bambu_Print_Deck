import datetime as dt
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "custom_components" / "bambu_print_deck"))

from ledger import Colours, Ledger, read_tray  # noqa: E402

COLOURS = Colours(json.loads((ROOT / "custom_components" / "bambu_print_deck" / "frontend" / "bambu_colors.json").read_text()))
T0 = dt.datetime(2026, 12, 10, 9, 0)


def tray(remain, uuid="A" * 32, active=True, fid="GFA01", col="000000FF", name="Bambu PLA Matte", weight="1000"):
    return {"name": name, "type": "PLA", "filament_id": fid, "color": "#" + col, "cols": [col],
            "remain": remain, "remain_enabled": True, "tray_uuid": uuid, "tray_weight": weight,
            "active": active, "empty": False}


def test_colour_name_lookup():
    led = Ledger(COLOURS)
    info = led.colour_of(read_tray(tray(80)))
    assert info["colour"] == "Charcoal" and info["code"] == "11101"


def test_usage_only_while_printing_and_per_colour():
    led = Ledger(COLOURS)
    led.observe_tray("p1s", "AMS1 T1", tray(80), T0, printing=False)
    assert led.observe_tray("p1s", "AMS1 T1", tray(78), T0, printing=False) == 0
    led.job_start("p1s", "bracket", T0)
    assert led.observe_tray("p1s", "AMS1 T1", tray(75), T0, printing=True) == 30.0
    job = led.job_end("p1s", "finish", T0 + dt.timedelta(hours=1))
    assert job["grams"] == 30.0 and job["minutes"] == 60
    assert led.data["totals"]["bambu_pla_matte_charcoal"] == 30.0


def test_exact_weight_scales_job():
    led = Ledger(COLOURS)
    led.observe_tray("x2d", "AMS1 T1", tray(50), T0, False)
    led.job_start("x2d", "box", T0)
    led.observe_tray("x2d", "AMS1 T1", tray(46), T0, True)          # 40 g estimated
    led.job_end("x2d", "finish", T0, exact_g=36.5)
    assert led.data["totals"]["bambu_pla_matte_charcoal"] == 36.5
    assert led.data["jobs"][-1]["exact"] is True


def test_exact_weight_without_drop_goes_to_feeding_spool():
    led = Ledger(COLOURS)
    led.job_start("p2s", "clip", T0)
    led.job_end("p2s", "finish", T0, exact_g=12, feeding=tray(-1, uuid=""))
    assert led.data["totals"]["bambu_pla_matte_charcoal"] == 12


def test_spool_swap_is_not_usage():
    led = Ledger(COLOURS)
    led.job_start("p1s", "x", T0)
    led.observe_tray("p1s", "AMS1 T1", tray(90), T0, True)
    assert led.observe_tray("p1s", "AMS1 T1", tray(20), T0, True) == 0


def test_new_spool_opens_a_roll_from_stock():
    led = Ledger(COLOURS)
    led.add_stock("Bambu PLA Matte", "Charcoal", 3, 1000, T0)
    led.observe_tray("p1s", "AMS1 T1", tray(100, uuid="B" * 32), T0, False)
    led.observe_tray("p1s", "AMS1 T2", tray(40, uuid="C" * 32), T0, False)   # part roll, no stock change
    row = next(r for r in led.summary(T0.date()) if r["key"] == "bambu_pla_matte_charcoal")
    assert row["full_rolls"] == 2 and row["full_spools"] == 1 and row["part_rolls"] == 1
    assert row["part_g"] == 400 and row["stock_g"] == 3400


def test_windows_and_series():
    led = Ledger(COLOURS)
    led.job_start("p1s", "x", T0 - dt.timedelta(days=10))
    led.observe_tray("p1s", "S", tray(80), T0 - dt.timedelta(days=10), True)
    led.observe_tray("p1s", "S", tray(79), T0 - dt.timedelta(days=10), True)
    led.observe_tray("p1s", "S", tray(77), T0, True)
    row = led.summary(T0.date())[0]
    assert row["used_day_g"] == 20 and row["used_week_g"] == 20 and row["used_month_g"] == 30
    s = led.daily_series(T0.date(), days=14)
    assert s["colours"][0]["g"][-1] == 20 and s["printers"][0]["name"] == "p1s"


def test_unload_moves_to_shelf():
    led = Ledger(COLOURS)
    led.observe_tray("p1s", "AMS1 T1", tray(60), T0, False)
    led.unload_missing("p1s", [])
    assert led.data["spools"]["A" * 32]["location"] == "Shelf"


def test_monthly_series():
    led = Ledger(COLOURS)
    led.job_start("p1s", "x", T0)
    led.observe_tray("p1s", "S", tray(80), T0 - dt.timedelta(days=40), True)
    led.observe_tray("p1s", "S", tray(79), T0 - dt.timedelta(days=40), True)
    led.observe_tray("p1s", "S", tray(78), T0, True)
    s = led.monthly_series(T0.date(), 3)
    assert s["months"] == ["2026-10", "2026-11", "2026-12"]
    assert s["colours"][0]["g"] == [10.0, 0.0, 10.0]


def test_costs_hours_and_success():
    led = Ledger(COLOURS)
    led.prices = {"_default": 20.0, "Bambu PLA Matte": 25.0}
    led.observe_tray("p1s", "S", tray(80), T0, False)
    led.job_start("p1s", "box", T0)
    led.observe_tray("p1s", "S", tray(76), T0, True)                   # 40 g
    led.add_energy(["p1s", "x2d"], 0.4, 0.30, T0)                      # p1s gets 0.2 kWh = £0.06
    job = led.job_end("p1s", "finish", T0 + dt.timedelta(hours=2))
    assert job["cost_filament"] == 1.0 and job["cost"] == 1.06 and job["kwh"] == 0.2
    assert led.data["printer_hours"]["p1s"] == 2.0
    assert led.cost_window(T0.date(), 7)["total"] == 1.12               # filament £1 + all 0.4 kWh
    led.job_start("p1s", "x", T0)
    led.job_end("p1s", "failed", T0)
    assert led.success(T0.date())["p1s"]["rate"] == 50
    rep = led.week_report(T0.date())
    assert rep["prints"] == 2 and rep["done"] == 1 and rep["top"] == "PLA Matte Charcoal"


def test_maintenance():
    led = Ledger(COLOURS)
    led.data["printer_hours"]["p1s"] = 25
    m = {t["key"]: t for t in led.maintenance("p1s")}
    assert m["plate"]["due"] and not m["rails"]["due"]
    led.mark_done("p1s", "plate")
    assert not {t["key"]: t for t in led.maintenance("p1s")}["plate"]["due"]


def test_forecast_and_reorder():
    led = Ledger(COLOURS)
    led.add_stock("Bambu PLA Matte", "Charcoal", 0, 1000, T0)
    led.observe_tray("p1s", "S", tray(30), T0 - dt.timedelta(days=9), False)
    led.job_start("p1s", "x", T0 - dt.timedelta(days=9))
    led.observe_tray("p1s", "S", tray(20), T0 - dt.timedelta(days=9), True)     # 100 g over 10 days
    row = next(r for r in led.summary(T0.date()) if r["key"] == "bambu_pla_matte_charcoal")
    assert row["avg_g_day"] == 10.0 and row["days_left"] == 20               # 200 g left
    assert [r["key"] for r in led.reorder(T0.date(), 21)] == ["bambu_pla_matte_charcoal"]
    led.mark_ordered("bambu_pla_matte_charcoal", T0.date())
    assert led.reorder(T0.date(), 21) == []


def test_mid_print_pickup_scales_only_the_watched_part():
    led = Ledger(COLOURS)
    led.observe_tray("p1s", "S", tray(50), T0, False)
    led.job_start("p1s", "box", T0, progress=75)
    led.observe_tray("p1s", "S", tray(48), T0, True)          # 20 g seen in the last quarter
    led.job_end("p1s", "finish", T0, exact_g=100.0)           # whole print 100 g, last quarter 25 g
    assert led.data["totals"]["bambu_pla_matte_charcoal"] == 25.0 and led.data["jobs"][-1]["partial"]


def test_hours_from_printer_and_maintenance_baseline():
    led = Ledger(COLOURS)
    led.set_hours("p1s", 340.0)
    assert not any(t["due"] for t in led.maintenance("p1s"))  # first sight: counting starts now
    led.set_hours("p1s", 361.0)
    assert {t["key"]: t for t in led.maintenance("p1s")}["plate"]["due"]


def test_stuck_percent_is_counted_by_print_deck():
    """The printer says 4% and never moves while a print uses 60 g: Print Deck takes over, assuming it was full."""
    led = Ledger(COLOURS)
    led.observe_tray("p2s", "AMS1 T1", tray(4), T0, False)
    led.job_start("p2s", "kit", T0)
    led.observe_tray("p2s", "AMS1 T1", tray(4), T0, True)
    led.job_end("p2s", "finish", T0, exact_g=60.0, feeding=tray(4))
    sp = led.data["spools"]["A" * 32]
    assert sp["own"] and sp["own_assumed"] and sp["remain_g"] == 940.0 and sp["remain_pct"] == 94
    # still stuck: the printer's 4% does not overwrite our count, the next print counts down
    led.observe_tray("p2s", "AMS1 T1", tray(4), T0, False)
    assert sp["remain_pct"] == 94
    led.job_start("p2s", "kit 2", T0)
    led.job_end("p2s", "finish", T0, exact_g=40.0, feeding=tray(4))
    assert sp["remain_g"] == 900.0 and sp["remain_pct"] == 90
    # the printer starts reporting something real: hand back to the printer
    led.observe_tray("p2s", "AMS1 T1", tray(88), T0, False)
    assert not sp.get("own") and sp["remain_pct"] == 88


def test_small_print_does_not_trigger_and_user_can_set_grams():
    led = Ledger(COLOURS)
    led.observe_tray("p2s", "AMS1 T1", tray(4), T0, False)
    led.job_start("p2s", "clip", T0)
    led.job_end("p2s", "finish", T0, exact_g=5.0, feeding=tray(4))
    sp = led.data["spools"]["A" * 32]
    assert not sp.get("own")
    led.adjust_spool("A" * 32, remain_g=1000)
    assert sp["own"] and not sp["own_assumed"] and sp["remain_pct"] == 100
    led.observe_tray("p2s", "AMS1 T1", tray(4), T0, False)          # printer still says 4%: your figure stands
    assert sp["remain_pct"] == 100
    led.job_start("p2s", "clip", T0)
    led.job_end("p2s", "finish", T0, exact_g=5.0, feeding=tray(4))
    assert sp["remain_g"] == 995.0


def test_rename_printer_keeps_history():
    led = Ledger(COLOURS)
    led.observe_tray("P2S 1527", "AMS1 T1", tray(80), T0, False)
    led.job_start("P2S 1527", "box", T0)
    led.observe_tray("P2S 1527", "AMS1 T1", tray(77), T0, True)
    led.job_end("P2S 1527", "finish", T0 + dt.timedelta(hours=2))
    led.set_hours("P2S 1527", 100)
    led.rename_printer("P2S 1527", "Left P2S")
    assert led.data["jobs"][-1]["printer"] == "Left P2S"
    assert "Left P2S" in led.data["maint"] and "P2S 1527" not in led.data["maint"]
    assert led.data["spools"]["A" * 32]["location"] == "Left P2S AMS1 T1"
    day = led.data["daily"][T0.date().isoformat()]
    assert day.get("printer:Left P2S") == 30.0 and "printer:P2S 1527" not in day


def test_maintenance_waits_for_real_hours_and_repairs_zero_start():
    led = Ledger(COLOURS)
    led.set_hours("P1S", None)                       # offline at startup: no clocks yet
    assert "P1S" not in led.data["maint"]
    led.set_hours("P1S", 31)
    assert all(t["since_h"] == 0 for t in led.maintenance("P1S"))
    led2 = Ledger(COLOURS, {"maint": {"X2D": {k: 0.0 for k in Ledger.MAINT}}})
    led2.set_hours("X2D", 84)                        # clocks started at 0 h by the old bug: restart from now
    assert all(t["since_h"] == 0 for t in led2.maintenance("X2D"))
    led2.mark_done("X2D", "plate")
    led2.set_hours("X2D", 90)
    assert led2.maintenance("X2D")[0]["since_h"] == 6


def test_new_spool_in_a_slot_moves_the_old_one_to_the_shelf():
    led = Ledger(COLOURS)
    led.observe_tray("P2S", "AMS1 T1", tray(4, uuid="B" * 32), T0, False)
    led.observe_tray("P2S", "AMS1 T1", tray(80, uuid="C" * 32), T0, False)
    old, new = led.data["spools"]["B" * 32], led.data["spools"]["C" * 32]
    assert old["location"] == "Shelf" and not old["loaded"] and new["location"] == "P2S AMS1 T1"
