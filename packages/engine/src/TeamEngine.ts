import type {
  Card,
  GameState,
  PlayerObservation,
  SeatIndex,
  TrueTeamInfo,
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

export function canSeatPlayFourTwosBomb(state: GameState, seat: SeatIndex): boolean {
  if (state.declaredSeat !== seat) return false;
  if (state.trueTeamInfo.dualJokerSeat !== seat) return false;
  if (state.config.fourTwosRequiresJokersStillInHand) {
    const hand = state.hands[seat];
    return hand.some((c) => c.rank === 'BJ') && hand.some((c) => c.rank === 'SJ');
  }
  return true;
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

  return {
    roundId: state.roundId,
    roundNumber: state.roundNumber,
    config: { ...state.config },
    phase: state.phase,
    viewerSeat,
    viewerHand: state.hands[viewerSeat].map((c) => ({ ...c })),
    viewerWasDealtDualJokers,
    viewerCanPlayFourTwosBomb: canSeatPlayFourTwosBomb(state, viewerSeat),
    dealStarter: state.dealStarter,
    firstLeader: state.firstLeader,
    declarationTurnSeat,
    declaredSeat: state.declaredSeat,
    publicIdentityState,
    players,
    currentTrick: {
      ...state.currentTrick,
      plays: state.currentTrick.plays.map((p) => ({ ...p })),
    },
    finishOrder: [...state.finishOrder],
    eventLog: state.eventLog.map((e) => ({ ...e })),
    // STRICT SECURITY BOUNDARY: Never leak hidden teams or hands before FINISHED
    revealedTeams: isFinished ? { ...state.trueTeamInfo } : null,
    revealedHands: isFinished
      ? (state.initialHands.map((h) => h.map((c) => ({ ...c }))) as [
          Card[],
          Card[],
          Card[],
          Card[],
        ])
      : null,
    settlement: isFinished && state.settlement ? { ...state.settlement } : null,
  };
}
