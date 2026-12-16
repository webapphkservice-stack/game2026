// 日本麻将（立直麻将）客户端
const { play } = Egret;

let W = 720, H = 1280;
let isPortraitUI = true;
const C = {
  bg: 0x0a2a22,
  felt: 0x123f33,
  feltLine: 0x1f5c49,
  gold: 0xffd36e,
  dim: 0x9fb8a8,
  white: 0xf4f7f2,
  btn: 0x2e7d5b,
  btnDark: 0x1c4b3b,
  danger: 0xa8433c,
  panel: 0x0e2f27,
};
const SEAT_COLORS = [0xffd36e, 0x64b5f6, 0xef7d72, 0x8bd17c];
const NUM_CHARS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_NAMES = { w: '万', p: '筒', s: '条' };
const HONOR_CHARS = { z1: '東', z2: '南', z3: '西', z4: '北', z5: '中', z6: '發', z7: '白' };

function tileName(t) {
  if (t && t[0] === 'z') return HONOR_CHARS[t] || t;
  if (!t) return '';
  return (NUM_CHARS[+t[1] - 1] || '') + (SUIT_NAMES[t[0]] || '');
}

let game;
let ws = null;
let screen = 'lobby';
let roomsList = [];
let roomInfo = null;
let snap = null;
let mySeat = -1;
let selectedTile = null;
let riichiIntent = false;
let lastSnapVersion = -1;
let leaveIntent = false;
let overShown = false;

const dyn = {
  lobbyRooms: [],
  waitSlots: [],
  handTiles: [],
  melds: [[], [], [], []],
  backs: [[], [], []],
  poolTiles: [],
  actionBtns: [],
  overRoot: null,
  overKids: [],
};
let ui = {};

function contentBox() {
  const sf = game && game.safe;
  const l = sf ? sf.x : 0;
  const r = sf ? sf.x + sf.width : W;
  return { l, r, cx: (l + r) / 2, w: r - l };
}
function bottomInset() {
  return game && game.safe ? Math.max(0, H - game.safe.y - game.safe.height) : 0;
}
function send(msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}
function clearAll(list) {
  for (const s of list) if (s && !s.isDisposed) game.remove(s);
  list.length = 0;
}
function panelBox(x, y, w, h, color, alpha = 1, radius = 12, layer = null) {
  const s = game.sprite(g => {
    g.beginFill(color, alpha).drawRoundRect(0, 0, w, h, radius).endFill();
    g.lineStyle(2, 0x08211b, 0.9).drawRoundRect(1, 1, w - 2, h - 2, radius);
    g.lineStyle();
  }, layer || game.ui);
  s.x = x; s.y = y;
  return s;
}

function myNick() {
  let n = localStorage.getItem('riichi_nick');
  if (!n) {
    n = '玩家' + Math.floor(1000 + Math.random() * 9000);
    localStorage.setItem('riichi_nick', n);
  }
  return n;
}

// ---------- 牌面 ----------
function makeTile(code, w, h, opts = {}) {
  const s = game.sprite(g => {
    g.beginFill(opts.back ? 0x1d5c8f : 0xf6f2e2).drawRoundRect(0, 0, w, h, w * 0.12).endFill();
    g.lineStyle(Math.max(1, w * 0.02), opts.back ? 0x6ea8d8 : 0xc9c2a6).drawRoundRect(1, 1, w - 2, h - 2, w * 0.12);
    g.lineStyle();
  }, game.ui);
  if (opts.back) {
    game.image('tiles/back.png', { layer: s, x: w / 2, y: h / 2, width: w, height: h }).catch(() => {});
    return s;
  }
  game.image(`tiles/${code}.png`, { layer: s, x: w / 2, y: h / 2, width: w - 4, height: h - 4 }).catch(() => {
    if (!s || s.isDisposed) return;
    try {
      const suit = code[0];
      if (suit === 'z') game.text(HONOR_CHARS[code], { x: w / 2, y: h / 2, size: Math.round(h * 0.5), color: 0x274a9e, align: 'center', baseline: 'middle', bold: true, layer: s });
      else game.text(tileName(code), { x: w / 2, y: h / 2, size: Math.round(h * 0.36), color: suit === 'w' ? 0x274a9e : 0x1b7a2f, align: 'center', baseline: 'middle', layer: s });
    } catch { /* 图层已移除 */ }
  });
  if (opts.owner != null) {
    const col = SEAT_COLORS[opts.owner];
    const mark = game.sprite(g => {
      g.beginFill(col, 0.95).drawRoundRect(0, 0, w, 3, 1.5).endFill();
      g.lineStyle();
    }, s);
    mark.x = 0; mark.y = h - 3;
  }
  if (opts.riichi) {
    const bar = game.sprite(g => {
      g.beginFill(0xd23c32, 1).drawRoundRect(0, 0, 3, h, 1.5).endFill();
      g.lineStyle();
    }, s);
    bar.x = 0; bar.y = 0;
    const tag = game.text('立', { x: w / 2, y: h - 12, size: Math.max(9, w * 0.26), color: 0xd23c32, align: 'center', layer: s });
    tag.y = h - 16;
  }
  return s;
}

// ---------- 界面 ----------
function buildUI() {
  // 大厅
  const lobby = game.sprite(() => {}, game.ui);
  lobby.visible = false;
  game.text('日本麻将', { x: contentBox().cx, y: 96, size: 56, color: C.gold, align: 'center', bold: true, layer: lobby });
  game.text('立直 · 一发 · 里宝牌 · 东风局', { x: contentBox().cx, y: 168, size: 18, color: C.dim, align: 'center', layer: lobby });
  game.text('等待中的房间（点击加入）', { x: contentBox().cx, y: 246, size: 16, color: C.dim, align: 'center', layer: lobby });
  const btnY = isPortraitUI ? [H - 380, H - 300, H - 210] : [556, 556, 556];
  const bx = null; // 按钮使用中心坐标，竖屏保持居中。
  game.button('返回大厅', { x: bx ?? contentBox().cx - 330, y: btnY[0], width: 240, height: 54, color: C.btnDark, size: 18, layer: lobby }, () => { location.href = '/'; });
  game.button('刷新列表', { x: bx ?? contentBox().cx, y: btnY[1], width: 240, height: 54, color: C.btnDark, size: 18, layer: lobby }, () => send({ t: 'list' }));
  game.button('创建房间', { x: bx ?? contentBox().cx + 330, y: btnY[2], width: 240, height: 60, color: C.btn, size: 22, layer: lobby }, () => send({ t: 'create', name: myNick() }));
  game.text('好友可通过房间号或链接加入', { x: contentBox().cx, y: isPortraitUI ? H - 130 : 648, size: 14, color: C.dim, align: 'center', layer: lobby });
  ui.lobby = lobby;

  // 等待房
  const wait = game.sprite(() => {}, game.ui);
  wait.visible = false;
  game.text('房间已创建', { x: contentBox().cx, y: 96, size: 26, color: C.dim, align: 'center', layer: wait });
  ui.waitCode = game.text('#0000', { x: contentBox().cx, y: 140, size: 68, color: C.gold, align: 'center', bold: true, layer: wait });
  game.button('复制邀请链接', { x: contentBox().cx, y: isPortraitUI ? 250 : 246, width: 220, height: 48, color: C.btnDark, size: 16, layer: wait }, () => {
    const link = `${location.origin}/riichi/?room=${roomInfo?.id || ''}`;
    navigator.clipboard?.writeText(link).then(() => game.toast('链接已复制，发给好友即可加入')).catch(() => game.toast(link));
  });
  ui.waitAddAI = game.button('＋ 添加电脑', { x: isPortraitUI ? contentBox().cx : contentBox().cx - 160, y: isPortraitUI ? H - 350 : 510, width: 260, height: 58, color: C.btnDark, size: 18, layer: wait }, () => send({ t: 'addAI' }));
  ui.waitStart = game.button('开始游戏', { x: isPortraitUI ? contentBox().cx : contentBox().cx + 160, y: isPortraitUI ? H - 270 : 510, width: 260, height: 58, color: C.btn, size: 20, layer: wait }, () => send({ t: 'start' }));
  game.button('退出房间', { x: contentBox().cx, y: isPortraitUI ? H - 140 : 600, width: 200, height: 48, color: C.danger, size: 16, layer: wait }, () => leaveRoom());
  ui.waitMsg = game.text('', { x: contentBox().cx, y: isPortraitUI ? H - 220 : 570, size: 15, color: C.dim, align: 'center', layer: wait });
  ui.wait = wait;

  // 牌桌
  const table = game.sprite(() => {}, game.ui);
  table.visible = false;
  const bg = game.sprite(g => {
    g.beginFill(C.felt).drawRoundRect(contentBox().l, 0, contentBox().w - 20, H - 16, 22).endFill();
    g.lineStyle(3, C.feltLine).drawRoundRect(contentBox().l + 8, 8, contentBox().w - 36, H - 32, 18);
    g.lineStyle(1, 0x1a5040, 0.7).drawCircle(contentBox().cx - 10, H * 0.46, Math.min(W, H) * 0.3);
    g.lineStyle();
  }, table);
  bg.x = 10; bg.y = 8;

  ui.roomText = game.text('', { x: contentBox().l + 18, y: 18, size: 15, color: C.gold, align: 'left', layer: table });
  ui.wallText = game.text('', { x: contentBox().l + 18, y: 42, size: 13, color: C.dim, align: 'left', layer: table });
  ui.stickText = game.text('', { x: contentBox().l + 18, y: 64, size: 13, color: C.gold, align: 'left', layer: table });
  ui.eventText = game.text('', { x: contentBox().cx, y: isPortraitUI ? H - 570 : 16, size: 14, color: C.gold, align: 'center', layer: table });

  game.button('大厅', { x: contentBox().r - 150, y: 34, width: 76, height: 42, color: C.btnDark, size: 14, layer: table }, async () => {
    if (await game.confirm('离开对局并返回游戏大厅？', { yes: '返回大厅', no: '继续游戏' })) location.href = '/';
  });
  game.button('退出', { x: contentBox().r - 66, y: 34, width: 76, height: 42, color: C.danger, size: 14, layer: table }, async () => {
    if (await game.confirm('离开牌桌并返回大厅？', { yes: '离开', no: '继续游戏' })) leaveRoom();
  });
  ui.btnTrusteeOff = game.button('托管', { x: contentBox().r - 234, y: 34, width: 76, height: 42, color: C.btnDark, size: 14, layer: table }, () => send({ t: 'trustee', on: true }));
  ui.btnTrusteeOn = game.button('取消托管', { x: contentBox().r - 234, y: 34, width: 96, height: 38, color: C.danger, size: 13, layer: table }, () => send({ t: 'trustee', on: false }));

  ui.pName = [];
  ui.pScore = [];
  const topY = isPortraitUI ? 70 : 44;
  const sideY = isPortraitUI ? 190 : 152;
  const pos = [
    [contentBox().r - 12, sideY, 'right'],
    [contentBox().cx, topY, 'center'],
    [contentBox().l + 12, sideY, 'left'],
  ];
  for (const [px, py, al] of pos) {
    ui.pName.push(game.text('', { x: px, y: py, size: 16, color: C.white, align: al, layer: table }));
    ui.pScore.push(game.text('', { x: px, y: py + 22, size: 13, color: C.dim, align: al, layer: table }));
  }
  ui.myInfo = game.text('', { x: contentBox().l + 18, y: 86, size: 13, color: C.gold, align: 'left', layer: table });
  ui.hint = game.text('', { x: contentBox().cx, y: isPortraitUI ? H - 420 : H - 215, size: 15, color: C.gold, align: 'center', layer: table });
  ui.table = table;
}

function rmSprites(list) {
  for (const s of list) {
    if (Array.isArray(s)) rmSprites(s);
    else if (s && !s.isDisposed) game.remove(s);
  }
  list.length = 0;
}

function rebuildUI() {
  const cur = screen;
  clearOver();
  for (const key of ['lobby', 'wait', 'table']) {
    if (ui[key]) { game.remove(ui[key]); ui[key] = null; }
  }
  for (const k of Object.keys(dyn)) {
    if (Array.isArray(dyn[k])) rmSprites(dyn[k]);
  }
  ui = {};
  buildUI();
  if (screen === 'lobby') renderLobby();
  else if (screen === 'wait' && roomInfo) renderWait();
  else if (screen === 'table' && snap) renderSnap(snap);
  showScreen(cur);
}

function showScreen(name) {
  screen = name;
  if (ui.lobby) ui.lobby.visible = name === 'lobby';
  if (ui.wait) ui.wait.visible = name === 'wait';
  if (ui.table) ui.table.visible = name === 'table';
  if (name !== 'table') overShown = false;
}

function leaveRoom() {
  leaveIntent = true;
  send({ t: 'leave' });
  roomInfo = null;
  snap = null;
  selectedTile = null;
  riichiIntent = false;
  clearOver();
  showScreen('lobby');
  send({ t: 'list' });
  setTimeout(() => { leaveIntent = false; }, 1000);
}

function clearOver() {
  if (dyn.overRoot) { game.remove(dyn.overRoot); dyn.overRoot = null; }
  if (dyn.overKids.length) {
    for (const c of dyn.overKids) if (!c.isDisposed) game.remove(c);
    dyn.overKids.length = 0;
  }
  overShown = false;
}

// ---------- 大厅/等待 ----------
function renderLobby() {
  clearAll(dyn.lobbyRooms);
  if (!roomsList.length) {
    dyn.lobbyRooms.push(game.text('暂无等待中的房间，创建一个吧', { x: contentBox().cx, y: 400, size: 18, color: C.dim, align: 'center', layer: ui.lobby }));
    return;
  }
  roomsList.slice(0, 5).forEach((r, i) => {
    dyn.lobbyRooms.push(game.button(`#${r.id}　房主: ${r.host}　${r.count}/4人`,
      { x: contentBox().cx, y: 300 + i * 62, width: 470, height: 52, color: C.btnDark, size: 16, layer: ui.lobby },
      () => send({ t: 'join', room: r.id, name: myNick() })));
  });
}

function renderWait() {
  if (!roomInfo) return;
  ui.waitCode.text = '#' + roomInfo.id;
  const isHost = roomInfo.host === mySeat;
  ui.waitAddAI.visible = isHost && roomInfo.players.length < 4;
  ui.waitStart.visible = isHost;
  ui.waitMsg.visible = isHost;
  ui.waitMsg.text = roomInfo.players.length >= 2 ? '点击「开始游戏」开局（不满 4 人自动补电脑）' : '等待其他玩家加入，或添加电脑…';
  clearAll(dyn.waitSlots);
  const gap = isPortraitUI ? 10 : 22;
  const margin = isPortraitUI ? 16 : 70;
  const slotW = Math.min(200, (contentBox().w - margin * 2 - gap * 3) / 4);
  const totalW = slotW * 4 + gap * 3;
  const y = isPortraitUI ? 340 : 330;
  for (let i = 0; i < 4; i++) {
    const p = roomInfo.players[i];
    const filled = !!p;
    const x = contentBox().l + (contentBox().w - totalW) / 2 + i * (slotW + gap);
    dyn.waitSlots.push(panelBox(x, y, slotW, 88, filled ? C.panel : 0x0d2817, 1, 12, ui.wait));
    const label = filled ? (p.isAI ? '🤖 ' : '') + p.name + (p.online ? '' : ' (离开)') : '空位';
    dyn.waitSlots.push(game.text(label, { x: x + slotW / 2, y: y + 44, size: isPortraitUI ? 14 : 17, color: filled ? C.white : 0x55705f, align: 'center', baseline: 'middle', layer: ui.wait }));
    if (i === roomInfo.host && filled) {
      dyn.waitSlots.push(game.text('👑', { x: x + 18, y: y + 44, size: 17, align: 'center', baseline: 'middle', layer: ui.wait }));
    }
  }
}

// ---------- 对局 ----------
function seatRel(seat) { return (seat - mySeat + 4) % 4; }

function renderSnap(s) {
  snap = s;
  mySeat = s.you;
  showScreen('table');
  if (s.version !== lastSnapVersion) {
    selectedTile = null;
    lastSnapVersion = s.version;
  }
  if (s.over) {
    renderTable(s);
    renderOver(s.result);
    return;
  }
  renderTable(s);
}

function renderTable(s) {
  const last = s.log[s.log.length - 1] || '';
  ui.eventText.text = last;
  ui.roomText.text = `房间 #${roomInfo?.id || ''}　东风局`;
  ui.wallText.text = `余牌 ${s.wall} 张`;
  ui.stickText.text = s.sticks ? `立直棒 ×${s.sticks}` : '';

  const topSeat = (mySeat + 2) % 4;
  const leftSeat = (mySeat + 3) % 4;
  const rightSeat = (mySeat + 1) % 4;
  const relIdx = { 1: 0, 2: 1, 3: 2 };
  for (let seat = 0; seat < 4; seat++) {
    if (seat === mySeat) continue;
    const k = relIdx[seatRel(seat)];
    const name = (seat === s.turn ? '▶ ' : '') + s.names[seat] + (s.isAI[seat] ? ' 🤖' : '') + (seat === s.dealer ? ' 庄' : '') +
      (s.riichi[seat] ? ' 立直' : '') + ((s.melds[seat] || []).length ? ` 副露${s.melds[seat].length}` : '') +
      (s.trustee[seat] ? ' 托管' : '');
    ui.pName[k].text = name;
    ui.pScore[k].text = `${s.scores[seat]}点`;
  }
  ui.myInfo.text = `你 ${s.scores[mySeat]}点${s.riichi[mySeat] ? '　立直' : ''}`;
  ui.btnTrusteeOn.visible = !!s.trustee[mySeat];
  ui.btnTrusteeOff.visible = !s.trustee[mySeat];

  // 牌背
  const backW = isPortraitUI ? 15 : 17;
  const backH = isPortraitUI ? 21 : 23;
  for (const [arrIdx, seat] of [[1, topSeat], [2, leftSeat], [0, rightSeat]]) {
    clearAll(dyn.backs[arrIdx]);
    const n = s.handCounts[seat];
    for (let i = 0; i < n; i++) {
      const b = makeTile(null, backW, backH, { back: true });
      if (arrIdx === 1) {
        b.x = contentBox().cx - (n * (backW + 2)) / 2 + i * (backW + 2);
        b.y = isPortraitUI ? 118 : 92;
      } else if (arrIdx === 2) {
        b.x = contentBox().l + 12;
        b.y = (isPortraitUI ? 240 : 200) + i * (backH + 2);
      } else {
        b.x = contentBox().r - 12 - backW;
        b.y = (isPortraitUI ? 240 : 200) + i * (backH + 2);
      }
      dyn.backs[arrIdx].push(b);
    }
  }

  // 牌河
  clearAll(dyn.poolTiles);
  const pool = s.pool || [];
  const cols = isPortraitUI ? 10 : 16;
  const maxW = contentBox().w - (isPortraitUI ? 150 : 330);
  const tw = Math.max(22, Math.min(34, Math.floor(maxW / cols) - 4));
  const th = Math.round(tw * 1.34);
  const gapX = tw + 4;
  const gapY = th + 4;
  const startY = isPortraitUI ? 230 : 158;
  const rows = Math.ceil(pool.length / cols);
  pool.forEach((d, i) => {
    const row = Math.floor(i / cols), col = i % cols;
    const rowN = Math.min(cols, pool.length - row * cols);
    const t = makeTile(d.tile, tw, th, { owner: d.seat, riichi: d.riichi });
    t.x = contentBox().cx - (rowN * gapX - 4) / 2 + col * gapX;
    t.y = startY + row * gapY;
    if (i === pool.length - 1) {
      const ring = game.sprite(g => {
        g.lineStyle(2.5, 0xffd36e, 1).drawRoundRect(-2, -2, tw + 4, th + 4, tw * 0.14);
        g.lineStyle();
      }, game.ui);
      ring.x = t.x; ring.y = t.y;
      dyn.poolTiles.push(ring);
    }
    dyn.poolTiles.push(t);
  });

  // 宝牌指示牌
  const dora = s.dora || [];
  const doraY = isPortraitUI ? 152 : 100;
  dora.forEach((d, i) => {
    const t = makeTile(d, 30, 40);
    t.x = contentBox().r - (isPortraitUI ? 52 : 90) - i * 36;
    t.y = doraY;
    dyn.poolTiles.push(t);
    dyn.poolTiles.push(game.text(i === 0 ? '宝' : '杠', {
      x: t.x + 2, y: doraY - 13, size: 11, color: C.gold, align: 'left', layer: game.ui,
    }));
  });

  // 副露
  const meldY = isPortraitUI ? H - 286 - bottomInset() : H - 188;
  const ms = s.melds;
  const mw = isPortraitUI ? 36 : 40;
  const mh = Math.round(mw * 1.34);
  for (let seat = 0; seat < 4; seat++) {
    clearAll(dyn.melds[seat]);
    const list = ms[seat] || [];
    if (!list.length) continue;
    if (seat !== mySeat) continue;
    let x = contentBox().l + 18;
    const y = meldY;
    for (const m of list) {
      const tiles = m.type === 'chi'
        ? [m.tile, nextTile(m.tile), nextTile(nextTile(m.tile))]
        : m.type === 'kan' ? [m.tile, m.tile, m.tile, m.tile] : [m.tile, m.tile, m.tile];
      const scale = seat === mySeat ? 1 : 0.72;
      const w = Math.round(mw * scale), h = Math.round(mh * scale);
      tiles.forEach((tt, k) => {
        const t = makeTile(tt, w, h);
        t.x = x + k * (w + 2);
        t.y = y;
        dyn.melds[seat].push(t);
      });
      x += tiles.length * (w + 2) + 8;
    }
  }

  // 手牌
  clearAll(dyn.handTiles);
  const twoRows = isPortraitUI;
  const n = s.hand.length;
  const perRow = twoRows ? Math.ceil(n / 2) : n;
  const handMaxW = contentBox().w - (twoRows ? 70 : 150);
  let hw = twoRows ? 58 : 66;
  let hh = Math.round(hw * 1.36);
  if (perRow * (hw + 6) - 6 > handMaxW) {
    hw = Math.floor((handMaxW - 6 * (perRow - 1)) / perRow);
    hh = Math.round(hw * 1.36);
  }
  const rowGap = 8;
  const handY = isPortraitUI ? H - 196 - bottomInset() : H - 102;
  s.hand.forEach((t, i) => {
    const row = twoRows ? Math.floor(i / perRow) : 0;
    const idxInRow = twoRows ? i % perRow : i;
    const rowN = twoRows ? Math.min(perRow, n - row * perRow) : n;
    const hasDrawn = !!s.drawn && i === n - 1;
    const rowW = rowN * (hw + 6) - 6 + (s.drawn && (n - 1) >= row * perRow ? 10 : 0);
    const tile = makeTile(t, hw, hh);
    const isSel = selectedTile === i;
    const isRiichiTile = riichiIntent && (s.yourOptions?.riichiTiles || []).includes(t);
    tile.x = contentBox().cx - rowW / 2 + idxInRow * (hw + 6) + (hasDrawn ? 10 : 0);
    tile.y = handY + row * (hh + rowGap) - (isSel ? 16 : 0);
    if (isRiichiTile) {
      const ring = game.sprite(g => {
        g.lineStyle(3, 0xffb74d, 1).drawRoundRect(0, 0, hw, hh, hw * 0.12);
        g.lineStyle();
      }, game.ui);
      ring.x = tile.x; ring.y = tile.y;
      dyn.handTiles.push(ring);
    }
    game.onTap(tile, () => {
      if (selectedTile === i) {
        sendDiscard(t, s);
      } else {
        selectedTile = i;
        if (riichiIntent && !(s.yourOptions?.riichiTiles || []).includes(t)) {
          game.toast('这张牌打出后无法听牌');
          selectedTile = null;
          return;
        }
        renderTable(s);
      }
    });
    dyn.handTiles.push(tile);
  });

  renderActions(s);
}

function nextTile(t) {
  if (!t || t[0] === 'z') return t;
  const n = +t[1];
  return n >= 9 ? null : t[0] + (n + 1);
}

function sendDiscard(tile, s) {
  send({ t: 'discard', tile, riichi: riichiIntent });
  riichiIntent = false;
  selectedTile = null;
}

function renderActions(s) {
  clearAll(dyn.actionBtns);
  const o = s.yourOptions;
  riichiIntent = riichiIntent && !!o && o.kind === 'turn' && o.riichi;
  if (!o) {
    ui.hint.text = '';
    return;
  }
  const btns = [];
  if (o.kind === 'turn') {
    ui.hint.text = `轮到你出牌（${tileName(o.tile)}）`;
    if (o.tsumo) btns.push(['自摸', 0xc0392b, () => send({ t: 'turnact', a: 'tsumo' })]);
    if (o.riichi) btns.push([riichiIntent ? '立直中…' : '立直', riichiIntent ? 0xff9800 : C.btnDark, () => { riichiIntent = !riichiIntent; selectedTile = null; renderTable(s); }]);
    for (const t of (o.ankan || [])) btns.push(['暗杠 ' + tileName(t), C.btnDark, () => send({ t: 'turnact', a: 'ankan', tile: t })]);
    for (const t of (o.kakan || [])) btns.push(['加杠 ' + tileName(t), C.btnDark, () => send({ t: 'turnact', a: 'kakan', tile: t })]);
  } else if (o.kind === 'discard') {
    ui.hint.text = '请打出一张牌';
  } else if (o.kind === 'respond') {
    ui.hint.text = `${s.names[o.from]} 打出 ${tileName(o.tile)}`;
    if (o.ron) btns.push(['荣和', 0xc0392b, () => send({ t: 'respond', a: 'ron', rid: o.rid })]);
    if (o.kan) btns.push(['杠', C.btnDark, () => send({ t: 'respond', a: 'kan', rid: o.rid })]);
    if (o.pon) btns.push(['碰', C.btnDark, () => send({ t: 'respond', a: 'pon', rid: o.rid })]);
    for (const c of (o.chi || [])) btns.push(['吃 ' + c.map(tileName).join(''), C.btnDark, () => send({ t: 'respond', a: 'chi', tiles: c, rid: o.rid })]);
    btns.push(['过', 0x4c5b53, () => send({ t: 'respond', a: 'pass', rid: o.rid })]);
  }

  const bw = isPortraitUI ? 108 : 118;
  const bh = 44;
  const gap = 10;
  const perRow = Math.max(1, Math.floor((contentBox().w - 40 + gap) / (bw + gap)));
  const rows = Math.ceil(btns.length / perRow);
  const baseY = isPortraitUI ? H - 350 - bottomInset() : H - 258;
  const topRowY = baseY - (rows - 1) * (bh + gap);
  ui.hint.y = topRowY - bh / 2 - 26;
  btns.forEach(([label, color, cb], i) => {
    const row = Math.floor(i / perRow);
    const rowN = Math.min(perRow, btns.length - row * perRow);
    const total = rowN * (bw + gap) - gap;
    const x = contentBox().cx - total / 2 + (i % perRow) * (bw + gap) + bw / 2;
    const y = baseY - (rows - 1 - row) * (bh + gap);
    dyn.actionBtns.push(game.button(label, { x, y, width: bw, height: bh, color, size: 15 }, cb));
  });
  if (riichiIntent) ui.hint.text = '立直：请选择一张能保持听牌的牌打出';
}

// ---------- 结算 ----------
function renderOver(result) {
  if (!result || overShown) return;
  overShown = true;
  clearOver();
  overShown = true;
  const root = game.sprite(() => {}, game.ui);
  dyn.overRoot = root;
  const shade = game.sprite(g => { g.beginFill(0x000000, 0.6).drawRect(0, 0, W, H).endFill(); }, root);
  shade.x = 0; shade.y = 0;
  const pw = isPortraitUI ? contentBox().w - 40 : 640;
  const ph = 470;
  const px = contentBox().cx - pw / 2;
  const py = isPortraitUI ? 220 : 100;
  const p = panelBox(px, py, pw, ph, C.panel, 0.98, 16);
  root.addChild(p);
  dyn.overKids.push(game.text(result.type === 'draw' ? '流局' : '和了', {
    x: contentBox().cx, y: py + 26, size: 28, color: C.gold, align: 'center', layer: root,
  }));
  const rowY = py + 82;
  result.detail.forEach((d, i) => {
    const y = rowY + i * 78;
    const win = d.hu;
    dyn.overKids.push(game.text(
      `${d.name}${d.isAI ? ' 🤖' : ''}${i === result.winner ? ' 🏆' : ''}`,
      { x: px + 18, y, size: 17, color: C.white, align: 'left', layer: root }));
    dyn.overKids.push(game.text(
      `${d.score >= 0 ? '+' : ''}${d.score}`,
      { x: px + pw - 18, y, size: 18, color: d.score >= 0 ? 0x9fe6a0 : 0xf0a0a0, align: 'right', layer: root }));
    if (win) {
      const tags = (win.yaku || []).map(y2 => `${y2.name}${y2.han ? y2.han : ''}`).join('  ');
      dyn.overKids.push(game.text(`${win.zimo ? '自摸' : '荣和'} ${tileName(win.tile)}　${tags}`.slice(0, isPortraitUI ? 32 : 48), { x: px + 18, y: y + 22, size: 12, color: C.gold, align: 'left', layer: root }));
      dyn.overKids.push(game.text(
        `${win.han}番${win.fu ? ' ' + win.fu + '符' : ''}${win.limit ? ' · ' + win.limit : ''}　${win.points}点${d.coin != null ? '　金币' + (d.coin >= 0 ? '+' : '') + d.coin : ''}`,
        { x: px + 18, y: y + 42, size: 13, color: C.dim, align: 'left', layer: root }));
    } else {
      dyn.overKids.push(game.text(d.tenpai ? '听牌' : '未听', { x: px + 18, y: y + 24, size: 13, color: C.dim, align: 'left', layer: root }));
    }
  });
  const isHost = roomInfo && roomInfo.host === mySeat;
  if (isHost) {
    dyn.overKids.push(game.button('再来一局', { x: contentBox().cx - 120, y: py + ph - 66, width: 200, height: 52, color: C.btn, size: 18, layer: root }, () => send({ t: 'restart' })));
  } else {
    dyn.overKids.push(game.text('等待房主开始下一局…', { x: contentBox().cx, y: py + ph - 104, size: 14, color: C.dim, align: 'center', layer: root }));
  }
  dyn.overKids.push(game.button('返回大厅', { x: contentBox().cx + 110, y: py + ph - 66, width: 170, height: 52, color: C.danger, size: 15, layer: root }, () => leaveRoom()));
}

// ---------- 网络 ----------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const base = location.pathname.replace(/\/[^/]*$/, '/');
  ws = new WebSocket(`${proto}://${location.host}${base}ws`);
  ws.onopen = () => {
    if (DEMO && screen === 'lobby') send({ t: 'create', name: myNick() });
    const room = new URLSearchParams(location.search).get('room');
    if (room && screen === 'lobby') send({ t: 'join', room, name: myNick() });
    else send({ t: 'list' });
  };
  ws.onmessage = e => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    route(m);
  };
  ws.onclose = () => {
    if (leaveIntent) return;
    game.toast('连接断开，正在重连…');
    game.after(2, () => connect());
  };
}

function route(m) {
  switch (m.t) {
    case 'rooms':
      roomsList = m.rooms || [];
      if (screen === 'lobby') renderLobby();
      break;
    case 'joined':
      mySeat = m.seat;
      showScreen('wait');
      if (DEMO) {
        send({ t: 'addAI' });
        send({ t: 'addAI' });
        send({ t: 'addAI' });
        setTimeout(() => send({ t: 'start' }), 250);
      }
      break;
    case 'room':
      roomInfo = m;
      if (screen === 'wait') renderWait();
      break;
    case 'game':
      if (typeof m.version === 'number') {
        if (m.version <= lastSnapVersion && !m.over) break;
        lastSnapVersion = m.version;
      }
      if (!m.over) clearOver();
      renderSnap(m);
      break;
    case 'over':
      lastSnapVersion = -1;
      if (snap) {
        snap.over = true;
        snap.result = snap.result || { type: m.type, winner: m.winner, detail: m.detail };
        renderOver(snap.result);
      }
      break;
    case 'msg':
      game.toast(m.text);
      break;
    case 'left':
      break;
  }
}

// ---------- 启动 ----------
const DEMO = new URLSearchParams(location.search).has('demo');
const PHONE = (window.matchMedia && matchMedia('(pointer: coarse)').matches && window.innerWidth <= 900) || /[?&]phone=1/.test(location.search);
await play({
  width: 1280, height: 720,
  portrait: PHONE ? { width: 540, height: 960 } : { width: 720, height: 1280 },
  background: C.bg,
  fit: 'fixedNarrow',
  setup(g) {
    game = g;
    game.sfx.define('pop', { wave: 'sine', from: 520, to: 320, seconds: 0.08 });
    game.sfx.define('peng', [{ wave: 'square', from: 440, seconds: 0.07 }, { wave: 'square', from: 660, seconds: 0.1, volume: 0.7 }]);
    game.sfx.define('hu', [
      { wave: 'sine', from: 660, seconds: 0.12 },
      { wave: 'sine', from: 880, seconds: 0.12 },
      { wave: 'sine', from: 1320, seconds: 0.5, volume: 0.5 },
    ]);
    isPortraitUI = game.orientation === 'portrait';
    W = game.screen.width;
    H = game.screen.height;
    buildUI();
    showScreen('lobby');
    connect();
    window.__riichi = { send, state: () => ({ screen, snap, roomInfo, mySeat, selectedTile, riichiIntent }), layout: () => ({ W, H, portrait: isPortraitUI }) };
  },
  update() {
    const po = game.orientation === 'portrait';
    const w = game.screen.width, h = game.screen.height;
    if (po === isPortraitUI && w === W && h === H) return;
    isPortraitUI = po;
    W = w; H = h;
    rebuildUI();
  },
});
