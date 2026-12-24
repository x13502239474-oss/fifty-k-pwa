import { createDeck, shuffleDeck } from '../CardEngine.js';
import {
  createRound,
  getObservation,
  submitDeclaration,
  submitPass,
  submitPlay,
} from '../GameEngine.js';
import type { AILevel, Card, GameState, SeatIndex } from '../types.js';
import { decideAction, decideDeclaration } from './AIEngine.js';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimulatedRoundStats {
  state: GameState;
  decisionMsByLevel: Record<number, { count: number; totalMs: number }>;
}

export function simulateRound(
  levels: [AILevel, AILevel, AILevel, AILevel],
  options: {
    seed?: number;
    customDeck?: readonly Card[];
    dealStarter?: SeatIndex;
  } = {},
): SimulatedRoundStats {
  const rng = mulberry32(options.seed ?? 12345);
  let state = createRound({
    dealStarter: options.dealStarter ?? 0,
    customDeck: options.customDeck,
    rng,
  });

  const decisionMsByLevel: Record<number, { count: number; totalMs: number }> = {
    1: { count: 0, totalMs: 0 },
    2: { count: 0, totalMs: 0 },
    3: { count: 0, totalMs: 0 },
    4: { count: 0, totalMs: 0 },
    5: { count: 0, totalMs: 0 },
  };

  while (state.phase === 'DECLARATION') {
    const seat = state.declarationOrder[state.declarationIndex];
    const obs = getObservation(state, seat);
    const lvl = levels[seat];
    const t0 = performance.now();
    const declare = decideDeclaration(obs, lvl, rng);
    const dt = performance.now() - t0;
    decisionMsByLevel[lvl].count++;
    decisionMsByLevel[lvl].totalMs += dt;
    state = submitDeclaration(state, seat, declare);
  }

  let guard = 0;
  while (state.phase === 'PLAYING' && guard++ < 600) {
    const seat = state.currentTrick.currentTurn;
    const obs = getObservation(state, seat);
    const lvl = levels[seat];
    const t0 = performance.now();
    const action = decideAction(obs, lvl, rng);
    const dt = performance.now() - t0;
    decisionMsByLevel[lvl].count++;
    decisionMsByLevel[lvl].totalMs += dt;

    if (action.type === 'PLAY') {
      state = submitPlay(state, seat, action.cardIds);
    } else {
      state = submitPass(state, seat);
    }
  }

  if (state.phase !== 'FINISHED') {
    throw new Error('Simulation exceeded move guard without finishing');
  }

  return { state, decisionMsByLevel };
}

export interface HeadToHeadResult {
  highLevel: AILevel;
  lowLevel: AILevel;
  deals: number;
  roundsPlayed: number;
  highTotalScore: number;
  lowTotalScore: number;
  highAvgDeltaPerSeatRound: number;
  highWinRate: number;
  highFirstPlaceRate: number;
  highLastPlaceRate: number;
  highAvgMs: number;
  lowAvgMs: number;
}

/**
 * Runs paired duplicate deals: each deck is played twice with seat assignments
 * [H, L, H, L] and [L, H, L, H] (alternating opposite seats for fair 2v2/1v3 comparison).
 */
export function runPairedBenchmark(
  highLevel: AILevel,
  lowLevel: AILevel,
  deals = 100,
  baseSeed = 202601,
): HeadToHeadResult {
  const baseDeck = createDeck();
  let highTotalScore = 0;
  let lowTotalScore = 0;
  let highWins = 0;
  let highSeatsTotal = 0;
  let highFirsts = 0;
  let highLasts = 0;
  let highMs = 0;
  let highCount = 0;
  let lowMs = 0;
  let lowCount = 0;

  for (let d = 0; d < deals; d++) {
    const rng = mulberry32(baseSeed + d * 7919);
    const deck = shuffleDeck(baseDeck, rng);
    const dealStarter = (d % 4) as SeatIndex;

    const configs: [AILevel, AILevel, AILevel, AILevel][] = [
      [highLevel, lowLevel, highLevel, lowLevel],
      [lowLevel, highLevel, lowLevel, highLevel],
    ];

    for (let cIdx = 0; cIdx < configs.length; cIdx++) {
      const levels = configs[cIdx];
      const sim = simulateRound(levels, {
        seed: baseSeed + d * 997 + cIdx,
        customDeck: deck,
        dealStarter,
      });
      const settlement = sim.state.settlement!;
      for (let s = 0; s < 4; s++) {
        const seat = s as SeatIndex;
        const delta = settlement.seatScoreDeltas[seat];
        if (levels[seat] === highLevel) {
          highTotalScore += delta;
          highSeatsTotal++;
          if (delta > 0) highWins++;
          if (settlement.finishOrder[0] === seat) highFirsts++;
          if (settlement.finishOrder[3] === seat) highLasts++;
        } else {
          lowTotalScore += delta;
        }
      }
      highMs += sim.decisionMsByLevel[highLevel].totalMs;
      highCount += sim.decisionMsByLevel[highLevel].count;
      lowMs += sim.decisionMsByLevel[lowLevel].totalMs;
      lowCount += sim.decisionMsByLevel[lowLevel].count;
    }
  }

  return {
    highLevel,
    lowLevel,
    deals,
    roundsPlayed: deals * 2,
    highTotalScore,
    lowTotalScore,
    highAvgDeltaPerSeatRound: highTotalScore / highSeatsTotal,
    highWinRate: highWins / highSeatsTotal,
    highFirstPlaceRate: highFirsts / highSeatsTotal,
    highLastPlaceRate: highLasts / highSeatsTotal,
    highAvgMs: highCount > 0 ? highMs / highCount : 0,
    lowAvgMs: lowCount > 0 ? lowMs / lowCount : 0,
  };
}

export interface PureTeamBenchmarkResult {
  highLevel: AILevel;
  lowLevel: AILevel;
  games2v2: number;
  avgTeamDiff2v2: number;
  winRate2v2: number;
  firstPlaceRate2v2: number;
  lastPlaceRate2v2: number;
  silent1v3HighSoloWins: number;
  silent1v3HighSoloTotal: number;
  silent1v3LowSoloWins: number;
  silent1v3LowSoloTotal: number;
  highAvgMs: number;
  lowAvgMs: number;
}

/**
 * Unbiased team-duplicate benchmark:
 * - For normal 2v2 deals, plays BOTH team assignments (High=TeamA vs Low=TeamB, and flipped).
 * - For silent dual-joker 1v3 deals, plays BOTH High-solo vs 3xLow and Low-solo vs 3xHigh.
 */
export function runPureTeamBenchmark(
  highLevel: AILevel,
  lowLevel: AILevel,
  deals = 60,
  baseSeed = 91000,
): PureTeamBenchmarkResult {
  const baseDeck = createDeck();
  let games2v2 = 0;
  let sumDiff2v2 = 0;
  let wins2v2 = 0;
  let firsts2v2 = 0;
  let lasts2v2 = 0;
  let hSoloWins = 0;
  let hSoloTotal = 0;
  let lSoloWins = 0;
  let lSoloTotal = 0;
  let highMs = 0;
  let highCount = 0;
  let lowMs = 0;
  let lowCount = 0;

  for (let d = 0; d < deals; d++) {
    const rng = mulberry32(baseSeed + d * 7919);
    const deck = shuffleDeck(baseDeck, rng);
    const dealStarter = (d % 4) as SeatIndex;
    const probe = createRound({ dealStarter, customDeck: deck, rng });
    const tInfo = probe.trueTeamInfo;

    const runLineup = (
      levels: [AILevel, AILevel, AILevel, AILevel],
      seed: number,
    ) => {
      let st = createRound({ dealStarter, customDeck: deck, rng: mulberry32(seed) });
      const playRng = mulberry32(seed + 13);
      while (st.phase === 'DECLARATION') {
        st = submitDeclaration(st, st.declarationOrder[st.declarationIndex], false);
      }
      let guard = 0;
      while (st.phase === 'PLAYING' && guard++ < 600) {
        const seat = st.currentTrick.currentTurn;
        const lvl = levels[seat];
        const t0 = performance.now();
        const act = decideAction(getObservation(st, seat), lvl, playRng);
        const dt = performance.now() - t0;
        if (lvl === highLevel) {
          highMs += dt;
          highCount++;
        } else {
          lowMs += dt;
          lowCount++;
        }
        st =
          act.type === 'PLAY'
            ? submitPlay(st, seat, act.cardIds)
            : submitPass(st, seat);
      }
      return st.settlement!;
    };

    if (tInfo.mode === 'NORMAL_2V2') {
      for (const hIsA of [true, false]) {
        const levels: [AILevel, AILevel, AILevel, AILevel] = [
          lowLevel,
          lowLevel,
          lowLevel,
          lowLevel,
        ];
        const hTeam = hIsA ? tInfo.teamA : tInfo.teamB;
        for (const s of hTeam) levels[s] = highLevel;
        const set = runLineup(levels, baseSeed + d * 997 + (hIsA ? 0 : 1));
        const diff = hIsA ? set.finalNetDiffA : -set.finalNetDiffA;
        games2v2++;
        sumDiff2v2 += diff;
        if (diff > 0) wins2v2++;
        if (hTeam.includes(set.finishOrder[0])) firsts2v2++;
        if (hTeam.includes(set.finishOrder[3])) lasts2v2++;
      }
    } else {
      for (const hIsSolo of [true, false]) {
        const levels: [AILevel, AILevel, AILevel, AILevel] = hIsSolo
          ? [lowLevel, lowLevel, lowLevel, lowLevel]
          : [highLevel, highLevel, highLevel, highLevel];
        levels[tInfo.teamA[0]] = hIsSolo ? highLevel : lowLevel;
        const set = runLineup(levels, baseSeed + d * 997 + (hIsSolo ? 2 : 3));
        if (hIsSolo) {
          hSoloTotal++;
          if (set.finalNetDiffA > 0) hSoloWins++;
        } else {
          lSoloTotal++;
          if (set.finalNetDiffA > 0) lSoloWins++;
        }
      }
    }
  }

  return {
    highLevel,
    lowLevel,
    games2v2,
    avgTeamDiff2v2: games2v2 > 0 ? sumDiff2v2 / games2v2 : 0,
    winRate2v2: games2v2 > 0 ? wins2v2 / games2v2 : 0,
    firstPlaceRate2v2: games2v2 > 0 ? firsts2v2 / games2v2 : 0,
    lastPlaceRate2v2: games2v2 > 0 ? lasts2v2 / games2v2 : 0,
    silent1v3HighSoloWins: hSoloWins,
    silent1v3HighSoloTotal: hSoloTotal,
    silent1v3LowSoloWins: lSoloWins,
    silent1v3LowSoloTotal: lSoloTotal,
    highAvgMs: highCount > 0 ? highMs / highCount : 0,
    lowAvgMs: lowCount > 0 ? lowMs / lowCount : 0,
  };
}
