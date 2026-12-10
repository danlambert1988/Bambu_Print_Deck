"""Bambu Print Deck ledger: spools, filament usage and stock. Pure Python, no Home Assistant imports, so it is
tested on its own (tests/test_ledger.py).

How usage is measured
  * Every Bambu spool reports a unique serial (tray_uuid), its starting weight (tray_weight) and an
    estimate of what is left (remain, whole percent). When remain falls while the printer is printing,
    the drop times the spool weight is filament used, from that spool, in that colour, by that printer.
  * When a print ends and the printer reports the exact weight the slicer planned (print_weight, only
    when the printer has storage for the print file), the job's per-colour figures are scaled to that
    exact total. With no percentage drop seen (third-party spools), the exact weight goes to the spool
    that was feeding.

How stock works
  * Stock is unopened rolls per material and colour (add or remove them from the dashboard).
  * The first time a spool serial is seen nearly full (95% or more), one unopened roll of that material
    and colour is taken out of stock: it has been opened. From then on it is a part roll, tracked by
    serial wherever it is loaded, until it runs out.
"""
from __future__ import annotations

import datetime as dt
import re
from typing import Any, Iterable, Optional

FULL_PCT = 95            # a spool first seen at or above this was a new roll
MAX_STEP_PCT = 30        # a drop bigger than this in one reading is a spool swap or a reset, not usage
MIN_STUCK_G = 10.0       # a print must use at least this much (and 1.5% of the roll) before a stuck % counts as stuck
EMPTY_UUID = "0" * 32
KEEP_JOBS = 500
KEEP_DAYS = 800
DEFAULT_ROLL_G = 1000.0


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(text).lower()).strip("_") or "unknown"


def norm_hex(c) -> str:
    """'#000000ff' / '000000FF' / '#000000' -> '000000FF'."""
    h = str(c).lstrip("#").upper()
    return h + "FF" if len(h) == 6 else h


class Colours:
    """Bambu's own colour names, from Bambu Studio's colour list: (filament id, colours) -> name, code."""

    def __init__(self, data: dict):
        self.by_key: dict = {}
        self.types: dict = {}
        self.entries = data.get("colors") or []
        for e in self.entries:
            self.by_key[(e["id"], "/".join(norm_hex(c) for c in e["colors"]))] = e
            self.types.setdefault(e["id"], e["type"])

    def lookup(self, filament_id: str, colours: Iterable[str]) -> Optional[dict]:
        return self.by_key.get((filament_id or "", "/".join(norm_hex(c) for c in colours)))

    def materials(self) -> list:
        """Every Bambu material in the list, as the AMS names it ("Bambu PLA Matte")."""
        return sorted({"Bambu " + t for t in self.types.values()})

    def colours_for(self, material: str) -> list:
        t = material.replace("Bambu ", "", 1)
        return [e for e in self.entries if e["type"] == t]


def read_tray(attrs: dict) -> Optional[dict]:
    """A tray sensor's attributes -> {uuid, name, type, filament_id, colours, weight_g, remain, active}.
    None for an empty slot or one the AMS cannot read."""
    if not attrs or attrs.get("empty") or attrs.get("name") in (None, "", "?"):
        return None
    cols = attrs.get("cols") or ([attrs["color"]] if attrs.get("color") else [])
    try:
        weight = float(attrs.get("tray_weight") or 0) or DEFAULT_ROLL_G
    except (TypeError, ValueError):
        weight = DEFAULT_ROLL_G
    try:
        remain = int(attrs.get("remain"))
    except (TypeError, ValueError):
        remain = -1
    uuid = str(attrs.get("tray_uuid") or "")
    return {"uuid": uuid if uuid and uuid != EMPTY_UUID else "", "name": attrs.get("name"),
            "type": attrs.get("type"), "filament_id": attrs.get("filament_id") or "",
            "colours": [norm_hex(c) for c in cols], "weight_g": weight,
            "remain": remain if attrs.get("remain_enabled", True) is not False else -1,
            "active": bool(attrs.get("active"))}


class Ledger:
    """All Bambu Print Deck state, as one JSON-able dict (self.data), saved by the integration."""

    def __init__(self, colours: Colours, data: Optional[dict] = None):
        self.colours = colours
        self.data = data or {}
        self.prices: dict = {}      # material ("Bambu PLA Matte") -> price per kg; "_default" for the rest
        for k, v in (("spools", {}), ("stock", {}), ("jobs", []), ("totals", {}), ("daily", {}),
                     ("current", {}), ("colour_info", {}), ("events", []), ("printer_totals", {}),
                     ("costs", {}), ("printer_hours", {}), ("maint", {}), ("ordered", {})):
            self.data.setdefault(k, v)

    # ------------------------------------------------------------------ colours
    def colour_of(self, tray: dict) -> dict:
        """The colour bucket a spool's usage counts towards: material + Bambu colour name (or hex)."""
        hit = self.colours.lookup(tray.get("filament_id"), tray.get("colours") or [])
        name = hit["name"] if hit else ("#" + (tray.get("colours") or ["?"])[0].lstrip("#")[:6])
        material = tray.get("name") or "Unknown"
        key = slug(material + " " + name)
        info = {"key": key, "material": material, "colour": name, "code": hit["code"] if hit else "",
                "hex": "#" + ((tray.get("colours") or ["#808080FF"])[0].lstrip("#")[:6])}
        self.data["colour_info"].setdefault(key, info)
        return info

    # ------------------------------------------------------------------ usage
    def _add_usage(self, key: str, grams: float, printer: str, when: dt.datetime) -> None:
        if grams <= 0:
            return
        self.data["totals"][key] = round(self.data["totals"].get(key, 0.0) + grams, 2)
        day = when.date().isoformat()
        d = self.data["daily"].setdefault(day, {})
        d[key] = round(d.get(key, 0.0) + grams, 2)
        pk = "printer:" + printer
        d[pk] = round(d.get(pk, 0.0) + grams, 2)
        pt = self.data["printer_totals"]
        pt[printer] = round(pt.get(printer, 0.0) + grams, 2)
        for old in sorted(self.data["daily"])[:-KEEP_DAYS]:
            del self.data["daily"][old]
        job = self.data["current"].get(printer)
        if job is not None:
            job["by_colour"][key] = round(job["by_colour"].get(key, 0.0) + grams, 2)

    def observe_tray(self, printer: str, slot: str, attrs: dict, when: dt.datetime, printing: bool) -> float:
        """A tray reading. Registers the spool, opens a roll from stock when a new one is loaded, and books
        any drop in remain% while printing as usage. Returns grams booked."""
        tray = read_tray(attrs)
        if tray is None:
            return 0.0
        info = self.colour_of(tray)
        sid = tray["uuid"] or "manual:%s:%s" % (printer, slot)
        sp = self.data["spools"].get(sid)
        if sp is None:
            sp = {"id": sid, "rfid": bool(tray["uuid"]), "colour": info["key"], "material": info["material"],
                  "colour_name": info["colour"], "hex": info["hex"], "weight_g": tray["weight_g"],
                  "remain_pct": tray["remain"], "used_g": 0.0, "first_seen": when.isoformat(),
                  "opened_from_stock": False}
            self.data["spools"][sid] = sp
            if tray["uuid"] and tray["remain"] >= FULL_PCT:
                sp["opened_from_stock"] = self._open_roll(info["key"], when)
        booked = 0.0
        if sp.get("own"):
            # Print Deck is counting this spool itself because the printer's % was stuck. Hand it back as soon
            # as the printer reports something different (a re-read, a fixed AMS, a genuinely moving number).
            if tray["remain"] >= 0 and tray["remain"] != sp.get("stuck_pct"):
                sp.pop("own", None)
                sp.pop("remain_g", None)
                sp.pop("stuck_pct", None)
            else:
                self._take_slot(sid, "%s %s" % (printer, slot))
                sp.update(weight_g=tray["weight_g"], last_seen=when.isoformat(), location="%s %s" % (printer, slot), loaded=True)
                if tray["active"]:
                    sp["last_active"] = when.isoformat()
                return 0.0
        prev = sp.get("remain_pct", -1)
        now_pct = tray["remain"]
        if printing and prev >= 0 and now_pct >= 0 and 0 < prev - now_pct <= MAX_STEP_PCT:
            booked = round((prev - now_pct) * tray["weight_g"] / 100.0, 2)
            sp["used_g"] = round(sp.get("used_g", 0.0) + booked, 2)
            self._add_usage(info["key"], booked, printer, when)
            job = self.data["current"].get(printer)
            if job is not None:
                job["spools"][sid] = round(job["spools"].get(sid, 0.0) + booked, 2)
        loc = "%s %s" % (printer, slot)
        self._take_slot(sid, loc)
        sp.update(remain_pct=now_pct, weight_g=tray["weight_g"], last_seen=when.isoformat(), location=loc, loaded=True)
        if tray["active"]:
            sp["last_active"] = when.isoformat()
        return booked

    def _take_slot(self, sid: str, loc: str) -> None:
        """One spool per slot: whatever was loaded here before is now on the shelf."""
        for other, sp in self.data["spools"].items():
            if other != sid and sp.get("loaded") and sp.get("location") == loc:
                sp["loaded"] = False
                sp["location"] = "Shelf"

    def unload_missing(self, printer: str, present: Iterable[str]) -> None:
        """Spools that were in this printer but are not any more are on the shelf."""
        keep = set(present)
        for sid, sp in self.data["spools"].items():
            if sp.get("loaded") and str(sp.get("location", "")).startswith(printer + " ") and sid not in keep:
                sp["loaded"] = False
                sp["location"] = "Shelf"

    # ------------------------------------------------------------------ jobs
    def job_start(self, printer: str, task: str, when: dt.datetime, progress: float = 0.0) -> dict:
        """progress: how far the print already was when tracking began (picked up mid-print)."""
        job = {"printer": printer, "task": task or "", "start": when.isoformat(), "by_colour": {}, "spools": {},
               "start_progress": max(0.0, min(100.0, float(progress or 0))),
               "kwh": 0.0, "cost_energy": 0.0, "id": "%s-%s" % (slug(printer), when.strftime("%Y%m%d%H%M%S"))}
        self.data["current"][printer] = job
        return job

    def job_end(self, printer: str, status: str, when: dt.datetime, exact_g: Optional[float] = None,
                feeding: Optional[dict] = None) -> Optional[dict]:
        """Closes the printer's job. With an exact weight, scales the job's per-colour grams to it (or books
        it to the feeding spool when no drop was seen). Returns the finished job."""
        job = self.data["current"].pop(printer, None)
        if job is None:
            return None
        est = sum(job["by_colour"].values())
        exact = float(exact_g) if exact_g and float(exact_g) > 0 else None
        if exact is not None and job.get("start_progress"):
            exact *= (100.0 - job["start_progress"]) / 100.0      # only the part we watched
            job["partial"] = True
        if exact is not None and status != "failed":
            if est > 0:
                f = exact / est
                for key, g in list(job["by_colour"].items()):
                    adj = round(g * f - g, 2)
                    if adj:
                        self._add_correction(key, adj, printer, when)
                    job["by_colour"][key] = round(g * f, 2)
                job["spools"] = {sid: round(g * f, 2) for sid, g in job["spools"].items()}
            elif feeding is not None:
                tray = read_tray(feeding)
                if tray is not None:
                    info = self.colour_of(tray)
                    self.data["current"][printer] = job          # so _add_usage books it to this job
                    self._add_usage(info["key"], exact, printer, when)
                    self.data["current"].pop(printer, None)
                    sid = tray["uuid"] or None
                    if sid:
                        job["spools"][sid] = round(job["spools"].get(sid, 0.0) + exact, 2)
                    if sid and sid in self.data["spools"]:
                        sp = self.data["spools"][sid]
                        sp["used_g"] = round(sp.get("used_g", 0.0) + exact, 2)
                        self._count_own(sp, exact, tray["remain"])
            job["exact"] = True
        job.update(end=when.isoformat(), status=status, grams=round(sum(job["by_colour"].values()), 2))
        try:
            job["minutes"] = round((when - dt.datetime.fromisoformat(job["start"])).total_seconds() / 60)
        except (TypeError, ValueError):
            job["minutes"] = None
        if job.get("minutes") and printer not in self.data.setdefault("hours_from_printer", []):
            ph = self.data["printer_hours"]
            ph[printer] = round(ph.get(printer, 0.0) + job["minutes"] / 60.0, 3)
        job["cost_filament"] = round(sum(g / 1000.0 * self.price_per_kg(k) for k, g in job["by_colour"].items()), 2)
        job["cost"] = round(job["cost_filament"] + job.get("cost_energy", 0.0), 2)
        c = self.data["costs"].setdefault(when.date().isoformat(), {"filament": 0.0, "energy": 0.0, "kwh": 0.0})
        c["filament"] = round(c["filament"] + job["cost_filament"], 2)
        self.data["jobs"].append(job)
        del self.data["jobs"][:-KEEP_JOBS]
        return job

    def _add_correction(self, key: str, grams: float, printer: str, when: dt.datetime) -> None:
        """Signed adjustment (exact weight vs the % estimate); totals never go below zero."""
        self.data["totals"][key] = round(max(0.0, self.data["totals"].get(key, 0.0) + grams), 2)
        day = when.date().isoformat()
        d = self.data["daily"].setdefault(day, {})
        d[key] = round(max(0.0, d.get(key, 0.0) + grams), 2)
        pk = "printer:" + printer
        d[pk] = round(max(0.0, d.get(pk, 0.0) + grams), 2)
        pt = self.data["printer_totals"]
        pt[printer] = round(max(0.0, pt.get(printer, 0.0) + grams), 2)

    # ------------------------------------------------------------------ costs
    def price_per_kg(self, colour_key: str) -> float:
        info = self.data["colour_info"].get(colour_key) or {}
        p = self.prices or {}
        return float(p.get(info.get("material", ""), p.get("_default", 20.0)))

    def add_energy(self, printers: list, kwh: float, price: float, when: dt.datetime) -> None:
        """kWh used by the printers in one meter step, shared equally by those printing."""
        if kwh <= 0:
            return
        c = self.data["costs"].setdefault(when.date().isoformat(), {"filament": 0.0, "energy": 0.0, "kwh": 0.0})
        c["kwh"] = round(c["kwh"] + kwh, 4)
        c["energy"] = round(c["energy"] + kwh * price, 4)
        share = kwh / max(1, len(printers))
        for pr in printers:
            job = self.data["current"].get(pr)
            if job is not None:
                job["kwh"] = round(job.get("kwh", 0.0) + share, 4)
                job["cost_energy"] = round(job.get("cost_energy", 0.0) + share * price, 4)

    def cost_window(self, today: dt.date, days: int) -> dict:
        out = {"filament": 0.0, "energy": 0.0, "kwh": 0.0}
        for d, row in self.data["costs"].items():
            try:
                age = (today - dt.date.fromisoformat(d)).days
            except ValueError:
                continue
            if 0 <= age < days:
                for k in out:
                    out[k] = round(out[k] + row.get(k, 0.0), 3)
        out["total"] = round(out["filament"] + out["energy"], 2)
        return out

    # ------------------------------------------------------------------ maintenance
    MAINT = {
        "plate": ("Clean the build plate", 20),
        "rails": ("Clean and lubricate rails and lead screws", 200),
        "nozzle": ("Check the nozzle and hotend for wear and clogs", 300),
        "ams": ("Check AMS feeders and PTFE tubes", 400),
        "filter": ("Replace the carbon filter", 500),
    }

    def maintenance(self, printer: str) -> list:
        hours = self.data["printer_hours"].get(printer, 0.0)
        done = self.data["maint"].get(printer, {})
        out = []
        for key, (name, every) in self.MAINT.items():
            since = round(hours - done.get(key, 0.0), 1)
            out.append({"key": key, "name": name, "every_h": every, "since_h": since,
                        "due": since >= every, "pct": min(100, round(100 * since / every))})
        return out

    def set_hours(self, printer: str, hours) -> None:
        """Use the printer's own hour counter when it has one. The first time a printer is seen, every
        maintenance job starts counting from now (we can't know when it was last done)."""
        src = self.data.setdefault("hours_from_printer", [])
        if hours is not None and hours >= 0:
            self.data["printer_hours"][printer] = round(hours, 2)
            if printer not in src:
                src.append(printer)
        if hours is None or hours < 0:
            return                       # printer offline: wait for a real reading before starting the clocks
        m = self.data["maint"].get(printer)
        # First real reading, or clocks that were started at 0 h while the printer was offline (an older bug):
        # start every maintenance job from the printer's hours now.
        if m is None or (hours > 0 and m and all(v == 0 for v in m.values()) and not self.data.get("maint_marked", {}).get(printer)):
            self.data["maint"][printer] = {k: round(hours, 2) for k in self.MAINT}

    def mark_done(self, printer: str, key: str) -> None:
        self.data["maint"].setdefault(printer, {})[key] = self.data["printer_hours"].get(printer, 0.0)
        self.data.setdefault("maint_marked", {})[printer] = True

    # ------------------------------------------------------------------ history
    def success(self, today: dt.date, days: int = 30) -> dict:
        out: dict = {}
        for j in self.data["jobs"]:
            try:
                age = (today - dt.date.fromisoformat(j["end"][:10])).days
            except (KeyError, ValueError):
                continue
            if 0 <= age < days:
                r = out.setdefault(j["printer"], {"done": 0, "failed": 0, "cancelled": 0})
                r[{"finish": "done", "failed": "failed"}.get(j.get("status"), "cancelled")] += 1
        for r in out.values():
            n = r["done"] + r["failed"] + r["cancelled"]
            r["rate"] = round(100 * r["done"] / n) if n else None
        return out

    def week_report(self, today: dt.date) -> dict:
        jobs = [j for j in self.data["jobs"] if j.get("end") and 0 <= (today - dt.date.fromisoformat(j["end"][:10])).days < 7]
        use = {k: g for k, g in self.window_usage(today, 7).items() if not k.startswith("printer:")}
        top = max(use.items(), key=lambda kv: kv[1])[0] if use else None
        info = self.data["colour_info"].get(top or "", {})
        cost = self.cost_window(today, 7)
        return {"prints": len(jobs), "done": sum(1 for j in jobs if j.get("status") == "finish"),
                "failed": sum(1 for j in jobs if j.get("status") == "failed"),
                "grams": round(sum(use.values())), "hours": round(sum((j.get("minutes") or 0) for j in jobs) / 60, 1),
                "cost": cost["total"], "kwh": round(cost["kwh"], 2),
                "top": ("%s %s" % (info.get("material", "").replace("Bambu ", ""), info.get("colour", ""))).strip() if top else None}

    # ------------------------------------------------------------------ stock
    def _open_roll(self, key: str, when: dt.datetime) -> bool:
        st = self.data["stock"].get(key)
        if st and st.get("count", 0) > 0:
            st["count"] -= 1
            self._event("opened", key, 1, when)
            return True
        return False

    def add_stock(self, material: str, colour_name: str, count: int, roll_g: float, when: dt.datetime,
                  hex_colour: Optional[str] = None) -> dict:
        key = slug(material + " " + colour_name)
        info = self.data["colour_info"].get(key)
        if info is None:
            hit = next((e for e in self.colours.colours_for(material) if e["name"].lower() == colour_name.lower()), None)
            info = {"key": key, "material": material, "colour": hit["name"] if hit else colour_name,
                    "code": hit["code"] if hit else "",
                    "hex": "#" + (hit["colors"][0].lstrip("#")[:6] if hit else (hex_colour or "#808080").lstrip("#")[:6])}
            self.data["colour_info"][key] = info
        st = self.data["stock"].setdefault(key, {"key": key, "count": 0, "roll_g": roll_g})
        st["count"] = max(0, int(st.get("count", 0)) + int(count))
        st["roll_g"] = roll_g or st.get("roll_g") or DEFAULT_ROLL_G
        self._event("added" if count >= 0 else "removed", key, abs(int(count)), when)
        return st

    def rename_printer(self, old: str, new: str) -> None:
        """Carry a printer's history over to its new name: current job, hours, care, jobs, daily usage, spools."""
        if not old or not new or old == new:
            return
        d = self.data
        for key in ("current", "printer_hours", "maint", "printer_totals", "maint_marked"):
            if old in (d.get(key) or {}) and new not in d[key]:
                d[key][new] = d[key].pop(old)
        if old in d.get("hours_from_printer", []):
            d["hours_from_printer"] = [new if x == old else x for x in d["hours_from_printer"]]
        for job in d.get("jobs", []):
            if job.get("printer") == old:
                job["printer"] = new
        if (cur := d.get("current", {}).get(new)) is not None:
            cur["printer"] = new
        for day in d.get("daily", {}).values():
            if "printer:" + old in day:
                day["printer:" + new] = round(day.get("printer:" + new, 0.0) + day.pop("printer:" + old), 2)
        for sid, sp in list(d.get("spools", {}).items()):
            loc = str(sp.get("location", ""))
            if loc.startswith(old + " "):
                sp["location"] = new + loc[len(old):]
            if sid.startswith("manual:%s:" % old):
                d["spools"]["manual:%s:%s" % (new, sid.split(":", 2)[2])] = d["spools"].pop(sid)
                d["spools"]["manual:%s:%s" % (new, sid.split(":", 2)[2])]["id"] = "manual:%s:%s" % (new, sid.split(":", 2)[2])

    def _count_own(self, sp: dict, grams: float, printer_pct: int) -> None:
        """A print used `grams` from this spool and the printer's % never moved: the printer isn't tracking it.
        From now on Print Deck counts it down itself, assuming it was full when first seen (tap to correct)."""
        w = float(sp.get("weight_g") or DEFAULT_ROLL_G)
        if not sp.get("own"):
            if grams < max(MIN_STUCK_G, 0.015 * w) or printer_pct < 0:
                return
            sp.update(own=True, stuck_pct=printer_pct, remain_g=w - float(sp.get("used_g", 0.0)) + grams, own_assumed=True)
        sp["remain_g"] = round(max(0.0, float(sp["remain_g"]) - grams), 1)
        sp["remain_pct"] = max(0, min(100, round(100.0 * sp["remain_g"] / w)))

    def adjust_spool(self, spool_id: str, remain_g: Optional[float] = None, finished: bool = False) -> Optional[dict]:
        sp = self.data["spools"].get(spool_id)
        if sp is None:
            return None
        if finished:
            sp["remain_pct"] = 0
            sp["finished"] = True
            sp.pop("own", None)
        elif remain_g is not None:
            w = float(sp.get("weight_g") or DEFAULT_ROLL_G)
            # Your figure stands until the printer reports a different % for this spool.
            if not sp.get("own"):
                sp["stuck_pct"] = sp.get("remain_pct", -1)
            sp.update(own=True, own_assumed=False, remain_g=round(max(0.0, float(remain_g)), 1))
            sp["remain_pct"] = max(0, min(100, round(100.0 * sp["remain_g"] / w)))
        return sp

    def _event(self, kind: str, key: str, n: int, when: dt.datetime) -> None:
        self.data["events"].append({"t": when.isoformat(), "kind": kind, "colour": key, "n": n})
        del self.data["events"][:-200]

    # ------------------------------------------------------------------ views
    def window_usage(self, today: dt.date, days: int) -> dict:
        out: dict = {}
        for d, row in self.data["daily"].items():
            try:
                age = (today - dt.date.fromisoformat(d)).days
            except ValueError:
                continue
            if 0 <= age < days:
                for k, g in row.items():
                    out[k] = round(out.get(k, 0.0) + g, 2)
        return out

    def summary(self, today: dt.date) -> list:
        """One row per colour: unopened rolls, part rolls, grams left on part rolls, grams in stock, and
        grams used today, this week (7 days), this month (30) and this year (365). Most used first."""
        wins = {n: self.window_usage(today, d) for n, d in (("day", 1), ("week", 7), ("month", 30), ("year", 365))}
        days_used = max(1, min(30, (today - min((dt.date.fromisoformat(d) for d in self.data["daily"]), default=today)).days + 1))
        keys = set(self.data["stock"]) | set(self.data["totals"]) | {sp["colour"] for sp in self.data["spools"].values()}
        rows = []
        for k in keys:
            info = self.data["colour_info"].get(k) or {"key": k, "material": "", "colour": k, "hex": "#808080", "code": ""}
            st = self.data["stock"].get(k) or {}
            mine = [sp for sp in self.data["spools"].values() if sp["colour"] == k and not sp.get("finished")]
            fulls = [sp for sp in mine if sp.get("remain_pct", -1) >= FULL_PCT]
            parts = [sp for sp in mine if sp.get("remain_pct", -1) < FULL_PCT and sp.get("remain_pct", -1) != 0]
            empties = [sp for sp in mine if sp.get("remain_pct", -1) == 0 and sp.get("loaded")]
            part_g = sum(sp["weight_g"] * sp["remain_pct"] / 100.0 for sp in parts if sp.get("remain_pct", -1) > 0)
            full_g = sum(sp["weight_g"] * sp["remain_pct"] / 100.0 for sp in fulls)
            roll_g = float(st.get("roll_g") or DEFAULT_ROLL_G)
            full = int(st.get("count", 0))
            avg = wins["month"].get(k, 0.0) / days_used
            stock_g = full * roll_g + part_g + full_g
            rows.append(dict(info, avg_g_day=round(avg, 1), days_left=(round(stock_g / avg) if avg > 0 else None),
                             price_kg=self.price_per_kg(k), stock_value=round(stock_g / 1000 * self.price_per_kg(k), 2),
                             full_rolls=full, full_spools=len(fulls), part_rolls=len(parts), part_g=round(part_g),
                             empty_spools=len(empties),
                             where=sorted(sp.get("location", "") for sp in mine if sp.get("loaded")),
                             unknown_part=sum(1 for sp in parts if sp.get("remain_pct", -1) < 0),
                             stock_g=round(stock_g), roll_g=roll_g,
                             used_total_g=round(self.data["totals"].get(k, 0.0), 1),
                             **{"used_%s_g" % n: round(w.get(k, 0.0), 1) for n, w in wins.items()}))
        return sorted(rows, key=lambda r: (-r["used_month_g"], -r["used_total_g"], r["material"], r["colour"]))

    def reorder(self, today: dt.date, within_days: int = 14, low_g: float = 250) -> list:
        """Colours to buy: running out within `within_days` at your 30-day rate, or under `low_g` in total
        for a colour you have loaded or have used."""
        out = []
        for r in self.summary(today):
            soon = r["days_left"] is not None and r["days_left"] <= within_days
            empty = r["stock_g"] < low_g and (r["used_total_g"] > 0 or r["where"])
            until = self.data["ordered"].get(r["key"])
            if (soon or empty) and not (until and until >= today.isoformat()):
                out.append(r)
        return out

    def mark_ordered(self, key: str, today: dt.date, days: int = 10) -> None:
        self.data["ordered"][key] = (today + dt.timedelta(days=days)).isoformat()

    def daily_series(self, today: dt.date, days: int = 90, top: int = 8) -> dict:
        """Per-colour grams per day for the last `days` days, the `top` most used colours (rest as Other)."""
        dates = [(today - dt.timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
        tot: dict = {}
        for d in dates:
            for k, g in (self.data["daily"].get(d) or {}).items():
                if not k.startswith("printer:"):
                    tot[k] = tot.get(k, 0.0) + g
        best = [k for k, _ in sorted(tot.items(), key=lambda kv: -kv[1])[:top]]
        series = []
        for k in best:
            info = self.data["colour_info"].get(k) or {}
            series.append({"key": k, "name": "%s %s" % (info.get("material", "").replace("Bambu ", ""), info.get("colour", k)),
                           "hex": info.get("hex", "#808080"),
                           "g": [round((self.data["daily"].get(d) or {}).get(k, 0.0), 1) for d in dates]})
        other = [round(sum(g for k, g in (self.data["daily"].get(d) or {}).items()
                           if not k.startswith("printer:") and k not in best), 1) for d in dates]
        if any(other):
            series.append({"key": "other", "name": "Other", "hex": "#607d8b", "g": other})
        printers = sorted({k[8:] for d in dates for k in (self.data["daily"].get(d) or {}) if k.startswith("printer:")})
        return {"dates": dates, "colours": series,
                "printers": [{"name": p, "g": [round((self.data["daily"].get(d) or {}).get("printer:" + p, 0.0), 1) for d in dates]}
                             for p in printers]}

    def monthly_series(self, today: dt.date, months: int = 24) -> dict:
        """Grams per colour per calendar month for the last `months` months (for monthly and yearly views)."""
        keys = []
        y, m = today.year, today.month
        for _ in range(months):
            keys.append("%04d-%02d" % (y, m))
            m -= 1
            if m == 0:
                y, m = y - 1, 12
        keys.reverse()
        agg: dict = {}
        for d, row in self.data["daily"].items():
            mk = d[:7]
            if mk in keys:
                for k, g in row.items():
                    agg.setdefault(mk, {})
                    agg[mk][k] = agg[mk].get(k, 0.0) + g
        cols = sorted({k for r in agg.values() for k in r if not k.startswith("printer:")},
                      key=lambda k: -sum(r.get(k, 0.0) for r in agg.values()))
        return {"months": keys,
                "colours": [{"key": k, "g": [round((agg.get(mk) or {}).get(k, 0.0), 1) for mk in keys]} for k in cols]}
