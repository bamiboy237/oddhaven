import type { InferenceProvider } from "@oddhaven/shared";
import type { ServerConfig } from "../config.js";
import { FireworksProvider } from "./fireworks.js";
import { DeepSeekProvider } from "./deepseek.js";
import { MockProvider } from "./mock.js";

export * from "./fireworks.js";
export * from "./deepseek.js";
export * from "./mock.js";

export function createProvider(config: ServerConfig): InferenceProvider {
  switch (config.provider) {
    case "fireworks":
      return new FireworksProvider({
        apiKey: config.fireworksApiKey!,
        model: config.model,
        embeddingModel: config.embeddingModel,
      });
    case "deepseek":
      return new DeepSeekProvider({
        apiKey: config.deepseekApiKey!,
        model: config.model,
      });
    case "mock":
      return new MockProvider();
  }
}
