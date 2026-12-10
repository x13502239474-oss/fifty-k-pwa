import type { FastifyInstance } from 'fastify';
import type { Repository } from '../db/repository.js';
import type { RoomManager } from '../game/RoomManager.js';

export function registerApiRoutes(
  app: FastifyInstance,
  repo: Repository,
  roomManager: RoomManager,
): void {
  app.get('/api/health', async () => {
    return {
      status: 'ok',
      service: 'fifty-k-server',
      timestamp: Date.now(),
    };
  });

  app.post<{
    Body: { nickname?: string; playerToken?: string };
  }>('/api/auth/guest', async (req, reply) => {
    const body = req.body ?? {};
    const record = repo.authenticateGuest(
      body.nickname ?? '牌友',
      body.playerToken,
    );
    return reply.send(record);
  });

  app.get<{
    Params: { code: string };
  }>('/api/rooms/:code', async (req, reply) => {
    const room = roomManager.getRoom(req.params.code);
    if (!room) {
      return reply
        .status(404)
        .send({ code: 'ROOM_NOT_FOUND', message: '房间不存在或已解散' });
    }
    return reply.send({ room });
  });

  app.get<{
    Params: { playerId: string };
  }>('/api/stats/:playerId', async (req, reply) => {
    const stats = repo.getPlayerStats(req.params.playerId);
    return reply.send({ stats });
  });

  app.get<{
    Params: { playerId: string };
  }>('/api/matches/:playerId', async (req, reply) => {
    const matches = repo.getPlayerMatches(req.params.playerId, 30);
    return reply.send({ matches });
  });

  app.get<{
    Params: { matchId: string };
  }>('/api/replays/:matchId', async (req, reply) => {
    const replay = repo.getReplay(req.params.matchId);
    if (!replay) {
      return reply
        .status(404)
        .send({ code: 'REPLAY_NOT_FOUND', message: '对局回放不存在' });
    }
    return reply.send({ replay });
  });
}
