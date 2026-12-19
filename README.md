# Oddhaven

A living-town mystery RPG. You inherit a house in a small Oregon town in 1988. Fifty residents have their own memories, plans, wallets and secrets, and they get on with their lives whether you are there or not. Arthur Bell is missing, every resident has an account of what happened, and the accounts do not agree.

The town runs on 50 AI agents. Each resident has a generated character card, a memory stream with retrieval and reflection, working beliefs, needs, a wallet and a day plan. The model proposes what they do and say; the game engine validates it against distance, timing and what the resident actually knows. The world never pauses for the model.

![Oddhaven](screenshots/26-town-overview.png)

## Quick start

You need [Bun](https://bun.sh/) 1.1 or newer.

```sh
git clone https://github.com/bamiboy237/oddhaven
cd oddhaven
bun install
cp .env.example .env
```

Open `.env` and pick a provider:

- `ODDHAVEN_PROVIDER=mock` (the default) runs the whole town with no API key. Good for a first look.
- `ODDHAVEN_PROVIDER=fireworks` gives live AI dialogue. Set `FIREWORKS_API_KEY=` to your key from [fireworks.ai](https://fireworks.ai/). A `deepseek` provider is also supported.
- First start with live dialogue downloads a small local embedding model (~25 MB) for memory retrieval.

Start the town and the client:

```sh
./dev.sh
```

or in two terminals:

```sh
bun run packages/server/src/index.ts   # the town, ws://localhost:8787
bun run --cwd packages/client dev      # the game, http://localhost:5173
```

Open [localhost:5173](http://localhost:5173). The first start simulates two weeks of town history before you arrive, then saves it. Your town lives in `oddhaven-server.sqlite`; set `ODDHAVEN_DB` to run a second town.

## Playing

- Click a destination to walk. Drag to pan, scroll to zoom, `C` to recenter, Shift to jog.
- Click a resident to select them. You get a single **Talk** button until they speak, then **A** ignore, **B** dismiss, **C** reply, **D** evidence.
- **J** journal, **M** map, **T** watch, **R** radio, **P** people, **N** sound, backtick (``) for the developer view. Type `/` for commands, `/help` for the list.
- Residents have their own plans. Stand someone up and they remember. Tell a secret and it travels.

The opening case has a fixed history, decided before play. Residents can repeat a claim without making it true; the server keeps who said what to whom, and how confident each retelling was.

> **Spoiler note:** the fixed truth of the case, including every resident secret, lives in the data files under `packages/engine/src/data/` and `packages/server/src/data/`. Play first, read the data files later.

## What is inside

| Package | What it does |
|---|---|
| `packages/shared` | WebSocket protocol, event types, clock, action schemas |
| `packages/engine` | Map, pathfinding, movement, routines, world clock, event bus, SQLite persistence |
| `packages/server` | Agent scheduler, 50 resident agents, economy, case, radio, Narrative Director |
| `packages/client` | Phaser town renderer, React panels, audio |
| `tools/` | Map, roster and art generators |

## Development

- `bun test` runs 53 tests: clock, pathfinding, routes, persistence, narrative, the case chain.
- `bun run typecheck` typechecks every package. `bun run smoke` runs the server smoke check.
- `bun run headless:day` simulates one game day with no client attached.
- Type `/dev` in game for the developer view: memories, beliefs, intentions, model metrics. It contains spoilers.
- Regenerating the map needs [uv](https://docs.astral.sh/uv/): `bun tools/town.ts`. The roster regenerates with plain Bun: `bun tools/roster.ts`.

## Hosting

The town is a single stateful process: one WebSocket server, one SQLite save. The client is static. The simple split is a static host (Vercel, Pages) for the client with `VITE_WS_URL` pointing at a small always-on box (Fly.io, Railway) running the server with a persistent volume. `ODDHAVEN_PORT` sets the server port.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): the event bus, scheduler, agent design, memory retrieval, voice prompting, persistence and known gaps.

The full design document stays local to the authors and is not part of this repo.

## License

[MIT](LICENSE)