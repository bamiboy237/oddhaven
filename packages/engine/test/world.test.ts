import { describe, expect, test } from "bun:test";
import { loadTiledMap } from "../src/map.js";
import { World } from "../src/world.js";
import { WorldStore } from "../src/persistence/db.js";
import { canHear, canSee } from "../src/perception.js";
import mapJson from "../src/data/town-placeholder.json";
import townJson from "../src/data/residents-placeholder.json";
import mysteryJson from "../src/data/arthur-bell.json";

function makeWorld(store?: WorldStore): World {
  return World.load({
    map: loadTiledMap(mapJson),
    townSeed: townJson,
    mystery: mysteryJson,
    startGameMinutes: 7 * 60,
    store,
  });
}

describe("World", () => {
  test("residents follow their routines without inference", () => {
    const world = makeWorld();
    world.clock.setScale(24); // 24 game minutes per 2-second tick
    // 07:00 to 10:00 = 180 game minutes.
    const start = world.clock.currentGameMinutes;
    let guard = 0;
    while (world.clock.currentGameMinutes < start + 180 && guard++ < 100) {
      world.tick(2_000);
    }

    const where = (id: string) => world.residents.get(id)!.atLocationId;
    expect(where("eleanor-voss")).toBe("library");
    expect(where("james-reed")).toBe("pier");
    expect(where("june-okafor")).toBe("cafe");
    expect(where("dana-whitlock")).toBe("sheriff-office");
    expect(where("rosalind-pike")).toBe("rosalind-home"); // asleep after the late show
    expect(world.residents.get("rosalind-pike")!.state.status).toBe("sleeping");
    expect(where("ida-marsh")).toBe("clinic");
  });

  test("every published event lands in the event history", () => {
    const store = new WorldStore(":memory:");
    const world = makeWorld(store);
    world.clock.setScale(24);
    const start = world.clock.currentGameMinutes;
    let guard = 0;
    while (world.clock.currentGameMinutes < start + 240 && guard++ < 100) {
      world.tick(2_000);
    }
    expect(store.eventCount()).toBeGreaterThan(0);
    const arrivals = store
      .eventsSince(0, 10_000)
      .filter((event) => event.payload.type === "resident.arrived");
    expect(arrivals.length).toBeGreaterThan(0);
    store.close();
  });

  test("snapshot and save capture the world state", () => {
    const store = new WorldStore(":memory:");
    const world = makeWorld(store);
    world.clock.setScale(24);
    const start = world.clock.currentGameMinutes;
    let guard = 0;
    while (world.clock.currentGameMinutes < start + 120 && guard++ < 100) {
      world.tick(2_000);
    }
    world.save();
    const latest = store.latestSnapshot()!;
    const snapshot = JSON.parse(latest.data);
    expect(latest.gameMinutes).toBe(7 * 60 + 120);
    expect(snapshot.residents.length).toBe(8);
    expect(snapshot.residents.every((r: { tile: unknown }) => Array.isArray(r.tile))).toBe(true);
    store.close();
  });

  test("perception keeps out-of-range listeners out of conversations", () => {
    expect(canHear([10, 10], [13, 12])).toBe(true);
    expect(canHear([10, 10], [20, 12])).toBe(false);
    expect(canSee([10, 10], [20, 12])).toBe(true);
    expect(canSee([10, 10], [30, 12])).toBe(false);
  });

  test("rejects a town seed that references an unknown location", () => {
    const broken = JSON.parse(JSON.stringify(townJson));
    broken.residents[0].homeLocationId = "nowhere";
    expect(() =>
      World.load({
        map: loadTiledMap(mapJson),
        townSeed: broken,
        mystery: mysteryJson,
      }),
    ).toThrow(/unknown home location/i);
  });
});
