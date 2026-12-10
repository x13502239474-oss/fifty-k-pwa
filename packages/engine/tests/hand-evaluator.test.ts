import { describe, expect, it } from 'vitest';
import { canBeat, evaluateCombo, parseCardId } from '../src/index.js';

const cards = (...ids: string[]) => ids.map(parseCardId);

describe('HandEvaluator & BombEngine', () => {
  it('evaluates all legal combos from Spec 17.1', () => {
    expect(evaluateCombo(cards('S3'))?.type).toBe('SINGLE');
    expect(evaluateCombo(cards('JOKER_B'))?.type).toBe('SINGLE');
    expect(evaluateCombo(cards('S7', 'H7'))?.type).toBe('PAIR');
    expect(evaluateCombo(cards('S3', 'H3', 'S4', 'H4'))?.type).toBe(
      'CONSECUTIVE_PAIRS',
    );
    expect(evaluateCombo(cards('SK', 'HK', 'SA', 'HA'))?.type).toBe(
      'CONSECUTIVE_PAIRS',
    );
    expect(evaluateCombo(cards('S4', 'H4', 'C4', 'D7'))?.type).toBe(
      'TRIPLE_PLUS_SINGLE',
    );
    expect(evaluateCombo(cards('S5', 'H5', 'C5', 'SQ', 'HQ'))?.type).toBe(
      'TRIPLE_PLUS_PAIR',
    );
    expect(
      evaluateCombo(
        cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'S6', 'H6', 'C6', 'D7', 'D8', 'D9'),
      )?.type,
    ).toBe('AIRPLANE_SINGLES');
    expect(
      evaluateCombo(
        cards(
          'S4', 'H4', 'C4',
          'S5', 'H5', 'C5',
          'S6', 'H6', 'C6',
          'S7', 'H7',
          'S8', 'H8',
          'S9', 'H9',
        ),
      )?.type,
    ).toBe('AIRPLANE_PAIRS');
    // Non-consecutive kicker pairs in airplane are allowed
    expect(
      evaluateCombo(
        cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'S7', 'H7', 'S9', 'H9'),
      )?.type,
    ).toBe('AIRPLANE_PAIRS');

    const real50k = evaluateCombo(cards('S5', 'S10', 'SK'));
    expect(real50k?.type).toBe('REAL_50K');
    expect(real50k?.suitOrder).toBe(4);

    expect(evaluateCombo(cards('S5', 'H10', 'CK'))?.type).toBe('FAKE_50K');
    expect(evaluateCombo(cards('S3', 'H3', 'C3', 'D3'))?.type).toBe('BOMB_4');
    expect(evaluateCombo(cards('JOKER_S', 'JOKER_B'))?.type).toBe('JOKER_BOMB');
    expect(evaluateCombo(cards('S2', 'H2', 'C2', 'D2'))?.type).toBe(
      'BOMB_2222',
    );
  });

  it('rejects all illegal combos from Spec 17.1 & user rules', () => {
    // Single straight
    expect(evaluateCombo(cards('S3', 'H4', 'C5', 'D6', 'S7'))).toBeNull();
    // Pair of 2s
    expect(evaluateCombo(cards('S2', 'H2'))).toBeNull();
    // Pair of Jokers (only JOKER_BOMB is SJ+BJ, same rank doesn't exist anyway)
    // Triple of 2s (even with kicker)
    expect(evaluateCombo(cards('S2', 'H2', 'C2', 'D3'))).toBeNull();
    // Bare triple (strictly forbidden!)
    expect(evaluateCombo(cards('S4', 'H4', 'C4'))).toBeNull();
    expect(evaluateCombo(cards('S2', 'H2', 'C2'))).toBeNull();
    // Consecutive pairs containing 2
    expect(evaluateCombo(cards('SA', 'HA', 'S2', 'H2'))).toBeNull();
    // Mixed kickers on airplane (1 pair + 1 single for 2 triples -> 9 cards)
    expect(
      evaluateCombo(
        cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'S7', 'H7', 'D8'),
      ),
    ).toBeNull();
    // Airplane with bare body (no kickers)
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5')),
    ).toBeNull();
    // Triple + Pair of 2s
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4', 'S2', 'H2')),
    ).toBeNull();
  });

  it('enforces exact comparison & bomb hierarchy', () => {
    const bj = evaluateCombo(cards('JOKER_B'))!;
    const sj = evaluateCombo(cards('JOKER_S'))!;
    expect(canBeat(bj, sj)).toBe(true);
    expect(canBeat(sj, bj)).toBe(false);

    const tps4 = evaluateCombo(cards('S4', 'H4', 'C4', 'D9'))!;
    const tps5 = evaluateCombo(cards('S5', 'H5', 'C5', 'D3'))!;
    const tpp4 = evaluateCombo(cards('S4', 'H4', 'C4', 'S9', 'H9'))!;
    const tpp5 = evaluateCombo(cards('S5', 'H5', 'C5', 'S3', 'H3'))!;
    expect(canBeat(tps5, tps4)).toBe(true);
    expect(canBeat(tpp4, tps4)).toBe(false);
    expect(canBeat(tps5, tpp4)).toBe(false);
    expect(canBeat(tpp5, tpp4)).toBe(true);

    // Consecutive pairs must match length
    const cp2 = evaluateCombo(cards('S3', 'H3', 'S4', 'H4'))!;
    const cp3 = evaluateCombo(cards('S5', 'H5', 'S6', 'H6', 'S7', 'H7'))!;
    expect(canBeat(cp3, cp2)).toBe(false);

    // 50K comparisons
    const fakeA = evaluateCombo(cards('S5', 'H10', 'CK'))!;
    const fakeB = evaluateCombo(cards('H5', 'C10', 'DK'))!;
    expect(canBeat(fakeA, fakeB)).toBe(false);
    expect(canBeat(fakeB, fakeA)).toBe(false);
    expect(canBeat(fakeA, bj)).toBe(true);
    expect(canBeat(fakeA, cp3)).toBe(true);

    const realD = evaluateCombo(cards('D5', 'D10', 'DK'))!;
    const realC = evaluateCombo(cards('C5', 'C10', 'CK'))!;
    const realH = evaluateCombo(cards('H5', 'H10', 'HK'))!;
    const realS = evaluateCombo(cards('S5', 'S10', 'SK'))!;
    expect(canBeat(realD, fakeA)).toBe(true);
    expect(canBeat(realC, realD)).toBe(true);
    expect(canBeat(realH, realC)).toBe(true);
    expect(canBeat(realS, realH)).toBe(true);

    const bomb3 = evaluateCombo(cards('S3', 'H3', 'C3', 'D3'))!;
    const bombA = evaluateCombo(cards('SA', 'HA', 'CA', 'DA'))!;
    const bomb2 = evaluateCombo(cards('S2', 'H2', 'C2', 'D2'))!;
    const jokerBomb = evaluateCombo(cards('JOKER_S', 'JOKER_B'))!;

    expect(canBeat(bomb3, realS)).toBe(true);
    expect(canBeat(realS, bomb3)).toBe(false);
    expect(canBeat(bombA, bomb3)).toBe(true);
    expect(canBeat(bomb2, bombA)).toBe(true);
    expect(canBeat(jokerBomb, bomb2)).toBe(true);
  });
});
