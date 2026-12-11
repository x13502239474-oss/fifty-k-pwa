import type { Card } from '@fifty-k/engine';
import type React from 'react';

interface PlayingCardProps {
  card: Card;
  selected?: boolean;
  highlightGlow?: boolean;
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
  highlightGlow = false,
  size = 'hand',
  style,
  onPointerDown,
}: PlayingCardProps) {
  const isRed = card.suit === 'HEART' || card.suit === 'DIAMOND';
  const isBigJoker = card.rank === 'BJ';
  const isSmallJoker = card.rank === 'SJ';
  const isCourt = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';

  const classes = [
    'poker-card',
    size === 'hand' ? 'hand-size' : size,
    isRed ? 'red' : '',
    isBigJoker ? 'joker-big' : '',
    isSmallJoker ? 'joker-small' : '',
    selected ? 'selected' : '',
    highlightGlow ? 'must-s3-glow' : '',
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

  const centerSize = size === 'mini' ? 12 : size === 'small' ? 17 : 26;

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
      {/* Top-Left Index */}
      <div className="card-corner">
        <span
          className="card-rank"
          style={
            isBigJoker || isSmallJoker
              ? {
                  fontSize: size === 'mini' ? 7 : size === 'small' ? 8 : 10,
                  writingMode: 'vertical-rl',
                  letterSpacing: 1,
                }
              : undefined
          }
        >
          {cornerRank}
        </span>
        {!isBigJoker && !isSmallJoker && (
          <span className="card-suit">{suitSym}</span>
        )}
      </div>

      {card.points > 0 && (
        <span className="card-point-badge">{card.points}</span>
      )}

      {/* Center Authentic Card Illustration */}
      <div className="card-inner-frame">
        <div className="card-center-art">
          {isBigJoker || isSmallJoker ? (
            <svg
              width={centerSize}
              height={centerSize}
              viewBox="0 0 32 32"
              fill="none"
            >
              <path
                d="M5 23L7.5 11L13 16.5L16 8L19 16.5L24.5 11L27 23H5Z"
                fill={isBigJoker ? '#C61D2A' : '#334155'}
                stroke={isBigJoker ? '#D4942A' : '#64748B'}
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <circle cx="7.5" cy="9.5" r="1.6" fill={isBigJoker ? '#EAB308' : '#94A3B8'} />
              <circle cx="16" cy="6.5" r="2" fill={isBigJoker ? '#EAB308' : '#94A3B8'} />
              <circle cx="24.5" cy="9.5" r="1.6" fill={isBigJoker ? '#EAB308' : '#94A3B8'} />
              <rect x="6" y="24.5" width="20" height="2.4" rx="1.2" fill={isBigJoker ? '#D4942A' : '#64748B'} />
            </svg>
          ) : isCourt ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
              <svg
                width={size === 'mini' ? 11 : size === 'small' ? 15 : 22}
                height={size === 'mini' ? 11 : size === 'small' ? 15 : 22}
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M4 17L6 9L10.5 13L12 6.5L13.5 13L18 9L20 17H4Z"
                  fill="currentColor"
                  fillOpacity="0.88"
                />
                <rect x="5" y="18.5" width="14" height="2" rx="1" fill="currentColor" fillOpacity="0.65" />
              </svg>
              {size === 'hand' && (
                <span style={{ fontSize: 13, lineHeight: 1 }}>{suitSym}</span>
              )}
            </div>
          ) : (
            <span
              style={{
                fontSize:
                  card.rank === 'A'
                    ? size === 'mini'
                      ? 14
                      : size === 'small'
                        ? 20
                        : 30
                    : size === 'mini'
                      ? 12
                      : size === 'small'
                        ? 17
                        : 25,
                lineHeight: 1,
              }}
            >
              {suitSym}
            </span>
          )}
        </div>
      </div>

      {/* Bottom-Right Mirrored Index */}
      <div className="card-corner card-corner-bottom">
        <span
          className="card-rank"
          style={
            isBigJoker || isSmallJoker
              ? {
                  fontSize: 10,
                  writingMode: 'vertical-rl',
                  letterSpacing: 1,
                }
              : undefined
          }
        >
          {cornerRank}
        </span>
        {!isBigJoker && !isSmallJoker && (
          <span className="card-suit">{suitSym}</span>
        )}
      </div>
    </div>
  );
}
