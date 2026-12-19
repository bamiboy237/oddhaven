import { describe, expect, test } from "bun:test";
import { WorldStore } from "../src/persistence/db.js";

describe("WorldStore", () => {
  test("persists events and reads them back with payloads intact", () => {
    const store = new WorldStore(":memory:");
    store.appendEvent({
      eventId: "e1",
      atGameMinutes: 100,
      payload: { type: "resident.arrived", residentId: "eleanor-voss", locationId: "library" },
    });
    store.appendEvent({ eventId: "e1", atGameMinutes: 100, payload: { type: "resident.arrived", residentId: "eleanor-voss", locationId: "library" } });
    store.appendEvent({
      eventId: "e2",
      atGameMinutes: 200,
      payload: { type: "day.transition", day: 1 },
    });

    expect(store.eventCount()).toBe(2);
    const events = store.eventsSince(100);
    expect(events.length).toBe(2);
    expect(events[0]!.payload.type).toBe("resident.arrived");
    expect(store.eventsSince(150).length).toBe(1);
    store.close();
  });

  test("snapshots roundtrip", () => {
    const store = new WorldStore(":memory:");
    expect(store.latestSnapshot()).toBeNull();
    store.saveSnapshot(600, JSON.stringify({ hello: "oddhaven" }));
    const latest = store.latestSnapshot()!;
    expect(latest.gameMinutes).toBe(600);
    expect(JSON.parse(latest.data)).toEqual({ hello: "oddhaven" });
    store.close();
  });
});
