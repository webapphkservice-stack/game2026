import type { Sprite } from '@egret/engine';
import type { PlayText } from '@egret/engine/play';
import type { App } from '../app';
import type { GameView, SeatView } from '@shared/types';
import { addCard } from '../ui/cardView';
import { C, FONT_TITLE, formatChips } from '../ui/theme';
import { addAvatar, addButton, addChip, addPanel, addPill, addText } from '../ui/widgets';

type Slot = 'top' | 'left' | 'right';

interface Geo {
  top: { cx: number; cy: number; w: number; h: number };
  left: { cx: number; cy: number; w: number; h: number };
  right: { cx: number; cy: number; w: number; h: number };
  pot: { x: number; y: number };
  selfCards: { cx: number; cy: number; w: number; h: number; gap: number };
  selfInfo: { x: number; y: number; w: number; h: number };
  action: { x: number; y: number; w: number; h: number };
  lastActionY: number;
  topOppCard: { w: number; h: number; overlap: number };
  sideOppCard: { w: number; h: number; overlap: number };
  topBar: number;
  miniCard: { w: number; h: number; overlap: number };
}

function geoFor(landscape: boolean, w: number, h: number): Geo {
  if (landscape) {
    const cx = w / 2;
    const extraY = Math.max(0, h - 720);
    return {
      top: { cx, cy: 170 + extraY * 0.2, w: 470, h: 190 },
      left: { cx: cx - 482, cy: 366 + extraY * 0.5, w: 272, h: 210 },
      right: { cx: cx + 482, cy: 366 + extraY * 0.5, w: 272, h: 210 },
      pot: { x: cx, y: 356 + extraY * 0.5 },
      selfCards: { cx: cx - 88, cy: h - 114, w: 98, h: 136, gap: 10 },
      selfInfo: { x: 24, y: h - 172, w: 262, h: 150 },
      action: { x: w - 420, y: h - 250, w: 396, h: 236 },
      lastActionY: 468 + extraY * 0.65,
      topOppCard: { w: 58, h: 80, overlap: 42 },
      sideOppCard: { w: 46, h: 64, overlap: 34 },
      topBar: 52,
      miniCard: { w: 30, h: 42, overlap: 24 },
    };
  }
  const extraY = Math.max(0, h - 1280);
  return {
    top: { cx: w / 2, cy: 190 + extraY * 0.15, w: 600, h: 180 },
    left: { cx: 120, cy: 452 + extraY * 0.3, w: 224, h: 196 },
    right: { cx: w - 120, cy: 452 + extraY * 0.3, w: 224, h: 196 },
    pot: { x: w / 2, y: 640 + extraY * 0.5 },
    selfCards: { cx: w / 2, cy: h - 450, w: 104, h: 146, gap: 6 },
    selfInfo: { x: 16, y: h - 354, w: w - 32, h: 66 },
    action: { x: 16, y: h - 274, w: w - 32, h: 250 },
    lastActionY: 716 + extraY * 0.65,
    topOppCard: { w: 66, h: 92, overlap: 48 },
    sideOppCard: { w: 42, h: 58, overlap: 30 },
    topBar: 52,
    miniCard: { w: 34, h: 48, overlap: 27 },
  };
}

function seatLabel(seat: SeatView): string {
  if (seat.folded) return '已弃牌';
  if (seat.allIn) return '全押';
  if (!seat.connected) return '离线';
  return '';
}

export class TableScreen {
  private readonly app: App;
  private readonly root: Sprite;
  private readonly view: GameView;
  private readonly geo: Geo;
  private readonly landscape: boolean;
  private timerFill: Sprite | null = null;
  private timerText: PlayText | null = null;
  private timerMax = 1;
  private timerWidth = 0;
  private pulse: { sprite: Sprite; base: number }[] = [];
  private countdownText: PlayText | null = null;
  private countdownAt: number | null = null;
  private elapsed = 0;

  constructor(app: App, root: Sprite) {
    this.app = app;
    this.root = root;
    const view = app.view;
    if (!view) throw new Error('no game view');
    this.view = view;
    this.landscape = app.landscape;
    this.geo = geoFor(this.landscape, app.game.screen.width, app.game.screen.height);
    const { safe } = app.game;
    const padRight = Math.max(0, app.game.screen.width - safe.x - safe.width);
    const padBottom = Math.max(0, app.game.screen.height - safe.y - safe.height);
    const centerOffset = (safe.x - padRight) / 2;
    this.geo.topBar += safe.y;
    this.geo.top.cx += centerOffset;
    this.geo.top.cy += safe.y;
    this.geo.left.cx += safe.x;
    this.geo.right.cx -= padRight;
    this.geo.pot.x += centerOffset;
    this.geo.selfCards.cx += centerOffset;
    this.geo.selfCards.cy -= padBottom;
    this.geo.selfInfo.x += safe.x;
    this.geo.selfInfo.y -= padBottom;
    this.geo.action.y -= padBottom;
    if (this.landscape) {
      this.geo.action.x -= padRight;
    } else {
      this.geo.selfInfo.w -= safe.x + padRight;
      this.geo.action.x += safe.x;
      this.geo.action.w -= safe.x + padRight;
    }
  }

  build(): void {
    const previous = this.app.previousView;
    const newHand = !previous || previous.handNo !== this.view.handNo;
    const dealtFrom = newHand ? 0 : previous.dealStage;
    this.paintTopBar();
    this.paintPot();
    this.paintOpponents(dealtFrom, newHand);
    this.paintSelf(dealtFrom, newHand);
    this.paintActionBar();
    this.paintLastAction();
    this.paintResult();
    this.app.previousView = this.view;
  }

  /* ------------------------------------------------------------- 顶栏与底池 */

  private paintTopBar(): void {
    const game = this.app.game;
    const view = this.view;
    const room = this.app.room;
    const safe = game.safe;
    const w = safe.x + safe.width;
    const top = safe.y;
    const strip = addPanel(game, this.root, {
      x: 0,
      y: 0,
      w,
      h: this.geo.topBar,
      fill: 0x0a1f19,
      alpha: 0.92,
      radius: 0,
      gradient: false,
      borderWidth: 0,
    });
    strip.alpha = 0.95;

    addText(game, this.root, '东北填大坑', safe.x + 20, top + 26, { size: 19, color: C.gold, bold: true, font: FONT_TITLE });
    addText(game, this.root, `房号 ${room?.code ?? ''}`, safe.x + 148, top + 27, { size: 14, color: C.muted });

    const phaseLabel =
      view.phase === 'dealing'
        ? '发牌中'
        : view.phase === 'betting'
          ? `第 ${view.bettingRound}/3 轮`
          : view.phase === 'showdown'
            ? '亮牌'
            : '结算';
    const header = this.landscape
      ? `第 ${view.handNo} 局 · ${phaseLabel} · 底注 ${view.unit}`
      : `第${view.handNo}局 · ${phaseLabel.replace(/\s/g, '')} · 注${view.unit}`;
    addText(game, this.root, header, w / 2, top + 26, {
      size: this.landscape ? 16 : 13,
      color: C.cream,
      align: 'center',
      baseline: 'middle',
    });

    addButton(game, this.root, {
      x: w - 354,
      y: top + 8,
      w: 104,
      h: 36,
      label: '大厅',
      color: 0x14332b,
      size: 13,
      onTap: () => { location.href = '/'; },
    });
    addButton(game, this.root, {
      x: w - 232,
      y: top + 8,
      w: 104,
      h: 36,
      label: this.app.soundOn ? '音效 开' : '音效 关',
      color: 0x14332b,
      size: 13,
      onTap: () => this.app.toggleSound(),
    });
    const amHost = room?.hostId === this.app.playerId;
    addButton(game, this.root, {
      x: w - 118,
      y: top + 8,
      w: 104,
      h: 36,
      label: amHost ? '结束对局' : '离开牌桌',
      color: amHost ? 0x3a1f1d : 0x14332b,
      textColor: amHost ? 0xf0b6ae : C.cream,
      size: 13,
      onTap: () => (amHost ? this.app.stopGame() : this.app.requestLeave()),
    });

    // 回合计时条
    this.timerWidth = w;
    this.timerFill = game.sprite(undefined, this.root);
    this.timerFill.x = 0;
    this.timerFill.y = this.geo.topBar - 4;
    this.timerMax = Math.max(1, view.turnSeconds);
    if (view.turnEndsAt && view.turnSeat !== null) {
      const seat = view.seats[view.turnSeat];
      this.timerText = addText(game, this.root, `${seat?.name ?? ''} 思考中`, w / 2, this.geo.topBar + 8, {
        size: 13,
        color: C.gold,
        align: 'center',
      });
    }
  }

  private paintPot(): void {
    const game = this.app.game;
    const view = this.view;
    const { x, y } = this.geo.pot;
    const plate = game.sprite((graphics) => {
      graphics.beginFill(0x04120e, 0.5).drawEllipse(-150, -44, 300, 88).endFill();
      graphics.lineStyle(1.4, C.gold, 0.22).drawEllipse(-150, -44, 300, 88);
      graphics.lineStyle(1, C.gold, 0.1).drawEllipse(-128, -34, 256, 68);
    }, this.root);
    plate.x = x;
    plate.y = y;

    addChip(game, this.root, x - 46, y - 14, 13, 0xc05a52);
    addChip(game, this.root, x - 18, y - 18, 13, C.goldDeep);
    addChip(game, this.root, x + 10, y - 12, 13, 0x4f7fa8);
    addChip(game, this.root, x + 36, y - 17, 13, 0x6f9145);

    addText(game, this.root, '底池', x, y + 6, {
      size: 14,
      color: C.muted,
      align: 'center',
      baseline: 'middle',
    });
    addText(game, this.root, formatChips(view.pot), x, y + 30, {
      size: 34,
      color: C.gold,
      align: 'center',
      baseline: 'middle',
      bold: true,
    });
    if (view.carryIn > 0) {
      addPill(game, this.root, {
        x,
        y: y - 66,
        align: 'center',
        text: `粘锅底池 ${formatChips(view.carryIn)} · 注额翻倍`,
        size: 13,
        height: 26,
        paddingX: 12,
        color: 0x4a3614,
        textColor: C.gold,
        border: C.goldDeep,
      });
    }
  }

  /* ------------------------------------------------------------- 对手 */

  private paintOpponents(dealtFrom: number, newHand: boolean): void {
    const mySeat = this.view.mySeat;
    const opponents = this.view.seats
      .filter((seat) => seat.playerId && seat.seat !== mySeat)
      .sort((a, b) => ((a.seat - mySeat + 4) % 4) - ((b.seat - mySeat + 4) % 4));
    const slots: Slot[] = opponents.length >= 3 ? ['left', 'top', 'right'] : opponents.length === 2 ? ['left', 'right'] : ['top'];
    opponents.forEach((seat, index) => {
      const slot = slots[index] ?? 'top';
      this.paintOpponent(seat, slot, dealtFrom, newHand);
    });
  }

  private paintOpponent(seat: SeatView, slot: Slot, dealtFrom: number, newHand: boolean): void {
    const game = this.app.game;
    const geo = this.geo;
    const box = geo[slot];
    const isTurn = this.view.turnSeat === seat.seat && this.view.phase === 'betting';
    const x = box.cx - box.w / 2;
    const y = box.cy - box.h / 2;

    const panel = addPanel(game, this.root, {
      x,
      y,
      w: box.w,
      h: box.h,
      fill: isTurn ? 0x1a4636 : 0x0c261f,
      radius: 18,
      border: isTurn ? C.gold : C.goldSoft,
      borderAlpha: isTurn ? 0.95 : 0.38,
      borderWidth: isTurn ? 2.4 : 1.2,
    });
    if (isTurn) this.pulse.push({ sprite: panel, base: 0.9 });

    const compact = slot !== 'top';
    const avatarRadius = compact ? 21 : 24;
    const avatarX = x + (compact ? 30 : 36);
    const avatarY = y + (compact ? 32 : 34);
    addAvatar(game, this.root, avatarX, avatarY, avatarRadius, seat.name, seat.avatar, {
      ring: isTurn ? C.gold : seat.folded ? C.dim : C.goldSoft,
      bot: seat.isBot,
      dim: seat.folded || (!seat.connected && !seat.isBot),
    });
    addText(game, this.root, seat.name + (seat.trustee ? '（托管）' : ''), x + (compact ? 58 : 68), y + 18, {
      size: compact ? 16 : 18,
      color: seat.folded ? C.dim : C.cream,
      bold: true,
    });
    addText(game, this.root, `${formatChips(seat.chips)} 筹码`, x + (compact ? 58 : 68), y + (compact ? 40 : 44), {
      size: 12,
      color: C.muted,
    });

    const label = seatLabel(seat);
    if (label) {
      addPill(game, this.root, {
        x: x + box.w - 14,
        y: y + 12,
        text: label,
        size: 11,
        height: 22,
        paddingX: 8,
        color: 0x2b2118,
        textColor: seat.folded ? C.dim : C.gold,
      });
    }
    if (seat.winner) {
      addPill(game, this.root, {
        x: x + box.w - 14,
        y: y + 12,
        text: '赢',
        size: 11,
        height: 22,
        paddingX: 8,
        color: 0x5a4212,
        textColor: 0xfff1c9,
        border: C.gold,
      });
    }

    // 牌
    const count = this.view.dealStage;
    const spec = slot === 'top' ? geo.topOppCard : geo.sideOppCard;
    const cardW = spec.w;
    const cardH = spec.h;
    const overlap = spec.overlap;
    const total = cardW + Math.max(0, count - 1) * overlap;
    const startX = box.cx - total / 2 + cardW / 2;
    const cardY = slot === 'top' ? y + box.h - 72 : y + box.h - 56;
    for (let index = 0; index < count; index += 1) {
      const card = seat.cards[index] ?? null;
      const faceUp = card !== null;
      const cx = startX + index * overlap;
      const sprite = addCard(game, this.root, {
        cx,
        cy: cardY,
        w: cardW,
        h: cardH,
        card,
        faceUp,
        back: true,
        dim: seat.folded,
        highlight: seat.winner && index >= 2,
      });
      if (index >= dealtFrom || newHand) {
        this.animateFromPot(sprite, cx, cardY, index + (slot === 'left' ? 1 : slot === 'right' ? 2 : 0));
      }
    }
    for (let index = count; index < 5; index += 1) {
      const cx = startX + index * overlap;
      addCard(game, this.root, { cx, cy: cardY, w: cardW, h: cardH, faceUp: false, card: null });
    }

    if (seat.bet > 0) {
      addChip(game, this.root, x + box.w - 44, y + box.h - 16, 8, C.goldDeep);
      addText(game, this.root, `本轮 ${seat.bet}`, x + box.w - 30, y + box.h - 16, {
        size: 12,
        color: C.gold,
        baseline: 'middle',
      });
    } else if (seat.totalBet > 0) {
      addText(game, this.root, `已投 ${seat.totalBet}`, x + box.w - 12, y + box.h - 16, {
        size: 12,
        color: C.dim,
        align: 'right',
        baseline: 'middle',
      });
    }

    if (seat.score !== null && this.view.phase !== 'betting') {
      addText(game, this.root, `${seat.score} 分`, x + 14, y + box.h - 16, {
        size: 14,
        color: seat.winner ? C.gold : C.cream,
        baseline: 'middle',
        bold: true,
      });
    }
  }

  /* ------------------------------------------------------------- 自己 */

  private paintSelf(dealtFrom: number, newHand: boolean): void {
    const game = this.app.game;
    const view = this.view;
    const seat = view.seats[view.mySeat];
    if (!seat) return;
    const geo = this.geo;
    const info = geo.selfInfo;
    const isTurn = view.turnSeat === view.mySeat && view.phase === 'betting';

    addPanel(game, this.root, {
      x: info.x,
      y: info.y,
      w: info.w,
      h: info.h,
      fill: isTurn ? 0x1a4636 : 0x0c261f,
      radius: 16,
      border: isTurn ? C.gold : C.goldSoft,
      borderAlpha: isTurn ? 0.95 : 0.4,
      borderWidth: isTurn ? 2 : 1.2,
    });
    const compact = !this.landscape;
    addAvatar(game, this.root, info.x + (compact ? 34 : 40), compact ? info.y + info.h / 2 : info.y + 52, compact ? 22 : 26, seat.name, seat.avatar, {
      ring: isTurn ? C.gold : C.goldSoft,
      dim: seat.folded,
    });
    addText(game, this.root, seat.name, info.x + (compact ? 64 : 76), info.y + (compact ? 10 : 20), {
      size: 18,
      color: C.cream,
      bold: true,
    });
    addText(game, this.root, `${formatChips(seat.chips)} 筹码`, info.x + (compact ? 64 : 76), info.y + (compact ? 34 : 46), {
      size: 13,
      color: C.muted,
    });
    if (compact) {
      if (view.dealStage >= 3 && seat.score !== null) {
        addPill(game, this.root, {
          x: info.x + info.w - 74,
          y: info.y + 18,
          align: 'center',
          text: `${seat.score} 分 · ${seat.pattern ?? ''}`,
          size: 12,
          height: 30,
          paddingX: 12,
          color: 0x4a3614,
          textColor: C.gold,
          border: C.goldDeep,
        });
      }
    } else {
      if (seat.totalBet > 0) {
        addText(game, this.root, `本局投入 ${seat.totalBet}`, info.x + 16, info.y + 96, {
          size: 12,
          color: C.dim,
        });
      }
      if (view.dealStage >= 3) {
        addPill(game, this.root, {
          x: info.x + 16,
          y: info.y + 116,
          text: seat.score !== null ? `${seat.score} 分 · ${seat.pattern ?? ''}` : '看牌中',
          size: 12,
          height: 24,
          paddingX: 9,
          color: 0x4a3614,
          textColor: C.gold,
          border: C.goldDeep,
        });
      }
    }

    const cards = geo.selfCards;
    const count = view.dealStage;
    const total = cards.w * 5 + cards.gap * 4;
    const startX = cards.cx - total / 2 + cards.w / 2;
    for (let index = 0; index < 5; index += 1) {
      const card = seat.cards[index] ?? null;
      const dealt = index < count;
      const cx = startX + index * (cards.w + cards.gap);
      const sprite = addCard(game, this.root, {
        cx,
        cy: cards.cy,
        w: cards.w,
        h: cards.h,
        card: dealt ? card : null,
        faceUp: dealt && card !== null,
        dim: seat.folded,
        highlight: seat.winner,
      });
      if (dealt && (index >= dealtFrom || newHand)) {
        this.animateFromPot(sprite, cx, cards.cy, index);
      }
    }

    if (seat.folded) {
      addPill(game, this.root, {
        x: cards.cx,
        y: cards.cy,
        align: 'center',
        text: '本局已弃牌',
        size: 16,
        height: 34,
        paddingX: 16,
        color: 0x241a10,
        textColor: C.muted,
        border: C.goldSoft,
      });
    }
  }

  private animateFromPot(sprite: Sprite, x: number, y: number, index: number): void {
    const from = this.geo.pot;
    sprite.x = from.x;
    sprite.y = from.y;
    sprite.scaleX = 0.6;
    sprite.scaleY = 0.6;
    sprite.alpha = 0;
    this.app.game.after(index * 0.045, () => {
      if (sprite.isDisposed) return;
      this.app.game.tween(sprite).to({ x, y, scaleX: 1, scaleY: 1, alpha: 1 }, 0.26, 'quadOut');
    });
  }

  /* ------------------------------------------------------------- 操作区 */

  private paintActionBar(): void {
    const game = this.app.game;
    const view = this.view;
    const box = this.geo.action;
    addPanel(game, this.root, {
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      fill: 0x0a201a,
      radius: 18,
      border: view.myActions ? C.gold : C.goldSoft,
      borderAlpha: view.myActions ? 0.9 : 0.3,
      borderWidth: view.myActions ? 2 : 1.2,
    });

    const actions = view.myActions;
    // 托管开关（右下角，始终显示）
    const me = view.seats.find((s) => s.seat === view.mySeat);
    const myTrustee = !!me?.trustee;
    addButton(game, this.root, {
      x: box.x + box.w - 132,
      y: box.y + 10,
      w: 116,
      h: 34,
      label: myTrustee ? '自动托管中' : '托管',
      color: myTrustee ? 0x54432a : 0x123c33,
      textColor: myTrustee ? 0xffd9a0 : C.cream,
      size: 14,
      onTap: () => this.app.trustee(!myTrustee),
    });
    if (!actions) {
      const turnSeat = view.turnSeat !== null ? view.seats[view.turnSeat] : null;
      const text =
        view.phase === 'dealing'
          ? '发牌中…'
          : view.phase === 'showdown'
            ? '亮牌中…'
            : view.phase === 'handover'
              ? '本局结束'
              : turnSeat
                ? `等待 ${turnSeat.name} 行动…`
                : '等待其他玩家…';
      addText(game, this.root, text, box.x + box.w / 2, box.y + box.h / 2 - 10, {
        size: 19,
        color: C.muted,
        align: 'center',
        baseline: 'middle',
      });
      if (view.phase === 'betting' && turnSeat) {
        addPill(game, this.root, {
          x: box.x + box.w / 2,
          y: box.y + box.h / 2 + 26,
          align: 'center',
          text: '牌桌上的等待也是博弈',
          size: 12,
          height: 24,
          paddingX: 10,
          color: 0x14332b,
          textColor: C.dim,
        });
      }
      return;
    }

    const pad = 16;
    const innerW = box.w - pad * 2;
    const row1Y = box.y + 44;
    const callLabel = actions.canCheck ? '过牌' : `跟注 ${actions.callAmount}`;
    const halfW = (innerW - 12) / 2;

    addText(game, this.root, '轮到你说话', box.x + pad, box.y + 14, {
      size: 15,
      color: C.gold,
      bold: true,
    });

    addButton(game, this.root, {
      x: box.x + pad,
      y: row1Y,
      w: halfW,
      h: 54,
      label: callLabel,
      color: actions.canCheck ? C.panelLight : C.goldDeep,
      textColor: actions.canCheck ? C.cream : 0x1c1206,
      size: 20,
      onTap: () => this.app.action(actions.canCheck ? 'check' : 'call'),
    });
    addButton(game, this.root, {
      x: box.x + pad + halfW + 12,
      y: row1Y,
      w: halfW,
      h: 54,
      label: '弃牌',
      color: 0x3a1f1d,
      textColor: 0xf0b6ae,
      size: 19,
      disabled: !actions.canFold,
      onTap: () => this.app.action('fold'),
    });

    // 加注预设
    const row2Y = row1Y + 66;
    if (actions.canRaise) {
      const min = actions.raiseMin;
      const max = actions.raiseMax;
      const unit = Math.max(1, view.unit);
      const mid = Math.min(max, Math.max(min, Math.round(((min + max) / 2) / unit) * unit));
      const targets = [...new Set([min, mid, max])];
      const btnW = (innerW - 10 * (targets.length - 1)) / targets.length;
      addText(game, this.root, '加注到', box.x + pad, row2Y - 2, { size: 12, color: C.muted });
      targets.forEach((target, index) => {
        addButton(game, this.root, {
          x: box.x + pad + index * (btnW + 10),
          y: row2Y + 16,
          w: btnW,
          h: 48,
          label: String(target),
          color: 0x2f4a2c,
          textColor: C.cream,
          size: 18,
          onTap: () => this.app.action('raise', target),
        });
      });
    } else {
      addButton(game, this.root, {
        x: box.x + pad,
        y: row2Y + 16,
        w: innerW,
        h: 48,
        label: '本轮已加注或筹码不足',
        color: C.panelSoft,
        textColor: C.dim,
        size: 14,
        disabled: true,
      });
    }

    addButton(game, this.root, {
      x: box.x + pad,
      y: row2Y + 72,
      w: innerW,
      h: 40,
      label: '全押',
      color: 0x4a2a12,
      textColor: C.gold,
      size: 16,
      disabled: !actions.canAllIn,
      onTap: () => this.app.action('allin'),
    });
  }

  private paintLastAction(): void {
    const action = this.view.lastAction;
    if (!action) return;
    addPill(this.app.game, this.root, {
      x: this.app.game.screen.width / 2,
      y: this.geo.lastActionY,
      align: 'center',
      text: action.text,
      size: 13,
      height: 28,
      paddingX: 14,
      color: 0x071b15,
      textColor: C.cream,
      border: C.goldSoft,
    });
  }

  /* ------------------------------------------------------------- 结算 */

  private paintResult(): void {
    const view = this.view;
    if (!view.result || (view.phase !== 'showdown' && view.phase !== 'handover')) return;
    const game = this.app.game;
    const landscape = this.landscape;
    const w = game.screen.width;
    const h = game.screen.height;
    const overlay = game.sprite((graphics) => {
      graphics.beginFill(0x02100c, 0.78).drawRect(0, 0, w, h).endFill();
    }, this.root);
    overlay.x = 0;
    overlay.y = 0;

    const rows = view.result.hands.length;
    const rowH = landscape ? 64 : 104;
    const rowGap = landscape ? 10 : 14;
    const panelW = landscape ? 1000 : w - 60;
    const panelH = landscape
      ? Math.min(h - 60, 118 + rows * (rowH + rowGap) + 96)
      : Math.min(h - 100, 126 + rows * (rowH + rowGap) + 150);
    const px = (w - panelW) / 2;
    const py = (h - panelH) / 2;
    addPanel(game, this.root, {
      x: px,
      y: py,
      w: panelW,
      h: panelH,
      fill: 0x0b241d,
      radius: 22,
      border: view.result.sticky ? C.red : C.gold,
      borderAlpha: 0.9,
      borderWidth: 2,
    });

    addText(game, this.root, view.result.sticky ? '粘锅了！' : '本局结算', px + panelW / 2, py + 28, {
      size: landscape ? 32 : 30,
      color: view.result.sticky ? 0xf0a8a0 : C.gold,
      align: 'center',
      bold: true,
      font: FONT_TITLE,
    });
    addText(game, this.root, view.result.note, px + panelW / 2, py + (landscape ? 76 : 74), {
      size: landscape ? 15 : 13,
      color: C.cream,
      align: 'center',
    });

    const hands = view.result.hands.slice().sort((a, b) => {
      const da = (a.seat - view.mySeat + 4) % 4;
      const db = (b.seat - view.mySeat + 4) % 4;
      return da - db;
    });
    const listTop = py + (landscape ? 118 : 120);
    const mini = this.geo.miniCard;

    hands.forEach((hand, index) => {
      const rowY = listTop + index * (rowH + rowGap);
      const winner = view.result!.winners.includes(hand.seat);
      const row = addPanel(game, this.root, {
        x: px + 28,
        y: rowY,
        w: panelW - 56,
        h: rowH,
        fill: winner ? 0x2a3a19 : 0x0f2b23,
        radius: 14,
        border: winner ? C.gold : C.goldSoft,
        borderAlpha: winner ? 1 : 0.25,
        borderWidth: winner ? 2 : 1,
        gradient: false,
      });
      row.alpha = hand.folded ? 0.5 : 1;

      addAvatar(game, this.root, px + 62, rowY + rowH / 2, landscape ? 20 : 24, hand.name, hand.avatar, {
        ring: winner ? C.gold : undefined,
        dim: hand.folded,
      });
      addText(game, this.root, hand.name, px + 94, rowY + rowH / 2 - 14, {
        size: landscape ? 16 : 17,
        color: C.cream,
        bold: true,
      });
      addText(game, this.root, hand.folded ? '已弃牌' : hand.pattern, px + 94, rowY + rowH / 2 + 6, {
        size: landscape ? 12 : 13,
        color: hand.folded ? C.dim : C.muted,
      });

      const cardsStart = px + (landscape ? 220 : 200);
      const cardCy = rowY + rowH / 2;
      hand.cards.forEach((card, cardIndex) => {
        addCard(game, this.root, {
          cx: cardsStart + cardIndex * mini.overlap,
          cy: cardCy,
          w: mini.w,
          h: mini.h,
          card: hand.folded ? null : card,
          faceUp: !hand.folded,
          back: hand.folded,
          dim: hand.folded,
        });
      });

      addText(game, this.root, hand.folded ? '—' : `${hand.score} 分`, px + panelW - 190, cardCy, {
        size: landscape ? 24 : 22,
        color: hand.folded ? C.dim : C.gold,
        align: 'right',
        baseline: 'middle',
        bold: true,
      });
      const delta = hand.delta;
      addText(game, this.root, delta >= 0 ? `+${delta}` : String(delta), px + panelW - 56, cardCy, {
        size: landscape ? 18 : 17,
        color: delta > 0 ? C.green : delta < 0 ? 0xe0908a : C.dim,
        align: 'right',
        baseline: 'middle',
        bold: true,
      });
    });

    const footerY = py + panelH - (landscape ? 54 : 120);
    if (view.result.sticky) {
      addText(game, this.root, `底池 ${formatChips(view.result.pot)} 已滚入下一局，下一局注额翻倍`, px + panelW / 2, footerY - 26, {
        size: landscape ? 14 : 13,
        color: C.gold,
        align: 'center',
      });
    }
    this.countdownAt = view.nextHandAt;
    this.countdownText = addText(game, this.root, view.nextHandAt ? '' : '正在准备下一局…', px + panelW / 2, footerY, {
      size: landscape ? 16 : 15,
      color: C.cream,
      align: 'center',
      baseline: 'middle',
    });

    const amHost = this.app.room?.hostId === this.app.playerId;
    addButton(game, this.root, {
      x: px + panelW - 180,
      y: py + panelH - 64,
      w: 152,
      h: 42,
      label: amHost ? '结束对局' : '离开牌桌',
      color: 0x3a1f1d,
      textColor: 0xf0b6ae,
      size: 14,
      onTap: () => (amHost ? this.app.stopGame() : this.app.requestLeave()),
    });
  }

  /* ------------------------------------------------------------- 每帧 */

  update(dt: number): void {
    this.elapsed += dt;
    const view = this.view;
    const game = this.app.game;

    if (this.timerFill) {
      const remaining =
        view.turnEndsAt && view.turnSeat !== null ? Math.max(0, (view.turnEndsAt - Date.now()) / 1000) : null;
      const ratio = remaining === null ? 0 : Math.max(0, Math.min(1, remaining / this.timerMax));
      const color = ratio < 0.25 ? C.red : ratio < 0.5 ? C.goldDeep : C.gold;
      this.timerFill.graphics
        .clear()
        .beginFill(color, remaining === null ? 0.15 : 0.9)
        .drawRect(0, 0, this.timerWidth * ratio, 4)
        .endFill();
      if (this.timerText) {
        const seat = view.turnSeat !== null ? view.seats[view.turnSeat] : null;
        this.timerText.text =
          remaining === null || !seat ? '' : `${seat.name} 思考中 · ${Math.ceil(remaining)} 秒`;
      }
    }

    for (const entry of this.pulse) {
      if (entry.sprite.isDisposed) continue;
      entry.sprite.alpha = entry.base + Math.sin(this.elapsed * 5) * 0.08;
    }

    if (this.countdownText && this.countdownAt) {
      const remaining = Math.max(0, (this.countdownAt - Date.now()) / 1000);
      if (!this.countdownText.isDisposed) {
        this.countdownText.text = `${Math.ceil(remaining)} 秒后自动开始下一局`;
      }
    }

    // 键盘快捷键
    const actions = view.myActions;
    if (actions && !game.asking) {
      if (game.keys.pressed('c', 'space', 'enter')) {
        this.app.action(actions.canCheck ? 'check' : 'call');
        return;
      }
      if (game.keys.pressed('f')) {
        this.app.action('fold');
        return;
      }
      if (game.keys.pressed('a')) {
        this.app.action('allin');
      }
    }
  }
}
