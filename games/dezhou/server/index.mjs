// 德州扑克联机服务端：好友房 + 电脑补位 + 断线托管/重连
// 仅提供 WebSocket（网关把 /dezhou/ws 转发进来），复用 ../src/rules.js 与 ../src/ai.js
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/rules.js');
require('../src/ai.js');

const DH = globalThis.DH;
const R = DH.Rules;

import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13013);
// DH_FAST=1 时机器人决策与流程延迟大幅加速（用于自动化测试）
const FAST = !!process.env.DH_FAST;
const botDelay = () => FAST ? 0.05 : 0.8 + Math.random() * 0.7;   // 正常 0.8-1.5s
const streetDelay = () => FAST ? 0.15 : 1.0;                       // 街牌停顿
const idleTakeover = () => FAST ? 0.3 : 45;                        // 长时间不动作托管
const autoNextDelay = () => FAST ? 0.3 : 2.5;                      // 单人家自动开下一手
const START_CHIPS = 1000;

const rooms = new Map(); // id -> room
const seatOf = new Map(); // ws -> { room, seat }

function genRoomId() {
  for (;;) {
    const id = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(id)) return id;
  }
}

function makeSeat(name, isBot) {
  return { name, isBot, ws: null, online: false, trustee: false };
}

// 金币结算：真人账户按本手筹码净变动 1:1 上报网关（bot/无 username/零变动剔除）
function settleCoins(game, entries) {
  entries = (entries || []).filter(e => e.user && e.delta);
  if (!entries.length) return;
  console.error('[settle]', JSON.stringify(entries));
  const gw = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  fetch(`${gw}/api/coins/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify({ game, entries }),
  }).catch(() => {});
}

// ---------- 消息发送 ----------
function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}
function toastRoom(room, msg) {
  for (const seat of room.seats) send(seat.ws, { t: 'toast', msg });
}
function broadcastRoom(room) {
  const msg = {
    t: 'room',
    id: room.id,
    host: room.host,
    state: room.match ? room.match.phase : 'wait',
    seats: room.seats.map(s => ({ name: s.name, isBot: s.isBot, online: s.online }))
  };
  for (const seat of room.seats) send(seat.ws, msg);
}
function buildSnap(room, seatIdx) {
  const m = room.match;
  const me = m.players[seatIdx];
  const la = (m.phase === 'bet' && m.toAct === seatIdx) ? R.legalActions(m, seatIdx) : null;
  return {
    t: 'snap',
    seat: seatIdx,
    roomId: room.id,
    names: room.seats.map(s => s.name),
    bots: room.seats.map(s => s.isBot),
    trustee: room.seats.map(s => !!s.trustee),
    phase: m.phase,
    hand: m.hand,
    players: m.players.map(p => ({
      seat: p.seat, name: p.name, chips: p.chips,
      committed: p.committed, roundCommitted: p.roundCommitted,
      folded: p.folded, allIn: p.allIn
    })),
    button: m.button,
    sb: m.sb,
    bb: m.bb,
    board: (m.board || []).slice(),
    pot: m.pot,
    currentBet: m.currentBet || 0,
    toActSeat: m.toAct >= 0 ? m.players[m.toAct].seat : -1,
    myCards: (me && me.cards && me.cards.length) ? me.cards.slice() : null,
    toCall: la ? la.toCall : 0,
    minRaiseTo: la ? la.minRaiseTo : 0,
    maxRaiseTo: la ? la.maxRaiseTo : 0,
    canCheck: la ? la.canCheck : false,
    canRaise: la ? la.canRaise : false,
    reveal: m.reveal || null,
    winners: m.winners || null,
    winnerLine: m.winnerLine || null,
    line: m.line || null
  };
}
function broadcastSnap(room) {
  for (let i = 0; i < 4; i++) {
    const seat = room.seats[i];
    if (!seat.ws) continue;
    send(seat.ws, buildSnap(room, i));
  }
}

// ---------- 对局引擎（直接驱动 Rules 状态机） ----------
function freshSt(sb, bb) {
  return {
    players: [],
    button: Math.floor(Math.random() * 4),
    sb, bb,
    deck: [], board: [], pot: 0,
    currentBet: 0, minRaise: bb,
    toAct: -1, actedSet: {}, phase: 'wait',
    sbIdx: -1, bbIdx: -1,
    hand: 0,
    reveal: null, winners: null, winnerLine: null, line: null,
    gen: 0
  };
}

function startMatch(room) {
  const st = room.match = freshSt(room.sb, room.bb);
  st.players = room.seats.map((s, i) => ({
    seat: i, name: s.name || ('电脑' + (i + 1)), isHuman: !s.isBot,
    chips: START_CHIPS, committed: 0, roundCommitted: 0,
    folded: false, allIn: false, cards: [], revealed: false, ev: null
  }));
  st.gen++;
  startHand(room);
}

function startHand(room) {
  const st = room.match;
  st.gen++;
  st.hand++;
  st.reveal = null;
  st.winners = null;
  st.winnerLine = null;
  st.line = null;
  // 破产（筹码不足大盲）自动重新买入
  for (const p of st.players) {
    if (p.chips < st.bb) {
      p.chips = START_CHIPS;
      toastRoom(room, p.name + ' 重新买入 ' + START_CHIPS);
    }
    p.ev = null;
  }
  R.newHand(st);
  // 发牌后记录筹码基线：重新买入（补到 START_CHIPS）发生在 newHand 之前，不会计入本手盈亏
  st.baseline = st.players.map(p => p.chips);
  broadcastSnap(room);
  scheduleAfterDeal(room);
}

// 发牌后调度：全部 all-in 时一次发完并摊牌，否则进入下注轮
function scheduleAfterDeal(room) {
  const st = room.match;
  if (st.phase === 'runout') {
    after(room, streetDelay(), () => {
      if (!room.match || room.match.phase !== 'runout') return;
      R.runout(room.match);
      broadcastSnap(room);
      scheduleHandEnd(room);
    });
    return;
  }
  if (st.phase === 'bet') scheduleTurn(room);
}

// 手牌结束后广播并等待：仅 1 名在线人类时自动开下一手，否则等房主 next
function scheduleHandEnd(room) {
  // 本手结束（摊牌 / 其余全弃 foldWin / 全员 all-in runout 三条路径都经过此处）：按结算后筹码与发牌后基线的差值上报金币
  const st = room.match;
  if (st && st.baseline) {
    settleCoins('dezhou', st.players.map((p, i) => ({ user: room.seats[i].username, delta: p.chips - st.baseline[i] })));
    st.baseline = null; // 置空防止同一手重复上报
  }
  if (humansOnline(room) <= 1) {
    after(room, autoNextDelay(), () => {
      if (room.match && room.match.phase === 'handEnd') startHand(room);
    });
  }
}

function humansOnline(room) {
  let n = 0;
  for (const s of room.seats) if (!s.isBot && s.online) n++;
  return n;
}

// ---------- 行动 ----------
function applyAction(room, idx, a) {
  const st = room.match;
  const res = R.applyAction(st, idx, a);
  if (!res.ok) return res;
  st.gen++;
  broadcastSnap(room);
  if (res.done) onBettingDone(room);
  else scheduleTurn(room);
  return res;
}

// 下注轮结束：推进街牌 / runout / 摊牌 / 收池
function onBettingDone(room) {
  const st = room.match;
  const evt = R.advanceStreet(st);
  if (evt.event === 'foldWin') st.line = evt.line;
  broadcastSnap(room);
  if (evt.event === 'street') {
    // 街牌停顿后再开下注轮
    after(room, streetDelay(), () => {
      if (!room.match || room.match.phase !== 'bet') return;
      scheduleTurn(room);
    });
  } else if (evt.event === 'runout') {
    after(room, streetDelay(), () => {
      if (!room.match || room.match.phase !== 'runout') return;
      R.runout(room.match);
      broadcastSnap(room);
      scheduleHandEnd(room);
    });
  } else if (evt.event === 'showdown' || evt.event === 'foldWin') {
    scheduleHandEnd(room);
  }
}

// ---------- 行动调度 ----------
function after(room, seconds, fn) {
  const gen = room.match ? room.match.gen : 0;
  const timer = setTimeout(() => {
    if (room.match && room.match.gen !== gen) return;
    fn();
  }, seconds * 1000);
  room.timers.push(timer);
  return timer;
}

function clearTimers(room) {
  for (const t of room.timers) clearTimeout(t);
  room.timers = [];
}

function isBotControlled(room, seat) {
  const s = room.seats[seat];
  return s.isBot || !s.online || !!s.trustee;
}

function scheduleTurn(room) {
  const st = room.match;
  if (!st || st.phase !== 'bet') return;
  const idx = st.toAct;
  if (idx < 0) return;
  const controlled = isBotControlled(room, idx);
  after(room, controlled ? botDelay() : idleTakeover(), () => {
    if (!room.match || room.match.phase !== 'bet') return;
    if (room.match.toAct !== idx) return;
    botAct(room, idx);
  });
}

// 电脑/托管/离线玩家的行动（AI 决策 + 兜底）
function botAct(room, idx) {
  const st = room.match;
  DH.AI.setDifficulty(room.difficulty);
  let a = DH.AI.act(st, idx);
  let res = R.applyAction(st, idx, a);
  if (!res.ok) {
    const la = R.legalActions(st, idx);
    a = la.canCheck ? { t: 'check' } : { t: 'fold' };
    res = R.applyAction(st, idx, a);
  }
  if (!res.ok) return;
  st.gen++;
  broadcastSnap(room);
  if (res.done) onBettingDone(room);
  else scheduleTurn(room);
}

// ---------- 房间管理 ----------
function publicRoomList() {
  const list = [];
  for (const room of rooms.values()) {
    const humans = room.seats.filter(s => !s.isBot).length;
    const filled = room.seats.filter(s => s.name).length;
    list.push({
      id: room.id,
      filled,
      humans,
      state: room.match && room.match.phase !== 'wait' ? room.match.phase : 'wait'
    });
  }
  return list.reverse();
}

function destroyRoom(room) {
  clearTimers(room);
  for (const s of room.seats) {
    if (s.ws) seatOf.delete(s.ws);
    s.ws = null;
  }
  rooms.delete(room.id);
}

function sendRoomList(ws) {
  send(ws, { t: 'rooms', list: publicRoomList() });
}

function handleJoin(ws, msg) {
  const name = String(msg.name || '').trim().slice(0, 12) || '玩家';
  const room = rooms.get(String(msg.room || ''));
  if (!room) { send(ws, { t: 'toast', msg: '房间不存在或已解散' }); sendRoomList(ws); return; }

  // 断线重连：同名字人类座位
  let target = -1;
  for (let i = 0; i < 4; i++) {
    const s = room.seats[i];
    if (!s.isBot && s.name === name && !s.online) { target = i; break; }
  }
  if (target < 0) {
    if (room.seats.some(s => !s.isBot && s.name === name && s.online)) {
      send(ws, { t: 'toast', msg: '房间内已有同名玩家，请换个昵称' });
      sendRoomList(ws);
      return;
    }
    for (let i = 0; i < 4; i++) if (!room.seats[i].name) { target = i; break; }
  }
  if (target < 0) { send(ws, { t: 'toast', msg: '房间已满员' }); sendRoomList(ws); return; }

  const seat = room.seats[target];
  if (seat.ws) seatOf.delete(seat.ws);
  seat.name = name;
  seat.username = ws._user || null; // 挂载登录用户名，断线重连时同座位覆盖更新
  seat.isBot = false;
  seat.ws = ws;
  seat.online = true;
  seatOf.set(ws, { room, seat: target });

  send(ws, { t: 'joined', room: room.id, seat: target });
  broadcastRoom(room);
  if (room.match && room.match.phase !== 'wait') {
    send(ws, buildSnap(room, target));
    reschedule(room);
  }
}

function reschedule(room) {
  const m = room.match;
  if (!m) return;
  if (m.phase === 'bet') scheduleTurn(room);
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ noServer: true });

wss.on('connection', (ws, req) => {
  // 网关在 WS 升级请求注入的登录用户名（x-user），用于金币结算
  ws._user = null;
  try { if (req && req.headers['x-user']) ws._user = decodeURIComponent(String(req.headers['x-user'])) || null; } catch { ws._user = null; }
  sendRoomList(ws);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const ref = seatOf.get(ws);

    switch (msg.t) {
      case 'list': sendRoomList(ws); return;
      case 'rename': {
        if (msg.name) send(ws, { t: 'toast', msg: '昵称在进入房间前修改' });
        return;
      }
      case 'create': {
        if (ref) { send(ws, { t: 'toast', msg: '你已在房间中' }); return; }
        const room = {
          id: genRoomId(),
          difficulty: 1,
          sb: 25,
          bb: 50,
          seats: [null, null, null, null].map(() => makeSeat('', false)),
          host: 0,
          match: null,
          timers: []
        };
        rooms.set(room.id, room);
        handleJoin(ws, { room: room.id, name: msg.name });
        return;
      }
      case 'join': {
        if (ref) { send(ws, { t: 'toast', msg: '你已在房间中，请先退出' }); return; }
        handleJoin(ws, msg);
        return;
      }
    }

    // 以下消息都需要已在房间内
    if (!ref) return;
    const room = ref.room;
    const mySeat = ref.seat;
    const m = room.match;

    switch (msg.t) {
      case 'leave': {
        const seat = room.seats[mySeat];
        seat.ws = null;
        seat.online = false;
        seatOf.delete(ws);
        if (room.seats.every(s => s.isBot || !s.online)) {
          destroyRoom(room);
        } else {
          broadcastRoom(room);
          reschedule(room);
        }
        sendRoomList(ws);
        return;
      }
      case 'addBot': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '只有房主可以添加电脑' }); return; }
        if (m && m.phase !== 'wait') { send(ws, { t: 'toast', msg: '对局中不能添加电脑' }); return; }
        const idx = room.seats.findIndex(s => !s.name);
        if (idx < 0) { send(ws, { t: 'toast', msg: '座位已满' }); return; }
        let n = 1;
        while (room.seats.some(s => s.name === '电脑' + n)) n++;
        const bot = makeSeat('电脑' + n, true);
        bot.online = true;
        room.seats[idx] = bot;
        broadcastRoom(room);
        return;
      }
      case 'kick': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '只有房主可以移除电脑' }); return; }
        if (m && m.phase !== 'wait') { send(ws, { t: 'toast', msg: '对局中不能移除电脑' }); return; }
        const idx = Number(msg.seat);
        const s = room.seats[idx];
        if (s && s.isBot) {
          room.seats[idx] = makeSeat('', false);
          broadcastRoom(room);
        }
        return;
      }
      case 'start': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '只有房主可以开始' }); return; }
        if (m && m.phase !== 'wait' && m.phase !== 'handEnd') return;
        // 空座自动补电脑
        for (let i = 0; i < 4; i++) {
          if (!room.seats[i].name) {
            let n = 1;
            while (room.seats.some(s => s.name === '电脑' + n)) n++;
            const bot = makeSeat('电脑' + n, true);
            bot.online = true;
            room.seats[i] = bot;
          }
        }
        const filled = room.seats.filter(s => s.name).length;
        if (filled < 2 || filled > 4) { send(ws, { t: 'toast', msg: '人数需为 2-4 人' }); return; }
        startMatch(room);
        broadcastRoom(room);
        return;
      }
      case 'next': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '等待房主开始下一手' }); return; }
        if (m && m.phase === 'handEnd') {
          startHand(room);
          broadcastRoom(room);
        }
        return;
      }
      case 'restart': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '只有房主可以重开比赛' }); return; }
        if (!m || m.phase === 'wait') return;
        startMatch(room);
        broadcastRoom(room);
        return;
      }
      case 'act': {
        if (!m || m.phase !== 'bet' || m.toAct !== mySeat) return;
        const a = msg.a || {};
        if (['fold', 'check', 'call', 'raise', 'allin'].indexOf(a.t) < 0) return;
        const res = applyAction(room, mySeat, a);
        if (!res.ok) send(ws, { t: 'toast', msg: res.msg });
        return;
      }
      case 'trustee': {
        const seat = room.seats[mySeat];
        if (!seat || seat.isBot) return;
        seat.trustee = !!msg.on;
        broadcastRoom(room);
        if (room.match) broadcastSnap(room);
        reschedule(room);
        return;
      }
    }
  });

  ws.on('close', () => {
    const ref = seatOf.get(ws);
    if (!ref) return;
    seatOf.delete(ws);
    const room = ref.room;
    const seat = room.seats[ref.seat];
    seat.ws = null;
    seat.online = false;
    if (room.seats.every(s => s.isBot || !s.online)) {
      destroyRoom(room);
    } else {
      broadcastRoom(room);
      reschedule(room);
    }
  });
});

import http from 'node:http';
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
});
server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`德州扑克联机服务已启动: 端口 ${PORT}`);
});
