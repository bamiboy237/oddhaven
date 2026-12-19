import { expect, test } from "bun:test";
import { FIRST_BEAT_MS, nextCharacterDelay, REPLY_HOLD_MS } from "../../client/src/dialoguePace.js";

test("dialogue pauses at sentence boundaries and stays available to read", () => {
  expect(nextCharacterDelay("No. I saw him.", 3)).toBeGreaterThan(200);
  expect(nextCharacterDelay("No, I saw him.", 3)).toBeGreaterThan(nextCharacterDelay("No, I saw him.", 2));
  expect(FIRST_BEAT_MS).toBeGreaterThan(250);
  expect(REPLY_HOLD_MS).toBeGreaterThan(10_000);
});
