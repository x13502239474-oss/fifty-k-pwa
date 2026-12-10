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

  // Track joker appearances & tactical actions from eventLog
  let bjPlayer: SeatIndex | null = obs.viewerHand.some((c) => c.rank === 'BJ')
    ? viewer
    : null;
  let sjPlayer: SeatIndex | null = obs.viewerHand.some((c) => c.rank === 'SJ')
    ? viewer
    : null;

  // Check if viewer already played a joker earlier
  for (const ev of obs.eventLog) {
    if (ev.type === 'PLAY') {
      if (ev.combo.cards.some((c) => c.rank === 'BJ')) bjPlayer = ev.seat;
      if (ev.combo.cards.some((c) => c.rank === 'SJ')) sjPlayer = ev.seat;
    }
  }

  // Analyze play-by-play interactions with joker holders
  const protectedJoker = new Set<SeatIndex>();
  const attackedJoker = new Set<SeatIndex>();
  const aggroScore = [0, 0, 0, 0];

  let lastWinningSeat: SeatIndex | null = null;
  let lastTrickPoints = 0;
  let lastComboTier = 0;
  let lastWasJokerPlay = false;

  for (const ev of obs.eventLog) {
    if (ev.type === 'TRICK_END') {
      lastWinningSeat = null;
      lastTrickPoints = 0;
      lastComboTier = 0;
      lastWasJokerPlay = false;
      continue;
    }
    if (ev.type === 'PLAY') {
      const isJokerPlay = ev.combo.cards.some(
        (c) => c.rank === 'BJ' || c.rank === 'SJ',
      );
      if (ev.combo.bombTier > 0) {
        aggroScore[ev.seat] += 0.25;
      }
      if (
        lastWinningSeat !== null &&
        lastWinningSeat !== ev.seat &&
        (lastWasJokerPlay ||
          lastWinningSeat === bjPlayer ||
          lastWinningSeat === sjPlayer)
      ) {
        if (ev.combo.bombTier > 0 && lastTrickPoints < 20) {
          attackedJoker.add(ev.seat);
        } else if (ev.combo.bombTier > 0 && lastComboTier === 0 && isJokerPlay) {
          // Played joker over joker? Usually opposite or desperate
        }
      }
      if (
        lastWinningSeat !== null &&
        (lastWinningSeat === bjPlayer || lastWinningSeat === sjPlayer) &&
        ev.combo.bombTier > 0 &&
        lastTrickPoints >= 15
      ) {
        // Could be attacking points
        attackedJoker.add(ev.seat);
      }
      lastWinningSeat = ev.seat;
      lastComboTier = ev.combo.bombTier;
      lastWasJokerPlay = isJokerPlay;
      for (const c of ev.combo.cards) lastTrickPoints += c.points;
    } else if (ev.type === 'PASS') {
      if (
        lastWinningSeat !== null &&
        (lastWinningSeat === bjPlayer || lastWinningSeat === sjPlayer) &&
        lastTrickPoints >= 10
      ) {
        protectedJoker.add(ev.seat);
      }
    }
  }

  const viewerHasBJ = bjPlayer === viewer;
  const viewerHasSJ = sjPlayer === viewer;
  const viewerHasDual = viewerHasBJ && viewerHasSJ;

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
        bigJokerProb: bjPlayer === seat ? 1 : bjPlayer !== null ? 0 : 0.33,
        smallJokerProb: sjPlayer === seat ? 1 : sjPlayer !== null ? 0 : 0.33,
        dualJokerProb:
          bjPlayer === seat && sjPlayer === seat ? 1 : 0,
        teammateProb: isTeammate ? 1 : 0,
        opponentProb: isTeammate ? 0 : 1,
        hasShownJoker: bjPlayer === seat || sjPlayer === seat,
        protectedJokerPlayer: protectedJoker.has(seat),
        attackedJokerPlayer: attackedJoker.has(seat),
      };
    }

    // Hidden identity mode
    const activeOthers = otherSeats.filter((s) => obs.players[s].handCount > 0);
    const totalOtherCards = Math.max(
      1,
      otherSeats.reduce<number>((acc, s) => acc + obs.players[s].handCount, 0),
    );
    const cardShare = obs.players[seat].handCount / totalOtherCards;

    const bjProb =
      bjPlayer === seat ? 1 : bjPlayer !== null ? 0 : cardShare;
    const sjProb =
      sjPlayer === seat ? 1 : sjPlayer !== null ? 0 : cardShare;
    const dualProb = bjProb * sjProb;

    let teammateProb = 1 / 3;
    if (viewerHasDual) {
      teammateProb = 0;
    } else if (viewerHasBJ) {
      // Partner is whoever holds SJ
      teammateProb = sjProb;
    } else if (viewerHasSJ) {
      // Partner is whoever holds BJ
      teammateProb = bjProb;
    } else {
      // Viewer has NO joker -> partner is another non-joker player!
      // Probability seat holds NEITHER joker (conditioned on 2v2 vs dual-joker)
      const pNoJoker = Math.max(0.02, (1 - bjProb) * (1 - sjProb));
      teammateProb = pNoJoker;
      if (protectedJoker.has(seat) && !attackedJoker.has(seat)) {
        teammateProb *= 0.6;
      }
      if (attackedJoker.has(seat)) {
        teammateProb = Math.min(0.88, teammateProb * 1.45);
      }
      if (activeOthers.length === 0) teammateProb = 0.33;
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

  // Normalize teammateProb in hidden 2v2 mode if viewer is not dual-joker
  if (obs.declaredSeat === null && !viewerHasDual) {
    const sumOther = otherSeats.reduce<number>(
      (acc, s) => acc + seatBeliefs[s].teammateProb,
      0,
    );
    if (sumOther > 0) {
      // If viewer holds one joker, sum of teammateProbs across other 3 must be 1.0
      // If viewer holds neither joker, either 1 teammate (2v2) or 3 opponents (if one seat has dual jokers)
      const expectedSum =
        viewerHasBJ || viewerHasSJ
          ? 1.0
          : Math.max(0.35, 1.0 - otherSeats.reduce<number>((a, s) => a + seatBeliefs[s].dualJokerProb, 0));
      for (const s of otherSeats) {
        seatBeliefs[s].teammateProb = Math.min(
          1,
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
    selfSuspicionScore = Math.min(1, jokersShown * 0.45 + aggroScore[viewer] * 0.25);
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
