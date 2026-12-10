import type { SeatIndex, TrickState } from './types.js';

export function createTrick(trickNumber: number, leader: SeatIndex): TrickState {
  return {
    trickNumber,
    leader,
    currentTurn: leader,
    winningSeat: null,
    winningCombo: null,
    tablePoints: 0,
    consecutivePasses: 0,
    plays: [],
  };
}

export function findClockwiseNextActive(
  fromSeat: SeatIndex,
  finishOrder: readonly SeatIndex[],
): SeatIndex | null {
  for (let offset = 1; offset <= 4; offset++) {
    const candidate = ((fromSeat + offset) % 4) as SeatIndex;
    if (!finishOrder.includes(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function countActivePlayers(finishOrder: readonly SeatIndex[]): number {
  return 4 - finishOrder.length;
}
