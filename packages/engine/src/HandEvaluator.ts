import { canBeat, getBombTier } from './BombEngine.js';
import { getSuitOrder, sortCardsByRank } from './CardEngine.js';
import {
  type Card,
  type Combo,
  DEFAULT_RULE_CONFIG,
  type RuleConfig,
} from './types.js';

function groupCardsByRankValue(cards: readonly Card[]): Map<number, Card[]> {
  const map = new Map<number, Card[]>();
  for (const card of cards) {
    const list = map.get(card.rankValue);
    if (list) {
      list.push(card);
    } else {
      map.set(card.rankValue, [card]);
    }
  }
  return map;
}

function makeCombo(
  type: Combo['type'],
  cards: readonly Card[],
  mainRank: number,
  length: number,
  suitOrder?: number,
): Combo {
  return {
    type,
    cards: sortCardsByRank(cards),
    mainRank,
    length,
    suitOrder,
    bombTier: getBombTier(type),
  };
}

function is50K(cards: readonly Card[]): { real: boolean; suitOrder?: number } | null {
  if (cards.length !== 3) return null;
  const ranks = new Set(cards.map((c) => c.rank));
  if (!ranks.has('5') || !ranks.has('10') || !ranks.has('K')) {
    return null;
  }
  const firstSuit = cards[0].suit;
  if (firstSuit !== 'JOKER' && cards.every((c) => c.suit === firstSuit)) {
    return { real: true, suitOrder: getSuitOrder(firstSuit) };
  }
  return { real: false };
}

function isConsecutivePairs(byRank: Map<number, Card[]>, totalLen: number): number | null {
  if (totalLen < 4 || totalLen % 2 !== 0) return null;
  const pairCount = totalLen / 2;
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  if (ranks.length !== pairCount) return null;
  for (let i = 0; i < ranks.length; i++) {
    const r = ranks[i];
    // 2 (15) and Jokers (16, 17) cannot be in consecutive pairs
    if (r >= 15) return null;
    if (byRank.get(r)!.length !== 2) return null;
    if (i > 0 && r !== ranks[i - 1] + 1) return null;
  }
  return ranks[ranks.length - 1];
}

function findAirplaneRun(
  byRank: Map<number, Card[]>,
  bodyCount: number,
  validateKickers: (runRanks: Set<number>, kickerCards: Card[]) => boolean,
): number | null {
  const candidates: number[] = [];
  for (const [r, list] of byRank.entries()) {
    if (r <= 14 && list.length >= 3) {
      candidates.push(r);
    }
  }
  candidates.sort((a, b) => a - b);
  if (candidates.length < bodyCount) return null;

  let bestMaxRank: number | null = null;
  for (let start = 3; start <= 14 - bodyCount + 1; start++) {
    let ok = true;
    const runSet = new Set<number>();
    for (let offset = 0; offset < bodyCount; offset++) {
      const r = start + offset;
      const list = byRank.get(r);
      if (!list || list.length < 3) {
        ok = false;
        break;
      }
      runSet.add(r);
    }
    if (!ok) continue;

    const kickers: Card[] = [];
    for (const [r, list] of byRank.entries()) {
      if (runSet.has(r)) {
        for (let i = 3; i < list.length; i++) {
          kickers.push(list[i]);
        }
      } else {
        kickers.push(...list);
      }
    }

    if (validateKickers(runSet, kickers)) {
      const maxRank = start + bodyCount - 1;
      if (bestMaxRank === null || maxRank > bestMaxRank) {
        bestMaxRank = maxRank;
      }
    }
  }
  return bestMaxRank;
}

export interface EvaluateComboOptions {
  isLastPlay?: boolean;
  singleThreeAsFourBomb?: boolean;
}

export function evaluateCombo(
  cards: readonly Card[],
  config: RuleConfig = DEFAULT_RULE_CONFIG,
  options?: EvaluateComboOptions,
): Combo | null {
  const n = cards.length;
  if (n === 0) return null;

  // Guard duplicate card IDs
  const seenIds = new Set<string>();
  for (const c of cards) {
    if (seenIds.has(c.id)) return null;
    seenIds.add(c.id);
  }

  if (n === 1) {
    if (
      config.allowSplitFourThreesBomb &&
      options?.singleThreeAsFourBomb &&
      cards[0].rank === '3'
    ) {
      return makeCombo('BOMB_4', cards, 3, 4);
    }
    return makeCombo('SINGLE', cards, cards[0].rankValue, 1);
  }

  const byRank = groupCardsByRankValue(cards);

  if (n === 2) {
    if (byRank.has(16) && byRank.has(17)) {
      return makeCombo('JOKER_BOMB', cards, 17, 2);
    }
    if (byRank.size === 1) {
      const r = cards[0].rankValue;
      // Pairs of 2 (15) or Jokers are forbidden
      if (r >= 15) return null;
      return makeCombo('PAIR', cards, r, 2);
    }
    return null;
  }

  if (n === 3) {
    const fiftyK = is50K(cards);
    if (fiftyK) {
      return fiftyK.real
        ? makeCombo('REAL_50K', cards, 13, 3, fiftyK.suitOrder)
        : makeCombo('FAKE_50K', cards, 13, 3);
    }
    // Bare triple is allowed strictly as a player's final play (3..A only, never 222)
    if (
      config.allowBareTripleOnLastPlay &&
      options?.isLastPlay &&
      byRank.size === 1 &&
      cards[0].rankValue <= 14
    ) {
      return makeCombo('TRIPLE', cards, cards[0].rankValue, 1);
    }
    return null;
  }

  if (n === 4) {
    if (byRank.size === 1) {
      const r = cards[0].rankValue;
      if (r === 15) {
        return makeCombo('BOMB_2222', cards, 15, 4);
      }
      if (r <= 14) {
        return makeCombo('BOMB_4', cards, r, 4);
      }
      return null;
    }

    const consecMax = isConsecutivePairs(byRank, 4);
    if (consecMax !== null) {
      return makeCombo('CONSECUTIVE_PAIRS', cards, consecMax, 2);
    }

    // TRIPLE_PLUS_SINGLE
    if (byRank.size === 2) {
      let tripleRank: number | null = null;
      let kickerRank: number | null = null;
      for (const [r, list] of byRank.entries()) {
        if (list.length === 3 && r <= 14) {
          tripleRank = r;
        } else if (list.length === 1) {
          kickerRank = r;
        }
      }
      if (tripleRank !== null && kickerRank !== null) {
        if (!config.allowTwoInKicker && kickerRank === 15) {
          return null;
        }
        return makeCombo('TRIPLE_PLUS_SINGLE', cards, tripleRank, 1);
      }
    }
    return null;
  }

  // n === 5: TRIPLE_PLUS_PAIR (byRank.size === 2) or TRIPLE_PLUS_TWO_SINGLES (byRank.size === 3)
  if (n === 5 && byRank.size === 2) {
    let tripleRank: number | null = null;
    let pairRank: number | null = null;
    for (const [r, list] of byRank.entries()) {
      if (list.length === 3 && r <= 14) {
        tripleRank = r;
      } else if (list.length === 2 && r <= 14) {
        // Pair of 2s (15) or Jokers forbidden
        pairRank = r;
      }
    }
    if (tripleRank !== null && pairRank !== null) {
      return makeCombo('TRIPLE_PLUS_PAIR', cards, tripleRank, 1);
    }
  }

  if (n === 5 && byRank.size === 3) {
    let tripleRank: number | null = null;
    const kickerRanks: number[] = [];
    let validShape = true;
    for (const [r, list] of byRank.entries()) {
      if (list.length === 3 && r <= 14 && tripleRank === null) {
        tripleRank = r;
      } else if (list.length === 1) {
        kickerRanks.push(r);
      } else {
        validShape = false;
        break;
      }
    }
    if (validShape && tripleRank !== null && kickerRanks.length === 2) {
      if (!config.allowTwoInKicker && kickerRanks.some((kr) => kr === 15)) {
        return null;
      }
      return makeCombo('TRIPLE_PLUS_TWO_SINGLES', cards, tripleRank, 1);
    }
  }

  // Consecutive pairs (n >= 6, even)
  const consecMax = isConsecutivePairs(byRank, n);
  if (consecMax !== null) {
    return makeCombo('CONSECUTIVE_PAIRS', cards, consecMax, n / 2);
  }

  // Four plus two (n === 6): ordinary non-bomb combo (four of a kind 3..A + 2 arbitrary cards, no 2222 body, no pair of 2s, no SJ+BJ)
  if (n === 6 && config.allowFourPlusTwo) {
    let fourRank: number | null = null;
    for (const [r, list] of byRank.entries()) {
      if (r <= 14 && list.length === 4) {
        fourRank = r;
        break;
      }
    }
    if (fourRank !== null) {
      const kickers = cards.filter((c) => c.rankValue !== fourRank);
      if (kickers.length === 2) {
        const hasTwo = kickers.some((c) => c.rankValue === 15);
        const isPairOfTwos =
          kickers[0].rankValue === 15 && kickers[1].rankValue === 15;
        const isJokerPair =
          kickers.some((c) => c.rankValue === 16) &&
          kickers.some((c) => c.rankValue === 17);
        if (
          !isPairOfTwos &&
          !isJokerPair &&
          (config.allowTwoInKicker || !hasTwo)
        ) {
          return makeCombo('FOUR_PLUS_TWO', cards, fourRank, 1);
        }
      }
    }
  }

  // Airplane with singles (4 * k cards, k >= 2)
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4;
    const airplaneMax = findAirplaneRun(byRank, k, (runRanks, kickers) => {
      if (kickers.length !== k) return false;
      const kickerCounts = new Map<number, number>();
      for (const c of kickers) {
        if (!config.allowTwoInKicker && c.rankValue === 15) return false;
        // Avoid ambiguity with a 4-of-a-kind overlapping body rank
        if (runRanks.has(c.rankValue)) return false;
        kickerCounts.set(c.rankValue, (kickerCounts.get(c.rankValue) ?? 0) + 1);
      }
      if (!config.allowPairAsTwoSinglesInAirplane) {
        for (const count of kickerCounts.values()) {
          if (count > 1) return false;
        }
      }
      return true;
    });
    if (airplaneMax !== null) {
      return makeCombo('AIRPLANE_SINGLES', cards, airplaneMax, k);
    }
  }

  // Airplane with pairs (5 * k cards, k >= 2) or Airplane with two singles per triple (5 * k cards, k >= 2)
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5;
    const airplanePairsMax = findAirplaneRun(byRank, k, (runRanks, kickers) => {
      if (kickers.length !== 2 * k) return false;
      const kickerMap = groupCardsByRankValue(kickers);
      for (const [r, list] of kickerMap.entries()) {
        // Kicker pairs must be valid non-2, non-joker pairs and not overlap body
        if (r >= 15) return false;
        if (runRanks.has(r)) return false;
        if (list.length % 2 !== 0) return false;
      }
      return true;
    });
    if (airplanePairsMax !== null) {
      return makeCombo('AIRPLANE_PAIRS', cards, airplanePairsMax, k);
    }

    const airplaneTwoSinglesMax = findAirplaneRun(byRank, k, (runRanks, kickers) => {
      if (kickers.length !== 2 * k) return false;
      const kickerCounts = new Map<number, number>();
      for (const c of kickers) {
        if (!config.allowTwoInKicker && c.rankValue === 15) return false;
        // Avoid ambiguity with a 4-of-a-kind overlapping body rank
        if (runRanks.has(c.rankValue)) return false;
        kickerCounts.set(c.rankValue, (kickerCounts.get(c.rankValue) ?? 0) + 1);
      }
      const maxPerRank = config.allowPairAsTwoSinglesInAirplane ? Math.min(k, 2) : 1;
      for (const count of kickerCounts.values()) {
        if (count > maxPerRank) return false;
      }
      return true;
    });
    if (airplaneTwoSinglesMax !== null) {
      return makeCombo('AIRPLANE_TWO_SINGLES', cards, airplaneTwoSinglesMax, k);
    }
  }

  return null;
}

export interface LegalMoveContext {
  canPlayFourTwosBomb: boolean;
  canPlaySingleThreeAsBomb?: boolean;
  mustIncludeCardId?: string;
  config?: RuleConfig;
}

/**
 * Picks cards of a given rank while avoiding breaking a same-suit 50K when possible,
 * and prioritizing `mustIncludeCardId` if present.
 */
function pickPreferredCards(
  cardsOfRank: readonly Card[],
  count: number,
  protectedIds: Set<string>,
  mustIncludeCardId?: string,
): Card[] {
  const ordered = [...cardsOfRank].sort((a, b) => {
    const am = a.id === mustIncludeCardId ? 0 : 1;
    const bm = b.id === mustIncludeCardId ? 0 : 1;
    if (am !== bm) return am - bm;
    const ap = protectedIds.has(a.id) ? 1 : 0;
    const bp = protectedIds.has(b.id) ? 1 : 0;
    if (ap !== bp) return ap - bp;
    return a.points - b.points;
  });
  return ordered.slice(0, count);
}

function getReal50KProtectedIds(hand: readonly Card[]): Set<string> {
  const protectedIds = new Set<string>();
  const suits = ['SPADE', 'HEART', 'CLUB', 'DIAMOND'] as const;
  for (const suit of suits) {
    const c5 = hand.find((c) => c.suit === suit && c.rank === '5');
    const c10 = hand.find((c) => c.suit === suit && c.rank === '10');
    const cK = hand.find((c) => c.suit === suit && c.rank === 'K');
    if (c5 && c10 && cK) {
      protectedIds.add(c5.id);
      protectedIds.add(c10.id);
      protectedIds.add(cK.id);
    }
  }
  return protectedIds;
}

function generateCombinations<T>(items: readonly T[], k: number, limit = 16): T[][] {
  const result: T[][] = [];
  if (k === 0) return [[]];
  function dfs(start: number, current: T[]) {
    if (result.length >= limit) return;
    if (current.length === k) {
      result.push([...current]);
      return;
    }
    for (let i = start; i <= items.length - (k - current.length); i++) {
      current.push(items[i]);
      dfs(i + 1, current);
      current.pop();
      if (result.length >= limit) return;
    }
  }
  dfs(0, []);
  return result;
}

/**
 * Generates deduplicated legal moves from `hand`.
 * When `currentCombo` is null, returns representative valid lead combos.
 * When `currentCombo` is non-null, returns all valid combos that beat `currentCombo`.
 */
export function findAllLegalMoves(
  hand: readonly Card[],
  currentCombo: Combo | null,
  context: LegalMoveContext,
): Combo[] {
  const config = context.config ?? DEFAULT_RULE_CONFIG;
  const mustId = context.mustIncludeCardId;
  const byRank = groupCardsByRankValue(hand);
  const protectedIds = getReal50KProtectedIds(hand);
  const results: Combo[] = [];

  const pushIfBeats = (combo: Combo | null) => {
    if (!combo) return;
    if (combo.type === 'BOMB_2222' && !context.canPlayFourTwosBomb) return;
    if (!currentCombo || canBeat(combo, currentCombo)) {
      results.push(combo);
    }
  };

  const wantType = (type: Combo['type']): boolean => {
    if (!currentCombo) return true;
    if (getBombTier(type) > 0) {
      return getBombTier(type) >= currentCombo.bombTier;
    }
    return currentCombo.bombTier === 0 && currentCombo.type === type;
  };

  // 1. SINGLE
  if (wantType('SINGLE')) {
    const ranks = [...byRank.keys()].sort((a, b) => a - b);
    for (const r of ranks) {
      if (
        r === 3 &&
        config.allowSplitFourThreesBomb &&
        context.canPlaySingleThreeAsBomb
      ) {
        // Remaining single 3 is emitted as BOMB_4(3) in section 9b to match MoveValidator
        continue;
      }
      if (currentCombo && r <= currentCombo.mainRank) continue;
      const picked = pickPreferredCards(byRank.get(r)!, 1, protectedIds, mustId);
      pushIfBeats(evaluateCombo(picked, config));
    }
  }

  // 2. PAIR
  if (wantType('PAIR')) {
    const ranks = [...byRank.keys()].sort((a, b) => a - b);
    for (const r of ranks) {
      if (r >= 15) continue;
      if (currentCombo && r <= currentCombo.mainRank) continue;
      const list = byRank.get(r)!;
      if (list.length >= 2) {
        const picked = pickPreferredCards(list, 2, protectedIds, mustId);
        pushIfBeats(evaluateCombo(picked, config));
      }
    }
  }

  // 3. CONSECUTIVE_PAIRS
  if (wantType('CONSECUTIVE_PAIRS')) {
    const minPairs = currentCombo ? currentCombo.length : 2;
    const maxPairs = currentCombo ? currentCombo.length : 12;
    for (let len = minPairs; len <= maxPairs; len++) {
      for (let start = 3; start <= 14 - len + 1; start++) {
        const end = start + len - 1;
        if (currentCombo && end <= currentCombo.mainRank) continue;
        let ok = true;
        const cards: Card[] = [];
        for (let r = start; r <= end; r++) {
          const list = byRank.get(r);
          if (!list || list.length < 2) {
            ok = false;
            break;
          }
          cards.push(...pickPreferredCards(list, 2, protectedIds, mustId));
        }
        if (ok) {
          pushIfBeats(evaluateCombo(cards, config));
        }
      }
    }
  }

  // 3b. TRIPLE (last play only)
  if (config.allowBareTripleOnLastPlay && hand.length === 3 && wantType('TRIPLE')) {
    const bareTriple = evaluateCombo(hand, config, { isLastPlay: true });
    if (bareTriple && bareTriple.type === 'TRIPLE') {
      pushIfBeats(bareTriple);
    }
  }

  // 4. TRIPLE_PLUS_SINGLE
  if (wantType('TRIPLE_PLUS_SINGLE')) {
    const ranks = [...byRank.keys()].sort((a, b) => a - b);
    for (const r of ranks) {
      if (r >= 15) continue;
      if (currentCombo && r <= currentCombo.mainRank) continue;
      const list = byRank.get(r)!;
      if (list.length < 3) continue;
      const triple = pickPreferredCards(list, 3, protectedIds, mustId);
      // Distinct single kickers (prefer non-bomb/non-50K low cards)
      const kickerRanks = ranks.filter(
        (kr) => kr !== r && (config.allowTwoInKicker || kr !== 15),
      );
      for (const kr of kickerRanks) {
        const kicker = pickPreferredCards(byRank.get(kr)!, 1, protectedIds, mustId)[0];
        pushIfBeats(evaluateCombo([...triple, kicker], config));
      }
    }
  }

  // 4b. TRIPLE_PLUS_TWO_SINGLES
  if (wantType('TRIPLE_PLUS_TWO_SINGLES')) {
    const ranks = [...byRank.keys()].sort((a, b) => a - b);
    for (const r of ranks) {
      if (r >= 15) continue;
      if (currentCombo && r <= currentCombo.mainRank) continue;
      const list = byRank.get(r)!;
      if (list.length < 3) continue;
      const triple = pickPreferredCards(list, 3, protectedIds, mustId);
      const kickerRanks = ranks
        .filter((kr) => kr !== r && (config.allowTwoInKicker || kr !== 15))
        .sort((a, b) => {
          const la = byRank.get(a)!.length === 1 ? 0 : 1;
          const lb = byRank.get(b)!.length === 1 ? 0 : 1;
          if (la !== lb) return la - lb;
          return a - b;
        });
      if (kickerRanks.length < 2) continue;

      if (mustId && !triple.some((c) => c.id === mustId)) {
        const mustCard = hand.find((c) => c.id === mustId);
        if (
          mustCard &&
          mustCard.rankValue !== r &&
          (config.allowTwoInKicker || mustCard.rankValue !== 15)
        ) {
          let emitted = 0;
          for (const otherKr of kickerRanks) {
            if (otherKr === mustCard.rankValue) continue;
            const k2 = pickPreferredCards(byRank.get(otherKr)!, 1, protectedIds)[0];
            pushIfBeats(evaluateCombo([...triple, mustCard, k2], config));
            if (++emitted >= 16) break;
          }
        }
      } else {
        const rankPairs = generateCombinations(kickerRanks, 2, 18);
        for (const [k1r, k2r] of rankPairs) {
          const k1 = pickPreferredCards(byRank.get(k1r)!, 1, protectedIds, mustId)[0];
          const k2 = pickPreferredCards(byRank.get(k2r)!, 1, protectedIds, mustId)[0];
          pushIfBeats(evaluateCombo([...triple, k1, k2], config));
        }
      }
    }
  }

  // 5. TRIPLE_PLUS_PAIR
  if (wantType('TRIPLE_PLUS_PAIR')) {
    const ranks = [...byRank.keys()].sort((a, b) => a - b);
    for (const r of ranks) {
      if (r >= 15) continue;
      if (currentCombo && r <= currentCombo.mainRank) continue;
      const list = byRank.get(r)!;
      if (list.length < 3) continue;
      const triple = pickPreferredCards(list, 3, protectedIds, mustId);
      const pairRanks = ranks.filter(
        (pr) => pr !== r && pr <= 14 && byRank.get(pr)!.length >= 2,
      );
      for (const pr of pairRanks) {
        const pair = pickPreferredCards(byRank.get(pr)!, 2, protectedIds, mustId);
        pushIfBeats(evaluateCombo([...triple, ...pair], config));
      }
    }
  }

  // 6. AIRPLANE_SINGLES
  if (wantType('AIRPLANE_SINGLES')) {
    const minLen = currentCombo ? currentCombo.length : 2;
    const maxLen = currentCombo ? currentCombo.length : 6;
    for (let len = minLen; len <= maxLen; len++) {
      for (let start = 3; start <= 14 - len + 1; start++) {
        const end = start + len - 1;
        if (currentCombo && end <= currentCombo.mainRank) continue;
        let ok = true;
        const body: Card[] = [];
        const bodyRanks = new Set<number>();
        for (let r = start; r <= end; r++) {
          const list = byRank.get(r);
          if (!list || list.length < 3) {
            ok = false;
            break;
          }
          bodyRanks.add(r);
          body.push(...pickPreferredCards(list, 3, protectedIds, mustId));
        }
        if (!ok) continue;

        const availableKickers = sortCardsByRank(
          hand.filter(
            (c) =>
              !bodyRanks.has(c.rankValue) &&
              (config.allowTwoInKicker || c.rankValue !== 15),
          ),
        ).reverse(); // smallest first
        if (mustId) {
          availableKickers.sort((a, b) =>
            a.id === mustId ? -1 : b.id === mustId ? 1 : 0,
          );
        }

        // Deduplicate by rank count cap to keep combinations tractable
        const dedupedKickers: Card[] = [];
        const rankUsed = new Map<number, number>();
        for (const c of availableKickers) {
          const used = rankUsed.get(c.rankValue) ?? 0;
          const cap = config.allowPairAsTwoSinglesInAirplane ? 2 : 1;
          if (used < cap) {
            dedupedKickers.push(c);
            rankUsed.set(c.rankValue, used + 1);
          }
        }
        const kickerSets = generateCombinations(dedupedKickers, len, 12);
        for (const ks of kickerSets) {
          pushIfBeats(evaluateCombo([...body, ...ks], config));
        }
      }
    }
  }

  // 6b. AIRPLANE_TWO_SINGLES
  if (wantType('AIRPLANE_TWO_SINGLES')) {
    const minLen = currentCombo ? currentCombo.length : 2;
    const maxLen = currentCombo
      ? currentCombo.length
      : Math.floor(hand.length / 5);
    for (let len = minLen; len <= maxLen; len++) {
      for (let start = 3; start <= 14 - len + 1; start++) {
        const end = start + len - 1;
        if (currentCombo && end <= currentCombo.mainRank) continue;
        let ok = true;
        const body: Card[] = [];
        const bodyRanks = new Set<number>();
        for (let r = start; r <= end; r++) {
          const list = byRank.get(r);
          if (!list || list.length < 3) {
            ok = false;
            break;
          }
          bodyRanks.add(r);
          body.push(...pickPreferredCards(list, 3, protectedIds, mustId));
        }
        if (!ok) continue;

        const bodyHasMust = mustId ? body.some((c) => c.id === mustId) : false;
        const availableKickers = sortCardsByRank(
          hand.filter(
            (c) =>
              !bodyRanks.has(c.rankValue) &&
              (config.allowTwoInKicker || c.rankValue !== 15),
          ),
        ).reverse(); // smallest first

        // Prioritize genuine singletons over multi-card ranks, then smaller ranks first
        availableKickers.sort((a, b) => {
          const ca = byRank.get(a.rankValue)!.length === 1 ? 0 : 1;
          const cb = byRank.get(b.rankValue)!.length === 1 ? 0 : 1;
          if (ca !== cb) return ca - cb;
          if (a.rankValue !== b.rankValue) return a.rankValue - b.rankValue;
          return a.points - b.points;
        });

        const byKickerRank = groupCardsByRankValue(availableKickers);
        const dedupedKickers: Card[] = [];
        const sortedKickerRanks = [...byKickerRank.keys()].sort((a, b) => {
          const ca = byKickerRank.get(a)!.length === 1 ? 0 : 1;
          const cb = byKickerRank.get(b)!.length === 1 ? 0 : 1;
          if (ca !== cb) return ca - cb;
          return a - b;
        });
        // Pass 1: 1 card per distinct rank
        for (const r of sortedKickerRanks) {
          dedupedKickers.push(
            pickPreferredCards(byKickerRank.get(r)!, 1, protectedIds, mustId)[0],
          );
        }
        // Pass 2: optional 2nd card per multi-card rank when allowed
        if (config.allowPairAsTwoSinglesInAirplane) {
          for (const r of sortedKickerRanks) {
            const list = byKickerRank.get(r)!;
            if (list.length >= 2) {
              const picked2 = pickPreferredCards(list, 2, protectedIds, mustId);
              if (picked2[1]) {
                dedupedKickers.push(picked2[1]);
              }
            }
          }
        }

        const pushIfTwoSingles = (candidateCards: Card[]) => {
          const combo = evaluateCombo(candidateCards, config);
          if (combo && combo.type === 'AIRPLANE_TWO_SINGLES') {
            pushIfBeats(combo);
          }
        };

        if (mustId && !bodyHasMust) {
          const mustCard = hand.find((c) => c.id === mustId);
          if (
            mustCard &&
            !bodyRanks.has(mustCard.rankValue) &&
            (config.allowTwoInKicker || mustCard.rankValue !== 15)
          ) {
            const rest = dedupedKickers.filter((c) => c.id !== mustCard.id);
            const restSets = generateCombinations(rest, 2 * len - 1, 16);
            for (const rs of restSets) {
              pushIfTwoSingles([...body, mustCard, ...rs]);
            }
          }
        } else {
          const kickerSets = generateCombinations(dedupedKickers, 2 * len, 16);
          for (const ks of kickerSets) {
            pushIfTwoSingles([...body, ...ks]);
          }
        }
      }
    }
  }

  // 7. AIRPLANE_PAIRS
  if (wantType('AIRPLANE_PAIRS')) {
    const minLen = currentCombo ? currentCombo.length : 2;
    const maxLen = currentCombo ? currentCombo.length : 5;
    for (let len = minLen; len <= maxLen; len++) {
      for (let start = 3; start <= 14 - len + 1; start++) {
        const end = start + len - 1;
        if (currentCombo && end <= currentCombo.mainRank) continue;
        let ok = true;
        const body: Card[] = [];
        const bodyRanks = new Set<number>();
        for (let r = start; r <= end; r++) {
          const list = byRank.get(r);
          if (!list || list.length < 3) {
            ok = false;
            break;
          }
          bodyRanks.add(r);
          body.push(...pickPreferredCards(list, 3, protectedIds, mustId));
        }
        if (!ok) continue;

        const pairCandidates: Card[][] = [];
        const sortedRanks = [...byRank.keys()].sort((a, b) => a - b);
        for (const pr of sortedRanks) {
          if (pr <= 14 && !bodyRanks.has(pr) && byRank.get(pr)!.length >= 2) {
            pairCandidates.push(pickPreferredCards(byRank.get(pr)!, 2, protectedIds, mustId));
          }
        }
        const pairCombos = generateCombinations(pairCandidates, len, 12);
        for (const pc of pairCombos) {
          pushIfBeats(evaluateCombo([...body, ...pc.flat()], config));
        }
      }
    }
  }

  // 7b. FOUR_PLUS_TWO (ordinary non-bomb: four of a kind 3..A + 2 cards)
  if (config.allowFourPlusTwo && wantType('FOUR_PLUS_TWO')) {
    const ranks = [...byRank.keys()].sort((a, b) => a - b);
    for (const r of ranks) {
      if (r >= 15) continue;
      if (currentCombo && r <= currentCombo.mainRank) continue;
      const list = byRank.get(r)!;
      if (list.length !== 4) continue;

      const availableKickers = sortCardsByRank(
        hand.filter(
          (c) =>
            c.rankValue !== r &&
            (config.allowTwoInKicker || c.rankValue !== 15),
        ),
      ).reverse(); // smallest first
      availableKickers.sort((a, b) => {
        const ca = byRank.get(a.rankValue)!.length === 1 ? 0 : 1;
        const cb = byRank.get(b.rankValue)!.length === 1 ? 0 : 1;
        if (ca !== cb) return ca - cb;
        if (a.rankValue !== b.rankValue) return a.rankValue - b.rankValue;
        return a.points - b.points;
      });

      const byKickerRank = groupCardsByRankValue(availableKickers);
      const dedupedKickers: Card[] = [];
      const sortedKickerRanks = [...byKickerRank.keys()].sort((a, b) => {
        const ca = byKickerRank.get(a)!.length === 1 ? 0 : 1;
        const cb = byKickerRank.get(b)!.length === 1 ? 0 : 1;
        if (ca !== cb) return ca - cb;
        return a - b;
      });
      // Pass 1: 1 card per distinct rank
      for (const kr of sortedKickerRanks) {
        dedupedKickers.push(
          pickPreferredCards(byKickerRank.get(kr)!, 1, protectedIds, mustId)[0],
        );
      }
      // Pass 2: allow 2nd card of non-2 rank so 4444+77 is also emitted
      for (const kr of sortedKickerRanks) {
        if (kr >= 15) continue;
        const kList = byKickerRank.get(kr)!;
        if (kList.length >= 2) {
          const picked2 = pickPreferredCards(kList, 2, protectedIds, mustId);
          if (picked2[1]) dedupedKickers.push(picked2[1]);
        }
      }

      const seenKickerSignatures = new Set<string>();
      const pushFourPlusTwo = (k1: Card, k2: Card) => {
        const sig = [k1.rankValue, k2.rankValue].sort((a, b) => a - b).join(',');
        if (seenKickerSignatures.has(sig)) return;
        const combo = evaluateCombo([...list, k1, k2], config);
        if (combo && combo.type === 'FOUR_PLUS_TWO') {
          seenKickerSignatures.add(sig);
          pushIfBeats(combo);
        }
      };

      const bodyHasMust = mustId ? list.some((c) => c.id === mustId) : false;
      if (mustId && !bodyHasMust) {
        const mustCard = hand.find((c) => c.id === mustId);
        if (
          mustCard &&
          mustCard.rankValue !== r &&
          (config.allowTwoInKicker || mustCard.rankValue !== 15)
        ) {
          for (const other of dedupedKickers) {
            if (other.id === mustCard.id) continue;
            pushFourPlusTwo(mustCard, other);
            if (seenKickerSignatures.size >= 16) break;
          }
        }
      } else {
        const pairs = generateCombinations(dedupedKickers, 2, 24);
        for (const [k1, k2] of pairs) {
          pushFourPlusTwo(k1, k2);
          if (seenKickerSignatures.size >= 16) break;
        }
      }
    }
  }

  // 8. 50K (REAL and FAKE)
  const fives = byRank.get(5) ?? [];
  const tens = byRank.get(10) ?? [];
  const kings = byRank.get(13) ?? [];
  if (fives.length > 0 && tens.length > 0 && kings.length > 0) {
    let addedFake = false;
    for (const c5 of fives) {
      for (const c10 of tens) {
        for (const cK of kings) {
          const combo = evaluateCombo([c5, c10, cK], config);
          if (!combo) continue;
          if (combo.type === 'REAL_50K') {
            pushIfBeats(combo);
          } else if (combo.type === 'FAKE_50K' && !addedFake) {
            pushIfBeats(combo);
            addedFake = true;
          }
        }
      }
    }
  }

  // 9. BOMB_4
  for (const [r, list] of byRank.entries()) {
    if (r <= 14 && list.length === 4) {
      pushIfBeats(evaluateCombo(list, config));
    }
  }

  // 9b. Split four-threes rule: remaining single 3 acts as BOMB_4 (mainRank 3)
  if (config.allowSplitFourThreesBomb && context.canPlaySingleThreeAsBomb) {
    const threes = byRank.get(3) ?? [];
    if (threes.length === 1) {
      pushIfBeats(
        evaluateCombo(threes, config, { singleThreeAsFourBomb: true }),
      );
    }
  }

  // 10. BOMB_2222
  const twos = byRank.get(15) ?? [];
  if (twos.length === 4 && context.canPlayFourTwosBomb) {
    pushIfBeats(evaluateCombo(twos, config));
  }

  // 11. JOKER_BOMB
  const sj = byRank.get(16)?.[0];
  const bj = byRank.get(17)?.[0];
  if (sj && bj) {
    pushIfBeats(evaluateCombo([sj, bj], config));
  }

  if (mustId) {
    return results.filter((combo) =>
      combo.cards.some((c) => c.id === mustId),
    );
  }

  return results;
}
