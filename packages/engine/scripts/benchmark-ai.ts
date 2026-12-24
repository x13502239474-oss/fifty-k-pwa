import {
  createDeck,
  shuffleDeck,
  type AILevel,
  type SeatIndex,
} from '../src/index.js';
import {
  mulberry32,
  runPureTeamBenchmark,
  simulateRound,
} from '../src/ai/Simulator.js';

console.log('=== 五十K (50K) 五级 AI 纯阵营复式压测 (Pure Team Duplicate Deals) ===');
const pairs: [AILevel, AILevel][] = [
  [2, 1],
  [3, 2],
  [4, 3],
  [5, 4],
  [5, 3],
  [5, 1],
];

for (const [high, low] of pairs) {
  const res = runPureTeamBenchmark(high, low, 100, 91000 + high * 100 + low);
  console.log(
    `L${high} vs L${low} (${res.games2v2} 2v2 games): ` +
      `avgDiff=${res.avgTeamDiff2v2 >= 0 ? '+' : ''}${res.avgTeamDiff2v2.toFixed(2)} | ` +
      `winRate=${(res.winRate2v2 * 100).toFixed(1)}% | ` +
      `1st=${(res.firstPlaceRate2v2 * 100).toFixed(1)}% | ` +
      `4th=${(res.lastPlaceRate2v2 * 100).toFixed(1)}% | ` +
      `1v3(H=${res.silent1v3HighSoloWins}/${res.silent1v3HighSoloTotal}, L=${res.silent1v3LowSoloWins}/${res.silent1v3LowSoloTotal}) | ` +
      `avgMs(L${high})=${res.highAvgMs.toFixed(2)}ms`,
  );
}

// Strategic telemetry on 200 L5 full games
let totalRounds = 200;
let declaredRounds = 0;
let declaredWins = 0;
let nonJokerDeclares = 0;
let dualJokerCount = 0;
let dualJokerSilentCount = 0;
let dualJokerSilentWins = 0;
let totalDecisionMs = 0;
let totalDecisions = 0;

const baseDeck = createDeck();
for (let i = 0; i < totalRounds; i++) {
  const rng = mulberry32(99000 + i * 101);
  const deck = shuffleDeck(baseDeck, rng);
  const sim = simulateRound([5, 5, 5, 5], {
    seed: 55000 + i,
    customDeck: deck,
    dealStarter: (i % 4) as SeatIndex,
  });
  const st = sim.state;
  const settlement = st.settlement!;
  totalDecisionMs += sim.decisionMsByLevel[5].totalMs;
  totalDecisions += sim.decisionMsByLevel[5].count;

  if (st.trueTeamInfo.dualJokerSeat !== null) {
    dualJokerCount++;
    if (st.trueTeamInfo.mode === 'SILENT_DUAL_JOKER_1V3') {
      dualJokerSilentCount++;
      if (settlement.winnerTeam === 'TEAM_A') dualJokerSilentWins++;
    }
  }
  if (st.trueTeamInfo.mode === 'DECLARED_1V3') {
    declaredRounds++;
    if (settlement.winnerTeam === 'TEAM_A') declaredWins++;
    const dSeat = st.trueTeamInfo.declaredSeat!;
    const hadJoker = st.initialHands[dSeat].some(
      (c) => c.rank === 'BJ' || c.rank === 'SJ',
    );
    if (!hadJoker) nonJokerDeclares++;
  }
}

console.log('\n=== L5 顶级 AI 战术指标 (200 局全 L5 对局) ===');
console.log(`主动宣战局数: ${declaredRounds}/${totalRounds} (宣战胜率: ${declaredRounds ? ((declaredWins / declaredRounds) * 100).toFixed(1) : 0}%)`);
console.log(`无王主动宣战次数: ${nonJokerDeclares}`);
console.log(`双王同持次数: ${dualJokerCount}, 选择静默伪装: ${dualJokerSilentCount} (${dualJokerCount ? ((dualJokerSilentCount / dualJokerCount) * 100).toFixed(1) : 0}%), 静默胜率: ${dualJokerSilentCount ? ((dualJokerSilentWins / dualJokerSilentCount) * 100).toFixed(1) : 0}%`);
console.log(`L5 平均单步决策耗时: ${(totalDecisionMs / Math.max(1, totalDecisions)).toFixed(3)}ms`);
