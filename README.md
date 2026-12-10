# Bambu Print Deck

Filament tracking, stock and live dashboards for every Bambu Lab printer in Home Assistant.

Bambu Print Deck sits on top of the [Bambu Lab integration (ha-bambulab)](https://github.com/greghesp/ha-bambulab). It never talks to a printer itself: it watches the printer and AMS entities that integration already gives you and turns them into:

* **Usage per colour**: grams used per Bambu colour (Charcoal, Jade White, …) per day, week, month and year, with trends, per printer and per print.
* **Stock**: unopened rolls per colour, part rolls, and grams left on each part roll. When a brand new spool goes into an AMS, one roll comes out of stock automatically.
* **A print log**: every print with its colours, grams and time.
* **Its own sidebar page**, added on install with nothing to set up. Four tabs:
  * **Live**: every printer animated (hotend and bed glow while heating, fans and the feeding spool spin, the part grows), its camera, AMS slots with the spool in use highlighted and AMS humidity, plus fleet totals.
  * **Controls**: pause, resume and stop (stop needs a second tap), lights, camera switches, speed profiles, fan sliders and any other control the printer exposes, plus your printer automations with on/off and run.
  * **Filament**: stock, spools and the print log.
  * **Stats**: usage by colour per day, week, month and year, grams per printer per day, AMS humidity history and printer hours.
* **Built-in automations**, each with an on/off switch on the Controls tab and no YAML: print finished (with a picture of the model), print failed or printer error, first layer check (camera snapshot), spool running low, AMS too damp, fume extractor while printing (off after a delay), and chamber lights on while printing. Notifications go to every phone with the Home Assistant app unless you pick specific ones.
* **Dashboard cards** for your own dashboards, loaded automatically: a live animated printer (hotend and bed glow while heating, fans and the feeding spool spin, the part grows), a stock card and a usage card. Every number opens Home Assistant's own history.

## How usage is measured

Bambu spools report a serial number, their weight and an estimate of what's left. When that estimate drops while a printer is printing, the drop is filament used, in that colour, by that printer. When a print finishes and the printer has the print file on its storage (SD card or USB stick), it also reports the exact sliced weight, and Bambu Print Deck corrects the print's total to it. Prints marked `~` in the log were estimated from the spool percentage only.

Tip: put storage in each printer. Without it, usage comes from the AMS percentage alone, which moves in whole percent (10 g on a 1 kg roll).

## Install

1. Install and set up **Bambu Lab (ha-bambulab)** first.
2. HACS → ⋮ → Custom repositories → add this repo as an **Integration**, then download *Bambu Print Deck*. Or copy `custom_components/bambu_print_deck` into your `config/custom_components` folder.
3. Restart Home Assistant.
4. Settings → Devices & services → Add integration → **Bambu Print Deck**, and tick your printers. **Bambu Print Deck** appears in the sidebar.

Printers in cloud mode only expose their light and camera to Home Assistant. For pause, stop, speed and fans, switch the printer to LAN Only with Developer Mode on.

## Cards

```yaml
type: custom:print-deck-printer
printer: p1s_01p00a000000000   # the start of your printer's entity ids
name: P1S
```

```yaml
type: custom:print-deck-stock
```

```yaml
type: custom:print-deck-usage
```

## Services

* `bambu_print_deck.add_stock`: material, colour, rolls, roll_g
* `bambu_print_deck.remove_stock`: same fields
* `bambu_print_deck.adjust_spool`: spool_id plus remain_g, or finished: true

## Settings

Settings → Devices & services → Bambu Print Deck → Configure: which printers, short names, which phones to notify, the fume extractor (any switch, fan, light or input boolean), how long it keeps running after the last print, and the spool-low and AMS-damp levels.

## Entities

* `sensor.print_deck_filament_in_stock`: grams in stock; its attributes feed the cards
* `sensor.print_deck_used_today`, `_week`, `_month`, `_year`
* `sensor.print_deck_used_<material_colour>`: running total per colour (works with Statistics graphs)
* one *filament used* sensor per printer

## Development

```
pip install pytest-homeassistant-custom-component
pytest
```

MIT licence. Not affiliated with Bambu Lab.
