import { sortCardsByRank } from './CardEngine.js';
import type {
  Card,
  GameState,
  PlayedScoreCardEntry,
  PlayerObservation,
  SeatIndex,
  SeatRoleTag,
  TrueTeamInfo,
  ViewerKnownTeams,
} from './types.js';

export function resolveTrueTeams(
  initialHands: readonly [Card[], Card[], Card[], Card[]],
  declaredSeat: SeatIndex | null,
): TrueTeamInfo {
  let bigJokerHolder: SeatIndex = 0;
  let smallJokerHolder: SeatIndex = 0;

  for (let s = 0; s < 4; s++) {
    const hand = initialHands[s];
    if (hand.some((c) => c.rank === 'BJ')) bigJokerHolder = s as SeatIndex;
    if (hand.some((c) => c.rank === 'SJ')) smallJokerHolder = s as SeatIndex;
  }

  const dualJokerSeat: SeatIndex | null =
    bigJokerHolder === smallJokerHolder ? bigJokerHolder : null;

  const allSeats: SeatIndex[] = [0, 1, 2, 3];

  if (declaredSeat !== null) {
    return {
      mode: 'DECLARED_1V3',
      teamA: [declaredSeat],
      teamB: allSeats.filter((s) => s !== declaredSeat),
      declaredSeat,
      dualJokerSeat,
      bigJokerHolder,
      smallJokerHolder,
    };
  }

  if (dualJokerSeat !== null) {
    return {
      mode: 'SILENT_DUAL_JOKER_1V3',
      teamA: [dualJokerSeat],
      teamB: allSeats.filter((s) => s !== dualJokerSeat),
      declaredSeat: null,
      dualJokerSeat,
      bigJokerHolder,
      smallJokerHolder,
    };
  }

  const teamA: SeatIndex[] = [bigJokerHolder, smallJokerHolder].sort(
    (a, b) => a - b,
  ) as SeatIndex[];
  const teamB = allSeats.filter((s) => !teamA.includes(s));

  return {
    mode: 'NORMAL_2V2',
    teamA,
    teamB,
    declaredSeat: null,
    dualJokerSeat: null,
    bigJokerHolder,
    smallJokerHolder,
  };
}

export function canSeatPlayFourTwosBomb(state: GameState, _seat: SeatIndex): boolean {
  return state.declaredSeat !== null;
}

/**
 * 拆四个三特例: player was dealt all four 3s, their VERY FIRST play of the round
 * contained exactly three 3s, and they currently hold the remaining single 3.
 */
export function canSeatPlaySplitThreeBomb(
  state: GameState,
  seat: SeatIndex,
): boolean {
  if (!state.config.allowSplitFourThreesBomb) return false;
  if (state.phase === 'FINISHED') return false;
  const initialThrees = state.initialHands[seat].filter(
    (c) => c.rank === '3',
  ).length;
  if (initialThrees !== 4) return false;
  const currentThrees = state.hands[seat].filter((c) => c.rank === '3').length;
  if (currentThrees !== 1) return false;
  const firstPlayBySeat = state.eventLog.find(
    (e) => e.type === 'PLAY' && e.seat === seat,
  );
  if (!firstPlayBySeat || firstPlayBySeat.type !== 'PLAY') return false;
  const threesInFirstPlay = firstPlayBySeat.combo.cards.filter(
    (c) => c.rank === '3',
  ).length;
  return threesInFirstPlay === 3;
}

/**
 * Q大不打牌: every card is Q or lower (no K/A/2/SJ/BJ, i.e. rankValue <= 12)
 * AND the hand contains no 4-of-a-kind bomb (explicitly excludes QQQQ and any 3333..JJJJ).
 */
export function isQueenHighDrawHand(cards: readonly Card[]): boolean {
  if (cards.length === 0) return false;
  const counts = new Map<number, number>();
  for (const card of cards) {
    if (card.rankValue > 12) return false;
    const nextCount = (counts.get(card.rankValue) ?? 0) + 1;
    if (nextCount >= 4) return false;
    counts.set(card.rankValue, nextCount);
  }
  return true;
}

export function canSeatDeclareQueenHighRedeal(
  state: GameState,
  seat: SeatIndex,
): boolean {
  if (!state.config.allowQueenHighRedeal) return false;
  if (state.phase === 'FINISHED') return false;
  if (state.eventLog.some((e) => e.type === 'PLAY')) return false;
  return isQueenHighDrawHand(state.initialHands[seat]);
}

function computePublicPlayedJokers(state: GameState): {
  bigJokerBy: SeatIndex | null;
  smallJokerBy: SeatIndex | null;
} {
  let bigJokerBy: SeatIndex | null = null;
  let smallJokerBy: SeatIndex | null = null;
  for (const ev of state.eventLog) {
    if (ev.type === 'PLAY') {
      if (ev.combo.cards.some((c) => c.rank === 'BJ')) bigJokerBy = ev.seat;
      if (ev.combo.cards.some((c) => c.rank === 'SJ')) smallJokerBy = ev.seat;
    }
  }
  return { bigJokerBy, smallJokerBy };
}

function computeViewerKnownTeams(
  state: GameState,
  viewerSeat: SeatIndex,
  publicPlayedJokers: { bigJokerBy: SeatIndex | null; smallJokerBy: SeatIndex | null },
): ViewerKnownTeams {
  const roles: [SeatRoleTag, SeatRoleTag, SeatRoleTag, SeatRoleTag] = [
    'UNKNOWN',
    'UNKNOWN',
    'UNKNOWN',
    'UNKNOWN',
  ];

  // 1. Declared 1v3: publicly known immediately
  if (state.declaredSeat !== null) {
    const d = state.declaredSeat;
    for (let s = 0; s < 4; s++) {
      const seat = s as SeatIndex;
      if (seat === d) {
        roles[seat] = viewerSeat === d ? 'SELF_SOLO' : 'SOLO_ENEMY';
      } else {
        roles[seat] = viewerSeat === d ? 'OPPONENT' : 'TEAMMATE';
      }
    }
    return { status: 'DECLARED_1V3', knownRoleBySeat: roles };
  }

  const { bigJokerBy, smallJokerBy } = publicPlayedJokers;
  const viewerHand = state.hands[viewerSeat];
  const viewerHasBJInHand = viewerHand.some((c) => c.rank === 'BJ');
  const viewerHasSJInHand = viewerHand.some((c) => c.rank === 'SJ');
  const viewerDealtBJ = viewerHasBJInHand || bigJokerBy === viewerSeat;
  const viewerDealtSJ = viewerHasSJInHand || smallJokerBy === viewerSeat;

  // 2. Both jokers have been publicly played (or game finished -> full reveal)
  if (
    state.phase === 'FINISHED' ||
    (bigJokerBy !== null && smallJokerBy !== null)
  ) {
    const bjSeat =
      state.phase === 'FINISHED' ? state.trueTeamInfo.bigJokerHolder : bigJokerBy!;
    const sjSeat =
      state.phase === 'FINISHED' ? state.trueTeamInfo.smallJokerHolder : smallJokerBy!;
    if (bjSeat === sjSeat) {
      for (let s = 0; s < 4; s++) {
        const seat = s as SeatIndex;
        if (seat === bjSeat) {
          roles[seat] = viewerSeat === bjSeat ? 'SELF_SOLO' : 'SOLO_ENEMY';
        } else {
          roles[seat] = viewerSeat === bjSeat ? 'OPPONENT' : 'TEAMMATE';
        }
      }
    } else {
      const viewerIsJokerTeam = viewerSeat === bjSeat || viewerSeat === sjSeat;
      for (let s = 0; s < 4; s++) {
        const seat = s as SeatIndex;
        const seatIsJokerTeam = seat === bjSeat || seat === sjSeat;
        roles[seat] =
          seatIsJokerTeam === viewerIsJokerTeam ? 'TEAMMATE' : 'OPPONENT';
      }
    }
    return { status: 'ALL_REVEALED', knownRoleBySeat: roles };
  }

  // 3. Viewer holds/played one joker and saw a DIFFERENT player play the other joker
  const viewerOnlyOneJoker = viewerDealtBJ !== viewerDealtSJ;
  if (viewerOnlyOneJoker) {
    const partnerJokerSeat = viewerDealtBJ ? smallJokerBy : bigJokerBy;
    if (partnerJokerSeat !== null && partnerJokerSeat !== viewerSeat) {
      for (let s = 0; s < 4; s++) {
        const seat = s as SeatIndex;
        roles[seat] =
          seat === viewerSeat || seat === partnerJokerSeat
            ? 'TEAMMATE'
            : 'OPPONENT';
      }
      return { status: 'PARTNER_CONFIRMED', knownRoleBySeat: roles };
    }
  }

  // 4. One joker has been played publicly (viewer doesn't hold the other or it was viewer's own joker)
  if (bigJokerBy !== null || smallJokerBy !== null) {
    const shownSeat = (bigJokerBy ?? smallJokerBy)!;
    roles[shownSeat] = 'JOKER_HOLDER';
    return { status: 'ONE_JOKER_SHOWN', knownRoleBySeat: roles };
  }

  return { status: 'HIDDEN', knownRoleBySeat: roles };
}

function computePlayedScoreCards(state: GameState): PlayedScoreCardEntry[] {
  const entries: PlayedScoreCardEntry[] = [];
  let trickNumber = 1;
  let pendingInTrick: PlayedScoreCardEntry[] = [];

  for (const ev of state.eventLog) {
    if (ev.type === 'PLAY') {
      for (const c of ev.combo.cards) {
        if (c.points > 0) {
          const item: PlayedScoreCardEntry = {
            card: { ...c },
            playedBy: ev.seat,
            capturedBy: null,
            trickNumber,
          };
          entries.push(item);
          pendingInTrick.push(item);
        }
      }
    } else if (ev.type === 'TRICK_END') {
      for (const item of pendingInTrick) {
        item.capturedBy = ev.winner;
      }
      pendingInTrick = [];
      trickNumber++;
    }
  }
  return entries;
}

export function buildPlayerObservation(
  state: GameState,
  viewerSeat: SeatIndex,
): PlayerObservation {
  const viewerInitial = state.initialHands[viewerSeat];
  const viewerWasDealtDualJokers =
    viewerInitial.some((c) => c.rank === 'BJ') &&
    viewerInitial.some((c) => c.rank === 'SJ');

  const isFinished = state.phase === 'FINISHED';
  const publicPlayedJokers = computePublicPlayedJokers(state);
  const viewerKnownTeams = computeViewerKnownTeams(
    state,
    viewerSeat,
    publicPlayedJokers,
  );

  const players = ([0, 1, 2, 3] as SeatIndex[]).map((seat) => {
    const finishIdx = state.finishOrder.indexOf(seat);
    const hasResp =
      seat in state.declarationResponses
        ? state.declarationResponses[seat]
        : null;
    return {
      seat,
      handCount: state.hands[seat].length,
      capturedPoints: state.capturedPoints[seat],
      finishPlace:
        finishIdx >= 0 ? ((finishIdx + 1) as 1 | 2 | 3 | 4) : null,
      hasDeclaredResponse: hasResp,
      isDeclaredSolo: state.declaredSeat === seat,
    };
  }) as PlayerObservation['players'];

  const publicIdentityState: PlayerObservation['publicIdentityState'] = isFinished
    ? 'REVEALED'
    : state.declaredSeat !== null
      ? 'DECLARED_1V3'
      : 'HIDDEN';

  const declarationTurnSeat: SeatIndex | null =
    state.phase === 'DECLARATION'
      ? state.declarationOrder[state.declarationIndex] ?? null
      : null;

  const mustIncludeSpade3 =
    state.phase === 'PLAYING' &&
    state.declaredSeat === null &&
    state.currentTrick.trickNumber === 1 &&
    state.currentTrick.plays.length === 0 &&
    state.currentTrick.currentTurn === viewerSeat;

  return {
    roundId: state.roundId,
    roundNumber: state.roundNumber,
    config: { ...state.config },
    phase: state.phase,
    viewerSeat,
    viewerHand: state.hands[viewerSeat].map((c) => ({ ...c })),
    viewerWasDealtDualJokers,
    viewerCanPlayFourTwosBomb: canSeatPlayFourTwosBomb(state, viewerSeat),
    viewerCanPlaySplitThreeBomb: canSeatPlaySplitThreeBomb(state, viewerSeat),
    viewerCanDeclareQueenHighRedeal: canSeatDeclareQueenHighRedeal(state, viewerSeat),
    mustIncludeSpade3,
    dealStarter: state.dealStarter,
    firstLeader: state.firstLeader,
    declarationTurnSeat,
    declaredSeat: state.declaredSeat,
    publicIdentityState,
    publicPlayedJokers,
    viewerKnownTeams,
    playedScoreCards: computePlayedScoreCards(state),
    players,
    currentTrick: {
      ...state.currentTrick,
      plays: state.currentTrick.plays.map((p) => ({ ...p })),
    },
    finishOrder: [...state.finishOrder],
    eventLog: state.eventLog.map((e) => ({ ...e })),
    // STRICT SECURITY BOUNDARY: Never leak hidden teams or unplayed hands before FINISHED
    revealedTeams: isFinished ? { ...state.trueTeamInfo } : null,
    revealedHands: isFinished
      ? (state.initialHands.map((h) => h.map((c) => ({ ...c }))) as [
          Card[],
          Card[],
          Card[],
          Card[],
        ])
      : null,
    finalRemainingHands: isFinished
      ? (state.hands.map((h) =>
          sortCardsByRank(h).map((c) => ({ ...c })),
        ) as [Card[], Card[], Card[], Card[]])
      : null,
    settlement: isFinished && state.settlement ? { ...state.settlement } : null,
  };
}
