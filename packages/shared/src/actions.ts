import { z } from "zod";

/** The nine tools an NPC can call. The engine validates every action against
 * current world state and permissions before executing it. */
export const facingSchema = z.enum(["north", "south", "east", "west"]);
export type Facing = z.infer<typeof facingSchema>;

export const moveToAction = z.object({
  kind: z.literal("move_to"),
  /** Location id, e.g. "library" or "pier". */
  destination: z.string().min(1),
});

export const talkToAction = z.object({
  kind: z.literal("talk_to"),
  target: z.string().min(1),
  message: z.string().min(1),
});

export const approachAction = z.object({
  kind: z.literal("approach"),
  /** Resident name or id to walk toward. */
  target: z.string().min(1),
});

export const inspectAction = z.object({
  kind: z.literal("inspect"),
  /** Object, feature or location name. Produces a text observation. */
  target: z.string().min(1),
});

export const interactAction = z.object({
  kind: z.literal("interact"),
  target: z.string().min(1),
  action: z.string().min(1).optional(),
});

export const recallAction = z.object({
  kind: z.literal("recall"),
  query: z.string().min(1),
});

export const waitAction = z.object({
  kind: z.literal("wait"),
  untilGameMinute: z.number().int().nonnegative().optional(),
  durationMinutes: z.number().int().positive().optional(),
});

export const observeAction = z.object({ kind: z.literal("observe") });

export const getMapAction = z.object({ kind: z.literal("get_map") });

export const updatePlanAction = z.object({
  kind: z.literal("update_plan"),
  /** Free-text steps the resident intends to follow. */
  steps: z.array(z.string()),
});

export const npcActionSchema = z.discriminatedUnion("kind", [
  moveToAction,
  approachAction,
  talkToAction,
  inspectAction,
  interactAction,
  recallAction,
  waitAction,
  observeAction,
  getMapAction,
  updatePlanAction,
]);
export type NPCAction = z.infer<typeof npcActionSchema>;
