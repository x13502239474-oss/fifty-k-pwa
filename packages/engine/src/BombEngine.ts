import type { Combo, ComboType } from './types.js';

export function getBombTier(type: ComboType): number {
  switch (type) {
    case 'JOKER_BOMB':
      return 5;
    case 'BOMB_2222':
      return 4;
    case 'BOMB_4':
      return 3;
    case 'REAL_50K':
      return 2;
    case 'FAKE_50K':
      return 1;
    default:
      return 0;
  }
}

export function isBombCombo(combo: Combo): boolean {
  return combo.bombTier > 0;
}

export function canBeat(challenger: Combo, current: Combo): boolean {
  if (challenger.bombTier > current.bombTier) {
    return true;
  }
  if (challenger.bombTier < current.bombTier) {
    return false;
  }

  // Both are bombs of the same tier
  if (challenger.bombTier > 0) {
    if (challenger.type === 'FAKE_50K' && current.type === 'FAKE_50K') {
      // Spec 5.6: 假五十K之间不能相互比较，不能相互压制
      return false;
    }
    if (challenger.type === 'REAL_50K' && current.type === 'REAL_50K') {
      return (challenger.suitOrder ?? 0) > (current.suitOrder ?? 0);
    }
    if (challenger.type === 'BOMB_4' && current.type === 'BOMB_4') {
      return challenger.mainRank > current.mainRank;
    }
    // JOKER_BOMB and BOMB_2222 are unique per deck
    return false;
  }

  // Both are normal combos (tier 0)
  if (challenger.type !== current.type) {
    return false;
  }
  if (challenger.length !== current.length) {
    return false;
  }
  return challenger.mainRank > current.mainRank;
}
