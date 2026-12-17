// 游戏大厅统一入口：单端口网关
// - /            大厅首页
// - /guandan/    掼蛋（纯静态 + /guandan/ws 联机服务）
// - /majiang/    血战麻将（子进程 13000，HTTP + WS 代理）
// - /tiandakeng/ 填大坑（子进程 18787，HTTP + WS 代理）
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

const LOBBY_DIR = path.join(__dirname, 'lobby');
const GUANDAN_DIR = path.join(__dirname, 'games', 'guandan');
const SHENGJI_DIR = path.join(__dirname, 'games', 'shengji');
const PAODEKUAI_DIR = path.join(__dirname, 'games', 'paodekuai');
const DEZHOU_DIR = path.join(__dirname, 'games', 'dezhou');
const SAIMA_DIR = path.join(__dirname, 'games', 'saima');
const FRUIT_DIR = path.join(__dirname, 'games', 'fruit');
const XIANGQI_DIR = path.join(__dirname, 'games', 'xiangqi');
const DAFUWENG_DIR = path.join(__dirname, 'games', 'dafuweng');
const ZHUANGYUAN_DIR = path.join(__dirname, 'games', 'zhuangyuan');
const SHENGGUAN_DIR = path.join(__dirname, 'games', 'shengguan');
const THREEA_DIR = path.join(__dirname, 'games', '3a');
const CHURCH_DIR = path.join(__dirname, 'games', 'church');
const INITIALD_DIR = path.join(__dirname, 'games', 'initiald');
const STRIKERS_DIR = path.join(__dirname, 'games', 'strikers');

// 内部子进程端口
const MAJIANG_PORT = 13000;
const TWMJ_PORT = 13003;
const GDMJ_PORT = 13004;
const AMMJ_PORT = 13005;
const TIANDAKENG_PORT = 18787;
const GUANDAN_PORT = 13010;
const SHENGJI_PORT = 13011;
const PAODEKUAI_PORT = 13012;
const DEZHOU_PORT = 13013;
const SAIMA_PORT = 13014;
const FRUIT_PORT = 13015;
const XIANGQI_PORT = 13016;
const DAFUWENG_PORT = 13017;
const ZHUANGYUAN_PORT = 13018;
const SHENGGUAN_PORT = 13019;
const RIICHI_PORT = 13020;
const CHURCH_PORT = 13021;
const INITIALD_PORT = 13022;
const STRIKERS_PORT = 13023;

// 前缀路由：HTTP 与 WS 共用
const PROXIES = [
  { prefix: '/majiang/', port: MAJIANG_PORT },
  { prefix: '/twmj/', port: TWMJ_PORT },
  { prefix: '/gdmj/', port: GDMJ_PORT },
  { prefix: '/ammj/', port: AMMJ_PORT },
  { prefix: '/tiandakeng/', port: TIANDAKENG_PORT },
  { prefix: '/riichi/', port: RIICHI_PORT },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

// ---------- 静态服务 ----------
function serveStatic(res, rootDir, urlPath) {
  const relative = decodeURIComponent(urlPath);
  const file = path.normalize(path.join(rootDir, relative));
  if (!file.startsWith(rootDir)) {
    res.writeHead(403); res.end('403'); return;
  }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      serveStatic(res, rootDir, path.join(relative, 'index.html'));
      return;
    }
    fs.readFile(file, (err2, data) => {
      if (err2) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404'); return; }
      // 图片/音效等资源指纹稳定，强缓存 7 天；html/js 用协商缓存保证更新即时生效
      var ext = path.extname(file).toLowerCase();
      var cacheable = ['.webp', '.png', '.jpg', '.jpeg', '.gif', '.mp3', '.ogg', '.wav', '.ico'].indexOf(ext) >= 0;
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': cacheable ? 'public, max-age=604800, immutable' : 'no-cache',
      });
      res.end(data);
    });
  });
}

// 子游戏静态资源白名单：只暴露入口页与前端目录，禁止 server/node_modules 等源码
const GAME_STATIC_ALLOW = new Set(['.', 'index.html', 'src', 'vendor', 'assets', 'public']);
function serveGameStatic(res, rootDir, urlPath) {
  let relative;
  try { relative = decodeURIComponent(urlPath); } catch { res.writeHead(400); res.end('400'); return; }
  const normalized = path.normalize(relative || '.').replace(/^[/\\]+/, '');
  const first = normalized === '.' ? '.' : normalized.split(/[/\\]/)[0].toLowerCase();
  if (normalized.startsWith('..') || !GAME_STATIC_ALLOW.has(first)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
    return;
  }
  serveStatic(res, rootDir, urlPath);
}

// ---------- HTTP 代理 ----------
function proxyHttp(req, res, port) {
  const opts = {
    hostname: '127.0.0.1',
    port,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: `127.0.0.1:${port}` },
  };
  const upstream = http.request(opts, r => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); }
    res.end('游戏服务暂不可用，请稍后重试');
  });
  req.pipe(upstream);
}

// ---------- WebSocket 代理（原始字节转发） ----------
function proxyWs(req, socket, head, port) {
  const upstream = net.connect(port, '127.0.0.1', () => {
    let raw = `${req.method} ${req.url} HTTP/1.1\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    }
    // 把登录用户身份传给子游戏（中文用户名需 URL 编码后才能放进 header）
    const wsUser = requireAuth(req);
    if (wsUser) raw += `x-user: ${encodeURIComponent(wsUser)}\r\n`;
    raw += '\r\n';
    upstream.write(raw);
    if (head.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
}

// ---------- 用户系统 ----------
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const sessions = new Map(); // token -> username
// 子游戏结算金币的内部密钥与写入互斥队列
const INTERNAL_KEY = crypto.randomBytes(16).toString('hex');
let settleQueue = Promise.resolve();

async function loadUsers() {
  try {
    const db = JSON.parse(await fsp.readFile(USERS_FILE, 'utf8'));
    if (db && Array.isArray(db.users)) return db;
  } catch { /* 首次运行无文件 */ }
  return { users: [] };
}
async function saveUsers(db) {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  await fsp.writeFile(USERS_FILE, JSON.stringify(db, null, 2));
}
function hashPwd(pwd, salt) {
  return crypto.scryptSync(pwd, salt, 32).toString('hex');
}
function newToken() {
  return crypto.randomBytes(24).toString('hex');
}
function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function setAuthCookie(res, token) {
  res.setHeader('Set-Cookie', `gh_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}`);
}
function clearAuthCookie(res) {
  res.setHeader('Set-Cookie', 'gh_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}
function getCookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function requireAuth(req) {
  // Cookie 优先（浏览器自动携带），兼容 Authorization Bearer
  const cookieToken = getCookie(req, 'gh_token');
  if (cookieToken && sessions.has(cookieToken)) return sessions.get(cookieToken);
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (bearer && sessions.has(bearer)) return sessions.get(bearer);
  return null;
}

// 游戏入口需要登录后才能访问
const GAME_PREFIXES = ['/guandan/', '/tiandakeng/', '/majiang/', '/twmj/', '/gdmj/', '/ammj/', '/shengji/', '/paodekuai/', '/dezhou/', '/saima/', '/fruit/', '/xiangqi/', '/dafuweng/', '/zhuangyuan/', '/shengguan/', '/riichi/', '/church/', '/3a/', '/initiald/', '/strikers/'];
function isGamePath(urlPath) {
  return GAME_PREFIXES.some(p => urlPath === p.slice(0, -1) || urlPath.startsWith(p));
}

async function handleApi(req, res, urlPath) {
  // 解析请求体
  let body = {};
  if (req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { body = {}; }
  }
  const db = await loadUsers();
  const findUser = name => db.users.find(u => u.username === name);

  if (urlPath === '/api/auth/register') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (username.length < 2 || username.length > 16) return json(res, 400, { ok: false, msg: '账号需为 2-16 位字符' });
    if (password.length < 4 || password.length > 32) return json(res, 400, { ok: false, msg: '密码需为 4-32 位字符' });
    if (findUser(username)) return json(res, 400, { ok: false, msg: '该账号已被注册' });
    const salt = crypto.randomBytes(8).toString('hex');
    db.users.push({ username, salt, hash: hashPwd(password, salt), guest: false, coins: 1000, createdAt: Date.now() });
    await saveUsers(db);
    const token = newToken();
    sessions.set(token, username);
    setAuthCookie(res, token);
    return json(res, 200, { ok: true, token, username });
  }

  if (urlPath === '/api/auth/login') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const u = findUser(username);
    if (!u || u.hash !== hashPwd(password, u.salt)) return json(res, 400, { ok: false, msg: '账号或密码不正确' });
    const token = newToken();
    sessions.set(token, username);
    setAuthCookie(res, token);
    return json(res, 200, { ok: true, token, username });
  }

  if (urlPath === '/api/auth/guest') {
    // 已有游客账号则直接续用，避免每次都换新游客
    let username = String(body.username || '').trim();
    if (!username || !findUser(username) || !findUser(username).guest) {
      do {
        username = '游客' + String(Math.floor(1000 + Math.random() * 9000));
      } while (findUser(username));
      const salt = crypto.randomBytes(8).toString('hex');
      db.users.push({ username, salt, hash: '', guest: true, coins: 1000, createdAt: Date.now() });
      await saveUsers(db);
    }
    const token = newToken();
    sessions.set(token, username);
    setAuthCookie(res, token);
    return json(res, 200, { ok: true, token, username });
  }

  if (urlPath === '/api/auth/me') {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const username = sessions.get(token) || requireAuth(req);
    if (!username) return json(res, 401, { ok: false, msg: '登录已过期' });
    const u = findUser(username);
    return json(res, 200, { ok: true, username, coins: u ? (u.coins ?? 1000) : 1000, guest: !!(u && u.guest) });
  }

  if (urlPath === '/api/leaderboard') {
    const list = db.users
      .map(u => ({ username: u.username, coins: u.coins ?? 1000, guest: !!u.guest }))
      .sort((a, b) => b.coins - a.coins)
      .slice(0, 20);
    return json(res, 200, { ok: true, list });
  }

  if (urlPath === '/api/coins/balance') {
    // 内部接口：子游戏在扣款型操作前校验余额
    if (!INTERNAL_KEY || req.headers['x-internal-key'] !== INTERNAL_KEY) {
      return json(res, 403, { ok: false, msg: 'forbidden' });
    }
    const username = String(body.user || '');
    const u = db.users.find(x => x.username === username);
    if (!u) return json(res, 404, { ok: false, msg: 'user not found' });
    return json(res, 200, { ok: true, coins: u.coins ?? 1000 });
  }

  if (urlPath === '/api/coins/settle') {
    // 内部接口：仅子游戏进程调用（共享密钥校验）
    if (!INTERNAL_KEY || req.headers['x-internal-key'] !== INTERNAL_KEY) {
      console.error('[settle] 403 rejected:', JSON.stringify(body).slice(0, 120));
      return json(res, 403, { ok: false, msg: 'forbidden' });
    }
    const entries = Array.isArray(body.entries) ? body.entries : [];
    // 串行化写入；每个任务重读最新用户数据，避免并发结算互相覆盖。
    settleQueue = settleQueue.then(async () => {
      // 每个结算任务都重新读取最新用户数据；不能复用 handleApi 入口的旧快照，
      // 否则并发请求会各自覆盖先完成的金币变更。
      const freshDb = await loadUsers();
      for (const e of entries) {
        const u = freshDb.users.find(x => x.username === e.user);
        if (u) u.coins = Math.max(0, (u.coins ?? 1000) + (Number(e.delta) || 0));
        else console.error('[settle] user not found:', e.user);
      }
      await saveUsers(freshDb);
      console.error('[settle] applied:', JSON.stringify(entries).slice(0, 160));
    }).catch(err => { console.error('[settle] failed:', err && err.message); });
    await settleQueue;
    return json(res, 200, { ok: true });
  }

  if (urlPath === '/api/auth/logout') {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '') || getCookie(req, 'gh_token') || '';
    sessions.delete(token);
    clearAuthCookie(res);
    return json(res, 200, { ok: true });
  }

  json(res, 404, { ok: false, msg: '未知接口' });
}

// ---------- 服务器 ----------
const server = http.createServer(async (req, res) => {
  let urlPath;
  try {
    urlPath = new URL(req.url, 'http://x').pathname;
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('400 Bad Request');
    return;
  }

  if (urlPath.startsWith('/api/')) {
    try {
      await handleApi(req, res, urlPath);
    } catch {
      json(res, 500, { ok: false, msg: '服务器内部错误' });
    }
    return;
  }

  // 游戏入口需要登录
  if (isGamePath(urlPath) && !requireAuth(req)) {
    res.writeHead(302, { Location: '/?next=' + encodeURIComponent(req.url) });
    res.end();
    return;
  }

  // 前缀代理（去掉前缀后转发）
  for (const p of PROXIES) {
    if (urlPath === p.prefix.slice(0, -1) || urlPath.startsWith(p.prefix)) {
      req.url = urlPath.slice(p.prefix.length - 1) || '/';
      proxyHttp(req, res, p.port);
      return;
    }
  }

  if (urlPath === '/' || urlPath === '/index.html') {
    serveStatic(res, LOBBY_DIR, 'index.html');
    return;
  }
  if (urlPath.startsWith('/assets/')) {
    serveStatic(res, path.join(LOBBY_DIR, 'assets'), urlPath.slice('/assets/'.length));
    return;
  }
  if (urlPath === '/guandan' ) {
    res.writeHead(308, { Location: '/guandan/' }); res.end(); return;
  }
  if (urlPath.startsWith('/guandan/')) {
    serveGameStatic(res, GUANDAN_DIR, urlPath.slice('/guandan/'.length));
    return;
  }
  if (urlPath === '/shengji') {
    res.writeHead(308, { Location: '/shengji/' }); res.end(); return;
  }
  if (urlPath.startsWith('/shengji/')) {
    serveGameStatic(res, SHENGJI_DIR, urlPath.slice('/shengji/'.length));
    return;
  }
  if (urlPath === '/paodekuai') {
    res.writeHead(308, { Location: '/paodekuai/' }); res.end(); return;
  }
  if (urlPath.startsWith('/paodekuai/')) {
    serveGameStatic(res, PAODEKUAI_DIR, urlPath.slice('/paodekuai/'.length));
    return;
  }
  if (urlPath === '/dezhou') {
    res.writeHead(308, { Location: '/dezhou/' }); res.end(); return;
  }
  if (urlPath.startsWith('/dezhou/')) {
    serveGameStatic(res, DEZHOU_DIR, urlPath.slice('/dezhou/'.length));
    return;
  }
  if (urlPath === '/saima') {
    res.writeHead(308, { Location: '/saima/' }); res.end(); return;
  }
  if (urlPath.startsWith('/saima/')) {
    serveGameStatic(res, SAIMA_DIR, urlPath.slice('/saima/'.length));
    return;
  }
  if (urlPath === '/fruit') {
    res.writeHead(308, { Location: '/fruit/' }); res.end(); return;
  }
  if (urlPath.startsWith('/fruit/')) {
    serveGameStatic(res, FRUIT_DIR, urlPath.slice('/fruit/'.length));
    return;
  }
  if (urlPath === '/xiangqi') {
    res.writeHead(308, { Location: '/xiangqi/' }); res.end(); return;
  }
  if (urlPath.startsWith('/xiangqi/')) {
    serveGameStatic(res, XIANGQI_DIR, urlPath.slice('/xiangqi/'.length));
    return;
  }
  if (urlPath === '/dafuweng') {
    res.writeHead(308, { Location: '/dafuweng/' }); res.end(); return;
  }
  if (urlPath.startsWith('/dafuweng/')) {
    serveGameStatic(res, DAFUWENG_DIR, urlPath.slice('/dafuweng/'.length));
    return;
  }
  if (urlPath === '/zhuangyuan') {
    res.writeHead(308, { Location: '/zhuangyuan/' }); res.end(); return;
  }
  if (urlPath.startsWith('/zhuangyuan/')) {
    serveGameStatic(res, ZHUANGYUAN_DIR, urlPath.slice('/zhuangyuan/'.length));
    return;
  }
  if (urlPath === '/shengguan') {
    res.writeHead(308, { Location: '/shengguan/' }); res.end(); return;
  }
  if (urlPath.startsWith('/shengguan/')) {
    serveGameStatic(res, SHENGGUAN_DIR, urlPath.slice('/shengguan/'.length));
    return;
  }
  if (urlPath === '/church') {
    res.writeHead(308, { Location: '/church/' }); res.end(); return;
  }
  if (urlPath.startsWith('/church/')) {
    serveGameStatic(res, CHURCH_DIR, urlPath.slice('/church/'.length));
    return;
  }
  if (urlPath === '/3a') {
    res.writeHead(308, { Location: '/3a/' }); res.end(); return;
  }
  if (urlPath.startsWith('/3a/')) {
    serveGameStatic(res, THREEA_DIR, urlPath.slice('/3a/'.length));
    return;
  }
  if (urlPath === '/initiald') {
    res.writeHead(308, { Location: '/initiald/' }); res.end(); return;
  }
  if (urlPath.startsWith('/initiald/')) {
    serveGameStatic(res, INITIALD_DIR, urlPath.slice('/initiald/'.length));
    return;
  }
  if (urlPath === '/strikers') {
    res.writeHead(308, { Location: '/strikers/' }); res.end(); return;
  }
  if (urlPath.startsWith('/strikers/')) {
    serveGameStatic(res, STRIKERS_DIR, urlPath.slice('/strikers/'.length));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404');
});

const GUANDAN_WS = '/guandan/ws';
const SHENGJI_WS = '/shengji/ws';
const PAODEKUAI_WS = '/paodekuai/ws';
const DEZHOU_WS = '/dezhou/ws';
const SAIMA_WS = '/saima/ws';
const FRUIT_WS = '/fruit/ws';
const XIANGQI_WS = '/xiangqi/ws';
const DAFUWENG_WS = '/dafuweng/ws';
const ZHUANGYUAN_WS = '/zhuangyuan/ws';
const SHENGGUAN_WS = '/shengguan/ws';
const CHURCH_WS = '/church/ws';
const INITIALD_WS = '/initiald/ws';
const STRIKERS_WS = '/strikers/ws';

server.on('upgrade', (req, socket, head) => {
  const urlPath = new URL(req.url, 'http://x').pathname;
  const isGameWs = urlPath === GUANDAN_WS || urlPath === SHENGJI_WS || urlPath === PAODEKUAI_WS || urlPath === DEZHOU_WS || urlPath === SAIMA_WS || urlPath === FRUIT_WS || urlPath === XIANGQI_WS || urlPath === DAFUWENG_WS || urlPath === ZHUANGYUAN_WS || urlPath === SHENGGUAN_WS || urlPath === CHURCH_WS || urlPath === INITIALD_WS || urlPath === STRIKERS_WS || PROXIES.some(p => urlPath.startsWith(p.prefix));
  if (isGameWs && !requireAuth(req)) {
    socket.destroy();
    return;
  }
  if (urlPath === GUANDAN_WS) {
    proxyWs(req, socket, head, GUANDAN_PORT);
    return;
  }
  if (urlPath === SHENGJI_WS) {
    proxyWs(req, socket, head, SHENGJI_PORT);
    return;
  }
  if (urlPath === PAODEKUAI_WS) {
    proxyWs(req, socket, head, PAODEKUAI_PORT);
    return;
  }
  if (urlPath === DEZHOU_WS) {
    proxyWs(req, socket, head, DEZHOU_PORT);
    return;
  }
  if (urlPath === SAIMA_WS) {
    proxyWs(req, socket, head, SAIMA_PORT);
    return;
  }
  if (urlPath === FRUIT_WS) {
    proxyWs(req, socket, head, FRUIT_PORT);
    return;
  }
  if (urlPath === XIANGQI_WS) {
    proxyWs(req, socket, head, XIANGQI_PORT);
    return;
  }
  if (urlPath === DAFUWENG_WS) {
    proxyWs(req, socket, head, DAFUWENG_PORT);
    return;
  }
  if (urlPath === ZHUANGYUAN_WS) {
    proxyWs(req, socket, head, ZHUANGYUAN_PORT);
    return;
  }
  if (urlPath === SHENGGUAN_WS) {
    proxyWs(req, socket, head, SHENGGUAN_PORT);
    return;
  }
  if (urlPath === CHURCH_WS) {
    proxyWs(req, socket, head, CHURCH_PORT);
    return;
  }
  if (urlPath === INITIALD_WS) {
    proxyWs(req, socket, head, INITIALD_PORT);
    return;
  }
  if (urlPath === STRIKERS_WS) {
    proxyWs(req, socket, head, STRIKERS_PORT);
    return;
  }
  for (const p of PROXIES) {
    if (urlPath.startsWith(p.prefix)) {
      req.url = urlPath.slice(p.prefix.length - 1) || '/';
      proxyWs(req, socket, head, p.port);
      return;
    }
  }
  socket.destroy();
});

// ---------- 子进程 ----------
const children = [];

function startGame(name, cmd, args, cwd, env) {
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  child.on('exit', code => {
    console.error(`[${name}] 服务退出（code=${code}），网关随之关闭`);
    process.exit(1);
  });
  children.push(child);
  return child;
}

const SETTLE_ENV = { INTERNAL_KEY, GATEWAY_URL: `http://127.0.0.1:${PORT}` };
startGame('majiang', process.execPath, ['server/index.mjs'], path.join(__dirname, 'games', 'mahjong'), { PORT: String(MAJIANG_PORT), ...SETTLE_ENV });
startGame('twmj', process.execPath, ['server/index.mjs'], path.join(__dirname, 'games', 'twmj'), { PORT: String(TWMJ_PORT), ...SETTLE_ENV });
startGame('gdmj', process.execPath, ['server/index.mjs'], path.join(__dirname, 'games', 'gdmj'), { PORT: String(GDMJ_PORT), ...SETTLE_ENV });
startGame('ammj', process.execPath, ['server/index.mjs'], path.join(__dirname, 'games', 'ammj'), { PORT: String(AMMJ_PORT), ...SETTLE_ENV });
startGame('tiandakeng', process.execPath, ['dist/server.js'], path.join(__dirname, 'games', 'tiandakeng'), { PORT: String(TIANDAKENG_PORT), ...SETTLE_ENV });
startGame('guandan', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'guandan', 'server'), { PORT: String(GUANDAN_PORT), ...SETTLE_ENV });
startGame('shengji', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'shengji', 'server'), { PORT: String(SHENGJI_PORT), ...SETTLE_ENV });
startGame('paodekuai', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'paodekuai', 'server'), { PORT: String(PAODEKUAI_PORT), ...SETTLE_ENV });
startGame('dezhou', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'dezhou', 'server'), { PORT: String(DEZHOU_PORT), ...SETTLE_ENV });
startGame('saima', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'saima', 'server'), { PORT: String(SAIMA_PORT), ...SETTLE_ENV });
startGame('fruit', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'fruit', 'server'), { PORT: String(FRUIT_PORT), ...SETTLE_ENV });
startGame('xiangqi', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'xiangqi', 'server'), { PORT: String(XIANGQI_PORT), ...SETTLE_ENV });
startGame('dafuweng', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'dafuweng', 'server'), { PORT: String(DAFUWENG_PORT), ...SETTLE_ENV });
startGame('zhuangyuan', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'zhuangyuan', 'server'), { PORT: String(ZHUANGYUAN_PORT), ...SETTLE_ENV });
startGame('shengguan', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'shengguan', 'server'), { PORT: String(SHENGGUAN_PORT), ...SETTLE_ENV });
startGame('riichi', process.execPath, ['server/index.mjs'], path.join(__dirname, 'games', 'riichi'), { PORT: String(RIICHI_PORT), ...SETTLE_ENV });
startGame('church', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'church', 'server'), { PORT: String(CHURCH_PORT), ...SETTLE_ENV });
startGame('initiald', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'initiald', 'server'), { PORT: String(INITIALD_PORT), ...SETTLE_ENV });
startGame('strikers', process.execPath, ['index.mjs'], path.join(__dirname, 'games', 'strikers', 'server'), { PORT: String(STRIKERS_PORT), ...SETTLE_ENV });

function shutdown() {
  for (const c of children) c.kill('SIGTERM');
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`游戏大厅已启动: http://localhost:${PORT}`);
  console.log(`  掼蛋     /guandan/  （好友房 /guandan/ws）`);
  console.log(`  填大坑   /tiandakeng/`);
  console.log(`  血战麻将 /majiang/`);
  console.log(`  台湾麻将 /twmj/`);
  console.log(`  日本麻将 /riichi/`);
  console.log(`  广东麻将 /gdmj/`);
  console.log(`  美国麻将 /ammj/`);
  console.log(`  升级     /shengji/  （好友房 /shengji/ws）`);
  console.log(`  跑得快   /paodekuai/  （好友房 /paodekuai/ws）`);
  console.log(`  德州扑克 /dezhou/  （好友房 /dezhou/ws）`);
  console.log(`  赛马     /saima/`);
  console.log(`  水果机   /fruit/`);
  console.log(`  中国象棋 /xiangqi/`);
  console.log(`  大富翁   /dafuweng/`);
  console.log(`  状元筹   /zhuangyuan/`);
  console.log(`  升官图   /shengguan/`);
  console.log(`  静谧教堂 /church/`);
  console.log(`  头文字D  /initiald/  （夜跑 /initiald/ws）`);
  console.log(`  打击者1945 /strikers/  （空战 /strikers/ws）`);
  console.log(`  港区大作战 /3a/`);
});
