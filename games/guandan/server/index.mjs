// 掼蛋联机服务端：好友房 + 电脑补位 + 断线托管/重连
// 仅提供 WebSocket（网关把 /guandan/ws 转发进来），复用 ../src/rules.js 与 ../src/ai.js
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../src/rules.js');
require('../src/ai.js');

const GD = globalThis.GD;
const R = GD.Rules;

import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13010);
// GD_FAST=1 时机器人决策与流程延迟大幅加速（用于自动化测试）
const FAST = !!process.env.GD_FAST;
const botDelay = () => FAST ? 0.05 : 0.55 + Math.random() * 0.5;
const tributeDelay = () => FAST ? 0.1 : 3.2;
const idleTakeover = () => FAST ? 0.3 : 45; // 人类玩家长时间不出牌时托管

const ARENAS = {
  rookie: { id: 'rookie', name: '新手场', startLevel: 2, difficulty: 0 },
  pro: { id: 'pro', name: '进阶场', startLevel: 6, difficulty: 1 },
  master: { id: 'master', name: '大师场', startLevel: 10, difficulty: 2 }
};
const DEFAULT_ARENA = 'pro';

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
    arena: room.arena.id,
    arenaName: room.arena.name,
    startLevel: room.arena.startLevel,
    host: room.host,
    state: room.match ? room.match.phase : 'wait',
    seats: room.seats.map(s => ({ name: s.name, isBot: s.isBot, online: s.online }))
  };
  for (const seat of room.seats) send(seat.ws, msg);
}
function broadcastSnap(room) {
  for (let i = 0; i < 4; i++) {
    const seat = room.seats[i];
    if (!seat.ws) continue;
    send(seat.ws, buildSnap(room, i));
  }
}
function buildSnap(room, seatIdx) {
  const m = room.match;
  const counts = m.hands.map(h => h.length);
  return {
    t: 'snap',
    seat: seatIdx,
    roomId: room.id,
    arena: room.arena.id,
    startLevel: room.arena.startLevel,
    names: room.seats.map(s => s.name),
    bots: room.seats.map(s => s.isBot),
    trustee: room.seats.map(s => !!s.trustee),
    phase: m.phase,
    round: m.round,
    level: m.level,
    levels: m.levels,
    turn: m.turn,
    hand: m.hands[seatIdx].slice(),
    counts,
    trick: m.trick ? { player: m.trick.player, combo: m.trick.combo, cards: m.trick.cards } : null,
    passFlags: m.passFlags,
    finish: m.finish.slice(),
    tributeLines: m.tributeLines || null,
    result: m.result || null
  };
}

// ---------- 对局引擎（移植自 src/game.js） ----------
function freshMatch(startLevel) {
  return {
    phase: 'idle',
    levels: [startLevel, startLevel],
    levelTeam: 0,
    level: startLevel,
    round: 0,
    hands: [[], [], [], []],
    finish: [],
    lastFinish: null,
    turn: 0,
    trick: null,
    pending: [],
    passFlags: [false, false, false, false],
    tributeLines: null,
    result: null,
    gen: 0
  };
}

function startMatch(room) {
  const m = room.match = freshMatch(room.arena.startLevel);
  m.gen++;
  startRound(room);
}

function nameOf(room, seat) { return room.seats[seat].name; }
function lvlText(v) { return v >= 14 ? 'A' : String(v); }

function startRound(room) {
  const m = room.match;
  m.gen++;
  m.round++;
  m.level = m.levels[m.levelTeam];
  m.hands = [[], [], [], []];
  const deck = R.shuffle(R.createDeck(), Math.random);
  for (let i = 0; i < deck.length; i++) m.hands[i % 4].push(deck[i]);
  for (let i = 0; i < 4; i++) R.sortHand(m.hands[i], m.level);
  m.finish = [];
  m.trick = null;
  m.turn = 0;
  m.pending = [];
  m.passFlags = [false, false, false, false];
  m.tributeLines = null;
  m.result = null;
  m.phase = 'dealing';

  let starter = 0;
  let tributeLines = null;
  if (m.round > 1 && m.lastFinish) {
    const tr = settleTribute(room, m.lastFinish);
    starter = tr.starter;
    tributeLines = tr.lines;
  }

  if (tributeLines && tributeLines.length) {
    m.phase = 'tribute';
    m.tributeLines = tributeLines;
    m.starter = starter;
    broadcastSnap(room);
    after(room, tributeDelay(), () => beginPlay(room, starter));
  } else {
    beginPlay(room, starter);
  }
}

function beginPlay(room, starter) {
  const m = room.match;
  m.phase = 'playing';
  m.turn = starter;
  m.trick = null;
  m.pending = [];
  m.passFlags = [false, false, false, false];
  m.tributeLines = null;
  m.gen++;
  broadcastSnap(room);
  toastRoom(room, '第 ' + m.round + ' 局 · 打 ' + lvlText(m.level) + ' · 由 ' + nameOf(room, starter) + ' 先出牌');
  scheduleTurn(room);
}

// 进贡与还贡；返回先出牌的人
function settleTribute(room, lastFinish) {
  const m = room.match;
  const first = lastFinish[0], second = lastFinish[1];
  const doubleDown = (second % 2 === first % 2);
  const payers = doubleDown ? [lastFinish[2], lastFinish[3]] : [lastFinish[3]];

  let bigJokers = 0;
  for (const p of payers) {
    for (const c of m.hands[p]) if (c.rank === 17) bigJokers++;
  }
  if (bigJokers >= 2) {
    return {
      starter: first,
      lines: [
        '抗贡成立：进贡方合计持有两张大王，本局免进贡。',
        '由上一局头游 ' + nameOf(room, first) + ' 先出牌。'
      ]
    };
  }

  const offers = [];
  for (const p of payers) {
    const list = m.hands[p].filter(x => !R.isWild(x, m.level));
    list.sort((a, b) => R.cardPower(b, m.level) - R.cardPower(a, m.level));
    offers.push({ seat: p, card: list[0] });
  }

  const lines = [];
  let starter;
  if (doubleDown) {
    offers.sort((a, b) => {
      const d = R.cardPower(b.card, m.level) - R.cardPower(a.card, m.level);
      if (d !== 0) return d;
      const aBefore = a.seat === ((first + 3) % 4) ? 0 : 1;
      const bBefore = b.seat === ((first + 3) % 4) ? 0 : 1;
      return aBefore - bBefore;
    });
    lines.push(tributeLine(room, offers[0], first));
    lines.push(tributeLine(room, offers[1], second));
    starter = offers[0].seat;
  } else {
    lines.push(tributeLine(room, offers[0], first));
    starter = offers[0].seat;
  }
  lines.push('由 ' + nameOf(room, starter) + ' 先出牌。');
  return { starter, lines };
}

function tributeLine(room, offer, receiver) {
  const m = room.match;
  const giver = offer.seat;
  const card = offer.card;

  let backList = m.hands[receiver].filter(x =>
    !R.isWild(x, m.level) && x.rank < 16 && x.rank !== m.level && x.rank <= 10);
  if (!backList.length) {
    backList = m.hands[receiver].filter(x => !R.isWild(x, m.level) && x.rank < 16);
  }
  if (!backList.length) backList = m.hands[receiver].slice();
  backList.sort((a, b) => R.cardPower(a, m.level) - R.cardPower(b, m.level));
  const back = backList[0];

  m.hands[giver] = m.hands[giver].filter(x => x.id !== card.id);
  m.hands[receiver].push(card);
  m.hands[receiver] = m.hands[receiver].filter(x => x.id !== back.id);
  m.hands[giver].push(back);
  R.sortHand(m.hands[giver], m.level);
  R.sortHand(m.hands[receiver], m.level);

  return nameOf(room, giver) + ' 进贡 ' + R.cardLabel(card) + ' → ' + nameOf(room, receiver)
    + '，' + nameOf(room, receiver) + ' 还贡 ' + R.cardLabel(back) + '。';
}

function activeSeats(m) {
  const out = [];
  for (let p = 0; p < 4; p++) if (m.hands[p].length > 0) out.push(p);
  return out;
}
function nextActive(m, seat) {
  for (let i = 1; i <= 4; i++) {
    const p = (seat + i) % 4;
    if (m.hands[p].length > 0) return p;
  }
  return seat;
}
function nextPending(m, seat) {
  for (let i = 1; i <= 4; i++) {
    const p = (seat + i) % 4;
    if (m.pending.indexOf(p) >= 0) return p;
  }
  return seat;
}

function playCards(room, seat, cards) {
  const m = room.match;
  const combo = R.classify(cards, m.level);
  if (!combo) return { ok: false, msg: '这不是合法牌型' };
  if (m.trick && !R.beats(combo, m.trick.combo)) return { ok: false, msg: '管不上上家的牌' };

  const ids = {};
  for (const c of cards) {
    if (m.hands[seat].indexOf(c) < 0) return { ok: false, msg: '牌不在手中' };
    ids[c.id] = 1;
  }
  m.hands[seat] = m.hands[seat].filter(c => !ids[c.id]);
  m.trick = { player: seat, combo, cards: cards.slice() };
  m.passFlags = [false, false, false, false];
  m.gen++;

  if (m.hands[seat].length === 0) {
    m.finish.push(seat);
    if (checkRoundEnd(room)) return { ok: true };
  }

  m.pending = activeSeats(m).filter(p => p !== seat);
  if (m.pending.length === 0) { endTrick(room); return { ok: true }; }
  m.turn = nextPending(m, seat);
  broadcastSnap(room);
  scheduleTurn(room);
  return { ok: true };
}

function doPass(room, seat) {
  const m = room.match;
  m.passFlags[seat] = true;
  m.pending = m.pending.filter(p => p !== seat);
  m.gen++;
  if (m.pending.length === 0) { endTrick(room); return; }
  m.turn = nextPending(m, seat);
  broadcastSnap(room);
  scheduleTurn(room);
}

function endTrick(room) {
  const m = room.match;
  const last = m.trick ? m.trick.player : m.turn;
  let lead = last;
  let msg = '';
  if (m.hands[last].length === 0) {
    const partner = (last + 2) % 4;
    if (m.hands[partner].length > 0) {
      lead = partner;
      msg = nameOf(room, last) + ' 出完，' + nameOf(room, partner) + ' 接风';
    } else {
      lead = nextActive(m, last);
      msg = '新一轮由 ' + nameOf(room, lead) + ' 起牌';
    }
  }
  m.trick = null;
  m.passFlags = [false, false, false, false];
  m.pending = [];
  m.turn = lead;
  m.gen++;
  broadcastSnap(room);
  if (msg) toastRoom(room, msg);
  scheduleTurn(room);
}

function checkRoundEnd(room) {
  const m = room.match;
  if (m.finish.length === 2 && (m.finish[0] % 2 === m.finish[1] % 2)) {
    const rest = [];
    for (let i = 0; i < 4; i++) if (m.finish.indexOf(i) < 0) rest.push(i);
    m.finish = m.finish.concat(rest);
    endRound(room);
    return true;
  }
  if (m.finish.length >= 3) {
    const rest2 = [];
    for (let i = 0; i < 4; i++) if (m.finish.indexOf(i) < 0) rest2.push(i);
    if (rest2.length) m.finish.push(rest2[0]);
    endRound(room);
    return true;
  }
  return false;
}

function endRound(room) {
  const m = room.match;
  m.phase = 'roundEnd';
  m.gen++;
  const first = m.finish[0], second = m.finish[1], third = m.finish[2], fourth = m.finish[3];
  const winTeam = first % 2;
  const partnerPos = (second % 2 === winTeam) ? 2 : ((third % 2 === winTeam) ? 3 : 4);
  let gain = partnerPos === 2 ? 3 : (partnerPos === 3 ? 2 : 1);
  const before = m.levels[winTeam];
  let matchWin = false;
  let note = '';

  if (before >= 14) {
    if (partnerPos <= 3) {
      matchWin = true;
      note = '打 A 成功，比赛结束！';
    } else {
      gain = 0;
      note = '打 A 时对家是末游，本局不算过 A，继续打 A。';
    }
  } else {
    const after = Math.min(14, before + gain);
    m.levels[winTeam] = after;
    note = after === 14
      ? '升到 A。下一局打 A，需头游且对家二游或三游才算过 A。'
      : '升到 ' + after + '。';
  }
  m.levelTeam = winTeam;
  m.lastFinish = m.finish.slice();
  // 本局结束：头游/二游所在队为胜方，胜方真人 +2、负方真人 -2
  settleCoins('guandan', room.seats.map((s, i) => ({ user: s.username, delta: (i % 2 === winTeam) ? 2 : -2 })));
  m.result = {
    first, second, third, fourth, gain, winTeam, matchWin,
    lines: [
      '头游 ' + nameOf(room, first) + '    二游 ' + nameOf(room, second),
      '三游 ' + nameOf(room, third) + '    末游 ' + nameOf(room, fourth),
      '',
      (winTeam === 0 ? '我方' : '对方') + ' 本局升级 +' + gain + ' 级',
      note
    ]
  };

  if (matchWin) {
    m.phase = 'matchEnd';
    m.result.lines.push('');
    m.result.lines.push((winTeam === 0 ? '我方' : '对方') + ' 打过 A，赢得本场比赛！');
  }
  broadcastSnap(room);
}

// ---------- 行动调度（机器人 / 离线托管 / 挂机超时） ----------
function after(room, seconds, fn) {
  const gen = room.match ? room.match.gen : 0;
  const timer = setTimeout(() => {
    // gen 变了说明局面已推进，取消过期回调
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
    GD.AI.setDifficulty(room.arena.difficulty);
    const move = GD.AI.choose(room.match, seat);
    let res;
    if (!move) {
      doPass(room, seat);
      return;
    }
    res = playCards(room, seat, move.cards);
    if (!res.ok) doPass(room, seat);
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
      arena: room.arena.id,
      arenaName: room.arena.name,
      filled,
      humans,
      state: room.match && room.match.phase !== 'wait' && room.match.phase !== 'idle' ? room.match.phase : 'wait'
    });
  }
  return list.reverse();
}

function seatListOf(room) {
  return room.seats.map((s, i) => ({ seat: i, name: s.name, isBot: s.isBot, online: s.online }));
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

  send(ws, { t: 'joined', room: room.id, seat: target, arena: room.arena.id });
  broadcastRoom(room);
  if (room.match && room.match.phase !== 'idle' && room.match.phase !== 'wait') {
    send(ws, buildSnap(room, target));
    scheduleTurn(room);
  }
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
        if (msg.name) send(ws, { t: 'nick', name: String(msg.name).trim().slice(0, 12) });
        return;
      }
      case 'create': {
        if (ref) { send(ws, { t: 'toast', msg: '你已在房间中' }); return; }
        const arena = ARENAS[msg.arena] || ARENAS[DEFAULT_ARENA];
        const room = {
          id: genRoomId(),
          arena,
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
        if (!seat.isBot) {
          // 空出座位或保留重连机会：保留名字便于重连
        }
        seatOf.delete(ws);
        if (room.seats.every(s => s.isBot || !s.online)) {
          destroyRoom(room);
        } else {
          broadcastRoom(room);
          if (room.match) scheduleTurn(room);
        }
        sendRoomList(ws);
        return;
      }
      case 'addBot': {
        if (mySeat !== room.host) { send(ws, { t: 'toast', msg: '只有房主可以添加电脑' }); return; }
        if (m && m.phase !== 'wait' && m.phase !== 'idle') { send(ws, { t: 'toast', msg: '对局中不能添加电脑' }); return; }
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
        if (m && m.phase !== 'wait' && m.phase !== 'idle') return;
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
        if (m && m.phase !== 'wait' && m.phase !== 'idle' && m.phase !== 'matchEnd' && m.phase !== 'roundEnd') return;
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
        if (!m || m.phase === 'wait' || m.phase === 'idle') return;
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
        const res = playCards(room, mySeat, cards);
        if (!res.ok) send(ws, { t: 'toast', msg: res.msg });
        return;
      }
      case 'pass': {
        if (!m || m.phase !== 'playing' || m.turn !== mySeat) return;
        if (!m.trick) { send(ws, { t: 'toast', msg: '你先出牌，不能不要' }); return; }
        doPass(room, mySeat);
        return;
      }
      case 'trustee': {
        const seat = room.seats[mySeat];
        if (!seat || seat.isBot) return;
        seat.trustee = !!msg.on;
        broadcastRoom(room);
        if (room.match) broadcastSnap(room);
        if (seat.trustee && m && m.phase === 'playing' && m.turn === mySeat) scheduleTurn(room);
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
      if (room.match) scheduleTurn(room);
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
  console.log(`掼蛋联机服务已启动: 端口 ${PORT}`);
});
