# Oddhaven

A living-town mystery RPG. You inherit a house in a small Oregon town in 1988. Fifty AI residents have their own memories, plans, wallets and secrets, and they go about their day whether you are watching or not. Arthur Bell is missing, and every resident has a different account of what happened.

[Quickstart](#quickstart) | [Playing](#playing) | [How it works](#how-it-works) | [Development](#development) | [Hosting](#hosting) | [License](#license)

![Oddhaven town overview](screenshots/26-town-overview.png)

## Quickstart

Requirements: [Bun](https://bun.sh) 1.1 or later. A Fireworks API key for live dialogue, or no key at all for the mock provider.

```bash
git clone https://github.com/bamiboy237/oddhaven
cd oddhaven
bun install
cp .env.example .env
./dev.sh
```

Open <http://localhost:5173>. The first start simulates two weeks of town history, then saves it. Your town lives in `oddhaven-server.sqlite`. Set `ODDHAVEN_DB` to run a second town.

The mock provider runs the whole town with deterministic stand-in dialogue. For live dialogue, set `ODDHAVEN_PROVIDER=fireworks` and `FIREWORKS_API_KEY` in `.env`.

## Playing

- Click a destination to walk. Drag to pan, scroll to zoom, `C` to recenter, Shift to jog.
- Click a resident to select them. You get a single Talk button until they speak, then A ignore, B dismiss, C reply, D evidence.
- J journal, M map, T watch, R radio, P people, N sound, backtick for the developer view. `/` for commands, `/help` for the list.
- Residents have their own plans. Stand someone up and they remember. Tell a secret and it travels.

## How it works

The server owns one town. Every 50 ms it ticks the clock, runs routines, moves walkers and publishes events: a resident arrives, a shift ends, the player walks up, two idle people stand together, a promise is kept or broken.

A scheduler debounces those events, keeps one model call in flight per resident, and caps the total across town. Each wake builds one resident's context: their character card, beliefs, relationships, needs, and only the memories that score high on recency, importance and relevance.

The model proposes an action or a line. The engine validates distance, timing and knowledge, then applies it. The world never pauses for the model.

The model runs on Fireworks `firerouter` through a provider interface that also serves DeepSeek and a mock provider. Structured outputs come from Zod schemas, converted to JSON Schema, and validated again on return. Memory retrieval runs on a local MiniLM embedding model with a lexical fallback.

Residents form their own social intentions: an invitation, a favor, an apology, a confidence, a courtship. The target decides live whether to accept. Accepted plans raise the relationship; broken ones lower it. A repeated claim never becomes a fact; the server keeps the source, the listener, and a confidence score for every retelling.

## Development

- `bun test` runs 53 tests: clock, pathfinding, routes, persistence, narrative, the case chain.
- `bun run typecheck` typechecks every package. `bun run smoke` runs the server smoke check.
- `bun run headless:day` simulates one game day with no client attached.
- Type `/dev` in game for the developer view: memories, beliefs, intentions, model metrics. It contains spoilers.
- Regenerating the map needs [uv](https://docs.astral.sh/uv/): `bun tools/town.ts`. The roster regenerates with plain Bun: `bun tools/roster.ts`.

> The fixed truth of the case, including every resident secret, lives in the data files under `packages/engine/src/data/` and `packages/server/src/data/`. Play first, read the data files later.

## Hosting

The town is a single stateful process: one WebSocket server, one SQLite save. The client is static. The simple split is a static host (Vercel, Pages) for the client with `VITE_WS_URL` pointing at a small always-on box (Fly.io, Railway) running the server with a persistent volume. `ODDHAVEN_PORT` sets the server port.

## License

MIT