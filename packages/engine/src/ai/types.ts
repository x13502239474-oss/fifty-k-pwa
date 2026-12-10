import type { AILevel, Card, Combo, SeatIndex } from '../types.js';

export interface HandPartition {
  jokerBomb: Combo | null;
  fourTwosBomb: Combo | null;
  bombs4: Combo[];
  real50Ks: Combo[];
  fake50Ks: Combo[];
  airplanes: Combo[];
  triples: Combo[];
  consecutivePairs: Combo[];
  pairs: Combo[];
  singles: Card[];
  leftoverBareTriples: number;
  turnCount: number;
  bombCount: number;
  fiftyKCount: number;
  highControlCount: number;
  exposedPointCount: number;
  strengthScore: number;
}

export interface SeatBelief {
  seat: SeatIndex;
  bigJokerProb: number;
  smallJokerProb: number;
  dualJokerProb: number;
  teammateProb: number;
  opponentProb: number;
  hasShownJoker: boolean;
  protectedJokerPlayer: boolean;
  attackedJokerPlayer: boolean;
}

export interface BeliefState {
  unseenCards: Card[];
  unseenPoints: number;
  unseenTwos: number;
  unseenAces: number;
  unseenKings: number;
  unseenTens: number;
  unseenFives: number;
  possibleUnseenJokerBomb: boolean;
  maxPossibleUnseenBomb4Rank: number;
  possibleUnseenReal50KSuits: number;
  seatBeliefs: [SeatBelief, SeatBelief, SeatBelief, SeatBelief];
  viewerLikelySoloSilent: boolean;
  selfSuspicionScore: number;
}

export interface AIStatsAccumulator {
  level: AILevel;
  decisions: number;
  totalDecisionMs: number;
}
