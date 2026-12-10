"""The Print Deck shopping list: colours running out within your reorder window, as a Home Assistant to-do list.
Ticking an item off (or deleting it) means you've ordered it: it stays off the list for 10 days."""
from __future__ import annotations

from urllib.parse import quote_plus

from homeassistant.components.todo import TodoItem, TodoItemStatus, TodoListEntity, TodoListEntityFeature
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import dt as dt_util

from .const import CONF_REORDER_DAYS, CONF_STORE, DEFAULT_STORE, DOMAIN, SIGNAL_UPDATE


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    add([ShoppingList(hass.data[DOMAIN][entry.entry_id])])


class ShoppingList(TodoListEntity):
    _attr_has_entity_name = True
    _attr_name = "Shopping list"
    _attr_icon = "mdi:cart-outline"
    _attr_should_poll = False
    _attr_supported_features = TodoListEntityFeature.UPDATE_TODO_ITEM | TodoListEntityFeature.DELETE_TODO_ITEM

    def __init__(self, deck):
        self.deck = deck
        self._attr_unique_id = f"{deck.entry.entry_id}_shopping"
        self.entity_id = "todo.print_deck_shopping_list"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, deck.entry.entry_id)}, name="Bambu Print Deck",
                                            manufacturer="Bambu Print Deck", model="Filament ledger")

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_UPDATE, self.async_write_ha_state))

    def rows(self) -> list:
        days = int(self.deck.opts.get(CONF_REORDER_DAYS, 14))
        return self.deck.ledger.reorder(dt_util.now().date(), days)

    @property
    def todo_items(self) -> list:
        store = self.deck.opts.get(CONF_STORE) or DEFAULT_STORE
        out = []
        for r in self.rows():
            name = f"{r['material'].replace('Bambu ', '')} {r['colour']}"
            when = f"about {r['days_left']} days left" if r["days_left"] is not None else "almost none left"
            desc = f"{when} at {r['avg_g_day']:.0f} g a day. {r['stock_g']} g in stock. Buy: {store}{quote_plus(r['material'] + ' ' + r['colour'])}"
            out.append(TodoItem(uid=r["key"], summary=name + (f" ({r['code']})" if r.get("code") else ""),
                                status=TodoItemStatus.NEEDS_ACTION, description=desc))
        return out

    async def async_update_todo_item(self, item: TodoItem) -> None:
        if item.status == TodoItemStatus.COMPLETED:
            self.deck.ledger.mark_ordered(item.uid, dt_util.now().date())
            self.deck.save()

    async def async_delete_todo_items(self, uids: list) -> None:
        for uid in uids:
            self.deck.ledger.mark_ordered(uid, dt_util.now().date())
        self.deck.save()
