/* 状元筹（传统筹码版）：3 人局 · 63 根筹 · 六骰博彩 · 抢筹 · 筹尽按平均分结算 */
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13018);

const AMOUNTS = [10, 25, 50, 100];
const MAX_ROUNDS = Number(process.env.MAX_ROUNDS || 30);   // 安全上限，正常应在此之前筹尽
const ROLL_TIMEOUT = 30000;
const TOTAL_VALUE = 192;
const AVERAGE = TOTAL_VALUE / 3;                            // 人均 64 分

/* ---------- 筹制：63 根，总值 192 ---------- */
const TALLY_TYPES = [
  { type: 'zhuangyuan', name: '状元', value: 32, count: 1 },
  { type: 'pangyan', name: '旁眼', value: 16, count: 1 },
  { type: 'tanhua', name: '探花', value: 16, count: 1 },
  { type: 'huiyuan', name: '会元', value: 8, count: 4 },
  { type: 'jinshi', name: '进士', value: 4, count: 8 },
  { type: 'juren', name: '举人', value: 2, count: 16 },
  { type: 'xiucai', name: '秀才', value: 1, count: 32 }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sixDice = () => Array.from({ length: 6 }, () => 1 + Math.floor(Math.random() * 6));

/* ---------- 组合判定（按文章规则，优先级从高到低） ---------- */
function combo(dice) {
  const cnt = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) cnt[d]++;

  for (let f = 1; f <= 6; f++) {
    if (cnt[f] === 6) return { key: 'liuzi', name: '六子全', points: 192, mode: 'jackpot' };
  }
  if (cnt[4] === 5) return { key: 'wusi', name: '五红夺元', points: 32, mode: 'steal', steals: ['zhuangyuan'] };
  if (cnt[4] === 4) return { key: 'sihong', name: '四红夺筹', points: 64, mode: 'steal', steals: ['zhuangyuan', 'pangyan', 'tanhua'] };

  for (let f = 1; f <= 6; f++) {
    if (f !== 4 && cnt[f] >= 5) return { key: 'wuzi', name: '五子登科', points: 32, mode: 'steal', steals: ['zhuangyuan'] };
  }
  // 巧得：四条 + 余两骰之和等于该点数
  for (let f = 1; f <= 6; f++) {
    if (f === 4 || cnt[f] !== 4) continue;
    const rest = dice.filter(d => d !== f);
    if (rest.length === 2 && rest[0] + rest[1] === f) return { key: 'qiaode', name: '巧得', points: 32, mode: 'pool' };
  }
  if (cnt[1] === 1 && cnt[2] === 1 && cnt[3] === 1 && cnt[4] === 1 && cnt[5] === 1 && cnt[6] === 1) {
    return { key: 'duitang', name: '对堂', points: 16, mode: 'pool' };
  }
  if (cnt[4] === 3) return { key: 'sanhong', name: '三红', points: 16, mode: 'pool' };
  for (let f = 1; f <= 6; f++) {
    if (f !== 4 && cnt[f] === 4) return { key: 'sijin', name: '四进', points: 4, mode: 'pool' };
  }
  if (cnt[5] >= 2 || cnt[6] >= 2) return { key: 'tanhua', name: '探花', points: 16, mode: 'pool' };
  if (cnt[1] >= 2 || cnt[2] >= 2 || cnt[3] >= 2) return { key: 'pangyan', name: '旁眼', points: 16, mode: 'pool' };
  if (cnt[4] === 2) return { key: 'erju', name: '二举', points: 2, mode: 'pool' };
  if (cnt[4] === 1) return { key: 'yixiu', name: '一秀', points: 1, mode: 'pool' };
  return { key: 'wu', name: '无', points: 0, mode: 'none' };
}

/* ---------- 对局状态 ---------- */
function buildTallies() {
  const list = [];
  let id = 0;
  for (const t of TALLY_TYPES) {
    for (let i = 0; i < t.count; i++) {
      list.push({ id: id++, type: t.type, name: t.name, value: t.value, owner: -1 });
    }
  }
  return list;
}

function newGame(bet) {
  return {
    bet,
    players: [
      { id: 0, name: '你', total: 0, tallyCount: 0, last: null },
      { id: 1, name: '阿海', total: 0, tallyCount: 0, last: null },
      { id: 2, name: '阿霞', total: 0, tallyCount: 0, last: null }
    ],
    tallies: buildTallies(),
    round: 1,
    turn: 0,
    active: true,
    over: null,
    awaitRoll: false,
    pending: null,
    log: []
  };
}

function ownerName(gs, owner) {
  if (owner === -1) return '筹池';
  const p = gs.players[owner];
  return p ? p.name : '筹池';
}

function poolInfo(gs) {
  return TALLY_TYPES.map(t => {
    let left = 0;
    for (const x of gs.tallies) if (x.type === t.type && x.owner === -1) left++;
    return { key: t.type, name: t.name, value: t.value, total: t.count, left };
  });
}

function poolLeftValue(gs) {
  let v = 0;
  for (const t of gs.tallies) if (t.owner === -1) v += t.value;
  return v;
}

function poolLeftCount(gs) {
  let n = 0;
  for (const t of gs.tallies) if (t.owner === -1) n++;
  return n;
}

function recalc(gs) {
  for (const p of gs.players) {
    p.total = 0;
    p.tallyCount = 0;
  }
  for (const t of gs.tallies) {
    if (t.owner < 0) continue;
    const p = gs.players[t.owner];
    if (!p) continue;
    p.total += t.value;
    p.tallyCount++;
  }
}

function publicState(gs) {
  return {
    t: 'state',
    bet: gs.bet,
    round: gs.round,
    turn: gs.turn,
    average: AVERAGE,
    totalValue: TOTAL_VALUE,
    pool: poolInfo(gs),
    poolLeft: poolLeftCount(gs),
    poolValue: poolLeftValue(gs),
    over: gs.over,
    players: gs.players.map(p => ({
      id: p.id, name: p.name, total: p.total, tallyCount: p.tallyCount,
      last: p.last ? { key: p.last.key, title: p.last.title, points: p.last.points } : null
    }))
  };
}

function makeCtx(ws, gs) {
  const ctx = {
    user: ws._user || null,
    send(obj) {
      if (ws.readyState === 1) ws.send(JSON.stringify(obj));
    },
    state() { ctx.send(publicState(gs)); },
    log(text) {
      gs.log.push(text);
      if (gs.log.length > 40) gs.log.shift();
      ctx.send({ t: 'log', text });
    }
  };
  return ctx;
}

/* ---------- 金币结算 ---------- */
function settleCoins(entries) {
  if (!entries.length) return;
  console.error('[settle]', JSON.stringify(entries));
  const gateway = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  fetch(`${gateway}/api/coins/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify({ game: 'zhuangyuan', entries })
  }).catch(() => {
    // 上报失败不影响牌局
  });
}

function finishGame(gs, ctx, reason) {
  if (gs.over) return;
  gs.active = false;
  if (gs.pending) gs.pending.finish(false);
  recalc(gs);
  const me = gs.players[0];
  const diff = me.total - AVERAGE;
  const delta = Math.round(diff / 32 * gs.bet);
  const winner = delta > 0 ? 'win' : delta < 0 ? 'lose' : 'draw';
  gs.over = {
    winner,
    reason,
    delta,
    average: AVERAGE,
    totalValue: TOTAL_VALUE,
    scores: gs.players.map(p => ({
      id: p.id, name: p.name, total: p.total, tallyCount: p.tallyCount, diff: p.total - AVERAGE
    }))
  };
  ctx.state();
  ctx.send({ t: 'over', over: gs.over });
  if (ctx.user && delta !== 0) settleCoins([{ user: ctx.user, delta }]);
}

/* ---------- 发筹 ---------- */
function applyCombo(gs, p, c) {
  const gained = [];
  if (c.mode === 'jackpot') {
    for (const t of gs.tallies) {
      if (t.owner === p.id) continue;
      gained.push({ name: t.name, value: t.value, from: ownerName(gs, t.owner) });
      t.owner = p.id;
    }
    return gained;
  }
  if (c.mode === 'steal') {
    for (const type of c.steals) {
      const t = gs.tallies.find(x => x.type === type);
      if (!t || t.owner === p.id) continue;
      gained.push({ name: t.name, value: t.value, from: ownerName(gs, t.owner) });
      t.owner = p.id;
    }
    return gained;
  }
  if (c.mode === 'pool') {
    let remaining = c.points;
    while (remaining > 0) {
      const cands = gs.tallies.filter(t => t.owner === -1 && t.value <= remaining);
      if (!cands.length) break;
      cands.sort((a, b) => b.value - a.value);
      const t = cands[0];
      t.owner = p.id;
      gained.push({ name: t.name, value: t.value, from: '筹池' });
      remaining -= t.value;
    }
  }
  return gained;
}

/* ---------- 回合驱动 ---------- */
function waitRoll(gs, ctx) {
  return new Promise(resolve => {
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (gs.pending && gs.pending.finish === finish) gs.pending = null;
      resolve(!!ok);
    };
    const timer = setTimeout(() => finish(true), ROLL_TIMEOUT);
    gs.pending = { finish };
    ctx.send({ t: 'prompt', action: 'roll', round: gs.round });
  });
}

async function doRoll(gs, ctx, p) {
  if (!gs.active || gs.over) return;
  ctx.send({ t: 'rolling', player: p.id, round: gs.round });
  await sleep(640);
  if (!gs.active || gs.over) return;

  const dice = sixDice();
  const c = combo(dice);
  const gained = applyCombo(gs, p, c);
  recalc(gs);
  const gainedPoints = gained.reduce((s, g) => s + g.value, 0);
  p.last = { key: c.key, title: c.name, points: gainedPoints };

  ctx.send({
    t: 'dice',
    player: p.id,
    dice,
    titleKey: c.key,
    title: c.name,
    points: c.points,
    gainedPoints,
    gained,
    total: p.total
  });
  const extra = gained.length
    ? gained.map(g => `${g.name}(${g.value})${g.from === '筹池' ? '' : '来自' + g.from}`).join('、')
    : '无筹可收';
  ctx.log(`${p.name} 掷出「${c.name}」：${extra}`);
  ctx.state();
  await sleep(950);

  if (c.mode === 'jackpot') finishGame(gs, ctx, 'jackpot');
}

async function playGame(gs, ctx) {
  let idx = 0;
  while (gs.active && !gs.over) {
    const p = gs.players[idx];
    gs.turn = idx;
    ctx.state();
    if (idx === 0) {
      gs.awaitRoll = true;
      const ok = await waitRoll(gs, ctx);
      gs.awaitRoll = false;
      if (!ok) return;
    } else {
      await sleep(820);
    }
    if (!gs.active || gs.over) return;
    await doRoll(gs, ctx, p);
    if (!gs.active || gs.over) return;

    if (gs.tallies.every(t => t.owner !== -1)) {
      finishGame(gs, ctx, 'pool');
      return;
    }
    idx++;
    if (idx === 3) {
      idx = 0;
      gs.round++;
      if (gs.round > MAX_ROUNDS) {
        finishGame(gs, ctx, 'rounds');
        return;
      }
    }
  }
}

/* ---------- HTTP + WS ---------- */
const server = http.createServer((req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: '/zhuangyuan/ws' });

wss.on('connection', (ws, req) => {
  ws._user = null;
  try {
    if (req && req.headers['x-user']) ws._user = decodeURIComponent(String(req.headers['x-user'])) || null;
  } catch {
    ws._user = null;
  }
  ws._game = null;

  const send = obj => {
    if (ws.readyState === 1) ws.send(JSON.stringify(obj));
  };

  send({
    t: 'ready',
    amounts: AMOUNTS,
    totalValue: TOTAL_VALUE,
    average: AVERAGE,
    tallyTypes: TALLY_TYPES.map(t => ({ key: t.type, name: t.name, value: t.value, count: t.count }))
  });

  const stopGame = () => {
    const gs = ws._game;
    if (!gs) return;
    gs.active = false;
    gs.awaitRoll = false;
    if (gs.pending) gs.pending.finish(false);
  };

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(String(raw)); } catch { return; }

    if (m.t === 'hello') {
      send({ t: 'hello', ok: true });
      return;
    }

    if (m.t === 'new') {
      const bet = AMOUNTS.includes(Number(m.bet)) ? Number(m.bet) : 25;
      stopGame();
      const gs = newGame(bet);
      ws._game = gs;
      const ctx = makeCtx(ws, gs);
      gs.ctx = ctx;
      ctx.state();
      ctx.log(`新对局开始 · 押注 ${bet} 金币 · 63 根筹`);
      ctx.log('六骰博筹，四红抢状元，筹尽后按人均 64 分结算');
      playGame(gs, ctx);
      return;
    }

    const gs = ws._game;
    if (!gs) {
      send({ t: 'error', message: '请先开始对局' });
      return;
    }
    if (gs.over) {
      send({ t: 'error', message: '本局已结束' });
      return;
    }

    if (m.t === 'roll') {
      if (gs.turn !== 0) {
        send({ t: 'error', message: '还没轮到你' });
        return;
      }
      if (!gs.pending) return;
      gs.pending.finish(true);
      return;
    }
  });

  ws.on('close', stopGame);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`状元筹服务已启动: http://127.0.0.1:${PORT}（ws /zhuangyuan/ws）`);
});

export { combo };
