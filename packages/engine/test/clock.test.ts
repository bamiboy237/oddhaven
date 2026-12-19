import { describe, expect, test } from "bun:test";
import { SimClock } from "../src/clock.js";

describe("SimClock", () => {
  test("one game minute per 2000 real milliseconds at normal speed", () => {
    const clock = new SimClock(0);
    clock.advance(2_000);
    expect(clock.currentGameMinutes).toBe(1);
    clock.advance(2_000);
    expect(clock.currentGameMinutes).toBe(2);
  });

  test("accumulates fractional time without losing it", () => {
    const clock = new SimClock(0);
    for (let i = 0; i < 4; i++) clock.advance(500);
    expect(clock.currentGameMinutes).toBe(1);
  });

  test("conversation dilation runs the world at quarter speed", () => {
    const clock = new SimClock(0);
    clock.setConversationDilation(true);
    for (let i = 0; i < 4; i++) clock.advance(2_000);
    expect(clock.currentGameMinutes).toBe(1);
    clock.setConversationDilation(false);
    clock.advance(2_000);
    expect(clock.currentGameMinutes).toBe(2);
  });

  test("signals exactly one day transition per in-game day", () => {
    const clock = new SimClock(0);
    let transitions = 0;
    for (let i = 0; i < 1_440; i++) {
      const result = clock.advance(2_000);
      if (result) transitions++;
    }
    expect(transitions).toBe(1);
    expect(clock.snapshot().day).toBe(1);
    expect(clock.snapshot().weekday).toBe(1);
  });

  test("rejects non-positive fast-forward scales", () => {
    const clock = new SimClock(0);
    expect(() => clock.setScale(0)).toThrow();
  });
});
