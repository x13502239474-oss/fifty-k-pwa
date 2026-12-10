import { sumCardPoints } from './CardEngine.js';
import type { Card, RuleConfig, SeatIndex } from './types.js';

export function shouldEndRound(
  finishOrder: readonly SeatIndex[],
  config: RuleConfig,
): boolean {
  if (config.endImmediatelyOnThirdFinish) {
    return finishOrder.length >= 3;
  }
  return finishOrder.length >= 4;
}

export function completeFinishOrder(finishOrder: readonly SeatIndex[]): SeatIndex[] {
  const full = [...finishOrder];
  for (let s = 0; s < 4; s++) {
    const seat = s as SeatIndex;
    if (!full.includes(seat)) {
      full.push(seat);
    }
  }
  return full;
}

export function computeFourthPlaceRemainingPoints(
  hands: readonly [Card[], Card[], Card[], Card[]],
  fourthSeat: SeatIndex,
): number {
  return sumCardPoints(hands[fourthSeat]);
}
