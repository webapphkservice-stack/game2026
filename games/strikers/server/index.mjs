/* 打击者1945：纵版空战的赛局签发与金币结算。
   空战在客户端模拟，服务端校验“真实经过了足够时间”、限制上报得分上限，
   再按得分与首领击破发放金币，避免直接伪造成绩刷币。 */
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13023);
const HOST = '127.0.0.1';
const WS_PATH = '/strikers/ws';
const GATEWAY = (process.env.GATEWAY_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const INTERNAL_KEY = process.env.INTERNAL_KEY || '';

// 一局完整出击约 2-3 分钟；低于 30 秒说明刚起飞就结束，不计奖励。
const MIN_SORTIE_MS = 30_000;
const MAX_SORTIE_MS = 8 * 60_000;
const MIN_START_GAP_MS = 3_000;
const MAX_SCORE = 120_000;
const SCORE_PER_SEC = 800;       // 得分上限：按真实耗时折算，防止秒报高分
const COIN_SCORE = 700;          // 每 700 分折 1 金币
const MAX_BASE_COINS = 45;
const BOSS_BONUS = 10;           // 击破首领额外奖励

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
        send(ws, { t: 'error', message: '刚返航就又要出击，稍等片刻。' });
        return;
      }
      ws._lastStart = now;
      ws._session = { id: crypto.randomUUID(), startedAt: now, settled: false };
      send(ws, {
        t: 'sortie',
        sortieId: ws._session.id,
        startedAt: now,
        minSortieMs: MIN_SORTIE_MS,
      });
      return;
    }

    if (message.t === 'finish') {
      const session = ws._session;
      if (!session || session.settled || String(message.sortieId || '') !== session.id) {
        send(ws, { t: 'invalid', message: '本次出击已失效，请重新出发。' });
        return;
      }
      if (ws._rewarding) return;

      const elapsed = Date.now() - session.startedAt;
      const timeMs = integerIn(message.timeMs, 1_000, MAX_SORTIE_MS + 10_000);
      const kills = integerIn(message.kills, 0, 600);
      const rawScore = integerIn(message.score, 0, MAX_SCORE);
      const boss = message.boss === true;

      if (elapsed < MIN_SORTIE_MS) {
        send(ws, { t: 'invalid', message: '出击时间太短，本次成绩未计入。' });
        ws._session = null;
        return;
      }
      if (timeMs == null || timeMs < MIN_SORTIE_MS - 8_000 || timeMs > elapsed + 8_000 || rawScore == null || kills == null) {
        send(ws, { t: 'invalid', message: '成绩校验未通过，金币未发放。' });
        ws._session = null;
        return;
      }

      // 得分上限随真实耗时增长：短时间内的异常高分会被压回合理区间。
      const cappedScore = Math.min(rawScore, Math.floor((elapsed / 1000) * SCORE_PER_SEC), MAX_SCORE);
      const base = Math.min(MAX_BASE_COINS, Math.floor(cappedScore / COIN_SCORE));
      const bossBonus = boss && cappedScore >= 4_000 ? BOSS_BONUS : 0;
      const delta = base + bossBonus;

      session.settled = true;
      ws._rewarding = true;

      try {
        if (!ws._user) {
          send(ws, { t: 'reward', delta: 0, base: 0, bossBonus: 0, balance: null, message: '登录后才能领取金币。' });
          return;
        }
        await queueReward(ws._user, async () => {
          await gatewayRequest('/api/coins/settle', {
            game: 'strikers',
            entries: [{ user: ws._user, delta }],
          });
          const balance = await queryBalance(ws._user).catch(() => null);
          send(ws, { t: 'reward', delta, base, bossBonus, balance });
        });
      } catch (err) {
        console.error('[strikers] 结算失败:', err && err.message);
        send(ws, { t: 'invalid', message: '金币结算失败，请稍后再出击一次。' });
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
  console.log(`打击者1945服务已启动: http://${HOST}:${PORT}${WS_PATH}`);
});
