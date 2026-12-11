import { describe, expect, it } from 'vitest';
import {
  buildReplayRecord,
  createDeck,
  createRound,
  getObservation,
  parseCardId,
  submitDeclaration,
  submitPass,
  submitPlay,
} from '../src/index.js';

function makeExactHandsDeck(hands: [string[], string[], string[], string[]]) {
  const used = new Set(hands.flat());
  if (used.size !== 54) throw new Error(`Must supply all 54 cards, got ${used.size}`);
  const deck: ReturnType<typeof parseCardId>[] = [];
  const maxLen = Math.max(...hands.map((h) => h.length));
  for (let i = 0; i < maxLen; i++) {
    for (let s = 0; s < 4; s++) {
      if (hands[s][i]) deck.push(parseCardId(hands[s][i]));
    }
  }
  return deck;
}

describe('TrickEngine & RankingEngine (接风 + 末游作废 + 100分守恒)', () => {
  it('passes lead clockwise to next active player when exited winner wins trick (接风不泄密)', () => {
    const fullIds = createDeck().map((c) => c.id);
    const s0TwoTurn = [
      'S3', 'H3', 'S4', 'H4', 'S5', 'H5', 'S6', 'H6', 'S7', 'H7',
      'S9', 'H9', 'C9', 'JOKER_B',
    ];
    const usedTT = new Set(s0TwoTurn);
    const remTT = fullIds.filter((id) => !usedTT.has(id));
    // Isolate 5, 10, K across different seats so no 50K exists in s1/s2/s3
    const noPointPool = remTT.filter(
      (id) => !id.endsWith('10') && !id.endsWith('K') && !id.endsWith('5'),
    );
    // 10 remaining point cards: S10,H10,C10,D10 (4), SK,HK,CK,DK (4), C5,D5 (2)
    // Total remaining = 40 -> s1=14, s2=13, s3=13
    const s1Pool = ['S10', 'H10', 'C10', 'D10', ...noPointPool.slice(0, 10)];
    const s2Pool = ['SK', 'HK', 'CK', 'DK', ...noPointPool.slice(10, 19)];
    const s3Pool = ['C5', 'D5', ...noPointPool.slice(19, 30)];

    expect(s1Pool).toHaveLength(14);
    expect(s2Pool).toHaveLength(13);
    expect(s3Pool).toHaveLength(13);

    let st = createRound({
      dealStarter: 0,
      customDeck: makeExactHandsDeck([s0TwoTurn, s1Pool, s2Pool, s3Pool]),
    });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }

    // Seat 0 leads 5 consecutive pairs (33..77) -> contains S5+H5 (10 points on table)
    st = submitPlay(st, 0, s0TwoTurn.slice(0, 10));
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);
    expect(st.capturedPoints[0]).toBe(10);

    // Seat 0 leads 999 + JOKER_B and finishes!
    st = submitPlay(st, 0, s0TwoTurn.slice(10, 14));
    expect(st.finishOrder).toEqual([0]);
    expect(st.currentTrick.winningSeat).toBe(0);
    // Remaining active players (1, 2, 3) all pass -> 接风 goes to clockwise next active (seat 1)
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);
    expect(st.currentTrick.leader).toBe(1);
    expect(st.currentTrick.currentTurn).toBe(1);
  });

  it('ends immediately on 3rd finish, discards 末游 points, and preserves 100-pt conservation', () => {
    const deck = createDeck();
    let st = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }
    let guard = 0;
    while (st.phase === 'PLAYING' && guard++ < 500) {
      const turn = st.currentTrick.currentTurn;
      const obs = getObservation(st, turn);
      if (obs.currentTrick.winningCombo === null) {
        if (obs.mustIncludeSpade3) {
          st = submitPlay(st, turn, ['S3']);
        } else {
          const smallest = [...obs.viewerHand].sort((a, b) => a.rankValue - b.rankValue)[0];
          st = submitPlay(st, turn, [smallest.id]);
        }
      } else if (obs.currentTrick.winningCombo.type === 'SINGLE') {
        const beat = [...obs.viewerHand]
          .sort((a, b) => a.rankValue - b.rankValue)
          .find((c) => c.rankValue > obs.currentTrick.winningCombo!.mainRank);
        if (beat) {
          st = submitPlay(st, turn, [beat.id]);
        } else {
          st = submitPass(st, turn);
        }
      } else {
        st = submitPass(st, turn);
      }
    }

    expect(st.phase).toBe('FINISHED');
    expect(st.finishOrder).toHaveLength(4);
    expect(st.settlement).not.toBeNull();
    const s = st.settlement!;
    expect(s.teamARaw + s.teamBRaw + s.discardedPoints).toBe(100);

    const replay = buildReplayRecord(st);
    expect(replay.settlement).toEqual(s);
    expect(replay.trueTeamInfo).toEqual(st.trueTeamInfo);
  });

  it('ends DECLARED_1V3 immediately as soon as the solo declarer empties their hand', () => {
    const fullIds = createDeck().map((c) => c.id);
    // Give seat 0 a 1-turn or 2-turn hand: 5 consecutive pairs (3..7) + 999 + BJ (14 cards)
    const s0 = [
      'S3', 'H3', 'S4', 'H4', 'S5', 'H5', 'S6', 'H6', 'S7', 'H7',
      'S9', 'H9', 'C9', 'JOKER_B',
    ];
    const used = new Set(s0);
    const rem = fullIds.filter((id) => !used.has(id));
    const noPointPool = rem.filter(
      (id) => !id.endsWith('10') && !id.endsWith('K') && !id.endsWith('5'),
    );
    const s1 = ['S10', 'H10', 'C10', 'D10', ...noPointPool.slice(0, 10)];
    const s2 = ['SK', 'HK', 'CK', 'DK', ...noPointPool.slice(10, 19)];
    const s3 = ['C5', 'D5', ...noPointPool.slice(19, 30)];

    let st = createRound({
      dealStarter: 0,
      customDeck: makeExactHandsDeck([s0, s1, s2, s3]),
    });
    // Seat 0 declares 1v3!
    st = submitDeclaration(st, 0, true);
    expect(st.phase).toBe('PLAYING');
    expect(st.currentTrick.leader).toBe(0);

    // Seat 0 plays 5 consecutive pairs (33..77), others pass
    st = submitPlay(st, 0, s0.slice(0, 10));
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);

    // Seat 0 plays last 4 cards (999 + BJ) -> solo declarer empties hand -> IMMEDIATE ROUND END!
    st = submitPlay(st, 0, s0.slice(10, 14));
    expect(st.phase).toBe('FINISHED');
    expect(st.finishOrder[0]).toBe(0);
    expect(st.settlement).not.toBeNull();
    // 10 pts captured by seat 0 + 90 pts unplayed across s1, s2, s3 discarded = 100
    expect(st.settlement!.teamARaw).toBe(10);
    expect(st.settlement!.teamBRaw).toBe(0);
    expect(st.settlement!.discardedPoints).toBe(90);
    expect(st.settlement!.teamARaw + st.settlement!.teamBRaw + st.settlement!.discardedPoints).toBe(100);
  });

  it('ends 2v2 immediately when one team sweeps 1st and 2nd place (双方同队双出完立即结束)', () => {
    const fullIds = createDeck().map((c) => c.id);
    // Give seat 0 & seat 1 (holding BJ & SJ -> Team A) clean fast hands with no bombs in s2/s3
    const s0 = ['S3', 'H3', 'S4', 'H4', 'S6', 'H6', 'S7', 'H7', 'S8', 'H8', 'S9', 'H9', 'C9', 'JOKER_B'];
    const s1 = ['S10', 'H10', 'SJ', 'HJ', 'SQ', 'HQ', 'SK', 'HK', 'SA', 'HA', 'S5', 'H5', 'C5', 'JOKER_S'];
    const used = new Set([...s0, ...s1]);
    const rem = fullIds.filter((id) => !used.has(id));
    const s2 = rem.slice(0, 13);
    const s3 = rem.slice(13, 26);

    let st = createRound({
      dealStarter: 0,
      customDeck: makeExactHandsDeck([s0, s1, s2, s3]),
    });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }
    expect(st.trueTeamInfo.mode).toBe('NORMAL_2V2');
    expect(st.trueTeamInfo.teamA).toEqual([0, 1]);

    // Seat 0 plays 3344 -> passes around
    st = submitPlay(st, 0, ['S3', 'H3', 'S4', 'H4']);
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);
    // Seat 0 plays 667788 -> passes around
    st = submitPlay(st, 0, ['S6', 'H6', 'S7', 'H7', 'S8', 'H8']);
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);
    // Seat 0 plays 999+BJ -> finishes 1st!
    st = submitPlay(st, 0, ['S9', 'H9', 'C9', 'JOKER_B']);
    expect(st.phase).toBe('PLAYING');
    expect(st.finishOrder).toEqual([0]);

    // Passes around -> Seat 1 takes lead via 接风
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);
    expect(st.currentTrick.currentTurn).toBe(1);

    // Seat 1 plays 1010JJQQKKAA (10 cards, 40 points) -> passes around
    st = submitPlay(st, 1, ['S10', 'H10', 'SJ', 'HJ', 'SQ', 'HQ', 'SK', 'HK', 'SA', 'HA']);
    st = submitPass(st, 2);
    st = submitPass(st, 3);

    // Seat 1 plays 555 + SJ -> finishes 2nd -> Team A BOTH finished -> IMMEDIATE ROUND END!
    st = submitPlay(st, 1, ['S5', 'H5', 'C5', 'JOKER_S']);
    expect(st.phase).toBe('FINISHED');
    expect(st.finishOrder.slice(0, 2)).toEqual([0, 1]);
    expect(st.settlement).not.toBeNull();
    expect(st.settlement!.tributeWinner).toBe('TEAM_A');
    expect(st.settlement!.tributePoints).toBe(20);
    expect(
      st.settlement!.teamARaw +
        st.settlement!.teamBRaw +
        st.settlement!.discardedPoints,
    ).toBe(100);
  });

  it('ends silent dual-joker 1v3 immediately when solo finishes 1st', () => {
    const fullIds = createDeck().map((c) => c.id);
    const s0 = ['S3', 'H3', 'S4', 'H4', 'S6', 'H6', 'S7', 'H7', 'S8', 'H8', 'S9', 'H9', 'JOKER_S', 'JOKER_B'];
    const used = new Set(s0);
    const rem = fullIds.filter((id) => !used.has(id));
    const s1 = rem.slice(0, 14);
    const s2 = rem.slice(14, 27);
    const s3 = rem.slice(27, 40);

    let st = createRound({
      dealStarter: 0,
      customDeck: makeExactHandsDeck([s0, s1, s2, s3]),
    });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }
    expect(st.trueTeamInfo.mode).toBe('SILENT_DUAL_JOKER_1V3');

    st = submitPlay(st, 0, ['S3', 'H3', 'S4', 'H4']);
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);
    st = submitPlay(st, 0, ['S6', 'H6', 'S7', 'H7', 'S8', 'H8', 'S9', 'H9']);
    st = submitPass(st, 1);
    st = submitPass(st, 2);
    st = submitPass(st, 3);
    st = submitPlay(st, 0, ['JOKER_S', 'JOKER_B']);
    expect(st.phase).toBe('FINISHED');
    expect(st.finishOrder[0]).toBe(0);
    expect(st.settlement!.multiplier).toBe(1);
    expect(st.settlement!.tributeWinner).toBe('TEAM_A');
    expect(
      st.settlement!.teamARaw +
        st.settlement!.teamBRaw +
        st.settlement!.discardedPoints,
    ).toBe(100);
  });
});
