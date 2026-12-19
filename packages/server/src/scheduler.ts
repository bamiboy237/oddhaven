/** Event-driven agent scheduler. The world emits events; this decides which
 * resident thinks next, in what order, and how often. Per the design doc:
 * wake agents on meaningful observations, conversations, arrival, failed
 * actions, goal completion and scheduled reflection — and filter routine
 * encounters before any inference. */

export type WakeReason =
  | { kind: "player.approached" }
  | { kind: "utterance"; speakerId: string; text: string }
  | { kind: "arrived" }
  | { kind: "plan.block-ended"; activity: string }
  | { kind: "social.opportunity"; otherId: string }
  | { kind: "action.failed"; action: string; reason: string }
  | { kind: "scheduled"; task: "plan" | "reflect" | "intention" };

export type Wake = {
  residentId: string;
  reason: WakeReason;
  /** 1 player-facing, 2 social reply, 3 ordinary decision, 4 background. */
  priority: number;
};

/** Minimum game minutes between the same kind of wake for one resident. */
const DEBOUNCE: Record<string, number> = {
  "player.approached": 120,
  utterance: 2,
  arrived: 20,
  "plan.block-ended": 20,
  "social.opportunity": 60,
  "action.failed": 30,
  scheduled: 0,
};

export class AgentScheduler {
  private queue: Wake[] = [];
  private readonly queued = new Set<string>();
  private readonly busy = new Set<string>();
  private readonly lastWake = new Map<string, number>();
  private inFlight = 0;

  constructor(
    private readonly limit: number,
    private readonly now: () => number,
    private readonly handler: (wake: Wake) => Promise<void>,
  ) {}

  wake(residentId: string, reason: WakeReason, priority = 3): void {
    const key = `${residentId}:${reason.kind}`;
    const minute = this.now();
    const debounce = DEBOUNCE[reason.kind] ?? 0;
    if (minute - (this.lastWake.get(key) ?? -Infinity) < debounce) return;
    if (this.queued.has(key) || this.busy.has(residentId)) return;
    this.lastWake.set(key, minute);
    this.queued.add(key);
    this.queue.push({ residentId, reason, priority });
    this.queue.sort((a, b) => a.priority - b.priority);
  }

  /** Start every wake that fits the concurrency limit. Safe to call each tick. */
  pump(): void {
    while (this.inFlight < this.limit && this.queue.length > 0) {
      const index = this.queue.findIndex((wake) => !this.busy.has(wake.residentId));
      if (index < 0) return;
      const wake = this.queue.splice(index, 1)[0]!;
      const key = `${wake.residentId}:${wake.reason.kind}`;
      this.queued.delete(key);
      this.busy.add(wake.residentId);
      this.inFlight++;
      void this.handler(wake)
        .catch((error) => {
          console.error(`Wake failed for ${wake.residentId}:`, (error as Error).message);
        })
        .finally(() => {
          this.busy.delete(wake.residentId);
          this.inFlight--;
          this.pump();
        });
    }
  }

  isBusy(residentId: string): boolean {
    return this.busy.has(residentId);
  }

  get pending(): number {
    return this.queue.length;
  }
}
