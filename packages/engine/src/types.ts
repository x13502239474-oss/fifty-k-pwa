export type Suit = 'SPADE' | 'HEART' | 'CLUB' | 'DIAMOND' | 'JOKER';

export type Rank =
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K'
  | 'A'
  | '2'
  | 'SJ'
  | 'BJ';

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
  rankValue: number;
  points: 0 | 5 | 10;
}

export type SeatIndex = 0 | 1 | 2 | 3;

export type ComboType =
  | 'SINGLE'
  | 'PAIR'
  | 'CONSECUTIVE_PAIRS'
  | 'TRIPLE'
  | 'TRIPLE_PLUS_SINGLE'
  | 'TRIPLE_PLUS_TWO_SINGLES'
  | 'TRIPLE_PLUS_PAIR'
  | 'AIRPLANE_SINGLES'
  | 'AIRPLANE_TWO_SINGLES'
  | 'AIRPLANE_PAIRS'
  | 'FOUR_PLUS_TWO'
  | 'FAKE_50K'
  | 'REAL_50K'
  | 'BOMB_4'
  | 'BOMB_2222'
  | 'JOKER_BOMB';

export interface Combo {
  type: ComboType;
  cards: Card[];
  mainRank: number;
  length: number;
  suitOrder?: number;
  bombTier: number;
}

export interface RuleConfig {
  /** Whether 2 is allowed as a single kicker card in TRIPLE_PLUS_SINGLE / AIRPLANE_SINGLES. Default: true */
  allowTwoInKicker: boolean;
  /** Whether a bare triple is allowed on a player's final (last) play. Default: true */
  allowBareTripleOnLastPlay: boolean;
  /** Whether a player dealt all four 3s who plays three 3s on their very first play can use the remaining single 3 as a four-3s bomb (BOMB_4, mainRank 3). Default: true */
  allowSplitFourThreesBomb: boolean;
  /** Whether a player whose dealt hand has Q-high or lower (no K/A/2/Jokers) and no 4-bomb can unilaterally declare a draw & redeal before first play. Default: true */
  allowQueenHighRedeal: boolean;
  /** Whether four of a kind + two arbitrary cards can be played as ordinary FOUR_PLUS_TWO (non-bomb, beaten by higher FOUR_PLUS_TWO, 50K, or bombs). Default: true */
  allowFourPlusTwo: boolean;
  /** Whether BOMB_2222 requires jokers still in hand at play time (false = dealt both jokers & declared). */
  fourTwosRequiresJokersStillInHand: boolean;
  /** End round immediately when 3rd player finishes. Default: true */
  endImmediatelyOnThirdFinish: boolean;
  /** What happens to unplayed 5/10/K cards in the 4th (末游) player's hand. Default: 'DISCARD' (作废) */
  lastPlayerRemainingCardsRule: 'DISCARD' | 'TO_FIRST_TEAM' | 'TO_SELF';
  /** Pass-wind rule when an exited player won the trick. Locked: 'CLOCKWISE_NEXT_ACTIVE' */
  passWindRule: 'CLOCKWISE_NEXT_ACTIVE';
  /** Whether a pair of same-rank cards can serve as two singles in AIRPLANE_SINGLES. Default: true */
  allowPairAsTwoSinglesInAirplane: boolean;
}

export const DEFAULT_RULE_CONFIG: RuleConfig = {
  allowTwoInKicker: true,
  allowBareTripleOnLastPlay: true,
  allowSplitFourThreesBomb: true,
  allowQueenHighRedeal: true,
  allowFourPlusTwo: true,
  fourTwosRequiresJokersStillInHand: false,
  endImmediatelyOnThirdFinish: true,
  lastPlayerRemainingCardsRule: 'DISCARD',
  passWindRule: 'CLOCKWISE_NEXT_ACTIVE',
  allowPairAsTwoSinglesInAirplane: true,
};

export type GamePhase = 'DECLARATION' | 'PLAYING' | 'FINISHED';

export type GameModeActual = 'NORMAL_2V2' | 'SILENT_DUAL_JOKER_1V3' | 'DECLARED_1V3';

export interface TrueTeamInfo {
  mode: GameModeActual;
  /** Team A: in 2v2, the [BJ holder, SJ holder]; in 1v3, [soloSeat] */
  teamA: SeatIndex[];
  /** Team B: remaining seats */
  teamB: SeatIndex[];
  declaredSeat: SeatIndex | null;
  dualJokerSeat: SeatIndex | null;
  bigJokerHolder: SeatIndex;
  smallJokerHolder: SeatIndex;
}

export interface TrickPlayEntry {
  seat: SeatIndex;
  action: 'PLAY' | 'PASS';
  combo: Combo | null;
}

export interface TrickState {
  trickNumber: number;
  leader: SeatIndex;
  currentTurn: SeatIndex;
  winningSeat: SeatIndex | null;
  winningCombo: Combo | null;
  tablePoints: number;
  consecutivePasses: number;
  plays: TrickPlayEntry[];
}

export type PlayEvent =
  | {
      seq: number;
      type: 'ROUND_START';
      dealStarter: SeatIndex;
      firstLeader: SeatIndex;
    }
  | {
      seq: number;
      type: 'DECLARE';
      seat: SeatIndex;
      declared: boolean;
    }
  | {
      seq: number;
      type: 'PLAY';
      seat: SeatIndex;
      combo: Combo;
      remainingCount: number;
    }
  | {
      seq: number;
      type: 'PASS';
      seat: SeatIndex;
    }
  | {
      seq: number;
      type: 'TRICK_END';
      winner: SeatIndex;
      pointsWon: number;
      nextLeader: SeatIndex;
      windPassed: boolean;
    }
  | {
      seq: number;
      type: 'PLAYER_FINISH';
      seat: SeatIndex;
      place: 1 | 2 | 3 | 4;
    }
  | {
      seq: number;
      type: 'SURRENDER';
      seat: SeatIndex;
    }
  | {
      seq: number;
      type: 'ROUND_END';
      settlement: SettlementResult;
    };

export interface SettlementResult {
  mode: GameModeActual;
  teamA: SeatIndex[];
  teamB: SeatIndex[];
  declaredSeat: SeatIndex | null;
  dualJokerSeat: SeatIndex | null;
  finishOrder: SeatIndex[];
  capturedBySeat: [number, number, number, number];
  teamARaw: number;
  teamBRaw: number;
  discardedPoints: number;
  tributePoints: number;
  tributeWinner: 'TEAM_A' | 'TEAM_B' | 'TIE';
  teamAAfterTribute: number;
  teamBAfterTribute: number;
  multiplier: 1 | 2;
  /** Final net difference from Team A's perspective (positive = Team A wins, negative = Team B wins) */
  finalNetDiffA: number;
  /** Score delta credited to each seat for career/session ranking */
  seatScoreDeltas: [number, number, number, number];
  winnerTeam: 'TEAM_A' | 'TEAM_B' | 'TIE';
  surrenderedSeat?: SeatIndex | null;
}

export interface GameState {
  roundId: string;
  roundNumber: number;
  config: RuleConfig;
  phase: GamePhase;
  dealStarter: SeatIndex;
  firstLeader: SeatIndex;
  initialHands: [Card[], Card[], Card[], Card[]];
  hands: [Card[], Card[], Card[], Card[]];
  declarationOrder: SeatIndex[];
  declarationIndex: number;
  declarationResponses: Record<number, boolean>;
  declaredSeat: SeatIndex | null;
  trueTeamInfo: TrueTeamInfo;
  currentTrick: TrickState;
  capturedPoints: [number, number, number, number];
  finishOrder: SeatIndex[];
  eventLog: PlayEvent[];
  settlement: SettlementResult | null;
}

export interface PublicPlayerSummary {
  seat: SeatIndex;
  handCount: number;
  capturedPoints: number;
  finishPlace: 1 | 2 | 3 | 4 | null;
  hasDeclaredResponse: boolean | null;
  isDeclaredSolo: boolean;
}

export type SeatRoleTag =
  | 'UNKNOWN'
  | 'TEAMMATE'
  | 'OPPONENT'
  | 'SOLO_ENEMY'
  | 'SELF_SOLO'
  | 'JOKER_HOLDER';

export interface ViewerKnownTeams {
  status:
    | 'HIDDEN'
    | 'ONE_JOKER_SHOWN'
    | 'PARTNER_CONFIRMED'
    | 'ALL_REVEALED'
    | 'DECLARED_1V3';
  knownRoleBySeat: [SeatRoleTag, SeatRoleTag, SeatRoleTag, SeatRoleTag];
}

export interface PlayedScoreCardEntry {
  card: Card;
  playedBy: SeatIndex;
  capturedBy: SeatIndex | null;
  trickNumber: number;
}

export interface PlayerObservation {
  roundId: string;
  roundNumber: number;
  config: RuleConfig;
  phase: GamePhase;
  viewerSeat: SeatIndex;
  viewerHand: Card[];
  viewerWasDealtDualJokers: boolean;
  viewerCanPlayFourTwosBomb: boolean;
  viewerCanPlaySplitThreeBomb: boolean;
  viewerCanDeclareQueenHighRedeal: boolean;
  mustIncludeSpade3: boolean;
  dealStarter: SeatIndex;
  firstLeader: SeatIndex;
  declarationTurnSeat: SeatIndex | null;
  declaredSeat: SeatIndex | null;
  publicIdentityState: 'HIDDEN' | 'DECLARED_1V3' | 'REVEALED';
  publicPlayedJokers: {
    bigJokerBy: SeatIndex | null;
    smallJokerBy: SeatIndex | null;
  };
  viewerKnownTeams: ViewerKnownTeams;
  playedScoreCards: PlayedScoreCardEntry[];
  players: [
    PublicPlayerSummary,
    PublicPlayerSummary,
    PublicPlayerSummary,
    PublicPlayerSummary,
  ];
  currentTrick: TrickState;
  finishOrder: SeatIndex[];
  eventLog: PlayEvent[];
  /** ONLY populated when phase === 'FINISHED' */
  revealedTeams: TrueTeamInfo | null;
  /** ONLY populated when phase === 'FINISHED' */
  revealedHands: [Card[], Card[], Card[], Card[]] | null;
  /** ONLY populated when phase === 'FINISHED' */
  finalRemainingHands: [Card[], Card[], Card[], Card[]] | null;
  /** ONLY populated when phase === 'FINISHED' */
  settlement: SettlementResult | null;
}

export interface ReplayRecord {
  roundId: string;
  roundNumber: number;
  timestamp: number;
  config: RuleConfig;
  dealStarter: SeatIndex;
  firstLeader: SeatIndex;
  initialHands: [Card[], Card[], Card[], Card[]];
  trueTeamInfo: TrueTeamInfo;
  events: PlayEvent[];
  settlement: SettlementResult;
}

export type AILevel = 1 | 2 | 3 | 4 | 5;

export interface RoomConfig {
  modePreset: '2H_2AI' | '3H_1AI' | '4H';
  aiLevel: AILevel;
  allowAiBackfill: boolean;
  turnTimeoutMs: number;
  disconnectGraceMs: number;
  ruleConfig: RuleConfig;
}

export interface RoomSeat {
  seat: SeatIndex;
  kind: 'EMPTY' | 'HUMAN' | 'AI';
  playerId: string | null;
  nickname: string;
  ready: boolean;
  connected: boolean;
  aiTakeover: boolean;
  disconnectedAt: number | null;
}

export interface RoomState {
  roomCode: string;
  hostPlayerId: string;
  status: 'WAITING' | 'PLAYING' | 'DISSOLVED';
  config: RoomConfig;
  seats: [RoomSeat, RoomSeat, RoomSeat, RoomSeat];
  roundNumber: number;
  lastFirstPlaceSeat: SeatIndex | null;
  createdAt: number;
}
