import { z } from "zod";
import { facingSchema } from "./actions.js";

/** Typed world events. Every event is persisted to the event history, which is
 * the replay and provenance record for the whole town. */

export const residentMoved = z.object({
  type: z.literal("resident.moved"),
  residentId: z.string().min(1),
  tile: z.tuple([z.number().int(), z.number().int()]),
  facing: facingSchema,
});

export const residentArrived = z.object({
  type: z.literal("resident.arrived"),
  residentId: z.string().min(1),
  locationId: z.string().min(1),
});

export const conversationStarted = z.object({
  type: z.literal("conversation.started"),
  conversationId: z.string().min(1),
  participantIds: z.array(z.string().min(1)).min(2),
  locationId: z.string().min(1),
});

export const conversationUtterance = z.object({
  type: z.literal("conversation.utterance"),
  conversationId: z.string().min(1),
  speakerId: z.string().min(1),
  text: z.string().min(1),
});

export const conversationEnded = z.object({
  type: z.literal("conversation.ended"),
  conversationId: z.string().min(1),
});

export const observationMade = z.object({
  type: z.literal("observation.made"),
  observerId: z.string().min(1),
  /** The true observation. Retellings are tracked separately in knowledge records. */
  text: z.string().min(1),
  locationId: z.string().min(1),
});

export const beliefUpdated = z.object({
  type: z.literal("belief.updated"),
  residentId: z.string().min(1),
  claim: z.string().min(1),
  confidence: z.number().min(0).max(1),
});

export const commitmentCreated = z.object({
  type: z.literal("commitment.created"),
  commitmentId: z.string().min(1),
  promisorId: z.string().min(1),
  promiseeId: z.string().min(1),
  description: z.string().min(1),
  dueGameMinute: z.number().int().nonnegative().optional(),
});

export const commitmentBroken = z.object({
  type: z.literal("commitment.broken"),
  commitmentId: z.string().min(1),
  reason: z.string().min(1),
});

export const worldEvent = z.object({
  type: z.literal("world.event"),
  description: z.string().min(1),
  source: z.enum(["director", "engine"]),
});

export const directorProposed = z.object({
  type: z.literal("director.proposed"),
  proposal: z.string().min(1),
  status: z.enum(["proposed", "applied", "rejected"]),
});

export const playerApproached = z.object({
  type: z.literal("player.approached"),
  residentId: z.string().min(1),
});

export const playerAddressed = z.object({
  type: z.literal("player.addressed"),
  residentId: z.string().min(1),
  text: z.string().min(1),
});

export const planBlockEnded = z.object({
  type: z.literal("plan.block-ended"),
  residentId: z.string().min(1),
  activity: z.string().min(1),
  locationId: z.string().min(1),
});

export const actionFailed = z.object({
  type: z.literal("action.failed"),
  residentId: z.string().min(1),
  action: z.string().min(1),
  reason: z.string().min(1),
});

export const socialOpportunity = z.object({
  type: z.literal("social.opportunity"),
  residentId: z.string().min(1),
  otherId: z.string().min(1),
  locationId: z.string().min(1),
});

export const commitmentKept = z.object({
  type: z.literal("commitment.kept"),
  commitmentId: z.string().min(1),
});

export const radioCall = z.object({
  type: z.literal("radio.call"),
  callerId: z.string().min(1),
  hostId: z.string().min(1),
  topic: z.string().min(1),
  transcript: z.string().min(1),
});

export const dayTransition = z.object({
  type: z.literal("day.transition"),
  day: z.number().int().nonnegative(),
});

export const radioSegment = z.object({
  type: z.literal("radio.segment"),
  frequency: z.string().min(1),
  hostId: z.string().min(1),
  segmentKind: z.enum([
    "news",
    "weather",
    "ads",
    "music",
    "notices",
    "missing-person",
    "paranormal-call",
  ]),
  transcript: z.string().min(1),
  /** Where the host's material came from, for provenance. */
  sourceClaims: z.array(z.string()).default([]),
});

export const eventPayloadSchema = z.discriminatedUnion("type", [
  residentMoved,
  residentArrived,
  conversationStarted,
  conversationUtterance,
  conversationEnded,
  observationMade,
  beliefUpdated,
  commitmentCreated,
  commitmentBroken,
  worldEvent,
  directorProposed,
  playerApproached,
  playerAddressed,
  planBlockEnded,
  actionFailed,
  socialOpportunity,
  commitmentKept,
  radioCall,
  dayTransition,
  radioSegment,
]);
export type EventPayload = z.infer<typeof eventPayloadSchema>;
export type EventPayloadType = EventPayload["type"];

export const gameEventSchema = z.object({
  eventId: z.string().min(1),
  atGameMinutes: z.number().int().nonnegative(),
  payload: eventPayloadSchema,
});
export type GameEvent = z.infer<typeof gameEventSchema>;
