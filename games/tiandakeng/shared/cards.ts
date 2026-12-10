/** 东北填大坑：牌面、发牌与算分规则（前后端共用）。 */

export type Suit = 'spade' | 'heart' | 'club' | 'diamond' | 'joker';

export interface Card {
  readonly id: string;
  readonly suit: Suit;
  /** 10、J=11、Q=12、K=13、A=14；大小王为 15。 */
  readonly rank: number;
  readonly label: string;
  readonly symbol: string;
  readonly joker?: 'big' | 'small';
  readonly red: boolean;
}

const SUITS: ReadonlyArray<{ suit: Exclude<Suit, 'joker'>; symbol: string; red: boolean; key: string }> = [
  { suit: 'spade', symbol: '♠', red: false, key: 'S' },
  { suit: 'heart', symbol: '♥', red: true, key: 'H' },
  { suit: 'club', symbol: '♣', red: false, key: 'C' },
  { suit: 'diamond', symbol: '♦', red: true, key: 'D' },
];

const RANKS: ReadonlyArray<{ rank: number; label: string }> = [
  { rank: 10, label: '10' },
  { rank: 11, label: 'J' },
  { rank: 12, label: 'Q' },
  { rank: 13, label: 'K' },
  { rank: 14, label: 'A' },
];

/** 22 张牌：10、J、Q、K、A 各四门，加大王、小王。 */
export function createDeck(): Card[] {
  const cards: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      cards.push({
        id: `${suit.key}${rank.rank}`,
        suit: suit.suit,
        rank: rank.rank,
        label: rank.label,
        symbol: suit.symbol,
        red: suit.red,
      });
    }
  }
  cards.push({ id: 'BJ', suit: 'joker', rank: 15, label: '大王', symbol: '王', joker: 'big', red: true });
  cards.push({ id: 'SJ', suit: 'joker', rank: 15, label: '小王', symbol: '王', joker: 'small', red: false });
  return cards;
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** 单张牌的分值：王 15，A 14，K 13，Q 12，J 11，10 为 10。 */
export function cardPoints(card: Card): number {
  return card.suit === 'joker' ? 15 : card.rank;
}

/** 明牌比大小用的权重：大王 > 小王 > A > K > Q > J > 10。 */
export function exposeStrength(card: Card): number {
  if (card.joker === 'big') return 15.2;
  if (card.joker === 'small') return 15.1;
  return card.rank;
}

export interface HandScore {
  /** 总分，用于比牌。 */
  readonly points: number;
  /** 五张牌点数之和。 */
  readonly base: number;
  /** 牌型加成。 */
  readonly bonus: number;
  /** 如「双王 · 三条」「对子」「散牌」。 */
  readonly pattern: string;
}

/**
 * 算分：五张牌点数相加；双王 +30，三条 +30，四条 +40（三条与四条不重复叠加）。
 * 双王可与三条同时成立。
 */
export function scoreHand(cards: readonly Card[]): HandScore {
  const base = cards.reduce((sum, card) => sum + cardPoints(card), 0);
  const jokers = cards.filter((card) => card.suit === 'joker').length;
  const counts = new Map<number, number>();
  for (const card of cards) {
    if (card.suit === 'joker') continue;
    counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
  }
  let maxCount = 0;
  for (const count of counts.values()) maxCount = Math.max(maxCount, count);

  let bonus = 0;
  const patterns: string[] = [];
  if (jokers >= 2) {
    bonus += 30;
    patterns.push('双王');
  }
  if (maxCount >= 4) {
    bonus += 40;
    patterns.push('四条');
  } else if (maxCount === 3) {
    bonus += 30;
    patterns.push('三条');
  }
  if (patterns.length === 0 && maxCount === 2) patterns.push('对子');

  return {
    points: base + bonus,
    base,
    bonus,
    pattern: patterns.length > 0 ? patterns.join(' · ') : '散牌',
  };
}

/** 用于日志和结算文案。 */
export function cardText(card: Card): string {
  if (card.suit === 'joker') return card.label;
  return `${card.symbol}${card.label}`;
}

export function handText(cards: readonly Card[]): string {
  return cards.map(cardText).join(' ');
}

/** 比牌：返回正数表示 a 大，负数表示 b 大，0 表示同分（粘锅）。 */
export function compareHands(a: readonly Card[], b: readonly Card[]): number {
  return scoreHand(a).points - scoreHand(b).points;
}
