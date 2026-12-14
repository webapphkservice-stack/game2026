/* 水果机：服务端权威的 24 格跑灯开奖 —— 固定权重抽取、LUCKY 送灯、比倍猜大小、金币结算 */
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13015);

// 8 种可押图案：mult 为停在大图案格的返还倍数（含本金）
const SYMBOLS = [
  { key: 'bar', name: 'BAR', mult: 100 },
  { key: 'seven', name: '双七', mult: 40 },
  { key: 'star', name: '星星', mult: 30 },
  { key: 'melon', name: '西瓜', mult: 20 },
  { key: 'bell', name: '铃铛', mult: 20 },
  { key: 'mango', name: '芒果', mult: 15 },
  { key: 'orange', name: '橙子', mult: 10 },
  { key: 'apple', name: '苹果', mult: 5 }
];
const MULT = {};
for (const s of SYMBOLS) MULT[s.key] = s.mult;

// 外圈 24 格：type = big(大图案格) / small(小图案格 ×3) / smallbar(小BAR格 ×50) / lucky(LUCKY格)
// weight 为整数抽取权重（理论返还约 95%，各图案已按固定权重配平）
const CELLS = [
  { type: 'big', sym: 'bar', mult: 100, weight: 1444 },
  { type: 'small', sym: 'apple', mult: 3, weight: 10000 },
  { type: 'big', sym: 'melon', mult: 20, weight: 3552 },
  { type: 'small', sym: 'seven', mult: 3, weight: 10000 },
  { type: 'lucky', sym: null, mult: 0, weight: 5000 },
  { type: 'big', sym: 'bell', mult: 20, weight: 3552 },
  { type: 'small', sym: 'orange', mult: 3, weight: 10000 },
  { type: 'big', sym: 'star', mult: 30, weight: 4646 },
  { type: 'small', sym: 'apple', mult: 3, weight: 10000 },
  { type: 'smallbar', sym: 'bar', mult: 50, weight: 600 },
  { type: 'big', sym: 'mango', mult: 15, weight: 5291 },
  { type: 'small', sym: 'melon', mult: 3, weight: 10000 },
  { type: 'big', sym: 'apple', mult: 5, weight: 12207 },
  { type: 'small', sym: 'star', mult: 3, weight: 10000 },
  { type: 'lucky', sym: null, mult: 0, weight: 5000 },
  { type: 'big', sym: 'orange', mult: 10, weight: 8770 },
  { type: 'small', sym: 'bell', mult: 3, weight: 10000 },
  { type: 'big', sym: 'seven', mult: 40, weight: 3484 },
  { type: 'small', sym: 'mango', mult: 3, weight: 10000 },
  { type: 'small', sym: 'orange', mult: 3, weight: 10000 },
  { type: 'small', sym: 'melon', mult: 3, weight: 10000 },
  { type: 'small', sym: 'apple', mult: 3, weight: 10000 },
  { type: 'small', sym: 'bell', mult: 3, weight: 10000 },
  { type: 'small', sym: 'mango', mult: 3, weight: 10000 }
];

const MAX_PER = 99; // 每种图案 0..99 金豆
const MAX_BET = MAX_PER * SYMBOLS.length; // 792
const LUCKY_POOL = CELLS.map((c, i) => ({ c, i })).filter(x => x.c.mult > 0 && x.c.mult <= 20); // LUCKY 送灯候选格

function pickCell() {
  let total = 0;
  for (const c of CELLS) total += c.weight;
  let r = Math.random() * total;
  for (let i = 0; i < CELLS.length; i++) {
    r -= CELLS[i].weight;
    if (r < 0) return i;
  }
  return CELLS.length - 1;
}

// 结算一格：押中该格图案的金豆按倍数返还（含本金）
function payCell(cellIdx, bets) {
  const cell = CELLS[cellIdx];
  if (!cell || cell.type === 'lucky' || !cell.sym) return 0;
  const bet = bets[cell.sym] || 0;
  return bet > 0 ? bet * cell.mult : 0;
}

// 金币结算：照赛马/麻将约定上报网关（服务端可信来源）
async function settleCoins(entries) {
  if (!entries.length) return;
  try {
    await gatewayPost('/api/coins/settle', { game: 'fruit', entries });
  } catch {}
}

function gatewayPost(path, payload) {
  const gateway = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  return fetch(`${gateway}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify(payload)
  });
}

async function getBalance(user) {
  if (!user) return Infinity; // 直连测试/未注入用户时不限制
  try {
    const r = await gatewayPost('/api/coins/balance', { user });
    if (!r.ok) return null;
    const data = await r.json();
    return Number.isFinite(Number(data.coins)) ? Number(data.coins) : null;
  } catch {
    return null;
  }
}

const server = http.createServer((req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: '/fruit/ws' });

wss.on('connection', (ws, req) => {
  ws._user = null;
  try {
    if (req && req.headers['x-user']) ws._user = decodeURIComponent(String(req.headers['x-user'])) || null;
  } catch {
    ws._user = null;
  }

  ws.send(JSON.stringify({ t: 'config', symbols: SYMBOLS, cells: CELLS.map(c => ({ type: c.type, sym: c.sym, mult: c.mult })) }));

  ws._gamble = null; // { stake, win }：仅允许对上次 spin 的派奖连续比倍
  ws._busy = false;

  ws.on('message', async (raw) => {
    let m;
    try { m = JSON.parse(String(raw)); } catch { return; }

    if (m.t === 'hello') {
      ws.send(JSON.stringify({ t: 'hello', ok: true }));
      return;
    }

    if (m.t === 'spin') {
      if (ws._busy) return;
      ws._busy = true;
      try {
      const balance = await getBalance(ws._user);
      if (balance === null) {
        ws.send(JSON.stringify({ t: 'error', message: '余额校验失败，请稍后再试' }));
        return;
      }
      const bets = {};
      let betTotal = 0;
      for (const s of SYMBOLS) {
        const raw = m.bets && Object.prototype.hasOwnProperty.call(m.bets, s.key) ? m.bets[s.key] : 0;
        const v = Math.floor(Number(raw));
        if (!Number.isFinite(v) || v < 0 || v > MAX_PER) {
          ws.send(JSON.stringify({ t: 'error', message: '押注无效：每种图案 0-99 金豆' }));
          return;
        }
        bets[s.key] = v;
        betTotal += v;
      }
      if (betTotal <= 0 || betTotal > MAX_BET) {
        ws.send(JSON.stringify({ t: 'error', message: '请先押注（最多 792 金豆）' }));
        return;
      }
      if (balance < betTotal) {
        ws.send(JSON.stringify({ t: 'error', message: '金豆不足' }));
        return;
      }

      const stop = pickCell();
      const wins = []; // 每盏灯：{cell, sym, mult, amount}
      const main = payCell(stop, bets);
      if (main > 0) wins.push({ cell: stop, sym: CELLS[stop].sym, mult: CELLS[stop].mult, amount: main });

      let lucky = [];
      let payout = main;
      if (CELLS[stop].type === 'lucky') {
        const n = 2 + Math.floor(Math.random() * 3); // 送 2-4 盏灯
        for (let k = 0; k < n; k++) {
          const cellIdx = LUCKY_POOL[Math.floor(Math.random() * LUCKY_POOL.length)].i;
          const amt = payCell(cellIdx, bets);
          lucky.push(cellIdx);
          if (amt > 0) wins.push({ cell: cellIdx, sym: CELLS[cellIdx].sym, mult: CELLS[cellIdx].mult, amount: amt });
          payout += amt;
        }
      }

      const delta = payout - betTotal;
      const entries = [];
      if (ws._user && delta !== 0) entries.push({ user: ws._user, delta });
      if (entries.length) await settleCoins(entries);

      ws._gamble = payout > 0 ? { stake: payout } : null;
      ws.send(JSON.stringify({ t: 'result', stop, lucky, wins, betTotal, payout, delta }));
      } finally {
        ws._busy = false;
      }
      return;
    }

    if (m.t === 'gamble') {
      if (ws._busy || !ws._gamble) {
        ws.send(JSON.stringify({ t: 'error', message: '请先中奖后再比倍' }));
        return;
      }
      const pick = m.pick === 'small' || m.pick === 'big' ? m.pick : null;
      const stake = Math.floor(Number(m.stake));
      if (!pick) { ws.send(JSON.stringify({ t: 'error', message: '请选择大或小' })); return; }
      if (!Number.isFinite(stake) || stake <= 0 || stake > 50000 || stake !== ws._gamble.stake) {
        ws.send(JSON.stringify({ t: 'error', message: '比倍金豆必须等于本次奖金' }));
        return;
      }
      ws._busy = true;
      try {
      // 奖金已经在 spin 时入账，连续比倍的本金就是上一轮奖金，不能再要求余额覆盖一次
      const num = 1 + Math.floor(Math.random() * 13); // 1-13 等概率；小1-6 大8-13，7 通杀
      const win = num !== 7 && ((num <= 6) === (pick === 'small'));
      const delta = win ? stake : -stake;
      const entries = [];
      if (ws._user && delta !== 0) entries.push({ user: ws._user, delta });
      if (entries.length) await settleCoins(entries);
      // 赢了可用翻倍后的奖金继续；输了或通杀后必须重新 spin
      ws._gamble = win ? { stake: stake * 2 } : null;
      ws.send(JSON.stringify({ t: 'gamble', num, pick, win, stake, delta }));
      } finally {
        ws._busy = false;
      }
      return;
    }

    if (m.t === 'collect') {
      ws._gamble = null;
      return;
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`水果机服务已启动: http://127.0.0.1:${PORT}（ws /fruit/ws）`);
});
