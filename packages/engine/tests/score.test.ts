import { describe, expect, it } from 'vitest';
import {
  calculateSettlement,
  DEFAULT_RULE_CONFIG,
  type TrueTeamInfo,
} from '../src/index.js';

const team2v2: TrueTeamInfo = {
  mode: 'NORMAL_2V2',
  teamA: [0, 1],
  teamB: [2, 3],
  declaredSeat: null,
  dualJokerSeat: null,
  bigJokerHolder: 0,
  smallJokerHolder: 1,
};

const teamSilent1v3: TrueTeamInfo = {
  mode: 'SILENT_DUAL_JOKER_1V3',
  teamA: [0],
  teamB: [1, 2, 3],
  declaredSeat: null,
  dualJokerSeat: 0,
  bigJokerHolder: 0,
  smallJokerHolder: 0,
};

const teamDeclared1v3: TrueTeamInfo = {
  mode: 'DECLARED_1V3',
  teamA: [0],
  teamB: [1, 2, 3],
  declaredSeat: 0,
  dualJokerSeat: null,
  bigJokerHolder: 1,
  smallJokerHolder: 2,
};

describe('ScoreEngine (Spec 17.3)', () => {
  it('handles 2v2 tribute when 上游 teammate is NOT 末游', () => {
    const res = calculateSettlement({
      trueTeamInfo: team2v2,
      finishOrder: [0, 2, 1, 3], // Team A is 1st & 3rd
      capturedBySeat: [30, 25, 25, 10], // 10 pts discarded in seat 3 hand
      fourthRemainingPoints: 10,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(res.teamARaw).toBe(55);
    expect(res.teamBRaw).toBe(35);
    expect(res.discardedPoints).toBe(10);
    expect(res.teamARaw + res.teamBRaw + res.discardedPoints).toBe(100);
    expect(res.tributeWinner).toBe('TEAM_A');
    expect(res.teamAAfterTribute).toBe(75);
    expect(res.teamBAfterTribute).toBe(15);
    expect(res.multiplier).toBe(1);
    expect(res.finalNetDiffA).toBe(60);
    expect(res.seatScoreDeltas).toEqual([60, 60, -60, -60]);
  });

  it('handles 2v2 tie (0 tribute) when 上游 and 末游 are teammates', () => {
    const res = calculateSettlement({
      trueTeamInfo: team2v2,
      finishOrder: [0, 2, 3, 1], // Team A is 1st & 4th
      capturedBySeat: [40, 10, 30, 20],
      fourthRemainingPoints: 0,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(res.tributeWinner).toBe('TIE');
    expect(res.tributePoints).toBe(0);
    expect(res.teamAAfterTribute).toBe(50);
    expect(res.teamBAfterTribute).toBe(50);
    expect(res.finalNetDiffA).toBe(0);
  });

  it('clamps losing team at 0 while winner still gets full +20', () => {
    const res = calculateSettlement({
      trueTeamInfo: team2v2,
      finishOrder: [0, 1, 2, 3],
      capturedBySeat: [60, 30, 10, 0],
      fourthRemainingPoints: 0,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(res.teamARaw).toBe(90);
    expect(res.teamBRaw).toBe(10);
    expect(res.teamAAfterTribute).toBe(110);
    expect(res.teamBAfterTribute).toBe(0); // Clamped, never -10
    expect(res.finalNetDiffA).toBe(110);
  });

  it('handles 1v3 all 4 places & silent dual-joker NOT doubled', () => {
    // Silent dual-joker 1st place: +20 tribute, x1 multiplier
    const r1 = calculateSettlement({
      trueTeamInfo: teamSilent1v3,
      finishOrder: [0, 1, 2, 3],
      capturedBySeat: [60, 20, 10, 10],
      fourthRemainingPoints: 0,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(r1.tributeWinner).toBe('TEAM_A');
    expect(r1.teamAAfterTribute).toBe(80);
    expect(r1.teamBAfterTribute).toBe(20);
    expect(r1.multiplier).toBe(1);
    expect(r1.finalNetDiffA).toBe(60);

    // 2nd place: tie (0 tribute)
    const r2 = calculateSettlement({
      trueTeamInfo: teamSilent1v3,
      finishOrder: [1, 0, 2, 3],
      capturedBySeat: [55, 25, 10, 10],
      fourthRemainingPoints: 0,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(r2.tributeWinner).toBe('TIE');
    expect(r2.finalNetDiffA).toBe(10);

    // 3rd place: solo pays 20
    const r3 = calculateSettlement({
      trueTeamInfo: teamSilent1v3,
      finishOrder: [1, 2, 0, 3],
      capturedBySeat: [50, 20, 20, 10],
      fourthRemainingPoints: 0,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(r3.tributeWinner).toBe('TEAM_B');
    expect(r3.teamAAfterTribute).toBe(30);
    expect(r3.teamBAfterTribute).toBe(70);
    expect(r3.finalNetDiffA).toBe(-40);
  });

  it('doubles net diff on declared 1v3 (Spec 7.5 example & 末游 winning by points)', () => {
    // Exact Spec 7.5 example: 60 vs 40 + 20 tribute -> 80 - 20 = 60 -> 60 * 2 = 120
    const specExample = calculateSettlement({
      trueTeamInfo: teamDeclared1v3,
      finishOrder: [0, 1, 2, 3],
      capturedBySeat: [60, 20, 10, 10],
      fourthRemainingPoints: 0,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(specExample.teamAAfterTribute).toBe(80);
    expect(specExample.teamBAfterTribute).toBe(20);
    expect(specExample.multiplier).toBe(2);
    expect(specExample.finalNetDiffA).toBe(120);
    expect(specExample.seatScoreDeltas).toEqual([120, -120, -120, -120]);

    // Declarer finishes 末游 (4th) but still ahead in points after tribute!
    const fourthWin = calculateSettlement({
      trueTeamInfo: teamDeclared1v3,
      finishOrder: [1, 2, 3, 0],
      capturedBySeat: [80, 10, 5, 0], // 5 pts discarded
      fourthRemainingPoints: 5,
      config: DEFAULT_RULE_CONFIG,
    });
    expect(fourthWin.tributeWinner).toBe('TEAM_B');
    expect(fourthWin.teamAAfterTribute).toBe(60); // 80 - 20
    expect(fourthWin.teamBAfterTribute).toBe(35); // 15 + 20
    expect(fourthWin.finalNetDiffA).toBe(50); // (60 - 35) * 2
    expect(fourthWin.winnerTeam).toBe('TEAM_A');
  });
});
