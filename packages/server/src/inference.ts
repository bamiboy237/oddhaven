import type { CompletionRequest, CompletionResult, InferenceProvider } from "@oddhaven/shared";
import { embedLocal } from "./localEmbeddings.js";

type Work = { label: string; priority: number; begin: () => void };

export class TownInference implements InferenceProvider {
  readonly name: string;
  readonly stream?: InferenceProvider["stream"];
  readonly embed?: InferenceProvider["embed"];
  readonly metrics = {
    calls: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, errors: 0,
    lastLatencyMs: 0, costUsd: null as number | null,
  };
  readonly history: { actor: string; at: number; latencyMs: number; tokens: number; action: string }[] = [];
  private readonly running = new Set<string>();
  private readonly queue: Work[] = [];
  private apiEmbeddings: boolean;

  constructor(private base: InferenceProvider, private limit: number, private now: () => number) {
    this.name = base.name;
    this.apiEmbeddings = Boolean(base.embed);
    if (base.stream) {
      this.stream = (request, delta) => this.schedule(request, () => base.stream!(request, delta));
    }
    this.embed = async (texts) => {
      const startedAt = Date.now();
      try {
        if (base.embed && this.apiEmbeddings) {
          try {
            const vectors = await base.embed(texts);
            if (vectors.length === texts.length && vectors.every((vector) => vector.length > 0)) {
              this.metrics.calls++;
              this.metrics.lastLatencyMs = Date.now() - startedAt;
              return vectors;
            }
          } catch {
            // The Nexus plan does not include embeddings. Use the local model.
            this.apiEmbeddings = false;
          }
        }
        const vectors = await embedLocal(texts);
        this.metrics.calls++;
        this.metrics.lastLatencyMs = Date.now() - startedAt;
        return vectors;
      } catch (error) {
        this.metrics.errors++;
        throw error;
      }
    };
  }

  complete<T>(request: CompletionRequest<T>) {
    return this.schedule(request, () => this.base.complete(request));
  }

  private dispatch(): void {
    while (this.running.size < this.limit) {
      const i = this.queue.findIndex(job => !this.running.has(job.label));
      if (i < 0) return;
      const job = this.queue.splice(i, 1)[0]!;
      this.running.add(job.label);
      job.begin();
    }
  }

  private schedule<T>(request: CompletionRequest, run: () => Promise<CompletionResult<T>>): Promise<CompletionResult<T>> {
    const label = request.label;
    const priority = request.priority === "background" ? 2 : label === "director" ? 1 : 0;
    return new Promise((resolve, reject) => {
      const begin = async () => {
        try {
          const result = await run();
          const { usage, value } = result;
          this.metrics.calls++;
          this.metrics.inputTokens += usage.inputTokens;
          this.metrics.outputTokens += usage.outputTokens;
          this.metrics.cachedTokens += usage.cachedInputTokens ?? 0;
          this.metrics.lastLatencyMs = usage.latencyMs;
          if (usage.costUsd !== undefined) this.metrics.costUsd = (this.metrics.costUsd ?? 0) + usage.costUsd;
          const action = typeof value === "object" && value && "kind" in value ? String(value.kind) : "conversation";
          this.history.push({actor: label, at: this.now(), latencyMs: usage.latencyMs, tokens: usage.inputTokens + usage.outputTokens, action});
          if (this.history.length > 200) this.history.shift();
          resolve(result);
        } catch (error) {
          this.metrics.errors++;
          reject(error);
        } finally {
          this.running.delete(label);
          this.dispatch();
        }
      };
      this.queue.push({label, priority, begin});
      this.queue.sort((a,b) => a.priority - b.priority);
      this.dispatch();
    });
  }
}