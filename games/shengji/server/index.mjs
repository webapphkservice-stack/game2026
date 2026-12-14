// 升级（拖拉机）联机服务端：好友房 + 电脑补位 + 断线托管/重连
// 仅提供 WebSocket（网关把 /shengji/ws 转发进来），复用 ../src/rules.js 与 ../src/ai.js
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/rules.js');
require('../src/ai.js');

const SJ = globalThis.SJ;
const R = SJ.Rules;

import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13011);
// SJ_FAST=1 时机器人决策与流程延迟大幅加速（用于自动化测试）
const FAST = !!process.env.SJ_FAST;
const botDelay = () => FAST ? 0.05 : 0.55 + Math.random() * 0.5;
const idleTakeover = () => FAST ? 0.3 : 45;    // 出牌长时间不动作托管
const declareIdle = () => FAST ? 0.5 : 15;     // 亮主超时自动不亮
const buryIdle = () => FAST ? 0.5 : 30;        // 扣底超时代扣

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

// 金币结算：真人账户按本局胜负 1:1 上报网关（bot/无 username/零变动剔除）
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
    level: m.level,
    levels: m.levels,
    dealerTeam: m.dealerTeam,
    dealer: m.dealer,
    trumpSuit: m.trumpSuit,
    points: m.points,
    lastTrickWinner: m.lastTrickWinner,
    turn: m.turn,
    hand: m.hands[seatIdx].slice(),
    counts,
    bottom: m.phase === 'bury' && seatIdx === m.dealer && !m.buried ? m.bottom.slice() : null,
    buried: m.buried,
    lead: m.lead ? { player: m.lead.player, combo: m.lead.combo, cards: m.lead.cards } : null,
    plays: m.plays.slice(),
    declareTurn: m.declareTurn,
    declarePassCount: m.declarePassCount,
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
function freshMatch(startLevel) {
  return {
    phase: 'wait',
    levels: [startLevel, startLevel],
    dealerTeam: 0,
    level: startLevel,
    round: 0,
    hands: [[], [], [], []],
    bottom: [],
    buried: false,
    turn: 0,
    lead: null,
    plays: [],
    trickLeader: -1,
    points: [0, 0],
    lastTrickWinner: 0,
    dealer: 0,
    trumpSuit: '',
    declareTurn: 0,
    declarePassCount: 0,
    result: null,
    gen: 0
  };
}

function startMatch(room) {
  const m = room.match = freshMatch(room.startLevel);
  m.gen++;
  startRound(room);
}

function nameOf(room, seat) { return room.seats[seat].name; }
function lvlText(v) { return v >= 14 ? 'A' : String(v); }

function startRound(room) {
  const m = room.match;
  m.gen++;
  m.round++;
  m.dealerTeam = m.dealer % 2;
  m.level = m.levels[m.dealerTeam];
  m.hands = [[], [], [], []];
  const deck = R.shuffle(R.createDeck(), Math.random);
  for (let i = 0; i < 100; i++) m.hands[i % 4].push(deck[i]);
  m.bottom = deck.slice(100);
  for (let i = 0; i < 4; i++) R.sortHand(m.hands[i], m.level, '');
  m.buried = false;
  m.turn = 0;
  m.lead = null;
  m.plays = [];
  m.trickLeader = -1;
  m.points = [0, 0];
  m.lastTrickWinner = 0;
  m.trumpSuit = '';
  m.declarePassCount = 0;
  m.declareTurn = m.round > 1 ? m.dealer : 0;
  m.result = null;
  m.phase = 'declare';
  broadcastSnap(room);
  toastRoom(room, '第 ' + m.round + ' 局 · 打 ' + lvlText(m.level) + ' · 请亮主');
  scheduleDeclare(room);
}

// ---------- 亮主 ----------
function scheduleDeclare(room) {
  const m = room.match;
  if (!m || m.phase !== 'declare') return;
  const seat = m.declareTurn;
  const s = room.seats[seat];
  if (!s.isBot && s.online && !s.trustee) {
    // 等待当前座位的人类玩家亮主，超时自动不亮
    after(room, declareIdle(), () => {
      if (!room.match || room.match.phase !== 'declare' || room.match.declareTurn !== seat) return;
      doPassDeclare(room, seat);
    });
    return;
  }
  after(room, botDelay(), () => {
    if (!room.match || room.match.phase !== 'declare' || room.match.declareTurn !== seat) return;
    const suit = SJ.AI.chooseDeclare(room.match.hands[seat], room.match.level);
    if (suit) doDeclare(room, seat, suit);
    else doPassDeclare(room, seat);
  });
}

function doDeclare(room, seat, suit) {
  const m = room.match;
  m.dealer = seat;
  m.dealerTeam = seat % 2;
  m.level = m.levels[m.dealerTeam];
  m.trumpSuit = suit;
  m.phase = 'bury';
  for (let i = 0; i < 4; i++) R.sortHand(m.hands[i], m.level, suit);
  m.hands[seat] = m.hands[seat].concat(m.bottom);
  R.sortHand(m.hands[seat], m.level, suit);
  m.gen++;
  broadcastSnap(room);
  toastRoom(room, nameOf(room, seat) + ' 亮主 ' + (R.SUIT_SYMBOL[suit] || '') + '，坐庄扣底');
  scheduleBury(room);
}

function doPassDeclare(room, seat) {
  const m = room.match;
  if (!m || m.phase !== 'declare') return;
  m.declarePassCount++;
  if (m.declarePassCount >= 4) {
    m.dealer = m.round > 1 ? m.dealer : 0;
    m.dealerTeam = m.dealer % 2;
    m.trumpSuit = '';
    m.phase = 'bury';
    m.hands[m.dealer] = m.hands[m.dealer].concat(m.bottom);
    R.sortHand(m.hands[m.dealer], m.level, '');
    m.gen++;
    broadcastSnap(room);
    toastRoom(room, '无人亮主，' + nameOf(room, m.dealer) + ' 坐庄，本局无主');
    scheduleBury(room);
    return;
  }
  m.declareTurn = (m.declareTurn + 1) % 4;
  m.gen++;
  broadcastSnap(room);
  scheduleDeclare(room);
}

// ---------- 扣底 ----------
function scheduleBury(room) {
  const m = room.match;
  if (!m || m.phase !== 'bury' || m.buried) return;
  const seat = m.dealer;
  const s = room.seats[seat];
  if (!s.isBot && s.online && !s.trustee) {
    after(room, buryIdle(), () => {
      if (!room.match || room.match.phase !== 'bury' || room.match.buried) return;
      const cards = SJ.AI.chooseBury(room.match.hands[seat], room.match.level, room.match.trumpSuit);
      applyBury(room, seat, cards);
    });
    return;
  }
  after(room, botDelay(), () => {
    if (!room.match || room.match.phase !== 'bury' || room.match.buried) return;
    const cards = SJ.AI.chooseBury(room.match.hands[room.match.dealer], room.match.level, room.match.trumpSuit);
    applyBury(room, room.match.dealer, cards);
  });
}

function applyBury(room, seat, cards) {
  const m = room.match;
  if (!m || m.phase !== 'bury' || m.buried) return;
  const ids = {};
  for (const c of cards) ids[c.id] = 1;
  m.hands[seat] = m.hands[seat].filter(c => !ids[c.id]);
  m.bottom = cards.slice();
  m.buried = true;
  m.phase = 'playing';
  m.turn = m.dealer;
  m.gen++;
  broadcastSnap(room);
  toastRoom(room, nameOf(room, seat) + ' 扣底完毕，开始出牌');
  scheduleTurn(room);
}

// ---------- 出牌 ----------
function validatePlay(room, seat, cards) {
  const m = room.match;
  for (const c of cards) {
    if (m.hands[seat].indexOf(c) < 0) return { ok: false, msg: '牌不在手中' };
  }
  if (!m.lead) {
    const combo = R.classify(cards, m.level, m.trumpSuit);
    if (!combo) return { ok: false, msg: '领出必须是同一花色的合法组合' };
    return { ok: true, combo };
  }
  const chk = R.followCheck(m.hands[seat], cards, m.lead, m.level, m.trumpSuit);
  if (!chk.ok) return chk;
  return { ok: true, combo: R.classify(cards, m.level, m.trumpSuit) };
}

function applyPlay(room, seat, cards) {
  const m = room.match;
  let combo;
  if (!m.lead) {
    combo = R.classify(cards, m.level, m.trumpSuit);
    m.lead = { player: seat, combo, cards: cards.slice() };
    m.trickLeader = seat;
  } else {
    combo = R.classify(cards, m.level, m.trumpSuit);
  }
  const ids = {};
  for (const c of cards) ids[c.id] = 1;
  m.hands[seat] = m.hands[seat].filter(c => !ids[c.id]);
  m.plays.push({ seat, cards: cards.slice(), combo });
  m.gen++;

  if (m.plays.length >= 4) {
    resolveTrick(room);
    return;
  }
  m.turn = (seat + 1) % 4;
  broadcastSnap(room);
  scheduleTurn(room);
}

function resolveTrick(room) {
  const m = room.match;
  const winner = R.trickWinner(m.plays);
  let pts = 0;
  for (const p of m.plays) pts += R.cardsPoints(p.cards);
  const winTeam = winner.seat % 2;
  m.points[winTeam] += pts;
  m.lastTrickWinner = winner.seat;
  m.plays = [];
  m.lead = null;
  m.trickLeader = -1;

  const remain = m.hands.reduce((a, h) => a + h.length, 0);
  if (remain === 0) { endRound(room); return; }

  m.turn = winner.seat;
  m.gen++;
  broadcastSnap(room);
  if (pts > 0) toastRoom(room, nameOf(room, winner.seat) + ' 赢得这一墩（+' + pts + ' 分）');
  scheduleTurn(room);
}

function endRound(room) {
  const m = room.match;
  m.phase = 'roundEnd';
  m.gen++;
  const bottomPts = R.cardsPoints(m.bottom) * 2;
  const winTeam = (m.lastTrickWinner || 0) % 2;
  m.points[winTeam] += bottomPts;
  const defTeam = 1 - m.dealerTeam;
  const defPoints = m.points[defTeam];
  const gain = R.levelGain(defPoints);
  const startLevel = m.level;
  const matchWin = false;
  const lines = [];

  lines.push('最后一墩由 ' + nameOf(room, m.lastTrickWinner || 0) + ' 赢得，底牌 ' + R.cardsPoints(m.bottom) + ' 分 ×2 归 '
    + (winTeam === 0 ? '我方' : '对方'));
  lines.push('本局得分：我方 ' + m.points[0] + ' 分 · 对方 ' + m.points[1] + ' 分（防守方需 80 分换庄）');
  lines.push('');

  let mw = matchWin;
  let newDealer = m.dealer;
  if (gain.dealerKeeps) {
    if (startLevel >= 14) {
      mw = true;
      lines.push('防守方只得 ' + defPoints + ' 分，' + (m.dealerTeam === 0 ? '我方' : '对方') + '成功守庄打 A，比赛结束！');
    } else {
      const after = Math.min(14, startLevel + gain.gain);
      m.levels[m.dealerTeam] = after;
      lines.push((m.dealerTeam === 0 ? '我方' : '对方') + '守住庄家，升到 ' + lvlText(after) + ' 级。');
    }
  } else {
    const after2 = Math.min(14, m.levels[defTeam] + gain.gain);
    m.levels[defTeam] = after2;
    m.dealerTeam = defTeam;
    lines.push('防守方得 ' + defPoints + ' 分，' + (defTeam === 0 ? '我方' : '对方') + '接过庄家，升到 ' + lvlText(after2) + ' 级。');
    // 新庄家必须属于接过庄家的队伍；最后一墩赢家不在该队时，由其同伴坐庄。
    const lt = m.lastTrickWinner || 0;
    newDealer = (lt % 2 === defTeam) ? lt : (lt + 2) % 4;
    if (newDealer % 2 !== defTeam) newDealer = defTeam;
  }
  m.dealer = newDealer;
  m.dealerTeam = m.dealer % 2;
  m.result = { defPoints, gain: gain.gain, dealerKeeps: gain.dealerKeeps, matchWin: mw, lines };
  // 本局结束：庄家方保级/升级成功则庄家方胜，防守方上台（>=80 分换庄）则防守方胜；胜方真人 +2、负方真人 -2
  const coinWinTeam = gain.dealerKeeps ? m.dealerTeam : defTeam;
  settleCoins('shengji', room.seats.map((s, i) => ({ user: s.username, delta: (i % 2 === coinWinTeam) ? 2 : -2 })));

  if (mw) {
    m.phase = 'matchEnd';
    m.result.lines.push('');
    m.result.lines.push((m.dealerTeam === 0 ? '我方' : '对方') + ' 打 A 守庄成功，赢得本场比赛！');
  }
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
    SJ.AI.setDifficulty(room.difficulty);
    const move = SJ.AI.choose(room.match, seat);
    if (!move || !move.cards || !move.cards.length) return;
    const chk = validatePlay(room, seat, move.cards);
    if (!chk.ok) {
      // 兜底：按规则强制跟
      const m2 = room.match;
      const n = m2.lead.combo.len;
      const suitCards = m2.hands[seat].filter(c => R.effSuit(c, m2.level, m2.trumpSuit) === m2.lead.combo.suit);
      const rest = m2.hands[seat].filter(c => R.effSuit(c, m2.level, m2.trumpSuit) !== m2.lead.combo.suit);
      const forced = suitCards.length >= n ? suitCards.slice(0, n) : suitCards.concat(rest.slice(0, n - suitCards.length));
      applyPlay(room, seat, forced);
      return;
    }
    applyPlay(room, seat, move.cards);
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
  if (m.phase === 'declare') scheduleDeclare(room);
  else if (m.phase === 'bury') scheduleBury(room);
  else if (m.phase === 'playing') scheduleTurn(room);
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
          startLevel: 2,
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
        if (m && m.phase !== 'wait' && m.phase !== 'roundEnd' && m.phase !== 'matchEnd') return;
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
      case 'declare': {
        if (!m || m.phase !== 'declare' || m.declareTurn !== mySeat) return;
        const suit = String(msg.suit || '');
        if (!R.SUITS.includes(suit)) return;
        const has = m.hands[mySeat].some(c => c.rank === m.level && c.suit === suit);
        if (!has) { send(ws, { t: 'toast', msg: '你没有该花色的级牌，不能亮主' }); return; }
        doDeclare(room, mySeat, suit);
        return;
      }
      case 'passDeclare': {
        if (!m || m.phase !== 'declare' || m.declareTurn !== mySeat) return;
        doPassDeclare(room, mySeat);
        return;
      }
      case 'bury': {
        if (!m || m.phase !== 'bury' || m.dealer !== mySeat || m.buried) return;
        const ids = {};
        for (const id of (msg.ids || [])) ids[id] = 1;
        const cards = m.hands[mySeat].filter(c => ids[c.id]);
        if (cards.length !== 8) { send(ws, { t: 'toast', msg: '需要正好 8 张牌扣底' }); return; }
        applyBury(room, mySeat, cards);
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
  console.log(`升级（拖拉机）联机服务已启动: 端口 ${PORT}`);
});
