import { zodToJsonSchema } from "zod-to-json-schema";
import type {
  CompletionRequest,
  CompletionResult,
  InferenceProvider,
  TokenUsage,
} from "@oddhaven/shared";

interface ChatResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cost?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
  error?: { message?: string };
}

export interface ModelOptions {
  apiKey?: string;
  model: string;
  embeddingModel?: string;
  baseUrl: string;
  jsonMode?: "schema" | "object";
  reasoningEffort?: "none" | "low" | "medium" | "high";
  timeoutMs?: number;
}

/** Shared adapter for OpenAI-compatible chat and optional embeddings. */
export class ModelProvider implements InferenceProvider {
  readonly name = "openai-compatible";
  readonly embed?: InferenceProvider["embed"];
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly headers: Record<string, string>;

  constructor(private readonly options: ModelOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.headers = { "Content-Type": "application/json" };
    if (options.apiKey) this.headers.Authorization = `Bearer ${options.apiKey}`;
    if (options.embeddingModel) this.embed = (texts) => this.embedTexts(texts, options.embeddingModel!);
  }

  private async embedTexts(texts: string[], model: string): Promise<number[][]> {
    if (texts.length === 0) return [];
    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify({
        model,
        input: texts,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Embeddings HTTP ${response.status}.`);
    const json = await response.json() as { data?: Array<{ index?: number; embedding?: number[] }> };
    return (json.data ?? [])
      .slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((entry) => entry.embedding ?? []);
  }

  async stream(
    request: CompletionRequest,
    onDelta: (text: string) => void,
  ): Promise<CompletionResult<string>> {
    const body: Record<string, unknown> = {
      model: this.options.model,
      messages: [
        { role: "system", content: request.system },
        ...request.messages,
      ],
      max_tokens: request.maxTokens ?? 500,
      temperature: request.temperature ?? 0.8,
      stream: true,
      stream_options: { include_usage: true },
    };
    if (request.reasoningEffort && this.options.reasoningEffort) body.reasoning_effort = request.reasoningEffort;

    const startedAt = Date.now();
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok || !response.body) {
      throw new Error(
        `Model stream HTTP ${response.status} for ${request.label}.`,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let costUsd: number | undefined;
    let model = this.options.model;

    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let json: {
          model?: string;
          choices?: Array<{ delta?: { content?: string | null } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
        };
        try {
          json = JSON.parse(data);
        } catch {
          continue;
        }
        if (json.model) model = json.model;
        const delta = json.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          full += delta;
          onDelta(delta);
        }
        if (json.usage) {
          inputTokens = json.usage.prompt_tokens ?? inputTokens;
          outputTokens = json.usage.completion_tokens ?? outputTokens;
          costUsd = json.usage.cost ?? costUsd;
        }
      }
      if (done) break;
    }
    if (!full.trim()) throw new Error(`Model stream was empty for ${request.label}.`);

    return {
      value: full,
      usage: { model, inputTokens, outputTokens, costUsd, latencyMs: Date.now() - startedAt },
      rawText: full,
    };
  }

  async complete<T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> {
    // Reasoning tokens count against max_tokens. A truncated structured
    // response is retried once with a larger budget instead of failing.
    let maxTokens = request.maxTokens ?? 800;
    let lastError = "";

    for (let attempt = 0; attempt < 2; attempt++) {
      const body: Record<string, unknown> = {
        model: this.options.model,
        messages: [
          { role: "system", content: request.system },
          ...request.messages,
        ],
        max_tokens: maxTokens,
        temperature: request.temperature ?? 0.7,
      };
      if (request.reasoningEffort && this.options.reasoningEffort) {
        body.reasoning_effort = request.reasoningEffort;
      }

      if (request.responseSchema) {
        const schema = zodToJsonSchema(request.responseSchema, { target: "jsonSchema7", $refStrategy: "none" });
        if (this.options.jsonMode === "object") {
          body.response_format = { type: "json_object" };
          const messages = body.messages as Array<{ role: string; content: string }>;
          messages[0]!.content += `\nRespond with a JSON object matching this schema: ${JSON.stringify(schema)}`;
        } else {
          body.response_format = { type: "json_schema", json_schema: { name: "response", schema } };
        }
      }

      const startedAt = Date.now();
      let response: Response;
      try {
        response = await fetch(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers: this.headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        throw new Error(
          `Model endpoint request failed for ${request.label}: ${(error as Error).message}`,
        );
      }
      const latencyMs = Date.now() - startedAt;
      const text = await response.text();

      if (!response.ok) {
        throw new Error(
          `Model endpoint HTTP ${response.status} for ${request.label}.`,
        );
      }

      let json: ChatResponse;
      try {
        json = JSON.parse(text) as ChatResponse;
      } catch {
        throw new Error(`Model endpoint returned non-JSON for ${request.label}.`);
      }

      const choice = json.choices?.[0];
      const content = choice?.message?.content;
      if (choice?.finish_reason === "length" && request.responseSchema && attempt === 0) {
        maxTokens = Math.max(maxTokens, Math.min(maxTokens * 3, 2400));
        continue;
      }
      if (typeof content !== "string" || content.length === 0) {
        throw new Error(`Model endpoint returned no content for ${request.label}.`);
      }

      const usage: TokenUsage = {
        model: json.model ?? this.options.model,
        inputTokens: json.usage?.prompt_tokens ?? 0,
        outputTokens: json.usage?.completion_tokens ?? 0,
        costUsd: json.usage?.cost,
        cachedInputTokens: json.usage?.prompt_tokens_details?.cached_tokens,
        latencyMs,
      };

      if (!request.responseSchema) {
        return { value: content as T, usage, rawText: content };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch {
        lastError = "malformed JSON";
        if (attempt === 0 && this.options.jsonMode === "object") continue;
        throw new Error(
          `Model endpoint returned malformed JSON for ${request.label}: ${lastError}`,
        );
      }
      const result = request.responseSchema.safeParse(parsed);
      if (!result.success) {
        lastError = "schema mismatch";
        if (attempt === 0 && this.options.jsonMode === "object") continue;
        throw new Error(
          `Model endpoint returned schema-invalid output for ${request.label}: ${result.error.message}`,
        );
      }
      return { value: result.data as T, usage, rawText: content };
    }

    throw new Error(
      `Model endpoint returned no usable output for ${request.label}: ${lastError}`,
    );
  }
}
