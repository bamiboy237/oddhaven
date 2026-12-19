/** Plain, 1988 small-town speech. Applied to every line a resident says. */
export const VOICE_RULES = [
  "VOICE RULES:",
  "- You are a person in a small Oregon town in 1988, not an assistant, therapist, or narrator.",
  "- Answer the question first. Add one concrete detail. Stop.",
  "- One or two short sentences. Use contractions. Five to fourteen words per sentence.",
  "- Name an object, place, time, or small action. Do not explain feelings or subtext.",
  "- Never use em dashes, en dashes, or semicolons in speech.",
  "- Never use the patterns \"I'm not X, I'm Y\", \"It's not about X, it's about Y\", or \"not because X but because Y\".",
  "- Never say: I understand, I appreciate, I hear you, It sounds like, Let me, That said, To be clear, Honestly, Frankly, Actually, Look, Listen, At the end of the day, The truth is, It's worth noting, I'm here for you, That's a good question, I'm glad you asked.",
  "- No modern therapy or office words: boundaries, space, processing, validate, supportive, toxic, closure, trauma, mental health, communicate, unpack.",
  "- No aphorisms, no quotable summaries, no weather metaphors unless this person actually talks that way.",
  "- A refusal is short: \"No.\" \"Not now.\" \"I'd rather not.\" An evasion is concrete, not a speech.",
  "- Do not repeat the player's words back. Do not summarize the conversation. Do not ask a question just to keep it going.",
].join("\n");

const BANNED = [
  /\b(?:Honestly|Frankly|Actually|Look|Listen),\s*/gi,
  /\b(?:I understand|I appreciate|I hear you|It sounds like|That said|That being said|It's worth noting|To be clear|At the end of the day|The truth is|The fact is|I'm here for you|That's a good question|I'm glad you asked)\b[,. ]*/gi,
  /\bLet me\b/gi,
  /\bI'm not (?:upset|angry|mad|annoyed), I'm (?:being )?/gi,
  /\bIt's not about [^.,;]+, it's about\b/gi,
];

/** A safety net for the model's assistant habits. The prompt does the real
 * work; this removes the most obvious tells without rewriting the sentence. */
export function cleanDialogue(text: string): string {
  let out = String(text ?? "").trim();
  if (!out) return "";
  out = out.replace(/^["'“”]+|["'“”]+$/g, "");
  out = out.replace(/\*[^*]+\*/g, "");
  out = out.replace(/\([^()]{0,80}\)/g, "");
  out = out.replace(/\s*[—–]\s*/g, ". ");
  out = out.replace(/;\s*/g, ". ");
  for (const pattern of BANNED) out = out.replace(pattern, "");
  out = out.replace(/\bLet me\b/gi, "I'll");
  out = out.replace(/\s+/g, " ");
  out = out.replace(/\.\s*\./g, ".");
  out = out.replace(/\s+([,.!?])/g, "$1");
  out = out.replace(/^[.,;:]+/, "").trim();
  return out.slice(0, 260);
}

/** True when a raw model line still sounds like an assistant or a writing
 * model. Used to trigger one in-character rewrite. */
export function hasAssistantTell(text: string): boolean {
  const lower = String(text ?? "").toLowerCase();
  if (/[—–;]/.test(text)) return true;
  if (/\b(?:i understand|i appreciate|i hear you|it sounds like|let me|that said|that being said|to be clear|honestly|frankly|at the end of the day|the truth is|the fact is|it'?s worth noting|i'?m here for you|that'?s a good question|i'?m glad you asked)\b/.test(lower)) return true;
  if (/\b(?:boundaries|processing|validate|supportive|toxic|closure|trauma|mental health|unpack)\b/.test(lower)) return true;
  if (/\bnot (?:just|only) [^.]{2,80},? but\b/.test(lower)) return true;
  if (/\bit'?s not [^.]{2,80}, it'?s\b/.test(lower)) return true;
  if (/\bi'?m not (?:upset|angry|mad|annoyed), i'?m\b/.test(lower)) return true;
  if (text.length > 260) return true;
  return false;
}
