import { sortCardsByRank } from './CardEngine.js';
import type { Card, SeatIndex } from './types.js';

export interface DealResult {
  hands: [Card[], Card[], Card[], Card[]];
  dealStarter: SeatIndex;
  firstLeader: SeatIndex;
}

export function dealHands(deck: readonly Card[], dealStarter: SeatIndex): DealResult {
  if (deck.length !== 54) {
    throw new Error(`Expected 54 cards to deal, got ${deck.length}`);
  }

  const raw: [Card[], Card[], Card[], Card[]] = [[], [], [], []];
  for (let i = 0; i < deck.length; i++) {
    const seat = ((dealStarter + i) % 4) as SeatIndex;
    raw[seat].push(deck[i]);
  }

  let firstLeader: SeatIndex | null = null;
  for (let s = 0; s < 4; s++) {
    if (raw[s].some((c) => c.id === 'S3')) {
      firstLeader = s as SeatIndex;
      break;
    }
  }

  if (firstLeader === null) {
    throw new Error('Deck does not contain Spade 3 (S3)');
  }

  const hands: [Card[], Card[], Card[], Card[]] = [
    sortCardsByRank(raw[0]),
    sortCardsByRank(raw[1]),
    sortCardsByRank(raw[2]),
    sortCardsByRank(raw[3]),
  ];

  return {
    hands,
    dealStarter,
    firstLeader,
  };
}
