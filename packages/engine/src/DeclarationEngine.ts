import type { SeatIndex } from './types.js';

export function buildDeclarationOrder(firstLeader: SeatIndex): SeatIndex[] {
  return [
    firstLeader,
    ((firstLeader + 1) % 4) as SeatIndex,
    ((firstLeader + 2) % 4) as SeatIndex,
    ((firstLeader + 3) % 4) as SeatIndex,
  ];
}
