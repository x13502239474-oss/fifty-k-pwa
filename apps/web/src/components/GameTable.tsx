import { useEffect, useMemo, useState } from 'react';
import {
  AIEngine,
  canBeat,
  evaluateCombo,
  findAllLegalMoves,
  type PlayerObservation,
  type SeatIndex,
  type TrickState,
} from '@fifty-k/engine';
import {
  BookOpen,
  Coins,
  Eye,
  EyeOff,
  HelpCircle,
  History,
  LogOut,
  Palette,
  RefreshCw,
  RotateCcw,
  Settings,
  Swords,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { SoundEngine } from '../audio/SoundEngine.js';
import { formatComboName, getPlaceLabel } from '../services/comboLabel.js';
import type { HandSortPreset, TabletopTheme } from '../storage/localStore.js';
import { HandFan } from './HandFan.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { PlayingCard } from './PlayingCard.js';
import { RoundHistoryDrawer } from './RoundHistoryDrawer.js';
import { ScoreTracker } from './ScoreTracker.js';

export interface SeatMetaDisplay {
  nickname: string;
  isAi: boolean;
  connected?: boolean;
  aiTakeover?: boolean;
}

export interface TrickHoldSnapshot {
  trick: TrickState;
  winner: SeatIndex;
  pointsWon: number;
  windPassed: boolean;
}

interface GameTableProps {
  obs: PlayerObservation;
  seatMetas: [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay];
  animationsEnabled: boolean;
  sortPreset: HandSortPreset;
  onChangeSortPreset: (preset: HandSortPreset) => void;
  theme: TabletopTheme;
  onCycleTheme: () => void;
  turnRemainingSec?: number | null;
  trickHoldSnapshot?: TrickHoldSnapshot | null;
  canDirectRedeal: boolean;
  onRedeal: () => void;
  onDeclare: (declare: boolean) => void;
  onPlay: (cardIds: string[]) => void;
  onPass: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onExit: () => void;
}

const THEME_NAMES: Record<TabletopTheme, string> = {
  starry: '星空',
  emerald: '翡翠',
  ocean: '深海',
  sunset: '黄昏',
  walnut: '胡桃',
};

export function GameTable({
  obs,
  seatMetas,
  animationsEnabled,
  sortPreset,
  onChangeSortPreset,
  theme,
  onCycleTheme,
  turnRemainingSec,
  trickHoldSnapshot,
  canDirectRedeal,
  onRedeal,
  onDeclare,
  onPlay,
  onPass,
  onOpenRules,
  onOpenSettings,
  onExit,
}: GameTableProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hintIndex, setHintIndex] = useState(0);
  const [showSpeculation, setShowSpeculation] = useState(false);
  const [showScoreTracker, setShowScoreTracker] = useState(false);
  const [showRoundHistory, setShowRoundHistory] = useState(false);
  const [fxLabel, setFxLabel] = useState<string | null>(null);
  const [errorTip, setErrorTip] = useState<string | null>(null);

  const selfSeat = obs.viewerSeat;
  const rightSeat = ((selfSeat + 1) % 4) as SeatIndex;
  const topSeat = ((selfSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((selfSeat + 3) % 4) as SeatIndex;

  useEffect(() => {
    setSelectedIds(new Set());
    setHintIndex(0);
    setErrorTip(null);
  }, [obs.viewerHand.length, obs.currentTrick.trickNumber, obs.phase, obs.roundId]);

  const lastEvent = obs.eventLog[obs.eventLog.length - 1];
  useEffect(() => {
    if (!lastEvent) return;
    let label: string | null = null;
    if (lastEvent.type === 'DECLARE' && lastEvent.declared) {
      label = `${seatMetas[lastEvent.seat].nickname} 宣战一打三`;
      SoundEngine.playDeclare();
    } else if (lastEvent.type === 'PLAY') {
      const t = lastEvent.combo.type;
      if (t === 'JOKER_BOMB') {
        label = '双王炸';
        SoundEngine.playJokerBomb();
      } else if (t === 'BOMB_2222') {
        label = '四2炸弹';
        SoundEngine.playBomb();
      } else if (t === 'BOMB_4') {
        label = '炸弹';
        SoundEngine.playBomb();
      } else if (t === 'REAL_50K') {
        label = formatComboName(lastEvent.combo);
        SoundEngine.play50K();
      } else if (t === 'FAKE_50K') {
        label = '假五十K';
        SoundEngine.play50K();
      } else {
        SoundEngine.playCard(lastEvent.combo.cards.length);
      }
    } else if (lastEvent.type === 'PASS') {
      SoundEngine.playPass();
    } else if (lastEvent.type === 'TRICK_END' && lastEvent.pointsWon > 0) {
      SoundEngine.playScore();
    }
    if (label && animationsEnabled) {
      setFxLabel(label);
      const t = setTimeout(() => setFxLabel(null), 1050);
      return () => clearTimeout(t);
    }
  }, [lastEvent?.seq, animationsEnabled, seatMetas]);

  const isMyDeclareTurn =
    obs.phase === 'DECLARATION' && obs.declarationTurnSeat === selfSeat;
  const isMyPlayTurn =
    obs.phase === 'PLAYING' &&
    !trickHoldSnapshot &&
    obs.currentTrick.currentTurn === selfSeat;

  const legalHints = useMemo(() => {
    if (!isMyPlayTurn) return [];
    return findAllLegalMoves(obs.viewerHand, obs.currentTrick.winningCombo, {
      canPlayFourTwosBomb: obs.viewerCanPlayFourTwosBomb,
      mustIncludeCardId: obs.mustIncludeSpade3 ? 'S3' : undefined,
      config: obs.config,
    });
  }, [
    isMyPlayTurn,
    obs.viewerHand,
    obs.currentTrick.winningCombo,
    obs.viewerCanPlayFourTwosBomb,
    obs.mustIncludeSpade3,
    obs.config,
  ]);

  const selectedComboValid = useMemo(() => {
    if (selectedIds.size === 0) return false;
    if (obs.mustIncludeSpade3 && !selectedIds.has('S3')) return false;
    const cards = obs.viewerHand.filter((c) => selectedIds.has(c.id));
    const combo = evaluateCombo(cards, obs.config);
    if (!combo) return false;
    if (combo.type === 'BOMB_2222' && !obs.viewerCanPlayFourTwosBomb) return false;
    if (
      obs.currentTrick.winningCombo &&
      !canBeat(combo, obs.currentTrick.winningCombo)
    ) {
      return false;
    }
    return true;
  }, [
    selectedIds,
    obs.viewerHand,
    obs.config,
    obs.viewerCanPlayFourTwosBomb,
    obs.mustIncludeSpade3,
    obs.currentTrick.winningCombo,
  ]);

  const speculation = useMemo(() => {
    if (!showSpeculation || obs.phase === 'FINISHED') return null;
    return AIEngine.buildBeliefState(obs);
  }, [showSpeculation, obs]);

  const handleHint = () => {
    if (!isMyPlayTurn) return;
    if (legalHints.length === 0) {
      setErrorTip('当前无合法压制牌型，请选择「不要」');
      return;
    }
    const move = legalHints[hintIndex % legalHints.length];
    setSelectedIds(new Set(move.cards.map((c) => c.id)));
    setHintIndex((i) => i + 1);
    setErrorTip(null);
    SoundEngine.playTap();
  };

  const handleSubmitPlay = () => {
    if (!isMyPlayTurn || !selectedComboValid) {
      setErrorTip(
        obs.mustIncludeSpade3 && !selectedIds.has('S3')
          ? '首轮首手出牌必须包含黑桃3 (♠3)'
          : '请先选择合法且可压制桌面的牌型',
      );
      return;
    }
    onPlay([...selectedIds]);
  };

  const appearedPoints = useMemo(
    () => obs.playedScoreCards.reduce((acc, e) => acc + e.card.points, 0),
    [obs.playedScoreCards],
  );

  // Build identity pill from strict public + viewer-known info
  const identityPill = useMemo(() => {
    const kt = obs.viewerKnownTeams;
    if (kt.status === 'DECLARED_1V3' && obs.declaredSeat !== null) {
      return {
        text: `已宣战 · ${seatMetas[obs.declaredSeat].nickname} 1打3`,
        cls: 'pill-crimson',
        revealed: true,
      };
    }
    if (kt.status === 'ALL_REVEALED') {
      const hasSolo = kt.knownRoleBySeat.some(
        (r) => r === 'SELF_SOLO' || r === 'SOLO_ENEMY',
      );
      return {
        text: hasSolo ? '阵营已明 · 双王1打3' : '阵营已明 · 2打2',
        cls: 'pill-emerald',
        revealed: true,
      };
    }
    if (kt.status === 'PARTNER_CONFIRMED') {
      const partnerSeat = ([0, 1, 2, 3] as SeatIndex[]).find(
        (s) => s !== selfSeat && kt.knownRoleBySeat[s] === 'TEAMMATE',
      );
      return {
        text:
          partnerSeat !== undefined
            ? `已确认队友 · ${seatMetas[partnerSeat].nickname}`
            : '队友已确认',
        cls: 'pill-emerald',
        revealed: true,
      };
    }
    if (kt.status === 'ONE_JOKER_SHOWN') {
      return { text: '单王已现 · 推理中', cls: 'pill-amber', revealed: false };
    }
    return { text: '身份未明', cls: 'pill-amber', revealed: false };
  }, [obs.viewerKnownTeams, obs.declaredSeat, seatMetas, selfSeat]);

  const displayedTrick = trickHoldSnapshot
    ? trickHoldSnapshot.trick
    : obs.currentTrick;

  const renderTrickSlot = (
    seat: SeatIndex,
    slotClass: string,
  ) => {
    const latestPlay = [...displayedTrick.plays]
      .reverse()
      .find((entry) => entry.seat === seat);
    const isWinning =
      displayedTrick.winningSeat === seat &&
      displayedTrick.winningCombo !== null;

    return (
      <div
        className={`trick-slot ${slotClass} ${isWinning ? 'winning' : ''}`}
      >
        {latestPlay ? (
          latestPlay.action === 'PASS' ? (
            <span className="pill" style={{ fontSize: 11, padding: '2px 8px' }}>
              不要
            </span>
          ) : (
            latestPlay.combo && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2,
                }}
              >
                <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap', justifyContent: 'center' }}>
                  {latestPlay.combo.cards.map((c) => (
                    <PlayingCard key={c.id} card={c} size="small" />
                  ))}
                </div>
                <span style={{ fontSize: 10, color: isWinning ? 'var(--accent-amber-bright)' : 'var(--text-secondary)' }}>
                  {seatMetas[seat].nickname} · {formatComboName(latestPlay.combo)}
                </span>
              </div>
            )
          )
        ) : null}
      </div>
    );
  };

  const renderSeatBadge = (seat: SeatIndex, directionLabel: string) => {
    const p = obs.players[seat];
    const meta = seatMetas[seat];
    const isTurn =
      !trickHoldSnapshot &&
      ((obs.phase === 'DECLARATION' && obs.declarationTurnSeat === seat) ||
        (obs.phase === 'PLAYING' && obs.currentTrick.currentTurn === seat));

    const playedBJ = obs.publicPlayedJokers.bigJokerBy === seat;
    const playedSJ = obs.publicPlayedJokers.smallJokerBy === seat;
    const roleTag = obs.viewerKnownTeams.knownRoleBySeat[seat];

    return (
      <div
        className={`seat-badge ${isTurn ? 'active-turn' : ''} ${
          p.isDeclaredSolo ? 'declared-solo' : ''
        }`}
      >
        <div className="seat-name-row">
          <PlayerAvatar seat={seat} isAi={meta.isAi} size={24} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 12,
              }}
            >
              {meta.nickname}
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              {directionLabel}
            </div>
          </div>
          {!meta.isAi &&
            (meta.connected === false ? (
              <WifiOff size={12} color="#d44d4d" />
            ) : (
              meta.connected !== undefined && <Wifi size={12} color="#44b587" />
            ))}
        </div>

        <div className="seat-meta-row">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span className="card-back-classic">
              <img
                src="./cards/BACK.webp"
                className="card-back-classic-img"
                alt=""
                draggable={false}
              />
            </span>
            <strong>{p.handCount}张</strong>
          </span>
          <span style={{ color: 'var(--accent-amber-bright)', fontWeight: 700 }}>
            {p.capturedPoints}分
          </span>
        </div>

        <div className="seat-tags-row">
          {p.finishPlace && (
            <span className="pill pill-emerald" style={{ padding: '1px 6px', fontSize: 10 }}>
              {getPlaceLabel(p.finishPlace)}
            </span>
          )}
          {playedBJ && playedSJ ? (
            <span className="pill pill-crimson" style={{ padding: '1px 6px', fontSize: 10 }}>
              出过双王
            </span>
          ) : (
            <>
              {playedBJ && (
                <span className="pill pill-crimson" style={{ padding: '1px 6px', fontSize: 10 }}>
                  出过大王
                </span>
              )}
              {playedSJ && (
                <span className="pill pill-amber" style={{ padding: '1px 6px', fontSize: 10 }}>
                  出过小王
                </span>
              )}
            </>
          )}
          {p.isDeclaredSolo && (
            <span className="pill pill-crimson" style={{ padding: '1px 6px', fontSize: 10 }}>
              宣战1打3
            </span>
          )}
          {!p.isDeclaredSolo && roleTag === 'TEAMMATE' && (
            <span className="pill pill-emerald" style={{ padding: '1px 6px', fontSize: 10 }}>
              队友
            </span>
          )}
          {!p.isDeclaredSolo && roleTag === 'OPPONENT' && (
            <span className="pill" style={{ padding: '1px 6px', fontSize: 10, color: '#fca5a5' }}>
              对手
            </span>
          )}
          {!p.isDeclaredSolo && roleTag === 'SOLO_ENEMY' && (
            <span className="pill pill-crimson" style={{ padding: '1px 6px', fontSize: 10 }}>
              独狼对手
            </span>
          )}
          {meta.aiTakeover && (
            <span className="pill" style={{ padding: '1px 6px', fontSize: 10 }}>
              托管
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="table-root" data-theme={theme}>
      <div className="theme-layer" />

      <header className="table-topbar">
        <div className="table-topbar-left">
          <button
            className="btn btn-ghost btn-sm"
            onClick={onExit}
            title="退出对局"
          >
            <LogOut size={15} />
          </button>
          <span className="pill">第 {obs.roundNumber} 局</span>
          <button
            className="btn btn-ghost btn-sm"
            onClick={onRedeal}
            title={canDirectRedeal ? '重新发牌' : '请求房主重发'}
          >
            <RefreshCw size={14} />
            <span style={{ fontSize: 12 }}>重发</span>
          </button>
        </div>

        <div className="table-topbar-center">
          <span className={`pill ${identityPill.cls}`}>
            {identityPill.revealed ? <Eye size={12} /> : <EyeOff size={12} />}
            {identityPill.text}
          </span>
          <button
            className="pill"
            style={{ cursor: 'pointer' }}
            onClick={() => setShowScoreTracker(true)}
            title="查看 5/10/K 分牌与花色统计"
          >
            <Coins size={12} color="var(--accent-amber)" />
            分牌 {appearedPoints}/100
          </button>
          {turnRemainingSec != null && obs.phase !== 'FINISHED' && (
            <span className="pill">{turnRemainingSec}s</span>
          )}
        </div>

        <div className="table-topbar-right">
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setShowRoundHistory(true)}
            title="逐轮出牌记录"
          >
            <History size={15} />
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={onCycleTheme}
            title={`切换桌面主题（当前：${THEME_NAMES[theme]}）`}
          >
            <Palette size={15} />
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setShowSpeculation((v) => !v)}
            title="阵营推理参考"
          >
            <HelpCircle size={15} />
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={onOpenRules}
            title="游戏规则"
          >
            <BookOpen size={15} />
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={onOpenSettings}
            title="设置"
          >
            <Settings size={15} />
          </button>
        </div>
      </header>

      <main className="table-arena">
        <div className="seat-top">{renderSeatBadge(topSeat, '对家')}</div>
        <div className="seat-left">{renderSeatBadge(leftSeat, '左家 · 上家')}</div>
        <div className="seat-right">{renderSeatBadge(rightSeat, '右家 · 下家')}</div>

        <section className="table-center">
          <div className="table-oval">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                color: 'var(--text-secondary)',
              }}
            >
              <span>第 {displayedTrick.trickNumber} 轮</span>
              <span>·</span>
              <span style={{ color: 'var(--accent-amber-bright)', fontWeight: 700 }}>
                桌面待收 {displayedTrick.tablePoints} 分
              </span>
            </div>

            {obs.phase === 'DECLARATION' ? (
              <div style={{ textAlign: 'center', padding: '12px' }}>
                <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
                  宣战表态阶段
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {isMyDeclareTurn
                    ? '宣战后你先出牌，单人对抗另外三人（净胜分×2）'
                    : `等待 ${
                        obs.declarationTurnSeat !== null
                          ? seatMetas[obs.declarationTurnSeat].nickname
                          : ''
                      } 表态...`}
                </div>
              </div>
            ) : (
              <div className="trick-slots-grid">
                {renderTrickSlot(topSeat, 'trick-slot-top')}
                {renderTrickSlot(leftSeat, 'trick-slot-left')}
                {renderTrickSlot(rightSeat, 'trick-slot-right')}
                {renderTrickSlot(selfSeat, 'trick-slot-bottom')}
              </div>
            )}

            {trickHoldSnapshot ? (
              <div className="pill pill-emerald" style={{ fontSize: 12 }}>
                {seatMetas[trickHoldSnapshot.winner].nickname} 赢得本轮
                {trickHoldSnapshot.pointsWon > 0
                  ? ` · 收走 +${trickHoldSnapshot.pointsWon} 分`
                  : ''}
                {trickHoldSnapshot.windPassed ? '（顺位接风）' : ''}
              </div>
            ) : (
              obs.phase === 'PLAYING' && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {isMyPlayTurn
                    ? obs.mustIncludeSpade3
                      ? '轮到你首出（必须包含 ♠3）'
                      : displayedTrick.winningCombo === null
                        ? '轮到你领出'
                        : '轮到你出牌或选择不要'
                    : `等待 ${seatMetas[obs.currentTrick.currentTurn].nickname} 行动`}
                </div>
              )
            )}

            {fxLabel && <div className="fx-toast">{fxLabel}</div>}
          </div>

          {showSpeculation && speculation && (
            <div
              className="panel"
              style={{
                position: 'absolute',
                top: 4,
                right: 4,
                zIndex: 25,
                padding: '8px 10px',
                fontSize: 11,
                maxWidth: 230,
                background: 'rgba(12, 16, 24, 0.94)',
              }}
            >
              <div
                style={{
                  fontWeight: 700,
                  marginBottom: 4,
                  color: 'var(--accent-amber)',
                }}
              >
                局势推测（仅基于已出牌面）
              </div>
              {([topSeat, leftSeat, rightSeat] as SeatIndex[]).map((s) => (
                <div
                  key={s}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <span>{seatMetas[s].nickname}</span>
                  <span>
                    队友概率 {Math.round(speculation.seatBeliefs[s].teammateProb * 100)}%
                  </span>
                </div>
              ))}
              <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                未现分牌：{speculation.unseenPoints} 分
              </div>
            </div>
          )}
        </section>

        <section className="seat-bottom">
          <div className="self-status-strip">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <PlayerAvatar seat={selfSeat} isAi={false} size={24} />
              <span style={{ fontWeight: 700 }}>{seatMetas[selfSeat].nickname}</span>
              <span className="pill" style={{ padding: '2px 7px', fontSize: 11 }}>
                {obs.viewerHand.length} 张
              </span>
              <span className="pill pill-amber" style={{ padding: '2px 7px', fontSize: 11 }}>
                已抓 {obs.players[selfSeat].capturedPoints} 分
              </span>
              {obs.publicPlayedJokers.bigJokerBy === selfSeat && (
                <span className="pill pill-crimson" style={{ padding: '2px 6px', fontSize: 10 }}>
                  出过大王
                </span>
              )}
              {obs.publicPlayedJokers.smallJokerBy === selfSeat && (
                <span className="pill pill-amber" style={{ padding: '2px 6px', fontSize: 10 }}>
                  出过小王
                </span>
              )}
              {obs.viewerWasDealtDualJokers && obs.declaredSeat === null && (
                <span className="pill" style={{ padding: '2px 7px', fontSize: 11 }}>
                  双王静默中
                </span>
              )}
              {obs.players[selfSeat].finishPlace && (
                <span className="pill pill-emerald" style={{ padding: '2px 7px', fontSize: 11 }}>
                  {getPlaceLabel(obs.players[selfSeat].finishPlace)}
                </span>
              )}
            </div>

            {isMyPlayTurn && (
              <span className="pill pill-amber" style={{ padding: '2px 8px', fontSize: 11 }}>
                轮到你出牌
              </span>
            )}
          </div>

          {errorTip && (
            <div style={{ textAlign: 'center', fontSize: 12, color: '#f79797' }}>
              {errorTip}
            </div>
          )}

          {isMyDeclareTurn ? (
            <div className="action-bar">
              <button
                className="btn btn-secondary"
                onClick={() => onDeclare(false)}
              >
                不宣（隐藏身份）
              </button>
              <button
                className="btn btn-primary"
                onClick={() => onDeclare(true)}
              >
                <Swords size={15} />
                主动宣战 1打3（你先出牌 · 净胜×2）
              </button>
            </div>
          ) : (
            <div className="action-bar">
              <button
                className="btn btn-secondary"
                disabled={!isMyPlayTurn || obs.currentTrick.winningCombo === null}
                onClick={onPass}
              >
                不要
              </button>
              <button
                className="btn btn-secondary"
                disabled={!isMyPlayTurn}
                onClick={handleHint}
              >
                提示
              </button>
              <button
                className="btn btn-ghost"
                disabled={selectedIds.size === 0}
                onClick={() => setSelectedIds(new Set())}
                title="取消选牌"
              >
                <RotateCcw size={15} />
              </button>
              <button
                className="btn btn-primary"
                disabled={!isMyPlayTurn || !selectedComboValid}
                onClick={handleSubmitPlay}
              >
                出牌
              </button>
            </div>
          )}

          <HandFan
            hand={obs.viewerHand}
            selectedIds={selectedIds}
            onChangeSelection={setSelectedIds}
            sortPreset={sortPreset}
            onChangeSortPreset={onChangeSortPreset}
            winningCombo={obs.currentTrick.winningCombo}
            canPlayFourTwosBomb={obs.viewerCanPlayFourTwosBomb}
            mustIncludeSpade3={obs.mustIncludeSpade3}
            config={obs.config}
          />
        </section>
      </main>

      {showScoreTracker && (
        <ScoreTracker
          obs={obs}
          seatMetas={seatMetas}
          onClose={() => setShowScoreTracker(false)}
        />
      )}

      {showRoundHistory && (
        <RoundHistoryDrawer
          obs={obs}
          seatMetas={seatMetas}
          onClose={() => setShowRoundHistory(false)}
        />
      )}
    </div>
  );
}
