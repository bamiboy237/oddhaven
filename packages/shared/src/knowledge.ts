import { z } from "zod";

/** The five layers of truth from the design doc. The engine owns the first
 * two; residents only ever hold the last three. */
export const truthLayerSchema = z.enum([
  "physical",
  "historical",
  "knowledge",
  "belief",
  "public",
]);
export type TruthLayer = z.infer<typeof truthLayerSchema>;

/** Where a resident's knowledge came from. Provenance is what lets two people
 * hold contradictory accounts without the engine collapsing them. */
export const provenanceSchema = z.object({
  observedDirectly: z.boolean(),
  /** Event id in the world's event history, when the knowledge came from an event. */
  sourceEventId: z.string().optional(),
  /** Resident id of whoever told them, when the knowledge came second-hand. */
  toldBy: z.string().optional(),
  atGameMinutes: z.number().int().nonnegative(),
});
export type Provenance = z.infer<typeof provenanceSchema>;

export const beliefSchema = z.object({
  claim: z.string().min(1),
  confidence: z.number().min(0).max(1),
  provenance: provenanceSchema,
  secrecy: z.enum(["public", "known-to-some", "secret"]).default("public"),
  emotionalWeight: z.number().min(0).max(1).default(0),
});
export type Belief = z.infer<typeof beliefSchema>;

/** One hop in a rumor chain. The engine keeps the original observation
 * separate from every retelling, so a claim can drift without the truth
 * changing. */
export const retellingSchema = z.object({
  speakerId: z.string().min(1),
  listenerId: z.string().min(1),
  atGameMinutes: z.number().int().nonnegative(),
  /** What the listener actually heard, which can differ from the source. */
  content: z.string().min(1),
  /** Named differences from the account the speaker received. */
  alterations: z.array(z.string()).default([]),
});
export type Retelling = z.infer<typeof retellingSchema>;

/** A piece of information moving through the town. */
export const knowledgeRecordSchema = z.object({
  id: z.string().min(1),
  /** The original observation or fact, never rewritten. */
  originalObservation: z.string().min(1),
  retellings: z.array(retellingSchema).default([]),
  truthLayer: truthLayerSchema,
});
export type KnowledgeRecord = z.infer<typeof knowledgeRecordSchema>;
