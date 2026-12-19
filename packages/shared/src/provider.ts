import type { z } from "zod";

/** Provider-agnostic inference interface. Fireworks and DeepSeek implement the
 * same contract; the engine never knows which one is configured. Keys stay on
 * the server. */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionRequest<T = unknown> {
  /** Who is asking, for cost and latency records: resident id, "director", "dialogue:..." */
  label: string;
  priority?: "background" | "interactive";
  system: string;
  messages: ChatMessage[];
  /** When set, the provider must return JSON matching this schema. */
  responseSchema?: z.ZodType<T>;
  maxTokens?: number;
  temperature?: number;
  /** Reasoning budget hint. Routine NPC decisions should use "none"; the
   * Director and complex interpretations can use "medium" or higher. */
  reasoningEffort?: "none" | "low" | "medium" | "high";
}

export interface TokenUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Provider-reported cost in US dollars, when the provider reports it. */
  costUsd?: number;
  /** Prompt tokens served from cache, when the provider reports it. */
  cachedInputTokens?: number;
  latencyMs: number;
}

export interface CompletionResult<T> {
  value: T;
  usage: TokenUsage;
  /** Raw model text, kept for the developer view and debugging. */
  rawText?: string;
}

export interface InferenceProvider {
  readonly name: string;
  complete<T>(request: CompletionRequest<T>): Promise<CompletionResult<T>>;
  /** Semantic vectors for memory retrieval. Optional: callers fall back to
   * lexical relevance when the provider has no embedding endpoint. */
  embed?(texts: string[]): Promise<number[][]>;
  /** Optional token stream for plain-text dialogue. Structured requests stay
   * on complete(). */
  stream?(
    request: CompletionRequest,
    onDelta: (text: string) => void,
  ): Promise<CompletionResult<string>>;
}
