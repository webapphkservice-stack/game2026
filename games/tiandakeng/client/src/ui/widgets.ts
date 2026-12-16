import { Sprite } from '@egret/engine';
import type { PlayGame, PlayText } from '@egret/engine/play';
import { AVATAR_COLORS, C, FONT, formatChips, shade, textWidth } from './theme';

export interface TextOptions {
  size?: number;
  color?: number;
  align?: 'left' | 'center' | 'right';
  baseline?: 'top' | 'middle';
  bold?: boolean;
  font?: string;
  italic?: boolean;
}

export function addText(
  game: PlayGame,
  parent: Sprite,
  text: string | number,
  x: number,
  y: number,
  options: TextOptions = {},
): PlayText {
  return game.text(text, {
    x,
    y,
    size: options.size ?? 18,
    color: options.color ?? C.cream,
    align: options.align ?? 'left',
    baseline: options.baseline ?? 'top',
    bold: options.bold ?? false,
    fontFamily: options.font ?? FONT,
    italic: options.italic ?? false,
    layer: parent,
  });
}

export interface PanelOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: number;
  alpha?: number;
  radius?: number;
  border?: number;
  borderAlpha?: number;
  borderWidth?: number;
  gradient?: boolean;
}

export function addPanel(game: PlayGame, parent: Sprite, options: PanelOptions): Sprite {
  const { x, y, w, h, radius = 16 } = options;
  const fill = options.fill ?? C.panel;
  const alpha = options.alpha ?? 0.92;
  const border = options.border ?? C.goldSoft;
  const borderAlpha = options.borderAlpha ?? 0.55;
  const borderWidth = options.borderWidth ?? 1.4;
  const useGradient = options.gradient ?? true;
  const sprite = game.sprite((graphics) => {
    if (useGradient) {
      graphics
        .beginLinearGradientFill(0, 0, 0, h, [
          { offset: 0, color: shade(fill, 0.08), alpha },
          { offset: 1, color: shade(fill, -0.18), alpha },
        ])
        .drawRoundRect(0, 0, w, h, radius)
        .endFill();
    } else {
      graphics.beginFill(fill, alpha).drawRoundRect(0, 0, w, h, radius).endFill();
    }
    if (borderWidth > 0) {
      graphics
        .lineStyle(borderWidth, border, borderAlpha)
        .drawRoundRect(borderWidth / 2, borderWidth / 2, w - borderWidth, h - borderWidth, radius);
    }
  }, parent);
  sprite.x = x;
  sprite.y = y;
  return sprite;
}

export interface ButtonOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  onTap?: () => void;
  disabled?: boolean;
  color?: number;
  textColor?: number;
  size?: number;
  bold?: boolean;
  radius?: number;
  sublabel?: string;
  sublabelColor?: number;
}

export interface ButtonView extends Sprite {
  readonly labelText: PlayText;
  __enabled?: boolean;
  __hover?: boolean;
  __pressed?: boolean;
  __w?: number;
  __h?: number;
}

// 按钮统一登记，由应用帧更新处理按压反馈；节点销毁后自动移出。
const buttonViews = new Set<ButtonView>();

export function updateButtonFeedback(game: PlayGame): void {
  for (const sprite of buttonViews) {
    if (sprite.isDisposed) {
      buttonViews.delete(sprite);
      continue;
    }
    if (sprite.__enabled === false) {
      sprite.alpha = 0.52;
      if (sprite.__hover || sprite.__pressed) {
        sprite.__hover = false;
        sprite.__pressed = false;
        game.tween(sprite).to({ scaleX: 1, scaleY: 1 }, 0.1, 'quadOut');
      }
      continue;
    }
    if (sprite.alpha === 0.52) sprite.alpha = 1;
    const visible = sprite.visible && (!sprite.parent || sprite.parent.visible);
    let over = false;
    if (visible) {
      try {
        // pointer 是 ui 层坐标，需减去 ui 自身的安全区位移。
        const center = sprite.localToGlobal((sprite.__w ?? sprite.width) / 2, (sprite.__h ?? sprite.height) / 2);
        const origin = game.ui.localToGlobal(0, 0);
        const hw = (sprite.__w ?? sprite.width) * Math.abs(sprite.scaleX) / 2;
        const hh = (sprite.__h ?? sprite.height) * Math.abs(sprite.scaleY) / 2;
        const px = center.x - origin.x, py = center.y - origin.y;
        over = Math.abs(game.pointer.x - px) <= hw && Math.abs(game.pointer.y - py) <= hh;
      } catch {
        over = game.pointer.over(sprite);
      }
    }
    const pressed = over && game.pointer.down;
    if (over === sprite.__hover && pressed === sprite.__pressed) continue;
    sprite.__hover = over;
    sprite.__pressed = pressed;
    const scale = pressed ? 0.96 : over ? 1.025 : 1;
    game.tween(sprite).to({ scaleX: scale, scaleY: scale }, pressed ? 0.06 : 0.12, 'quadOut');
  }
}

export function addButton(game: PlayGame, parent: Sprite, options: ButtonOptions): ButtonView {
  const {
    x,
    y,
    w,
    h,
    label,
    onTap,
    disabled = false,
    color = C.panelLight,
    textColor = C.cream,
    size = Math.round(h * 0.36),
    bold = true,
    radius = Math.min(14, h / 2),
    sublabel,
    sublabelColor,
  } = options;
  const sprite = game.sprite((graphics) => {
    graphics
      .beginLinearGradientFill(0, 0, 0, h, [
        { offset: 0, color: shade(color, 0.16), alpha: 1 },
        { offset: 1, color: shade(color, -0.16), alpha: 1 },
      ])
      .drawRoundRect(0, 0, w, h, radius)
      .endFill();
    graphics.lineStyle(1.4, shade(color, 0.42), 0.55).drawRoundRect(0.7, 0.7, w - 1.4, h - 1.4, radius);
    graphics.lineStyle(1, C.black, 0.22).drawRoundRect(1.6, 1.6, w - 3.2, h - 3.2, radius);
  }, parent);
  sprite.x = x;
  sprite.y = y;
  const labelText = addText(game, sprite, label, w / 2, sublabel ? h * 0.4 : h / 2, {
    size,
    color: textColor,
    align: 'center',
    baseline: 'middle',
    bold,
  });
  if (sublabel) {
    addText(game, sprite, sublabel, w / 2, h * 0.72, {
      size: Math.round(size * 0.62),
      color: sublabelColor ?? C.muted,
      align: 'center',
      baseline: 'middle',
    });
  }
  const button = sprite as ButtonView;
  button.__w = w;
  button.__h = h;
  button.__enabled = !disabled;
  if (disabled) sprite.alpha = 0.52;
  if (onTap) {
    game.onTap(sprite, () => {
      if (sprite.isDisposed || button.__enabled === false) return;
      game.sfx.play('click');
      onTap();
    });
  }
  buttonViews.add(button);
  return button;
}

export interface PillOptions {
  x: number;
  y: number;
  text: string;
  size?: number;
  color?: number;
  textColor?: number;
  paddingX?: number;
  height?: number;
  align?: 'left' | 'center';
  border?: number;
}

export function addPill(game: PlayGame, parent: Sprite, options: PillOptions): Sprite {
  const size = options.size ?? 16;
  const paddingX = options.paddingX ?? 10;
  const height = options.height ?? size + 12;
  const width = textWidth(options.text, size) + paddingX * 2;
  const x = options.align === 'center' ? options.x - width / 2 : options.x;
  const pill = game.sprite((graphics) => {
    graphics.beginFill(options.color ?? C.panelLight, 0.95).drawRoundRect(0, 0, width, height, height / 2).endFill();
    if (options.border !== undefined) {
      graphics.lineStyle(1, options.border, 0.7).drawRoundRect(0.5, 0.5, width - 1, height - 1, height / 2);
    }
  }, parent);
  pill.x = x;
  pill.y = options.y;
  addText(game, pill, options.text, width / 2, height / 2, {
    size,
    color: options.textColor ?? C.cream,
    align: 'center',
    baseline: 'middle',
    bold: true,
  });
  return pill;
}

export function addAvatar(
  game: PlayGame,
  parent: Sprite,
  cx: number,
  cy: number,
  radius: number,
  name: string,
  colorIndex: number,
  options: { ring?: number; dim?: boolean; ringWidth?: number; bot?: boolean } = {},
): Sprite {
  const base = AVATAR_COLORS[Math.abs(colorIndex) % AVATAR_COLORS.length];
  const sprite = game.sprite((graphics) => {
    const ringWidth = options.ringWidth ?? 3;
    if (options.ring !== undefined) {
      graphics.beginFill(options.ring, 0.9).drawCircle(0, 0, radius + ringWidth + 1).endFill();
    }
    graphics.beginFill(shade(base, -0.35), 1).drawCircle(0, 0, radius).endFill();
    graphics
      .beginLinearGradientFill(0, -radius, 0, radius, [
        { offset: 0, color: shade(base, 0.24), alpha: 1 },
        { offset: 1, color: shade(base, -0.16), alpha: 1 },
      ])
      .drawCircle(0, 0, radius - 2)
      .endFill();
    graphics.lineStyle(1.2, C.black, 0.25).drawCircle(0, 0, radius - 1);
  }, parent);
  sprite.x = cx;
  sprite.y = cy;
  const letter = name.trim().slice(0, 1) || '坑';
  addText(game, sprite, letter, 0, 1, {
    size: Math.round(radius * 0.92),
    color: C.cream,
    align: 'center',
    baseline: 'middle',
    bold: true,
  });
  if (options.bot) {
    const badge = game.sprite((graphics) => {
      graphics.beginFill(C.ink, 0.95).drawCircle(0, 0, radius * 0.34).endFill();
      graphics.lineStyle(1, C.gold, 0.7).drawCircle(0, 0, radius * 0.34);
    }, sprite);
    badge.x = radius * 0.72;
    badge.y = radius * 0.72;
    addText(game, badge, '机', 0, 0, {
      size: Math.round(radius * 0.38),
      color: C.gold,
      align: 'center',
      baseline: 'middle',
      bold: true,
    });
  }
  if (options.dim) sprite.alpha = 0.4;
  return sprite;
}

export function addChip(
  game: PlayGame,
  parent: Sprite,
  cx: number,
  cy: number,
  radius: number,
  color: number = C.gold,
): Sprite {
  const chip = game.sprite((graphics) => {
    graphics.beginFill(shade(color, -0.4), 1).drawCircle(0, 0, radius).endFill();
    graphics.beginFill(color, 1).drawCircle(0, 0, radius - 1.5).endFill();
    graphics.lineStyle(Math.max(1, radius * 0.16), C.cream, 0.75).drawCircle(0, 0, radius * 0.62);
  }, parent);
  chip.x = cx;
  chip.y = cy;
  return chip;
}

export function addDivider(game: PlayGame, parent: Sprite, x: number, y: number, w: number, alpha = 0.2): Sprite {
  const line = game.sprite((graphics) => {
    graphics.lineStyle(1, C.cream, alpha).moveTo(0, 0).lineTo(w, 0);
  }, parent);
  line.x = x;
  line.y = y;
  return line;
}

export function chipsText(value: number): string {
  return `${formatChips(value)} 筹码`;
}
