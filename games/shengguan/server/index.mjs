/* 升官图：3 人局 · 36 格蛇形官道 · 单骰晋升 · 先至太师者胜 */
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13019);

const AMOUNTS = [10, 25, 50, 100];
const MAX_ROUNDS = Number(process.env.MAX_ROUNDS || 30);
const ROLL_TIMEOUT = 30000;
const LAST = 35;

/* ---------- 官道：0 白丁 → 35 太师 ---------- */
const CELLS = [
  { name: '白丁', rank: '无品', effect: { type: 'start' } },
  { name: '童生', rank: '未入流' },
  { name: '秀才', rank: '未入流' },
  { name: '增生', rank: '未入流' },
  { name: '附生', rank: '未入流' },
  { name: '廪生', rank: '未入流' },
  { name: '贡生', rank: '未入流', effect: { type: 'promote', n: 2 } },
  { name: '监生', rank: '未入流' },
  { name: '举人', rank: '未入流', effect: { type: 'salary', n: 3 } },
  { name: '副榜', rank: '未入流', effect: { type: 'demote', n: 2 } },
  { name: '贡士', rank: '未入流' },
  { name: '进士', rank: '正七品' },
  { name: '庶吉士', rank: '正七品', effect: { type: 'rest', n: 1 } },
  { name: '翰林编修', rank: '正七品', effect: { type: 'salary', n: 4 } },
  { name: '检讨', rank: '从七品', effect: { type: 'demote', n: 2 } },
  { name: '主簿', rank: '正九品' },
  { name: '县丞', rank: '正八品', effect: { type: 'demote', n: 3 } },
  { name: '知县', rank: '正七品' },
  { name: '州同', rank: '从六品', effect: { type: 'salary', n: 5 } },
  { name: '通判', rank: '正六品' },
  { name: '同知', rank: '正五品' },
  { name: '知州', rank: '从五品', effect: { type: 'demote', n: 4 } },
  { name: '员外郎', rank: '从五品' },
  { name: '郎中', rank: '正五品', effect: { type: 'salary', n: 6 } },
  { name: '知府', rank: '从四品' },
  { name: '盐运使', rank: '从三品', effect: { type: 'demote', n: 3 } },
  { name: '道员', rank: '正四品', effect: { type: 'promote', n: 2 } },
  { name: '按察使', rank: '正三品', effect: { type: 'salary', n: 8 } },
  { name: '布政使', rank: '从二品' },
  { name: '巡抚', rank: '从二品', effect: { type: 'demote', n: 4 } },
  { name: '总督', rank: '正二品', effect: { type: 'salary', n: 10 } },
  { name: '尚书', rank: '从一品', effect: { type: 'promote', n: 2 } },
  { name: '协办大学士', rank: '从一品' },
  { name: '大学士', rank: '正一品' },
  { name: '太保', rank: '正一品' },
  { name: '太师', rank: '正一品', effect: { type: 'end' } }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 对局状态 ---------- */
function newGame(bet) {
  return {
    bet,
    players: [
      { id: 0, name: '你', pos: 0, merit: 0, skip: 0, last: null },
      { id: 1, name: '阿福', pos: 0, merit: 0, skip: 0, last: null },
      { id: 2, name: '阿贵', pos: 0, merit: 0, skip: 0, last: null }
    ],
    round: 1,
    turn: 0,
    active: true,
    over: null,
    awaitRoll: false,
    pending: null,
    log: []
  };
}

function publicState(gs) {
  return {
    t: 'state',
    bet: gs.bet,
    round: gs.round,
    maxRounds: MAX_ROUNDS,
    turn: gs.turn,
    players: gs.players.map(p => ({
      id: p.id, name: p.name, pos: p.pos, merit: p.merit, skip: p.skip,
      title: CELLS[p.pos].name, rank: CELLS[p.pos].rank
    })),
    over: gs.over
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
    body: JSON.stringify({ game: 'shengguan', entries })
  }).catch(() => {
    // 上报失败不影响对局
  });
}

/* ---------- 走位 ---------- */
function walk(from, to, path) {
  const dir = to >= from ? 1 : -1;
  let p = from;
  for (let i = 0; i < 80; i++) {
    p += dir;
    if (dir > 0 && p > LAST) p = LAST;
    if (dir < 0 && p < 0) p = 0;
    path.push(p);
    if (p === to) break;
    if ((dir > 0 && p >= LAST) || (dir < 0 && p <= 0)) break;
  }
}

function rankKey(p) {
  return p.pos + ':' + p.merit;
}

function finishGame(gs, ctx, reason) {
  if (gs.over) return;
  gs.active = false;
  if (gs.pending) gs.pending.finish(false);

  const sorted = gs.players.slice().sort((a, b) => b.pos - a.pos || b.merit - a.merit);
  const topKey = rankKey(sorted[0]);
  const botKey = rankKey(sorted[sorted.length - 1]);
  const topCount = gs.players.filter(p => rankKey(p) === topKey).length;
  const botCount = gs.players.filter(p => rankKey(p) === botKey).length;
  const me = gs.players[0];
  const myKey = rankKey(me);

  let delta = 0;
  if (myKey === topKey && topCount === 1) delta = gs.bet;
  else if (myKey === botKey && botCount === 1) delta = -gs.bet;
  const winner = delta > 0 ? 'win' : delta < 0 ? 'lose' : 'draw';

  gs.over = {
    winner,
    reason,
    delta,
    bet: gs.bet,
    top: sorted[0].name,
    scores: sorted.map(p => ({
      id: p.id, name: p.name, pos: p.pos, merit: p.merit,
      title: CELLS[p.pos].name, rank: CELLS[p.pos].rank
    }))
  };
  ctx.state();
  ctx.send({ t: 'over', over: gs.over });
  if (ctx.user && delta !== 0) settleCoins([{ user: ctx.user, delta }]);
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

  const value = 1 + Math.floor(Math.random() * 6);
  const from = p.pos;
  const path = [];
  const diceTo = Math.min(LAST, from + value);
  walk(from, diceTo, path);

  let pos = diceTo;
  const cell = CELLS[pos];
  let effect = null;
  let meritGain = 0;
  let skip = 0;

  if (cell.effect) {
    const e = cell.effect;
    if (e.type === 'promote') {
      const to = Math.min(LAST, pos + e.n);
      walk(pos, to, path);
      pos = to;
      effect = { type: 'promote', n: e.n, from: diceTo, to };
    } else if (e.type === 'demote') {
      const to = Math.max(0, pos - e.n);
      walk(pos, to, path);
      pos = to;
      effect = { type: 'demote', n: e.n, from: diceTo, to };
    } else if (e.type === 'salary') {
      meritGain = e.n;
      effect = { type: 'salary', n: e.n, from: diceTo, to: diceTo };
    } else if (e.type === 'rest') {
      skip = 1;
      p.skip = 1;
      effect = { type: 'rest', n: 1, from: diceTo, to: diceTo };
    } else if (e.type === 'end') {
      effect = { type: 'end', n: 0, from: diceTo, to: diceTo };
    } else if (e.type === 'start') {
      effect = { type: 'start', n: 0, from: diceTo, to: diceTo };
    }
  }

  p.pos = pos;
  p.merit += meritGain;
  p.last = { title: CELLS[pos].name };
  const reachedEnd = pos >= LAST;
  if (reachedEnd) effect = { type: 'end', n: 0, from: diceTo, to: pos };

  ctx.send({
    t: 'dice',
    player: p.id,
    value,
    from,
    path,
    to: pos,
    pos,
    merit: p.merit,
    meritGain,
    skip,
    effect,
    cell: { name: CELLS[pos].name, rank: CELLS[pos].rank }
  });

  const land = CELLS[diceTo];
  let text = `${p.name} 掷出 ${value} 点，落脚「${land.name}」`;
  if (effect && effect.type === 'promote') text += `，升迁 ${effect.n} 格至「${CELLS[pos].name}」`;
  else if (effect && effect.type === 'demote') text += `，贬谪 ${effect.n} 格至「${CELLS[pos].name}」`;
  else if (effect && effect.type === 'salary') text += `，俸禄功勋 +${effect.n}`;
  else if (effect && effect.type === 'rest') text += '，留馆庶吉士，停一回合';
  else if (effect && effect.type === 'end') text += '，官拜太师！';
  ctx.log(text);
  ctx.state();
  await sleep(950);

  if (reachedEnd) finishGame(gs, ctx, 'taishi');
}

async function playGame(gs, ctx) {
  let idx = 0;
  while (gs.active && !gs.over) {
    const p = gs.players[idx];
    gs.turn = idx;

    if (p.skip > 0) {
      p.skip--;
      ctx.log(`${p.name} 停一回合`);
      ctx.state();
      await sleep(760);
      if (!gs.active || gs.over) return;
    } else {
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

const wss = new WebSocketServer({ server, path: '/shengguan/ws' });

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
    maxRounds: MAX_ROUNDS,
    last: LAST,
    board: CELLS.map(c => ({
      name: c.name,
      rank: c.rank,
      effect: c.effect ? { type: c.effect.type, n: c.effect.n || 0 } : null
    }))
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
      ctx.log(`新对局开始 · 押注 ${bet} 金币 · 三十轮内先至太师者胜`);
      ctx.log('掷骰沿蛇形官道前行，升迁、贬谪、俸禄、留馆各有际遇');
      playGame(gs, ctx);
      return;
    }

    if (m.t === 'quit') {
      stopGame();
      ws._game = null;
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
  console.log(`升官图服务已启动: http://127.0.0.1:${PORT}（ws /shengguan/ws）`);
});

export { CELLS };
