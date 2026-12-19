-- Initial schema. Event history is the replay and provenance record for the
-- whole town; snapshots serialize the world for save and reload.

CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  game_minutes INTEGER NOT NULL,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  game_minutes INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_event_history_game_minutes
  ON event_history (game_minutes);

CREATE INDEX IF NOT EXISTS idx_event_history_type
  ON event_history (type);
