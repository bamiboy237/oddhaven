/**
 * Live smoke test: one resident decision, one Director proposal and one
 * dialogue turn through the configured provider. Prints latency, tokens and
 * cost per call. Requires a real key in .env.
 *
 *   bun run smoke
 */
import { z } from "zod";
import { npcActionSchema } from "@oddhaven/shared";
import { loadConfig } from "./config.js";
import { createProvider } from "./providers/index.js";

const config = loadConfig();
const provider = createProvider(config);

const decisionSchema = z.object({
  reason: z.string(),
  action: npcActionSchema,
});

const directorSchema = z.object({
  kind: z.enum(["clue", "obstacle", "world-event", "visitor", "arc"]),
  description: z.string(),
  rationale: z.string(),
});

const calls: Array<{ label: string; model: string; latencyMs: number; inputTokens: number; outputTokens: number; costUsd?: number }> = [];

async function main(): Promise<void> {
  const decision = await provider.complete({
    label: "eleanor-voss",
    system:
      "You are Eleanor Voss, head librarian of Oddhaven, a small lake town in late-summer 1988. " +
      "You are precise, guarded and protective of old decencies. You know Arthur Bell's bicycle " +
      "has stood behind the library since Wednesday and you have told people he left town on Tuesday. " +
      "You have not told anyone that you countersigned his archive key that Tuesday night. " +
      "Decide your next action in character. Never reveal what you have not decided to reveal.",
    messages: [
      {
        role: "user",
        content:
          "It is 09:40, Monday. You are at the library. The bicycle is still there. " +
          "Available actions: move_to(destination), talk_to(target, message), inspect(target), " +
          "observe, wait, recall(query), update_plan(steps). Choose one action now.",
      },
    ],
    responseSchema: decisionSchema,
    maxTokens: 400,
    temperature: 0.8,
    reasoningEffort: config.reasoningEffort,
  });
  calls.push({ label: "decision", ...decision.usage });
  console.log("\n[resident decision]");
  console.log(JSON.stringify(decision.value, null, 2));

  const proposal = await provider.complete({
    label: "director",
    system:
      "You are the Narrative Director of Oddhaven. You control circumstances, never character " +
      "decisions or player outcomes. The fixed truth of the Arthur Bell case must never change: " +
      "he died in an accident in the mine's north shaft while retrieving the Bell family deed. " +
      "Established facts you must respect: it is late summer 1988; the town has about fifty " +
      "residents; there is a library, town hall, cafe, market, bakery, post office, clinic, " +
      "sheriff's office, radio station, bus depot, fishing pier, lighthouse, cemetery, waterfall, " +
      "observatory and an abandoned mine. The mine closed after a collapse in 1957 and has no " +
      "company, no staff and no pay clerk. There is no internet, no mobile phones, no auditors " +
      "visiting. Do not invent named townspeople: the only residents are Eleanor Voss (librarian), " +
      "James Reed (fisherman), June Okafor (cafe owner), Margaret Hale (postmistress), " +
      "Dana Whitlock (sheriff), Rosalind Pike (radio host), Tom Ashby (baker) and Ida Marsh (nurse). " +
      "Visitors are rare and only for a specific story event. " +
      "Propose one small, causal, non-revealing circumstance for the next in-game day that can " +
      "push a resident or the player toward discoverable evidence. Keep it mundane and physical.",
    messages: [
      {
        role: "user",
        content:
          "Day 0, 07:00. The player has just arrived and has not investigated anything. " +
          "Propose one circumstance for today.",
      },
    ],
    responseSchema: directorSchema,
    maxTokens: 1200,
    temperature: 0.9,
    reasoningEffort: "medium",
  });
  calls.push({ label: "director", ...proposal.usage });
  console.log("\n[director proposal]");
  console.log(JSON.stringify(proposal.value, null, 2));

  const dialogue = await provider.complete({
    label: "dialogue:eleanor-voss",
    system:
      "You are Eleanor Voss, head librarian of Oddhaven, 1988. Speak in short, careful sentences. " +
      "You are polite but evasive about Arthur Bell. Never narrate; only speak as Eleanor.",
    messages: [
      { role: "user", content: "Did Arthur leave town on Tuesday?" },
    ],
    maxTokens: 200,
    temperature: 0.8,
    reasoningEffort: config.reasoningEffort,
  });
  calls.push({ label: "dialogue", ...dialogue.usage });
  console.log("\n[dialogue]");
  console.log(dialogue.value);

  console.log("\n[usage]");
  for (const call of calls) {
    console.log(
      `  ${call.label.padEnd(10)} ${call.model.padEnd(42)} ${String(call.latencyMs).padStart(5)}ms  ` +
        `in ${String(call.inputTokens).padStart(4)}  out ${String(call.outputTokens).padStart(4)}  ` +
        `${call.costUsd !== undefined ? "$" + call.costUsd.toFixed(6) : "cost n/a"}`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
