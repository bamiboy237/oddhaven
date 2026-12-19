import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import type { ServerWebSocket } from "bun";
import { findLocation, loadTiledMap, nearestWalkableTile } from "@oddhaven/engine";
import { Game } from "../src/game.js";
import type { ServerConfig } from "../src/config.js";
import townJson from "../../client/public/assets/town.json";
import residentsJson from "../../shared/src/data/residents.json";

type Sent = Array<Record<string, unknown>>;

function makeGame(dbPath = ":memory:"): { game: Game; ws: ServerWebSocket<unknown>; sent: Sent } {
  const config: ServerConfig = {
    baseUrl: "http://127.0.0.1:1",
    model: "unused",
    maxConcurrency: 1,
    reasoningEffort: "none",
    dbPath,
  };
  const game = new Game(config);
  const sent: Sent = [];
  const ws = {
    send: (data: string) => sent.push(JSON.parse(data) as Record<string, unknown>),
  } as unknown as ServerWebSocket<unknown>;
  game.connect(ws);
  return { game, ws, sent };
}

function playerAt(game: Game, locationId: string, maxTicks = 4000): boolean {
  for (let i = 0; i < maxTicks; i++) {
    game.advance(100);
    const state = game.devState() as { player: { locationId: string } };
    if (state.player.locationId === locationId) return true;
  }
  return false;
}

/** Farthest authored home from the spawn, so recomposition cannot put the
 * "out of earshot" target next door. */
function farResidentId(): string {
  const map = loadTiledMap(townJson);
  const spawn = nearestWalkableTile(map, 38, 65) ?? [38, 65];
  const ranked = residentsJson.residents
    .map((resident) => {
      const home = findLocation(map, resident.homeLocationId);
      const distance = home
        ? Math.max(Math.abs(home.x - spawn[0]), Math.abs(home.y - spawn[1]))
        : 0;
      return { id: resident.id, distance };
    })
    .sort((a, b) => b.distance - a.distance);
  return ranked[0]!.id;
}

describe("Game", () => {
  test("walking advances smoothly across tile and clock boundaries", async () => {
    const { game, ws, sent } = makeGame();
    await game.handleMessage(ws, JSON.stringify({ kind: "move", destination: "library" }));
    for (let i = 0; i < 60; i++) game.advance(50);
    const frames = sent.filter((message) => message.kind === "positions");
    expect(frames.length).toBeGreaterThan(0);
    let previous = [38, 65];
    let distance = 0;
    for (const frame of frames) {
      const { tile, nextTile, progress } = frame.player as {
        tile: number[]; nextTile: number[]; progress: number;
      };
      const point = tile.map((v, i) => v + (nextTile[i]! - v) * progress);
      const step = Math.abs(point[0]! - previous[0]!) + Math.abs(point[1]! - previous[1]!);
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(0.1);
      distance += step;
      previous = point;
    }
    expect(distance).toBeCloseTo(2.25, 6);
  });

  test("welcome carries the full roster", async () => {
    const { game, sent } = makeGame();
    expect(sent.some((message) => message.kind === "welcome")).toBe(true);
    const welcome = sent.find((message) => message.kind === "welcome")!;
    expect((welcome.roster as unknown[]).length).toBe(50);
    expect(game.devState()).toBeDefined();
  });

  test("refuses a conversation with someone out of earshot", async () => {
    const { game, ws, sent } = makeGame();
    await game.handleMessage(ws, JSON.stringify({ kind: "say", to: farResidentId(), text: "Did Arthur leave?" }));
    const error = sent.find((message) => message.kind === "error");
    expect(error).toBeDefined();
    expect(String(error!.message)).toContain("too far");
  });

  test("looking around the library discovers the bicycle without a magic word", async () => {
    const { game, ws, sent } = makeGame();
    await game.handleMessage(ws, JSON.stringify({ kind: "move", destination: "library" }));
    expect(playerAt(game, "library")).toBe(true);

    await game.handleMessage(ws, JSON.stringify({ kind: "inspect", target: "around" }));
    const observation = sent.filter((message) => message.kind === "observation").at(-1);
    expect(observation).toBeDefined();
    expect(String(observation!.text).toLowerCase()).toContain("bicycle");

    const journal = sent.filter((message) => message.kind === "journal");
    const entries = journal.flatMap((message) => message.entries as Array<{ kind: string; clueId?: string }>);
    expect(entries.some((entry) => entry.clueId === "bicycle-behind-library")).toBe(true);
  });

  test("showing a journal clue records the evidence privately even if dialogue is unavailable", async () => {
    const { game, ws, sent } = makeGame();
    await game.handleMessage(ws, JSON.stringify({ kind: "move", destination: "library" }));
    expect(playerAt(game, "library")).toBe(true);
    await game.handleMessage(ws, JSON.stringify({ kind: "inspect", target: "around" }));
    const entry = game["journal"].find(item => item.clueId === "bicycle-behind-library")!;
    const dana = game.world.residents.get("dana-whitlock")!;
    dana.tile = [...game["player"].tile];

    await game.handleMessage(ws, JSON.stringify({ kind: "present-evidence", to: "dana-whitlock", entryId: "not-in-journal", private: true }));
    expect(game["life"].accounts).toHaveLength(0);
    await game.handleMessage(ws, JSON.stringify({ kind: "present-evidence", to: "dana-whitlock", entryId: entry.id, private: true }));
    expect(game["life"].accounts).toHaveLength(1);
    expect(game["life"].accounts[0]).toMatchObject({
      listener: "dana-whitlock", clueId: "bicycle-behind-library", private: true,
    });
    expect(sent.some(message => message.kind === "conversation.ended" && message.reason === "unavailable")).toBe(true);
    expect(game["busy"].has("dana-whitlock")).toBe(false);
  });

  test("a resident discloses only what they know", async () => {
    const { game, sent } = makeGame();
    const id = "june-okafor";
    game["applyReply"](
      game.world.residents.get(id)!, game["roster"].get(id)!,
      "He had a folder under his arm.", ["cafe-tuesday-folder", "forged-grant"], 0.3,
    );

    const entries = sent
      .filter((message) => message.kind === "journal")
      .flatMap((message) => message.entries as Array<{ clueId?: string }>);
    expect(entries.some((entry) => entry.clueId === "cafe-tuesday-folder")).toBe(true);
    expect(entries.some((entry) => entry.clueId === "forged-grant")).toBe(false);
  });

  test("the radio broadcasts on the hour", async () => {
    const { game, sent } = makeGame();
    game.advance(100);
    const radio = sent.filter((message) => message.kind === "radio");
    expect(radio.length).toBeGreaterThan(0);
    const segments = radio.at(-1)!.segments as Array<{ transcript: string }>;
    expect(segments.length).toBeGreaterThanOrEqual(3);
    expect(segments.some((segment) => segment.transcript.includes("Oddhaven"))).toBe(true);
  });

  test("journal notes and map marks are recorded", async () => {
    const { game, ws, sent } = makeGame();
    await game.handleMessage(ws, JSON.stringify({ kind: "journal", note: "Ask June about the truck" }));
    const note = sent
      .filter((message) => message.kind === "journal")
      .flatMap((message) => message.entries as Array<{ kind: string; text: string }>)
      .find((entry) => entry.kind === "note");
    expect(note?.text).toBe("Ask June about the truck");

    await game.handleMessage(ws, JSON.stringify({ kind: "map", label: "Old tracks" }));
    expect(sent.some((message) => message.kind === "notice" && String(message.text).includes("Old tracks"))).toBe(true);
  });

  test("a conclusion requires evidence, then records to the journal", async () => {
    const { game, ws, sent } = makeGame();
    await game.handleMessage(ws, JSON.stringify({ kind: "conclude", text: "" }));
    expect(sent.some((message) => message.kind === "notice" && String(message.text).includes("enough evidence"))).toBe(true);

    for (const [id, clue, reply] of [
      ["eleanor-voss", "eleanor-departure-claim", "Arthur left on Tuesday."],
      ["cora-reed", "cora-rumor", "He took the early bus."],
    ]) {
      game["applyReply"](game.world.residents.get(id)!, game["roster"].get(id)!, reply, [clue], 0.5);
    }
    await game.handleMessage(ws, JSON.stringify({ kind: "conclude", text: "list" }));
    const listNotice = sent.filter((message) => message.kind === "notice" && String(message.text).includes("You could argue")).at(-1);
    expect(listNotice).toBeDefined();
    expect(String(listNotice!.text)).toContain("left town");

    await game.handleMessage(ws, JSON.stringify({ kind: "conclude", text: "1" }));
    const theory = sent
      .filter((message) => message.kind === "journal")
      .flatMap((message) => message.entries as Array<{ kind: string; text: string }>)
      .filter((entry) => entry.kind === "theory")
      .at(-1);
    expect(theory?.text).toContain("You conclude");
  });

  test("a save resumes the clock and the journal", async () => {
    const dbPath = `/tmp/oddhaven-test-${crypto.randomUUID()}.sqlite`;
    const first = makeGame(dbPath);
    for (let i = 0; i < 120; i++) first.game.advance(100);
    await first.game.handleMessage(first.ws, JSON.stringify({ kind: "journal", note: "Restored note" }));
    first.game.save();

    const second = makeGame(dbPath);
    const welcome = second.sent.find((message) => message.kind === "welcome")!;
    expect(Number(welcome.gameMinutes)).toBeGreaterThan(7 * 60);
    expect((welcome.journal as Array<{ text: string }>).some((entry) => entry.text === "Restored note")).toBe(true);
    rmSync(dbPath, { force: true });
    rmSync(`${dbPath}-wal`, { force: true });
    rmSync(`${dbPath}-shm`, { force: true });
  });

  test("the watch sets a reminder for the next occurrence", async () => {
    const { game, ws, sent } = makeGame();
    await game.handleMessage(ws, JSON.stringify({ kind: "watch", remindAt: "07:05", note: "Library" }));
    expect(sent.some((message) => message.kind === "notice" && String(message.text).includes("Reminder set"))).toBe(true);
    for (let i = 0; i < 200; i++) game.advance(100);
    expect(sent.some((message) => message.kind === "notice" && String(message.text).includes("Reminder: Library"))).toBe(true);
  });
});
