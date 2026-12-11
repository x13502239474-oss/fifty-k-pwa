import { sumCardPoints } from './CardEngine.js';
import type { Card, RuleConfig, SeatIndex } from './types.js';

export function shouldEndRound(
  finishOrder: readonly SeatIndex[],
  config: RuleConfig,
  declaredSeat: SeatIndex | null = null,
): boolean {
  // In a declared 1v3 match, as soon as the solo declarer finishes, the round ends immediately!
  if (declaredSeat !== null && finishOrder.includes(declaredSeat)) {
    return true;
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
