"""Push Bambu Print Deck's spools and usage into Spoolman (https://github.com/Donkie/Spoolman).

  * Every Bambu spool with an RFID serial gets a Spoolman spool (vendor "Bambu Lab", filament by material and
    colour), tagged with the serial in a `tag` extra field so it is matched again next time.
  * Where it sits (printer and AMS slot, or Shelf) is kept up to date as Spoolman's location.
  * After each print the grams each spool gave are booked with Spoolman's /use, so Spoolman's remaining
    weight follows your prints. Spools without RFID are left alone (nothing to match them by).
Failures are logged and never stop the filament ledger."""
from __future__ import annotations

import json
import logging

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

_LOGGER = logging.getLogger(__name__)
TAG = "tag"


class Spoolman:
    def __init__(self, hass: HomeAssistant, url: str, ledger):
        self.hass = hass
        self.url = url.rstrip("/")
        self.ledger = ledger
        self.ok = None
        self.error = None

    @property
    def map(self) -> dict:
        return self.ledger.data.setdefault("spoolman", {})

    async def _req(self, method: str, path: str, **kw):
        s = async_get_clientsession(self.hass)
        async with s.request(method, f"{self.url}/api/v1{path}", timeout=15, **kw) as r:
            if r.status >= 400:
                raise RuntimeError(f"{method} {path}: HTTP {r.status} {(await r.text())[:200]}")
            return await r.json(content_type=None)

    async def check(self) -> bool:
        try:
            await self._req("GET", "/info")
            await self._ensure_field()
            self.ok, self.error = True, None
        except Exception as err:  # noqa: BLE001
            self.ok, self.error = False, str(err)
        return bool(self.ok)

    async def _ensure_field(self) -> None:
        fields = await self._req("GET", "/field/spool")
        if not any(f.get("key") == TAG for f in fields or []):
            await self._req("POST", f"/field/spool/{TAG}", json={"name": "RFID tag", "field_type": "text"})

    async def _vendor(self) -> int:
        vs = await self._req("GET", "/vendor", params={"name": "Bambu Lab"})
        for v in vs or []:
            if v.get("name") == "Bambu Lab":
                return v["id"]
        return (await self._req("POST", "/vendor", json={"name": "Bambu Lab"}))["id"]

    async def _filament(self, sp: dict, vendor: int) -> int:
        material = (sp.get("material") or "").replace("Bambu ", "") or "PLA"
        name = sp.get("colour_name") or material
        hexc = (sp.get("hex") or "#808080").lstrip("#")[:6].upper()
        fs = await self._req("GET", "/filament", params={"vendor.id": vendor})
        for f in fs or []:
            if f.get("material") == material and (f.get("color_hex") or "").upper() == hexc and f.get("name") == name:
                return f["id"]
        body = {"name": name, "vendor_id": vendor, "material": material, "density": 1.24, "diameter": 1.75,
                "weight": float(sp.get("weight_g") or 1000), "color_hex": hexc}
        return (await self._req("POST", "/filament", json=body))["id"]

    async def spool_id(self, sid: str) -> int | None:
        """Spoolman spool for one of our spools (RFID serial), created on first sight."""
        sp = self.ledger.data["spools"].get(sid)
        if not sp or not sp.get("rfid"):
            return None
        if sid in self.map:
            return self.map[sid]
        tag = json.dumps(sid)
        for s in await self._req("GET", "/spool", params={"allow_archived": "true"}) or []:
            if (s.get("extra") or {}).get(TAG) == tag:
                self.map[sid] = s["id"]
                return s["id"]
        fil = await self._filament(sp, await self._vendor())
        remain = sp["weight_g"] * sp["remain_pct"] / 100.0 if sp.get("remain_pct", -1) >= 0 else sp["weight_g"]
        body = {"filament_id": fil, "initial_weight": float(sp["weight_g"]), "remaining_weight": round(remain, 1),
                "location": sp.get("location") or "", "extra": {TAG: tag}}
        new = await self._req("POST", "/spool", json=body)
        self.map[sid] = new["id"]
        return new["id"]

    async def sync_spools(self) -> None:
        if not await self.check():
            _LOGGER.warning("Bambu Print Deck: Spoolman not reachable: %s", self.error)
            return
        for sid, sp in list(self.ledger.data["spools"].items()):
            try:
                spid = await self.spool_id(sid)
                if spid is not None:
                    await self._req("PATCH", f"/spool/{spid}", json={"location": sp.get("location") or "Shelf"})
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Bambu Print Deck: Spoolman sync of a spool failed: %s", err)

    async def book_job(self, job: dict) -> None:
        for sid, grams in (job.get("spools") or {}).items():
            if grams <= 0:
                continue
            try:
                spid = await self.spool_id(sid)
                if spid is not None:
                    await self._req("PUT", f"/spool/{spid}/use", json={"use_weight": round(grams, 2)})
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Bambu Print Deck: Spoolman usage for a spool failed: %s", err)
