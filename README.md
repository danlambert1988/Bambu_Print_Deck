# Bambu Print Deck

One install turns your Bambu Lab printers into a complete print room in Home Assistant: a live dashboard, controls, filament tracking by colour, stock and reordering, costs, maintenance, print history and ready-made automations. There's nothing to configure beyond ticking your printers.

Bambu Print Deck builds on the [Bambu Lab integration (ha-bambulab)](https://github.com/greghesp/ha-bambulab). It never talks to a printer itself. It reads the entities ha-bambulab already gives you and does everything else.

## What you get

A **Bambu Print Deck** page appears in the sidebar with four tabs, and every printer is already on it.

**Live**
- Totals: how many printers are printing, the next to finish, grams used today, filament in stock, cost over the last 30 days, and colours running low.
- Each printer animated: the hotend and bed glow while heating, fans spin, the feeding spool turns and the part grows as it prints. Under it are the job thumbnail and the camera.
- AMS slots with Bambu's own colour names, the spool in use highlighted, and AMS humidity with a "dry it" warning.

**Controls**
- A workshop row: all lights, your fume extractor, and the switch that powers your printers (it needs a second tap, and it's locked while anything is printing), plus refresh all.
- Pause, resume and stop. Stop needs a second tap, so a stray tap can't kill a print.
- Lights, camera switches, speed profiles, fan sliders and any other control your printer exposes.
- **Care:** maintenance per printer from its print hours: clean the plate, lubricate rails and lead screws, check the nozzle and hotend, check AMS feeders and PTFE tubes, replace the carbon filter. Tap Done when you've done it.
- **Automations**, each with its own on/off switch (see below), plus your own printer automations with on/off and Run.

**Filament**
- A shopping list of colours that will run out soon at your own rate of use, with a shop link. It's also a Home Assistant to-do list.
- Stock per colour: unopened rolls, part rolls, grams left and when each colour runs out. Add or remove rolls with + and −, and add new filament from Bambu's colour list.
- Every spool, where it is (which printer and slot, or the shelf) and what's left on it.
- A print log of every print: its colours, grams, time and cost.

**Stats**
- Cost over the last 7 days, 30 days and 12 months, split into filament and electricity.
- Success rate per printer.
- Grams by colour per day, week, month and year, in g or kg, with trends and your most-used colours.
- Grams per printer per day, AMS humidity history and printer hours.
- Print history with a photo of each finished plate.

## Automations

All built in, with no YAML. Each one has a switch on the Controls tab.

| Automation | What it does | Starts |
|:--|:--|:--|
| Print finished | Notifies you with a picture of the model | On |
| Print failed or error | Notifies you with a camera snapshot and the printer's error | On |
| First layer check | Sends a camera snapshot once the first layer is down | On |
| Spool running low | Warns you when the spool feeding a print drops below your low level | On |
| AMS too damp | Tells you to dry the filament or change the desiccant (at most once a day per AMS) | On |
| Maintenance due | Tells you when a printer is due a service | On |
| Time to reorder | Tells you when a colour you use will run out within your reorder window | On |
| Weekly report | Sunday 6pm: prints, success rate, grams, cost, and anything due | On |
| Fume extractor | Runs your extractor while any printer prints, then switches it off after a delay | Off until you pick the switch |
| Chamber lights | Turns the chamber light on while printing, for the camera | Off |

Notifications go to every phone with the Home Assistant app, unless you pick specific ones.

## How filament is measured

Every Bambu spool reports its serial number, its weight and roughly how much is left. When that figure drops during a print, the difference is filament used: in that colour, by that printer, for that print. When a print finishes and the printer has the print file on its own storage (an SD card or USB stick), it also reports the exact weight the slicer worked out. Print Deck then corrects the print's total to that exact weight. Prints marked `~` in the log were estimated from the spool percentage alone.

Put storage in each printer if you can. Without it, the AMS moves in whole percent, which is 10 g on a 1 kg roll.

When a brand new spool goes into an AMS, one unopened roll of that colour comes out of stock automatically. Spools without RFID (third-party ones) are still tracked by the slot they're in.

## Costs

Each print's cost is its grams times your price per kg (one price for everything, set in Settings), plus electricity. For electricity, pick the energy meter of the plug your printers run from. Print Deck shares each reading between the printers printing at that moment. Use a fixed price per kWh, or pick a sensor with your live tariff price; prices above 5 are read as pence.

## Spoolman

Optional. Add your Spoolman address in Settings, and:
- Bambu RFID spools are created in Spoolman automatically, under the vendor Bambu Lab with the right material and colour. Each is tagged with its serial number so it's matched again next time.
- Each spool's location (printer and slot, or Shelf) is kept up to date.
- After every print, the grams each spool gave are booked in Spoolman, so Spoolman's remaining weight follows your prints.

## Install

1. Install and set up **Bambu Lab (ha-bambulab)** first.
2. Add this repository: Settings → Marketplace → Add from link (or HACS → Custom repositories) → `https://github.com/danlambert1988/Bambu_Print_Deck`, type **Integration**. Download it.
3. Restart Home Assistant.
4. Settings → Devices & services → Add integration → **Bambu Print Deck**. There are three short screens:
   - Your printers (all ticked).
   - Automations: phones to notify, your fume extractor, the switch that powers your printers, and warning levels.
   - Costs: price per kg, energy meter, electricity price, and reorder window.

**Bambu Print Deck** then appears in the sidebar.

Printers in cloud mode only share their light and camera with Home Assistant. For pause, stop, speed and fans, set the printer to LAN Only with Developer Mode on.

## Settings

Settings → Devices & services → Bambu Print Deck → Configure has four pages:
- **Printers and names**
- **Automations and notifications**
- **Costs and shopping list**
- **Spoolman**

## Cards for your own dashboards

The page is built from cards you can also use anywhere. They load on their own.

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

## Entities

| Entity | What it is |
|:--|:--|
| `sensor.print_deck_filament_in_stock` | Grams in stock; its attributes feed the page |
| `sensor.print_deck_used_today`, `_week`, `_month`, `_year` | Grams used |
| `sensor.print_deck_used_<material>_<colour>` | Running total per colour (works with statistics graphs) |
| `sensor.print_deck_<printer>_used` | Running total per printer |
| `sensor.print_deck_<printer>_maintenance_due` | Number of jobs due, with the list |
| `sensor.print_deck_cost_month`, `_year` | Printing cost |
| `switch.print_deck_auto_<name>` | One per automation |
| `todo.print_deck_shopping_list` | Colours to reorder |

## Services

| Service | Fields |
|:--|:--|
| `bambu_print_deck.add_stock` | material, colour, rolls, roll_g |
| `bambu_print_deck.remove_stock` | material, colour, rolls, roll_g |
| `bambu_print_deck.adjust_spool` | spool_id, plus remain_g or finished: true |
| `bambu_print_deck.maintenance_done` | printer, task (plate, rails, nozzle, ams or filter) |
| `bambu_print_deck.spoolman_sync` | none |

## Removing it

Delete the integration under Settings → Devices & services. Its data, page and entities go with it, so a reinstall starts clean.

## Development

```
pip install pytest-homeassistant-custom-component
pytest
```

MIT licence. Bambu Print Deck is an independent community project, not made or endorsed by Bambu Lab. Bambu Lab and its product names are trademarks of their owner.
