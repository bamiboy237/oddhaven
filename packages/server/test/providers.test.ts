import { expect, test } from "bun:test";
import { loadConfig } from "../src/config.js";

const env = {
  ODDHAVEN_API_BASE_URL: "https://models.example/api/v1/",
  ODDHAVEN_MODEL: "configured-model",
};

test("startup requires an explicit endpoint and model", () => {
  expect(() => loadConfig({})).toThrow(/ODDHAVEN_API_BASE_URL.*ODDHAVEN_MODEL/);
  expect(() => loadConfig({ ...env, ODDHAVEN_MODEL: " " })).toThrow(/ODDHAVEN_MODEL/);
});

test("configuration uses the supplied model and normalizes the base URL", () => {
  const config = loadConfig({ ...env, ODDHAVEN_DB: "./town.sqlite", ODDHAVEN_JSON_MODE: "object" });
  expect(config.baseUrl).toBe("https://models.example/api/v1");
  expect(config.model).toBe("configured-model");
  expect(config.dbPath).toBe("./town.sqlite");
  expect(config.jsonMode).toBe("object");
  expect(config.apiKey).toBeUndefined();
  expect(config.embeddingModel).toBeUndefined();
  expect(config.reasoningEffort).toBeUndefined();
});

test("invalid API configuration reports field names without printing secrets", () => {
  expect(() => loadConfig({ ...env, ODDHAVEN_API_BASE_URL: "https://secret@models.example/v1" }))
    .toThrow(/^Invalid or missing configuration: ODDHAVEN_API_BASE_URL\. See \.env\.example\.$/);
});
