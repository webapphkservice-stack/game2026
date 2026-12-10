/* 中国象棋：服务端权威棋盘规则 + Alpha-Beta 人机对手 + 金币结算 */
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13016);

/* ---------- 棋子编码 ---------- */
const K = 1, A = 2, E = 3, H = 4, R = 5, C = 6, P = 7;
const RED = 1, BLACK = -1;
const AMOUNTS = [10, 25, 50, 100];
const LEVELS = {
  0: { depth: 1, ms: 150 },   // 简单：只看一步
  1: { depth: 2, ms: 500 },   // 普通：两步
  2: { depth: 3, ms: 1400 }   // 困难：三步
};
const MATE = 900000;
const TIMEOUT = Symbol('timeout');
// 子力价值（帅/将不参与比较，仅占位）
const PVAL = [0, 12000, 200, 200, 420, 900, 450, 90];

const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const HORSE_MOVES = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const ELEPHANT_MOVES = [[2, 2], [2, -2], [-2, 2], [-2, -2]];
const DIAG_MOVES = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

const sideOf = p => (p > 0 ? RED : BLACK);
const typeOf = p => (p > 0 ? p : -p);

function inPalace(side, x, y) {
  if (x < 3 || x > 5) return false;
  return side === RED ? (y >= 7 && y <= 9) : (y >= 0 && y <= 2);
}

function newBoard() {
  const b = new Int8Array(90);
  const back = [R, H, E, A, K, A, E, H, R];
  for (let x = 0; x < 9; x++) {
    b[x] = -back[x];       // 黑方底线（上方）
    b[81 + x] = back[x];   // 红方底线（下方）
  }
  b[19] = -C; b[25] = -C;  // 黑炮
  b[64] = C; b[70] = C;    // 红炮
  for (let x = 0; x < 9; x += 2) {
    b[27 + x] = -P;        // 黑卒
    b[54 + x] = P;         // 红兵
  }
  return b;
}

/* ---------- 走法生成 ---------- */
function genMoves(b, side) {
  const moves = [];
  for (let from = 0; from < 90; from++) {
    const p = b[from];
    if (p === 0 || sideOf(p) !== side) continue;
    const x = from % 9;
    const y = (from - x) / 9;
    const t = typeOf(p);

    if (t === R || t === C) {
      const cannon = t === C;
      for (let d = 0; d < 4; d++) {
        const dx = DIR4[d][0], dy = DIR4[d][1];
        let nx = x + dx, ny = y + dy, screen = false;
        while (nx >= 0 && nx < 9 && ny >= 0 && ny < 10) {
          const to = ny * 9 + nx;
          const q = b[to];
          if (!cannon) {
            if (q === 0) moves.push(from, to);
            else {
              if (sideOf(q) !== side) moves.push(from, to);
              break;
            }
          } else if (!screen) {
            if (q === 0) moves.push(from, to);
            else screen = true; // 炮架，不能吃
          } else if (q !== 0) {
            if (sideOf(q) !== side) moves.push(from, to); // 隔山打
            break;
          }
          nx += dx; ny += dy;
        }
      }
    } else if (t === H) {
      for (let d = 0; d < 8; d++) {
        const dx = HORSE_MOVES[d][0], dy = HORSE_MOVES[d][1];
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || tx > 8 || ty < 0 || ty > 9) continue;
        const lx = Math.abs(dx) === 2 ? x + dx / 2 : x;
        const ly = Math.abs(dy) === 2 ? y + dy / 2 : y;
        if (b[ly * 9 + lx] !== 0) continue; // 蹩马腿
        const q = b[ty * 9 + tx];
        if (q === 0 || sideOf(q) !== side) moves.push(from, ty * 9 + tx);
      }
    } else if (t === E) {
      for (let d = 0; d < 4; d++) {
        const dx = ELEPHANT_MOVES[d][0], dy = ELEPHANT_MOVES[d][1];
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || tx > 8 || ty < 0 || ty > 9) continue;
        if (side === RED ? ty < 5 : ty > 4) continue; // 象不过河
        if (b[(y + dy / 2) * 9 + (x + dx / 2)] !== 0) continue; // 塞象眼
        const q = b[ty * 9 + tx];
        if (q === 0 || sideOf(q) !== side) moves.push(from, ty * 9 + tx);
      }
    } else if (t === A) {
      for (let d = 0; d < 4; d++) {
        const tx = x + DIAG_MOVES[d][0], ty = y + DIAG_MOVES[d][1];
        if (!inPalace(side, tx, ty)) continue;
        const q = b[ty * 9 + tx];
        if (q === 0 || sideOf(q) !== side) moves.push(from, ty * 9 + tx);
      }
    } else if (t === K) {
      for (let d = 0; d < 4; d++) {
        const tx = x + DIR4[d][0], ty = y + DIR4[d][1];
        if (!inPalace(side, tx, ty)) continue;
        const q = b[ty * 9 + tx];
        if (q === 0 || sideOf(q) !== side) moves.push(from, ty * 9 + tx);
      }
    } else if (t === P) {
      const fy = side === RED ? y - 1 : y + 1;
      if (fy >= 0 && fy <= 9) {
        const q = b[fy * 9 + x];
        if (q === 0 || sideOf(q) !== side) moves.push(from, fy * 9 + x);
      }
      const crossed = side === RED ? y <= 4 : y >= 5;
      if (crossed) {
        for (const dx of [-1, 1]) {
          const tx = x + dx;
          if (tx < 0 || tx > 8) continue;
          const q = b[y * 9 + tx];
          if (q === 0 || sideOf(q) !== side) moves.push(from, y * 9 + tx);
        }
      }
    }
  }
  return moves;
}

/* 将（帅）所在格是否被 by 方攻击（含飞将） */
function isAttacked(b, kIdx, by) {
  const kx = kIdx % 9;
  const ky = (kIdx - kx) / 9;

  for (let d = 0; d < 4; d++) {
    const dx = DIR4[d][0], dy = DIR4[d][1];
    let nx = kx + dx, ny = ky + dy, seen = 0;
    while (nx >= 0 && nx < 9 && ny >= 0 && ny < 10) {
      const q = b[ny * 9 + nx];
      if (q !== 0) {
        const qs = sideOf(q);
        const qt = typeOf(q);
        if (seen === 0) {
          if (qs === by) {
            if (qt === R) return true;
            if (qt === K && dx === 0) return true; // 飞将
          }
        } else if (seen === 1) {
          if (qs === by && qt === C) return true; // 炮隔一子
          break;
        }
        seen++;
        if (seen >= 2) break;
      }
      nx += dx; ny += dy;
    }
  }

  for (let d = 0; d < 8; d++) {
    const dx = HORSE_MOVES[d][0], dy = HORSE_MOVES[d][1];
    const hx = kx + dx, hy = ky + dy;
    if (hx < 0 || hx > 8 || hy < 0 || hy > 9) continue;
    const q = b[hy * 9 + hx];
    if (q === 0 || sideOf(q) !== by || typeOf(q) !== H) continue;
    const lx = Math.abs(dx) === 2 ? hx - dx / 2 : hx;
    const ly = Math.abs(dy) === 2 ? hy - dy / 2 : hy;
    if (b[ly * 9 + lx] === 0) return true;
  }

  const ep = by === RED ? P : -P;
  const fy = by === RED ? ky + 1 : ky - 1;
  if (fy >= 0 && fy <= 9 && b[fy * 9 + kx] === ep) return true;
  for (const sx of [-1, 1]) {
    const px = kx + sx;
    if (px < 0 || px > 8) continue;
    if (b[ky * 9 + px] === ep) {
      const crossed = by === RED ? ky <= 4 : ky >= 5;
      if (crossed) return true;
    }
  }
  return false;
}

function findKing(b, side) {
  const k = side === RED ? K : -K;
  for (let i = 0; i < 90; i++) if (b[i] === k) return i;
  return -1;
}

function inCheck(b, side) {
  return isAttacked(b, findKing(b, side), -side);
}

function leavesKingSafe(b, side, from, to, kingIdx) {
  const cap = b[to];
  b[to] = b[from];
  b[from] = 0;
  const k = from === kingIdx ? to : kingIdx;
  const bad = k < 0 || isAttacked(b, k, -side);
  b[from] = b[to];
  b[to] = cap;
  return !bad;
}

function legalList(b, side) {
  const raw = genMoves(b, side);
  const kingIdx = findKing(b, side);
  const out = [];
  for (let i = 0; i < raw.length; i += 2) {
    const from = raw[i], to = raw[i + 1];
    if (leavesKingSafe(b, side, from, to, kingIdx)) out.push({ from, to, cap: b[to] });
  }
  return out;
}

/* ---------- 评估与搜索 ---------- */
function evaluate(b) {
  let score = 0;
  for (let i = 0; i < 90; i++) {
    const p = b[i];
    if (p === 0) continue;
    const side = sideOf(p);
    const t = typeOf(p);
    const x = i % 9;
    const y = (i - x) / 9;
    const ry = side === RED ? y : 9 - y; // 以红方视角看行进方向
    let v = PVAL[t];
    if (t === P) {
      v += (6 - ry) * 9;
      if (ry <= 4) v += 16 + (4 - ry) * 4; // 过河兵
      if (x >= 2 && x <= 6) v += 5;
    } else if (t === H) {
      v += 9 * (4 - Math.abs(x - 4));
      if (ry <= 5) v += 8;
    } else if (t === C) {
      v += 7 * (4 - Math.abs(x - 4));
    } else if (t === R) {
      if (ry <= 4) v += 16;
      v += 3 * (4 - Math.abs(x - 4));
    } else if (t === E) {
      v += 4 * (4 - Math.abs(x - 4));
    }
    score += side * v;
  }
  return score;
}

function moveScore(b, m) {
  if (!m.cap) return 0;
  return 10000 + PVAL[typeOf(m.cap)] * 10 - PVAL[typeOf(b[m.from])];
}

let nodes = 0;

function search(b, side, depth, alpha, beta, deadline, ply) {
  if ((++nodes & 127) === 0 && Date.now() > deadline) throw TIMEOUT;
  if (depth <= 0) return side * evaluate(b);

  const moves = legalList(b, side);
  if (moves.length === 0) return -MATE + ply; // 无棋可走即负
  moves.sort((m1, m2) => moveScore(b, m2) - moveScore(b, m1));

  let best = -Infinity;
  for (const m of moves) {
    const cap = b[m.to];
    b[m.to] = b[m.from];
    b[m.from] = 0;
    let sc;
    try {
      sc = -search(b, -side, depth - 1, -beta, -alpha, deadline, ply + 1);
    } finally {
      b[m.from] = b[m.to];
      b[m.to] = cap;
    }
    if (sc > best) best = sc;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function chooseMove(b, side, level) {
  const cfg = LEVELS[level] || LEVELS[1];
  const moves = legalList(b, side);
  if (moves.length === 0) return null;

  // 简单：一层估值 + 随机扰动，能吃子但会漏招
  if (level <= 0) {
    let best = moves[0], bestScore = -Infinity;
    for (const m of moves) {
      const cap = b[m.to];
      b[m.to] = b[m.from];
      b[m.from] = 0;
      const sc = side * evaluate(b) + Math.random() * 90;
      b[m.from] = b[m.to];
      b[m.to] = cap;
      if (sc > bestScore) { bestScore = sc; best = m; }
    }
    return best;
  }

  let best = moves[0];
  const deadline = Date.now() + cfg.ms;
  nodes = 0;
  for (let depth = 1; depth <= cfg.depth; depth++) {
    let alpha = -Infinity;
    let localBest = null;
    const ordered = moves.slice().sort((m1, m2) => moveScore(b, m2) - moveScore(b, m1));
    try {
      for (const m of ordered) {
        const cap = b[m.to];
        b[m.to] = b[m.from];
        b[m.from] = 0;
        let sc;
        try {
          sc = -search(b, -side, depth - 1, -Infinity, -alpha, deadline, 1);
        } finally {
          b[m.from] = b[m.to];
          b[m.to] = cap;
        }
        if (sc > alpha) { alpha = sc; localBest = m; }
      }
      if (localBest) best = localBest;
    } catch (e) {
      if (e !== TIMEOUT) throw e;
      break; // 超时则沿用上一层结果
    }
  }
  return best;
}

/* ---------- 对局状态 ---------- */
function newGame(level, bet) {
  return {
    board: newBoard(),
    turn: RED,
    level,
    bet,
    noCapture: 0,
    repeats: new Map(),
    over: null
  };
}

function positionKey(gs) {
  return Buffer.from(gs.board).toString('base64') + (gs.turn === RED ? 'r' : 'b');
}

function applyMove(gs, from, to) {
  const captured = gs.board[to];
  gs.board[to] = gs.board[from];
  gs.board[from] = 0;
  gs.noCapture = captured ? 0 : gs.noCapture + 1;
  gs.turn = -gs.turn;
  return captured;
}

// 走子后判定终局：无子可走（将死/困毙）负；120 半回合无吃子或三次重复局面判和
function judge(gs) {
  const reply = legalList(gs.board, gs.turn);
  if (reply.length === 0) {
    gs.over = {
      winner: gs.turn === RED ? 'b' : 'r',
      reason: inCheck(gs.board, gs.turn) ? 'checkmate' : 'stalemate'
    };
    return;
  }
  if (gs.noCapture >= 120) {
    gs.over = { winner: 'draw', reason: 'moves' };
    return;
  }
  const key = positionKey(gs);
  const count = (gs.repeats.get(key) || 0) + 1;
  gs.repeats.set(key, count);
  if (count >= 3) gs.over = { winner: 'draw', reason: 'repeat' };
}

/* ---------- 金币结算 ---------- */
function settleCoins(entries) {
  if (!entries.length) return;
  console.error('[settle]', JSON.stringify(entries));
  const gateway = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  fetch(`${gateway}/api/coins/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify({ game: 'xiangqi', entries })
  }).catch(() => {
    // 上报失败不影响牌局
  });
}

function settleGame(ws, gs) {
  const winner = gs.over.winner;
  const delta = winner === 'r' ? gs.bet : winner === 'b' ? -gs.bet : 0;
  gs.over.delta = delta;
  if (ws._user && delta !== 0) settleCoins([{ user: ws._user, delta }]);
}

function stateMsg(gs) {
  return {
    t: 'state',
    board: Array.from(gs.board),
    turn: gs.turn,
    level: gs.level,
    bet: gs.bet
  };
}

function moveMsg(gs, side, from, to, captured) {
  return {
    t: 'move',
    side: side === RED ? 'r' : 'b',
    from,
    to,
    captured: captured ? typeOf(captured) : 0,
    board: Array.from(gs.board),
    turn: gs.turn,
    check: inCheck(gs.board, gs.turn),
    over: gs.over
  };
}

/* ---------- HTTP + WS ---------- */
const server = http.createServer((req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: '/xiangqi/ws' });

wss.on('connection', (ws, req) => {
  ws._user = null;
  try {
    if (req && req.headers['x-user']) ws._user = decodeURIComponent(String(req.headers['x-user'])) || null;
  } catch {
    ws._user = null;
  }
  ws._game = null;

  const send = obj => {
    if (ws.readyState === 1) ws.send(JSON.stringify(obj));
  };

  send({ t: 'ready', amounts: AMOUNTS, levels: [0, 1, 2] });

  // 电脑走棋：略作停顿，模拟思考
  const aiTurn = gs => {
    setTimeout(() => {
      if (ws.readyState !== 1 || ws._game !== gs || gs.over || gs.turn !== BLACK) return;
      const mv = chooseMove(gs.board, BLACK, gs.level);
      if (!mv) {
        gs.over = { winner: 'r', reason: 'checkmate' };
        settleGame(ws, gs);
        send({ t: 'over', board: Array.from(gs.board), turn: gs.turn, check: false, over: gs.over });
        return;
      }
      const captured = applyMove(gs, mv.from, mv.to);
      judge(gs);
      if (gs.over) settleGame(ws, gs);
      send(moveMsg(gs, BLACK, mv.from, mv.to, captured));
    }, 340);
  };

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(String(raw)); } catch { return; }

    if (m.t === 'hello') {
      send({ t: 'hello', ok: true });
      return;
    }

    if (m.t === 'new') {
      const level = [0, 1, 2].includes(Number(m.level)) ? Number(m.level) : 1;
      const bet = AMOUNTS.includes(Number(m.bet)) ? Number(m.bet) : 25;
      ws._game = newGame(level, bet);
      send(stateMsg(ws._game));
      return;
    }

    const gs = ws._game;
    if (!gs) {
      send({ t: 'error', message: '请先开始对局' });
      return;
    }
    if (gs.over) {
      send({ t: 'error', message: '本局已结束' });
      return;
    }

    if (m.t === 'hints') {
      const from = Number(m.from);
      if (!(from >= 0 && from < 90) || gs.turn !== RED) return;
      const p = gs.board[from];
      if (!p || p < 0) {
        send({ t: 'hints', from, moves: [] });
        return;
      }
      const moves = legalList(gs.board, RED).filter(x => x.from === from).map(x => x.to);
      send({ t: 'hints', from, moves });
      return;
    }

    if (m.t === 'move') {
      if (gs.turn !== RED) {
        send({ t: 'error', message: '还没轮到你走' });
        return;
      }
      const from = Number(m.from), to = Number(m.to);
      if (!(from >= 0 && from < 90 && to >= 0 && to < 90)) return;
      const legal = legalList(gs.board, RED).some(x => x.from === from && x.to === to);
      if (!legal) {
        send({ t: 'error', message: '这一步不合规则' });
        return;
      }
      const captured = applyMove(gs, from, to);
      judge(gs);
      if (gs.over) settleGame(ws, gs);
      send(moveMsg(gs, RED, from, to, captured));
      if (!gs.over) aiTurn(gs);
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`中国象棋服务已启动: http://127.0.0.1:${PORT}（ws /xiangqi/ws）`);
});
