-- 001_init.sql: Initial SQLite schema for Fifty-K (五十K) Multiplayer & Replays

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  nickname TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  room_code TEXT PRIMARY KEY,
  host_player_id TEXT NOT NULL,
  status TEXT NOT NULL,
  config_json TEXT NOT NULL,
  round_number INTEGER NOT NULL DEFAULT 0,
  last_first_place_seat INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS room_seats (
  room_code TEXT NOT NULL,
  seat_index INTEGER NOT NULL,
  kind TEXT NOT NULL,
  player_id TEXT,
  nickname TEXT NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0,
  connected INTEGER NOT NULL DEFAULT 0,
  ai_takeover INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_code, seat_index),
  FOREIGN KEY (room_code) REFERENCES rooms(room_code) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  room_code TEXT,
  round_number INTEGER NOT NULL,
  mode_actual TEXT NOT NULL,
  declared_seat INTEGER,
  dual_joker_seat INTEGER,
  team_a_raw INTEGER NOT NULL,
  team_b_raw INTEGER NOT NULL,
  discarded_points INTEGER NOT NULL,
  final_net_diff_a INTEGER NOT NULL,
  replay_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS match_players (
  match_id TEXT NOT NULL,
  seat_index INTEGER NOT NULL,
  player_id TEXT,
  is_ai INTEGER NOT NULL DEFAULT 0,
  ai_level INTEGER,
  team_side TEXT NOT NULL,
  finish_place INTEGER NOT NULL,
  captured_points INTEGER NOT NULL,
  score_delta INTEGER NOT NULL,
  was_declared_solo INTEGER NOT NULL DEFAULT 0,
  was_dual_joker INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, seat_index),
  FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_match_players_player ON match_players(player_id);
CREATE INDEX IF NOT EXISTS idx_matches_created ON matches(created_at DESC);
