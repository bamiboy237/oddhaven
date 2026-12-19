/**
 * Perception: who can see or hear what. This is what keeps private
 * conversations private — a listener only receives an utterance when within
 * earshot. Line-of-sight through walls is a later refinement; range is
 * Chebyshev distance for now, which stays conservative indoors.
 */

export const HEARING_RANGE_TILES = 6;
export const SIGHT_RANGE_TILES = 12;

export type Tile = [number, number];

export function chebyshev(a: Tile, b: Tile): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

export function canHear(a: Tile, b: Tile): boolean {
  return chebyshev(a, b) <= HEARING_RANGE_TILES;
}

export function canSee(a: Tile, b: Tile): boolean {
  return chebyshev(a, b) <= SIGHT_RANGE_TILES;
}

/** Whether a listener at listenerTile hears a conversation centered on
 * conversationTile. Used before delivering any utterance to an NPC context. */
export function withinConversationRange(
  listenerTile: Tile,
  conversationTile: Tile,
): boolean {
  return canHear(listenerTile, conversationTile);
}
