import type {
  RuleConfig,
  SeatIndex,
  SettlementResult,
  TrueTeamInfo,
} from './types.js';

export interface CalculateSettlementInput {
  trueTeamInfo: TrueTeamInfo;
  finishOrder: readonly SeatIndex[];
  capturedBySeat: readonly [number, number, number, number];
  fourthRemainingPoints: number;
  config: RuleConfig;
}

export function calculateSettlement(
  input: CalculateSettlementInput,
): SettlementResult {
  const {
    trueTeamInfo,
    finishOrder,
    capturedBySeat,
    fourthRemainingPoints,
    config,
  } = input;

  if (finishOrder.length !== 4) {
    throw new Error(`finishOrder must have 4 seats, got ${finishOrder.length}`);
  }

  const { teamA, teamB, mode, declaredSeat, dualJokerSeat } = trueTeamInfo;
  let teamARaw = 0;
  let teamBRaw = 0;

  for (const s of teamA) teamARaw += capturedBySeat[s];
  for (const s of teamB) teamBRaw += capturedBySeat[s];

  let discardedPoints = 0;
  if (config.lastPlayerRemainingCardsRule === 'DISCARD') {
    discardedPoints = fourthRemainingPoints;
  } else if (config.lastPlayerRemainingCardsRule === 'TO_FIRST_TEAM') {
    const firstSeat = finishOrder[0];
    if (teamA.includes(firstSeat)) {
      teamARaw += fourthRemainingPoints;
    } else {
      teamBRaw += fourthRemainingPoints;
    }
  } else if (config.lastPlayerRemainingCardsRule === 'TO_SELF') {
    const fourthSeat = finishOrder[3];
    if (teamA.includes(fourthSeat)) {
      teamARaw += fourthRemainingPoints;
    } else {
      teamBRaw += fourthRemainingPoints;
    }
  }

  let tributeWinner: 'TEAM_A' | 'TEAM_B' | 'TIE' = 'TIE';
  let tributePoints = 0;

  if (mode === 'NORMAL_2V2') {
    const firstIsA = teamA.includes(finishOrder[0]);
    const fourthIsA = teamA.includes(finishOrder[3]);
    if (firstIsA !== fourthIsA) {
      tributePoints = 20;
      tributeWinner = firstIsA ? 'TEAM_A' : 'TEAM_B';
    }
  } else {
    // 1v3 (DECLARED_1V3 or SILENT_DUAL_JOKER_1V3)
    const soloSeat = teamA[0];
    const soloPlace = finishOrder.indexOf(soloSeat) + 1;
    if (soloPlace === 1) {
      tributePoints = 20;
      tributeWinner = 'TEAM_A';
    } else if (soloPlace === 2) {
      tributePoints = 0;
      tributeWinner = 'TIE';
    } else {
      // Place 3 or 4
      tributePoints = 20;
      tributeWinner = 'TEAM_B';
    }
  }

  let teamAAfterTribute = teamARaw;
  let teamBAfterTribute = teamBRaw;

  if (tributeWinner === 'TEAM_A') {
    teamAAfterTribute = teamARaw + 20;
    teamBAfterTribute = Math.max(0, teamBRaw - 20);
  } else if (tributeWinner === 'TEAM_B') {
    teamBAfterTribute = teamBRaw + 20;
    teamAAfterTribute = Math.max(0, teamARaw - 20);
  }

  const multiplier: 1 | 2 = mode === 'DECLARED_1V3' ? 2 : 1;
  const rawNetDiffA = teamAAfterTribute - teamBAfterTribute;
  const finalNetDiffA = rawNetDiffA * multiplier;

  const seatScoreDeltas: [number, number, number, number] = [0, 0, 0, 0];
  for (const s of teamA) {
    seatScoreDeltas[s] = finalNetDiffA;
  }
  for (const s of teamB) {
    seatScoreDeltas[s] = -finalNetDiffA;
  }

  const winnerTeam: SettlementResult['winnerTeam'] =
    finalNetDiffA > 0 ? 'TEAM_A' : finalNetDiffA < 0 ? 'TEAM_B' : 'TIE';

  return {
    mode,
    teamA: [...teamA],
    teamB: [...teamB],
    declaredSeat,
    dualJokerSeat,
    finishOrder: [...finishOrder],
    capturedBySeat: [
      capturedBySeat[0],
      capturedBySeat[1],
      capturedBySeat[2],
      capturedBySeat[3],
    ],
    teamARaw,
    teamBRaw,
    discardedPoints,
    tributePoints,
    tributeWinner,
    teamAAfterTribute,
    teamBAfterTribute,
    multiplier,
    finalNetDiffA,
    seatScoreDeltas,
    winnerTeam,
  };
}
