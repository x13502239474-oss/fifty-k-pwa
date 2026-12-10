import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AIEngine,
  GameEngine,
  type GameState,
  type ReplayRecord,
  type SeatIndex,
} from '@fifty-k/engine';
import { SoundEngine } from '../audio/SoundEngine.js';
import { GameTable, type SeatMetaDisplay } from '../components/GameTable.js';
import { ReplayViewer } from '../components/ReplayViewer.js';
import { SettlementModal } from '../components/SettlementModal.js';
import { getAiLevelLabel } from '../services/comboLabel.js';
import {
  appendLocalMatch,
  type UserSettings,
} from '../storage/localStore.js';

interface OfflineGamePageProps {
  settings: UserSettings;
  nickname: string;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onExit: () => void;
  onToast: (msg: string) => void;
}

export function OfflineGamePage({
  settings,
  nickname,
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
  const [showReplay, setShowReplay] = useState(false);
  const savedRoundIdRef = useRef<string | null>(null);

  const viewerSeat: SeatIndex = 0;

  const seatMetas = useMemo(
    () =>
      [
        { nickname: nickname || '你', isAi: false },
        { nickname: `AI 左家 (${getAiLevelLabel(settings.aiLevel)})`, isAi: true },
        { nickname: `AI 对家 (${getAiLevelLabel(settings.aiLevel)})`, isAi: true },
        { nickname: `AI 右家 (${getAiLevelLabel(settings.aiLevel)})`, isAi: true },
      ] as [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay],
    [nickname, settings.aiLevel],
  );

  useEffect(() => {
    SoundEngine.playDeal();
  }, [gameState.roundId]);

  // Save finished round to local career stats & replay store once per roundId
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

  // Drive AI turns strictly using sanitized PlayerObservation
  useEffect(() => {
    if (gameState.phase === 'FINISHED') return;

    const activeSeat: SeatIndex =
      gameState.phase === 'DECLARATION'
        ? gameState.declarationOrder[gameState.declarationIndex]
        : gameState.currentTrick.currentTurn;

    if (activeSeat === viewerSeat) return;

    const timer = setTimeout(() => {
      setGameState((prev) => {
        if (prev.phase === 'FINISHED') return prev;
        if (prev.phase === 'DECLARATION') {
          const seat = prev.declarationOrder[prev.declarationIndex];
          if (seat === viewerSeat) return prev;
          const obs = GameEngine.getObservation(prev, seat);
          const declare = AIEngine.decideDeclaration(obs, settings.aiLevel);
          return GameEngine.submitDeclaration(prev, seat, declare);
        }
        const seat = prev.currentTrick.currentTurn;
        if (seat === viewerSeat) return prev;
        const obs = GameEngine.getObservation(prev, seat);
        const action = AIEngine.decideAction(obs, settings.aiLevel);
        return action.type === 'PLAY'
          ? GameEngine.submitPlay(prev, seat, action.cardIds)
          : GameEngine.submitPass(prev, seat);
      });
    }, 520);

    return () => clearTimeout(timer);
  }, [gameState, settings.aiLevel]);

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
      setGameState((prev) => GameEngine.submitPlay(prev, viewerSeat, cardIds));
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const handlePass = () => {
    try {
      setGameState((prev) => GameEngine.submitPass(prev, viewerSeat));
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const handleNextRound = () => {
    const nextStarter = gameState.settlement?.finishOrder[0] ?? 0;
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
        animationsEnabled={settings.animationsEnabled}
        defaultSort={settings.defaultSort}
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
          nicknames={seatMetas.map((m) => m.nickname) as [string, string, string, string]}
          onClose={() => setShowReplay(false)}
        />
      )}
    </>
  );
}
