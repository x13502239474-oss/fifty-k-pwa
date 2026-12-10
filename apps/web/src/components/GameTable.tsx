import { useEffect, useMemo, useState } from 'react';
import {
  AIEngine,
  canBeat,
  evaluateCombo,
  findAllLegalMoves,
  type PlayerObservation,
  type SeatIndex,
} from '@fifty-k/engine';
import {
  ArrowUpDown,
  BookOpen,
  EyeOff,
  HelpCircle,
  LogOut,
  RotateCcw,
  Settings,
  Swords,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { SoundEngine } from '../audio/SoundEngine.js';
import { formatComboName, getPlaceLabel } from '../services/comboLabel.js';
import { HandFan } from './HandFan.js';
import { PlayingCard } from './PlayingCard.js';

export interface SeatMetaDisplay {
  nickname: string;
  isAi: boolean;
  connected?: boolean;
  aiTakeover?: boolean;
}

interface GameTableProps {
  obs: PlayerObservation;
  seatMetas: [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay];
  animationsEnabled: boolean;
  defaultSort: 'RANK' | 'SUIT';
  turnRemainingSec?: number | null;
  onDeclare: (declare: boolean) => void;
  onPlay: (cardIds: string[]) => void;
  onPass: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
  onExit: () => void;
}

export function GameTable({
  obs,
  seatMetas,
  animationsEnabled,
  defaultSort,
  turnRemainingSec,
  onDeclare,
  onPlay,
  onPass,
  onOpenRules,
  onOpenSettings,
  onExit,
}: GameTableProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sortMode, setSortMode] = useState<'RANK' | 'SUIT'>(defaultSort);
  const [hintIndex, setHintIndex] = useState(0);
  const [showSpeculation, setShowSpeculation] = useState(false);
  const [fxLabel, setFxLabel] = useState<string | null>(null);
  const [errorTip, setErrorTip] = useState<string | null>(null);

  const selfSeat = obs.viewerSeat;
  const rightSeat = ((selfSeat + 1) % 4) as SeatIndex;
  const topSeat = ((selfSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((selfSeat + 3) % 4) as SeatIndex;

  // Clear selection when hand changes or turn updates
  useEffect(() => {
    setSelectedIds(new Set());
    setHintIndex(0);
    setErrorTip(null);
  }, [obs.viewerHand.length, obs.currentTrick.trickNumber, obs.phase]);

  // Subtle FX banner for bombs / 50K / declare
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
        SoundEngine.playCard();
      }
    } else if (lastEvent.type === 'PASS') {
      SoundEngine.playPass();
    }
    if (label && animationsEnabled) {
      setFxLabel(label);
      const t = setTimeout(() => setFxLabel(null), 950);
      return () => clearTimeout(t);
    }
  }, [lastEvent?.seq, animationsEnabled, seatMetas]);

  const isMyDeclareTurn =
    obs.phase === 'DECLARATION' && obs.declarationTurnSeat === selfSeat;
  const isMyPlayTurn =
    obs.phase === 'PLAYING' && obs.currentTrick.currentTurn === selfSeat;

  const legalHints = useMemo(() => {
    if (!isMyPlayTurn) return [];
    return findAllLegalMoves(obs.viewerHand, obs.currentTrick.winningCombo, {
      canPlayFourTwosBomb: obs.viewerCanPlayFourTwosBomb,
      config: obs.config,
    });
  }, [
    isMyPlayTurn,
    obs.viewerHand,
    obs.currentTrick.winningCombo,
    obs.viewerCanPlayFourTwosBomb,
    obs.config,
  ]);

  const selectedComboValid = useMemo(() => {
    if (selectedIds.size === 0) return false;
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
    obs.currentTrick.winningCombo,
  ]);

  // Purely local probability inference (strictly from public Observation; never leaks real teams!)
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
      setErrorTip('请先选择合法且可压制桌面的牌型');
      return;
    }
    onPlay([...selectedIds]);
  };

  const renderSeatBadge = (seat: SeatIndex) => {
    const p = obs.players[seat];
    const meta = seatMetas[seat];
    const isTurn =
      (obs.phase === 'DECLARATION' && obs.declarationTurnSeat === seat) ||
      (obs.phase === 'PLAYING' && obs.currentTrick.currentTurn === seat);
    const lastPlay = [...obs.currentTrick.plays]
      .reverse()
      .find((entry) => entry.seat === seat);

    return (
      <div
        className={`seat-badge ${isTurn ? 'active-turn' : ''} ${
          p.isDeclaredSolo ? 'declared-solo' : ''
        }`}
      >
        <div className="seat-name-row">
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {meta.nickname}
          </span>
          {!meta.isAi &&
            (meta.connected === false ? (
              <WifiOff size={12} color="#d44d4d" />
            ) : (
              meta.connected !== undefined && <Wifi size={12} color="#44b587" />
            ))}
        </div>

        <div className="seat-meta-row">
          <span className="card-backs-mini">
            <span className="card-back-chip" />
            <span>{p.handCount}张</span>
          </span>
          <span style={{ color: 'var(--accent-amber)' }}>
            {p.capturedPoints}分
          </span>
        </div>

        {p.finishPlace && (
          <span className="pill pill-emerald" style={{ padding: '2px 6px', fontSize: 10 }}>
            {getPlaceLabel(p.finishPlace)}
          </span>
        )}
        {p.isDeclaredSolo && (
          <span className="pill pill-crimson" style={{ padding: '2px 6px', fontSize: 10 }}>
            宣战 · 1打3
          </span>
        )}
        {meta.aiTakeover && (
          <span className="pill" style={{ padding: '2px 6px', fontSize: 10 }}>
            AI 托管中
          </span>
        )}
        {lastPlay && lastPlay.action === 'PASS' && (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>不要</span>
        )}
      </div>
    );
  };

  const identityPill =
    obs.publicIdentityState === 'DECLARED_1V3'
      ? `已宣战 · ${seatMetas[obs.declaredSeat!].nickname} 1打3`
      : obs.publicIdentityState === 'REVEALED'
        ? '身份已揭晓'
        : '身份未明';

  return (
    <div className="table-root">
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
        </div>

        <div className="table-topbar-center">
          <span
            className={`pill ${
              obs.publicIdentityState === 'DECLARED_1V3'
                ? 'pill-crimson'
                : 'pill-amber'
            }`}
          >
            {obs.publicIdentityState === 'DECLARED_1V3' ? (
              <Swords size={12} />
            ) : (
              <EyeOff size={12} />
            )}
            {identityPill}
          </span>
          {turnRemainingSec != null && obs.phase !== 'FINISHED' && (
            <span className="pill">{turnRemainingSec}s</span>
          )}
        </div>

        <div className="table-topbar-right">
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setShowSpeculation((v) => !v)}
            title="阵营推测参考"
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
        <div className="seat-top">{renderSeatBadge(topSeat)}</div>
        <div className="seat-left">{renderSeatBadge(leftSeat)}</div>
        <div className="seat-right">{renderSeatBadge(rightSeat)}</div>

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
              <span>第 {obs.currentTrick.trickNumber} 轮</span>
              <span>·</span>
              <span style={{ color: 'var(--accent-amber-bright)', fontWeight: 700 }}>
                桌面待收 {obs.currentTrick.tablePoints} 分
              </span>
            </div>

            {obs.phase === 'DECLARATION' ? (
              <div style={{ textAlign: 'center', padding: '6px 12px' }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                  宣战表态阶段
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {isMyDeclareTurn
                    ? '是否主动宣战一打三？（净胜分×2）'
                    : `等待 ${
                        obs.declarationTurnSeat !== null
                          ? seatMetas[obs.declarationTurnSeat].nickname
                          : ''
                      } 表态...`}
                </div>
              </div>
            ) : obs.currentTrick.winningCombo ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {seatMetas[obs.currentTrick.winningSeat!].nickname} ·{' '}
                  {formatComboName(obs.currentTrick.winningCombo)}
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    gap: 4,
                  }}
                >
                  {obs.currentTrick.winningCombo.cards.map((c) => (
                    <PlayingCard key={c.id} card={c} size="small" />
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {isMyPlayTurn
                  ? '轮到你首出 / 领出'
                  : `等待 ${seatMetas[obs.currentTrick.currentTurn].nickname} 出牌`}
              </div>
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
                background: 'rgba(17, 21, 27, 0.94)',
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4, color: 'var(--accent-amber)' }}>
                公开出牌推测（非真实身份）
              </div>
              {([topSeat, leftSeat, rightSeat] as SeatIndex[]).map((s) => (
                <div key={s} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>{seatMetas[s].nickname}</span>
                  <span>
                    队友概率 {Math.round(speculation.seatBeliefs[s].teammateProb * 100)}%
                  </span>
                </div>
              ))}
              <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                剩余未现分：{speculation.unseenPoints} 分
              </div>
            </div>
          )}
        </section>

        <section className="seat-bottom">
          <div className="self-status-strip">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontWeight: 700 }}>{seatMetas[selfSeat].nickname}</span>
              <span className="pill" style={{ padding: '2px 7px', fontSize: 11 }}>
                {obs.viewerHand.length} 张
              </span>
              <span className="pill pill-amber" style={{ padding: '2px 7px', fontSize: 11 }}>
                已抓 {obs.players[selfSeat].capturedPoints} 分
              </span>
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
            <div
              style={{
                textAlign: 'center',
                fontSize: 12,
                color: '#f79797',
              }}
            >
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
                主动宣战 1打3（×2）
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
              <button
                className="btn btn-ghost"
                onClick={() =>
                  setSortMode((m) => (m === 'RANK' ? 'SUIT' : 'RANK'))
                }
                title="切换排序"
              >
                <ArrowUpDown size={15} />
                {sortMode === 'RANK' ? '花色' : '点数'}
              </button>
            </div>
          )}

          <HandFan
            hand={obs.viewerHand}
            selectedIds={selectedIds}
            onChangeSelection={setSelectedIds}
            sortMode={sortMode}
            winningCombo={obs.currentTrick.winningCombo}
            canPlayFourTwosBomb={obs.viewerCanPlayFourTwosBomb}
            config={obs.config}
          />
        </section>
      </main>
    </div>
  );
}
