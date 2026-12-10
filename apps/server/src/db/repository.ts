import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AILevel,
  ReplayRecord,
  RoomState,
  SeatIndex,
  SettlementResult,
} from '@fifty-k/engine';

export interface PlayerRecord {
  playerId: string;
  nickname: string;
  playerToken: string;
}

export interface CareerStats {
  playerId: string;
  totalMatches: number;
  wins: number;
  winRate: number;
  firstPlaces: number;
  lastPlaces: number;
  avgCaptured: number;
  declareCount: number;
  declareWins: number;
  declareWinRate: number;
  dualJokerCount: number;
  dualJokerSilentCount: number;
  dualJokerSilentWins: number;
  byAiLevel: Record<
    number,
    { matches: number; wins: number; winRate: number }
  >;
}

export interface MatchSummaryRow {
  id: string;
  roomCode: string | null;
  roundNumber: number;
  modeActual: string;
  finishPlace: number;
  capturedPoints: number;
  scoreDelta: number;
  createdAt: number;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export class Repository {
  constructor(private readonly db: DatabaseSync) {}

  authenticateGuest(nickname: string, existingToken?: string): PlayerRecord {
    const cleanNick = nickname.trim().slice(0, 20) || '牌友';
    const now = Date.now();

    if (existingToken) {
      const th = hashToken(existingToken);
      const row = this.db
        .prepare('SELECT id, nickname FROM players WHERE token_hash = ?')
        .get(th) as { id: string; nickname: string } | undefined;

      if (row) {
        if (cleanNick !== row.nickname) {
          this.db
            .prepare(
              'UPDATE players SET nickname = ?, updated_at = ? WHERE id = ?',
            )
            .run(cleanNick, now, row.id);
        }
        return {
          playerId: row.id,
          nickname: cleanNick,
          playerToken: existingToken,
        };
      }
    }

    const playerId = crypto.randomUUID();
    const playerToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(playerToken);

    this.db
      .prepare(
        'INSERT INTO players (id, token_hash, nickname, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(playerId, tokenHash, cleanNick, now, now);

    return { playerId, nickname: cleanNick, playerToken };
  }

  verifyToken(token: string): { playerId: string; nickname: string } | null {
    if (!token) return null;
    const th = hashToken(token);
    const row = this.db
      .prepare('SELECT id, nickname FROM players WHERE token_hash = ?')
      .get(th) as { id: string; nickname: string } | undefined;
    if (!row) return null;
    return { playerId: row.id, nickname: row.nickname };
  }

  saveRoomSnapshot(room: RoomState): void {
    const now = Date.now();
    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `INSERT INTO rooms (room_code, host_player_id, status, config_json, round_number, last_first_place_seat, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(room_code) DO UPDATE SET
             host_player_id = excluded.host_player_id,
             status = excluded.status,
             config_json = excluded.config_json,
             round_number = excluded.round_number,
             last_first_place_seat = excluded.last_first_place_seat,
             updated_at = excluded.updated_at`,
        )
        .run(
          room.roomCode,
          room.hostPlayerId,
          room.status,
          JSON.stringify(room.config),
          room.roundNumber,
          room.lastFirstPlaceSeat,
          room.createdAt,
          now,
        );

      const upsertSeat = this.db.prepare(
        `INSERT INTO room_seats (room_code, seat_index, kind, player_id, nickname, ready, connected, ai_takeover)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(room_code, seat_index) DO UPDATE SET
           kind = excluded.kind,
           player_id = excluded.player_id,
           nickname = excluded.nickname,
           ready = excluded.ready,
           connected = excluded.connected,
           ai_takeover = excluded.ai_takeover`,
      );

      for (const s of room.seats) {
        upsertSeat.run(
          room.roomCode,
          s.seat,
          s.kind,
          s.playerId,
          s.nickname,
          s.ready ? 1 : 0,
          s.connected ? 1 : 0,
          s.aiTakeover ? 1 : 0,
        );
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  saveMatchResult(params: {
    matchId: string;
    room: RoomState;
    settlement: SettlementResult;
    replay: ReplayRecord;
  }): void {
    const { matchId, room, settlement, replay } = params;
    const now = Date.now();

    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `INSERT INTO matches (
            id, room_code, round_number, mode_actual, declared_seat, dual_joker_seat,
            team_a_raw, team_b_raw, discarded_points, final_net_diff_a, replay_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          matchId,
          room.roomCode,
          replay.roundNumber,
          settlement.mode,
          settlement.declaredSeat,
          settlement.dualJokerSeat,
          settlement.teamARaw,
          settlement.teamBRaw,
          settlement.discardedPoints,
          settlement.finalNetDiffA,
          JSON.stringify(replay),
          now,
        );

      const insertPlayer = this.db.prepare(
        `INSERT INTO match_players (
          match_id, seat_index, player_id, is_ai, ai_level, team_side,
          finish_place, captured_points, score_delta, was_declared_solo, was_dual_joker
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (let s = 0; s < 4; s++) {
        const seat = s as SeatIndex;
        const roomSeat = room.seats[seat];
        const isAi = roomSeat.kind === 'AI' ? 1 : 0;
        const aiLevel: AILevel | null = isAi ? room.config.aiLevel : null;
        const teamSide = settlement.teamA.includes(seat) ? 'TEAM_A' : 'TEAM_B';
        const finishPlace = settlement.finishOrder.indexOf(seat) + 1;
        insertPlayer.run(
          matchId,
          seat,
          roomSeat.kind === 'HUMAN' ? roomSeat.playerId : null,
          isAi,
          aiLevel,
          teamSide,
          finishPlace,
          settlement.capturedBySeat[seat],
          settlement.seatScoreDeltas[seat],
          settlement.declaredSeat === seat ? 1 : 0,
          settlement.dualJokerSeat === seat ? 1 : 0,
        );
      }

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  getPlayerStats(playerId: string): CareerStats {
    const rows = this.db
      .prepare(
        `SELECT mp.*, m.mode_actual
         FROM match_players mp
         JOIN matches m ON m.id = mp.match_id
         WHERE mp.player_id = ?`,
      )
      .all(playerId) as Array<{
      score_delta: number;
      finish_place: number;
      captured_points: number;
      was_declared_solo: number;
      was_dual_joker: number;
      mode_actual: string;
      match_id: string;
    }>;

    const totalMatches = rows.length;
    let wins = 0;
    let firstPlaces = 0;
    let lastPlaces = 0;
    let totalCaptured = 0;
    let declareCount = 0;
    let declareWins = 0;
    let dualJokerCount = 0;
    let dualJokerSilentCount = 0;
    let dualJokerSilentWins = 0;

    const byAiLevel: CareerStats['byAiLevel'] = {};

    for (const r of rows) {
      if (r.score_delta > 0) wins++;
      if (r.finish_place === 1) firstPlaces++;
      if (r.finish_place === 4) lastPlaces++;
      totalCaptured += r.captured_points;
      if (r.was_declared_solo === 1) {
        declareCount++;
        if (r.score_delta > 0) declareWins++;
      }
      if (r.was_dual_joker === 1) {
        dualJokerCount++;
        if (r.mode_actual === 'SILENT_DUAL_JOKER_1V3') {
          dualJokerSilentCount++;
          if (r.score_delta > 0) dualJokerSilentWins++;
        }
      }

      const aiRows = this.db
        .prepare(
          'SELECT DISTINCT ai_level FROM match_players WHERE match_id = ? AND is_ai = 1 AND ai_level IS NOT NULL',
        )
        .all(r.match_id) as Array<{ ai_level: number }>;
      for (const ar of aiRows) {
        if (!byAiLevel[ar.ai_level]) {
          byAiLevel[ar.ai_level] = { matches: 0, wins: 0, winRate: 0 };
        }
        byAiLevel[ar.ai_level].matches++;
        if (r.score_delta > 0) byAiLevel[ar.ai_level].wins++;
      }
    }

    for (const key of Object.keys(byAiLevel)) {
      const entry = byAiLevel[Number(key)];
      entry.winRate = entry.matches > 0 ? entry.wins / entry.matches : 0;
    }

    return {
      playerId,
      totalMatches,
      wins,
      winRate: totalMatches > 0 ? wins / totalMatches : 0,
      firstPlaces,
      lastPlaces,
      avgCaptured: totalMatches > 0 ? totalCaptured / totalMatches : 0,
      declareCount,
      declareWins,
      declareWinRate: declareCount > 0 ? declareWins / declareCount : 0,
      dualJokerCount,
      dualJokerSilentCount,
      dualJokerSilentWins,
      byAiLevel,
    };
  }

  getPlayerMatches(playerId: string, limit = 30): MatchSummaryRow[] {
    const rows = this.db
      .prepare(
        `SELECT m.id, m.room_code, m.round_number, m.mode_actual, mp.finish_place, mp.captured_points, mp.score_delta, m.created_at
         FROM match_players mp
         JOIN matches m ON m.id = mp.match_id
         WHERE mp.player_id = ?
         ORDER BY m.created_at DESC
         LIMIT ?`,
      )
      .all(playerId, limit) as Array<{
      id: string;
      room_code: string | null;
      round_number: number;
      mode_actual: string;
      finish_place: number;
      captured_points: number;
      score_delta: number;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      roomCode: r.room_code,
      roundNumber: r.round_number,
      modeActual: r.mode_actual,
      finishPlace: r.finish_place,
      capturedPoints: r.captured_points,
      scoreDelta: r.score_delta,
      createdAt: r.created_at,
    }));
  }

  getReplay(matchId: string): ReplayRecord | null {
    const row = this.db
      .prepare('SELECT replay_json FROM matches WHERE id = ?')
      .get(matchId) as { replay_json: string } | undefined;
    if (!row) return null;
    return JSON.parse(row.replay_json) as ReplayRecord;
  }
}
