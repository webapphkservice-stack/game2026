import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../../shared/types';
import { Room, type Player } from './room';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const here = path.dirname(fileURLToPath(import.meta.url));

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function findClientDist(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
    path.resolve(here, '../client/dist'),
    path.resolve(here, '../../client/dist'),
  ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'index.html'))) return candidate;
  }
  return null;
}

const clientDist = findClientDist();

async function serveStatic(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: players.size }));
    return;
  }
  if (!clientDist) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('填大坑服务已启动。开发模式请访问 Vite 地址（默认 http://localhost:5173）。');
    return;
  }
  const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const target = path.resolve(clientDist, relative || 'index.html');
  if (!target.startsWith(clientDist)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  try {
    const body = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(body);
  } catch {
    if (path.extname(target)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    try {
      const body = await readFile(path.join(clientDist, 'index.html'));
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  }
}

/* ------------------------------------------------------------------ 房间管理 */

const players = new Map<string, Player>();
const rooms = new Map<string, Room>();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createCode(): string {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    let code = '';
    for (let i = 0; i < 4; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function cleanName(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  return (text || fallback).slice(0, 12);
}

function newPlayer(id: string, name: string): Player {
  return {
    id,
    name,
    avatar: Math.floor(Math.random() * 8),
    socket: null,
    connected: true,
    roomCode: null,
    seat: -1,
    isBot: false,
    trustee: false,
    chips: 1000,
    ready: false,
    leaving: false,
    lastSeen: Date.now(),
  };
}

function disposeRoom(room: Room): void {
  for (const player of room.seats) {
    if (!player) continue;
    player.roomCode = null;
    player.seat = -1;
  }
  room.dispose();
  rooms.delete(room.code);
}

function leaveRoom(player: Player): void {
  if (!player.roomCode) return;
  const room = rooms.get(player.roomCode);
  player.roomCode = null;
  if (!room) return;
  const seat = room.seatOf(player.id);
  if (seat >= 0) room.removePlayer(seat);
  if (room.seatedCount === 0) disposeRoom(room);
}

function send(socket: WebSocket | null, message: ServerMessage): void {
  if (!socket || socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // 忽略发送失败。
  }
}

function sendState(player: Player, room: Room | null): void {
  send(player.socket, {
    t: 'room',
    room: room ? room.roomView() : null,
    game: room ? room.gameView(player.id) : null,
    playerId: player.id,
  });
}

function createRoomFor(player: Player): Room {
  leaveRoom(player);
  const code = createCode();
  const room = new Room(code, (disposed) => {
    rooms.delete(disposed.code);
  });
  rooms.set(code, room);
  room.addPlayer(player);
  return room;
}

/* ------------------------------------------------------------------ 连接处理 */

interface Connection {
  player: Player | null;
  socket: WebSocket;
  username: string | null;
}

const server = http.createServer((req, res) => {
  void serveStatic(req, res);
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (socket, req) => {
  const connection: Connection = { player: null, socket, username: null };
  // 网关在 WS 升级时注入的登录用户名（URL 编码），用于金币结算归属
  try {
    if (req?.headers['x-user']) connection.username = decodeURIComponent(String(req.headers['x-user'])) || null;
  } catch {
    connection.username = null;
  }

  socket.on('message', (raw) => {
    let message: ClientMessage;
    try {
      message = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      send(socket, { t: 'error', message: '消息格式不正确' });
      return;
    }
    try {
      handleMessage(connection, message);
    } catch (error) {
      console.error('[message]', error);
      send(socket, { t: 'error', message: '服务器处理失败，请重试' });
    }
  });

  socket.on('close', () => {
    const player = connection.player;
    if (!player) return;
    player.connected = false;
    player.lastSeen = Date.now();
    if (player.socket === socket) player.socket = null;
    const room = player.roomCode ? rooms.get(player.roomCode) : null;
    if (room) room.broadcast();
  });

  socket.on('error', () => {
    // close 会接着触发。
  });
});

function handleMessage(connection: Connection, message: ClientMessage): void {
  const { socket } = connection;

  if (message.t === 'hello') {
    const sessionId = String(message.sessionId ?? '').slice(0, 64);
    if (!sessionId) {
      send(socket, { t: 'error', message: '缺少会话标识' });
      return;
    }
    let player = players.get(sessionId);
    if (!player) {
      player = newPlayer(sessionId, cleanName(message.name, '东北老铁'));
      players.set(sessionId, player);
    }
    if (!player.username && connection.username) player.username = connection.username;
    if (player.socket && player.socket !== socket && player.socket.readyState === 1) {
      try {
        player.socket.close(4000, '新的连接已接管');
      } catch {
        // 忽略。
      }
    }
    player.name = cleanName(message.name, player.name);
    player.socket = socket;
    player.connected = true;
    player.lastSeen = Date.now();
    connection.player = player;
    send(socket, { t: 'welcome', sessionId: player.id, playerId: player.id, name: player.name });
    const room = player.roomCode ? rooms.get(player.roomCode) : null;
    if (room && room.seatOf(player.id) >= 0) {
      room.attachPlayer(player);
      sendState(player, room);
    } else {
      player.roomCode = null;
      sendState(player, null);
    }
    return;
  }

  const player = connection.player;
  if (!player) {
    send(socket, { t: 'error', message: '请先建立会话' });
    return;
  }
  player.lastSeen = Date.now();

  switch (message.t) {
    case 'create': {
      player.name = cleanName(message.name, player.name);
      player.ready = false;
      createRoomFor(player);
      send(socket, { t: 'toast', text: `房间 ${player.roomCode} 已创建，把房号发给好友吧`, tone: 'success' });
      return;
    }
    case 'quick': {
      player.name = cleanName(message.name, player.name);
      player.ready = true;
      const room = createRoomFor(player);
      while (room.seatedCount < 4) {
        if (!room.addBot()) break;
      }
      for (const seat of room.seats) if (seat && !seat.isBot) seat.ready = true;
      if (!room.startGame()) {
        send(socket, { t: 'error', message: '开局失败，请重试' });
      }
      return;
    }
    case 'join': {
      const code = String(message.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      const room = rooms.get(code);
      if (!room) {
        send(socket, { t: 'error', message: '房间不存在，检查一下房号' });
        return;
      }
      if (player.roomCode === code && room.seatOf(player.id) >= 0) {
        sendState(player, room);
        return;
      }
      if (room.state !== 'waiting') {
        send(socket, { t: 'error', message: '这局已经开始了，等下一局吧' });
        return;
      }
      player.name = cleanName(message.name, player.name);
      player.ready = false;
      leaveRoom(player);
      if (!room.addPlayer(player)) {
        send(socket, { t: 'error', message: '房间满了' });
        return;
      }
      send(socket, { t: 'toast', text: `已加入房间 ${code}`, tone: 'success' });
      return;
    }
    case 'leave': {
      if (!player.roomCode) {
        sendState(player, null);
        return;
      }
      const room = rooms.get(player.roomCode);
      leaveRoom(player);
      sendState(player, null);
      if (room) room.toast(`${player.name} 离开了房间`);
      return;
    }
    case 'ready': {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (room) room.setReady(player.id, Boolean(message.ready));
      return;
    }
    case 'addBot': {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send(socket, { t: 'error', message: '只有房主可以添加机器人' });
        return;
      }
      if (!room.addBot()) send(socket, { t: 'error', message: '没有空位了' });
      return;
    }
    case 'removePlayer': {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send(socket, { t: 'error', message: '只有房主可以移出玩家' });
        return;
      }
      const seat = Number(message.seat);
      const target = room.seats[seat];
      if (!target || target.id === player.id) return;
      room.removePlayer(seat);
      if (!target.isBot && target.socket) {
        target.roomCode = null;
        sendState(target, null);
        send(target.socket, { t: 'toast', text: '你已被房主移出房间' });
      }
      return;
    }
    case 'start': {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send(socket, { t: 'error', message: '只有房主可以开局' });
        return;
      }
      if (!room.startGame()) {
        send(socket, { t: 'error', message: '至少需要 2 人，且所有玩家都已准备' });
      }
      return;
    }
    case 'stop': {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send(socket, { t: 'error', message: '只有房主可以结束对局' });
        return;
      }
      room.stopGame();
      room.toast('房主结束了本场对局');
      return;
    }
    case 'action': {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      const result = room.action(player.id, message.action, message.amount);
      if (!result.ok && result.error) send(socket, { t: 'error', message: result.error });
      return;
    }
    case 'trustee': {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      room.setTrustee(player.id, message.on === true);
      return;
    }
    case 'ping': {
      send(socket, { t: 'pong', at: message.at });
      return;
    }
    default:
      return;
  }
}

/* ------------------------------------------------------------------ 定时清理 */

setInterval(() => {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const humans = room.seats.filter((player): player is Player => Boolean(player && !player.isBot));
    if (humans.length === 0) {
      disposeRoom(room);
      continue;
    }
    const anyConnected = humans.some((player) => player.connected);
    const stale = humans.every((player) => !player.connected && now - player.lastSeen > 5 * 60 * 1000);
    if (!anyConnected && stale) disposeRoom(room);
  }
  for (const [id, player] of players) {
    if (!player.roomCode && !player.connected && now - player.lastSeen > 30 * 60 * 1000) {
      players.delete(id);
    }
  }
}, 30_000);

server.listen(PORT, HOST, () => {
  console.log(`[填大坑] 服务已启动：http://localhost:${PORT}`);
  for (const address of Object.values(os.networkInterfaces()).flat()) {
    if (!address || address.internal || address.family !== 'IPv4') continue;
    console.log(`[填大坑] 局域网访问：http://${address.address}:${PORT}`);
  }
  if (!clientDist) {
    console.log('[填大坑] 未找到 client/dist，开发模式请用 npm run dev 并访问 Vite 地址');
  }
});
