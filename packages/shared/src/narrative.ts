import { z } from "zod";

/** Mystery definition with fixed underlying truth, clue dependency graph and
 * resolution conditions. The Director controls circumstances; it never changes
 * this truth. */

export const mysteryTimelineEntrySchema = z.object({
  /** Whole days before the player's arrival. The pre-arrival simulation and
   * authored seeds build up to the arrival day. */
  daysBeforeArrival: z.number().int().nonnegative(),
  what: z.string().min(1),
});

export const clueSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["physical", "testimony", "records"]),
  description: z.string().min(1),
  locationId: z.string().optional(),
  /** Resident who holds or guards this clue, for testimony and records. */
  holderId: z.string().optional(),
  /** How it can be found: inspect, ask, records, search. */
  discoverVia: z.string().min(1),
  /** What the clue establishes once found. */
  reveals: z.string().min(1),
  /** Clue ids that must be known before this clue becomes reachable. */
  requires: z.array(z.string()).default([]),
});
export type Clue = z.infer<typeof clueSchema>;

export const resolutionSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  requires: z.array(z.string()),
  outcome: z.string().min(1),
  /** True only for resolutions matching the fixed truth. */
  isTruth: z.boolean(),
});
export type Resolution = z.infer<typeof resolutionSchema>;

export const misconceptionSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  arisesFrom: z.string().min(1),
});

export const mysterySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  truth: z.object({
    summary: z.string().min(1),
    timeline: z.array(mysteryTimelineEntrySchema),
    involvedPersons: z.array(z.string().min(1)),
  }),
  clues: z.array(clueSchema).min(1),
  resolutions: z.array(resolutionSchema).min(1),
  misconceptions: z.array(misconceptionSchema),
});
export type Mystery = z.infer<typeof mysterySchema>;

/** Structural checks: dependencies exist, the graph is acyclic, every clue is
 * reachable from a zero-dependency start, and at least one resolution matches
 * the fixed truth. Returns a list of problems; empty means valid. */
export function validateMysteryGraph(mystery: Mystery): string[] {
  const problems: string[] = [];
  const clues = new Map(mystery.clues.map((c) => [c.id, c]));

  for (const clue of mystery.clues) {
    for (const dep of clue.requires) {
      if (!clues.has(dep)) {
        problems.push(`Clue ${clue.id} requires unknown clue ${dep}.`);
      }
    }
  }

  // Acyclicity and reachability via depth-first coloring.
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map<string, number>();
  for (const id of clues.keys()) color.set(id, WHITE);

  const visit = (id: string, path: string[]): boolean => {
    color.set(id, GRAY);
    const clue = clues.get(id);
    if (!clue) return false;
    for (const dep of clue.requires) {
      const state = color.get(dep);
      if (state === GRAY) {
        problems.push(`Dependency cycle: ${[...path, id, dep].join(" -> ")}.`);
        return false;
      }
      if (state === WHITE) visit(dep, [...path, id]);
    }
    color.set(id, BLACK);
    return true;
  };

  for (const id of clues.keys()) {
    if (color.get(id) === WHITE) visit(id, []);
  }
  for (const id of clues.keys()) {
    if (color.get(id) !== BLACK) {
      problems.push(`Clue ${id} is unreachable through the dependency graph.`);
    }
  }

  if (!mystery.resolutions.some((r) => r.isTruth)) {
    problems.push("No resolution matches the fixed truth.");
  }
  for (const resolution of mystery.resolutions) {
    for (const dep of resolution.requires) {
      if (!clues.has(dep)) {
        problems.push(
          `Resolution ${resolution.id} requires unknown clue ${dep}.`,
        );
      }
    }
  }

  return problems;
}
