/* 大富翁：3 人局（玩家 + 2 电脑）· 28 格环形棋盘 · 买地收租 · 破产淘汰 · 金币结算 */
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 13017);

const AMOUNTS = [10, 25, 50, 100];
const START_CASH = 1500;
const GO_SALARY = 200;
const MAX_ROUND = Number(process.env.MAX_ROUND || 30);      // 回合上限，超时按总资产判定
const AI_RESERVE = 200;    // 电脑买房后至少保留的现金
const N = 28;

/* ---------- 棋盘 ---------- */
const CELLS = [
  { t: 'go', name: '起点', short: 'GO' },
  { t: 'prop', name: '地中海大道', short: '地中海', price: 60, rent: 10 },
  { t: 'chance', name: '机会', short: '?' },
  { t: 'prop', name: '波罗的海大道', short: '波罗的海', price: 60, rent: 14 },
  { t: 'tax', name: '所得税', short: '所得税', amount: 100 },
  { t: 'prop', name: '东方大道', short: '东方', price: 100, rent: 22 },
  { t: 'prop', name: '佛蒙特大道', short: '佛蒙特', price: 100, rent: 22 },
  { t: 'jail', name: '监狱（探监）', short: '监狱' },
  { t: 'prop', name: '康涅狄格大道', short: '康涅狄格', price: 120, rent: 28 },
  { t: 'chance', name: '机会', short: '?' },
  { t: 'prop', name: '圣查尔斯广场', short: '圣查尔斯', price: 140, rent: 34 },
  { t: 'tax', name: '奢侈税', short: '奢侈税', amount: 120 },
  { t: 'parking', name: '免费停车', short: '停车' },
  { t: 'prop', name: '圣詹姆斯广场', short: '圣詹姆斯', price: 180, rent: 42 },
  { t: 'prop', name: '田纳西大道', short: '田纳西', price: 180, rent: 42 },
  { t: 'chance', name: '机会', short: '?' },
  { t: 'prop', name: '纽约大道', short: '纽约', price: 200, rent: 50 },
  { t: 'gotojail', name: '入狱', short: '入狱' },
  { t: 'prop', name: '伊利诺伊大道', short: '伊利诺伊', price: 220, rent: 54 },
  { t: 'prop', name: '印第安纳大道', short: '印第安纳', price: 220, rent: 54 },
  { t: 'chance', name: '机会', short: '?' },
  { t: 'prop', name: '大西洋城', short: '大西洋城', price: 260, rent: 62 },
  { t: 'prop', name: '文特诺大道', short: '文特诺', price: 260, rent: 62 },
  { t: 'tax', name: '遗产税', short: '遗产税', amount: 150 },
  { t: 'prop', name: '太平洋大道', short: '太平洋', price: 300, rent: 72 },
  { t: 'prop', name: '北卡罗来纳大道', short: '北卡罗来纳', price: 300, rent: 72 },
  { t: 'chance', name: '机会', short: '?' },
  { t: 'prop', name: '宾夕法尼亚大道', short: '宾夕法尼亚', price: 320, rent: 78 }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const dice = () => 1 + Math.floor(Math.random() * 6);
const netWorth = p => p.cash + p.props.reduce((s, i) => s + CELLS[i].price, 0);

/* ---------- 对局状态 ---------- */
function newGame(bet) {
  return {
    bet,
    players: [
      { id: 0, name: '你', cash: START_CASH, pos: 0, props: [], alive: true, jail: 0 },
      { id: 1, name: '阿福', cash: START_CASH, pos: 0, props: [], alive: true, jail: 0 },
      { id: 2, name: '小美', cash: START_CASH, pos: 0, props: [], alive: true, jail: 0 }
    ],
    owner: {},
    turn: 0,
    round: 1,
    over: null,
    active: true,
    rolling: false,
    awaitRoll: false,
    pending: null,
    log: []
  };
}

function publicState(gs) {
  return {
    t: 'state',
    bet: gs.bet,
    round: gs.round,
    turn: gs.turn,
    board: CELLS,
    owner: gs.owner,
    over: gs.over,
    players: gs.players.map(p => ({
      id: p.id, name: p.name, cash: p.cash, pos: p.pos,
      props: p.props.slice(), alive: p.alive, jail: p.jail
    }))
  };
}

function makeCtx(ws, gs) {
  const ctx = {
    user: ws._user || null,
    send(obj) {
      if (ws.readyState === 1) ws.send(JSON.stringify(obj));
    },
    state() { ctx.send(publicState(gs)); },
    log(text) {
      gs.log.push(text);
      if (gs.log.length > 40) gs.log.shift();
      ctx.send({ t: 'log', text });
    }
  };
  return ctx;
}

/* ---------- 金币结算 ---------- */
function settleCoins(entries) {
  if (!entries.length) return;
  console.error('[settle]', JSON.stringify(entries));
  const gateway = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  fetch(`${gateway}/api/coins/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify({ game: 'dafuweng', entries })
  }).catch(() => {
    // 上报失败不影响牌局
  });
}

function endGame(gs, result, ctx) {
  if (gs.over) return;
  gs.active = false;
  if (gs.pending) gs.pending.finish(null);
  const delta = result.winner === 'win' ? gs.bet : result.winner === 'lose' ? -gs.bet : 0;
  gs.over = {
    winner: result.winner,
    reason: result.reason,
    delta,
    worth: gs.players.map(p => ({ id: p.id, worth: netWorth(p), alive: p.alive }))
  };
  ctx.state();
  ctx.send({ t: 'over', over: gs.over });
  if (ctx.user && delta !== 0) settleCoins([{ user: ctx.user, delta }]);
}

/* ---------- 金钱与地产 ---------- */
function bankrupt(gs, p, ctx) {
  if (!p.alive) return;
  p.cash = 0;
  p.alive = false;
  for (const idx of p.props) delete gs.owner[idx];
  p.props = [];
  p.pos = -1;
  ctx.log(`${p.name} 破产出局`);
  ctx.state();
  const left = gs.players.filter(x => x.alive);
  if (!gs.players[0].alive) {
    endGame(gs, { winner: 'lose', reason: 'bankrupt' }, ctx);
  } else if (left.length === 1) {
    endGame(gs, { winner: 'win', reason: 'last' }, ctx);
  }
}

// 支付 amount；toId 为 null 时钱归银行。付不起则破产
function charge(gs, p, amount, toId, ctx) {
  const paid = Math.min(p.cash, amount);
  p.cash -= paid;
  if (toId != null && gs.players[toId]) gs.players[toId].cash += paid;
  if (paid < amount) {
    bankrupt(gs, p, ctx);
    return false;
  }
  return true;
}

function buyProp(gs, p, idx, ctx) {
  const cell = CELLS[idx];
  if (!cell || cell.t !== 'prop') return false;
  if (gs.owner[idx] !== undefined) return false;
  if (p.cash < cell.price) return false;
  p.cash -= cell.price;
  p.props.push(idx);
  gs.owner[idx] = p.id;
  ctx.log(`${p.name} 买下 ${cell.name}（${cell.price} 金币）`);
  ctx.state();
  return true;
}

function askBuy(gs, p, ctx) {
  return new Promise(resolve => {
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      if (gs.pending && gs.pending.finish === finish) gs.pending = null;
      clearTimeout(timer);
      resolve(ok);
    };
    // 玩家长时间不决策则自动放弃，避免卡局
    const timer = setTimeout(() => finish(false), 15000);
    gs.pending = { finish };
    ctx.send({ t: 'ask', kind: 'buy', cell: p.pos, price: CELLS[p.pos].price, cash: p.cash });
  });
}

/* ---------- 机会 ---------- */
const CHANCE = [
  { text: '银行分红，收入 150 金币', cash: 150 },
  { text: '房屋修缮，支出 80 金币', cash: -80 },
  { text: '违章停车，罚款 60 金币', cash: -60 },
  { text: '中了彩票，收入 100 金币', cash: 100 },
  { text: '顺风快车，前进 3 格', step: 3 },
  { text: '返回起点，领取工资', go: true }
];

async function resolveChance(gs, p, ctx, depth) {
  const c = CHANCE[Math.floor(Math.random() * CHANCE.length)];
  ctx.send({ t: 'chance', player: p.id, text: c.text });
  ctx.log(`${p.name} 抽到机会：${c.text}`);
  if (c.cash != null) {
    if (c.cash > 0) {
      p.cash += c.cash;
      ctx.state();
    } else {
      charge(gs, p, -c.cash, null, ctx);
      ctx.state();
    }
    await sleep(650);
    return;
  }
  if (c.go) {
    p.pos = 0;
    p.cash += GO_SALARY;
    ctx.send({ t: 'move', player: p.id, from: 0, path: [0], jump: true });
    ctx.log(`${p.name} 回到起点，领取工资 ${GO_SALARY}`);
    ctx.state();
    await sleep(700);
    return;
  }
  if (c.step) {
    const from = p.pos;
    const path = [];
    for (let i = 0; i < c.step; i++) {
      p.pos = (p.pos + 1) % N;
      path.push(p.pos);
      if (p.pos === 0) {
        p.cash += GO_SALARY;
        ctx.log(`${p.name} 经过起点，领取工资 ${GO_SALARY}`);
      }
    }
    ctx.send({ t: 'move', player: p.id, from, path });
    ctx.state();
    await sleep(100 * path.length + 280);
    if (depth < 1 && p.alive) {
      const cell = CELLS[p.pos];
      if (cell.t === 'prop' || cell.t === 'tax') await resolveCell(gs, p, ctx, depth + 1);
    }
  }
}

/* ---------- 落格结算 ---------- */
async function resolveCell(gs, p, ctx, depth) {
  if (!gs.active || gs.over || !p.alive) return;
  const idx = p.pos;
  const cell = CELLS[idx];
  if (!cell) return;

  if (cell.t === 'prop') {
    const ownerId = gs.owner[idx];
    if (ownerId === undefined) {
      if (p.id === 0) {
        if (p.cash >= cell.price) {
          const ok = await askBuy(gs, p, ctx);
          if (!gs.active || gs.over) return;
          if (ok) buyProp(gs, p, idx, ctx);
          else ctx.log(`${p.name} 放弃购买 ${cell.name}`);
          await sleep(420);
        } else {
          ctx.log(`${p.name} 现金不足，无法购买 ${cell.name}`);
        }
      } else {
        await sleep(420);
        if (p.cash - cell.price >= AI_RESERVE && Math.random() < 0.92) buyProp(gs, p, idx, ctx);
        else ctx.log(`${p.name} 放弃购买 ${cell.name}`);
        await sleep(420);
      }
    } else if (ownerId !== p.id) {
      const owner = gs.players[ownerId];
      if (owner && owner.alive) {
        ctx.log(`${p.name} 停在 ${cell.name}，向 ${owner.name} 支付租金 ${cell.rent}`);
        charge(gs, p, cell.rent, ownerId, ctx);
        ctx.state();
        await sleep(650);
      }
    } else {
      ctx.log(`${p.name} 回到自己的 ${cell.name}`);
    }
    return;
  }

  if (cell.t === 'tax') {
    ctx.log(`${p.name} 缴纳${cell.name} ${cell.amount} 金币`);
    charge(gs, p, cell.amount, null, ctx);
    ctx.state();
    await sleep(650);
    return;
  }

  if (cell.t === 'gotojail') {
    p.pos = 7;
    p.jail = 1;
    ctx.send({ t: 'move', player: p.id, from: 17, path: [7], jump: true });
    ctx.log(`${p.name} 被送进监狱，下回合暂停`);
    ctx.state();
    await sleep(700);
    return;
  }

  if (cell.t === 'chance') {
    await resolveChance(gs, p, ctx, depth);
    return;
  }

  if (cell.t === 'parking') {
    ctx.log(`${p.name} 在免费停车区休息`);
    return;
  }

  if (cell.t === 'jail') {
    ctx.log(`${p.name} 探监访友，无事发生`);
    return;
  }

  if (cell.t === 'go') {
    ctx.log(`${p.name} 停在起点`);
  }
}

/* ---------- 回合驱动 ---------- */
async function nextTurn(gs, ctx) {
  if (!gs.active || gs.over) return;
  let n = gs.turn;
  for (let i = 0; i < 3; i++) {
    n = (n + 1) % 3;
    if (n === 0) gs.round++;
    if (gs.players[n].alive) break;
  }
  if (gs.round > MAX_ROUND) {
    finishByAssets(gs, ctx);
    return;
  }
  gs.turn = n;
  ctx.state();
  await sleep(450);
  await startTurn(gs, ctx);
}

function finishByAssets(gs, ctx) {
  const me = gs.players[0];
  const others = gs.players.filter(p => p.id !== 0 && p.alive).map(netWorth);
  const best = others.length ? Math.max(...others) : 0;
  const my = netWorth(me);
  const winner = !me.alive ? 'lose' : my > best ? 'win' : my < best ? 'lose' : 'draw';
  ctx.log(`回合用尽，按总资产结算：你 ${my}`);
  endGame(gs, { winner, reason: 'rounds' }, ctx);
}

async function startTurn(gs, ctx) {
  if (!gs.active || gs.over) return;
  const p = gs.players[gs.turn];
  if (!p.alive) {
    await nextTurn(gs, ctx);
    return;
  }
  if (p.jail > 0) {
    p.jail--;
    ctx.log(`${p.name} 在监狱中，暂停一回合`);
    ctx.state();
    await sleep(850);
    await nextTurn(gs, ctx);
    return;
  }
  if (p.id === 0) {
    gs.awaitRoll = true;
    ctx.state();
    ctx.send({ t: 'prompt', action: 'roll' });
    return;
  }
  await sleep(650);
  await rollTurn(gs, ctx);
}

async function rollTurn(gs, ctx) {
  if (!gs.active || gs.over || gs.rolling) return;
  const p = gs.players[gs.turn];
  if (!p || !p.alive) return;
  if (gs.turn === 0) {
    if (!gs.awaitRoll) return;
    gs.awaitRoll = false;
  }
  gs.rolling = true;

  const d1 = dice();
  const d2 = dice();
  ctx.send({ t: 'dice', player: p.id, dice: [d1, d2] });
  ctx.state();
  // 与客户端约 0.88 秒的翻滚/落定动画匹配，随后再开始逐格移动。
  await sleep(1150);

  const from = p.pos;
  const path = [];
  for (let i = 0; i < d1 + d2; i++) {
    p.pos = (p.pos + 1) % N;
    path.push(p.pos);
    if (p.pos === 0) {
      p.cash += GO_SALARY;
      ctx.log(`${p.name} 经过起点，领取工资 ${GO_SALARY}`);
    }
  }
  ctx.send({ t: 'move', player: p.id, from, path });
  ctx.log(`${p.name} 掷出 ${d1}+${d2}，前进 ${d1 + d2} 格`);
  ctx.state();
  await sleep(100 * path.length + 280);

  await resolveCell(gs, p, ctx, 0);
  gs.rolling = false;
  if (!gs.active || gs.over) return;
  await nextTurn(gs, ctx);
}

/* ---------- HTTP + WS ---------- */
const server = http.createServer((req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: '/dafuweng/ws' });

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

  send({ t: 'ready', amounts: AMOUNTS, board: CELLS });

  const stopGame = () => {
    const gs = ws._game;
    if (!gs) return;
    gs.active = false;
    gs.awaitRoll = false;
    if (gs.pending) gs.pending.finish(null);
  };

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(String(raw)); } catch { return; }

    if (m.t === 'hello') {
      send({ t: 'hello', ok: true });
      return;
    }

    if (m.t === 'new') {
      const bet = AMOUNTS.includes(Number(m.bet)) ? Number(m.bet) : 25;
      stopGame();
      const gs = newGame(bet);
      ws._game = gs;
      const ctx = makeCtx(ws, gs);
      gs.ctx = ctx;
      ctx.state();
      ctx.log(`新对局开始 · 押注 ${bet} 金币 · 每人 ${START_CASH} 现金`);
      ctx.log('掷骰前进，买地收租；让两位电脑对手破产即获胜');
      startTurn(gs, ctx);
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

    if (m.t === 'roll') {
      if (gs.turn !== 0) {
        send({ t: 'error', message: '还没轮到你' });
        return;
      }
      if (!gs.awaitRoll) return;
      rollTurn(gs, gs.ctx);
      return;
    }

    if (m.t === 'buy' || m.t === 'skip') {
      if (!gs.pending) return;
      gs.pending.finish(m.t === 'buy');
      return;
    }
  });

  ws.on('close', stopGame);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`大富翁服务已启动: http://127.0.0.1:${PORT}（ws /dafuweng/ws）`);
});
