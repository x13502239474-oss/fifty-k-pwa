import { afterEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { PlayerObservation } from '@fifty-k/engine';
import { createServer } from '../src/index.js';

interface TestClient {
  playerId: string;
  playerToken: string;
  nickname: string;
  socket: Socket;
  lastObs: PlayerObservation | null;
}

function emitAck<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  payload: unknown,
): Promise<T> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res: T) => resolve(res));
  });
}

function waitForEvent<T = unknown>(
  socket: Socket,
  event: string,
  timeoutMs = 5000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for ${event}`)),
      timeoutMs,
    );
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

describe('Authoritative Multiplayer Server (Spec 17.5)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function spawnClient(
    baseUrl: string,
    nickname: string,
    existingToken?: string,
  ): Promise<TestClient> {
    const res = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname, playerToken: existingToken }),
    });
    const auth = (await res.json()) as {
      playerId: string;
      playerToken: string;
      nickname: string;
    };
    const socket = ioClient(baseUrl, {
      auth: { playerToken: auth.playerToken },
      transports: ['websocket'],
    });
    await waitForEvent(socket, 'connect');

    const client: TestClient = {
      playerId: auth.playerId,
      playerToken: auth.playerToken,
      nickname: auth.nickname,
      socket,
      lastObs: null,
    };
    socket.on('game:state', (payload: { observation: PlayerObservation }) => {
      client.lastObs = payload.observation;
    });
    return client;
  }

  it('handles room create, 4-player join, ROOM_FULL, ROOM_NOT_FOUND, and dissolve', async () => {
    const srv = await createServer({
      config: { dbPath: ':memory:', serveStaticWeb: false, turnTimeoutMs: 0 },
    });
    await srv.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = srv.app.server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const clients: TestClient[] = [];
    cleanups.push(async () => {
      for (const c of clients) c.socket.close();
      await srv.close();
    });

    for (let i = 1; i <= 5; i++) {
      clients.push(await spawnClient(baseUrl, `玩家${i}`));
    }

    const createRes = await emitAck<{ ok: boolean; room: { roomCode: string } }>(
      clients[0].socket,
      'room:create',
      { config: { modePreset: '4H', allowAiBackfill: false } },
    );
    expect(createRes.ok).toBe(true);
    const code = createRes.room.roomCode;

    // Non-existent room
    const missing = await emitAck<{ ok: boolean; code: string }>(
      clients[1].socket,
      'room:join',
      { roomCode: 'ZZZZZZ' },
    );
    expect(missing.ok).toBe(false);
    expect(missing.code).toBe('ROOM_NOT_FOUND');

    // Join 2, 3, 4
    for (let i = 1; i <= 3; i++) {
      const jr = await emitAck<{ ok: boolean; seat: number }>(
        clients[i].socket,
        'room:join',
        { roomCode: code },
      );
      expect(jr.ok).toBe(true);
      expect(jr.seat).toBe(i);
    }

    // 5th rejected
    const full = await emitAck<{ ok: boolean; code: string }>(
      clients[4].socket,
      'room:join',
      { roomCode: code },
    );
    expect(full.ok).toBe(false);
    expect(full.code).toBe('ROOM_FULL');

    // Dissolve notifies peers
    const dissolvedP = waitForEvent<{ roomCode: string }>(
      clients[1].socket,
      'room:dissolved',
    );
    const disRes = await emitAck<{ ok: boolean }>(
      clients[0].socket,
      'room:dissolve',
      { roomCode: code },
    );
    expect(disRes.ok).toBe(true);
    const dissolved = await dissolvedP;
    expect(dissolved.roomCode).toBe(code);
  });

  it('enforces authoritative validation, zero hidden-state leak, disconnect/reconnect, and full match replay persistence', async () => {
    const srv = await createServer({
      config: {
        dbPath: ':memory:',
        serveStaticWeb: false,
        turnTimeoutMs: 0,
        disconnectGraceMs: 120,
      },
      aiStepDelayMs: 25,
    });
    await srv.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = srv.app.server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const clients: TestClient[] = [];
    cleanups.push(async () => {
      for (const c of clients) c.socket.close();
      await srv.close();
    });

    for (let i = 0; i < 4; i++) {
      clients.push(await spawnClient(baseUrl, `牌友${i}`));
    }

    const createRes = await emitAck<{ ok: boolean; room: { roomCode: string } }>(
      clients[0].socket,
      'room:create',
      { config: { modePreset: '4H', allowAiBackfill: false } },
    );
    const code = createRes.room.roomCode;

    for (let i = 1; i < 4; i++) {
      await emitAck(clients[i].socket, 'room:join', { roomCode: code });
      await emitAck(clients[i].socket, 'room:ready', {
        roomCode: code,
        ready: true,
      });
    }

    const obsPromises = clients.map((c) =>
      waitForEvent<{ observation: PlayerObservation }>(c.socket, 'game:state'),
    );
    const startRes = await emitAck<{ ok: boolean }>(
      clients[0].socket,
      'room:start',
      { roomCode: code },
    );
    expect(startRes.ok).toBe(true);
    await Promise.all(obsPromises);

    // Anti-cheat: verify each client only sees its own hand & no hidden teams
    const allHandsCardSets = clients.map(
      (c) => new Set(c.lastObs!.viewerHand.map((card) => card.id)),
    );
    for (let i = 0; i < 4; i++) {
      const obs = clients[i].lastObs!;
      expect(obs.revealedTeams).toBeNull();
      expect(obs.revealedHands).toBeNull();
      const rawJson = JSON.stringify(obs);
      for (let j = 0; j < 4; j++) {
        if (i !== j) {
          for (const otherCardId of allHandsCardSets[j]) {
            expect(rawJson).not.toContain(`"id":"${otherCardId}"`);
          }
        }
      }
    }

    // Complete declaration phase via sockets
    while (clients[0].lastObs!.phase === 'DECLARATION') {
      const turnSeat = clients[0].lastObs!.declarationTurnSeat!;
      const p = clients.map((c) => waitForEvent(c.socket, 'game:state'));
      const dr = await emitAck<{ ok: boolean }>(
        clients[turnSeat].socket,
        'game:declare',
        { roomCode: code, declare: false },
      );
      expect(dr.ok).toBe(true);
      await Promise.all(p);
    }

    // Authoritative rejection: out-of-turn play & forged card
    const ineligibleQH = await emitAck<{ ok: boolean; code: string }>(
      clients[0].socket,
      'game:queen_high_redeal',
      { roomCode: code },
    );
    expect(ineligibleQH.ok).toBe(false);
    expect(ineligibleQH.code).toBe('NOT_ELIGIBLE_QUEEN_HIGH');

    const activeTurn = clients[0].lastObs!.currentTrick.currentTurn;
    const wrongSeat = (activeTurn + 1) % 4;
    const oot = await emitAck<{ ok: boolean; code: string }>(
      clients[wrongSeat].socket,
      'game:play',
      { roomCode: code, cardIds: [clients[wrongSeat].lastObs!.viewerHand[0].id] },
    );
    expect(oot.ok).toBe(false);
    expect(oot.code).toBe('NOT_YOUR_TURN');

    const forged = await emitAck<{ ok: boolean; code: string }>(
      clients[activeTurn].socket,
      'game:play',
      {
        roomCode: code,
        cardIds: [clients[wrongSeat].lastObs!.viewerHand[0].id],
      },
    );
    expect(forged.ok).toBe(false);
    expect(forged.code).toBe('CARD_NOT_IN_HAND');

    // Disconnect client 2 -> wait for grace timer AI takeover -> reconnect client 2!
    const takeoverP = new Promise<void>((resolve) => {
      clients[0].socket.on(
        'room:update',
        (d: { room: { seats: Array<{ seat: number; aiTakeover: boolean }> } }) => {
          if (d.room.seats[2].aiTakeover) resolve();
        },
      );
    });
    clients[2].socket.close();
    await takeoverP;

    const reconnected2 = await spawnClient(
      baseUrl,
      '牌友2',
      clients[2].playerToken,
    );
    clients[2] = reconnected2;
    const stateOnJoin = waitForEvent<{ observation: PlayerObservation }>(
      reconnected2.socket,
      'game:state',
    );
    const rejoinRes = await emitAck<{ ok: boolean; seat: number }>(
      reconnected2.socket,
      'room:join',
      { roomCode: code },
    );
    expect(rejoinRes.ok).toBe(true);
    expect(rejoinRes.seat).toBe(2);
    const restored = await stateOnJoin;
    expect(restored.observation.viewerSeat).toBe(2);

    // Play out the rest of the round legitimately via sockets until game:finished
    const finishedP = waitForEvent<{ matchId: string }>(
      clients[0].socket,
      'game:finished',
      15000,
    );

    let guard = 0;
    while (clients[0].lastObs!.phase === 'PLAYING' && guard++ < 500) {
      const turn = clients[0].lastObs!.currentTrick.currentTurn;
      const obs = clients[turn].lastObs!;
      const waitUpdates = clients.map((c) => waitForEvent(c.socket, 'game:state'));

      if (obs.currentTrick.winningCombo === null) {
        if (obs.mustIncludeSpade3) {
          const r = await emitAck<{ ok: boolean }>(
            clients[turn].socket,
            'game:play',
            { roomCode: code, cardIds: ['S3'] },
          );
          expect(r.ok).toBe(true);
        } else {
          const smallest = [...obs.viewerHand].sort(
            (a, b) => a.rankValue - b.rankValue,
          )[0];
          const r = await emitAck<{ ok: boolean }>(
            clients[turn].socket,
            'game:play',
            { roomCode: code, cardIds: [smallest.id] },
          );
          expect(r.ok).toBe(true);
        }
      } else if (obs.currentTrick.winningCombo.type === 'SINGLE') {
        const beat = [...obs.viewerHand]
          .sort((a, b) => a.rankValue - b.rankValue)
          .find((c) => c.rankValue > obs.currentTrick.winningCombo!.mainRank);
        if (beat) {
          const r = await emitAck<{ ok: boolean }>(
            clients[turn].socket,
            'game:play',
            { roomCode: code, cardIds: [beat.id] },
          );
          expect(r.ok).toBe(true);
        } else {
          const r = await emitAck<{ ok: boolean }>(
            clients[turn].socket,
            'game:pass',
            { roomCode: code },
          );
          expect(r.ok).toBe(true);
        }
      } else {
        const r = await emitAck<{ ok: boolean }>(
          clients[turn].socket,
          'game:pass',
          { roomCode: code },
        );
        expect(r.ok).toBe(true);
      }
      await Promise.all(waitUpdates);
    }

    const fin = await finishedP;
    expect(fin.matchId).toBeTruthy();

    // Verify replay and stats endpoints
    const replayRes = await fetch(`${baseUrl}/api/replays/${fin.matchId}`);
    expect(replayRes.status).toBe(200);
    const replayBody = (await replayRes.json()) as {
      replay: { settlement: { teamARaw: number; teamBRaw: number; discardedPoints: number } };
    };
    const s = replayBody.replay.settlement;
    expect(s.teamARaw + s.teamBRaw + s.discardedPoints).toBe(100);

    const statsRes = await fetch(`${baseUrl}/api/stats/${clients[0].playerId}`);
    expect(statsRes.status).toBe(200);
    const statsBody = (await statsRes.json()) as {
      stats: { totalMatches: number };
    };
    expect(statsBody.stats.totalMatches).toBe(1);
  });

  it('completes a 2H+2AI mixed game cleanly on server', async () => {
    const srv = await createServer({
      config: { dbPath: ':memory:', serveStaticWeb: false, turnTimeoutMs: 0 },
      aiStepDelayMs: 10,
    });
    await srv.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = srv.app.server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const c0 = await spawnClient(baseUrl, '真人A');
    const c1 = await spawnClient(baseUrl, '真人B');
    cleanups.push(async () => {
      c0.socket.close();
      c1.socket.close();
      await srv.close();
    });

    const createRes = await emitAck<{ ok: boolean; room: { roomCode: string } }>(
      c0.socket,
      'room:create',
      { config: { modePreset: '2H_2AI', aiLevel: 4 } },
    );
    const code = createRes.room.roomCode;
    await emitAck(c1.socket, 'room:join', { roomCode: code });
    await emitAck(c1.socket, 'room:ready', { roomCode: code, ready: true });

    const startRes = await emitAck<{ ok: boolean }>(c0.socket, 'room:start', {
      roomCode: code,
    });
    expect(startRes.ok).toBe(true);

    // Let humans pass/play minimal legal moves while AIs auto-play until finished
    const finishedP = waitForEvent<{ matchId: string }>(
      c0.socket,
      'game:finished',
      15000,
    );

    const handleObs = async (c: TestClient, obs: PlayerObservation) => {
      if (obs.phase === 'DECLARATION' && obs.declarationTurnSeat === obs.viewerSeat) {
        await emitAck(c.socket, 'game:declare', { roomCode: code, declare: false });
      } else if (obs.phase === 'PLAYING' && obs.currentTrick.currentTurn === obs.viewerSeat) {
        if (obs.currentTrick.winningCombo === null) {
          if (obs.mustIncludeSpade3) {
            await emitAck(c.socket, 'game:play', { roomCode: code, cardIds: ['S3'] });
          } else {
            const smallest = [...obs.viewerHand].sort((a, b) => a.rankValue - b.rankValue)[0];
            await emitAck(c.socket, 'game:play', { roomCode: code, cardIds: [smallest.id] });
          }
        } else {
          await emitAck(c.socket, 'game:pass', { roomCode: code });
        }
      }
    };

    c0.socket.on('game:state', (p: { observation: PlayerObservation }) => {
      void handleObs(c0, p.observation);
    });
    c1.socket.on('game:state', (p: { observation: PlayerObservation }) => {
      void handleObs(c1, p.observation);
    });

    if (c0.lastObs) void handleObs(c0, c0.lastObs);
    if (c1.lastObs) void handleObs(c1, c1.lastObs);

    const fin = await finishedP;
    expect(fin.matchId).toBeTruthy();

    // Test host redeal & non-host rejection
    const nonHostRedeal = await emitAck<{ ok: boolean; code: string }>(
      c1.socket,
      'game:redeal',
      { roomCode: code },
    );
    expect(nonHostRedeal.ok).toBe(false);
    expect(nonHostRedeal.code).toBe('NOT_HOST');

    const redealtP = waitForEvent<{ observation: PlayerObservation }>(
      c0.socket,
      'game:state',
    );
    const hostRedeal = await emitAck<{ ok: boolean }>(
      c0.socket,
      'game:redeal',
      { roomCode: code },
    );
    expect(hostRedeal.ok).toBe(true);
    const redealtObs = await redealtP;
    expect(redealtObs.observation.phase).toBe('DECLARATION');
  });

  it('allows a live player to surrender via game:surrender, persists replay, and rejects duplicate surrender', async () => {
    const srv = await createServer({
      config: { dbPath: ':memory:', serveStaticWeb: false, turnTimeoutMs: 0 },
      aiStepDelayMs: 25,
    });
    await srv.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = srv.app.server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const c0 = await spawnClient(baseUrl, '房主');
    const c1 = await spawnClient(baseUrl, '队友B');
    cleanups.push(async () => {
      c0.socket.close();
      c1.socket.close();
      await srv.close();
    });

    const createRes = await emitAck<{ ok: boolean; room: { roomCode: string } }>(
      c0.socket,
      'room:create',
      { config: { modePreset: '2H_2AI', aiLevel: 2 } },
    );
    const code = createRes.room.roomCode;
    await emitAck(c1.socket, 'room:join', { roomCode: code });
    await emitAck(c1.socket, 'room:ready', { roomCode: code, ready: true });

    const startStateP = waitForEvent(c0.socket, 'game:state');
    const startRes = await emitAck<{ ok: boolean }>(c0.socket, 'room:start', {
      roomCode: code,
    });
    expect(startRes.ok).toBe(true);
    await startStateP;

    const finishedP = waitForEvent<{ matchId: string }>(
      c0.socket,
      'game:finished',
      5000,
    );
    const surRes = await emitAck<{ ok: boolean }>(
      c0.socket,
      'game:surrender',
      { roomCode: code },
    );
    expect(surRes.ok).toBe(true);

    const fin = await finishedP;
    expect(fin.matchId).toBeTruthy();
    expect(c0.lastObs?.phase).toBe('FINISHED');
    expect(c0.lastObs?.settlement?.surrenderedSeat).toBe(0);

    const dupSur = await emitAck<{ ok: boolean; code: string }>(
      c1.socket,
      'game:surrender',
      { roomCode: code },
    );
    expect(dupSur.ok).toBe(false);
    expect(dupSur.code).toBe('ROUND_ALREADY_FINISHED');

    const replayRes = await fetch(`${baseUrl}/api/replays/${fin.matchId}`);
    expect(replayRes.status).toBe(200);
    const replayBody = (await replayRes.json()) as {
      replay: { settlement: { surrenderedSeat: number | null; teamARaw: number; teamBRaw: number } };
    };
    expect(replayBody.replay.settlement.surrenderedSeat).toBe(0);
    expect(
      replayBody.replay.settlement.teamARaw + replayBody.replay.settlement.teamBRaw,
    ).toBe(100);
  });
});
