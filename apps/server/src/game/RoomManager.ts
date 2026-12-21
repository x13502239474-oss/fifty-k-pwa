import crypto from 'node:crypto';
import type { Server } from 'socket.io';
import {
  AIEngine,
  GameEngine,
  RoomEngine,
  findAllLegalMoves,
  type GameState,
  type RoomConfig,
  type RoomState,
  type SeatIndex,
} from '@fifty-k/engine';
import type { ServerConfig } from '../config.js';
import type { Repository } from '../db/repository.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function cryptoRng(): number {
  return crypto.randomInt(0, 1_000_000_000) / 1_000_000_000;
}

interface LiveRoomContext {
  room: RoomState;
  gameState: GameState | null;
  actionSeq: number;
  turnTimer: NodeJS.Timeout | null;
  aiTimer: NodeJS.Timeout | null;
  graceTimers: Map<SeatIndex, NodeJS.Timeout>;
  socketByPlayer: Map<string, string>;
  playerBySocket: Map<string, string>;
}

export class RoomManager {
  private readonly rooms = new Map<string, LiveRoomContext>();

  constructor(
    private readonly io: Server,
    private readonly repo: Repository,
    private readonly config: ServerConfig,
    private readonly aiStepDelayMs = 420,
  ) {}

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Failed to generate unique room code');
  }

  getRoom(roomCode: string): RoomState | null {
    return this.rooms.get(roomCode.toUpperCase())?.room ?? null;
  }

  createRoom(params: {
    hostPlayerId: string;
    hostNickname: string;
    socketId?: string;
    config?: Partial<RoomConfig>;
  }): RoomState {
    const roomCode = this.generateRoomCode();
    const room = RoomEngine.createRoom({
      roomCode,
      hostPlayerId: params.hostPlayerId,
      hostNickname: params.hostNickname,
      config: {
        turnTimeoutMs: this.config.turnTimeoutMs,
        disconnectGraceMs: this.config.disconnectGraceMs,
        ...(params.config ?? {}),
      },
    });

    const ctx: LiveRoomContext = {
      room,
      gameState: null,
      actionSeq: 0,
      turnTimer: null,
      aiTimer: null,
      graceTimers: new Map(),
      socketByPlayer: new Map(),
      playerBySocket: new Map(),
    };
    if (params.socketId) {
      ctx.socketByPlayer.set(params.hostPlayerId, params.socketId);
      ctx.playerBySocket.set(params.socketId, params.hostPlayerId);
    }

    this.rooms.set(roomCode, ctx);
    this.repo.saveRoomSnapshot(room);
    return room;
  }

  joinRoom(params: {
    roomCode: string;
    playerId: string;
    nickname: string;
    socketId: string;
  }): { ok: true; room: RoomState; seat: SeatIndex } | { ok: false; code: string; reason: string } {
    const code = params.roomCode.toUpperCase().trim();
    const ctx = this.rooms.get(code);
    if (!ctx) {
      return { ok: false, code: 'ROOM_NOT_FOUND', reason: '房间不存在或已解散' };
    }

    const res = RoomEngine.joinRoom(ctx.room, params.playerId, params.nickname);
    if (!res.ok) return res;

    ctx.room = res.room;

    // Clear grace timer if player reconnected
    const existingGrace = ctx.graceTimers.get(res.seat);
    if (existingGrace) {
      clearTimeout(existingGrace);
      ctx.graceTimers.delete(res.seat);
    }

    // Bind latest socket to player
    const oldSocket = ctx.socketByPlayer.get(params.playerId);
    if (oldSocket && oldSocket !== params.socketId) {
      ctx.playerBySocket.delete(oldSocket);
    }
    ctx.socketByPlayer.set(params.playerId, params.socketId);
    ctx.playerBySocket.set(params.socketId, params.playerId);

    this.repo.saveRoomSnapshot(ctx.room);
    this.broadcastRoom(ctx);

    if (ctx.gameState) {
      this.sendGameStateToSeat(ctx, res.seat);
    }

    return { ok: true, room: ctx.room, seat: res.seat };
  }

  leaveRoom(roomCode: string, playerId: string): void {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx) return;

    const prevStatus = ctx.room.status;
    ctx.room = RoomEngine.leaveRoom(ctx.room, playerId);
    this.repo.saveRoomSnapshot(ctx.room);

    const sid = ctx.socketByPlayer.get(playerId);
    if (sid) {
      ctx.socketByPlayer.delete(playerId);
      ctx.playerBySocket.delete(sid);
    }

    if (ctx.room.status === 'DISSOLVED' && prevStatus !== 'DISSOLVED') {
      this.clearTimers(ctx);
      this.io.to(ctx.room.roomCode).emit('room:dissolved', {
        roomCode: ctx.room.roomCode,
        reason: '房主离开了房间，房间已解散',
      });
      this.rooms.delete(ctx.room.roomCode);
      return;
    }

    this.broadcastRoom(ctx);
    if (ctx.gameState) {
      this.scheduleNextTurnIfNeeded(ctx);
    }
  }

  handleDisconnect(socketId: string): void {
    for (const ctx of this.rooms.values()) {
      const playerId = ctx.playerBySocket.get(socketId);
      if (!playerId) continue;

      ctx.playerBySocket.delete(socketId);
      if (ctx.socketByPlayer.get(playerId) === socketId) {
        ctx.socketByPlayer.delete(playerId);
      }

      const seatObj = ctx.room.seats.find(
        (s) => s.kind === 'HUMAN' && s.playerId === playerId,
      );
      if (!seatObj) continue;

      ctx.room = RoomEngine.markSeatDisconnected(ctx.room, playerId);
      this.repo.saveRoomSnapshot(ctx.room);
      this.broadcastRoom(ctx);

      if (ctx.gameState && ctx.gameState.phase !== 'FINISHED') {
        const seat = seatObj.seat;
        const graceMs = ctx.room.config.disconnectGraceMs;
        const timer = setTimeout(() => {
          ctx.graceTimers.delete(seat);
          const s = ctx.room.seats[seat];
          if (s.kind === 'HUMAN' && !s.connected) {
            ctx.room = RoomEngine.activateAiTakeover(ctx.room, seat);
            this.repo.saveRoomSnapshot(ctx.room);
            this.broadcastRoom(ctx);
            this.scheduleNextTurnIfNeeded(ctx);
          }
        }, graceMs);
        ctx.graceTimers.set(seat, timer);
      }
    }
  }

  setReady(roomCode: string, playerId: string, ready: boolean): void {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx) return;
    ctx.room = RoomEngine.setSeatReady(ctx.room, playerId, ready);
    this.repo.saveRoomSnapshot(ctx.room);
    this.broadcastRoom(ctx);
  }

  updateConfig(
    roomCode: string,
    requesterId: string,
    patch: Partial<RoomConfig>,
  ): { ok: true; room: RoomState } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx) {
      return { ok: false, code: 'ROOM_NOT_FOUND', reason: '房间不存在' };
    }
    const res = RoomEngine.updateRoomConfig(ctx.room, requesterId, patch);
    if (!res.ok) return res;
    ctx.room = res.room;
    this.repo.saveRoomSnapshot(ctx.room);
    this.broadcastRoom(ctx);
    return { ok: true, room: ctx.room };
  }

  dissolveRoom(
    roomCode: string,
    requesterId: string,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx) {
      return { ok: false, code: 'ROOM_NOT_FOUND', reason: '房间不存在' };
    }
    const res = RoomEngine.dissolveRoom(ctx.room, requesterId);
    if (!res.ok) return res;
    ctx.room = res.room;
    this.clearTimers(ctx);
    this.repo.saveRoomSnapshot(ctx.room);
    this.io.to(ctx.room.roomCode).emit('room:dissolved', {
      roomCode: ctx.room.roomCode,
      reason: '房主已解散房间',
    });
    this.rooms.delete(ctx.room.roomCode);
    return { ok: true };
  }

  startGame(
    roomCode: string,
    requesterId: string,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx) {
      return { ok: false, code: 'ROOM_NOT_FOUND', reason: '房间不存在' };
    }

    if (ctx.gameState && ctx.gameState.phase !== 'FINISHED') {
      return { ok: false, code: 'ALREADY_STARTED', reason: '当前对局尚未结束' };
    }

    let roomToUse = ctx.room;
    if (ctx.room.status === 'WAITING') {
      const check = RoomEngine.canStartRoomGame(ctx.room, requesterId);
      if (!check.ok) return check;
      roomToUse = check.roomToStart;
    } else if (requesterId !== ctx.room.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', reason: '仅房主可以开启下一局' };
    }

    const roundNumber = roomToUse.roundNumber + 1;
    const dealStarter =
      roomToUse.lastFirstPlaceSeat ?? (crypto.randomInt(0, 4) as SeatIndex);

    ctx.room = {
      ...roomToUse,
      status: 'PLAYING',
      roundNumber,
    };
    ctx.gameState = GameEngine.createRound({
      roundNumber,
      dealStarter,
      rng: cryptoRng,
      config: ctx.room.config.ruleConfig,
    });
    ctx.actionSeq++;

    this.repo.saveRoomSnapshot(ctx.room);
    this.broadcastRoom(ctx);
    this.broadcastAllGameStates(ctx);
    this.scheduleNextTurnIfNeeded(ctx);
    return { ok: true };
  }

  redealRound(
    roomCode: string,
    requesterId: string,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx || !ctx.gameState) {
      return { ok: false, code: 'NO_ACTIVE_GAME', reason: '当前尚未开局' };
    }
    if (requesterId !== ctx.room.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', reason: '仅房主可执行重新发牌' };
    }

    this.clearTurnTimers(ctx);
    const dealStarter = ctx.gameState.dealStarter;
    ctx.gameState = GameEngine.createRound({
      roundNumber: ctx.room.roundNumber,
      dealStarter,
      rng: cryptoRng,
      config: ctx.room.config.ruleConfig,
    });
    ctx.actionSeq++;

    this.broadcastAllGameStates(ctx);
    this.io.to(ctx.room.roomCode).emit('room:redealt', {
      roundNumber: ctx.room.roundNumber,
    });
    this.scheduleNextTurnIfNeeded(ctx);
    return { ok: true };
  }

  requestRedeal(
    roomCode: string,
    requesterId: string,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx || !ctx.gameState) {
      return { ok: false, code: 'NO_ACTIVE_GAME', reason: '当前尚未开局' };
    }
    const seat = ctx.room.seats.find(
      (s) => s.kind === 'HUMAN' && s.playerId === requesterId,
    );
    if (!seat) {
      return { ok: false, code: 'NOT_IN_ROOM', reason: '你不在当前房间座位中' };
    }
    this.io.to(ctx.room.roomCode).emit('room:redeal_requested', {
      nickname: seat.nickname,
      seat: seat.seat,
    });
    return { ok: true };
  }

  declareQueenHighRedeal(
    roomCode: string,
    playerId: string,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx || !ctx.gameState) {
      return { ok: false, code: 'NO_ACTIVE_GAME', reason: '当前没有进行中的对局' };
    }
    const seat = this.findPlayerSeat(ctx, playerId);
    if (seat === null) {
      return { ok: false, code: 'NOT_IN_ROOM', reason: '你不在当前房间座位中' };
    }
    if (!GameEngine.canSeatDeclareQueenHighRedeal(ctx.gameState, seat)) {
      return {
        ok: false,
        code: 'NOT_ELIGIBLE_QUEEN_HIGH',
        reason: '当前手牌不符合「Q大不打牌」和牌重发条件（需无K/A/2/大小王且无炸弹，且首张牌尚未打出）',
      };
    }

    this.clearTurnTimers(ctx);
    const proofHand = ctx.gameState.initialHands[seat].map((c) => ({ ...c }));
    const nickname = ctx.room.seats[seat].nickname;
    ctx.gameState = GameEngine.redealForQueenHigh(ctx.gameState, seat, {
      rng: cryptoRng,
    });
    ctx.actionSeq++;

    this.broadcastAllGameStates(ctx);
    this.io.to(ctx.room.roomCode).emit('room:queen_high_redeal', {
      seat,
      nickname,
      hand: proofHand,
      roundNumber: ctx.room.roundNumber,
    });
    this.scheduleNextTurnIfNeeded(ctx);
    return { ok: true };
  }

  submitDeclaration(
    roomCode: string,
    playerId: string,
    declare: boolean,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx || !ctx.gameState) {
      return { ok: false, code: 'NO_ACTIVE_GAME', reason: '当前没有进行中的对局' };
    }
    const seat = this.findPlayerSeat(ctx, playerId);
    if (seat === null) {
      return { ok: false, code: 'NOT_IN_ROOM', reason: '你不在当前房间座位中' };
    }
    if (ctx.gameState.phase !== 'DECLARATION') {
      return { ok: false, code: 'WRONG_PHASE', reason: '当前不在宣战阶段' };
    }
    const expected = ctx.gameState.declarationOrder[ctx.gameState.declarationIndex];
    if (seat !== expected) {
      return { ok: false, code: 'NOT_YOUR_TURN', reason: '尚未轮到你表态宣战' };
    }

    this.clearTurnTimers(ctx);
    ctx.gameState = GameEngine.submitDeclaration(ctx.gameState, seat, declare);
    ctx.actionSeq++;
    this.broadcastAllGameStates(ctx);
    this.scheduleNextTurnIfNeeded(ctx);
    return { ok: true };
  }

  submitPlay(
    roomCode: string,
    playerId: string,
    cardIds: readonly string[],
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx || !ctx.gameState) {
      return { ok: false, code: 'NO_ACTIVE_GAME', reason: '当前没有进行中的对局' };
    }
    const seat = this.findPlayerSeat(ctx, playerId);
    if (seat === null) {
      return { ok: false, code: 'NOT_IN_ROOM', reason: '你不在当前房间座位中' };
    }

    const validation = GameEngine.validatePlay(ctx.gameState, seat, cardIds);
    if (!validation.ok) {
      return { ok: false, code: validation.code, reason: validation.reason };
    }

    this.clearTurnTimers(ctx);
    ctx.gameState = GameEngine.submitPlay(ctx.gameState, seat, cardIds);
    ctx.actionSeq++;
    this.afterGameMutation(ctx);
    return { ok: true };
  }

  submitPass(
    roomCode: string,
    playerId: string,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx || !ctx.gameState) {
      return { ok: false, code: 'NO_ACTIVE_GAME', reason: '当前没有进行中的对局' };
    }
    const seat = this.findPlayerSeat(ctx, playerId);
    if (seat === null) {
      return { ok: false, code: 'NOT_IN_ROOM', reason: '你不在当前房间座位中' };
    }

    const validation = GameEngine.validatePass(ctx.gameState, seat);
    if (!validation.ok) {
      return { ok: false, code: validation.code, reason: validation.reason };
    }

    this.clearTurnTimers(ctx);
    ctx.gameState = GameEngine.submitPass(ctx.gameState, seat);
    ctx.actionSeq++;
    this.afterGameMutation(ctx);
    return { ok: true };
  }

  submitSurrender(
    roomCode: string,
    playerId: string,
  ): { ok: true } | { ok: false; code: string; reason: string } {
    const ctx = this.rooms.get(roomCode.toUpperCase());
    if (!ctx || !ctx.gameState) {
      return { ok: false, code: 'NO_ACTIVE_GAME', reason: '当前没有进行中的对局' };
    }
    if (ctx.gameState.phase === 'FINISHED') {
      return { ok: false, code: 'ROUND_ALREADY_FINISHED', reason: '本局已结束，无法认输' };
    }
    const seat = this.findPlayerSeat(ctx, playerId);
    if (seat === null) {
      return { ok: false, code: 'NOT_IN_ROOM', reason: '你不在当前房间座位中' };
    }
    if (ctx.gameState.finishOrder.includes(seat)) {
      return { ok: false, code: 'PLAYER_ALREADY_FINISHED', reason: '你已出完手牌，无需认输' };
    }

    this.clearTurnTimers(ctx);
    ctx.gameState = GameEngine.submitSurrender(ctx.gameState, seat);
    ctx.actionSeq++;
    this.afterGameMutation(ctx);
    return { ok: true };
  }

  private afterGameMutation(ctx: LiveRoomContext): void {
    const gs = ctx.gameState!;
    if (gs.phase === 'FINISHED' && gs.settlement) {
      this.clearTurnTimers(ctx);
      ctx.room = {
        ...ctx.room,
        lastFirstPlaceSeat: gs.settlement.finishOrder[0],
      };
      this.repo.saveRoomSnapshot(ctx.room);

      const matchId = crypto.randomUUID();
      const replay = GameEngine.buildReplayRecord(gs);
      this.repo.saveMatchResult({
        matchId,
        room: ctx.room,
        settlement: gs.settlement,
        replay,
      });

      this.broadcastAllGameStates(ctx);
      this.io.to(ctx.room.roomCode).emit('game:finished', {
        matchId,
        settlement: gs.settlement,
      });
      return;
    }

    this.broadcastAllGameStates(ctx);
    this.scheduleNextTurnIfNeeded(ctx);
  }

  private scheduleNextTurnIfNeeded(ctx: LiveRoomContext): void {
    this.clearTurnTimers(ctx);
    const gs = ctx.gameState;
    if (!gs || gs.phase === 'FINISHED') return;

    const activeSeat: SeatIndex =
      gs.phase === 'DECLARATION'
        ? gs.declarationOrder[gs.declarationIndex]
        : gs.currentTrick.currentTurn;

    const seatObj = ctx.room.seats[activeSeat];
    const isAiControlled =
      seatObj.kind === 'AI' || (seatObj.kind === 'HUMAN' && seatObj.aiTakeover);

    if (isAiControlled) {
      ctx.aiTimer = setTimeout(() => {
        ctx.aiTimer = null;
        this.executeAiTurn(ctx, activeSeat);
      }, this.aiStepDelayMs);
      return;
    }

    // Human turn timeout guard
    const timeoutMs = ctx.room.config.turnTimeoutMs;
    if (timeoutMs > 0) {
      ctx.turnTimer = setTimeout(() => {
        ctx.turnTimer = null;
        this.executeTimeoutFallback(ctx, activeSeat);
      }, timeoutMs);
    }
  }

  private executeAiTurn(ctx: LiveRoomContext, expectedSeat: SeatIndex): void {
    const gs = ctx.gameState;
    if (!gs || gs.phase === 'FINISHED') return;

    const obs = GameEngine.getObservation(gs, expectedSeat);
    const aiLevel = ctx.room.config.aiLevel;

    if (gs.phase === 'DECLARATION') {
      if (gs.declarationOrder[gs.declarationIndex] !== expectedSeat) return;
      if (AIEngine.shouldDeclareQueenHighRedeal(obs, aiLevel, cryptoRng)) {
        const proofHand = gs.initialHands[expectedSeat].map((c) => ({ ...c }));
        const nickname = ctx.room.seats[expectedSeat].nickname;
        ctx.gameState = GameEngine.redealForQueenHigh(gs, expectedSeat, {
          rng: cryptoRng,
        });
        ctx.actionSeq++;
        this.broadcastAllGameStates(ctx);
        this.io.to(ctx.room.roomCode).emit('room:queen_high_redeal', {
          seat: expectedSeat,
          nickname,
          hand: proofHand,
          roundNumber: ctx.room.roundNumber,
        });
        this.scheduleNextTurnIfNeeded(ctx);
        return;
      }
      const declare = AIEngine.decideDeclaration(obs, aiLevel, cryptoRng);
      ctx.gameState = GameEngine.submitDeclaration(gs, expectedSeat, declare);
      ctx.actionSeq++;
      this.broadcastAllGameStates(ctx);
      this.scheduleNextTurnIfNeeded(ctx);
      return;
    }

    if (gs.currentTrick.currentTurn !== expectedSeat) return;
    const action = AIEngine.decideAction(obs, aiLevel, cryptoRng);
    if (action.type === 'PLAY') {
      ctx.gameState = GameEngine.submitPlay(gs, expectedSeat, action.cardIds);
    } else {
      ctx.gameState = GameEngine.submitPass(gs, expectedSeat);
    }
    ctx.actionSeq++;
    this.afterGameMutation(ctx);
  }

  private executeTimeoutFallback(
    ctx: LiveRoomContext,
    expectedSeat: SeatIndex,
  ): void {
    const gs = ctx.gameState;
    if (!gs || gs.phase === 'FINISHED') return;

    if (gs.phase === 'DECLARATION') {
      if (gs.declarationOrder[gs.declarationIndex] !== expectedSeat) return;
      ctx.gameState = GameEngine.submitDeclaration(gs, expectedSeat, false);
      ctx.actionSeq++;
      this.broadcastAllGameStates(ctx);
      this.scheduleNextTurnIfNeeded(ctx);
      return;
    }

    if (gs.currentTrick.currentTurn !== expectedSeat) return;
    if (gs.currentTrick.winningCombo !== null) {
      ctx.gameState = GameEngine.submitPass(gs, expectedSeat);
    } else {
      // Must lead something: pick smallest legal combo (respecting S3 on opening non-declared lead)
      const mustS3 =
        gs.declaredSeat === null &&
        gs.currentTrick.trickNumber === 1 &&
        gs.currentTrick.plays.length === 0;
      const moves = findAllLegalMoves(gs.hands[expectedSeat], null, {
        canPlayFourTwosBomb: gs.declaredSeat !== null,
        canPlaySingleThreeAsBomb: GameEngine.canSeatPlaySplitThreeBomb(
          gs,
          expectedSeat,
        ),
        mustIncludeCardId: mustS3 ? 'S3' : undefined,
        config: gs.config,
      });
      const smallest = moves.sort((a, b) => a.mainRank - b.mainRank)[0];
      ctx.gameState = GameEngine.submitPlay(
        gs,
        expectedSeat,
        smallest.cards.map((c) => c.id),
      );
    }
    ctx.actionSeq++;
    this.afterGameMutation(ctx);
  }

  private findPlayerSeat(
    ctx: LiveRoomContext,
    playerId: string,
  ): SeatIndex | null {
    const s = ctx.room.seats.find(
      (seat) => seat.kind === 'HUMAN' && seat.playerId === playerId,
    );
    return s ? s.seat : null;
  }

  private broadcastRoom(ctx: LiveRoomContext): void {
    this.io.to(ctx.room.roomCode).emit('room:update', {
      room: ctx.room,
      actionSeq: ctx.actionSeq,
    });
  }

  private broadcastAllGameStates(ctx: LiveRoomContext): void {
    if (!ctx.gameState) return;
    for (const s of ctx.room.seats) {
      if (s.kind === 'HUMAN' && s.playerId) {
        this.sendGameStateToSeat(ctx, s.seat);
      }
    }
  }

  private sendGameStateToSeat(ctx: LiveRoomContext, seat: SeatIndex): void {
    if (!ctx.gameState) return;
    const seatObj = ctx.room.seats[seat];
    if (!seatObj.playerId) return;
    const socketId = ctx.socketByPlayer.get(seatObj.playerId);
    if (!socketId) return;

    // STRICT ANTI-CHEAT: Send ONLY sanitized per-seat observation!
    const observation = GameEngine.getObservation(ctx.gameState, seat);
    this.io.to(socketId).emit('game:state', {
      observation,
      actionSeq: ctx.actionSeq,
      turnDeadlineAt:
        ctx.room.config.turnTimeoutMs > 0 && ctx.gameState.phase !== 'FINISHED'
          ? Date.now() + ctx.room.config.turnTimeoutMs
          : null,
    });
  }

  private clearTurnTimers(ctx: LiveRoomContext): void {
    if (ctx.turnTimer) {
      clearTimeout(ctx.turnTimer);
      ctx.turnTimer = null;
    }
    if (ctx.aiTimer) {
      clearTimeout(ctx.aiTimer);
      ctx.aiTimer = null;
    }
  }

  private clearTimers(ctx: LiveRoomContext): void {
    this.clearTurnTimers(ctx);
    for (const t of ctx.graceTimers.values()) {
      clearTimeout(t);
    }
    ctx.graceTimers.clear();
  }

  disposeAll(): void {
    for (const ctx of this.rooms.values()) {
      this.clearTimers(ctx);
    }
    this.rooms.clear();
  }
}
