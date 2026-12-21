import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AIEngine,
  canBeat,
  evaluateCombo,
  findAllLegalMoves,
  type Card,
  type PlayEvent,
  type PlayerObservation,
  type SeatIndex,
  type TrickState,
} from '@fifty-k/engine';
import {
  BookOpen,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  History,
  ListMusic,
  LogOut,
  Music,
  Palette,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Swords,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  BGM_CATALOG,
  SoundEngine,
  type BgmTrack,
} from '../audio/SoundEngine.js';
import { formatComboName, getPlaceLabel } from '../services/comboLabel.js';
import type { HandSortPreset, TabletopTheme } from '../storage/localStore.js';
import { HandFan } from './HandFan.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { PlayingCard } from './PlayingCard.js';
import { RoundHistoryDrawer } from './RoundHistoryDrawer.js';
import { ScoreTracker } from './ScoreTracker.js';
import { TableVfxOverlay, type ActiveVfx } from './TableVfxOverlay.js';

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
  isOfflineMode: boolean;
  isMobileLandscape?: boolean;
  isForcedLandscape?: boolean;
  onToggleLandscape?: () => void;
  animationsEnabled: boolean;
  sortPreset: HandSortPreset;
  onChangeSortPreset: (preset: HandSortPreset) => void;
  theme: TabletopTheme;
  onCycleTheme: () => void;
  bgmEnabled: boolean;
  bgmTrack: BgmTrack;
  bgmVolume: number;
  onChangeBgm: (patch: {
    bgmEnabled?: boolean;
    bgmTrack?: BgmTrack;
    bgmVolume?: number;
  }) => void;
  turnRemainingSec?: number | null;
  trickHoldSnapshot?: TrickHoldSnapshot | null;
  canDirectRedeal: boolean;
  onRedeal: () => void;
  onQueenHighRedeal?: () => void;
  onSurrender: () => void;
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

const SCORE_SUIT_MATRIX = [
  { key: 'SPADE', pfx: 'S', sym: '♠', label: '黑桃', isRed: false },
  { key: 'HEART', pfx: 'H', sym: '♥', label: '红桃', isRed: true },
  { key: 'CLUB', pfx: 'C', sym: '♣', label: '梅花', isRed: false },
  { key: 'DIAMOND', pfx: 'D', sym: '♦', label: '方块', isRed: true },
] as const;

const SUIT_SYMBOL_BY_ORDER: Record<number, string> = {
  4: '♠',
  3: '♥',
  2: '♣',
  1: '♦',
};

function getSuitGlyph(suit: Card['suit']): { sym: string; isRed: boolean } {
  if (suit === 'HEART') return { sym: '♥', isRed: true };
  if (suit === 'DIAMOND') return { sym: '♦', isRed: true };
  if (suit === 'CLUB') return { sym: '♣', isRed: false };
  return { sym: '♠', isRed: false };
}

function isTrickOvertakeAtSeq(eventLog: readonly PlayEvent[], seq: number): boolean {
  let seenPlayBefore = false;
  for (const e of eventLog) {
    if (e.seq >= seq) break;
    if (e.type === 'TRICK_END' || e.type === 'ROUND_START') {
      seenPlayBefore = false;
    } else if (e.type === 'PLAY') {
      seenPlayBefore = true;
    }
  }
  return seenPlayBefore;
}

export function GameTable({
  obs,
  seatMetas,
  isOfflineMode,
  isMobileLandscape = false,
  isForcedLandscape = false,
  onToggleLandscape,
  animationsEnabled,
  sortPreset,
  onChangeSortPreset,
  theme,
  onCycleTheme,
  bgmEnabled,
  bgmTrack,
  bgmVolume,
  onChangeBgm,
  turnRemainingSec,
  trickHoldSnapshot,
  canDirectRedeal,
  onRedeal,
  onQueenHighRedeal,
  onSurrender,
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
  const [showMusicMenu, setShowMusicMenu] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    'SURRENDER' | 'REDEAL' | null
  >(null);
  const [activeBgmMeta, setActiveBgmMeta] = useState(() =>
    SoundEngine.getActiveTrackMeta(),
  );
  const [fxLabel, setFxLabel] = useState<string | null>(null);
  const [activeVfx, setActiveVfx] = useState<ActiveVfx | null>(null);
  const [shakeClass, setShakeClass] = useState<'shake-heavy' | 'shake-medium' | null>(null);
  const [errorTip, setErrorTip] = useState<string | null>(null);

  const lastProcessedSeqRef = useRef<number>(0);
  const lastRoundIdRef = useRef<string>(obs.roundId);
  const vfxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setActiveBgmMeta(SoundEngine.getActiveTrackMeta());
    return SoundEngine.subscribeBgmChange(() => {
      setActiveBgmMeta(SoundEngine.getActiveTrackMeta());
    });
  }, [bgmEnabled, bgmTrack]);

  const selfSeat = obs.viewerSeat;
  const rightSeat = ((selfSeat + 1) % 4) as SeatIndex;
  const topSeat = ((selfSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((selfSeat + 3) % 4) as SeatIndex;

  useEffect(() => {
    setSelectedIds(new Set());
    setHintIndex(0);
    setErrorTip(null);
  }, [obs.viewerHand.length, obs.currentTrick.trickNumber, obs.phase, obs.roundId]);

  useEffect(() => {
    if (lastRoundIdRef.current !== obs.roundId) {
      lastRoundIdRef.current = obs.roundId;
      lastProcessedSeqRef.current = 0;
      setActiveVfx(null);
      setShakeClass(null);
      setFxLabel(null);
    }

    const newEvents = obs.eventLog.filter(
      (ev) => ev.seq > lastProcessedSeqRef.current,
    );
    if (newEvents.length === 0) return;
    lastProcessedSeqRef.current = newEvents[newEvents.length - 1].seq;

    const triggerVfx = (vfx: Omit<ActiveVfx, 'id'>, durationMs: number, shake?: 'shake-heavy' | 'shake-medium') => {
      if (!animationsEnabled) return;
      if (vfxTimerRef.current) clearTimeout(vfxTimerRef.current);
      setActiveVfx({ ...vfx, id: Date.now() + Math.random() });
      vfxTimerRef.current = setTimeout(() => setActiveVfx(null), durationMs);
      if (shake) {
        if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
        setShakeClass(null);
        requestAnimationFrame(() => {
          setShakeClass(shake);
        });
        shakeTimerRef.current = setTimeout(() => setShakeClass(null), shake === 'shake-heavy' ? 460 : 300);
      }
    };

    for (const ev of newEvents) {
      if (ev.type === 'DECLARE' && ev.declared) {
        SoundEngine.playDeclare();
        triggerVfx(
          {
            kind: 'DECLARE',
            title: '宣 战 · 一 打 三',
            subtitle: `${seatMetas[ev.seat].nickname} 亮剑独挑三家（净胜积分 ×2）`,
          },
          1450,
          'shake-heavy',
        );
      } else if (ev.type === 'PLAY') {
        const t = ev.combo.type;
        const actorName = seatMetas[ev.seat].nickname;
        const isOvertake = isTrickOvertakeAtSeq(obs.eventLog, ev.seq);

        if (t === 'JOKER_BOMB') {
          SoundEngine.playJokerBomb();
          triggerVfx(
            {
              kind: 'JOKER_BOMB',
              title: '双 王 炸',
              subtitle: `${actorName} 祭出大小王霸屏绝杀！`,
            },
            1580,
            'shake-heavy',
          );
        } else if (t === 'BOMB_2222') {
          SoundEngine.playBomb(true);
          triggerVfx(
            {
              kind: 'BOMB_2222',
              title: '四 2 炸 弹',
              subtitle: `${actorName} 怒炸四个 2！`,
            },
            1280,
            'shake-heavy',
          );
        } else if (t === 'BOMB_4') {
          SoundEngine.playBomb(false);
          triggerVfx(
            {
              kind: 'BOMB_4',
              title: '炸 弹 !',
              subtitle: `${actorName} 打出 ${formatComboName(ev.combo)}`,
            },
            1220,
            'shake-medium',
          );
        } else if (t === 'REAL_50K') {
          SoundEngine.play50K(true);
          triggerVfx(
            {
              kind: 'REAL_50K',
              title: formatComboName(ev.combo),
              subtitle: `${actorName} 同花五十K压阵！`,
              suitSymbol: ev.combo.suitOrder
                ? SUIT_SYMBOL_BY_ORDER[ev.combo.suitOrder]
                : undefined,
            },
            1200,
          );
        } else if (t === 'FAKE_50K') {
          SoundEngine.play50K(false);
          triggerVfx(
            {
              kind: 'FAKE_50K',
              title: '假 五 十 K',
              subtitle: `${actorName} 出牌假五十K`,
            },
            1150,
          );
        } else {
          SoundEngine.playCard(ev.combo.cards.length);
          SoundEngine.playComboVoice(t, isOvertake, ev.combo.mainRank);
        }
      } else if (ev.type === 'PASS') {
        SoundEngine.playPass();
      } else if (ev.type === 'TRICK_END' && ev.pointsWon > 0) {
        SoundEngine.playScore();
      } else if (ev.type === 'SURRENDER') {
        SoundEngine.playPass();
        if (animationsEnabled) {
          setFxLabel(`${seatMetas[ev.seat].nickname} 选择认输`);
          if (fxTimerRef.current) clearTimeout(fxTimerRef.current);
          fxTimerRef.current = setTimeout(() => setFxLabel(null), 1150);
        }
      }
    }
  }, [obs.roundId, obs.eventLog, animationsEnabled, seatMetas]);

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
      canPlaySingleThreeAsBomb: obs.viewerCanPlaySplitThreeBomb,
      mustIncludeCardId: obs.mustIncludeSpade3 ? 'S3' : undefined,
      config: obs.config,
    });
  }, [
    isMyPlayTurn,
    obs.viewerHand,
    obs.currentTrick.winningCombo,
    obs.viewerCanPlayFourTwosBomb,
    obs.viewerCanPlaySplitThreeBomb,
    obs.mustIncludeSpade3,
    obs.config,
  ]);

  const selectedComboValid = useMemo(() => {
    if (selectedIds.size === 0) return false;
    if (obs.mustIncludeSpade3 && !selectedIds.has('S3')) return false;
    const cards = obs.viewerHand.filter((c) => selectedIds.has(c.id));
    const combo = evaluateCombo(cards, obs.config, {
      isLastPlay: cards.length === obs.viewerHand.length,
      singleThreeAsFourBomb: obs.viewerCanPlaySplitThreeBomb,
    });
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
    obs.viewerCanPlaySplitThreeBomb,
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

  const appearedScoreIds = useMemo(
    () => new Set(obs.playedScoreCards.map((e) => e.card.id)),
    [obs.playedScoreCards],
  );

  const capturedScoreCardsBySeat = useMemo(() => {
    const bySeat: [Card[], Card[], Card[], Card[]] = [[], [], [], []];
    for (const entry of obs.playedScoreCards) {
      if (entry.capturedBy !== null) {
        bySeat[entry.capturedBy].push(entry.card);
      }
    }
    return bySeat;
  }, [obs.playedScoreCards]);

  const appearedPoints = useMemo(
    () => obs.playedScoreCards.reduce((acc, e) => acc + e.card.points, 0),
    [obs.playedScoreCards],
  );

  const renderMiniScoreChips = (cards: readonly Card[]) => {
    if (cards.length === 0) return null;
    return (
      <div
        className="seat-score-cards"
        onClick={() => setShowScoreTracker(true)}
        title="点击查看全桌得分与花色详情"
      >
        {cards.map((c) => {
          const g = getSuitGlyph(c.suit);
          return (
            <span
              key={c.id}
              className={`seat-score-chip ${g.isRed ? 'red' : 'black'}`}
            >
              {g.sym}
              {c.rank}
            </span>
          );
        })}
      </div>
    );
  };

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
            latestPlay.combo && (() => {
              const cardCount = latestPlay.combo.cards.length;
              const density =
                cardCount <= 2
                  ? 'loose'
                  : cardCount <= 4
                    ? 'medium'
                    : cardCount <= 6
                      ? 'tight'
                      : 'ultra';
              return (
                <div className="trick-slot-content">
                  <div className="trick-cards-fan" data-density={density}>
                    {latestPlay.combo.cards.map((c) => (
                      <PlayingCard key={c.id} card={c} size="table" />
                    ))}
                  </div>
                  <span
                    className="trick-slot-label"
                    style={{
                      color: isWinning
                        ? 'var(--accent-amber-bright)'
                        : 'var(--text-secondary)',
                    }}
                  >
                    {seatMetas[seat].nickname} · {formatComboName(latestPlay.combo)}
                  </span>
                </div>
              );
            })()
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
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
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
          <button
            type="button"
            className={`seat-score-pill ${p.capturedPoints > 0 ? 'has-points' : ''}`}
            onClick={() => setShowScoreTracker(true)}
            title="点击查看全桌得分与得分牌详情"
          >
            {p.capturedPoints}分
          </button>
        </div>

        {renderMiniScoreChips(capturedScoreCardsBySeat[seat])}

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
    <div
      className={`table-root ${isMobileLandscape ? 'is-landscape-mobile' : ''} ${shakeClass ?? ''}`}
      data-theme={theme}
    >
      <div className="theme-layer" />

      <header className="table-topbar">
        <div className="table-topbar-left">
          <button
            className="btn btn-ghost btn-sm topbar-compact-btn"
            onClick={onExit}
            title="退出对局"
          >
            <LogOut size={14} />
          </button>
          <span className="pill" style={{ padding: '3px 7px', fontSize: 11 }}>
            第{obs.roundNumber}局
          </span>
          <button
            className="btn btn-ghost btn-sm topbar-compact-btn"
            onClick={() => {
              if (
                canDirectRedeal &&
                obs.phase === 'PLAYING' &&
                obs.eventLog.length > 2
              ) {
                setConfirmAction('REDEAL');
              } else {
                onRedeal();
              }
            }}
            title={canDirectRedeal ? '重新发牌' : '请求房主重发'}
          >
            <RefreshCw size={13} />
            <span>重发</span>
          </button>
          {obs.phase !== 'FINISHED' && !obs.players[selfSeat].finishPlace && (
            <button
              className="btn btn-ghost btn-sm topbar-compact-btn"
              style={{ color: '#fca5a5' }}
              onClick={() => setConfirmAction('SURRENDER')}
              title="认输并结束本局"
            >
              <Flag size={13} />
              <span>认输</span>
            </button>
          )}
        </div>

        <div className="table-topbar-center">
          <span className={`pill ${identityPill.cls}`} style={{ padding: '3px 7px', fontSize: 11 }}>
            {identityPill.revealed ? <Eye size={11} /> : <EyeOff size={11} />}
            {identityPill.text}
          </span>
          {turnRemainingSec != null && obs.phase !== 'FINISHED' && (
            <span className="pill" style={{ padding: '3px 6px', fontSize: 11 }}>
              {turnRemainingSec}s
            </span>
          )}
        </div>

        <div className="table-topbar-right">
          {onToggleLandscape && (
            <button
              className={`btn btn-sm topbar-compact-btn ${isMobileLandscape ? 'btn-primary' : 'btn-ghost'}`}
              onClick={onToggleLandscape}
              title={isMobileLandscape ? '退出横屏' : '切换横屏模式'}
            >
              <RotateCw size={14} />
              <span className="topbar-landscape-text">
                {isMobileLandscape ? '竖屏' : '横屏'}
              </span>
            </button>
          )}
          <button
            className={`btn btn-sm topbar-compact-btn ${showMusicMenu ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setShowMusicMenu((v) => !v)}
            title={`背景音乐：${bgmEnabled ? activeBgmMeta.label : '已静音'}`}
          >
            {bgmEnabled ? <Music size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            className="btn btn-ghost btn-sm topbar-compact-btn"
            onClick={() => setShowRoundHistory(true)}
            title="逐轮出牌记录"
          >
            <History size={14} />
          </button>
          <button
            className="btn btn-ghost btn-sm topbar-compact-btn"
            onClick={onCycleTheme}
            title={`切换桌面主题（当前：${THEME_NAMES[theme]}）`}
          >
            <Palette size={14} />
          </button>
          <button
            className="btn btn-ghost btn-sm topbar-compact-btn"
            onClick={() => setShowSpeculation((v) => !v)}
            title="阵营推理参考"
          >
            <HelpCircle size={14} />
          </button>
          <button
            className="btn btn-ghost btn-sm topbar-compact-btn"
            onClick={onOpenRules}
            title="游戏规则"
          >
            <BookOpen size={14} />
          </button>
          <button
            className="btn btn-ghost btn-sm topbar-compact-btn"
            onClick={onOpenSettings}
            title="设置"
          >
            <Settings size={14} />
          </button>
        </div>
      </header>

      <main className="table-arena">
        <div className="seat-top">{renderSeatBadge(topSeat, '对家')}</div>
        <div className="seat-left">{renderSeatBadge(leftSeat, '左家 · 上家')}</div>
        <div className="seat-right">{renderSeatBadge(rightSeat, '右家 · 下家')}</div>

        <section className="table-center">
          <div className="table-oval">
            <div className="table-oval-header">
              <div
                className="table-score-strip"
                onClick={() => setShowScoreTracker(true)}
                title="点击查看 5/10/K 分牌与各家收分详情"
                role="button"
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: 'var(--accent-amber-bright)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  已出分牌 {appearedPoints}/100
                </span>
                {SCORE_SUIT_MATRIX.map((suit) => (
                  <span key={suit.key} className="score-suit-group">
                    <span
                      className={
                        suit.isRed
                          ? 'score-suit-card red appeared'
                          : 'score-suit-card black appeared'
                      }
                      style={{ background: 'none', boxShadow: 'none' }}
                    >
                      {suit.sym}
                    </span>
                    {(['5', '10', 'K'] as const).map((rank) => {
                      const seen = appearedScoreIds.has(`${suit.pfx}${rank}`);
                      return (
                        <span
                          key={rank}
                          className={`score-suit-card ${suit.isRed ? 'red' : 'black'} ${seen ? 'appeared' : ''}`}
                        >
                          {rank}
                        </span>
                      );
                    })}
                  </span>
                ))}
                <span
                  style={{
                    fontSize: 10,
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  明细 ›
                </span>
              </div>

              <div
                className="table-trick-meta"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: 'var(--text-secondary)',
                }}
              >
                <span>第 {displayedTrick.trickNumber} 轮</span>
                <span>·</span>
                <span style={{ color: 'var(--accent-amber-bright)', fontWeight: 700 }}>
                  桌面待收 {displayedTrick.tablePoints} 分
                </span>
              </div>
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
          <div className="seat-bottom-bar">
            <div className="self-status-strip">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <PlayerAvatar seat={selfSeat} isAi={false} size={24} />
                <span style={{ fontWeight: 700 }}>{seatMetas[selfSeat].nickname}</span>
                <span className="pill" style={{ padding: '2px 7px', fontSize: 11 }}>
                  {obs.viewerHand.length} 张
                </span>
                <button
                  type="button"
                  className="pill pill-amber"
                  style={{ padding: '2px 7px', fontSize: 11, cursor: 'pointer' }}
                  onClick={() => setShowScoreTracker(true)}
                  title="点击查看全桌各家得分明细"
                >
                  已抓 {obs.players[selfSeat].capturedPoints} 分
                </button>
                {renderMiniScoreChips(capturedScoreCardsBySeat[selfSeat])}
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
                {obs.viewerCanPlaySplitThreeBomb && (
                <span className="pill pill-crimson" style={{ padding: '2px 6px', fontSize: 10 }}>
                  剩3可炸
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
                <span className="pill pill-amber turn-badge-pill" style={{ padding: '2px 8px', fontSize: 11 }}>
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
                {obs.viewerCanDeclareQueenHighRedeal && onQueenHighRedeal && (
                  <button
                    className="btn btn-danger"
                    onClick={onQueenHighRedeal}
                    title="手牌无K/A/2/大小王且无炸弹，可单方面和牌重发"
                  >
                    <RefreshCw size={14} />
                    Q大不打 · 和牌重发
                  </button>
                )}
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
                {obs.viewerCanDeclareQueenHighRedeal && onQueenHighRedeal && (
                  <button
                    className="btn btn-danger"
                    onClick={onQueenHighRedeal}
                    title="手牌无K/A/2/大小王且无炸弹，可单方面和牌重发"
                  >
                    <RefreshCw size={14} />
                    Q大不打
                  </button>
                )}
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
          </div>

          <HandFan
            roundId={obs.roundId}
            hand={obs.viewerHand}
            selectedIds={selectedIds}
            onChangeSelection={setSelectedIds}
            sortPreset={sortPreset}
            onChangeSortPreset={onChangeSortPreset}
            winningCombo={obs.currentTrick.winningCombo}
            canPlayFourTwosBomb={obs.viewerCanPlayFourTwosBomb}
            canPlaySplitThreeBomb={obs.viewerCanPlaySplitThreeBomb}
            mustIncludeSpade3={obs.mustIncludeSpade3}
            enableSplit50KHint={isOfflineMode}
            isMobileLandscape={isMobileLandscape}
            isForcedLandscape={isForcedLandscape}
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

      <TableVfxOverlay activeVfx={animationsEnabled ? activeVfx : null} />

      {showMusicMenu && (
        <div
          className="modal-backdrop"
          style={{ background: 'rgba(6, 10, 18, 0.45)' }}
          onClick={() => setShowMusicMenu(false)}
        >
          <div
            className="panel"
            style={{
              position: 'fixed',
              top: 'calc(54px + var(--safe-top))',
              right: 'calc(10px + var(--safe-right))',
              width: 'min(320px, calc(100% - 20px))',
              background: 'rgba(14, 19, 29, 0.97)',
              borderColor: 'var(--border-amber)',
              display: 'grid',
              gap: 10,
              zIndex: 60,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  牌桌背景音乐
                </div>
                <div style={{ fontSize: 11, color: 'var(--accent-amber-bright)' }}>
                  {bgmEnabled
                    ? `正在播放：${activeBgmMeta.label} · ${activeBgmMeta.mood}`
                    : '音乐已暂停'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="btn btn-secondary btn-xs"
                  onClick={() => {
                    const nextId = SoundEngine.nextTrack();
                    if (!bgmEnabled) {
                      onChangeBgm({
                        bgmEnabled: true,
                        bgmTrack: bgmTrack === 'playlist' ? 'playlist' : nextId,
                      });
                    } else if (bgmTrack !== 'playlist') {
                      onChangeBgm({ bgmTrack: nextId });
                    }
                  }}
                  title="切换下一首"
                >
                  <SkipForward size={13} />
                  下一首
                </button>
                <button
                  className={`btn btn-xs ${bgmEnabled ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => onChangeBgm({ bgmEnabled: !bgmEnabled })}
                >
                  {bgmEnabled ? '关闭' : '开启'}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                className={`btn btn-xs ${bgmTrack === 'playlist' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() =>
                  onChangeBgm({ bgmEnabled: true, bgmTrack: 'playlist' })
                }
              >
                <ListMusic size={13} />
                全部轮播（6 首曲目自动切换）
              </button>
              {BGM_CATALOG.map((track) => (
                <button
                  key={track.id}
                  className={`btn btn-xs ${
                    bgmTrack === track.id ? 'btn-primary' : 'btn-secondary'
                  }`}
                  style={{ flex: '1 1 46%' }}
                  onClick={() =>
                    onChangeBgm({ bgmEnabled: true, bgmTrack: track.id })
                  }
                >
                  {track.label}
                </button>
              ))}
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11,
                color: 'var(--text-secondary)',
              }}
            >
              <span>音量</span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.05}
                value={bgmVolume}
                onChange={(e) =>
                  onChangeBgm({ bgmVolume: Number(e.target.value) })
                }
                style={{ flex: 1 }}
              />
            </label>
          </div>
        </div>
      )}

      {confirmAction && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 360 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: 17 }}>
              {confirmAction === 'SURRENDER' ? '确认认输结束本局？' : '确认重新发牌？'}
            </h3>
            <p
              style={{
                margin: '0 0 16px',
                fontSize: 13,
                color: 'var(--text-secondary)',
                lineHeight: 1.55,
              }}
            >
              {confirmAction === 'SURRENDER'
                ? '认输后本局将立即结算：桌面及未出分牌全归对方，且我方需向对方上供 20 分（主动宣战局净胜分仍×2）。'
                : '当前对局尚未结束，重新发牌将作废本局进度并重新开始。'}
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setConfirmAction(null)}
              >
                取消
              </button>
              <button
                className="btn btn-primary"
                style={{
                  flex: 1,
                  background:
                    confirmAction === 'SURRENDER'
                      ? 'linear-gradient(135deg, #c23b3b, #962828)'
                      : undefined,
                }}
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action === 'SURRENDER') {
                    onSurrender();
                  } else {
                    onRedeal();
                  }
                }}
              >
                {confirmAction === 'SURRENDER' ? '确认认输' : '确认重发'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
