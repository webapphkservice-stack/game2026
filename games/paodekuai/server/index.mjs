// 跑得快联机服务端：好友房 + 电脑补位 + 断线托管/重连
// 仅提供 WebSocket（网关把 /paodekuai/ws 转发进来），复用 ../src/rules.js 与 ../src/ai.js
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/rules.js');
require('../src/ai.js');

const PK = globalThis.PK;
const R = PK.Rules;

import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13012);
// PK_FAST=1 时机器人决策与流程延迟大幅加速（用于自动化测试）
const FAST = !!process.env.PK_FAST;
const botDelay = () => FAST ? 0.05 : 0.55 + Math.random() * 0.5;
const idleTakeover = () => FAST ? 0.3 : 45;    // 出牌长时间不动作托管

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

// 金币结算：真人账户按本手名次积分 1:1 上报网关（bot/无 username/零变动剔除）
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
  const counts = m.hands.map(h => h.length);
  return {
    t: 'snap',
    seat: seatIdx,
    roomId: room.id,
    names: room.seats.map(s => s.name),
    bots: room.seats.map(s => s.isBot),
    trustee: room.seats.map(s => !!s.trustee),
    phase: m.phase,
    round: m.round,
    scores: m.scores,
    turn: m.turn,
    hand: m.hands[seatIdx].slice(),
    counts,
    lead: m.lead ? { player: m.lead.player, combo: m.lead.combo, cards: m.lead.cards || [] } : null,
    plays: m.plays.slice(),
    firstLeadPending: m.firstLeadPending,
    finished: m.finished.slice(),
    result: m.result || null
  };
}
function broadcastSnap(room) {
  for (let i = 0; i < 4; i++) {
    const seat = room.seats[i];
    if (!seat.ws) continue;
    send(seat.ws, buildSnap(room, i));
  }
}

// ---------- 对局引擎（与 src/game.js 单机流程一致） ----------
function freshMatch() {
  return {
    phase: 'wait',
    round: 0,
    hands: [[], [], [], []],
    turn: 0,
    lead: null,
    plays: [],
    passes: 0,
    needPass: 0,
    firstLeadPending: false,
    finished: [],
    scores: [0, 0, 0, 0],
    result: null,
    gen: 0
  };
}

function startMatch(room) {
  const m = room.match = freshMatch();
  m.gen++;
  startRound(room);
}

function nameOf(room, seat) { return room.seats[seat].name; }

function startRound(room) {
  const m = room.match;
  m.gen++;
  m.round++;
  m.hands = [[], [], [], []];
  const deck = R.shuffle(R.createDeck(), Math.random);
  for (let i = 0; i < 52; i++) m.hands[i % 4].push(deck[i]);
  for (let i = 0; i < 4; i++) R.sortHand(m.hands[i]);
  m.turn = 0;
  m.lead = null;
  m.plays = [];
  m.passes = 0;
  m.needPass = 0;
  m.finished = [];
  m.result = null;
  m.phase = 'playing';
  const first = R.findClub3Seat(m.hands);
  m.turn = first >= 0 ? first : 0;
  m.firstLeadPending = true;
  broadcastSnap(room);
  toastRoom(room, '第 ' + m.round + ' 局 · ' + (first === 0 ? '你' : nameOf(room, first)) + ' 持梅花3 先出');
  scheduleTurn(room);
}

// ---------- 出牌 ----------
function validatePlay(room, seat, cards) {
  const m = room.match;
  for (const c of cards) {
    if (m.hands[seat].indexOf(c) < 0) return { ok: false, msg: '牌不在手中' };
  }
  if (!m.lead) {
    const combo = R.classify(cards);
    if (!combo) return { ok: false, msg: '不是合法牌型' };
    if (m.firstLeadPending) {
      if (!cards.some(c => R.isClub3(c))) return { ok: false, msg: '首出必须包含 梅花3' };
    }
    return { ok: true, combo };
  }
  return R.followCheck(m.hands[seat], cards, m.lead);
}

function othersWithCards(m, seat) {
  let n = 0;
  for (let i = 0; i < 4; i++) if (i !== seat && m.hands[i].length > 0) n++;
  return n;
}

function nextSeatWithCards(m, from) {
  for (let i = 1; i <= 4; i++) {
    const p = (from + i) % 4;
    if (m.hands[p].length > 0) return p;
  }
  return from;
}

function applyPlay(room, seat, cards) {
  const m = room.match;
  const combo = R.classify(cards);
  m.firstLeadPending = false;
  m.lead = { player: seat, combo, cards: cards.slice() };
  const ids = {};
  for (const c of cards) ids[c.id] = 1;
  m.hands[seat] = m.hands[seat].filter(c => !ids[c.id]);
  m.plays.push({ seat, cards: cards.slice(), combo });
  m.passes = 0;
  m.needPass = othersWithCards(m, seat);
  m.gen++;

  if (m.hands[seat].length === 0) {
    playerFinished(room, seat);
    return;
  }
  if (m.needPass <= 0) {
    trickOver(room, seat);
    return;
  }
  m.turn = nextSeatWithCards(m, seat);
  broadcastSnap(room);
  scheduleTurn(room);
}

function applyPass(room, seat) {
  const m = room.match;
  if (!m || !m.lead) return;
  m.passes++;
  m.needPass--;
  toastRoom(room, nameOf(room, seat) + ' 不要');
  if (m.needPass <= 0) {
    trickOver(room, m.lead.player);
    return;
  }
  m.turn = nextSeatWithCards(m, seat);
  m.gen++;
  broadcastSnap(room);
  scheduleTurn(room);
}

function trickOver(room, winner) {
  const m = room.match;
  const winnerHasCards = m.hands[winner].length > 0;
  const next = winnerHasCards ? winner : nextSeatWithCards(m, winner);
  m.lead = null;
  m.plays = [];
  m.passes = 0;
  m.needPass = 0;
  m.turn = next;
  m.gen++;
  broadcastSnap(room);
  toastRoom(room, winnerHasCards
    ? nameOf(room, winner) + ' 赢得这一墩，自由出牌'
    : nameOf(room, winner) + ' 已出完，' + nameOf(room, next) + ' 自由出牌');
  scheduleTurn(room);
}

function playerFinished(room, seat) {
  const m = room.match;
  m.finished.push(seat);
  m.gen++;
  toastRoom(room, nameOf(room, seat) + ' 第 ' + m.finished.length + ' 名出完！');

  let remain = 0, lastSeat = -1;
  for (let i = 0; i < 4; i++) {
    if (m.hands[i].length > 0) { remain++; lastSeat = i; }
  }
  if (remain <= 1) {
    if (lastSeat >= 0) m.finished.push(lastSeat);
    endRound(room);
    return;
  }
  // 保留当前牌墩：其他玩家仍需跟牌或过牌，出完者不再行动
  m.turn = nextSeatWithCards(m, seat);
  broadcastSnap(room);
  scheduleTurn(room);
}

function endRound(room) {
  const m = room.match;
  m.phase = 'roundEnd';
  m.gen++;
  const base = [3, 1, -1, -3];
  const roundScores = [0, 0, 0, 0];
  const lines = ['本局名次与得分：'];
  for (let i = 0; i < m.finished.length; i++) {
    const seat = m.finished[i];
    const sc = base[i] !== undefined ? base[i] : -3;
    roundScores[seat] = sc;
    m.scores[seat] += sc;
    lines.push('第 ' + (i + 1) + ' 名 ' + (seat === 0 ? '你' : nameOf(room, seat)) + '（' + (sc >= 0 ? '+' : '') + sc + '）');
  }
  lines.push('');
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push((i === 0 ? '你' : nameOf(room, i)) + ' ' + (m.scores[i] >= 0 ? '+' : '') + m.scores[i]);
  lines.push('累计积分：' + parts.join(' · '));
  m.result = { roundScores, lines };
  // 本手结束：按名次积分（第1名+3 … 第4名-3）上报真人金币变动
  settleCoins('paodekuai', room.seats.map((s, i) => ({ user: s.username, delta: roundScores[i] || 0 })));
  broadcastSnap(room);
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
  const m = room.match;
  if (!m || m.phase !== 'playing') return;
  const seat = m.turn;
  const controlled = isBotControlled(room, seat);
  after(room, controlled ? botDelay() : idleTakeover(), () => {
    if (!room.match || room.match.phase !== 'playing') return;
    if (room.match.turn !== seat) return;
    PK.AI.setDifficulty(room.difficulty);
    const move = PK.AI.choose(room.match, seat);
    if (move && move.cards && move.cards.length) {
      const chk = validatePlay(room, seat, move.cards);
      if (chk.ok) {
        applyPlay(room, seat, move.cards);
        return;
      }
    }
    if (room.match.lead) applyPass(room, seat);
    else {
      const hand = room.match.hands[seat].slice().sort((a, b) => a.rank - b.rank || a.id - b.id);
      const pick = hand.find(c => R.isClub3(c)) || hand[0];
      applyPlay(room, seat, [pick]);
    }
  });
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
  if (m.phase === 'playing') scheduleTurn(room);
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
        const idx = Number(msg.seat);
        if (m && m.phase !== 'wait') return;
        const s = room.seats[idx];
        if (s && s.isBot) {
          room.seats[idx] = makeSeat('', false);
          broadcastRoom(room);
        }
        return;
      }
      case 'start': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '只有房主可以开始' }); return; }
        if (room.seats.some(s => !s.name)) { send(ws, { t: 'toast', msg: '还有座位空着，先添加电脑或等待好友' }); return; }
        if (m && m.phase !== 'wait' && m.phase !== 'roundEnd') return;
        startMatch(room);
        broadcastRoom(room);
        return;
      }
      case 'next': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '等待房主开始下一局' }); return; }
        if (m && m.phase === 'roundEnd') {
          startRound(room);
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
      case 'play': {
        if (!m || m.phase !== 'playing' || m.turn !== mySeat) return;
        const ids = {};
        for (const id of (msg.ids || [])) ids[id] = 1;
        const cards = m.hands[mySeat].filter(c => ids[c.id]);
        if (!cards.length) { send(ws, { t: 'toast', msg: '请先选牌' }); return; }
        const res = validatePlay(room, mySeat, cards);
        if (!res.ok) { send(ws, { t: 'toast', msg: res.msg }); return; }
        applyPlay(room, mySeat, cards);
        return;
      }
      case 'pass': {
        if (!m || m.phase !== 'playing' || m.turn !== mySeat || !m.lead) return;
        applyPass(room, mySeat);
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
  console.log(`跑得快联机服务已启动: 端口 ${PORT}`);
});
