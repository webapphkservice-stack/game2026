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

// ---------- 聚会房间与仪式（仅内存，空房销毁） ----------
const rooms = new Map();
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOM_MEMBERS = 12;

function makeRoomCode() {
  for (let attempt = 0; attempt < 30; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
  throw new ClientError('房间码生成失败，请重试');
}
function currentRoom(client) {
  if (!client.roomCode) return null;
  const room = rooms.get(client.roomCode);
  if (!room) {
    client.roomCode = null;
    return null;
  }
  return room;
}
function roomClients(room) {
  return room.memberIds.map(id => players.get(id)).filter(Boolean);
}
function addRoomSystem(room, text) {
  room.chat.push({ id: crypto.randomUUID(), name: '教堂', text, at: Date.now(), system: true });
  if (room.chat.length > 30) room.chat.splice(0, room.chat.length - 30);
}
function publicRoom(room) {
  const members = room.memberIds.map(id => players.get(id)).filter(Boolean).map(client => ({
    id: client.id,
    name: client.name,
    host: client.id === room.hostId,
    pastor: client.id === room.pastorId,
  }));
  return {
    code: room.code,
    hostId: room.hostId,
    pastorId: room.pastorId,
    members,
    chat: room.chat.slice(-30).map(item => ({ ...item })),
    ceremony: room.ceremony ? JSON.parse(JSON.stringify(room.ceremony)) : null,
  };
}
function sendRoomState(room) {
  if (!room) return;
  const snapshot = publicRoom(room);
  for (const client of roomClients(room)) send(client.ws, { t: 'room_state', room: snapshot });
}
function broadcastRoom(room, message, exceptId = null) {
  for (const client of roomClients(room)) {
    if (client.id !== exceptId) send(client.ws, message);
  }
}
function cancelCeremony(room, reason) {
  if (!room.ceremony) return false;
  room.ceremony = null;
  addRoomSystem(room, reason || '本次仪式已取消。');
  sendRoomState(room);
  return true;
}
function requirePastor(client, room) {
  if (!room || room.pastorId !== client.id) throw new ClientError('只有当前牧师可以主持仪式');
}
function requireParticipant(c, client) {
  if (!c || !c.participantIds.includes(client.id)) throw new ClientError('你不是本次仪式的参与者');
}
function requireStage(c, stage) {
  if (!c || c.stage !== stage) throw new ClientError('当前仪式阶段不允许此操作');
}
function checkRoomAction(client) {
  if (!allowRate(client, 'roomAction', 12, 1000)) throw new ClientError('操作过于频繁，请稍候再试');
}
function removeFromRoom(client, options = {}) {
  const room = currentRoom(client);
  if (!room) return;
  const wasHost = room.hostId === client.id;
  const wasPastor = room.pastorId === client.id;
  const wasParticipant = !!room.ceremony && room.ceremony.stage !== 'complete' && room.ceremony.participantIds.includes(client.id);
  room.memberIds = room.memberIds.filter(id => id !== client.id);
  client.roomCode = null;
  if (!options.disconnect) send(client.ws, { t: 'room_left' });

  if (!room.memberIds.length) {
    rooms.delete(room.code);
    return;
  }

  let transferredHost = false;
  if (wasHost || !room.memberIds.includes(room.hostId)) {
    room.hostId = room.memberIds[0];
    transferredHost = true;
  }
  if (wasPastor || !room.memberIds.includes(room.pastorId) || (transferredHost && wasPastor)) {
    // 牧师离开后由房主接任；若房主同时离开，已先转移给最早成员。
    room.pastorId = room.hostId;
  }
  if (wasParticipant) {
    room.ceremony = null;
    addRoomSystem(room, `${client.name} 已离开，本次仪式无法继续，已取消。`);
  } else if (options.disconnect || options.announceLeave) {
    addRoomSystem(room, `${client.name} 离开了房间。`);
  }
  sendRoomState(room);
}
function createRoom(client) {
  if (client.roomCode) throw new ClientError('你已经在一个房间中');
  const code = makeRoomCode();
  const room = {
    code, hostId: client.id, pastorId: client.id, memberIds: [client.id], chat: [], ceremony: null,
  };
  rooms.set(code, room);
  client.roomCode = code;
  addRoomSystem(room, '房间已创建。把房间码或邀请链接发给朋友吧。');
  sendRoomState(room);
}
function joinRoom(client, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new ClientError('请输入 6 位有效房间码');
  const room = rooms.get(code);
  if (!room) throw new ClientError('房间不存在或已解散');
  if (client.roomCode === code) { sendRoomState(room); return; }
  if (client.roomCode) throw new ClientError('请先离开当前房间');
  room.memberIds = room.memberIds.filter(id => players.has(id));
  if (room.memberIds.length >= MAX_ROOM_MEMBERS) throw new ClientError('房间已满（最多 12 人）');
  room.memberIds.push(client.id);
  client.roomCode = code;
  addRoomSystem(room, `${client.name} 加入了房间。`);
  sendRoomState(room);
}
function assignPastor(client, targetId) {
  const room = requireRoomForAction(client);
  if (room.hostId !== client.id) throw new ClientError('只有房主可以指定牧师');
  if (room.ceremony && room.ceremony.stage !== 'complete') throw new ClientError('仪式进行中不能更换牧师');
  if (!room.memberIds.includes(targetId) || !players.has(targetId)) throw new ClientError('目标玩家不在房间中');
  room.pastorId = targetId;
  addRoomSystem(room, `${players.get(targetId).name} 已成为本房间牧师。`);
  sendRoomState(room);
}
function requireRoomForAction(client) {
  const room = currentRoom(client);
  if (!room) throw new ClientError('请先加入聚会房间');
  checkRoomAction(client);
  return room;
}
function startCeremony(client, message) {
  const room = requireRoomForAction(client);
  requirePastor(client, room);
  if (room.ceremony && room.ceremony.stage !== 'complete') throw new ClientError('当前已有进行中的仪式');
  const type = message.type;
  if (type !== 'wedding' && type !== 'baptism') throw new ClientError('仪式类型无效');
  const expected = type === 'wedding' ? 2 : 1;
  const ids = Array.isArray(message.participantIds) ? [...new Set(message.participantIds)] : [];
  if (ids.length !== expected || ids.some(id => typeof id !== 'string' || !room.memberIds.includes(id) || !players.has(id))) {
    throw new ClientError(type === 'wedding' ? '请选择两位不同的房间成员' : '请选择一位房间成员');
  }
  if (ids.includes(room.pastorId)) throw new ClientError('牧师作为主持人时不能同时担任参与者');
  room.ceremony = {
    type,
    stage: 'consent',
    initiatorId: client.id,
    participantIds: ids,
    consents: [],
    vows: [],
    rings: [],
    water: null,
    blessing: '',
    startedAt: Date.now(),
    completedAt: null,
  };
  const names = ids.map(id => players.get(id)?.name).filter(Boolean).join('、');
  addRoomSystem(room, `${type === 'wedding' ? '婚礼' : '洗礼祝福'}仪式已开始，等待 ${names} 确认意愿。`);
  sendRoomState(room);
  broadcastRoom(room, { t: 'ritual', effect: 'start', type });
}
function ceremonyConsent(client, accept) {
  const room = requireRoomForAction(client);
  const c = room.ceremony;
  requireStage(c, 'consent');
  requireParticipant(c, client);
  if (accept === false) {
    cancelCeremony(room, `${client.name} 暂不确认，本次仪式已取消。`);
    return;
  }
  if (accept !== true) throw new ClientError('确认结果无效');
  if (!c.consents.includes(client.id)) c.consents.push(client.id);
  if (c.participantIds.every(id => c.consents.includes(id))) c.stage = 'vows';
  sendRoomState(room);
}
function ceremonyVow(client, textValue) {
  const room = requireRoomForAction(client);
  const c = room.ceremony;
  requireStage(c, 'vows');
  requireParticipant(c, client);
  const text = cleanText(textValue, 100);
  if (!text) throw new ClientError('誓词需为 1-100 字');
  const old = c.vows.find(v => v.id === client.id);
  if (old) { old.text = text; old.at = Date.now(); }
  else c.vows.push({ id: client.id, text, at: Date.now() });
  if (c.participantIds.every(id => c.vows.some(v => v.id === id))) {
    c.stage = c.type === 'wedding' ? 'rings' : 'water';
  }
  sendRoomState(room);
}
function ceremonyRing(client) {
  const room = requireRoomForAction(client);
  const c = room.ceremony;
  requireStage(c, 'rings');
  requireParticipant(c, client);
  if (!c.rings.includes(client.id)) c.rings.push(client.id);
  if (c.participantIds.every(id => c.rings.includes(id))) {
    c.stage = 'blessing';
    broadcastRoom(room, { t: 'ritual', effect: 'rings', type: c.type });
  }
  sendRoomState(room);
}
function ceremonyWater(client) {
  const room = requireRoomForAction(client);
  const c = room.ceremony;
  requireStage(c, 'water');
  requirePastor(client, room);
  c.water = { by: client.id, at: Date.now() };
  c.stage = 'blessing';
  broadcastRoom(room, { t: 'ritual', effect: 'water', type: c.type });
  sendRoomState(room);
}
function ceremonyBless(client, textValue) {
  const room = requireRoomForAction(client);
  const c = room.ceremony;
  requireStage(c, 'blessing');
  requirePastor(client, room);
  const text = cleanText(textValue, 160);
  if (!text) throw new ClientError('祝福需为 1-160 字');
  c.blessing = text;
  c.stage = 'complete';
  c.completedAt = Date.now();
  addRoomSystem(room, `${c.type === 'wedding' ? '婚礼' : '洗礼祝福'}已完成，愿平安与众人同在。`);
  sendRoomState(room);
  broadcastRoom(room, { t: 'ritual', effect: 'complete', type: c.type, text });
}
function resetCeremony(client) {
  const room = requireRoomForAction(client);
  if (!room.ceremony) return;
  if (room.hostId !== client.id && room.pastorId !== client.id) throw new ClientError('只有房主或牧师可以结束仪式');
  cancelCeremony(room, `${client.name} 结束了本次仪式。`);
}
function roomChat(client, textValue) {
  const room = requireRoomForAction(client);
  const text = cleanText(textValue, 80);
  if (!text) throw new ClientError('消息不能为空');
  if (!allowCooldown(client.cooldowns, 'roomChat', 2000)) throw new ClientError('发言过于频繁，请稍候再试');
  room.chat.push({ id: crypto.randomUUID(), name: client.name, text, at: Date.now() });
  if (room.chat.length > 30) room.chat.splice(0, room.chat.length - 30);
  sendRoomState(room);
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

    case 'createRoom':
      createRoom(client);
      return;
    case 'joinRoom':
      joinRoom(client, message.code);
      return;
    case 'leaveRoom':
      removeFromRoom(client);
      return;
    case 'assignPastor':
      assignPastor(client, message.targetId);
      return;
    case 'startCeremony':
      startCeremony(client, message);
      return;
    case 'ceremonyConsent':
      ceremonyConsent(client, message.accept);
      return;
    case 'ceremonyVow':
      ceremonyVow(client, message.text);
      return;
    case 'ceremonyRing':
      ceremonyRing(client);
      return;
    case 'ceremonyWater':
      ceremonyWater(client);
      return;
    case 'ceremonyBless':
      ceremonyBless(client, message.text);
      return;
    case 'ceremonyReset':
      resetCeremony(client);
      return;
    case 'roomChat':
      roomChat(client, message.text);
      return;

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
    roomCode: null,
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
    room: null,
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
    removeFromRoom(client, { disconnect: true });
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
