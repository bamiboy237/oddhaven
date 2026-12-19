import { describe, expect, test } from "bun:test";
import {
  World,
  findLocation,
  findPath,
  loadTiledMap,
  nearestWalkableTile,
} from "@oddhaven/engine";
import townJson from "../../client/public/assets/town.json";
import residentsJson from "../../shared/src/data/residents.json";
import mysteryJson from "../../engine/src/data/arthur-bell.json";

type TownJson = {
  width: number;
  height: number;
  layers: Array<{ name: string; type: string; data?: number[]; objects?: Array<{ name: string; x: number; y: number }> }>;
};

const town = townJson as TownJson;
const map = loadTiledMap(town);
const roster = residentsJson as {
  residents: Array<{ id: string; homeLocationId: string; workplaceLocationId: string }>;
};

const waterLayer = town.layers.find((layer) => layer.name === "water")?.data ?? [];
const water = new Uint8Array(town.width * town.height);
for (let index = 0; index < waterLayer.length; index++) {
  if (waterLayer[index] !== 0) water[index] = 1;
}

const placeTiles = new Map<string, [number, number]>();
const placeLayer = town.layers.find((layer) => layer.name === "places");
for (const object of placeLayer?.objects ?? []) {
  placeTiles.set(object.name, [Math.floor(object.x / 32), Math.floor(object.y / 32)]);
}

function tileIndex(x: number, y: number): number {
  return y * town.width + x;
}

function routeTo(from: [number, number], to: [number, number]) {
  const start = nearestWalkableTile(map, from[0], from[1]);
  const goal = nearestWalkableTile(map, to[0], to[1]);
  if (!start || !goal) return { start, goal, path: null };
  return { start, goal, path: findPath(map, start, goal) };
}

function landmarkPairs(): Array<{ name: string; from: string; to: string }> {
  const pairs = [
    ["spawn", "cafe"],
    ["spawn", "library"],
    ["spawn", "town-square"],
    ["spawn", "pier"],
    ["spawn", "post-office"],
    ["cafe", "library"],
    ["library", "town-hall"],
    ["pier", "market"],
    ["clinic", "cemetery"],
    ["observatory", "mine"],
    ["north-trail", "waterfall"],
  ];
  return pairs
    .filter(([, to]) => placeTiles.has(to))
    .map(([from, to]) => ({
      name: from === "spawn" ? `spawn -> ${to}` : `${from} -> ${to}`,
      from,
      to,
    }));
}

function tileOf(id: string): [number, number] {
  if (id === "spawn") return [38, 65];
  const tile = placeTiles.get(id);
  if (!tile) throw new Error(`Unknown place: ${id}`);
  return tile;
}

describe("real-town routes", () => {
  test("every resident can walk home to work on a deterministic, 4-directional, walkable route", () => {
    const failures: string[] = [];
    const seen = new Set<string>();

    for (const resident of roster.residents) {
      const key = `${resident.homeLocationId}->${resident.workplaceLocationId}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const from = tileOf(resident.homeLocationId);
      const to = tileOf(resident.workplaceLocationId);
      const { path } = routeTo(from, to);
      if (!path) {
        failures.push(`${key}: no route`);
        continue;
      }
      if (path.length === 0) continue;

      const again = routeTo(from, to).path;
      if (JSON.stringify(again) !== JSON.stringify(path)) {
        failures.push(`${key}: non-deterministic route`);
      }

      for (let index = 0; index < path.length; index++) {
        const [x, y] = path[index]!;
        const previous = index === 0 ? nearestWalkableTile(map, from[0], from[1])! : path[index - 1]!;
        const manhattan = Math.abs(x - previous[0]) + Math.abs(y - previous[1]);
        if (manhattan !== 1) failures.push(`${key}: diagonal or jump at ${x},${y}`);
        if (!map.walkable[tileIndex(x, y)]) failures.push(`${key}: blocked tile ${x},${y}`);
        if (water[tileIndex(x, y)] === 1) {
          // Exact legal footprints: pier deck and the three creek bridges.
          const onPier =
            (y === 46 && x >= 10 && x <= 16) ||
            (y === 47 && x >= 10 && x <= 12);
          const onBridge =
            (x === 17 && (y === 18 || y === 19)) ||
            (x === 45 && y === 21) ||
            (x === 65 && (y === 15 || y === 16));
          if (!onPier && !onBridge) {
            failures.push(`${key}: water crossing outside legal bridge/pier tiles at ${x},${y}`);
          }
          if (!map.walkable[tileIndex(x, y)]) failures.push(`${key}: water tile not walkable ${x},${y}`);
          if (map.paths[tileIndex(x, y)] !== 1) failures.push(`${key}: water crossing not on a footpath bridge ${x},${y}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });

  test("landmark routes are deterministic and stay on walkable tiles", () => {
    const failures: string[] = [];
    for (const pair of landmarkPairs()) {
      const from = tileOf(pair.from);
      const to = tileOf(pair.to);
      const { path } = routeTo(from, to);
      if (!path) {
        failures.push(`${pair.name}: no route`);
        continue;
      }
      if (path.length === 0) continue;
      const again = routeTo(from, to).path;
      if (JSON.stringify(again) !== JSON.stringify(path)) failures.push(`${pair.name}: non-deterministic`);
      for (let index = 0; index < path.length; index++) {
        const [x, y] = path[index]!;
        const previous = index === 0 ? nearestWalkableTile(map, from[0], from[1])! : path[index - 1]!;
        if (Math.abs(x - previous[0]) + Math.abs(y - previous[1]) !== 1) failures.push(`${pair.name}: jump at ${x},${y}`);
        if (!map.walkable[tileIndex(x, y)]) failures.push(`${pair.name}: blocked tile ${x},${y}`);
      }
    }
    expect(failures).toEqual([]);
  });

  test("every door tile is exactly on the footpath network", () => {
    const offNetwork: string[] = [];
    for (const [id, [x, y]] of placeTiles) {
      const index = tileIndex(x, y);
      if (!map.walkable[index]) offNetwork.push(`${id}: door tile is blocked`);
      else if (map.paths[index] !== 1) offNetwork.push(`${id}: door tile is not a footpath`);
    }
    expect(offNetwork).toEqual([]);
  });

  test("the server's routine executor uses these routes for NPC trips", () => {
    const world = World.load({
      map,
      townSeed: residentsJson,
      mystery: mysteryJson,
      startGameMinutes: 7 * 60,
    });
    world.clock.setScale(24);
    const start = world.clock.currentGameMinutes;
    let guard = 0;
    while (world.clock.currentGameMinutes < start + 180 && guard++ < 100) {
      world.tick(2_000);
    }
    const where = (id: string) => world.residents.get(id)?.atLocationId;
    expect(where("eleanor-voss")).toBe("library");
    expect(where("james-reed")).toBe("pier");
    expect(where("june-okafor")).toBe("cafe");
    expect(where("ida-marsh")).toBe("clinic");
  });
});
