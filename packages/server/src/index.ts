import { Game } from "./game.js";

const port = Number(process.env.ODDHAVEN_PORT ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid ODDHAVEN_PORT.");

const debug = process.env.ODDHAVEN_DEBUG === "true";
const game = new Game();
game.start();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    game.save();
    process.exit(0);
  });
}

const server = Bun.serve({
  port,
  fetch(request, server) {
    const url = new URL(request.url);
    if (debug && url.pathname === "/dev") {
      return Response.json(game.devState());
    }
    if (url.pathname === "/health") {
      return new Response("ok");
    }
    if (url.pathname === "/ws" || url.pathname === "/") {
      if (server.upgrade(request)) return undefined;
    }
    return new Response("Not found", { status: 404 });
  },
  websocket: {
    open(ws) {
      game.connect(ws);
    },
    message(ws, message) {
      void game.handleMessage(ws, String(message));
    },
    close(ws) {
      game.disconnect(ws);
    },
  },
});

console.log(`Oddhaven world engine listening on ws://localhost:${server.port}`);
