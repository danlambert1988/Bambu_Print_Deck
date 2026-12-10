DOMAIN = "bambu_print_deck"
SOURCE_DOMAIN = "bambu_lab"            # the ha-bambulab integration this builds on
CONF_PRINTERS = "printers"             # list of ha-bambulab config entry ids
CONF_NAMES = "names"                   # {entry_id: friendly name}
STORE_VERSION = 1
SIGNAL_UPDATE = "bambu_print_deck_update"
SIGNAL_NEW_COLOUR = "bambu_print_deck_new_colour"
PRINTING = {"running", "pause", "prepare", "slicing", "init"}
ENDED = {"finish", "failed", "idle"}
CONF_PRICE_KG = "price_per_kg"          # default filament price per kg
CONF_ENERGY = "energy_entity"           # kWh meter (total) for the printers' plug(s)
CONF_PRICE_KWH = "price_per_kwh"        # fixed electricity price
CONF_PRICE_ENTITY = "price_entity"      # or a sensor with the current price per kWh
CONF_SPOOLMAN = "spoolman_url"
CONF_REORDER_DAYS = "reorder_days"
CONF_STORE = "store_url"                # shop search link prefix for reorders
CONF_CURRENCY = "currency"
DEFAULT_STORE = "https://store.bambulab.com/search?q="
