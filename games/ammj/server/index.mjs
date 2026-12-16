// 美国麻将 13 张服务端：HTTP 静态服务 + WebSocket 房间与对局
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  newDeck, shuffle, sortTiles, tileName,
  isJoker, isFlower, CARD, canAmericanWin,
} from './mahjong.mjs';
import { aiDiscard, aiRespond, aiTurn, aiCharleston } from './ai.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = process.env.PORT || 3000;
// MJ_FAST=1 时机器人决策大幅加速（用于自动化测试）
const FAST = !!process.env.MJ_FAST;
const botDelay = (min, max) => (FAST ? Math.min(min, 0.06) + Math.random() * (FAST ? 0.04 : max - min) : min + Math.random() * (max - min));

// ---------- 静态文件 ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.LICENSE': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404'); return; }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- 房间与对局 ----------
const rooms = new Map(); // id -> Room
const seatOf = new Map(); // ws -> { room, seat }
let roundSeq = 0;

function genRoomId() {
  for (;;) {
    const id = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(id)) return id;
  }
}

function makeSeat(name, isAI) {
  return { ws: null, name, isAI, online: true, botLeft: false, trustee: false };
}

class Room {
  constructor(hostName) {
    this.id = genRoomId();
    this.players = [makeSeat(hostName, false)];
    this.host = 0;
    this.state = 'waiting'; // waiting | playing | over
    this.game = null;
    this.round = 0;
    this.dealerSeq = 0;
    this.totals = [0, 0, 0, 0]; // 房间累计积分
  }
  join(ws, name) {
    if (this.state !== 'waiting') return '游戏已开始，无法加入';
    if (this.players.length >= 4) return '房间已满';
    const np = makeSeat(name, false);
    np.ws = ws;
    np.online = true;
    np.username = ws._user || null;
    this.players.push(np);
    ws._seat = this.players.length - 1;
    this.broadcastRoom();
    this.broadcastRooms();
    return null;
  }
  addAI() {
    if (this.state !== 'waiting' || this.players.length >= 4) return;
    this.players.push(makeSeat('电脑' + (this.players.filter(p => p.isAI).length + 1), true));
    this.broadcastRoom();
    this.broadcastRooms();
  }
  sendTo(seat, msg) {
    const p = this.players[seat];
    if (p && p.ws && p.ws.readyState === 1) {
      try { p.ws.send(JSON.stringify(msg)); } catch { /* ignore */ }
    }
  }
  broadcast(msg) {
    for (const p of this.players) if (p.ws && p.ws.readyState === 1) {
      try { p.ws.send(JSON.stringify(msg)); } catch { /* ignore */ }
    }
  }
  broadcastRoom() {
    this.broadcast({
      t: 'room',
      id: this.id,
      state: this.state,
      host: this.host,
      players: this.players.map(p => ({ name: p.name, isAI: p.isAI, online: p.online })),
    });
  }
  broadcastRooms() {
    const list = [];
    for (const r of rooms.values()) {
      if (r.state === 'waiting') {
        list.push({ id: r.id, host: r.players[r.host].name, count: r.players.filter(p => p.online || p.isAI).length });
      }
    }
    for (const r of rooms.values()) r.broadcast({ t: 'rooms', rooms: list });
  }
}

// 台湾麻将一局
export class Game {
  constructor(room, dealer) {
    this.room = room;
    this.dealer = dealer;
    this.seats = room.players.map(p => ({
      name: p.name,
      isAI: p.isAI,
      hand: [],
      melds: [], // {type:'pung'|'kong'|'quint', tile, tiles:[自然牌...]}
      discards: [],
      hu: null,   // {zimo, points, tags}
      score: 0,   // 本局变动
      left: false,
    }));
    this.wall = shuffle(newDeck());
    this.pool = []; // 全局出牌记录 [{seat, tile}]
    this.turn = dealer;
    this.phase = 'playing';
    this.pending = null; // {phase:'discard'|'turn'|'respond', seat, ...}
    this.log = [];
    this.version = 0;
    this.timers = [];
    this.over = false;
    this.settle = null;
  }
  after(sec, fn) {
    const id = setTimeout(fn, sec * 1000);
    this.timers.push(id);
    return id;
  }
  clearTimers() {
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
  }
  dispose() {
    this.over = true;
    this.pending = null;
    this.clearTimers();
  }
  active(seat) { return this.seats[seat] && !this.seats[seat].hu; }

  deal() {
    for (let i = 0; i < 4; i++) {
      const n = i === this.dealer ? 14 : 13;
      for (let k = 0; k < n; k++) this.seats[i].hand.push(this.wall.pop());
      this.seats[i].hand = sortTiles(this.seats[i].hand);
    }
  }

  start() {
    this.deal();
    this.addLog(`第 ${this.room.round} 局开始，庄家：${this.seats[this.dealer].name}`);
    this.startCharleston();
  }

  // ---- 查尔斯顿换牌：右传 → 对家 → 左传，各传 3 张（不可传 Joker）----
  startCharleston() {
    this.charleston = { step: 0, dirs: ['right', 'across', 'left'], got: {} };
    this.phase = 'charleston';
    this.broadcastSnap();
    this.promptCharleston();
  }

  passTarget(seat, dir) {
    if (dir === 'right') return (seat + 1) % 4;
    if (dir === 'left') return (seat + 3) % 4;
    return (seat + 2) % 4;
  }

  promptCharleston() {
    for (let i = 0; i < 4; i++) {
      if (this.isAuto(i)) {
        this.after(botDelay(0.4, 0.9), () => {
          if (!this.charleston || this.charleston.got[i]) return;
          const act = aiCharleston(this.seats[i].hand, this.charleston.dirs[this.charleston.step]);
          this.onCharleston(i, act.tiles);
        });
      }
    }
    this.broadcastSnap();
  }

  onCharleston(seat, tiles, step) {
    const ch = this.charleston;
    if (!ch) return false;
    // 上一步因网络延迟/双击产生的消息不能落入下一步。
    if (Number.isInteger(step) && step !== ch.step) return true;
    // 已提交后的重复消息直接忽略，不能再按当前手牌重复扣减或报错。
    if (ch.got[seat]) return true;
    if (!Array.isArray(tiles) || tiles.length !== 3) return false;
    const s = this.seats[seat];
    // 麻将允许把多张相同的牌一起传出；按牌面统计数量，不能用 Set 去重后拒绝。
    const requested = new Map();
    for (const t of tiles) {
      if (typeof t !== 'string' || isJoker(t)) return false;
      requested.set(t, (requested.get(t) || 0) + 1);
    }
    for (const [tile, count] of requested) {
      const available = s.hand.filter(t => t === tile).length;
      if (count > available) return false;
    }
    ch.got[seat] = tiles;
    this.broadcastSnap();
    // 收齐四人执行传递
    if (Object.keys(ch.got).length === 4) {
      const dir = ch.dirs[ch.step];
      for (let i = 0; i < 4; i++) {
        const out = ch.got[i];
        const hs = this.seats[i];
        for (const t of out) hs.hand.splice(hs.hand.indexOf(t), 1);
        for (const t of out) this.seats[this.passTarget(i, dir)].hand.push(t);
      }
      for (let i = 0; i < 4; i++) this.seats[i].hand = sortTiles(this.seats[i].hand);
      this.addLog(`查尔斯顿：${dir === 'right' ? '传右' : dir === 'left' ? '传左' : '传对家'}完成`);
      ch.step++;
      ch.got = {};
      if (ch.step >= ch.dirs.length) {
        this.phase = 'playing';
        this.charleston = null;
        this.turn = this.dealer;
        this.addLog(`换牌结束，${this.seats[this.dealer].name} 先出牌`);
        this.broadcastSnap();
        this.enterDiscard(this.dealer);
      } else {
        this.promptCharleston();
      }
    }
    return true;
  }

  // 从墙摸牌并进入该玩家的回合决策
  drawAndAct(seat, fromEnd = false) {
    if (this.over) return;
    if (this.wall.length === 0) return this.liuJu();
    this.turn = seat;
    const s = this.seats[seat];
    s.hand.push(fromEnd ? this.wall.shift() : this.wall.pop());
    s.hand = sortTiles(s.hand);
    const opts = this.turnOptions(seat);
    if (opts.hu || opts.angang.length || opts.bugang.length) {
      this.pending = { phase: 'turn', seat, opts };
      this.broadcastSnap();
      if (this.isAuto(seat)) {
        this.after(botDelay(0.8, 1.5), () => {
          const act = aiTurn(s.hand, s.melds, opts);
          this.applyTurnAction(seat, act);
        });
      } else {
        // 玩家长时间未操作自动打牌
        this.after(45, () => {
          if (this.pending && this.pending.phase === 'turn' && this.pending.seat === seat) {
            this.applyTurnAction(seat, { a: 'discard', tile: aiDiscard(s.hand, s.melds) });
          }
        });
      }
    } else {
      this.enterDiscard(seat);
    }
  }

  // 进入“等待打牌”阶段（摸牌无动作 / 碰牌后）
  enterDiscard(seat) {
    this.turn = seat;
    this.pending = { phase: 'discard', seat };
    this.broadcastSnap();
    if (this.isAuto(seat)) {
      this.after(botDelay(0.7, 1.5), () => {
        if (this.pending && this.pending.phase === 'discard' && this.pending.seat === seat) {
          this.doDiscard(seat, aiDiscard(this.seats[seat].hand, this.seats[seat].melds));
        }
      });
    } else {
      this.after(45, () => {
        if (this.pending && this.pending.phase === 'discard' && this.pending.seat === seat) {
          this.doDiscard(seat, aiDiscard(this.seats[seat].hand, this.seats[seat].melds));
        }
      });
    }
  }

  turnOptions(seat) {
    const s = this.seats[seat];
    const hand = s.hand;
    const opts = { hu: false, angang: [], bugang: [] };
    // 自摸胡：完整 14 张匹配牌型卡
    const results = canAmericanWin(hand, s.melds);
    if (results.length) {
      opts.hu = true;
      opts.huLines = results.map(r => ({ name: r.line.name, score: r.score }));
    }
    // 暗杠：手里四张同牌
    const seen = new Set();
    for (const t of hand) {
      if (isJoker(t) || seen.has(t)) continue;
      seen.add(t);
      if (hand.filter(x => x === t).length === 4) opts.angang.push(t);
    }
    // 补杠：已有碰 + 手中一张
    for (const m of s.melds) {
      if (m.type === 'pung' && hand.includes(m.tile)) opts.bugang.push(m.tile);
    }
    return opts;
  }

  isBot(seat) {
    const p = this.room.players[seat];
    return p.isAI || !p.ws || p.ws.readyState !== 1;
  }

  isAuto(seat) {
    return this.isBot(seat) || !!this.room.players[seat]?.trustee;
  }

  // 托管开启时，若该玩家正处于等待决策状态，立即代打
  kickTrustee(seat) {
    if (this.over) return;
    const p = this.pending;
    const s = this.seats[seat];
    if (this.phase === 'charleston' && this.charleston && !this.charleston.got[seat]) {
      const dir = this.charleston.dirs[this.charleston.step];
      this.after(0.4, () => {
        if (!this.charleston || this.charleston.got[seat]) return;
        const act = aiCharleston(this.seats[seat].hand, dir);
        this.onCharleston(seat, act.tiles);
      });
      return;
    }
    if (!p) return;
    if (p.phase === 'discard' && p.seat === seat) {
      this.after(0.4, () => {
        if (this.pending === p && !this.over) this.doDiscard(seat, aiDiscard(s.hand, s.melds));
      });
    } else if (p.phase === 'turn' && p.seat === seat) {
      this.after(0.4, () => {
        if (this.pending === p && !this.over) this.applyTurnAction(seat, aiTurn(s.hand, s.melds, p.opts));
      });
    } else if (p.phase === 'respond' && p.askedSeats.includes(seat) && !(seat in p.answers)) {
      this.after(0.4, () => {
        if (this.pending !== p || this.over) return;
        const a = aiRespond(s.hand, s.melds, p.asks[seat], p.tile);
        this.collectResponse(seat, a);
      });
    }
  }

  applyTurnAction(seat, act) {
    const s = this.seats[seat];
    const pend = this.pending;
    if (this.over || !act || typeof act !== 'object' || !pend || pend.phase !== 'turn' || pend.seat !== seat) return false;
    const opts = pend.opts || { hu: false, angang: [], bugang: [] };
    const t = typeof act.tile === 'string' ? act.tile : '';
    if (act.a === 'hu') {
      if (!opts.hu) return false;
      return this.onHu(seat, null);
    }
    if (act.a === 'angang') {
      if (!opts.angang.includes(t) || s.hand.filter(x => x === t).length !== 4) return false;
      this.pending = null;
      const removed = [];
      for (let k = s.hand.length - 1; k >= 0 && removed.length < 4; k--) {
        if (s.hand[k] === t) { removed.push(...s.hand.splice(k, 1)); }
      }
      s.melds.push({ type: 'kong', tile: t, tiles: removed, an: true, concealed: true });
      this.addLog(`${s.name} 暗杠 ${tileName(t)}（每家2分）`);
      this.payGang(seat, 2);
      this.sfx = 'gang';
      return this.drawFromEnd(seat);
    }
    if (act.a === 'bugang') {
      const m = s.melds.find(m => m.type === 'pung' && m.tile === t);
      if (!opts.bugang.includes(t) || !m || !s.hand.includes(t)) return false;
      this.pending = null;
      s.hand.splice(s.hand.indexOf(t), 1);
      m.type = 'kong';
      m.concealed = false;
      m.tiles.push(t);
      this.addLog(`${s.name} 补杠 ${tileName(t)}（每家1分）`);
      this.payGang(seat, 1);
      this.sfx = 'gang';
      return this.drawFromEnd(seat);
    }
    if (act.a === 'discard' && s.hand.includes(act.tile)) return this.doDiscard(seat, act.tile);
    if (act.a === 'skip') {
      this.pending = null;
      return this.enterDiscard(seat);
    }
    // 非法动作兜底：AI 优先打孤张
    this.doDiscard(seat, aiDiscard(s.hand, s.melds));
  }

  drawFromEnd(seat) {
    this.broadcastSnap();
    this.after(0.6, () => this.drawAndAct(seat, true));
  }

  payGang(seat, per) {
    const s = this.seats[seat];
    let total = 0;
    for (let i = 0; i < 4; i++) {
      if (i !== seat && this.active(i)) {
        this.seats[i].score -= per;
        s.score += per;
        total += per;
      }
    }
    void total;
  }

  doDiscard(seat, tile) {
    const s = this.seats[seat];
    const k = s.hand.indexOf(tile);
    if (k < 0) return;
    s.hand.splice(k, 1);
    s.discards.push(tile);
    this.pool.push({ seat, tile });
    this.lastDiscard = { seat, tile };
    this.addLog(`${s.name} 打出 ${tileName(tile)}`);
    this.sfx = 'pop';
    this.pending = null;
    this.broadcastSnap();
    // 收集其他未胡玩家的响应
    const asks = {};
    for (let i = 1; i <= 3; i++) {
      const idx = (seat + i) % 4;
      if (!this.active(idx)) continue;
      const other = this.seats[idx];
      const actions = this.respondOptions(idx, tile);
      if (actions.hu || actions.peng || actions.gang || actions.quint) asks[idx] = actions;
    }
    if (Object.keys(asks).length === 0) {
      this.after(0.5, () => this.nextTurn(seat));
      return;
    }
    this.pending = { phase: 'respond', tile, from: seat, asks, answers: {}, askedSeats: Object.keys(asks).map(Number) };
    this.broadcastSnap();
    for (const [idxStr, actions] of Object.entries(asks)) {
      const idx = Number(idxStr);
      if (this.isAuto(idx)) {
        this.after(botDelay(0.6, 1.2), () => {
          const a = aiRespond(this.seats[idx].hand, this.seats[idx].melds, actions, tile);
          this.collectResponse(idx, a);
        });
      }
    }
    this.after(15, () => {
      if (this.pending && this.pending.phase === 'respond') {
        for (const idx of this.pending.askedSeats) {
          if (!(idx in this.pending.answers)) this.pending.answers[idx] = 'pass';
        }
        this.resolveRespond();
      }
    });
  }

  respondOptions(seat, tile) {
    const s = this.seats[seat];
    const actions = { hu: false, peng: false, gang: false, quint: false };
    if (isJoker(tile) || isFlower(tile)) return actions; // Joker/花不可叫
    const cnt = s.hand.filter(t => t === tile).length;
    // 点炮胡（叫牌并入 14 张判定；门清行不可有副露）
    if (canAmericanWin([...s.hand, tile], s.melds).length) actions.hu = true;
    // 碰 / 明杠 / 昆特（4 自然 + 叫 1 = 5 张）
    if (cnt >= 2) actions.peng = true;
    if (cnt >= 3) actions.gang = true;
    if (cnt >= 4) actions.quint = true;
    return actions;
  }

  collectResponse(seat, a) {
    if (!this.pending || this.pending.phase !== 'respond') return;
    if (!this.pending.askedSeats.includes(seat)) return;
    this.pending.answers[seat] = a;
    // 优先响应：一旦有人胡立即结算；碰/杠等全部答完再按座次优先
    if (a === 'hu') return this.resolveRespond();
    if (this.pending.askedSeats.every(i => i in this.pending.answers)) this.resolveRespond();
  }

  resolveRespond() {
    const pend = this.pending;
    this.pending = null;
    if (!pend) return;
    const { tile, from, asks, answers } = pend;
    // 胡 > 杠 > 昆 > 碰，按座次优先
    for (const idx of pend.askedSeats) {
      if (answers[idx] === 'hu' && asks[idx].hu) return this.onHu(idx, from);
    }
    for (const idx of pend.askedSeats) {
      if (answers[idx] === 'gang' && asks[idx].gang) return this.doPengGang(idx, tile, from, 'gang');
    }
    for (const idx of pend.askedSeats) {
      if (answers[idx] === 'quint' && asks[idx].quint) return this.doPengGang(idx, tile, from, 'quint');
    }
    for (const idx of pend.askedSeats) {
      if (answers[idx] === 'peng' && asks[idx].peng) return this.doPengGang(idx, tile, from, 'pung');
    }
    this.nextTurn(from);
  }

  doPengGang(seat, tile, from, kind) {
    const s = this.seats[seat];
    const take = kind === 'gang' ? 3 : kind === 'quint' ? 4 : 2;
    const tiles = [];
    for (let k = 0; k < take; k++) tiles.push(s.hand.splice(s.hand.indexOf(tile), 1)[0]);
    tiles.push(tile); // 叫进的牌
    s.melds.push({ type: kind, tile, tiles, an: false, concealed: false });
    if (kind === 'gang') {
      this.addLog(`${s.name} 明杠 ${this.seats[from].name} 打的 ${tileName(tile)}（每家1分）`);
      this.payGang(seat, 1);
      this.sfx = 'gang';
      this.broadcastSnap();
      return this.drawFromEnd(seat);
    }
    this.addLog(`${s.name} ${kind === 'quint' ? '昆特' : '碰'} ${this.seats[from].name} 打的 ${tileName(tile)}`);
    this.sfx = 'peng';
    this.enterDiscard(seat);
  }

  nextTurn(prev) {
    if (this.over) return;
    for (let i = 1; i <= 4; i++) {
      const idx = (prev + i) % 4;
      if (this.active(idx)) return this.drawAndAct(idx);
    }
    this.liuJu();
  }

  onHu(winner, dianpao) {
    const s = this.seats[winner];
    const zimo = dianpao === null;
    if (!zimo) {
      // 点炮：胡牌张并入赢家手牌参与匹配
      s.hand = sortTiles([...s.hand, this.lastDiscard.tile]);
    }
    const results = canAmericanWin(s.hand, s.melds);
    const best = results.sort((a, b) => b.score - a.score)[0];
    const info = { mult: best ? best.score : 10, tags: best ? [best.line.name] : [] };
    s.hu = { zimo, points: info.mult, tags: info.tags, tai: info.mult };
    const tagStr = info.tags.length ? info.tags.join('，') + '，' : '';
    if (zimo) {
      for (let i = 0; i < 4; i++) {
        if (i !== winner && this.active(i)) { this.seats[i].score -= info.mult; s.score += info.mult; }
      }
      this.addLog(`🎉 ${s.name} 自摸 Mah Jongg！${tagStr || ''}${info.mult} 分，每家付 ${info.mult} 分`);
    } else {
      const from = this.seats[dianpao];
      from.score -= info.mult;
      s.score += info.mult;
      this.addLog(`🎉 ${s.name} Mah Jongg！${tagStr || ''}${info.mult} 分，${from.name} 付 ${info.mult} 分`);
    }
    this.sfx = 'hu';
    this.turn = winner;
    this.pending = null;
    this.broadcastSnap();
    const remain = this.seats.filter(x => !x.hu).length;
    if (remain <= 1) {
      this.after(2, () => this.endGame());
    } else {
      this.after(1.5, () => this.nextTurn(winner));
    }
  }

  liuJu() {
    this.addLog('牌已摸完，流局');
    this.endGame();
  }

  endGame() {
    this.over = true;
    this.phase = 'over';
    this.pending = null;
    this.clearTimers();
    this.room.state = 'over';
    const detail = this.seats.map((s, i) => {
      const p = this.room.players[i];
      return {
        name: s.name, isAI: p.isAI, score: s.score,
        total: this.room.totals[i] + s.score,
        hu: s.hu,
        coin: p.username ? s.score : null,
      };
    });
    settleCoins('ammj', this.room, this.seats);
    for (let i = 0; i < 4; i++) this.room.totals[i] += this.seats[i].score;
    this.addLog('本局结束');
    this.broadcastSnap();
    this.room.broadcast({ t: 'over', detail, log: this.log });
    this.room.broadcastRoom();
    this.room.broadcastRooms();
  }

  addLog(text) {
    this.log.push(text);
    if (this.log.length > 60) this.log.shift();
  }

  // 给指定座位生成可见快照
  snapshot(seat) {
    const s = this.seats[seat];
    let yourOptions = null;
    if (this.pending) {
      if (this.pending.phase === 'discard' && this.pending.seat === seat) {
        yourOptions = { kind: 'discard' };
      } else if (this.pending.phase === 'turn' && this.pending.seat === seat) {
        yourOptions = {
          kind: 'turn',
          hu: this.pending.opts.hu,
          huLines: this.pending.opts.huLines || [],
          angang: this.pending.opts.angang,
          bugang: this.pending.opts.bugang,
        };
      } else if (this.pending.phase === 'respond' && this.pending.askedSeats.includes(seat) && !(seat in this.pending.answers)) {
        const a = this.pending.asks[seat];
        yourOptions = {
          kind: 'respond',
          hu: a.hu, peng: a.peng, gang: a.gang, quint: a.quint,
          tile: this.pending.tile, from: this.pending.from,
        };
      }
    }
    return {
      t: 'game',
      round: this.room.round,
      dealer: this.dealer,
      turn: this.turn,
      wall: this.wall.length,
      you: seat,
      over: this.over,
      phase: this.phase,
      charleston: this.charleston ? { step: this.charleston.step, dir: this.charleston.dirs[this.charleston.step], submitted: !!this.charleston.got[seat] } : null,
      hand: sortTiles(s.hand),
      handCounts: this.seats.map(x => x.hand.length),
      melds: this.seats.map(x => x.melds),
      huList: this.seats.map(x => x.hu),
      scores: this.seats.map(x => x.score),
      totals: this.room.totals.map((v, i) => v + this.seats[i].score),
      names: this.seats.map((x, i) => this.room.players[i].name),
      isAI: this.room.players.map(p => p.isAI),
      online: this.room.players.map(p => p.online),
      trustee: this.room.players.map(p => !!p.trustee),
      discards: this.seats.map(x => x.discards.slice(-10)),
      pool: this.pool.slice(-60),
      lastDiscard: this.lastDiscard || null,
      yourOptions,
      log: this.log.slice(-6),
      sfx: this.sfxFlag || null,
    };
  }

  broadcastSnap() {
    this.sfxFlag = this.sfx;
    this.sfx = null;
    this.version++;
    for (let i = 0; i < 4; i++) {
      const snap = this.snapshot(i);
      snap.version = this.version;
      this.room.sendTo(i, snap);
    }
  }
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws' });

function send(ws, msg) {
  if (ws.readyState === 1) { try { ws.send(JSON.stringify(msg)); } catch { /* ignore */ } }
}

wss.on('connection', (ws, req) => {
  ws._user = decodeURIComponent(req.headers['x-user'] || '') || null;
  ws._nick = null;
  const url = new URL(req.url, 'http://x');

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    handleMsg(ws, m, url);
  });

  ws.on('close', () => {
    const loc = seatOf.get(ws);
    if (!loc) return;
    const { room, seat } = loc;
    const p = room.players[seat];
    seatOf.delete(ws);
    if (!p) return;
    p.ws = null;
    p.online = false;
    room.broadcastRoom();
    if (room.state === 'waiting') {
      // 等待中的离线真人 5 秒后移出
      setTimeout(() => {
        if (p.online || room.state !== 'waiting') return;
        const idx = room.players.indexOf(p);
        if (idx < 0 || p.isAI) return;
        const hostP = room.players[room.host];
        room.players.splice(idx, 1);
        room.players.forEach((pp, i) => { if (pp.ws) pp.ws._seat = i; });
        if (!room.players.filter(x => !x.isAI).length) {
          rooms.delete(room.id);
        } else {
          room.host = Math.max(0, room.players.indexOf(hostP));
          room.broadcastRoom();
        }
        room.broadcastRooms();
      }, 5000);
    } else {
      // 对局中断线：座位交给机器人代打
      room.broadcastRoom();
      room.broadcast({ t: 'msg', text: `${p.name} 已离开，由机器人代打` });
    }
  });
});

function handleMsg(ws, m, url) {
  const loc = seatOf.get(ws);
  const room = loc?.room;

  switch (m.t) {
    case 'list': {
      const list = [];
      for (const r of rooms.values()) {
        if (r.state === 'waiting') {
          list.push({ id: r.id, host: r.players[r.host].name, count: r.players.length });
        }
      }
      send(ws, { t: 'rooms', rooms: list });
      break;
    }
    case 'create': {
      if (room) return;
      const r = new Room(m.name || nickName());
      rooms.set(r.id, r);
      r.players[0].ws = ws;
      r.players[0].username = ws._user || null;
      ws._seat = 0;
      seatOf.set(ws, { room: r, seat: 0 });
      send(ws, { t: 'joined', id: r.id, seat: 0 });
      r.broadcastRoom();
      r.broadcastRooms();
      break;
    }
    case 'join': {
      if (room) return;
      const r = rooms.get(String(m.room || ''));
      if (!r) return send(ws, { t: 'msg', text: '房间不存在或已解散' });
      const err = r.join(ws, m.name || nickName());
      if (err) return send(ws, { t: 'msg', text: err });
      ws._seat = r.players.findIndex(p => p.ws === ws);
      seatOf.set(ws, { room: r, seat: ws._seat });
      send(ws, { t: 'joined', id: r.id, seat: ws._seat });
      break;
    }
    case 'leave': {
      if (!room) return;
      ws._seat = undefined;
      seatOf.delete(ws);
      const p = room.players[loc.seat];
      if (p) { p.ws = null; p.online = false; }
      if (room.state === 'waiting') {
        const idx = room.players.indexOf(p);
        const hostP = room.players[room.host];
        if (idx >= 0 && !p.isAI) room.players.splice(idx, 1);
        room.players.forEach((pp, i) => { if (pp.ws) pp.ws._seat = i; });
        if (!room.players.filter(x => !x.isAI).length) {
          rooms.delete(room.id);
        } else {
          room.host = room.players.indexOf(hostP) >= 0 ? room.players.indexOf(hostP) : 0;
          room.broadcastRoom();
        }
        room.broadcastRooms();
      } else {
        // 对局中/结算后离开：无真人在线则解散房间
        if (!room.players.some(x => x.online && !x.isAI)) {
          if (room.game) room.game.dispose();
          rooms.delete(room.id);
        } else {
          room.broadcastRoom();
        }
        room.broadcastRooms();
      }
      send(ws, { t: 'left' });
      break;
    }
    case 'addAI': {
      if (room && ws._seat === room.host) room.addAI();
      break;
    }
    case 'start': {
      if (!room || ws._seat !== room.host) return;
      if (room.state !== 'waiting') return;
      // 不满 4 人自动补 AI
      while (room.players.length < 4) room.addAI();
      room.round++;
      room.dealerSeq = (room.round - 1) % 4;
      if (room.game) room.game.dispose();
      room.game = new Game(room, room.dealerSeq);
      room.state = 'playing';
      room.broadcastRoom();
      room.broadcast({ t: 'msg', text: `游戏开始！` });
      room.game.start();
      break;
    }
    case 'restart': {
      if (!room || ws._seat !== room.host) return;
      if (room.state !== 'over') return;
      room.round++;
      room.dealerSeq = (room.round - 1) % 4;
      if (room.game) room.game.dispose();
      room.game = new Game(room, room.dealerSeq);
      room.state = 'playing';
      room.broadcastRoom();
      room.game.start();
      break;
    }
    case 'discard': {
      if (!room || !room.game || room.state !== 'playing') return;
      const g = room.game;
      if (g.pending && g.pending.phase === 'discard' && g.pending.seat === loc.seat && !g.isBot(loc.seat)) {
        g.doDiscard(loc.seat, m.tile);
      }
      break;
    }
    case 'respond': {
      if (!room || !room.game || room.state !== 'playing') return;
      const g = room.game;
      if (g.pending && g.pending.phase === 'respond' && !g.isBot(loc.seat)) {
        g.collectResponse(loc.seat, m.a);
      }
      break;
    }
    case 'charleston': {
      if (!room || !room.game || room.game.phase !== 'charleston') return;
      const g = room.game;
      if (!g.isBot(loc.seat)) {
        const ok = g.onCharleston(loc.seat, m.tiles, m.step);
        if (ok === false) send(ws, { t: 'msg', text: '传牌失败：请选择 3 张非 Joker 牌，且不能超过手中同款牌数量' });
      }
      break;
    }
    case 'turnact': {
      if (!room || !room.game || room.state !== 'playing') return;
      const g = room.game;
      if (g.pending && g.pending.phase === 'turn' && g.pending.seat === loc.seat && !g.isBot(loc.seat)) {
        g.applyTurnAction(loc.seat, m);
      }
      break;
    }
    case 'trustee': {
      if (!room) return;
      const p = room.players[loc.seat];
      if (!p || p.isAI) return;
      p.trustee = !!m.on;
      room.broadcastRoom();
      if (room.game && room.state === 'playing') {
        room.game.broadcastSnap();
        if (p.trustee) room.game.kickTrustee(loc.seat);
      }
      break;
    }
  }
}

function nickName() {
  return '玩家' + String(Math.floor(1000 + Math.random() * 9000));
}

server.listen(PORT, () => {
  console.log(`美国麻将已启动: http://localhost:${PORT}`);
});
