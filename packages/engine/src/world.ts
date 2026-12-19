import { z } from "zod";
import {
  householdSchema,
  mysterySchema,
  validateMysteryGraph,
  type Facing,
  type Household,
  type Mystery,
  type NPCState,
} from "@oddhaven/shared";
import { SimClock } from "./clock.js";
import { EventBus } from "./eventBus.js";
import { findLocation, nearestWalkableTile, type TownMap } from "./map.js";
import { MovementSystem, type MoveState } from "./movement.js";
import { RoutineExecutor, type Routine } from "./routines.js";
import type { WorldStore } from "./persistence/db.js";

/** Seed format for the town roster. The authored 50-resident cast uses the
 * same shape; engine fills neutral defaults for goals, beliefs and memories,
 * which the pre-arrival simulation then populates. */
export const routineSlotSchema = z.object({
  from: z.number().int().min(0).max(1439),
  to: z.number().int().min(0).max(1439),
  activity: z.string().min(1),
  locationId: z.string().min(1),
});

export const residentSeedSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: z.string().min(1),
  personality: z.string().min(1),
  backstory: z.string().min(1),
  householdId: z.string().min(1),
  homeLocationId: z.string().min(1),
  secrets: z.array(z.string()).default([]),
  routine: z.array(routineSlotSchema),
});

export const townSeedSchema = z.object({
  note: z.string().optional(),
  households: z.array(householdSchema),
  residents: z.array(residentSeedSchema),
});

export type ResidentSeed = z.infer<typeof residentSeedSchema>;
export type TownSeed = z.infer<typeof townSeedSchema>;

export interface ResidentRuntime {
  state: NPCState;
  routine: Routine;
  pace: number;
  appointmentUntil?: number;
  tile: [number, number];
  facing: Facing;
  move: MoveState | undefined;
  /** Location id the resident is currently at; set when a walk completes. */
  atLocationId: string;
}

export interface WorldSnapshot {
  clockGameMinutes: number;
  residents: Array<{
    id: string;
    name: string;
    status: NPCState["status"];
    atLocationId: string;
    tile: [number, number];
  }>;
}

export interface WorldOptions {
  map: TownMap;
  townSeed: unknown;
  mystery: unknown;
  /** Game minutes since day 0. Defaults to 07:00 of day 0. */
  startGameMinutes?: number;
  store?: WorldStore;
}

/** The authoritative world. Owns clock, map, residents, event bus and the
 * persistence sink. tick() runs one slice of real time through routines and
 * movement; inference-driven decisions enter through the same event bus later. */
export class World {
  readonly clock: SimClock;
  readonly map: TownMap;
  readonly bus: EventBus;
  readonly residents = new Map<string, ResidentRuntime>();
  readonly households: Household[];
  readonly mystery: Mystery;
  private readonly movement = new MovementSystem();
  private readonly routines = new RoutineExecutor();
  private readonly store: WorldStore | undefined;

  private constructor(options: {
    map: TownMap;
    seed: TownSeed;
    mystery: Mystery;
    clock: SimClock;
    store?: WorldStore;
  }) {
    this.map = options.map;
    this.clock = options.clock;
    this.bus = new EventBus();
    this.store = options.store;
    this.mystery = options.mystery;
    this.households = options.seed.households;

    for (const seedResident of options.seed.residents) {
      const home = findLocation(options.map, seedResident.homeLocationId);
      if (!home) {
        throw new Error(
          `Resident ${seedResident.id} has unknown home location \`${seedResident.homeLocationId}\`.`,
        );
      }
      const tile = nearestWalkableTile(options.map, home.x, home.y);
      if (!tile) {
        throw new Error(
          `No walkable tile near home of ${seedResident.id}.`,
        );
      }
      const state: NPCState = {
        id: seedResident.id,
        name: seedResident.name,
        role: seedResident.role,
        personality: seedResident.personality,
        backstory: seedResident.backstory,
        householdId: seedResident.householdId,
        goals: [],
        secrets: seedResident.secrets,
        beliefs: [],
        memories: [],
        relationships: [],
        location: seedResident.homeLocationId,
        inventory: [],
        plan: [],
        status: "idle",
      };
      this.residents.set(seedResident.id, {
        state,
        routine: { slots: seedResident.routine },
        pace: 0.82 + ([...seedResident.id].reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) % 33, 0)) / 100,
        tile,
        facing: "south",
        move: undefined,
        atLocationId: seedResident.homeLocationId,
      });
    }

    if (options.store) {
      this.bus.addSink((event) => options.store!.appendEvent(event));
    }
  }

  static load(options: WorldOptions): World {
    const seed = townSeedSchema.parse(options.townSeed);
    const mystery = mysterySchema.parse(options.mystery);
    const problems = validateMysteryGraph(mystery);
    if (problems.length > 0) {
      throw new Error(`Invalid mystery definition: ${problems.join(" ")}`);
    }
    return new World({
      map: options.map,
      seed,
      mystery,
      clock: new SimClock(options.startGameMinutes ?? 420),
      store: options.store,
    });
  }

  /** Advance the world by realMs of real time. */
  tick(realMs: number): void {
    const dayEvent = this.clock.advance(realMs);
    if (dayEvent) {
      this.bus.publish(
        { type: "day.transition", day: dayEvent.day },
        this.clock.currentGameMinutes,
      );
    }
    this.routines.update(this);
    this.movement.step(
      this.residents,
      this.clock.lastDeltaGameMinutes,
      (id, mover, locationId) => {
        mover.atLocationId = locationId;
        mover.state.location = locationId;
        mover.state.status = "idle";
        this.bus.publish(
          { type: "resident.arrived", residentId: id, locationId },
          this.clock.currentGameMinutes,
        );
      },
      (id, mover) => {
        this.bus.publish(
          {
            type: "resident.moved",
            residentId: id,
            tile: [mover.tile[0], mover.tile[1]],
            facing: mover.facing,
          },
          this.clock.currentGameMinutes,
        );
      },
    );
  }

  snapshot(): WorldSnapshot {
    return {
      clockGameMinutes: this.clock.currentGameMinutes,
      residents: [...this.residents.values()].map((resident) => ({
        id: resident.state.id,
        name: resident.state.name,
        status: resident.state.status,
        atLocationId: resident.atLocationId,
        tile: [resident.tile[0], resident.tile[1]],
      })),
    };
  }

  save(): void {
    this.store?.saveSnapshot(
      this.clock.currentGameMinutes,
      JSON.stringify(this.snapshot()),
    );
  }
}
