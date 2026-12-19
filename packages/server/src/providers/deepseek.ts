import type {
  CompletionRequest,
  CompletionResult,
  InferenceProvider,
  TokenUsage,
} from "@oddhaven/shared";

interface DeepSeekResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

export interface DeepSeekOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
}

/** DeepSeek direct API. Supports JSON object mode rather than JSON Schema, so
 * structured requests are validated against the caller's Zod schema and
 * retried once on mismatch. */
export class DeepSeekProvider implements InferenceProvider {
  readonly name = "deepseek";
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: DeepSeekOptions) {
    this.baseUrl = options.baseUrl ?? "https://api.deepseek.com";
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  async stream(
    request: CompletionRequest,
    onDelta: (text: string) => void,
  ): Promise<CompletionResult<string>> {
    const startedAt = Date.now();
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.options.model,
        messages: [
          { role: "system", content: request.system },
          ...request.messages,
        ],
        max_tokens: request.maxTokens ?? 500,
        temperature: request.temperature ?? 0.8,
        stream: true,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok || !response.body) {
      throw new Error(`DeepSeek stream ${response.status} for ${request.label}`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";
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
        try {
          const json = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string | null } }> };
          const delta = json.choices?.[0]?.delta?.content;
          if (typeof delta === "string" && delta.length > 0) {
            full += delta;
            onDelta(delta);
          }
        } catch {
          continue;
        }
      }
    }
    return {
      value: full,
      usage: { model: this.options.model, inputTokens: 0, outputTokens: 0, latencyMs: Date.now() - startedAt },
      rawText: full,
    };
  }

  async complete<T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> {
    const body: Record<string, unknown> = {
      model: this.options.model,
      messages: [
        { role: "system", content: request.system },
        ...request.messages,
      ],
      max_tokens: request.maxTokens ?? 800,
      temperature: request.temperature ?? 0.7,
    };
    if (request.responseSchema) {
      body.response_format = { type: "json_object" };
    }

    let lastError = "";
    for (let attempt = 0; attempt < 2; attempt++) {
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
      const latencyMs = Date.now() - startedAt;
      const text = await response.text();
      if (!response.ok) {
        throw new Error(
          `DeepSeek ${response.status} for ${request.label}: ${text.slice(0, 300)}`,
        );
      }
      const json = JSON.parse(text) as DeepSeekResponse;
      const content = json.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.length === 0) {
        lastError = "no content";
        continue;
      }
      const usage: TokenUsage = {
        model: json.model ?? this.options.model,
        inputTokens: json.usage?.prompt_tokens ?? 0,
        outputTokens: json.usage?.completion_tokens ?? 0,
        latencyMs,
      };
      if (!request.responseSchema) {
        return { value: content as T, usage, rawText: content };
      }
      try {
        const parsed = JSON.parse(content);
        const result = request.responseSchema.safeParse(parsed);
        if (result.success) {
          return { value: result.data as T, usage, rawText: content };
        }
        lastError = result.error.message;
      } catch {
        lastError = "malformed JSON";
      }
    }
    throw new Error(
      `DeepSeek returned schema-invalid output for ${request.label}: ${lastError}`,
    );
  }
}
