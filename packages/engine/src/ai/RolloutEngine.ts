import { getSuitOrder, sumCardPoints } from '../CardEngine.js';
import { getBombTier } from '../BombEngine.js';
import { evaluateCombo } from '../HandEvaluator.js';
import { calculateSettlement } from '../ScoreEngine.js';
import { findClockwiseNextActive } from '../TrickEngine.js';
import type {
  Card,
  Combo,
  PlayerObservation,
  SeatIndex,
  TrueTeamInfo,
} from '../types.js';
import type { AIAction } from './AIEngine.js';
import type { BeliefState } from './types.js';

function removeCardsFast(hand: readonly Card[], played: readonly Card[]): Card[] {
  const n = played.length;
  if (n === 1) {
    const id0 = played[0].id;
    return hand.filter((c) => c.id !== id0);
  }
  if (n === 2) {
    const id0 = played[0].id;
    const id1 = played[1].id;
    return hand.filter((c) => c.id !== id0 && c.id !== id1);
  }
  const ids = new Set<string>();
  for (let i = 0; i < n; i++) ids.add(played[i].id);
  return hand.filter((c) => !ids.has(c.id));
}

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

interface DeterminizedWorld {
  hands: [Card[], Card[], Card[], Card[]];
  trueTeamInfo: TrueTeamInfo;
  teamOfSeat: [0 | 1, 0 | 1, 0 | 1, 0 | 1];
}

function getTeamOfSeat(info: TrueTeamInfo): [0 | 1, 0 | 1, 0 | 1, 0 | 1] {
  const arr: [0 | 1, 0 | 1, 0 | 1, 0 | 1] = [1, 1, 1, 1];
  for (const s of info.teamA) arr[s] = 0;
  return arr;
}

function buildDeterminizedWorld(
  obs: PlayerObservation,
  belief: BeliefState,
  rng: () => number,
  forcedDeclaredSeat?: SeatIndex | null,
): DeterminizedWorld {
  const viewer = obs.viewerSeat;
  const hands: [Card[], Card[], Card[], Card[]] = [[], [], [], []];
  hands[viewer] = [...obs.viewerHand];

  const otherSeats = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => s !== viewer && obs.players[s].handCount > 0,
  );
  const remainingCap = [0, 0, 0, 0];
  for (const s of otherSeats) remainingCap[s] = obs.players[s].handCount;

  const unseenBJ = belief.unseenCards.find((c) => c.rank === 'BJ');
  const unseenSJ = belief.unseenCards.find((c) => c.rank === 'SJ');
  const pool: Card[] = [];
  for (const c of belief.unseenCards) {
    if (c.rank !== 'BJ' && c.rank !== 'SJ') pool.push(c);
  }

  let bjHolder: SeatIndex = viewer;
  let sjHolder: SeatIndex = viewer;
  if (obs.viewerHand.some((c) => c.rank === 'BJ')) bjHolder = viewer;
  else if (obs.publicPlayedJokers.bigJokerBy !== null)
    bjHolder = obs.publicPlayedJokers.bigJokerBy;
  if (obs.viewerHand.some((c) => c.rank === 'SJ')) sjHolder = viewer;
  else if (obs.publicPlayedJokers.smallJokerBy !== null)
    sjHolder = obs.publicPlayedJokers.smallJokerBy;

  if (unseenBJ && otherSeats.length > 0) {
    const capSeats = otherSeats.filter((s) => remainingCap[s] > 0);
    const pick = pickWeightedSeat(
      capSeats,
      capSeats.map((s) => belief.seatBeliefs[s].bigJokerProb),
      rng,
    );
    hands[pick].push(unseenBJ);
    remainingCap[pick]--;
    bjHolder = pick;
  }
  if (unseenSJ && otherSeats.length > 0) {
    const capSeats = otherSeats.filter((s) => remainingCap[s] > 0);
    const pick = pickWeightedSeat(
      capSeats,
      capSeats.map((s) => belief.seatBeliefs[s].smallJokerProb),
      rng,
    );
    hands[pick].push(unseenSJ);
    remainingCap[pick]--;
    sjHolder = pick;
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = pool[i];
    pool[i] = pool[j];
    pool[j] = t;
  }

  let offset = 0;
  for (const s of otherSeats) {
    const need = remainingCap[s];
    for (let k = 0; k < need && offset < pool.length; k++) {
      hands[s].push(pool[offset++]);
    }
  }

  const declSeat =
    forcedDeclaredSeat !== undefined ? forcedDeclaredSeat : obs.declaredSeat;
  const dualJokerSeat = bjHolder === sjHolder ? bjHolder : null;

  let trueTeamInfo: TrueTeamInfo;
  if (declSeat !== null) {
    const teamB = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => s !== declSeat);
    trueTeamInfo = {
      mode: 'DECLARED_1V3',
      teamA: [declSeat],
      teamB,
      declaredSeat: declSeat,
      dualJokerSeat,
      bigJokerHolder: bjHolder,
      smallJokerHolder: sjHolder,
    };
  } else if (dualJokerSeat !== null) {
    const teamB = ([0, 1, 2, 3] as SeatIndex[]).filter(
      (s) => s !== dualJokerSeat,
    );
    trueTeamInfo = {
      mode: 'SILENT_DUAL_JOKER_1V3',
      teamA: [dualJokerSeat],
      teamB,
      declaredSeat: null,
      dualJokerSeat,
      bigJokerHolder: bjHolder,
      smallJokerHolder: sjHolder,
    };
  } else {
    const teamA: SeatIndex[] = [bjHolder, sjHolder];
    const teamB = ([0, 1, 2, 3] as SeatIndex[]).filter(
      (s) => !teamA.includes(s),
    );
    trueTeamInfo = {
      mode: 'NORMAL_2V2',
      teamA,
      teamB,
      declaredSeat: null,
      dualJokerSeat: null,
      bigJokerHolder: bjHolder,
      smallJokerHolder: sjHolder,
    };
  }

  return {
    hands,
    trueTeamInfo,
    teamOfSeat: getTeamOfSeat(trueTeamInfo),
  };
}

function makeFastCombo(
  type: Combo['type'],
  cards: Card[],
  mainRank: number,
  length: number,
  suitOrder?: number,
): Combo {
  return {
    type,
    cards,
    mainRank,
    length,
    suitOrder,
    bombTier: getBombTier(type),
  };
}

function bucketHand(hand: readonly Card[]): Card[][] {
  const b: Card[][] = new Array(18);
  for (let r = 3; r <= 17; r++) b[r] = [];
  for (let i = 0; i < hand.length; i++) {
    b[hand[i].rankValue].push(hand[i]);
  }
  return b;
}

function findLowestKickers(
  buckets: Card[][],
  excludeStart: number,
  excludeEnd: number,
  count: number,
  allowTwo: boolean,
  protectedIds: Set<string>,
  mustCard: Card | null,
): Card[] | null {
  const out: Card[] = [];
  const usedIds = new Set<string>();
  if (mustCard) {
    if (
      mustCard.rankValue >= excludeStart &&
      mustCard.rankValue <= excludeEnd
    ) {
      return null;
    }
    if (!allowTwo && mustCard.rankValue === 15) return null;
    out.push(mustCard);
    usedIds.add(mustCard.id);
    if (out.length === count) return out;
  }

  const maxR = allowTwo ? 15 : 14;
  // Pass 1: genuine singletons (prefer non-50K-protected, lowest rank)
  for (let r = 3; r <= maxR; r++) {
    if (r >= excludeStart && r <= excludeEnd) continue;
    const list = buckets[r];
    if (list.length !== 1) continue;
    const c = list[0];
    if (usedIds.has(c.id) || protectedIds.has(c.id)) continue;
    out.push(c);
    usedIds.add(c.id);
    if (out.length === count) return out;
  }
  // Pass 2: pick from pairs (avoid splitting bombs)
  for (let r = 3; r <= maxR; r++) {
    if (r >= excludeStart && r <= excludeEnd) continue;
    const list = buckets[r];
    if (list.length !== 2) continue;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (usedIds.has(c.id) || protectedIds.has(c.id)) continue;
      out.push(c);
      usedIds.add(c.id);
      if (out.length === count) return out;
    }
  }
  // Pass 3: any remaining non-body card (including jokers or protected cards if desperate)
  for (let r = 3; r <= 17; r++) {
    if (!allowTwo && r === 15) continue;
    if (r >= excludeStart && r <= excludeEnd) continue;
    const list = buckets[r];
    if (list.length === 4 && r <= 14) continue;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (usedIds.has(c.id)) continue;
      out.push(c);
      usedIds.add(c.id);
      if (out.length === count) return out;
    }
  }
  return null;
}

function getProtectedReal50K(buckets: Card[][]): Set<string> {
  const s = new Set<string>();
  const fives = buckets[5];
  const tens = buckets[10];
  const kings = buckets[13];
  if (fives.length === 0 || tens.length === 0 || kings.length === 0) return s;
  for (let i = 0; i < fives.length; i++) {
    const suit = fives[i].suit;
    const c10 = tens.find((c) => c.suit === suit);
    const cK = kings.find((c) => c.suit === suit);
    if (c10 && cK) {
      s.add(fives[i].id);
      s.add(c10.id);
      s.add(cK.id);
    }
  }
  return s;
}

function findBest50K(buckets: Card[][]): { real: Combo | null; fake: Combo | null } {
  const fives = buckets[5];
  const tens = buckets[10];
  const kings = buckets[13];
  if (fives.length === 0 || tens.length === 0 || kings.length === 0) {
    return { real: null, fake: null };
  }
  let bestReal: Combo | null = null;
  let fake: Combo | null = null;
  for (let i = 0; i < fives.length; i++) {
    const c5 = fives[i];
    for (let j = 0; j < tens.length; j++) {
      const c10 = tens[j];
      for (let k = 0; k < kings.length; k++) {
        const cK = kings[k];
        if (c5.suit === c10.suit && c5.suit === cK.suit && c5.suit !== 'JOKER') {
          const order = getSuitOrder(c5.suit);
          if (!bestReal || order > (bestReal.suitOrder ?? 0)) {
            bestReal = makeFastCombo('REAL_50K', [c5, c10, cK], 13, 3, order);
          }
        } else if (!fake) {
          fake = makeFastCombo('FAKE_50K', [c5, c10, cK], 13, 3);
        }
      }
    }
  }
  return { real: bestReal, fake };
}

/**
 * Zero-bloat fast tactical playout policy (~6-10x faster than findAllLegalMoves).
 * Strictly models legal 50K combos, teammate yielding, partner feeding, enemy blocking,
 * bomb/50K discipline, and instant closeouts.
 */
function pickFastRolloutMove(
  hand: readonly Card[],
  seat: SeatIndex,
  winningCombo: Combo | null,
  winningSeat: SeatIndex | null,
  tablePoints: number,
  finishOrder: readonly SeatIndex[],
  hands: readonly [Card[], Card[], Card[], Card[]],
  teamOfSeat: readonly [0 | 1, 0 | 1, 0 | 1, 0 | 1],
  canPlayFourTwosBomb: boolean,
  mustIncludeSpade3: boolean,
  config: PlayerObservation['config'],
): Combo | null {
  const n = hand.length;
  if (n === 0) return null;
  if (n === 1) {
    const s = makeFastCombo('SINGLE', [hand[0]], hand[0].rankValue, 1);
    if (!winningCombo) return s;
    if (winningCombo.bombTier === 0 && winningCombo.type === 'SINGLE' && s.mainRank > winningCombo.mainRank) {
      return s;
    }
    return null;
  }

  const buckets = bucketHand(hand);
  const myTeam = teamOfSeat[seat];
  const nextActive = findClockwiseNextActive(seat, finishOrder);
  const mustCard = mustIncludeSpade3 ? hand.find((c) => c.id === 'S3') ?? null : null;
  const protected50K = getProtectedReal50K(buckets);

  // Quick instant-finish checks (n <= 6)
  if (n === 2) {
    if (buckets[16].length === 1 && buckets[17].length === 1) {
      return makeFastCombo('JOKER_BOMB', [buckets[16][0], buckets[17][0]], 17, 2);
    }
    if (hand[0].rankValue === hand[1].rankValue && hand[0].rankValue <= 14) {
      const p = makeFastCombo('PAIR', [hand[0], hand[1]], hand[0].rankValue, 2);
      if (!winningCombo || (winningCombo.bombTier === 0 && winningCombo.type === 'PAIR' && p.mainRank > winningCombo.mainRank)) {
        return p;
      }
    }
  } else if (n === 3) {
    const f50k = findBest50K(buckets);
    const hit50k = f50k.real ?? f50k.fake;
    if (hit50k) {
      if (
        !winningCombo ||
        hit50k.bombTier > winningCombo.bombTier ||
        (hit50k.type === 'REAL_50K' && winningCombo.type === 'REAL_50K' && (hit50k.suitOrder ?? 0) > (winningCombo.suitOrder ?? 0))
      ) {
        return hit50k;
      }
    }
    if (
      config.allowBareTripleOnLastPlay &&
      hand[0].rankValue <= 14 &&
      hand[0].rankValue === hand[1].rankValue &&
      hand[1].rankValue === hand[2].rankValue
    ) {
      const tr = makeFastCombo('TRIPLE', [hand[0], hand[1], hand[2]], hand[0].rankValue, 1);
      if (!winningCombo || (winningCombo.bombTier === 0 && winningCombo.type === 'TRIPLE' && tr.mainRank > winningCombo.mainRank)) {
        return tr;
      }
    }
  } else if (n === 4 && hand[0].rankValue === hand[1].rankValue && hand[1].rankValue === hand[2].rankValue && hand[2].rankValue === hand[3].rankValue) {
    const r = hand[0].rankValue;
    if (r <= 14) {
      const b = makeFastCombo('BOMB_4', [...hand], r, 4);
      if (!winningCombo || b.bombTier > winningCombo.bombTier || (winningCombo.type === 'BOMB_4' && b.mainRank > winningCombo.mainRank)) {
        return b;
      }
    } else if (r === 15 && canPlayFourTwosBomb) {
      const b = makeFastCombo('BOMB_2222', [...hand], 15, 4);
      if (!winningCombo || b.bombTier > winningCombo.bombTier) return b;
    }
  }

  // ===== LEADING =====
  if (winningCombo === null) {
    const nextIsAlly = nextActive !== null && teamOfSeat[nextActive] === myTeam;
    const nextIsEnemy = nextActive !== null && teamOfSeat[nextActive] !== myTeam;
    const nextCnt = nextActive !== null ? hands[nextActive].length : 14;

    // 1. Feed 1-card ally with lowest single!
    if (nextIsAlly && nextCnt === 1) {
      if (mustCard) return makeFastCombo('SINGLE', [mustCard], mustCard.rankValue, 1);
      for (let r = 3; r <= 15; r++) {
        if (buckets[r].length > 0 && !(buckets[r].length === 4 && r <= 14) && !protected50K.has(buckets[r][0].id)) {
          return makeFastCombo('SINGLE', [buckets[r][0]], r, 1);
        }
      }
    }

    // 2. Feed 2-card ally with lowest pair!
    if (nextIsAlly && nextCnt === 2) {
      for (let r = 3; r <= 14; r++) {
        if (buckets[r].length >= 2 && buckets[r].length < 4) {
          if (!mustCard || buckets[r].some((c) => c.id === mustCard.id)) {
            return makeFastCombo('PAIR', [buckets[r][0], buckets[r][1]], r, 2);
          }
        }
      }
    }

    // 3. Try multi-card airplane (2 consecutive triples + 2 singles / 2 two-singles)
    if (n >= 8 && (!mustCard || mustCard.rankValue <= 14)) {
      for (let r = 3; r <= 13; r++) {
        if (buckets[r].length === 3 && buckets[r + 1].length === 3) {
          const body = [...buckets[r], ...buckets[r + 1]];
          const bodyHasMust = mustCard ? body.some((c) => c.id === mustCard.id) : true;
          const k4 = findLowestKickers(buckets, r, r + 1, 4, config.allowTwoInKicker, protected50K, bodyHasMust ? null : mustCard);
          if (k4 && new Set(k4.map((c) => c.rankValue)).size >= 3) {
            return makeFastCombo('AIRPLANE_TWO_SINGLES', [...body, ...k4], r + 1, 2);
          }
          const k2 = findLowestKickers(buckets, r, r + 1, 2, config.allowTwoInKicker, protected50K, bodyHasMust ? null : mustCard);
          if (k2) {
            return makeFastCombo('AIRPLANE_SINGLES', [...body, ...k2], r + 1, 2);
          }
        }
      }
    }

    // 4. Consecutive pairs (length >= 2)
    if (n >= 4) {
      let runStart = -1;
      for (let r = 3; r <= 15; r++) {
        const isPair = r <= 14 && buckets[r].length === 2 && !protected50K.has(buckets[r][0].id);
        if (isPair) {
          if (runStart === -1) runStart = r;
        } else {
          if (runStart !== -1 && r - runStart >= 2) {
            const len = r - runStart;
            const cards: Card[] = [];
            for (let k = runStart; k < r; k++) cards.push(buckets[k][0], buckets[k][1]);
            if (!mustCard || cards.some((c) => c.id === mustCard.id)) {
              return makeFastCombo('CONSECUTIVE_PAIRS', cards, r - 1, len);
            }
          }
          runStart = -1;
        }
      }
    }

    // 5. Triple + 2 singles / pair / 1 single
    if (n >= 4) {
      for (let r = 3; r <= 14; r++) {
        if (buckets[r].length === 3) {
          const body = buckets[r];
          const bodyHasMust = mustCard ? body.some((c) => c.id === mustCard.id) : true;
          if (n >= 5) {
            const k2 = findLowestKickers(buckets, r, r, 2, config.allowTwoInKicker, protected50K, bodyHasMust ? null : mustCard);
            if (k2 && k2[0].rankValue !== k2[1].rankValue) {
              return makeFastCombo('TRIPLE_PLUS_TWO_SINGLES', [...body, ...k2], r, 1);
            }
            if (bodyHasMust) {
              for (let pr = 3; pr <= 14; pr++) {
                if (pr !== r && buckets[pr].length === 2 && !protected50K.has(buckets[pr][0].id)) {
                  return makeFastCombo('TRIPLE_PLUS_PAIR', [...body, buckets[pr][0], buckets[pr][1]], r, 1);
                }
              }
            }
          }
          const k1 = findLowestKickers(buckets, r, r, 1, config.allowTwoInKicker, protected50K, bodyHasMust ? null : mustCard);
          if (k1) {
            return makeFastCombo('TRIPLE_PLUS_SINGLE', [...body, ...k1], r, 1);
          }
        }
      }
    }

    // 6. FOUR_PLUS_TWO to finish fast (when <= 7 cards and allowed)
    if (config.allowFourPlusTwo && n >= 6 && n <= 7) {
      for (let r = 3; r <= 14; r++) {
        if (buckets[r].length === 4) {
          const bodyHasMust = mustCard ? buckets[r].some((c) => c.id === mustCard.id) : true;
          const k2 = findLowestKickers(buckets, r, r, 2, config.allowTwoInKicker, protected50K, bodyHasMust ? null : mustCard);
          if (k2 && !(k2[0].rankValue === 15 && k2[1].rankValue === 15) && !(k2[0].rankValue >= 16 && k2[1].rankValue >= 16)) {
            return makeFastCombo('FOUR_PLUS_TWO', [...buckets[r], ...k2], r, 1);
          }
        }
      }
    }

    // 7. Lowest clean pair (skip if blocking 2-card enemy)
    const avoidPairLead = nextIsEnemy && nextCnt === 2;
    if (!avoidPairLead) {
      for (let r = 3; r <= 14; r++) {
        if (buckets[r].length === 2) {
          if (!mustCard || buckets[r].some((c) => c.id === mustCard.id)) {
            return makeFastCombo('PAIR', [buckets[r][0], buckets[r][1]], r, 2);
          }
        }
      }
    }

    // 8. If mustCard (S3), lead it as single
    if (mustCard) {
      return makeFastCombo('SINGLE', [mustCard], mustCard.rankValue, 1);
    }

    // 9. Lowest safe singleton (block enemy at 1 card by leading highest single or non-single!)
    if (nextIsEnemy && nextCnt === 1) {
      // Try pair first
      for (let r = 3; r <= 14; r++) {
        if (buckets[r].length >= 2 && buckets[r].length < 4) {
          return makeFastCombo('PAIR', [buckets[r][0], buckets[r][1]], r, 2);
        }
      }
      // Else play highest non-bomb single
      for (let r = 17; r >= 3; r--) {
        if (buckets[r].length > 0 && !(buckets[r].length === 4 && r <= 14)) {
          return makeFastCombo('SINGLE', [buckets[r][0]], r, 1);
        }
      }
    }

    // Lowest singleton first (avoid breaking pairs/bombs/50Ks)
    for (let r = 3; r <= 17; r++) {
      if (buckets[r].length === 1 && !protected50K.has(buckets[r][0].id)) {
        // Save 2/SJ/BJ when we have other cards
        if (r >= 15 && n > 2) continue;
        return makeFastCombo('SINGLE', [buckets[r][0]], r, 1);
      }
    }
    // Any non-bomb card
    for (let r = 3; r <= 17; r++) {
      if (buckets[r].length > 0 && !(buckets[r].length === 4 && r <= 14)) {
        return makeFastCombo('SINGLE', [buckets[r][0]], r, 1);
      }
    }
    // Fallback: lead a bomb
    for (let r = 3; r <= 14; r++) {
      if (buckets[r].length === 4) {
        return makeFastCombo('BOMB_4', [...buckets[r]], r, 4);
      }
    }
    return makeFastCombo('SINGLE', [hand[0]], hand[0].rankValue, 1);
  }

  // ===== FOLLOWING =====
  const winningIsAlly = winningSeat !== null && teamOfSeat[winningSeat] === myTeam;
  if (winningIsAlly) {
    // Yield to ally unless enemy sits right behind with <= 2 cards and winning card is weak
    const nextIsEnemy = nextActive !== null && teamOfSeat[nextActive] !== myTeam;
    const emergency =
      nextIsEnemy &&
      nextActive !== null &&
      hands[nextActive].length <= 2 &&
      winningCombo.bombTier === 0 &&
      winningCombo.mainRank <= 10;
    if (!emergency) return null;
  }

  const enemyWinningCards = winningSeat !== null ? hands[winningSeat].length : 13;
  const urgentStop = enemyWinningCards <= 3;
  const winHasJoker = winningCombo.cards.some(
    (c) => c.rank === 'BJ' || c.rank === 'SJ',
  );

  let chosenNormal: Combo | null = null;

  // Normal matching reply (cheapest clean card first)
  if (winningCombo.bombTier === 0) {
    const minR = winningCombo.mainRank + 1;
    switch (winningCombo.type) {
      case 'SINGLE': {
        // Prefer pure singletons first
        for (let r = minR; r <= 17; r++) {
          if (buckets[r].length === 1 && !protected50K.has(buckets[r][0].id)) {
            if (r >= 15 && tablePoints === 0 && !urgentStop && winningCombo.mainRank < 13) {
              continue;
            }
            // Don't split joker bomb
            if (r >= 16 && buckets[16].length === 1 && buckets[17].length === 1 && tablePoints < 15 && !urgentStop) {
              continue;
            }
            chosenNormal = makeFastCombo('SINGLE', [buckets[r][0]], r, 1);
            break;
          }
        }
        // Then allow breaking pairs if meaningful pot or enemy <= 5 cards
        if (!chosenNormal && (tablePoints >= 5 || urgentStop || minR >= 13)) {
          for (let r = minR; r <= 15; r++) {
            if (buckets[r].length >= 2 && buckets[r].length < 4 && !protected50K.has(buckets[r][0].id)) {
              chosenNormal = makeFastCombo('SINGLE', [buckets[r][0]], r, 1);
              break;
            }
          }
        }
        break;
      }
      case 'PAIR': {
        for (let r = minR; r <= 14; r++) {
          if (buckets[r].length === 2 && !protected50K.has(buckets[r][0].id)) {
            chosenNormal = makeFastCombo('PAIR', [buckets[r][0], buckets[r][1]], r, 2);
            break;
          }
        }
        if (!chosenNormal && (tablePoints >= 10 || urgentStop)) {
          for (let r = minR; r <= 14; r++) {
            if (buckets[r].length === 3 && !protected50K.has(buckets[r][0].id)) {
              chosenNormal = makeFastCombo('PAIR', [buckets[r][0], buckets[r][1]], r, 2);
              break;
            }
          }
        }
        break;
      }
      case 'CONSECUTIVE_PAIRS': {
        const len = winningCombo.length;
        for (let end = minR; end <= 14; end++) {
          const start = end - len + 1;
          if (start < 3) continue;
          let ok = true;
          for (let k = start; k <= end; k++) {
            if (buckets[k].length < 2 || buckets[k].length === 4) {
              ok = false;
              break;
            }
          }
          if (ok) {
            const cards: Card[] = [];
            for (let k = start; k <= end; k++) cards.push(buckets[k][0], buckets[k][1]);
            chosenNormal = makeFastCombo('CONSECUTIVE_PAIRS', cards, end, len);
            break;
          }
        }
        break;
      }
      case 'TRIPLE_PLUS_SINGLE':
      case 'TRIPLE_PLUS_TWO_SINGLES':
      case 'TRIPLE_PLUS_PAIR': {
        for (let r = minR; r <= 14; r++) {
          if (buckets[r].length === 3) {
            const body = buckets[r];
            if (winningCombo.type === 'TRIPLE_PLUS_SINGLE') {
              const k1 = findLowestKickers(buckets, r, r, 1, config.allowTwoInKicker, protected50K, null);
              if (k1) chosenNormal = makeFastCombo('TRIPLE_PLUS_SINGLE', [...body, ...k1], r, 1);
            } else if (winningCombo.type === 'TRIPLE_PLUS_TWO_SINGLES') {
              const k2 = findLowestKickers(buckets, r, r, 2, config.allowTwoInKicker, protected50K, null);
              if (k2 && k2[0].rankValue !== k2[1].rankValue) {
                chosenNormal = makeFastCombo('TRIPLE_PLUS_TWO_SINGLES', [...body, ...k2], r, 1);
              }
            } else {
              for (let pr = 3; pr <= 14; pr++) {
                if (pr !== r && buckets[pr].length === 2 && !protected50K.has(buckets[pr][0].id)) {
                  chosenNormal = makeFastCombo('TRIPLE_PLUS_PAIR', [...body, buckets[pr][0], buckets[pr][1]], r, 1);
                  break;
                }
              }
            }
            if (chosenNormal) break;
          }
        }
        break;
      }
      case 'FOUR_PLUS_TWO': {
        if (config.allowFourPlusTwo && (tablePoints >= 10 || urgentStop || n <= 8)) {
          for (let r = minR; r <= 14; r++) {
            if (buckets[r].length === 4) {
              const k2 = findLowestKickers(buckets, r, r, 2, config.allowTwoInKicker, protected50K, null);
              if (k2 && !(k2[0].rankValue === 15 && k2[1].rankValue === 15) && !(k2[0].rankValue >= 16 && k2[1].rankValue >= 16)) {
                chosenNormal = makeFastCombo('FOUR_PLUS_TWO', [...buckets[r], ...k2], r, 1);
                break;
              }
            }
          }
        }
        break;
      }
      default:
        break;
    }
  }

  if (chosenNormal) return chosenNormal;
  if (winningIsAlly) return null; // NEVER bomb ally!

  // Consider 50K / Bomb strictly when worthwhile (high pot, urgent stop, or killing enemy joker)
  const wantBomb =
    urgentStop ||
    tablePoints >= 15 ||
    (winHasJoker && (tablePoints >= 5 || enemyWinningCards <= 5));
  if (!wantBomb) return null;

  // Try cheapest beating 50K -> BOMB_4 -> BOMB_2222 -> JOKER_BOMB
  const f50k = findBest50K(buckets);
  if (
    f50k.fake &&
    (winningCombo.bombTier === 0)
  ) {
    return f50k.fake;
  }
  if (
    f50k.real &&
    (winningCombo.bombTier < 2 ||
      (winningCombo.type === 'REAL_50K' && (f50k.real.suitOrder ?? 0) > (winningCombo.suitOrder ?? 0)))
  ) {
    if (urgentStop || tablePoints >= 20 || winningCombo.type === 'FAKE_50K' || (winHasJoker && tablePoints >= 10)) {
      return f50k.real;
    }
  }
  for (let r = 3; r <= 14; r++) {
    if (buckets[r].length === 4) {
      if (winningCombo.bombTier < 3 || (winningCombo.type === 'BOMB_4' && r > winningCombo.mainRank)) {
        return makeFastCombo('BOMB_4', [...buckets[r]], r, 4);
      }
    }
  }
  if (canPlayFourTwosBomb && buckets[15].length === 4 && winningCombo.bombTier < 4) {
    return makeFastCombo('BOMB_2222', [...buckets[15]], 15, 4);
  }
  if (buckets[16].length === 1 && buckets[17].length === 1 && (urgentStop || tablePoints >= 25)) {
    return makeFastCombo('JOKER_BOMB', [buckets[16][0], buckets[17][0]], 17, 2);
  }

  return null;
}

function getTeamFinished(
  team: readonly SeatIndex[],
  hands: readonly [Card[], Card[], Card[], Card[]],
): boolean {
  return team.every((s) => hands[s].length === 0);
}

function playoutFromState(
  world: DeterminizedWorld,
  obs: PlayerObservation,
  firstAction: AIAction,
  capturedInit: readonly [number, number, number, number],
  finishInit: readonly SeatIndex[],
  trickStartWinningSeat: SeatIndex | null,
  trickStartWinningCombo: Combo | null,
  trickStartTablePoints: number,
  trickStartConsecPasses: number,
  trickStartCurrentTurn: SeatIndex,
  splitThreeEligibleViewer: boolean,
): number {
  const hands: [Card[], Card[], Card[], Card[]] = [
    [...world.hands[0]],
    [...world.hands[1]],
    [...world.hands[2]],
    [...world.hands[3]],
  ];
  const captured: [number, number, number, number] = [
    capturedInit[0],
    capturedInit[1],
    capturedInit[2],
    capturedInit[3],
  ];
  const finishOrder: SeatIndex[] = [...finishInit];
  const teamInfo = world.trueTeamInfo;
  const teamOfSeat = world.teamOfSeat;
  const canFourTwos = obs.declaredSeat !== null || teamInfo.declaredSeat !== null;
  const config = obs.config;

  let currentTurn: SeatIndex = trickStartCurrentTurn;
  let winningSeat: SeatIndex | null = trickStartWinningSeat;
  let winningCombo: Combo | null = trickStartWinningCombo;
  let tablePoints = trickStartTablePoints;
  let consecPasses = trickStartConsecPasses;
  let firstMoveApplied = false;

  const checkFinished = (): boolean => {
    if (getTeamFinished(teamInfo.teamA, hands) || getTeamFinished(teamInfo.teamB, hands)) {
      return true;
    }
    if (config.endImmediatelyOnThirdFinish && finishOrder.length >= 3) {
      return true;
    }
    return finishOrder.length >= 4;
  };

  let guard = 0;
  while (!checkFinished() && guard++ < 150) {
    if (hands[currentTurn].length === 0) {
      const nxt = findClockwiseNextActive(currentTurn, finishOrder);
      if (nxt === null) break;
      currentTurn = nxt;
      continue;
    }

    let chosenCombo: Combo | null = null;
    if (!firstMoveApplied) {
      firstMoveApplied = true;
      if (firstAction.type === 'PLAY') {
        const cards = hands[currentTurn].filter((c) =>
          firstAction.cardIds.includes(c.id),
        );
        chosenCombo = evaluateCombo(cards, config, {
          isLastPlay: cards.length === hands[currentTurn].length,
          singleThreeAsFourBomb:
            currentTurn === obs.viewerSeat && splitThreeEligibleViewer,
        });
      } else {
        chosenCombo = null;
      }
    } else {
      chosenCombo = pickFastRolloutMove(
        hands[currentTurn],
        currentTurn,
        winningCombo,
        winningSeat,
        tablePoints,
        finishOrder,
        hands,
        teamOfSeat,
        canFourTwos,
        false,
        config,
      );
    }

    if (chosenCombo) {
      hands[currentTurn] = removeCardsFast(hands[currentTurn], chosenCombo.cards);
      winningSeat = currentTurn;
      winningCombo = chosenCombo;
      tablePoints += sumCardPoints(chosenCombo.cards);
      consecPasses = 0;

      if (hands[currentTurn].length === 0 && !finishOrder.includes(currentTurn)) {
        finishOrder.push(currentTurn);
      }

      if (checkFinished()) {
        if (winningSeat !== null && tablePoints > 0) {
          captured[winningSeat] += tablePoints;
        }
        break;
      }

      const next = findClockwiseNextActive(currentTurn, finishOrder);
      if (next === null) break;
      currentTurn = next;
    } else {
      consecPasses++;
      const activeCount = 4 - finishOrder.length;
      const winnerStillActive = winningSeat !== null && hands[winningSeat].length > 0;
      const requiredPasses = winnerStillActive ? activeCount - 1 : activeCount;

      if (consecPasses >= requiredPasses) {
        if (winningSeat !== null && tablePoints > 0) {
          captured[winningSeat] += tablePoints;
        }
        const nextLeader =
          winningSeat !== null && hands[winningSeat].length > 0
            ? winningSeat
            : winningSeat !== null
              ? findClockwiseNextActive(winningSeat, finishOrder)
              : findClockwiseNextActive(currentTurn, finishOrder);
        winningSeat = null;
        winningCombo = null;
        tablePoints = 0;
        consecPasses = 0;
        if (nextLeader === null) break;
        currentTurn = nextLeader;
      } else {
        const next = findClockwiseNextActive(currentTurn, finishOrder);
        if (next === null) break;
        currentTurn = next;
      }
    }
  }

  const unranked = ([0, 1, 2, 3] as SeatIndex[])
    .filter((s) => !finishOrder.includes(s))
    .sort((a, b) => hands[a].length - hands[b].length);
  finishOrder.push(...unranked);

  let totalUnplayed = 0;
  for (let s = 0; s < 4; s++) {
    if (hands[s].length > 0) totalUnplayed += sumCardPoints(hands[s]);
  }
  const discarded =
    config.lastPlayerRemainingCardsRule === 'DISCARD'
      ? totalUnplayed
      : finishOrder.length === 4
        ? sumCardPoints(hands[finishOrder[3]])
        : 0;

  const settlement = calculateSettlement({
    trueTeamInfo: teamInfo,
    finishOrder,
    capturedBySeat: captured,
    fourthRemainingPoints: discarded,
    config,
  });

  return settlement.seatScoreDeltas[obs.viewerSeat];
}

export interface RolloutScoreResult {
  action: AIAction;
  avgDelta: number;
  winRate: number;
}

export function evaluateActionsByRollout(
  obs: PlayerObservation,
  belief: BeliefState,
  candidates: readonly AIAction[],
  numWorlds: number,
  rng: () => number,
): RolloutScoreResult[] {
  const worlds: DeterminizedWorld[] = [];
  for (let i = 0; i < numWorlds; i++) {
    worlds.push(buildDeterminizedWorld(obs, belief, rng));
  }

  const capturedInit: [number, number, number, number] = [
    obs.players[0].capturedPoints,
    obs.players[1].capturedPoints,
    obs.players[2].capturedPoints,
    obs.players[3].capturedPoints,
  ];

  const results: RolloutScoreResult[] = [];
  for (const action of candidates) {
    let sumDelta = 0;
    let wins = 0;
    for (let w = 0; w < worlds.length; w++) {
      const delta = playoutFromState(
        worlds[w],
        obs,
        action,
        capturedInit,
        obs.finishOrder,
        obs.currentTrick.winningSeat,
        obs.currentTrick.winningCombo,
        obs.currentTrick.tablePoints,
        obs.currentTrick.consecutivePasses,
        obs.currentTrick.currentTurn,
        obs.viewerCanPlaySplitThreeBomb,
      );
      sumDelta += delta;
      if (delta > 0) wins++;
    }
    results.push({
      action,
      avgDelta: worlds.length > 0 ? sumDelta / worlds.length : 0,
      winRate: worlds.length > 0 ? wins / worlds.length : 0,
    });
  }

  results.sort((a, b) => b.avgDelta - a.avgDelta);
  return results;
}

export function evaluateDeclarationByRollout(
  obs: PlayerObservation,
  belief: BeliefState,
  numWorlds: number,
  rng: () => number,
): boolean {
  const worldsDeclare: DeterminizedWorld[] = [];
  const worldsSilent: DeterminizedWorld[] = [];
  for (let i = 0; i < numWorlds; i++) {
    worldsDeclare.push(buildDeterminizedWorld(obs, belief, rng, obs.viewerSeat));
    worldsSilent.push(buildDeterminizedWorld(obs, belief, rng, null));
  }

  const zeros: [number, number, number, number] = [0, 0, 0, 0];
  let declSum = 0;
  let silentSum = 0;

  for (let w = 0; w < numWorlds; w++) {
    const declLead = pickFastRolloutMove(
      worldsDeclare[w].hands[obs.viewerSeat],
      obs.viewerSeat,
      null,
      null,
      0,
      [],
      worldsDeclare[w].hands,
      worldsDeclare[w].teamOfSeat,
      true,
      false,
      obs.config,
    );
    const declAct: AIAction = declLead
      ? { type: 'PLAY', cardIds: declLead.cards.map((c) => c.id) }
      : { type: 'PASS' };

    declSum += playoutFromState(
      worldsDeclare[w],
      obs,
      declAct,
      zeros,
      [],
      null,
      null,
      0,
      0,
      obs.viewerSeat,
      false,
    );

    const fl = obs.firstLeader;
    const flMove = pickFastRolloutMove(
      worldsSilent[w].hands[fl],
      fl,
      null,
      null,
      0,
      [],
      worldsSilent[w].hands,
      worldsSilent[w].teamOfSeat,
      false,
      true,
      obs.config,
    );
    const flAct: AIAction = flMove
      ? { type: 'PLAY', cardIds: flMove.cards.map((c) => c.id) }
      : { type: 'PASS' };

    silentSum += playoutFromState(
      worldsSilent[w],
      obs,
      flAct,
      zeros,
      [],
      null,
      null,
      0,
      0,
      fl,
      false,
    );
  }

  return declSum / numWorlds > silentSum / numWorlds + 6;
}
