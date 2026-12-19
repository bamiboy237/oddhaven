#!/usr/bin/env bash
# Start the town server and the game client together.
set -euo pipefail
cd "$(dirname "$0")"

bun run packages/server/src/index.ts &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT

bun run --cwd packages/client dev
