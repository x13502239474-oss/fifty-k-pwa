import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AIEngine,
  GameEngine,
  type GameState,
  type ReplayRecord,
  type SeatIndex,
} from '@fifty-k/engine';
import { SoundEngine, type BgmTrack } from '../audio/SoundEngine.js';
import {
  GameTable,
  type SeatMetaDisplay,
  type TrickHoldSnapshot,
} from '../components/GameTable.js';
import { ReplayViewer } from '../components/ReplayViewer.js';
import { SettlementModal } from '../components/SettlementModal.js';
import { getAiLevelLabel } from '../services/comboLabel.js';
import {
  appendLocalMatch,
  type HandSortPreset,
  type UserSettings,
} from '../storage/localStore.js';

interface OfflineGamePageProps {
  settings: UserSettings;
  nickname: string;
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

export function OfflineGamePage({
  settings,
  nickname,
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
}: OfflineGamePageProps) {
  const [gameState, setGameState] = useState<GameState>(() =>
    GameEngine.createRound({
      roundNumber: 1,
      config: settings.ruleConfig,
    }),
  );
  const [trickHold, setTrickHold] = useState<TrickHoldSnapshot | null>(null);
  const [showReplay, setShowReplay] = useState(false);
  const savedRoundIdRef = useRef<string | null>(null);

  const viewerSeat: SeatIndex = 0;

  // Seat 1 is Right (下家), Seat 2 is Top (对家), Seat 3 is Left (上家)
  const seatMetas = useMemo(
    () =>
      [
        { nickname: nickname || '你', isAi: false },
        { nickname: `林深 (${getAiLevelLabel(settings.aiLevel)})`, isAi: true },
        { nickname: `苏明 (${getAiLevelLabel(settings.aiLevel)})`, isAi: true },
        { nickname: `陈默 (${getAiLevelLabel(settings.aiLevel)})`, isAi: true },
      ] as [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay],
    [nickname, settings.aiLevel],
  );

  useEffect(() => {
    SoundEngine.playDeal();
  }, [gameState.roundId]);

  useEffect(() => {
    if (!trickHold) return;
    const t = setTimeout(() => setTrickHold(null), 1350);
    return () => clearTimeout(t);
  }, [trickHold]);

  useEffect(() => {
    if (
      gameState.phase === 'FINISHED' &&
      gameState.settlement &&
      savedRoundIdRef.current !== gameState.roundId
    ) {
      savedRoundIdRef.current = gameState.roundId;
      const s = gameState.settlement;
      const replay: ReplayRecord = GameEngine.buildReplayRecord(gameState);
      const selfDelta = s.seatScoreDeltas[viewerSeat];
      SoundEngine.playVictory(selfDelta >= 0);

      appendLocalMatch({
        id: gameState.roundId,
        source: 'OFFLINE',
        aiLevel: settings.aiLevel,
        viewerSeat,
        modeActual: s.mode,
        finishPlace: s.finishOrder.indexOf(viewerSeat) + 1,
        capturedPoints: s.capturedBySeat[viewerSeat],
        scoreDelta: selfDelta,
        wasDeclaredSolo: s.declaredSeat === viewerSeat,
        wasDualJoker: s.dualJokerSeat === viewerSeat,
        timestamp: Date.now(),
        replay,
      });
    }
  }, [gameState, settings.aiLevel]);

  const applyWithTrickRetention = (
    prev: GameState,
    next: GameState,
  ): GameState => {
    const lastEv = next.eventLog[next.eventLog.length - 1];
    if (
      next.phase === 'PLAYING' &&
      lastEv &&
      lastEv.type === 'TRICK_END'
    ) {
      // Snapshot the completed trick including the final pass before clearing!
      const prevPassEv = next.eventLog[next.eventLog.length - 2];
      const snapshotTrick =
        prevPassEv && prevPassEv.type === 'PASS'
          ? {
              ...prev.currentTrick,
              plays: [
                ...prev.currentTrick.plays,
                { seat: prevPassEv.seat, action: 'PASS' as const, combo: null },
              ],
            }
          : prev.currentTrick;

      setTrickHold({
        trick: snapshotTrick,
        winner: lastEv.winner,
        pointsWon: lastEv.pointsWon,
        windPassed: lastEv.windPassed,
      });
    }
    return next;
  };

  // Drive AI turns strictly using sanitized PlayerObservation, paused while holding completed trick
  useEffect(() => {
    if (gameState.phase === 'FINISHED' || trickHold !== null) return;

    const activeSeat: SeatIndex =
      gameState.phase === 'DECLARATION'
        ? gameState.declarationOrder[gameState.declarationIndex]
        : gameState.currentTrick.currentTurn;

    if (activeSeat === viewerSeat) return;

    const delay = gameState.phase === 'DECLARATION' ? 850 : settings.aiPaceMs;
    const timer = setTimeout(() => {
      setGameState((prev) => {
        if (prev.phase === 'FINISHED') return prev;
        if (prev.phase === 'DECLARATION') {
          const seat = prev.declarationOrder[prev.declarationIndex];
          if (seat === viewerSeat) return prev;
          const obs = GameEngine.getObservation(prev, seat);
          if (AIEngine.shouldDeclareQueenHighRedeal(obs, settings.aiLevel)) {
            onToast(
              `${seatMetas[seat].nickname} 触发「Q大不打牌」（无K/A/2/大小王且无炸弹），本局和牌重发`,
            );
            return GameEngine.redealForQueenHigh(prev, seat);
          }
          const declare = AIEngine.decideDeclaration(obs, settings.aiLevel);
          return GameEngine.submitDeclaration(prev, seat, declare);
        }
        const seat = prev.currentTrick.currentTurn;
        if (seat === viewerSeat) return prev;
        const obs = GameEngine.getObservation(prev, seat);
        const action = AIEngine.decideAction(obs, settings.aiLevel);
        const next =
          action.type === 'PLAY'
            ? GameEngine.submitPlay(prev, seat, action.cardIds)
            : GameEngine.submitPass(prev, seat);
        return applyWithTrickRetention(prev, next);
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [gameState, settings.aiLevel, settings.aiPaceMs, trickHold]);

  const obs = useMemo(
    () => GameEngine.getObservation(gameState, viewerSeat),
    [gameState],
  );

  const handleDeclare = (declare: boolean) => {
    try {
      setGameState((prev) =>
        GameEngine.submitDeclaration(prev, viewerSeat, declare),
      );
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const handlePlay = (cardIds: string[]) => {
    try {
      setGameState((prev) => {
        const next = GameEngine.submitPlay(prev, viewerSeat, cardIds);
        return applyWithTrickRetention(prev, next);
      });
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const handlePass = () => {
    try {
      setGameState((prev) => {
        const next = GameEngine.submitPass(prev, viewerSeat);
        return applyWithTrickRetention(prev, next);
      });
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const handleRedeal = () => {
    setTrickHold(null);
    setShowReplay(false);
    setGameState((prev) =>
      GameEngine.createRound({
        roundNumber: prev.roundNumber,
        dealStarter: prev.dealStarter,
        config: settings.ruleConfig,
      }),
    );
    onToast('已重新发牌');
  };

  const handleQueenHighRedeal = () => {
    try {
      setTrickHold(null);
      setShowReplay(false);
      setGameState((prev) => GameEngine.redealForQueenHigh(prev, viewerSeat));
      onToast('你触发「Q大不打牌」，本局和牌重发');
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const handleSurrender = () => {
    try {
      setTrickHold(null);
      setGameState((prev) => {
        if (prev.phase === 'FINISHED') return prev;
        return GameEngine.submitSurrender(prev, viewerSeat);
      });
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const handleNextRound = () => {
    const nextStarter = gameState.settlement?.finishOrder[0] ?? 0;
    setTrickHold(null);
    setShowReplay(false);
    setGameState(
      GameEngine.createRound({
        roundNumber: gameState.roundNumber + 1,
        dealStarter: nextStarter,
        config: settings.ruleConfig,
      }),
    );
  };

  const replayRecord = useMemo(() => {
    if (gameState.phase !== 'FINISHED') return null;
    return GameEngine.buildReplayRecord(gameState);
  }, [gameState]);

  return (
    <>
      <GameTable
        obs={obs}
        seatMetas={seatMetas}
        isOfflineMode={true}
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
        trickHoldSnapshot={trickHold}
        canDirectRedeal={true}
        onRedeal={handleRedeal}
        onQueenHighRedeal={handleQueenHighRedeal}
        onSurrender={handleSurrender}
        onDeclare={handleDeclare}
        onPlay={handlePlay}
        onPass={handlePass}
        onOpenRules={onOpenRules}
        onOpenSettings={onOpenSettings}
        onExit={onExit}
      />

      {obs.phase === 'FINISHED' && !showReplay && (
        <SettlementModal
          obs={obs}
          seatMetas={seatMetas}
          canStartNextRound={true}
          onNextRound={handleNextRound}
          onOpenReplay={() => setShowReplay(true)}
          onExit={onExit}
        />
      )}

      {showReplay && replayRecord && (
        <ReplayViewer
          replay={replayRecord}
          nicknames={
            seatMetas.map((m) => m.nickname) as [string, string, string, string]
          }
          onClose={() => setShowReplay(false)}
        />
      )}
    </>
  );
}
