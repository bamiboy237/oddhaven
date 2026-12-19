/** Directions for the character, not a style checklist for the player. */
export const VOICE_RULES = [
  "Talk to the person in front of you, in the way you talk at work or at home. Answer what they actually asked.",
  "Someone you know may get a longer answer than a stranger. If you do not know, say so. If you would rather not tell them, change the subject or stop speaking.",
  "A person recalling something can say where they were or what they saw. If they heard it from someone else, say who told them. Do not turn a guess into a memory.",
  "Use ordinary words and contractions where they come naturally. A fragment, a plain no, or a full sentence can all be right. Do not make every reply the same length.",
  "No stage directions, character labels, assistant acknowledgments, or unsolicited advice. Ask a question back only if you want to know the answer.",
  "For example, do not say 'I understand why that might seem confusing. The timeline is more complicated than it appears.' Say 'I was at the pier Wednesday. He walked right past me.' The examples show rhythm, not facts this character knows.",
].join("\n");

export function cleanDialogue(text: string, speaker?: string): string {
  let out = String(text ?? "").trim();
  const lines = out.split("\n").map((line) => line.trim())
    .filter((line) => line && !/^\*[^*]+\*$/.test(line) && !/^\[[^\]]+\]$/.test(line));
  out = lines.join(" ").replace(/^(?:\*[^*]+\*|\[[^\]]+\])\s*/, "");
  if (speaker && out.toLowerCase().startsWith(speaker.toLowerCase() + ":")) {
    out = out.slice(speaker.length + 1).trimStart();
  }
  if (/^["“].*["”]$/.test(out)) out = out.slice(1, -1);
  out = out
    .replace(/^(?:Of course|Good question|That is a good question|I understand)[,.!]+\s*/i, "")
    .replace(/\s+/g, " ").trim();
  if (out.length <= 260) return out;
  const clipped = out.slice(0, 259);
  const sentence = [...clipped.matchAll(/[.!?](?:\s|$)/g)].at(-1);
  if (sentence?.index && sentence.index > 95) return clipped.slice(0, sentence.index + 1);
  const space = clipped.lastIndexOf(" ");
  return (space > 0 ? clipped.slice(0, space) : clipped) + "…";
}

export function hasAssistantTell(text: string): boolean {
  return /^(?:of course|i understand|i appreciate|i hear you|good question|that(?: is|'s) a good question|it sounds like)\b/i.test(text.trim())
    || /\b(?:as an ai|i'm here for you|i am here for you|that being said|it's worth noting)\b/i.test(text)
    || text.length > 260;
}
