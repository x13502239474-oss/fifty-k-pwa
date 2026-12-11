import { useEffect, useMemo, useRef, useState } from 'react';
import {
  canBeat,
  evaluateCombo,
  getSuitOrder,
  sortCardsByRank,
  sortCardsBySuit,
  type Card,
  type Combo,
  type RuleConfig,
} from '@fifty-k/engine';
import { ArrowLeft, ArrowRight, ArrowUpDown, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { SoundEngine } from '../audio/SoundEngine.js';
import { formatComboName } from '../services/comboLabel.js';
import type { HandSortPreset } from '../storage/localStore.js';
import { PlayingCard } from './PlayingCard.js';

interface HandFanProps {
  hand: Card[];
  selectedIds: Set<string>;
  onChangeSelection: (next: Set<string>) => void;
  sortPreset: HandSortPreset;
  onChangeSortPreset: (preset: HandSortPreset) => void;
  winningCombo: Combo | null;
  canPlayFourTwosBomb: boolean;
  mustIncludeSpade3: boolean;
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
  hand,
  selectedIds,
  onChangeSelection,
  sortPreset,
  onChangeSortPreset,
  winningCombo,
  canPlayFourTwosBomb,
  mustIncludeSpade3,
  config,
}: HandFanProps) {
  const [viewportWidth, setViewportWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 390,
  );
  const [customOrderIds, setCustomOrderIds] = useState<string[]>(() =>
    sortHandByPreset(hand, sortPreset).map((c) => c.id),
  );
  const lastPresetRef = useRef<HandSortPreset>(sortPreset);
  const dragModeRef = useRef<'SELECT' | 'DESELECT' | null>(null);
  const touchedDuringDragRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Re-sync customOrderIds when hand membership changes or preset changes
  useEffect(() => {
    const handIds = new Set(hand.map((c) => c.id));
    if (lastPresetRef.current !== sortPreset) {
      lastPresetRef.current = sortPreset;
      setCustomOrderIds(sortHandByPreset(hand, sortPreset).map((c) => c.id));
      return;
    }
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
  }, [hand, sortPreset]);

  useEffect(() => {
    const endDrag = () => {
      dragModeRef.current = null;
      touchedDuringDragRef.current.clear();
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
    const combo = evaluateCombo(selectedCards, config);
    if (!combo) {
      return {
        valid: false,
        label: `已选 ${selectedCards.length} 张 · 非合法牌型`,
      };
    }
    if (combo.type === 'BOMB_2222' && !canPlayFourTwosBomb) {
      return { valid: false, label: '四2炸弹需双王且主动宣战' };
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
    winningCombo,
    mustIncludeSpade3,
  ]);

  const moveSelectedCards = (direction: 'LEFT_STEP' | 'RIGHT_STEP' | 'FAR_LEFT' | 'FAR_RIGHT') => {
    if (selectedIds.size === 0) return;
    SoundEngine.playTap();
    setCustomOrderIds((prev) => {
      const arr = [...prev];
      if (direction === 'FAR_LEFT') {
        const sel = arr.filter((id) => selectedIds.has(id));
        const rest = arr.filter((id) => !selectedIds.has(id));
        return [...sel, ...rest];
      }
      if (direction === 'FAR_RIGHT') {
        const sel = arr.filter((id) => selectedIds.has(id));
        const rest = arr.filter((id) => !selectedIds.has(id));
        return [...rest, ...sel];
      }
      if (direction === 'LEFT_STEP') {
        for (let i = 1; i < arr.length; i++) {
          if (selectedIds.has(arr[i]) && !selectedIds.has(arr[i - 1])) {
            const tmp = arr[i - 1];
            arr[i - 1] = arr[i];
            arr[i] = tmp;
          }
        }
        return arr;
      }
      // RIGHT_STEP
      for (let i = arr.length - 2; i >= 0; i--) {
        if (selectedIds.has(arr[i]) && !selectedIds.has(arr[i + 1])) {
          const tmp = arr[i + 1];
          arr[i + 1] = arr[i];
          arr[i] = tmp;
        }
      }
      return arr;
    });
  };

  const cycleSortPreset = () => {
    const idx = SORT_ORDER.indexOf(sortPreset);
    const next = SORT_ORDER[(idx + 1) % SORT_ORDER.length];
    SoundEngine.playTap();
    onChangeSortPreset(next);
    setCustomOrderIds(sortHandByPreset(hand, next).map((c) => c.id));
  };

  const isDesktop = viewportWidth >= 900;
  const cardWidth = isDesktop ? 72 : 58;
  const availWidth = Math.min(viewportWidth - 20, isDesktop ? 860 : 460);

  const useTwoRows = !isDesktop && viewportWidth < 380 && orderedHand.length >= 11;
  const rows = useTwoRows
    ? [
        orderedHand.slice(0, Math.ceil(orderedHand.length / 2)),
        orderedHand.slice(Math.ceil(orderedHand.length / 2)),
      ]
    : [orderedHand];

  const computeMarginLeft = (rowLen: number, idx: number) => {
    if (idx === 0) return 0;
    const maxStep = isDesktop ? 44 : 31;
    const needed =
      rowLen > 1 ? Math.floor((availWidth - cardWidth) / (rowLen - 1)) : maxStep;
    const step = Math.max(20, Math.min(maxStep, needed));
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
    if (!dragModeRef.current) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = el?.closest('[data-card-id]') as HTMLElement | null;
    const cid = cardEl?.dataset.cardId;
    if (cid) {
      applyTouchToCard(cid, dragModeRef.current);
    }
  };

  return (
    <div className="hand-fan-wrap" onPointerMove={handlePointerMove}>
      {/* Combo Recognition + Manual Insert & Sort Strip */}
      <div className="hand-tools-row">
        <div style={{ minHeight: 24, display: 'flex', alignItems: 'center' }}>
          {selectionStatus && (
            <div
              className={`pill ${
                selectionStatus.valid ? 'pill-emerald' : 'pill-crimson'
              }`}
            >
              {selectionStatus.label}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {selectedIds.size > 0 && (
            <>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveSelectedCards('FAR_LEFT')}
                title="插到最左"
              >
                <ChevronsLeft size={13} />
              </button>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveSelectedCards('LEFT_STEP')}
                title="左移一格"
              >
                <ArrowLeft size={13} />
              </button>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveSelectedCards('RIGHT_STEP')}
                title="右移一格"
              >
                <ArrowRight size={13} />
              </button>
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => moveSelectedCards('FAR_RIGHT')}
                title="插到最右"
              >
                <ChevronsRight size={13} />
              </button>
            </>
          )}
          <button
            className="btn btn-secondary btn-xs"
            onClick={cycleSortPreset}
            title="切换理牌顺序"
          >
            <ArrowUpDown size={12} />
            {SORT_LABELS[sortPreset]}
          </button>
        </div>
      </div>

      {rows.map((rowCards, rIdx) => (
        <div key={rIdx} className="hand-fan-row">
          {rowCards.map((card, cIdx) => {
            const isSelected = selectedIds.has(card.id);
            const s3Highlight = mustIncludeSpade3 && card.id === 'S3';
            return (
              <PlayingCard
                key={card.id}
                card={card}
                selected={isSelected}
                highlightGlow={s3Highlight}
                size="hand"
                style={{
                  marginLeft: computeMarginLeft(rowCards.length, cIdx),
                  zIndex: cIdx + (isSelected ? 30 : 1),
                }}
                onPointerDown={(e) => {
                  e.preventDefault();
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
