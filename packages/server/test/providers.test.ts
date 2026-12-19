import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { npcActionSchema } from "@oddhaven/shared";
import { MockProvider, exampleFor } from "../src/providers/mock.js";
import { loadConfig } from "../src/config.js";

describe("provider layer", () => {
  test("mock provider returns schema-valid structured output", async () => {
    const provider = new MockProvider();
    const result = await provider.complete({
      label: "eleanor-voss",
      system: "test",
      messages: [{ role: "user", content: "decide" }],
      responseSchema: npcActionSchema,
    });
    expect(npcActionSchema.safeParse(result.value).success).toBe(true);
  });

  test("mock fixtures override the default example by label prefix", async () => {
    const provider = new MockProvider({
      "james-reed": { kind: "move_to", destination: "pier" },
    });
    const result = await provider.complete({
      label: "james-reed:decision",
      system: "test",
      messages: [{ role: "user", content: "decide" }],
      responseSchema: npcActionSchema,
    });
    expect(result.value).toEqual({ kind: "move_to", destination: "pier" });
  });

  test("exampleFor handles nested objects, unions and enums", () => {
    const schema = z.object({
      kind: z.enum(["a", "b"]),
      nested: z.object({ n: z.number(), flag: z.boolean().optional() }),
      items: z.array(z.string()),
    });
    const example = exampleFor(schema) as Record<string, unknown>;
    expect(example.kind).toBe("a");
    expect(example.items).toEqual(["mock"]);
    expect((example.nested as Record<string, unknown>).n).toBe(1);
  });

  test("config requires a key for the selected real provider", () => {
    expect(() =>
      loadConfig({ ODDHAVEN_PROVIDER: "fireworks" }),
    ).toThrow(/FIREWORKS_API_KEY/);
    expect(() =>
      loadConfig({ ODDHAVEN_PROVIDER: "deepseek" }),
    ).toThrow(/DEEPSEEK_API_KEY/);
    const config = loadConfig({ ODDHAVEN_PROVIDER: "mock" });
    expect(config.model).toBe("mock");
  });

  test("fireworks defaults to the standard flash route", () => {
    const config = loadConfig({
      ODDHAVEN_PROVIDER: "fireworks",
      FIREWORKS_API_KEY: "fw_test",
    });
    expect(config.model).toBe("firerouter");
  });
});
