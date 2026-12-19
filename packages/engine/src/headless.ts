/**
 * Headless runner: the whole town with no graphics and no inference. Used for
 * development, behavior checks and the pre-arrival simulation.
 *
 *   bun run headless                      # 6 game hours, 120x speed
 *   bun run headless -- --minutes 1440    # one full day
 */
import { formatClock } from "@oddhaven/shared";
import { WorldStore } from "./persistence/db.js";
import { loadTiledMap } from "./map.js";
import { World } from "./world.js";
import mapJson from "../../client/public/assets/town.json";
import townJson from "../../shared/src/data/residents.json";
import mysteryJson from "./data/arthur-bell.json";
import { join } from "node:path";

interface Args {
  minutes: number;
  speed: number;
  stepMs: number;
  db: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    minutes: 360,
    speed: 120,
    stepMs: 50,
    db: join(import.meta.dir, "../../../oddhaven.sqlite"),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--minutes") args.minutes = Number(argv[++i]);
    else if (arg === "--speed") args.speed = Number(argv[++i]);
    else if (arg === "--step-ms") args.stepMs = Number(argv[++i]);
    else if (arg === "--db") args.db = argv[++i]!;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isFinite(args.minutes) || args.minutes <= 0) {
    throw new Error("--minutes must be a positive number.");
  }
  if (![args.speed, args.stepMs].every(v => Number.isFinite(v) && v > 0)) {
    throw new Error("--speed and --step-ms must be positive numbers.");
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

const store = new WorldStore(args.db);
const world = World.load({
  map: loadTiledMap(mapJson),
  townSeed: townJson,
  mystery: mysteryJson,
  startGameMinutes: 7 * 60,
  store,
});
world.clock.setScale(args.speed);

function report(): void {
  console.log(`\n=== ${formatClock(world.clock.snapshot())} ===`);
  for (const resident of world.residents.values()) {
    const where = resident.move
      ? `walking to ${resident.move.targetLocationId}`
      : resident.state.status === "sleeping"
        ? `asleep at ${resident.atLocationId}`
        : resident.atLocationId;
    console.log(`  ${resident.state.name.padEnd(16)} ${where}`);
  }
}

report();
const target = world.clock.currentGameMinutes + args.minutes;
let lastReport = world.clock.currentGameMinutes;
store.batchEvents(() => {
  while (world.clock.currentGameMinutes < target) {
    world.tick(args.stepMs);
    const now = world.clock.currentGameMinutes;
    if (now - lastReport >= 240) {
      lastReport = now;
      report();
    }
  }
});
report();

world.save();
const arrivals = store
  .eventsSince(0, 10_000)
  .filter((event) => event.payload.type === "resident.arrived").length;
console.log(
  `\nDone. ${store.eventCount()} events persisted, ${arrivals} arrivals. Snapshot saved to ${args.db}.`,
);
store.close();
