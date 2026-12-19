import type { Server, Socket } from 'socket.io';
import type { RoomConfig } from '@fifty-k/engine';
import type { Repository } from '../db/repository.js';
import type { RoomManager } from '../game/RoomManager.js';

interface SocketAuthData {
  playerId?: string;
  nickname?: string;
  roomCode?: string;
}

type AckFn = (res: Record<string, unknown>) => void;

function replyAck(ack: unknown, payload: Record<string, unknown>): void {
  if (typeof ack === 'function') {
    (ack as AckFn)(payload);
  }
}

export function registerSocketHandlers(
  io: Server,
  repo: Repository,
  roomManager: RoomManager,
): void {
  io.on('connection', (socket: Socket) => {
    const data = socket.data as SocketAuthData;

    // Optional token auth from handshake
    const handshakeToken =
      typeof socket.handshake.auth?.playerToken === 'string'
        ? socket.handshake.auth.playerToken
        : undefined;
    if (handshakeToken) {
      const verified = repo.verifyToken(handshakeToken);
      if (verified) {
        data.playerId = verified.playerId;
        data.nickname = verified.nickname;
      }
    }

    const ensureAuth = (payload?: {
      playerToken?: string;
      nickname?: string;
    }): { playerId: string; nickname: string } | null => {
      if (payload?.playerToken) {
        const v = repo.verifyToken(payload.playerToken);
        if (v) {
          data.playerId = v.playerId;
          data.nickname = payload.nickname?.trim() || v.nickname;
          return { playerId: data.playerId, nickname: data.nickname };
        }
      }
      if (data.playerId && data.nickname) {
        return { playerId: data.playerId, nickname: data.nickname };
      }
      return null;
    };

    socket.on(
      'room:create',
      (
        payload: {
          playerToken?: string;
          nickname?: string;
          config?: Partial<RoomConfig>;
        },
        ack?: AckFn,
      ) => {
        const auth = ensureAuth(payload);
        if (!auth) {
          replyAck(ack, {
            ok: false,
            code: 'UNAUTHORIZED',
            reason: '请先登录昵称',
          });
          return;
        }
        const room = roomManager.createRoom({
          hostPlayerId: auth.playerId,
          hostNickname: auth.nickname,
          socketId: socket.id,
          config: payload?.config,
        });
        data.roomCode = room.roomCode;
        socket.join(room.roomCode);
        replyAck(ack, { ok: true, room, seat: 0 });
      },
    );

    socket.on(
      'room:join',
      (
        payload: {
          roomCode: string;
          playerToken?: string;
          nickname?: string;
        },
        ack?: AckFn,
      ) => {
        const auth = ensureAuth(payload);
        if (!auth) {
          replyAck(ack, {
            ok: false,
            code: 'UNAUTHORIZED',
            reason: '请先登录昵称',
          });
          return;
        }
        if (!payload?.roomCode) {
          replyAck(ack, {
            ok: false,
            code: 'INVALID_ROOM_CODE',
            reason: '请输入房间号',
          });
          return;
        }
        const res = roomManager.joinRoom({
          roomCode: payload.roomCode,
          playerId: auth.playerId,
          nickname: auth.nickname,
          socketId: socket.id,
        });
        if (!res.ok) {
          replyAck(ack, res);
          return;
        }
        data.roomCode = res.room.roomCode;
        socket.join(res.room.roomCode);
        replyAck(ack, res);
      },
    );

    socket.on(
      'room:leave',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (code && data.playerId) {
          roomManager.leaveRoom(code, data.playerId);
          socket.leave(code.toUpperCase());
          data.roomCode = undefined;
        }
        replyAck(ack, { ok: true });
      },
    );

    socket.on(
      'room:ready',
      (payload: { roomCode?: string; ready: boolean }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (code && data.playerId) {
          roomManager.setReady(code, data.playerId, Boolean(payload.ready));
        }
        replyAck(ack, { ok: true });
      },
    );

    socket.on(
      'room:config',
      (
        payload: { roomCode?: string; patch: Partial<RoomConfig> },
        ack?: AckFn,
      ) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.updateConfig(
          code,
          data.playerId,
          payload.patch ?? {},
        );
        replyAck(ack, res);
      },
    );

    socket.on(
      'room:start',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.startGame(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on(
      'room:dissolve',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.dissolveRoom(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:declare',
      (payload: { roomCode?: string; declare: boolean }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.submitDeclaration(
          code,
          data.playerId,
          Boolean(payload.declare),
        );
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:play',
      (payload: { roomCode?: string; cardIds: string[] }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.submitPlay(
          code,
          data.playerId,
          Array.isArray(payload.cardIds) ? payload.cardIds : [],
        );
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:pass',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.submitPass(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:surrender',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.submitSurrender(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:next_round',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.startGame(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:redeal',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.redealRound(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:redeal_request',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.requestRedeal(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on(
      'game:queen_high_redeal',
      (payload: { roomCode?: string }, ack?: AckFn) => {
        const code = payload?.roomCode ?? data.roomCode;
        if (!code || !data.playerId) {
          replyAck(ack, { ok: false, code: 'UNAUTHORIZED', reason: '未在房间内' });
          return;
        }
        const res = roomManager.declareQueenHighRedeal(code, data.playerId);
        replyAck(ack, res);
      },
    );

    socket.on('disconnect', () => {
      roomManager.handleDisconnect(socket.id);
    });
  });
}
