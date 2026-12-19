import { z } from "zod";

/**
 * Simulation time. One in-game minute equals this many real milliseconds at
 * normal speed, which makes one in-game day last 48 real minutes. Player
 * conversations run the clock slower so residents can still arrive or interrupt.
 */
export const REAL_MS_PER_GAME_MINUTE = 2_000;

export const GAME_MINUTES_PER_DAY = 1_440;

/** Day 0 of the simulation. Late summer, 1988. */
export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const clockSnapshotSchema = z.object({
  /** Whole in-game minutes since day 0, minute 0. */
  gameMinutes: z.number().int().nonnegative(),
  day: z.number().int().nonnegative(),
  minuteOfDay: z.number().int().min(0).max(GAME_MINUTES_PER_DAY - 1),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  weekday: z.number().int().min(0).max(6),
});
export type ClockSnapshot = z.infer<typeof clockSnapshotSchema>;

export function snapshotFromGameMinutes(gameMinutes: number): ClockSnapshot {
  const day = Math.floor(gameMinutes / GAME_MINUTES_PER_DAY);
  const minuteOfDay = gameMinutes % GAME_MINUTES_PER_DAY;
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  return { gameMinutes, day, minuteOfDay, hour, minute, weekday: day % 7 };
}

/** "Mon 08:15" style label used by the wristwatch and the developer view. */
export function formatClock(snapshot: ClockSnapshot): string {
  const weekday = WEEKDAY_NAMES[snapshot.weekday];
  const hh = String(snapshot.hour).padStart(2, "0");
  const mm = String(snapshot.minute).padStart(2, "0");
  return `${weekday.slice(0, 3)} ${hh}:${mm}`;
}

/** Game minutes for a wall-clock time on a given day. */
export function gameMinutesAt(day: number, hour: number, minute = 0): number {
  return day * GAME_MINUTES_PER_DAY + hour * 60 + minute;
}
