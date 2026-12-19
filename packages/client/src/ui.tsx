import { Fragment, useEffect, useRef, useState } from "react";
import { weekdayFromClock, type Appointment, type EventView, type Invitation, type LinkView, type RelationshipView } from "./life.js";
export { ActionsBar } from "./ui/ActionsBar.js";
export { LifeHud } from "./ui/LifeHud.js";
import {
  WEEKDAY_NAMES,
  formatClock,
  snapshotFromGameMinutes,
  type JournalEntry,
  type RadioSegment,
  type ResidentMeta,
} from "@oddhaven/shared";

export type Panel = "journal" | "map" | "watch" | "radio" | null;

export function TopBar(props: {
  location: string;
  clock: string;
  day: number;
  frequency: string;
  connected: boolean;
}) {
  const weekday = weekdayFromClock(props.clock) ?? WEEKDAY_NAMES[props.day % 7] ?? "Monday";
  return (
    <div className="topbar">
      <div>
        <div className="place">{props.location}</div>
        <div className="clockline">
          {weekday}, {props.clock.slice(4)}
        </div>
      </div>
      <div className="topright">
        <span>
          <i className={`status-dot ${props.connected ? "" : "off"}`} />
          {props.connected ? "Live" : "Offline"}
        </span>
        <span>{props.frequency} FM</span>
      </div>
    </div>
  );
}

export function Tools(props: { active: Panel; onOpen: (panel: Exclude<Panel, null>) => void }) {
  const items: Array<{ id: Exclude<Panel, null>; label: string; key: string }> = [
    { id: "journal", label: "Journal", key: "J" },
    { id: "map", label: "Map", key: "M" },
    { id: "watch", label: "Watch", key: "T" },
    { id: "radio", label: "Radio", key: "R" },
  ];
  return (
    <div className="tools">
      {items.map((item) => (
        <button
          key={item.id}
          className={`tool ${props.active === item.id ? "active" : ""}`}
          onClick={() => props.onOpen(item.id)}
        >
          {item.label}
          <span className="key">{item.key}</span>
        </button>
      ))}
    </div>
  );
}

export function Dialogue(props: {
  selected: ResidentMeta | null;
  lines: Array<{ speakerId: string; speakerName: string; text: string }>;
  thinking: string | null;
  input: string;
  onInput: (value: string) => void;
  onSubmit: () => void;
}) {
  const { selected } = props;
  if (!selected) {
    return (
      <div className="hint">
        Click a resident to speak · Drag to pan · Scroll to zoom · C to recenter · Press / for commands
      </div>
    );
  }
  return (
    <div className="dialogue">
      <div className="dialogue-head">
        <span className="dialogue-name">{selected.name}</span>
        <span className="dialogue-role">{selected.role}</span>
      </div>
      <div className="dialogue-lines">
        {props.lines.length === 0 && (
          <p className="dialogue-line" style={{ color: "#7a6d58", fontStyle: "italic" }}>
            {selected.name} waits for you to speak.
          </p>
        )}
        {props.lines.map((line, index) => (
          <p key={index} className={`dialogue-line ${line.speakerId === "you" ? "you" : ""}`}>
            <span className="who">{line.speakerId === "you" ? "You" : line.speakerName}</span>
            {line.text}
          </p>
        ))}
        {props.thinking === selected.name && (
          <p className="dialogue-line thinking">{selected.name} is thinking…</p>
        )}
      </div>
      <form
        className="dialogue-input"
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        <input
          value={props.input}
          onChange={(event) => props.onInput(event.target.value)}
          placeholder={`Say something to ${selected.name}… or type / for commands`}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit">Speak</button>
      </form>
    </div>
  );
}

export function JournalPanel(props: {
  entries: JournalEntry[];
  heard: Array<{ id: string; speakerId: string; speakerName: string; text: string; at: number }>;
  roster: ResidentMeta[];
  links: LinkView[];
  contradictions: string[];
  outcomes: string[];
  caseTitle: string;
  onLink: (entryId: string, otherId: string) => void;
  onTheory: (text: string) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<"all" | JournalEntry["kind"]>("all");
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [theory, setTheory] = useState("");
  const names = new Map(props.roster.map((resident) => [resident.id, resident.name]));
  const labels: Record<JournalEntry["kind"], string> = {
    observation: "Observation",
    testimony: "Testimony",
    note: "Note",
    theory: "Theory",
  };
  const entries = [...props.entries]
    .filter((entry) => filter === "all" || entry.kind === filter)
    .sort((a, b) => b.atGameMinutes - a.atGameMinutes);
  const byId = new Map(props.entries.map((entry) => [entry.id, entry]));
  const linkedIds = (id: string) =>
    props.links
      .filter((link) => link.entryId === id || link.otherId === id)
      .map((link) => (link.entryId === id ? link.otherId : link.entryId))
      .filter((otherId) => byId.has(otherId));

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">Journal</span>
        <button className="panel-close" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div className="panel-body">
        <div className="case-title">{props.caseTitle}</div>
        <div className="freq-row" style={{ flexWrap: "wrap" }}>
          {(["all", "observation", "testimony", "note", "theory"] as const).map((kind) => (
            <button
              key={kind}
              className={`freq ${filter === kind ? "active" : ""}`}
              onClick={() => setFilter(kind)}
            >
              {kind === "all" ? "All" : labels[kind]}
            </button>
          ))}
        </div>

        {linkFrom && (
          <div className="link-banner">
            Linking from a {labels[byId.get(linkFrom)?.kind ?? "note"].toLowerCase()} — choose another entry.
            <button onClick={() => setLinkFrom(null)}>Cancel</button>
          </div>
        )}

        {props.contradictions.length > 0 && (
          <div className="journal-section">
            <div className="section-title">Contradictions</div>
            {props.contradictions.map((text, index) => (
              <div key={index} className="contradiction">{text}</div>
            ))}
          </div>
        )}

        {props.outcomes.length > 0 && (
          <div className="journal-section">
            <div className="section-title">Case outcomes</div>
            {props.outcomes.map((text, index) => (
              <div key={index} className="outcome">{text}</div>
            ))}
          </div>
        )}

        {entries.length === 0 && <p className="empty">Nothing written yet. Inspect a place, ask a question, or add a note.</p>}
        {entries.map((entry) => {
          const linked = linkedIds(entry.id);
          return (
            <div key={entry.id} className={`entry ${entry.kind}`}>
              <div className="entry-meta">
                <span>{labels[entry.kind]}</span>
                <span>
                  {entry.speakerId ? `${names.get(entry.speakerId) ?? "Unknown"} · ` : ""}
                  {formatClock(snapshotFromGameMinutes(entry.atGameMinutes))}
                </span>
              </div>
              <div className="entry-text">{entry.text}</div>
              {linked.length > 0 && (
                <div className="entry-links">
                  Linked: {linked.map((otherId) => {
                    const other = byId.get(otherId)!;
                    return `${labels[other.kind].toLowerCase()} — ${other.text.slice(0, 48)}${other.text.length > 48 ? "…" : ""}`;
                  }).join(" · ")}
                </div>
              )}
              <button
                className="entry-link-button"
                onClick={() => {
                  if (!linkFrom) {
                    setLinkFrom(entry.id);
                    return;
                  }
                  if (linkFrom !== entry.id) props.onLink(linkFrom, entry.id);
                  setLinkFrom(null);
                }}
              >
                {linkFrom === entry.id ? "Choose another…" : "Link"}
              </button>
            </div>
          );
        })}

        <div className="rule" />
        <div className="section-title">Write a theory</div>
        <form
          className="theory-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!theory.trim()) return;
            props.onTheory(theory.trim());
            setTheory("");
          }}
        >
          <input
            value={theory}
            onChange={(event) => setTheory(event.target.value)}
            placeholder="What do you think happened?"
            maxLength={400}
          />
          <button type="submit">Add</button>
        </form>
        <div className="rule" />
        <div className="entry-meta">
          <span>Heard around town</span>
          <span>{props.heard.length}</span>
        </div>
        {props.heard.length === 0 && <p className="empty">Nothing overheard yet. Stand near a conversation.</p>}
        {[...props.heard].reverse().slice(0, 12).map((line) => (
          <div key={line.id} className="heard-line">
            <span className="heard-speaker">{line.speakerName}</span>
            {line.text}
          </div>
        ))}
      </div>
    </div>
  );
}

type TownJson = {
  width: number;
  height: number;
  tilesets?: Array<{ firstgid: number; tilecount: number; columns: number; image: string; tilewidth: number; tileheight: number }>;
  layers: Array<{ name: string; type: string; data?: number[] }>;
};

/** Sample each tile's centre colour from the atlas so the minimap survives
 * any tile re-indexing by the art pass. */
async function buildPalette(map: TownJson): Promise<Record<number, string>> {
  const palette: Record<number, string> = {};
  const tileset = map.tilesets?.[0];
  if (!tileset) return palette;
  const image = new Image();
  image.src = `/assets/${tileset.image}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return palette;
  context.drawImage(image, 0, 0);
  for (let index = 0; index < tileset.tilecount; index++) {
    const column = index % tileset.columns;
    const row = Math.floor(index / tileset.columns);
    const x = column * tileset.tilewidth + Math.floor(tileset.tilewidth / 2);
    const y = row * tileset.tileheight + Math.floor(tileset.tileheight / 2);
    const data = context.getImageData(x, y, 1, 1).data;
    if (data[3] < 128) continue;
    palette[tileset.firstgid + index] = `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
  }
  return palette;
}

export function MapPanel(props: {
  playerTile: [number, number];
  location: string;
  marks: Array<{ label: string; location: string }>;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<TownJson | null>(null);
  const paletteRef = useRef<Record<number, string>>({});

  useEffect(() => {
    let cancelled = false;
    fetch("/assets/town.json")
      .then((response) => response.json())
      .then(async (json: TownJson) => {
        if (cancelled) return;
        mapRef.current = json;
        paletteRef.current = await buildPalette(json);
        if (!cancelled) draw();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.playerTile]);

  function draw() {
    const canvas = canvasRef.current;
    const map = mapRef.current;
    if (!canvas || !map) return;
    const scale = 3;
    canvas.width = map.width * scale;
    canvas.height = map.height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ground = map.layers.find((layer) => layer.name === "ground")?.data ?? [];
    const decor = map.layers.find((layer) => layer.name === "decor")?.data ?? [];
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const index = y * map.width + x;
        const decorTile = decor[index] ?? 0;
        const groundTile = ground[index] ?? 1;
        const palette = paletteRef.current;
        const tile = decorTile > 0 && palette[decorTile] ? decorTile : groundTile;
        ctx.fillStyle = palette[tile] ?? "#6d9a4e";
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    const [px, py] = props.playerTile;
    ctx.fillStyle = "#f4ecd8";
    ctx.fillRect(px * scale - 1, py * scale - 1, scale + 2, scale + 2);
    ctx.fillStyle = "#a05a3c";
    ctx.fillRect(px * scale, py * scale, scale, scale);
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">Map of Oddhaven</span>
        <button className="panel-close" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div className="panel-body">
        <canvas ref={canvasRef} className="minimap" />
        <div className="legend">
          <span><i style={{ background: "#3f7f9e" }} />Water</span>
          <span><i style={{ background: "#8a4b3c" }} />Buildings</span>
          <span><i style={{ background: "#a05a3c" }} />You</span>
        </div>
        <div className="rule" />
        <div className="entry-meta">
          <span>Current location</span>
          <span>{props.location}</span>
        </div>
        <div className="rule" />
        <div className="entry-meta">
          <span>Marks</span>
          <span>{props.marks.length}</span>
        </div>
        {props.marks.length === 0 && <p className="empty">No marks yet. Type /map mark Old tracks to label where you stand.</p>}
        {props.marks.map((mark) => (
          <div key={mark.label} className="mark">
            <span>{mark.label}</span>
            <span style={{ fontFamily: "var(--mono)", fontSize: 10, color: "#7a6d58" }}>{mark.location}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WatchPanel(props: {
  clock: string;
  day: number;
  reminders: Array<{ time: string; note: string }>;
  events: EventView[];
  appointments: Appointment[];
  invitations: Invitation[];
  onAcceptInvite: (invitation: Invitation) => void;
  onDeclineInvite: (invitation: Invitation) => void;
  onOpenPeople: () => void;
  onClose: () => void;
}) {
  const weekday = weekdayFromClock(props.clock) ?? WEEKDAY_NAMES[props.day % 7] ?? "Monday";
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">Wristwatch</span>
        <button className="panel-close" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div className="panel-body">
        <div className="watch-time">{props.clock.slice(4)}</div>
        <div className="watch-day">
          {weekday} · Day {props.day + 1}
        </div>
        {props.invitations.length > 0 && (
          <Fragment>
            <div className="entry-meta">
              <span>Invitations</span>
              <span>{props.invitations.length}</span>
            </div>
            {props.invitations.map((invitation) => (
              <div key={invitation.id} className="reminder invitation">
                <time>{invitation.time.slice(4)}</time>
                <span>
                  {invitation.residentName} · {invitation.placeLabel}
                  <em className="invitation-quote">“{invitation.line}”</em>
                </span>
                <div className="invite-actions">
                  <button onClick={() => props.onAcceptInvite(invitation)}>Accept</button>
                  <button onClick={() => props.onDeclineInvite(invitation)}>Decline</button>
                </div>
              </div>
            ))}
            <div className="rule" />
          </Fragment>
        )}
        <div className="rule" />
        <div className="entry-meta">
          <span>Appointments</span>
          <span>{props.appointments.length}</span>
          <button className="panel-close" onClick={props.onOpenPeople}>Arrange…</button>
        </div>
        {props.appointments.length === 0 && (
          <p className="empty">No appointments. Arrange one with a resident from the People panel.</p>
        )}
        {props.appointments.map((appointment) => (
          <div key={appointment.id} className={`reminder ${appointment.status}`}>
            <time>{appointment.time.slice(4)}</time>
            <span>
              {appointment.residentName} · {appointment.place}
              {appointment.status === "waiting"
                ? " · waiting for you"
                : appointment.status === "fulfilled"
                  ? " · met"
                  : appointment.status === "broken"
                    ? " · missed"
                    : appointment.status === "pending"
                      ? " · upcoming"
                      : ""}
            </span>
          </div>
        ))}
        <div className="rule" />
        <div className="entry-meta">
          <span>Town events</span>
          <span>{props.events.length}</span>
        </div>
        {props.events.length === 0 && (
          <p className="empty">No events scheduled yet. Radio Oddhaven announces them.</p>
        )}
        {props.events.map((event, index) => (
          <div key={index} className={`reminder ${event.active ? "active" : ""}`}>
            <time>{event.time}</time>
            <span>
              {event.name} · {event.place}
              {event.active ? " · now" : ""}
            </span>
          </div>
        ))}
        <div className="rule" />
        <div className="entry-meta">
          <span>Reminders</span>
          <span>{props.reminders.length}</span>
        </div>
        {props.reminders.length === 0 && (
          <p className="empty">Nothing set. Type /watch remind 23:45 Library to be reminded.</p>
        )}
        {props.reminders.map((reminder, index) => (
          <div key={index} className="reminder">
            <time>{reminder.time}</time>
            <span>{reminder.note}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function InvitationCard(props: {
  invitation: Invitation;
  raised?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const { invitation } = props;
  return (
    <div className={`invitation-card ${props.raised ? "raised" : ""}`} role="dialog" aria-live="polite">
      <div className="invitation-head">
        <span>{invitation.delivery === "note" ? "A note" : "An invitation"}</span>
        <span>{invitation.time}</span>
      </div>
      <div className="invitation-name">{invitation.residentName}</div>
      <p className="invitation-line">“{invitation.line}”</p>
      <div className="invitation-place">{invitation.placeLabel} · {invitation.time}</div>
      <div className="invitation-actions">
        <button onClick={props.onAccept}>Accept</button>
        <button onClick={props.onDecline}>Decline</button>
      </div>
    </div>
  );
}

export function RadioPanel(props: {
  frequency: string;
  segments: RadioSegment[];
  onTune: (frequency: string) => void;
  onClose: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [props.segments]);
  const visibleSegments =
    props.frequency === "103.9"
      ? props.segments.filter((segment) => segment.hostId === "unknown")
      : props.segments.filter(segment => segment.hostId !== "unknown");
  const labels: Record<string, string> = {
    news: "News",
    weather: "Weather",
    ads: "Advertisement",
    music: "Music",
    notices: "Community notice",
    "missing-person": "Missing person",
    "paranormal-call": "Late call",
  };
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">Portable radio</span>
        <button className="panel-close" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div className="panel-body">
        <div className="freq-row">
          {["91.7", "103.9"].map((frequency) => (
            <button
              key={frequency}
              className={`freq ${props.frequency === frequency ? "active" : ""}`}
              onClick={() => props.onTune(frequency)}
            >
              {frequency} FM
            </button>
          ))}
        </div>
        <div className="live">
          <span className="dot" /> {props.frequency === "91.7" ? "Radio Oddhaven · live" : "Unlicensed frequency"}
        </div>
        <div ref={scrollRef} style={{ maxHeight: "calc(100vh - 260px)", overflowY: "auto" }}>
          {visibleSegments.length === 0 && (
            <p className="empty">Static. The station broadcasts on the hour at 7, 12, 18 and 23.</p>
          )}
          {visibleSegments.map((segment) => (
            <div key={segment.id} className="segment">
              <div className="kind">
                {labels[segment.kind] ?? segment.kind} · {formatClock(snapshotFromGameMinutes(segment.atGameMinutes))}
                {segment.durationSeconds && ` · ${segment.durationSeconds}s`}
              </div>
              <p>{segment.transcript}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Toast(props: { text: string }) {
  return <div className="toast">{props.text}</div>;
}

export function TitleScreen(props: {
  name: string;
  onName: (name: string) => void;
  onEnter: () => void;
  status: "connecting" | "open" | "closed";
  entered: boolean;
}) {
  if (props.entered) return null;
  return (
    <div className="title-screen">
      <div className="title-inner">
        <div className="title-mark">A living town</div>
        <h1 className="title-name">ODDHAVEN</h1>
        <p className="title-sub">
          You inherited a house between a lake and a forest. The town has its own account of what happened here.
        </p>
        <form
          className="title-form"
          onSubmit={(event) => {
            event.preventDefault();
            props.onEnter();
          }}
        >
          <input
            value={props.name}
            onChange={(event) => props.onName(event.target.value)}
            placeholder="Your name"
            maxLength={24}
          />
          <button type="submit" onClick={props.onEnter}>
            {props.status === "open" ? "Enter" : "Connect"}
          </button>
        </form>
        <div className="title-foot">
          {props.status === "open"
            ? "Click a resident to talk · J journal · M map · T watch · R radio"
            : props.status === "connecting"
              ? "Connecting to the town…"
              : "The town is not answering. Start the server, then enter."}
        </div>
      </div>
    </div>
  );
}

export function CommandPalette(props: {
  commands: Array<{ usage: string; description: string }>;
  onPick: (usage: string) => void;
}) {
  return (
    <div className="commands">
      {props.commands.map((command) => (
        <button key={command.usage} className="command" onClick={() => props.onPick(command.usage)}>
          <code>{command.usage}</code>
          <span>{command.description}</span>
        </button>
      ))}
    </div>
  );
}

export function SpeechActions(props: {
  x: number;
  y: number;
  name: string;
  active: boolean;
  onIgnore: () => void;
  onDismiss: () => void;
  onReply: () => void;
  onEvidence: () => void;
}) {
  const left = Math.min(Math.max(props.x, 120), window.innerWidth - 120);
  const top = Math.min(Math.max(props.y + 8, 78), window.innerHeight - 96);
  return (
    <div className="speech-actions" style={{ left, top }}>
      <div className="speech-name">{props.name}</div>
      <div className="speech-chips">
        {props.active ? (
          <>
            <button className="speech-chip" onClick={props.onIgnore} title="Ignore and keep walking">
              <span className="chip-key">A</span> Ignore
            </button>
            <button className="speech-chip" onClick={props.onDismiss} title="End the exchange">
              <span className="chip-key">B</span> Dismiss
            </button>
            <button className="speech-chip primary" onClick={props.onReply} title="Reply">
              <span className="chip-key">C</span> Reply
            </button>
            <button className="speech-chip" onClick={props.onEvidence} title="Confide or confront with journal evidence">
              <span className="chip-key">D</span> Evidence
            </button>
          </>
        ) : (
          <button className="speech-chip primary" onClick={props.onReply} title="Speak to them">
            <span className="chip-key">C</span> Talk
          </button>
        )}
      </div>
    </div>
  );
}

export function Composer(props: {
  x: number;
  y: number;
  mode: "reply" | "command";
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [props.mode]);
  const width = Math.min(320, window.innerWidth - 24);
  const left = Math.min(Math.max(props.x, width / 2 + 12), window.innerWidth - width / 2 - 12);
  const below = props.y < 110;
  return (
    <div className={`composer ${below ? "below" : ""}`} style={{ left, top: props.y, width }}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        <input
          ref={ref}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          placeholder={props.placeholder}
          autoComplete="off"
          spellCheck={false}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              props.onCancel();
            }
          }}
        />
        <button type="submit">{props.mode === "command" ? "Run" : "Send"}</button>
      </form>
      <div className="composer-hint">
        {props.mode === "command" ? "/ command · Enter to run · Esc to close" : "Enter to send · Esc to close"}
      </div>
    </div>
  );
}

export function ResidentPortrait(props: { appearance?: number; scale?: number; className?: string }) {
  const index = typeof props.appearance === "number" ? Math.max(0, Math.min(7, props.appearance)) : 0;
  const scale = props.scale ?? 2;
  return (
    <span
      className={"portrait " + (props.className ?? "")}
      aria-hidden="true"
      style={{
        width: 24 * scale,
        height: 32 * scale,
        backgroundImage: "url(/assets/characters/char-" + index + ".png)",
        backgroundSize: 96 * scale + "px " + 128 * scale + "px",
        backgroundPosition: "0 0",
      }}
    />
  );
}

export function PeoplePanel(props: {
  relationships: RelationshipView[];
  roster: ResidentMeta[];
  places: Array<{ id: string; label: string }>;
  defaultPlace: string;
  defaultTime: string;
  onDate: (residentId: string) => void;
  onGift: (residentId: string) => void;
  onMeet: (residentId: string, place: string, time: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [meetFor, setMeetFor] = useState<string | null>(null);
  const [meetPlace, setMeetPlace] = useState(props.defaultPlace);
  const [meetTime, setMeetTime] = useState(props.defaultTime);
  const metaById = new Map((props.roster ?? []).map((resident) => [resident.id, resident]));
  const sorted = [...props.relationships].sort((a, b) => b.trust + b.affection - (a.trust + a.affection));
  const visible = query
    ? sorted.filter((person) => person.name.toLowerCase().includes(query.toLowerCase()))
    : sorted.filter((person) => person.canGift || person.trust > 0 || person.affection > 0 || person.dating || person.lately).slice(0, 14);
  const selected = visible.find((person) => person.residentId === selectedId) ?? visible[0] ?? null;
  const selectedMeta = selected ? metaById.get(selected.residentId) : undefined;
  const workplace = selectedMeta?.workplaceLocationId
    ? props.places.find((place) => place.id === selectedMeta.workplaceLocationId)?.label
    : undefined;
  return (
    <div className="panel people-panel">
      <div className="panel-head">
        <span className="panel-title">People</span>
        <button className="panel-close" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div className="panel-body people-body">
        <input
          className="dev-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a resident…"
        />
        <p className="people-hint">People you have met. Search to find anyone. Dates need 45% affection and 25% trust.</p>
        {visible.length === 0 && <p className="empty">No one here yet. Talk to a resident, or search a name.</p>}
        {visible.length > 0 && (
          <div className="people-layout">
            <div className="people-roster" aria-label="Residents">
              {visible.map((person) => {
                const meta = metaById.get(person.residentId);
                const active = selected?.residentId === person.residentId;
                return (
                  <button
                    key={person.residentId}
                    className={"roster-row " + (active ? "selected" : "")}
                    aria-pressed={active}
                    onClick={() => setSelectedId(person.residentId)}
                  >
                    <ResidentPortrait appearance={meta?.appearance} scale={1} />
                    <span className="roster-copy">
                      <span className="roster-name">{person.name}</span>
                      <span className="roster-role">{meta?.role ?? "Resident"}</span>
                      <span className="roster-stats">
                        <span>Trust {Math.floor(person.trust * 100)}%</span>
                        <span>Affection {Math.floor(person.affection * 100)}%</span>
                      </span>
                    </span>
                    {person.dating && <span className="roster-badge">Dating</span>}
                  </button>
                );
              })}
            </div>
            {selected && (
              <div className="people-detail">
                <div className="detail-head">
                  <ResidentPortrait appearance={selectedMeta?.appearance} scale={3} className="detail-portrait" />
                  <div className="detail-copy">
                    <div className="detail-name">{selected.name}</div>
                    <div className="detail-role">{selectedMeta?.role ?? "Resident"}</div>
                    {workplace && <div className="detail-place">{workplace}</div>}
                    {selected.dating && <span className="dating">Dating</span>}
                  </div>
                </div>
                <div className="detail-meters">
                  <div className="meter">
                    <span>Trust</span>
                    <div className="meter-track"><div className="meter-fill trust" style={{ width: Math.max(0, Math.min(100, selected.trust * 100)) + "%" }} /></div>
                    <span className="meter-value">{Math.floor(selected.trust * 100)}%</span>
                  </div>
                  <div className="meter">
                    <span>Affection</span>
                    <div className="meter-track"><div className="meter-fill affection" style={{ width: Math.max(0, Math.min(100, selected.affection * 100)) + "%" }} /></div>
                    <span className="meter-value">{Math.floor(selected.affection * 100)}%</span>
                  </div>
                </div>
                {selected.lately && <div className="person-lately">{selected.lately}</div>}
                <div className="person-actions">
                  <button
                    disabled={!selected.canDate}
                    title={selected.dateReason ?? "Spend an hour together"}
                    onClick={() => props.onDate(selected.residentId)}
                  >
                    Date
                  </button>
                  <button
                    disabled={!selected.canGift}
                    title={selected.giftReason ?? "Give a gift"}
                    onClick={() => props.onGift(selected.residentId)}
                  >
                    Gift{selected.giftLabel && " · " + selected.giftLabel}
                  </button>
                  <button
                    title="Arrange a meeting"
                    onClick={() => {
                      setMeetFor(selected.residentId);
                      setMeetPlace(props.defaultPlace);
                      setMeetTime(props.defaultTime);
                    }}
                  >
                    Meet
                  </button>
                </div>
                <div className="social-reason" aria-live="polite">
                  {[...new Set([selected.giftReason, selected.dateReason])].filter(Boolean).join(" ")}
                </div>
                {meetFor === selected.residentId && (
                  <form
                    className="meet-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!/^\d{1,2}:\d{2}$/.test(meetTime)) return;
                      props.onMeet(selected.residentId, meetPlace, meetTime);
                      setMeetFor(null);
                    }}
                  >
                    <select value={meetPlace} onChange={(event) => setMeetPlace(event.target.value)}>
                      {props.places.map((place) => (
                        <option key={place.id} value={place.id}>{place.label}</option>
                      ))}
                    </select>
                    <input value={meetTime} onChange={(event) => setMeetTime(event.target.value)} placeholder="HH:MM" />
                    <button type="submit">Arrange</button>
                    <button type="button" onClick={() => setMeetFor(null)}>Cancel</button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

type DevResident = {
  id: string;
  name?: string;
  location?: string;
  status?: string;
  trust?: number;
  knowledge?: string[];
  memories?: Array<{ summary?: string; atGameMinutes?: number }>;
  goals?: Array<{ description?: string; status?: string }>;
  plan?: Array<{ kind?: string }>;
  needs?: Record<string, number>;
  relationships?: Array<{ towards?: string; trust?: number }>;
  beliefs?: Array<{ claim?: string; confidence?: number }>;
};

type DevAccount = {
  source?: string;
  listener?: string;
  text?: string;
  at?: number;
  confidence?: number;
  private?: boolean;
};

export function DevView(props: { onClose: () => void }) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetch("/dev")
        .then((response) => response.json())
        .then((json) => {
          if (!cancelled) setData(json as Record<string, unknown>);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const player = (data?.player ?? {}) as Record<string, unknown>;
  const metrics = (data?.metrics ?? {}) as Record<string, unknown>;
  const residents = ((data?.residents ?? []) as DevResident[])
    .filter((resident) => !query || (resident.name ?? resident.id).toLowerCase().includes(query.toLowerCase()));
  const accounts = (data?.accounts ?? []) as DevAccount[];
  const events = (data?.worldEvents ?? []) as string[];
  const commitments = (data?.commitments ?? []) as Array<Record<string, unknown>>;
  const investigation = (data?.investigation ?? {}) as {
    stage?: string;
    next?: number;
    history?: Array<{ at?: number; id?: string; place?: string; text?: string }>;
  };
  const director = data?.director as {
    mode: string; connections?: { name: string; met: number }[]; plans?: number;
    shifts?: number; case?: string; lastEvent?: string; outcomes?: string[];
  } | undefined;
  const archiveGuard = data?.archiveGuard;
  const decisions = (data?.decisions ?? []) as Array<Record<string, unknown>>;
  const ledger = (data?.ledger ?? null) as Record<string, unknown> | null;

  return (
    <div className="panel dev-panel">
      <div className="panel-head">
        <span className="panel-title">Developer view</span>
        <button className="panel-close" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div className="panel-body">
        <div className="dev-grid">
          <span>Clock</span><span>{String(data?.clock ?? "—")}</span>
          <span>Player</span><span>{String(player.name ?? "—")} @ {String(player.locationId ?? "—")}</span>
          <span>Money</span><span>{String(player.money ?? "—")}</span>
          <span>Energy / Hunger</span><span>{String(player.energy ?? "—")} / {String(player.hunger ?? "—")}</span>
          <span>Home level</span><span>{String(player.homeLevel ?? "—")}</span>
        </div>

        {director && <>
          <div className="section-title">Director · {director.mode}</div>
          {director.mode !== "off" && <div className="dev-grid">
            <span>Connections</span><span>{director.connections?.map(c => c.name).join(", ") || "None yet"}</span>
            <span>Plans</span><span>{director.plans}</span>
            <span>Recent shifts</span><span>{director.shifts}</span>
            <span>Case</span><span>{director.case}</span>
            <span>Last outcome</span><span>{director.outcomes?.at(-1) ?? "Unresolved"}</span>
            <span>Last event</span><span>{director.lastEvent ?? "None"}</span>
          </div>}
        </>}
        {Object.keys(metrics).length > 0 && (
          <>
            <div className="section-title">Metrics</div>
            <div className="dev-grid">
              {Object.entries(metrics).slice(0, 12).map(([key, value]) => (
                <Fragment key={key}>
                  <span>{key}</span>
                  <span>{String(value)}</span>
                </Fragment>
              ))}
            </div>
          </>
        )}

        {accounts.length > 0 && (
          <>
            <div className="section-title">Account ledger ({accounts.length})</div>
            {accounts.slice(-10).reverse().map((account, index) => (
              <div key={index} className="dev-row">
                <b>{account.source}</b> → {account.listener}: {account.text}
                {account.at !== undefined ? " · " + formatClock(snapshotFromGameMinutes(Number(account.at))) : ""}
                {account.confidence !== undefined ? " · " + Math.round(Number(account.confidence) * 100) + "%" : ""}
                {account.private ? " · private" : ""}
              </div>
            ))}
          </>
        )}

        <div className="section-title">Investigation · {investigation.stage ?? "—"}</div>
        <div className="dev-grid">
          <span>Next beat</span><span>{String(investigation.next ?? "—")}</span>
          <span>Archive guard</span><span>{String(archiveGuard ?? "—")}</span>
        </div>
        {(investigation.history ?? []).slice(-8).reverse().map((entry, index) => (
          <div key={index} className="dev-row">
            {entry.at !== undefined ? formatClock(snapshotFromGameMinutes(Number(entry.at))) + " · " : ""}
            {entry.place ?? entry.id ?? ""}: {entry.text ?? ""}
          </div>
        ))}
        {decisions.length > 0 && (
          <>
            <div className="section-title">Recent decisions ({decisions.length})</div>
            {decisions.slice(-4).reverse().map((decision, index) => (
              <div key={index} className="dev-row">{JSON.stringify(decision).slice(0, 240)}</div>
            ))}
          </>
        )}
        {ledger && (
          <>
            <div className="section-title">Ledger</div>
            <div className="dev-row">{JSON.stringify(ledger).slice(0, 400)}</div>
          </>
        )}

        <div className="section-title">Commitments</div>
        {commitments.length === 0 && <p className="empty">None.</p>}
        {commitments.map((commitment, index) => (
          <div key={String(commitment.id ?? index)} className="dev-row">
            {String(commitment.residentId)} @ {String(commitment.place)} · {String(commitment.status)}
          </div>
        ))}

        <div className="section-title">World events</div>
        {events.slice(-8).reverse().map((event, index) => (
          <div key={index} className="dev-row">{event}</div>
        ))}

        <div className="section-title">Residents ({residents.length})</div>
        <input
          className="dev-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter residents…"
        />
        <div className="dev-table">
          {residents.map((resident) => {
            const key = String(resident.id);
            const open = expanded === key;
            return (
              <div key={key}>
                <button className="dev-resident" onClick={() => setExpanded(open ? null : key)}>
                  <span>{resident.name ?? key}</span>
                  <span>{resident.location ?? ""}</span>
                  <span>{resident.status ?? ""}</span>
                  <span>{Number(resident.trust ?? 0).toFixed(2)}</span>
                </button>
                {open && (
                  <div className="dev-detail">
                    {resident.beliefs && resident.beliefs.length > 0 && (
                      <>
                        <div className="dev-label">Beliefs</div>
                        {resident.beliefs.map((belief, index) => (
                          <div key={index} className="dev-line">{belief.claim} ({Math.round((belief.confidence ?? 0) * 100)}%)</div>
                        ))}
                      </>
                    )}
                    {resident.needs && (
                      <>
                        <div className="dev-label">Needs</div>
                        <div className="dev-line">{Object.entries(resident.needs).map(([need, value]) => need + " " + Math.round(Number(value))).join(" · ")}</div>
                      </>
                    )}
                    {resident.goals && resident.goals.length > 0 && (
                      <>
                        <div className="dev-label">Goals</div>
                        {resident.goals.map((goal, index) => (
                          <div key={index} className="dev-line">{goal.description ?? JSON.stringify(goal)}</div>
                        ))}
                      </>
                    )}
                    {resident.plan && resident.plan.length > 0 && (
                      <>
                        <div className="dev-label">Plan</div>
                        {resident.plan.map((step, index) => (
                          <div key={index} className="dev-line">{step.kind ?? JSON.stringify(step)}</div>
                        ))}
                      </>
                    )}
                    {resident.knowledge && resident.knowledge.length > 0 && (
                      <>
                        <div className="dev-label">Knowledge</div>
                        <div className="dev-line">{resident.knowledge.join(", ")}</div>
                      </>
                    )}
                    {resident.memories && resident.memories.length > 0 && (
                      <>
                        <div className="dev-label">Memories</div>
                        {resident.memories.slice(-6).reverse().map((memory, index) => (
                          <div key={index} className="dev-line">{memory.summary}</div>
                        ))}
                      </>
                    )}
                    {resident.relationships && resident.relationships.length > 0 && (
                      <>
                        <div className="dev-label">Relationships</div>
                        <div className="dev-line">
                          {resident.relationships.slice(0, 8).map((relationship) => relationship.towards + ": " + Number(relationship.trust ?? 0).toFixed(2)).join(" · ")}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
export function Onboarding(props: { onClose: () => void }) {
  return (
    <div className="onboarding">
      <div className="onboarding-card">
        <div className="title-mark">Oddhaven</div>
        <h2>Your first days</h2>
        <p>
          You inherited a house between the lake and the forest. The town has its own account of what happened here.
          Nothing obliges you to investigate.
        </p>
        <ul>
          <li>Talk to someone. Click a resident, then choose Reply.</li>
          <li>Look closely. Use the Look button where you stand, or /inspect.</li>
          <li>Keep the journal. Press J; link evidence and write a theory.</li>
          <li>Tune the radio. Press R; 91.7 FM carries the town's news.</li>
          <li>Hold Shift, or tap the travel chip, to jog.</li>
          <li>Use People to arrange a meeting somewhere in town.</li>
        </ul>
        <button onClick={props.onClose}>Enter the town</button>
      </div>
    </div>
  );
}

export function EvidencePicker(props: {
  entries: JournalEntry[];
  anchor: { x: number; y: number } | null;
  onConfide: (entry: JournalEntry) => void;
  onConfront: (entry: JournalEntry) => void;
  onClose: () => void;
}) {
  const evidence = props.entries
    .filter((entry) => entry.kind === "observation" || entry.kind === "testimony" || entry.kind === "theory")
    .slice(-14)
    .reverse();
  return (
    <div className="evidence" style={{ left: props.anchor?.x ?? innerWidth / 2, top: props.anchor?.y ?? 140 }}>
      <div className="evidence-head">
        <span>Journal evidence</span>
        <button onClick={props.onClose}>Close</button>
      </div>
      <div className="evidence-hint">Confiding may spread by word of mouth. Confronting puts it to them directly.</div>
      {evidence.length === 0 && <p className="empty">No evidence yet.</p>}
      {evidence.map((entry) => (
        <div key={entry.id} className="evidence-item">
          <div className="evidence-text">{entry.text}</div>
          <div className="evidence-actions">
            <button onClick={() => props.onConfide(entry)}>Confide</button>
            <button onClick={() => props.onConfront(entry)}>Confront</button>
          </div>
        </div>
      ))}
    </div>
  );
}
