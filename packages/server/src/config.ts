import { z } from "zod";

/** Server configuration. Bun loads .env automatically; keys never leave the
 * server and never reach the client bundle. */
const envSchema = z.object({
  ODDHAVEN_DIRECTOR: z.enum(["off", "observe", "limited"]).default("limited"),
  ODDHAVEN_PROVIDER: z.enum(["mock", "fireworks", "deepseek"]).default("mock"),
  ODDHAVEN_MODEL: z.string().optional(),
  ODDHAVEN_EMBEDDING_MODEL: z.string().optional(),
  FIREWORKS_API_KEY: z.string().optional(),
  DEEPSEEK_API_KEY: z.string().optional(),
  ODDHAVEN_MAX_CONCURRENCY: z.coerce.number().int().positive().default(8),
  /** Default reasoning budget for NPC decisions and dialogue. Low gives the
   * residents some deliberation without the full cost of medium/high. */
  ODDHAVEN_REASONING_EFFORT: z
    .enum(["none", "low", "medium", "high"])
    .default("low"),
  /** Stream dialogue tokens over the socket instead of one full reply. */
  ODDHAVEN_STREAM_DIALOGUE: z.enum(["true", "false"]).default("true"),
});

export interface ServerConfig {
  director?: "off" | "observe" | "limited";
  provider: "mock" | "fireworks" | "deepseek";
  model: string;
  embeddingModel?: string;
  fireworksApiKey?: string;
  deepseekApiKey?: string;
  maxConcurrency: number;
  reasoningEffort: "none" | "low" | "medium" | "high";
  dbPath?: string;
  streamDialogue?: boolean;
}

const DEFAULT_EMBEDDING_MODEL = "nomic-ai/nomic-embed-text-v1.5";

const DEFAULT_MODELS: Record<ServerConfig["provider"], string> = {
  mock: "mock",
  // firouter resolves to the standard (non-ultrafast) flash route. The
  // "nexus" router currently resolves to deepseek-*-ultrafast.
  fireworks: "firerouter",
  deepseek: "deepseek-chat",
};

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const parsed = envSchema.parse(env);
  if (parsed.ODDHAVEN_PROVIDER === "fireworks" && !parsed.FIREWORKS_API_KEY) {
    throw new Error("FIREWORKS_API_KEY is required when ODDHAVEN_PROVIDER=fireworks.");
  }
  if (parsed.ODDHAVEN_PROVIDER === "deepseek" && !parsed.DEEPSEEK_API_KEY) {
    throw new Error("DEEPSEEK_API_KEY is required when ODDHAVEN_PROVIDER=deepseek.");
  }
  return {
    director: parsed.ODDHAVEN_DIRECTOR,
    provider: parsed.ODDHAVEN_PROVIDER,
    model: parsed.ODDHAVEN_MODEL ?? DEFAULT_MODELS[parsed.ODDHAVEN_PROVIDER],
    embeddingModel: parsed.ODDHAVEN_EMBEDDING_MODEL ??
      (parsed.ODDHAVEN_PROVIDER === "fireworks" ? DEFAULT_EMBEDDING_MODEL : undefined),
    fireworksApiKey: parsed.FIREWORKS_API_KEY,
    deepseekApiKey: parsed.DEEPSEEK_API_KEY,
    maxConcurrency: parsed.ODDHAVEN_MAX_CONCURRENCY,
    reasoningEffort: parsed.ODDHAVEN_REASONING_EFFORT,
    dbPath: process.env.ODDHAVEN_DB,
    streamDialogue: parsed.ODDHAVEN_STREAM_DIALOGUE === "true",
  };
}
