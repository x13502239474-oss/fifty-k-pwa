import { useEffect, useMemo, useRef, useState } from 'react';
import {
  canBeat,
  evaluateCombo,
  sortCardsByRank,
  sortCardsBySuit,
  type Card,
  type Combo,
  type RuleConfig,
} from '@fifty-k/engine';
import { SoundEngine } from '../audio/SoundEngine.js';
import { formatComboName } from '../services/comboLabel.js';
import { PlayingCard } from './PlayingCard.js';

interface HandFanProps {
  hand: Card[];
  selectedIds: Set<string>;
  onChangeSelection: (next: Set<string>) => void;
  sortMode: 'RANK' | 'SUIT';
  winningCombo: Combo | null;
  canPlayFourTwosBomb: boolean;
  config: RuleConfig;
}

export function HandFan({
  hand,
  selectedIds,
  onChangeSelection,
  sortMode,
  winningCombo,
  canPlayFourTwosBomb,
  config,
}: HandFanProps) {
  const [viewportWidth, setViewportWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 390,
  );
  const dragModeRef = useRef<'SELECT' | 'DESELECT' | null>(null);
  const touchedDuringDragRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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

  const sortedHand = useMemo(
    () => (sortMode === 'RANK' ? sortCardsByRank(hand) : sortCardsBySuit(hand)),
    [hand, sortMode],
  );

  const selectedCards = useMemo(
    () => sortedHand.filter((c) => selectedIds.has(c.id)),
    [sortedHand, selectedIds],
  );

  const selectionStatus = useMemo(() => {
    if (selectedCards.length === 0) return null;
    const combo = evaluateCombo(selectedCards, config);
    if (!combo) {
      return { valid: false, label: `已选 ${selectedCards.length} 张 · 非合法牌型` };
    }
    if (combo.type === 'BOMB_2222' && !canPlayFourTwosBomb) {
      return { valid: false, label: '四2炸弹需双王且主动宣战' };
    }
    if (winningCombo && !canBeat(combo, winningCombo)) {
      return { valid: false, label: `${formatComboName(combo)} · 无法压过桌面牌` };
    }
    return { valid: true, label: formatComboName(combo) };
  }, [selectedCards, config, canPlayFourTwosBomb, winningCombo]);

  // Compute responsive negative overlap so all cards fit comfortably without squeezing below tap threshold
  const isDesktop = viewportWidth >= 900;
  const cardWidth = isDesktop ? 68 : 56;
  const availWidth = Math.min(viewportWidth - 24, isDesktop ? 820 : 460);

  // Split into 2 rows only on ultra-narrow screens with >=11 cards
  const useTwoRows = !isDesktop && viewportWidth < 380 && sortedHand.length >= 11;
  const rows = useTwoRows
    ? [
        sortedHand.slice(0, Math.ceil(sortedHand.length / 2)),
        sortedHand.slice(Math.ceil(sortedHand.length / 2)),
      ]
    : [sortedHand];

  const computeMarginLeft = (rowLen: number, idx: number) => {
    if (idx === 0) return 0;
    const maxStep = isDesktop ? 42 : 30;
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
      <div style={{ minHeight: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {selectionStatus && (
          <div
            className={`pill ${selectionStatus.valid ? 'pill-emerald' : 'pill-crimson'}`}
          >
            {selectionStatus.label}
          </div>
        )}
      </div>

      {rows.map((rowCards, rIdx) => (
        <div key={rIdx} className="hand-fan-row">
          {rowCards.map((card, cIdx) => {
            const isSelected = selectedIds.has(card.id);
            return (
              <PlayingCard
                key={card.id}
                card={card}
                selected={isSelected}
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
