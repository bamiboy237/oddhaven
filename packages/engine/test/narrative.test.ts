import { describe, expect, test } from "bun:test";
import { mysterySchema, validateMysteryGraph, type Mystery } from "@oddhaven/shared";
import mysteryJson from "../src/data/arthur-bell.json";

describe("Arthur Bell fixed truth", () => {
  test("parses against the mystery schema", () => {
    const mystery = mysterySchema.parse(mysteryJson);
    expect(mystery.title).toBe("The Disappearance of Arthur Bell");
    expect(mystery.clues.length).toBeGreaterThanOrEqual(10);
  });

  test("dependency graph is valid: acyclic, reachable, truth resolvable", () => {
    const mystery = mysterySchema.parse(mysteryJson);
    expect(validateMysteryGraph(mystery)).toEqual([]);
  });

  test("every clue is discoverable through at least one path", () => {
    const mystery = mysterySchema.parse(mysteryJson);
    const known = new Set<string>();
    let grew = true;
    while (grew) {
      grew = false;
      for (const clue of mystery.clues) {
        if (known.has(clue.id)) continue;
        if (clue.requires.every((dep) => known.has(dep))) {
          known.add(clue.id);
          grew = true;
        }
      }
    }
    expect(known.size).toBe(mystery.clues.length);
  });

  test("rejects a cyclic dependency graph", () => {
    const mystery = mysterySchema.parse(mysteryJson) as Mystery;
    const cyclic: Mystery = {
      ...mystery,
      clues: [
        ...mystery.clues,
        { id: "clue-a", kind: "physical", description: "a", discoverVia: "x", reveals: "a", requires: ["clue-b"] },
        { id: "clue-b", kind: "physical", description: "b", discoverVia: "x", reveals: "b", requires: ["clue-a"] },
      ],
    };
    const problems = validateMysteryGraph(cyclic);
    expect(problems.some((p) => p.includes("cycle"))).toBe(true);
  });
});
