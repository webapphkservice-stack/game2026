/* 头文字D·秋名山：单机夜跑赛道的赛程签发与金币结算。
   赛道模拟在客户端完成，服务端只校验“真实经过了足够时间”并按名次发奖，避免直接伪造成绩刷金币。 */
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13022);
const HOST = '127.0.0.1';
const WS_PATH = '/initiald/ws';
const GATEWAY = (process.env.GATEWAY_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const INTERNAL_KEY = process.env.INTERNAL_KEY || '';

// 一局秋名山约 80-100 秒；低于该时长说明进度异常，直接判为无效。
const MIN_RACE_MS = 55_000;
const MAX_RACE_MS = 300_000;
const MIN_START_GAP_MS = 3_000;
const RANK_REWARD = [45, 30, 20, 12]; // 第 1-4 名基础金币
const DRIFT_UNIT = 2_500; // 每 2500 漂移分折算 1 金币
const MAX_DRIFT_BONUS = 15;
const MAX_DRIFT = 100_000; // 上报漂移分上限

function send(ws, message) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(message)); } catch { /* 连接关闭时忽略 */ }
  }
}

async function gatewayRequest(path, payload) {
  const response = await fetch(`${GATEWAY}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': INTERNAL_KEY },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  const raw = await response.text();
  let data = null;
  if (raw) {
    try { data = JSON.parse(raw); } catch { /* 交给调用方按需处理 */ }
  }
  if (!response.ok || (data && data.ok === false)) throw new Error(`网关 ${path} 返回 ${response.status}`);
  return data;
}

async function queryBalance(user) {
  const data = await gatewayRequest('/api/coins/balance', { user });
  const coins = Number(data && data.coins);
  return Number.isFinite(coins) ? coins : null;
}

// 同一用户的奖励串行写入，避免同一账号多开连接时互相覆盖余额。
const rewardQueues = new Map();
function queueReward(user, task) {
  const previous = rewardQueues.get(user) || Promise.resolve();
  const operation = previous.catch(() => {}).then(task);
  rewardQueues.set(user, operation);
  operation.then(
    () => { if (rewardQueues.get(user) === operation) rewardQueues.delete(user); },
    () => { if (rewardQueues.get(user) === operation) rewardQueues.delete(user); },
  );
  return operation;
}

function integerIn(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

const server = http.createServer((req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: WS_PATH });

wss.on('connection', (ws, req) => {
  // 网关注入的登录用户名（URL 编码），金币归属只认它。
  ws._user = null;
  try {
    if (req && req.headers['x-user']) ws._user = decodeURIComponent(String(req.headers['x-user'])) || null;
  } catch {
    ws._user = null;
  }
  ws._session = null;
  ws._lastStart = 0;
  ws._rewarding = false;

  send(ws, { t: 'welcome', user: ws._user });
  if (!ws._user) return;
  queryBalance(ws._user)
    .then(coins => { if (coins != null) send(ws, { t: 'balance', coins }); })
    .catch(() => { /* 余额查询失败不阻塞进入游戏 */ });

  ws.on('message', async raw => {
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (!message || typeof message !== 'object') return;

    if (message.t === 'hello') {
      send(ws, { t: 'hello', ok: true, user: ws._user });
      return;
    }

    if (message.t === 'start') {
      const now = Date.now();
      if (now - ws._lastStart < MIN_START_GAP_MS) {
        send(ws, { t: 'error', message: '刚出发就又回来了，稍等片刻再跑。' });
        return;
      }
      ws._lastStart = now;
      ws._session = { id: crypto.randomUUID(), startedAt: now, settled: false };
      send(ws, {
        t: 'race',
        raceId: ws._session.id,
        startedAt: now,
        minRaceMs: MIN_RACE_MS,
      });
      return;
    }

    if (message.t === 'finish') {
      const session = ws._session;
      if (!session || session.settled || String(message.raceId || '') !== session.id) {
        send(ws, { t: 'invalid', message: '本局赛程已失效，请重新出发。' });
        return;
      }
      if (ws._rewarding) return;

      const elapsed = Date.now() - session.startedAt;
      const timeMs = integerIn(message.timeMs, 1_000, MAX_RACE_MS + 5_000);
      const rank = integerIn(message.rank, 1, 4);
      const driftRaw = Number(message.drift);
      const drift = Number.isFinite(driftRaw) ? Math.max(0, Math.min(MAX_DRIFT, Math.round(driftRaw))) : 0;

      // 节奏校验：真实耗时不足、或上报用时与真实耗时明显不符，都不发奖。
      if (elapsed < MIN_RACE_MS) {
        send(ws, { t: 'invalid', message: '这一局的用时对不上，成绩未计入。' });
        ws._session = null;
        return;
      }
      if (timeMs == null || timeMs < MIN_RACE_MS - 5_000 || timeMs > elapsed + 5_000 || rank == null) {
        send(ws, { t: 'invalid', message: '成绩校验未通过，金币未发放。' });
        ws._session = null;
        return;
      }

      session.settled = true;
      ws._rewarding = true;
      const base = RANK_REWARD[rank - 1];
      const driftBonus = Math.min(MAX_DRIFT_BONUS, Math.floor(drift / DRIFT_UNIT));
      const delta = base + driftBonus;

      try {
        if (!ws._user) {
          send(ws, { t: 'reward', delta: 0, base, driftBonus, balance: null, message: '登录后才能领取金币。' });
          return;
        }
        await queueReward(ws._user, async () => {
          await gatewayRequest('/api/coins/settle', {
            game: 'initiald',
            entries: [{ user: ws._user, delta }],
          });
          const balance = await queryBalance(ws._user).catch(() => null);
          send(ws, { t: 'reward', delta, base, driftBonus, balance });
        });
      } catch (err) {
        console.error('[initiald] 结算失败:', err && err.message);
        send(ws, { t: 'invalid', message: '金币结算失败，请稍后再跑一局。' });
      } finally {
        ws._rewarding = false;
        ws._session = null;
      }
      return;
    }
  });

  ws.on('close', () => {
    ws._session = null;
  });
});

server.listen(PORT, HOST, () => {
  console.log(`头文字D服务已启动: http://${HOST}:${PORT}${WS_PATH}`);
});
