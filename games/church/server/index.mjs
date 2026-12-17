/* 安静教堂：多人移动、落座、祷告、聊天、蜡烛与心愿；奉献仅消耗金币，没有任何返还。 */
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13021);
const HOST = '127.0.0.1';
const WS_PATH = '/church/ws';
const MAX_PLAYERS = 28;
const MAX_SEAT = 23;
const MAX_CHAT = 20;
const MAX_CANDLES = 24;
const MAX_PRAYERS = 24;
const OFFERING_AMOUNTS = new Set([10, 50, 100]);

// games/church/server/index.mjs -> 仓库根目录/data/church.json
const DATA_FILE = fileURLToPath(new URL('../../../data/church.json', import.meta.url));
const DATA_DIR = path.dirname(DATA_FILE);
const GATEWAY = (process.env.GATEWAY_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const INTERNAL_KEY = process.env.INTERNAL_KEY || '';

// 清理控制字符；按 Unicode 码点截断，避免把中文或 emoji 截成半个字符。
function cleanText(value, maxLength) {
  const cleaned = String(value ?? '').replace(/[\p{Cc}\u2028\u2029]/gu, '').trim();
  return Array.from(cleaned).slice(0, maxLength).join('');
}

function send(ws, message) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify(message)); } catch { /* 连接正在关闭时忽略发送失败 */ }
  }
}

function sendError(client, message) {
  send(client.ws, { t: 'error', message });
}

class ClientError extends Error {}

// ---------- 持久化：只保存蜡烛和心愿，聊天只存在内存中 ----------
let candles = [];
let prayers = [];
let dataQueue = Promise.resolve();

function validId(value) {
  if (typeof value === 'string' && value.trim()) return value.slice(0, 100);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function restoreCandle(value) {
  if (!value || typeof value !== 'object') return null;
  const id = validId(value.id);
  const name = typeof value.name === 'string' ? cleanText(value.name, 24) : '';
  const color = value.color;
  if (!id || !name || !Number.isInteger(color) || color < 0 || color > 3 || !Number.isFinite(value.at)) {
    return null;
  }
  // 只保留公开字段，历史数据里即使有 user 等内部字段也不会继续写出。
  return { id, name, color, at: value.at };
}

function restorePrayer(value) {
  if (!value || typeof value !== 'object') return null;
  const id = validId(value.id);
  const text = typeof value.text === 'string' ? cleanText(value.text, 100) : '';
  if (!id || !text || !Number.isFinite(value.at)) return null;
  const storedName = typeof value.name === 'string' ? cleanText(value.name, 24) : '';
  const user = typeof value.user === 'string' && value.user ? value.user : null;
  return {
    id,
    name: storedName || '匿名访客',
    text,
    anon: value.anon === true,
    at: value.at,
    user, // 仅供服务端判断删除权限和 mine，绝不出现在公开协议中
  };
}

async function loadData() {
  let raw;
  try {
    raw = JSON.parse(await fsp.readFile(DATA_FILE, 'utf8'));
  } catch (err) {
    if (err && err.code !== 'ENOENT') console.warn('[church] 数据文件读取失败，将使用空数据：', err.message);
    return;
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    console.warn('[church] 数据文件格式无效，将使用空数据');
    return;
  }
  if (Array.isArray(raw.candles)) {
    candles = raw.candles.map(restoreCandle).filter(Boolean).slice(-MAX_CANDLES);
  } else if (raw.candles !== undefined) {
    console.warn('[church] candles 不是数组，已忽略');
  }
  if (Array.isArray(raw.prayers)) {
    prayers = raw.prayers.map(restorePrayer).filter(Boolean).slice(-MAX_PRAYERS);
  } else if (raw.prayers !== undefined) {
    console.warn('[church] prayers 不是数组，已忽略');
  }
}

async function writeDataFile() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const temporary = `${DATA_FILE}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(
      temporary,
      JSON.stringify({ candles, prayers }, null, 2) + '\n',
      { encoding: 'utf8', mode: 0o600 },
    );
    // 同目录临时文件 + rename，避免进程中断时留下半截 JSON。
    await fsp.rename(temporary, DATA_FILE);
  } finally {
    await fsp.unlink(temporary).catch(() => {});
  }
}

// 串行执行“修改内存 -> 原子落盘”；失败时回滚本次修改，且成功后才广播。
function commitData(mutator) {
  const operation = dataQueue.then(async () => {
    const oldCandles = candles.slice();
    const oldPrayers = prayers.slice();
    try {
      const result = await mutator();
      await writeDataFile();
      return result;
    } catch (err) {
      candles = oldCandles;
      prayers = oldPrayers;
      throw err;
    }
  });
  // 队列尾部始终吸收失败，避免一次磁盘错误阻塞后续操作。
  dataQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

// ---------- 网关金币接口 ----------
async function postGateway(path, payload) {
  const response = await fetch(`${GATEWAY}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-internal-key': INTERNAL_KEY,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });

  const raw = await response.text();
  let data = null;
  if (raw) {
    try { data = JSON.parse(raw); } catch { /* 由调用方按接口需要校验 */ }
  }
  if (!response.ok || (data && data.ok === false)) {
    const err = new Error(`网关 ${path} 返回 ${response.status}`);
    err.gatewayStatus = response.status;
    throw err;
  }
  return data;
}

async function queryBalance(user) {
  const data = await postGateway('/api/coins/balance', { user });
  const coins = Number(data && data.coins);
  if (!Number.isFinite(coins) || coins < 0) throw new Error('余额响应无效');
  return coins;
}

// ---------- 在线玩家与公开状态 ----------
const players = new Map(); // connection id -> client
const chat = []; // 仅保留最近 20 条公开聊天
const bellTimes = new Map(); // 登录用户跨连接共用钟声冷却
let colorSequence = 0;

function publicPlayer(client) {
  return {
    id: client.id,
    name: client.name,
    x: client.x,
    y: client.y,
    seat: client.seat,
    pose: client.pose,
    color: client.color,
  };
}

function allPlayers() {
  return Array.from(players.values(), publicPlayer);
}

function publicCandle(candle) {
  return { id: candle.id, name: candle.name, color: candle.color, at: candle.at };
}

function publicPrayer(candlePrayer, client) {
  return {
    id: candlePrayer.id,
    name: candlePrayer.anon ? '匿名访客' : candlePrayer.name,
    text: candlePrayer.text,
    anon: candlePrayer.anon,
    at: candlePrayer.at,
    mine: !!(client.user && candlePrayer.user === client.user),
  };
}

function welcomePrayers(client) {
  return prayers.map(item => publicPrayer(item, client));
}

function broadcast(message, exceptId = null) {
  const text = JSON.stringify(message);
  for (const client of players.values()) {
    if (client.id === exceptId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      try { client.ws.send(text); } catch { /* 忽略单个连接的发送失败 */ }
    }
  }
}

function broadcastPresence(exceptId = null) {
  broadcast({ t: 'presence', players: allPlayers() }, exceptId);
}

function broadcastCandles() {
  broadcast({ t: 'candles', candles: candles.map(publicCandle) });
}

function broadcastPrayers() {
  for (const client of players.values()) {
    send(client.ws, { t: 'prayers', prayers: welcomePrayers(client) });
  }
}

// 滑动窗口限流：返回 true 表示允许，并记录本次时间。
function allowRate(client, key, limit, windowMs) {
  const now = Date.now();
  let events = client.rateEvents.get(key);
  if (!events) {
    events = [];
    client.rateEvents.set(key, events);
  }
  while (events.length && now - events[0] >= windowMs) events.shift();
  if (events.length >= limit) return false;
  events.push(now);
  return true;
}

// 固定间隔冷却；只在操作合法并获准后写入时间。
function allowCooldown(store, key, intervalMs) {
  const now = Date.now();
  const previous = store.get(key) || 0;
  if (now - previous < intervalMs) return false;
  store.set(key, now);
  return true;
}

// 同一用户的奉献请求进入同一条 Promise 队列，覆盖同一用户的多个连接。
const offeringQueues = new Map();
function queueOffering(user, task) {
  const previous = offeringQueues.get(user) || Promise.resolve();
  const operation = previous.catch(() => {}).then(task);
  offeringQueues.set(user, operation);
  operation.then(
    () => { if (offeringQueues.get(user) === operation) offeringQueues.delete(user); },
    () => { if (offeringQueues.get(user) === operation) offeringQueues.delete(user); },
  );
  return operation;
}

async function handleOffering(client, amount) {
  if (!client.user) throw new ClientError('登录后才能奉献');
  if (!OFFERING_AMOUNTS.has(amount)) throw new ClientError('奉献金额无效');

  await queueOffering(client.user, async () => {
    let balance;
    try {
      balance = await queryBalance(client.user);
    } catch (err) {
      console.error('[church] 余额查询失败：', err.message);
      throw new ClientError('余额校验失败，请稍后再试');
    }
    if (balance < amount) throw new ClientError('金币不足，无法完成奉献');

    try {
      // 只上报负数 delta；教堂没有任何派奖、返还或游戏收益。
      await postGateway('/api/coins/settle', {
        game: 'church',
        entries: [{ user: client.user, delta: -amount }],
      });
    } catch (err) {
      console.error('[church] 奉献结算失败：', err.message);
      throw new ClientError('奉献结算失败，请稍后再试');
    }

    client.coins = Math.max(0, balance - amount);
    client.coinsVersion++;
    send(client.ws, { t: 'coins', coins: client.coins });
    send(client.ws, { t: 'toast', text: '奉献已收下，愿你平安。' });
  });
}

async function handleMessage(client, raw) {
  let message;
  try {
    message = JSON.parse(String(raw));
  } catch {
    throw new ClientError('消息格式无效');
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    throw new ClientError('消息格式无效');
  }

  switch (message.t) {
    case 'move': {
      const x = message.x;
      const y = message.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new ClientError('移动坐标无效');
      }
      if (!allowRate(client, 'move', 12, 1000)) {
        throw new ClientError('移动过于频繁，请稍候再试');
      }
      client.x = Math.min(1, Math.max(0, x));
      client.y = Math.min(1, Math.max(0, y));
      // 移动只广播给其他人，发送方使用本地预测位置。
      broadcast({ t: 'move', id: client.id, x: client.x, y: client.y }, client.id);
      return;
    }

    case 'sit': {
      const seat = message.seat;
      if (seat !== null && (!Number.isInteger(seat) || seat < 0 || seat > MAX_SEAT)) {
        throw new ClientError('座位无效');
      }
      if (seat !== null) {
        for (const other of players.values()) {
          if (other.id !== client.id && other.seat === seat) {
            throw new ClientError('该座位已有人');
          }
        }
      }
      client.seat = seat;
      broadcastPresence();
      return;
    }

    case 'pray': {
      if (typeof message.active !== 'boolean') throw new ClientError('祷告状态无效');
      if (!allowRate(client, 'pray', 5, 1000)) {
        throw new ClientError('祷告操作过于频繁，请稍候再试');
      }
      client.pose = message.active ? 'pray' : 'idle';
      broadcast({ t: 'pose', id: client.id, pose: client.pose });
      return;
    }

    case 'chat': {
      const text = typeof message.text === 'string' ? cleanText(message.text, 80) : '';
      if (!text) throw new ClientError('消息不能为空');
      if (!allowCooldown(client.cooldowns, 'chat', 2000)) {
        throw new ClientError('发言过于频繁，请稍候再试');
      }
      const item = { id: crypto.randomUUID(), name: client.name, text, at: Date.now() };
      chat.push(item);
      if (chat.length > MAX_CHAT) chat.splice(0, chat.length - MAX_CHAT);
      broadcast({ t: 'chat', message: item });
      return;
    }

    case 'candle': {
      const color = message.color;
      if (!Number.isInteger(color) || color < 0 || color > 3) {
        throw new ClientError('蜡烛颜色无效');
      }
      if (!allowCooldown(client.cooldowns, 'candle', 5000)) {
        throw new ClientError('点蜡烛过于频繁，请稍候再试');
      }
      const candle = { id: crypto.randomUUID(), name: client.name, color, at: Date.now() };
      await commitData(() => {
        candles.push(candle);
        if (candles.length > MAX_CANDLES) candles.splice(0, candles.length - MAX_CANDLES);
      });
      broadcastCandles();
      return;
    }

    case 'prayer': {
      const text = typeof message.text === 'string' ? cleanText(message.text, 100) : '';
      if (!text) throw new ClientError('心愿不能为空');
      if (!allowCooldown(client.cooldowns, 'prayer', 20000)) {
        throw new ClientError('心愿发送过于频繁，请稍候再试');
      }
      const anon = message.anon === true;
      const prayer = {
        id: crypto.randomUUID(),
        // 匿名留言连持久化的展示名也使用匿名值；user 仅用于 mine 与删除鉴权。
        name: anon ? '匿名访客' : client.name,
        text,
        anon,
        at: Date.now(),
        user: client.user,
      };
      await commitData(() => {
        prayers.push(prayer);
        if (prayers.length > MAX_PRAYERS) prayers.splice(0, prayers.length - MAX_PRAYERS);
      });
      broadcastPrayers();
      return;
    }

    case 'removePrayer': {
      const id = validId(message.id);
      if (!id) throw new ClientError('心愿编号无效');
      await commitData(() => {
        const index = prayers.findIndex(item => item.id === id);
        if (index < 0) throw new ClientError('心愿不存在或已删除');
        const prayer = prayers[index];
        if (!client.user || prayer.user !== client.user) {
          throw new ClientError('只能删除自己的心愿');
        }
        prayers.splice(index, 1);
      });
      broadcastPrayers();
      return;
    }

    case 'bell': {
      const key = client.user ? `user:${client.user}` : `guest:${client.id}`;
      if (!allowCooldown(bellTimes, key, 15000)) {
        throw new ClientError('钟声过于频繁，请稍候再试');
      }
      if (bellTimes.size > 1000) {
        const now = Date.now();
        for (const [oldKey, at] of bellTimes) {
          if (now - at >= 15000) bellTimes.delete(oldKey);
        }
      }
      broadcast({ t: 'bell', name: client.name });
      return;
    }

    case 'offering': {
      const amount = message.amount;
      if (!OFFERING_AMOUNTS.has(amount)) throw new ClientError('奉献金额无效');
      await handleOffering(client, amount);
      return;
    }

    default:
      throw new ClientError('未知的消息类型');
  }
}

function parseUser(req) {
  try {
    const raw = req && req.headers && req.headers['x-user'];
    if (!raw) return null;
    return decodeURIComponent(String(raw)).trim() || null;
  } catch {
    return null;
  }
}

const server = http.createServer((req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: 16 * 1024 });

wss.on('connection', (ws, req) => {
  if (players.size >= MAX_PLAYERS) {
    send(ws, { t: 'error', message: '教堂已满，请稍后再试' });
    // 给错误帧一个刷新机会，再关闭超出人数上限的连接。
    try { ws.close(1008, 'church full'); } catch { ws.terminate(); }
    return;
  }

  const id = crypto.randomUUID();
  const user = parseUser(req);
  const fallbackName = `访客${id.slice(0, 4)}`;
  const client = {
    id,
    ws,
    user,
    name: user ? cleanText(user, 24) || fallbackName : fallbackName,
    x: 0.5,
    y: 0.75,
    seat: null,
    pose: 'idle',
    color: colorSequence++ % 8,
    coins: null,
    coinsVersion: 0,
    rateEvents: new Map(),
    cooldowns: new Map(),
  };
  players.set(id, client);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  // welcome 是连接后的第一条业务消息；未取得余额前 coins 固定为 null。
  send(ws, {
    t: 'welcome',
    id,
    coins: null,
    players: allPlayers(),
    candles: candles.map(publicCandle),
    prayers: welcomePrayers(client),
    chat: chat.slice(-MAX_CHAT).map(item => ({ ...item })),
  });

  // 登录用户异步查询余额，失败不影响教堂公共互动，也不主动弹错误。
  if (user) {
    const version = client.coinsVersion;
    queryBalance(user).then(coins => {
      if (!players.has(id) || client.coinsVersion !== version) return;
      client.coins = coins;
      client.coinsVersion++;
      send(ws, { t: 'coins', coins });
    }).catch(() => {});
  }

  // 新人的 welcome 已包含完整列表；这里只通知其他在线玩家有人进入。
  broadcastPresence(id);

  ws.on('message', raw => {
    handleMessage(client, raw).catch(err => {
      if (err instanceof ClientError) {
        sendError(client, err.message);
      } else {
        console.error('[church] 消息处理失败：', err && err.message);
        sendError(client, '操作未完成，请稍后再试');
      }
    });
  });

  ws.on('close', () => {
    if (players.delete(id)) broadcastPresence();
    if (!user) bellTimes.delete(`guest:${id}`);
  });
  ws.on('error', () => { /* close 事件会负责清理座位与在线列表 */ });
});

// 30 秒心跳：连续一轮未响应 ping 的连接会被终止。
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* 下一轮或 close 事件会清理 */ }
  }
}, 30000);

server.on('close', () => clearInterval(heartbeat));

await loadData().catch(err => {
  // 兜底：任何启动数据问题都不能阻止 WebSocket 服务启动。
  console.warn('[church] 历史数据加载失败，将使用空数据：', err.message);
  candles = [];
  prayers = [];
});

server.listen(PORT, HOST, () => {
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : PORT;
  console.log(`教堂服务已启动: http://${HOST}:${actualPort}${WS_PATH}`);
});
