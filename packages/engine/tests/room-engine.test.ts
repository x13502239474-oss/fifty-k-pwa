import { describe, expect, it } from 'vitest';
import { RoomEngine } from '../src/index.js';

describe('RoomEngine', () => {
  it('supports create, join, full rejection, ready, start, disconnect & reconnect', () => {
    let room = RoomEngine.createRoom({
      roomCode: 'ABC234',
      hostPlayerId: 'p1',
      hostNickname: '玩家1',
      config: { modePreset: '4H', allowAiBackfill: false },
    });

    const j2 = RoomEngine.joinRoom(room, 'p2', '玩家2');
    expect(j2.ok).toBe(true);
    if (!j2.ok) return;
    room = j2.room;

    const j3 = RoomEngine.joinRoom(room, 'p3', '玩家3');
    expect(j3.ok).toBe(true);
    if (!j3.ok) return;
    room = j3.room;

    const j4 = RoomEngine.joinRoom(room, 'p4', '玩家4');
    expect(j4.ok).toBe(true);
    if (!j4.ok) return;
    room = j4.room;

    const j5 = RoomEngine.joinRoom(room, 'p5', '玩家5');
    expect(j5.ok).toBe(false);
    if (!j5.ok) expect(j5.code).toBe('ROOM_FULL');

    // Cannot start while p2..p4 not ready
    const sFail = RoomEngine.canStartRoomGame(room, 'p1');
    expect(sFail.ok).toBe(false);

    room = RoomEngine.setSeatReady(room, 'p2', true);
    room = RoomEngine.setSeatReady(room, 'p3', true);
    room = RoomEngine.setSeatReady(room, 'p4', true);

    const sOk = RoomEngine.canStartRoomGame(room, 'p1');
    expect(sOk.ok).toBe(true);
    if (!sOk.ok) return;
    room = sOk.roomToStart;

    // Disconnect p2 -> AI takeover -> reconnect p2 restores human control
    room = RoomEngine.markSeatDisconnected(room, 'p2', 1000);
    room = RoomEngine.activateAiTakeover(room, 1);
    expect(room.seats[1].aiTakeover).toBe(true);

    const rejoin = RoomEngine.joinRoom(room, 'p2', '玩家2');
    expect(rejoin.ok).toBe(true);
    if (rejoin.ok) {
      expect(rejoin.seat).toBe(1);
      expect(rejoin.room.seats[1].connected).toBe(true);
      expect(rejoin.room.seats[1].aiTakeover).toBe(false);
    }
  });

  it('auto-populates AI seats in 2H_2AI and 3H_1AI presets', () => {
    const r22 = RoomEngine.createRoom({
      roomCode: 'XYZ789',
      hostPlayerId: 'p1',
      hostNickname: '房主',
      config: { modePreset: '2H_2AI', aiLevel: 5 },
    });
    expect(r22.seats.filter((s) => s.kind === 'AI')).toHaveLength(2);
    expect(r22.seats.filter((s) => s.kind === 'EMPTY')).toHaveLength(1);

    const r31 = RoomEngine.createRoom({
      roomCode: 'XYZ788',
      hostPlayerId: 'p1',
      hostNickname: '房主',
      config: { modePreset: '3H_1AI', aiLevel: 4 },
    });
    expect(r31.seats.filter((s) => s.kind === 'AI')).toHaveLength(1);
    expect(r31.seats.filter((s) => s.kind === 'EMPTY')).toHaveLength(2);
  });
});
