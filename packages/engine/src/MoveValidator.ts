import { canBeat } from './BombEngine.js';
import { evaluateCombo } from './HandEvaluator.js';
import {
  canSeatPlayFourTwosBomb,
  canSeatPlaySplitThreeBomb,
} from './TeamEngine.js';
import type { Card, Combo, GameState, SeatIndex } from './types.js';

export type ValidationResult =
  | { ok: true; combo: Combo; cards: Card[] }
  | { ok: false; code: string; reason: string };

export function requiresSpadeThreeOnLead(state: GameState): boolean {
  return (
    state.phase === 'PLAYING' &&
    state.declaredSeat === null &&
    state.currentTrick.trickNumber === 1 &&
    state.currentTrick.plays.length === 0
  );
}

export function validatePlay(
  state: GameState,
  seat: SeatIndex,
  cardIds: readonly string[],
): ValidationResult {
  if (state.phase !== 'PLAYING') {
    return { ok: false, code: 'WRONG_PHASE', reason: '当前不在出牌阶段' };
  }
  if (state.currentTrick.currentTurn !== seat) {
    return { ok: false, code: 'NOT_YOUR_TURN', reason: '尚未轮到你出牌' };
  }
  if (state.finishOrder.includes(seat)) {
    return { ok: false, code: 'ALREADY_FINISHED', reason: '你已出完手牌' };
  }
  if (cardIds.length === 0) {
    return { ok: false, code: 'EMPTY_PLAY', reason: '请选择要出的牌' };
  }

  // Ensure no duplicate IDs and all cards belong to seat's hand
  const hand = state.hands[seat];
  const handMap = new Map(hand.map((c) => [c.id, c]));
  const selectedCards: Card[] = [];
  const seen = new Set<string>();

  for (const id of cardIds) {
    if (seen.has(id)) {
      return { ok: false, code: 'DUPLICATE_CARD', reason: '存在重复选牌' };
    }
    const card = handMap.get(id);
    if (!card) {
      return {
        ok: false,
        code: 'CARD_NOT_IN_HAND',
        reason: `手牌中不存在 ${id}`,
      };
    }
    seen.add(id);
    selectedCards.push(card);
  }

  if (requiresSpadeThreeOnLead(state) && !cardIds.includes('S3')) {
    return {
      ok: false,
      code: 'MUST_CONTAIN_S3',
      reason: '非宣战局首轮首手出牌必须包含黑桃3',
    };
  }

  const combo = evaluateCombo(selectedCards, state.config, {
    isLastPlay: selectedCards.length === hand.length,
    singleThreeAsFourBomb: canSeatPlaySplitThreeBomb(state, seat),
  });
  if (!combo) {
    return {
      ok: false,
      code: 'INVALID_COMBO',
      reason: '不符合五十K合法牌型（注意：不能出单顺子、对子2、三张2；三张仅最后一手可单走）',
    };
  }

  if (combo.type === 'BOMB_2222' && !canSeatPlayFourTwosBomb(state, seat)) {
    return {
      ok: false,
      code: 'FORBIDDEN_2222',
      reason: '仅当本局有人主动宣战时，才可打出四个2炸弹',
    };
  }

  const winningCombo = state.currentTrick.winningCombo;
  if (winningCombo && !canBeat(combo, winningCombo)) {
    return {
      ok: false,
      code: 'CANNOT_BEAT',
      reason: '所选牌型无法压制当前桌面牌型',
    };
  }

  return { ok: true, combo, cards: selectedCards };
}

export function validatePass(
  state: GameState,
  seat: SeatIndex,
): { ok: true } | { ok: false; code: string; reason: string } {
  if (state.phase !== 'PLAYING') {
    return { ok: false, code: 'WRONG_PHASE', reason: '当前不在出牌阶段' };
  }
  if (state.currentTrick.currentTurn !== seat) {
    return { ok: false, code: 'NOT_YOUR_TURN', reason: '尚未轮到你操作' };
  }
  if (state.finishOrder.includes(seat)) {
    return { ok: false, code: 'ALREADY_FINISHED', reason: '你已出完手牌' };
  }
  if (state.currentTrick.winningCombo === null) {
    return {
      ok: false,
      code: 'CANNOT_PASS_LEAD',
      reason: '拥有首出权或领出权时必须出牌，不能不要',
    };
  }
  return { ok: true };
}
