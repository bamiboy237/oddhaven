import { z } from "zod";

const envSchema = z.object({
  ODDHAVEN_API_BASE_URL: z.string().url().refine((value) => {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
  }),
  ODDHAVEN_MODEL: z.string().trim().min(1),
  ODDHAVEN_API_KEY: z.string().trim().optional(),
  ODDHAVEN_EMBEDDING_MODEL: z.string().trim().optional(),
  ODDHAVEN_JSON_MODE: z.enum(["schema", "object"]).default("schema"),
  ODDHAVEN_DIRECTOR: z.enum(["off", "observe", "limited"]).default("limited"),
  ODDHAVEN_MAX_CONCURRENCY: z.coerce.number().int().positive().default(8),
  ODDHAVEN_REASONING_EFFORT: z.enum(["none", "low", "medium", "high"]).optional(),
  ODDHAVEN_STREAM_DIALOGUE: z.enum(["true", "false"]).default("true"),
  ODDHAVEN_DB: z.string().optional(),
});

export interface ServerConfig {
  director?: "off" | "observe" | "limited";
  baseUrl: string;
  model: string;
  apiKey?: string;
  embeddingModel?: string;
  jsonMode?: "schema" | "object";
  maxConcurrency: number;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  dbPath?: string;
  streamDialogue?: boolean;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(`Invalid or missing configuration: ${fields.join(", ")}. See .env.example.`);
  }
  const value = parsed.data;
  return {
    baseUrl: value.ODDHAVEN_API_BASE_URL.replace(/\/+$/, ""),
    model: value.ODDHAVEN_MODEL,
    apiKey: value.ODDHAVEN_API_KEY || undefined,
    embeddingModel: value.ODDHAVEN_EMBEDDING_MODEL || undefined,
    jsonMode: value.ODDHAVEN_JSON_MODE,
    director: value.ODDHAVEN_DIRECTOR,
    maxConcurrency: value.ODDHAVEN_MAX_CONCURRENCY,
    reasoningEffort: value.ODDHAVEN_REASONING_EFFORT,
    dbPath: value.ODDHAVEN_DB || undefined,
    streamDialogue: value.ODDHAVEN_STREAM_DIALOGUE === "true",
  };
}
