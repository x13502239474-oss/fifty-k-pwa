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

  // Shifted up two notches: even Lv.1 evaluates real strength rather than blind random coin flips
  if (level === 1) {
    const score =
      analysis.strengthScore +
      (isFirstLeader ? 5 : 0) +
      (hasDualJokers ? 11 : 0) +
      (rng() - 0.5) * 10;
    return score >= 82;
  }

  // L2 - L5: Genuine EV & psychological deterrence vs silent camouflage trade-off
  let declareScore = 0;

  // 1. Turn tempo: fewer turns to empty = huge 1v3 advantage
  if (analysis.turnCount <= 4) declareScore += 44;
  else if (analysis.turnCount === 5) declareScore += 32;
  else if (analysis.turnCount === 6) declareScore += 19;
  else if (analysis.turnCount === 7) declareScore += 6;
  else declareScore -= (analysis.turnCount - 7) * 10;

  // 2. Bombs & 50Ks (control + deterrence)
  declareScore += analysis.bombCount * 16;
  declareScore += analysis.fiftyKCount * 11;
  if (analysis.fourTwosBomb) declareScore += 16; // Unlocked 2222!

  // 3. Top singles & lead security
  declareScore += (hasBJ ? 9 : 0) + (hasSJ ? 7 : 0);
  declareScore += twosCount * 4.5 + acesCount * 2.5;
  if (isFirstLeader) declareScore += 11;

  // 4. Multi-card power combos (airplanes / consecutive pairs create massive deterrence)
  declareScore += analysis.airplanes.length * 11;
  declareScore += analysis.consecutivePairs.length * 6.5;

  // 5. FOUR_PLUS_TWO tempo upside when holding a low 4-bomb and dead singles
  if (obs.config.allowFourPlusTwo && analysis.bombs4.some((b) => b.mainRank <= 10) && analysis.singles.length >= 2) {
    declareScore += 4;
  }

  // 6. Exposed liabilities
  declareScore -= analysis.leftoverBareTriples * 15;
  declareScore -= Math.max(0, analysis.singles.length - 4) * 5.5;

  // 7. Dual-joker silent principle:
  // Staying silent lets the other 3 fight each other! Only declare if overwhelming or 2222 + fast tempo.
  if (hasDualJokers) {
    const silenceValue = level >= 4 ? 16 : level >= 3 ? 13 : 9;
    declareScore -= silenceValue;
    if (twosCount === 4 && analysis.turnCount <= 7) {
      declareScore += 20; // 2222 + JOKER_BOMB is crushing
    }
  }

  // 8. Non-joker psychological deterrence:
  // Even with 0 jokers, if turnCount <= 5 and >= 2 bombs/50Ks + strong control, declare!
  if (
    !hasBJ &&
    !hasSJ &&
    analysis.turnCount <= 5 &&
    analysis.bombCount + analysis.fiftyKCount >= 2
  ) {
    declareScore += level >= 4 ? 11 : 7;
  }

  // Never recklessly declare with weak tempo (> 7 turns) unless holding 2+ bombs including 2222/joker bomb
  if (
    level >= 4 &&
    analysis.turnCount >= 8 &&
    !(analysis.fourTwosBomb && analysis.jokerBomb) &&
    analysis.bombCount < 3
  ) {
    return false;
  }

  const threshold = level === 2 ? 66 : level === 3 ? 63 : level === 4 ? 61 : 59;
  return declareScore >= threshold;
}
