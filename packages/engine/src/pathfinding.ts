import { isWalkable, type TownMap } from "./map.js";

/** A* over the tile grid, four-directional to match the directional walk
 * cycles. Returns the tile path excluding the start tile, or null when the
 * goal cannot be reached. */

type Tile = [number, number];

const NEIGHBOR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function heuristic(a: Tile, b: Tile): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
}

/** Authored lanes are cheaper than open ground, so residents prefer the main
 * street and footpaths without making cross-country travel impossible. */
export function findPath(
  map: TownMap,
  start: Tile,
  goal: Tile,
): Tile[] | null {
  if (!isWalkable(map, start[0], start[1])) return null;
  if (!isWalkable(map, goal[0], goal[1])) return null;

  const key = (tile: Tile) => tile[1] * map.width + tile[0];
  const startKey = key(start);
  const goalKey = key(goal);
  if (startKey === goalKey) return [];

  // Bucket priority by twentieths of a step. All edge costs and the Manhattan
  // estimate are exact integers in these units. A better route can leave an
  // older entry behind; the first entry we settle is always the cheapest.
  const size = map.width * map.height;
  const cost = new Int32Array(size).fill(0x7fffffff);
  const parent = new Int32Array(size);
  const settled = new Uint8Array(size);
  // A step increases priority by at most 33 + 20. Reuse buckets after
  // that horizon instead of allocating a sparse array for a long walk.
  const queue: number[][] = Array.from({length: 54}, () => []);
  let pending = 1;
  let priority = heuristic(start, goal) * 20;
  queue[priority % queue.length]!.push(startKey);
  cost[startKey] = 0;
  while (pending) {
    const bucket = queue[priority % queue.length]!;
    if (!bucket.length) {
      priority++;
      continue;
    }
    pending--;
    const current = bucket.pop()!;
    if (settled[current]) continue;
    if (current === goalKey) {
      const path: Tile[] = [];
      for (let k = current; k !== startKey; k = parent[k]!) {
        path.push([k % map.width, Math.floor(k / map.width)]);
      }
      return path.reverse();
    }
    settled[current] = 1;
    const x = current % map.width;
    const y = Math.floor(current / map.width);
    for (const [dx, dy] of NEIGHBOR_OFFSETS) {
      const a = x + dx, b = y + dy;
      if (!isWalkable(map, a, b)) continue;
      const next = b * map.width + a;
      const total = cost[current]! + (map.paths?.[next] ? 20 : 33);
      if (settled[next] || total >= cost[next]!) continue;
      cost[next] = total;
      parent[next] = current;
      const score = total + heuristic([a,b], goal) * 20;
      queue[score % queue.length]!.push(next);
      pending++;
    }
  }
  return null;
}