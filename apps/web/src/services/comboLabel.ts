import type { Combo, ComboType } from '@fifty-k/engine';

const COMBO_NAMES: Record<ComboType, string> = {
  SINGLE: '单张',
  PAIR: '对子',
  CONSECUTIVE_PAIRS: '连对',
  TRIPLE: '三张(尾手单走)',
  TRIPLE_PLUS_SINGLE: '三带一',
  TRIPLE_PLUS_TWO_SINGLES: '三带二(散牌)',
  TRIPLE_PLUS_PAIR: '三带一对',
  AIRPLANE_SINGLES: '连三带单',
  AIRPLANE_TWO_SINGLES: '连三带二(散牌)',
  AIRPLANE_PAIRS: '连三带对',
  FOUR_PLUS_TWO: '四带二',
  FAKE_50K: '假五十K',
  REAL_50K: '真五十K',
  BOMB_4: '四牌炸弹',
  BOMB_2222: '四2炸弹',
  JOKER_BOMB: '双王炸',
};

const SUIT_LABEL: Record<number, string> = {
  4: '黑桃',
  3: '红桃',
  2: '梅花',
  1: '方块',
};

export function formatComboName(combo: Combo): string {
  if (combo.type === 'REAL_50K' && combo.suitOrder) {
    return `${SUIT_LABEL[combo.suitOrder] ?? ''}真五十K`;
  }
  if (
    combo.type === 'BOMB_4' &&
    combo.mainRank === 3 &&
    combo.cards.length === 1
  ) {
    return '四3炸弹(单3)';
  }
  return COMBO_NAMES[combo.type];
}

export function getPlaceLabel(place: number | null): string {
  if (place === 1) return '上游';
  if (place === 2) return '二游';
  if (place === 3) return '三游';
  if (place === 4) return '末游';
  return '';
}

export function getAiLevelLabel(level: number): string {
  switch (level) {
    case 1:
      return 'Lv.1 新手';
    case 2:
      return 'Lv.2 初级';
    case 3:
      return 'Lv.3 熟练';
    case 4:
      return 'Lv.4 高级';
    case 5:
      return 'Lv.5 顶级业余';
    default:
      return `Lv.${level}`;
  }
}
