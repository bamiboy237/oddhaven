import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import type {
  CompletionRequest,
  CompletionResult,
  InferenceProvider,
  TokenUsage,
} from "@oddhaven/shared";

interface FireworksResponse {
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

export interface FireworksOptions {
  apiKey: string;
  model: string;
  embeddingModel?: string;
  baseUrl?: string;
  timeoutMs?: number;
}

/** Fireworks inference through the OpenAI-compatible endpoint. The Nexus
 * router ("nexus") resolves to the newest served DeepSeek flash model with
 * ultra-fast serving. Structured requests use JSON Schema derived from the
 * caller's Zod schema and are validated again on return. */
export class FireworksProvider implements InferenceProvider {
  readonly name = "fireworks";
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: FireworksOptions) {
    this.baseUrl = options.baseUrl ?? "https://api.fireworks.ai/inference/v1";
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.options.embeddingModel ?? "nomic-ai/nomic-embed-text-v1.5",
        input: texts,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Fireworks embeddings ${response.status}: ${text.slice(0, 240)}`);
    }
    const json = JSON.parse(text) as { data?: Array<{ embedding?: number[] }> };
    return (json.data ?? []).map((entry) => entry.embedding ?? []);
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
    if (request.reasoningEffort) body.reasoning_effort = request.reasoningEffort;

    const startedAt = Date.now();
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok || !response.body) {
      throw new Error(
        `Fireworks stream ${response.status} for ${request.label}: ${(await response.text()).slice(0, 300)}`,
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
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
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
    }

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
      if (request.reasoningEffort) {
        body.reasoning_effort = request.reasoningEffort;
      }

      if (request.responseSchema) {
        body.response_format = {
          type: "json_schema",
          json_schema: {
            name: "response",
            schema: zodToJsonSchema(request.responseSchema, {
              target: "jsonSchema7",
              $refStrategy: "none",
            }),
          },
        };
      }

      const startedAt = Date.now();
      let response: Response;
      try {
        response = await fetch(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        throw new Error(
          `Fireworks request failed for ${request.label}: ${(error as Error).message}`,
        );
      }
      const latencyMs = Date.now() - startedAt;
      const text = await response.text();

      if (!response.ok) {
        throw new Error(
          `Fireworks ${response.status} for ${request.label}: ${text.slice(0, 300)}`,
        );
      }

      let json: FireworksResponse;
      try {
        json = JSON.parse(text) as FireworksResponse;
      } catch {
        throw new Error(`Fireworks returned non-JSON for ${request.label}.`);
      }

      const choice = json.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content !== "string" || content.length === 0) {
        throw new Error(`Fireworks returned no content for ${request.label}.`);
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
        lastError = `malformed JSON: ${content.slice(0, 200)}`;
        if (choice?.finish_reason === "length" && attempt === 0) {
          maxTokens = Math.min(maxTokens * 3, 2400);
          continue;
        }
        throw new Error(
          `Fireworks returned malformed JSON for ${request.label}: ${lastError}`,
        );
      }
      const result = request.responseSchema.safeParse(parsed);
      if (!result.success) {
        throw new Error(
          `Fireworks returned schema-invalid output for ${request.label}: ${result.error.message}`,
        );
      }
      return { value: result.data as T, usage, rawText: content };
    }

    throw new Error(
      `Fireworks returned no usable output for ${request.label}: ${lastError}`,
    );
  }
}
