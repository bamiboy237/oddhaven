import type { EventPayload, GameEvent } from "@oddhaven/shared";

type Handler = (event: GameEvent) => void;
type Sink = (event: GameEvent) => void;

/**
 * Typed publish/subscribe bus. Every published event is first offered to the
 * persistence sinks (event history), then to matching subscribers. Subscribers
 * must not throw; a throwing subscriber is skipped so one bad listener cannot
 * stop the world.
 */
export class EventBus {
  private readonly byType = new Map<string, Set<Handler>>();
  private readonly wildcard = new Set<Handler>();
  private readonly sinks: Sink[] = [];

  on(type: EventPayload["type"], handler: Handler): () => void {
    let set = this.byType.get(type);
    if (!set) {
      set = new Set();
      this.byType.set(type, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  onAny(handler: Handler): () => void {
    this.wildcard.add(handler);
    return () => this.wildcard.delete(handler);
  }

  /** Sinks receive every event, before subscribers. Used for persistence. */
  addSink(sink: Sink): void {
    this.sinks.push(sink);
  }

  publish(payload: EventPayload, atGameMinutes: number): GameEvent {
    const event: GameEvent = {
      eventId: crypto.randomUUID(),
      atGameMinutes,
      payload,
    };
    for (const sink of this.sinks) sink(event);
    for (const handler of this.byType.get(payload.type) ?? []) {
      try {
        handler(event);
      } catch (error) {
        console.error(`Event handler failed for ${payload.type}:`, error);
      }
    }
    for (const handler of this.wildcard) {
      try {
        handler(event);
      } catch (error) {
        console.error(`Wildcard handler failed for ${payload.type}:`, error);
      }
    }
    return event;
  }
}
