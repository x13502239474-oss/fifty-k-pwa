import { sumCardPoints } from './CardEngine.js';
import type { Card, RuleConfig, SeatIndex, TrueTeamInfo } from './types.js';

export function shouldEndRound(
  finishOrder: readonly SeatIndex[],
  config: RuleConfig,
  trueTeamInfo?: TrueTeamInfo,
): boolean {
  // Whenever an entire side has finished all hands (e.g. both players in 2v2,
  // or the solo / all 3 trio players in 1v3), the opposing side cannot play alone — end immediately!
  if (trueTeamInfo) {
    const teamADone = trueTeamInfo.teamA.every((s) => finishOrder.includes(s));
    const teamBDone = trueTeamInfo.teamB.every((s) => finishOrder.includes(s));
    if (teamADone || teamBDone) {
      return true;
    }
  }
  if (config.endImmediatelyOnThirdFinish) {
    return finishOrder.length >= 3;
  }
  return finishOrder.length >= 4;
}

export function completeFinishOrder(
  finishOrder: readonly SeatIndex[],
  hands?: readonly [Card[], Card[], Card[], Card[]],
): SeatIndex[] {
  const full = [...finishOrder];
  const remaining: SeatIndex[] = [];
  for (let s = 0; s < 4; s++) {
    const seat = s as SeatIndex;
    if (!full.includes(seat)) {
      remaining.push(seat);
    }
  }
  if (hands && remaining.length > 1) {
    remaining.sort((a, b) => hands[a].length - hands[b].length);
  }
  full.push(...remaining);
  return full;
}

export function computeRemainingUnplayedPoints(
  hands: readonly [Card[], Card[], Card[], Card[]],
): number {
  let total = 0;
  for (let s = 0; s < 4; s++) {
    total += sumCardPoints(hands[s]);
  }
  return total;
}
