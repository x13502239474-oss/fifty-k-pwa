import type { Card } from '@fifty-k/engine';
import type React from 'react';

interface PlayingCardProps {
  card: Card;
  selected?: boolean;
  highlightGlow?: boolean;
  reorderingState?: 'idle' | 'active' | null;
  size?: 'hand' | 'small' | 'mini';
  style?: React.CSSProperties;
  onPointerDown?: (e: React.PointerEvent) => void;
}

export function PlayingCard({
  card,
  selected = false,
  highlightGlow = false,
  reorderingState = null,
  size = 'hand',
  style,
  onPointerDown,
}: PlayingCardProps) {
  const classes = [
    'poker-card',
    size === 'hand' ? 'hand-size' : size,
    selected ? 'selected' : '',
    highlightGlow ? 'must-s3-glow' : '',
    reorderingState === 'idle' ? 'reordering-idle' : '',
    reorderingState === 'active' ? 'reordering-active' : '',
  ]
    .filter(Boolean)
    .join(' ');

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
      <img
        className="poker-card-img"
        src={`./cards/${card.id}.webp`}
        alt={card.id}
        draggable={false}
      />

      {card.points > 0 && (
        <span className="card-point-badge">{card.points}</span>
      )}
    </div>
  );
}
