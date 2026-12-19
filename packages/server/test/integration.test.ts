import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { WorldStore } from "@oddhaven/engine";
import { Game } from "../src/game.js";
import { MockProvider } from "../src/providers/mock.js";
import type { ServerConfig } from "../src/config.js";

type TownJson = {
  width: number;
  height: number;
  tilewidth: number;
  layers: Array<{ name: string; type: string; data?: number[]; objects?: Array<{ name: string; x: number; y: number; properties?: Array<{ name: string; value: unknown }> }> }>;
};

const town = (await Bun.file("packages/client/public/assets/town.json").json()) as TownJson;
const roster = (await Bun.file("packages/server/src/data/residents.json").json()) as {
  households: Array<{ homeLocationId: string }>;
  residents: Array<{ id: string; homeLocationId: string; workplaceLocationId: string }>;
};

function placeTiles(map: TownJson): Map<string, [number, number]> {
  const layer = map.layers.find((layer) => layer.name === "places");
  const result = new Map<string, [number, number]>();
  for (const object of layer?.objects ?? []) {
    result.set(object.name, [Math.floor(object.x / map.tilewidth), Math.floor(object.y / map.tilewidth)]);
  }
  return result;
}

function walkable(map: TownJson): (x: number, y: number) => boolean {
  const collision = map.layers.find((layer) => layer.name === "collision")?.data ?? [];
  return (x, y) => {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
    return collision[y * map.width + x] === 0;
  };
}

describe("map integration", () => {
  test("the client, shared and server map copies agree", async () => {
    const client = await Bun.file("packages/client/public/assets/town.json").json();
    const shared = await Bun.file("packages/shared/src/data/town.json").json();
    const server = await Bun.file("packages/server/src/data/town.json").json();
    expect(shared).toEqual(client);
    expect(server).toEqual(client);
  });

  test("required layers and the 32px tileset are present", () => {
    const names = town.layers.map((layer) => layer.name);
    for (const required of ["ground", "decor", "collision", "places"]) {
      expect(names).toContain(required);
    }
    expect(town.tilewidth).toBe(32);
  });

  test("all 37 place ids are intact and reachable from spawn", () => {
    const places = placeTiles(town);
    expect(places.size).toBe(37);
    for (const id of ["inherited-house", "town-square", "pier", "library", "cafe", "market", "observatory", "mine"]) {
      expect(places.has(id)).toBe(true);
    }

    const isWalkable = walkable(town);
    const spawn: [number, number] = [38, 65];
    expect(isWalkable(spawn[0], spawn[1])).toBe(true);

    const seen = new Set<number>([spawn[1] * town.width + spawn[0]]);
    const queue: Array<[number, number]> = [spawn];
    while (queue.length > 0) {
      const [x, y] = queue.shift()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const key = ny * town.width + nx;
        if (seen.has(key) || !isWalkable(nx, ny)) continue;
        seen.add(key);
        queue.push([nx, ny]);
      }
    }
    const unreachable = [...places.entries()].filter(([, [x, y]]) => !seen.has(y * town.width + x));
    expect(unreachable).toEqual([]);
  });

  test("the three anchor points survive recomposition", () => {
    const places = placeTiles(town);
    expect(places.get("town-square")).toEqual([43, 41]);
    expect(places.get("pier")).toEqual([11, 47]);
    const inherited = places.get("inherited-house")!;
    expect(Math.max(Math.abs(inherited[0] - 38), Math.abs(inherited[1] - 65))).toBeLessThanOrEqual(2);
  });

  test("every roster home and workplace exists on the map", () => {
    const places = placeTiles(town);
    for (const resident of roster.residents) {
      expect(places.has(resident.homeLocationId)).toBe(true);
      expect(places.has(resident.workplaceLocationId)).toBe(true);
    }
    for (const household of roster.households) {
      expect(places.has(household.homeLocationId)).toBe(true);
    }
  });
});

describe("saved state safety", () => {
  test("stale tiles are clamped to walkable ground on restore", async () => {
    const dbPath = `/tmp/oddhaven-restore-${crypto.randomUUID()}.sqlite`;
    const store = new WorldStore(dbPath);
    store.saveSnapshot(420, JSON.stringify({
      version: 1,
      clock: 420,
      player: { name: "Tester", tile: [0, 0], atLocationId: "nowhere" },
      residents: [
        { id: "eleanor-voss", tile: [0, 0], atLocationId: "nowhere", status: "idle", memories: [] },
      ],
      journal: [],
      radio: [],
      discovered: [],
      marks: [],
      reminders: [],
      worldEvents: [],
      trust: [],
      conclusions: [],
      letterSent: false,
      lastRadioKey: "",
      lastDirectorDay: 0,
    }));
    store.close();

    const config: ServerConfig = {
      provider: "mock",
      model: "mock",
      maxConcurrency: 1,
      reasoningEffort: "none",
      dbPath,
    };
    const game = new Game(config, new MockProvider());
    const state = game.devState() as {
      player: { tile: [number, number]; locationId: string };
      residents: Array<{ id: string; location: string }>;
    };
    const isWalkable = walkable(town);
    expect(isWalkable(state.player.tile[0], state.player.tile[1])).toBe(true);
    expect(state.player.locationId).toBe("inherited-house");

    const eleanor = state.residents.find((resident) => resident.id === "eleanor-voss")!;
    expect(eleanor.location).toBe("house-01");

    rmSync(dbPath, { force: true });
    rmSync(`${dbPath}-wal`, { force: true });
    rmSync(`${dbPath}-shm`, { force: true });
  });
});
