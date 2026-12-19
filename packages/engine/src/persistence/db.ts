import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  eventPayloadSchema,
  type GameEvent,
} from "@oddhaven/shared";

/**
 * SQLite persistence. Raw SQL through bun:sqlite (same queries would run on
 * better-sqlite3 under Node). Migrations are plain SQL files in the
 * migrations folder, applied in name order exactly once.
 */
export class WorldStore {
  private readonly db: Database;
  private eventInserts = 0;

  constructor(path: string) {
    this.db = new Database(path, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS applied_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))",
    );
    const dir = join(import.meta.dir, "migrations");
    const names = readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    for (const name of names) {
      const applied = this.db
        .query("SELECT name FROM applied_migrations WHERE name = ?")
        .get(name);
      if (applied) continue;
      const sql = readFileSync(join(dir, name), "utf8");
      this.db.transaction(() => {
        this.db.exec(sql);
        this.db
          .query("INSERT INTO applied_migrations (name) VALUES (?)")
          .run(name);
      })();
    }
  }

  batchEvents(advance: () => void): void {
    this.db.transaction(advance)();
  }

  appendEvent(event: GameEvent): void {
    // Movement is the highest-frequency event and is fully recoverable from
    // snapshots. Persisting every tile step made the save 881 MB.
    if (event.payload.type === "resident.moved") return;
    this.db
      .query(
        "INSERT OR IGNORE INTO event_history (event_id, game_minutes, type, payload) VALUES (?, ?, ?, ?)",
      )
      .run(
        event.eventId,
        event.atGameMinutes,
        event.payload.type,
        JSON.stringify(event.payload),
      );
  }

  eventsSince(gameMinutes: number, limit = 100): GameEvent[] {
    const rows = this.db
      .query(
        "SELECT event_id, game_minutes, payload FROM event_history WHERE game_minutes >= ? ORDER BY id LIMIT ?",
      )
      .all(gameMinutes, limit) as Array<{
      event_id: string;
      game_minutes: number;
      payload: string;
    }>;
    return rows.map((row) => ({
      eventId: row.event_id,
      atGameMinutes: row.game_minutes,
      payload: eventPayloadSchema.parse(JSON.parse(row.payload)),
    }));
  }

  eventCount(): number {
    const row = this.db
      .query("SELECT COUNT(*) AS count FROM event_history")
      .get() as { count: number };
    return row.count;
  }

  saveSnapshot(gameMinutes: number, data: string): void {
    this.db
      .query("INSERT INTO snapshots (game_minutes, data) VALUES (?, ?)")
      .run(gameMinutes, data);
    this.db
      .query(
        "DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 8)",
      )
      .run();
    this.db
      .query(
        "DELETE FROM event_history WHERE id NOT IN (SELECT id FROM event_history ORDER BY id DESC LIMIT 50000)",
      )
      .run();
  }

  latestSnapshot(): { gameMinutes: number; data: string } | null {
    const row = this.db
      .query(
        "SELECT game_minutes, data FROM snapshots ORDER BY id DESC LIMIT 1",
      )
      .get() as { game_minutes: number; data: string } | null;
    return row
      ? { gameMinutes: row.game_minutes, data: row.data }
      : null;
  }

  close(): void {
    this.db.close();
  }
}
