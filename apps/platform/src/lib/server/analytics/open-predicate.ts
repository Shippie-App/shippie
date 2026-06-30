/**
 * SQL predicate for genuine "app open" analytics events.
 *
 * The original `LIKE '%open%' OR LIKE '%launch%'` substring match over-counted:
 * it also matched common UI events that merely contain "open" (menu_open,
 * drawer_open, modal_open, ship_opened, keyboard_open_in_tool, …), inflating
 * the "opens" metric per app by how makers happened to name unrelated events.
 *
 * We can't allow-list exact names (maker apps emit arbitrary event names via the
 * SDK, so a strict list risks dropping real opens). Instead we keep the broad
 * match but EXCLUDE the well-known UI-interaction substrings — a net-truthful
 * improvement that still captures app_open / launch / open / opened / etc.
 *
 * Single source of truth — previously this string was duplicated in 3 places.
 */

/** UI-interaction substrings that contain "open"/"launch" but are NOT app opens. */
const NON_OPEN_SUBSTRINGS = [
  'menu',
  'drawer',
  'modal',
  'sheet',
  'dropdown',
  'popover',
  'panel',
  'accordion',
  'tooltip',
  'keyboard',
  'drops_opened',
  'ship_opened',
  'tab_open',
  'nav_open',
  'settings_open',
  'filter_open',
  'search_open',
] as const;

/**
 * Build the predicate. `column` is an internal, NON-user-controlled column
 * reference (e.g. `event_name` or `e.event_name`) — never request input.
 */
export function openEventPredicate(column = 'event_name'): string {
  const c = `lower(${column})`;
  const negations = NON_OPEN_SUBSTRINGS.map((t) => `${c} NOT LIKE '%${t}%'`).join(' AND ');
  return `((${c} LIKE '%open%' OR ${c} LIKE '%launch%') AND ${negations})`;
}
