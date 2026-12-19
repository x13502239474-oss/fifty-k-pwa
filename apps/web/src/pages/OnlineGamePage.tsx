import { useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type {
  PlayerObservation,
  ReplayRecord,
  RoomConfig,
  RoomState,
} from '@fifty-k/engine';
import { ArrowLeft, WifiOff } from 'lucide-react';
import { SoundEngine, type BgmTrack } from '../audio/SoundEngine.js';
import {
  GameTable,
  type SeatMetaDisplay,
  type TrickHoldSnapshot,
} from '../components/GameTable.js';
import { LobbyRoom } from '../components/LobbyRoom.js';
import { ReplayViewer } from '../components/ReplayViewer.js';
import { SettlementModal } from '../components/SettlementModal.js';
import {
  connectRoomSocket,
  emitWithAck,
  ensureGuestAuth,
  resolveBackendUrl,
} from '../services/socketClient.js';
import {
  appendLocalMatch,
  loadProfile,
  saveProfile,
  type HandSortPreset,
  type UserSettings,
} from '../storage/localStore.js';

export type OnlineEntryIntent =
  | { mode: 'CREATE'; preset: '4H' | '2H_2AI' | '3H_1AI' }
  | { mode: 'JOIN'; roomCode: string };

interface OnlineGamePageProps {
  intent: OnlineEntryIntent;
  settings: UserSettings;
  isMobileLandscape: boolean;
  isForcedLandscape: boolean;
  onToggleLandscape: () => void;
  onChangeSortPreset: (preset: HandSortPreset) => void;
  onCycleTheme: () => void;
  onChangeBgm: (patch: {
    bgmEnabled?: boolean;
    bgmTrack?: BgmTrack;
    bgmVolume?: number;
  }) => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onExit: () => void;
  onToast: (msg: string) => void;
}

export function OnlineGamePage({
  intent,
  settings,
  isMobileLandscape,
  isForcedLandscape,
  onToggleLandscape,
  onChangeSortPreset,
  onCycleTheme,
  onChangeBgm,
  onOpenRules,
  onOpenSettings,
  onExit,
  onToast,
}: OnlineGamePageProps) {
  const initialProfile = loadProfile();
  const [nicknameInput, setNicknameInput] = useState(
    initialProfile.nickname || '',
  );
  const [needsNickname, setNeedsNickname] = useState(
    !initialProfile.playerToken || !initialProfile.nickname.trim(),
  );
  const [connecting, setConnecting] = useState(!needsNickname);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);

  const [playerId, setPlayerId] = useState<string | null>(
    initialProfile.playerId,
  );
  const [room, setRoom] = useState<RoomState | null>(null);
  const [obs, setObs] = useState<PlayerObservation | null>(null);
  const [trickHold, setTrickHold] = useState<TrickHoldSnapshot | null>(null);
  const [turnDeadlineAt, setTurnDeadlineAt] = useState<number | null>(null);
  const [turnRemainingSec, setTurnRemainingSec] = useState<number | null>(null);
  const [replay, setReplay] = useState<ReplayRecord | null>(null);
  const [showReplay, setShowReplay] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const roomCodeRef = useRef<string | null>(
    intent.mode === 'JOIN' ? intent.roomCode : null,
  );
  const obsRef = useRef<PlayerObservation | null>(null);
  obsRef.current = obs;

  useEffect(() => {
    if (!trickHold) return;
    const t = setTimeout(() => setTrickHold(null), 1350);
    return () => clearTimeout(t);
  }, [trickHold]);

  useEffect(() => {
    if (!turnDeadlineAt) {
      setTurnRemainingSec(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((turnDeadlineAt - Date.now()) / 1000));
      setTurnRemainingSec(rem);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [turnDeadlineAt]);

  const startConnection = async (nick: string) => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const auth = await ensureGuestAuth(nick);
      setPlayerId(auth.playerId);
      saveProfile(auth);

      const socket = connectRoomSocket(auth.playerToken);
      socketRef.current = socket;

      socket.on('connect', async () => {
        setDisconnected(false);
        if (roomCodeRef.current) {
          const jr = await emitWithAck<{
            ok: boolean;
            room?: RoomState;
            reason?: string;
          }>(socket, 'room:join', { roomCode: roomCodeRef.current });
          if (jr.ok && jr.room) {
            setRoom(jr.room);
          } else if (!jr.ok) {
            setErrorMsg(jr.reason || '无法加入该房间');
          }
        } else if (intent.mode === 'CREATE') {
          const cr = await emitWithAck<{
            ok: boolean;
            room?: RoomState;
            reason?: string;
          }>(socket, 'room:create', {
            config: {
              modePreset: intent.preset,
              aiLevel: settings.aiLevel,
              ruleConfig: settings.ruleConfig,
            },
          });
          if (cr.ok && cr.room) {
            roomCodeRef.current = cr.room.roomCode;
            setRoom(cr.room);
          } else {
            setErrorMsg(cr.reason || '创建房间失败');
          }
        }
        setConnecting(false);
      });

      socket.on('disconnect', () => {
        setDisconnected(true);
      });

      socket.on('connect_error', (err) => {
        setConnecting(false);
        setErrorMsg(`无法连接联机服务器：${err.message}`);
      });

      socket.on('room:update', (payload: { room: RoomState }) => {
        setRoom(payload.room);
      });

      socket.on('room:redealt', () => {
        SoundEngine.playDeal();
        setTrickHold(null);
        setReplay(null);
        setShowReplay(false);
        onToast('房主已重新发牌');
      });

      socket.on(
        'room:redeal_requested',
        (payload: { nickname: string }) => {
          onToast(`${payload.nickname} 请求重新发牌`);
        },
      );

      socket.on(
        'room:queen_high_redeal',
        (payload: { nickname: string }) => {
          SoundEngine.playDeal();
          setTrickHold(null);
          setReplay(null);
          setShowReplay(false);
          onToast(
            `${payload.nickname} 触发「Q大不打牌」（无K/A/2/大小王且无炸弹），本局和牌重发`,
          );
        },
      );

      socket.on('room:dissolved', (payload: { reason?: string }) => {
        onToast(payload.reason || '房间已解散');
        onExit();
      });

      socket.on(
        'game:state',
        (payload: {
          observation: PlayerObservation;
          turnDeadlineAt: number | null;
        }) => {
          const prevObs = obsRef.current;
          const nextObs = payload.observation;
          const lastEv = nextObs.eventLog[nextObs.eventLog.length - 1];
          if (
            prevObs &&
            prevObs.roundId === nextObs.roundId &&
            nextObs.phase === 'PLAYING' &&
            lastEv &&
            lastEv.type === 'TRICK_END'
          ) {
            const prevPassEv = nextObs.eventLog[nextObs.eventLog.length - 2];
            const snapshotTrick =
              prevPassEv && prevPassEv.type === 'PASS'
                ? {
                    ...prevObs.currentTrick,
                    plays: [
                      ...prevObs.currentTrick.plays,
                      {
                        seat: prevPassEv.seat,
                        action: 'PASS' as const,
                        combo: null,
                      },
                    ],
                  }
                : prevObs.currentTrick;
            setTrickHold({
              trick: snapshotTrick,
              winner: lastEv.winner,
              pointsWon: lastEv.pointsWon,
              windPassed: lastEv.windPassed,
            });
          } else if (prevObs?.roundId !== nextObs.roundId) {
            SoundEngine.playDeal();
          }
          setObs(nextObs);
          setTurnDeadlineAt(payload.turnDeadlineAt);
        },
      );

      socket.on('game:finished', async (payload: { matchId: string }) => {
        const curObs = obsRef.current;
        if (curObs) {
          const selfDelta =
            curObs.settlement?.seatScoreDeltas[curObs.viewerSeat] ?? 0;
          SoundEngine.playVictory(selfDelta >= 0);
        }
        try {
          const base = resolveBackendUrl();
          const res = await fetch(`${base}/api/replays/${payload.matchId}`);
          if (res.ok) {
            const body = (await res.json()) as { replay: ReplayRecord };
            setReplay(body.replay);
            if (curObs && body.replay.settlement) {
              const s = body.replay.settlement;
              appendLocalMatch({
                id: payload.matchId,
                source: 'ONLINE',
                aiLevel: settings.aiLevel,
                viewerSeat: curObs.viewerSeat,
                modeActual: s.mode,
                finishPlace: s.finishOrder.indexOf(curObs.viewerSeat) + 1,
                capturedPoints: s.capturedBySeat[curObs.viewerSeat],
                scoreDelta: s.seatScoreDeltas[curObs.viewerSeat],
                wasDeclaredSolo: s.declaredSeat === curObs.viewerSeat,
                wasDualJoker: s.dualJokerSeat === curObs.viewerSeat,
                timestamp: Date.now(),
                replay: body.replay,
              });
            }
          }
        } catch {
          // ignore
        }
      });
    } catch (err) {
      setConnecting(false);
      setErrorMsg((err as Error).message);
    }
  };

  useEffect(() => {
    if (!needsNickname) {
      void startConnection(nicknameInput || '牌友');
    }
    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, []);

  const seatMetas = useMemo(() => {
    if (!room) {
      return [
        { nickname: '座位1', isAi: false },
        { nickname: '座位2', isAi: false },
        { nickname: '座位3', isAi: false },
        { nickname: '座位4', isAi: false },
      ] as [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay];
    }
    return room.seats.map((s) => ({
      nickname: s.nickname,
      isAi: s.kind === 'AI',
      connected: s.connected,
      aiTakeover: s.aiTakeover,
    })) as [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay];
  }, [room]);

  if (needsNickname) {
    return (
      <div className="scroll-screen">
        <div className="container-narrow" style={{ paddingTop: 28 }}>
          <div className="panel" style={{ display: 'grid', gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              {intent.mode === 'JOIN'
                ? `加入私人房间 ${intent.roomCode}`
                : '设置联机昵称'}
            </h2>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              输入你在牌桌上的昵称即可立即进入房间（免密码、支持断线自动重回座位）。
            </div>
            <input
              className="input-field"
              placeholder="输入昵称（最多16字）"
              maxLength={16}
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-ghost" onClick={onExit}>
                返回
              </button>
              <button
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={!nicknameInput.trim()}
                onClick={() => {
                  setNeedsNickname(false);
                  void startConnection(nicknameInput.trim());
                }}
              >
                进入房间
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="scroll-screen">
        <div className="container-narrow" style={{ paddingTop: 28 }}>
          <div className="panel" style={{ display: 'grid', gap: 14 }}>
            <h3 style={{ margin: 0, color: '#f79797' }}>无法进入联机房间</h3>
            <div
              style={{
                fontSize: 13,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              {errorMsg}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary" onClick={onExit}>
                <ArrowLeft size={15} />
                返回大厅
              </button>
              <button className="btn btn-primary" onClick={onOpenSettings}>
                配置后端服务器地址
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (connecting || !room || !playerId) {
    return (
      <div className="scroll-screen">
        <div
          className="container-narrow"
          style={{ paddingTop: 40, textAlign: 'center' }}
        >
          <div className="panel">正在连接实时联机服务器...</div>
        </div>
      </div>
    );
  }

  if (!obs) {
    return (
      <LobbyRoom
        room={room}
        selfPlayerId={playerId}
        onToast={onToast}
        onToggleReady={async (ready) => {
          if (socketRef.current) {
            await emitWithAck(socketRef.current, 'room:ready', {
              roomCode: room.roomCode,
              ready,
            });
          }
        }}
        onUpdateConfig={async (patch: Partial<RoomConfig>) => {
          if (socketRef.current) {
            const res = await emitWithAck<{ ok: boolean; reason?: string }>(
              socketRef.current,
              'room:config',
              { roomCode: room.roomCode, patch },
            );
            if (!res.ok && res.reason) onToast(res.reason);
          }
        }}
        onStartGame={async () => {
          if (socketRef.current) {
            const res = await emitWithAck<{ ok: boolean; reason?: string }>(
              socketRef.current,
              'room:start',
              { roomCode: room.roomCode },
            );
            if (!res.ok && res.reason) onToast(res.reason);
          }
        }}
        onLeave={async () => {
          if (socketRef.current) {
            await emitWithAck(socketRef.current, 'room:leave', {
              roomCode: room.roomCode,
            });
          }
          onExit();
        }}
        onDissolve={async () => {
          if (socketRef.current) {
            const res = await emitWithAck<{ ok: boolean; reason?: string }>(
              socketRef.current,
              'room:dissolve',
              { roomCode: room.roomCode },
            );
            if (!res.ok && res.reason) onToast(res.reason);
          }
        }}
      />
    );
  }

  const isHost = room.hostPlayerId === playerId;

  return (
    <>
      {disconnected && (
        <div
          className="toast-banner"
          style={{ display: 'flex', alignItems: 'center', gap: 6 }}
        >
          <WifiOff size={14} color="#f79797" />
          网络连接中断，正在自动重连恢复座位...
        </div>
      )}

      <GameTable
        obs={obs}
        seatMetas={seatMetas}
        isOfflineMode={false}
        isMobileLandscape={isMobileLandscape}
        isForcedLandscape={isForcedLandscape}
        onToggleLandscape={onToggleLandscape}
        animationsEnabled={settings.animationsEnabled}
        sortPreset={settings.defaultSort}
        onChangeSortPreset={onChangeSortPreset}
        theme={settings.theme}
        onCycleTheme={onCycleTheme}
        bgmEnabled={settings.bgmEnabled}
        bgmTrack={settings.bgmTrack}
        bgmVolume={settings.bgmVolume}
        onChangeBgm={onChangeBgm}
        turnRemainingSec={turnRemainingSec}
        trickHoldSnapshot={trickHold}
        canDirectRedeal={isHost}
        onRedeal={async () => {
          if (!socketRef.current) return;
          if (isHost) {
            const res = await emitWithAck<{ ok: boolean; reason?: string }>(
              socketRef.current,
              'game:redeal',
              { roomCode: room.roomCode },
            );
            if (!res.ok && res.reason) onToast(res.reason);
          } else {
            await emitWithAck(socketRef.current, 'game:redeal_request', {
              roomCode: room.roomCode,
            });
            onToast('已向房主发送重发请求');
          }
        }}
        onQueenHighRedeal={async () => {
          if (!socketRef.current) return;
          const res = await emitWithAck<{ ok: boolean; reason?: string }>(
            socketRef.current,
            'game:queen_high_redeal',
            { roomCode: room.roomCode },
          );
          if (!res.ok && res.reason) onToast(res.reason);
        }}
        onSurrender={async () => {
          if (!socketRef.current) return;
          const res = await emitWithAck<{ ok: boolean; reason?: string }>(
            socketRef.current,
            'game:surrender',
            { roomCode: room.roomCode },
          );
          if (!res.ok && res.reason) onToast(res.reason);
        }}
        onDeclare={async (declare) => {
          if (!socketRef.current) return;
          const res = await emitWithAck<{ ok: boolean; reason?: string }>(
            socketRef.current,
            'game:declare',
            { roomCode: room.roomCode, declare },
          );
          if (!res.ok && res.reason) onToast(res.reason);
        }}
        onPlay={async (cardIds) => {
          if (!socketRef.current) return;
          const res = await emitWithAck<{ ok: boolean; reason?: string }>(
            socketRef.current,
            'game:play',
            { roomCode: room.roomCode, cardIds },
          );
          if (!res.ok && res.reason) onToast(res.reason);
        }}
        onPass={async () => {
          if (!socketRef.current) return;
          const res = await emitWithAck<{ ok: boolean; reason?: string }>(
            socketRef.current,
            'game:pass',
            { roomCode: room.roomCode },
          );
          if (!res.ok && res.reason) onToast(res.reason);
        }}
        onOpenRules={onOpenRules}
        onOpenSettings={onOpenSettings}
        onExit={async () => {
          if (socketRef.current) {
            await emitWithAck(socketRef.current, 'room:leave', {
              roomCode: room.roomCode,
            });
          }
          onExit();
        }}
      />

      {obs.phase === 'FINISHED' && !showReplay && (
        <SettlementModal
          obs={obs}
          seatMetas={seatMetas}
          canStartNextRound={isHost}
          onNextRound={async () => {
            if (!socketRef.current) return;
            setReplay(null);
            setTrickHold(null);
            const res = await emitWithAck<{ ok: boolean; reason?: string }>(
              socketRef.current,
              'game:next_round',
              { roomCode: room.roomCode },
            );
            if (!res.ok && res.reason) onToast(res.reason);
          }}
          onOpenReplay={() => {
            if (replay) {
              setShowReplay(true);
            } else {
              onToast('回放记录加载中，请稍候');
            }
          }}
          onExit={async () => {
            if (socketRef.current) {
              await emitWithAck(socketRef.current, 'room:leave', {
                roomCode: room.roomCode,
              });
            }
            onExit();
          }}
        />
      )}

      {showReplay && replay && (
        <ReplayViewer
          replay={replay}
          nicknames={
            seatMetas.map((m) => m.nickname) as [string, string, string, string]
          }
          onClose={() => setShowReplay(false)}
        />
      )}
    </>
  );
}
