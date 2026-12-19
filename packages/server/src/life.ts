import { formatClock, snapshotFromGameMinutes } from "@oddhaven/shared";

export type Account = {
  source: string;
  listener: string;
  text: string;
  at: number;
  confidence: number;
  private: boolean;
  parent?: number;
  clueId?: string;
};

/** The stable, model-generated character card for one resident. */
export type ResidentIdentity = {
  age: number;
  pronouns: string;
  voice: string;
  mannerisms: string[];
  values: string[];
  desires: string[];
  fears: string[];
  contradiction: string;
  sampleLines: string[];
  dailyRhythm: string;
  socialStyle: string;
  formativeMemories: Array<{ about: string; memory: string }>;
  dialogueExamples: Array<{ player: string; character: string }>;
  avoidTopics: string[];
  voiceVersion?: number;
};

export type IntentionKind = "invite" | "favor" | "apologize" | "thank" | "confide" | "court";

/** A resident's own social plan. Formed by inference, resolved by proximity and
 * existing ties. Never carries case secrets. */
export type Intention = {
  id: string;
  residentId: string;
  kind: IntentionKind;
  targetId: string;
  place: string;
  dueGameMinutes: number;
  createdGameMinutes: number;
  status: "pending" | "resolving" | "done" | "declined" | "expired";
  line: string;
  outcome?: string;
  private: boolean;
  revealed?: boolean;
};

/** An intention aimed at the player. The player answers it directly. */
export type Invitation = {
  id: string;
  residentId: string;
  place: string;
  dueGameMinutes: number;
  line: string;
  status: "pending" | "accepted" | "declined" | "kept" | "missed";
  createdGameMinutes: number;
  delivery: "spoken" | "note";
  intentionId?: string;
};

/** A resolved social event, written for the journal and, when public, radio. */
export type TownNote = {
  id: string;
  at: number;
  text: string;
  radio: string;
  place: string;
  participants: string[];
  private: boolean;
};

export function newLife() {
  return {
    inventory: { notebook: 1, "house-key": 1 } as Record<string, number>,
    search: {
      stage: "quiet" as "quiet" | "statement" | "file" | "trail" | "shaft" | "return" | "reported",
      history: [] as { at: number; id: string; place: string; text: string }[],
      next: 0,
    },
    bulletin: false,
    silenceAt: 0,
    archiveGuard: false,
    guardSeen: false,
    phoneFound: false,
    phoneCall: false,
    business: false,
    affection: {} as Record<string, number>,
    dating: [] as string[],
    links: [] as { entryId: string; otherId: string }[],
    accounts: [] as Account[],
    ledger: [] as { at: number; amount: number; reason: string }[],
    attended: [] as number[],
    outcomes: [] as string[],
    archive: [] as string[],
    lastSettlement: 0,
    nextVisit: {} as Record<string, number>,
    circumstances: [] as { place: string; description: string; at: number; leaves: number; witnesses: string[] }[],
    visitors: [] as { description: string; at: number; leaves: number; witnesses: string[] }[],
    identities: {} as Record<string, ResidentIdentity>,
    agentPlans: {} as Record<string, { day: number; slots: Array<{ from: number; to: number; activity: string; locationId: string }> }>,
    lastReflection: {} as Record<string, number>,
    intentions: [] as Intention[],
    invitations: [] as Invitation[],
    townNotes: [] as TownNote[],
    lately: {} as Record<string, string>,
    lastIntention: {} as Record<string, number>,
    lastIntentionKind: {} as Record<string, IntentionKind>,
    lastPlayerInviteAt: -9999,
    lastTownRadioAt: 0,
    lastRadioCallAt: -9999,
    wallets: {} as Record<string, number>,
    residentLedger: [] as Array<{ residentId: string; at: number; amount: number; reason: string }>,
    lastEconomyDay: -1,
    nextMeal: {} as Record<string, number>,
  };
}

export function townCalendar(now: number) {
  const { day, weekday } = snapshotFromGameMinutes(now);
  return [
    { name: "Council open floor", place: "town-hall", weekday: 2, hour: 18, duration: 120 },
    { name: "Mirror Lake lantern festival", place: "town-square", weekday: 5, hour: 16, duration: 360 },
    { name: "Sunday growers’ market", place: "market", weekday: 6, hour: 8, duration: 240 },
  ].map(event => {
    let start = (day + (event.weekday - weekday + 7) % 7) * 1440 + event.hour * 60;
    if (now >= start + event.duration) start += 7 * 1440;
    return { ...event, start, active: now >= start, time: formatClock(snapshotFromGameMinutes(start)) };
  }).sort((a, b) => a.start - b.start);
}

export function parseAppointment(text: string, places: { id: string; label: string }[]) {
  if (!/\b(meet|join me|see you|come to|wait for me|be there)\b/i.test(text)) return;
  const words = text.toLowerCase().replaceAll("é", "e");
  const place = places.find(p => !p.id.startsWith("house-") &&
    [p.label.toLowerCase(), p.id.replaceAll("-", " ")].some(name => words.includes(name)));
  if (!place) return;
  const match = words.match(/\b([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm)?\b/);
  let hour = words.includes("midnight") ? 0 : words.includes("noon") ? 12 : NaN;
  let minute = 0;
  if (match) {
    hour = Number(match[1]);
    minute = Number(match[2] ?? 0);
    if (match[3]) hour = hour % 12 + (match[3] === "pm" ? 12 : 0);
  }
  if (!Number.isFinite(hour)) return;
  return { place: place.id, time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
}