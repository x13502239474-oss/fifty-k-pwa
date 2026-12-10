import {
  DEFAULT_RULE_CONFIG,
  type AILevel,
  type RoomConfig,
  type RoomSeat,
  type RoomState,
  type SeatIndex,
} from './types.js';

export function createDefaultRoomConfig(
  partial: Partial<RoomConfig> = {},
): RoomConfig {
  return {
    modePreset: partial.modePreset ?? '4H',
    aiLevel: partial.aiLevel ?? 3,
    allowAiBackfill: partial.allowAiBackfill ?? true,
    turnTimeoutMs: partial.turnTimeoutMs ?? 30000,
    disconnectGraceMs: partial.disconnectGraceMs ?? 60000,
    ruleConfig: {
      ...DEFAULT_RULE_CONFIG,
      ...(partial.ruleConfig ?? {}),
    },
  };
}

function makeEmptySeat(seat: SeatIndex): RoomSeat {
  return {
    seat,
    kind: 'EMPTY',
    playerId: null,
    nickname: `座位 ${seat + 1}`,
    ready: false,
    connected: false,
    aiTakeover: false,
    disconnectedAt: null,
  };
}

export function createRoom(params: {
  roomCode: string;
  hostPlayerId: string;
  hostNickname: string;
  config?: Partial<RoomConfig>;
  now?: number;
}): RoomState {
  const config = createDefaultRoomConfig(params.config);
  const seats: [RoomSeat, RoomSeat, RoomSeat, RoomSeat] = [
    {
      seat: 0,
      kind: 'HUMAN',
      playerId: params.hostPlayerId,
      nickname: params.hostNickname,
      ready: true,
      connected: true,
      aiTakeover: false,
      disconnectedAt: null,
    },
    makeEmptySeat(1),
    makeEmptySeat(2),
    makeEmptySeat(3),
  ];

  return applyModeAiSlots({
    roomCode: params.roomCode,
    hostPlayerId: params.hostPlayerId,
    status: 'WAITING',
    config,
    seats,
    roundNumber: 0,
    lastFirstPlaceSeat: null,
    createdAt: params.now ?? Date.now(),
  });
}

function getAiSlotTarget(modePreset: RoomConfig['modePreset']): number {
  if (modePreset === '2H_2AI') return 2;
  if (modePreset === '3H_1AI') return 1;
  return 0;
}

function applyModeAiSlots(room: RoomState): RoomState {
  if (room.status !== 'WAITING') return room;
  const targetAi = getAiSlotTarget(room.config.modePreset);
  const seats = room.seats.map((s) => ({ ...s })) as RoomState['seats'];

  // First clear existing AI seats
  for (const s of seats) {
    if (s.kind === 'AI') {
      Object.assign(s, makeEmptySeat(s.seat));
    }
  }

  // Place AI seats from seat 3 backwards on empty slots
  let placed = 0;
  for (let i = 3; i >= 0 && placed < targetAi; i--) {
    if (seats[i].kind === 'EMPTY') {
      seats[i] = {
        seat: i as SeatIndex,
        kind: 'AI',
        playerId: `ai-seat-${i}`,
        nickname: `AI Lv.${room.config.aiLevel} #${i + 1}`,
        ready: true,
        connected: true,
        aiTakeover: false,
        disconnectedAt: null,
      };
      placed++;
    }
  }

  return { ...room, seats };
}

export function joinRoom(
  room: RoomState,
  playerId: string,
  nickname: string,
): { ok: true; room: RoomState; seat: SeatIndex } | { ok: false; code: string; reason: string } {
  if (room.status === 'DISSOLVED') {
    return { ok: false, code: 'ROOM_DISSOLVED', reason: '房间已解散' };
  }

  // Rejoin existing seat if player already in room
  const existing = room.seats.find(
    (s) => s.kind === 'HUMAN' && s.playerId === playerId,
  );
  if (existing) {
    const seats = room.seats.map((s) =>
      s.seat === existing.seat
        ? {
            ...s,
            nickname,
            connected: true,
            aiTakeover: false,
            disconnectedAt: null,
          }
        : s,
    ) as RoomState['seats'];
    return {
      ok: true,
      room: { ...room, seats },
      seat: existing.seat,
    };
  }

  if (room.status !== 'WAITING') {
    return {
      ok: false,
      code: 'GAME_IN_PROGRESS',
      reason: '对局已开始，无法新加入房间',
    };
  }

  const emptySeat = room.seats.find((s) => s.kind === 'EMPTY');
  if (!emptySeat) {
    return { ok: false, code: 'ROOM_FULL', reason: '房间人数已满' };
  }

  const seats = room.seats.map((s) =>
    s.seat === emptySeat.seat
      ? {
          seat: s.seat,
          kind: 'HUMAN' as const,
          playerId,
          nickname,
          ready: false,
          connected: true,
          aiTakeover: false,
          disconnectedAt: null,
        }
      : s,
  ) as RoomState['seats'];

  return {
    ok: true,
    room: { ...room, seats },
    seat: emptySeat.seat,
  };
}

export function leaveRoom(room: RoomState, playerId: string): RoomState {
  if (room.status === 'DISSOLVED') return room;

  if (playerId === room.hostPlayerId && room.status === 'WAITING') {
    return { ...room, status: 'DISSOLVED' };
  }

  const seats = room.seats.map((s) =>
    s.kind === 'HUMAN' && s.playerId === playerId
      ? room.status === 'WAITING'
        ? makeEmptySeat(s.seat)
        : { ...s, connected: false, aiTakeover: true }
      : s,
  ) as RoomState['seats'];

  let updated: RoomState = { ...room, seats };
  if (room.status === 'WAITING') {
    updated = applyModeAiSlots(updated);
  }
  return updated;
}

export function setSeatReady(
  room: RoomState,
  playerId: string,
  ready: boolean,
): RoomState {
  if (room.status !== 'WAITING') return room;
  const seats = room.seats.map((s) =>
    s.kind === 'HUMAN' && s.playerId === playerId ? { ...s, ready } : s,
  ) as RoomState['seats'];
  return { ...room, seats };
}

export function updateRoomConfig(
  room: RoomState,
  requesterId: string,
  patch: Partial<RoomConfig>,
): { ok: true; room: RoomState } | { ok: false; code: string; reason: string } {
  if (requesterId !== room.hostPlayerId) {
    return { ok: false, code: 'NOT_HOST', reason: '仅房主可修改房间配置' };
  }
  if (room.status !== 'WAITING') {
    return { ok: false, code: 'GAME_IN_PROGRESS', reason: '对局进行中无法修改' };
  }
  const nextConfig: RoomConfig = {
    ...room.config,
    ...patch,
    ruleConfig: {
      ...room.config.ruleConfig,
      ...(patch.ruleConfig ?? {}),
    },
  };
  return {
    ok: true,
    room: applyModeAiSlots({ ...room, config: nextConfig }),
  };
}

export function canStartRoomGame(
  room: RoomState,
  requesterId: string,
): { ok: true; roomToStart: RoomState } | { ok: false; code: string; reason: string } {
  if (requesterId !== room.hostPlayerId) {
    return { ok: false, code: 'NOT_HOST', reason: '仅房主可以开始游戏' };
  }
  if (room.status !== 'WAITING') {
    return { ok: false, code: 'ALREADY_STARTED', reason: '游戏已经开始' };
  }

  const seats = room.seats.map((s) => ({ ...s })) as RoomState['seats'];
  const unreadyHuman = seats.find(
    (s) => s.kind === 'HUMAN' && s.playerId !== room.hostPlayerId && !s.ready,
  );
  if (unreadyHuman) {
    return {
      ok: false,
      code: 'PLAYERS_NOT_READY',
      reason: `玩家 ${unreadyHuman.nickname} 尚未准备`,
    };
  }

  const emptyCount = seats.filter((s) => s.kind === 'EMPTY').length;
  if (emptyCount > 0) {
    if (!room.config.allowAiBackfill) {
      return {
        ok: false,
        code: 'NOT_ENOUGH_PLAYERS',
        reason: '需要 4 名玩家或开启 AI 补位后方可开始',
      };
    }
    for (const s of seats) {
      if (s.kind === 'EMPTY') {
        s.kind = 'AI';
        s.playerId = `ai-seat-${s.seat}`;
        s.nickname = `AI Lv.${room.config.aiLevel} #${s.seat + 1}`;
        s.ready = true;
        s.connected = true;
      }
    }
  }

  return {
    ok: true,
    roomToStart: {
      ...room,
      status: 'PLAYING',
      seats,
    },
  };
}

export function markSeatDisconnected(
  room: RoomState,
  playerId: string,
  now = Date.now(),
): RoomState {
  const seats = room.seats.map((s) =>
    s.kind === 'HUMAN' && s.playerId === playerId
      ? { ...s, connected: false, disconnectedAt: now }
      : s,
  ) as RoomState['seats'];
  return { ...room, seats };
}

export function activateAiTakeover(
  room: RoomState,
  seat: SeatIndex,
): RoomState {
  const seats = room.seats.map((s) =>
    s.seat === seat && s.kind === 'HUMAN' && !s.connected
      ? { ...s, aiTakeover: true }
      : s,
  ) as RoomState['seats'];
  return { ...room, seats };
}

export function dissolveRoom(
  room: RoomState,
  requesterId: string,
): { ok: true; room: RoomState } | { ok: false; code: string; reason: string } {
  if (requesterId !== room.hostPlayerId) {
    return { ok: false, code: 'NOT_HOST', reason: '仅房主可解散房间' };
  }
  return { ok: true, room: { ...room, status: 'DISSOLVED' } };
}

export function setAiDifficulty(room: RoomState, aiLevel: AILevel): RoomState {
  const seats = room.seats.map((s) =>
    s.kind === 'AI' ? { ...s, nickname: `AI Lv.${aiLevel} #${s.seat + 1}` } : s,
  ) as RoomState['seats'];
  return {
    ...room,
    config: { ...room.config, aiLevel },
    seats,
  };
}

export const RoomEngine = {
  createDefaultRoomConfig,
  createRoom,
  joinRoom,
  leaveRoom,
  setSeatReady,
  updateRoomConfig,
  canStartRoomGame,
  markSeatDisconnected,
  activateAiTakeover,
  dissolveRoom,
  setAiDifficulty,
};
