import type { Card, Rank, Suit } from './types.js';

export const SUITS: readonly Exclude<Suit, 'JOKER'>[] = [
  'SPADE',
  'HEART',
  'CLUB',
  'DIAMOND',
];

export const STANDARD_RANKS: readonly Exclude<Rank, 'SJ' | 'BJ'>[] = [
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
  '2',
];

const SUIT_PREFIX: Record<Exclude<Suit, 'JOKER'>, string> = {
  SPADE: 'S',
  HEART: 'H',
  CLUB: 'C',
  DIAMOND: 'D',
};

const PREFIX_TO_SUIT: Record<string, Exclude<Suit, 'JOKER'>> = {
  S: 'SPADE',
  H: 'HEART',
  C: 'CLUB',
  D: 'DIAMOND',
};

const RANK_VALUES: Record<Rank, number> = {
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
  '2': 15,
  SJ: 16,
  BJ: 17,
};

const SUIT_ORDER: Record<Suit, number> = {
  JOKER: 5,
  SPADE: 4,
  HEART: 3,
  CLUB: 2,
  DIAMOND: 1,
};

export function getRankValue(rank: Rank): number {
  return RANK_VALUES[rank];
}

export function getSuitOrder(suit: Suit): number {
  return SUIT_ORDER[suit];
}

export function getCardPoints(rank: Rank): 0 | 5 | 10 {
  if (rank === '5') return 5;
  if (rank === '10' || rank === 'K') return 10;
  return 0;
}

export function sumCardPoints(cards: readonly Card[]): number {
  let total = 0;
  for (const c of cards) {
    total += c.points;
  }
  return total;
}

export function makeCard(suit: Suit, rank: Rank): Card {
  const id =
    suit === 'JOKER'
      ? rank === 'SJ'
        ? 'JOKER_S'
        : 'JOKER_B'
      : `${SUIT_PREFIX[suit]}${rank}`;
  return {
    id,
    suit,
    rank,
    rankValue: getRankValue(rank),
    points: getCardPoints(rank),
  };
}

export function parseCardId(id: string): Card {
  if (id === 'JOKER_S') return makeCard('JOKER', 'SJ');
  if (id === 'JOKER_B') return makeCard('JOKER', 'BJ');
  const prefix = id[0];
  const rawRank = id.slice(1);
  const suit = PREFIX_TO_SUIT[prefix];
  if (
    !suit ||
    rawRank === 'SJ' ||
    rawRank === 'BJ' ||
    !(rawRank in RANK_VALUES)
  ) {
    throw new Error(`Invalid card id: ${id}`);
  }
  return makeCard(suit, rawRank as Exclude<Rank, 'SJ' | 'BJ'>);
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of STANDARD_RANKS) {
      deck.push(makeCard(suit, rank));
    }
  }
  deck.push(makeCard('JOKER', 'SJ'));
  deck.push(makeCard('JOKER', 'BJ'));
  return deck;
}

export function shuffleDeck(deck: readonly Card[], rng: () => number = Math.random): Card[] {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function sortCardsByRank(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    if (b.rankValue !== a.rankValue) return b.rankValue - a.rankValue;
    return getSuitOrder(b.suit) - getSuitOrder(a.suit);
  });
}

export function sortCardsBySuit(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const so = getSuitOrder(b.suit) - getSuitOrder(a.suit);
    if (so !== 0) return so;
    return b.rankValue - a.rankValue;
  });
}

export function formatCardLabel(card: Card): string {
  if (card.suit === 'JOKER') {
    return card.rank === 'BJ' ? '大王' : '小王';
  }
  const symbol: Record<Exclude<Suit, 'JOKER'>, string> = {
    SPADE: '♠',
    HEART: '♥',
    CLUB: '♣',
    DIAMOND: '♦',
  };
  return `${symbol[card.suit]}${card.rank}`;
}
