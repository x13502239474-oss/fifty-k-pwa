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
import {
  evaluateActionsByRollout,
  evaluateDeclarationByRollout,
} from './RolloutEngine.js';
import type { BeliefState, HandPartition } from './types.js';

export type AIAction =
  | { type: 'PLAY'; cardIds: string[] }
  | { type: 'PASS' };

function removeCards(hand: readonly Card[], played: readonly Card[]): Card[] {
  const ids = new Set(played.map((c) => c.id));
  return hand.filter((c) => !ids.has(c.id));
}

function getUnseenRankCounts(belief: BeliefState): Map<number, number> {
  const counts = new Map<number, number>();
  for (const c of belief.unseenCards) {
    counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
  }
  return counts;
}

function getActiveMinOpponentCards(
  obs: PlayerObservation,
  belief: BeliefState,
): number {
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

function isConfirmedTeammateSeat(
  obs: PlayerObservation,
  seat: SeatIndex,
): boolean {
  if (seat === obs.viewerSeat) return false;
  if (obs.declaredSeat !== null) {
    return obs.declaredSeat !== obs.viewerSeat && seat !== obs.declaredSeat;
  }
  return obs.viewerKnownTeams.knownRoleBySeat[seat] === 'TEAMMATE';
}

function isBossNormalCombo(combo: Combo, belief: BeliefState): boolean {
  if (combo.bombTier > 0) return true;
  if (combo.type === 'SINGLE') {
    return !belief.unseenCards.some((c) => c.rankValue > combo.mainRank);
  }

  const counts = getUnseenRankCounts(belief);

  if (combo.type === 'PAIR') {
    for (const [r, cnt] of counts.entries()) {
      if (r <= 14 && r > combo.mainRank && cnt >= 2) return false;
    }
    return true;
  }

  if (combo.type === 'CONSECUTIVE_PAIRS') {
    const len = combo.length;
    const minStart = combo.mainRank - len + 2;
    for (let start = minStart; start <= 14 - len + 1; start++) {
      let ok = true;
      for (let r = start; r < start + len; r++) {
        if ((counts.get(r) ?? 0) < 2) {
          ok = false;
          break;
        }
      }
      if (ok) return false;
    }
    return true;
  }

  if (
    combo.type === 'TRIPLE' ||
    combo.type === 'TRIPLE_PLUS_SINGLE' ||
    combo.type === 'TRIPLE_PLUS_TWO_SINGLES' ||
    combo.type === 'TRIPLE_PLUS_PAIR'
  ) {
    for (const [r, cnt] of counts.entries()) {
      if (r <= 14 && r > combo.mainRank && cnt >= 3) return false;
    }
    return true;
  }

  if (
    combo.type === 'AIRPLANE_SINGLES' ||
    combo.type === 'AIRPLANE_TWO_SINGLES' ||
    combo.type === 'AIRPLANE_PAIRS'
  ) {
    const len = combo.length;
    const minStart = combo.mainRank - len + 2;
    for (let start = minStart; start <= 14 - len + 1; start++) {
      let ok = true;
      for (let r = start; r < start + len; r++) {
        if ((counts.get(r) ?? 0) < 3) {
          ok = false;
          break;
        }
      }
      if (ok) return false;
    }
    return true;
  }

  if (combo.type === 'FOUR_PLUS_TWO') {
    for (const [r, cnt] of counts.entries()) {
      if (r <= 14 && r > combo.mainRank && cnt === 4) return false;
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
 * Exact fast endgame solver when leading.
 * Lv.3 searches up to 8 cards (depth 4); Lv.4/5 search up to 10 cards (depth 5).
 */
function findGuaranteedWinLead(
  hand: readonly Card[],
  obs: PlayerObservation,
  belief: BeliefState,
  maxCards = 8,
  maxDepth = 4,
  depth = 0,
): Combo | null {
  if (hand.length === 0 || depth > maxDepth) return null;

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

  if (hand.length > maxCards) return null;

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

  const noEnemyBombThreat =
    !belief.possibleUnseenJokerBomb &&
    belief.maxPossibleUnseenBomb4Rank === 0 &&
    belief.possibleUnseenReal50KSuits === 0;

  for (const move of distinctLeads) {
    const rem = removeCards(hand, move.cards);
    if (rem.length === 0) return move;

    const guaranteed =
      isUnbeatableBomb(move, belief) ||
      (noEnemyBombThreat && isBossNormalCombo(move, belief));

    if (guaranteed) {
      const followUp = findGuaranteedWinLead(
        rem,
        obs,
        belief,
        maxCards,
        maxDepth,
        depth + 1,
      );
      if (followUp) return move;
    }
  }
  return null;
}

interface SampledWorldSeat {
  seat: SeatIndex;
  hand: Card[];
  isEnemy: boolean;
  isAlly: boolean;
}

type SampledWorld = SampledWorldSeat[];

function pickWeightedSeat(
  candidates: readonly SeatIndex[],
  weights: readonly number[],
  rng: () => number,
): SeatIndex {
  let total = 0;
  for (let i = 0; i < candidates.length; i++) total += weights[i];
  if (total <= 0) return candidates[Math.floor(rng() * candidates.length)];
  let r = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

/**
 * Samples belief-weighted opponent/teammate worlds (CRN shared across candidate moves).
 * Strictly uses only obs.players[s].handCount, belief.unseenCards, and belief.seatBeliefs.
 */
function sampleWorlds(
  obs: PlayerObservation,
  belief: BeliefState,
  rng: () => number,
  samples: number,
  weighted: boolean,
): SampledWorld[] {
  const otherSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => s !== obs.viewerSeat && obs.players[s].handCount > 0,
  );
  if (otherSeats.length === 0) return [];

  const unseenBJ = belief.unseenCards.find((c) => c.rank === 'BJ');
  const unseenSJ = belief.unseenCards.find((c) => c.rank === 'SJ');
  const basePool = belief.unseenCards.filter(
    (c) => !weighted || (c.rank !== 'BJ' && c.rank !== 'SJ'),
  );

  const worlds: SampledWorld[] = [];
  for (let i = 0; i < samples; i++) {
    const hands = new Map<SeatIndex, Card[]>();
    const remainingCap = new Map<SeatIndex, number>();
    for (const s of otherSeats) {
      hands.set(s, []);
      remainingCap.set(s, obs.players[s].handCount);
    }

    if (weighted) {
      if (unseenBJ) {
        const capSeats = otherSeats.filter((s) => (remainingCap.get(s) ?? 0) > 0);
        const w = capSeats.map((s) => belief.seatBeliefs[s].bigJokerProb);
        const pick = pickWeightedSeat(capSeats, w, rng);
        hands.get(pick)!.push(unseenBJ);
        remainingCap.set(pick, remainingCap.get(pick)! - 1);
      }
      if (unseenSJ) {
        const capSeats = otherSeats.filter((s) => (remainingCap.get(s) ?? 0) > 0);
        const w = capSeats.map((s) => belief.seatBeliefs[s].smallJokerProb);
        const pick = pickWeightedSeat(capSeats, w, rng);
        hands.get(pick)!.push(unseenSJ);
        remainingCap.set(pick, remainingCap.get(pick)! - 1);
      }
    }

    const pool = [...basePool];
    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      const t = pool[k];
      pool[k] = pool[j];
      pool[j] = t;
    }

    let offset = 0;
    const world: SampledWorld = [];
    for (const s of otherSeats) {
      const need = remainingCap.get(s) ?? 0;
      const arr = hands.get(s)!;
      for (let m = 0; m < need && offset < pool.length; m++) {
        arr.push(pool[offset++]);
      }
      const isEnemy = belief.seatBeliefs[s].opponentProb >= 0.45;
      const isAlly =
        isConfirmedTeammateSeat(obs, s) ||
        belief.seatBeliefs[s].teammateProb >= 0.72;
      world.push({ seat: s, hand: arr, isEnemy, isAlly });
    }
    worlds.push(world);
  }
  return worlds;
}

interface WorldEvalStats {
  holdProb: number;
  enemyNormalBeatProb: number;
  enemyBombBeatProb: number;
}

function evaluateMoveInWorlds(
  move: Combo,
  obs: PlayerObservation,
  belief: BeliefState,
  worlds: SampledWorld[],
): WorldEvalStats {
  if (worlds.length === 0 || isUnbeatableBomb(move, belief)) {
    return { holdProb: 1, enemyNormalBeatProb: 0, enemyBombBeatProb: 0 };
  }

  let beatenCount = 0;
  let normalBeatenCount = 0;
  let bombBeatenCount = 0;

  for (const world of worlds) {
    let normalBeaten = false;
    let bombBeaten = false;
    for (const entry of world) {
      if (!entry.isEnemy) continue;
      const responses = findAllLegalMoves(entry.hand, move, {
        canPlayFourTwosBomb: obs.declaredSeat !== null,
        config: obs.config,
      });
      if (responses.length > 0) {
        if (responses.some((r) => r.bombTier === 0)) {
          normalBeaten = true;
          break;
        } else {
          bombBeaten = true;
        }
      }
    }
    if (normalBeaten || bombBeaten) {
      beatenCount++;
      if (normalBeaten) normalBeatenCount++;
      else bombBeatenCount++;
    }
  }

  const n = worlds.length;
  return {
    holdProb: 1 - beatenCount / n,
    enemyNormalBeatProb: normalBeatenCount / n,
    enemyBombBeatProb: bombBeatenCount / n,
  };
}

function hasHighControl(part: HandPartition, rem: readonly Card[]): boolean {
  return (
    part.bombCount > 0 ||
    part.fiftyKCount > 0 ||
    rem.some((c) => c.rankValue >= 15)
  );
}

function scoreMove(
  move: Combo,
  obs: PlayerObservation,
  before: HandPartition,
  belief: BeliefState,
  level: AILevel,
  rng: () => number,
  hasCleanNormalBeatingMove = false,
  sharedWorlds?: SampledWorld[],
  allyCoverProb = 0,
): number {
  const hand = obs.viewerHand;
  const rem = removeCards(hand, move.cards);
  const winningSeat = obs.currentTrick.winningSeat;
  const winningCombo = obs.currentTrick.winningCombo;
  const isLead = winningCombo === null;

  if (rem.length === 0) {
    return 10000;
  }

  const existingTablePoints = obs.currentTrick.tablePoints;
  const movePoints = sumCardPoints(move.cards);
  const trickPoints = existingTablePoints + movePoints;

  const isSplitFourThreesOpening =
    obs.config.allowSplitFourThreesBomb &&
    !obs.eventLog.some((e) => e.type === 'PLAY' && e.seat === obs.viewerSeat) &&
    hand.filter((c) => c.rank === '3').length === 4 &&
    move.cards.filter((c) => c.rank === '3').length === 3;
  const splitFourThreesBonus = isSplitFourThreesOpening ? 20 : 0;

  const isConfirmedAlly =
    !isLead &&
    winningSeat !== null &&
    isConfirmedTeammateSeat(obs, winningSeat);
  const isLikelyAlly =
    !isLead &&
    winningSeat !== null &&
    (isConfirmedAlly || belief.seatBeliefs[winningSeat].teammateProb >= 0.78);

  const after = decomposeHand(rem, obs.viewerCanPlayFourTwosBomb, obs.config);
  const turnDelta = before.turnCount - after.turnCount;
  const strengthDelta = after.strengthScore - before.strengthScore;
  const minOppCards = getActiveMinOpponentCards(obs, belief);

  // Two-tier upward shift:
  // Lv.1 ≈ old Lv.3 (clean combo planning, preserves bombs, respects confirmed ally)
  // Lv.2 ≈ old Lv.4 (card counting, risk-adjusted point play, strong team discipline)
  // Lv.3 ≈ old Lv.5 (CRN MC, endgame solver, partner feed, blocking, silent dual-joker)
  // Lv.4 = Master (belief-weighted 14 worlds, positional 顶牌/放牌, strict 1v3 & 2v2 teamwork)
  // Lv.5 = Grandmaster (22 worlds, normal vs bomb threat EV, ally coverage, 2-ply closeout, tribute racing)
  const turnWeight =
    level === 1 ? 10 : level === 2 ? 14 : level === 3 ? 16 : level === 4 ? 17 : 18;
  const strengthWeight =
    level === 1 ? 0.5 : level === 2 ? 0.75 : level === 3 ? 0.9 : 1.0;

  let score =
    turnDelta * turnWeight +
    strengthDelta * strengthWeight +
    splitFourThreesBonus;
  if (level === 1) {
    score += (rng() - 0.5) * 7.5;
  } else if (level === 2) {
    score += (rng() - 0.5) * 2.0;
  }
  score -= after.leftoverBareTriples * (level >= 3 ? 30 : 24);

  // Preserve bombs / real 50K on ordinary plays (with smart FOUR_PLUS_TWO rules!)
  if (move.bombTier === 0) {
    const brokeBomb4 = after.bombs4.length < before.bombs4.length;
    if (move.type === 'FOUR_PLUS_TWO') {
      const remHasCtrl = hasHighControl(after, rem);
      const lowBody = move.mainRank <= 6;
      const kickersAreLowJunk = move.cards
        .filter((c) => c.rankValue !== move.mainRank)
        .every((c) => c.rankValue <= 9 && c.points === 0);
      if (isLead && after.turnCount <= 2 && remHasCtrl) {
        // Huge tempo closeout setup! Shedding 2 dead cards to go down to 1-2 turns
        score += 10;
      } else if (
        isLead &&
        lowBody &&
        kickersAreLowJunk &&
        turnDelta >= 2 &&
        remHasCtrl
      ) {
        score -= 18;
      } else if (
        !isLead &&
        winningCombo.type === 'FOUR_PLUS_TWO' &&
        (existingTablePoints >= 10 || minOppCards <= 6)
      ) {
        score -= 12;
      } else if (brokeBomb4) {
        score -= 42;
      }
    } else if (brokeBomb4 && !isSplitFourThreesOpening) {
      score -= 52;
    }
    if (after.real50Ks.length < before.real50Ks.length) score -= 40;
    if (after.jokerBomb === null && before.jokerBomb !== null) score -= 58;
  }

  // Strategic bomb & 50K discipline
  if (move.bombTier > 0) {
    const is50K = move.type === 'FAKE_50K' || move.type === 'REAL_50K';
    const bombCost =
      move.type === 'REAL_50K'
        ? 36
        : move.type === 'FAKE_50K'
          ? 28
          : move.bombTier * 16;

    if (isLead) {
      score -= bombCost + (rem.length > 3 ? 40 : 4);
    } else if (isConfirmedAlly && rem.length > 0) {
      // Strictly never friendly-fire bomb a confirmed 1v3 or 2v2 teammate!
      score -= 180;
    } else if (isLikelyAlly && rem.length > 0) {
      score -= level >= 4 ? 62 : 48;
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

      const ptsValue = existingTablePoints * (level >= 4 ? 1.6 : level >= 2 ? 1.45 : 1.2);
      const beatingBomb = winningCombo.bombTier > 0 && wIsOpp ? 16 : 0;
      const jokerKillBonus =
        killingEnemyJoker && (existingTablePoints >= 5 || oppCards <= 5)
          ? 28
          : 0;
      const danger = emergencyStop ? 46 : wIsOpp && oppCards <= 5 ? 16 : 0;

      // L5: If a teammate can likely beat the enemy normally, hesitate to burn a bomb on moderate pot
      const allyCoverPenalty =
        level === 5 && !emergencyStop && existingTablePoints < 20
          ? allyCoverProb * 18
          : 0;

      score += ptsValue + danger + beatingBomb + jokerKillBonus - bombCost - allyCoverPenalty;
      if (trappingFake50K) score += 20;

      if (
        is50K &&
        hasCleanNormalBeatingMove &&
        existingTablePoints < 20 &&
        !emergencyStop &&
        !killingEnemyJoker
      ) {
        score -= 52;
      } else if (
        is50K &&
        existingTablePoints < 15 &&
        !emergencyStop &&
        !killingEnemyJoker &&
        !trappingFake50K
      ) {
        score -= move.type === 'REAL_50K' ? 40 : 30;
      }
    }
  }

  // Tribute urgency when 1st place is already decided!
  let tributeUrgency = 0;
  if (level >= 2 && obs.finishOrder.length >= 1) {
    const firstSeat = obs.finishOrder[0];
    if (
      isConfirmedTeammateSeat(obs, firstSeat) ||
      belief.seatBeliefs[firstSeat].teammateProb >= 0.65
    ) {
      // Partner already finished 1st! Avoiding 4th place saves a 40-pt net tribute swing!
      tributeUrgency = level >= 4 ? 18 : 12;
    } else if (belief.seatBeliefs[firstSeat].opponentProb >= 0.65) {
      tributeUrgency = level >= 4 ? 9 : 6;
    }
  }

  const nextActive = findClockwiseNextActive(obs.viewerSeat, obs.finishOrder);
  const nextIsConfirmedAlly =
    nextActive !== null && isConfirmedTeammateSeat(obs, nextActive);
  const nextIsLikelyAlly =
    nextActive !== null &&
    (nextIsConfirmedAlly || belief.seatBeliefs[nextActive].teammateProb >= 0.85);
  const nextIsLikelyEnemy =
    nextActive !== null &&
    (obs.declaredSeat === nextActive ||
      belief.seatBeliefs[nextActive].opponentProb >= 0.65);

  if (isLead) {
    if (move.type === 'AIRPLANE_TWO_SINGLES') {
      score += 24;
    } else if (move.type === 'AIRPLANE_PAIRS' || move.type === 'AIRPLANE_SINGLES') {
      score += 21;
    } else if (move.type === 'CONSECUTIVE_PAIRS') {
      score += 16;
    } else if (move.type === 'TRIPLE_PLUS_TWO_SINGLES') {
      score += 15;
    } else if (move.type === 'TRIPLE_PLUS_PAIR' || move.type === 'TRIPLE_PLUS_SINGLE') {
      score += 12;
    } else if (move.type === 'FOUR_PLUS_TWO') {
      score += 10;
    } else if (move.type === 'PAIR') {
      score += 6;
    }

    score -= move.mainRank * 1.25;
    score += tributeUrgency * (move.cards.length >= 2 ? 0.9 : 0.35);

    // Risk-adjusted point protection on leads (L2-L4; L5 uses world holdProb)
    if (level >= 2 && level <= 4 && move.bombTier === 0 && movePoints > 0 && rem.length > 2) {
      const isBoss = isBossNormalCombo(move, belief);
      if (!isBoss) {
        const riskFactor =
          move.type === 'SINGLE' || move.type === 'PAIR'
            ? 0.8
            : move.mainRank >= 11
              ? 0.2
              : 0.45;
        score -= movePoints * riskFactor;
      }
    }

    // Preserve boss singles (2, SJ, BJ) when opponents still have many cards
    if (level >= 2 && move.type === 'SINGLE' && move.mainRank >= 15 && rem.length > 4) {
      score -= (move.mainRank - 13) * (level >= 4 ? 7.5 : 6);
    }

    // Silent dual-joker camouflage
    if (level >= 2 && belief.viewerLikelySoloSilent) {
      const isJoker = move.cards.some((c) => c.rank === 'BJ' || c.rank === 'SJ');
      if (isJoker && rem.length >= 9) {
        score -= 16;
      }
    }

    // Opponent blocking (L3+): never feed the exact card count of a dangerous enemy
    if (level >= 3) {
      for (const s of [0, 1, 2, 3] as SeatIndex[]) {
        if (s !== obs.viewerSeat && belief.seatBeliefs[s].opponentProb >= 0.55) {
          const cnt = obs.players[s].handCount;
          if (cnt === 1 && move.type === 'SINGLE' && !isBossNormalCombo(move, belief)) {
            score -= level >= 4 ? 46 : 28;
          }
          if (cnt === 2 && move.type === 'PAIR' && !isBossNormalCombo(move, belief)) {
            score -= level >= 4 ? 36 : 22;
          }
        }
      }
    }

    // Positional gatekeeping (顶牌 / 守门员, L4+): sitting right before a likely/declared enemy
    if (level >= 4 && nextActive !== null && nextIsLikelyEnemy && move.bombTier === 0) {
      const enemyCnt = obs.players[nextActive].handCount;
      if (enemyCnt >= 3 && move.type === 'SINGLE') {
        if (move.mainRank <= 6 && enemyCnt <= 5) {
          score -= 16; // Avoid letting enemy dump tiny junk free
        } else if (move.mainRank >= 10 && move.mainRank <= 13 && enemyCnt >= 4) {
          score += 7; // Mild 顶牌 pressure (J/Q/K forces enemy controls)
        }
      }
    }

    // Partner feeding (喂下家, BOTH 2v2 AND 1v3! L3+)
    if (
      level >= 3 &&
      nextActive !== null &&
      nextIsLikelyAlly &&
      !belief.viewerLikelySoloSilent &&
      move.bombTier === 0 &&
      rem.length >= 1
    ) {
      const allyCnt = obs.players[nextActive].handCount;
      const confidentFeed = nextIsConfirmedAlly ? 1.0 : 0.7;
      if (allyCnt === 1 && move.type === 'SINGLE' && move.mainRank <= 11) {
        // Strong feed: lead lowest single to send partner out!
        score += (level >= 4 ? 62 : 34) * confidentFeed - move.mainRank * 1.1;
      } else if (allyCnt === 2 && move.type === 'PAIR' && move.mainRank <= 11) {
        score += (level >= 4 ? 56 : 30) * confidentFeed - move.mainRank * 0.9;
      } else if (allyCnt === 2 && move.type === 'SINGLE' && move.mainRank <= 10) {
        score += 12 * confidentFeed;
      } else if (allyCnt === 3 && move.type === 'TRIPLE' && move.mainRank <= 11) {
        score += 22 * confidentFeed;
      } else if (
        level >= 4 &&
        nextIsConfirmedAlly &&
        allyCnt <= 5 &&
        after.turnCount >= 3 &&
        (move.type === 'SINGLE' || move.type === 'PAIR') &&
        move.mainRank <= 9 &&
        movePoints === 0
      ) {
        score += 10; // Gentle pass-over to let close partner take lead
      }
    }
  } else {
    // Following
    const wSeat = winningSeat!;
    const wBelief = belief.seatBeliefs[wSeat];

    score += trickPoints * (0.85 + wBelief.opponentProb * 0.7) + tributeUrgency * 0.55;

    // Risk-adjusted point protection when following
    if (level >= 2 && move.bombTier === 0 && movePoints > 0) {
      const isBoss = isBossNormalCombo(move, belief);
      if (!isBoss) {
        score -= movePoints * 0.7;
      }
    }

    // Save high singles (2, SJ, BJ) on tiny pots when opponents still have plenty of cards
    if (move.type === 'SINGLE' && move.mainRank >= 15 && trickPoints === 0 && minOppCards > 5) {
      score -= (move.mainRank - 13) * (level >= 4 ? 9 : 6.5);
    }

    // Teammate protection (escalated heavily vs old AI!)
    const teammateThresh = level === 1 ? 0.85 : level === 2 ? 0.72 : 0.62;
    if (isConfirmedAlly || wBelief.teammateProb >= teammateThresh) {
      const allyCards = obs.players[wSeat].handCount;
      const mult = isConfirmedAlly ? 1.0 : 0.72;
      if (allyCards <= 5) {
        score -= (level >= 4 ? 85 : 58) * mult;
      } else if (winningCombo.mainRank >= 11 || winningCombo.bombTier > 0) {
        score -= (level >= 4 ? 68 : 44) * mult;
      } else {
        score -= (level >= 4 ? 42 : 24) * mult;
      }
      // If partner just took a point trick, don't rob them unless critical!
      if (existingTablePoints >= 10 && level >= 3) {
        score -= 22 * mult;
      }
    }

    // Opponent suppression
    if (level >= 2 && wBelief.opponentProb >= 0.58) {
      if (obs.players[wSeat].handCount <= 4) {
        score += level >= 4 ? 36 : 26;
      } else if (obs.players[wSeat].handCount <= 6 && level >= 4) {
        score += 12;
      }
      if (trickPoints >= 15) {
        score += level >= 4 ? 20 : 14;
      } else if (trickPoints >= 10 && level >= 4) {
        score += 10;
      }
    }

    // L5: Avoid burning a big card if a confirmed/likely ally could probably cover naturally
    if (
      level === 5 &&
      !isConfirmedAlly &&
      move.bombTier === 0 &&
      move.mainRank >= 15 &&
      existingTablePoints < 15 &&
      minOppCards > 4 &&
      allyCoverProb >= 0.55
    ) {
      score -= 12 * allyCoverProb;
    }

    // Silent dual-joker camouflage
    if (level >= 2 && belief.viewerLikelySoloSilent) {
      const isJoker = move.cards.some((c) => c.rank === 'BJ' || c.rank === 'SJ');
      if (isJoker && trickPoints < 15 && minOppCards > 4) {
        score -= 18;
      }
    }
  }

  // World-sampled tactical EV rollout (Lv.3 uses 7 uniform worlds, Lv.4 uses 14 weighted worlds, Lv.5 uses 22 weighted worlds)
  if (level >= 3 && sharedWorlds && sharedWorlds.length > 0 && move.bombTier === 0) {
    const stats = evaluateMoveInWorlds(move, obs, belief, sharedWorlds);
    const holdProb = stats.holdProb;
    const remHasBoss = hasHighControl(after, rem);

    if (isLead) {
      if (after.turnCount <= 1 && holdProb >= 0.65) {
        score += level >= 4 ? 30 : 24;
      } else if (
        level >= 5 &&
        after.turnCount <= 2 &&
        holdProb >= 0.72 &&
        rem.length <= 7
      ) {
        const winSeq = findGuaranteedWinLead(rem, obs, belief, 7, 3);
        if (winSeq) score += 28;
      } else if (move.mainRank >= 14 && rem.length > 3 && move.cards.length === 1) {
        score -= 10;
      }
      if (movePoints > 0 && rem.length > 2) {
        const threat =
          level === 5
            ? stats.enemyNormalBeatProb * 0.95 + stats.enemyBombBeatProb * 0.45
            : 1 - holdProb;
        score += holdProb * movePoints * 0.45 - threat * movePoints * 0.9;
      }
    } else {
      const expectedPointNet =
        holdProb * (trickPoints * 0.7) - (1 - holdProb) * movePoints * 0.95;
      score += expectedPointNet;
      if (after.turnCount <= 2 && holdProb >= 0.62) {
        score += level >= 4 ? 24 : 18;
      }
      if (!remHasBoss && trickPoints < 15 && minOppCards > 4 && move.mainRank >= 14) {
        score -= 15;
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
  if (level <= 3) {
    return evaluateDeclaration(obs, level, rng);
  }
  // L4 / L5: Fast sanity pre-filter, then true PIMC rollout EV comparison!
  const analysis = decomposeHand(obs.viewerHand, true, obs.config);
  const hasDual =
    obs.viewerHand.some((c) => c.rank === 'BJ') &&
    obs.viewerHand.some((c) => c.rank === 'SJ');
  const hasJoker = obs.viewerHand.some(
    (c) => c.rank === 'BJ' || c.rank === 'SJ',
  );
  // Skip rollout only for obviously weak hands that could never win 1v3
  if (
    !hasDual &&
    analysis.turnCount >= 8 &&
    analysis.bombCount + analysis.fiftyKCount < 2
  ) {
    return false;
  }
  if (
    !hasJoker &&
    analysis.turnCount >= 7 &&
    analysis.bombCount + analysis.fiftyKCount < 2
  ) {
    return false;
  }
  const belief = buildBeliefState(obs);
  return evaluateDeclarationByRollout(
    obs,
    belief,
    level === 5 ? 20 : 12,
    rng,
  );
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

  // Exact endgame solver when leading (L3: ≤8 cards, L4/L5: ≤10 cards)
  if (level >= 3 && obs.currentTrick.winningCombo === null) {
    const maxC = level >= 4 ? 10 : 8;
    const maxD = level >= 4 ? 5 : 4;
    if (obs.viewerHand.length <= maxC) {
      const winMove = findGuaranteedWinLead(
        obs.viewerHand,
        obs,
        belief,
        maxC,
        maxD,
      );
      if (winMove) {
        return { type: 'PLAY', cardIds: winMove.cards.map((c) => c.id) };
      }
    }
  }

  // Instant finish shortcut (any level)
  for (const m of legalMoves) {
    if (m.cards.length === obs.viewerHand.length) {
      return { type: 'PLAY', cardIds: m.cards.map((c) => c.id) };
    }
  }

  // L4 (Master) & L5 (Grandmaster): True PIMC full-round Monte Carlo rollouts!
  if (level >= 4) {
    const winningSeat = obs.currentTrick.winningSeat;
    const winningCombo = obs.currentTrick.winningCombo;
    const isConfirmedAlly =
      winningCombo !== null &&
      winningSeat !== null &&
      isConfirmedTeammateSeat(obs, winningSeat);

    // Filter out illegal-feeling friendly-fire bombs against confirmed ally (non-finishing)
    const safeMoves = legalMoves.filter(
      (m) => !(isConfirmedAlly && m.bombTier > 0),
    );
    if (safeMoves.length === 0) {
      return { type: 'PASS' };
    }

    // Rank moves with strong L3 heuristic prior to pick a diverse shortlist
    const ranked = safeMoves
      .map((m) => ({
        move: m,
        prior: scoreMove(
          m,
          obs,
          before,
          belief,
          3,
          () => 0.5,
          hasCleanNormalBeatingMove,
        ),
      }))
      .sort((a, b) => b.prior - a.prior);

    const maxPlayCandidates = level === 5 ? 7 : 5;
    const shortlist: Combo[] = [];
    const seenShapes = new Set<string>();
    const addCandidate = (m: Combo) => {
      if (shortlist.length >= maxPlayCandidates) return;
      const key = `${m.type}:${m.mainRank}:${m.length}`;
      if (seenShapes.has(key)) return;
      seenShapes.add(key);
      shortlist.push(m);
    };

    for (const item of ranked) {
      addCandidate(item.move);
      if (shortlist.length >= maxPlayCandidates) break;
    }

    // Ensure key tactical moves are always evaluated in the rollout shortlist
    const nextActive = findClockwiseNextActive(obs.viewerSeat, obs.finishOrder);
    if (winningCombo === null && nextActive !== null) {
      const nextCnt = obs.players[nextActive].handCount;
      if (isConfirmedTeammateSeat(obs, nextActive)) {
        if (nextCnt === 1) {
          const lowSingle = safeMoves
            .filter((m) => m.type === 'SINGLE')
            .sort((a, b) => a.mainRank - b.mainRank)[0];
          if (lowSingle) addCandidate(lowSingle);
        } else if (nextCnt === 2) {
          const lowPair = safeMoves
            .filter((m) => m.type === 'PAIR')
            .sort((a, b) => a.mainRank - b.mainRank)[0];
          if (lowPair) addCandidate(lowPair);
        }
      }
    }
    // Always let rollout compare best 50K/bomb when following non-ally
    if (winningCombo !== null && !isConfirmedAlly) {
      const bestBomb = ranked.find((r) => r.move.bombTier > 0)?.move;
      if (bestBomb) addCandidate(bestBomb);
    }

    const actions: AIAction[] = shortlist.map((m) => ({
      type: 'PLAY',
      cardIds: m.cards.map((c) => c.id),
    }));
    if (winningCombo !== null) {
      actions.push({ type: 'PASS' });
    }

    // Fast path: only 1 possible action
    if (actions.length === 1) {
      return actions[0];
    }

    const worldCount = level === 5 ? 24 : 10;
    const rolloutResults = evaluateActionsByRollout(
      obs,
      belief,
      actions,
      worldCount,
      rng,
    );

    // Small heuristic tie-breaker for near-equal rollout EV (avoids jitter on 0-EV ties)
    const priorByKey = new Map<string, number>();
    for (const item of ranked) {
      priorByKey.set(item.move.cards.map((c) => c.id).join(','), item.prior);
    }

    let bestAct = rolloutResults[0].action;
    let bestCombined = -Infinity;
    for (const r of rolloutResults) {
      const key =
        r.action.type === 'PLAY' ? r.action.cardIds.join(',') : 'PASS';
      const priorBonus =
        r.action.type === 'PLAY'
          ? (priorByKey.get(key) ?? 0) * 0.04
          : isConfirmedAlly
            ? 1.5
            : 0;
      const combined = r.avgDelta + priorBonus;
      if (combined > bestCombined) {
        bestCombined = combined;
        bestAct = r.action;
      }
    }

    return bestAct;
  }

  let bestMove: Combo = legalMoves[0];
  let bestScore = -Infinity;

  if (level === 3) {
    // Fast pre-rank with L2 heuristics + 7 shared worlds (proven strong L3 tier!)
    const pre = legalMoves.map((m) => ({
      move: m,
      score: scoreMove(
        m,
        obs,
        before,
        belief,
        2,
        () => 0.5,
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
      if (topDistinct.length >= 7) break;
    }

    const sharedWorlds = sampleWorlds(obs, belief, rng, 7, false);
    for (const item of topDistinct) {
      const fullScore = scoreMove(
        item.move,
        obs,
        before,
        belief,
        3,
        rng,
        hasCleanNormalBeatingMove,
        sharedWorlds,
        0,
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
    const winningCombo = obs.currentTrick.winningCombo;
    const isConfirmedAlly = isConfirmedTeammateSeat(obs, winningSeat);
    const canFinishNow = bestMove.cards.length === obs.viewerHand.length;

    // HARD RULE 1: L1+ AI NEVER bombs/50Ks a confirmed 1v3 or 2v2 teammate unless closing out right now!
    if (isConfirmedAlly && bestMove.bombTier > 0 && !canFinishNow) {
      return { type: 'PASS' };
    }

    // HARD RULE 2: L3+ strict teammate discipline — don't smash a confirmed teammate's winning trick!
    if (level >= 3 && isConfirmedAlly && !canFinishNow) {
      const allyCards = obs.players[winningSeat].handCount;
      const trickPts = obs.currentTrick.tablePoints;
      const minOppCards = getActiveMinOpponentCards(obs, belief);

      // Check if an enemy sitting right after us threatens to go out immediately
      const nextActive = findClockwiseNextActive(obs.viewerSeat, obs.finishOrder);
      const emergencyStopBehind =
        nextActive !== null &&
        nextActive !== winningSeat &&
        belief.seatBeliefs[nextActive].opponentProb >= 0.55 &&
        obs.players[nextActive].handCount <= 2 &&
        winningCombo.bombTier === 0 &&
        winningCombo.mainRank <= 11;

      const guaranteedWinAfter =
        level >= 4 &&
        bestMove.bombTier === 0 &&
        obs.viewerHand.length - bestMove.cards.length <= 7 &&
        findGuaranteedWinLead(
          removeCards(obs.viewerHand, bestMove.cards),
          obs,
          belief,
          7,
          4,
        ) !== null;

      // Allow takeover ONLY for: instant win (checked above), guaranteed win sequence, emergency block vs 1-2 card enemy,
      // or covering a very weak low card on a >= 10pt pot when ally still has plenty of cards!
      const weakLowLeadNeedsCover =
        allyCards >= 5 &&
        winningCombo.bombTier === 0 &&
        winningCombo.mainRank <= 8 &&
        (trickPts >= 10 || (minOppCards <= 3 && !emergencyStopBehind));

      if (!emergencyStopBehind && !guaranteedWinAfter && !weakLowLeadNeedsCover) {
        return { type: 'PASS' };
      }
    }

    const wBelief = belief.seatBeliefs[winningSeat];
    const minOppCards = getActiveMinOpponentCards(obs, belief);
    const trickPts = obs.currentTrick.tablePoints;

    let passScore = 0;
    if (level === 1) {
      if (isConfirmedAlly && obs.players[winningSeat].handCount <= 4) {
        passScore = 22;
      } else if (isConfirmedAlly && trickPts < 15) {
        passScore = 10;
      } else {
        passScore = 0;
      }
    } else if (level === 2) {
      const isStrongAlly = isConfirmedAlly || wBelief.teammateProb >= 0.72;
      if (isStrongAlly && obs.players[winningSeat].handCount <= 4) {
        passScore = 28;
      } else if (isStrongAlly && trickPts < 15) {
        passScore = 14;
      } else if (minOppCards <= 3 && wBelief.opponentProb > 0.55) {
        passScore = -28;
      } else if (trickPts >= 15) {
        passScore = -10;
      } else {
        passScore = 4;
      }
    } else {
      const isStrongAlly =
        isConfirmedAlly || wBelief.teammateProb >= (level >= 4 ? 0.62 : 0.68);
      if (isStrongAlly && obs.players[winningSeat].handCount <= 5) {
        passScore = 42;
      } else if (isStrongAlly && trickPts < 15) {
        passScore = 28;
      } else if (
        isStrongAlly &&
        isBossNormalCombo(winningCombo, belief)
      ) {
        passScore = 36;
      } else if (minOppCards <= 3 && wBelief.opponentProb > 0.55) {
        passScore = -34;
      } else if (trickPts >= 15) {
        passScore = -12;
      } else {
        passScore = 6;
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
  return rng() < 0.75;
}

export const AIEngine = {
  decideDeclaration,
  shouldDeclareQueenHighRedeal,
  decideAction,
  decomposeHand,
  buildBeliefState,
  evaluateDeclaration,
};
