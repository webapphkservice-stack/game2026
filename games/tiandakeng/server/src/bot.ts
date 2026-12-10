import { cardPoints, type Card } from '../../shared/cards';

export interface BotContext {
  readonly cards: readonly Card[];
  readonly dealStage: number;
  readonly pot: number;
  readonly currentBet: number;
  readonly myBet: number;
  readonly chips: number;
  readonly unit: number;
  readonly round: number;
  readonly minTarget: number;
  readonly maxTarget: number;
  readonly canRaise: boolean;
  readonly playersInHand: number;
  /** 0.8 保守 … 1.2 激进。 */
  readonly aggression: number;
}

export interface BotDecision {
  readonly action: 'check' | 'call' | 'raise' | 'fold' | 'allin';
  readonly target?: number;
}

/** 待发的牌按平均点数估算，给机器人一个“牌感”。 */
const AVERAGE_CARD = 12.3;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function chooseRaise(ctx: BotContext, strong: boolean): number {
  const min = Math.min(ctx.minTarget, ctx.maxTarget);
  const max = Math.max(ctx.minTarget, ctx.maxTarget);
  if (max <= min) return max;
  const steps = Math.max(1, Math.floor((max - min) / ctx.unit));
  const span = strong ? steps : Math.min(steps, 2);
  const picked = min + Math.floor(Math.random() * (span + 1)) * ctx.unit;
  return clamp(picked, min, max);
}

export function decideBot(ctx: BotContext): BotDecision {
  const known = ctx.cards.slice(0, ctx.dealStage);
  const knownPoints = known.reduce((sum, card) => sum + cardPoints(card), 0);
  const estimate = knownPoints + (5 - ctx.dealStage) * AVERAGE_CARD + (Math.random() - 0.5) * 5;
  const aggression = ctx.aggression;

  const strong = estimate >= 76 / aggression;
  const medium = estimate >= 66 / aggression;
  const toCall = Math.max(0, ctx.currentBet - ctx.myBet);

  if (toCall >= ctx.chips) {
    if (strong || (medium && Math.random() < 0.45)) return { action: 'allin' };
    return { action: 'fold' };
  }

  if (toCall <= 0) {
    if (strong) {
      if (ctx.canRaise && Math.random() < 0.55 * aggression) {
        return { action: 'raise', target: chooseRaise(ctx, true) };
      }
      return { action: 'check' };
    }
    if (medium) {
      if (ctx.canRaise && Math.random() < 0.22 * aggression) {
        return { action: 'raise', target: chooseRaise(ctx, false) };
      }
      return { action: 'check' };
    }
    if (ctx.canRaise && Math.random() < 0.08 * aggression) {
      return { action: 'raise', target: chooseRaise(ctx, false) };
    }
    return { action: 'check' };
  }

  if (strong) {
    if (ctx.canRaise && Math.random() < 0.4 * aggression) {
      return { action: 'raise', target: chooseRaise(ctx, true) };
    }
    return { action: 'call' };
  }

  if (medium) {
    const pricey = toCall > ctx.unit * 5;
    if (pricey && Math.random() < 0.4) return { action: 'fold' };
    if (ctx.canRaise && Math.random() < 0.1 * aggression) {
      return { action: 'raise', target: chooseRaise(ctx, false) };
    }
    return { action: 'call' };
  }

  if (toCall >= ctx.unit * 2 && Math.random() < 0.78) return { action: 'fold' };
  if (Math.random() < 0.45) return { action: 'call' };
  if (ctx.canRaise && Math.random() < 0.05 * aggression) {
    return { action: 'raise', target: chooseRaise(ctx, false) };
  }
  return { action: 'fold' };
}

const BOT_NAMES = [
  '赵大彪',
  '钱二丫',
  '孙老蔫',
  '李铁柱',
  '王翠花',
  '刘能能',
  '马大哈',
  '周小抠',
  '吴老四',
  '郑大勇',
];

const BOT_LINES = {
  check: ['过', '不要', '看看再说', '让一手'],
  call: ['跟了', '跟一手', '走着', '跟到底'],
  raise: ['加注，整！', '来点狠的', '往上抬一抬', '加！'],
  fold: ['这牌不要了', '不跟了', '太贵了，撤', '你们玩'],
  allin: ['全押！梭哈！', '一把定输赢', '全下！'],
  win: ['哈哈，这把我的', '承让承让', '运气好，运气好'],
  lose: ['哎呀，差一点', '下把再来', '手气不行'],
};

export function botName(index: number): string {
  return BOT_NAMES[index % BOT_NAMES.length];
}

export function botLine(kind: keyof typeof BOT_LINES): string {
  const lines = BOT_LINES[kind];
  return lines[Math.floor(Math.random() * lines.length)];
}

/** 每个座位的机器人性格固定，避免每局风格突变。 */
export function botAggression(seat: number): number {
  return [1.1, 0.9, 1.02, 0.96][seat % 4];
}
