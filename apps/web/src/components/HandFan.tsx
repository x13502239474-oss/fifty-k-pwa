import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  MoveHorizontal,
} from 'lucide-react';
import {
  canBeat,
  evaluateCombo,
  formatCardLabel,
  getSuitOrder,
  sortCardsByRank,
  sortCardsBySuit,
  type Card,
  type Combo,
  type RuleConfig,
} from '@fifty-k/engine';
import { SoundEngine } from '../audio/SoundEngine.js';
import { formatComboName } from '../services/comboLabel.js';
import type { HandSortPreset } from '../storage/localStore.js';
import { PlayingCard } from './PlayingCard.js';

interface HandFanProps {
  roundId: string;
  hand: Card[];
  selectedIds: Set<string>;
  onChangeSelection: (next: Set<string>) => void;
  sortPreset: HandSortPreset;
  onChangeSortPreset: (preset: HandSortPreset) => void;
  winningCombo: Combo | null;
  canPlayFourTwosBomb: boolean;
  canPlaySplitThreeBomb?: boolean;
  mustIncludeSpade3: boolean;
  enableSplit50KHint?: boolean;
  isMobileLandscape?: boolean;
  isForcedLandscape?: boolean;
  config: RuleConfig;
}

function sortHandByPreset(hand: readonly Card[], preset: HandSortPreset): Card[] {
  if (preset === 'RANK_DESC') return sortCardsByRank(hand);
  if (preset === 'RANK_ASC') return sortCardsByRank(hand).reverse();
  if (preset === 'SUIT_DESC') return sortCardsBySuit(hand);

  // COMBO_GROUP: Jokers -> 4-bombs -> 50K potential -> Triples -> Pairs -> Singles
  const counts = new Map<number, number>();
  for (const c of hand) {
    counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
  }
  const groupWeight = (c: Card): number => {
    if (c.rank === 'BJ' || c.rank === 'SJ') return 50;
    const cnt = counts.get(c.rankValue) ?? 1;
    if (cnt === 4) return 40;
    if (cnt === 3) return 30;
    if (cnt === 2) return 20;
    return 10;
  };
  return [...hand].sort((a, b) => {
    const wa = groupWeight(a);
    const wb = groupWeight(b);
    if (wb !== wa) return wb - wa;
    if (b.rankValue !== a.rankValue) return b.rankValue - a.rankValue;
    return getSuitOrder(b.suit) - getSuitOrder(a.suit);
  });
}

function countIntactReal50KSuits(cards: readonly Card[]): Array<Card['suit']> {
  const suits: Array<Card['suit']> = ['SPADE', 'HEART', 'CLUB', 'DIAMOND'];
  const intact: Array<Card['suit']> = [];
  for (const suit of suits) {
    const has5 = cards.some((c) => c.suit === suit && c.rank === '5');
    const has10 = cards.some((c) => c.suit === suit && c.rank === '10');
    const hasK = cards.some((c) => c.suit === suit && c.rank === 'K');
    if (has5 && has10 && hasK) intact.push(suit);
  }
  return intact;
}

function countPossible50K(cards: readonly Card[]): number {
  const c5 = cards.filter((c) => c.rank === '5').length;
  const c10 = cards.filter((c) => c.rank === '10').length;
  const cK = cards.filter((c) => c.rank === 'K').length;
  return Math.min(c5, c10, cK);
}

const SUIT_CN: Record<string, string> = {
  SPADE: '黑桃',
  HEART: '红桃',
  CLUB: '梅花',
  DIAMOND: '方块',
};

const SORT_LABELS: Record<HandSortPreset, string> = {
  RANK_DESC: '大→小',
  RANK_ASC: '小→大',
  SUIT_DESC: '按花色',
  COMBO_GROUP: '牌型归拢',
};

const SORT_ORDER: HandSortPreset[] = [
  'RANK_DESC',
  'RANK_ASC',
  'SUIT_DESC',
  'COMBO_GROUP',
];

export function HandFan({
  roundId,
  hand,
  selectedIds,
  onChangeSelection,
  sortPreset,
  onChangeSortPreset,
  winningCombo,
  canPlayFourTwosBomb,
  canPlaySplitThreeBomb = false,
  mustIncludeSpade3,
  enableSplit50KHint = false,
  isMobileLandscape = false,
  isForcedLandscape = false,
  config,
}: HandFanProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [viewportDims, setViewportDims] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
    containerW: 0,
  }));
  const [customOrderIds, setCustomOrderIds] = useState<string[]>(() =>
    sortHandByPreset(hand, sortPreset).map((c) => c.id),
  );
  const [reorderMode, setReorderMode] = useState(false);
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [pickedCardId, setPickedCardId] = useState<string | null>(null);

  const lastRoundIdRef = useRef<string>(roundId);
  const lastPresetRef = useRef<HandSortPreset>(sortPreset);
  const dragModeRef = useRef<'SELECT' | 'DESELECT' | null>(null);
  const touchedDuringDragRef = useRef<Set<string>>(new Set());
  const dragMovedRef = useRef(false);
  const reorderStateRef = useRef({
    reorderMode: false,
    draggingCardId: null as string | null,
    pickedCardId: null as string | null,
  });
  reorderStateRef.current = { reorderMode, draggingCardId, pickedCardId };

  useEffect(() => {
    const syncDims = () =>
      setViewportDims((prev) => ({
        w: window.innerWidth,
        h: window.innerHeight,
        containerW: wrapRef.current?.clientWidth || prev.containerW,
      }));
    syncDims();
    window.addEventListener('resize', syncDims);
    window.addEventListener('orientationchange', syncDims);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && wrapRef.current) {
      ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width ?? 0;
        if (w > 0) {
          setViewportDims((prev) =>
            Math.abs(prev.containerW - w) < 1 ? prev : { ...prev, containerW: w },
          );
        }
      });
      ro.observe(wrapRef.current);
    }

    return () => {
      window.removeEventListener('resize', syncDims);
      window.removeEventListener('orientationchange', syncDims);
      ro?.disconnect();
    };
  }, []);

  // Reset custom order ONLY on new round/redeal or explicit sort preset change; preserve user order on card plays
  useEffect(() => {
    const handIds = new Set(hand.map((c) => c.id));
    if (lastRoundIdRef.current !== roundId) {
      lastRoundIdRef.current = roundId;
      lastPresetRef.current = sortPreset;
      setReorderMode(false);
      setDraggingCardId(null);
      setPickedCardId(null);
      setCustomOrderIds(sortHandByPreset(hand, sortPreset).map((c) => c.id));
      return;
    }
    if (lastPresetRef.current !== sortPreset) {
      lastPresetRef.current = sortPreset;
      setReorderMode(false);
      setDraggingCardId(null);
      setPickedCardId(null);
      setCustomOrderIds(sortHandByPreset(hand, sortPreset).map((c) => c.id));
      return;
    }
    setPickedCardId((prev) => (prev && handIds.has(prev) ? prev : null));
    setCustomOrderIds((prev) => {
      const kept = prev.filter((id) => handIds.has(id));
      const keptSet = new Set(kept);
      const added = hand.filter((c) => !keptSet.has(c.id));
      if (kept.length === 0 && added.length > 0) {
        return sortHandByPreset(hand, sortPreset).map((c) => c.id);
      }
      if (added.length === 0 && kept.length === prev.length) {
        return prev;
      }
      return [
        ...kept,
        ...sortHandByPreset(added, sortPreset).map((c) => c.id),
      ];
    });
  }, [roundId, hand, sortPreset]);

  // Auto-exit reorder mode when cards are selected externally (e.g., via Hint button)
  useEffect(() => {
    if (selectedIds.size > 0 && reorderMode) {
      setReorderMode(false);
      setDraggingCardId(null);
      setPickedCardId(null);
    }
  }, [selectedIds.size, reorderMode]);

  const moveCardToIndex = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    setCustomOrderIds((prev) => {
      const fromIdx = prev.indexOf(fromId);
      const toIdx = prev.indexOf(toId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
      const arr = [...prev];
      arr.splice(fromIdx, 1);
      arr.splice(toIdx, 0, fromId);
      return arr;
    });
    SoundEngine.playTap();
  };

  useEffect(() => {
    const endDrag = () => {
      const { reorderMode: rm, draggingCardId: dId, pickedCardId: pId } =
        reorderStateRef.current;
      if (rm && dId) {
        if (!dragMovedRef.current) {
          if (pId === null) {
            setPickedCardId(dId);
            SoundEngine.playTap();
          } else if (pId === dId) {
            setPickedCardId(null);
            SoundEngine.playTap();
          } else {
            moveCardToIndex(pId, dId);
            setPickedCardId(null);
          }
        }
        setDraggingCardId(null);
      }
      dragModeRef.current = null;
      touchedDuringDragRef.current.clear();
      dragMovedRef.current = false;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, []);

  const orderedHand = useMemo(() => {
    const map = new Map(hand.map((c) => [c.id, c]));
    const result: Card[] = [];
    for (const id of customOrderIds) {
      const c = map.get(id);
      if (c) result.push(c);
    }
    for (const c of hand) {
      if (!customOrderIds.includes(c.id)) result.push(c);
    }
    return result;
  }, [hand, customOrderIds]);

  const selectedCards = useMemo(
    () => orderedHand.filter((c) => selectedIds.has(c.id)),
    [orderedHand, selectedIds],
  );

  const selectionStatus = useMemo(() => {
    if (selectedCards.length === 0) {
      return mustIncludeSpade3
        ? { valid: false, label: '首轮首手必须包含 ♠3' }
        : null;
    }
    if (mustIncludeSpade3 && !selectedCards.some((c) => c.id === 'S3')) {
      return { valid: false, label: '首手出牌必须包含黑桃3 (♠3)' };
    }
    const isLastPlay = selectedCards.length === hand.length;
    const combo = evaluateCombo(selectedCards, config, {
      isLastPlay,
      singleThreeAsFourBomb: canPlaySplitThreeBomb,
    });
    if (!combo) {
      if (
        config.allowBareTripleOnLastPlay &&
        selectedCards.length === 3 &&
        hand.length > 3 &&
        selectedCards[0].rankValue <= 14 &&
        selectedCards.every((c) => c.rankValue === selectedCards[0].rankValue)
      ) {
        return {
          valid: false,
          label: '三张仅最后一手可不带牌单走',
        };
      }
      return {
        valid: false,
        label: `已选 ${selectedCards.length} 张 · 非合法牌型`,
      };
    }
    if (combo.type === 'BOMB_2222' && !canPlayFourTwosBomb) {
      return { valid: false, label: '四2炸弹需本局有人宣战' };
    }
    if (winningCombo && !canBeat(combo, winningCombo)) {
      return {
        valid: false,
        label: `${formatComboName(combo)} · 无法压过桌面牌`,
      };
    }
    return { valid: true, label: formatComboName(combo) };
  }, [
    selectedCards,
    config,
    canPlayFourTwosBomb,
    canPlaySplitThreeBomb,
    winningCombo,
    mustIncludeSpade3,
  ]);

  const split50KWarning = useMemo(() => {
    if (!enableSplit50KHint || selectedCards.length === 0) return null;
    const combo = evaluateCombo(selectedCards, config);
    if (combo && (combo.type === 'REAL_50K' || combo.type === 'FAKE_50K')) {
      return null;
    }
    const remHand = hand.filter((c) => !selectedIds.has(c.id));
    const beforeReal = countIntactReal50KSuits(hand);
    const afterReal = new Set(countIntactReal50KSuits(remHand));
    const brokenSuit = beforeReal.find((s) => !afterReal.has(s));
    if (brokenSuit) {
      return `⚠️ 将拆散手中「${SUIT_CN[brokenSuit] ?? ''}真五十K」`;
    }
    if (countPossible50K(remHand) < countPossible50K(hand)) {
      return '⚠️ 将拆散手中「五十K」';
    }
    return null;
  }, [enableSplit50KHint, hand, selectedCards, selectedIds, config]);

  const moveTargetCards = (
    targets: Set<string>,
    direction: 'LEFT_STEP' | 'RIGHT_STEP' | 'FAR_LEFT' | 'FAR_RIGHT',
  ) => {
    if (targets.size === 0) return;
    SoundEngine.playTap();
    setCustomOrderIds((prev) => {
      const arr = [...prev];
      if (direction === 'FAR_LEFT') {
        const sel = arr.filter((id) => targets.has(id));
        const rest = arr.filter((id) => !targets.has(id));
        return [...sel, ...rest];
      }
      if (direction === 'FAR_RIGHT') {
        const sel = arr.filter((id) => targets.has(id));
        const rest = arr.filter((id) => !targets.has(id));
        return [...rest, ...sel];
      }
      if (direction === 'LEFT_STEP') {
        for (let i = 1; i < arr.length; i++) {
          if (targets.has(arr[i]) && !targets.has(arr[i - 1])) {
            const tmp = arr[i - 1];
            arr[i - 1] = arr[i];
            arr[i] = tmp;
          }
        }
        return arr;
      }
      // RIGHT_STEP
      for (let i = arr.length - 2; i >= 0; i--) {
        if (targets.has(arr[i]) && !targets.has(arr[i + 1])) {
          const tmp = arr[i + 1];
          arr[i + 1] = arr[i];
          arr[i] = tmp;
        }
      }
      return arr;
    });
  };

  const enterReorderMode = () => {
    SoundEngine.playTap();
    onChangeSelection(new Set());
    setPickedCardId(null);
    setDraggingCardId(null);
    setReorderMode(true);
  };

  const exitReorderMode = () => {
    SoundEngine.playTap();
    setReorderMode(false);
    setPickedCardId(null);
    setDraggingCardId(null);
  };

  const cycleSortPreset = () => {
    const idx = SORT_ORDER.indexOf(sortPreset);
    const next = SORT_ORDER[(idx + 1) % SORT_ORDER.length];
    SoundEngine.playTap();
    setReorderMode(false);
    setPickedCardId(null);
    setDraggingCardId(null);
    onChangeSortPreset(next);
    setCustomOrderIds(sortHandByPreset(hand, next).map((c) => c.id));
  };

  const effectiveWidth = isForcedLandscape ? viewportDims.h : viewportDims.w;
  const effectiveHeight = isForcedLandscape ? viewportDims.w : viewportDims.h;
  const safeContainerW =
    viewportDims.containerW > 0
      ? Math.min(viewportDims.containerW, effectiveWidth - 8)
      : effectiveWidth - 16;

  const isDesktop =
    !isMobileLandscape && effectiveWidth >= 900 && effectiveHeight > 540;
  const cardWidth = isDesktop
    ? 78
    : isMobileLandscape
      ? effectiveHeight <= 384
        ? 58
        : 64
      : effectiveWidth <= 400
        ? 60
        : 63;
  const availWidth = isDesktop
    ? Math.min(safeContainerW - 16, 1020)
    : isMobileLandscape
      ? Math.min(safeContainerW - 16, 860)
      : Math.min(safeContainerW - 12, 460);

  const rows = [orderedHand];

  const computeMarginLeft = (rowLen: number, idx: number) => {
    if (idx === 0) return 0;
    const maxStep = isDesktop ? 48 : isMobileLandscape ? 42 : 32;
    const minStep = isDesktop ? 26 : isMobileLandscape ? 22 : 18;
    const needed =
      rowLen > 1 ? Math.floor((availWidth - cardWidth) / (rowLen - 1)) : maxStep;
    const step = Math.max(minStep, Math.min(maxStep, needed));
    return -(cardWidth - step);
  };

  const applyTouchToCard = (cardId: string, mode: 'SELECT' | 'DESELECT') => {
    if (touchedDuringDragRef.current.has(cardId)) return;
    touchedDuringDragRef.current.add(cardId);
    const next = new Set(selectedIds);
    if (mode === 'SELECT') next.add(cardId);
    else next.delete(cardId);
    SoundEngine.playTap();
    onChangeSelection(next);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (reorderMode) {
      if (!draggingCardId) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const cardEl = el?.closest('[data-card-id]') as HTMLElement | null;
      const cid = cardEl?.dataset.cardId;
      if (cid && cid !== draggingCardId) {
        dragMovedRef.current = true;
        setPickedCardId(null);
        moveCardToIndex(draggingCardId, cid);
      }
      return;
    }

    if (!dragModeRef.current) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = el?.closest('[data-card-id]') as HTMLElement | null;
    const cid = cardEl?.dataset.cardId;
    if (cid) {
      applyTouchToCard(cid, dragModeRef.current);
    }
  };

  const pickedCard = pickedCardId
    ? orderedHand.find((c) => c.id === pickedCardId) ?? null
    : null;
  const activeShiftTargets: Set<string> = reorderMode
    ? pickedCardId
      ? new Set([pickedCardId])
      : new Set()
    : selectedIds;

  return (
    <div
      ref={wrapRef}
      className={`hand-fan-wrap ${reorderMode ? 'reorder-active' : ''}`}
      onPointerMove={handlePointerMove}
    >
      {/* Combo Recognition + Manual Drag/Insert & Sort Strip */}
      <div className="hand-tools-row" style={{ flexWrap: 'wrap' }}>
        <div
          style={{
            minHeight: 24,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            flexWrap: 'wrap',
          }}
        >
          {reorderMode ? (
            <div className="pill pill-amber" style={{ fontSize: 11 }}>
              {pickedCard
                ? `已拿起「${formatCardLabel(pickedCard)}」· 点目标牌插位或直接拖动`
                : '调序中：按住任意牌左右拖动，或点两张牌换位'}
            </div>
          ) : (
            <>
              {selectionStatus && (
                <div
                  className={`pill ${
                    selectionStatus.valid ? 'pill-emerald' : 'pill-crimson'
                  }`}
                >
                  {selectionStatus.label}
                </div>
              )}
              {split50KWarning && (
                <div className="pill pill-amber" style={{ fontSize: 11 }}>
                  {split50KWarning}
                </div>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {activeShiftTargets.size > 0 && (
            <>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveTargetCards(activeShiftTargets, 'FAR_LEFT')}
                title="插到最左"
              >
                最左
              </button>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveTargetCards(activeShiftTargets, 'LEFT_STEP')}
                title="左移一格"
              >
                ←左移
              </button>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveTargetCards(activeShiftTargets, 'RIGHT_STEP')}
                title="右移一格"
              >
                右移→
              </button>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveTargetCards(activeShiftTargets, 'FAR_RIGHT')}
                title="插到最右"
              >
                最右
              </button>
            </>
          )}
          <button
            className={`btn btn-xs ${reorderMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={reorderMode ? exitReorderMode : enterReorderMode}
            title="开启/关闭手动拖牌插位"
          >
            {reorderMode ? <Check size={12} /> : <MoveHorizontal size={12} />}
            {reorderMode ? '完成调序' : '手动调序'}
          </button>
          <button
            className="btn btn-secondary btn-xs"
            onClick={cycleSortPreset}
            title="切换预设理牌顺序"
          >
            <ArrowUpDown size={12} />
            {SORT_LABELS[sortPreset]}
          </button>
        </div>
      </div>

      {rows.map((rowCards, rIdx) => (
        <div key={rIdx} className="hand-fan-row">
          {rowCards.map((card, cIdx) => {
            const isSelected = !reorderMode && selectedIds.has(card.id);
            const isActiveReorder =
              reorderMode &&
              (draggingCardId === card.id || pickedCardId === card.id);
            const reorderingState = reorderMode
              ? isActiveReorder
                ? 'active'
                : 'idle'
              : null;
            const s3Highlight = mustIncludeSpade3 && card.id === 'S3';
            return (
              <PlayingCard
                key={card.id}
                card={card}
                selected={isSelected}
                highlightGlow={s3Highlight}
                reorderingState={reorderingState}
                size="hand"
                style={{
                  marginLeft: computeMarginLeft(rowCards.length, cIdx),
                  zIndex: cIdx + (isSelected || isActiveReorder ? 30 : 1),
                }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  if (reorderMode) {
                    dragMovedRef.current = false;
                    setDraggingCardId(card.id);
                    return;
                  }
                  const mode = isSelected ? 'DESELECT' : 'SELECT';
                  dragModeRef.current = mode;
                  touchedDuringDragRef.current.clear();
                  applyTouchToCard(card.id, mode);
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
