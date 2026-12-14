/* 赛马：服务端权威的投注赛马厅 —— 生成马匹与赔率、模拟赛果、结算金币 */
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13014);

// 13 匹马池：skin 对应素材目录 assets/horses/c{skin} 的毛色帧动画
const HORSES = [
  { skin: 1, name: '奶茶' },
  { skin: 2, name: '勇王' },
  { skin: 3, name: '晴儿' },
  { skin: 4, name: '闪电' },
  { skin: 5, name: '如意' },
  { skin: 6, name: '小跑堂' },
  { skin: 7, name: '追风' },
  { skin: 8, name: '胡萝卜' },
  { skin: 9, name: '汤圆' },
  { skin: 10, name: '飞毛腿' },
  { skin: 11, name: '麦芽' },
  { skin: 12, name: '夜奔' },
  { skin: 13, name: '雪球' }
];
// 号码牌颜色：前 6 色沿用旧配色，后 7 色为新增
const COLORS = [
  0x3b6fd4, 0xd45a3b, 0x3bd46f, 0xd4a53b, 0x9b3bd4, 0x3bc4d4,
  0xd43b4d, 0xd43b8a, 0x8ad43b, 0x3bd4a5, 0x3b4dd4, 0xd4d33b, 0x8a5a2b
];
const AMOUNTS = [10, 25, 50, 100];

// 13 匹马全部同场出赛：随机权重 → 概率 → 赔率（约 92% 返还）
function makeRace() {
  const horses = [];
  let sum = 0;
  for (let i = 0; i < HORSES.length; i++) {
    const w = 2 + Math.floor(Math.random() * 8); // 2..9
    sum += w;
    // 第 i 泳道固定出赛 skin=i+1 的马；id 为出场序 1..13（协议不变）
    horses.push({ id: i + 1, name: HORSES[i].name, color: COLORS[i], skin: i + 1, weight: w });
  }
  for (const h of horses) {
    const p = h.weight / sum;
    h.odds = Math.max(1.4, Math.round((0.92 / p) * 10) / 10);
    delete h.weight;
  }
  return { horses };
}

// 按 1/赔率 归一概率不放回抽出全部 13 名
function simulate(race) {
  const pool = race.horses.map(h => ({ id: h.id, p: 1 / h.odds }));
  const ranking = [];
  let total = pool.reduce((s, x) => s + x.p, 0);
  while (pool.length) {
    let r = Math.random() * total;
    let idx = 0;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i].p;
      if (r <= 0) { idx = i; break; }
    }
    ranking.push(pool[idx].id);
    total -= pool[idx].p;
    pool.splice(idx, 1);
  }
  return ranking;
}

// 金币结算：照麻将/填大坑约定上报网关（服务端可信来源）
function settleCoins(entries) {
  if (!entries.length) return;
  console.error('[settle]', JSON.stringify(entries));
  const gateway = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  fetch(`${gateway}/api/coins/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify({ game: 'saima', entries }),
  }).catch(() => {
    // 上报失败不影响对局
  });
}

const server = http.createServer((req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: '/saima/ws' });

wss.on('connection', (ws, req) => {
  ws._user = null; // 网关注入的登录用户名（URL 编码），用于金币归属
  try {
    if (req && req.headers['x-user']) ws._user = decodeURIComponent(String(req.headers['x-user'])) || null;
  } catch {
    ws._user = null;
  }
  ws._race = makeRace();
  ws._raceId = 1;
  ws._betRaceId = null;
  ws._raceReady = true;

  ws.send(JSON.stringify({ t: 'race', raceId: ws._raceId, horses: ws._race.horses }));

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.t === 'hello') {
      ws.send(JSON.stringify({ t: 'hello', ok: true }));
      return;
    }
    if (m.t === 'bet') {
      // 以 raceId 幂等：同一场的重复/连发下注全部拒绝，直到客户端明确进入下一场
      if (!ws._raceReady || ws._betRaceId === ws._raceId || (m.raceId != null && Number(m.raceId) !== ws._raceId)) {
        ws.send(JSON.stringify({ t: 'error', message: '本场已下注，请等待下一场' }));
        return;
      }
      const amount = Number(m.amount);
      const horseId = Number(m.horseId);
      if (!AMOUNTS.includes(amount)) { ws.send(JSON.stringify({ t: 'error', message: '下注金额无效' })); return; }
      const horse = ws._race.horses.find(h => h.id === horseId);
      if (!horse) { ws.send(JSON.stringify({ t: 'error', message: '请选择一匹马' })); return; }

      ws._betRaceId = ws._raceId;
      const bet = amount;
      const ranking = simulate(ws._race);
      const win = ranking[0] === horseId;
      const payout = win ? Math.round(bet * horse.odds) : 0;
      const delta = payout - bet;

      const entries = [];
      if (ws._user && delta !== 0) entries.push({ user: ws._user, delta });
      if (entries.length) settleCoins(entries);

      ws.send(JSON.stringify({
        t: 'result',
        raceId: ws._raceId,
        ranking,
        horseId,
        horseName: horse.name,
        odds: horse.odds,
        bet,
        payout,
        delta,
      }));

      // 先备好下一场；等客户端动画结束明确请求后再下发，期间禁止任何新下注
      ws._race = makeRace();
      ws._raceId++;
      ws._raceReady = false;
      return;
    }
    if (m.t === 'nextRace') {
      ws._raceReady = true;
      ws.send(JSON.stringify({ t: 'race', raceId: ws._raceId, horses: ws._race.horses }));
      return;
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`赛马服务已启动: http://127.0.0.1:${PORT}（ws /ws）`);
});
