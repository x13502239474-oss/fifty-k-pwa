import { createDeck, shuffleDeck, sumCardPoints } from './CardEngine.js';
import { dealHands } from './DealEngine.js';
import { buildDeclarationOrder } from './DeclarationEngine.js';
import { findAllLegalMoves } from './HandEvaluator.js';
import { validatePass, validatePlay } from './MoveValidator.js';
import {
  completeFinishOrder,
  computeRemainingUnplayedPoints,
  shouldEndRound,
} from './RankingEngine.js';
import {
  calculateSettlement,
  calculateSurrenderSettlement,
} from './ScoreEngine.js';
import {
  buildPlayerObservation,
  canSeatDeclareQueenHighRedeal,
  canSeatPlaySplitThreeBomb,
  isQueenHighDrawHand,
  resolveTrueTeams,
} from './TeamEngine.js';
import {
  countActivePlayers,
  createTrick,
  findClockwiseNextActive,
} from './TrickEngine.js';
import {
  type Card,
  type Combo,
  DEFAULT_RULE_CONFIG,
  type GameState,
  type PlayerObservation,
  type ReplayRecord,
  type RuleConfig,
  type SeatIndex,
} from './types.js';

export interface CreateRoundOptions {
  roundId?: string;
  roundNumber?: number;
  dealStarter?: SeatIndex;
  rng?: () => number;
  customDeck?: readonly Card[];
  config?: Partial<RuleConfig>;
}

export function createRound(options: CreateRoundOptions = {}): GameState {
  const rng = options.rng ?? Math.random;
  const config: RuleConfig = {
    ...DEFAULT_RULE_CONFIG,
    ...(options.config ?? {}),
  };
  const roundNumber = options.roundNumber ?? 1;
  const roundId =
    options.roundId ??
    `r${roundNumber}-${Math.floor(rng() * 1e9)
      .toString(36)
      .padStart(6, '0')}`;

  const dealStarter: SeatIndex =
    options.dealStarter ?? (Math.floor(rng() * 4) as SeatIndex);

  const deck = options.customDeck
    ? [...options.customDeck]
    : shuffleDeck(createDeck(), rng);
  const { hands, firstLeader } = dealHands(deck, dealStarter);

  const initialHands: [Card[], Card[], Card[], Card[]] = [
    hands[0].map((c) => ({ ...c })),
    hands[1].map((c) => ({ ...c })),
    hands[2].map((c) => ({ ...c })),
    hands[3].map((c) => ({ ...c })),
  ];

  const trueTeamInfo = resolveTrueTeams(initialHands, null);
  const declarationOrder = buildDeclarationOrder(firstLeader);

  return {
    roundId,
    roundNumber,
    config,
    phase: 'DECLARATION',
    dealStarter,
    firstLeader,
    initialHands,
    hands,
    declarationOrder,
    declarationIndex: 0,
    declarationResponses: {},
    declaredSeat: null,
    trueTeamInfo,
    currentTrick: createTrick(1, firstLeader),
    capturedPoints: [0, 0, 0, 0],
    finishOrder: [],
    eventLog: [
      {
        seq: 1,
        type: 'ROUND_START',
        dealStarter,
        firstLeader,
      },
    ],
    settlement: null,
  };
}

function nextSeq(state: GameState): number {
  return state.eventLog.length + 1;
}

export function submitDeclaration(
  state: GameState,
  seat: SeatIndex,
  declare: boolean,
): GameState {
  if (state.phase !== 'DECLARATION') {
    throw new Error('Cannot declare outside DECLARATION phase');
  }
  const expectedSeat = state.declarationOrder[state.declarationIndex];
  if (seat !== expectedSeat) {
    throw new Error(
      `Expected declaration from seat ${expectedSeat}, got seat ${seat}`,
    );
  }

  const eventLog = [
    ...state.eventLog,
    {
      seq: nextSeq(state),
      type: 'DECLARE' as const,
      seat,
      declared: declare,
    },
  ];
  const declarationResponses = {
    ...state.declarationResponses,
    [seat]: declare,
  };

  if (declare) {
    const trueTeamInfo = resolveTrueTeams(state.initialHands, seat);
    return {
      ...state,
      phase: 'PLAYING',
      firstLeader: seat,
      declarationResponses,
      declaredSeat: seat,
      trueTeamInfo,
      currentTrick: createTrick(1, seat),
      eventLog,
    };
  }

  const nextIndex = state.declarationIndex + 1;
  if (nextIndex >= state.declarationOrder.length) {
    return {
      ...state,
      phase: 'PLAYING',
      declarationIndex: nextIndex,
      declarationResponses,
      eventLog,
    };
  }

  return {
    ...state,
    declarationIndex: nextIndex,
    declarationResponses,
    eventLog,
  };
}

function finalizeRound(
  state: GameState,
  finishOrderPartial: SeatIndex[],
  capturedPoints: [number, number, number, number],
  hands: [Card[], Card[], Card[], Card[]],
  eventLog: GameState['eventLog'],
): GameState {
  const fullFinishOrder = completeFinishOrder(finishOrderPartial, hands);
  const fourthRemainingPoints = computeRemainingUnplayedPoints(hands);

  const settlement = calculateSettlement({
    trueTeamInfo: state.trueTeamInfo,
    finishOrder: fullFinishOrder,
    capturedBySeat: capturedPoints,
    fourthRemainingPoints,
    config: state.config,
  });

  const finalLog = [
    ...eventLog,
    {
      seq: eventLog.length + 1,
      type: 'ROUND_END' as const,
      settlement,
    },
  ];

  return {
    ...state,
    phase: 'FINISHED',
    hands,
    capturedPoints,
    finishOrder: fullFinishOrder,
    eventLog: finalLog,
    settlement,
  };
}

export function submitPlay(
  state: GameState,
  seat: SeatIndex,
  cardIds: readonly string[],
): GameState {
  const validation = validatePlay(state, seat, cardIds);
  if (!validation.ok) {
    throw new Error(`${validation.code}: ${validation.reason}`);
  }

  const { combo } = validation;
  const playedIds = new Set(cardIds);
  const newHands = state.hands.map((h, idx) =>
    idx === seat ? h.filter((c) => !playedIds.has(c.id)) : h,
  ) as [Card[], Card[], Card[], Card[]];

  const remainingCount = newHands[seat].length;
  const pointsInPlay = sumCardPoints(combo.cards);
  const newTablePoints = state.currentTrick.tablePoints + pointsInPlay;
  const newCaptured: [number, number, number, number] = [
    ...state.capturedPoints,
  ];
  const newFinishOrder = [...state.finishOrder];
  const newEventLog = [
    ...state.eventLog,
    {
      seq: state.eventLog.length + 1,
      type: 'PLAY' as const,
      seat,
      combo,
      remainingCount,
    },
  ];

  const justFinished = remainingCount === 0;
  if (justFinished) {
    newFinishOrder.push(seat);
    newEventLog.push({
      seq: newEventLog.length + 1,
      type: 'PLAYER_FINISH' as const,
      seat,
      place: newFinishOrder.length as 1 | 2 | 3 | 4,
    });
  }

  // Check if round ends right now (e.g. an entire team emptied hands, or 3rd player finished)
  if (shouldEndRound(newFinishOrder, state.config, state.trueTeamInfo)) {
    newCaptured[seat] += newTablePoints;
    newEventLog.push({
      seq: newEventLog.length + 1,
      type: 'TRICK_END' as const,
      winner: seat,
      pointsWon: newTablePoints,
      nextLeader: seat,
      windPassed: false,
    });
    return finalizeRound(
      state,
      newFinishOrder,
      newCaptured,
      newHands,
      newEventLog,
    );
  }

  // Round continues: advance turn to next clockwise active player
  const nextTurn = findClockwiseNextActive(seat, newFinishOrder);
  if (nextTurn === null) {
    newCaptured[seat] += newTablePoints;
    return finalizeRound(
      state,
      newFinishOrder,
      newCaptured,
      newHands,
      newEventLog,
    );
  }

  // Edge case: only 1 active player remains (if endImmediatelyOnThirdFinish is false)
  if (countActivePlayers(newFinishOrder) === 1 && !state.config.endImmediatelyOnThirdFinish) {
    newCaptured[seat] += newTablePoints;
    return finalizeRound(
      state,
      newFinishOrder,
      newCaptured,
      newHands,
      newEventLog,
    );
  }

  const updatedTrick = {
    ...state.currentTrick,
    winningSeat: seat,
    winningCombo: combo,
    tablePoints: newTablePoints,
    consecutivePasses: 0,
    currentTurn: nextTurn,
    plays: [
      ...state.currentTrick.plays,
      { seat, action: 'PLAY' as const, combo },
    ],
  };

  return {
    ...state,
    hands: newHands,
    capturedPoints: newCaptured,
    finishOrder: newFinishOrder,
    currentTrick: updatedTrick,
    eventLog: newEventLog,
  };
}

export function submitPass(state: GameState, seat: SeatIndex): GameState {
  const validation = validatePass(state, seat);
  if (!validation.ok) {
    throw new Error(`${validation.code}: ${validation.reason}`);
  }

  const winningSeat = state.currentTrick.winningSeat!;
  const newPasses = state.currentTrick.consecutivePasses + 1;
  const newEventLog = [
    ...state.eventLog,
    {
      seq: state.eventLog.length + 1,
      type: 'PASS' as const,
      seat,
    },
  ];

  // How many OTHER active players besides winningSeat could still respond?
  // If winningSeat is still active, trick ends when consecutivePasses === activeCount - 1.
  // If winningSeat already exited (finished), trick ends when consecutivePasses === activeCount.
  const winningSeatExited = state.finishOrder.includes(winningSeat);
  const activeCount = countActivePlayers(state.finishOrder);
  const requiredPasses = winningSeatExited ? activeCount : activeCount - 1;

  if (newPasses >= requiredPasses) {
    // Trick ends! Winner claims table points.
    const newCaptured: [number, number, number, number] = [
      ...state.capturedPoints,
    ];
    newCaptured[winningSeat] += state.currentTrick.tablePoints;

    const nextLeader = winningSeatExited
      ? findClockwiseNextActive(winningSeat, state.finishOrder)!
      : winningSeat;

    newEventLog.push({
      seq: newEventLog.length + 1,
      type: 'TRICK_END' as const,
      winner: winningSeat,
      pointsWon: state.currentTrick.tablePoints,
      nextLeader,
      windPassed: winningSeatExited,
    });

    const nextTrick = createTrick(
      state.currentTrick.trickNumber + 1,
      nextLeader,
    );

    return {
      ...state,
      capturedPoints: newCaptured,
      currentTrick: nextTrick,
      eventLog: newEventLog,
    };
  }

  const nextTurn = findClockwiseNextActive(seat, state.finishOrder)!;
  return {
    ...state,
    currentTrick: {
      ...state.currentTrick,
      consecutivePasses: newPasses,
      currentTurn: nextTurn,
      plays: [
        ...state.currentTrick.plays,
        { seat, action: 'PASS' as const, combo: null },
      ],
    },
    eventLog: newEventLog,
  };
}

export function submitSurrender(state: GameState, seat: SeatIndex): GameState {
  if (state.phase === 'FINISHED') {
    throw new Error('ROUND_ALREADY_FINISHED: 本局已结束，无法认输');
  }
  if (state.finishOrder.includes(seat)) {
    throw new Error('PLAYER_ALREADY_FINISHED: 你已出完手牌，无需认输');
  }

  const fullFinishOrder: SeatIndex[] = [...state.finishOrder];
  const surrenderIsA = state.trueTeamInfo.teamA.includes(seat);
  const opposingTeam = surrenderIsA
    ? state.trueTeamInfo.teamB
    : state.trueTeamInfo.teamA;
  const surrenderingTeam = surrenderIsA
    ? state.trueTeamInfo.teamA
    : state.trueTeamInfo.teamB;

  const unfinishedOpponents = opposingTeam
    .filter((s) => !fullFinishOrder.includes(s))
    .sort((a, b) => state.hands[a].length - state.hands[b].length || a - b);
  for (const s of unfinishedOpponents) {
    fullFinishOrder.push(s);
  }

  const unfinishedAllies = surrenderingTeam
    .filter((s) => s !== seat && !fullFinishOrder.includes(s))
    .sort((a, b) => state.hands[a].length - state.hands[b].length || a - b);
  for (const s of unfinishedAllies) {
    fullFinishOrder.push(s);
  }

  fullFinishOrder.push(seat);

  const eventLogWithSurrender: GameState['eventLog'] = [
    ...state.eventLog,
    {
      seq: state.eventLog.length + 1,
      type: 'SURRENDER' as const,
      seat,
    },
  ];

  const settlement = calculateSurrenderSettlement({
    trueTeamInfo: state.trueTeamInfo,
    finishOrder: fullFinishOrder,
    capturedBySeat: state.capturedPoints,
    remainingUnplayedPoints: computeRemainingUnplayedPoints(state.hands),
    currentTablePoints: state.currentTrick.tablePoints,
    surrenderedSeat: seat,
    config: state.config,
  });

  const finalLog: GameState['eventLog'] = [
    ...eventLogWithSurrender,
    {
      seq: eventLogWithSurrender.length + 1,
      type: 'ROUND_END' as const,
      settlement,
    },
  ];

  return {
    ...state,
    phase: 'FINISHED',
    finishOrder: fullFinishOrder,
    eventLog: finalLog,
    settlement,
  };
}

export function redealForQueenHigh(
  state: GameState,
  seat: SeatIndex,
  options?: { rng?: () => number; customDeck?: readonly Card[] },
): GameState {
  if (!canSeatDeclareQueenHighRedeal(state, seat)) {
    throw new Error(
      'NOT_ELIGIBLE_QUEEN_HIGH: 当前手牌不符合「Q大不打牌」和牌重发条件',
    );
  }
  return createRound({
    roundNumber: state.roundNumber,
    dealStarter: state.dealStarter,
    rng: options?.rng,
    customDeck: options?.customDeck,
    config: state.config,
  });
}

export function getObservation(
  state: GameState,
  viewerSeat: SeatIndex,
): PlayerObservation {
  return buildPlayerObservation(state, viewerSeat);
}

export function getLegalHints(obs: PlayerObservation): Combo[] {
  if (obs.phase !== 'PLAYING') return [];
  if (obs.currentTrick.currentTurn !== obs.viewerSeat) return [];
  return findAllLegalMoves(obs.viewerHand, obs.currentTrick.winningCombo, {
    canPlayFourTwosBomb: obs.viewerCanPlayFourTwosBomb,
    canPlaySingleThreeAsBomb: obs.viewerCanPlaySplitThreeBomb,
    mustIncludeCardId: obs.mustIncludeSpade3 ? 'S3' : undefined,
    config: obs.config,
  });
}

export function buildReplayRecord(state: GameState): ReplayRecord {
  if (state.phase !== 'FINISHED' || !state.settlement) {
    throw new Error('Cannot build replay before round finishes');
  }
  return {
    roundId: state.roundId,
    roundNumber: state.roundNumber,
    timestamp: Date.now(),
    config: { ...state.config },
    dealStarter: state.dealStarter,
    firstLeader: state.firstLeader,
    initialHands: state.initialHands.map((h) => h.map((c) => ({ ...c }))) as [
      Card[],
      Card[],
      Card[],
      Card[],
    ],
    trueTeamInfo: { ...state.trueTeamInfo },
    events: state.eventLog.map((e) => ({ ...e })),
    settlement: { ...state.settlement },
  };
}

export const GameEngine = {
  createRound,
  submitDeclaration,
  submitPlay,
  submitPass,
  submitSurrender,
  redealForQueenHigh,
  canSeatDeclareQueenHighRedeal,
  canSeatPlaySplitThreeBomb,
  isQueenHighDrawHand,
  validatePlay,
  validatePass,
  getObservation,
  getLegalHints,
  buildReplayRecord,
};
