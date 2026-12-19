# Oddhaven architecture

This document describes the running system. The design intent lives in a local
design document that is not part of this repo. Where the build is still
partial, this document says so.

## Invariants

- The server owns one authoritative town. The browser is a view and an input
  device.
- The engine owns physical and historical truth. Residents own only what they
  observed, were told, or believe.
- The model proposes. The engine validates and applies.
- Routine movement never waits on inference. The town keeps moving while a
  resident thinks.
- A resident never acts on information they do not hold.
- Saves are never recreated on restart. Restarts preserve the snapshot and WAL.

## Processes

```text
packages/shared   protocol, schemas, event types, clock, actions
packages/engine   map, pathfinding, movement, routines, world clock, event bus
packages/server   game loop, agents, economy, case, radio, director, SQLite
packages/client   Phaser town, React panels, audio, input
```

The server listens on `ws://localhost:8787` and serves `/health` and `/dev`.
The client runs on Vite at `http://localhost:5173`. Vite proxies `/dev`.

## One tick

Every 50 ms the server calls `Game.advance(realMs)`:

1. `World.tick` advances the clock, runs routines, moves walkers, publishes
   `resident.arrived` and `resident.moved`.
2. The player's walk advances.
3. Position and clock messages go to clients.
4. Perception runs. Crossing into a resident's earshot publishes
   `player.approached`. Leaving earshot clears the edge.
5. A social-opportunity scan publishes `social.opportunity` for two idle
   residents standing together near the player.
6. Needs, commitments, appointments and the case advance.
7. The intention heartbeat selects at most one resident to consider a social
   plan.
8. `AgentScheduler.pump()` starts the next wake that fits the concurrency
   limit.
9. Every 60 seconds the server saves a snapshot.

The model call runs asynchronously. The world does not pause for it.

## Events

The event bus is the middle of the architecture. Events are persisted to
`event_history` before subscribers see them.

| Event | Emitted when | Wakes |
|---|---|---|
| `resident.arrived` | a walker reaches a place | the resident, through the plan/routine path |
| `plan.block-ended` | a routine block changes | that resident, to decide what is next |
| `player.approached` | the player crosses into earshot | that resident, to acknowledge or not |
| `player.addressed` | the player speaks to a resident | the conversation turn (handled directly) |
| `conversation.started` | two residents begin a run of speech | history only |
| `conversation.utterance` | a resident speaks | history only; the caller decides who replies |
| `social.opportunity` | two idle residents are together | the lonelier one, to consider speaking |
| `action.failed` | a proposed move or target is invalid | that resident, to re-decide |
| `commitment.created` | a meeting is agreed | history and the resident's memory |
| `commitment.kept` | both parties meet | bond and memory updates |
| `commitment.broken` | a party waits and the other never comes | bond penalty, memory, journal |
| `observation.made` | a resident inspects something | history |
| `belief.updated` | a claim changes a resident's belief | history |
| `world.event` | the Director or engine changes circumstances | history |
| `day.transition` | the clock passes midnight | plans and reflections for the roster |
| `radio.segment` | a broadcast airs | listeners' memories |

## The scheduler

`packages/server/src/scheduler.ts` is a priority queue with three filters:

- **Debounce.** The same kind of wake for the same resident cannot fire more
  often than its budget. A player approach is once per 120 game minutes; an
  utterance reply is once per 2; a routine block is once per 20.
- **Dedupe.** A resident cannot be queued twice for the same kind of wake.
- **Serialization.** One in-flight model call per resident. The global limit is
  `min(ODDHAVEN_MAX_CONCURRENCY, 4)`.

Priorities: 1 player-facing, 2 social reply, 3 ordinary decision, 4 background
plan or reflection. A player approach jumps ahead of background planning.

`Game.dispatchWake` maps a wake to one agent method:

| Wake | Method |
|---|---|
| `player.approached` | `ResidentAgent.speak` with a greeting task |
| `utterance` | `ResidentAgent.speak` with the heard line |
| `social.opportunity` | `ResidentAgent.considerSocial` then `runConversation` |
| `plan.block-ended`, `arrived`, `action.failed` | `ResidentAgent.decide` |
| `scheduled: plan` | `ResidentAgent.ensureDayPlan` |
| `scheduled: reflect` | `ResidentAgent.reflect` |
| `scheduled: intention` | `Game.formIntention` |

## A resident agent

`packages/server/src/agent.ts` owns one resident's context and inference calls.
It does not own movement. It reads the world and returns proposals.

### Identity

On first use, the agent generates a character card from the authored roster:
age, pronouns, voice, mannerisms, values, desires, fears, contradiction, sample
lines, daily rhythm, social style, example exchanges, topics the character
avoids, and formative memories that name real residents. The card is stored in
`life.identities` and reused. If generation fails, a deterministic fallback is
stored so the town keeps running.

### Voice and roleplay prompting

Voice is controlled by mechanics and examples, not adjectives. The card's
`voice` field is concrete: sentence length, whether they say "mm" instead of
"yes", what they do before answering, what they refuse to say. The
`dialogueExamples` field holds three or four short player-character exchanges,
including a refusal, a mundane answer, and a question back. These are the
strongest style signal in the prompt.

The prompt order follows the roleplay tooling and research:

1. Who you are, what you know, what you believe, who you know, what you
   remember, and what you want now.
2. **How you speak**, placed late: rhythm, social style, tics, topics avoided,
   and the example exchanges.
3. **Roleplay contract**: one person in a conversation, never narrate the
   player, never write stage directions, one beat per turn, no meta.
4. The task.
5. **Final voice check**, placed last so recency works for it: plain words,
   short sentences, no em dashes, no semicolons, no "not X but Y", no therapy
   or office words, no assistant phrases.

The identity prompt forbids case facts in the example exchanges. A validator
drops any sample line, exchange, or formative memory that mentions Arthur Bell,
the bicycle, the archive, the mine, the grant, or the depot record. If fewer
than three exchanges survive, the identity is generated once more with a
correction.

Every spoken line passes through `cleanDialogue`: it strips outer quotes,
stage directions, em dashes, semicolons, and the most common assistant phrases.
If `hasAssistantTell` still flags the raw line, the agent makes one in-character
rewrite at lower temperature. Dialogue temperature is 0.7 to 0.75.

The design draws on SillyTavern's character card and example-message guidance,
RoleLLM's role profile plus few-shot speaking-style imitation, Character-LLM's
profile-and-experience approach, TinyTroupe's persona and current cognitive
state sections, and Wikipedia's catalogue of AI writing tells (negative
parallelisms, rule of three, em dashes, promotional and therapy language).

The authored roster supplies role, personality, backstory, household, home,
workplace, public facts, secrets and the resident's account of Arthur Bell.

### Memory stream

`NPCState.memories` is the stream. Every entry carries:

- `summary`, `atGameMinutes`
- `importance` from 1 to 10
- `kind`: observation, conversation, reflection, plan, action, belief
- `participants`, `private`, `source`
- `lastAccessAt` for recency decay

Old saves are normalized on load with defaults.

### Retrieval

`ResidentAgent.retrieve` scores the last 220 memories:

```text
score = 0.5 * relevance + 0.3 * importance + 0.2 * recency
recency = 0.995 ^ (hours since last access)
relevance = lexical overlap + participant boost
```

Scores are min-max normalized before weighting. Retrieved memories update
`lastAccessAt`. Relevance uses local MiniLM embeddings (384 dimensions) with a
lexical fallback. The Fireworks Nexus plan does not include the embeddings
endpoint, so the server runs `Xenova/all-MiniLM-L6-v2` locally and caches
vectors per agent.

### Reflection

When the summed importance of memories since the last reflection exceeds 150
and at least 12 game hours have passed, the agent asks the model for up to three
salient questions, insights and cited evidence. Reflections are stored as
`kind: "reflection"` memories with importance 8. Reflection runs as a scheduled
wake at day transition, not on the hot path.

### Day plan

`ensureDayPlan` asks the model for three to eight blocks with a start minute,
end minute, activity and place. Valid blocks replace `resident.routine.slots`,
so the existing routine executor follows the model's day without knowing about
inference. The plan is stored in `life.agentPlans` and recorded as a memory.
Authored routines remain the fallback if the model fails.

### Decisions

`decide` builds the identity prompt plus retrieved memories, relationships,
needs, plan, place, nearby people and the player bond. It asks for one
`npcActionSchema` action: `move_to`, `approach`, `talk_to`, `wait`, `observe`,
`inspect`, `interact`, `recall`, `get_map`, or `update_plan`. The engine
validates and applies it.

### Speech

`speak` returns one or two short lines for a conversation turn. `judge` asks a
resident whether to accept an intention and what to say. `considerSocial`
decides whether two residents standing together start a conversation at all.

## Social intentions

Residents form plans beyond the immediate action:

- invite, favor, apologize, thank, confide, court.

A slow heartbeat selects a resident by pressure: social need, recent memories,
strong or weak ties, player bond, whether they have met the player, and a hash.
The model chooses the kind, target, place and line. The plan is stored in
`life.intentions`.

When the due time approaches, both residents walk to the place. The target
agent judges the proposal with its own identity, memories, needs and
relationship. The target's reply is generated. If accepted, both speak, ties
rise, social needs rise, both remember the exchange, and a public town note is
recorded. If declined, the target loses a little trust and both remember the
refusal. Confidences enter the word-of-mouth account system and never reach the
radio.

A plan aimed at the player becomes an invitation with Accept and Decline. The
lead is at least 90 game minutes or the player's travel time plus 30. If the
player moves farther away, the invitation extends. Accepting creates a
commitment; the resident walks and waits; keeping it raises the bond; missing
it lowers it.

## Truth, knowledge and belief

- Physical and historical truth live in the engine.
- `life.accounts` stores claims with source, listener, time, confidence,
  privacy and parent. A claim never becomes a fact because it was repeated.
- Authored `belief` is the resident's starting account. `state.beliefs` is the
  richer belief record; it is populated but not yet the primary decision input.
- `state.relationships` holds trust, affection, respect, familiarity, fear,
  obligation, attraction and resentment per direction. The scalar trust map is
  kept in sync for older gates and quick checks.

### Beliefs

Whenever a resident hears a claim, `Game.updateBelief` merges it into
`state.beliefs`. A similar existing belief gets a confidence blend
(70% prior, 30% new), updated provenance, secrecy and emotional weight. A new
claim becomes a belief with its source, confidence and weight. The top eight
beliefs are in the agent prompt under "What you believe", with confidence and
provenance. Beliefs are explicitly fallible; direct facts outrank them. Each
update publishes `belief.updated`.

## Radio

Radio Oddhaven airs at 07:00, 12:00, 18:00 and 23:00. Weather, ads and station
idents are authored format. Public town notes are passed to the host agent,
Rosalind Pike, who writes one short community notice in her own voice from the
facts. Once per 12 game hours the station also takes a call-in: a resident with
an emotional public belief or a recent town-note memory calls, Rosalind answers,
and the transcript airs with the caller as the source claim. The 103.9 late call
is authored mystery content, not a resident decision.

## Resident economy

Every resident has a wallet. At each day transition they receive their
workplace wage and pay household rent and groceries. When hungry at the cafe,
bakery or market they buy a meal and the wallet drops. A market purchase adds
$1 to the player's stall when the player's business is open. Wallets, the
resident ledger, meal cooldowns and the last economy day persist in the save.
The wallet is in the agent prompt and in the developer view.

## Persistence

The server saves one JSON snapshot to `oddhaven-server.sqlite`. It includes the
clock, player, life state (inventory, case, intentions, invitations, town
notes, identities, plans, reflections, lately lines), needs, ties, commitments,
journal, radio, discovered clues, conclusions, residents (tile, location,
status, memories, plan, appointment) and the map signature.

Restart procedure:

```sh
sqlite3 oddhaven-server.sqlite ".backup 'backups/oddhaven-$(date -u +%FT%TZ).sqlite'"
kill -TERM <server pid>
bun run packages/server/src/index.ts
```

The SIGTERM handler saves before exit. WAL mode is on; use the SQLite backup
command, not a file copy, while the server is running.

## Client

- Phaser renders the tile map, characters, labels, mist, rain, lamps and speech.
- Speech bubbles are world objects anchored to the speaker. They follow the
  speaker every frame, last 15 seconds after the line finishes, and only fade
  when they overlap another bubble.
- Streamed dialogue is buffered and revealed one character every 24 ms. The
  provider's burst rate no longer controls the reading pace.
- Camera: drag to pan, wheel to zoom from 0.34x to 4x, `C` to recenter, click to
  walk. Zooming out shows the whole town.
- A selected resident shows a single **Talk** affordance until they actually
  speak. During an exchange the A/B/C/D chips appear: Ignore, Dismiss, Reply,
  Evidence.
- React panels: Journal, Map, Watch, Radio, People, Dev, evidence picker,
  composer, onboarding, title screen.

## Developer view

`/dev` and the in-game Dev view expose clock, player, commitments, broadcasts,
needs, accounts, investigation stage and history, Director view, circumstances,
visitors, archive guard, metrics, decisions, ledger, outcomes, intentions,
invitations, town notes, identity count, plan count, reflection count and a
sample identity, plus per-resident memories, goals, plans, needs, beliefs,
relationships, knowledge and trust.

The event history in SQLite is the replay and provenance record. Every event is
stored before subscribers see it.

## Known gaps

These are real and tracked, not hidden:

- Interruptions during a model turn are limited to the busy flag; there is no
  partial-response interruption protocol.
- Offscreen casual conversation is limited to scheduled plans and meetings.
  There is no full offscreen chatter simulation.
- Resident housing, resident business ownership and resident inventory are not
  simulated. Wallets and daily wages are.
- Perception is distance-based. Walls and line of sight do not block hearing.
- The Director is limited to authored circumstances. Clue-graph pacing and
  successive arcs are not built.
- Mobile has true 390x844 layout and touch drag, but no pinch zoom yet.
- The developer view does not yet link each decision to its exact retrieved
  memories and prompt tokens.

## Tests

`bun test` runs 53 tests across engine and server: clock, map, footpaths,
pathfinding, narrative, persistence, world, game, integration, providers and
real-town routes. Route tests check every step is walkable, creeks are crossed
only on bridges, step counts repeat exactly, and there are no diagonal jumps.

`bun run headless:day` runs the movement engine for one game day against the
same map and roster, writing to `oddhaven.sqlite`.