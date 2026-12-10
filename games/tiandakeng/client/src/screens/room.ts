import type { Sprite } from '@egret/engine';
import type { App } from '../app';
import type { RoomSeatView } from '@shared/types';
import { C, FONT_TITLE, formatChips } from '../ui/theme';
import { addAvatar, addButton, addPanel, addPill, addText } from '../ui/widgets';

function seatCard(app: App, root: Sprite, seat: RoomSeatView, x: number, y: number, w: number, h: number): void {
  const game = app.game;
  const isHost = app.room?.hostId === seat.playerId;
  const viewerIsHost = app.room?.hostId === app.playerId;
  const isSelf = seat.playerId === app.playerId;
  const empty = !seat.playerId;

  addPanel(game, root, {
    x,
    y,
    w,
    h,
    fill: isSelf ? 0x174135 : 0x0d2720,
    radius: 18,
    border: isSelf ? C.gold : seat.ready ? C.goldSoft : 0x2b4a3e,
    borderAlpha: isSelf ? 0.85 : 0.6,
    borderWidth: isSelf ? 2 : 1.3,
  });

  if (empty) {
    addText(game, root, '空位', x + w / 2, y + h * 0.32, {
      size: 22,
      color: C.muted,
      align: 'center',
      baseline: 'middle',
    });
    addText(game, root, viewerIsHost ? '可以拉好友，也可以让机器人补位' : '等房主安排', x + w / 2, y + h * 0.46, {
      size: 13,
      color: C.dim,
      align: 'center',
    });
    if (viewerIsHost) {
      addButton(game, root, {
        x: x + w / 2 - 80,
        y: y + h * 0.62,
        w: 160,
        h: 44,
        label: '添加机器人',
        color: C.goldDeep,
        textColor: 0x1c1206,
        size: 16,
        onTap: () => app.addBot(),
      });
    }
    return;
  }

  addAvatar(game, root, x + 42, y + 44, 26, seat.name, seat.avatar, {
    ring: seat.connected ? (isHost ? C.gold : C.goldSoft) : C.dim,
    bot: seat.isBot,
    dim: !seat.connected && !seat.isBot,
  });

  addText(game, root, seat.name, x + 80, y + 24, {
    size: 19,
    color: seat.connected || seat.isBot ? C.cream : C.muted,
    bold: true,
  });
  addText(game, root, `${formatChips(seat.chips)} 筹码`, x + 80, y + 50, {
    size: 14,
    color: C.muted,
  });

  if (isHost) {
    addPill(game, root, {
      x: x + w - 46,
      y: y + 18,
      text: '房主',
      size: 12,
      height: 24,
      paddingX: 8,
      color: 0x4a3614,
      textColor: C.gold,
      align: 'center',
    });
  }

  const statusText = seat.isBot
    ? '机器人 · 已就位'
    : isHost
      ? '房主 · 等待开局'
      : seat.connected
        ? seat.ready
          ? '已准备'
          : '未准备'
        : '离线';
  addPill(game, root, {
    x: x + 18,
    y: y + h - 48,
    text: statusText,
    size: 13,
    height: 28,
    paddingX: 10,
    color: seat.isBot ? 0x2a3d34 : isHost ? 0x4a3614 : seat.ready ? 0x1c4a35 : 0x2d2720,
    textColor: seat.isBot ? C.muted : isHost ? C.gold : seat.ready ? C.green : C.gold,
    border: seat.ready || seat.isBot || isHost ? C.green : C.goldSoft,
  });

  if (viewerIsHost && !isSelf) {
    const kick = addText(game, root, '移出', x + w - 18, y + h - 36, {
      size: 13,
      color: C.dim,
      align: 'right',
    });
    kick.alpha = 0.8;
    game.onTap(kick, () => app.removeSeat(seat.seat));
  }
}

export function buildRoomScreen(app: App, root: Sprite): void {
  const game = app.game;
  const room = app.room;
  if (!room) return;
  const landscape = app.landscape;
  const safe = game.safe;
  root.x = safe.x;
  root.y = safe.y;
  const w = safe.width;
  const h = safe.height;
  const amHost = room.hostId === app.playerId;
  const seated = room.seats.filter((seat) => seat.playerId).length;
  const waitingHumans = room.seats.filter((seat) => seat.playerId && !seat.isBot && seat.playerId !== room.hostId);
  const allReady = seated >= 2 && waitingHumans.every((seat) => seat.ready);
  const self = room.seats.find((seat) => seat.playerId === app.playerId);

  // 顶栏
  addText(game, root, '房间', 28, 24, { size: 20, color: C.muted });
  addText(game, root, room.code, 80, 16, { size: 32, color: C.gold, bold: true });
  addPill(game, root, {
    x: 176,
    y: 24,
    text: room.state === 'playing' ? '对局中' : '等待入座',
    size: 13,
    height: 26,
    paddingX: 10,
    color: room.state === 'playing' ? 0x1c4a35 : 0x2d2720,
    textColor: room.state === 'playing' ? C.green : C.gold,
    border: room.state === 'playing' ? C.green : C.goldSoft,
  });

  addButton(game, root, {
    x: w - 444,
    y: 16,
    w: 130,
    h: 42,
    label: '游戏大厅',
    color: C.panelLight,
    size: 16,
    onTap: () => { location.href = '/'; },
  });
  addButton(game, root, {
    x: w - 300,
    y: 16,
    w: 130,
    h: 42,
    label: '复制邀请',
    color: C.panelLight,
    size: 16,
    onTap: () => app.copyInvite(),
  });
  addButton(game, root, {
    x: w - 156,
    y: 16,
    w: 130,
    h: 42,
    label: '离开房间',
    color: 0x3a1f1d,
    textColor: 0xf0b6ae,
    size: 16,
    onTap: () => app.leaveRoom(),
  });

  if (landscape) {
    const gap = 18;
    const cardW = Math.min(286, (w - 120 - gap * 3) / 4);
    const cardH = 292;
    const startX = (w - (cardW * 4 + gap * 3)) / 2;
    const top = 118;
    room.seats.forEach((seat, index) => {
      seatCard(app, root, seat, startX + index * (cardW + gap), top, cardW, cardH);
    });

    const panelY = top + cardH + 26;
    addPanel(game, root, {
      x: 120,
      y: panelY,
      w: w - 240,
      h: 158,
      fill: 0x0b241d,
      radius: 20,
      border: C.goldSoft,
      borderAlpha: 0.45,
    });
    addText(game, root, '邀请好友', 152, panelY + 28, { size: 15, color: C.muted, bold: true });
    addText(game, root, room.code, 152, panelY + 54, { size: 46, color: C.gold, bold: true, font: FONT_TITLE });
    addText(game, root, `已入座 ${seated}/4 · 底注 ${room.baseBet}`, 152, panelY + 112, {
      size: 14,
      color: C.muted,
    });
    if (room.carryPot > 0) {
      addPill(game, root, {
        x: 330,
        y: panelY + 110,
        text: `粘锅底池 ${formatChips(room.carryPot)}`,
        size: 13,
        height: 26,
        paddingX: 10,
        color: 0x4a3614,
        textColor: C.gold,
      });
    }

    if (amHost) {
      addButton(game, root, {
        x: w - 480,
        y: panelY + 34,
        w: 200,
        h: 54,
        label: '添加机器人',
        color: C.panelLight,
        size: 18,
        disabled: seated >= 4,
        onTap: () => app.addBot(),
      });
      addButton(game, root, {
        x: w - 260,
        y: panelY + 34,
        w: 228,
        h: 88,
        label: allReady ? '开始游戏' : '等待准备',
        sublabel: allReady ? '所有人已就位' : '至少 2 人且全部准备',
        color: allReady ? C.goldDeep : C.panelSoft,
        textColor: allReady ? 0x1c1206 : C.muted,
        size: 24,
        disabled: !allReady,
        onTap: () => app.startGame(),
      });
    } else {
      addButton(game, root, {
        x: w - 340,
        y: panelY + 34,
        w: 308,
        h: 88,
        label: self?.ready ? '取消准备' : '准备',
        sublabel: self?.ready ? '等房主开局' : '准备好了就开局',
        color: self?.ready ? C.panelSoft : C.goldDeep,
        textColor: self?.ready ? C.muted : 0x1c1206,
        size: 24,
        onTap: () => app.setReady(!self?.ready),
      });
    }
    return;
  }

  // 竖屏
  const gap = 14;
  const cardW = (w - 60 - gap) / 2;
  const cardH = 236;
  room.seats.forEach((seat, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    seatCard(app, root, seat, 30 + col * (cardW + gap), 96 + row * (cardH + gap), cardW, cardH);
  });

  const panelY = 96 + cardH * 2 + gap + 24;
  addPanel(game, root, {
    x: 30,
    y: panelY,
    w: w - 60,
    h: 268,
    fill: 0x0b241d,
    radius: 20,
    border: C.goldSoft,
    borderAlpha: 0.45,
  });
  addText(game, root, '邀请好友', 56, panelY + 22, { size: 14, color: C.muted, bold: true });
  addText(game, root, room.code, 56, panelY + 44, { size: 50, color: C.gold, bold: true, font: FONT_TITLE });
  addText(game, root, `已入座 ${seated}/4 · 底注 ${room.baseBet}`, 56, panelY + 108, {
    size: 14,
    color: C.muted,
  });
  addButton(game, root, {
    x: 56,
    y: panelY + 134,
    w: 176,
    h: 44,
    label: '复制邀请链接',
    color: C.panelLight,
    size: 14,
    onTap: () => app.copyInvite(),
  });

  if (amHost) {
    addButton(game, root, {
      x: 56,
      y: panelY + 192,
      w: (w - 132) / 2,
      h: 56,
      label: '添加机器人',
      color: C.panelLight,
      size: 17,
      disabled: seated >= 4,
      onTap: () => app.addBot(),
    });
    addButton(game, root, {
      x: 56 + (w - 132) / 2 + 20,
      y: panelY + 192,
      w: (w - 132) / 2,
      h: 56,
      label: allReady ? '开始游戏' : '等待准备',
      color: allReady ? C.goldDeep : C.panelSoft,
      textColor: allReady ? 0x1c1206 : C.muted,
      size: 19,
      disabled: !allReady,
      onTap: () => app.startGame(),
    });
  } else {
    addButton(game, root, {
      x: 56,
      y: panelY + 192,
      w: w - 112,
      h: 56,
      label: self?.ready ? '取消准备' : '准备',
      color: self?.ready ? C.panelSoft : C.goldDeep,
      textColor: self?.ready ? C.muted : 0x1c1206,
      size: 20,
      onTap: () => app.setReady(!self?.ready),
    });
  }
}
