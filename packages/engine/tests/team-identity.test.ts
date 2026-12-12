import { describe, expect, it } from 'vitest';
import {
  createDeck,
  createRound,
  getObservation,
  parseCardId,
  submitDeclaration,
  submitPass,
  submitPlay,
  submitSurrender,
} from '../src/index.js';

function makeRiggedDeck(seat0Cards: string[], seat1Cards: string[], seat2Cards: string[], seat3Cards: string[]) {
  const full = createDeck();
  const byId = new Map(full.map((c) => [c.id, c]));
  const used = new Set([...seat0Cards, ...seat1Cards, ...seat2Cards, ...seat3Cards]);
  const rest = full.filter((c) => !used.has(c.id));

  const seats: string[][] = [
    [...seat0Cards],
    [...seat1Cards],
    [...seat2Cards],
    [...seat3Cards],
  ];
  const targets = [14, 14, 13, 13];
  for (let s = 0; s < 4; s++) {
    while (seats[s].length < targets[s]) {
      seats[s].push(rest.shift()!.id);
    }
  }
  const deck: ReturnType<typeof parseCardId>[] = [];
  for (let i = 0; i < 14; i++) {
    for (let s = 0; s < 4; s++) {
      if (seats[s][i]) deck.push(byId.get(seats[s][i])!);
    }
  }
  return deck;
}

describe('TeamEngine & Hidden Identity Security', () => {
  it('assigns BJ and SJ holders as Team A in normal 2v2 and hides identity until FINISHED', () => {
    const deck = makeRiggedDeck(['S3', 'JOKER_B'], ['JOKER_S'], [], []);
    let state = createRound({ dealStarter: 0, customDeck: deck });
    expect(state.trueTeamInfo.mode).toBe('NORMAL_2V2');
    expect(state.trueTeamInfo.teamA).toEqual([0, 1]);
    expect(state.trueTeamInfo.teamB).toEqual([2, 3]);

    // Check observations never leak hidden team or opponent hands
    for (const s of [0, 1, 2, 3] as const) {
      const obs = getObservation(state, s);
      expect(obs.publicIdentityState).toBe('HIDDEN');
      expect(obs.revealedTeams).toBeNull();
      expect(obs.revealedHands).toBeNull();
      const json = JSON.stringify(obs);
      if (s !== 1) expect(json).not.toContain('"JOKER_S"');
      if (s !== 0) expect(json).not.toContain('"JOKER_B"');
    }

    // Complete declaration (all pass) -> still hidden
    for (let i = 0; i < 4; i++) {
      state = submitDeclaration(state, state.declarationOrder[state.declarationIndex], false);
    }
    const obs2 = getObservation(state, 2);
    expect(obs2.publicIdentityState).toBe('HIDDEN');
    expect(obs2.revealedTeams).toBeNull();
  });

  it('handles dual-joker holder staying silent (indistinguishable from 2v2 until end)', () => {
    const deck = makeRiggedDeck(['S3', 'JOKER_B', 'JOKER_S'], [], [], []);
    let state = createRound({ dealStarter: 0, customDeck: deck });
    expect(state.trueTeamInfo.mode).toBe('SILENT_DUAL_JOKER_1V3');
    expect(state.trueTeamInfo.teamA).toEqual([0]);
    expect(state.trueTeamInfo.teamB).toEqual([1, 2, 3]);

    for (let i = 0; i < 4; i++) {
      state = submitDeclaration(state, state.declarationOrder[state.declarationIndex], false);
    }

    // Other players MUST NOT see that seat 0 is solo
    for (const s of [1, 2, 3] as const) {
      const obs = getObservation(state, s);
      expect(obs.publicIdentityState).toBe('HIDDEN');
      expect(obs.declaredSeat).toBeNull();
      expect(obs.revealedTeams).toBeNull();
      expect(obs.viewerCanPlayFourTwosBomb).toBe(false);
    }
    // Even seat 0 (dual-joker silent) cannot play 2222 without someone declaring
    expect(getObservation(state, 0).viewerWasDealtDualJokers).toBe(true);
    expect(getObservation(state, 0).viewerCanPlayFourTwosBomb).toBe(false);
  });

  it('rejects 2222 when nobody declared, even if player holds dual jokers', () => {
    const deck = makeRiggedDeck(
      ['S3', 'JOKER_B', 'JOKER_S', 'S2', 'H2', 'C2', 'D2'],
      [],
      [],
      [],
    );
    let state = createRound({ dealStarter: 0, customDeck: deck });
    for (let i = 0; i < 4; i++) {
      state = submitDeclaration(
        state,
        state.declarationOrder[state.declarationIndex],
        false,
      );
    }
    expect(getObservation(state, 0).viewerCanPlayFourTwosBomb).toBe(false);
    // Clear opening S3 requirement first, then try 2222 -> FORBIDDEN_2222
    state = submitPlay(state, 0, ['S3']);
    state = submitPass(state, 1);
    state = submitPass(state, 2);
    state = submitPass(state, 3);
    expect(() =>
      submitPlay(state, 0, ['S2', 'H2', 'C2', 'D2']),
    ).toThrow(/FORBIDDEN_2222/);
  });

  it('allows non-joker declarer and defenders to play 2222 whenever anyone declared', () => {
    // Case A: Non-joker declarer (seat 0) holds four 2s and plays BOMB_2222
    const deck = makeRiggedDeck(
      ['S3', 'S2', 'H2', 'C2', 'D2'],
      ['JOKER_B', 'JOKER_S'],
      [],
      [],
    );
    let state = createRound({ dealStarter: 0, customDeck: deck });
    state = submitDeclaration(state, 0, true);
    expect(state.phase).toBe('PLAYING');
    expect(state.trueTeamInfo.mode).toBe('DECLARED_1V3');
    expect(state.trueTeamInfo.teamA).toEqual([0]);
    expect(state.trueTeamInfo.teamB).toEqual([1, 2, 3]);

    const obs1 = getObservation(state, 1);
    expect(obs1.publicIdentityState).toBe('DECLARED_1V3');
    expect(obs1.declaredSeat).toBe(0);
    // Opponent hands still hidden!
    expect(obs1.revealedHands).toBeNull();
    // Both declarer and non-declarer see 2222 unlocked in a declared round
    expect(getObservation(state, 0).viewerCanPlayFourTwosBomb).toBe(true);
    expect(obs1.viewerCanPlayFourTwosBomb).toBe(true);

    state = submitPlay(state, 0, ['S2', 'H2', 'C2', 'D2']);
    expect(state.currentTrick.winningCombo?.type).toBe('BOMB_2222');

    // Case B: Non-declarer defender (seat 1, no jokers) holds four 2s and bombs declarer (seat 0)
    const deckDefender = makeRiggedDeck(
      ['S3', 'S4'],
      ['S2', 'H2', 'C2', 'D2'],
      ['JOKER_B'],
      ['JOKER_S'],
    );
    let stateB = createRound({ dealStarter: 0, customDeck: deckDefender });
    stateB = submitDeclaration(stateB, 0, true);
    expect(getObservation(stateB, 1).viewerCanPlayFourTwosBomb).toBe(true);
    stateB = submitPlay(stateB, 0, ['S4']);
    stateB = submitPlay(stateB, 1, ['S2', 'H2', 'C2', 'D2']);
    expect(stateB.currentTrick.winningCombo?.type).toBe('BOMB_2222');
    expect(stateB.currentTrick.winningSeat).toBe(1);

    // Also test Big Joker beating Small Joker in single trick
    const deck2 = makeRiggedDeck(['S3', 'JOKER_S'], ['JOKER_B'], [], []);
    let st2 = createRound({ dealStarter: 0, customDeck: deck2 });
    for (let i = 0; i < 4; i++) {
      st2 = submitDeclaration(st2, st2.declarationOrder[st2.declarationIndex], false);
    }
    // Non-declared opening lead must contain S3
    st2 = submitPlay(st2, 0, ['S3']);
    st2 = submitPass(st2, 1);
    st2 = submitPass(st2, 2);
    st2 = submitPass(st2, 3);
    // Now seat 0 leads JOKER_S
    st2 = submitPlay(st2, 0, ['JOKER_S']);
    // Seat 1 holds BJ and just saw seat 0 play SJ -> seat 1 confirms seat 0 is TEAMMATE!
    const obs1AfterSJ = getObservation(st2, 1);
    expect(obs1AfterSJ.publicPlayedJokers.smallJokerBy).toBe(0);
    expect(obs1AfterSJ.viewerKnownTeams.status).toBe('PARTNER_CONFIRMED');
    expect(obs1AfterSJ.viewerKnownTeams.knownRoleBySeat[0]).toBe('TEAMMATE');
    // Seat 2 (no joker) only sees ONE_JOKER_SHOWN so far
    expect(getObservation(st2, 2).viewerKnownTeams.status).toBe('ONE_JOKER_SHOWN');

    st2 = submitPlay(st2, 1, ['JOKER_B']);
    expect(st2.currentTrick.winningCombo?.cards[0].id).toBe('JOKER_B');
    // Now both jokers are publicly played -> ALL_REVEALED for everyone!
    const obs2AfterBoth = getObservation(st2, 2);
    expect(obs2AfterBoth.viewerKnownTeams.status).toBe('ALL_REVEALED');
    expect(obs2AfterBoth.viewerKnownTeams.knownRoleBySeat[0]).toBe('OPPONENT');
    expect(obs2AfterBoth.viewerKnownTeams.knownRoleBySeat[1]).toBe('OPPONENT');
    expect(obs2AfterBoth.viewerKnownTeams.knownRoleBySeat[3]).toBe('TEAMMATE');

    st2 = submitPass(st2, 2);
    st2 = submitPass(st2, 3);
    st2 = submitPass(st2, 0);
    expect(st2.currentTrick.leader).toBe(1);

    // Before finish, finalRemainingHands must remain strictly null!
    expect(getObservation(st2, 0).finalRemainingHands).toBeNull();

    // When finished, finalRemainingHands exposes remaining cards sorted for all seats (incl. 末游)
    const fin = submitSurrender(st2, 3);
    const finObs = getObservation(fin, 0);
    expect(finObs.finalRemainingHands).not.toBeNull();
    expect(finObs.finalRemainingHands![3].length).toBeGreaterThan(0);
    expect(finObs.finalRemainingHands![1].length).toBe(13);
  });
});
