import type { Facing } from "@oddhaven/shared";

/** Movement execution. The model only ever chooses a destination; the engine
 * walks the resident there with no inference, updating the directional facing
 * as tiles are entered. */

export interface MoveState {
  /** Remaining tile path, next tile first. */
  path: Array<[number, number]>;
  /** Progress toward the next tile, in tiles. */
  progress: number;
  targetLocationId: string;
}

/** At normal clock speed, walk 0.75 tiles (24 world pixels) per second. */
export const WALK_TILES_PER_GAME_MINUTE = 1.5;

export interface Movable {
  pace?: number;
  tile: [number, number];
  facing: Facing;
  move: MoveState | undefined;
}

export function facingBetween(from: [number, number], to: [number, number]): Facing {
  if (to[1] < from[1]) return "north";
  if (to[1] > from[1]) return "south";
  if (to[0] > from[0]) return "east";
  return "west";
}

/** Consume only the distance left on the current tile. Carry any extra
 * distance into the next one, including when a tick spans a turn. */
export function advanceWalk(
  mover: Movable,
  dtGameMinutes: number,
  onTileEntered?: () => void,
): string | undefined {
  let remaining = WALK_TILES_PER_GAME_MINUTE * dtGameMinutes * (mover.pace ?? 1);
  while (remaining > 0 && mover.move?.path.length) {
    const move = mover.move;
    const next = move.path[0]!;
    mover.facing = facingBetween(mover.tile, next);
    const distance = 1 - move.progress;
    if (remaining < distance) {
      move.progress += remaining;
      break;
    }
    remaining -= distance;
    move.progress = 0;
    move.path.shift();
    mover.tile = [next[0], next[1]];
    onTileEntered?.();
    if (!move.path.length) {
      mover.move = undefined;
      return move.targetLocationId;
    }
  }
  return undefined;
}

export class MovementSystem {
  /**
   * Advance all movers by dt game minutes. Calls onTileEntered for each tile
   * crossed and onArrived when a mover completes its path.
   */
  step<T extends Movable & { state?: {status: string} }>(
    movers: Map<string, T>,
    dtGameMinutes: number,
    onArrived: (id: string, mover: T, locationId: string) => void,
    onTileEntered: (id: string, mover: T) => void,
  ): void {
    for (const [id, mover] of movers) {
      if (!mover.move || mover.state?.status === "thinking") continue;
      const arrived = advanceWalk(mover, dtGameMinutes, () => onTileEntered(id, mover));
      if (arrived !== undefined) onArrived(id, mover, arrived);
    }
  }
}
