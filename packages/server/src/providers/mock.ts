import type { z } from "zod";
import type {
  CompletionRequest,
  CompletionResult,
  InferenceProvider,
} from "@oddhaven/shared";

/** Deterministic example value for any Zod schema, used by the mock provider
 * so the scheduler and engine can be exercised with no API key. */
export function exampleFor(schema: z.ZodTypeAny, depth = 0): unknown {
  const def = schema._def as {
    typeName: string;
    value?: unknown;
    values?: readonly unknown[];
    innerType?: z.ZodTypeAny;
    type?: z.ZodTypeAny;
    items?: z.ZodTypeAny[];
    options?: Array<z.ZodTypeAny>;
    shape?: Record<string, z.ZodTypeAny> | (() => Record<string, z.ZodTypeAny>);
    schema?: z.ZodTypeAny;
    checks?: Array<{ kind?: string; value?: number; inclusive?: boolean }>;
    minLength?: { value: number } | null;
  };
  switch (def.typeName) {
    case "ZodString": {
      const min = (def.checks ?? [])
        .filter((check) => check.kind === "min")
        .reduce((acc, check) => Math.max(acc, check.value ?? 0), 0);
      return min <= 4 ? "mock" : "mock ".repeat(Math.ceil(min / 5)).slice(0, min);
    }
    case "ZodNumber": {
      const minCheck = (def.checks ?? []).find((check) => check.kind === "min" && check.inclusive);
      return minCheck ? minCheck.value : 1;
    }
    case "ZodBoolean":
      return false;
    case "ZodLiteral":
      return def.value;
    case "ZodEnum":
      return def.values?.[0];
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
    case "ZodBranded":
    case "ZodEffects":
      return exampleFor((def.innerType ?? def.type ?? def.schema) as z.ZodTypeAny, depth + 1);
    case "ZodArray": {
      const minLength = def.minLength?.value ?? 1;
      return Array.from({ length: minLength }, () => exampleFor(def.type as z.ZodTypeAny, depth + 1));
    }
    case "ZodTuple":
      return (def.items ?? []).map((item) => exampleFor(item, depth + 1));
    case "ZodRecord":
      return {};
    case "ZodObject": {
      const shape = typeof def.shape === "function" ? def.shape() : (def.shape ?? {});
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(shape)) {
        out[key] = exampleFor(value, depth + 1);
      }
      return out;
    }
    case "ZodUnion": {
      for (const option of def.options ?? []) {
        const candidate = exampleFor(option, depth + 1);
        if (option.safeParse(candidate).success) return candidate;
      }
      return null;
    }
    case "ZodDiscriminatedUnion": {
      const options = def.options ? [...(def.options as unknown as Map<string, z.ZodTypeAny>).values()] : [];
      for (const option of options) {
        const candidate = exampleFor(option, depth + 1);
        if (option.safeParse(candidate).success) return candidate;
      }
      return null;
    }
    default:
      return null;
  }
}

/** Deterministic stand-in for a real provider. Fixtures are matched by label
 * prefix so tests can script specific decisions. */
export class MockProvider implements InferenceProvider {
  readonly name = "mock";

  constructor(private readonly fixtures: Record<string, unknown> = {}) {}

  async stream(
    request: CompletionRequest,
    onDelta: (text: string) => void,
  ): Promise<CompletionResult<string>> {
    const fixtureKey = Object.keys(this.fixtures).find((key) => request.label.startsWith(key));
    const fixture = fixtureKey !== undefined ? this.fixtures[fixtureKey] : undefined;
    let text = "The town keeps its own counsel.";
    if (typeof fixture === "string") text = fixture;
    else if (fixture && typeof fixture === "object" && "reply" in fixture) {
      text = String((fixture as { reply: unknown }).reply);
    }
    for (const chunk of text.split(/(?<=\s)/)) onDelta(chunk);
    return {
      value: text,
      usage: { model: "mock", inputTokens: 0, outputTokens: 0, latencyMs: 0 },
      rawText: text,
    };
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const vector = new Array(24).fill(0);
      for (const word of text.toLowerCase().split(/[^a-z0-9]+/)) {
        if (!word) continue;
        let hash = 0;
        for (const character of word) hash = (hash * 31 + character.charCodeAt(0)) % 24;
        vector[hash] += 1;
      }
      const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
      return vector.map((value) => value / norm);
    });
  }

  async complete<T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> {
    if (request.label.startsWith("disclosure:")) {
      const residentId = request.label.slice("disclosure:".length);
      const key = Object.keys(this.fixtures).find((fixtureKey) => residentId.startsWith(fixtureKey));
      const fixture = key !== undefined ? this.fixtures[key] : undefined;
      if (fixture && typeof fixture === "object" && "disclosed" in fixture) {
        const value = { disclosed: (fixture as { disclosed: unknown }).disclosed };
        const parsed = request.responseSchema?.safeParse(value);
        if (parsed?.success) {
          return {
            value: parsed.data as T,
            usage: { model: "mock", inputTokens: 0, outputTokens: 0, latencyMs: 0 },
          };
        }
      }
    }
    const usage = {
      model: "mock",
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: 0,
    };
    if (!request.responseSchema) {
      return { value: `[mock:${request.label}]` as T, usage };
    }
    const fixtureKey = Object.keys(this.fixtures).find((key) =>
      request.label.startsWith(key),
    );
    const fixture = fixtureKey !== undefined ? this.fixtures[fixtureKey] : undefined;
    // A fixture written for a conversation must not be used for a decision.
    const candidate =
      fixture !== undefined && request.responseSchema.safeParse(fixture).success
        ? fixture
        : exampleFor(request.responseSchema);
    const parsed = request.responseSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new Error(
        `Mock fixture for ${request.label} is schema-invalid: ${parsed.error.message}`,
      );
    }
    return { value: parsed.data as T, usage };
  }
}
