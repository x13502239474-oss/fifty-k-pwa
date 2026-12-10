import type { Card } from '@fifty-k/engine';
import type React from 'react';

interface PlayingCardProps {
  card: Card;
  selected?: boolean;
  size?: 'hand' | 'small' | 'mini';
  style?: React.CSSProperties;
  onPointerDown?: (e: React.PointerEvent) => void;
}

const SUIT_SYMBOL: Record<string, string> = {
  SPADE: '♠',
  HEART: '♥',
  CLUB: '♣',
  DIAMOND: '♦',
};

export function PlayingCard({
  card,
  selected = false,
  size = 'hand',
  style,
  onPointerDown,
}: PlayingCardProps) {
  const isRed = card.suit === 'HEART' || card.suit === 'DIAMOND';
  const isBigJoker = card.rank === 'BJ';
  const isSmallJoker = card.rank === 'SJ';

  const classes = [
    'poker-card',
    size === 'hand' ? 'hand-size' : size,
    isRed ? 'red' : '',
    isBigJoker ? 'joker-big' : '',
    isSmallJoker ? 'joker-small' : '',
    selected ? 'selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cornerRank = isBigJoker
    ? '大王'
    : isSmallJoker
      ? '小王'
      : card.rank;

  const suitSym =
    card.suit === 'JOKER' ? '★' : SUIT_SYMBOL[card.suit] ?? '';

  return (
    <div
      className={classes}
      style={style}
      data-card-id={card.id}
      onPointerDown={onPointerDown}
      role="button"
      aria-pressed={selected}
      aria-label={`${card.rank} ${card.suit}`}
    >
      <div className="card-corner">
        <span
          className="card-rank"
          style={
            isBigJoker || isSmallJoker
              ? { fontSize: size === 'mini' ? 8 : size === 'small' ? 9 : 11, writingMode: 'vertical-rl' }
              : undefined
          }
        >
          {cornerRank}
        </span>
        {!isBigJoker && !isSmallJoker && (
          <span className="card-suit">{suitSym}</span>
        )}
      </div>

      {card.points > 0 && size !== 'mini' && (
        <span className="card-point-dot">{card.points}</span>
      )}

      <div className="card-center-pip">
        {isBigJoker || isSmallJoker ? (
          <svg
            width={size === 'mini' ? 12 : size === 'small' ? 16 : 22}
            height={size === 'mini' ? 12 : size === 'small' ? 16 : 22}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <polygon points="12,3 20,12 12,21 4,12" />
            <circle cx="12" cy="12" r="2.5" fill="currentColor" />
          </svg>
        ) : (
          <span>{suitSym}</span>
        )}
      </div>
    </div>
  );
}
