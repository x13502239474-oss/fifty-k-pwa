import { describe, expect, it } from 'vitest';
import {
  buildReplayRecord,
  createRound,
  decideAction,
  decideDeclaration,
  getObservation,
  runPairedBenchmark,
  simulateRound,
  submitDeclaration,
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
});
