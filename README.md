# Oddhaven

Oddhaven is a living-town mystery RPG set in a small Oregon town in 1988. You’ve just inherited a house there. Arthur Bell is missing, and you can ask people about him, compare what they tell you, and decide what happened.

The town has 50 autonomous residents with their own routines, memories, and relationships. If you want to talk to the librarian, you have to find her. If you tell someone a secret, they might tell someone else.

![The town in Oddhaven](screenshots/26-town-overview.png)

## Run it locally

You'll need [Bun](https://bun.sh) and a model you can reach through an OpenAI-compatible API. The API can run locally or be hosted.

```sh
git clone https://github.com/bamiboy237/oddhaven
cd oddhaven
bun install
cp .env.example .env
```

In `.env`, set `ODDHAVEN_API_BASE_URL` to the API base (not the full completions URL), `ODDHAVEN_MODEL` to the model ID, and `ODDHAVEN_API_KEY` if your endpoint needs one. If it supports JSON object mode but not JSON schemas, set `ODDHAVEN_JSON_MODE=object`.

Run `./dev.sh` and open <http://localhost:5173>. The first run simulates two weeks of history. The town is saved to `oddhaven-server.sqlite` by default, so closing the tab doesn't start a new game.

## Playing

- Click a place to walk there. Click a resident to talk. Hold Shift to jog.
- Press **J** for the journal, **M** for the map, and **R** for the radio.
- Use **People** to arrange a meeting, or type `/help` for more controls.

## Checks

- `bun test` runs the game and engine tests without a model.
- `bun run typecheck` checks all four packages.
- `bun run headless:day` simulates a day without opening the game.
- `bun run smoke` makes real calls to the model configured in `.env`.

The developer view and case data contain spoilers.

MIT licensed.
