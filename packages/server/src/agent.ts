import { z } from "zod";
import {
  formatClock,
  npcActionSchema,
  type Memory,
  type NPCAction,
  type Relationship,
} from "@oddhaven/shared";
import type { InferenceProvider } from "@oddhaven/shared";
import type { ResidentRuntime, TownMap, World } from "@oddhaven/engine";
import type { IntentionKind, ResidentIdentity } from "./life.js";
import { VOICE_RULES, cleanDialogue, hasAssistantTell } from "./voice.js";

export type AgentNeeds = {
  energy: number;
  hunger: number;
  social: number;
  curiosity: number;
  security: number;
};

/** The authored roster entry, not the mutable runtime state. */
export type AuthoredResident = {
  id: string;
  name: string;
  role: string;
  personality: string;
  backstory: string;
  householdId: string;
  homeLocationId: string;
  workplaceLocationId: string;
  knowledge: string[];
  belief: string;
  secrets: string[];
  routine: Array<{ from: number; to: number; activity: string; locationId: string }>;
};

export type AgentLife = {
  identities: Record<string, ResidentIdentity>;
  agentPlans: Record<string, { day: number; slots: Array<{ from: number; to: number; activity: string; locationId: string }> }>;
  lastReflection: Record<string, number>;
  lately: Record<string, string>;
  affection: Record<string, number>;
  wallets: Record<string, number>;
};

export type AgentHost = {
  world: World;
  roster: Map<string, AuthoredResident>;
  map: TownMap;
  provider: InferenceProvider;
  life: AgentLife;
  needs: Map<string, AgentNeeds>;
  playerName: string;
  playerTile: [number, number];
  locationLabel(id: string): string;
  remember(id: string, summary: string, options?: {
    tag?: string;
    importance?: number;
    kind?: Memory["kind"];
    participants?: string[];
    private?: boolean;
    source?: string;
  }): void;
  playerBond(id: string): { affection: number; trust: number; met: boolean };
  clueDescription(id: string): string | undefined;
  isSecretClue(id: string): boolean;
};

export type Turn = { speakerId: string; speakerName: string; text: string };

const identitySchema = z.object({
  age: z.number().int().min(18).max(90),
  pronouns: z.string().min(1).max(24),
  voice: z.string().min(20).max(400),
  mannerisms: z.array(z.string().min(2).max(120)).min(1).max(5),
  values: z.array(z.string().min(2).max(120)).min(1).max(5),
  desires: z.array(z.string().min(2).max(120)).min(1).max(5),
  fears: z.array(z.string().min(2).max(120)).min(1).max(5),
  contradiction: z.string().min(10).max(300),
  sampleLines: z.array(z.string().min(3).max(180)).min(2).max(5),
  dailyRhythm: z.string().min(10).max(300),
  socialStyle: z.string().min(10).max(300),
  formativeMemories: z.array(z.object({
    about: z.string().min(1).max(60),
    memory: z.string().min(10).max(240),
  })).max(4).default([]),
  dialogueExamples: z.array(z.object({
    player: z.string().min(3).max(160),
    character: z.string().min(3).max(220),
  })).min(3).max(4),
  avoidTopics: z.array(z.string().min(2).max(120)).min(1).max(4),
});

const speechSchema = z.object({
  line: z.string().min(1).max(220),
  end: z.boolean().default(false),
});

const judgmentSchema = z.object({
  accept: z.boolean(),
  reply: z.string().min(1).max(220),
  end: z.boolean().default(false),
});

const reflectionSchema = z.object({
  reflections: z.array(z.object({
    question: z.string().min(5).max(200),
    insight: z.string().min(10).max(300),
    evidence: z.array(z.string().min(3).max(200)).min(1).max(5),
  })).min(1).max(3),
});

const planSchema = z.object({
  blocks: z.array(z.object({
    from: z.number().int().min(0).max(1439),
    to: z.number().int().min(0).max(1439),
    activity: z.string().min(1).max(80),
    place: z.string().min(1).max(60),
    with: z.string().max(60).optional(),
  })).min(3).max(8),
});

const STOP = new Set(["the", "and", "for", "you", "your", "that", "this", "with", "was", "were", "have", "has", "had", "are", "but", "not", "they", "them", "their", "she", "her", "his", "him", "from", "what", "when", "where", "who", "how", "why", "about", "into", "over", "under", "then", "than", "just", "like", "get", "got", "out", "off", "all", "can", "will", "would", "could", "should", "there", "here", "been", "being", "said", "says"]);

function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().replaceAll(/[^a-z0-9' ]/g, " ").split(/\s+/)) {
    if (word.length > 2 && !STOP.has(word)) out.add(word);
  }
  return out;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let left = 0;
  let right = 0;
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index++) {
    dot += a[index]! * b[index]!;
    left += a[index]! * a[index]!;
    right += b[index]! * b[index]!;
  }
  return left && right ? dot / Math.sqrt(left * right) : 0;
}

function hash01(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

export class ResidentAgent {
  private identityPromise: Promise<ResidentIdentity> | undefined;
  private planPromise: Promise<void> | undefined;
  private reflecting = false;

  constructor(private readonly host: AgentHost, readonly id: string) {}

  private get resident(): ResidentRuntime | undefined {
    return this.host.world.residents.get(this.id);
  }

  private get authored(): AuthoredResident | undefined {
    return this.host.roster.get(this.id);
  }

  private get now(): number {
    return this.host.world.clock.currentGameMinutes;
  }

  private get place(): string {
    return this.host.locationLabel(this.resident?.atLocationId ?? this.authored?.homeLocationId ?? "");
  }

  private nearby(radius = 6): ResidentRuntime[] {
    const resident = this.resident;
    if (!resident) return [];
    return [...this.host.world.residents.values()].filter((other) =>
      other.state.id !== this.id &&
      Math.max(Math.abs(other.tile[0] - resident.tile[0]), Math.abs(other.tile[1] - resident.tile[1])) <= radius,
    );
  }

  private nameOf(id: string): string {
    return this.host.roster.get(id)?.name ?? (id === "player" ? this.host.playerName : id);
  }

  private relationshipFor(other: string): Relationship | undefined {
    return this.resident?.state.relationships.find((relationship) => relationship.towards === other);
  }

  private householdHistory(): string {
    const authored = this.authored;
    if (!authored) return "";
    return this.host.world.households.find((household) => household.id === authored.householdId)?.sharedHistory ?? "";
  }

  private routineSummary(): string {
    const authored = this.authored;
    if (!authored) return "";
    return authored.routine.map((slot) => {
      const from = String(Math.floor(slot.from / 60)).padStart(2, "0") + ":" + String(slot.from % 60).padStart(2, "0");
      const to = String(Math.floor(slot.to / 60)).padStart(2, "0") + ":" + String(slot.to % 60).padStart(2, "0");
      return `${from}-${to} ${slot.activity} at ${this.host.locationLabel(slot.locationId)}`;
    }).join("; ");
  }

  private fallbackIdentity(): ResidentIdentity {
    const authored = this.authored;
    return {
      age: 28 + Math.floor(hash01(this.id) * 42),
      pronouns: "they/them",
      voice: `${authored?.personality ?? "Reserved."} Speaks in plain, concrete sentences. Says less than they think.`,
      mannerisms: ["keeps their hands busy while talking"],
      values: [authored?.role ?? "keeping the town steady"],
      desires: [authored?.backstory ?? "a quiet life"],
      fears: ["being seen too clearly"],
      contradiction: "Wants company and keeps a careful distance from it.",
      sampleLines: [],
      dailyRhythm: this.routineSummary(),
      socialStyle: authored?.personality ?? "Warm once trust is earned.",
      formativeMemories: [],
      dialogueExamples: [],
      avoidTopics: ["modern therapy talk"],
      voiceVersion: 4,
    };
  }

  async ensureIdentity(): Promise<ResidentIdentity> {
    const cached = this.host.life.identities[this.id];
    if (cached && (cached.voiceVersion ?? 1) >= 4) return cached;
    if (this.identityPromise) return this.identityPromise;
    this.identityPromise = this.generateIdentity();
    return this.identityPromise;
  }

  private async generateIdentity(): Promise<ResidentIdentity> {
    const authored = this.authored;
    if (!authored) return this.fallbackIdentity();
    const household = this.host.world.households.find((entry) => entry.id === authored.householdId);
    const family = household?.members.map((id) => this.nameOf(id)).join(", ") ?? "nobody";
    const people = [...this.host.roster.values()]
      .filter((other) => other.id !== authored.id)
      .map((other) => `${other.name} (${other.role}, ${other.householdId === authored.householdId ? "family" : "town"})`)
      .slice(0, 24)
      .join("; ");
    const facts = authored.knowledge
      .filter((id) => !this.host.isSecretClue(id))
      .map((id) => this.host.clueDescription(id))
      .filter(Boolean)
      .join(" ");
    try {
      const baseSystem = [
        "You are writing a character card for a resident of Oddhaven, a small lake town in Oregon in 1988.",
        "This is not a chatbot persona. It is a person with a history, a body, a voice, and contradictions.",
        "Use only the facts below. Do not invent mystery facts, crimes, or events that contradict them.",
        "The sample lines must sound like this person speaking, not like a narrator.",
        "",
        `Name: ${authored.name}`,
        `Role: ${authored.role}`,
        `Personality: ${authored.personality}`,
        `Backstory: ${authored.backstory}`,
        `Household: ${family}. Shared history: ${household?.sharedHistory ?? "none"}`,
        `Home: ${this.host.locationLabel(authored.homeLocationId)}. Work: ${this.host.locationLabel(authored.workplaceLocationId)}.`,
        `Daily routine: ${this.routineSummary()}`,
        `Public facts they know: ${facts || "nothing specific"}`,
        `Their account of Arthur Bell: ${authored.belief}`,
        `Secrets they keep: ${authored.secrets.join(" ") || "none"}`,
        `People in town: ${people}`,
        "",
        "Write the character card as a person, not a list of adjectives. The contradiction should be a real tension in how they live.",
        "Voice must be concrete mechanics, not a literary description. Bad: 'Measured and low, with the flat vowels of someone who left and came back.' Good: 'Short sentences. Says mm instead of yes. Stops before the point. Never says the word feelings.'",
        "socialStyle: plain terms for how they treat strangers, friends, and people they dislike. No therapy words.",
        "Write three short exchanges in dialogueExamples. The player line is ordinary. The character reply is one or two short sentences. Include a refusal, a mundane answer, and a question back. Do not explain feelings. No em dashes. No assistant talk.",
        "Dialogue examples must not mention Arthur Bell, the case, the bicycle, the archive, the mine, the forged grant, or any mystery fact. Use weather, work, food, money, a neighbor, or a small favor.",
        "Sample lines must be ordinary speech, not novel dialogue or quotable aphorisms. At least one refusal, one plain answer, one question, one line about another person.",
        VOICE_RULES,
        "Formative memories should name specific people from the list and describe one small, concrete shared moment. Do not reveal secrets in them. Do not put mystery facts in them.",
      ].join("\n");
      const caseTerms = /arthur|bell|bicycle|archive|forged grant|mine shaft|depot record/i;
      const normalize = (value: z.input<typeof identitySchema>): ResidentIdentity => ({
        ...value,
        sampleLines: (value.sampleLines ?? [])
          .map(cleanDialogue)
          .filter((line) => line && !caseTerms.test(line)),
        dialogueExamples: (value.dialogueExamples ?? [])
          .map((example) => ({
            player: cleanDialogue(example.player),
            character: cleanDialogue(example.character),
          }))
          .filter((example) =>
            example.player && example.character &&
            !caseTerms.test(example.player) && !caseTerms.test(example.character)),
        avoidTopics: value.avoidTopics ?? [],
        formativeMemories: (value.formativeMemories ?? [])
          .filter((memory) => !caseTerms.test(memory.memory)),
        voiceVersion: 4,
      });
      let best: ResidentIdentity | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await this.host.provider.complete({
          label: `identity:${this.id}${attempt ? ":retry" : ""}`,
          priority: "background",
          system: attempt === 0
            ? baseSystem
            : `${baseSystem}\n\n# Correction\nYour dialogue examples or memories mentioned the case. Rewrite the whole card. Dialogue examples must be about ordinary life. Do not mention Arthur Bell, the bicycle, the archive, the mine, the grant, or the depot record.`,
          messages: [{ role: "user", content: "Write the character card." }],
          responseSchema: identitySchema,
          maxTokens: 700,
          temperature: 0.7,
          reasoningEffort: "none",
        });
        const candidate = normalize(result.value);
        if (!best || candidate.dialogueExamples.length > best.dialogueExamples.length) best = candidate;
        if (candidate.dialogueExamples.length >= 3) break;
      }
      if (!best) throw new Error("no identity returned");
      this.host.life.identities[this.id] = best;
      this.seedFormativeMemories(best);
      return best;
    } catch (error) {
      console.error(`Identity failed for ${this.id}:`, (error as Error).message);
      const fallback = this.fallbackIdentity();
      this.host.life.identities[this.id] = fallback;
      return fallback;
    }
  }

  private seedFormativeMemories(identity: ResidentIdentity): void {
    const resident = this.resident;
    if (!resident) return;
    for (const entry of identity.formativeMemories) {
      if (resident.state.memories.some((memory) => memory.summary === entry.memory)) continue;
      this.host.remember(this.id, entry.memory, {
        tag: "history",
        importance: 7,
        kind: "observation",
        participants: entry.about ? [entry.about] : [],
      });
    }
  }

  private readonly embeddingCache = new Map<string, number[]>();

  private async embedAll(texts: string[]): Promise<number[][] | undefined> {
    const embed = this.host.provider.embed;
    if (!embed) return undefined;
    const missing = [...new Set(texts.filter((text) => !this.embeddingCache.has(text)))];
    if (missing.length > 0) {
      try {
        const vectors = await embed.call(this.host.provider, missing);
        missing.forEach((text, index) => {
          const vector = vectors[index];
          if (vector && vector.length) this.embeddingCache.set(text, vector);
        });
        if (this.embeddingCache.size > 4000) this.embeddingCache.clear();
      } catch (error) {
        console.error(`Embedding failed for ${this.id}:`, (error as Error).message);
        return undefined;
      }
    }
    const vectors = texts.map((text) => this.embeddingCache.get(text));
    return vectors.every((vector): vector is number[] => Boolean(vector)) ? vectors : undefined;
  }

  async retrieve(query: string, limit = 12): Promise<Memory[]> {
    const resident = this.resident;
    if (!resident) return [];
    const candidates = resident.state.memories.slice(-220);
    if (candidates.length === 0) return [];
    const queryTokens = tokens(query);
    const scored = candidates.map((memory) => {
      const memoryTokens = tokens(memory.summary);
      let overlap = 0;
      for (const token of queryTokens) if (memoryTokens.has(token)) overlap++;
      const relevance = queryTokens.size && memoryTokens.size
        ? overlap / Math.sqrt(queryTokens.size * memoryTokens.size)
        : 0;
      const participantBoost = (memory.participants ?? []).some((id) =>
        query.toLowerCase().includes(this.nameOf(id).toLowerCase())) ? 0.25 : 0;
      const ageMinutes = Math.max(0, this.now - (memory.lastAccessAt ?? memory.atGameMinutes));
      const recency = Math.pow(0.995, ageMinutes / 60);
      const importance = (memory.importance ?? Math.round(memory.salience * 10)) / 10;
      return { memory, relevance: relevance + participantBoost, recency, importance };
    });
    const pre = [...scored]
      .sort((a, b) => (b.relevance + b.importance + b.recency) - (a.relevance + a.importance + a.recency))
      .slice(0, 32);
    let semantic: number[] | undefined;
    if (this.host.provider.embed) {
      const vectors = await this.embedAll([query, ...pre.map((entry) => entry.memory.summary)]);
      if (vectors) {
        const queryVector = vectors[0]!;
        semantic = pre.map((_, index) => Math.max(0, cosine(queryVector, vectors[index + 1]!)));
      }
    }
    const maxRelevance = Math.max(1e-6, ...(semantic ?? pre.map((entry) => entry.relevance)));
    const maxImportance = Math.max(1e-6, ...pre.map((entry) => entry.importance));
    const maxRecency = Math.max(1e-6, ...pre.map((entry) => entry.recency));
    const ranked = pre.map((entry, index) => ({
      memory: entry.memory,
      score: 0.5 * ((semantic ? semantic[index]! : entry.relevance) / maxRelevance) +
        0.3 * (entry.importance / maxImportance) +
        0.2 * (entry.recency / maxRecency),
    })).sort((a, b) => b.score - a.score).slice(0, limit);
    for (const entry of ranked) entry.memory.lastAccessAt = this.now;
    return ranked.map((entry) => entry.memory);
  }

  private relationshipBlock(): string {
    const resident = this.resident;
    if (!resident) return "- none";
    const rows = resident.state.relationships
      .map((relationship) => ({ relationship, name: this.nameOf(relationship.towards) }))
      .sort((a, b) => (b.relationship.trust + b.relationship.affection) - (a.relationship.trust + a.relationship.affection))
      .slice(0, 16)
      .map(({ relationship, name }) =>
        `- ${name}: trust ${relationship.trust.toFixed(2)}, affection ${relationship.affection.toFixed(2)}, respect ${relationship.respect.toFixed(2)}, familiarity ${relationship.familiarity.toFixed(2)}, fear ${relationship.fear.toFixed(2)}, obligation ${relationship.obligation.toFixed(2)}, attraction ${relationship.attraction.toFixed(2)}, resentment ${relationship.resentment.toFixed(2)}`);
    return rows.length ? rows.join("\n") : "- none yet";
  }

  private beliefBlock(): string {
    const resident = this.resident;
    if (!resident || resident.state.beliefs.length === 0) return "- none yet";
    return [...resident.state.beliefs]
      .sort((a, b) => (b.confidence + b.emotionalWeight) - (a.confidence + a.emotionalWeight))
      .slice(0, 8)
      .map((belief) => {
        const source = belief.provenance.observedDirectly
          ? "saw it yourself"
          : belief.provenance.toldBy
            ? `heard from ${this.nameOf(belief.provenance.toldBy)}`
            : "source uncertain";
        return `- ${belief.claim} (confidence ${belief.confidence.toFixed(2)}, ${source}, ${belief.secrecy})`;
      })
      .join("\n");
  }

  private knowledgeBlock(revealSecrets: boolean): string {
    const authored = this.authored;
    if (!authored) return "- none";
    const facts = authored.knowledge
      .filter((id) => !this.host.isSecretClue(id))
      .map((id) => `- ${this.host.clueDescription(id) ?? id}`)
      .join("\n");
    const secrets = revealSecrets
      ? authored.secrets.map((secret) => `- ${secret}`).join("\n")
      : "- withheld until trust is earned";
    return [
      "Facts you know firsthand:",
      facts || "- nothing specific",
      "Secrets you keep (never state outright unless the story forces it):",
      secrets || "- none",
      `Your account of Arthur Bell, which may be wrong: ${authored.belief}`,
    ].join("\n");
  }

  private situationBlock(): string {
    const resident = this.resident;
    const nearby = this.nearby(6).map((other) => this.nameOf(other.state.id));
    const needs = this.host.needs.get(this.id);
    const plan = resident?.state.plan.map((action) => action.kind).join(", ") || "none";
    const player = this.host.playerBond(this.id);
    return [
      `It is ${formatClock(this.host.world.clock.snapshot())}. You are at ${this.place}.`,
      nearby.length ? `Nearby: ${nearby.join(", ")}.` : "Nearby: nobody.",
      needs ? `Needs (100 satisfied): energy ${Math.round(needs.energy)}, hunger ${Math.round(needs.hunger)}, social ${Math.round(needs.social)}, curiosity ${Math.round(needs.curiosity)}, security ${Math.round(needs.security)}.` : "",
      `Your current plan: ${plan}.`,
      `Money: ${Math.round(this.host.life.wallets[this.id] ?? 0)}.`,
      `The player, ${this.host.playerName}: affection ${player.affection.toFixed(2)}, trust ${player.trust.toFixed(2)}${player.met ? ", you have spoken with them" : ", you have not spoken with them"}.`,
    ].filter(Boolean).join("\n");
  }

  private async memoryBlock(query: string): Promise<string> {
    const memories = await this.retrieve(query, 12);
    if (memories.length === 0) return "- none yet";
    return memories.map((memory) => {
      const day = Math.floor(memory.atGameMinutes / 1440);
      const hour = Math.floor((memory.atGameMinutes % 1440) / 60);
      const minute = memory.atGameMinutes % 60;
      return `- [day ${day}, ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}] ${memory.summary}`;
    }).join("\n");
  }

  async buildSystem(
    task: string,
    query: string,
    extra: string[] = [],
    options: { revealSecrets?: boolean; speechTask?: boolean } = {},
  ): Promise<string> {
    const identity = await this.ensureIdentity();
    const authored = this.authored;
    const memories = await this.memoryBlock(query);
    const name = authored?.name ?? this.id;
    const examples = identity.dialogueExamples.length
      ? identity.dialogueExamples.map((example) =>
          `Player: "${example.player}"\n${name}: "${example.character}"`).join("\n")
      : identity.sampleLines.map((line) => `${name}: "${line}"`).join("\n");
    return [
      "# Who you are",
      `You are ${name}, ${identity.age}, ${authored?.role ?? "a resident"} in Oddhaven, Oregon, 1988. ${identity.pronouns}.`,
      `You live at ${this.host.locationLabel(authored?.homeLocationId ?? "")}. Household: ${this.householdHistory() || "none"}.`,
      authored?.backstory ?? "",
      `Values: ${identity.values.join("; ")}`,
      `Desires: ${identity.desires.join("; ")}`,
      `Fears: ${identity.fears.join("; ")}`,
      `Contradiction: ${identity.contradiction}`,
      "",
      "# What you know",
      this.knowledgeBlock(options.revealSecrets ?? false),
      "",
      "# What you believe",
      "These are your own working beliefs. They can be wrong. Direct facts outrank them.",
      this.beliefBlock(),
      "",
      "# People",
      this.relationshipBlock(),
      "",
      "# What you remember",
      memories,
      "",
      "# What you want now",
      `Goals: ${this.resident?.state.goals.map((goal) => goal.description).join(" ") || "none"}`,
      this.situationBlock(),
      "",
      "# How you speak",
      `Rhythm: ${identity.voice}`,
      `Social style: ${identity.socialStyle}`,
      `Tics: ${identity.mannerisms.join("; ")}`,
      `You avoid: ${identity.avoidTopics.join("; ")}`,
      examples ? `Examples of your voice:\n${examples}` : "",
      "",
      "# Roleplay contract",
      "- You are one person in a conversation, not a narrator or writing partner.",
      "- Never speak for the player, describe their actions, or write stage directions.",
      "- Answer in one or two short sentences. One beat per turn.",
      "- Do not wrap your speech in quotation marks.",
      "- Do not mention prompts, models, schemas, or game systems.",
      "- Do not summarize the conversation or explain the subtext.",
      "",
      "# Voice rules",
      "- 1988 small-town register. Short, plain, concrete.",
      "- Never use em dashes or semicolons.",
      "- Never use \"not X but Y\", therapy words, or assistant phrases.",
      "- No narration, no summarizing, no speeches.",
      ...extra,
      "",
      "# Task",
      task,
      options.speechTask
        ? [
            "",
            "# Final voice check",
            `Answer as ${name}. Plain words. Short sentences. No em dashes. No semicolons. No \"not X but Y\". No therapy or office words. No assistant phrases. Answer the question, add one concrete detail, stop.`,
          ].join("\n")
        : "",
    ].filter((line) => line !== undefined && line !== "").join("\n");
  }

  async decide(): Promise<NPCAction | undefined> {
    const resident = this.resident;
    if (!resident) return undefined;
    const query = [
      this.place,
      ...this.nearby(6).map((other) => this.nameOf(other.state.id)),
      resident.state.plan.map((action) => action.kind).join(" "),
      this.host.needs.get(this.id)?.social ? "company" : "",
    ].join(" ");
    const system = await this.buildSystem([
      "Choose one action you would plausibly take in the next few minutes.",
      "Prefer continuing your current plan. Only speak if there is a reason.",
      "Actions: move_to (place id), approach (person), talk_to (person + message), wait, observe, inspect, interact, recall.",
      "Return JSON matching the schema. Do not narrate.",
    ].join("\n"), query);
    try {
      const result = await this.host.provider.complete({
        label: this.id,
        priority: "background",
        system,
        messages: [{ role: "user", content: "What do you do?" }],
        responseSchema: npcActionSchema,
        maxTokens: 260,
        temperature: 0.8,
        reasoningEffort: "none",
      });
      return result.value;
    } catch (error) {
      console.error(`Decision failed for ${this.id}:`, (error as Error).message);
      return undefined;
    }
  }

  async speak(history: Turn[], situation = ""): Promise<{ line: string; end: boolean }> {
    const last = history.at(-1)?.text ?? "";
    const system = await this.buildSystem([
      "Reply as yourself to the last spoken line.",
      "One or two short spoken lines, under 30 words. Do not narrate.",
      "If the exchange has reached a natural end, set end true.",
      situation,
    ].filter(Boolean).join("\n"), last, [], { speechTask: true });
    try {
      const result = await this.host.provider.complete({
        label: `speech:${this.id}`,
        priority: "interactive",
        system,
        messages: history.length
          ? history.map((turn) => ({ role: turn.speakerId === this.id ? "assistant" as const : "user" as const, content: turn.text }))
          : [{ role: "user", content: "Begin." }],
        responseSchema: speechSchema,
        maxTokens: 160,
        temperature: 0.75,
        reasoningEffort: "none",
      });
      const raw = result.value.line;
      let line = cleanDialogue(raw);
      if (hasAssistantTell(raw)) {
        try {
          const retry = await this.host.provider.complete({
            label: `speech-retry:${this.id}`,
            priority: "interactive",
            system: `${system}\n\n# Correction\nYour last line sounded like an assistant. Rewrite it as ${this.authored?.name ?? this.id}. One or two short sentences. Plain words. No em dashes. No therapy talk. Answer the same thing.`,
            messages: [{ role: "user", content: `Bad line: ${raw}\nRewrite it.` }],
            responseSchema: speechSchema,
            maxTokens: 140,
            temperature: 0.7,
            reasoningEffort: "none",
          });
          line = cleanDialogue(retry.value.line);
        } catch {
          // Keep the cleaned original.
        }
      }
      return { line, end: Boolean(result.value.end) };
    } catch (error) {
      console.error(`Speech failed for ${this.id}:`, (error as Error).message);
      return { line: "", end: true };
    }
  }

  async considerSocial(otherId: string): Promise<string | undefined> {
    const otherName = this.nameOf(otherId);
    const task = [
      `You are standing beside ${otherName}.`,
      "Decide whether to start a conversation. If yes, give one short spoken line.",
      "If you would rather keep to yourself, set initiate false and leave line empty.",
      "Return JSON with initiate and line.",
    ].join("\n");
    const system = await this.buildSystem(task, `${otherName} nearby conversation`, [], { revealSecrets: false, speechTask: true });
    try {
      const result = await this.host.provider.complete({
        label: `social:${this.id}`,
        priority: "background",
        system,
        messages: [{ role: "user", content: "Do you speak?" }],
        responseSchema: z.object({
          initiate: z.boolean(),
          line: z.string().max(220).default(""),
        }),
        maxTokens: 120,
        temperature: 0.75,
        reasoningEffort: "none",
      });
      const line = cleanDialogue(result.value.line ?? "");
      return result.value.initiate && line ? line : undefined;
    } catch (error) {
      console.error(`Social consideration failed for ${this.id}:`, (error as Error).message);
      return undefined;
    }
  }

  async judge(actorId: string, kind: IntentionKind, line: string): Promise<{ accept: boolean; reply: string; end: boolean }> {
    const actorName = this.nameOf(actorId);
    const task = [
      `${actorName} says to you: "${line}"`,
      `They are making a ${kind} toward you.`,
      "Decide whether you accept, and reply in character. Consider your relationship, needs, mood, and memories.",
      "If you accept, say yes naturally. If not, decline naturally. Do not narrate.",
      "Return JSON with accept, reply, and end.",
    ].join("\n");
    const system = await this.buildSystem(task, `${actorName} ${kind} ${line}`, [], { speechTask: true });
    try {
      const result = await this.host.provider.complete({
        label: `judge:${this.id}`,
        priority: "interactive",
        system,
        messages: [{ role: "user", content: line }],
        responseSchema: judgmentSchema,
        maxTokens: 180,
        temperature: 0.7,
        reasoningEffort: "none",
      });
      const raw = result.value.reply;
      let reply = cleanDialogue(raw);
      if (hasAssistantTell(raw)) {
        try {
          const retry = await this.host.provider.complete({
            label: `judge-retry:${this.id}`,
            priority: "interactive",
            system: `${system}\n\n# Correction\nYour last line sounded like an assistant. Rewrite it as ${this.authored?.name ?? this.id}. One or two short sentences. Plain words. No em dashes. No therapy talk. Answer the same thing.`,
            messages: [{ role: "user", content: `Bad line: ${raw}\nRewrite it.` }],
            responseSchema: judgmentSchema,
            maxTokens: 160,
            temperature: 0.7,
            reasoningEffort: "none",
          });
          reply = cleanDialogue(retry.value.reply);
        } catch {
          // Keep the cleaned original.
        }
      }
      return { accept: result.value.accept, reply, end: Boolean(result.value.end) };
    } catch (error) {
      console.error(`Judgment failed for ${this.id}:`, (error as Error).message);
      const tie = this.relationshipFor(actorId)?.trust ?? 0;
      return { accept: tie >= 0.25, reply: tie >= 0.25 ? "All right. I can do that." : "Not today. I am sorry.", end: false };
    }
  }

  async reflect(): Promise<void> {
    const resident = this.resident;
    if (!resident || this.reflecting) return;
    const last = this.host.life.lastReflection[this.id] ?? 0;
    const recent = resident.state.memories.filter((memory) => memory.atGameMinutes > last);
    const weight = recent.reduce((sum, memory) => sum + (memory.importance ?? 5), 0);
    if (weight < 150 || this.now - last < 720) return;
    this.reflecting = true;
    try {
      const system = await this.buildSystem([
        "Here are your recent memories. Identify up to three salient questions about yourself and your relationships.",
        "Answer each with a short insight, and cite the memories that support it. Do not invent events.",
        "Return JSON with reflections.",
      ].join("\n"), recent.slice(-40).map((memory) => memory.summary).join(" "));
      const result = await this.host.provider.complete({
        label: `reflection:${this.id}`,
        priority: "background",
        system,
        messages: [{
          role: "user",
          content: recent.slice(-100).map((memory) => `- ${memory.summary}`).join("\n"),
        }],
        responseSchema: reflectionSchema,
        maxTokens: 500,
        temperature: 0.7,
        reasoningEffort: "none",
      });
      this.host.life.lastReflection[this.id] = this.now;
      for (const reflection of result.value.reflections) {
        this.host.remember(this.id, `${reflection.insight} (${reflection.evidence.join("; ")})`, {
          tag: "reflection",
          importance: 8,
          kind: "reflection",
        });
      }
    } catch (error) {
      console.error(`Reflection failed for ${this.id}:`, (error as Error).message);
    } finally {
      this.reflecting = false;
    }
  }

  async ensureDayPlan(): Promise<void> {
    if (this.planPromise) return this.planPromise;
    const resident = this.resident;
    if (!resident) return;
    const day = Math.floor(this.now / 1440);
    const existing = this.host.life.agentPlans[this.id];
    if (existing?.day === day) return;
    this.planPromise = this.planDay(day);
    try {
      await this.planPromise;
    } finally {
      this.planPromise = undefined;
    }
  }

  private async planDay(day: number): Promise<void> {
    const resident = this.resident;
    const authored = this.authored;
    if (!resident || !authored) return;
    const places = this.host.map.locations.map((location) => `${location.id} (${location.label})`).join(", ");
    try {
      const system = await this.buildSystem([
        "Plan your day in three to eight blocks. Each block has a start and end minute of the day, an activity, and a place id.",
        "Follow your routine where it still fits, but let your current goals and mood change it.",
        "Use only the listed place ids. Keep blocks contiguous and inside 0-1439.",
        `Places: ${places}`,
        "Return JSON with blocks.",
      ].join("\n"), `day plan ${this.place} ${resident.state.goals.map((goal) => goal.description).join(" ")}`);
      const result = await this.host.provider.complete({
        label: `plan:${this.id}`,
        priority: "background",
        system,
        messages: [{ role: "user", content: "Plan the day." }],
        responseSchema: planSchema,
        maxTokens: 500,
        temperature: 0.7,
        reasoningEffort: "none",
      });
      const slots = result.value.blocks
        .map((block) => {
          const place = this.host.map.locations.find((location) =>
            location.id === block.place || location.label.toLowerCase() === block.place.toLowerCase());
          if (!place) return undefined;
          return { from: block.from, to: block.to, activity: block.activity, locationId: place.id };
        })
        .filter((slot): slot is { from: number; to: number; activity: string; locationId: string } => Boolean(slot))
        .sort((a, b) => a.from - b.from);
      if (slots.length < 3) return;
      resident.routine.slots = slots;
      this.host.life.agentPlans[this.id] = { day, slots };
      this.host.remember(this.id, `I planned my day: ${slots.map((slot) => `${slot.activity} at ${this.host.locationLabel(slot.locationId)}`).join("; ")}.`, {
        tag: "plan",
        importance: 4,
        kind: "plan",
      });
    } catch (error) {
      console.error(`Plan failed for ${this.id}:`, (error as Error).message);
    }
  }
}