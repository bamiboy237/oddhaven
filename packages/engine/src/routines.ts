import type { World, ResidentRuntime } from "./world.js";
import { findLocation, isWalkable, nearestWalkableTile } from "./map.js";
import { findPath } from "./pathfinding.js";

/**
 * Routine executor: daily life without inference. Each resident has a daily
 * schedule; this system walks them between slots so the town lives while the
 * scheduler only wakes a resident for a decision that needs the model.
 */

export interface RoutineSlot {
  /** Start minute of day, 0-1439. A slot whose "to" is smaller than its
   * "from" wraps past midnight. */
  from: number;
  to: number;
  activity: string;
  locationId: string;
}

export interface Routine {
  slots: RoutineSlot[];
}

export function slotForMinute(
  slots: RoutineSlot[],
  minuteOfDay: number,
): RoutineSlot | undefined {
  for (const slot of slots) {
    const active =
      slot.from <= slot.to
        ? minuteOfDay >= slot.from && minuteOfDay < slot.to
        : minuteOfDay >= slot.from || minuteOfDay < slot.to;
    if (active) return slot;
  }
  return undefined;
}

/** Reserve a different stopping point for each visitor, including people
 * still en route. Prefer the paved frontage over the middle of a road. */
function stoppingPoint(world: World, resident: ResidentRuntime, x: number, y: number) {
  const { map } = world;
  const taken = new Set<number>();
  for (const other of world.residents.values()) {
    if (other === resident) continue;
    const [a, b] = other.move?.path.at(-1) ?? other.tile;
    taken.add(b * map.width + a);
  }
  let best: [number, number] | undefined;
  let score = Infinity;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const a = x + dx, b = y + dy;
      const index = b * map.width + a;
      if (!isWalkable(map, a, b) || taken.has(index)) continue;
      if (b === 41 && a >= 28 && (a < 41 || a > 49)) continue;
      const cost = dx * dx + dy * dy + (map.paths[index] ? 0 : 4) + (dy < 0 ? 2 : 0);
      if (cost < score) {
        score = cost;
        best = [a, b];
      }
    }
  }
  return best ?? nearestWalkableTile(map, x, y);
}

// Residents often repeat the same commute. Cache only routes on this map,
// never the destination reservation or a walker's mutable progress.
const commutes = new WeakMap<World["map"], Map<number,[number, number][]>>();

export function startWalk(
  world: World,
  resident: ResidentRuntime,
  locationId: string,
): boolean {
  const target = findLocation(world.map, locationId);
  if (!target) return false;
  const start = nearestWalkableTile(world.map, resident.tile[0], resident.tile[1]);
  const goal = stoppingPoint(world, resident, target.x, target.y);
  if (!start || !goal) return false;
  const {map} = world;
  let routes = commutes.get(map);
  if (!routes) {
    routes = new Map();
    commutes.set(map, routes);
  }
  const key = (start[1]*map.width + start[0])*map.walkable.length + goal[1]*map.width + goal[0];
  let path = routes.get(key);
  if (!path) {
    const route = findPath(map,start,goal);
    if (!route) return false;
    if (routes.size >= 2048) routes.delete(routes.keys().next().value!);
    routes.set(key,route);
    path = route;
  }
  if (!path.length) {
    resident.move = undefined;
    resident.state.status = "idle";
    resident.atLocationId = locationId;
    resident.state.location = locationId;
    return false;
  }
  resident.move = { path: path.slice(), progress: 0, targetLocationId: locationId };
  resident.state.status = "acting";
  return true;
}

export class RoutineExecutor {
  private readonly lastSlot = new Map<string, string>();

  update(world: World): void {
    const minuteOfDay = world.clock.snapshot().minuteOfDay;

    for (const [id, resident] of world.residents) {
      const slot = slotForMinute(resident.routine.slots, minuteOfDay);
      const previous = this.lastSlot.get(id);
      if (slot && previous !== undefined && previous !== slot.activity) {
        world.bus.publish(
          { type: "plan.block-ended", residentId: id, activity: slot.activity, locationId: slot.locationId },
          world.clock.currentGameMinutes,
        );
      }
      if (slot) this.lastSlot.set(id, slot.activity);

      if (resident.state.status === "thinking") continue;
      if (resident.appointmentUntil && world.clock.currentGameMinutes < resident.appointmentUntil) continue;
      if (!slot) continue;

      if (slot.activity === "sleep") {
        if (resident.atLocationId === slot.locationId) {
          resident.move = undefined;
          resident.state.status = "sleeping";
          continue;
        }
        // Not home yet: walk home first, then sleep on a later tick.
        if (!resident.move) startWalk(world, resident, slot.locationId);
        continue;
      }

      if (resident.state.status === "sleeping") resident.state.status = "idle";
      if (resident.move) continue;
      if (resident.atLocationId === slot.locationId) continue;

      if (startWalk(world, resident, slot.locationId)) {
        resident.state.plan = [
          {
            kind: "update_plan",
            steps: [`Routine: ${slot.activity} at ${slot.locationId}.`],
          },
        ];
      }
    }
  }
}
