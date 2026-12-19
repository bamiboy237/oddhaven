import { Game } from "./game.js";

const game = new Game();
game.start();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    game.save();
    process.exit(0);
  });
}

const port = Number(process.env.ODDHAVEN_PORT ?? 8787);

const server = Bun.serve({
  port,
  fetch(request, server) {
    const url = new URL(request.url);
    if (url.pathname === "/dev") {
      return Response.json(game.devState());
    }
    if (url.pathname === "/health") {
      return new Response("ok");
    }
    if (server.upgrade(request)) return undefined;
    return new Response("Oddhaven world engine. Connect over WebSocket.", { status: 200 });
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
