import { sumCardPoints } from '../CardEngine.js';
import { evaluateCombo, findAllLegalMoves } from '../HandEvaluator.js';
import { findClockwiseNextActive } from '../TrickEngine.js';
import type {
  AILevel,
  Card,
  Combo,
  PlayerObservation,
  SeatIndex,
} from '../types.js';
import { buildBeliefState } from './BeliefTracker.js';
import { evaluateDeclaration } from './DeclarationEvaluator.js';
import { decomposeHand } from './HandDecomposer.js';
import type { BeliefState, HandPartition } from './types.js';

export type AIAction =
  | { type: 'PLAY'; cardIds: string[] }
  | { type: 'PASS' };

function removeCards(hand: readonly Card[], played: readonly Card[]): Card[] {
  const ids = new Set(played.map((c) => c.id));
  return hand.filter((c) => !ids.has(c.id));
}

function getActiveMinOpponentCards(obs: PlayerObservation, belief: BeliefState): number {
  const opps = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) =>
      s !== obs.viewerSeat &&
      obs.players[s].handCount > 0 &&
      belief.seatBeliefs[s].opponentProb >= 0.45,
  );
  const pool =
    opps.length > 0
      ? opps
      : ([0, 1, 2, 3] as SeatIndex[]).filter(
          (s) => s !== obs.viewerSeat && obs.players[s].handCount > 0,
        );
  if (pool.length === 0) return 13;
  return Math.min(...pool.map((s) => obs.players[s].handCount));
}

function isBossNormalCombo(combo: Combo, belief: BeliefState): boolean {
  if (combo.bombTier > 0) return true;
  if (combo.type === 'SINGLE') {
    return !belief.unseenCards.some((c) => c.rankValue > combo.mainRank);
  }
  if (combo.type === 'PAIR') {
    const counts = new Map<number, number>();
    for (const c of belief.unseenCards) {
      if (c.rankValue <= 14 && c.rankValue > combo.mainRank) {
        counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
      }
    }
    for (const cnt of counts.values()) {
      if (cnt >= 2) return false;
    }
    return true;
  }
  if (
    combo.type === 'TRIPLE' ||
    combo.type === 'TRIPLE_PLUS_SINGLE' ||
    combo.type === 'TRIPLE_PLUS_TWO_SINGLES' ||
    combo.type === 'TRIPLE_PLUS_PAIR'
  ) {
    const counts = new Map<number, number>();
    for (const c of belief.unseenCards) {
      if (c.rankValue <= 14 && c.rankValue > combo.mainRank) {
        counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
      }
    }
    for (const cnt of counts.values()) {
      if (cnt >= 3) return false;
    }
    return true;
  }
  return combo.mainRank >= 13;
}

function isUnbeatableBomb(combo: Combo, belief: BeliefState): boolean {
  if (combo.type === 'JOKER_BOMB') return true;
  if (combo.type === 'BOMB_2222') return !belief.possibleUnseenJokerBomb;
  if (combo.type === 'BOMB_4') {
    return (
      !belief.possibleUnseenJokerBomb &&
      combo.mainRank >= belief.maxPossibleUnseenBomb4Rank
    );
  }
  if (combo.type === 'REAL_50K') {
    return (
      !belief.possibleUnseenJokerBomb &&
      belief.maxPossibleUnseenBomb4Rank === 0 &&
      belief.possibleUnseenReal50KSuits === 0
    );
  }
  return false;
}

/**
 * Exact fast endgame solver when hand <= 8 cards and AI leads.
 */
function findGuaranteedWinLead(
  hand: readonly Card[],
  obs: PlayerObservation,
  belief: BeliefState,
  depth = 0,
): Combo | null {
  if (hand.length === 0 || depth > 4) return null;

  const fullDirect = evaluateCombo(hand, obs.config, {
    isLastPlay: true,
    singleThreeAsFourBomb: depth === 0 && obs.viewerCanPlaySplitThreeBomb,
  });
  if (
    fullDirect &&
    (fullDirect.type !== 'BOMB_2222' || obs.viewerCanPlayFourTwosBomb)
  ) {
    return fullDirect;
  }

  if (hand.length > 8) return null;

  const leads = findAllLegalMoves(hand, null, {
    canPlayFourTwosBomb: obs.viewerCanPlayFourTwosBomb,
    canPlaySingleThreeAsBomb: depth === 0 && obs.viewerCanPlaySplitThreeBomb,
    mustIncludeCardId: depth === 0 && obs.mustIncludeSpade3 ? 'S3' : undefined,
    config: obs.config,
  });

  leads.sort((a, b) => {
    if (b.bombTier !== a.bombTier) return b.bombTier - a.bombTier;
    if (b.cards.length !== a.cards.length) return b.cards.length - a.cards.length;
    return b.mainRank - a.mainRank;
  });

  const distinctLeads: Combo[] = [];
  const seenShapes = new Set<string>();
  for (const m of leads) {
    const key = `${m.type}:${m.mainRank}:${m.length}`;
    if (seenShapes.has(key)) continue;
    seenShapes.add(key);
    distinctLeads.push(m);
    if (distinctLeads.length >= 14) break;
  }

  for (const move of distinctLeads) {
    const rem = removeCards(hand, move.cards);
    if (rem.length === 0) return move;

    const guaranteed =
      isUnbeatableBomb(move, belief) ||
      (isBossNormalCombo(move, belief) &&
        !belief.possibleUnseenJokerBomb &&
        belief.maxPossibleUnseenBomb4Rank === 0 &&
        belief.possibleUnseenReal50KSuits === 0);

    if (guaranteed) {
      const followUp = findGuaranteedWinLead(rem, obs, belief, depth + 1);
      if (followUp) return move;
    }
  }
  return null;
}

type OpponentWorld = Array<{ seat: SeatIndex; hand: Card[] }>;

function sampleOpponentWorlds(
  obs: PlayerObservation,
  belief: BeliefState,
  rng: () => number,
  samples = 7,
): OpponentWorld[] {
  const otherSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => s !== obs.viewerSeat && obs.players[s].handCount > 0,
  );
  if (otherSeats.length === 0) return [];

  const worlds: OpponentWorld[] = [];
  for (let i = 0; i < samples; i++) {
    const pool = [...belief.unseenCards];
    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      const t = pool[k];
      pool[k] = pool[j];
      pool[j] = t;
    }
    let offset = 0;
    const world: OpponentWorld = [];
    for (const s of otherSeats) {
      const cnt = obs.players[s].handCount;
      const sampleHand = pool.slice(offset, offset + cnt);
      offset += cnt;
      if (belief.seatBeliefs[s].opponentProb >= 0.35) {
        world.push({ seat: s, hand: sampleHand });
      }
    }
    worlds.push(world);
  }
  return worlds;
}

function estimateHoldLeadProb(
  move: Combo,
  obs: PlayerObservation,
  belief: BeliefState,
  rng: () => number,
  samples = 7,
  preSampledWorlds?: OpponentWorld[],
): number {
  const otherSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => s !== obs.viewerSeat && obs.players[s].handCount > 0,
  );
  if (otherSeats.length === 0) return 1;
  if (isUnbeatableBomb(move, belief)) return 1;

  const worlds =
    preSampledWorlds ?? sampleOpponentWorlds(obs, belief, rng, samples);
  if (worlds.length === 0) return 1;

  let beatenCount = 0;
  for (const world of worlds) {
    let beaten = false;
    for (const opp of world) {
      const responses = findAllLegalMoves(opp.hand, move, {
        canPlayFourTwosBomb: obs.declaredSeat !== null,
        config: obs.config,
      });
      if (responses.length > 0) {
        beaten = true;
        break;
      }
    }
    if (beaten) beatenCount++;
  }

  return 1 - beatenCount / worlds.length;
}

function scoreMove(
  move: Combo,
  obs: PlayerObservation,
  before: HandPartition,
  belief: BeliefState,
  level: AILevel,
  rng: () => number,
  hasCleanNormalBeatingMove = false,
  preSampledWorlds?: OpponentWorld[],
): number {
  const hand = obs.viewerHand;
  const rem = removeCards(hand, move.cards);
  const winningSeat = obs.currentTrick.winningSeat;
  const winningCombo = obs.currentTrick.winningCombo;
  const isLead = winningCombo === null;

  if (rem.length === 0) {
    return 10000;
  }

  // Separate points ALREADY on the table vs points inside our own move (50K has 25 pts of its own!)
  const existingTablePoints = obs.currentTrick.tablePoints;
  const movePoints = sumCardPoints(move.cards);
  const trickPoints = existingTablePoints + movePoints;

  // Split four-threes opening: holding all four 3s and opening with three 3s turns the remaining single 3 into a BOMB_4(3)
  const isSplitFourThreesOpening =
    obs.config.allowSplitFourThreesBomb &&
    !obs.eventLog.some((e) => e.type === 'PLAY' && e.seat === obs.viewerSeat) &&
    hand.filter((c) => c.rank === '3').length === 4 &&
    move.cards.filter((c) => c.rank === '3').length === 3;
  const splitFourThreesBonus = level >= 2 && isSplitFourThreesOpening ? 18 : 0;

  const isDeclared1v3Ally =
    !isLead &&
    winningSeat !== null &&
    obs.declaredSeat !== null &&
    obs.declaredSeat !== obs.viewerSeat &&
    winningSeat !== obs.declaredSeat;
  const isConfirmedAlly =
    !isLead &&
    winningSeat !== null &&
    (isDeclared1v3Ally ||
      obs.viewerKnownTeams.knownRoleBySeat[winningSeat] === 'TEAMMATE');
  const isLikelyAlly =
    !isLead &&
    winningSeat !== null &&
    (isConfirmedAlly || belief.seatBeliefs[winningSeat].teammateProb >= 0.82);

  // L1 Novice: crude greedy, poor bomb judgment, noisy
  if (level === 1) {
    let s = -move.mainRank * 1.4 + move.cards.length * 3.5;
    if (!isLead && move.bombTier > 0) s += isConfirmedAlly && rem.length > 0 ? -40 : 5;
    if (isLead && move.bombTier > 0) s -= 6;
    return s + (rng() - 0.5) * 18;
  }

  // L2 Beginner: keeps bombs/50Ks for meaningful existing table points or enemy jokers
  if (level === 2) {
    let s = move.cards.length * 7 - move.mainRank * 1.1 + splitFourThreesBonus;
    if (move.bombTier > 0) {
      if (!isLead && isConfirmedAlly && rem.length > 0) {
        s -= 120;
      } else {
        const killingJoker =
          !isLead &&
          winningCombo.cards.some((c) => c.rank === 'BJ' || c.rank === 'SJ');
        s -= isLead
          ? 48
          : existingTablePoints >= 15 || killingJoker
            ? 6
            : 44;
      }
    } else if (!isLead && move.mainRank >= 15 && existingTablePoints < 10) {
      s -= 10;
    }
    if (!isLead && winningSeat !== null && belief.seatBeliefs[winningSeat].hasShownJoker) {
      const hasJoker = hand.some((c) => c.rank === 'BJ' || c.rank === 'SJ');
      if (hasJoker && obs.declaredSeat === null) s -= 22;
    }
    return s + (rng() - 0.5) * 3;
  }

  // L3+: Uses HandDecomposer structural delta
  const after = decomposeHand(rem, obs.viewerCanPlayFourTwosBomb, obs.config);
  const turnDelta = before.turnCount - after.turnCount;
  const strengthDelta = after.strengthScore - before.strengthScore;
  const minOppCards = getActiveMinOpponentCards(obs, belief);

  const turnWeight = level === 3 ? 12 : 16;
  const strengthWeight = level === 3 ? 0.65 : 0.95;
  let score =
    turnDelta * turnWeight +
    strengthDelta * strengthWeight +
    splitFourThreesBonus;
  if (level === 3) {
    score += (rng() - 0.5) * 5;
  }
  score -= after.leftoverBareTriples * 28;

  // Never break bombs / real 50K for normal plays (except valid split-four-threes opening)
  if (move.bombTier === 0) {
    if (after.bombs4.length < before.bombs4.length && !isSplitFourThreesOpening) {
      score -= 50;
    }
    if (after.real50Ks.length < before.real50Ks.length) score -= 38;
    if (after.jokerBomb === null && before.jokerBomb !== null) score -= 55;
  }

  // Strategic bomb & 50K discipline: value is driven by EXISTING table points, stopping enemy jokers, or endgame threat
  if (move.bombTier > 0) {
    const is50K = move.type === 'FAKE_50K' || move.type === 'REAL_50K';
    const bombCost =
      move.type === 'REAL_50K'
        ? 36
        : move.type === 'FAKE_50K'
          ? 28
          : move.bombTier * 16;

    if (isLead) {
      // Never throw away 50K or bombs on lead when > 3 cards left
      score -= bombCost + (rem.length > 3 ? 38 : 4);
    } else if (isConfirmedAlly && rem.length > 0) {
      // Strictly never friendly-fire bomb a confirmed 1v3 or 2v2 teammate!
      score -= 160;
    } else if (isLikelyAlly && rem.length > 0) {
      // Deter bombing a high-probability ally without over-folding
      score -= 45;
    } else {
      const wIsOpp =
        winningSeat === null || belief.seatBeliefs[winningSeat].opponentProb >= 0.45;
      const oppCards =
        winningSeat !== null ? obs.players[winningSeat].handCount : minOppCards;
      const emergencyStop = wIsOpp && oppCards <= 3;
      const winningHasJoker = winningCombo.cards.some(
        (c) => c.rank === 'BJ' || c.rank === 'SJ',
      );
      const viewerHasAnyJoker = hand.some(
        (c) => c.rank === 'BJ' || c.rank === 'SJ',
      );
      const killingEnemyJoker =
        winningHasJoker && (!viewerHasAnyJoker || obs.declaredSeat !== null);
      const trappingFake50K =
        move.type === 'REAL_50K' && winningCombo.type === 'FAKE_50K' && wIsOpp;

      // Capture value uses EXISTING points on the table (never count 50K's own 25 pts as profit!)
      const ptsValue = existingTablePoints * (level >= 4 ? 1.55 : 1.3);
      const beatingBomb =
        winningCombo.bombTier > 0 && wIsOpp ? 14 : 0;
      const jokerKillBonus =
        killingEnemyJoker && (existingTablePoints >= 5 || oppCards <= 5)
          ? 26
          : 0;
      const danger = emergencyStop ? 40 : wIsOpp && oppCards <= 5 ? 14 : 0;

      score += ptsValue + danger + beatingBomb + jokerKillBonus - bombCost;
      if (trappingFake50K) score += 18;

      if (
        is50K &&
        hasCleanNormalBeatingMove &&
        existingTablePoints < 20 &&
        !emergencyStop &&
        !killingEnemyJoker
      ) {
        // Strong discipline: if normal cards can beat it and pot isn't huge, preserve 50K!
        score -= 48;
      } else if (
        is50K &&
        existingTablePoints < 15 &&
        !emergencyStop &&
        !killingEnemyJoker &&
        !trappingFake50K
      ) {
        // Don't burn 50K on low-point tricks
        score -= move.type === 'REAL_50K' ? 38 : 28;
      }
    }
  }

  // L4/L5 Tribute urgency if 1st place is already taken!
  let tributeUrgency = 0;
  if (level >= 4 && obs.finishOrder.length >= 1) {
    const firstSeat = obs.finishOrder[0];
    if (belief.seatBeliefs[firstSeat].teammateProb >= 0.65) {
      // Partner took 1st! Avoiding 4th place is worth a 40-pt net tribute swing!
      tributeUrgency = 12;
    } else if (belief.seatBeliefs[firstSeat].opponentProb >= 0.65) {
      // Opponent took 1st; shedding fast still avoids losing extra trick points & protects partner
      tributeUrgency = 6;
    }
  }

  if (isLead) {
    if (move.type === 'AIRPLANE_TWO_SINGLES') {
      score += 22;
    } else if (move.type === 'AIRPLANE_PAIRS' || move.type === 'AIRPLANE_SINGLES') {
      score += 20;
    } else if (move.type === 'CONSECUTIVE_PAIRS') {
      score += 15;
    } else if (move.type === 'TRIPLE_PLUS_TWO_SINGLES') {
      score += 14;
    } else if (move.type === 'TRIPLE_PLUS_PAIR' || move.type === 'TRIPLE_PLUS_SINGLE') {
      score += 12;
    } else if (move.type === 'PAIR') {
      score += 6;
    }

    score -= move.mainRank * 1.2;
    score += tributeUrgency * (move.cards.length >= 2 ? 0.8 : 0.3);

    // L4: Protect 5/10/K from being stolen when leading non-boss combos (L5 uses CRN holdProb below without double-counting)
    if (level === 4 && move.bombTier === 0 && movePoints > 0 && rem.length > 2) {
      const isBoss = isBossNormalCombo(move, belief);
      if (!isBoss) {
        const riskFactor =
          move.type === 'SINGLE' || move.type === 'PAIR'
            ? 0.75
            : move.mainRank >= 11
              ? 0.2
              : 0.45;
        score -= movePoints * riskFactor;
      }
    }

    // L4/L5: Save boss singles (2, SJ, BJ) when opponents still have many cards
    if (level >= 4 && move.type === 'SINGLE' && move.mainRank >= 15 && rem.length > 4) {
      score -= (move.mainRank - 13) * 6;
    }

    // L4/L5: Silent dual-joker camouflage
    if (level >= 4 && belief.viewerLikelySoloSilent) {
      const isJoker = move.cards.some((c) => c.rank === 'BJ' || c.rank === 'SJ');
      if (isJoker && rem.length >= 9) {
        score -= 14;
      }
    }

    // L5: Opponent blocking when an opponent has 1 or 2 cards left (avoid feeding their exact card count!)
    if (level === 5) {
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        if (s !== obs.viewerSeat && belief.seatBeliefs[s].opponentProb >= 0.55) {
          const cnt = obs.players[s].handCount;
          if (cnt === 1 && move.type === 'SINGLE' && !isBossNormalCombo(move, belief)) {
            score -= 22; // Don't feed a single when opp has 1 card!
          }
          if (cnt === 2 && move.type === 'PAIR' && !isBossNormalCombo(move, belief)) {
            score -= 18;
          }
        }
      }

      // Feed confirmed partner at <= 2 cards
      if (obs.declaredSeat === null && !belief.viewerLikelySoloSilent) {
        const nextActive = findClockwiseNextActive(obs.viewerSeat, obs.finishOrder);
        if (
          nextActive !== null &&
          belief.seatBeliefs[nextActive].teammateProb >= 0.9 &&
          obs.players[nextActive].handCount <= 2 &&
          rem.length >= 4
        ) {
          if (obs.players[nextActive].handCount === 1 && move.type === 'SINGLE' && move.mainRank <= 10) {
            score += 24;
          }
          if (obs.players[nextActive].handCount === 2 && move.type === 'PAIR' && move.mainRank <= 10) {
            score += 24;
          }
        }
      }
    }
  } else {
    // Following
    const wSeat = winningSeat!;
    const wBelief = belief.seatBeliefs[wSeat];

    score += trickPoints * (0.9 + wBelief.opponentProb * 0.65) + tributeUrgency * 0.5;

    // L4/L5: Risk-adjusted point protection when following
    if (level >= 4 && move.bombTier === 0 && movePoints > 0) {
      const isBoss = isBossNormalCombo(move, belief);
      if (!isBoss) {
        score -= movePoints * 0.65;
      }
    }

    // Save high singles (2, SJ, BJ) on 0-pt tricks unless stopping opponent
    if (move.type === 'SINGLE' && move.mainRank >= 15 && trickPoints === 0 && minOppCards > 5) {
      score -= (move.mainRank - 13) * (level >= 4 ? 7.5 : 5);
    }

    // Teammate protection
    const teammateThresh = level === 3 ? 0.72 : 0.65;
    if (wBelief.teammateProb >= teammateThresh) {
      const teammateCount = obs.players[wSeat].handCount;
      if (teammateCount <= 4) {
        score -= 42;
      } else if (winningCombo.mainRank >= 12 || winningCombo.bombTier > 0) {
        score -= 32;
      } else {
        score -= 14;
      }
    }

    // Opponent suppression
    if (level >= 4 && wBelief.opponentProb >= 0.6) {
      if (obs.players[wSeat].handCount <= 4) {
        score += 28;
      }
      if (trickPoints >= 15) {
        score += 15;
      }
    }

    // L4/L5: Silent dual-joker camouflage
    if (level >= 4 && belief.viewerLikelySoloSilent) {
      const isJoker = move.cards.some((c) => c.rank === 'BJ' || c.rank === 'SJ');
      if (isJoker && trickPoints < 15 && minOppCards > 4) {
        score -= 15;
      }
    }
  }

  // L5 Expected-Value Tactical Rollout + Remaining Control Conservation
  if (level === 5 && move.bombTier === 0) {
    const holdProb = estimateHoldLeadProb(
      move,
      obs,
      belief,
      rng,
      7,
      preSampledWorlds,
    );
    const remHasBoss =
      after.bombCount > 0 ||
      after.fiftyKCount > 0 ||
      rem.some((c) => c.rankValue >= 15);

    if (isLead) {
      // Only push high-holdProb cards on lead if we are 1 move from finishing (turnCount <= 1)
      // or cleanly dumping a point-bearing combo safely; otherwise prefer saving controls!
      if (after.turnCount <= 1 && holdProb >= 0.7) {
        score += 24;
      } else if (move.mainRank >= 14 && rem.length > 3 && move.cards.length === 1) {
        score -= 10; // Keep A/2/Jokers as late control!
      }
      if (movePoints > 0 && rem.length > 2) {
        score += holdProb * movePoints * 0.45 - (1 - holdProb) * movePoints * 0.85;
      }
    } else {
      // Following: capture trickPoints * holdProb, penalize losing risked points or burning last control on small pot
      const expectedPointNet =
        holdProb * (trickPoints * 0.65) - (1 - holdProb) * movePoints * 0.9;
      score += expectedPointNet;
      if (after.turnCount <= 2 && holdProb >= 0.65) {
        score += 18; // Seize lead to close out!
      }
      if (!remHasBoss && trickPoints < 15 && minOppCards > 4 && move.mainRank >= 14) {
        score -= 12; // Don't spend our last control on a cheap trick
      }
    }
  }

  return score;
}

export function decideDeclaration(
  obs: PlayerObservation,
  level: AILevel,
  rng: () => number = Math.random,
): boolean {
  return evaluateDeclaration(obs, level, rng);
}

export function decideAction(
  obs: PlayerObservation,
  level: AILevel,
  rng: () => number = Math.random,
): AIAction {
  if (obs.phase !== 'PLAYING' || obs.currentTrick.currentTurn !== obs.viewerSeat) {
    throw new Error('AI called when not its playing turn');
  }

  const legalMoves = findAllLegalMoves(
    obs.viewerHand,
    obs.currentTrick.winningCombo,
    {
      canPlayFourTwosBomb: obs.viewerCanPlayFourTwosBomb,
      canPlaySingleThreeAsBomb: obs.viewerCanPlaySplitThreeBomb,
      mustIncludeCardId: obs.mustIncludeSpade3 ? 'S3' : undefined,
      config: obs.config,
    },
  );

  if (legalMoves.length === 0) {
    return { type: 'PASS' };
  }

  const before = decomposeHand(
    obs.viewerHand,
    obs.viewerCanPlayFourTwosBomb,
    obs.config,
  );
  const belief = buildBeliefState(obs);

  const hasCleanNormalBeatingMove =
    obs.currentTrick.winningCombo !== null &&
    legalMoves.some((m) => {
      if (m.bombTier > 0) return false;
      const remTest = removeCards(obs.viewerHand, m.cards);
      const afterTest = decomposeHand(
        remTest,
        obs.viewerCanPlayFourTwosBomb,
        obs.config,
      );
      return (
        afterTest.bombs4.length >= before.bombs4.length &&
        afterTest.real50Ks.length >= before.real50Ks.length &&
        (before.jokerBomb === null || afterTest.jokerBomb !== null)
      );
    });

  // L5 exact endgame solver
  if (
    level === 5 &&
    obs.currentTrick.winningCombo === null &&
    obs.viewerHand.length <= 8
  ) {
    const winMove = findGuaranteedWinLead(obs.viewerHand, obs, belief);
    if (winMove) {
      return { type: 'PLAY', cardIds: winMove.cards.map((c) => c.id) };
    }
  }

  let bestMove: Combo = legalMoves[0];
  let bestScore = -Infinity;

  if (level === 5) {
    const pre = legalMoves.map((m) => ({
      move: m,
      score: scoreMove(
        m,
        obs,
        before,
        belief,
        4,
        rng,
        hasCleanNormalBeatingMove,
      ),
    }));
    pre.sort((a, b) => b.score - a.score);
    const topDistinct: typeof pre = [];
    const seenCandidateShapes = new Set<string>();
    for (const item of pre) {
      const shapeKey = `${item.move.type}:${item.move.mainRank}:${item.move.length}`;
      if (seenCandidateShapes.has(shapeKey)) continue;
      seenCandidateShapes.add(shapeKey);
      topDistinct.push(item);
      if (topDistinct.length >= 8) break;
    }

    const sharedWorlds = sampleOpponentWorlds(obs, belief, rng, 7);
    for (const item of topDistinct) {
      const fullScore = scoreMove(
        item.move,
        obs,
        before,
        belief,
        5,
        rng,
        hasCleanNormalBeatingMove,
        sharedWorlds,
      );
      if (fullScore > bestScore) {
        bestScore = fullScore;
        bestMove = item.move;
      }
    }
  } else {
    for (const m of legalMoves) {
      const sc = scoreMove(
        m,
        obs,
        before,
        belief,
        level,
        rng,
        hasCleanNormalBeatingMove,
      );
      if (sc > bestScore) {
        bestScore = sc;
        bestMove = m;
      }
    }
  }

  // Decide whether to PASS when following
  if (obs.currentTrick.winningCombo !== null) {
    const winningSeat = obs.currentTrick.winningSeat!;
    const isDeclared1v3Ally =
      obs.declaredSeat !== null &&
      obs.declaredSeat !== obs.viewerSeat &&
      winningSeat !== obs.declaredSeat;
    const isConfirmedAlly =
      isDeclared1v3Ally ||
      obs.viewerKnownTeams.knownRoleBySeat[winningSeat] === 'TEAMMATE';

    // Hard rule: L2+ AI NEVER bombs/50Ks a confirmed 1v3 or 2v2 teammate unless closing out the round!
    if (
      level >= 2 &&
      isConfirmedAlly &&
      bestMove.bombTier > 0 &&
      obs.viewerHand.length > bestMove.cards.length
    ) {
      return { type: 'PASS' };
    }

    const wBelief = belief.seatBeliefs[winningSeat];
    const minOppCards = getActiveMinOpponentCards(obs, belief);
    const trickPts = obs.currentTrick.tablePoints;

    let passScore = 0;
    if (level === 1) {
      passScore = rng() < 0.25 ? 6 : -8;
    } else if (level === 2) {
      passScore = trickPts >= 10 ? -20 : -12;
    } else {
      const isStrongAlly =
        isConfirmedAlly || wBelief.teammateProb >= (level >= 4 ? 0.65 : 0.72);
      if (isStrongAlly && obs.players[winningSeat].handCount <= 4) {
        passScore = 28;
      } else if (isStrongAlly && trickPts < 15) {
        passScore = 15;
      } else if (
        level >= 4 &&
        isStrongAlly &&
        isBossNormalCombo(obs.currentTrick.winningCombo, belief)
      ) {
        passScore = 24;
      } else if (minOppCards <= 3 && wBelief.opponentProb > 0.55) {
        passScore = -30;
      } else if (trickPts >= 15) {
        passScore = -10;
      } else {
        passScore = 4;
      }
    }

    if (bestScore < passScore) {
      return { type: 'PASS' };
    }
  }

  return {
    type: 'PLAY',
    cardIds: bestMove.cards.map((c) => c.id),
  };
}

export function shouldDeclareQueenHighRedeal(
  obs: PlayerObservation,
  level: AILevel,
  rng: () => number = Math.random,
): boolean {
  if (!obs.viewerCanDeclareQueenHighRedeal) return false;
  if (level >= 2) return true;
  return rng() < 0.6;
}

export const AIEngine = {
  decideDeclaration,
  shouldDeclareQueenHighRedeal,
  decideAction,
  decomposeHand,
  buildBeliefState,
  evaluateDeclaration,
};
