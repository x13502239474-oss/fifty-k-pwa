import { sortCardsByRank } from '../CardEngine.js';
import { evaluateCombo } from '../HandEvaluator.js';
import {
  type Card,
  type Combo,
  DEFAULT_RULE_CONFIG,
  type RuleConfig,
} from '../types.js';
import type { HandPartition } from './types.js';

function removeCards(hand: readonly Card[], toRemove: readonly Card[]): Card[] {
  const removeIds = new Set(toRemove.map((c) => c.id));
  return hand.filter((c) => !removeIds.has(c.id));
}

function groupByRank(cards: readonly Card[]): Map<number, Card[]> {
  const map = new Map<number, Card[]>();
  for (const c of cards) {
    const arr = map.get(c.rankValue);
    if (arr) arr.push(c);
    else map.set(c.rankValue, [c]);
  }
  return map;
}

export function decomposeHand(
  hand: readonly Card[],
  canPlayFourTwosBomb: boolean,
  config: RuleConfig = DEFAULT_RULE_CONFIG,
): HandPartition {
  let rem = sortCardsByRank(hand);
  let jokerBomb: Combo | null = null;
  let fourTwosBomb: Combo | null = null;
  const bombs4: Combo[] = [];
  const real50Ks: Combo[] = [];
  const fake50Ks: Combo[] = [];
  const airplanes: Combo[] = [];
  const triples: Combo[] = [];
  const consecutivePairs: Combo[] = [];
  const pairs: Combo[] = [];

  // Special fast path: final 3-card bare triple (when allowed as last play)
  if (hand.length === 3 && config.allowBareTripleOnLastPlay) {
    const bareTriple = evaluateCombo(rem, config, { isLastPlay: true });
    if (bareTriple && bareTriple.type === 'TRIPLE') {
      return {
        jokerBomb: null,
        fourTwosBomb: null,
        bombs4: [],
        real50Ks: [],
        fake50Ks: [],
        airplanes: [],
        triples: [bareTriple],
        consecutivePairs: [],
        pairs: [],
        singles: [],
        leftoverBareTriples: 0,
        turnCount: 1,
        bombCount: 0,
        fiftyKCount: 0,
        highControlCount: bareTriple.mainRank >= 12 ? 1 : 0,
        exposedPointCount: 0,
        strengthScore: 97.5,
      };
    }
  }

  // 1. Joker bomb
  const sj = rem.find((c) => c.rank === 'SJ');
  const bj = rem.find((c) => c.rank === 'BJ');
  if (sj && bj) {
    jokerBomb = evaluateCombo([sj, bj], config);
    if (jokerBomb) rem = removeCards(rem, [sj, bj]);
  }

  // 2. 4-of-a-kind bombs (and 2222 if unlocked)
  const byRank1 = groupByRank(rem);
  for (const [r, list] of [...byRank1.entries()].sort((a, b) => b[0] - a[0])) {
    if (list.length === 4) {
      if (r === 15 && canPlayFourTwosBomb) {
        fourTwosBomb = evaluateCombo(list, config);
        if (fourTwosBomb) rem = removeCards(rem, list);
      } else if (r <= 14) {
        const b = evaluateCombo(list, config);
        if (b) {
          bombs4.push(b);
          rem = removeCards(rem, list);
        }
      }
    }
  }

  // 3. Real 50Ks (S > H > C > D)
  for (const suit of ['SPADE', 'HEART', 'CLUB', 'DIAMOND'] as const) {
    const c5 = rem.find((c) => c.suit === suit && c.rank === '5');
    const c10 = rem.find((c) => c.suit === suit && c.rank === '10');
    const cK = rem.find((c) => c.suit === suit && c.rank === 'K');
    if (c5 && c10 && cK) {
      const c = evaluateCombo([c5, c10, cK], config);
      if (c) {
        real50Ks.push(c);
        rem = removeCards(rem, [c5, c10, cK]);
      }
    }
  }

  // 4. Fake 50K if leftover 5, 10, K don't belong to triples
  while (true) {
    const byR = groupByRank(rem);
    const l5 = (byR.get(5) ?? []).filter(() => (byR.get(5)?.length ?? 0) < 3);
    const l10 = (byR.get(10) ?? []).filter(() => (byR.get(10)?.length ?? 0) < 3);
    const lK = (byR.get(13) ?? []).filter(() => (byR.get(13)?.length ?? 0) < 3);
    if (l5.length > 0 && l10.length > 0 && lK.length > 0) {
      const c = evaluateCombo([l5[0], l10[0], lK[0]], config);
      if (c) {
        fake50Ks.push(c);
        rem = removeCards(rem, [l5[0], l10[0], lK[0]]);
        continue;
      }
    }
    break;
  }

  // 5. Extract consecutive triples (bodies) and single triples (3..A)
  const bodyMap = groupByRank(rem);
  const tripleRanks: number[] = [];
  for (const [r, list] of bodyMap.entries()) {
    if (r <= 14 && list.length === 3) {
      tripleRanks.push(r);
    }
  }
  tripleRanks.sort((a, b) => a - b);

  // Group consecutive triple runs
  const runs: number[][] = [];
  for (const r of tripleRanks) {
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === r - 1) {
      last.push(r);
    } else {
      runs.push([r]);
    }
  }

  const tripleBodiesToAttach: Card[][] = [];
  const airplaneRuns: number[][] = [];
  for (const run of runs) {
    if (run.length >= 2) {
      airplaneRuns.push(run);
    } else {
      const r = run[0];
      const cards = bodyMap.get(r)!;
      tripleBodiesToAttach.push(cards);
    }
  }

  // Remove triple bodies temporarily to inspect leftover kickers
  const allTripleCards = [
    ...airplaneRuns.flat().map((r) => bodyMap.get(r)!).flat(),
    ...tripleBodiesToAttach.flat(),
  ];
  let nonTripleRem = removeCards(rem, allTripleCards);

  // 6. Consecutive pairs on nonTripleRem
  while (true) {
    const prMap = groupByRank(nonTripleRem);
    const pairRanks = [...prMap.entries()]
      .filter(([r, list]) => r <= 14 && list.length === 2)
      .map(([r]) => r)
      .sort((a, b) => a - b);

    let bestRun: number[] = [];
    let cur: number[] = [];
    for (const r of pairRanks) {
      if (cur.length === 0 || cur[cur.length - 1] === r - 1) {
        cur.push(r);
      } else {
        if (cur.length > bestRun.length) bestRun = cur;
        cur = [r];
      }
    }
    if (cur.length > bestRun.length) bestRun = cur;

    if (bestRun.length >= 2) {
      const cpCards = bestRun.flatMap((r) => prMap.get(r)!);
      const cp = evaluateCombo(cpCards, config);
      if (cp) {
        consecutivePairs.push(cp);
        nonTripleRem = removeCards(nonTripleRem, cpCards);
        continue;
      }
    }
    break;
  }

  // Separate remaining nonTripleRem into pairs and singles
  const remMap = groupByRank(nonTripleRem);
  const availPairs: Card[][] = [];
  const availSingles: Card[] = [];

  for (const [r, list] of [...remMap.entries()].sort((a, b) => a[0] - b[0])) {
    if (r <= 14 && list.length === 2) {
      availPairs.push(list);
    } else {
      availSingles.push(...list);
    }
  }
  availSingles.sort((a, b) => a.rankValue - b.rankValue);

  let leftoverBareTriples = 0;

  // Attach kickers to airplanes first
  for (const run of airplaneRuns) {
    const k = run.length;
    const bodyCards = run.flatMap((r) => bodyMap.get(r)!);
    const eligibleSingles = availSingles.filter(
      (c) => config.allowTwoInKicker || c.rankValue !== 15,
    );
    // Prefer shedding 2*k low distinct-rank dead singles via AIRPLANE_TWO_SINGLES
    const distinctLow: Card[] = [];
    for (const c of eligibleSingles) {
      if (c.rankValue > 13) continue;
      if (!distinctLow.some((d) => d.rankValue === c.rankValue)) {
        distinctLow.push(c);
        if (distinctLow.length === 2 * k) break;
      }
    }
    if (distinctLow.length === 2 * k) {
      const combo = evaluateCombo([...bodyCards, ...distinctLow], config);
      if (combo && combo.type === 'AIRPLANE_TWO_SINGLES') {
        airplanes.push(combo);
        const removeSet = new Set(distinctLow.map((c) => c.id));
        for (let i = availSingles.length - 1; i >= 0; i--) {
          if (removeSet.has(availSingles[i].id)) {
            availSingles.splice(i, 1);
          }
        }
        continue;
      }
    }
    if (eligibleSingles.length >= k) {
      const chosen = eligibleSingles.slice(0, k);
      const combo = evaluateCombo([...bodyCards, ...chosen], config);
      if (combo) {
        airplanes.push(combo);
        for (const c of chosen) {
          const idx = availSingles.findIndex((x) => x.id === c.id);
          if (idx >= 0) availSingles.splice(idx, 1);
        }
        continue;
      }
    }
    if (availPairs.length >= k) {
      const chosenPairs = availPairs.splice(0, k);
      const combo = evaluateCombo([...bodyCards, ...chosenPairs.flat()], config);
      if (combo) {
        airplanes.push(combo);
        continue;
      }
    }
    // Cannot form airplane -> split into individual triples or count penalty
    for (const r of run) {
      tripleBodiesToAttach.push(bodyMap.get(r)!);
    }
  }

  // Attach kickers to single triples
  for (let ti = 0; ti < tripleBodiesToAttach.length; ti++) {
    const body = tripleBodiesToAttach[ti];
    const remainingTriplesAfter = tripleBodiesToAttach.length - 1 - ti;

    // Prefer shedding two low distinct-rank dead singles via TRIPLE_PLUS_TWO_SINGLES
    const eligibleSingles = availSingles.filter(
      (c) => config.allowTwoInKicker || c.rankValue !== 15,
    );
    const distinctLow: Card[] = [];
    for (const c of eligibleSingles) {
      if (c.rankValue > 13) continue;
      if (!distinctLow.some((d) => d.rankValue === c.rankValue)) {
        distinctLow.push(c);
        if (distinctLow.length === 2) break;
      }
    }
    if (
      distinctLow.length === 2 &&
      eligibleSingles.length >= remainingTriplesAfter + 2
    ) {
      const [k1, k2] = distinctLow;
      const combo = evaluateCombo([...body, k1, k2], config);
      if (combo) {
        const removeSet = new Set([k1.id, k2.id]);
        for (let i = availSingles.length - 1; i >= 0; i--) {
          if (removeSet.has(availSingles[i].id)) {
            availSingles.splice(i, 1);
          }
        }
        triples.push(combo);
        continue;
      }
    }

    const singleIdx = availSingles.findIndex(
      (c) => config.allowTwoInKicker || c.rankValue !== 15,
    );
    if (singleIdx >= 0 && (availSingles[singleIdx].rankValue <= 13 || availPairs.length === 0)) {
      const [kicker] = availSingles.splice(singleIdx, 1);
      const combo = evaluateCombo([...body, kicker], config);
      if (combo) {
        triples.push(combo);
        continue;
      }
    }
    if (availPairs.length > 0) {
      const chosenPair = availPairs.shift()!;
      const combo = evaluateCombo([...body, ...chosenPair], config);
      if (combo) {
        triples.push(combo);
        continue;
      }
    }
    if (singleIdx >= 0) {
      const [kicker] = availSingles.splice(singleIdx, 1);
      const combo = evaluateCombo([...body, kicker], config);
      if (combo) {
        triples.push(combo);
        continue;
      }
    }
    // Still no kicker! Must split bare triple into pair + single (2 turns!)
    leftoverBareTriples++;
    const pairPart = evaluateCombo(body.slice(0, 2), config);
    if (pairPart) availPairs.push(body.slice(0, 2));
    availSingles.push(body[2]);
  }

  for (const pCards of availPairs) {
    const p = evaluateCombo(pCards, config);
    if (p) pairs.push(p);
  }

  const bombCount =
    (jokerBomb ? 1 : 0) + (fourTwosBomb ? 1 : 0) + bombs4.length;
  const fiftyKCount = real50Ks.length + fake50Ks.length;

  const turnCount =
    bombCount +
    fiftyKCount +
    airplanes.length +
    triples.length +
    consecutivePairs.length +
    pairs.length +
    availSingles.length;

  // Count high controls
  let highControlCount = bombCount + fiftyKCount;
  for (const s of availSingles) {
    if (s.rankValue >= 14) highControlCount++;
  }
  for (const p of pairs) {
    if (p.mainRank >= 13) highControlCount++;
  }
  for (const t of triples) {
    if (t.mainRank >= 12) highControlCount++;
  }

  let exposedPointCount = 0;
  for (const s of availSingles) {
    if (s.points > 0) exposedPointCount++;
  }

  // Strength score heuristic (roughly 0..100)
  const strengthScore =
    100 -
    turnCount * 6.5 +
    bombCount * 15 +
    fiftyKCount * 10 +
    highControlCount * 4 -
    exposedPointCount * 2 -
    leftoverBareTriples * 8;

  return {
    jokerBomb,
    fourTwosBomb,
    bombs4,
    real50Ks,
    fake50Ks,
    airplanes,
    triples,
    consecutivePairs,
    pairs,
    singles: availSingles,
    leftoverBareTriples,
    turnCount,
    bombCount,
    fiftyKCount,
    highControlCount,
    exposedPointCount,
    strengthScore,
  };
}
