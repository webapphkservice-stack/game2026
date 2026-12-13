// 日本麻将（立直麻将）服务端：静态服务 + WebSocket 房间与对局
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  newDeck, shuffle, sortTiles, tileName, tileOf, idx, toCounts,
  agari, canWin, waits, evalWin, doraOf,
} from './riichi.mjs';
import { aiDiscard, aiWantRiichi } from './ai.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = process.env.PORT || 3000;
const FAST = !!process.env.MJ_FAST;
const START_SCORE = 25000;
const botDelay = (min, max) => (FAST ? 0.03 + Math.random() * 0.03 : min + Math.random() * (max - min));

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

// ---------- 金币结算 ----------
function settleCoins(game, room, seats) {
  const entries = seats
    .map((s, i) => ({ user: room.players[i].username, delta: Math.round(s.score / 100) }))
    .filter(e => e.user && e.delta);
  if (!entries.length) return;
  const gw = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  fetch(`${gw}/api/coins/settle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify({ game, entries }),
  }).catch(() => {});
}

const rooms = new Map();
let roundSeq = 0;

function genRoomId() {
  for (;;) {
    const id = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(id)) return id;
  }
}

function makeSeat(name, isAI) {
  return { ws: null, name, isAI, online: true, trustee: false };
}

class Room {
  constructor(hostName) {
    this.id = genRoomId();
    this.players = [makeSeat(hostName, false)];
    this.host = 0;
    this.state = 'waiting';
    this.game = null;
    this.round = 0;
    this.dealerSeq = 0;
    this.totals = [0, 0, 0, 0];
  }
  join(ws, name) {
    if (this.state !== 'waiting') return '游戏已开始，无法加入';
    if (this.players.length >= 4) return '房间已满';
    const np = makeSeat(name, false);
    np.username = ws._user || null;
    this.players.push(np);
    ws._room = this;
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
      t: 'room', id: this.id, state: this.state, host: this.host,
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

const SEAT_WIND = ['東', '南', '西', '北'];

class Game {
  constructor(room, dealer) {
    this.room = room;
    this.dealer = dealer;
    this.seats = room.players.map(p => ({
      name: p.name, isAI: p.isAI,
      hand: [], melds: [], discards: [],
      riichi: false, doubleRiichi: false, ippatsu: false, tempFuriten: false,
      score: START_SCORE, win: null, tenpai: false, drawnTile: null,
    }));
    const deck = shuffle(newDeck());
    this.dead = deck.splice(-14);
    this.live = deck;
    this.doraCount = 1;
    this.rinshanSlot = 0;
    this.sticks = 0;
    this.stickOwners = [];
    this.turn = dealer;
    this.pending = null;
    this.pool = [];
    this.log = [];
    this.version = 0;
    this.timers = [];
    this.over = false;
    this.result = null;
    this.anyCall = false;
    this.discardSeq = 0;
    this.responseSeq = 0;
    this.kanCount = 0;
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
  addLog(text) {
    this.log.push(text);
    if (this.log.length > 30) this.log.shift();
  }
  menzen(seat) {
    return this.seats[seat].melds.every(m => m.type === 'kan' && m.concealed);
  }
  isAuto(seat) {
    const p = this.room.players[seat];
    return !p || p.isAI || !p.ws || p.ws.readyState !== 1 || p.trustee;
  }
  doraIndicators() { return this.dead.slice(0, this.doraCount); }
  uraIndicators() { return this.dead.slice(4, 4 + this.doraCount); }

  deal() {
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 13; k++) this.seats[i].hand.push(this.live.pop());
      this.seats[i].hand = sortTiles(this.seats[i].hand);
    }
  }

  start() {
    this.deal();
    this.room.round = roundSeq++;
    this.addLog(`东风局开始，庄家：${this.seats[this.dealer].name}`);
    this.drawFor(this.dealer);
  }

  drawFor(seat, fromDead = false) {
    if (this.over) return;
    if (process.env.MJ_DEBUG) console.log('[draw]', seat, fromDead, 'live', this.live.length);
    if (!fromDead && this.live.length === 0) return this.exhaustive();
    let tile;
    if (fromDead) {
      const i = 8 + (this.rinshanSlot++ % 4);
      tile = this.dead[i];
    } else {
      tile = this.live.pop();
    }
    const s = this.seats[seat];
    s.hand.push(tile);
    s.hand = sortTiles(s.hand);
    s.drawnTile = tile;
    s.tempFuriten = false;
    this.turn = seat;
    this.pending = { phase: 'turn', seat, tile, rinshan: fromDead };
    this.addLog(`${s.name} 摸牌`);
    this.broadcastSnap();
    this.scheduleTurn(seat);
  }

  turnOptions(seat) {
    const s = this.seats[seat];
    const hand = s.hand;
    const opts = { tsumo: false, ankan: [], kakan: [], riichi: false };
    if (hand.length === 14 - 3 * s.melds.length) {
      opts.tsumo = !!evalWin(this.winCtx(seat, hand, this.pending.tile, true, { rinshan: this.pending.rinshan }));
    }
    const counts = toCounts(hand);
    if (!s.riichi) {
      for (let i = 0; i < 34; i++) if (counts[i] === 4) opts.ankan.push(tileOf(i));
    }
    for (const m of s.melds) {
      if (m.type === 'pon' && hand.includes(m.tile)) opts.kakan.push(m.tile);
    }
    opts.riichi = this.canRiichi(seat);
    opts.riichiTiles = [];
    if (opts.riichi) {
      for (const t of [...new Set(hand)]) {
        const rest = hand.slice();
        rest.splice(rest.indexOf(t), 1);
        if (waits(rest, s.melds).length) opts.riichiTiles.push(t);
      }
    }
    return opts;
  }

  canRiichi(seat) {
    const s = this.seats[seat];
    if (!this.menzen(seat) || s.riichi || s.score < 1000 || this.live.length < 4) return false;
    const hand = s.hand;
    return [...new Set(hand)].some(t => {
      const rest = hand.slice();
      rest.splice(rest.indexOf(t), 1);
      return waits(rest, s.melds).length > 0;
    });
  }

  scheduleTurn(seat) {
    if (this.over) return;
    if (process.env.MJ_DEBUG) console.log('[sched]', seat, 'auto', this.isAuto(seat), 'pend', this.pending && this.pending.phase, this.pending && this.pending.seat);
    if (this.isAuto(seat)) {
      this.after(botDelay(0.5, 1.1), () => {
        if (process.env.MJ_DEBUG) console.log('[fire]', seat, this.over, this.pending && this.pending.phase, this.pending && this.pending.seat);
        if (this.over || !this.pending) return;
        if (this.pending.phase === 'turn' && this.pending.seat === seat) this.autoTurn(seat);
        else if (this.pending.phase === 'discard' && this.pending.seat === seat) this.autoDiscard(seat);
      });
    } else {
      this.after(30, () => {
        if (this.pending && this.pending.phase === 'turn' && this.pending.seat === seat) this.autoTurn(seat);
        else if (this.pending && this.pending.phase === 'discard' && this.pending.seat === seat) this.autoDiscard(seat);
      });
    }
  }

  autoTurn(seat) {
    const s = this.seats[seat];
    const opts = this.turnOptions(seat);
    if (opts.tsumo && this.declareWin(seat, this.pending.tile, true, { rinshan: this.pending.rinshan })) return;
    const riichi = !s.riichi && opts.riichi && aiWantRiichi(
      s.hand.filter(t => t !== this.pending.tile), s.melds, s.score);
    const tile = aiDiscard(s.hand, s.melds, riichi);
    this.doDiscard(seat, tile, riichi);
  }

  autoDiscard(seat) {
    const s = this.seats[seat];
    this.doDiscard(seat, aiDiscard(s.hand, s.melds, false), false);
  }

  doDiscard(seat, tile, riichi) {
    if (this.over || !this.pending) return;
    const phase = this.pending.phase;
    if (!(phase === 'turn' || phase === 'discard') || this.pending.seat !== seat) { if (process.env.MJ_DEBUG) console.log('[discard-skip]', seat, tile, phase, this.pending && this.pending.seat); return; }
    const s = this.seats[seat];
    if (!s.hand.includes(tile)) { if (process.env.MJ_DEBUG) console.log('[discard-missing]', seat, tile, s.hand.join(',')); return; }
    if (riichi) {
      let ok = this.canRiichi(seat);
      if (ok) {
        const rest = s.hand.slice();
        rest.splice(rest.indexOf(tile), 1);
        ok = waits(rest, s.melds).length > 0;
      }
      if (ok) {
      s.score -= 1000;
      this.sticks++;
      this.stickOwners.push(seat);
      s.riichi = true;
      s.doubleRiichi = this.discardSeq === 0 && !this.anyCall;
      s.ippatsu = true;
      this.addLog(`${s.name} ${s.doubleRiichi ? '双立直' : '立直'}！`);
      } else {
        riichi = false;
      }
    }
    const tsumogiri = s.drawnTile === tile;
    s.hand.splice(s.hand.indexOf(tile), 1);
    s.hand = sortTiles(s.hand);
    s.discards.push({ tile, riichi: !!riichi, tsumogiri });
    this.pool.push({ seat, tile, riichi: !!riichi });
    s.drawnTile = null;
    if (!riichi) s.ippatsu = false;
    this.discardSeq++;
    this.turn = seat;
    this.addLog(`${s.name} 打出 ${tileName(tile)}${riichi ? '（立直）' : ''}`);
    this.pending = null;
    this.broadcastSnap();
    this.checkResponses(seat, tile);
  }

  // 他家和牌/副露询问
  checkResponses(discarder, tile) {
    if (this.over) return;
    if (process.env.MJ_DEBUG) console.log('[resp] discarder', discarder, tile, 'live', this.live.length);
    const asks = {};
    for (let k = 1; k <= 3; k++) {
      const seat = (discarder + k) % 4;
      const s = this.seats[seat];
      const o = {};
      if (this.canRon(seat, tile)) o.ron = true;
      if (!s.riichi) {
        const c = toCounts(s.hand)[idx(tile)];
        if (c >= 2) o.pon = true;
        if (c >= 3) o.kan = true;
        if (k === 1) {
          const chi = this.chiOptions(seat, tile);
          if (chi.length) o.chi = chi;
        }
      }
      if (Object.keys(o).length) asks[seat] = o;
    }
    const seats = Object.keys(asks).map(Number);
    if (!seats.length) return this.nextTurn(discarder);

    const humans = seats.filter(i => !this.isAuto(i));
    const answers = {};
    for (const seat of seats) {
      if (this.isAuto(seat)) answers[seat] = asks[seat].ron ? 'ron' : 'pass';
    }
    if (!humans.length) return this.resolveResponses(discarder, tile, asks, answers);

    const rid = ++this.responseSeq;
    this.pending = {
      phase: 'respond', discarder, tile, asks, answers,
      asked: humans.slice(), from: discarder, rid,
    };
    this.broadcastSnap();
    this.after(8, () => {
      if (this.pending && this.pending.phase === 'respond' && this.pending.rid === rid) {
        for (const seat of this.pending.asked) if (!this.pending.answers[seat]) this.pending.answers[seat] = 'pass';
        this.resolveResponses(discarder, tile, asks, this.pending.answers);
      }
    });
    this.scheduleRespondTimeout();
  }

  scheduleRespondTimeout() {
    // 已在 checkResponses 中统一设置计时
  }

  answerResponse(seat, action, tiles, rid) {
    const p = this.pending;
    if (!p || p.phase !== 'respond') return;
    if (rid != null && p.rid != null && rid !== p.rid) return;
    if (!p.asked.includes(seat) || p.answers[seat]) return;
    const o = p.asks[seat] || {};
    if (action === 'ron' && !o.ron) return;
    if (action === 'pon' && !o.pon) return;
    if (action === 'kan' && !o.kan) return;
    if (action === 'chi') {
      const ok = o.chi && Array.isArray(tiles) &&
        o.chi.some(opt => Array.isArray(opt) && opt.length === tiles.length && opt.every(t => tiles.includes(t)));
      if (!ok) {
        p.answers[seat] = 'pass';
        this.broadcastSnap();
        if (p.asked.every(x => p.answers[x])) this.resolveResponses(p.discarder, p.tile, p.asks, p.answers);
        return;
      }
    }
    p.answers[seat] = action === 'chi' ? { tiles } : action;
    this.broadcastSnap();
    if (p.asked.every(x => p.answers[x])) {
      this.resolveResponses(p.discarder, p.tile, p.asks, p.answers);
    }
  }

  resolveResponses(discarder, tile, asks, answers) {
    if (this.over) return;
    if (process.env.MJ_DEBUG) console.log('[resolve]', JSON.stringify(answers));
    const order = [1, 2, 3].map(k => (discarder + k) % 4);
    const ronSeat = order.find(s => answers[s] === 'ron' && asks[s] && asks[s].ron);
    if (ronSeat != null) {
      this.pending = null;
      if (this.declareWin(ronSeat, tile, false, { from: discarder })) return;
    }
    for (const seat of order) {
      if (!asks[seat]) continue;
      if (answers[seat] === 'kan' && asks[seat].kan) {
        this.pending = null;
        return this.applyKanCall(seat, tile, discarder);
      }
    }
    for (const seat of order) {
      if (!asks[seat]) continue;
      if (answers[seat] === 'pon' && asks[seat].pon) {
        this.pending = null;
        return this.applyPon(seat, tile, discarder);
      }
    }
    for (const seat of order) {
      const a = answers[seat];
      if (asks[seat] && a && a.tiles && asks[seat].chi) {
        this.pending = null;
        if (this.applyChi(seat, tile, discarder, a.tiles)) return;
      }
    }
    // 未和牌者进入临时振听（仅对放弃荣和的人生效）
    for (const seat of Object.keys(asks).map(Number)) {
      if (answers[seat] === 'pass' && asks[seat].ron) this.seats[seat].tempFuriten = true;
    }
    this.pending = null;
    this.nextTurn(discarder);
  }

  chiOptions(seat, tile) {
    const i = idx(tile);
    if (i >= 27) return [];
    const hand = this.seats[seat].hand;
    const c = toCounts(hand);
    const res = [];
    for (const start of [i - 2, i - 1, i]) {
      if (start < 0 || start + 2 > 26) continue;
      if (Math.floor(start / 9) !== Math.floor(i / 9)) continue;
      const need = [start, start + 1, start + 2].filter(x => x !== i);
      if (need.every(x => c[x] > 0)) res.push(need.map(x => tileOf(x)));
    }
    return res;
  }

  removeDiscard(discarder) {
    const s = this.seats[discarder];
    s.discards.pop();
    this.pool.pop();
  }

  applyChi(seat, tile, from, tiles) {
    const s = this.seats[seat];
    const hand = s.hand.slice();
    if (!Array.isArray(tiles) || tiles.length !== 2) return false;
    for (const t of tiles) {
      const k = hand.indexOf(t);
      if (k < 0) return false;
      hand.splice(k, 1);
    }
    const all = tiles.concat(tile).map(idx).sort((a, b) => a - b);
    if (all[1] !== all[0] + 1 || all[2] !== all[0] + 2) return false;
    if (Math.floor(all[0] / 9) !== Math.floor(all[2] / 9) || all[2] >= 27) return false;
    s.hand = hand;
    s.melds.push({ type: 'chi', tile: tileOf(all[0]), from });
    this.removeDiscard(from);
    this.anyCall = true;
    for (const x of this.seats) x.ippatsu = false;
    this.addLog(`${s.name} 吃 ${tileName(tile)}`);
    this.enterDiscard(seat);
    return true;
  }

  applyPon(seat, tile, from) {
    const s = this.seats[seat];
    for (let k = 0; k < 2; k++) s.hand.splice(s.hand.indexOf(tile), 1);
    s.melds.push({ type: 'pon', tile, from });
    this.removeDiscard(from);
    this.anyCall = true;
    for (const x of this.seats) x.ippatsu = false;
    s.tempFuriten = false;
    this.addLog(`${s.name} 碰 ${tileName(tile)}`);
    this.enterDiscard(seat);
  }

  applyKanCall(seat, tile, from) {
    const s = this.seats[seat];
    for (let k = 0; k < 3; k++) s.hand.splice(s.hand.indexOf(tile), 1);
    s.melds.push({ type: 'kan', tile, from });
    this.removeDiscard(from);
    this.anyCall = true;
    for (const x of this.seats) x.ippatsu = false;
    s.tempFuriten = false;
    this.kanCount++;
    this.doraCount = Math.min(4, this.doraCount + 1);
    this.addLog(`${s.name} 杠 ${tileName(tile)}`);
    this.broadcastSnap();
    this.after(0.4, () => this.drawFor(seat, true));
  }

  enterDiscard(seat) {
    if (this.over) return;
    this.turn = seat;
    this.pending = { phase: 'discard', seat };
    this.broadcastSnap();
    this.scheduleTurn(seat);
  }

  nextTurn(discarder) {
    if (this.over) return;
    if (process.env.MJ_DEBUG) console.log('[next] from', discarder);
    this.drawFor((discarder + 1) % 4);
  }

  turnact(seat, a, tile) {
    if (this.over || !this.pending || this.pending.phase !== 'turn' || this.pending.seat !== seat) return;
    const s = this.seats[seat];
    if (a === 'tsumo') {
      const win = evalWin(this.winCtx(seat, s.hand, this.pending.tile, true, { rinshan: this.pending.rinshan }));
      if (!win) return;
      return this.declareWin(seat, this.pending.tile, true, { rinshan: this.pending.rinshan });
    }
    if (a === 'ankan') {
      if (!tile || toCounts(s.hand)[idx(tile)] < 4) return;
      for (let k = 0; k < 4; k++) s.hand.splice(s.hand.indexOf(tile), 1);
      s.melds.push({ type: 'kan', tile, concealed: true });
      this.kanCount++;
      this.doraCount = Math.min(4, this.doraCount + 1);
      this.anyCall = true;
      for (const x of this.seats) x.ippatsu = false;
      this.addLog(`${s.name} 暗杠 ${tileName(tile)}`);
      this.broadcastSnap();
      return this.after(0.4, () => this.drawFor(seat, true));
    }
    if (a === 'kakan') {
      if (!tile || !s.hand.includes(tile)) return;
      const m = s.melds.find(m => m.type === 'pon' && m.tile === tile);
      if (!m) return;
      // 抢杠：他家可荣和
      for (let k = 1; k <= 3; k++) {
        const other = (seat + k) % 4;
        if (this.canRon(other, tile)) {
          this.addLog(`${this.seats[other].name} 抢杠！`);
          return this.declareWin(other, tile, false, { from: seat, chankan: true });
        }
      }
      s.hand.splice(s.hand.indexOf(tile), 1);
      m.type = 'kan';
      m.concealed = false;
      this.kanCount++;
      this.doraCount = Math.min(4, this.doraCount + 1);
      this.anyCall = true;
      for (const x of this.seats) x.ippatsu = false;
      this.addLog(`${s.name} 加杠 ${tileName(tile)}`);
      this.broadcastSnap();
      return this.after(0.4, () => this.drawFor(seat, true));
    }
    if (a === 'skip') return;
  }

  winCtx(seat, hand, winTile, tsumo, extra = {}) {
    const s = this.seats[seat];
    return {
      hand, melds: s.melds, winTile, tsumo,
      riichi: s.riichi, doubleRiichi: s.doubleRiichi, ippatsu: s.ippatsu,
      haitei: tsumo && this.live.length === 0,
      houtei: !tsumo && this.live.length === 0,
      rinshan: !!extra.rinshan, chankan: !!extra.chankan,
      seatWind: 27 + ((seat - this.dealer + 4) % 4),
      roundWind: 27,
      doraIndicators: this.doraIndicators(),
      uraIndicators: this.uraIndicators(),
    };
  }

  canRon(seat, tile) {
    const s = this.seats[seat];
    if (s.tempFuriten) return false;
    if (s.hand.length + s.melds.length * 3 !== 13) return false;
    const hand = s.hand.concat(tile);
    if (!agari(hand, s.melds)) return false;
    // 必须有役才能荣和
    if (!evalWin(this.winCtx(seat, hand, tile, false))) return false;
    const w = waits(s.hand, s.melds);
    if (s.discards.some(d => w.includes(d.tile))) return false;
    return true;
  }

  declareWin(seat, tile, tsumo, extra = {}) {
    if (this.over) return false;
    const s = this.seats[seat];
    const hand = tsumo ? s.hand.slice() : s.hand.concat(tile);
    const res = evalWin(this.winCtx(seat, hand, tile, tsumo, extra));
    if (!res) return false;
    const delta = [0, 0, 0, 0];
    if (tsumo) {
      for (let i = 0; i < 4; i++) {
        if (i === seat) continue;
        const pay = (this.dealer !== seat && i === this.dealer) ? res.payDealer : res.payChild;
        delta[i] -= pay;
        delta[seat] += pay;
      }
    } else {
      const from = extra.from;
      delta[from] -= res.ron;
      delta[seat] += res.ron;
    }
    if (this.sticks) {
      delta[seat] += this.sticks * 1000;
      this.sticks = 0;
      this.stickOwners = [];
    }
    for (let i = 0; i < 4; i++) {
      this.seats[i].score += delta[i];
    }
    s.win = {
      zimo: tsumo, from: extra.from, tile,
      tags: res.yaku.map(y => `${y.name}${y.han ? ' ' + y.han : ''}`),
      yaku: res.yaku, han: res.han, fu: res.fu,
      points: tsumo ? res.tsumoTotal : res.ron,
      limit: res.limit, chankan: !!extra.chankan, rinshan: !!extra.rinshan,
    };
    this.addLog(`${s.name} ${tsumo ? '自摸' : '荣和'} ${tileName(tile)}！${res.yaku.map(y => y.name).join(' ')} ${res.han}番${res.fu ? res.fu + '符' : ''}`);
    this.endGame('win', { winner: seat, tsumo, tile, detail: res });
    return true;
  }

  exhaustive() {
    if (this.over) return;
    if (process.env.MJ_DEBUG) console.log('[exhaustive]');
    this.addLog('牌山摸尽，流局');
    // 单局制：流局时立直棒退还给宣告者
    for (const owner of this.stickOwners) this.seats[owner].score += 1000;
    if (this.stickOwners.length) this.addLog('立直棒已退还');
    this.sticks = 0;
    this.stickOwners = [];
    let tenpai = 0;
    for (const s of this.seats) {
      s.tenpai = waits(s.hand, s.melds).length > 0;
      if (s.tenpai) tenpai++;
    }
    const noten = 4 - tenpai;
    const delta = [0, 0, 0, 0];
    if (tenpai && noten) {
      const total = 3000;
      for (let i = 0; i < 4; i++) {
        if (this.seats[i].tenpai) delta[i] += Math.floor(total / tenpai);
        else delta[i] -= Math.floor(total / noten);
      }
    }
    for (let i = 0; i < 4; i++) this.seats[i].score += delta[i];
    this.endGame('draw', { tenpai: this.seats.map(s => s.tenpai) });
  }

  endGame(type, info) {
    if (this.over) return;
    this.over = true;
    this.clearTimers();
    this.pending = null;
    this.room.state = 'over';
    const detail = this.seats.map((s, i) => ({
      name: s.name, isAI: s.isAI,
      score: s.score - START_SCORE,
      total: this.room.totals[i] + (s.score - START_SCORE),
      coin: this.room.players[i].username ? Math.round((s.score - START_SCORE) / 100) : null,
      hu: s.win || null,
      tenpai: s.tenpai || false,
      riichi: s.riichi,
    }));
    this.result = {
      type, winner: info.winner ?? -1, tsumo: !!info.tsumo,
      tile: info.tile || null, tenpai: info.tenpai || null,
      detail: detail.map((d, i) => ({
        ...d,
        tags: d.hu ? d.hu.tags : (type === 'draw' && d.tenpai ? ['听牌'] : []),
        yaku: d.hu ? d.hu.yaku : [],
        han: d.hu ? d.hu.han : 0,
        fu: d.hu ? d.hu.fu : 0,
        points: d.hu ? d.hu.points : 0,
        limit: d.hu ? d.hu.limit : '',
      })),
    };
    for (let i = 0; i < 4; i++) this.room.totals[i] += this.seats[i].score - START_SCORE;
    settleCoins('riichi', this.room, this.seats.map(s => ({ score: s.score - START_SCORE })));
    this.broadcastSnap();
    this.room.broadcast({ t: 'over', detail: this.result.detail, type, winner: this.result.winner });
  }

  // ---------- 快照 ----------
  optionsFor(seat) {
    const p = this.pending;
    if (!p || this.over) return null;
    if (p.phase === 'turn' && p.seat === seat) {
      const s = this.seats[seat];
      const o = this.turnOptions(seat);
      return {
        kind: 'turn', tsumo: o.tsumo, ankan: o.ankan, kakan: o.kakan,
        riichi: o.riichi, riichiTiles: o.riichiTiles, tile: p.tile,
      };
    }
    if (p.phase === 'discard' && p.seat === seat) {
      return { kind: 'discard', riichi: false };
    }
    if (p.phase === 'respond' && p.asked.includes(seat) && !p.answers[seat]) {
      const o = p.asks[seat];
      return {
        kind: 'respond', rid: p.rid, from: p.discarder, tile: p.tile,
        ron: !!o.ron, pon: !!o.pon, kan: !!o.kan, chi: o.chi || [],
      };
    }
    return null;
  }

  snapFor(seat) {
    const s = this.seats[seat];
    return {
      t: 'game', version: ++this.version,
      you: seat,
      names: this.seats.map(x => x.name),
      isAI: this.seats.map(x => x.isAI),
      online: this.room.players.map(p => p ? p.online : false),
      trustee: this.room.players.map(p => !!(p && p.trustee)),
      dealer: this.dealer,
      turn: this.turn,
      round: 1,
      wall: this.live.length,
      scores: this.seats.map(x => x.score),
      totals: this.seats.map((x, i) => this.room.totals[i] + (x.score - START_SCORE)),
      hand: s.hand,
      drawn: s.drawnTile,
      melds: this.seats.map(x => x.melds),
      handCounts: this.seats.map(x => x.hand.length),
      discards: this.seats.map(x => x.discards),
      pool: this.pool,
      riichi: this.seats.map(x => x.riichi),
      sticks: this.sticks,
      dora: this.doraIndicators(),
      doraCount: this.doraCount,
      kanCount: this.kanCount,
      lastDiscard: this.pool.length ? this.pool[this.pool.length - 1] : null,
      yourOptions: this.optionsFor(seat),
      log: this.log.slice(-8),
      over: this.over,
      result: this.result,
      allHands: this.over ? this.seats.map(x => x.hand) : null,
    };
  }

  broadcastSnap() {
    for (let i = 0; i < 4; i++) {
      const p = this.room.players[i];
      if (p && p.ws && p.ws.readyState === 1) {
        try { p.ws.send(JSON.stringify(this.snapFor(i))); } catch { /* ignore */ }
      }
    }
  }
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server });
const clients = new Map(); // ws -> { room, seat }

wss.on('connection', (ws, req) => {
  ws._user = decodeURIComponent(req.headers['x-user'] || '') || null;
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    handle(ws, m);
  });
  ws.on('close', () => {
    const c = clients.get(ws);
    clients.delete(ws);
    if (!c) return;
    const { room, seat } = c;
    if (room.players[seat]) room.players[seat].online = false;
    room.broadcastRoom();
    room.broadcast({ t: 'rooms', rooms: listRooms() });
    if (room.state === 'playing' && room.game) {
      room.game.room.players[seat].trustee = true;
      room.game.broadcastSnap();
    }
  });
  send(ws, { t: 'rooms', rooms: listRooms() });
});

function send(ws, msg) {
  if (ws.readyState === 1) {
    try { ws.send(JSON.stringify(msg)); } catch { /* ignore */ }
  }
}

function listRooms() {
  const list = [];
  for (const r of rooms.values()) {
    if (r.state === 'waiting') {
      list.push({ id: r.id, host: r.players[r.host].name, count: r.players.length });
    }
  }
  return list;
}

function handle(ws, m) {
  switch (m.t) {
    case 'list':
      send(ws, { t: 'rooms', rooms: listRooms() });
      break;
    case 'create': {
      const name = String(m.name || '玩家').slice(0, 12);
      const room = new Room(name);
      room.players[0].ws = ws;
      room.players[0].username = ws._user || null;
      ws._room = room;
      ws._seat = 0;
      clients.set(ws, { room, seat: 0 });
      rooms.set(room.id, room);
      send(ws, { t: 'joined', seat: 0 });
      room.broadcastRoom();
      room.broadcastRooms();
      break;
    }
    case 'join': {
      const room = rooms.get(String(m.room || ''));
      if (!room) { send(ws, { t: 'msg', text: '房间不存在' }); return; }
      if (ws._room) leaveRoom(ws, true);
      const name = String(m.name || '玩家').slice(0, 12);
      const err = room.join(ws, name);
      if (err) { send(ws, { t: 'msg', text: err }); return; }
      clients.set(ws, { room, seat: ws._seat });
      send(ws, { t: 'joined', seat: ws._seat });
      room.broadcastRoom();
      room.broadcastRooms();
      break;
    }
    case 'addAI': {
      const room = ws._room;
      if (!room || room.host !== ws._seat) return;
      room.addAI();
      break;
    }
    case 'start': {
      const room = ws._room;
      if (!room || room.host !== ws._seat || room.state !== 'waiting') return;
      while (room.players.length < 4) room.addAI();
      room.state = 'playing';
      room.dealerSeq = (room.dealerSeq || 0) % 4;
      room.game = new Game(room, room.dealerSeq);
      room.broadcastRoom();
      room.game.start();
      break;
    }
    case 'restart': {
      const room = ws._room;
      if (!room || room.host !== ws._seat || room.state !== 'over') return;
      room.dealerSeq = (room.dealerSeq + 1) % 4;
      room.game = new Game(room, room.dealerSeq);
      room.state = 'playing';
      room.broadcastRoom();
      room.game.start();
      break;
    }
    case 'leave':
      leaveRoom(ws, false);
      break;
    case 'discard': {
      const room = ws._room;
      if (!room || !room.game) return;
      room.game.doDiscard(ws._seat, String(m.tile || ''), !!m.riichi);
      break;
    }
    case 'turnact': {
      const room = ws._room;
      if (!room || !room.game) return;
      room.game.turnact(ws._seat, m.a, m.tile);
      break;
    }
    case 'respond': {
      const room = ws._room;
      if (!room || !room.game) return;
      room.game.answerResponse(ws._seat, m.a, m.tiles, m.rid);
      break;
    }
    case 'trustee': {
      const room = ws._room;
      if (!room) return;
      const p = room.players[ws._seat];
      if (!p) return;
      p.trustee = !!m.on;
      if (room.game) {
        room.game.broadcastSnap();
        if (p.trustee && room.game.pending) {
          const seat = ws._seat;
          const g = room.game;
          g.after(0.3, () => {
            if (g.over) return;
            if (g.pending && g.pending.phase === 'turn' && g.pending.seat === seat) g.autoTurn(seat);
            else if (g.pending && g.pending.phase === 'discard' && g.pending.seat === seat) g.autoDiscard(seat);
            else if (g.pending && g.pending.phase === 'respond' && g.pending.asked.includes(seat) && !g.pending.answers[seat]) {
              g.answerResponse(seat, 'pass', null, g.pending.rid);
            }
          });
        }
      }
      room.broadcastRoom();
      break;
    }
  }
}

function leaveRoom(ws, quiet) {
  const room = ws._room;
  if (!room) return;
  const seat = ws._seat;
  if (room.state === 'waiting') {
    room.players.splice(seat, 1);
    room.players.forEach((p, i) => { if (p.ws) p.ws._seat = i; });
    for (const [sock, c] of clients) if (c.room === room) c.seat = sock._seat;
    if (room.players.length === 0) {
      rooms.delete(room.id);
    } else {
      if (room.host === seat) room.host = 0;
      else if (room.host > seat) room.host--;
      room.broadcastRoom();
    }
    room.broadcastRooms();
  } else {
    const p = room.players[seat];
    if (p) { p.online = false; p.trustee = true; }
  }
  ws._room = null;
  ws._seat = -1;
  if (!quiet) send(ws, { t: 'left' });
}

server.listen(PORT, () => {
  console.log(`[riichi] listening on ${PORT}`);
});
