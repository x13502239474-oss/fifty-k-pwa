import { describe, expect, it } from 'vitest';
import {
  createDeck,
  createRound,
  submitDeclaration,
  submitPlay,
} from '../src/index.js';

describe('DeclarationEngine', () => {
  it('runs clockwise from firstLeader (S3 holder) and locks immediately on first declare', () => {
    const deck = createDeck();
    const state = createRound({ dealStarter: 0, customDeck: deck });
    expect(state.firstLeader).toBe(0);
    expect(state.declarationOrder).toEqual([0, 1, 2, 3]);

    // Seat 0 passes, seat 1 declares -> immediately starts PLAYING
    let st = submitDeclaration(state, 0, false);
    expect(st.phase).toBe('DECLARATION');
    expect(st.declarationOrder[st.declarationIndex]).toBe(1);

    st = submitDeclaration(st, 1, true);
    expect(st.phase).toBe('PLAYING');
    expect(st.declaredSeat).toBe(1);
    expect(st.currentTrick.leader).toBe(0); // S3 holder still leads!

    // Cannot declare once PLAYING
    expect(() => submitDeclaration(st, 2, true)).toThrow();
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
