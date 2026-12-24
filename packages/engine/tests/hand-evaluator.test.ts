import { describe, expect, it } from 'vitest';
import {
  canBeat,
  canSeatDeclareQueenHighRedeal,
  canSeatPlaySplitThreeBomb,
  createRound,
  DEFAULT_RULE_CONFIG,
  evaluateCombo,
  findAllLegalMoves,
  getObservation,
  isQueenHighDrawHand,
  parseCardId,
  redealForQueenHigh,
  submitDeclaration,
  submitPass,
  submitPlay,
  validatePlay,
} from '../src/index.js';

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
    expect(evaluateCombo(cards('S4', 'H4', 'C4', 'D7', 'S8'))?.type).toBe(
      'TRIPLE_PLUS_TWO_SINGLES',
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

  it('enforces TRIPLE_PLUS_TWO_SINGLES isolation, validation, and legal move generation', () => {
    const t2s4 = evaluateCombo(cards('S4', 'H4', 'C4', 'D7', 'S8'))!;
    expect(t2s4.type).toBe('TRIPLE_PLUS_TWO_SINGLES');
    expect(t2s4.mainRank).toBe(4);
    expect(t2s4.length).toBe(1);

    const t2s5 = evaluateCombo(cards('S5', 'H5', 'C5', 'D3', 'S9'))!;
    const tpp4 = evaluateCombo(cards('S4', 'H4', 'C4', 'S7', 'H7'))!;
    const tpp5 = evaluateCombo(cards('S5', 'H5', 'C5', 'S3', 'H3'))!;
    const tps5 = evaluateCombo(cards('S5', 'H5', 'C5', 'D3'))!;

    expect(canBeat(t2s5, t2s4)).toBe(true);
    expect(canBeat(t2s4, t2s5)).toBe(false);
    // Strict no cross-beating between TRIPLE_PLUS_TWO_SINGLES, TRIPLE_PLUS_PAIR, TRIPLE_PLUS_SINGLE
    expect(canBeat(t2s5, tpp4)).toBe(false);
    expect(canBeat(t2s5, tps5)).toBe(false);
    expect(canBeat(tpp5, t2s4)).toBe(false);
    expect(canBeat(tps5, t2s4)).toBe(false);

    // 50K and bombs still beat TRIPLE_PLUS_TWO_SINGLES
    const fake50K = evaluateCombo(cards('S5', 'H10', 'CK'))!;
    const bomb3 = evaluateCombo(cards('S3', 'H3', 'C3', 'D3'))!;
    expect(canBeat(fake50K, t2s4)).toBe(true);
    expect(canBeat(bomb3, t2s4)).toBe(true);

    // Reject illegal variants
    expect(evaluateCombo(cards('S2', 'H2', 'C2', 'D3', 'S4'))).toBeNull();
    expect(evaluateCombo(cards('S4', 'H4', 'C4', 'S2', 'H2'))).toBeNull();
    expect(evaluateCombo(cards('S4', 'H4', 'C4', 'D3', 'S2'))?.type).toBe(
      'TRIPLE_PLUS_TWO_SINGLES',
    );
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4', 'D3', 'S2'), {
        ...DEFAULT_RULE_CONFIG,
        allowTwoInKicker: false,
      }),
    ).toBeNull();

    // findAllLegalMoves against TRIPLE_PLUS_TWO_SINGLES: splits pairs when needed & never returns TRIPLE_PLUS_PAIR
    const followHand = cards('S5', 'H5', 'C5', 'S3', 'H3', 'S6', 'H6', 'SQ', 'HQ');
    const legalReplies = findAllLegalMoves(followHand, t2s4, {
      canPlayFourTwosBomb: false,
    });
    expect(legalReplies.some((m) => m.type === 'TRIPLE_PLUS_TWO_SINGLES')).toBe(true);
    expect(legalReplies.some((m) => m.type === 'TRIPLE_PLUS_PAIR')).toBe(false);
    expect(legalReplies.some((m) => m.type === 'TRIPLE_PLUS_SINGLE')).toBe(false);

    // Leading with mustIncludeCardId: 'S3' produces valid TRIPLE_PLUS_TWO_SINGLES containing S3
    const leadHand = cards('S5', 'H5', 'C5', 'S3', 'D8', 'C9');
    const legalLeads = findAllLegalMoves(leadHand, null, {
      canPlayFourTwosBomb: false,
      mustIncludeCardId: 'S3',
    });
    const t2sLead = legalLeads.find((m) => m.type === 'TRIPLE_PLUS_TWO_SINGLES');
    expect(t2sLead).toBeDefined();
    expect(t2sLead!.cards.some((c) => c.id === 'S3')).toBe(true);
  });

  it('enforces AIRPLANE_TWO_SINGLES (10 cards), isolation, and legal move generation', () => {
    const ap2s45 = evaluateCombo(
      cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'D3', 'S7', 'C8', 'H9'),
    )!;
    expect(ap2s45.type).toBe('AIRPLANE_TWO_SINGLES');
    expect(ap2s45.mainRank).toBe(5);
    expect(ap2s45.length).toBe(2);

    const ap2sPairSplit = evaluateCombo(
      cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'D3', 'S3', 'C7', 'H8'),
    );
    expect(ap2sPairSplit?.type).toBe('AIRPLANE_TWO_SINGLES');
    expect(
      evaluateCombo(
        cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'D3', 'S3', 'C7', 'H8'),
        { ...DEFAULT_RULE_CONFIG, allowPairAsTwoSinglesInAirplane: false },
      ),
    ).toBeNull();

    // Two pairs remain AIRPLANE_PAIRS, not AIRPLANE_TWO_SINGLES
    const apPairs45 = evaluateCombo(
      cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'S7', 'H7', 'S8', 'H8'),
    )!;
    expect(apPairs45.type).toBe('AIRPLANE_PAIRS');

    // Comparison & strict type isolation
    const ap2s56 = evaluateCombo(
      cards('S5', 'H5', 'C5', 'S6', 'H6', 'C6', 'D3', 'S7', 'C8', 'H9'),
    )!;
    const ap1s56 = evaluateCombo(
      cards('S5', 'H5', 'C5', 'S6', 'H6', 'C6', 'D3', 'S7'),
    )!;
    expect(canBeat(ap2s56, ap2s45)).toBe(true);
    expect(canBeat(ap2s45, ap2s56)).toBe(false);
    expect(canBeat(ap2s56, apPairs45)).toBe(false);
    expect(canBeat(apPairs45, ap2s45)).toBe(false);
    expect(canBeat(ap2s56, ap1s56)).toBe(false);
    expect(canBeat(ap1s56, ap2s45)).toBe(false);

    // 50K and bombs still beat AIRPLANE_TWO_SINGLES
    const fake50K = evaluateCombo(cards('S5', 'H10', 'CK'))!;
    const bomb3 = evaluateCombo(cards('S3', 'H3', 'C3', 'D3'))!;
    expect(canBeat(fake50K, ap2s45)).toBe(true);
    expect(canBeat(bomb3, ap2s45)).toBe(true);

    // Reject illegal kicker shapes & body 2s
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'S7', 'H7', 'C7', 'D8')),
    ).toBeNull();
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'D4', 'S7', 'C8', 'H9')),
    ).toBeNull();
    expect(
      evaluateCombo(cards('SA', 'HA', 'CA', 'S2', 'H2', 'C2', 'D3', 'S4', 'C6', 'H7')),
    ).toBeNull();
    expect(
      evaluateCombo(
        cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'D3', 'S7', 'C8', 'S2'),
        { ...DEFAULT_RULE_CONFIG, allowTwoInKicker: false },
      ),
    ).toBeNull();

    // findAllLegalMoves beats AIRPLANE_TWO_SINGLES (splits a pair when needed, never emitting AIRPLANE_PAIRS)
    const replyHand = cards('S6', 'H6', 'C6', 'S7', 'H7', 'C7', 'S3', 'H3', 'S9', 'H9', 'D10');
    const legalReplies = findAllLegalMoves(replyHand, ap2s45, {
      canPlayFourTwosBomb: false,
    });
    expect(legalReplies.some((m) => m.type === 'AIRPLANE_TWO_SINGLES')).toBe(true);
    expect(legalReplies.some((m) => m.type === 'AIRPLANE_PAIRS')).toBe(false);

    // Leading with mustIncludeCardId: 'S3' emits a valid AIRPLANE_TWO_SINGLES containing S3
    const leadHand = cards('S4', 'H4', 'C4', 'S5', 'H5', 'C5', 'S3', 'D7', 'C8', 'H9');
    const legalLeads = findAllLegalMoves(leadHand, null, {
      canPlayFourTwosBomb: false,
      mustIncludeCardId: 'S3',
    });
    const ap2sLead = legalLeads.find((m) => m.type === 'AIRPLANE_TWO_SINGLES');
    expect(ap2sLead).toBeDefined();
    expect(ap2sLead!.cards.some((c) => c.id === 'S3')).toBe(true);
  });

  it('allows bare TRIPLE strictly on last play (never 222, never mid-hand)', () => {
    // Mid-hand bare triple strictly rejected
    expect(evaluateCombo(cards('S4', 'H4', 'C4'))).toBeNull();
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4'), {
        ...DEFAULT_RULE_CONFIG,
        allowBareTripleOnLastPlay: false,
      }, { isLastPlay: true }),
    ).toBeNull();

    // Last-play bare triple allowed (3..A)
    const triple4 = evaluateCombo(cards('S4', 'H4', 'C4'), DEFAULT_RULE_CONFIG, {
      isLastPlay: true,
    })!;
    expect(triple4.type).toBe('TRIPLE');
    expect(triple4.mainRank).toBe(4);
    expect(triple4.length).toBe(1);

    const triple5 = evaluateCombo(cards('S5', 'H5', 'C5'), DEFAULT_RULE_CONFIG, {
      isLastPlay: true,
    })!;
    const tps5 = evaluateCombo(cards('S5', 'H5', 'C5', 'D3'))!;
    const tpp5 = evaluateCombo(cards('S5', 'H5', 'C5', 'S3', 'H3'))!;
    const t2s5 = evaluateCombo(cards('S5', 'H5', 'C5', 'D3', 'S7'))!;
    const fake50K = evaluateCombo(cards('S5', 'H10', 'CK'))!;

    // Strict isolation + hierarchy
    expect(canBeat(triple5, triple4)).toBe(true);
    expect(canBeat(triple4, triple5)).toBe(false);
    expect(canBeat(triple5, tps5)).toBe(false);
    expect(canBeat(tps5, triple4)).toBe(false);
    expect(canBeat(triple5, tpp5)).toBe(false);
    expect(canBeat(triple5, t2s5)).toBe(false);
    expect(canBeat(fake50K, triple4)).toBe(true);

    // Three 2s strictly forbidden even on last play
    expect(
      evaluateCombo(cards('S2', 'H2', 'C2'), DEFAULT_RULE_CONFIG, {
        isLastPlay: true,
      }),
    ).toBeNull();

    // Legal move generation returns TRIPLE ONLY when hand has 3 cards
    const midHandMoves = findAllLegalMoves(cards('S4', 'H4', 'C4', 'D9'), null, {
      canPlayFourTwosBomb: false,
    });
    expect(midHandMoves.some((m) => m.type === 'TRIPLE')).toBe(false);

    const lastHandMoves = findAllLegalMoves(cards('S4', 'H4', 'C4'), null, {
      canPlayFourTwosBomb: false,
    });
    expect(lastHandMoves.some((m) => m.type === 'TRIPLE')).toBe(true);

    // Full GameEngine validation: rejected with 4+ cards, allowed when last 3 cards
    const buildDeck = (
      h0: string[],
      h1: string[],
      h2: string[],
      h3: string[],
    ) => {
      const used = new Set([...h0, ...h1, ...h2, ...h3]);
      const suits = ['S', 'H', 'C', 'D'];
      const ranks = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
      const pool: string[] = [];
      for (const s of suits) for (const r of ranks) pool.push(`${s}${r}`);
      pool.push('JOKER_S', 'JOKER_B');
      const rem = pool.filter((id) => !used.has(id));
      const full: string[][] = [[...h0], [...h1], [...h2], [...h3]];
      const targets = [14, 14, 13, 13];
      for (let i = 0; i < 4; i++) {
        while (full[i].length < targets[i]) full[i].push(rem.pop()!);
      }
      const deck: ReturnType<typeof parseCardId>[] = [];
      for (let round = 0; round < 14; round++) {
        for (let seat = 0; seat < 4; seat++) {
          if (round < full[seat].length) deck.push(parseCardId(full[seat][round]));
        }
      }
      return deck;
    };

    let state = createRound({
      dealStarter: 0,
      customDeck: buildDeck(
        ['S3', 'S4', 'H4', 'C4'],
        ['S5', 'H5', 'C5', 'D5'],
        ['JOKER_B'],
        ['JOKER_S'],
      ),
    });
    state = submitDeclaration(state, 0, true);
    state = {
      ...state,
      hands: [
        cards('S4', 'H4', 'C4', 'D7'),
        state.hands[1],
        state.hands[2],
        state.hands[3],
      ],
    };
    expect(validatePlay(state, 0, ['S4', 'H4', 'C4']).ok).toBe(false);

    // Strip to final 3 cards -> allowed and finishes seat 0 cleanly!
    state = {
      ...state,
      hands: [cards('S4', 'H4', 'C4'), state.hands[1], state.hands[2], state.hands[3]],
    };
    expect(validatePlay(state, 0, ['S4', 'H4', 'C4']).ok).toBe(true);
    state = submitPlay(state, 0, ['S4', 'H4', 'C4']);
    expect(state.finishOrder).toContain(0);
    expect(state.hands[0]).toHaveLength(0);
  });

  it('supports Q大不打牌 (single Q, pair QQ, triple QQQ, excluding QQQQ/bombs/K+)', () => {
    // Qualifying hands
    expect(
      isQueenHighDrawHand(
        cards('SQ', 'SJ', 'HJ', 'S10', 'S9', 'H9', 'S8', 'S7', 'H7', 'S6', 'S5', 'S4', 'S3'),
      ),
    ).toBe(true);
    expect(
      isQueenHighDrawHand(
        cards('SQ', 'HQ', 'SJ', 'S10', 'S9', 'H9', 'S8', 'S7', 'H7', 'S6', 'S5', 'S4', 'S3'),
      ),
    ).toBe(true);
    expect(
      isQueenHighDrawHand(
        cards('SQ', 'HQ', 'CQ', 'SJ', 'S10', 'S9', 'H9', 'S8', 'S7', 'S6', 'S5', 'S4', 'S3'),
      ),
    ).toBe(true);
    expect(
      isQueenHighDrawHand(
        cards('SJ', 'HJ', 'S10', 'H10', 'S9', 'H9', 'S8', 'S7', 'S6', 'S5', 'S4', 'S3', 'D3'),
      ),
    ).toBe(true);

    // Disqualified hands: four Qs, any 4-bomb, or any K/A/2/Joker
    expect(
      isQueenHighDrawHand(cards('SQ', 'HQ', 'CQ', 'DQ', 'S3', 'S4', 'S5')),
    ).toBe(false);
    expect(
      isQueenHighDrawHand(cards('SQ', 'S7', 'H7', 'C7', 'D7', 'S3', 'S4')),
    ).toBe(false);
    expect(isQueenHighDrawHand(cards('SQ', 'SK', 'S3'))).toBe(false);
    expect(isQueenHighDrawHand(cards('SQ', 'SA', 'S3'))).toBe(false);
    expect(isQueenHighDrawHand(cards('SQ', 'S2', 'S3'))).toBe(false);
    expect(isQueenHighDrawHand(cards('SQ', 'JOKER_S', 'S3'))).toBe(false);
    expect(isQueenHighDrawHand(cards('SQ', 'JOKER_B', 'S3'))).toBe(false);

    // Build a full valid 54-card deck where seat 1 has Q-high max and no bombs (14 cards)
    const seat1QHigh = [
      'SQ', 'HQ', 'CQ',
      'SJ', 'HJ',
      'S10', 'H10',
      'S9', 'H9',
      'S8', 'H8',
      'S7', 'S6',
    ];
    const used = new Set(seat1QHigh);
    const suits = ['S', 'H', 'C', 'D'];
    const ranks = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
    const pool: string[] = [];
    for (const s of suits) for (const r of ranks) pool.push(`${s}${r}`);
    pool.push('JOKER_S', 'JOKER_B');
    const rem = pool.filter((id) => !used.has(id));
    // dealHands deals 14/14/13/13 clockwise starting from dealStarter = 2
    const dealStarter = 2;
    const handsById: string[][] = [[], [...seat1QHigh], [], []];
    const targets = [13, 13, 14, 14];
    for (let s = 0; s < 4; s++) {
      while (handsById[s].length < targets[s]) handsById[s].push(rem.pop()!);
    }
    const deck: ReturnType<typeof parseCardId>[] = [];
    for (let r = 0; r < 14; r++) {
      for (let offset = 0; offset < 4; offset++) {
        const seat = (dealStarter + offset) % 4;
        if (r < handsById[seat].length) deck.push(parseCardId(handsById[seat][r]));
      }
    }

    let st = createRound({ roundNumber: 3, dealStarter, customDeck: deck });
    expect(canSeatDeclareQueenHighRedeal(st, 1)).toBe(true);
    expect(getObservation(st, 1).viewerCanDeclareQueenHighRedeal).toBe(true);
    expect(canSeatDeclareQueenHighRedeal(st, 0)).toBe(false);

    // Still allowed after someone else declares 1v3 as long as no card has been played
    const declSeat = st.declarationOrder[st.declarationIndex];
    st = submitDeclaration(st, declSeat, true);
    expect(canSeatDeclareQueenHighRedeal(st, 1)).toBe(true);

    // Redeal preserves roundNumber & dealStarter and resets to DECLARATION
    const redealt = redealForQueenHigh(st, 1);
    expect(redealt.phase).toBe('DECLARATION');
    expect(redealt.roundNumber).toBe(3);
    expect(redealt.dealStarter).toBe(2);
    expect(redealt.roundId).not.toBe(st.roundId);

    // Once the first card is played, Q-high redeal window closes
    const afterPlay = submitPlay(st, declSeat, [st.hands[declSeat][0].id]);
    expect(canSeatDeclareQueenHighRedeal(afterPlay, 1)).toBe(false);
    expect(() => redealForQueenHigh(afterPlay, 1)).toThrow(/NOT_ELIGIBLE_QUEEN_HIGH/);
  });

  it('supports split four-threes bomb ONLY when dealt four 3s and opening with three 3s', () => {
    const buildDeck = (
      h0: string[],
      h1: string[],
      h2: string[],
      h3: string[],
    ) => {
      const used = new Set([...h0, ...h1, ...h2, ...h3]);
      const suits = ['S', 'H', 'C', 'D'];
      const ranks = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
      const pool: string[] = [];
      for (const s of suits) for (const r of ranks) pool.push(`${s}${r}`);
      pool.push('JOKER_S', 'JOKER_B');
      const rem = pool.filter((id) => !used.has(id));
      const full: string[][] = [[...h0], [...h1], [...h2], [...h3]];
      const targets = [14, 14, 13, 13];
      for (let i = 0; i < 4; i++) {
        while (full[i].length < targets[i]) full[i].push(rem.pop()!);
      }
      const deck: ReturnType<typeof parseCardId>[] = [];
      for (let r = 0; r < 14; r++) {
        for (let s = 0; s < 4; s++) {
          if (r < full[s].length) deck.push(parseCardId(full[s][r]));
        }
      }
      return deck;
    };

    // Case 1: Dealt four 3s, first play is 333 + 7 -> remaining D3 becomes BOMB_4(3)
    const deck = buildDeck(
      ['S3', 'H3', 'C3', 'D3', 'S7', 'S8'],
      ['S5', 'S10', 'SK'],
      ['S4', 'H4', 'C4', 'D4'],
      ['JOKER_B', 'JOKER_S'],
    );
    let st = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }
    expect(canSeatPlaySplitThreeBomb(st, 0)).toBe(false);

    // Seat 0 opens with S3 + H3 + C3 + S7
    st = submitPlay(st, 0, ['S3', 'H3', 'C3', 'S7']);
    expect(canSeatPlaySplitThreeBomb(st, 0)).toBe(true);
    expect(getObservation(st, 0).viewerCanPlaySplitThreeBomb).toBe(true);
    expect(getObservation(st, 1).viewerCanPlaySplitThreeBomb).toBe(false);

    // Seat 1 plays Spade real 50K!
    st = submitPlay(st, 1, ['S5', 'S10', 'SK']);
    st = submitPass(st, 2);
    st = submitPass(st, 3);

    // Seat 0 beats REAL_50K with the remaining single D3 acting as BOMB_4(3)!
    const legalVs50K = findAllLegalMoves(st.hands[0], st.currentTrick.winningCombo, {
      canPlayFourTwosBomb: false,
      canPlaySingleThreeAsBomb: true,
      config: st.config,
    });
    const d3Bomb = legalVs50K.find(
      (m) => m.type === 'BOMB_4' && m.cards.length === 1 && m.cards[0].id === 'D3',
    );
    expect(d3Bomb).toBeDefined();
    expect(d3Bomb!.mainRank).toBe(3);

    expect(validatePlay(st, 0, ['D3']).ok).toBe(true);
    st = submitPlay(st, 0, ['D3']);
    expect(st.currentTrick.winningCombo?.type).toBe('BOMB_4');
    expect(st.currentTrick.winningCombo?.mainRank).toBe(3);
    expect(st.currentTrick.winningCombo?.cards).toHaveLength(1);
    expect(canSeatPlaySplitThreeBomb(st, 0)).toBe(false);

    // BOMB_4(4444) still beats the single-3 bomb (4 > 3)
    expect(validatePlay(st, 2, ['S4', 'H4', 'C4', 'D4']).ok).toBe(false); // not seat 2's turn yet
    st = submitPass(st, 1);
    expect(validatePlay(st, 2, ['S4', 'H4', 'C4', 'D4']).ok).toBe(true);

    // Case 2: Leading with eligible single D3 emits BOMB_4(3), NOT normal SINGLE
    let stLead = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      stLead = submitDeclaration(stLead, stLead.declarationOrder[stLead.declarationIndex], false);
    }
    stLead = submitPlay(stLead, 0, ['S3', 'H3', 'C3', 'S7']);
    stLead = submitPass(stLead, 1);
    stLead = submitPass(stLead, 2);
    stLead = submitPass(stLead, 3);
    const leadMoves = findAllLegalMoves(stLead.hands[0], null, {
      canPlayFourTwosBomb: false,
      canPlaySingleThreeAsBomb: true,
      config: stLead.config,
    });
    expect(
      leadMoves.some((m) => m.type === 'SINGLE' && m.cards[0].rank === '3'),
    ).toBe(false);
    expect(
      leadMoves.some((m) => m.type === 'BOMB_4' && m.cards.length === 1 && m.cards[0].rank === '3'),
    ).toBe(true);

    // Case 3: First play is another card (S8), THEN plays 333+S7 -> NOT eligible!
    let stOtherFirst = createRound({ dealStarter: 0, customDeck: deck });
    stOtherFirst = submitDeclaration(stOtherFirst, 0, true);
    stOtherFirst = submitPlay(stOtherFirst, 0, ['S8']);
    stOtherFirst = submitPass(stOtherFirst, 1);
    stOtherFirst = submitPass(stOtherFirst, 2);
    stOtherFirst = submitPass(stOtherFirst, 3);
    stOtherFirst = submitPlay(stOtherFirst, 0, ['S3', 'H3', 'C3', 'S7']);
    expect(canSeatPlaySplitThreeBomb(stOtherFirst, 0)).toBe(false);
    const singleD3 = evaluateCombo(cards('D3'), DEFAULT_RULE_CONFIG, {
      singleThreeAsFourBomb: false,
    })!;
    expect(singleD3.type).toBe('SINGLE');

    // Case 4: Dealt four 3s, first play is single S3 -> NOT eligible!
    let stSingleFirst = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      stSingleFirst = submitDeclaration(
        stSingleFirst,
        stSingleFirst.declarationOrder[stSingleFirst.declarationIndex],
        false,
      );
    }
    stSingleFirst = submitPlay(stSingleFirst, 0, ['S3']);
    expect(canSeatPlaySplitThreeBomb(stSingleFirst, 0)).toBe(false);

    // Case 5: Dealt four 3s, first play is 333 + S7 + S8 (triple + 2 singles) -> eligible!
    let stT2s = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      stT2s = submitDeclaration(stT2s, stT2s.declarationOrder[stT2s.declarationIndex], false);
    }
    stT2s = submitPlay(stT2s, 0, ['S3', 'H3', 'C3', 'S7', 'S8']);
    expect(canSeatPlaySplitThreeBomb(stT2s, 0)).toBe(true);

    // Case 6: Config disabled -> NOT eligible
    let stDisabled = createRound({
      dealStarter: 0,
      customDeck: deck,
      config: { allowSplitFourThreesBomb: false },
    });
    for (let i = 0; i < 4; i++) {
      stDisabled = submitDeclaration(
        stDisabled,
        stDisabled.declarationOrder[stDisabled.declarationIndex],
        false,
      );
    }
    stDisabled = submitPlay(stDisabled, 0, ['S3', 'H3', 'C3', 'S7']);
    expect(canSeatPlaySplitThreeBomb(stDisabled, 0)).toBe(false);
  });

  it('supports FOUR_PLUS_TWO as ordinary non-bomb combo beaten by higher FOUR_PLUS_TWO, 50K, and bombs', () => {
    const f42Singles = evaluateCombo(cards('S4', 'H4', 'C4', 'D4', 'S7', 'D8'))!;
    expect(f42Singles.type).toBe('FOUR_PLUS_TWO');
    expect(f42Singles.mainRank).toBe(4);
    expect(f42Singles.length).toBe(1);
    expect(f42Singles.bombTier).toBe(0);

    const f42Pair = evaluateCombo(cards('S4', 'H4', 'C4', 'D4', 'S7', 'H7'))!;
    expect(f42Pair.type).toBe('FOUR_PLUS_TWO');
    expect(f42Pair.bombTier).toBe(0);

    const f52 = evaluateCombo(cards('S5', 'H5', 'C5', 'D5', 'S3', 'D6'))!;
    expect(canBeat(f52, f42Singles)).toBe(true);
    expect(canBeat(f52, f42Pair)).toBe(true);
    expect(canBeat(f42Singles, f52)).toBe(false);

    // Ordinary combo: cannot beat normal types of other shapes or bombs/50K
    const single = evaluateCombo(cards('S3'))!;
    const pair = evaluateCombo(cards('S3', 'H3'))!;
    const fake50K = evaluateCombo(cards('S5', 'H10', 'CK'))!;
    const real50K = evaluateCombo(cards('S5', 'S10', 'SK'))!;
    const bomb3 = evaluateCombo(cards('S3', 'H3', 'C3', 'D3'))!;
    const bomb2 = evaluateCombo(cards('S2', 'H2', 'C2', 'D2'))!;
    const jokerBomb = evaluateCombo(cards('JOKER_S', 'JOKER_B'))!;

    expect(canBeat(f52, single)).toBe(false);
    expect(canBeat(f52, pair)).toBe(false);
    expect(canBeat(f52, bomb3)).toBe(false);
    expect(canBeat(f52, fake50K)).toBe(false);

    // Can be bombed by 50K, BOMB_4, BOMB_2222, and JOKER_BOMB
    expect(canBeat(fake50K, f52)).toBe(true);
    expect(canBeat(real50K, f52)).toBe(true);
    expect(canBeat(bomb3, f52)).toBe(true);
    expect(canBeat(bomb2, f52)).toBe(true);
    expect(canBeat(jokerBomb, f52)).toBe(true);

    // Illegal variants rejected
    expect(evaluateCombo(cards('S2', 'H2', 'C2', 'D2', 'S3', 'D4'))).toBeNull();
    expect(evaluateCombo(cards('S4', 'H4', 'C4', 'D4', 'S2', 'H2'))).toBeNull();
    expect(evaluateCombo(cards('S4', 'H4', 'C4', 'D4', 'JOKER_S', 'JOKER_B'))).toBeNull();
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4', 'D4', 'S3', 'S2'), {
        ...DEFAULT_RULE_CONFIG,
        allowTwoInKicker: false,
      }),
    ).toBeNull();
    expect(
      evaluateCombo(cards('S4', 'H4', 'C4', 'D4', 'S7', 'D8'), {
        ...DEFAULT_RULE_CONFIG,
        allowFourPlusTwo: false,
      }),
    ).toBeNull();

    // findAllLegalMoves against FOUR_PLUS_TWO emits higher FOUR_PLUS_TWO and bombs
    const replyHand = cards('S6', 'H6', 'C6', 'D6', 'S3', 'D9', 'H10', 'SK', 'S5');
    const legalReplies = findAllLegalMoves(replyHand, f42Singles, {
      canPlayFourTwosBomb: false,
    });
    expect(legalReplies.some((m) => m.type === 'FOUR_PLUS_TWO' && m.mainRank === 6)).toBe(true);
    expect(legalReplies.some((m) => m.type === 'BOMB_4' && m.mainRank === 6)).toBe(true);

    // Leading with mustIncludeCardId: 'S3' emits FOUR_PLUS_TWO containing S3
    const leadMoves = findAllLegalMoves(
      cards('S6', 'H6', 'C6', 'D6', 'S3', 'D9'),
      null,
      { canPlayFourTwosBomb: false, mustIncludeCardId: 'S3' },
    );
    const fLead = leadMoves.find((m) => m.type === 'FOUR_PLUS_TWO');
    expect(fLead).toBeDefined();
    expect(fLead!.cards.some((c) => c.id === 'S3')).toBe(true);
  });
});
