import { z } from "zod";

/** Client-to-server WebSocket messages. Slash commands are translated into
 * these structured messages before any dialogue reaches a resident. */

export const clientMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("join"), playerName: z.string().min(1).max(40) }),
  z.object({
    kind: z.literal("say"),
    to: z.string().min(1),
    text: z.string().min(1).max(2000),
  }),
  z.object({ kind: z.literal("pace"), running: z.boolean() }),
  /** Click-to-move: a location id, or "tile:x,y". */
  z.object({ kind: z.literal("move"), destination: z.string().min(1) }),
  z.object({ kind: z.literal("journal"), note: z.string().min(1).max(1000) }),
  z.object({ kind: z.literal("map"), label: z.string().min(1).max(60) }),
  z.object({
    kind: z.literal("watch"),
    remindAt: z.string().regex(/^\d{1,2}:\d{2}$/),
    note: z.string().min(1).max(120),
  }),
  z.object({ kind: z.literal("radio"), frequency: z.string().min(1).max(8) }),
  z.object({ kind: z.literal("inspect"), target: z.string().min(1).max(120) }),
  /** Record a conclusion, or list the conclusions the evidence supports. */
  z.object({ kind: z.literal("conclude"), text: z.string().max(400) }),
  /** End the current exchange without a reply. */
  z.object({ kind: z.literal("leave"), residentId: z.string().min(1) }),
  /** The player has walked up to a resident; let the resident acknowledge them. */
  z.object({ kind: z.literal("greet"), residentId: z.string().min(1) }),
  /** Player life actions: work, fish, rest, buy, renovate, arrange a meeting. */
  z.object({
    kind: z.literal("action"),
    action: z.enum(["work", "fish", "rest", "buy-coffee", "buy-food", "renovate", "meet", "business", "sell", "sleep", "festival", "attend", "gift", "date", "link", "theory", "accept-invite", "decline-invite"]),
    residentId: z.string().optional(),
    place: z.string().optional(),
    time: z.string().optional(),
    entryId: z.string().optional(),
    otherId: z.string().optional(),
    invitationId: z.string().optional(),
    text: z.string().trim().min(1).max(400).optional(),
  }),
  z.object({
    kind: z.literal("present-evidence"),
    to: z.string().min(1),
    entryId: z.string().min(1),
    private: z.boolean(),
  }),
  /** Ask a resident about a specific claim, present an object or accuse. */
  z.object({
    kind: z.literal("confront"),
    to: z.string().min(1),
    claim: z.string().min(1).max(400),
  }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

export const journalEntrySchema = z.object({
  id: z.string(),
  kind: z.enum(["observation", "testimony", "note", "theory"]),
  text: z.string(),
  speakerId: z.string().optional(),
  clueId: z.string().optional(),
  atGameMinutes: z.number().int(),
});
export type JournalEntry = z.infer<typeof journalEntrySchema>;

export const radioSegmentSchema = z.object({
  id: z.string(),
  atGameMinutes: z.number().int(),
  hour: z.number().int(),
  kind: z.enum(["news", "weather", "ads", "music", "notices", "missing-person", "paranormal-call"]),
  transcript: z.string(),
  sourceClaims: z.array(z.string()).optional(),
  listeners: z.array(z.string()).optional(),
  durationSeconds: z.number().optional(),
  hostId: z.string(),
});
export type RadioSegment = z.infer<typeof radioSegmentSchema>;

export const residentMetaSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  appearance: z.number().int().min(0).max(7),
  homeLocationId: z.string(),
  workplaceLocationId: z.string(),
});
export type ResidentMeta = z.infer<typeof residentMetaSchema>;

export const serverMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("welcome"),
    playerId: z.string(),
    playerName: z.string(),
    clock: z.string(),
    gameMinutes: z.number().int(),
    roster: z.array(residentMetaSchema),
    journal: z.array(journalEntrySchema),
    radio: z.array(radioSegmentSchema),
  }),
  z.object({
    kind: z.literal("positions"),
    player: z.object({
      tile: z.tuple([z.number().int(), z.number().int()]),
      nextTile: z.tuple([z.number().int(), z.number().int()]).optional(),
      progress: z.number().optional(),
      running: z.boolean().optional(),
      remainingTiles: z.number().optional(),
      facing: z.enum(["north", "south", "east", "west"]),
    }),
    residents: z.array(
      z.object({
        residentId: z.string(),
        tile: z.tuple([z.number().int(), z.number().int()]),
        nextTile: z.tuple([z.number().int(), z.number().int()]).optional(),
        progress: z.number().optional(),
        facing: z.enum(["north", "south", "east", "west"]),
        status: z.enum(["idle", "thinking", "acting", "sleeping"]),
      }),
    ),
  }),
  z.object({
    kind: z.literal("thinking"),
    residentId: z.string(),
    residentName: z.string(),
  }),
  z.object({
    kind: z.literal("dialogue.start"),
    turnId: z.string(),
    residentId: z.string(),
    residentName: z.string(),
  }),
  z.object({
    kind: z.literal("dialogue.delta"),
    turnId: z.string(),
    residentId: z.string(),
    text: z.string(),
  }),
  z.object({
    kind: z.literal("dialogue.end"),
    turnId: z.string(),
    residentId: z.string(),
    text: z.string(),
  }),
  z.object({
    kind: z.literal("dialogue"),
    speakerId: z.string(),
    speakerName: z.string(),
    text: z.string(),
  }),
  z.object({ kind: z.literal("observation"), text: z.string() }),
  z.object({
    kind: z.literal("conversation.ended"),
    residentId: z.string(),
    reason: z.enum(["dismissed", "walked-away", "unavailable"]),
  }),
  z.object({ kind: z.literal("journal"), entries: z.array(journalEntrySchema) }),
  z.object({ kind: z.literal("radio"), segments: z.array(radioSegmentSchema) }),
  z.object({ kind: z.literal("clock"), clock: z.string(), day: z.number().int() }),
  z.object({
    kind: z.literal("stats"),
    money: z.number(),
    inventory: z.record(z.string(), z.number()),
    business: z.boolean(),
    season: z.string(),
    day: z.number(),
    locationId: z.string(),
    relationships: z.array(z.object({ residentId: z.string(), name: z.string(), trust: z.number(), affection: z.number(), dating: z.boolean(), canGift: z.boolean(), canDate: z.boolean(), dateReason: z.string().optional(), giftReason: z.string().optional(), giftLabel: z.string().optional(), lately: z.string().optional() })),
    events: z.array(z.object({ name: z.string(), place: z.string(), time: z.string(), active: z.boolean() })),
    links: z.array(z.object({ entryId: z.string(), otherId: z.string() })),
    caseTitle: z.string(),
    outcomes: z.array(z.string()),
    contradictions: z.array(z.string()),
    energy: z.number(),
    hunger: z.number(),
    homeLevel: z.number().int(),
    appointments: z.array(z.object({
      id: z.string(),
      residentName: z.string(),
      place: z.string(),
      time: z.string(),
      status: z.string(),
    })),
    invitations: z.array(z.object({
      id: z.string(),
      residentId: z.string(),
      residentName: z.string(),
      place: z.string(),
      placeLabel: z.string(),
      time: z.string(),
      dueGameMinutes: z.number().int(),
      line: z.string(),
      status: z.string(),
      delivery: z.enum(["spoken", "note"]),
    })),
  }),
  z.object({
    kind: z.literal("invitation"),
    invitation: z.object({
      id: z.string(),
      residentId: z.string(),
      residentName: z.string(),
      place: z.string(),
      placeLabel: z.string(),
      time: z.string(),
      dueGameMinutes: z.number().int(),
      line: z.string(),
      status: z.string(),
      delivery: z.enum(["spoken", "note"]),
    }),
  }),
  z.object({ kind: z.literal("notice"), text: z.string() }),
  z.object({ kind: z.literal("error"), message: z.string() }),
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;
