// 台湾麻将客户端 改造为美国麻将
const { play } = Egret;

let W = 1280, H = 720;
function contentBox() {
  const sf = game && game.safe;
  const l = sf ? sf.x : 0;
  const r = sf ? sf.x + sf.width : W;
  return { l, r, cx: (l + r) / 2, w: r - l };
}
let isPortraitUI = false; // 竖屏布局标志（update 里检测方向并重建 UI）
const C = {
  bg: 0x0a2a12,
  felt: 0x17572b,
  feltLine: 0x1e6b36,
  gold: 0xffd97a,
  dim: 0x9fb8a8,
  white: 0xffffff,
  btn: 0x2e7d46,
  btnDanger: 0xa8433c,
  btnDark: 0x245c34,
  panel: 0x10331d,
};

const NUM_CHARS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_NAMES = { w: '万', p: '筒', s: '条' };
const HONOR_CHARS = { z1: '東', z2: '南', z3: '西', z4: '北', z5: '中', z6: '發', z7: '白' };
const HONOR_COLORS = { z1: 0x274a9e, z2: 0x274a9e, z3: 0x274a9e, z4: 0x274a9e, z5: 0xc62828, z6: 0x1b7a2f, z7: 0x37474f };
const FLOWER_CHARS = { f1: '梅', f2: '兰', f3: '竹', f4: '菊', f5: '春', f6: '夏', f7: '秋', f8: '冬' };
function tileName(t) {
  if (t[0] === 'j') return 'Joker';
  if (t[0] === 'z') return HONOR_CHARS[t];
  if (t[0] === 'f') return FLOWER_CHARS[t];
  return NUM_CHARS[+t[1] - 1] + SUIT_NAMES[t[0]];
}

// 牌型卡（与服务端 mahjong.mjs 保持一致，用于对局内查看）
const CARD = [
  { name: '1· 同花四连', score: 25, desc: '万×4 万×4 中×3 發×3（万须连续）' },
  { name: '2· 分色奇偶', score: 25, desc: '万×4 筒×3 条×4 中×3' },
  { name: '3· 偶数阵', score: 25, desc: '二万×4 四筒×3 六条×4 八万×3' },
  { name: '4· 门清同花偶数', score: 40, desc: '门清：筒×4 筒×3 筒×4 中×3（全偶数）' },
  { name: '5· 三六九', score: 30, desc: '三万×4 六万×3 九万×4 中×3' },
  { name: '6· 门清同花三六九', score: 45, desc: '门清：条×3 条×4 条×3 中×4（369）' },
  { name: '7· 双五', score: 50, desc: '万×5 筒×5 中×2 發×2（五张需 Joker）' },
  { name: '8· 亲五', score: 55, desc: '五万×5 五筒×5 五条×2 中×2' },
  { name: '9· 风阵', score: 35, desc: '東×4 南×4 西×3 北×3' },
  { name: '10· 龙阵', score: 35, desc: '中×4 發×4 白×3 花×3' },
  { name: '11· 门清同花连号', score: 60, desc: '门清：万×4 万×4 万×3 中×3（连续）' },
  { name: '12· 花龙', score: 55, desc: '花×3 筒×4 筒×4 筒×3（连续）' },
];

// ---------- 全局状态 ----------
let game;
let ws = null;
let screen = 'lobby';
let roomsList = [];
let roomInfo = null;
let snap = null;
let overInfo = null;
let lastSnapVersion = -1;
let mySeat = -1;
let selectedTile = null;
let charSel = []; // 查尔斯顿选中的牌（多选 3 张）
let charStep = -1; // 已处理的换牌步骤，下一步必须重新选牌
let leaveIntent = false;
// 增量渲染签名：手牌/牌背/牌池/副露只在内容变化时重建，
// 避免每条快照全量销毁重建导致慢设备上贴图加载被 dispose 竞态打断（牌面永远挂不上）
let handSig = '';
let backsSig = '';
let poolSig = '';
let meldsSig = '';
function resetRenderSigs() {
  handSig = backsSig = poolSig = meldsSig = '';
}
let dbgMsgCount = 0;
let dbgLastMsg = '';
let dbgClosed = 0;
let dbgLastClick = null;

function myNick() {
  let n = localStorage.getItem('xz_nick');
  if (!n) {
    n = '玩家' + String(Math.floor(1000 + Math.random() * 9000));
    localStorage.setItem('xz_nick', n);
  }
  return n;
}

// ---------- 工具 ----------
function send(msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function clearAll(list) {
  for (const s of list) game.remove(s);
  list.length = 0;
}

function panelBox(x, y, w, h, color, alpha = 1, radius = 12, layer = null) {
  const s = game.sprite(g => {
    g.beginFill(color, alpha).drawRoundRect(0, 0, w, h, radius).endFill();
    g.lineStyle(2, 0x0c2413, 0.9).drawRoundRect(1, 1, w - 2, h - 2, radius);
    g.lineStyle();
  }, layer || game.ui);
  s.x = x; s.y = y;
  return s;
}

// ---------- 牌面 ----------
const DOT_LAYOUTS = {
  1: [[.5, .5]],
  2: [[.5, .3], [.5, .7]],
  3: [[.3, .22], [.7, .22], [.5, .6]],
  4: [[.3, .28], [.7, .28], [.3, .72], [.7, .72]],
  5: [[.3, .28], [.7, .28], [.5, .5], [.3, .72], [.7, .72]],
  6: [[.3, .22], [.7, .22], [.3, .5], [.7, .5], [.3, .78], [.7, .78]],
  7: [[.5, .12], [.28, .34], [.72, .34], [.28, .55], [.72, .55], [.28, .76], [.72, .76]],
  8: [[.3, .16], [.7, .16], [.3, .38], [.7, .38], [.3, .62], [.7, .62], [.3, .84], [.7, .84]],
  9: [[.25, .14], [.5, .14], [.75, .14], [.25, .5], [.5, .5], [.75, .5], [.25, .86], [.5, .86], [.75, .86]],
};

// 牌面图片（来源：mahjongo 美式麻将牌图，已按本游戏编码重命名到 tiles/）
function tileImgUrl(code) {
  if (code[0] === 'j') return 'tiles/joker.png';
  if (code[0] === 'f') return 'tiles/f.png';
  return `tiles/${code}.png`;
}

// 正面牌（原点在左上角）：底框手绘 + 牌面贴图；贴图加载失败时回退为文字牌面
function makeTile(code, w, h, sel = false) {
  const s = game.sprite(g => {
    g.beginFill(0xf6f2e2).drawRoundRect(0, 0, w, h, w * 0.14).endFill();
    if (sel) {
      g.lineStyle(3, 0xffd97a).drawRoundRect(1, 1, w - 2, h - 2, w * 0.14);
      g.lineStyle();
    } else {
      g.lineStyle(Math.max(1, w * 0.02), 0xc9c2a6).drawRoundRect(1, 1, w - 2, h - 2, w * 0.14);
      g.lineStyle();
    }
  }, game.ui);
  game.image(tileImgUrl(code), { layer: s, x: w / 2, y: h / 2, width: w - 6, height: h - 6 })
    .then(node => {
      // 花牌共用玫瑰图，角标区分具体花名（sprite 可能已被下一条快照销毁，需判空）
      if (code[0] === 'f' && !node.isDisposed) {
        game.text(FLOWER_CHARS[code], {
          x: 6, y: 4, size: Math.max(10, Math.round(h * 0.2)),
          color: 0xe65100, align: 'center', bold: true, layer: node,
        });
      }
    })
    .catch(() => {
      // 回退：简单文字牌面（sprite 已被销毁时放弃，避免在死对象上建文字）
      if (s.isDisposed) return;
      const suit = code[0], n = +code[1];
      if (suit === 'j') {
        game.text('JOKER', { x: w / 2, y: h * 0.4, size: Math.max(10, Math.round(w * 0.22)), color: 0x6a3fa0, align: 'center', bold: true, layer: s });
      } else if (suit === 'z') {
        game.text(HONOR_CHARS[code], { x: w / 2, y: h * 0.14, size: Math.round(h * 0.52), color: HONOR_COLORS[code], align: 'center', bold: true, layer: s });
      } else if (suit === 'f') {
        game.text(FLOWER_CHARS[code], { x: w / 2, y: h * 0.14, size: Math.round(h * 0.52), color: 0xe65100, align: 'center', bold: true, layer: s });
      } else {
        game.text(tileName(code), { x: w / 2, y: h * 0.14, size: Math.round(h * 0.4), color: suit === 'p' ? 0x1b7a2f : 0x274a9e, align: 'center', bold: true, layer: s });
      }
    });
  return s;
}

// 背面牌
function makeBack(w, h) {
  const s = game.sprite(g => {
    g.beginFill(0x1d5c8f).drawRoundRect(0, 0, w, h, w * 0.18).endFill();
    g.lineStyle(1, 0x6ea8d8, 0.7).drawRoundRect(w * 0.12, w * 0.12, w - w * 0.24, h - w * 0.24, w * 0.14);
    g.lineStyle();
  }, game.ui);
  game.image('tiles/back.png', { layer: s, x: w / 2, y: h / 2, width: w, height: h }).catch(() => {});
  return s;
}

// ---------- UI 分组 ----------
const dyn = {
  lobbyRooms: [],
  waitSlots: [],
  handTiles: [],
  poolTiles: [],
  melds: [[], [], [], []],
  backs: [[], [], []],
  actionBtns: [],
  overKids: [],
  overRoot: null,
};
let ui = {};
let dyn_waitSlotY = 340;
let lastLogText = null;

function buildUI() {
  // ===== 大厅 =====
  const lobby = game.sprite(() => {}, game.ui);
  lobby.visible = false;
  game.text('美国麻将', { x: contentBox().cx, y: 84, size: 52, color: C.gold, align: 'center', bold: true, layer: lobby });
  game.text('NMJL 牌型卡 · Joker 百搭 · 查尔斯顿换牌', { x: contentBox().cx, y: 152, size: 18, color: C.dim, align: 'center', layer: lobby });
  game.text('大厅房间（点击加入）', { x: contentBox().cx, y: 224, size: 16, color: C.dim, align: 'center', layer: lobby });
  const ly = isPortraitUI ? [H - 420, H - 330, H - 240] : [580, 580, 580];
  const lx = null; // game.button 的 x 是中心坐标；竖屏也由 contentBox().cx 居中。
  game.button('返回大厅', { x: lx ?? 150, y: ly[0], width: 260, height: 56, color: C.btnDark, size: 18, layer: lobby }, () => { location.href = '/'; });
  const refresh = game.button('刷新列表', { x: lx ?? 360, y: ly[1], width: 260, height: 56, color: C.btnDark, size: 18, layer: lobby }, () => send({ t: 'list' }));
  const create = game.button('创建房间', { x: lx ?? 640, y: ly[2], width: 260, height: 62, color: C.btn, size: 22, layer: lobby }, () => send({ t: 'create', name: myNick() }));
  game.text('好友可通过房间号或链接加入', { x: contentBox().cx, y: isPortraitUI ? H - 160 : 668, size: 14, color: C.dim, align: 'center', layer: lobby });
  ui.lobby = lobby;
  dyn.lobbyRefresh = refresh;
  dyn.lobbyCreate = create;

  // ===== 等待房间 =====
  const wait = game.sprite(() => {}, game.ui);
  wait.visible = false;
  game.text('房间已创建', { x: contentBox().cx, y: 84, size: 26, color: C.dim, align: 'center', layer: wait });
  ui.waitCode = game.text('#0000', { x: contentBox().cx, y: 130, size: 72, color: C.gold, align: 'center', bold: true, layer: wait });
  game.button('复制邀请链接', { x: contentBox().cx, y: isPortraitUI ? 250 : 246, width: 220, height: 48, color: C.btnDark, size: 16, layer: wait }, () => {
    const link = `${location.origin}?room=${roomInfo?.id || ''}`;
    navigator.clipboard?.writeText(link).then(() => game.toast('链接已复制，发给好友即可加入')).catch(() => game.toast(link));
  });
  ui.waitAddAI = game.button('＋ 添加电脑玩家', { x: isPortraitUI ? contentBox().cx : contentBox().cx - 150, y: isPortraitUI ? H - 360 : 520, width: 250, height: 60, color: C.btnDark, size: 18, layer: wait }, () => send({ t: 'addAI' }));
  ui.waitStart = game.button('开始游戏', { x: isPortraitUI ? contentBox().cx : contentBox().cx + 190, y: isPortraitUI ? H - 280 : 520, width: 250, height: 60, color: C.btn, size: 20, layer: wait }, () => send({ t: 'start' }));
  game.button('退出房间', { x: contentBox().cx, y: isPortraitUI ? H - 146 : 614, width: 200, height: 48, color: C.btnDanger, size: 16, layer: wait }, () => leaveRoom());
  ui.waitMsg = game.text('', { x: contentBox().cx, y: isPortraitUI ? H - 230 : 578, size: 15, color: C.dim, align: 'center', layer: wait });
  ui.wait = wait;

  // ===== 对局桌面 =====
  const table = game.sprite(() => {}, game.ui);
  table.visible = false;
  const bg = game.sprite(g => {
    g.beginFill(C.felt).drawRoundRect(contentBox().l, 0, contentBox().w - 40, H - 24, 24).endFill();
    g.lineStyle(3, C.feltLine).drawRoundRect(contentBox().l + 8, 8, contentBox().w - 56, H - 40, 20);
    g.lineStyle(1, 0x27703b, 0.6).drawCircle(contentBox().cx - 20, H / 2 - 40, 200);
    g.lineStyle();
  }, table);
  bg.x = 20; bg.y = 12;
  ui.tRoom = game.text('', { x: 34, y: 24, size: 16, color: C.gold, align: 'left', layer: table });
  ui.tWall = game.text('', { x: 34, y: 50, size: 14, color: C.dim, align: 'left', layer: table });
  ui.tEvent = game.text('', { x: contentBox().cx, y: isPortraitUI ? 102 : 16, size: isPortraitUI ? 13 : 15, color: C.gold, align: 'center', layer: table });
  game.button('大厅', { x: contentBox().r - 144, y: 38, width: 76, height: 40, color: C.btnDark, size: 14, layer: table }, async () => {
    if (await game.confirm('离开对局并返回游戏大厅？', { yes: '返回大厅', no: '继续游戏' })) location.href = '/';
  });
  game.button('退出', { x: contentBox().r - 60, y: 38, width: 76, height: 40, color: C.btnDanger, size: 14, layer: table }, async () => {
    if (await game.confirm('离开牌桌并返回大厅？', { yes: '离开', no: '继续游戏' })) leaveRoom();
  });
  // 托管：两个按钮同位置，按状态切换显示
  ui.btnTrusteeOff = game.button('托管', { x: contentBox().r - 312, y: 38, width: 76, height: 40, color: C.btnDark, size: 14, layer: table }, () => send({ t: 'trustee', on: true }));
  ui.btnTrusteeOn = game.button('取消托管', { x: contentBox().r - 312, y: 38, width: 76, height: 40, color: C.btnDanger, size: 14, layer: table }, () => send({ t: 'trustee', on: false }));
  game.button('牌型', { x: contentBox().r - 228, y: 38, width: 76, height: 40, color: C.btnDark, size: 14, layer: table }, () => {
    if (ui.cardLayer) ui.cardLayer.visible = !ui.cardLayer.visible;
  });
  // 牌型卡弹层（常驻，切换显示）
  const cardLayer = game.sprite(() => {}, table);
  cardLayer.visible = false;
  const mask = game.sprite(g => { g.beginFill(0x000000, 0.78).drawRect(0, 0, W, H).endFill(); g.lineStyle(); }, cardLayer);
  mask.x = 0; mask.y = 0;
  game.onTap(mask, () => { cardLayer.visible = false; });
  const panel = game.sprite(g => {
    g.beginFill(0x10331d, 1).drawRoundRect(0, 0, 960, 580, 14).endFill();
    const cw = isPortraitUI ? contentBox().w - 40 : 960, ch = isPortraitUI ? 620 : 580;
    g.lineStyle(2, 0xffd97a, 0.7).drawRoundRect(0, 0, cw, ch, 14);
    g.lineStyle();
  }, cardLayer);
  panel.x = contentBox().l + (contentBox().w - (isPortraitUI ? contentBox().w - 40 : 960)) / 2; panel.y = isPortraitUI ? 80 : 50;
  game.text('美国麻将牌型卡（完成任一行即 Mah Jongg）', { x: contentBox().cx, y: isPortraitUI ? 108 : 74, size: 16, color: C.gold, align: 'center', layer: cardLayer });
  CARD.forEach((line, i) => {
    const y = (isPortraitUI ? 150 : 110) + i * (isPortraitUI ? 44 : 40);
    game.text(`${line.name}　${line.score}分`, { x: isPortraitUI ? 36 : 190, y, size: 15, color: C.gold, layer: cardLayer });
    game.text(line.desc, { x: isPortraitUI ? 36 : 420, y: isPortraitUI ? y + 20 : y, size: isPortraitUI ? 13 : 14, color: C.dim, layer: cardLayer });
  });
  ui.cardLayer = cardLayer;
  // 对手信息（0=右 1=上 2=左）
  ui.pName = [];
  ui.pScore = [];
  const pos = [[contentBox().r - 70, isPortraitUI ? 330 : 214, 'right'], [contentBox().cx, isPortraitUI ? 132 : 38, 'center'], [contentBox().l + 70, isPortraitUI ? 330 : 214, 'left']];
  for (const [px, py, al] of pos) {
    ui.pName.push(game.text('', { x: px, y: py, size: 17, color: C.white, align: al, layer: table }));
    ui.pScore.push(game.text('', { x: px, y: py + (isPortraitUI && al === 'center' ? 21 : 24), size: isPortraitUI && al === 'center' ? 12 : 14, color: C.dim, align: al, layer: table }));
  }
  ui.tHint = game.text('', { x: contentBox().cx, y: isPortraitUI ? H - 226 - bottomInset() : 555, size: 16, color: C.gold, align: 'center', layer: table });
  ui.table = table;
}

// ---------- 方向自适应重建 ----------
function rmSprites(list) {
  for (const s of list) {
    if (Array.isArray(s)) rmSprites(s);
    else if (s && typeof s === 'object' && 'isDisposed' in s && !s.isDisposed) game.remove(s);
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
    else dyn[k] = null;
  }
  dyn.overRoot = null;
  resetRenderSigs(); // 动态层已清空，签名必须复位，否则旋转后手牌不会重建
  ui = {};
  buildUI();
  if (screen === 'lobby') renderLobby();
  else if (screen === 'wait' && roomInfo) renderWait();
  else if (screen === 'table' && snap) renderSnap(snap);
  showScreen(cur);
}

// ---------- 屏幕切换 ----------
function showScreen(name) {
  screen = name;
  ui.lobby.visible = name === 'lobby';
  ui.wait.visible = name === 'wait';
  ui.table.visible = name === 'table';
  if (name !== 'table') overInfo = null;
}

function leaveRoom() {
  leaveIntent = true;
  send({ t: 'leave' });
  roomInfo = null;
  snap = null;
  selectedTile = null;
  charSel = [];
  clearOver();
  overInfo = null;
  showScreen('lobby');
  send({ t: 'list' });
  setTimeout(() => { leaveIntent = false; }, 1000);
}

function clearOver() {
  if (dyn.overRoot) { game.remove(dyn.overRoot); dyn.overRoot = null; }
  if (dyn.overKids.length) {
    for (const c of dyn.overKids) game.remove(c);
    dyn.overKids.length = 0;
  }
}

// ---------- 大厅 ----------
function renderLobby() {
  clearAll(dyn.lobbyRooms);
  if (roomsList.length === 0) {
    const t = game.text('暂无等待中的房间，创建一个吧', { x: contentBox().cx, y: 390, size: 18, color: C.dim, align: 'center', layer: ui.lobby });
    dyn.lobbyRooms.push(t);
    return;
  }
  roomsList.slice(0, 6).forEach((r, i) => {
    const btn = game.button(`#${r.id}　房主: ${r.host}　${r.count}/4人`,
      { x: contentBox().cx, y: 284 + i * 66, width: 460, height: 54, color: C.btnDark, size: 17, layer: ui.lobby },
      () => send({ t: 'join', room: r.id, name: myNick() }));
    dyn.lobbyRooms.push(btn);
  });
}

// ---------- 等待房 ----------
function renderWait() {
  if (!roomInfo) return;
  ui.waitCode.text = '#' + roomInfo.id;
  const isHost = roomInfo.host === mySeat;
  ui.waitAddAI.visible = isHost && roomInfo.players.length < 4;
  ui.waitStart.visible = isHost;
  ui.waitMsg.visible = isHost;
  ui.waitMsg.text = roomInfo.players.length >= 2 ? '点击「开始游戏」开局（不满 4 人自动补电脑）' : '等待其他玩家加入，或添加电脑…';
  clearAll(dyn.waitSlots);
  const slotGap = isPortraitUI ? 12 : 24;
  const slotMargin = isPortraitUI ? 16 : 80;
  const slotW = Math.min(200, (contentBox().w - slotMargin * 2 - slotGap * 3) / 4);
  const slotsW = slotW * 4 + slotGap * 3;
  for (let i = 0; i < 4; i++) {
    const p = roomInfo.players[i];
    const bx = contentBox().l + (contentBox().w - slotsW) / 2 + i * (slotW + slotGap);
    const filled = !!p;
    const b = panelBox(bx, dyn_waitSlotY, slotW, 90, filled ? C.panel : 0x0d2817, 1, 12, ui.wait);
    dyn.waitSlots.push(b);
    const label = filled ? (p.isAI ? '🤖 ' : '') + p.name + (p.online ? '' : ' (离开)') : '空位';
    dyn.waitSlots.push(game.text(label, { x: bx + slotW / 2, y: dyn_waitSlotY + 45, size: isPortraitUI ? 14 : 18, color: filled ? C.white : 0x55705f, align: 'center', baseline: 'middle', layer: ui.wait }));
    if (i === roomInfo.host && filled) {
      dyn.waitSlots.push(game.text('👑', { x: bx + 20, y: dyn_waitSlotY + 45, size: 18, align: 'center', baseline: 'middle', layer: ui.wait }));
    }
  }
}

// ---------- 对局渲染 ----------
function seatRel(seat) {
  return (seat - mySeat + 4) % 4; // 0=我(下) 1=右 2=上 3=左
}

function renderSnap(s) {
  snap = s;
  mySeat = s.you;
  showScreen('table');
  if (s.version !== lastSnapVersion) {
    selectedTile = null;
    lastSnapVersion = s.version;
  }
  if (s.over && overInfo) return;

  const currentCharStep = s.phase === 'charleston' && s.charleston ? s.charleston.step : -1;
  if (currentCharStep !== charStep) {
    charStep = currentCharStep;
    charSel = [];
    handSig = '';
  } else if (s.charleston?.submitted && charSel.length) {
    charSel = [];
    handSig = '';
  }

  const last = s.log[s.log.length - 1] || '';
  if (last !== lastLogText) {
    lastLogText = last;
    ui.tEvent.text = last;
    if (s.sfx) game.sfx.play(s.sfx);
    if (/胡|花猪/.test(last)) game.toast(last, { seconds: 2.2 });
    // 出牌语音报牌
    const dm = last.match(/打出\s*(\S+)/);
    if (dm) speakTile(dm[1]);
  }
  ui.tRoom.text = isPortraitUI ? `#${roomInfo?.id || ''} · 第${s.round}局` : `房间 #${roomInfo?.id || ''}　第 ${s.round} 局`;
  ui.tWall.text = `余牌 ${s.wall} 张`;

  // 三个对手信息
  const relIdx = { 1: 0, 2: 1, 3: 2 };
  for (let seat = 0; seat < 4; seat++) {
    if (seat === mySeat) continue;
    const k = relIdx[seatRel(seat)];
    const hu = s.huList[seat];
    ui.pName[k].text = s.names[seat] + (s.isAI[seat] ? ' 🤖' : '') + (s.trustee?.[seat] ? ' (托管)' : '') + (s.online[seat] ? '' : ' (代打)') + (seat === s.dealer ? ' ⭐庄' : '') + (hu ? ' 🎉胡' : '');
    ui.pScore[k].text = `本局 ${s.scores[seat] >= 0 ? '+' : ''}${s.scores[seat]}　总分 ${s.totals[seat]}`;
  }

  const topSeat = (mySeat + 2) % 4;
  // 托管按钮状态
  const myTrustee = !!s.trustee?.[mySeat];
  if (ui.btnTrusteeOn) ui.btnTrusteeOn.visible = myTrustee;
  if (ui.btnTrusteeOff) ui.btnTrusteeOff.visible = !myTrustee;
  const leftSeat = (mySeat + 3) % 4, rightSeat = (mySeat + 1) % 4;

  // 上方对手牌背（数量变化才重建）
  const backsKey = s.handCounts.join(',');
  if (backsKey !== backsSig) {
    backsSig = backsKey;
    clearAll(dyn.backs[1]);
    const cnt = s.handCounts[topSeat];
    const bw = 26, bh = 36, bgap = 4;
    for (let i = 0; i < cnt; i++) {
      const b = makeBack(bw, bh);
      b.x = contentBox().cx - (cnt * (bw + bgap) - bgap) / 2 + i * (bw + bgap);
      b.y = isPortraitUI ? 190 : 84;
      dyn.backs[1].push(b);
    }
    // 左右对手牌背
    for (const [seat, arrIdx, cx] of [[leftSeat, 2, contentBox().l + 78], [rightSeat, 0, contentBox().r - 78]]) {
      clearAll(dyn.backs[arrIdx]);
      const n = s.handCounts[seat];
      for (let i = 0; i < n; i++) {
        const b = makeBack(22, 30);
        b.x = cx - 11;
        b.y = (isPortraitUI ? 380 : 246) + i * 26;
        dyn.backs[arrIdx].push(b);
      }
    }
  }

  // 手牌（底部，最后渲染避免被左右牌背压住）：牌多时自动缩窄，且避开左右牌背列
  // 手牌/选中/换牌选择任一变化才重建（增量渲染，见 handSig 注释）
  const handKey = s.hand.join(',') + '|' + (selectedTile === null ? '' : selectedTile) + '|' +
    (s.phase === 'charleston' ? charSel.join('.') : '');
  if (handKey !== handSig || !dyn.handTiles.length) {
    handSig = handKey;
    clearAll(dyn.handTiles);
    const GAP = 6;
    const maxW = isPortraitUI ? contentBox().w - 60 : 1000;
    let TW = isPortraitUI ? 56 : 74, TH = isPortraitUI ? 76 : 100;
    const twoRows = isPortraitUI;
    const perRow = twoRows ? Math.ceil(s.hand.length / 2) : s.hand.length;
    if (s.hand.length * (TW + GAP) - GAP > maxW) {
      TW = Math.floor((maxW - GAP * (perRow - 1)) / perRow);
      TH = Math.round(TW * 100 / 74);
    }
    const total = perRow * (TW + GAP) - GAP;
    const x0 = contentBox().cx - total / 2;
    s.hand.forEach((t, i) => {
      const isSel = selectedTile === i;
      const tile = makeTile(t, TW, TH, isSel);
      const row = twoRows ? Math.floor(i / perRow) : 0;
      const rowN = twoRows ? Math.min(perRow, s.hand.length - row * perRow) : s.hand.length;
      const rTotal = rowN * (TW + GAP) - GAP;
      const rx0 = twoRows ? contentBox().cx - rTotal / 2 : x0;
      tile.x = rx0 + (i % perRow) * (TW + GAP);
      tile.y = (isPortraitUI ? H - 200 - bottomInset() + row * (TH + 12) : 600) - (isSel ? 18 : 0);
      game.onTap(tile, () => {
        dbgLastClick = { i, tile: t, phase: snap.phase, sel: selectedTile, opt: snap.yourOptions?.kind || null, ts: Date.now() };
        console.log('[ammj] tile tap:', JSON.stringify(dbgLastClick));
        if (snap.phase === 'charleston') {
          const k = charSel.indexOf(i);
          if (k >= 0) charSel.splice(k, 1);
          else if (t[0] === 'j') game.toast('Joker 不能参与查尔斯顿传牌');
          else if (charSel.length < 3) charSel.push(i);
          else game.toast('最多选择 3 张牌，可再次点击已选牌取消');
          renderSnap(snap);
          return;
        }
        if (selectedTile === i) {
          selectedTile = null;
          send({ t: 'discard', tile: t });
        } else {
          selectedTile = i;
          renderSnap(snap);
        }
      });
      dyn.handTiles.push(tile);
    });
  }

  // 中央牌池（最近 40 张，条数变化才重建）
  const pool = (s.pool || []).slice(-40);
  const poolKey = pool.length + '|' + (s.lastDiscard ? s.lastDiscard.seat + ':' + s.lastDiscard.tile : '');
  if (poolKey !== poolSig) {
    poolSig = poolKey;
    clearAll(dyn.poolTiles);
    const pw = 40, ph = 54, pgx = 46, pgy = 60, cols = 10;
    pool.forEach((d, i) => {
      const row = Math.floor(i / cols), col = i % cols;
      const t = makeTile(d.tile, pw, ph);
      const rowN = Math.min(cols, pool.length - row * cols);
      t.x = contentBox().cx - (rowN * pgx - (pgx - pw)) / 2 + col * pgx;
      t.y = (isPortraitUI ? 430 + (H - 1280) / 2 : 206) + row * pgy;
      dyn.poolTiles.push(t);
    });
    if (s.lastDiscard && pool.length) {
      const d = pool[pool.length - 1];
      const row = Math.floor((pool.length - 1) / cols), col = (pool.length - 1) % cols;
      const rowN = Math.min(cols, pool.length - row * cols);
      const hl = game.sprite(g => {
        g.lineStyle(3, C.gold).drawRoundRect(-2, -2, pw + 4, ph + 4, 6);
        g.lineStyle();
      }, game.ui);
      hl.x = contentBox().cx - (rowN * pgx - (pgx - pw)) / 2 + col * pgx;
      hl.y = (isPortraitUI ? 430 + (H - 1280) / 2 : 206) + row * pgy;
      dyn.poolTiles.push(hl);
    }
  }

  // 副露（渲染在牌池/牌背之上，避免碰杠被上家的牌压住；变化才重建）
  const meldsKey = JSON.stringify(s.melds);
  if (meldsKey !== meldsSig) {
    meldsSig = meldsKey;
    renderMelds(dyn.melds[0], 30, isPortraitUI ? H - 320 - bottomInset() : 478, s.melds[mySeat], false, 0);
    renderMelds(dyn.melds[2], 0, isPortraitUI ? 236 : 126, s.melds[topSeat], true, 0);
    renderMelds(dyn.melds[3], 24, isPortraitUI ? H - 530 - bottomInset() : 150, s.melds[leftSeat], false, 0);
    renderMelds(dyn.melds[1], 0, isPortraitUI ? H - 530 - bottomInset() : 150, s.melds[rightSeat], false, contentBox().r - 24);
  }

  // 操作按钮
  renderActions(s);
}

function renderMelds(arr, x, y, melds, alignCenter, rightX) {
  clearAll(arr);
  if (!melds || !melds.length) return;
  const mw = 42, mh = 56, mg = 3, mgap = 12;
  const widths = melds.map(m => (m.tiles || []).length * (mw + mg) - mg);
  const total = widths.reduce((a, b) => a + b + mgap, 0) - mgap;
  let cx = alignCenter ? contentBox().cx - total / 2 : (rightX ? rightX - total : x);
  melds.forEach((m, mi) => {
    const tiles = m.tiles || [];
    tiles.forEach((t, k) => {
      const tl = makeTile(t, mw, mh);
      tl.x = cx + k * (mw + mg);
      tl.y = y;
      arr.push(tl);
    });
    if (m.an) {
      const tag = game.text('暗杠', { x: cx + (mw + mg) * (tiles.length - 1), y: y + mh + 2, size: 13, color: C.gold, align: 'center', layer: game.ui });
      arr.push(tag);
    }
    cx += widths[mi] + mgap;
  });
}

function renderActions(s) {
  clearAll(dyn.actionBtns);
  if (isPortraitUI) ui.tHint.y = H - 226 - bottomInset();
  const o = s.yourOptions;
  const btns = [];
  const addBtn = (label, color, cb) => btns.push({ label, color, cb });
  // 查尔斯顿换牌阶段（yourOptions 为 null 也要渲染提示与确认按钮，原写法被提前 return 吞掉）
  if (s.phase === 'charleston' && s.charleston) {
    const dirName = { right: '传给下家（右）', across: '传给对家', left: '传给上家（左）' }[s.charleston.dir] || s.charleston.dir;
    if (s.charleston.submitted) {
      ui.tHint.text = `查尔斯顿换牌（第 ${s.charleston.step + 1}/3 步）：等待其他玩家选牌…`;
      ui.tHint.x = contentBox().cx;
    } else {
      ui.tHint.text = `查尔斯顿换牌（第 ${s.charleston.step + 1}/3 步）：${dirName}，选 3 张牌${charSel.length ? `（已选 ${charSel.length}/3）` : ''}`;
      ui.tHint.x = contentBox().cx;
      if (charSel.length === 3) {
        const tiles = charSel.map(i => s.hand[i]);
        addBtn('确认传牌', 0x2e7d46, () => {
          if (!ws || ws.readyState !== 1) {
            game.toast('连接已断开，正在重连，请稍后再试');
            return;
          }
          if (tiles.some(t => t[0] === 'j')) {
            game.toast('Joker 不能参与传牌，请重新选择');
            return;
          }
          send({ t: 'charleston', tiles, step: s.charleston.step });
          // 保留选择直到服务端快照确认 submitted，失败时可直接重试。
        });
      }
    }
  } else if (!o) {
    ui.tHint.text = '';
    ui.tHint.x = contentBox().cx;
  } else if (o.kind === 'respond') {
    ui.tHint.text = `${s.names[o.from]} 打出 ${tileName(o.tile)}`;
    ui.tHint.x = contentBox().cx;
    if (o.hu) addBtn('胡', 0xc0392b, () => send({ t: 'respond', a: 'hu' }));
    if (o.gang) addBtn('杠 ' + tileName(o.tile), 0x2874a6, () => send({ t: 'respond', a: 'gang' }));
    if (o.quint) addBtn('昆 ' + tileName(o.tile), 0x2874a6, () => send({ t: 'respond', a: 'quint' }));
    if (o.peng) addBtn('碰 ' + tileName(o.tile), 0x2874a6, () => send({ t: 'respond', a: 'peng' }));
    addBtn('过', 0x555f58, () => send({ t: 'respond', a: 'pass' }));
  } else if (o.kind === 'turn') {
    ui.tHint.text = '轮到你出牌';
    ui.tHint.x = contentBox().cx;
    if (o.hu) addBtn('Mah Jongg！', 0xc0392b, () => send({ t: 'turnact', a: 'hu' }));
    for (const t of (o.bugang || [])) addBtn('补杠 ' + tileName(t), 0x2874a6, () => send({ t: 'turnact', a: 'bugang', tile: t }));
    for (const t of (o.angang || [])) addBtn('暗杠 ' + tileName(t), 0x2874a6, () => send({ t: 'turnact', a: 'angang', tile: t }));
    if (o.hu || (o.bugang || []).length || (o.angang || []).length) {
      addBtn('过', 0x555f58, () => send({ t: 'turnact', a: 'skip' }));
    }
  } else if (o.kind === 'discard') {
    ui.tHint.text = '轮到你出牌：点选一张牌，再点一次打出';
    ui.tHint.x = contentBox().cx;
  }
  const bw = isPortraitUI ? 120 : 130, bh = 56, gap = isPortraitUI ? 10 : 14;
  const perRow = Math.max(1, Math.floor((contentBox().w - 24 + gap) / (bw + gap)));
  const rows = Math.ceil(btns.length / perRow);
  const baseY = isPortraitUI ? H - 310 - bottomInset() : 545;
  if (isPortraitUI) {
    const normalMeldY = H - 320 - bottomInset();
    const actionTop = baseY - (rows - 1) * (bh + gap) - bh / 2;
    const meldY = btns.length ? actionTop - 96 : normalMeldY;
    const shift = meldY - normalMeldY;
    for (const n of dyn.melds[0]) {
      n.y -= n.__actionShift || 0;
      n.y += shift;
      n.__actionShift = shift;
    }
    if (btns.length) ui.tHint.y = actionTop - 24;
  }
  btns.forEach((b, i) => {
    const row = Math.floor(i / perRow);
    const rowN = Math.min(perRow, btns.length - row * perRow);
    const rowW = rowN * (bw + gap) - gap;
    const x = contentBox().cx - rowW / 2 + (i % perRow) * (bw + gap) + bw / 2;
    const y = baseY - (rows - 1 - row) * (bh + gap);
    const btn = game.button(b.label, {
      x, y, width: bw, height: bh, color: b.color, size: isPortraitUI ? 16 : 18,
    }, b.cb);
    dyn.actionBtns.push(btn);
  });
}

// ---------- 结算 ----------
function renderOver(detail) {
  clearOver();
  overInfo = detail; // 面板清理后设置，结算期间保持非空（守卫 renderSnap）
  const g = game.sprite(() => {}, game.ui);
  dyn.overRoot = g; // 整棵结算面板（遮罩+面板+按钮）统一跟踪，便于清理
  const shade = game.sprite(gr => {
    gr.beginFill(0x000000, 0.55).drawRect(0, 0, W, H).endFill();
  }, g);
  shade.x = 0; shade.y = 0;
  const oy = isPortraitUI ? 250 : 104;
  const pw = isPortraitUI ? contentBox().w - 32 : 580;
  const ph = isPortraitUI ? 486 : 450;
  const px = contentBox().cx - pw / 2;
  const p = panelBox(px, oy, pw, ph, C.panel, 0.98, 16);
  g.addChild(p);
  dyn.overKids.push(game.text('本局结算', { x: contentBox().cx, y: oy + 34, size: 30, color: C.gold, align: 'center', layer: g }));
  detail.forEach((d, i) => {
    const y = oy + (isPortraitUI ? 96 : 104) + i * (isPortraitUI ? 80 : 64);
    const tags = d.hu ? (d.hu.zimo ? '自摸' : '接炮') + ' · ' + (d.hu.tags.join(' ') || '平胡') : (d.huazhu ? '花猪' : '未胡');
    dyn.overKids.push(game.text(
      `${d.name}${d.isAI ? ' 🤖' : ''}`,
      { x: px + 18, y, size: isPortraitUI ? 16 : 18, color: C.white, align: 'left', layer: g }));
    dyn.overKids.push(game.text(
      `本局 ${d.score >= 0 ? '+' : ''}${d.score}`,
      { x: isPortraitUI ? px + pw - 18 : contentBox().cx, y, size: 18, color: d.score >= 0 ? 0x9fe6a0 : 0xf0a0a0, align: isPortraitUI ? 'right' : 'center', layer: g }));
    dyn.overKids.push(game.text(
      `总分 ${d.total}`,
      { x: isPortraitUI ? px + 18 : contentBox().cx + 130, y: isPortraitUI ? y + 25 : y, size: isPortraitUI ? 13 : 18, color: C.dim, align: isPortraitUI ? 'left' : 'center', layer: g }));
    if (d.coin != null) {
      dyn.overKids.push(game.text(
        `金币 ${d.coin >= 0 ? '+' : ''}${d.coin}`,
        { x: isPortraitUI ? px + pw - 18 : contentBox().cx + 200, y: isPortraitUI ? y + 25 : y, size: isPortraitUI ? 13 : 18, color: d.coin >= 0 ? 0xffd97a : 0xf0a0a0, align: isPortraitUI ? 'right' : 'center', layer: g }));
    }
    dyn.overKids.push(game.text(
      tags,
      { x: isPortraitUI ? px + 18 : contentBox().cx + 300, y: isPortraitUI ? y + 48 : y, size: isPortraitUI ? 12 : 14, color: C.gold, align: isPortraitUI ? 'left' : 'right', layer: g }));
  });
  const isHost = roomInfo && roomInfo.host === mySeat;
  const btnY = oy + ph - 58;
  if (isHost) {
    dyn.overKids.push(game.button('再来一局', { x: contentBox().cx - (isPortraitUI ? 105 : 110), y: btnY, width: isPortraitUI ? 170 : 200, height: 56, color: C.btn, size: 18, layer: g }, () => send({ t: 'restart' })));
    dyn.overKids.push(game.button('返回大厅', { x: contentBox().cx + (isPortraitUI ? 95 : 110), y: btnY, width: isPortraitUI ? 150 : 160, height: 56, color: C.btnDanger, size: 16, layer: g }, () => leaveRoom()));
  } else {
    dyn.overKids.push(game.text('等待房主开始下一局…', { x: contentBox().cx, y: oy + ph - 102, size: 15, color: C.dim, align: 'center', layer: g }));
    dyn.overKids.push(game.button('返回大厅', { x: contentBox().cx, y: btnY, width: 200, height: 56, color: C.btnDanger, size: 16, layer: g }, () => leaveRoom()));
  }
}

// ---------- 网络 ----------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const base = location.pathname.replace(/\/[^/]*$/, '/');
  ws = new WebSocket(`${proto}://${location.host}${base}ws`);
  ws.onopen = () => {
    const params = new URLSearchParams(location.search);
    const room = params.get('room');
    if (room && screen === 'lobby') send({ t: 'join', room, name: myNick() });
    else send({ t: 'list' });
  };
  ws.onmessage = e => {
    dbgMsgCount++;
    try { dbgLastMsg = JSON.parse(e.data).t; } catch { dbgLastMsg = 'PARSE_ERR'; }
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    route(m);
  };
  ws.onclose = () => {
    dbgClosed++;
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
      // 新房间新对局：复位快照版本守卫与增量渲染签名
      // （否则上一局/上一房的大版本号会把新对局的所有快照全部丢弃，牌桌永远空白）
      lastSnapVersion = -1;
      selectedTile = null;
      charSel = [];
      charStep = -1;
      lastLogText = null;
      resetRenderSigs();
      showScreen('wait');
      break;
    case 'room':
      roomInfo = m;
      if (screen === 'wait') renderWait();
      break;
    case 'game':
      // 版本守卫：丢弃过期快照，防止旧消息清掉结算面板
      if (typeof m.version === 'number') {
        if (m.version <= lastSnapVersion) break;
        lastSnapVersion = m.version;
      }
      clearOver();
      overInfo = null;
      renderSnap(m);
      break;
    case 'over':
      lastLogText = null;
      lastSnapVersion = -1; // 新一局的快照版本会重新计数
      selectedTile = null;
      charSel = [];
      charStep = -1;
      resetRenderSigs();
      renderOver(m.detail);
      break;
    case 'msg':
      game.toast(m.text);
      break;
    case 'left':
      break;
  }
}

// ---------- 语音报牌 ----------
let zhVoice = null;
function pickVoice() {
  try {
    const vs = speechSynthesis.getVoices();
    zhVoice = vs.find(v => /^zh/i.test(v.lang)) || vs.find(v => /Chinese|中文/i.test(v.name)) || null;
  } catch { /* ignore */ }
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

function speakTile(name) {
  try {
    if (!('speechSynthesis' in window) || !name) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(name);
    u.lang = 'zh-CN';
    if (zhVoice) u.voice = zhVoice;
    u.rate = 1.15;
    u.volume = 0.9;
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

// ---------- 启动 ----------
// 调试钩子：?debug=1 时暴露内部状态供自动化测试
if (new URLSearchParams(location.search).has('debug')) {
  window.__mj = {
    send,
    state: () => ({ screen, roomsList, roomInfo, snap, overInfo, mySeat, selectedTile, charSel,
      actionButtons: dyn.actionBtns.length,
      actionRects: dyn.actionBtns.map(b => ({ x: b.x, y: b.y, w: b.width || 130, h: b.height || 56 })),
      dbg: { msgCount: dbgMsgCount, lastMsg: dbgLastMsg, closed: dbgClosed, wsReady: ws ? ws.readyState : -1, lastClick: dbgLastClick } }),
  };
}

// 自定义提示条：引擎默认 toast 字号按屏高/24 计算，竖屏会过大压住顶栏
let __toastNode = null, __toastTimer = 0;
function showToast(msg, opts) {
  if (!game) return;
  if (__toastNode) {
    clearTimeout(__toastTimer);
    if (!__toastNode.isDisposed) game.remove(__toastNode);
    __toastNode = null;
  }
  const text = String(msg || '');
  const w2 = game.screen.width;
  const w = Math.min(Math.max(120, w2 - 80), Math.max(210, text.length * 15 + 36));
  const node = game.sprite(g => {
    g.beginFill(0x000000, 0.3).drawRoundRect(-w / 2 + 1, -13, w, 38, 19).endFill();
    g.beginFill(0x0b2a22, 0.95).drawRoundRect(-w / 2, -16, w, 38, 19).endFill();
    g.lineStyle(1.2, 0xd9b45f, 0.55).drawRoundRect(-w / 2, -16, w, 38, 19);
    g.lineStyle();
  }, game.ui);
  node.x = w2 / 2;
  node.y = (game.safe ? Math.max(0, game.safe.y) : 0) + 94;
  game.text(text, { x: 0, y: 3, size: 15, color: 0xeaf5ef, align: 'center', baseline: 'middle', layer: node });
  __toastNode = node;
  __toastTimer = setTimeout(() => {
    if (__toastNode !== node) return;
    if (!node.isDisposed) game.remove(node);
    __toastNode = null;
  }, Math.max(0.8, (opts && opts.seconds) || 1.7) * 1000);
}

function bottomInset() {
  return game?.safe ? Math.max(0, H - game.safe.y - game.safe.height) : 0;
}

function syncViewport(force = false) {
  const params = new URLSearchParams(location.search);
  const po = game.orientation === 'portrait' || (params.has('portrait') && window.innerHeight > window.innerWidth);
  const w = game.screen.width, h = game.screen.height;
  if (!force && po === isPortraitUI && w === W && h === H) return;
  isPortraitUI = po;
  W = w;
  H = h;
  if (!force) rebuildUI();
}

const PHONE = (window.matchMedia && matchMedia('(pointer: coarse)').matches && window.innerWidth <= 900) || /[?&]phone=1/.test(location.search);
await play({
  width: 1280, height: 720, portrait: PHONE ? { width: 540, height: 960 } : { width: 720, height: 1280 }, background: C.bg,
  fit: 'fixedNarrow',
  setup(g) {
    game = g;
    game.toast = (msg, opts) => showToast(msg, opts);
    game.sfx.define('pop', { wave: 'sine', from: 520, to: 320, seconds: 0.08 });
    game.sfx.define('peng', [{ wave: 'square', from: 440, seconds: 0.07 }, { wave: 'square', from: 660, seconds: 0.1, volume: 0.7 }]);
    game.sfx.define('gang', { wave: 'noise', from: 900, to: 150, seconds: 0.28 });
    game.sfx.define('hu', [
      { wave: 'sine', from: 660, seconds: 0.12 },
      { wave: 'sine', from: 880, seconds: 0.12 },
      { wave: 'sine', from: 1320, seconds: 0.5, volume: 0.5 },
    ]);
    syncViewport(true);
    buildUI();
    showScreen('lobby');
    if (new URLSearchParams(location.search).has('debug')) window.__game = game;
    connect();
  },
  update() {
    syncViewport();
  },
});
