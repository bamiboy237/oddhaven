import { useEffect, useRef, useState } from "react";
import Phaser from "phaser";
import type { ClientMessage, JournalEntry, RadioSegment, ResidentMeta, ServerMessage } from "@oddhaven/shared";
import { net } from "./net.js";
import { audio } from "./audio.js";
import { bus } from "./bus.js";
import { TownScene } from "./game/TownScene.js";
import {
  ActionsBar,
  CommandPalette,
  Composer,
  DevView,
  EvidencePicker,
  InvitationCard,
  JournalPanel,
  LifeHud,
  MapPanel,
  Onboarding,
  PeoplePanel,
  RadioPanel,
  SpeechActions,
  TitleScreen,
  Toast,
  Tools,
  TopBar,
  WatchPanel,
  type Panel,
} from "./ui.js";
import {
  DEFAULT_STATS,
  actionsFor,
  addGameMinutes,
  seasonForDay,
  statsFromMessage,
  weatherFor,
  type Invitation,
  type LifeAction,
  type PlayerStats,
} from "./life.js";

type Anchor = { x: number; y: number } | null;
type Anchors = {
  npc: Anchor;
  npcFeet: Anchor;
  player: Anchor;
  npcName: string | null;
  npcTiles: number | null;
  inEarshot: boolean;
};
type ComposerMode = "reply" | "command" | null;

const COMMANDS = [
  { usage: "/journal note <text>", description: "Add a private note to the journal" },
  { usage: "/journal", description: "Open the journal" },
  { usage: "/map mark <label>", description: "Label your current location on the map" },
  { usage: "/map", description: "Open the map" },
  { usage: "/watch remind <HH:MM> <note>", description: "Set a reminder for the next occurrence of that time" },
  { usage: "/watch", description: "Open the wristwatch" },
  { usage: "/radio <frequency>", description: "Tune the portable radio" },
  { usage: "/radio", description: "Open the radio" },
  { usage: "/inspect <target>", description: "Look closely at something where you stand" },
  { usage: "/go <place>", description: "Walk to a named place" },
  { usage: "/confront <claim>", description: "Put a claim to the resident you are speaking with" },
  { usage: "/conclude <number>", description: "Record a conclusion the evidence supports" },
  { usage: "/theory <text>", description: "Write a theory into the journal" },
  { usage: "/people", description: "Open relationships" },
  { usage: "/dev", description: "Open the developer view" },
  { usage: "/sound", description: "Toggle town ambience and radio audio" },
  { usage: "/help", description: "List the commands" },
];

export function App() {
  const gameHost = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const [status, setStatus] = useState<"connecting" | "open" | "closed">("connecting");
  const [entered, setEntered] = useState(false);
  const [name, setName] = useState(() => localStorage.getItem("oddhaven:name") ?? "Ellis");
  const [clock, setClock] = useState("Mon 07:00");
  const [day, setDay] = useState(0);
  const [location, setLocation] = useState("The Inherited House");
  const [sceneLocationId, setSceneLocationId] = useState<string | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [travelTo, setTravelTo] = useState<string | null>(null);
  const [remainingTiles, setRemainingTiles] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [places, setPlaces] = useState<Array<{ id: string; label: string }>>([]);
  const [roster, setRoster] = useState<ResidentMeta[]>([]);
  const [selected, setSelected] = useState<ResidentMeta | null>(null);
  const selectedRef = useRef<ResidentMeta | null>(null);
  const [speechUntil, setSpeechUntil] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [selectReady, setSelectReady] = useState(false);
  const [heard, setHeard] = useState<Array<{ id: string; speakerId: string; speakerName: string; text: string; at: number }>>([]);
  const [anchors, setAnchors] = useState<Anchors>({
    npc: null,
    npcFeet: null,
    player: null,
    npcName: null,
    npcTiles: null,
    inEarshot: false,
  });
  const [composer, setComposer] = useState<ComposerMode>(null);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [radio, setRadio] = useState<RadioSegment[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [input, setInput] = useState("");
  const [frequency, setFrequency] = useState("91.7");
  const [reminders, setReminders] = useState<Array<{ time: string; note: string }>>([]);
  const [marks, setMarks] = useState<Array<{ label: string; location: string }>>([]);
  const [playerTile, setPlayerTile] = useState<[number, number]>([38, 65]);
  const [stats, setStats] = useState<PlayerStats>(DEFAULT_STATS);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [muted, setMuted] = useState(() => localStorage.getItem("oddhaven:muted") === "true");
  const toastId = useRef(0);
  const enteredRef = useRef(false);

  function notify(text: string): void {
    toastId.current += 1;
    setToast({ id: toastId.current, text });
  }

  useEffect(() => {
    if (!gameHost.current || gameRef.current) return;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: gameHost.current,
      backgroundColor: "#1b241c",
      pixelArt: true,
      roundPixels: true,
      scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: window.innerWidth,
        height: window.innerHeight,
      },
      scene: [TownScene],
    });
    gameRef.current = game;
    return () => {
      game.destroy(true);
      gameRef.current = null;
    };
  }, []);

  useEffect(() => net.onStatus(setStatus), []);

  useEffect(() => {
    return net.on((message: ServerMessage) => {
      switch (message.kind) {
        case "welcome": {
          setRoster(message.roster);
          setJournal(message.journal);
          setRadio(message.radio);
          setClock(message.clock);
          setStatus("open");
          break;
        }
        case "positions": {
          setPlayerTile(message.player.tile);
          const position = message.player as unknown as { remainingTiles?: number; running?: boolean };
          setRemainingTiles(typeof position.remainingTiles === "number" ? position.remainingTiles : null);
          if (typeof position.running === "boolean") setRunning(position.running);
          break;
        }
        case "dialogue": {
          if (message.speakerId === selectedRef.current?.id) {
            setSpeechUntil(Date.now() + 20000);
          }
          break;
        }
        case "dialogue.start": {
          if (message.residentId === selectedRef.current?.id) {
            setSpeechUntil(Date.now() + 20000);
          }
          break;
        }
        case "dialogue.delta": {
          if (message.residentId === selectedRef.current?.id) {
            setSpeechUntil(Date.now() + 20000);
          }
          break;
        }
        case "dialogue.end": {
          if (message.residentId === selectedRef.current?.id) {
            setSpeechUntil(Date.now() + 20000);
          }
          break;
        }
        case "thinking": {
          break;
        }
        case "conversation.ended": {
          if (message.residentId === selectedRef.current?.id) setSpeechUntil(0);
          break;
        }
        case "observation": {
          notify(message.text);
          break;
        }
        case "journal": {
          setJournal((previous) => {
            const merged = new Map(previous.map((entry) => [entry.id, entry]));
            for (const entry of message.entries) merged.set(entry.id, entry);
            return [...merged.values()].sort((a, b) => a.atGameMinutes - b.atGameMinutes);
          });
          break;
        }
        case "radio": {
          setRadio((previous) => {
            const merged = new Map(previous.map((segment) => [segment.id, segment]));
            for (const segment of message.segments) merged.set(segment.id, segment);
            return [...merged.values()].sort((a, b) => a.atGameMinutes - b.atGameMinutes);
          });
          break;
        }
        case "stats": {
          const next = statsFromMessage(message as unknown as Record<string, unknown>);
          setStats(next);
          setInvitations(next.invitations.filter((invitation) => invitation.status === "pending"));
          break;
        }
        case "invitation": {
          setInvitations((previous) => {
            const rest = previous.filter((entry) => entry.id !== message.invitation.id);
            return message.invitation.status === "pending"
              ? [...rest, message.invitation]
              : rest;
          });
          break;
        }
        case "clock": {
          setClock(message.clock);
          setDay(message.day);
          const hour = Number(message.clock.match(/(\d{1,2}):/)?.[1] ?? 12);
          audio.setHour(hour);
          break;
        }
        case "notice": {
          if (/you arrive at|already there|cannot find a path|no way there/i.test(message.text)) {
            setTravelTo(null);
          }
          if (!message.text.startsWith("Connected to Oddhaven")) notify(message.text);
          break;
        }
        case "error": {
          notify(message.message);
          break;
        }
      }
    });
  }, []);

  useEffect(() => {
    return bus.on("select", (payload) => {
      const meta = payload as ResidentMeta | null;
      selectedRef.current = meta;
      setSelected(meta);
      setSpeechUntil(0);
      setComposer(null);
      setInput("");
      if (meta) net.send({ kind: "greet", residentId: meta.id });
    });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return bus.on("heard", (payload) => {
      const line = payload as { id: string; speakerId: string; speakerName: string; text: string; at: number };
      setHeard((previous) => {
        const last = previous.at(-1);
        if (last && last.speakerId === line.speakerId && last.text === line.text) return previous;
        return [...previous, line].slice(-40);
      });
    });
  }, []);

  useEffect(() => {
    if (!selected) {
      setSelectReady(false);
      return;
    }
    setSelectReady(false);
    const timer = window.setTimeout(() => setSelectReady(true), 350);
    return () => window.clearTimeout(timer);
  }, [selected?.id]);

  useEffect(() => {
    return bus.on("location", (payload) => {
      if (typeof payload === "string") {
        setLocation(payload);
        return;
      }
      const location = payload as { label?: string; id?: string };
      if (location.label) setLocation(location.label);
      setSceneLocationId(location.id ?? "");
    });
  }, []);

  useEffect(() => {
    return bus.on("anchors", (payload) => {
      setAnchors(payload as Anchors);
    });
  }, []);

  useEffect(() => {
    return bus.on("travel", (payload) => {
      const travel = payload as { label?: string | null };
      setTravelTo(travel.label ?? null);
    });
  }, []);

  useEffect(() => {
    return bus.on("travel-end", () => setTravelTo(null));
  }, []);

  useEffect(() => {
    return bus.on("phone-ring", (payload) => {
      const ring = payload as { pan?: number } | undefined;
      audio.ringPhone(ring?.pan ?? 0);
    });
  }, []);

  useEffect(() => {
    return bus.on("environment", (payload) => {
      const environment = payload as { water: number; forest: number };
      audio.setEnvironment(environment.water, environment.forest);
    });
  }, []);

  useEffect(() => {
    audio.setRadio(panel === "radio");
  }, [panel]);

  useEffect(() => {
    const hour = Number(clock.match(/(\d{1,2}):/)?.[1] ?? 12);
    const weather = weatherFor(day, hour);
    audio.setWeather(weather.rain, weather.wind);
    bus.emit("weather", weather);
  }, [day, clock]);

  useEffect(() => {
    (window as unknown as Record<string, unknown>).__stats = stats;
  }, [stats]);

  useEffect(() => {
    fetch("/assets/town.json")
      .then((response) => response.json())
      .then((json: { layers: Array<{ name: string; objects?: Array<{ name: string; properties?: Array<{ name: string; value: unknown }> }> }> }) => {
        const layer = json.layers.find((entry) => entry.name === "places");
        setPlaces((layer?.objects ?? []).map((object) => ({
          id: object.name,
          label: String(object.properties?.find((property) => property.name === "label")?.value ?? object.name),
        })));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("auto") !== "1") return;
    if (params.get("skipOnboarding") === "1") {
      localStorage.setItem("oddhaven:onboarded", "true");
    }
    enter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = toast.id;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      const target = event.target as HTMLElement | null;
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      if (event.key === "Escape") {
        if (composer) {
          setComposer(null);
          setInput("");
          (target as HTMLInputElement | null)?.blur?.();
          return;
        }
        if (evidenceOpen) {
          setEvidenceOpen(false);
          return;
        }
        if (peopleOpen) {
          setPeopleOpen(false);
          return;
        }
        if (devOpen) {
          setDevOpen(false);
          return;
        }
        if (panel) {
          setPanel(null);
          return;
        }
        if (selected) {
          dismissConversation();
        }
        return;
      }
      if (typing) return;
      if (event.key === "Enter") {
        if (selected) {
          event.preventDefault();
          setComposer("reply");
          setInput("");
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "j") setPanel("journal");
      else if (key === "m") setPanel("map");
      else if (key === "t") setPanel("watch");
      else if (key === "r") setPanel("radio");
      else if (key === "n") toggleSound();
      else if (key === "p") setPeopleOpen((open) => !open);
      else if (key === "d" && selected) openEvidence();
      else if (event.key === "Shift") {
        if (!event.repeat) togglePace();
      }
      else if (event.key === "`") setDevOpen((open) => !open);
      else if (event.key === "/") {
        event.preventDefault();
        setComposer("command");
        setInput("/");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, selected, composer]);

  function enter(): void {
    if (enteredRef.current) return;
    enteredRef.current = true;
    const trimmed = name.trim() || "Ellis";
    localStorage.setItem("oddhaven:name", trimmed);
    setName(trimmed);
    setEntered(true);
    audio.start();
    audio.setMuted(muted);
    (window as unknown as Record<string, unknown>).__audio = audio;
    net.connect(trimmed);
    if (!localStorage.getItem("oddhaven:onboarded")) setOnboarding(true);
    setStats((previous) => ({ ...previous, season: seasonForDay(day) }));
  }

  function openEvidence(): void {
    bus.emit("evidence-open");
    setEvidenceOpen(true);
  }

  function togglePace(): void {
    const next = !running;
    setRunning(next);
    net.send({ kind: "pace", running: next });
  }

  type ActionMessage = Extract<ClientMessage, { kind: "action" }>;
  function sendAction(
    action: ActionMessage["action"],
    extra: Partial<Omit<ActionMessage, "kind" | "action">> = {},
  ): void {
    net.send({ kind: "action", action, ...extra });
    setPeopleOpen(false);
  }

  function answerInvitation(invitation: Invitation, accept: boolean): void {
    sendAction(accept ? "accept-invite" : "decline-invite", { invitationId: invitation.id });
    setInvitations((previous) => previous.filter((entry) => entry.id !== invitation.id));
    notify(accept ? `You’ll meet ${invitation.residentName} at ${invitation.placeLabel}.` : `You declined ${invitation.residentName}.`);
  }

  function toggleSound(): void {
    const next = audio.toggle();
    setMuted(next);
    localStorage.setItem("oddhaven:muted", String(next));
    notify(next ? "Sound off." : "Sound on.");
  }

  function dismissConversation(): void {
    if (selected) net.send({ kind: "leave", residentId: selected.id });
    setSelected(null);
    bus.emit("deselect");
    setComposer(null);
    setInput("");
  }

  function ignoreConversation(): void {
    setSelected(null);
    bus.emit("deselect");
    setComposer(null);
    setInput("");
  }

  function submit(): void {
    const text = input.trim();
    if (!text) {
      setComposer(null);
      return;
    }
    setInput("");
    setComposer(null);
    if (text.startsWith("/")) {
      runCommand(text);
      return;
    }
    if (!selected) {
      notify("Select a resident first, or press / for commands.");
      return;
    }
    net.send({ kind: "say", to: selected.id, text });
  }

  function runCommand(text: string): void {
    const body = text.slice(1).trim();
    const [command, ...rest] = body.split(/\s+/);
    const argument = rest.join(" ");
    switch (command) {
      case "journal": {
        if (rest[0] === "note") {
          const note = rest.slice(1).join(" ").trim();
          if (!note) return notify("Usage: /journal note <text>");
          net.send({ kind: "journal", note });
          notify("Note added to the journal.");
          return;
        }
        setPanel("journal");
        return;
      }
      case "map": {
        if (rest[0] === "mark") {
          const label = rest.slice(1).join(" ").trim();
          if (!label) return notify("Usage: /map mark <label>");
          net.send({ kind: "map", label });
          setMarks((previous) => [...previous, { label, location }]);
          notify(`Marked: ${label}.`);
          return;
        }
        setPanel("map");
        return;
      }
      case "watch": {
        if (rest[0] === "remind") {
          const time = rest[1] ?? "";
          const note = rest.slice(2).join(" ").trim();
          if (!/^\d{1,2}:\d{2}$/.test(time) || !note) return notify("Usage: /watch remind 23:45 Library");
          net.send({ kind: "watch", remindAt: time, note });
          setReminders((previous) => [...previous, { time, note }]);
          setPanel("watch");
          return;
        }
        setPanel("watch");
        return;
      }
      case "radio": {
        if (argument) {
          net.send({ kind: "radio", frequency: argument });
          setFrequency(argument);
        }
        setPanel("radio");
        return;
      }
      case "inspect": {
        if (!argument) return notify("Usage: /inspect bicycle");
        net.send({ kind: "inspect", target: argument });
        return;
      }
      case "go": {
        if (!argument) return notify("Usage: /go library");
        const aliases: Record<string, string> = {
          home: "inherited-house",
          house: "inherited-house",
          square: "town-square",
          shop: "market",
          store: "market",
          office: "post-office",
        };
        const destination = aliases[argument.toLowerCase()] ?? argument.toLowerCase().replace(/\s+/g, "-");
        net.send({ kind: "move", destination });
        bus.emit("follow");
        setTravelTo(argument.replace(/-/g, " "));
        return;
      }
      case "confront": {
        if (!selected) return notify("Select the resident you want to confront.");
        if (!argument) return notify("Usage: /confront You were in the archive that night");
        net.send({ kind: "confront", to: selected.id, claim: argument });
        return;
      }
      case "conclude": {
        net.send({ kind: "conclude", text: argument });
        return;
      }
      case "theory": {
        if (!argument) return notify("Usage: /theory <text>");
        sendAction("theory", { text: argument });
        return;
      }
      case "people": {
        setPeopleOpen(true);
        return;
      }
      case "dev": {
        setDevOpen(true);
        return;
      }
      case "sound": {
        toggleSound();
        return;
      }
      case "help": {
        notify("Commands: /journal /map /watch /radio /inspect /go /confront /conclude /theory /people /dev /sound. J M T R tools, N sound, / commands.");
        return;
      }
      default: {
        notify(`Unknown command: /${command}`);
      }
    }
  }

  const effectiveStats = {
    ...stats,
    season: stats.season ?? seasonForDay(day),
    locationId: sceneLocationId !== null ? sceneLocationId : stats.locationId,
    day,
  };
  const weather = weatherFor(day, Number(clock.match(/(\d{1,2}):/)?.[1] ?? 12));
  const availableActions = actionsFor(effectiveStats);
  const showPalette = composer === "command" && input.startsWith("/") && !input.trimEnd().includes(" ");
  const playerAnchor = anchors.player ?? { x: window.innerWidth / 2, y: window.innerHeight - 120 };
  const showActions = Boolean(selected) && Boolean(anchors.npc) && composer === null && anchors.inEarshot && selectReady;
  const showTooFar = Boolean(selected) && Boolean(anchors.npc) && composer === null && !anchors.inEarshot;

  return (
    <div>
      <div id="game-shell" ref={gameHost} />
      <div className="vignette" />
      <div className="grain" />

      <TopBar location={location} clock={clock} day={day} frequency={frequency} connected={status === "open"} />
      <LifeHud
        stats={{ ...stats, season: stats.season ?? seasonForDay(day) }}
        weatherLabel={weather.label}
        onOpenPeople={() => setPeopleOpen(true)}
      />
      {travelTo && (
        <div
          className={`travel-chip ${running ? "running" : ""}`}
          onClick={togglePace}
          title="Shift or tap to walk/jog"
        >
          {running ? "Jogging to" : "Walking to"} {travelTo}
          {remainingTiles !== null && remainingTiles > 0
            ? ` · ~${Math.max(1, Math.round(remainingTiles / (running ? 1.5 : 0.75)))}s`
            : ""}
        </div>
      )}
      <div className={`season-tint ${stats.season ?? seasonForDay(day)}`} />
      {invitations[0] && (
        <InvitationCard
          invitation={invitations[0]}
          raised={Boolean(selected) || composer !== null}
          onAccept={() => answerInvitation(invitations[0]!, true)}
          onDecline={() => answerInvitation(invitations[0]!, false)}
        />
      )}
      <Tools active={panel} onOpen={(next) => setPanel((current) => (current === next ? null : next))} />

      {!selected && composer === null && panel === null && !peopleOpen && !devOpen && availableActions.length === 0 && (
        <div className="hint">Click a resident to talk · Drag to pan · Scroll to zoom · C to recenter · Press / for commands</div>
      )}

      {!composer && !selected && panel === null && !peopleOpen && !devOpen && (
        <ActionsBar
          actions={availableActions}
          onAction={(action) => sendAction(action)}
          onLook={() => net.send({ kind: "inspect", target: "around" })}
        />
      )}

      {showActions && anchors.npc && selected && (
        <SpeechActions
          x={anchors.npcFeet?.x ?? anchors.npc.x}
          y={anchors.npcFeet?.y ?? anchors.npc.y}
          name={selected.name}
          active={speechUntil > nowTick}
          onIgnore={ignoreConversation}
          onDismiss={dismissConversation}
          onReply={() => {
            setComposer("reply");
            setInput("");
          }}
          onEvidence={() => openEvidence()}
        />
      )}

      {showTooFar && anchors.npc && (
        <div className="speech-actions" style={{ left: anchors.npc.x, top: anchors.npc.y + 8 }}>
          <div className="speech-name">Too far to talk to {anchors.npcName ?? "them"}</div>
        </div>
      )}

      {composer && (
        <Composer
          x={playerAnchor.x}
          y={playerAnchor.y}
          mode={composer}
          value={input}
          placeholder={composer === "reply" && selected ? `Reply to ${selected.name}…` : "/ command…"}
          onChange={setInput}
          onSubmit={submit}
          onCancel={() => {
            setComposer(null);
            setInput("");
          }}
        />
      )}

      {panel === "journal" && (
        <JournalPanel
          entries={journal}
          heard={heard}
          roster={roster}
          links={stats.links}
          contradictions={stats.contradictions}
          outcomes={stats.outcomes}
          caseTitle={stats.caseTitle}
          onLink={(entryId, otherId) => sendAction("link", { entryId, otherId })}
          onTheory={(text) => sendAction("theory", { text })}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "map" && (
        <MapPanel playerTile={playerTile} location={location} marks={marks} onClose={() => setPanel(null)} />
      )}
      {panel === "watch" && (
        <WatchPanel
          clock={clock}
          day={day}
          reminders={reminders}
          events={stats.events}
          appointments={stats.appointments}
          invitations={invitations}
          onAcceptInvite={(invitation) => answerInvitation(invitation, true)}
          onDeclineInvite={(invitation) => answerInvitation(invitation, false)}
          onOpenPeople={() => {
            setPanel(null);
            setPeopleOpen(true);
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "radio" && (
        <RadioPanel
          frequency={frequency}
          segments={radio}
          onTune={(next) => {
            net.send({ kind: "radio", frequency: next });
            setFrequency(next);
          }}
          onClose={() => setPanel(null)}
        />
      )}

      {showPalette && (
        <CommandPalette
          commands={COMMANDS.filter((command) => command.usage.startsWith(input))}
          onPick={(usage) => setInput(usage.includes("<") ? usage.split("<")[0]! : usage)}
        />
      )}

      {evidenceOpen && selected && (
        <EvidencePicker
          entries={journal}
          anchor={anchors.npcFeet ?? anchors.npc}
          onConfide={(entry) => {
            net.send({ kind: "present-evidence", to: selected.id, entryId: entry.id, private: true });
            setEvidenceOpen(false);
          }}
          onConfront={(entry) => {
            net.send({ kind: "present-evidence", to: selected.id, entryId: entry.id, private: false });
            setEvidenceOpen(false);
          }}
          onClose={() => setEvidenceOpen(false)}
        />
      )}

      {peopleOpen && (
        <PeoplePanel
          relationships={stats.relationships}
          roster={roster}
          onDate={(residentId) => sendAction("date", { residentId })}
          onGift={(residentId) => sendAction("gift", { residentId })}
          places={places}
          defaultPlace={effectiveStats.locationId || "town-square"}
          defaultTime={addGameMinutes(clock, 90)}
          onMeet={(residentId, place, time) => sendAction("meet", { residentId, place, time })}
          onClose={() => setPeopleOpen(false)}
        />
      )}

      {devOpen && <DevView onClose={() => setDevOpen(false)} />}

      {onboarding && (
        <Onboarding
          onClose={() => {
            localStorage.setItem("oddhaven:onboarded", "true");
            setOnboarding(false);
          }}
        />
      )}

      {toast && <Toast text={toast.text} />}

      <TitleScreen name={name} onName={setName} onEnter={enter} status={status} entered={entered} />
    </div>
  );
}
