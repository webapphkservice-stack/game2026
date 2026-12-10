import type { Sprite } from '@egret/engine';
import type { App } from '../app';
import { addCard } from '../ui/cardView';
import { C, FONT_TITLE } from '../ui/theme';
import { addAvatar, addButton, addDivider, addPanel, addPill, addText } from '../ui/widgets';
import { createDeck, type Card } from '@shared/cards';

function cardById(id: string): Card {
  return createDeck().find((card) => card.id === id) ?? createDeck()[0];
}

function fanCards(app: App, root: Sprite, cx: number, cy: number, scale: number): void {
  const cards = [cardById('S14'), cardById('BJ'), cardById('H13')];
  const w = 100 * scale;
  const h = 140 * scale;
  const angles = [-14, 0, 14];
  const offsets = [-104, 0, 104];
  cards.forEach((card, index) => {
    const sprite = addCard(app.game, root, {
      cx: cx + offsets[index] * scale,
      cy: cy + Math.abs(index - 1) * 8 * scale,
      w,
      h,
      card,
      faceUp: true,
    });
    sprite.rotation = angles[index];
    sprite.alpha = 0.94;
  });
}

function field(
  app: App,
  root: Sprite,
  x: number,
  y: number,
  w: number,
  h: number,
  value: string,
  placeholder: string,
  hint: string,
  onTap: () => void,
): void {
  const panel = addPanel(app.game, root, {
    x,
    y,
    w,
    h,
    fill: C.panelLight,
    radius: 12,
    border: C.goldSoft,
    borderAlpha: 0.5,
  });
  const shown = value || placeholder;
  addText(app.game, panel, shown, 16, h / 2, {
    size: Math.round(h * 0.36),
    color: value ? C.cream : C.dim,
    baseline: 'middle',
    bold: Boolean(value),
  });
  addText(app.game, panel, hint, w - 14, h / 2, {
    size: Math.round(h * 0.24),
    color: C.dim,
    align: 'right',
    baseline: 'middle',
  });
  app.game.onTap(panel, () => {
    app.playSound('click');
    onTap();
  });
}

export function buildLobbyScreen(app: App, root: Sprite): void {
  const game = app.game;
  const landscape = app.landscape;
  const safe = game.safe;
  root.x = safe.x;
  root.y = safe.y;
  const w = safe.width;
  const h = safe.height;

  if (landscape) {
    addPill(game, root, {
      x: 76,
      y: 96,
      text: '实时联机',
      size: 15,
      color: 0x123a2e,
      textColor: C.gold,
      border: C.goldDeep,
    });
    addButton(game, root, {
      x: 250,
      y: 84,
      w: 130,
      h: 42,
      label: '游戏大厅',
      color: C.panelLight,
      size: 16,
      onTap: () => { location.href = '/'; },
    });

    addText(game, root, '东北填大坑', 72, 140, {
      size: 92,
      color: C.gold,
      bold: true,
      font: FONT_TITLE,
    });
    addText(game, root, '两张暗牌 · 三张明牌 · 谁大谁说话', 78, 258, {
      size: 24,
      color: C.cream,
    });
    addText(game, root, '人机同桌，也能喊上好友开房。', 78, 292, {
      size: 20,
      color: C.muted,
    });

    addPanel(game, root, {
      x: 72,
      y: 336,
      w: 556,
      h: 238,
      fill: 0x0b241d,
      radius: 18,
      border: C.goldSoft,
      borderAlpha: 0.4,
    });
    addText(game, root, '玩法速览', 100, 354, { size: 20, color: C.gold, bold: true });
    const rules = [
      '22 张牌：10、J、Q、K、A 各四门，加大王、小王。',
      '每人 5 张：前两张暗牌，后三张明牌逐轮翻开。',
      '每轮明牌最大者先说话：过、跟、加、弃，最后一轮可全押。',
      '五张点数相加；双王 +30、三条 +30、四条 +40。',
      '同分粘锅，底池滚入下一局，注额翻倍。',
    ];
    rules.forEach((line, index) => {
      const y = 392 + index * 34;
      addText(game, root, '·', 102, y, { size: 18, color: C.goldDeep, bold: true });
      addText(game, root, line, 118, y, { size: 16, color: index === 4 ? C.gold : C.cream });
    });

    fanCards(app, root, 390, 638, 0.72);

    const px = 690;
    const py = 88;
    const pw = 520;
    const ph = 552;
    addPanel(game, root, {
      x: px,
      y: py,
      w: pw,
      h: ph,
      fill: 0x0d2a22,
      radius: 22,
      border: C.goldDeep,
      borderAlpha: 0.7,
      borderWidth: 1.8,
    });
    addText(game, root, '入座', px + 32, py + 26, { size: 30, color: C.gold, bold: true, font: FONT_TITLE });
    addText(game, root, '起个响亮点的名字', px + 32, py + 72, { size: 15, color: C.muted });

    addText(game, root, '昵称', px + 32, py + 102, { size: 15, color: C.muted, bold: true });
    field(app, root, px + 32, py + 126, pw - 64, 56, app.name, '输入你的绰号', '点击修改', () =>
      app.editName(safe.x + px + 32, safe.y + py + 126, pw - 64, 56),
    );

    addButton(game, root, {
      x: px + 32,
      y: py + 202,
      w: pw - 64,
      h: 66,
      label: '快速开局',
      sublabel: '人机同桌 · 三位东北老铁已就位',
      sublabelColor: 0x4a3614,
      color: C.goldDeep,
      textColor: 0x1c1206,
      size: 24,
      onTap: () => app.quickGame(),
    });

    addDivider(game, root, px + 32, py + 298, pw - 64, 0.16);
    addText(game, root, '或 和朋友一起', px + pw / 2 - 66, py + 286, { size: 14, color: C.muted });

    addText(game, root, '房号', px + 32, py + 322, { size: 15, color: C.muted, bold: true });
    field(app, root, px + 32, py + 346, 268, 60, app.roomCodeDraft, '4 位房号', '点击输入', () =>
      app.editRoomCode(safe.x + px + 32, safe.y + py + 346, 268, 60),
    );
    addButton(game, root, {
      x: px + 318,
      y: py + 346,
      w: pw - 350,
      h: 60,
      label: '加入房间',
      color: C.panelLight,
      size: 20,
      onTap: () => app.joinRoom(app.roomCodeDraft),
    });

    addButton(game, root, {
      x: px + 32,
      y: py + 426,
      w: pw - 64,
      h: 52,
      label: '创建好友房',
      color: 0x174135,
      textColor: C.cream,
      size: 19,
      onTap: () => app.createRoom(),
    });

    addText(game, root, '开房后把 4 位房号或邀请链接发给好友，最多 4 人同桌。', px + 32, py + 494, {
      size: 13,
      color: C.dim,
    });

    addText(game, root, '© 填大坑', 72, h - 28, { size: 12, color: C.dim });
    return;
  }

  // 竖屏
  addPill(game, root, {
    x: w / 2,
    y: 46,
    align: 'center',
    text: '实时联机',
    size: 14,
    color: 0x123a2e,
    textColor: C.gold,
    border: C.goldDeep,
  });
  addButton(game, root, {
    x: w - 150,
    y: 30,
    w: 122,
    h: 40,
    label: '游戏大厅',
    color: C.panelLight,
    size: 15,
    onTap: () => { location.href = '/'; },
  });
  addText(game, root, '东北填大坑', w / 2, 86, {
    size: 68,
    color: C.gold,
    align: 'center',
    bold: true,
    font: FONT_TITLE,
  });
  addText(game, root, '两张暗牌 · 三张明牌 · 谁大谁说话', w / 2, 184, {
    size: 20,
    color: C.cream,
    align: 'center',
  });
  fanCards(app, root, w / 2, 286, 0.62);

  const px = 40;
  const py = 368 + Math.max(0, h - 1280) / 2;
  const pw = w - 80;
  const ph = 620;
  addPanel(game, root, {
    x: px,
    y: py,
    w: pw,
    h: ph,
    fill: 0x0d2a22,
    radius: 22,
    border: C.goldDeep,
    borderAlpha: 0.7,
    borderWidth: 1.8,
  });

  addText(game, root, '入座', px + 28, py + 22, { size: 27, color: C.gold, bold: true, font: FONT_TITLE });
  addText(game, root, '昵称', px + 28, py + 72, { size: 15, color: C.muted, bold: true });
  field(app, root, px + 28, py + 96, pw - 56, 58, app.name, '输入你的绰号', '点击修改', () =>
    app.editName(safe.x + px + 28, safe.y + py + 96, pw - 56, 58),
  );

  addButton(game, root, {
    x: px + 28,
    y: py + 172,
    w: pw - 56,
    h: 70,
    label: '快速开局',
    sublabel: '人机同桌 · 三位东北老铁已就位',
    sublabelColor: 0x4a3614,
    color: C.goldDeep,
    textColor: 0x1c1206,
    size: 25,
    onTap: () => app.quickGame(),
  });

  addDivider(game, root, px + 28, py + 274, pw - 56, 0.16);
  addText(game, root, '或 和朋友一起', px + pw / 2 - 60, py + 262, { size: 14, color: C.muted });

  addText(game, root, '房号', px + 28, py + 298, { size: 15, color: C.muted, bold: true });
  field(app, root, px + 28, py + 322, 300, 62, app.roomCodeDraft, '4 位房号', '点击输入', () =>
    app.editRoomCode(safe.x + px + 28, safe.y + py + 322, 300, 62),
  );
  addButton(game, root, {
    x: px + 344,
    y: py + 322,
    w: pw - 372,
    h: 62,
    label: '加入',
    color: C.panelLight,
    size: 21,
    onTap: () => app.joinRoom(app.roomCodeDraft),
  });

  addButton(game, root, {
    x: px + 28,
    y: py + 406,
    w: pw - 56,
    h: 56,
    label: '创建好友房',
    color: 0x174135,
    textColor: C.cream,
    size: 20,
    onTap: () => app.createRoom(),
  });

  addText(game, root, '开房后把 4 位房号或邀请链接发给好友，最多 4 人同桌。', px + 28, py + 480, {
    size: 13,
    color: C.dim,
  });

  addText(game, root, '玩法速览', px + 28, py + 514, { size: 17, color: C.gold, bold: true });
  addText(game, root, '22 张牌 · 前两张暗牌 · 后三张明牌 · 五张点数相加', px + 28, py + 542, {
    size: 13,
    color: C.cream,
  });
  addText(game, root, '双王 +30 · 三条 +30 · 四条 +40 · 同分粘锅', px + 28, py + 566, {
    size: 13,
    color: C.cream,
  });

  // 头像装饰
  addAvatar(game, root, 42, 62, 26, '坑', 3, { ring: C.goldDeep });
  addText(game, root, '© 填大坑', w / 2, h - 30, { size: 11, color: C.dim, align: 'center' });
}
