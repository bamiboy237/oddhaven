
import { mysterySchema, validateMysteryGraph } from "../packages/shared/src/index.ts";
const mystery = await Bun.file("packages/engine/src/data/arthur-bell.json").json();
const parsed = mysterySchema.parse(mystery);
console.log("graph problems:", JSON.stringify(validateMysteryGraph(parsed)));
const roster = await Bun.file("packages/shared/src/data/residents.json").json();
const clueIds = new Set(parsed.clues.map((c) => c.id));
const bad = roster.residents.flatMap((r) => r.knowledge.filter((k) => !clueIds.has(k)).map((k) => r.id + ":" + k));
console.log("unknown clue refs:", JSON.stringify(bad));
console.log("clues:", parsed.clues.length, "residents:", roster.residents.length);
const map = await Bun.file("packages/client/public/assets/town.json").json();
const ids = new Set(map.layers.find((l) => l.type === "objectgroup").objects.map((o) => o.name));
const missing = [...roster.residents.map((r) => r.homeLocationId), ...roster.residents.map((r) => r.workplaceLocationId), ...roster.households.map((h) => h.homeLocationId)].filter((id) => !ids.has(id));
console.log("missing locations:", JSON.stringify([...new Set(missing)]));
