// Pace the text locally. The model can finish as fast as it likes.
export const FIRST_BEAT_MS = 320;
export const REPLY_HOLD_MS = 14_000;

export function nextCharacterDelay(text: string, shown: number): number {
  const previous = text[shown - 1];
  if (previous && /[.!?…]/.test(previous) && /\s/.test(text[shown] ?? "")) return 260;
  if (previous && /[,;:]/.test(previous)) return 115;
  return previous === " " ? 35 : 29;
}
