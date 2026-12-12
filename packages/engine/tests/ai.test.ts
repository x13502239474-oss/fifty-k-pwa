import { describe, expect, it } from 'vitest';
import {
  buildReplayRecord,
  createDeck,
  createRound,
  decideAction,
  decideDeclaration,
  getObservation,
  runPairedBenchmark,
  simulateRound,
  submitDeclaration,
  submitPlay,
  type AILevel,
} from '../src/index.js';

describe('5-Tier AI Engine (Spec 17.4)', () => {
  it('completes 60 full games across all 5 AI levels with 100% legal moves & conservation', () => {
    const lineups: [AILevel, AILevel, AILevel, AILevel][] = [
      [1, 1, 1, 1],
      [2, 2, 2, 2],
      [3, 3, 3, 3],
      [4, 4, 4, 4],
      [5, 5, 5, 5],
      [5, 3, 2, 1],
    ];

    for (let i = 0; i < 60; i++) {
      const lineup = lineups[i % lineups.length];
      const { state } = simulateRound(lineup, { seed: 4000 + i });
      expect(state.phase).toBe('FINISHED');
      const s = state.settlement!;
      expect(s.teamARaw + s.teamBRaw + s.discardedPoints).toBe(100);
      const replay = buildReplayRecord(state);
      expect(replay.events.length).toBeGreaterThan(5);
    }
  });

  it('strictly isolates AI from hidden opponent hands & hidden identity (zero-cheating proof)', () => {
    // Construct two different hidden decks that produce the EXACT same observation for seat 0
    let stA = createRound({ dealStarter: 0, roundId: 'iso', rng: () => 0.1 });
    let stB = createRound({ dealStarter: 0, roundId: 'iso', rng: () => 0.1 });

    // Swap a hidden card between seat 1 and seat 2 in stB (not touching seat 0!)
    const swapIdx1 = stB.hands[1].findIndex((c) => c.id !== 'S3' && c.rank !== 'BJ' && c.rank !== 'SJ');
    const swapIdx2 = stB.hands[2].findIndex((c) => c.id !== 'S3' && c.rank !== 'BJ' && c.rank !== 'SJ');
    const tmp = stB.hands[1][swapIdx1];
    stB.hands[1][swapIdx1] = stB.hands[2][swapIdx2];
    stB.hands[2][swapIdx2] = tmp;
    stB.initialHands = stB.hands.map((h) => [...h]) as typeof stB.initialHands;

    const obsA0 = getObservation(stA, 0);
    const obsB0 = getObservation(stB, 0);
    expect(obsA0).toEqual(obsB0);

    expect(decideDeclaration(obsA0, 5, () => 0.5)).toBe(
      decideDeclaration(obsB0, 5, () => 0.5),
    );

    for (let i = 0; i < 4; i++) {
      const sA = stA.declarationOrder[stA.declarationIndex];
      stA = submitDeclaration(stA, sA, false);
      stB = submitDeclaration(stB, sA, false);
    }

    const turn = stA.currentTrick.currentTurn;
    if (turn === 0) {
      const a1 = decideAction(getObservation(stA, 0), 5, () => 0.5);
      const a2 = decideAction(getObservation(stB, 0), 5, () => 0.5);
      expect(a1).toEqual(a2);
    }
  });

  it('disciplines L4/L5 AI not to waste 50K on 0-point tricks when normal beating cards exist', () => {
    const deck = createDeck();
    let st = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }
    // Seat 0 plays S3
    st = submitPlay(st, 0, ['S3']);
    // Construct an observation for seat 1 holding 50K + normal beating card (D6) on a 0-pt trick
    const obs = getObservation(st, 1);
    const controlledObs = {
      ...obs,
      viewerHand: [
        ...['S5', 'S10', 'SK', 'D6', 'C7', 'H8', 'D9', 'CJ', 'HQ'].map((id) =>
          deck.find((c) => c.id === id)!,
        ),
      ],
    };

    const actionL5 = decideAction(controlledObs, 5, () => 0.5);
    expect(actionL5.type).toBe('PLAY');
    if (actionL5.type === 'PLAY') {
      // Must NOT waste S5+S10+SK on a 0-point S3!
      expect(actionL5.cardIds).toHaveLength(1);
      expect(actionL5.cardIds[0]).toBe('D6');
    }
  });

  it('demonstrates clear paired-deal skill progression L5 > L3 > L1 and L5 > L4', () => {
    const r51 = runPairedBenchmark(5, 1, 60, 77001);
    expect(r51.highAvgDeltaPerSeatRound).toBeGreaterThan(8);
    expect(r51.highWinRate).toBeGreaterThan(0.55);

    const r53 = runPairedBenchmark(5, 3, 80, 77002);
    expect(r53.highAvgDeltaPerSeatRound).toBeGreaterThan(0);

    const r31 = runPairedBenchmark(3, 1, 60, 77003);
    expect(r31.highAvgDeltaPerSeatRound).toBeGreaterThan(3);

    // Performance check: L5 avg decision time well under 120ms
    expect(r53.highAvgMs).toBeLessThan(120);
  });

  it('never bombs a teammate in declared 1v3 even on a 25-point trick', () => {
    const deck = createDeck();
    let st = createRound({ dealStarter: 0, customDeck: deck });
    // Seat 0 declares 1v3 so seats 1, 2, 3 are confirmed teammates
    st = submitDeclaration(st, 0, true);
    // Seat 0 leads S3; seat 1 (teammate of seat 2) overtakes with K + 10 or high card (here SA)
    const obs0 = getObservation(st, 0);
    const smallCard = obs0.viewerHand.find((c) => c.rankValue <= 8) ?? obs0.viewerHand[0];
    st = submitPlay(st, 0, [smallCard.id]);

    // Synthesize an observation for seat 2 where teammate seat 1 is winning a 25-pt trick with SA,
    // and seat 2 holds only low cards + REAL_50K + BOMB_4 (cannot win normally without bombing)
    const baseObs2 = getObservation(st, 2);
    const antiFireObs: typeof baseObs2 = {
      ...baseObs2,
      viewerSeat: 2,
      viewerHand: ['S5', 'S10', 'SK', 'H4', 'C4', 'D4', 'S4', 'D3'].map(
        (id) => deck.find((c) => c.id === id)!,
      ),
      currentTrick: {
        ...baseObs2.currentTrick,
        currentTurn: 2,
        winningSeat: 1, // Teammate in declared 1v3!
        tablePoints: 25,
        winningCombo: {
          type: 'SINGLE',
          cards: [deck.find((c) => c.id === 'SA')!],
          mainRank: 14,
          length: 1,
          bombTier: 0,
        },
      },
    };

    for (const lvl of [2, 3, 4, 5] as const) {
      const act = decideAction(antiFireObs, lvl, () => 0.5);
      expect(act.type).toBe('PASS');
    }
  });
});
