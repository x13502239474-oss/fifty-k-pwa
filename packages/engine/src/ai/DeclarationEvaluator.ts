import type { AILevel, PlayerObservation } from '../types.js';
import { decomposeHand } from './HandDecomposer.js';

/**
 * Evaluates whether the AI should actively declare 1v3 before play starts.
 * Does NOT auto-declare on dual jokers, and CAN declare without any jokers.
 */
export function evaluateDeclaration(
  obs: PlayerObservation,
  level: AILevel,
  rng: () => number = Math.random,
): boolean {
  const hand = obs.viewerHand;
  const isFirstLeader = obs.firstLeader === obs.viewerSeat;
  const hasBJ = hand.some((c) => c.rank === 'BJ');
  const hasSJ = hand.some((c) => c.rank === 'SJ');
  const hasDualJokers = hasBJ && hasSJ;

  const twosCount = hand.filter((c) => c.rank === '2').length;
  const acesCount = hand.filter((c) => c.rank === 'A').length;

  // Analyze hand ASSUMING we declare (declaring unlocks 2222 for the round regardless of jokers)
  const analysis = decomposeHand(hand, true, obs.config);

  if (level === 1) {
    // Novice: overly optimistic or random mistakes
    if (hasDualJokers && rng() < 0.75) return true;
    return analysis.bombCount >= 2 && rng() < 0.35;
  }

  if (level === 2) {
    const score =
      analysis.strengthScore +
      (isFirstLeader ? 5 : 0) +
      (hasDualJokers ? 12 : 0);
    return score >= 82;
  }

  // L3 - L5: Genuine EV & psychological deterrence vs silent camouflage trade-off
  let declareScore = 0;

  // 1. Turn tempo: fewer turns to empty = huge 1v3 advantage
  if (analysis.turnCount <= 4) declareScore += 42;
  else if (analysis.turnCount === 5) declareScore += 30;
  else if (analysis.turnCount === 6) declareScore += 18;
  else if (analysis.turnCount === 7) declareScore += 6;
  else declareScore -= (analysis.turnCount - 7) * 9;

  // 2. Bombs & 50Ks (control + deterrence)
  declareScore += analysis.bombCount * 16;
  declareScore += analysis.fiftyKCount * 11;
  if (analysis.fourTwosBomb) declareScore += 14; // Unlocked 2222!

  // 3. Top singles & lead security
  declareScore += (hasBJ ? 9 : 0) + (hasSJ ? 7 : 0);
  declareScore += twosCount * 4.5 + acesCount * 2.5;
  if (isFirstLeader) declareScore += 10;

  // 4. Multi-card power combos (airplanes / consecutive pairs create massive deterrence)
  declareScore += analysis.airplanes.length * 10;
  declareScore += analysis.consecutivePairs.length * 6;

  // 5. Exposed liabilities
  declareScore -= analysis.leftoverBareTriples * 14;
  declareScore -= Math.max(0, analysis.singles.length - 4) * 5;

  // 6. Dual-joker silent principle:
  // If we hold both jokers, staying silent lets the other 3 fight each other!
  // Only declare if we can reasonably dominate OR have 2222 + fast tempo.
  if (hasDualJokers) {
    const silenceValue = level >= 4 ? 14 : 8;
    declareScore -= silenceValue;
    if (twosCount === 4 && analysis.turnCount <= 7) {
      declareScore += 18; // 2222 + JOKER_BOMB is overwhelming
    }
  }

  // 7. Non-joker psychological deterrence:
  // Even with 0 jokers, if turnCount <= 5 and >= 2 bombs/50Ks + firstLeader, declare!
  if (!hasBJ && !hasSJ && analysis.turnCount <= 5 && analysis.bombCount + analysis.fiftyKCount >= 2) {
    declareScore += level >= 4 ? 10 : 6;
  }

  const threshold = level === 3 ? 64 : level === 4 ? 61 : 59;
  return declareScore >= threshold;
}
