import { Sprite } from '@egret/engine';
import type { PlayGame } from '@egret/engine/play';
import type { Card } from '@shared/cards';
import { C, shade } from './theme';
import { addText } from './widgets';

export interface CardSpriteOptions {
  cx: number;
  cy: number;
  w: number;
  h: number;
  card?: Card | null;
  faceUp: boolean;
  dim?: boolean;
  highlight?: boolean;
  /** 没有牌面数据时也画牌背（对手的暗牌）。 */
  back?: boolean;
  index?: number;
}

/** 中心点在 (cx, cy) 的一张牌；没有牌时画空位。 */
export function addCard(game: PlayGame, parent: Sprite, options: CardSpriteOptions): Sprite {
  const { cx, cy, w, h, card, faceUp, dim = false, highlight = false } = options;
  const showBack = !faceUp && (Boolean(card) || Boolean(options.back));
  const radius = Math.max(4, Math.round(w * 0.09));
  const sprite = game.sprite((graphics) => {
    // 阴影
    graphics
      .beginFill(C.black, 0.32)
      .drawRoundRect(-w / 2 + 2, -h / 2 + 4, w, h, radius)
      .endFill();

    if (!card && !options.back) {
      graphics.beginFill(C.cream, 0.06).drawRoundRect(-w / 2, -h / 2, w, h, radius).endFill();
      graphics
        .lineStyle(1.4, C.cream, 0.16)
        .drawRoundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, radius);
      return;
    }

    if (showBack) {
      graphics
        .beginLinearGradientFill(0, -h / 2, 0, h / 2, [
          { offset: 0, color: 0x1d5545, alpha: 1 },
          { offset: 1, color: 0x0d2f26, alpha: 1 },
        ])
        .drawRoundRect(-w / 2, -h / 2, w, h, radius)
        .endFill();
      graphics.lineStyle(1.5, C.goldDeep, 0.85).drawRoundRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4, radius);
      graphics.lineStyle(1, C.gold, 0.35).drawRoundRect(-w / 2 + 7, -h / 2 + 7, w - 14, h - 14, radius - 2);
      const step = Math.max(8, w * 0.16);
      graphics.lineStyle(1, C.gold, 0.12);
      for (let offset = -h; offset < w + h; offset += step) {
        graphics.moveTo(-w / 2 + offset, -h / 2);
        graphics.lineTo(-w / 2 + offset - h, h / 2);
      }
      graphics.beginFill(0x0a241d, 0.9).drawCircle(0, 0, w * 0.24).endFill();
      graphics.lineStyle(1.2, C.gold, 0.6).drawCircle(0, 0, w * 0.24);
      return;
    }

    // 牌面
    graphics
      .beginLinearGradientFill(-w / 2, -h / 2, w / 2, h / 2, [
        { offset: 0, color: 0xfffdf7, alpha: 1 },
        { offset: 1, color: 0xf0e7d6, alpha: 1 },
      ])
      .drawRoundRect(-w / 2, -h / 2, w, h, radius)
      .endFill();
    graphics.lineStyle(1.4, C.goldDeep, 0.7).drawRoundRect(-w / 2 + 0.7, -h / 2 + 0.7, w - 1.4, h - 1.4, radius);
  }, parent);
  sprite.x = cx;
  sprite.y = cy;

  if (card && faceUp) {
    const red = card.red;
    const ink = red ? 0xc0392b : 0x1d2621;
    const pad = w * 0.075;
    const rankSize = Math.max(11, Math.round(h * (card.label.length > 1 ? 0.22 : 0.26)));
    if (card.suit === 'joker') {
      addText(game, sprite, '王', -w / 2 + pad, -h / 2 + pad - 2, {
        size: Math.round(rankSize * 0.8),
        color: ink,
        bold: true,
      });
      const label = card.joker === 'big' ? '大王' : '小王';
      addText(game, sprite, label, 0, 2, {
        size: Math.round(h * 0.24),
        color: ink,
        align: 'center',
        baseline: 'middle',
        bold: true,
      });
      addText(game, sprite, card.joker === 'big' ? 'JOKER' : 'joker', 0, h * 0.2, {
        size: Math.round(h * 0.075),
        color: C.goldDeep,
        align: 'center',
        baseline: 'middle',
        bold: true,
      });
    } else {
      addText(game, sprite, card.label, -w / 2 + pad, -h / 2 + pad - 2, {
        size: rankSize,
        color: ink,
        bold: true,
      });
      addText(game, sprite, card.symbol, -w / 2 + pad, -h / 2 + pad + rankSize * 0.96, {
        size: Math.round(rankSize * 0.82),
        color: ink,
      });
      addText(game, sprite, card.symbol, 0, h * 0.12, {
        size: Math.round(h * 0.34),
        color: red ? 0xc0392b : 0x1d2621,
        align: 'center',
        baseline: 'middle',
        bold: false,
      });
    }
  }

  if (showBack) {
    addText(game, sprite, '坑', 0, 1, {
      size: Math.round(w * 0.34),
      color: C.gold,
      align: 'center',
      baseline: 'middle',
      bold: true,
    });
  }

  if (highlight) {
    const glow = game.sprite((graphics) => {
      graphics.lineStyle(3.5, C.gold, 0.85).drawRoundRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4, radius + 2);
      graphics.lineStyle(8, C.gold, 0.18).drawRoundRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10, radius + 4);
    }, sprite);
    glow.x = 0;
    glow.y = 0;
  }

  if (dim) sprite.alpha = 0.42;
  return sprite;
}

/** 淡入并落位，用于发牌。 */
export function animateDeal(
  game: PlayGame,
  card: Sprite,
  fromX: number,
  fromY: number,
  targetX: number,
  targetY: number,
  delay = 0,
  index = 0,
): void {
  card.x = fromX;
  card.y = fromY;
  card.scaleX = 0.72;
  card.scaleY = 0.72;
  card.alpha = 0;
  game.after(delay + index * 0.05, () => {
    if (card.isDisposed) return;
    game.tween(card).to({ x: targetX, y: targetY, scaleX: 1, scaleY: 1, alpha: 1 }, 0.28, 'quadOut');
  });
}

export function cardTint(color: number): number {
  return shade(color, 0.1);
}
