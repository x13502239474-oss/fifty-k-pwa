import { describe, expect, it } from 'vitest';
import {
  createDeck,
  createRound,
  submitDeclaration,
  submitPlay,
} from '../src/index.js';

describe('DeclarationEngine & Opening Lead Rules', () => {
  it('runs clockwise from S3 holder, locks immediately on first declare, and gives declarer first lead without S3 requirement', () => {
    const deck = createDeck();
    const state = createRound({ dealStarter: 0, customDeck: deck });
    expect(state.firstLeader).toBe(0);
    expect(state.declarationOrder).toEqual([0, 1, 2, 3]);

    // Seat 0 passes, seat 1 declares -> immediately starts PLAYING and seat 1 leads!
    let st = submitDeclaration(state, 0, false);
    expect(st.phase).toBe('DECLARATION');
    expect(st.declarationOrder[st.declarationIndex]).toBe(1);

    st = submitDeclaration(st, 1, true);
    expect(st.phase).toBe('PLAYING');
    expect(st.declaredSeat).toBe(1);
    expect(st.firstLeader).toBe(1);
    expect(st.currentTrick.leader).toBe(1);
    expect(st.currentTrick.currentTurn).toBe(1);

    // Declarer (seat 1) can lead any card without S3
    const firstCard = st.hands[1][0];
    st = submitPlay(st, 1, [firstCard.id]);
    expect(st.currentTrick.winningSeat).toBe(1);

    // Cannot declare once PLAYING
    expect(() => submitDeclaration(st, 2, true)).toThrow();
  });

  it('requires opening play to contain Spade 3 (S3) in non-declared rounds', () => {
    const deck = createDeck();
    let st = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
    }
    expect(st.declaredSeat).toBeNull();
    const nonS3 = st.hands[0].find((c) => c.id !== 'S3')!;
    expect(() => submitPlay(st, 0, [nonS3.id])).toThrow(/MUST_CONTAIN_S3/);

    // Playing S3 succeeds
    st = submitPlay(st, 0, ['S3']);
    expect(st.currentTrick.winningSeat).toBe(0);
  });

  it('rejects out-of-order declaration', () => {
    const deck = createDeck();
    const state = createRound({ dealStarter: 0, customDeck: deck });
    expect(() => submitDeclaration(state, 2, false)).toThrow();
  });

  it('rejects playing cards during DECLARATION phase', () => {
    const deck = createDeck();
    const state = createRound({ dealStarter: 0, customDeck: deck });
    expect(() => submitPlay(state, 0, ['S3'])).toThrow(/WRONG_PHASE/);
  });
});
