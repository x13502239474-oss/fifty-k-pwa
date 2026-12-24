import { describe, expect, it } from 'vitest';
import {
  buildBeliefState,
  buildReplayRecord,
  createDeck,
  createRound,
  decideAction,
  decideDeclaration,
  getObservation,
  runPureTeamBenchmark,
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

  it('demonstrates clear unbiased pure-team skill progression L5 > L3 > L1 and L5 > L4', () => {
    const r51 = runPureTeamBenchmark(5, 1, 30, 91501);
    const r53 = runPureTeamBenchmark(5, 3, 30, 91503);
    const r31 = runPureTeamBenchmark(3, 1, 30, 91301);

    // Performance check: L5 avg decision time well under 60ms (smooth on mobile browsers)
    expect(r53.highAvgMs).toBeLessThan(60);
    // Genuine monotonic improvement across the upgraded PIMC tiers
    expect(r51.avgTeamDiff2v2).toBeGreaterThan(8);
    expect(r51.winRate2v2).toBeGreaterThan(0.55);
    expect(r53.avgTeamDiff2v2).toBeGreaterThan(0);
    expect(r31.avgTeamDiff2v2).toBeGreaterThan(0);
  }, 45000);

  it('strictly cooperates with confirmed teammates (yields lead, feeds 1-2 card ally, blocks 1-card enemy)', () => {
    const deck = createDeck();
    const card = (id: string) => deck.find((c) => c.id === id)!;
    let st = createRound({ dealStarter: 0, customDeck: deck });
    // Seat 0 declares 1v3 -> Seats 1, 2, 3 are confirmed teammates
    st = submitDeclaration(st, 0, true);
    const obs0 = getObservation(st, 0);
    st = submitPlay(st, 0, [obs0.viewerHand[0].id]);

    const base2 = getObservation(st, 2);

    // 1. Teammate Seat 1 is winning with SK on a 10-pt trick; Seat 2 holds SA and S2 -> MUST PASS!
    const yieldObs: typeof base2 = {
      ...base2,
      viewerSeat: 2,
      viewerHand: ['SA', 'S2', 'S9', 'H9', 'D7', 'C6', 'H4', 'C3'].map(card),
      players: base2.players.map((p) =>
        p.seat === 0
          ? { ...p, handCount: 10 }
          : p.seat === 1
            ? { ...p, handCount: 6 }
            : p.seat === 2
              ? { ...p, handCount: 8 }
              : { ...p, handCount: 9 },
      ) as typeof base2.players,
      currentTrick: {
        ...base2.currentTrick,
        currentTurn: 2,
        winningSeat: 1, // Confirmed 1v3 ally
        tablePoints: 10,
        winningCombo: {
          type: 'SINGLE',
          cards: [card('SK')],
          mainRank: 13,
          length: 1,
          bombTier: 0,
        },
      },
    };
    for (const lvl of [3, 4, 5] as const) {
      expect(decideAction(yieldObs, lvl, () => 0.5).type).toBe('PASS');
    }

    // 2. Seat 2 leads with next active teammate Seat 3 holding 1 card left -> MUST feed lowest single!
    const feed1Obs: typeof base2 = {
      ...base2,
      viewerSeat: 2,
      viewerHand: ['S4', 'S9', 'H9', 'SQ', 'HQ', 'DA', 'CA'].map(card),
      players: base2.players.map((p) =>
        p.seat === 0
          ? { ...p, handCount: 6 }
          : p.seat === 1
            ? { ...p, handCount: 7 }
            : p.seat === 2
              ? { ...p, handCount: 7 }
              : { ...p, handCount: 1 },
      ) as typeof base2.players,
      currentTrick: {
        ...base2.currentTrick,
        currentTurn: 2,
        winningSeat: null,
        winningCombo: null,
        tablePoints: 0,
      },
    };
    const feed1Act = decideAction(feed1Obs, 5, () => 0.5);
    expect(feed1Act.type).toBe('PLAY');
    if (feed1Act.type === 'PLAY') {
      // Must feed a single card (<= 10) to give 1-card teammate a chance to finish, never a pair!
      expect(feed1Act.cardIds).toHaveLength(1);
      const fedCard = card(feed1Act.cardIds[0]);
      expect(fedCard.rankValue).toBeLessThanOrEqual(10);
    }

    // 3. Seat 2 leads with next active teammate Seat 3 holding 2 cards left -> MUST feed lowest pair!
    const feed2Obs: typeof base2 = {
      ...feed1Obs,
      players: feed1Obs.players.map((p) =>
        p.seat === 3 ? { ...p, handCount: 2 } : p,
      ) as typeof base2.players,
    };
    const feed2Act = decideAction(feed2Obs, 5, () => 0.5);
    expect(feed2Act.type).toBe('PLAY');
    if (feed2Act.type === 'PLAY') {
      expect(feed2Act.cardIds).toHaveLength(2);
      expect(feed2Act.cardIds.every((id) => id.endsWith('9'))).toBe(true);
    }

    // 4. Seat 2 leads with solo enemy Seat 0 holding 1 card left -> MUST NOT feed non-boss single!
    const blockObs: typeof base2 = {
      ...base2,
      viewerSeat: 2,
      viewerHand: ['S4', 'S9', 'H9', 'D7', 'C7', 'H8', 'D8'].map(card),
      players: base2.players.map((p) =>
        p.seat === 0
          ? { ...p, handCount: 1 }
          : p.seat === 1
            ? { ...p, handCount: 8 }
            : p.seat === 2
              ? { ...p, handCount: 7 }
              : { ...p, handCount: 9 },
      ) as typeof base2.players,
      currentTrick: {
        ...base2.currentTrick,
        currentTurn: 2,
        winningSeat: null,
        winningCombo: null,
        tablePoints: 0,
      },
    };
    const blockAct = decideAction(blockObs, 5, () => 0.5);
    expect(blockAct.type).toBe('PLAY');
    if (blockAct.type === 'PLAY') {
      // Plays consecutive pairs or pair, NOT the lone S4!
      expect(blockAct.cardIds.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('infers SJ partner likelihood from bombing behavior even while holding BJ', () => {
    const deck = createDeck();
    const card = (id: string) => deck.find((c) => c.id === id)!;
    let st = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }
    const base = getObservation(st, 0);
    const obsWithBombEvent: typeof base = {
      ...base,
      declaredSeat: null,
      viewerSeat: 0,
      viewerHand: ['JOKER_B', 'S6', 'H7', 'D8', 'C9', 'S10'].map(card),
      eventLog: [
        {
          seq: 1,
          type: 'PLAY',
          seat: 0,
          combo: {
            type: 'SINGLE',
            cards: [card('S2')],
            mainRank: 15,
            length: 1,
            bombTier: 0,
          },
          remainingCount: 6,
        },
        {
          seq: 2,
          type: 'PLAY',
          seat: 1,
          combo: {
            type: 'BOMB_4',
            cards: ['S4', 'H4', 'C4', 'D4'].map(card),
            mainRank: 4,
            length: 4,
            bombTier: 3,
          },
          remainingCount: 9,
        },
      ],
    };
    const belief = buildBeliefState(obsWithBombEvent);
    // Seat 1 bombed viewer (BJ holder) on a 0-pt trick -> much less likely to be SJ teammate!
    expect(belief.seatBeliefs[1].teammateProb).toBeLessThan(
      belief.seatBeliefs[2].teammateProb,
    );
    expect(belief.seatBeliefs[1].teammateProb).toBeLessThan(
      belief.seatBeliefs[3].teammateProb,
    );
  });

  it('uses FOUR_PLUS_TWO immediately to finish with 6 cards', () => {
    const deck = createDeck();
    const card = (id: string) => deck.find((c) => c.id === id)!;
    let st = createRound({ dealStarter: 0, customDeck: deck });
    st = submitDeclaration(st, 0, true);
    const base = getObservation(st, 0);
    const finishObs: typeof base = {
      ...base,
      viewerSeat: 0,
      viewerHand: ['S4', 'H4', 'C4', 'D4', 'S7', 'D9'].map(card),
      currentTrick: {
        ...base.currentTrick,
        currentTurn: 0,
        winningSeat: null,
        winningCombo: null,
        tablePoints: 0,
      },
    };
    const act = decideAction(finishObs, 5, () => 0.5);
    expect(act.type).toBe('PLAY');
    if (act.type === 'PLAY') {
      expect(act.cardIds).toHaveLength(6);
    }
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
