import {
  GAME_MINUTES_PER_DAY,
  REAL_MS_PER_GAME_MINUTE,
  snapshotFromGameMinutes,
  type ClockSnapshot,
} from "@oddhaven/shared";

/** World time runs at a quarter speed while the player is in a conversation,
 * so residents can still arrive or interrupt. */
export const CONVERSATION_TIME_SCALE = 0.25;

/**
 * Simulation clock. Keeps game time separate from wall-clock time and from
 * model response time. One game minute is REAL_MS_PER_GAME_MINUTE real
 * milliseconds at normal speed; a scale multiplier handles conversation
 * slow-down and headless fast-forward.
 */
export class SimClock {
  private scale = 1;
  private fractional = 0;
  private gameMinutes: number;
  private lastDay: number;

  /** Elapsed game minutes, including partial minutes for continuous movement. */
  lastDeltaGameMinutes = 0;

  constructor(startGameMinutes = 0) {
    this.gameMinutes = Math.floor(startGameMinutes);
    this.lastDay = Math.floor(this.gameMinutes / GAME_MINUTES_PER_DAY);
  }

  /** Advance by real elapsed milliseconds. Returns the new day when an
   * in-game day boundary was crossed, otherwise null. */
  advance(realMs: number): { day: number } | null {
    this.lastDeltaGameMinutes = (realMs / REAL_MS_PER_GAME_MINUTE) * this.scale;
    this.fractional += this.lastDeltaGameMinutes;
    const whole = Math.floor(this.fractional);
    this.fractional -= whole;
    this.gameMinutes += whole;

    const day = Math.floor(this.gameMinutes / GAME_MINUTES_PER_DAY);
    if (day > this.lastDay) {
      this.lastDay = day;
      return { day };
    }
    return null;
  }

  setConversationDilation(active: boolean): void {
    this.scale = active ? CONVERSATION_TIME_SCALE : 1;
  }

  /** Fast-forward multiplier for headless runs and pre-arrival simulation. */
  setScale(scale: number): void {
    if (scale <= 0) throw new Error("Clock scale must be positive.");
    this.scale = scale;
  }

  get currentGameMinutes(): number {
    return this.gameMinutes;
  }

  /** Restore a saved clock. Used when a session resumes. */
  setGameMinutes(gameMinutes: number): void {
    this.gameMinutes = Math.max(0, Math.floor(gameMinutes));
    this.lastDay = Math.floor(this.gameMinutes / GAME_MINUTES_PER_DAY);
    this.fractional = 0;
    this.lastDeltaGameMinutes = 0;
  }

  snapshot(): ClockSnapshot {
    return snapshotFromGameMinutes(this.gameMinutes);
  }
}
