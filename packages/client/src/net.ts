import type { ClientMessage, ServerMessage } from "@oddhaven/shared";

type Handler = (message: ServerMessage) => void;
type StatusHandler = (status: "connecting" | "open" | "closed") => void;

class Net {
  private socket: WebSocket | undefined;
  private handlers = new Set<Handler>();
  private statusHandlers = new Set<StatusHandler>();
  private queue: ClientMessage[] = [];
  private playerName = "Traveler";

  connect(playerName: string): void {
    this.playerName = playerName;
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const url = import.meta.env.VITE_WS_URL || `${protocol}//${location.host}/ws`;
    this.setStatus("connecting");
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.addEventListener("open", () => {
      this.setStatus("open");
      this.send({ kind: "join", playerName: this.playerName });
      for (const message of this.queue.splice(0)) this.send(message);
    });
    socket.addEventListener("message", (event) => {
      let parsed: ServerMessage;
      try {
        parsed = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      for (const handler of this.handlers) handler(parsed);
    });
    socket.addEventListener("close", () => {
      this.setStatus("closed");
      window.setTimeout(() => this.connect(this.playerName), 2500);
    });
    socket.addEventListener("error", () => {
      this.setStatus("closed");
    });
  }

  send(message: ClientMessage): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      this.queue.push(message);
      return;
    }
    this.socket.send(JSON.stringify(message));
  }

  on(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  private setStatus(status: "connecting" | "open" | "closed"): void {
    for (const handler of this.statusHandlers) handler(status);
  }
}

export const net = new Net();
