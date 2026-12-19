import { TownInference } from "./inference.js";
import { newLife, parseAppointment, townCalendar, type Intention, type IntentionKind, type Invitation, type TownNote } from "./life.js";
import { z } from "zod";
import {
  formatClock,
  REAL_MS_PER_GAME_MINUTE,
  clientMessageSchema,
  type ClientMessage,
  mysterySchema,
  snapshotFromGameMinutes,
  npcActionSchema,
  type Facing,
  type JournalEntry,
  type RadioSegment,
  type ResidentMeta,
  type Memory,
  type EventPayload,
  type Belief,
} from "@oddhaven/shared";
import { ResidentAgent, type AgentHost } from "./agent.js";
import { AgentScheduler, type Wake } from "./scheduler.js";
import { cleanDialogue } from "./voice.js";
import {
  advanceWalk,
  startWalk,
  WALK_TILES_PER_GAME_MINUTE,
  World,
  WorldStore,
  findLocation,
  findPath,
  loadTiledMap,
  nearestWalkableTile,
  type MoveState,
  type ResidentRuntime,
  type TownMap,
} from "@oddhaven/engine";
import type { ServerWebSocket } from "bun";
import { join } from "node:path";
import { loadConfig, type ServerConfig } from "./config.js";
import { ModelProvider } from "./model.js";
import townJson from "../../client/public/assets/town.json";
import residentsJson from "../../shared/src/data/residents.json";
import mysteryJson from "../../engine/src/data/arthur-bell.json";

// ---------------------------------------------------------------- data schemas

const intentionSchema = z.object({
  kind: z.enum(["none", "invite", "favor", "apologize", "thank", "confide", "court"]),
  target: z.string().trim().max(60).default(""),
  place: z.string().trim().max(60).default(""),
  line: z.string().trim().max(160).default(""),
});

const rawResidentSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  personality: z.string(),
  backstory: z.string(),
  householdId: z.string(),
  homeLocationId: z.string(),
  workplaceLocationId: z.string(),
  appearance: z.number().int().min(0).max(7),
  knowledge: z.array(z.string()).default([]),
  belief: z.string(),
  secrets: z.array(z.string()).default([]),
  routine: z.array(z.object({
    from: z.number(), to: z.number(), activity: z.string(), locationId: z.string(),
  })),
});
type RawResident = z.infer<typeof rawResidentSchema>;
const rosterSchema = z.object({
  households: z.array(z.unknown()),
  residents: z.array(rawResidentSchema),
});

const replySchema = z.object({
  reply: z.string().min(1),
  disclosed: z.array(z.string()).max(3),
});
type Reply = z.infer<typeof replySchema>;

const directorSchema = z.object({
  place: z.enum(["library","pier","depot","radio-station","boarding-house"]),
});

/** Clues the holder guards and will not volunteer without pressure. */
const SECRET_CLUES = new Set(["library-key-ledger"]);

type Client = {
  ws: ServerWebSocket<unknown>;
  name: string;
  frequency: string;
};

type PlayerRuntime = {
  pace: number;
  id: string;
  name: string;
  tile: [number, number];
  facing: Facing;
  move: MoveState | undefined;
  atLocationId: string;
  money: number;
  energy: number;
  hunger: number;
  homeLevel: number;
};

type Commitment = {
  id: string;
  residentId: string;
  place: string;
  dueGameMinutes: number;
  status: "pending" | "waiting" | "fulfilled" | "broken";
  result?: string;
  source?: "player" | "resident";
  invitationId?: string;
};

type ResidentNeeds = {
  energy: number;
  hunger: number;
  social: number;
  curiosity: number;
  security: number;
};

const WORKPLACE_WAGES: Record<string, number> = {
  cafe: 18,
  bakery: 20,
  market: 16,
  clinic: 22,
  depot: 20,
  library: 14,
  "town-hall": 18,
  "post-office": 15,
  "sheriff-office": 21,
  "radio-station": 19,
};

type Reminder = {
  id: string;
  dueGameMinutes: number;
  note: string;
  fired: boolean;
};

// ---------------------------------------------------------------- observations

const OBSERVATIONS: Array<{
  clueId: string;
  locationId: string;
  pattern: RegExp;
}> = [
  { clueId: "bicycle-behind-library", locationId: "library", pattern: /bicycle|bike|rear|behind|wheel|rack/i },
  { clueId: "library-key-ledger", locationId: "library", pattern: /ledger|key|archive|sign/i },
  { clueId: "faye-empty-folder", locationId: "library", pattern: /folder|grant|archive|shelf/i },
  { clueId: "forged-grant", locationId: "library", pattern: /grant|record|deed|county|compare/i },
  { clueId: "bus-depot-ledger", locationId: "depot", pattern: /ledger|ticket|fare|book|log/i },
  { clueId: "undelivered-letter", locationId: "post-office", pattern: /letter|mail|drawer|county|held/i },
  { clueId: "observatory-notebook", locationId: "observatory", pattern: /notebook|desk|arthur|coat|drawer/i },
  { clueId: "lyle-locked-desk", locationId: "observatory", pattern: /desk|lock|coat|hook/i },
  { clueId: "trail-boot-prints", locationId: "north-trail", pattern: /print|boot|trail|mud|track/i },
  { clueId: "mine-strongbox", locationId: "mine", pattern: /strongbox|shaft|deed|box|rope/i },
  { clueId: "arthur-body", locationId: "mine", pattern: /body|shaft|arthur|bottom/i },
  { clueId: "harold-record-copies", locationId: "town-hall", pattern: /grant|record|basement|file|archive/i },
  { clueId: "vera-mine-fear", locationId: "cemetery", pattern: /mine|shaft|grave|north/i },
  { clueId: "gus-lighthouse-lights", locationId: "lighthouse", pattern: /trail|light|torch|lamp|north/i },
  { clueId: "rosalind-night-caller", locationId: "radio-station", pattern: /tape|call|light|transcript|reel/i },
  { clueId: "missing-person-report", locationId: "sheriff-office", pattern: /report|missing|log|file/i },
];

const LOCATION_FLAVOR: Record<string, string> = {
  library: "The library smells of dust, paste and old paper. The reading room is empty at this hour.",
  "town-hall": "The town hall corridor is cool and smells of floor wax. Somewhere below, a pipe ticks.",
  cafe: "The cafe smells of coffee and burnt sugar. The counter is wiped clean except for one ring.",
  market: "The market is orderly: tins, flour, and a credit book with too many names in it.",
  bakery: "Warm air, flour on every surface, and the low tick of the ovens cooling.",
  "post-office": "The post office smells of ink and rubber bands. The pigeonholes are full except one.",
  "sheriff-office": "A tidy office with a cold stove and a logbook open to a page of quiet days.",
  clinic: "The clinic is white, bright and smells of antiseptic. The appointment book lies open.",
  "radio-station": "The station hums. A reel-to-reel sits half-threaded, and the transmitter meter breathes.",
  depot: "The depot smells of diesel and rain. The fare ledger lies open on the counter.",
  observatory: "The observatory is cold and still. The telescope points at a ceiling of dust.",
  mine: "The mine mouth is a black rectangle in the hillside. Cold air moves out of it.",
  "north-trail": "The trail is muddy and narrow. The waterfall is a steady noise to the east.",
  cemetery: "The cemetery is quiet. The stones lean at the angle the ground has decided.",
  lighthouse: "The lighthouse smells of oil and salt. The lamp is dark at this hour.",
  pier: "The pier creaks underfoot. The lake is flat and bright and says nothing.",
  "town-square": "The square is empty except for a bench, a lamp and the fountain's small noise.",
  "inherited-house": "The inherited house smells of closed rooms. Your relative's things are still here.",
};

// ---------------------------------------------------------------- game

export class Game {
  private life = newLife();
  readonly config: ServerConfig;
  readonly world: World;
  readonly provider: TownInference;
  readonly map: TownMap;
  private readonly store: WorldStore;
  private readonly roster = new Map<string, RawResident>();
  private readonly residentsMeta: ResidentMeta[] = [];
  private readonly clients = new Set<Client>();
  private readonly journal: JournalEntry[] = [];
  private readonly radio: RadioSegment[] = [];
  private readonly worldEvents: string[] = [];
  private readonly discovered = new Set<string>();
  private readonly trust = new Map<string, number>();
  private readonly reminders: Reminder[] = [];
  private readonly marks = new Map<string, string>();
  private readonly busy = new Set<string>();
  private readonly lastDecision = new Map<string, number>();
  private readonly clueById = new Map<string, { id: string; description: string; reveals: string; requires: string[]; locationId?: string }>();
  private readonly commitments: Commitment[] = [];
  private readonly needs = new Map<string, ResidentNeeds>();
  private readonly relationships = new Map<string, Map<string, number>>();
  private readonly agents = new Map<string, ResidentAgent>();
  private readonly conversations = new Map<string, { id: string; lastAt: number }>();
  private readonly earshot = new Set<string>();
  private readonly scheduler: AgentScheduler;
  private readonly actionCooldowns = new Map<string, number>();
  private lastSocialMinute = -1;
  private lastStatsDecayMinute = 0;

  private player: PlayerRuntime;
  private broadcastAccum = 0;
  private intentionAccum = 0;
  private pendingIntentions = 0;
  private pendingResolutions = 0;
  private socialAccum = 0;
  private saveAccum = 0;
  private lastClockMinute = -1;
  private lastRadioKey = "";
  private lastDirectorDay = -1;
  private pendingDecisions = 0;
  private conclusions: string[] = [];
  private letterSent = false;
  private readonly dismissed = new Set<string>();
  private readonly mapSignatureValue: string;
  private readonly spawnTile: [number, number];

  private running = false;

  constructor(config: ServerConfig = loadConfig()) {
    this.config = config;
    this.map = loadTiledMap(townJson);
    this.mapSignatureValue = this.computeMapSignature();
    const roster = rosterSchema.parse(residentsJson);
    for (const resident of roster.residents) {
      this.roster.set(resident.id, resident);
      this.residentsMeta.push({
        id: resident.id,
        name: resident.name,
        role: resident.role,
        appearance: resident.appearance,
        homeLocationId: resident.homeLocationId,
        workplaceLocationId: resident.workplaceLocationId,
      });
    }

    const mystery = mysterySchema.parse(mysteryJson);
    for (const clue of mystery.clues) this.clueById.set(clue.id, clue);

    this.store = new WorldStore(config.dbPath ?? join(process.cwd(), "oddhaven-server.sqlite"));
    this.world = World.load({
      map: this.map,
      townSeed: residentsJson,
      mystery: mysteryJson,
      startGameMinutes: 7 * 60,
      store: this.store,
    });
    this.provider = new TownInference(new ModelProvider(config), config.maxConcurrency, () => this.world.clock.currentGameMinutes);

    const spawn = nearestWalkableTile(this.map, 38, 65) ?? [38, 65];
    this.spawnTile = spawn;
    this.player = {
      pace: 1,
      id: crypto.randomUUID(),
      name: "Traveler",
      tile: spawn,
      facing: "south",
      move: undefined,
      atLocationId: "inherited-house",
      money: 120,
      energy: 100,
      hunger: 100,
      homeLevel: 0,
    };

    for (const resident of this.roster.values()) {
      this.needs.set(resident.id, {
        energy: 70 + Math.floor(Math.random() * 25),
        hunger: 55 + Math.floor(Math.random() * 35),
        social: 50 + Math.floor(Math.random() * 40),
        curiosity: 40 + Math.floor(Math.random() * 50),
        security: 55 + Math.floor(Math.random() * 35),
      });
    }
    for (const resident of this.roster.values()) {
      const links = new Map<string, number>();
      for (const other of this.roster.values()) {
        if (other.id === resident.id) continue;
        links.set(other.id, other.householdId === resident.householdId ? 0.75 : 0.1);
      }
      this.relationships.set(resident.id, links);
    }

    this.world.bus.on("day.transition", () => {
      void this.runDirector();
    });

    if (!this.store.latestSnapshot()) this.establishHistory();
    this.restore();
    for (const actor of this.world.residents.values()) {
      const raw = this.roster.get(actor.state.id)!;
      const household = residentsJson.households.find(h => h.id === raw.householdId);
      actor.state.goals = [
        {id: "livelihood", description: `Keep up my work as ${raw.role} at ${this.locationLabel(raw.workplaceLocationId)}.`, priority: 7, status: "active"},
        {id: "personal", description: raw.backstory, priority: 5, status: "active"},
      ];
      if (household && !actor.state.memories.some(m => m.tags.includes("household"))) {
        this.remember(raw.id, household.sharedHistory, "household");
      }
    }
    this.ensureRelationships();
    this.ensureWallets();
    this.createAgents();
    this.scheduler = new AgentScheduler(
      Math.max(1, Math.min(config.maxConcurrency, 2)),
      () => this.world.clock.currentGameMinutes,
      (wake) => this.dispatchWake(wake),
    );
    this.subscribeAgentEvents();
  }

  /** The world publishes events; the scheduler decides who thinks next. */
  private subscribeAgentEvents(): void {
    this.world.bus.on("player.approached", (event) => {
      const wake = event.payload as Extract<EventPayload, { type: "player.approached" }>;
      this.scheduler.wake(wake.residentId, { kind: "player.approached" }, 2);
    });
    this.world.bus.on("plan.block-ended", (event) => {
      const wake = event.payload as Extract<EventPayload, { type: "plan.block-ended" }>;
      this.scheduler.wake(wake.residentId, { kind: "plan.block-ended", activity: wake.activity }, 3);
    });
    this.world.bus.on("action.failed", (event) => {
      const wake = event.payload as Extract<EventPayload, { type: "action.failed" }>;
      this.scheduler.wake(wake.residentId, { kind: "action.failed", action: wake.action, reason: wake.reason }, 2);
    });
    this.world.bus.on("social.opportunity", (event) => {
      const wake = event.payload as Extract<EventPayload, { type: "social.opportunity" }>;
      this.scheduler.wake(wake.residentId, { kind: "social.opportunity", otherId: wake.otherId }, 3);
    });
    this.world.bus.on("day.transition", () => {
      for (const id of this.roster.keys()) {
        this.scheduler.wake(id, { kind: "scheduled", task: "plan" }, 4);
        this.scheduler.wake(id, { kind: "scheduled", task: "reflect" }, 4);
      }
    });
  }

  private async dispatchWake(wake: Wake): Promise<void> {
    const resident = this.world.residents.get(wake.residentId);
    const raw = this.roster.get(wake.residentId);
    const agent = this.agents.get(wake.residentId);
    if (!resident || !raw || !agent) return;
    switch (wake.reason.kind) {
      case "player.approached": {
        if (this.busy.has(raw.id) || resident.state.status === "sleeping" || resident.state.status === "thinking") return;
        if (chebyshev(resident.tile, this.player.tile) > 9) return;
        const now = this.world.clock.currentGameMinutes;
        if (resident.move) {
          resident.move = undefined;
          resident.state.status = "idle";
        }
        resident.facing = facingBetween(resident.tile, this.player.tile);
        resident.appointmentUntil = now + 15;
        const key = `greet:${raw.id}`;
        if ((this.actionCooldowns.get(key) ?? 0) > now) return;
        this.busy.add(raw.id);
        resident.state.status = "thinking";
        resident.facing = facingBetween(resident.tile, this.player.tile);
        this.broadcast({ kind: "thinking", residentId: raw.id, residentName: raw.name });
        try {
          const reply = await agent.speak([], [
            `The player, ${this.player.name}, has just walked up to you at ${this.locationLabel(resident.atLocationId)}.`,
            `Address ${this.player.name} directly. Do not address anyone else.`,
            "Do not bring up old plans or other people unless the player raises them.",
            "Acknowledge them in character with one short spoken line. Do not start a long conversation.",
          ].join(" "));
          if (!reply.line || chebyshev(resident.tile, this.player.tile) > 9) return;
          this.broadcast({
            kind: "dialogue",
            speakerId: raw.id,
            speakerName: raw.name,
            text: reply.line,
          });
          this.life.lately[raw.id] = `You walked up. ${raw.name.split(" ")[0]} said: “${reply.line}”`;
          this.remember(raw.id, `${this.player.name} walked up. I said: “${reply.line}”`, "player-exchange", {
            importance: 5,
            kind: "conversation",
            participants: ["player"],
          });
          this.adjustRelationship(raw.id, "player", { familiarity: 0.02 });
          this.actionCooldowns.set(key, now + 240);
          this.broadcastStats();
        } finally {
          this.busy.delete(raw.id);
          resident.state.status = resident.move ? "acting" : "idle";
        }
        return;
      }
      case "utterance": {
        if (this.busy.has(raw.id) || resident.move || resident.state.status !== "idle") return;
        const speaker = this.world.residents.get(wake.reason.speakerId);
        const speakerRaw = this.roster.get(wake.reason.speakerId);
        if (!speaker || !speakerRaw || chebyshev(speaker.tile, resident.tile) > 4) return;
        const reply = await agent.speak([{
          speakerId: speaker.state.id,
          speakerName: speakerRaw.name,
          text: wake.reason.text,
        }]);
        if (reply.line && chebyshev(speaker.tile, resident.tile) <= 4) {
          this.speakTo(resident, speaker, reply.line);
        }
        return;
      }
      case "arrived":
      case "plan.block-ended":
      case "action.failed":
        await this.decide(resident);
        return;
      case "social.opportunity": {
        if (this.busy.has(raw.id) || resident.move || resident.state.status !== "idle") return;
        const other = this.world.residents.get(wake.reason.otherId);
        if (!other || other.move || other.state.status !== "idle" ||
            chebyshev(other.tile, resident.tile) > 3) return;
        const opener = await agent.considerSocial(other.state.id);
        if (!opener) return;
        await this.runConversation(resident, other, opener, 4);
        return;
      }
      case "scheduled":
        if (wake.reason.task === "plan") await agent.ensureDayPlan();
        else if (wake.reason.task === "reflect") await agent.reflect();
        else if (wake.reason.task === "intention") {
          await this.formIntention(resident, this.world.clock.currentGameMinutes);
        }
        return;
    }
  }

  /** Edge-triggered perception: publish only when the player crosses into
   * earshot, not every tick. */
  private maybePerception(): void {
    const now = this.world.clock.currentGameMinutes;
    let nearest: ResidentRuntime | undefined;
    for (const resident of this.world.residents.values()) {
      const near = chebyshev(resident.tile, this.player.tile) <= 9;
      const was = this.earshot.has(resident.state.id);
      if (near && !was) {
        this.earshot.add(resident.state.id);
        if (!nearest || chebyshev(resident.tile, this.player.tile) < chebyshev(nearest.tile, this.player.tile)) {
          nearest = resident;
        }
      } else if (!near && was) {
        this.earshot.delete(resident.state.id);
      }
    }
    // One greeting per approach. The rest can be selected or met later.
    if (nearest) {
      this.world.bus.publish({ type: "player.approached", residentId: nearest.state.id }, now);
    }
  }

  private maybeSocialOpportunities(dt: number): void {
    this.socialAccum += dt;
    if (this.socialAccum < 15000 || this.busy.size) return;
    this.socialAccum = 0;
    const now = this.world.clock.currentGameMinutes;
    const residents = [...this.world.residents.values()]
      .filter((resident) => resident.state.status === "idle" && !resident.move &&
        chebyshev(resident.tile, this.player.tile) <= 9)
      .sort((a, b) => chebyshev(a.tile, this.player.tile) - chebyshev(b.tile, this.player.tile));
    for (let i = 0; i < residents.length; i++) {
      for (let j = i + 1; j < residents.length; j++) {
        const a = residents[i]!;
        const b = residents[j]!;
        if (chebyshev(a.tile, b.tile) > 2) continue;
        const key = [a.state.id, b.state.id].sort().join("|");
        if (now - (this.lastDecision.get("social:" + key) ?? -Infinity) < 120) continue;
        this.lastDecision.set("social:" + key, now);
        const aSocial = this.needs.get(a.state.id)?.social ?? 50;
        const bSocial = this.needs.get(b.state.id)?.social ?? 50;
        const initiator = aSocial <= bSocial ? a : b;
        const other = initiator === a ? b : a;
        this.world.bus.publish({
          type: "social.opportunity",
          residentId: initiator.state.id,
          otherId: other.state.id,
          locationId: initiator.atLocationId,
        }, now);
        return;
      }
    }
  }

  private ensureWallets(): void {
    for (const [id, resident] of this.world.residents) {
      if (typeof this.life.wallets[id] === "number") continue;
      const raw = this.roster.get(id);
      this.life.wallets[id] = raw?.role === "Student"
        ? 18 + Math.floor(hash01(id) * 24)
        : 45 + Math.floor(hash01(id) * 140);
    }
  }

  private updateResidentEconomy(): void {
    const { day } = this.world.clock.snapshot();
    if (this.life.lastEconomyDay >= day) return;
    this.life.lastEconomyDay = day;
    const now = this.world.clock.currentGameMinutes;
    for (const [id, resident] of this.world.residents) {
      const raw = this.roster.get(id);
      if (!raw) continue;
      const wage = WORKPLACE_WAGES[raw.workplaceLocationId] ?? (raw.role === "Student" ? 0 : 12);
      const household = this.world.households.find((entry) => entry.id === raw.householdId);
      const cost = 5 + (household?.members.length ?? 1);
      const net = wage - cost;
      const before = this.life.wallets[id] ?? 0;
      this.life.wallets[id] = Math.max(0, before + net);
      this.life.residentLedger.push({
        residentId: id,
        at: now,
        amount: net,
        reason: net >= 0
          ? `Wages at ${this.locationLabel(raw.workplaceLocationId)}`
          : "Rent and groceries",
      });
      if (before >= 8 && this.life.wallets[id]! < 8) {
        this.remember(id, "Money is tight this week. I need to watch what I spend.", "economy", {
          importance: 6,
          kind: "observation",
        });
      }
    }
    if (this.life.residentLedger.length > 600) {
      this.life.residentLedger.splice(0, this.life.residentLedger.length - 600);
    }
  }

  private ensureRelationships(): void {
    for (const [id, resident] of this.world.residents) {
      const byPerson = new Map(resident.state.relationships.map((relationship) => [relationship.towards, relationship]));
      for (const other of this.roster.values()) {
        if (other.id === id) continue;
        const family = other.householdId === resident.state.householdId;
        const trust = this.relationships.get(id)?.get(other.id) ?? (family ? 0.75 : 0.1);
        const existing = byPerson.get(other.id);
        byPerson.set(other.id, {
          towards: other.id,
          trust: existing?.trust ?? (family ? 0.75 : trust),
          affection: existing?.affection ?? (family ? 0.7 : trust * 0.5),
          respect: existing?.respect ?? (family ? 0.6 : 0.2),
          familiarity: existing?.familiarity ?? (family ? 0.9 : 0.3),
          fear: existing?.fear ?? 0,
          obligation: existing?.obligation ?? (family ? 0.4 : 0),
          attraction: existing?.attraction ?? 0,
          resentment: existing?.resentment ?? 0,
        });
      }
      resident.state.relationships = [...byPerson.values()];
    }
  }

  private createAgents(): void {
    const game = this;
    const host: AgentHost = {
      world: this.world,
      roster: this.roster,
      map: this.map,
      provider: this.provider,
      life: this.life,
      needs: this.needs,
      get playerName() { return game.player.name; },
      get playerTile() { return game.player.tile; },
      locationLabel: (id) => this.locationLabel(id),
      remember: (id, summary, options) =>
        this.remember(id, summary, options?.tag ?? "agent", options),
      playerBond: (id) => ({
        affection: this.life.affection[id] ?? 0,
        trust: this.trust.get(id) ?? 0,
        met: this.world.residents.get(id)?.state.memories.some((memory) =>
          memory.tags.includes("player-exchange")) ?? false,
      }),
      clueDescription: (id) => this.clueById.get(id)?.description,
      isSecretClue: (id) => SECRET_CLUES.has(id),
    };
    for (const id of this.roster.keys()) this.agents.set(id, new ResidentAgent(host, id));
  }

  private establishHistory(): void {
    const past = World.load({ map: this.map, townSeed: residentsJson, mystery: mysteryJson, startGameMinutes: 0 });
    const encounters = new Map<string, number>();
    const recorded = new Set<string>();
    // Run a separate fortnight before arrival. Only shared experiences carry forward.
    for (let minute = 0; minute < 14 * 1440; minute += 30) {
      past.tick(30 * REAL_MS_PER_GAME_MINUTE);
      const present = new Map<string, ResidentRuntime[]>();
      for (const actor of past.residents.values()) {
        if (actor.move || actor.state.status === "sleeping") continue;
        const group = present.get(actor.atLocationId) ?? [];
        group.push(actor);
        present.set(actor.atLocationId, group);
      }
      for (const [place, group] of present) {
        for (const actor of group) {
          for (const other of group) {
            if (actor === other || actor.state.householdId === other.state.householdId) continue;
            const pair = `${actor.state.id}:${other.state.id}`;
            const visits = (encounters.get(pair) ?? 0) + 1;
            encounters.set(pair, visits);
            if (visits !== 7 || recorded.has(actor.state.id)) continue;
            recorded.add(actor.state.id);
            this.relationships.get(actor.state.id)!.set(other.state.id, 0.47);
          }
        }
      }
    }
  }

  start(): void {
    this.running = true;
    setInterval(() => this.advance(50), 50);
    setTimeout(() => void this.runDirector(), 2500);
  }

  // -------------------------------------------------------------- ticking

  /** Advance the world by realMs. Public so headless tests can drive the
   * simulation without the wall clock. */
  advance(realMs: number): void {
    this.world.tick(realMs);
    this.stepPlayer();

    this.broadcastPositions(realMs);
    if (this.world.clock.currentGameMinutes !== this.lastClockMinute && this.world.clock.currentGameMinutes % 3 === 0) this.broadcastStats();

    this.broadcastClock();
    this.maybeLetter();
    this.maybeRadio();
    this.maybePerception();
    this.maybeSocialOpportunities(realMs);
    this.maybeReminders();
    this.updateNeeds();
    this.updateResidentEconomy();
    this.updateCommitments();
    this.maybeIntentionHeartbeat(realMs);
    this.updateIntentions();
    if (this.running) this.scheduler.pump();
    this.advanceCase();

    this.saveAccum += realMs;
    if (this.saveAccum > 60_000) {
      this.saveAccum = 0;
      this.save();
    }
  }

  private stepPlayer(): void {
    const arrived = advanceWalk(this.player, this.world.clock.lastDeltaGameMinutes);
    if (arrived !== undefined) {
      this.player.atLocationId = this.nearestPlace(this.player.tile);
      this.broadcastStats();
      if (this.hasLocation(arrived)) this.notice(`You arrive at ${this.locationLabel(arrived)}.`);
    }
  }

  private broadcastPositions(dt: number): void {
    this.broadcastAccum += dt;
    if (this.broadcastAccum < 80) return;
    this.broadcastAccum = 0;
    const residents = [...this.world.residents.values()].map((resident) => ({
      residentId: resident.state.id,
      tile: resident.tile,
      nextTile: resident.move?.path[0],
      progress: resident.move?.progress,
      facing: resident.facing,
      status: resident.state.status,
    }));
    const message = JSON.stringify({
      kind: "positions",
      player: {
        tile: this.player.tile,
        nextTile: this.player.move?.path[0],
        progress: this.player.move?.progress,
        running: this.player.pace > 1,
        remainingTiles: this.player.move ? this.player.move.path.length - this.player.move.progress : 0,
        facing: this.player.facing,
      },
      residents,
    });
    for (const client of this.clients) client.ws.send(message);
  }

  private broadcastClock(): void {
    const snapshot = this.world.clock.snapshot();
    const key = snapshot.gameMinutes;
    if (key === this.lastClockMinute) return;
    this.lastClockMinute = key;
    this.broadcast({ kind: "clock", clock: formatClock(snapshot), day: snapshot.day });
  }

  // -------------------------------------------------------------- clients

  connect(ws: ServerWebSocket<unknown>): void {
    const client: Client = { ws, name: "Traveler", frequency: "91.7" };
    this.clients.add(client);
    ws.send(JSON.stringify({
      kind: "notice",
      text: "Connected to Oddhaven. Click a resident to speak. Press J for the journal.",
    }));
    this.sendWelcome(client);
  }

  disconnect(ws: ServerWebSocket<unknown>): void {
    for (const client of this.clients) {
      if (client.ws === ws) this.clients.delete(client);
    }
  }

  private sendWelcome(client: Client): void {
    client.ws.send(JSON.stringify({
      kind: "welcome",
      playerId: this.player.id,
      playerName: this.player.name,
      clock: formatClock(this.world.clock.snapshot()),
      gameMinutes: this.world.clock.currentGameMinutes,
      roster: this.residentsMeta,
      journal: this.journal,
      radio: this.radio,
    }));
    this.broadcastStats();
  }

  async handleMessage(ws: ServerWebSocket<unknown>, raw: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.sendError(ws, "Malformed message.");
      return;
    }
    const message = z.object({ kind: z.string() }).passthrough().safeParse(parsed);
    if (!message.success) {
      this.sendError(ws, "Malformed message.");
      return;
    }
    const kind = message.data.kind;
    try {
      switch (kind) {
        case "join": {
          const data = z.object({ kind: z.literal("join"), playerName: z.string().min(1).max(40) }).parse(parsed);
          this.player.name = data.playerName;
          for (const client of this.clients) if (client.ws === ws) client.name = data.playerName;
          this.sendWelcome(this.clientFor(ws)!);
          return;
        }
        case "pace": {
          const pace = clientMessageSchema.parse(parsed);
          if (pace.kind === "pace") this.player.pace = pace.running ? 2 : 1;
          return;
        }
        case "move": {
          const data = z.object({ kind: z.literal("move"), destination: z.string() }).parse(parsed);
          this.handleMove(data.destination);
          return;
        }
        case "say": {
          const data = z.object({ kind: z.literal("say"), to: z.string(), text: z.string() }).parse(parsed);
          await this.handleTalk(ws, data.to, data.text);
          return;
        }
        case "present-evidence": {
          const data = clientMessageSchema.parse(parsed);
          if (data.kind !== "present-evidence") return;
          const entry = this.journal.find(item => item.id === data.entryId && item.kind !== "note");
          const resident = this.world.residents.get(data.to);
          if (!entry) return this.sendError(ws, "That entry is not in your journal.");
          if (!resident || chebyshev(this.player.tile, resident.tile) > 9) {
            return this.sendError(ws, "Get closer before showing them the evidence.");
          }
          if (this.busy.has(data.to)) return this.sendError(ws, "Wait for them to finish speaking.");
          const clueId = entry.clueId && this.discovered.has(entry.clueId) ? entry.clueId : undefined;
          const author = entry.speakerId ? this.roster.get(entry.speakerId)?.name : undefined;
          const evidence = author ? `${author} said: ${entry.text}` : entry.text;
          if (!this.life.accounts.some(account => account.source === "player" && account.listener === data.to &&
              account.text === evidence && account.private === data.private)) {
            this.hear("player", data.to, evidence, data.private, undefined, clueId);
            this.save();
          }
          const intro = data.private ? "Between us, " : "Here is what I have. ";
          await this.handleTalk(ws, data.to, intro + evidence, true);
          return;
        }
        case "confront": {
          const data = z.object({ kind: z.literal("confront"), to: z.string(), claim: z.string() }).parse(parsed);
          await this.handleTalk(ws, data.to, `You put it to them directly: ${data.claim}`);
          return;
        }
        case "inspect": {
          const data = z.object({ kind: z.literal("inspect"), target: z.string() }).parse(parsed);
          this.handleInspect(ws, data.target);
          return;
        }
        case "leave": {
          const data = z.object({ kind: z.literal("leave"), residentId: z.string() }).parse(parsed);
          this.dismissed.add(data.residentId);
          this.broadcast({
            kind: "conversation.ended",
            residentId: data.residentId,
            reason: "dismissed",
          });
          return;
        }
        case "greet": {
          const data = z.object({ kind: z.literal("greet"), residentId: z.string() }).parse(parsed);
          this.handleGreet(data.residentId);
          return;
        }
        case "action": {
          const data = clientMessageSchema.parse(parsed);
          if (data.kind === "action") this.handleAction(ws, data);
          return;
        }
        case "conclude": {
          const data = z.object({ kind: z.literal("conclude"), text: z.string() }).parse(parsed);
          this.handleConclude(ws, data.text);
          return;
        }
        case "journal": {
          const data = z.object({ kind: z.literal("journal"), note: z.string() }).parse(parsed);
          this.addJournal({ kind: "note", text: data.note });
          return;
        }
        case "map": {
          const data = z.object({ kind: z.literal("map"), label: z.string() }).parse(parsed);
          const locationId = this.nearestPlace(this.player.tile);
          this.marks.set(data.label, locationId);
          this.notice(`Map marked: ${data.label}.`);
          return;
        }
        case "watch": {
          const data = z.object({ kind: z.literal("watch"), remindAt: z.string(), note: z.string() }).parse(parsed);
          const [hour, minute] = data.remindAt.split(":").map(Number);
          const snapshot = this.world.clock.snapshot();
          let due = snapshot.day * 1440 + hour! * 60 + minute!;
          if (due <= snapshot.gameMinutes) due += 1440;
          this.reminders.push({ id: crypto.randomUUID(), dueGameMinutes: due, note: data.note, fired: false });
          this.notice(`Reminder set for ${data.remindAt}: ${data.note}.`);
          return;
        }
        case "radio": {
          const data = z.object({ kind: z.literal("radio"), frequency: z.string() }).parse(parsed);
          const client = this.clientFor(ws);
          if (client) client.frequency = data.frequency;
          const segments = data.frequency === "103.9" ? [this.strangeFrequencySegment()] : this.radio;
          ws.send(JSON.stringify({ kind: "radio", segments }));
          return;
        }
        default:
          this.sendError(ws, `Unknown message kind: ${kind}`);
      }
    } catch (error) {
      this.sendError(ws, (error as Error).message);
    }
  }

  private handleMove(destination: string): void {
    let targetTile: [number, number] | null = null;
    let targetId = destination;
    if (destination.startsWith("tile:")) {
      const [x, y] = destination.slice(5).split(",").map(Number);
      if (!Number.isInteger(x) || !Number.isInteger(y)) return this.notice("There is no way there.");
      targetTile = nearestWalkableTile(this.map, x!, y!);
    } else {
      const location = this.map.locations.find((l) => l.id === destination);
      if (!location) {
        this.notice("You are not sure how to get there.");
        return;
      }
      targetTile = nearestWalkableTile(this.map, location.x, location.y);
      targetId = location.id;
    }
    if (!targetTile) {
      this.notice("There is no way there.");
      return;
    }
    const moving = this.player.move;
    const start = moving?.path[0] ?? nearestWalkableTile(this.map, this.player.tile[0], this.player.tile[1]);
    if (!start) return;
    const path = findPath(this.map, start, targetTile);
    if (!path) {
      this.notice("You cannot find a path there.");
      return;
    }
    if (moving) path.unshift(start);
    if (path.length === 0) {
      this.notice("You are already there.");
      return;
    }
    this.player.move = { path, progress: moving?.progress ?? 0, targetLocationId: targetId };
  }

  // -------------------------------------------------------------- conversation

  private handleGreet(residentId: string): void {
    void this.dispatchWake({
      residentId,
      reason: { kind: "player.approached" },
      priority: 1,
    });
  }

  private async handleTalk(ws: ServerWebSocket<unknown>, residentId: string, text: string, evidenceRecorded = false): Promise<void> {
    const resident = this.world.residents.get(residentId);
    const raw = this.roster.get(residentId);
    if (!resident || !raw) {
      this.sendError(ws, "There is no one by that name here.");
      return;
    }
    if (this.busy.has(residentId)) {
      this.sendError(ws, `${raw.name} is already in a conversation.`);
      return;
    }
    if (chebyshev(this.player.tile, resident.tile) > 9) {
      this.sendError(ws, `${raw.name} is too far away to hear you.`);
      return;
    }

    const meeting = parseAppointment(text, this.map.locations);
    const privateRequest = /keep (it|this) (quiet|private|secret)|come alone|don[’\x27]?t tell|between us|in confidence|secret/i.test(text);
    this.dismissed.delete(residentId);
    this.world.bus.publish(
      { type: "player.addressed", residentId, text: text.slice(0, 400) },
      this.world.clock.currentGameMinutes,
    );
    if (resident.move) {
      resident.move = undefined;
      resident.state.status = "idle";
    }
    resident.appointmentUntil = this.world.clock.currentGameMinutes + 15;
    this.busy.add(residentId);
    resident.state.status = "thinking";
    this.world.clock.setConversationDilation(true);
    resident.facing = facingBetween(resident.tile, this.player.tile);
    this.player.facing = facingBetween(this.player.tile, resident.tile);
    ws.send(JSON.stringify({ kind: "thinking", residentId, residentName: raw.name }));

    try {
      const trust = this.trust.get(residentId) ?? 0;
      const knowledge = raw.knowledge
        .filter(id => !SECRET_CLUES.has(id) || trust > 0.45 || this.discovered.has(id))
        .map((id) => this.clueById.get(id))
        .filter((clue): clue is NonNullable<typeof clue> => Boolean(clue));
      const knowledgeLines = knowledge.length
        ? knowledge.map((clue) => {
            const secret = SECRET_CLUES.has(clue.id);
            return `- [${clue.id}] ${clue.description}${secret ? " (you are guarding this; disclose only if pressed with evidence or you deeply trust the player)" : ""}`;
          }).join("\n")
        : "- You know nothing specific about Arthur Bell's movements.";
      const secrets = trust > 0.45 && raw.secrets.length
        ? raw.secrets.map((secret) => `- ${secret}`).join("\n")
        : "- none";
      const memories = resident.state.memories.filter(m => !m.tags.includes("player-exchange")).slice(-4).map((memory) => `- ${memory.summary}`).join("\n") || "- none";
      const nearby = [...this.world.residents.values()]
        .filter((other) => other.state.id !== residentId && chebyshev(other.tile, resident.tile) <= 4)
        .map((other) => this.roster.get(other.state.id)?.name)
        .filter(Boolean);
      const time = formatClock(this.world.clock.snapshot());
      const locationLabel = this.locationLabel(resident.atLocationId);

      const guidance: string[] = [];
      let opening = "";
      if (residentId === "eleanor-voss" && !meeting && /bike|bicycle|ledger|drawer|archive/i.test(text)) {
        const warning = this.life.accounts.slice().reverse().find(a => a.listener === residentId && /bike|bicycle/i.test(a.text));
        if (warning && /bike|bicycle/i.test(text)) {
          const source = this.roster.get(warning.source)?.name;
          opening = warning.private ? "I heard about the bicycle in confidence."
            : source ? `${source} already told me about the bicycle.` : "You've mentioned the bicycle before.";
        }
        if (/ledger|drawer|archive/i.test(text)) {
          const locked = this.life.archiveGuard && trust < 0.3 && !this.discovered.has("bus-depot-ledger");
          opening += locked ? " The drawer stays locked until I see a dated depot record." : " The key ledger is on the reading table.";
        }
        opening = opening.trim();
        if (opening) guidance.push(`You have already said: “${opening}” This is established fact. Add only one brief, natural follow-up question to the player. Do not repeat or contradict what you just said.`);
      }
      const activeIntention = this.life.intentions.find(entry =>
        entry.residentId === residentId && entry.status === "pending" && entry.targetId !== "player");
      const activeInvitation = this.life.invitations.find(entry =>
        entry.residentId === residentId && entry.status === "pending");
      const agent = this.agents.get(residentId);
      const caseContext = [
        `You are at ${locationLabel} at ${time}.${nearby.length ? ` Nearby: ${nearby.join(", ")}.` : ""}`,
        `Your standing account of Arthur Bell: ${raw.belief}`,
        "Case record: these are the only details you may present as firsthand knowledge. A story you have repeated is not a sighting.",
        knowledgeLines,
        "For a question about Arthur, answer from your standing account, these case facts, or a named source you heard it from. Do not invent another encounter, date, place, object or conversation. If the question asks for something not in the record, stop at what you know. You can be evasive without adding a detail.",
        "Secrets you keep (never state them outright unless the story forces you):",
        secrets,
        ...this.life.accounts.filter(a => a.listener === residentId).slice(-3).map(a =>
          `Unverified account from ${this.roster.get(a.source)?.name ?? this.player.name}: ${a.text}. Confidence ${a.confidence.toFixed(2)}. ${a.private ? "You promised discretion." : ""}`),
        ...(meeting ? ["Answer the proposed appointment clearly: say yes and repeat the time and place if accepting, or decline plainly."] : []),
        ...(residentId === "owen-tallow" ? ["You took Bus Six off the road after your son Rory got lost in the north woods as a boy. The old dispatch phone had already been disconnected. Talk about this only if asked about Bus Six or the phone."] : []),
        ...(residentId === "rory-tallow" ? ["As a child you got lost in the north woods. A driver on Bus Six took you home. Your father insists he picked you up himself. Mention this only when asked about the phone or Bus Six."] : []),
        ...this.commitments.filter(c => c.residentId === residentId).slice(-2).map(c =>
          `Your appointment with ${this.player.name} at ${this.locationLabel(c.place)}, ${formatClock(snapshotFromGameMinutes(c.dueGameMinutes))}: ${c.status}. ${c.result ?? ""}`),
        ...(activeIntention ? [`You have plans of your own: ${activeIntention.line} (${this.locationLabel(activeIntention.place)} at ${formatClock(snapshotFromGameMinutes(activeIntention.dueGameMinutes))}). Mention them naturally if the conversation allows; do not invent other plans.`] : []),
        ...(activeInvitation ? [`You invited ${this.player.name} to ${this.locationLabel(activeInvitation.place)} at ${formatClock(snapshotFromGameMinutes(activeInvitation.dueGameMinutes))} and have not had an answer. Ask them plainly.`] : []),
        ...resident.state.memories.filter(m => m.tags.includes("player-exchange")).slice(-2).map(m => m.summary),
        "Ordinary conversation matters. Speak about what was asked. Don't steer small talk toward a mystery. Do not repeat your last answer.",
        "Recent memories:",
        memories,
      ];
      const context = agent
        ? await agent.buildSystem(caseContext.join("\n"), text, [], { revealSecrets: trust > 0.45, speechTask: true, dontWaitForIdentity: true })
        : [
            `You are ${raw.name}, ${raw.role} in Oddhaven, a small lake town in 1988. Season: ${this.season}.`,
            `Personality: ${raw.personality}`,
            `Backstory: ${raw.backstory}`,
            `Your original belief about Arthur Bell: ${raw.belief}. Defer to later personal discoveries.`,
            ...caseContext,
          ].join("\n");

      const streamingSystem = [
        context,
        ...guidance,
        "Reply with dialogue only. Do not use JSON, do not mention clue ids, and do not explain your reasoning.",
        "Say what this person would say to this question, given who is asking and who else can hear. Make the answer useful or let them refuse plainly. Do not turn it into a speech or end with a courtesy question. If they mention a clue, say only what they actually know.",
      ].join("\n");
      const structuredSystem = [
        context,
        ...guidance,
        "When you choose to tell the player something from your knowledge list, include its id in 'disclosed'. Disclose at most two items, and only ones that genuinely answer what was asked. Otherwise 'disclosed' is empty.",
        "Say what this person would say to this question, given who is asking and who else can hear. Make the answer useful or let them refuse plainly. Do not turn it into a speech or end with a courtesy question. If they mention a clue, say only what they actually know.",
      ].join("\n");

      const compose = (response: string) => {
        if (!opening) return response.trim();
        const question = response.match(/[^.!?]+\?/g)?.map(q => q.trim())
          .find(q => q.length < 120 && !/drawer|ledger|record|nobody|no one/i.test(q));
        return question ? `${opening} ${question}` : opening;
      };
      const messages = [{role:"user" as const, content: opening
        ? `I asked: ${text}\nYou replied: ${opening}\nWhat one short question would you ask me next? Output only that question.`
        : text}];
      let reply = "";
      let disclosed: string[] = [];

      const canReply = () => !this.dismissed.has(residentId) &&
        chebyshev(resident.tile, this.player.tile) <= 9;
      const sendLine = (line: string) => ws.send(JSON.stringify({
        kind: "dialogue", speakerId: residentId, speakerName: raw.name, text: line,
      }));
      if (this.config.streamDialogue !== false && this.provider.stream) {
        try {
          // Keep network streaming for providers that prefer it, but show only the
          // completed line. Token boundaries are not a character's speaking rhythm.
          const result = await this.provider.stream({
            label: residentId, system: streamingSystem, messages,
            maxTokens: 500, temperature: 0.65, reasoningEffort: this.config.reasoningEffort,
          }, () => {});
          reply = cleanDialogue(compose(result.value), raw.name);
          if (!canReply()) return;
          if (reply) {
            sendLine(reply);
            disclosed = opening ? [] : await this.extractDisclosures(residentId, raw, reply, knowledge);
          }
        } catch (error) {
          console.error("Dialogue stream failed:", (error as Error).message);
        }
      }
      if (!canReply()) return;
      if (!reply) {
        const result = await this.provider.complete<Reply>({
          label: residentId, system: structuredSystem, messages, responseSchema: replySchema,
          maxTokens: 500, temperature: 0.65, reasoningEffort: this.config.reasoningEffort,
        });
        if (!canReply()) return;
        reply = cleanDialogue(compose(result.value.reply), raw.name);
        if (!reply) throw new Error("Resident returned no usable dialogue.");
        disclosed = opening ? [] : result.value.disclosed;
        sendLine(reply);
      }

      if (!canReply()) return;
      this.applyReply(resident, raw, reply, disclosed, trust);
      this.remember(residentId, `${this.player.name}: “${text.slice(0,240)}” I answered: “${reply.slice(0,240)}”`, "player-exchange");
      if (activeIntention && !activeIntention.revealed) {
        activeIntention.revealed = true;
        const time = formatClock(snapshotFromGameMinutes(activeIntention.dueGameMinutes));
        const targetName = this.roster.get(activeIntention.targetId)?.name ?? "someone";
        const verb = {
          invite: "meeting",
          favor: "asking a favor of",
          apologize: "making peace with",
          thank: "thanking",
          confide: "confiding in",
          court: "spending the evening with",
        }[activeIntention.kind];
        const heard = `${raw.name} mentions ${verb} ${targetName} at ${this.locationLabel(activeIntention.place)} (${time}).`;
        this.life.lately[residentId] = heard;
        const firstName = targetName.split(" ")[0]?.toLowerCase() ?? "";
        const placeLabel = this.locationLabel(activeIntention.place).toLowerCase();
        const replyMentions = reply.toLowerCase().includes(firstName) || reply.toLowerCase().includes(placeLabel);
        if (!replyMentions) this.addJournal({ kind: "testimony", speakerId: residentId, text: heard });
      }
      if (activeInvitation) this.deliverInvitation(activeInvitation, true);
      if (meeting && /\b(yes|sure|agreed|deal|okay|alright|all right|i['’]ll (meet|be|come)|see you|count me in)\b/i.test(reply) &&
          !/\b(can['’]?t|cannot|won['’]?t|no|not coming)\b/i.test(reply)) {
        this.handleAction(ws, { kind: "action", action: "meet", residentId, ...meeting });
      } else if (!evidenceRecorded && !meeting && /arthur|bike|bicycle|letter|ledger|mine|grant|archive|wednesday|i (saw|found|heard)|confide/i.test(text) && !text.trim().endsWith("?")) {
        this.hear("player", residentId, text.slice(0, 400), privateRequest);
      }
      this.broadcastStats();
      this.save();
    } catch (error) {
      console.error("Conversation failed:", residentId, (error as Error).message);
      if (!this.dismissed.has(residentId) && chebyshev(resident.tile, this.player.tile) <= 9) {
        ws.send(JSON.stringify({ kind: "conversation.ended", residentId, reason: "unavailable" }));
        this.sendError(ws, `${raw.name} did not answer. Try again.`);
      }
    } finally {
      this.dismissed.delete(residentId);
      this.busy.delete(residentId);
      if (this.busy.size === 0) this.world.clock.setConversationDilation(false);
      resident.state.status = resident.move ? "acting" : "idle";
    }
  }

  private async extractDisclosures(
    residentId: string,
    raw: RawResident,
    reply: string,
    knowledge: Array<{ id: string; reveals: string }>,
  ): Promise<string[]> {
    if (knowledge.length === 0) return [];
    try {
      const result = await this.provider.complete({
        label: `disclosure:${residentId}`,
        system: "You extract which facts a speaker actually disclosed. Return only ids from the provided list that the reply clearly states. If none, return an empty array. Do not invent ids.",
        messages: [{
          role: "user",
          content: `Facts:\n${knowledge.map((clue) => `[${clue.id}] ${clue.reveals}`).join("\n")}\n\nReply:\n${reply}`,
        }],
        responseSchema: z.object({ disclosed: z.array(z.string()) }),
        maxTokens: 200,
        temperature: 0,
        reasoningEffort: "none",
      });
      void raw;
      return result.value.disclosed;
    } catch {
      return [];
    }
  }

  private applyReply(
    resident: ResidentRuntime,
    raw: RawResident,
    reply: string,
    disclosedRaw: string[],
    trust: number,
  ): void {
    const disclosed = disclosedRaw.filter((id) =>
      raw.knowledge.includes(id) && (!SECRET_CLUES.has(id) || trust > 0.45),
    );
    const newClaims = [...new Set(disclosed)].filter(id => !this.discovered.has(id));
    this.addJournal({ kind: "testimony", text: reply, speakerId: resident.state.id, clueId: newClaims[0] });

    for (const clueId of newClaims) this.discovered.add(clueId);

    this.trust.set(resident.state.id, Math.min(1, trust + 0.07));
    this.life.affection[raw.id] = Math.min(1, (this.life.affection[raw.id] ?? 0) + 0.03);
    this.adjustRelationship(resident.state.id, "player", {
      trust: 0.07,
      affection: 0.03,
      familiarity: 0.05,
    });
  }

  // -------------------------------------------------------------- inspection

  private canInterpret(id: string): boolean {
    if (id === "trail-boot-prints") {
      return ["james-wednesday-sighting", "ned-pier-story", "gus-lighthouse-lights", "rosalind-night-caller"]
        .some(lead => this.discovered.has(lead));
    }
    return this.clueById.get(id)?.requires.every(lead => this.discovered.has(lead)) ?? false;
  }

  private giftItem() {
    return ["birthday-cake", "apple-pie", "paper-lantern", "trout"].find(key => this.life.inventory[key]);
  }

  private socialOptions(id: string) {
    const actor = this.world.residents.get(id)!;
    const now = this.world.clock.currentGameMinutes;
    const unavailable = chebyshev(actor.tile, this.player.tile) > 4 ? "Find them in person."
      : this.player.move || actor.move || actor.state.status !== "idle" ? "Wait until you both stop." : undefined;
    const item = this.giftItem();
    const giftReason = unavailable ?? ((this.actionCooldowns.get(`gift:${id}`) ?? 0) > now
      ? "One gift every 12 hours." : !item && this.player.money < 4 ? "Bring a gift or $4 for flowers." : undefined);
    const dateReason = actor.state.role === "Student" ? "Friendship only."
      : (this.life.affection[id] ?? 0) < 0.45 || (this.trust.get(id) ?? 0) < 0.25
        ? "Dates need 45% affection and 25% trust."
        : unavailable ?? (!this.nearestPlace(this.player.tile) ? "Meet at a town landmark."
          : (actor.appointmentUntil ?? 0) > now ? "They have plans."
          : (this.actionCooldowns.get(`date:${id}`) ?? 0) > now ? "One date every 24 hours." : undefined);
    return { canGift: !giftReason, canDate: !dateReason, giftReason, dateReason,
      giftLabel: giftReason ? undefined : item?.replaceAll("-", " ") ?? "flowers · $4" };
  }

  private handleInspect(ws: ServerWebSocket<unknown>, target: string): void {
    const locationId = this.nearestPlace(this.player.tile);
    if (chebyshev(this.player.tile, [40, 7]) <= 3 && /phone|receiver|wire|ring|line|booth|call|dial|answer/i.test(target)) {
      const text = this.life.phoneCall
        ? "The receiver is warm. A boy asks, “Did Dad send the bus?”"
        : "Both wires end in midair. Under the dial, someone scratched BUS 6 • 103.9. The receiver smells of wet wool.";
      ws.send(JSON.stringify({ kind: "observation", text }));
      if (!this.life.phoneFound) {
        this.life.phoneFound = true;
        this.addJournal({ kind: "observation", text });
        this.save();
      }
      return;
    }
    if (this.inspectSecondCopy(locationId,target)) return;
    const circumstance = this.life.circumstances.at(-1);
    if (circumstance?.place === locationId && circumstance.leaves > this.world.clock.currentGameMinutes &&
        /around|room|visitor|surveyor|shelf|crate|roof|plank/i.test(target)) {
      this.notice(circumstance.description);
      this.addJournal({kind:"observation",text:circumstance.description});
      return;
    }
    const search = this.life.search;
    if (locationId === "sheriff-office" && search.stage === "reported" && /report|papers|file|case|box|arthur/i.test(target)) {
      const text = "Dana’s report: a rotten beam gave way. No sign of a struggle. The evidence envelope contains Arthur’s satchel and an 1891 deed. Compare it with the county copy at the library.";
      ws.send(JSON.stringify({ kind: "observation", text }));
      for (const id of ["mine-strongbox","arthur-body"]) {
        if (this.discovered.has(id)) continue;
        this.discovered.add(id);
        this.addJournal({kind:"observation",clueId:id,text:id === "arthur-body" ? text : "Property receipt: one strongbox, Bell deed and satchel, recovered from the north shaft."});
      }
      this.broadcastStats();
      this.save();
      return;
    }
    if (locationId === "library" && this.life.archiveGuard && /archive|ledger|keys?|folder/i.test(target) &&
        (this.trust.get("eleanor-voss") ?? 0) < 0.3 && !this.discovered.has("bus-depot-ledger")) {
      const text = "The ledger drawer is locked. A slip in Eleanor’s hand reads: ‘Access by request. Bring a dated record from the depot.’";
      ws.send(JSON.stringify({ kind: "observation", text }));
      if (!this.life.guardSeen) {
        this.life.guardSeen = true;
        this.addJournal({kind:"observation",text});
        this.save();
      }
      return;
    }
    const lookAtLibrary = locationId === "library" && /^(around|look|look around)$/i.test(target.trim());
    const matches = OBSERVATIONS.filter(entry => entry.locationId === locationId &&
      (entry.pattern.test(target) || (lookAtLibrary && entry.clueId === "bicycle-behind-library")));
    const match = matches.find(entry => !this.discovered.has(entry.clueId) &&
      this.canInterpret(entry.clueId)) ??
      matches.find(entry => !this.discovered.has(entry.clueId)) ?? matches[0];
    if (!match) {
      const flavor = LOCATION_FLAVOR[locationId] ?? "You look around. Nothing here answers the question you are carrying.";
      ws.send(JSON.stringify({ kind: "observation", text: flavor }));
      this.addJournal({ kind: "observation", text: flavor });
      return;
    }
    const clue = this.clueById.get(match.clueId);
    if (!clue) {
      ws.send(JSON.stringify({ kind: "observation", text: "There is nothing more here." }));
      return;
    }
    if (!this.canInterpret(clue.id)) {
      const text = ({
        mine: "The lower gallery is dark. You need a route through the workings and a reason to follow it. Who kept Arthur’s notes?",
        library: "Years of records fill these shelves. A dated document would narrow the search.",
        observatory: "The drawer is locked. A coat hangs from a hook. Lyle would know whose it is.",
        "north-trail": "Tracks run both ways in the mud. The fishermen, the lighthouse keeper or the night crew at the radio station might know when to start looking.",
      } as Record<string,string>)[locationId] ?? "There’s no way to place this yet.";
      ws.send(JSON.stringify({ kind: "observation", text }));
      this.addJournal({ kind: "observation", text });
      return;
    }
    if (this.discovered.has(clue.id)) {
      const text = `You have already noted this: ${clue.description}`;
      ws.send(JSON.stringify({ kind: "observation", text }));
      return;
    }
    this.discovered.add(clue.id);
    ws.send(JSON.stringify({ kind: "observation", text: clue.description }));
    this.addJournal({ kind: "observation", text: clue.description, clueId: clue.id });

    this.broadcastStats();
    this.save();
  }

  private inspectSecondCopy(place: string, target: string): boolean {
    if (!this.conclusions.length) return false;
    const records = this.life.archive;
    const note = (key: string, text: string) => {
      this.notice(text);
      if (records.includes(key)) return true;
      records.push(key);
      if (records.length === 3) this.addJournal({kind:"note", text:"The stamps match the tracing. A pencilled instruction on the back reads: ‘Set it against the observatory clock.’"});
      this.addJournal({kind:"observation",text});
      this.broadcastStats();
      this.save();
      return true;
    };
    if (/copy|stamp|carbon|envelope|receipt|duplicate|dispatch|parcel|tracing/i.test(target)) {
      if (place === "post-office") return note(place,"The carbon bears a depot stamp from 1:16 a.m. The post office closed at six. The return address is the library.");
      if (place === "library") {
        if (this.life.archiveGuard && !records.includes("post-office") && !this.discovered.has("bus-depot-ledger")) {
          this.notice("Eleanor has sealed the index. A stamped envelope from the post office would identify the file.");
          return true;
        }
        return note(place, "The library index lists a tracing of the old shoreline, signed by a Bell. A depot receipt is sewn to the binding. One corner bears a postal cancellation.");
      }
      if (place === "depot") return note(place,"Beside the night stamp: ‘Duplicate for the observatory. Compare library index and postmark.’ Someone has crossed out the date.");
    }
    if (!["library","post-office","depot"].every(id => records.includes(id))) return false;
    if (place === "observatory" && /clock|parcel|time|tracing|copy|hour|log/i.test(target)) {
      return note("clock","The tracing fits over Lyle’s star chart. Three nights in a row, the observatory clock lost the hour from one to two. A red circle marks the old telephone past the north trailhead. Beside it: 103.9.");
    }
    if (records.includes("clock") && this.life.phoneCall && place === "radio-station" && /reel|tape|bus|hour|phone|recording/i.test(target)) {
      if (!records.includes("reel")) this.life.inventory["night-reel"] = 1;
      return note("reel","The station reel carries the same two rings and a boy calling for his father. Its label is in Owen Tallow’s hand, dated twelve years ago. Take it to the depot to return it, or inspect the studio console to put it on air.");
    }
    if (!this.life.inventory["night-reel"]) return false;
    const air = place === "radio-station" && /console|broadcast|air/i.test(target);
    const giveBack = place === "depot" && /return|reel|owen|tape/i.test(target);
    if (!air && !giveBack) return false;
    delete this.life.inventory["night-reel"];
    const outcome = air ? "You put the call on 91.7. Before the tape ran out, three families phoned in to say they remembered the same bus."
      : "You returned the reel in an envelope marked Tallow. Rosalind promises a minute of silence at 1:16 a.m.";
    this.life.outcomes.push(outcome);
    if (air) {
      const clock = this.world.clock.snapshot();
      this.publishRadio([{
        id: crypto.randomUUID(), atGameMinutes: clock.gameMinutes, hour: clock.hour,
        kind: "news", hostId: "rosalind-pike", sourceClaims: ["night-reel"],
        transcript: "Two rings. “Six to dispatch. Owen, I’ve got your boy.” Three callers remember that bus. If you still have a ticket, take it to the depot.",
      }]);
      this.worldEvents.push("The station is asking passengers on Bus Six to bring their old tickets to the depot.");
      this.bond("rosalind-pike",0.25,"We finally aired the old dispatch recording together.");
    }
    if (giveBack) {
      const now = this.world.clock.currentGameMinutes;
      this.life.silenceAt = now + 1440 - ((now + 1440 - 76) % 1440);
    }
    this.bond("owen-tallow",air ? -0.55 : 0.45,air ? "The whole town heard my son calling for me. I wish they’d asked." : "The newcomer returned our recording without making a spectacle of it.");
    this.bond("rory-tallow",air ? 0.2 : 0.1,air ? "Other people remember that bus too. I wasn’t imagining it." : "Dad let me hear the tape at last.");
    return note(air ? "aired" : "returned", outcome);
  }

  private handleConclude(ws: ServerWebSocket<unknown>, text: string): void {
    const available = this.world.mystery.resolutions.filter((resolution) =>
      resolution.requires.every((clueId) => this.discovered.has(clueId)),
    );
    const list = (): void => {
      this.notice(
        `You could argue: ${available
          .map((resolution, index) => `${index + 1}. ${resolution.description}`)
          .join(" ")} Use /conclude <number>.`,
      );
    };
    if (available.length === 0) {
      this.notice("You do not have enough evidence to argue a conclusion yet.");
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || trimmed.toLowerCase() === "list") {
      list();
      return;
    }
    const index = Number(trimmed);
    const chosen =
      Number.isInteger(index) && index >= 1 && index <= available.length
        ? available[index - 1]
        : available.find((resolution) =>
            `${resolution.id} ${resolution.description}`.toLowerCase().includes(trimmed.toLowerCase()),
          );
    if (!chosen) {
      list();
      return;
    }
    if (this.conclusions.at(-1) === chosen.id) return this.notice("That is already your conclusion.");
    if (chosen.id === "resident-led-discovery" && this.life.search.stage !== "reported") {
      this.hear("player", "dana-whitlock", "The boot prints lead to the north trail. Please search it.", false, undefined, "trail-boot-prints");
      this.addJournal({kind:"note",text:"You filed a request for a search. Dana needs to check the trail before she can file a report."});
      this.save();
      return this.notice("Search requested. Check back at the sheriff’s office.");
    }
    this.conclusions.push(chosen.id);
    const outcome = ({
      "found-the-truth": "The county has accepted the Bell deed. The town hall is taking down its founders’ plaque.",
      "resident-led-discovery": "Dana’s recovery report replaces the missing-person notice at the depot.",
      "he-left-town": "The librarian has pinned a forwarding slip to Arthur’s empty mailbox.",
      "eleanor-foul-play": "Eleanor has locked the archive pending an inquiry. The depot still has its own records.",
      "sheriff-closes-the-file": "Dana has shelved the file. A new tip could reopen it.",
    } as Record<string,string>)[chosen.id] ?? chosen.outcome;
    this.life.outcomes.push(outcome);
    this.life.archiveGuard = chosen.id === "eleanor-foul-play";
    this.life.guardSeen = false;
    this.bond("eleanor-voss", chosen.id === "eleanor-foul-play" ? -0.8 : 0.1, `${this.player.name} made this public: ${chosen.description}`);
    if (this.conclusions.length === 1) this.addJournal({ kind: "note", text: "A carbon copy falls out of the county envelope. The stamp reads SECOND COPY. Look for the matching entry at the post office or library." });
    this.broadcastStats();
    this.addJournal({
      kind: "theory",
      text: `You conclude: ${chosen.description} ${outcome}`,
    });
    this.worldEvents.push(
      `Word gets around that the newcomer has been saying: ${chosen.description.toLowerCase()}`,
    );
    if (this.worldEvents.length > 40) this.worldEvents.shift();
    this.save();
    this.notice("Conclusion recorded in the journal. The town will remember it.");
    void ws;
  }

  private maybeLetter(): void {
    if (this.letterSent) return;
    const snapshot = this.world.clock.snapshot();
    if (snapshot.hour < 19) return;
    const sender = [...this.roster.values()].find(
      (resident) => this.trust.has(resident.id) && resident.knowledge.some((clueId) => !this.discovered.has(clueId)),
    );
    if (!sender || this.life.search.stage === "reported") return;
    this.letterSent = true;
    const note = `A folded note under your door: “Come by when you can. I’ve been thinking about what you asked.” Signed, ${sender.name}.`;
    this.addJournal({ kind: "note", text: note });
    this.notice("A note has been pushed under your door. (Journal updated.)");
  }

  private account(amount: number, reason: string): void {
    this.player.money += amount;
    this.life.ledger.push({ at: this.world.clock.currentGameMinutes, amount, reason });
  }

  private adjustRelationship(
    from: string,
    to: string,
    change: Partial<Pick<import("@oddhaven/shared").Relationship, "trust" | "affection" | "respect" | "familiarity" | "fear" | "obligation" | "attraction" | "resentment">>,
  ): void {
    const resident = this.world.residents.get(from);
    if (!resident) return;
    let record = resident.state.relationships.find((relationship) => relationship.towards === to);
    if (!record) {
      record = {
        towards: to, trust: 0, affection: 0, respect: 0, familiarity: 0,
        fear: 0, obligation: 0, attraction: 0, resentment: 0,
      };
      resident.state.relationships.push(record);
    }
    for (const [key, delta] of Object.entries(change)) {
      if (typeof delta !== "number") continue;
      const field = key as keyof typeof change;
      record[field] = Math.max(-1, Math.min(1, (record[field] ?? 0) + delta));
    }
    if (typeof change.trust === "number") {
      const links = this.relationships.get(from);
      if (links) links.set(to, Math.max(-1, Math.min(1, (links.get(to) ?? 0) + change.trust)));
    }
  }

  private bond(id: string, change: number, memory: string): void {
    this.life.affection[id] = Math.max(-1, Math.min(1, (this.life.affection[id] ?? 0) + change));
    this.trust.set(id, Math.max(-1, Math.min(1, (this.trust.get(id) ?? 0) + change / 2)));
    this.adjustRelationship(id, "player", {
      affection: change,
      trust: change / 2,
      familiarity: Math.abs(change) / 2,
    });
    this.remember(id, memory, "relationship", {
      importance: 7,
      kind: "conversation",
      participants: ["player"],
    });
  }

  private remember(
    id: string,
    summary: string,
    tag: string,
    options?: {
      importance?: number;
      kind?: Memory["kind"];
      participants?: string[];
      private?: boolean;
      source?: string;
    },
  ): void {
    const actor = this.world.residents.get(id);
    if (!actor) return;
    const importance = options?.importance ?? (tag === "relationship" ? 7 : tag === "history" ? 6 : 4);
    actor.state.memories.push({
      summary,
      atGameMinutes: this.world.clock.currentGameMinutes,
      salience: Math.min(1, importance / 10),
      tags: [tag],
      importance,
      kind: options?.kind ?? (tag === "conversation" || tag === "player-exchange" ? "conversation" : "observation"),
      participants: options?.participants ?? [],
      private: options?.private ?? false,
      source: options?.source,
    });
    if (actor.state.memories.length > 300) {
      actor.state.memories.splice(0, actor.state.memories.length - 300);
    }
  }

  private passTime(minutes: number, onStep?: (elapsed: number) => void): void {
    const end = this.world.clock.currentGameMinutes + minutes;
    this.world.clock.setConversationDilation(false);
    try {
      this.store.batchEvents(() => {
        while (this.world.clock.currentGameMinutes < end) {
          const elapsed = Math.min(5, end - this.world.clock.currentGameMinutes);
          this.world.tick(elapsed * REAL_MS_PER_GAME_MINUTE);
          onStep?.(elapsed);
          this.updateNeeds();
          this.updateCommitments();
          this.advanceCase();
          this.maybeLetter();
          this.maybeRadio();
          this.maybeReminders();
        }
      });
    } finally {
      this.world.clock.setConversationDilation(this.busy.size > 0);
    }
    this.broadcastClock();
    this.broadcastPositions(100);
  }

  private get season(): string {
    return ["summer", "autumn", "winter", "spring"][Math.floor(this.world.clock.snapshot().day / 28) % 4]!;
  }

  private get caseTitle(): string {
    if (!this.life.outcomes.length) return mysteryJson.title;
    if (this.life.archive.includes("aired") || this.life.archive.includes("returned")) return "Mirror Lake · Case closed";
    return this.life.archive.length >= 3 ? "The Lost Hours of Mirror Lake" : "The Second Copy";
  }

  private contradictions(): string[] {
    const conflicts: string[] = [];
    if (this.discovered.has("eleanor-departure-claim") &&
        (this.discovered.has("james-wednesday-sighting") || this.discovered.has("ned-pier-story"))) {
      conflicts.push("Eleanor places Arthur’s departure on Tuesday. A witness places him near the pier on Wednesday evening.");
    }
    if (this.discovered.has("bus-depot-ledger") && this.discovered.has("eleanor-departure-claim")) {
      conflicts.push("Compare Eleanor’s account with the depot ledger. Is there a ticket for Arthur?");
    }
    return conflicts;
  }

  private handleAction(
    ws: ServerWebSocket<unknown>,
    data: Extract<ClientMessage, { kind: "action" }>,
  ): void {
    const now = this.world.clock.currentGameMinutes;
    const location = this.nearestPlace(this.player.tile);
    const label = this.locationLabel(location);
    const cooldown = (key: string, minutes: number): boolean => {
      const until = this.actionCooldowns.get(key) ?? 0;
      if (now < until) {
        const remaining = Math.ceil((until - now) / 10) * 10;
        this.notice(`You are not ready yet. Wait about ${remaining} game minutes.`);
        return true;
      }
      this.actionCooldowns.set(key, now + minutes);
      return false;
    };

    if (this.player.move && !["link", "theory", "meet", "accept-invite", "decline-invite"].includes(data.action)) return this.notice("Finish walking first.");
    switch (data.action) {
      case "link": {
        const { entryId, otherId } = data;
        if (!entryId || !otherId || entryId === otherId ||
            ![entryId, otherId].every(id => this.journal.some(entry => entry.id === id))) return;
        if (!this.life.links.some(link => [link.entryId, link.otherId].includes(entryId) &&
            [link.entryId, link.otherId].includes(otherId))) this.life.links.push({ entryId, otherId });
        break;
      }
      case "theory":
        if (data.text) this.addJournal({ kind: "theory", text: data.text });
        break;
      case "sleep": {
        if (location !== "inherited-house") return this.notice("Go home to turn in.");
        const morning = Math.floor((now - 420) / 1440 + 1) * 1440 + 420;
        this.passTime(morning - now);
        this.player.energy = 100;
        this.player.hunger = Math.max(15, this.player.hunger);
        this.notice("It’s seven. The first bus is coming up Main Street.");
        break;
      }
      case "sell": {
        if (location !== "market") return this.notice("Take your catch to Bellwether Market.");
        const count = this.life.inventory.trout ?? 0;
        if (!count) return this.notice("Your creel is empty. Try the fishing pier.");
        const price = count * (this.life.business ? 18 : 11);
        this.life.inventory.trout = 0;
        this.account(price, "Fresh trout");
        this.notice(`Sold ${count} trout for ${price}.`);
        break;
      }
      case "business":
        if (location !== "market") return this.notice("Visit Bellwether Market to rent a stall.");
        if (this.life.business) return this.notice("Your stall is open. Sell trout here for $18 each.");
        if (this.player.money < 60) return this.notice("A stall costs $60.");
        this.account(-60, "Market stall");
        this.life.business = true;
        this.life.inventory["stall-key"] = 1;
        this.addJournal({ kind: "note", text: "Rented a stall at Bellwether Market. Fresh trout now fetch $18 each. The market settles sales each morning." });
        this.notice("Your name is up over the stall.");
        break;
      case "festival":
      case "attend": {
        const event = this.calendar(now).find(e => e.active && e.place === location);
        if (!event) return this.notice("Check the watch for the next gathering.");
        if (this.life.attended.includes(event.start)) return this.notice("You’ve already signed in.");
        this.life.attended.push(event.start);
        const friends = [...this.world.residents.values()].filter(r => chebyshev(r.tile, this.player.tile) <= 6);
        for (const r of friends) this.bond(r.state.id, 0.12, `We went to ${event.name} together.`);
        const token = location === "cafe" ? "birthday-cake" : location === "town-square" ? "paper-lantern" : location === "town-hall" ? "council-minutes" : "apple-pie";
        this.life.inventory[token] = (this.life.inventory[token] ?? 0) + 1;
        this.addJournal({ kind: "note", text: `${event.name}. Took home a ${token.replace("-", " ")}. ${friends.map(r => r.state.name).join(", ")}` });
        this.notice(`You joined ${event.name}.`);
        this.passTime(30);
        break;
      }
      case "gift":
      case "date": {
        const actor = this.world.residents.get(data.residentId ?? "");
        if (!actor) return this.notice("Find them in person first.");
        const { id, name } = actor.state;
        const options = this.socialOptions(id);
        const reason = data.action === "gift" ? options.giftReason : options.dateReason;
        if (reason) {
          this.broadcastStats();
          return this.notice(reason);
        }
        if (data.action === "gift") {
          const item = this.giftItem();
          if (cooldown(`gift:${id}`, 720)) return;
          if (item) this.life.inventory[item]!--;
          else this.account(-4, "Flowers");
          this.bond(id, 0.18, `${this.player.name} brought me ${item ?? "flowers"}.`);
          this.life.lately[id] = `You gave ${name} ${item?.replaceAll("-", " ") ?? "flowers"}.`;
          const receipt = `${name} accepted your ${item?.replaceAll("-", " ") ?? "flowers"}.`;
          this.addJournal({ kind: "note", text: receipt });
          this.notice(receipt);
        } else {
          if (cooldown(`date:${id}`, 1440)) return;
          if (!this.life.dating.includes(id)) this.life.dating.push(id);
          actor.move = undefined;
          actor.state.status = "idle";
          actor.appointmentUntil = now + 61;
          this.bond(id, 0.2, `I spent an hour with ${this.player.name} at ${label}.`);
          this.life.lately[id] = `You spent an hour with ${name} at ${label}.`;
          this.addJournal({ kind: "note", text: `A date with ${name} at ${label}.` });
          this.passTime(60);
        }
        break;
      }
      case "work": {
        const wage = WORKPLACE_WAGES[location];
        if (!wage) {
          this.notice("You are not at a workplace. Try the cafe, bakery, market, clinic, depot or town hall.");
          return;
        }
        if (this.player.energy < 15) {
          this.notice("You are too tired to work. Go home and rest.");
          return;
        }
        if (this.player.hunger < 10) return this.notice("Eat something before starting a shift.");
        if (cooldown("work", 240)) return;
        const colleagues = this.residentsMeta.filter(r => r.workplaceLocationId === location);
        const overlap = new Map<string,number>();
        this.passTime(120, elapsed => {
          for (const {id} of colleagues) {
            const actor = this.world.residents.get(id)!;
            if (actor.move || actor.atLocationId !== location || actor.state.status === "sleeping") continue;
            overlap.set(id, (overlap.get(id) ?? 0) + elapsed);
          }
        });
        this.account(wage, "Shift at " + label);
        const crew = [...overlap].filter(([,minutes]) => minutes >= 15).sort((a,b) => b[1]-a[1]);
        const names = crew.map(([id,minutes]) => {
          const coworker = this.roster.get(id)!;
          const before = this.life.affection[id] ?? 0;
          this.bond(id, Math.min(0.11,minutes/720), `I worked with ${this.player.name} for ${minutes} minutes at ${label}.`);
          if (before < 0.35 && (this.life.affection[id] ?? 0) >= 0.35) {
            this.remember(id, `I worked closely with ${this.player.name}. I trust them more now.`, "relationship", {
              importance: 7,
              kind: "conversation",
              participants: ["player"],
            });
          }
          return coworker.name.split(" ")[0]!;
        });
        const together = names.length ? ` Worked with ${new Intl.ListFormat("en").format(names)}.` : "";
        this.player.energy = Math.max(0, this.player.energy - 15);
        this.player.hunger = Math.max(0, this.player.hunger - 10);
        this.addJournal({ kind: "note", text: `Two hours at ${label}. Earned ${wage}.${together}` });
        this.notice(`${label} · +${wage}.${together}`);
        break;
      }
      case "fish": {
        if (location !== "pier") {
          this.notice("You need to be at the fishing pier to fish.");
          return;
        }
        if (this.player.energy < 8) {
          this.notice("You are too tired to fish.");
          return;
        }
        if (cooldown("fish", 120)) return;
        this.life.inventory.trout = (this.life.inventory.trout ?? 0) + 1;
        this.player.energy -= 8;
        this.player.hunger = Math.max(0, this.player.hunger - 4);
        this.passTime(30);
        this.addJournal({ kind: "note", text: "Landed a rainbow trout at Mirror Lake." });
        this.notice("Caught a trout. Sell it at the market or give it to a friend.");
        break;
      }
      case "rest": {
        if (location !== "inherited-house") {
          this.notice("You can only rest properly at your own house.");
          return;
        }
        if (cooldown("rest", 180)) return;
        this.passTime(60);
        this.player.energy = Math.min(100, this.player.energy + 30 + this.player.homeLevel * 10);
        this.player.hunger = Math.max(0, this.player.hunger - 5);
        this.notice("You rested at home.");
        break;
      }
      case "buy-coffee": {
        if (location !== "cafe") {
          this.notice("Coffee is served at the Rustproof Cafe.");
          return;
        }
        if (this.player.money < 3) {
          this.notice("You cannot afford a coffee.");
          return;
        }
        this.account(-3, "Coffee");
        this.player.energy = Math.min(100, this.player.energy + 10);
        this.notice("You bought a coffee. -$3.");
        break;
      }
      case "buy-food": {
        if (!["cafe", "bakery", "market"].includes(location)) {
          this.notice("You can buy food at the cafe, bakery or market.");
          return;
        }
        if (this.player.money < 6) {
          this.notice("You cannot afford a meal.");
          return;
        }
        this.account(-6, "Meal");
        this.player.hunger = Math.min(100, this.player.hunger + 30);
        this.notice("You bought a meal. -$6.");
        break;
      }
      case "renovate": {
        if (location !== "inherited-house") {
          this.notice("You can only renovate your own house.");
          return;
        }
        if (this.player.homeLevel >= 3) {
          this.notice("The house is already as good as it will get.");
          return;
        }
        const cost = 150 * (this.player.homeLevel + 1);
        if (this.player.money < cost) {
          this.notice(`The next renovation costs ${cost}. You do not have enough.`);
          return;
        }
        this.account(-cost, "House repairs");
        this.player.homeLevel += 1;
        this.addJournal({ kind: "note", text: `Renovated the inherited house to level ${this.player.homeLevel}. Cost ${cost}.` });
        this.notice(`Renovation complete. Level ${this.player.homeLevel}. -${cost}.`);
        break;
      }
      case "accept-invite":
      case "decline-invite": {
        const invitation = this.life.invitations.find(entry => entry.id === data.invitationId);
        if (!invitation) return this.notice("That invitation is no longer open.");
        const resident = this.world.residents.get(invitation.residentId);
        const raw = this.roster.get(invitation.residentId);
        const place = this.map.locations.find(entry => entry.id === invitation.place);
        if (!resident || !raw || !place) return;
        const time = formatClock(snapshotFromGameMinutes(invitation.dueGameMinutes));
        if (invitation.status !== "pending") {
          return this.notice(`That invitation is already ${invitation.status}.`);
        }
        if (now > invitation.dueGameMinutes) {
          invitation.status = "missed";
          this.remember(raw.id,
            `I invited ${this.player.name} to ${place.label}. They answered too late.`, "appointment");
          this.notice(`Too late. ${raw.name} waited at ${place.label}.`);
          break;
        }
        const linked = this.life.intentions.find(entry => entry.id === invitation.intentionId);
        if (data.action === "accept-invite") {
          invitation.status = "accepted";
          if (linked) {
            linked.status = "done";
            linked.outcome = "accepted";
          }
          this.remember(raw.id,
            `${this.player.name} accepted my invitation to ${place.label} at ${time}.`, "appointment");
          this.commitments.push({
            id: crypto.randomUUID(),
            residentId: raw.id,
            place: place.id,
            dueGameMinutes: invitation.dueGameMinutes,
            status: "pending",
            source: "resident",
            invitationId: invitation.id,
          });
          this.life.lately[raw.id] = `You agreed to meet at ${place.label} at ${time}.`;
          this.addJournal({ kind: "note", text: `You accepted ${raw.name}’s invitation to ${place.label} at ${time}.` });
          this.notice(`You’ll meet ${raw.name} at ${place.label}, ${time}.`);
        } else {
          invitation.status = "declined";
          if (linked) {
            linked.status = "declined";
            linked.outcome = "declined";
          }
          this.remember(raw.id,
            `${this.player.name} declined my invitation to ${place.label}.`, "appointment");
          this.trust.set(raw.id, Math.max(-1, (this.trust.get(raw.id) ?? 0) - 0.03));
          this.life.lately[raw.id] = `You declined ${place.label} at ${time}.`;
          this.addJournal({ kind: "note", text: `You declined ${raw.name}’s invitation to ${place.label} at ${time}.` });
          this.notice(`You declined ${raw.name}’s invitation.`);
        }
        break;
      }
      case "meet": {
        const resident = data.residentId ? this.roster.get(data.residentId) : undefined;
        const place = data.place ? this.map.locations.find((entry) => entry.id === data.place) : undefined;
        const time = data.time ?? "";
        if (!resident || !place) {
          this.notice("Usage: /meet <resident-id> <HH:MM> <place-id>");
          return;
        }
        if (!/^\d{1,2}:\d{2}$/.test(time)) {
          this.notice("Usage: /meet <resident-id> <HH:MM> <place-id>");
          return;
        }
        const [hour, minute] = time.split(":").map(Number);
        const snapshot = this.world.clock.snapshot();
        let due = snapshot.day * 1440 + hour! * 60 + minute!;
        if (due <= snapshot.gameMinutes) due += 1440;
        if (hour! > 23 || minute! > 59) return this.notice("Choose a valid time.");
        if (this.commitments.some(c => c.residentId === resident.id && Math.abs(c.dueGameMinutes - due) < 60)) {
          return this.notice(`${resident.name} already has plans then.`);
        }
        this.remember(resident.id, `I promised to meet ${this.player.name} at ${place.label} at ${time}.`, "appointment");
        const commitmentId = crypto.randomUUID();
        this.world.bus.publish({
          type: "commitment.created",
          commitmentId,
          promisorId: resident.id,
          promiseeId: "player",
          description: `Meet at ${place.label} at ${time}`,
          dueGameMinute: due,
        }, now);
        this.commitments.push({
          id: commitmentId,
          residentId: resident.id,
          place: place.id,
          dueGameMinutes: due,
          status: "pending",
        });
        this.addJournal({
          kind: "note",
          text: `You arranged to meet ${resident.name} at ${place.label} at ${time}.`,
        });
        this.notice(`Meeting arranged with ${resident.name} at ${place.label}, ${time}.`);
        break;
      }
    }

    this.broadcastStats();
    this.save();
    void ws;
  }

  private calendar(now: number) {
    const events = townCalendar(now);
    const today = Math.floor(now / 1440);
    for (const [index,resident] of this.residentsMeta.entries()) {
      const birthday = (index * 37 + 3) % 112;
      const day = today + (birthday - today % 112 + 112) % 112;
      const start = day * 1440 + 16 * 60;
      if (day > today + 3 || now >= start + 90) continue;
      events.push({
        name: `${resident.name}’s birthday tea`, place: "cafe", start, weekday: day % 7, hour: 16, duration: 90,
        active: now >= start, time: formatClock(snapshotFromGameMinutes(start)),
      });
    }
    return events.sort((a,b)=>a.start-b.start);
  }

  private updateNeeds(): void {
    const now = this.world.clock.currentGameMinutes;
    if (now - this.lastStatsDecayMinute < 60) return;
    this.lastStatsDecayMinute = now;
    this.player.energy = Math.max(0, this.player.energy - 1);
    this.player.hunger = Math.max(0, this.player.hunger - 2);
    const { day, hour } = this.world.clock.snapshot();
    if (this.life.lastSettlement < day) {
      this.life.lastSettlement = day;
      if (this.life.business) {
        const income = 8 + this.life.dating.length + Math.floor(Object.keys(this.life.affection).length / 3);
        this.account(income, "Market stall daily sales");
        this.addJournal({kind: "note", text: `The market deposited ${income} after expenses.`});
      }
    }
    const gathering = this.calendar(now).find(e => e.active);
    for (const [id, needs] of this.needs) {
      const actor = this.world.residents.get(id)!;
      const rest = actor.state.status === "sleeping";
      const eating = !actor.move && ["cafe", "market", "bakery"].includes(actor.atLocationId);
      needs.energy = Math.max(0, Math.min(100, needs.energy + (rest ? 10 : actor.move ? -5 : -3)));
      needs.hunger = Math.max(0, Math.min(100, needs.hunger + (eating ? 22 : rest ? -1 : -4)));
      if (eating && needs.hunger < 45 && now >= (this.life.nextMeal[id] ?? 0)) {
        const price = actor.atLocationId === "market" ? 4 : 5;
        if ((this.life.wallets[id] ?? 0) >= price) {
          this.life.wallets[id] = (this.life.wallets[id] ?? 0) - price;
          this.life.nextMeal[id] = now + 180;
          this.life.residentLedger.push({
            residentId: id,
            at: now,
            amount: -price,
            reason: `Meal at ${this.locationLabel(actor.atLocationId)}`,
          });
          needs.hunger = Math.min(100, needs.hunger + 18);
          if (actor.atLocationId === "market" && this.life.business) {
            this.account(1, "Resident purchase at your stall");
          }
        }
      }
      needs.social = Math.max(0, needs.social - 2);
      if (rest || actor.state.status === "thinking" || actor.move || actor.appointmentUntil && actor.appointmentUntil > now) continue;
      if ((this.life.nextVisit[id] ?? 0) > now) continue;
      const home = this.roster.get(id)!.homeLocationId;
      const birthday = gathering?.place === "cafe" && this.residentsMeta.find(r => gathering.name.startsWith(r.name));
      const invited = birthday ? birthday.id === id || (this.relationships.get(id)?.get(birthday.id) ?? 0) >= 0.4 : actor.pace > 0.94;
      const wallet = this.life.wallets[id] ?? 0;
      const canAffordFood = wallet >= 4;
      const target = needs.energy < 15 ? home
        : needs.hunger < 25 ? (canAffordFood ? (actor.pace > 1 ? "bakery" : "cafe") : home)
        : gathering && invited ? gathering.place
        : hour > 9 && hour < 21 && needs.social < 28 ? "town-square" : undefined;
      if (!target || target === actor.atLocationId) continue;
      if (startWalk(this.world, actor, target)) {
        actor.appointmentUntil = now + 85;
        this.life.nextVisit[id] = now + 180;
        actor.state.plan = [{ kind: "update_plan", steps: [`Visit ${target} for ${needs.hunger < 25 ? "food" : target === home ? "rest" : "company"}.`] }];
      }
    }
    this.broadcastStats();
  }

  private updateBelief(
    listener: string,
    claim: string,
    confidence: number,
    source: string,
    at: number,
    confidential: boolean,
  ): void {
    const resident = this.world.residents.get(listener);
    if (!resident) return;
    const words = (value: string) => new Set(value.toLowerCase().replaceAll(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((word) => word.length > 3));
    const similarity = (a: string, b: string) => {
      const left = words(a);
      const right = words(b);
      if (!left.size || !right.size) return 0;
      let overlap = 0;
      for (const word of left) if (right.has(word)) overlap++;
      return overlap / Math.sqrt(left.size * right.size);
    };
    const existing = resident.state.beliefs.find((belief) => similarity(belief.claim, claim) >= 0.55);
    if (existing) {
      existing.confidence = Math.max(0.05, Math.min(0.98, existing.confidence * 0.7 + confidence * 0.3));
      existing.emotionalWeight = Math.max(existing.emotionalWeight, Math.min(1, confidence * 0.8));
      if (confidential) existing.secrecy = "secret";
      if (source !== listener) {
        existing.provenance = { ...existing.provenance, toldBy: source, atGameMinutes: at };
      }
    } else {
      resident.state.beliefs.push({
        claim,
        confidence,
        provenance: {
          observedDirectly: source === listener,
          toldBy: source === listener ? undefined : source,
          atGameMinutes: at,
        },
        secrecy: confidential ? "secret" : "known-to-some",
        emotionalWeight: Math.min(1, confidence * 0.7),
      });
    }
    if (resident.state.beliefs.length > 40) {
      resident.state.beliefs.sort((a, b) =>
        (b.confidence + b.emotionalWeight) - (a.confidence + a.emotionalWeight));
      resident.state.beliefs.splice(40);
    }
    this.world.bus.publish({
      type: "belief.updated",
      residentId: listener,
      claim,
      confidence,
    }, at);
  }

  private hear(source: string, listener: string, text: string, confidential: boolean, parent?: number, clueId?: string): void {
    const origin = parent === undefined ? undefined : this.life.accounts[parent];
    const confidence = origin
      ? Math.max(0.1, origin.confidence * (0.69 + (this.relationships.get(listener)?.get(source) ?? 0) * 0.24))
      : Math.min(0.95, 0.58 + (this.trust.get(listener) ?? 0) * 0.3);
    const at = this.world.clock.currentGameMinutes;
    this.life.accounts.push({ source, listener, text, at, confidence, private: confidential, parent, clueId });
    this.updateBelief(listener, text, confidence, source, at, confidential);
    const speaker = this.roster.get(source)?.name ?? this.player.name;
    this.remember(listener, `${speaker} told me${confidential ? " in confidence" : ""}: “${text}”`, confidential ? "private" : "account");
    if (listener === "eleanor-voss" && /arthur|bike|bicycle|folder|archive/i.test(text)) {
      this.remember(listener, "Someone has been asking about Arthur. Keep the archive key close and find out who else knows.", "warning");
      this.lastDecision.delete(listener);
    }
  }

  private shareNews(now: number): void {
    // A witness can only pass on an account they actually heard. Never turn it into a fact.
    const accounts = this.life.accounts;
    for (let i = accounts.length - 1; i >= 0; i--) {
      const account = accounts[i]!;
      if (account.private || now - account.at < 8 || now - account.at > 1440 || accounts.some(a => a.parent === i)) continue;
      const speaker = this.world.residents.get(account.listener);
      if (!speaker || speaker.state.status !== "idle") continue;
      let root = i;
      let hops = 0;
      while (accounts[root]!.parent !== undefined) {
        root = accounts[root]!.parent!;
        hops++;
      }
      if (hops >= 4) continue;
      const heard = new Set<string>();
      for (let j: number | undefined = i; j !== undefined; j = accounts[j]!.parent) {
        heard.add(accounts[j]!.listener);
      }
      const candidates = [...this.world.residents.values()]
        .filter(r => !heard.has(r.state.id) && r.state.status === "idle" && chebyshev(r.tile, speaker.tile) <= 4);
      const score = (r: ResidentRuntime) => (this.relationships.get(account.listener)?.get(r.state.id) ?? 0)
        + (r.state.id === "eleanor-voss" && /library|bike|bicycle|arthur/i.test(account.text) ? 1 : 0);
      const listener = candidates.sort((a,b) => score(b) - score(a))[0];
      if (!listener) continue;
      const name = this.roster.get(account.source)?.name ?? this.player.name;
      const original = accounts[root]!.text.replace(/^(I want to tell you something\. |You put it to them directly: |What it suggests: )+/i,"").trim();
      const summary = /bike|bicycle/i.test(original) && /library/i.test(original)
        ? "someone found a bicycle behind the library" :
        /county|recorder/i.test(original) && /arthur/i.test(original) ? "Arthur was writing to the county recorder" :
        original.split(/[.!?]\s/)[0]!.replace(/[.!?]+$/, "").slice(0, 100).replace(/\s+\S*$/,word => original.length > 100 ? "…" : word);
      const line = hops === 0 ? `${name} told me ${summary}. Have you heard anything?`
        : `They’re saying ${summary}. I heard it from ${name}.`;
      this.hear(account.listener, listener.state.id, line, false, i);
      this.speakTo(speaker, listener, line);
      return;
    }
  }

  private updateCommitments(): void {
    const now = this.world.clock.currentGameMinutes;
    if (this.lastSocialMinute === now) return;
    this.lastSocialMinute = now;

    if (this.life.accounts.length) this.shareNews(now);
    const librarian = this.world.residents.get("eleanor-voss")!;
    if (!this.life.archiveGuard && !this.conclusions.length && !librarian.move && librarian.atLocationId === "library" &&
        this.life.accounts.some(a => a.listener === "eleanor-voss" && /bike|bicycle|folder|archive/i.test(a.text))) {
      this.life.archiveGuard = true;
      this.remember("eleanor-voss", "I locked the ledger drawer. I’ll open it for someone I trust or someone with a dated depot record.", "archive");
    }
    for (const meeting of this.commitments) {
      if (meeting.status === "fulfilled" || meeting.status === "broken") continue;
      const actor = this.world.residents.get(meeting.residentId);
      const target = findLocation(this.map, meeting.place);
      if (!actor || !target || now < meeting.dueGameMinutes - 100) continue;
      const end = meeting.dueGameMinutes + 30;
      const here = chebyshev(actor.tile, [target.x, target.y]) <= 3;
      if (now >= end) {
        const waited = meeting.status === "waiting";
        meeting.status = "broken";
        const note = waited ? `${actor.state.name} waited at ${target.label}. You never came.` : `${actor.state.name} missed the meeting at ${target.label}.`;
        this.world.bus.publish(
          { type: "commitment.broken", commitmentId: meeting.id, reason: note },
          now,
        );
        meeting.result = waited ? `${this.player.name} stood me up at ${target.label}.` : `I missed our meeting at ${target.label}.`;
        this.bond(meeting.residentId, waited ? (meeting.source === "resident" ? -0.25 : -0.35) : 0, meeting.result);
        if (meeting.invitationId) {
          const invitation = this.life.invitations.find(entry => entry.id === meeting.invitationId);
          if (invitation) invitation.status = "missed";
          const linked = this.life.intentions.find(entry => entry.id === invitation?.intentionId);
          if (linked) {
            linked.status = "done";
            linked.outcome = "missed";
          }
        }
        this.life.lately[meeting.residentId] = note;
        this.addJournal({ kind: "note", text: note });
        this.notice(note);
        this.broadcastStats();
        continue;
      }
      if (this.busy.has(meeting.residentId)) continue;
      if (!here && actor.move?.targetLocationId !== meeting.place) {
        const path = findPath(this.map, actor.tile, [target.x, target.y]);
        if (!path || now < meeting.dueGameMinutes - Math.ceil(path.length / (WALK_TILES_PER_GAME_MINUTE * actor.pace)) - 8) continue;
        startWalk(this.world, actor, meeting.place);
      }
      actor.appointmentUntil = end + 1;
      if (!here || actor.move?.targetLocationId === meeting.place) continue;
      actor.move = undefined;
      actor.state.status = "idle";
      actor.state.location = actor.atLocationId = meeting.place;
      if (meeting.status !== "waiting") {
        meeting.status = "waiting";
        this.broadcastStats();
      }
      if (now < meeting.dueGameMinutes - 5 || chebyshev(this.player.tile, actor.tile) > 4 ||
          chebyshev(this.player.tile, [target.x, target.y]) > 3) continue;
      meeting.status = "fulfilled";
      this.world.bus.publish({ type: "commitment.kept", commitmentId: meeting.id }, now);
      if (meeting.invitationId) {
        const invitation = this.life.invitations.find(entry => entry.id === meeting.invitationId);
        if (invitation) invitation.status = "kept";
        const linked = this.life.intentions.find(entry => entry.id === invitation?.intentionId);
        if (linked) {
          linked.status = "done";
          linked.outcome = "kept";
        }
      }
      this.bond(meeting.residentId, 0.3, `${this.player.name} kept our appointment at ${target.label}.`);
      const note = `You met ${actor.state.name} at ${target.label}.`;
      this.life.lately[meeting.residentId] = note;
      this.addJournal({ kind: "note", text: note });
      this.notice(note);
      this.broadcastStats();
    }
  }

  // ------------------------------------------------------- autonomous residents

  /** Rotate a small spotlight of residents through one inference call each.
   * Polling all 50 would be wasteful; pressure picks who is due to act. */
  private maybeIntentionHeartbeat(dt: number): void {
    this.intentionAccum += dt;
    if (this.intentionAccum < 9000 || this.pendingIntentions > 0) return;
    this.intentionAccum = 0;
    const now = this.world.clock.currentGameMinutes;
    const active = new Set(this.life.intentions
      .filter(i => i.status === "pending" || i.status === "resolving")
      .map(i => i.residentId));
    const candidates = [...this.world.residents.values()]
      .filter(r => r.state.status === "idle" && !r.move && !this.busy.has(r.state.id) &&
        !active.has(r.state.id) && (r.appointmentUntil ?? 0) <= now &&
        now - (this.life.lastIntention[r.state.id] ?? -9999) >= 180)
      .map(r => ({ resident: r, pressure: this.intentionPressure(r, now) }))
      .sort((a, b) => b.pressure - a.pressure);
    const pick = candidates[0];
    if (!pick || pick.pressure < 0.2) return;
    this.scheduler.wake(pick.resident.state.id, { kind: "scheduled", task: "intention" }, 3);
  }

  private intentionPressure(resident: ResidentRuntime, now: number): number {
    const need = this.needs.get(resident.state.id);
    if (!need) return 0;
    const recent = resident.state.memories.filter(m =>
      now - m.atGameMinutes < 720 && !m.tags.some(t => ["private", "warning", "archive"].includes(t)));
    const ties = [...(this.relationships.get(resident.state.id) ?? new Map<string, number>())]
      .filter(([id]) => this.roster.get(id)?.householdId !== this.roster.get(resident.state.id)?.householdId);
    const strongest = ties.length ? Math.max(...ties.map(([, value]) => value)) : 0;
    const weakest = ties.length ? Math.min(...ties.map(([, value]) => value)) : 1;
    const bond = this.life.affection[resident.state.id] ?? 0;
    const met = resident.state.memories.some(memory => memory.tags.includes("player-exchange"));
    const pressure = (60 - need.social) / 90 +
      (met ? 0.3 : 0) +
      (recent.length ? 0.15 : 0) +
      (strongest > 0.55 ? 0.2 : 0) +
      (weakest < 0.2 ? 0.1 : 0) +
      (bond > 0.04 && bond < 0.6 ? 0.15 : 0) +
      hash01(resident.state.id + ":" + Math.floor(now / 240)) * 0.2;
    return Math.max(0, Math.min(1, pressure));
  }

  private async formIntention(resident: ResidentRuntime, now: number): Promise<void> {
    const raw = this.roster.get(resident.state.id);
    const agent = this.agents.get(resident.state.id);
    if (!raw || !agent) return;
    this.pendingIntentions++;
    try {
      const places = this.map.locations
        .filter(location => !location.id.startsWith("house-"))
        .map(location => `${location.id} (${location.label})`)
        .join(", ");
      const people = [...this.world.residents.values()]
        .filter(other => other.state.id !== resident.state.id)
        .sort((a, b) =>
          (this.relationships.get(resident.state.id)?.get(b.state.id) ?? 0) -
          (this.relationships.get(resident.state.id)?.get(a.state.id) ?? 0))
        .map(other => {
          const family = other.state.householdId === resident.state.householdId;
          return `${other.state.name} (${other.state.role}, ${family ? "family" : "town"}, at ${this.locationLabel(other.atLocationId)})`;
        })
        .join("; ");
      const task = [
        "Choose one social intention you would genuinely initiate in the next few hours, or none.",
        "Kinds: invite = ask someone to spend time with you at a place; favor = ask someone you trust for a small everyday favor; apologize = make peace after a friction; thank = thank someone for something they did; confide = tell someone you trust something personal; court = ask someone you are drawn to to spend the evening with you.",
        "Do not default to invite. Choose the kind that fits your memories, needs, and relationships.",
        `People you know: ${people}. The player is ${this.player.name}.`,
        `Available places: ${places}.`,
        `Target must be a person by full name or "${this.player.name}". Place must be a listed place id.`,
        "Keep the spoken line under 20 words, first person, 1988 small-town register.",
        "Do not mention Arthur Bell, the case, secrets, money, or invent events.",
        "If nothing fits, return kind none with empty target, place, and line.",
      ].join("\n");
      const system = await agent.buildSystem(
        task,
        `social intention ${this.locationLabel(resident.atLocationId)} ${resident.state.goals.map((goal) => goal.description).join(" ")}`,
        [],
        { revealSecrets: false },
      );
      const result = await this.provider.complete({
        label: `intention:${resident.state.id}`,
        system,
        messages: [{ role: "user", content: "What do you want to do?" }],
        responseSchema: intentionSchema,
        maxTokens: 260,
        temperature: 0.9,
        reasoningEffort: "none",
      });
      this.life.lastIntention[raw.id] = now;
      const value = result.value;
      const cleanLine = cleanDialogue(value.line ?? "");
      if (value.kind === "none" || !value.target || !cleanLine) return;
      if (/arthur|bell|bicycle|bike|archive|ledger|mine|shaft|grant|depot record/i.test(cleanLine)) return;

      const targetName = value.target.trim().toLowerCase();
      const target = [...this.world.residents.values()].find(other =>
        other.state.id !== resident.state.id &&
        (other.state.id === targetName ||
          other.state.name.toLowerCase() === targetName ||
          other.state.name.toLowerCase().split(" ")[0] === targetName));
      const isPlayer = targetName === this.player.name.toLowerCase() || targetName === "player" || targetName === "you";
      if (!target && !isPlayer) return;
      if (value.kind === "court" && target?.state.role === "Student") return;

      const requestedPlace = value.place ?? "";
      const place = this.map.locations.find(location =>
        location.id === requestedPlace || location.label.toLowerCase() === requestedPlace.toLowerCase()) ??
        this.map.locations.find(location => location.id ===
          (value.kind === "invite" || value.kind === "court" ? "cafe" : resident.atLocationId));
      if (!place) return;
      if (this.commitments.some(c => c.residentId === raw.id && c.status !== "broken" &&
        Math.abs(c.dueGameMinutes - now) < 180)) return;

      const lead = value.kind === "apologize" || value.kind === "thank" ? 30
        : value.kind === "confide" ? 60 : 120;
      let due = this.spokenDue(cleanLine, now) ??
        now + lead + Math.floor(hash01(raw.id + value.kind + now) * 90);
      if (isPlayer) {
        const path = findPath(this.map, this.player.tile, [place.x, place.y]);
        const travel = path ? Math.ceil(path.length / WALK_TILES_PER_GAME_MINUTE) : 90;
        due = Math.max(due, now + Math.max(90, travel + 30));
      }

      const intention: Intention = {
        id: crypto.randomUUID(),
        residentId: raw.id,
        kind: value.kind as IntentionKind,
        targetId: isPlayer ? "player" : target!.state.id,
        place: place.id,
        dueGameMinutes: due,
        createdGameMinutes: now,
        status: "pending",
        line: cleanLine.slice(0, 160),
        private: value.kind === "confide",
      };
      this.life.intentions.push(intention);
      if (this.life.intentions.length > 40) {
        this.life.intentions.splice(0, this.life.intentions.length - 40);
      }

      if (isPlayer) {
        if (now - this.life.lastPlayerInviteAt < 360) return;
        const met = resident.state.memories.some(memory => memory.tags.includes("player-exchange"));
        if ((this.life.affection[raw.id] ?? 0) <= 0 && (this.trust.get(raw.id) ?? 0) <= 0 && !met) return;
        if (this.life.invitations.some(i => i.residentId === raw.id &&
          (i.status === "pending" || i.status === "accepted"))) return;
        if (this.commitments.some(c => c.residentId === raw.id && c.status !== "broken" &&
          Math.abs(c.dueGameMinutes - now) < 240)) return;
        this.life.lastPlayerInviteAt = now;
        const invitation: Invitation = {
          id: crypto.randomUUID(),
          residentId: raw.id,
          place: place.id,
          dueGameMinutes: due,
          line: intention.line,
          status: "pending",
          createdGameMinutes: now,
          delivery: chebyshev(this.player.tile, resident.tile) <= 9 ? "spoken" : "note",
          intentionId: intention.id,
        };
        this.life.invitations.push(invitation);
        if (this.life.invitations.length > 20) {
          this.life.invitations.splice(0, this.life.invitations.length - 20);
        }
        this.deliverInvitation(invitation);
      }
    } catch (error) {
      console.error(`Intention failed for ${raw.id}:`, (error as Error).message);
    } finally {
      this.pendingIntentions--;
    }
  }

  private deliverInvitation(invitation: Invitation, remind = false): void {
    const raw = this.roster.get(invitation.residentId);
    const resident = this.world.residents.get(invitation.residentId);
    const place = this.map.locations.find(location => location.id === invitation.place);
    if (!raw || !resident || !place) return;
    const time = formatClock(snapshotFromGameMinutes(invitation.dueGameMinutes));
    if (!remind) {
      if (invitation.delivery === "spoken") {
        this.broadcast({
          kind: "dialogue",
          speakerId: raw.id,
          speakerName: raw.name,
          text: `${invitation.line} ${place.label}, ${time}?`,
        });
      } else {
        this.notice(`A note from ${raw.name}: “${invitation.line}” — ${place.label}, ${time}.`);
      }
      this.life.lately[raw.id] = `Invited you to ${place.label} at ${time}.`;
      this.addJournal({
        kind: "note",
        text: `${raw.name} invited you to ${place.label}. “${invitation.line}”`,
      });
    }
    this.broadcast({
      kind: "invitation",
      invitation: {
        id: invitation.id,
        residentId: raw.id,
        residentName: raw.name,
        place: place.id,
        placeLabel: place.label,
        time,
        dueGameMinutes: invitation.dueGameMinutes,
        line: invitation.line,
        status: invitation.status,
        delivery: invitation.delivery,
      },
    });
  }

  private updateIntentions(): void {
    const now = this.world.clock.currentGameMinutes;
    for (const intention of this.life.intentions) {
      if (intention.targetId === "player") {
        const invitation = this.life.invitations.find(entry => entry.intentionId === intention.id);
        if (invitation && invitation.status !== "pending") {
          if (intention.status === "pending") {
            intention.status = invitation.status === "declined" ? "declined" : "done";
            intention.outcome = invitation.status;
          }
          continue;
        }
        if (intention.status === "pending" && now > intention.dueGameMinutes + 30) {
          intention.status = "expired";
          this.remember(intention.residentId,
            `I asked ${this.player.name} to meet me at ${this.locationLabel(intention.place)}. They never answered.`,
            "appointment");
        }
        continue;
      }
      if (intention.status !== "pending") continue;
      const actor = this.world.residents.get(intention.residentId);
      const target = this.world.residents.get(intention.targetId);
      const place = findLocation(this.map, intention.place);
      if (!actor || !target || !place) {
        intention.status = "expired";
        continue;
      }
      if (now > intention.dueGameMinutes + 45) {
        this.expireIntention(intention, actor, target, place);
        continue;
      }
      if (now < intention.dueGameMinutes - 180) continue;
      if (this.commitments.some(c => c.residentId === actor.state.id && c.status !== "broken" &&
        Math.abs(c.dueGameMinutes - now) < 120)) continue;
      if (this.commitments.some(c => c.residentId === target.state.id && c.status !== "broken" &&
        Math.abs(c.dueGameMinutes - now) < 120)) continue;
      if (actor.state.status === "sleeping" || target.state.status === "sleeping") continue;
      const atPlace = (resident: ResidentRuntime) =>
        !resident.move && chebyshev(resident.tile, [place.x, place.y]) <= 3;
      if (!atPlace(actor) && !actor.move) {
        if (startWalk(this.world, actor, intention.place)) {
          actor.appointmentUntil = intention.dueGameMinutes + 45;
        }
      }
      if (!atPlace(target) && !target.move) {
        if (startWalk(this.world, target, intention.place)) {
          target.appointmentUntil = intention.dueGameMinutes + 45;
        }
      }
      if (!atPlace(actor) || !atPlace(target) ||
          actor.state.status !== "idle" || target.state.status !== "idle") continue;
      if (now < intention.dueGameMinutes - 15) continue;
      if (this.pendingResolutions >= 2) continue;
      intention.status = "resolving";
      this.pendingResolutions++;
      void this.resolveIntention(intention, actor, target, place, now).finally(() => {
        this.pendingResolutions--;
      });
    }

    for (const invitation of this.life.invitations) {
      if (invitation.status === "pending") {
        const place = findLocation(this.map, invitation.place);
        if (place) {
          const path = findPath(this.map, this.player.tile, [place.x, place.y]);
          const travel = path ? Math.ceil(path.length / WALK_TILES_PER_GAME_MINUTE) : 90;
          if (invitation.dueGameMinutes - now < travel + 25) {
            invitation.dueGameMinutes = now + travel + 35;
            this.life.lately[invitation.residentId] =
              `Invited you to ${place.label} at ${formatClock(snapshotFromGameMinutes(invitation.dueGameMinutes))}.`;
            this.deliverInvitation(invitation, true);
          }
        }
      }
      if (invitation.status === "pending" && now > invitation.dueGameMinutes) {
        invitation.status = "missed";
        this.remember(invitation.residentId,
          `I invited ${this.player.name} to ${this.locationLabel(invitation.place)}. They never answered.`,
          "appointment");
      }
    }
    if (this.life.townNotes.length > 60) {
      this.life.townNotes.splice(0, this.life.townNotes.length - 60);
    }
  }

  private hasSpokenWith(id: string): boolean {
    return this.world.residents.get(id)?.state.memories.some(memory =>
      memory.tags.includes("player-exchange")) ?? false;
  }

  private async resolveIntention(
    intention: Intention,
    actor: ResidentRuntime,
    target: ResidentRuntime,
    place: { id: string; label: string; x: number; y: number },
    now: number,
  ): Promise<void> {
    const actorRaw = this.roster.get(actor.state.id);
    const targetRaw = this.roster.get(target.state.id);
    const actorAgent = this.agents.get(actor.state.id);
    const targetAgent = this.agents.get(target.state.id);
    if (!actorRaw || !targetRaw) {
      intention.status = "expired";
      return;
    }
    const stillHere = () =>
      !actor.move && !target.move &&
      chebyshev(actor.tile, [place.x, place.y]) <= 4 &&
      chebyshev(target.tile, [place.x, place.y]) <= 4 &&
      actor.state.status === "idle" && target.state.status === "idle";
    const judgment = targetAgent
      ? await targetAgent.judge(actor.state.id, intention.kind, intention.line)
      : {
          accept: (this.relationships.get(target.state.id)?.get(actor.state.id) ?? 0) >= 0.25,
          reply: "All right. I can do that.",
          end: false,
        };
    if (!stillHere()) {
      intention.status = "pending";
      return;
    }
    const reply = judgment.reply.trim() || (judgment.accept ? "All right." : "Not today.");
    this.speakTo(actor, target, intention.line);
    this.speakTo(target, actor, reply);
    const history = [
      { speakerId: actor.state.id, speakerName: actorRaw.name, text: intention.line },
      { speakerId: target.state.id, speakerName: targetRaw.name, text: reply },
    ];
    if (actorAgent && !judgment.end) {
      const follow = await actorAgent.speak(history);
      if (follow.line && stillHere()) {
        this.speakTo(actor, target, follow.line);
        history.push({ speakerId: actor.state.id, speakerName: actorRaw.name, text: follow.line });
      }
    }
    const transcript = history.map((turn) => `${turn.speakerName}: “${turn.text}”`).join(" ");
    if (judgment.accept) {
      intention.status = "done";
      intention.outcome = "accepted";
      const delta = 0.06 + hash01(intention.id + ":bond") * 0.06;
      this.adjustRelationship(actor.state.id, target.state.id, {
        trust: delta, affection: delta * 0.5, familiarity: delta,
      });
      this.adjustRelationship(target.state.id, actor.state.id, {
        trust: delta, affection: delta * 0.5, familiarity: delta,
      });
      const actorNeed = this.needs.get(actor.state.id)!;
      const targetNeed = this.needs.get(target.state.id)!;
      actorNeed.social = Math.min(100, actorNeed.social + 16);
      targetNeed.social = Math.min(100, targetNeed.social + 12);
      this.remember(actor.state.id, transcript, "relationship", {
        importance: 7, kind: "conversation", participants: [target.state.id],
      });
      this.remember(target.state.id, transcript, "relationship", {
        importance: 7, kind: "conversation", participants: [actor.state.id],
      });
      if (intention.kind === "confide") {
        this.hear(actor.state.id, target.state.id, intention.line, true);
      }
      const note: TownNote = {
        id: crypto.randomUUID(),
        at: now,
        text: `${actorRaw.name} and ${targetRaw.name} met at ${place.label}.`,
        radio: "",
        place: place.id,
        participants: [actor.state.id, target.state.id],
        private: intention.kind === "confide",
      };
      this.life.townNotes.push(note);
      const near = chebyshev(this.player.tile, [place.x, place.y]) <= 12;
      if (near && !note.private) {
        this.addJournal({ kind: "testimony", speakerId: actor.state.id, text: transcript });
      }
    } else {
      intention.status = "declined";
      intention.outcome = "declined";
      this.adjustRelationship(target.state.id, actor.state.id, {
        trust: -0.03, resentment: 0.02,
      });
      this.remember(actor.state.id, transcript, "relationship", {
        importance: 6, kind: "conversation", participants: [target.state.id],
      });
      this.remember(target.state.id, transcript, "relationship", {
        importance: 6, kind: "conversation", participants: [actor.state.id],
      });
    }
  }

  private expireIntention(
    intention: Intention,
    actor: ResidentRuntime,
    target: ResidentRuntime,
    place: { label: string },
  ): void {
    intention.status = "expired";
    intention.outcome = "expired";
    const actorRaw = this.roster.get(actor.state.id);
    const targetRaw = this.roster.get(target.state.id);
    if (!actorRaw || !targetRaw) return;
    const ties = this.relationships.get(target.state.id)!;
    ties.set(actor.state.id, Math.max(-1, (ties.get(actor.state.id) ?? 0) - 0.05));
    this.remember(actor.state.id,
      `I waited at ${place.label} for ${targetRaw.name}. They never came.`, "relationship");
    this.remember(target.state.id,
      `I stood ${actorRaw.name} up at ${place.label}. I should make it right.`, "relationship");
  }

  /** Keep a spoken time ("after six", "tonight") and the card in agreement. */
  private spokenDue(line: string, now: number): number | undefined {
    const text = line.toLowerCase();
    const words: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
      seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    };
    const match = text.match(/\b(?:at|after|around|by|before)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?::(\d{2}))?\s*(am|pm)?\b/);
    let hour: number | undefined;
    let minute = 0;
    if (match) {
      hour = words[match[1]!] ?? Number(match[1]);
      minute = Number(match[2] ?? 0);
      if (match[3]) hour = hour % 12 + (match[3] === "pm" ? 12 : 0);
      else if (hour <= 7) hour += 12;
    } else if (/\btonight|this evening\b/.test(text)) {
      hour = 19;
    } else if (/\bthis afternoon\b/.test(text)) {
      hour = 15;
    } else if (/\btomorrow\b/.test(text)) {
      const dayStart = Math.floor(now / 1440) * 1440;
      return dayStart + 1440 + 11 * 60;
    } else {
      return undefined;
    }
    if (hour === undefined || hour > 23 || minute > 59) return undefined;
    const dayStart = Math.floor(now / 1440) * 1440;
    let due = dayStart + hour * 60 + minute;
    if (due <= now + 30) due += 1440;
    return due;
  }

  private lastSearchMinute = -1;

  private advanceCase(): void {
    const {gameMinutes: now, day, hour} = this.world.clock.snapshot();
    if (this.lastSearchMinute === now) return;
    this.lastSearchMinute = now;
    this.updateCircumstances(now);
    const search = this.life.search;
    if (search.stage === "reported" || now < search.next) return;
    const evidence = this.life.accounts.filter(a => a.source === "player" && a.listener === "dana-whitlock" &&
      a.clueId && this.discovered.has(a.clueId));
    const lead = evidence.length > 0;
    const trailLead = evidence.some(a => a.clueId === "trail-boot-prints");
    const conclusion = this.conclusions.at(-1);
    if (search.stage === "quiet") {
      if (!lead && (day < 1 || hour < 9 || hour > 17)) return;
      if (conclusion === "sheriff-closes-the-file" && !lead) return;
      if (conclusion === "he-left-town" && !lead && day < 4) return;
      search.stage = trailLead ? "trail" : "statement";
    }
    const stage = search.stage;
    const witness = stage === "statement";
    const id = witness ? "james-reed" : "dana-whitlock";
    const actor = this.world.residents.get(id)!;
    const raw = this.roster.get(id)!;
    if (this.busy.has(id) || this.commitments.some(c => c.residentId === id &&
      c.status !== "broken" && Math.abs(c.dueGameMinutes - now) < 100)) return;
    const place = stage === "trail" ? "north-trail" : stage === "shaft" ? "mine" : "sheriff-office";
    const target = findLocation(this.map, place)!;
    const purpose = {
      statement: "Leave a signed account of Wednesday at the sheriff’s office.",
      file: "Check the statement box for reports on Arthur.",
      trail: "Check the north trail for tracks before the rain returns.",
      shaft: "Follow the boot prints to the old workings.",
      return: "Bring the recovery report back to the office.",
    }[stage];
    if (actor.move?.targetLocationId === place) return;
    if (actor.atLocationId !== place || chebyshev(actor.tile, [target.x,target.y]) > 3 || actor.move) {
      if (actor.state.status === "sleeping" || (actor.appointmentUntil ?? 0) > now) return;
      if (startWalk(this.world, actor, place)) {
        actor.state.plan = [{kind:"update_plan",steps:[purpose]}];
        actor.appointmentUntil = now + Math.ceil(actor.move!.path.length / (WALK_TILES_PER_GAME_MINUTE*actor.pace)) + 15;
      }
      return;
    }
    const learn = (...facts: string[]) => {
      for (const fact of facts) if (!raw.knowledge.includes(fact)) raw.knowledge.push(fact);
    };
    let text: string;
    let delay = 30;
    switch (stage) {
      case "statement":
        if (!raw.knowledge.includes("james-wednesday-sighting")) return;
        text = "I left Dana a signed statement. I saw Arthur on Wednesday, whatever Eleanor says.";
        search.stage = "file";
        delay = 90;
        break;
      case "file":
        text = "James Reed signed a statement placing Arthur by the pier on Wednesday. I need to check the trail.";
        this.hear("james-reed", id, "I saw Arthur by the pier on Wednesday evening.", true);
        search.stage = "trail";
        delay = 180;
        break;
      case "trail":
        learn("trail-boot-prints");
        text = "Boot prints lead past the waterfall toward the mine. I marked the last clear print with flagging.";
        search.stage = "shaft";
        delay = 90;
        break;
      case "shaft":
        learn("mine-strongbox","arthur-body");
        text = "I found Arthur and a strongbox below the third beam. The timber gave way. There was no sign of a struggle.";
        search.stage = "return";
        delay = 45;
        break;
      case "return":
        text = "I filed my report. Arthur Bell died in a fall at the mine. His papers are at the sheriff’s office.";
        search.stage = "reported";
        this.worldEvents.push("Dana Whitlock has filed a recovery report. The public copy is at the sheriff’s office.");
        this.remember("rosalind-pike", "Dana phoned in a correction: Arthur died in a fall at the mine. His papers are at the sheriff’s office.", "bulletin");
        this.broadcastStats();
        break;
    }
    this.remember(id,text,"search");
    search.history.push({at:now, id, place, text});
    search.next = now + delay;
    actor.appointmentUntil = Math.max(actor.appointmentUntil ?? 0, now + 10);
    actor.state.plan = [{kind:"wait",untilGameMinute:now+10}];
  }

  private broadcastStats(): void {
    this.broadcast({
      kind: "stats",
      inventory: this.life.inventory,
      business: this.life.business,
      day: this.world.clock.snapshot().day,
      season: this.season,
      locationId: this.nearestPlace(this.player.tile),
      relationships: [...this.roster.values()].map(({id, name}) => ({
        ...this.socialOptions(id),
        residentId: id, name, trust: this.trust.get(id) ?? 0,
        affection: this.life.affection[id] ?? 0, dating: this.life.dating.includes(id),
        lately: this.life.lately[id],
      })),
      events: this.calendar(this.world.clock.currentGameMinutes),
      links: this.life.links,
      outcomes: this.life.outcomes,
      contradictions: this.contradictions(),
      caseTitle: this.caseTitle,
      money: Math.round(this.player.money),
      energy: Math.round(this.player.energy),
      hunger: Math.round(this.player.hunger),
      homeLevel: this.player.homeLevel,
      appointments: this.commitments
        .slice(-16)
        .map((commitment) => ({
          id: commitment.id,
          residentName: this.roster.get(commitment.residentId)?.name ?? commitment.residentId,
          place: this.locationLabel(commitment.place),
          time: formatClock(snapshotFromGameMinutes(commitment.dueGameMinutes)),
          status: commitment.status,
        })),
      invitations: this.life.invitations
        .filter(invitation => invitation.status === "pending" || invitation.status === "accepted")
        .slice(-8)
        .map(invitation => ({
          id: invitation.id,
          residentId: invitation.residentId,
          residentName: this.roster.get(invitation.residentId)?.name ?? invitation.residentId,
          place: invitation.place,
          placeLabel: this.locationLabel(invitation.place),
          time: formatClock(snapshotFromGameMinutes(invitation.dueGameMinutes)),
          dueGameMinutes: invitation.dueGameMinutes,
          line: invitation.line,
          status: invitation.status,
          delivery: invitation.delivery,
        })),
    });
  }

  // -------------------------------------------------------------- radio

  private maybeRadio(): void {
    const snapshot = this.world.clock.snapshot();
    const at = this.life.silenceAt;
    if (at && snapshot.gameMinutes >= at) {
      this.life.silenceAt = 0;
      this.publishRadio([{
        id: crypto.randomUUID(), atGameMinutes: at, hour: 1, kind: "music",
        hostId: "rosalind-pike", durationSeconds: 60, sourceClaims: ["returned"],
        transcript: "One minute of silence. Then the soft click of a reel stopping.",
      }]);
    }
    if (![7, 12, 18, 23].includes(snapshot.hour)) return;
    const key = `${snapshot.day}:${snapshot.hour}`;
    if (key === this.lastRadioKey) return;
    this.lastRadioKey = key;
    void this.generateRadio(snapshot).catch((error) => {
      console.error("Radio generation failed:", (error as Error).message);
    });
  }

  private async generateRadio(snapshot: ReturnType<World["clock"]["snapshot"]>): Promise<void> {
    const host = "rosalind-pike";
    const events = this.worldEvents.slice(-2).reverse();
    const segments: RadioSegment[] = [];
    const add = (kind: RadioSegment["kind"], transcript: string, sourceClaims: string[] = []) => {
      segments.push({
        id: crypto.randomUUID(),
        atGameMinutes: snapshot.gameMinutes,
        hour: snapshot.hour,
        kind,
        transcript,
        hostId: host, sourceClaims,
      });
    };

    const weather = [
      snapshot.hour < 12 ? "Low cloud over the ridge. Rain this afternoon." : "Rain on the north road. Leave your boots by the door.",
      "Mist down to the dock. Dry under the trees.",
      "A west wind off the lake. Low cloud all day.",
      snapshot.hour < 18 ? "The barometer at the depot is falling. A storm tonight." : "Storm coming over the ridge. Tie down the skiffs.",
    ][snapshot.day % 4]!;
    const ads = [
      "Ashby Bakery: bread out at four, gone by nine. Do not blame us.",
      "Bellwether Market: credit honored, gossip free.",
      "Rustproof Cafe: the coffee is strong and the pie is honest.",
      "Tallow's Depot: the county bus leaves at nine. It also leaves at nine.",
    ];
    const notices = [
      "The town hall reminds residents that the basement is closed for repairs.",
      "The library is accepting donations of dry paper. Dry, please.",
      "A pair of reading glasses has turned up in the library returns box.",
      "The cemetery gate will be locked at dusk until further notice.",
    ];

    if (this.life.search.stage === "reported" && !this.life.bulletin) {
      this.life.bulletin = true;
      add("news", "Sheriff Whitlock has filed a new report on Arthur Bell. Ask for the public copy at the counter.", ["recovery-report"]);
    }
    const local = this.life.circumstances.at(-1);
    if (local && local.leaves > snapshot.gameMinutes && local.place !== "boarding-house" && snapshot.hour === 12) add("notices", local.description, [`event:${local.at}`]);
    if (snapshot.hour === 7) {
      add("news", `Good morning, Oddhaven. This is Rosalind Pike on ninety-one point seven. It is ${formatClock(snapshot)}, and the town is waking up. ${events[0] ? events[0] : "Quiet night on the lake, and no word from the north road."}`);
      add("weather", `Weather: ${weather}`);
      add("ads", ads[snapshot.day % ads.length]!);
      add("notices", notices[snapshot.day % notices.length]!);
    } else if (snapshot.hour === 12) {
      add("music", "A little midday music for the square, and then the market report.");
      add("ads", ads[(snapshot.day + 1) % ads.length]!);
      add("notices", notices[(snapshot.day + 2) % notices.length]!);
    } else if (snapshot.hour === 18) {
      add("news", `Evening edition. ${events[0] ?? "The square emptied early. The lamps came on without being asked."} `);
      add("weather", `Tonight: ${weather}`);
      add("ads", ads[(snapshot.day + 2) % ads.length]!);
    } else {
      add("paranormal-call", "Late night on ninety-one point seven. A caller says there is a light moving on the north trail again. I told them it is the observatory. They said the observatory does not blink.");
      add("music", "Something slow for the drive home, if you are driving home.");
    }

    if (this.life.search.stage === "quiet" && snapshot.hour === 7 && this.discovered.has("missing-person-report")) {
      add("missing-person", "A correction: the sheriff's office has no missing-person report on file for Arthur Bell. If you believe that is wrong, the counter is open at eight.");
    }

    const towns = [...this.life.townNotes]
      .filter(note => !note.private && note.at <= snapshot.gameMinutes && note.at > this.life.lastTownRadioAt)
      .sort((a, b) => a.at - b.at)
      .slice(-3);
    if (towns.length) {
      const facts = towns.map(town => town.text).join(" ");
      let notice = facts;
      const host = this.agents.get("rosalind-pike");
      if (host) {
        try {
          const system = await host.buildSystem(
            [
              "Write one community notice for Radio Oddhaven, under 35 words, in your voice.",
              "Use only these facts. Do not invent names, causes, or outcomes.",
              facts,
            ].join("\n"),
            facts,
            [],
            { revealSecrets: false },
          );
          const result = await this.provider.complete({
            label: "radio:town-notes",
            system,
            messages: [{ role: "user", content: "Write the notice." }],
            responseSchema: z.object({ line: z.string().min(1).max(400) }),
            maxTokens: 160,
            temperature: 0.8,
            reasoningEffort: "none",
          });
          notice = cleanDialogue(result.value.line);
        } catch (error) {
          console.error("Radio notice failed:", (error as Error).message);
        }
      }
      add("notices", notice);
      const call = await this.buildRadioCall(snapshot);
      if (call) add("news", call.transcript, [call.callerId]);
      this.life.lastTownRadioAt = towns.at(-1)!.at;
      for (const town of towns) {
        if (!this.journal.some(entry => entry.text === town.text)) {
          this.addJournal({ kind: "note", text: town.text });
        }
        for (const id of town.participants) {
          if (this.hasSpokenWith(id)) this.life.lately[id] = town.text;
        }
      }
    }

    this.publishRadio(segments);
  }

  private async buildRadioCall(
    snapshot: ReturnType<World["clock"]["snapshot"]>,
  ): Promise<{ callerId: string; transcript: string } | undefined> {
    const now = this.world.clock.currentGameMinutes;
    if (now - this.life.lastRadioCallAt < 720) return undefined;
    const hostId = "rosalind-pike";
    const candidates = [...this.world.residents.values()]
      .filter((resident) => resident.state.id !== hostId)
      .map((resident) => ({
        resident,
        belief: [...resident.state.beliefs]
          .filter((belief) => belief.secrecy !== "secret")
          .sort((a, b) => b.emotionalWeight - a.emotionalWeight)[0],
      }))
      .filter((entry) => entry.belief && entry.belief.emotionalWeight >= 0.35)
      .sort((a, b) => (b.belief!.emotionalWeight) - (a.belief!.emotionalWeight));
    const note = [...this.life.townNotes].reverse().find((entry) =>
      !entry.private && now - entry.at < 720 && entry.participants.length > 0);
    const noteCaller = note
      ? this.world.residents.get(note.participants[Math.floor(Math.random() * note.participants.length)]!)
      : undefined;
    const pick = candidates[0]?.resident ?? noteCaller;
    if (!pick) return undefined;
    const callerAgent = this.agents.get(pick.state.id);
    const hostAgent = this.agents.get(hostId);
    const callerRaw = this.roster.get(pick.state.id);
    if (!callerAgent || !hostAgent || !callerRaw) return undefined;
    const topic = candidates[0]?.belief?.claim ?? note?.text ?? "the town";
    const callerLine = await callerAgent.speak([], [
      "You are calling Radio Oddhaven. The host is Rosalind Pike.",
      `Something is on your mind: ${topic}.`,
      "Say one or two lines to the host in character. Do not invent facts.",
    ].join(" "));
    if (!callerLine.line) return undefined;
    const hostLine = await hostAgent.speak([{
      speakerId: pick.state.id,
      speakerName: callerRaw.name,
      text: callerLine.line,
    }], "You are live on Radio Oddhaven. Respond to the caller in your own voice, one or two lines.");
    this.life.lastRadioCallAt = now;
    const transcript = `Caller ${callerRaw.name}: “${cleanDialogue(callerLine.line)}” Rosalind: “${cleanDialogue(hostLine.line)}”`;
    this.world.bus.publish({
      type: "radio.call",
      callerId: pick.state.id,
      hostId,
      topic,
      transcript,
    }, snapshot.gameMinutes);
    return { callerId: pick.state.id, transcript };
  }

  private publishRadio(segments: RadioSegment[]): void {
    for (const segment of segments) {
      segment.durationSeconds ??= Math.ceil(segment.transcript.split(/\s+/).length / 2.5);
      segment.sourceClaims ??= [];
      this.world.bus.publish({
        type: "radio.segment", frequency: "91.7", hostId: segment.hostId,
        segmentKind: segment.kind, transcript: segment.transcript, sourceClaims: segment.sourceClaims,
      }, segment.atGameMinutes);
      if (!segment.sourceClaims.length || segment.kind === "music") continue;
      segment.listeners = [];
      for (const [id, actor] of this.world.residents) {
        if (actor.move || actor.state.status !== "idle" || id === segment.hostId) continue;
        const place = actor.atLocationId;
        if (place !== this.roster.get(id)?.homeLocationId && !["cafe","market","depot","radio-station"].includes(place)) continue;
        segment.listeners.push(id);
        this.remember(id, `I heard Rosalind on 91.7 at ${this.locationLabel(place)}: “${segment.transcript}”`, "radio");
      }
    }
    this.radio.push(...segments);
    while (this.radio.length > 60) this.radio.shift();
    for (const client of this.clients) {
      if (client.frequency === "91.7") {
        client.ws.send(JSON.stringify({ kind: "radio", segments }));
      }
    }
  }

  private strangeFrequencySegment(): RadioSegment {
    if (this.life.phoneFound && chebyshev(this.player.tile, [40, 7]) <= 3) {
      const transcript = "Two rings. “Six to dispatch. Owen, I’ve got your boy. He says he’s still up at the phone.” A second voice, much closer: “Dad?”";
      if (!this.life.phoneCall) {
        this.life.phoneCall = true;
        this.addJournal({kind:"note", text:"The call mentions Owen. The depot manager is Owen Tallow. Radio Oddhaven keeps its old night reels."});
        this.addJournal({ kind: "observation", text: "103.9 FM, north clearing. " + transcript });
        this.save();
      }
      return { id: crypto.randomUUID(), atGameMinutes: this.world.clock.currentGameMinutes,
        hour: this.world.clock.snapshot().hour, kind: "paranormal-call", transcript, hostId: "unknown" };
    }
    return {
      id: crypto.randomUUID(),
      atGameMinutes: this.world.clock.currentGameMinutes,
      hour: this.world.clock.snapshot().hour,
      kind: "paranormal-call",
      transcript: "…third beam… third beam… if you are hearing this, the water is in the shaft… do not go down alone…",
      hostId: "unknown",
    };
  }

  // -------------------------------------------------------------- director

  private updateCircumstances(now: number): void {
    const event = this.life.circumstances.at(-1);
    if (!event || now >= event.leaves) return;
    const target = findLocation(this.map,event.place)!;
    for (const [id, actor] of this.world.residents) {
      if (event.witnesses.includes(id) || actor.state.status === "sleeping" ||
          chebyshev(actor.tile,[target.x,target.y]) > 3) continue;
      event.witnesses.push(id);
      this.remember(id,event.description,"local-event");
      this.lastDecision.delete(id);
    }
  }

  private directorView() {
    const mode = this.config.director ?? "limited";
    if (mode === "off") return { mode };
    const connections = [...this.roster.values()].flatMap(({ id, name }) => {
      const affection = this.life.affection[id] ?? 0;
      const meetings = this.commitments.filter(c => c.residentId === id);
      const met = meetings.filter(c => c.status === "fulfilled").length;
      if (affection < 0.35 && !met && !this.life.dating.includes(id)) return [];
      return [{ name, affection, met, dating: this.life.dating.includes(id) }];
    }).sort((a,b) => b.affection - a.affection || b.met - a.met).slice(0, 5);
    const plans = this.commitments.filter(c => c.status === "pending" || c.status === "waiting");
    const shifts = this.life.ledger.filter(entry => entry.reason.startsWith("Shift at "));
    return {
      mode, connections, plans: plans.length, shifts: shifts.length,
      home: this.player.homeLevel, business: this.life.business,
      case: this.caseTitle, outcomes: this.life.outcomes.slice(-3),
      lastEvent: this.life.circumstances.at(-1)?.description,
    };
  }

  private async runDirector(): Promise<void> {
    const snapshot = this.world.clock.snapshot();
    if ((this.config.director ?? "limited") !== "limited" || snapshot.day === this.lastDirectorDay) return;
    this.lastDirectorDay = snapshot.day;
    const options = [
      {place:"library", description:"The library roof sprang a leak. The county records are drying on the reading tables."},
      {place:"pier", description:"A loose plank at the end of the pier has been turned over. Someone carved Wednesday’s tide times into the underside."},
      {place:"depot", description:"The depot is clearing its lost-property shelf. Unclaimed tickets are clipped together by date."},
      {place:"radio-station", description:"A crate of unlabelled night reels turned up behind the transmitter. The station needs help dating them."},
    ];
    if (this.life.archive.includes("depot") && !this.life.visitors.length) {
      options.push({place:"boarding-house",description:"A county surveyor stopped at the boarding house and asked which Bell signed the shoreline tracing. The surveyor left a forwarding address at the observatory."});
    }
    const choices = options.filter(o => o.place !== this.life.circumstances.at(-1)?.place);
    try {
      const result = await this.provider.complete({
        label:"director",
        system:"You direct circumstances in Oddhaven, Oregon, 1988. Pick one available situation by its place id. Favor an overlooked lead. Leave residents and the player free to ignore it. Do not decide the outcome.",
        messages:[{role:"user",content:JSON.stringify({
          day:snapshot.day,case:this.caseTitle, discoveries:[...this.discovered], search:this.life.search.stage,
          decisions:this.conclusions, recent:this.worldEvents.slice(-3), choices,
        })}],
        responseSchema:directorSchema, maxTokens:180, temperature:0.65, reasoningEffort:"none",
      });
      if (this.world.clock.snapshot().day !== snapshot.day) return;
      const chosen = choices.find(o => o.place === result.value.place);
      if (!chosen) return;
      const at = this.world.clock.currentGameMinutes;
      const event = {...chosen,at,leaves:snapshot.day*1440+1440,witnesses:[] as string[]};
      if (chosen.place === "boarding-house") {
        event.leaves = snapshot.day*1440+9*60;
        if (event.leaves <= at) return;
        this.life.visitors.push(event);
      }
      this.life.circumstances.push(event);
      if (this.life.circumstances.length > 30) this.life.circumstances.shift();
      this.updateCircumstances(at);
    } catch (error) {
      console.error("Director failed:",(error as Error).message);
    }
  }

  // -------------------------------------------------------------- scheduler

  private async decide(resident: ResidentRuntime): Promise<void> {
    const raw = this.roster.get(resident.state.id);
    const agent = this.agents.get(resident.state.id);
    if (!raw || !agent) return;
    const origin = resident.atLocationId;
    const requestedAt = this.world.clock.currentGameMinutes;
    this.pendingDecisions++;
    try {
      await agent.ensureDayPlan();
      const action = await agent.decide();
      if (!action) return;
      if (resident.state.status !== "idle" || resident.move || this.busy.has(raw.id) ||
          resident.atLocationId !== origin ||
          this.world.clock.currentGameMinutes - requestedAt > 15) return;
      this.applyResidentAction(resident, action);
    } catch (error) {
      console.error(`Decision failed for ${raw.id}:`, (error as Error).message);
    } finally {
      this.pendingDecisions--;
    }
  }

  private applyResidentAction(resident: ResidentRuntime, action: z.infer<typeof npcActionSchema>): void {
    const now = this.world.clock.currentGameMinutes;
    resident.state.plan = [action];
    if (action.kind === "wait") {
      this.lastDecision.set(resident.state.id, Math.min(now + 180, action.untilGameMinute ?? now + (action.durationMinutes ?? 40)) - 40);
      return;
    }
    if (action.kind === "recall") {
      const memory = resident.state.memories.find(m => m.summary.toLowerCase().includes(action.query.toLowerCase()));
      if (memory) this.remember(resident.state.id, memory.summary, "recall");
      return;
    }
    if (action.kind === "observe" || action.kind === "interact") {
      const others = [...this.world.residents.values()].filter(r => r !== resident && chebyshev(r.tile, resident.tile) <= 3);
      const peer = action.kind === "interact" && others.find(r => r.state.id === action.target || r.state.name === action.target);
      if (peer && action.action && peer.state.status === "idle" && /[?!.]$/.test(action.action)) {
        this.speakTo(resident, peer, action.action);
        this.scheduler.wake(peer.state.id, {
          kind: "utterance",
          speakerId: resident.state.id,
          text: action.action,
        }, 2);
      }
      else if (others.length) this.remember(resident.state.id, `At ${this.locationLabel(resident.atLocationId)} with ${others.map(r => r.state.name).join(", ")}.`, "observation");
      return;
    }
    if (action.kind === "approach" && action.target) {
      const other = [...this.world.residents.values()].find((candidate) =>
        candidate.state.id === action.target ||
        this.roster.get(candidate.state.id)?.name.toLowerCase() === action.target!.toLowerCase());
      if (other) {
        if (startWalk(this.world, resident, other.atLocationId)) resident.appointmentUntil = now + 45;
        else this.world.bus.publish({ type: "action.failed", residentId: resident.state.id, action: "approach", reason: "no path" }, now);
      } else {
        this.world.bus.publish({ type: "action.failed", residentId: resident.state.id, action: "approach", reason: "unknown person" }, now);
      }
      return;
    }
    if (action.kind === "move_to" && action.destination) {
      const target = this.map.locations.find((location) =>
        location.id === action.destination || location.label.toLowerCase() === action.destination!.toLowerCase(),
      );
      if (!target) {
        this.world.bus.publish({ type: "action.failed", residentId: resident.state.id, action: "move_to", reason: "unknown place" }, now);
        return;
      }
      if (startWalk(this.world, resident, target.id)) resident.appointmentUntil = now + 45;
      else this.world.bus.publish({ type: "action.failed", residentId: resident.state.id, action: "move_to", reason: "no path" }, now);
      return;
    }
    if (action.kind === "talk_to" && action.target) {
      const other = [...this.world.residents.values()].find((candidate) =>
        candidate.state.id === action.target ||
        this.roster.get(candidate.state.id)?.name.toLowerCase() === action.target!.toLowerCase(),
      );
      if (other && chebyshev(other.tile, resident.tile) <= 4) {
        this.speakTo(resident, other, action.message);
        this.scheduler.wake(other.state.id, {
          kind: "utterance",
          speakerId: resident.state.id,
          text: action.message,
        }, 2);
      } else if (other) {
        if (startWalk(this.world, resident, other.atLocationId)) resident.appointmentUntil = now + 45;
      } else {
        this.world.bus.publish({ type: "action.failed", residentId: resident.state.id, action: "talk_to", reason: "unknown person" }, now);
      }
      return;
    }
    if (action.kind === "inspect" && action.target) {
      this.remember(resident.state.id, `Looked closely at ${action.target}.`, "observation", {
        importance: 3,
        kind: "observation",
      });
    }
  }

  private conversationIdFor(a: string, b: string): string {
    const key = [a, b].sort().join("|");
    const now = this.world.clock.currentGameMinutes;
    const existing = this.conversations.get(key);
    if (existing && now - existing.lastAt <= 5) {
      existing.lastAt = now;
      return existing.id;
    }
    const id = crypto.randomUUID();
    this.conversations.set(key, { id, lastAt: now });
    this.world.bus.publish({
      type: "conversation.started",
      conversationId: id,
      participantIds: [a, b],
      locationId: this.world.residents.get(a)?.atLocationId ?? "",
    }, now);
    return id;
  }

  private speakTo(speaker: ResidentRuntime, listener: ResidentRuntime, text: string): void {
    text = cleanDialogue(text);
    if (!text) return;
    const speakerRaw = this.roster.get(speaker.state.id);
    const listenerRaw = this.roster.get(listener.state.id);
    if (!speakerRaw || !listenerRaw || speaker === listener || chebyshev(speaker.tile, listener.tile) > 4 ||
        speaker.state.status !== "idle" || listener.state.status !== "idle") return;
    this.adjustRelationship(listenerRaw.id, speakerRaw.id, {
      trust: 0.03,
      familiarity: 0.03,
    });
    this.adjustRelationship(speakerRaw.id, listenerRaw.id, { familiarity: 0.02 });
    for (const id of [speakerRaw.id, listenerRaw.id]) {
      const need = this.needs.get(id)!;
      need.social = Math.min(100, need.social + 12);
    }
    this.remember(listenerRaw.id, `${speakerRaw.name} said: ${text.slice(0, 160)}`, "conversation");
    speaker.facing = facingBetween(speaker.tile, listener.tile);
    listener.facing = facingBetween(listener.tile, speaker.tile);
    const line = text.length > 160 ? text.slice(0, 157) + "..." : text;
    const conversationId = this.conversationIdFor(speakerRaw.id, listenerRaw.id);
    this.world.bus.publish(
      { type: "conversation.utterance", conversationId, speakerId: speakerRaw.id, text: line },
      this.world.clock.currentGameMinutes,
    );
    const message = JSON.stringify({
      kind: "dialogue",
      speakerId: speaker.state.id,
      speakerName: speakerRaw.name,
      text: line,
    });
    for (const client of this.clients) {
      if (chebyshev(this.player.tile, speaker.tile) <= 9) client.ws.send(message);
    }
    this.remember(speakerRaw.id,`Told ${listenerRaw.name}: “${line}”`, "conversation");
  }

  private async runConversation(
    a: ResidentRuntime,
    b: ResidentRuntime,
    opener: string,
    maxTurns = 4,
  ): Promise<void> {
    const agentA = this.agents.get(a.state.id);
    const agentB = this.agents.get(b.state.id);
    const rawA = this.roster.get(a.state.id);
    const rawB = this.roster.get(b.state.id);
    if (!agentA || !agentB || !rawA || !rawB) return;
    this.speakTo(a, b, opener);
    const history: Array<{ speakerId: string; speakerName: string; text: string }> = [
      { speakerId: a.state.id, speakerName: rawA.name, text: opener },
    ];
    let speaker = b;
    let listener = a;
    let agent = agentB;
    for (let turn = 0; turn < maxTurns; turn++) {
      if (speaker.state.status !== "idle" || listener.state.status !== "idle" || this.busy.size) break;
      const reply = await agent.speak(history);
      if (!reply.line) break;
      this.speakTo(speaker, listener, reply.line);
      history.push({
        speakerId: speaker.state.id,
        speakerName: this.roster.get(speaker.state.id)?.name ?? speaker.state.name,
        text: reply.line,
      });
      if (reply.end) break;
      const nextSpeaker = listener;
      listener = speaker;
      speaker = nextSpeaker;
      agent = agent === agentA ? agentB : agentA;
    }
  }

  // -------------------------------------------------------------- helpers

  private maybeReminders(): void {
    const now = this.world.clock.currentGameMinutes;
    for (const reminder of this.reminders) {
      if (reminder.fired || reminder.dueGameMinutes > now) continue;
      reminder.fired = true;
      this.notice(`Reminder: ${reminder.note}`);
    }
  }

  private addJournal(entry: Omit<JournalEntry, "id" | "atGameMinutes">): void {
    const full: JournalEntry = {
      id: crypto.randomUUID(),
      atGameMinutes: this.world.clock.currentGameMinutes,
      ...entry,
    };
    this.journal.push(full);
    if (this.journal.length > 300) {
      const pinned = new Set(this.life.links.flatMap(link => [link.entryId, link.otherId]));
      const oldest = this.journal.findIndex(j => !j.clueId && !pinned.has(j.id) && j.kind === "testimony");
      if (oldest >= 0) this.journal.splice(oldest, 1);
    }
    this.broadcast({ kind: "journal", entries: [full] });
  }

  private notice(text: string): void {
    this.broadcast({ kind: "notice", text });
  }

  private broadcast(message: unknown): void {
    const raw = JSON.stringify(message);
    for (const client of this.clients) client.ws.send(raw);
  }

  private sendError(ws: ServerWebSocket<unknown>, message: string): void {
    ws.send(JSON.stringify({ kind: "error", message }));
  }

  private clientFor(ws: ServerWebSocket<unknown>): Client | undefined {
    for (const client of this.clients) if (client.ws === ws) return client;
    return undefined;
  }

  private nearestPlace(tile: [number, number]): string {
    let best: { id: string; distance: number } | undefined;
    for (const location of this.map.locations) {
      const distance = chebyshev(tile, [location.x, location.y]);
      if (distance <= 3 && (!best || distance < best.distance)) best = { id: location.id, distance };
    }
    return best?.id ?? "";
  }

  private locationLabel(locationId: string): string {
    return this.map.locations.find((location) => location.id === locationId)?.label ?? locationId;
  }

  private computeMapSignature(): string {
    const ids = this.map.locations.map((location) => location.id).sort().join(",");
    const raw = `${this.map.width}x${this.map.height}:${ids}`;
    let hash = 2166136261;
    for (let index = 0; index < raw.length; index++) {
      hash ^= raw.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  }

  private safeTile(tile: [number, number] | undefined, fallback: [number, number]): [number, number] {
    if (!tile) return fallback;
    return nearestWalkableTile(this.map, tile[0], tile[1]) ?? fallback;
  }

  private hasLocation(id: string | undefined): boolean {
    return Boolean(id) && this.map.locations.some((location) => location.id === id);
  }

  private homeTile(residentId: string): [number, number] {
    const raw = this.roster.get(residentId);
    const home = raw ? findLocation(this.map, raw.homeLocationId) : undefined;
    return home ? nearestWalkableTile(this.map, home.x, home.y) ?? this.spawnTile : this.spawnTile;
  }

  save(): void {
    this.store.saveSnapshot(this.world.clock.currentGameMinutes, JSON.stringify({
      version: 1,
      life: this.life,
      cooldowns: [...this.actionCooldowns],
      needs: [...this.needs],
      ties: [...this.relationships].map(([id, links]) => [id, [...links]]),
      mapSignature: this.mapSignatureValue,
      clock: this.world.clock.currentGameMinutes,
      player: {
        name: this.player.name,
        tile: this.player.tile,
        atLocationId: this.player.atLocationId,
        money: this.player.money,
        energy: this.player.energy,
        hunger: this.player.hunger,
        homeLevel: this.player.homeLevel,
      },
      commitments: this.commitments,
      lastStatsDecayMinute: this.lastStatsDecayMinute,
      journal: this.journal,
      radio: this.radio,
      discovered: [...this.discovered],
      marks: [...this.marks.entries()],
      reminders: this.reminders,
      worldEvents: this.worldEvents,
      trust: [...this.trust.entries()],
      conclusions: this.conclusions,
      letterSent: this.letterSent,
      lastRadioKey: this.lastRadioKey,
      lastDirectorDay: this.lastDirectorDay,
      residents: [...this.world.residents.values()].map((resident) => ({
        id: resident.state.id,
        tile: resident.tile,
        atLocationId: resident.atLocationId,
        status: resident.state.status,
        move: resident.move,
        appointmentUntil: resident.appointmentUntil,
        plan: resident.state.plan,
        memories: resident.state.memories,
      })),
      knowledge: [...this.roster.values()].map((resident) => ({
        id: resident.id,
        knowledge: resident.knowledge,
      })),
    }));
  }

  private restore(): void {
    const snapshot = this.store.latestSnapshot();
    if (!snapshot) return;
    try {
      const data = JSON.parse(snapshot.data) as {
        version?: number;
        life?: ReturnType<typeof newLife>;
        cooldowns?: [string, number][];
        needs?: [string, ResidentNeeds][];
        ties?: [string, [string, number][]][];
        clock?: number;
        player?: {
          name?: string;
          tile?: [number, number];
          atLocationId?: string;
          money?: number;
          energy?: number;
          hunger?: number;
          homeLevel?: number;
        };
        commitments?: Commitment[];
        lastStatsDecayMinute?: number;
        journal?: JournalEntry[];
        radio?: RadioSegment[];
        discovered?: string[];
        marks?: Array<[string, string]>;
        reminders?: Reminder[];
        worldEvents?: string[];
        trust?: Array<[string, number]>;
        conclusions?: string[];
        letterSent?: boolean;
        lastRadioKey?: string;
        lastDirectorDay?: number;
        mapSignature?: string;
        residents?: Array<{ move?: MoveState; appointmentUntil?: number; plan?: ResidentRuntime["state"]["plan"]; id: string; tile: [number, number]; atLocationId: string; status: ResidentRuntime["state"]["status"]; memories: ResidentRuntime["state"]["memories"] }>;
        knowledge?: Array<{ id: string; knowledge: string[] }>;
      };
      if (data.version !== 1) return;
      if (data.life) this.life = { ...newLife(), ...data.life };
      for (const [id, value] of data.cooldowns ?? []) this.actionCooldowns.set(id, value);
      for (const [id, value] of data.needs ?? []) this.needs.set(id, value);
      for (const [id, value] of data.ties ?? []) this.relationships.set(id, new Map(value));
      const mapChanged = Boolean(data.mapSignature) && data.mapSignature !== this.mapSignatureValue;
      if (typeof data.clock === "number") this.world.clock.setGameMinutes(data.clock);
      if (data.player?.name) this.player.name = data.player.name;
      if (typeof data.player?.money === "number") this.player.money = data.player.money;
      if (typeof data.player?.energy === "number") this.player.energy = data.player.energy;
      if (typeof data.player?.hunger === "number") this.player.hunger = data.player.hunger;
      if (typeof data.player?.homeLevel === "number") this.player.homeLevel = data.player.homeLevel;
      if (data.commitments) this.commitments.push(...data.commitments);
      for (const meeting of this.commitments) {
        if (meeting.status !== "fulfilled" || !meeting.invitationId) continue;
        const invitation = this.life.invitations.find(entry => entry.id === meeting.invitationId);
        if (invitation?.status === "kept") {
          const current = this.life.lately[meeting.residentId];
          if (!current || current.startsWith("You agreed to meet")) {
            this.life.lately[meeting.residentId] =
              `You met ${this.roster.get(meeting.residentId)?.name ?? meeting.residentId} at ${this.locationLabel(meeting.place)}.`;
          }
        }
      }
      if (typeof data.lastStatsDecayMinute === "number") this.lastStatsDecayMinute = data.lastStatsDecayMinute;

      if (mapChanged) {
        // The town was recomposed: keep narrative state, re-anchor everyone to
        // authored homes and the spawn point so nobody lands inside a wall.
        this.player.tile = this.spawnTile;
        this.player.atLocationId = "inherited-house";
        this.player.move = undefined;
        for (const [id, resident] of this.world.residents) {
          resident.tile = this.homeTile(id);
          resident.move = undefined;
          resident.state.status = "idle";
          const raw = this.roster.get(id);
          if (raw) {
            resident.atLocationId = raw.homeLocationId;
            resident.state.location = raw.homeLocationId;
          }
        }
      } else {
        const place = data.player?.atLocationId;
        const stale = place && !place.startsWith("tile:") && !this.hasLocation(place);
        this.player.tile = stale ? this.spawnTile : this.safeTile(data.player?.tile, this.spawnTile);
        this.player.atLocationId = this.nearestPlace(this.player.tile);
        this.player.move = undefined;
      }
      if (data.journal) this.journal.push(...data.journal);
      if (data.radio) this.radio.push(...data.radio);
      for (const clueId of data.discovered ?? []) this.discovered.add(clueId);
      for (const [label, location] of data.marks ?? []) this.marks.set(label, location);
      this.reminders.push(...(data.reminders ?? []));
      this.worldEvents.push(...(data.worldEvents ?? []));
      for (const [id, value] of data.trust ?? []) this.trust.set(id, value);
      this.conclusions.push(...(data.conclusions ?? []));
      this.letterSent = data.letterSent ?? false;
      this.lastRadioKey = data.lastRadioKey ?? "";
      this.lastDirectorDay = data.lastDirectorDay ?? -1;
      {
        for (const saved of data.residents ?? []) {
          const resident = this.world.residents.get(saved.id);
          if (!resident) continue;
          resident.state.memories = (saved.memories ?? []).map((memory) => ({
            ...memory,
            salience: memory.salience ?? 0.5,
            tags: memory.tags ?? [],
            importance: memory.importance ?? Math.max(1, Math.min(10, Math.round((memory.salience ?? 0.5) * 10))),
            kind: memory.kind ?? "observation",
            participants: memory.participants ?? [],
            private: memory.private ?? false,
          }));
          if (mapChanged) continue;
          resident.tile = this.hasLocation(saved.atLocationId) ? this.safeTile(saved.tile, this.homeTile(saved.id)) : this.homeTile(saved.id);
          resident.atLocationId = this.hasLocation(saved.atLocationId)
            ? saved.atLocationId
            : this.roster.get(saved.id)?.homeLocationId ?? resident.atLocationId;
          resident.state.location = resident.atLocationId;
          resident.move = saved.move;
          resident.appointmentUntil = saved.appointmentUntil;
          resident.state.plan = saved.plan ?? [];
          resident.state.status = saved.move ? "acting" : saved.status === "sleeping" ? "sleeping" : "idle";
        }
      }
      for (const saved of data.knowledge ?? []) {
        const raw = this.roster.get(saved.id);
        if (raw) raw.knowledge = saved.knowledge;
      }
    } catch (error) {
      console.error("Could not restore snapshot:", (error as Error).message);
    }
  }

  devState(): unknown {
    return {
      clock: formatClock(this.world.clock.snapshot()),
      day: this.world.clock.snapshot().day,
      player: {
        name: this.player.name,
        tile: this.player.tile,
        locationId: this.player.atLocationId,
        money: this.player.money,
        energy: Math.round(this.player.energy),
        hunger: Math.round(this.player.hunger),
        homeLevel: this.player.homeLevel,
      },
      commitments: this.commitments,
      broadcasts: this.radio.slice(-12),
      needs: [...this.needs.entries()],
      accounts: this.life.accounts,
      investigation: this.life.search,
      director: this.directorView(),
      circumstances: this.life.circumstances,
      visitors: this.life.circumstances.filter(e => e.place === "boarding-house"),
      archiveGuard: this.life.archiveGuard,
      metrics: this.provider.metrics,
      decisions: this.provider.history,
      ledger: this.life.ledger,
      outcomes: this.life.outcomes,
      intentions: this.life.intentions.slice(-16),
      identityCount: Object.keys(this.life.identities).length,
      planCount: Object.keys(this.life.agentPlans).length,
      reflectedCount: Object.values(this.life.lastReflection).length,
      sampleIdentity: this.life.identities["nadia-sable"] ?? this.life.identities[Object.keys(this.life.identities)[0] ?? ""] ?? null,
      lastIntention: this.life.lastIntention,
      pendingIntentions: this.pendingIntentions,
      invitations: this.life.invitations.slice(-8),
      townNotes: this.life.townNotes.slice(-12),
      discovered: [...this.discovered],
      worldEvents: this.worldEvents,
      residents: [...this.world.residents.values()].map((resident) => ({
        id: resident.state.id,
        name: this.roster.get(resident.state.id)?.name,
        location: resident.atLocationId,
        status: resident.state.status,
        tile: resident.tile,
        memories: resident.state.memories,
        goals: resident.state.goals,
        plan: resident.state.plan,
        needs: this.needs.get(resident.state.id),
        accounts: this.life.accounts.filter(a => a.listener === resident.state.id).map(a => ({...a, claim: a.text})),
        beliefs: resident.state.beliefs,
        relationships: [...(this.relationships.get(resident.state.id) ?? [])].map(([towards, trust]) => ({towards, trust})).sort((a,b) => b.trust - a.trust),
        knowledge: this.roster.get(resident.state.id)?.knowledge,
        trust: this.trust.get(resident.state.id) ?? 0,
        identity: this.life.identities[resident.state.id] ?? null,
        wallet: this.life.wallets[resident.state.id] ?? 0,
        ledger: this.life.residentLedger.filter((entry) => entry.residentId === resident.state.id).slice(-3),
      })),
    };
  }
}

function hash01(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

function chebyshev(a: [number, number], b: [number, number]): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

function facingBetween(from: [number, number], to: [number, number]): Facing {
  if (to[1] < from[1]) return "north";
  if (to[1] > from[1]) return "south";
  if (to[0] > from[0]) return "east";
  return "west";
}
