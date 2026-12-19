export type LifeAction =
  | "work"
  | "fish"
  | "rest"
  | "sleep"
  | "renovate"
  | "buy-coffee"
  | "buy-food"
  | "sell"
  | "business"
  | "festival"
  | "attend"
  | "date"
  | "gift"
  | "meet"
  | "link"
  | "theory";

export type Season = "spring" | "summer" | "autumn" | "winter";

export type Appointment = {
  id: string;
  residentName: string;
  place: string;
  time: string;
  status: string;
};

export type RelationshipView = {
  residentId: string;
  name: string;
  trust: number;
  affection: number;
  dating: boolean;
  canDate?: boolean;
  canGift?: boolean;
  dateReason?: string;
  giftReason?: string;
  giftLabel?: string;
  lately?: string;
};

export type Invitation = {
  id: string;
  residentId: string;
  residentName: string;
  place: string;
  placeLabel: string;
  time: string;
  dueGameMinutes: number;
  line: string;
  status: string;
  delivery: "spoken" | "note";
};

export type EventView = {
  name: string;
  place: string;
  time: string;
  active: boolean;
};

export type LinkView = {
  entryId: string;
  otherId: string;
};

export type PlayerStats = {
  money: number;
  energy: number;
  hunger: number;
  homeLevel: number;
  business: boolean;
  season: Season;
  locationId: string;
  inventory: Record<string, number>;
  relationships: RelationshipView[];
  appointments: Appointment[];
  invitations: Invitation[];
  events: EventView[];
  links: LinkView[];
  caseTitle: string;
  outcomes: string[];
  contradictions: string[];
  day: number;
};

export const SEASON_LABELS: Record<Season, string> = {
  spring: "Spring",
  summer: "Summer",
  autumn: "Autumn",
  winter: "Winter",
};

export function seasonForDay(day: number): Season {
  // The story opens in late-summer 1988, so day 0 is summer.
  const order = ["summer", "autumn", "winter", "spring"] as const;
  const index = Math.floor((day % 112) / 28);
  return order[index] ?? "summer";
}

export const ACTION_LABELS: Record<LifeAction, { label: string; hint: string }> = {
  work: { label: "Work", hint: "Take a shift" },
  fish: { label: "Fish", hint: "Cast from the pier" },
  rest: { label: "Rest", hint: "Recover at home" },
  sleep: { label: "Sleep", hint: "Until 07:00" },
  renovate: { label: "Renovate", hint: "Improve the house" },
  "buy-coffee": { label: "Coffee", hint: "$3" },
  "buy-food": { label: "Meal", hint: "$6" },
  sell: { label: "Sell", hint: "Market goods" },
  business: { label: "Business", hint: "$60 to start" },
  festival: { label: "Festival", hint: "Join the town" },
  attend: { label: "Attend", hint: "Scheduled event" },
  date: { label: "Date", hint: "Spend time together" },
  meet: { label: "Meet", hint: "Arrange to see them" },
  gift: { label: "Gift", hint: "Give something" },
  link: { label: "Link", hint: "Connect evidence" },
  theory: { label: "Theory", hint: "Write a conclusion" },
};

const BY_LOCATION: Record<string, LifeAction[]> = {
  cafe: ["work", "buy-coffee", "buy-food"],
  bakery: ["work", "buy-food"],
  market: ["work", "buy-food", "sell", "business"],
  clinic: ["work"],
  depot: ["work"],
  library: ["work"],
  "town-hall": ["work"],
  "post-office": ["work"],
  "sheriff-office": ["work"],
  "radio-station": ["work"],
  pier: ["fish"],
  "inherited-house": ["rest", "sleep", "renovate"],
  "town-square": ["festival"],
};

export function actionsFor(stats: PlayerStats): LifeAction[] {
  const location = stats.locationId;
  const actions = [...(BY_LOCATION[location] ?? [])];
  if (location === "town-square" && stats.day % 7 !== 5) {
    const index = actions.indexOf("festival");
    if (index >= 0) actions.splice(index, 1);
  }
  if (location === "inherited-house" && stats.homeLevel >= 3) {
    const index = actions.indexOf("renovate");
    if (index >= 0) actions.splice(index, 1);
  }
  const activeEvent = stats.events.find((event) => event.active && event.place === location);
  if (activeEvent) actions.push("attend");
  return actions;
}

export function inventoryItems(inventory: Record<string, number>): Array<{ id: string; name: string; qty: number }> {
  return Object.entries(inventory)
    .filter(([, qty]) => qty > 0)
    .map(([id, qty]) => ({
      id,
      qty,
      name: id
        .replace(/[-_]/g, " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase()),
    }));
}

export function statsFromMessage(message: Record<string, unknown>): PlayerStats {
  const inventory = (message.inventory ?? {}) as Record<string, number>;
  const season = typeof message.season === "string" && message.season in SEASON_LABELS
    ? (message.season as Season)
    : "summer";
  return {
    money: Number(message.money ?? 120),
    energy: Number(message.energy ?? 100),
    hunger: Number(message.hunger ?? 100),
    homeLevel: Number(message.homeLevel ?? 0),
    business: Boolean(message.business),
    season,
    locationId: String(message.locationId ?? ""),
    inventory,
    relationships: (message.relationships ?? []) as RelationshipView[],
    appointments: (message.appointments ?? []) as Appointment[],
    invitations: (message.invitations ?? []) as Invitation[],
    events: (message.events ?? []) as EventView[],
    links: (message.links ?? []) as LinkView[],
    caseTitle: String(message.caseTitle ?? ""),
    outcomes: (message.outcomes ?? []) as string[],
    contradictions: (message.contradictions ?? []) as string[],
    day: Number(message.day ?? 0),
  };
}

export const DEFAULT_STATS: PlayerStats = {
  money: 120,
  energy: 100,
  hunger: 100,
  homeLevel: 0,
  business: false,
  season: "summer",
  locationId: "",
  inventory: { notebook: 1, "house-key": 1 },
  relationships: [],
  appointments: [],
  invitations: [],
  events: [],
  links: [],
  caseTitle: "The Disappearance of Arthur Bell",
  outcomes: [],
  contradictions: [],
  day: 0,
};

export type Weather = {
  rain: boolean;
  mist: number;
  wind: number;
  label: string;
};

/** The station forecast follows a four-day cycle. Day zero is damp before the
 * afternoon rain even starts. */
export function weatherFor(day: number, hour: number): Weather {
  const cycle = ((day % 4) + 4) % 4;
  switch (cycle) {
    case 0:
      return hour >= 14 && hour < 19
        ? { rain: true, mist: 0.5, wind: 0.25, label: "afternoon rain" }
        : { rain: false, mist: 0.85, wind: 0.2, label: "damp" };
    case 1:
      return { rain: false, mist: 1, wind: 0.15, label: "mist" };
    case 2:
      return { rain: false, mist: 0.35, wind: 0.9, label: "windy overcast" };
    default:
      return hour >= 20 || hour < 2
        ? { rain: true, mist: 0.5, wind: 0.55, label: "late storm" }
        : { rain: false, mist: 0.45, wind: 0.4, label: "storm coming" };
  }
}

const WEEKDAY_BY_SHORT: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};

/** Clock line plus N game minutes, wrapped to the next day. */
export function addGameMinutes(clock: string, minutes: number): string {
  const match = clock.match(/(\d{1,2}):(\d{2})/);
  const hour = Number(match?.[1] ?? 12);
  const minute = Number(match?.[2] ?? 0);
  const total = (hour * 60 + minute + minutes) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** Next half-hour mark in game time, from the clock line. */
export function nextHalfHour(clock: string): string {
  const match = clock.match(/(\d{1,2}):(\d{2})/);
  const hour = Number(match?.[1] ?? 12);
  const minute = Number(match?.[2] ?? 0);
  const next = (Math.floor((hour * 60 + minute) / 30) + 1) * 30;
  const wrapped = next % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function weekdayFromClock(clock: string): string | null {
  return WEEKDAY_BY_SHORT[clock.slice(0, 3)] ?? null;
}
