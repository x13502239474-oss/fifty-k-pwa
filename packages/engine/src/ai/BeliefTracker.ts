import { createDeck } from '../CardEngine.js';
import type { PlayerObservation, SeatIndex } from '../types.js';
import type { BeliefState, SeatBelief } from './types.js';

export function buildBeliefState(obs: PlayerObservation): BeliefState {
  const seenIds = new Set<string>(obs.viewerHand.map((c) => c.id));
  for (const ev of obs.eventLog) {
    if (ev.type === 'PLAY') {
      for (const c of ev.combo.cards) {
        seenIds.add(c.id);
      }
    }
  }

  const fullDeck = createDeck();
  const unseenCards = fullDeck.filter((c) => !seenIds.has(c.id));

  let unseenPoints = 0;
  let unseenTwos = 0;
  let unseenAces = 0;
  let unseenKings = 0;
  let unseenTens = 0;
  let unseenFives = 0;

  const rankCounts = new Map<number, number>();
  for (const c of unseenCards) {
    unseenPoints += c.points;
    if (c.rank === '2') unseenTwos++;
    if (c.rank === 'A') unseenAces++;
    if (c.rank === 'K') unseenKings++;
    if (c.rank === '10') unseenTens++;
    if (c.rank === '5') unseenFives++;
    rankCounts.set(c.rankValue, (rankCounts.get(c.rankValue) ?? 0) + 1);
  }

  const maxUnseenCount = Math.max(
    0,
    ...obs.players
      .filter((p) => p.seat !== obs.viewerSeat)
      .map((p) => p.handCount),
  );

  const unseenBJ = unseenCards.some((c) => c.rank === 'BJ');
  const unseenSJ = unseenCards.some((c) => c.rank === 'SJ');
  const possibleUnseenJokerBomb =
    unseenBJ && unseenSJ && maxUnseenCount >= 2;

  let maxPossibleUnseenBomb4Rank = 0;
  if (maxUnseenCount >= 4) {
    for (const [r, cnt] of rankCounts.entries()) {
      if (r <= 14 && cnt === 4 && r > maxPossibleUnseenBomb4Rank) {
        maxPossibleUnseenBomb4Rank = r;
      }
    }
  }

  let possibleUnseenReal50KSuits = 0;
  if (maxUnseenCount >= 3) {
    for (const suit of ['SPADE', 'HEART', 'CLUB', 'DIAMOND'] as const) {
      const has5 = unseenCards.some((c) => c.suit === suit && c.rank === '5');
      const has10 = unseenCards.some((c) => c.suit === suit && c.rank === '10');
      const hasK = unseenCards.some((c) => c.suit === suit && c.rank === 'K');
      if (has5 && has10 && hasK) possibleUnseenReal50KSuits++;
    }
  }

  const viewer = obs.viewerSeat;
  const otherSeats = ([0, 1, 2, 3] as SeatIndex[]).filter((s) => s !== viewer);

  // Track exact joker appearances (from viewer hand + public eventLog only — zero cheating)
  let bjPlayer: SeatIndex | null = obs.viewerHand.some((c) => c.rank === 'BJ')
    ? viewer
    : null;
  let sjPlayer: SeatIndex | null = obs.viewerHand.some((c) => c.rank === 'SJ')
    ? viewer
    : null;

  for (const ev of obs.eventLog) {
    if (ev.type === 'PLAY') {
      if (ev.combo.cards.some((c) => c.rank === 'BJ')) bjPlayer = ev.seat;
      if (ev.combo.cards.some((c) => c.rank === 'SJ')) sjPlayer = ev.seat;
    }
  }

  // Behavioral evidence accumulators (strictly from public events)
  const protectedJoker = new Set<SeatIndex>();
  const attackedJoker = new Set<SeatIndex>();
  const aggroScore = [0, 0, 0, 0];
  const hostileTo: number[][] = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const yieldedTo: number[][] = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const passedWeakSingleCount = [0, 0, 0, 0];
  const approxHandCounts = [13, 13, 13, 13];
  // Rough initial card count tracking using finish state only as fallback
  for (const p of obs.players) {
    approxHandCounts[p.seat] = p.handCount;
  }

  let lastWinningSeat: SeatIndex | null = null;
  let lastTrickPoints = 0;
  let lastComboTier = 0;
  let lastComboType = '';
  let lastComboMainRank = 0;
  let lastWasJokerPlay = false;

  for (const ev of obs.eventLog) {
    if (ev.type === 'TRICK_END') {
      lastWinningSeat = null;
      lastTrickPoints = 0;
      lastComboTier = 0;
      lastComboType = '';
      lastComboMainRank = 0;
      lastWasJokerPlay = false;
      continue;
    }

    if (ev.type === 'PLAY') {
      const isJokerPlay = ev.combo.cards.some(
        (c) => c.rank === 'BJ' || c.rank === 'SJ',
      );
      if (ev.combo.bombTier > 0) {
        aggroScore[ev.seat] += 0.3;
      }

      if (lastWinningSeat !== null && lastWinningSeat !== ev.seat) {
        const wSeat = lastWinningSeat;
        const isBigOvertake =
          ev.combo.bombTier > 0 ||
          (ev.combo.type === 'SINGLE' && ev.combo.mainRank >= 15);
        const wIsKnownJoker =
          lastWasJokerPlay || wSeat === bjPlayer || wSeat === sjPlayer;

        // Bombing another player on a low/medium trick is a strong hostile signal
        if (ev.combo.bombTier > 0 && ev.remainingCount > 1) {
          const weight =
            lastTrickPoints < 15 ? 2.4 : lastTrickPoints < 25 ? 1.6 : 0.7;
          hostileTo[ev.seat][wSeat] += weight;
          if (wIsKnownJoker) {
            attackedJoker.add(ev.seat);
          }
        } else if (
          ev.combo.type === 'SINGLE' &&
          lastComboType === 'SINGLE' &&
          lastTrickPoints < 10 &&
          ev.remainingCount > 2
        ) {
          // Overtaking a high single (K/A/2/SJ) with a 2 or Joker on a tiny pot
          if (ev.combo.mainRank >= 15 && lastComboMainRank >= 13) {
            hostileTo[ev.seat][wSeat] += 0.85;
            if (wIsKnownJoker && lastComboMainRank >= 15) {
              attackedJoker.add(ev.seat);
            }
          } else if (
            isBigOvertake &&
            wIsKnownJoker &&
            lastComboMainRank >= 14
          ) {
            hostileTo[ev.seat][wSeat] += 0.6;
          }
        } else if (
          ev.combo.bombTier === 0 &&
          ev.combo.mainRank >= 13 &&
          lastComboMainRank >= 12 &&
          lastTrickPoints < 5 &&
          ev.remainingCount > 3
        ) {
          // Mild aggression: fighting a high normal play for a 0-point trick
          hostileTo[ev.seat][wSeat] += 0.35;
        }
      }

      lastWinningSeat = ev.seat;
      lastComboTier = ev.combo.bombTier;
      lastComboType = ev.combo.type;
      lastComboMainRank = ev.combo.mainRank;
      lastWasJokerPlay = isJokerPlay;
      for (const c of ev.combo.cards) lastTrickPoints += c.points;
    } else if (ev.type === 'PASS') {
      if (lastWinningSeat !== null && lastWinningSeat !== ev.seat) {
        const wSeat = lastWinningSeat;
        const wIsKnownJoker =
          lastWasJokerPlay || wSeat === bjPlayer || wSeat === sjPlayer;

        // Passing on a meaningful point trick won by a non-boss mid/low card hints at alliance
        if (lastComboTier === 0 && lastTrickPoints >= 5) {
          if (lastComboMainRank <= 12) {
            yieldedTo[ev.seat][wSeat] += lastTrickPoints >= 15 ? 1.1 : 0.7;
          } else if (lastComboMainRank <= 14 && lastTrickPoints >= 10) {
            yieldedTo[ev.seat][wSeat] += 0.35;
          }
          if (wIsKnownJoker && lastTrickPoints >= 10 && lastComboMainRank <= 13) {
            protectedJoker.add(ev.seat);
          }
        }

        // Passing on a weak single (<= 9) suggests lower probability of holding a joker
        if (
          lastComboTier === 0 &&
          lastComboType === 'SINGLE' &&
          lastComboMainRank <= 9 &&
          obs.players[ev.seat].handCount >= 5
        ) {
          passedWeakSingleCount[ev.seat]++;
        }
      }
    }
  }

  const viewerHasBJ = bjPlayer === viewer;
  const viewerHasSJ = sjPlayer === viewer;
  const viewerHasDual = viewerHasBJ && viewerHasSJ;

  // Compute refined per-seat joker probability weights for unrevealed jokers
  const calcJokerWeights = (
    knownHolder: SeatIndex | null,
    partnerKnownHolder: SeatIndex | null,
  ): [number, number, number, number] => {
    const weights: [number, number, number, number] = [0, 0, 0, 0];
    if (knownHolder !== null) {
      weights[knownHolder] = 1;
      return weights;
    }
    let sum = 0;
    for (const s of otherSeats) {
      const cnt = obs.players[s].handCount;
      if (cnt <= 0) {
        weights[s] = 0;
        continue;
      }
      // Base prior: proportional to remaining hand size
      let w = cnt;
      // Slight reduction for repeatedly passing weak singles
      w *= Math.pow(0.84, Math.min(3, passedWeakSingleCount[s]));

      // Consistency with the OTHER joker holder (joker holders are teammates in 2v2!)
      if (partnerKnownHolder !== null && partnerKnownHolder !== s) {
        const attackedPartner = hostileTo[s][partnerKnownHolder];
        const yieldedPartner = yieldedTo[s][partnerKnownHolder];
        if (attackedPartner > 0) {
          // Bombing a known joker holder strongly lowers probability of holding the other joker
          w *= Math.exp(-attackedPartner * 0.7);
        }
        if (yieldedPartner > 0) {
          w *= Math.min(1.65, 1 + yieldedPartner * 0.2);
        }
      }
      weights[s] = Math.max(0.02, w);
      sum += weights[s];
    }
    if (sum > 0) {
      for (const s of otherSeats) weights[s] /= sum;
    }
    return weights;
  };

  const bjWeights = calcJokerWeights(bjPlayer, sjPlayer);
  const sjWeights = calcJokerWeights(sjPlayer, bjPlayer);

  const seatBeliefs = ([0, 1, 2, 3] as SeatIndex[]).map((seat): SeatBelief => {
    if (seat === viewer) {
      return {
        seat,
        bigJokerProb: viewerHasBJ ? 1 : 0,
        smallJokerProb: viewerHasSJ ? 1 : 0,
        dualJokerProb: viewerHasDual ? 1 : 0,
        teammateProb: 1,
        opponentProb: 0,
        hasShownJoker: false,
        protectedJokerPlayer: false,
        attackedJokerPlayer: false,
      };
    }

    if (obs.declaredSeat !== null) {
      const isTeammate =
        obs.declaredSeat !== viewer && seat !== obs.declaredSeat;
      return {
        seat,
        bigJokerProb: bjWeights[seat],
        smallJokerProb: sjWeights[seat],
        dualJokerProb: bjPlayer === seat && sjPlayer === seat ? 1 : 0,
        teammateProb: isTeammate ? 1 : 0,
        opponentProb: isTeammate ? 0 : 1,
        hasShownJoker: bjPlayer === seat || sjPlayer === seat,
        protectedJokerPlayer: protectedJoker.has(seat),
        attackedJokerPlayer: attackedJoker.has(seat),
      };
    }

    // Exact resolved 2v2 / silent dual-joker once both jokers are publicly known
    if (bjPlayer !== null && sjPlayer !== null) {
      const isDualOther = bjPlayer === sjPlayer;
      const isTeammate = viewerHasDual
        ? false
        : isDualOther
          ? seat !== bjPlayer
          : !viewerHasBJ && !viewerHasSJ
            ? seat !== bjPlayer && seat !== sjPlayer
            : seat === bjPlayer || seat === sjPlayer;
      return {
        seat,
        bigJokerProb: bjPlayer === seat ? 1 : 0,
        smallJokerProb: sjPlayer === seat ? 1 : 0,
        dualJokerProb: bjPlayer === seat && sjPlayer === seat ? 1 : 0,
        teammateProb: isTeammate ? 1 : 0,
        opponentProb: isTeammate ? 0 : 1,
        hasShownJoker: bjPlayer === seat || sjPlayer === seat,
        protectedJokerPlayer: protectedJoker.has(seat),
        attackedJokerPlayer: attackedJoker.has(seat),
      };
    }

    // Hidden identity mode with behavioral Bayesian inference
    const bjProb = bjWeights[seat];
    const sjProb = sjWeights[seat];
    const dualProb = bjProb * sjProb;

    let teammateProb = 1 / 3;
    if (viewerHasDual) {
      teammateProb = 0;
    } else if (viewerHasBJ) {
      // Partner is the SJ holder
      teammateProb = sjProb;
    } else if (viewerHasSJ) {
      // Partner is the BJ holder
      teammateProb = bjProb;
    } else {
      // Viewer holds NO jokers: partner is another non-joker player (unless one seat has dual jokers)
      const pNoJoker = Math.max(0.02, (1 - bjProb) * (1 - sjProb));
      teammateProb = pNoJoker;

      // Direct interactions with viewer
      if (hostileTo[seat][viewer] > 0) {
        teammateProb *= Math.exp(-hostileTo[seat][viewer] * 0.45);
      }
      if (yieldedTo[seat][viewer] > 0) {
        teammateProb *= Math.min(1.45, 1 + yieldedTo[seat][viewer] * 0.18);
      }

      // Interactions with known joker holder (if one joker has been shown)
      const knownEnemyJoker = bjPlayer ?? sjPlayer;
      if (knownEnemyJoker !== null && seat !== knownEnemyJoker) {
        if (hostileTo[seat][knownEnemyJoker] > 0) {
          teammateProb *= Math.min(
            2.2,
            1 + hostileTo[seat][knownEnemyJoker] * 0.45,
          );
        }
        if (yieldedTo[seat][knownEnemyJoker] > 0) {
          teammateProb *= Math.exp(-yieldedTo[seat][knownEnemyJoker] * 0.35);
        }
      }

      // If known joker holder IS this seat, definitely opponent (since viewer has 0 jokers)
      if (bjPlayer === seat || sjPlayer === seat) {
        teammateProb = 0;
      }
    }

    teammateProb = Math.max(0, Math.min(1, teammateProb));

    return {
      seat,
      bigJokerProb: bjProb,
      smallJokerProb: sjProb,
      dualJokerProb: dualProb,
      teammateProb,
      opponentProb: 1 - teammateProb,
      hasShownJoker: bjPlayer === seat || sjPlayer === seat,
      protectedJokerPlayer: protectedJoker.has(seat),
      attackedJokerPlayer: attackedJoker.has(seat),
    };
  }) as [SeatBelief, SeatBelief, SeatBelief, SeatBelief];

  // Normalize teammateProb in unrevealed hidden mode (excluding exact 0 seats)
  if (
    obs.declaredSeat === null &&
    !viewerHasDual &&
    !(bjPlayer !== null && sjPlayer !== null)
  ) {
    const eligible = otherSeats.filter((s) => seatBeliefs[s].teammateProb > 0);
    const sumOther = eligible.reduce<number>(
      (acc, s) => acc + seatBeliefs[s].teammateProb,
      0,
    );
    if (sumOther > 0) {
      const expectedSum =
        viewerHasBJ || viewerHasSJ
          ? 1.0
          : Math.max(
              0.38,
              1.0 -
                otherSeats.reduce<number>(
                  (a, s) => a + seatBeliefs[s].dualJokerProb,
                  0,
                ),
            );
      for (const s of eligible) {
        seatBeliefs[s].teammateProb = Math.min(
          0.98,
          (seatBeliefs[s].teammateProb / sumOther) * expectedSum,
        );
        seatBeliefs[s].opponentProb = 1 - seatBeliefs[s].teammateProb;
      }
    }
  }

  // Self suspicion if viewer is silent dual-joker
  let selfSuspicionScore = 0;
  if (viewerHasDual && obs.declaredSeat === null) {
    let jokersShown = 0;
    for (const ev of obs.eventLog) {
      if (ev.type === 'PLAY' && ev.seat === viewer) {
        if (ev.combo.cards.some((c) => c.rank === 'BJ' || c.rank === 'SJ')) {
          jokersShown++;
        }
        if (ev.combo.type === 'JOKER_BOMB') jokersShown += 2;
      }
    }
    selfSuspicionScore = Math.min(
      1,
      jokersShown * 0.45 + aggroScore[viewer] * 0.25,
    );
  }

  return {
    unseenCards,
    unseenPoints,
    unseenTwos,
    unseenAces,
    unseenKings,
    unseenTens,
    unseenFives,
    possibleUnseenJokerBomb,
    maxPossibleUnseenBomb4Rank,
    possibleUnseenReal50KSuits,
    seatBeliefs,
    viewerLikelySoloSilent: viewerHasDual && obs.declaredSeat === null,
    selfSuspicionScore,
  };
}
