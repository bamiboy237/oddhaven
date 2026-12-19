import { z } from "zod";
import { beliefSchema } from "./knowledge.js";
import { npcActionSchema } from "./actions.js";

export const npcStatusSchema = z.enum([
  "idle",
  "thinking",
  "acting",
  "sleeping",
]);
export type NPCStatus = z.infer<typeof npcStatusSchema>;

export const goalSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  priority: z.number().int().min(1).max(10),
  status: z.enum(["active", "achieved", "abandoned"]),
});
export type Goal = z.infer<typeof goalSchema>;

export const relationshipSchema = z.object({
  /** The other resident this relationship points at. Stored per direction. */
  towards: z.string().min(1),
  trust: z.number().min(-1).max(1),
  affection: z.number().min(-1).max(1),
  respect: z.number().min(-1).max(1),
  familiarity: z.number().min(-1).max(1),
  fear: z.number().min(-1).max(1),
  obligation: z.number().min(-1).max(1),
  attraction: z.number().min(-1).max(1),
  resentment: z.number().min(-1).max(1),
});
export type Relationship = z.infer<typeof relationshipSchema>;

export const memorySchema = z.object({
  summary: z.string().min(1),
  atGameMinutes: z.number().int().nonnegative(),
  /** Kept for older saves and for quick UI sorting. */
  salience: z.number().min(0).max(1).default(0.5),
  tags: z.array(z.string()).default([]),
  /** 1 mundane, 10 life-changing. Used by retrieval and reflection. */
  importance: z.number().min(1).max(10).default(5),
  /** Last time this memory was retrieved, for recency decay. */
  lastAccessAt: z.number().int().nonnegative().optional(),
  kind: z.enum(["observation", "conversation", "reflection", "plan", "action", "belief"]).default("observation"),
  /** Resident ids, or "player", involved in the remembered event. */
  participants: z.array(z.string()).default([]),
  private: z.boolean().default(false),
  source: z.string().optional(),
});
export type Memory = z.infer<typeof memorySchema>;

/** Per-resident state as designed in LIVING_WORLD.md. Objective world truth
 * stays in the engine; this state is what the resident subjectively holds. */
export const npcStateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: z.string().min(1),
  personality: z.string().min(1),
  backstory: z.string().min(1),
  householdId: z.string().min(1),
  goals: z.array(goalSchema),
  secrets: z.array(z.string()),
  beliefs: z.array(beliefSchema),
  memories: z.array(memorySchema),
  relationships: z.array(relationshipSchema),
  /** Current location id, e.g. "library". */
  location: z.string().min(1),
  inventory: z.array(z.string()),
  plan: z.array(npcActionSchema).default([]),
  status: npcStatusSchema,
});
export type NPCState = z.infer<typeof npcStateSchema>;

export const householdSchema = z.object({
  id: z.string().min(1),
  /** Resident ids of the members. */
  members: z.array(z.string().min(1)),
  homeLocationId: z.string().min(1),
  /** Shared family history every member grew up inside. */
  sharedHistory: z.string().min(1),
});
export type Household = z.infer<typeof householdSchema>;

export const playerStateSchema = z.object({
  name: z.string().min(1),
  homeLocationId: z.string().min(1),
  money: z.number().int().nonnegative(),
  location: z.string().min(1),
  inventory: z.array(z.string()),
});
export type PlayerState = z.infer<typeof playerStateSchema>;
