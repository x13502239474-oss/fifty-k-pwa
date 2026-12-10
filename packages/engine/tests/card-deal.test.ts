import { describe, expect, it } from 'vitest';
import {
  createDeck,
  dealHands,
  getRankValue,
  shuffleDeck,
  sumCardPoints,
} from '../src/index.js';

describe('CardEngine & DealEngine', () => {
  it('creates 54 unique cards totaling 100 points', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(54);
    expect(new Set(deck.map((c) => c.id)).size).toBe(54);
    expect(sumCardPoints(deck)).toBe(100);
  });

  it('maintains exact rank order BJ > SJ > 2 > A > K > ... > 3', () => {
    const order = [
      'BJ',
      'SJ',
      '2',
      'A',
      'K',
      'Q',
      'J',
      '10',
      '9',
      '8',
      '7',
      '6',
      '5',
      '4',
      '3',
    ] as const;
    for (let i = 0; i < order.length - 1; i++) {
      expect(getRankValue(order[i])).toBeGreaterThan(
        getRankValue(order[i + 1]),
      );
    }
  });

  it('deals 14, 14, 13, 13 clockwise from dealStarter and finds S3 firstLeader', () => {
    const deck = shuffleDeck(createDeck(), () => 0.42);
    const res = dealHands(deck, 2);
    expect(res.hands[2]).toHaveLength(14);
    expect(res.hands[3]).toHaveLength(14);
    expect(res.hands[0]).toHaveLength(13);
    expect(res.hands[1]).toHaveLength(13);
    expect(res.hands[res.firstLeader].some((c) => c.id === 'S3')).toBe(true);
  });
});
