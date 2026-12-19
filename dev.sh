#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

bun -e 'import { loadConfig } from "./packages/server/src/config.ts"; loadConfig();'
bun run packages/server/src/index.ts &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT

bun run --cwd packages/client dev &
client_pid=$!
trap 'kill "$server_pid" "$client_pid" 2>/dev/null || true' EXIT
while kill -0 "$server_pid" "$client_pid" 2>/dev/null; do sleep 1; done
if kill -0 "$server_pid" 2>/dev/null; then wait "$client_pid"; else wait "$server_pid"; fi
