/* 德州扑克规则核心：7选5牌型评估、下注轮推进、分池结算 */
(function (root) {
  'use strict';

  var DH = root.DH || (root.DH = {});

  var SUITS = ['S', 'H', 'C', 'D'];
  var SUIT_SYMBOL = { S: '♠', H: '♥', C: '♣', D: '♦' };
  var SUIT_COLOR = { S: 0, H: 1, C: 0, D: 1 }; // 0 黑 1 红
  var RANK_LABEL = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A'
  };

  function createDeck() {
    var cards = [], id = 0, s, r;
    for (var i = 0; i < SUITS.length; i++) {
      s = SUITS[i];
      for (r = 2; r <= 14; r++) cards.push({ id: id++, rank: r, suit: s });
    }
    return cards;
  }

  function shuffle(cards, rng) {
    var list = cards.slice();
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  function cardText(card) {
    return SUIT_SYMBOL[card.suit] + RANK_LABEL[card.rank];
  }

  /* ---------- 5 张牌评估 ---------- */
  // 返回 {cat:0..8, tb:[降序关键 rank], name}
  // cat: 8 同花顺(含皇家) 7 四条 6 葫芦 5 同花 4 顺子 3 三条 2 两对 1 一对 0 高牌
  function eval5(cards) {
    var counts = {}, i, c;
    for (i = 0; i < 5; i++) counts[cards[i].rank] = (counts[cards[i].rank] || 0) + 1;
    var groups = []; // [{rank, n}]
    for (var rk in counts) if (Object.prototype.hasOwnProperty.call(counts, rk)) groups.push({ rank: Number(rk), n: counts[rk] });
    groups.sort(function (a, b) { return b.n - a.n || b.rank - a.rank; });
    var flush = true;
    for (i = 1; i < 5; i++) if (cards[i].suit !== cards[0].suit) { flush = false; break; }
    var ranks = groups.map(function (g) { return g.rank; }).sort(function (a, b) { return b - a; });
    // 顺子：含 A2345 轮子（A 作 1）
    var straightHigh = 0, uniq = ranks.slice();
    if (uniq.length === 5) {
      if (uniq[0] === 14 && uniq[1] === 5 && uniq[4] === 2) {
        straightHigh = 5; // A2345
      } else if (uniq[0] - uniq[4] === 4) {
        straightHigh = uniq[0];
      }
    }
    var name;
    if (flush && straightHigh) {
      name = straightHigh === 14 ? '皇家同花顺' : '同花顺';
      return { cat: 8, tb: [straightHigh], name: name };
    }
    if (groups[0].n === 4) {
      return { cat: 7, tb: [groups[0].rank, groups[1].rank], name: '四条' };
    }
    if (groups[0].n === 3 && groups[1].n === 2) {
      return { cat: 6, tb: [groups[0].rank, groups[1].rank], name: '葫芦' };
    }
    if (flush) {
      return { cat: 5, tb: ranks, name: '同花' };
    }
    if (straightHigh) {
      return { cat: 4, tb: [straightHigh], name: '顺子' };
    }
    if (groups[0].n === 3) {
      var kick = [];
      for (i = 0; i < groups.length; i++) if (groups[i].n === 1) kick.push(groups[i].rank);
      kick.sort(function (a, b) { return b - a; });
      return { cat: 3, tb: [groups[0].rank].concat(kick), name: '三条' };
    }
    if (groups[0].n === 2 && groups[1].n === 2) {
      var hi = Math.max(groups[0].rank, groups[1].rank);
      var lo = Math.min(groups[0].rank, groups[1].rank);
      var k2 = 0;
      for (i = 0; i < groups.length; i++) if (groups[i].n === 1) k2 = groups[i].rank;
      return { cat: 2, tb: [hi, lo, k2], name: '两对' };
    }
    if (groups[0].n === 2) {
      var ks = [];
      for (i = 0; i < groups.length; i++) if (groups[i].n === 1) ks.push(groups[i].rank);
      ks.sort(function (a, b) { return b - a; });
      return { cat: 1, tb: [groups[0].rank].concat(ks), name: '一对' };
    }
    return { cat: 0, tb: ranks, name: '高牌' };
  }

  function cmpEval(a, b) {
    if (a.cat !== b.cat) return a.cat - b.cat;
    for (var i = 0; i < a.tb.length; i++) {
      if (a.tb[i] !== b.tb[i]) return a.tb[i] - b.tb[i];
    }
    return 0;
  }

  // 7 选 5：21 种组合取最大（C(7,5)=21，简单可靠）
  var C75 = [];
  (function () {
    for (var a = 0; a < 3; a++)
      for (var b = a + 1; b < 4; b++)
        for (var c = b + 1; c < 5; c++)
          for (var d = c + 1; d < 6; d++)
            for (var e = d + 1; e < 7; e++)
              C75.push([a, b, c, d, e]);
  })();

  function bestOf7(cards7) {
    var best = null, bestCards = null, i, j;
    for (i = 0; i < C75.length; i++) {
      var idx = C75[i], hand = [];
      for (j = 0; j < 5; j++) hand.push(cards7[idx[j]]);
      var ev = eval5(hand);
      if (!best || cmpEval(ev, best) > 0) { best = ev; bestCards = hand; }
    }
    return { cat: best.cat, tb: best.tb, name: best.name, cards: bestCards };
  }

  function evalName(cards7) { return bestOf7(cards7).name; }

  /* ---------- 下注轮 ---------- */
  // st.players: [{seat, name, isHuman, chips, committed(本局总投入), roundCommitted(本轮), folded, allIn, cards}]
  // st.button 座位号; st.sb, st.bb; st.pot=0
  // betting: st.currentBet(本轮需跟注额), st.minRaise(最小加注增量), st.toAct(下标), st.actedCount
  function nextSeat(st, i) {
    var n = st.players.length;
    return (i + 1) % n;
  }

  function liveCount(st) {
    var n = 0;
    for (var i = 0; i < st.players.length; i++) if (!st.players[i].folded) n++;
    return n;
  }

  function canActCount(st) {
    var n = 0;
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      if (!p.folded && !p.allIn) n++;
    }
    return n;
  }

  // 从 from 下标开始找下一个可行动玩家；无可行动者返回 -1
  function findToAct(st, from) {
    var n = st.players.length, i;
    for (var s = 1; s <= n; s++) {
      i = (from + s) % n;
      var p = st.players[i];
      if (!p.folded && !p.allIn) return i;
    }
    return -1;
  }

  // 开启一轮下注：first 下标先行动
  function openBetting(st, first) {
    st.currentBet = 0;
    st.minRaise = st.bb;
    st.roundCommitted = {};
    for (var i = 0; i < st.players.length; i++) st.players[i].roundCommitted = 0;
    if (canActCount(st) <= 1 && liveCount(st) >= 2) {
      // 全部 all-in（或仅一人可动）：无下注轮，直接发完公共牌
      st.toAct = -1;
      return false;
    }
    st.toAct = findToAct(st, first);
    st.actedSet = {}; // 本轮已行动（且无需再响应加注）的座位
    return st.toAct >= 0;
  }

  // 玩家 p 的合法动作
  function legalActions(st, idx) {
    var p = st.players[idx];
    var toCall = Math.min(st.currentBet - p.roundCommitted, p.chips);
    var canCheck = toCall === 0;
    var canCall = toCall > 0;
    var raiseInc = Math.min(st.currentBet + st.minRaise - p.roundCommitted, p.chips);
    var canRaise = p.chips > toCall; // 还有余力超过跟注
    return {
      toCall: toCall,
      canCheck: canCheck,
      canCall: canCall,
      canRaise: canRaise,
      minRaiseTo: p.roundCommitted + raiseInc, // 最小加注到
      maxRaiseTo: p.roundCommitted + p.chips  // 全下到
    };
  }

  // 应用动作 a: {t:'fold'|'check'|'call'|'raise'|'allin', to?}
  // to = 加注到的目标额（本轮 roundCommitted 达到的值）
  // 返回 {ok, done(本轮是否结束), msg}
  function applyAction(st, idx, a) {
    var p = st.players[idx];
    if (p.folded || p.allIn) return { ok: false, msg: '该玩家已不能行动' };
    if (idx !== st.toAct) return { ok: false, msg: '还没轮到 ' + p.name };
    var la = legalActions(st, idx);
    var t = a.t;
    var raised = false;
    if (t === 'fold') {
      p.folded = true;
    } else if (t === 'check') {
      if (!la.canCheck) return { ok: false, msg: '需跟注 ' + la.toCall };
    } else if (t === 'call') {
      if (!la.canCall) return { ok: false, msg: '无需跟注，可过牌' };
      var pay = la.toCall;
      p.chips -= pay;
      p.roundCommitted += pay;
      p.committed += pay;
      if (p.chips === 0) p.allIn = true;
    } else if (t === 'raise' || t === 'allin') {
      var target;
      if (t === 'allin') {
        target = p.roundCommitted + p.chips;
      } else {
        target = Math.floor(a.to || 0);
        if (target < la.minRaiseTo && target < la.maxRaiseTo) return { ok: false, msg: '最小加注到 ' + la.minRaiseTo };
        if (target > la.maxRaiseTo) target = la.maxRaiseTo;
      }
      var inc = target - p.roundCommitted;
      if (inc <= 0) return { ok: false, msg: '加注额无效' };
      p.chips -= inc;
      p.roundCommitted += inc;
      p.committed += inc;
      if (p.chips === 0) p.allIn = true;
      if (target > st.currentBet) {
        var inc2 = target - st.currentBet;
        st.minRaise = Math.max(st.minRaise, inc2);
        st.currentBet = target;
        raised = true;
        st.actedSet = {}; // 有人加注，其余人需重新响应
      }
    } else {
      return { ok: false, msg: '未知动作 ' + t };
    }
    st.actedSet[p.seat] = 1;
    // 推进
    var done = false;
    if (liveCount(st) <= 1) {
      done = true; // 只剩一人，本轮与整局直接结束
      st.toAct = -1;
    } else if (canActCount(st) === 1) {
      // 只剩一名未 all-in 的玩家时，必须检查该玩家（而不是刚行动的人）是否还需补齐。
      var only = null;
      for (var qr = 0; qr < st.players.length; qr++) {
        if (!st.players[qr].folded && !st.players[qr].allIn) { only = st.players[qr]; break; }
      }
      if (only && only.roundCommitted < st.currentBet) {
        st.toAct = only.seat; // 允许跟注、弃牌或（筹码足够时）加注
      } else {
        done = true;
        st.toAct = -1;
      }
    } else {
      // 找下一个未行动或需响应加注的玩家
      var n = st.players.length, found = -1;
      for (var s = 1; s <= n; s++) {
        var i2 = (idx + s) % n;
        var q = st.players[i2];
        if (q.folded || q.allIn) continue;
        if (!st.actedSet[q.seat] || q.roundCommitted < st.currentBet) { found = i2; break; }
      }
      if (found < 0) {
        done = true;
        st.toAct = -1;
      } else {
        st.toAct = found;
      }
    }
    return { ok: true, done: done, raised: raised };
  }

  /* ---------- 分池结算 ---------- */
  // 按各玩家 committed 分层构造边池（分层以未弃牌者为准，弃牌者超额投入归入最高层）
  function buildPots(players) {
    var levels = [], i, j;
    for (i = 0; i < players.length; i++) {
      if (!players[i].folded && players[i].committed > 0) levels.push(players[i].committed);
    }
    levels.sort(function (a, b) { return a - b; });
    var uniq = [];
    for (i = 0; i < levels.length; i++) if (i === 0 || levels[i] !== levels[i - 1]) uniq.push(levels[i]);
    var pots = [];
    var prev = 0;
    for (i = 0; i < uniq.length; i++) {
      var cap = uniq[i];
      var amount = 0, eligible = [];
      for (j = 0; j < players.length; j++) {
        var pay = Math.min(players[j].committed, cap) - Math.min(players[j].committed, prev);
        amount += pay;
        if (pay > 0 && !players[j].folded) eligible.push(j);
      }
      if (amount > 0) pots.push({ amount: amount, eligible: eligible });
      prev = cap;
    }
    // 弃牌者超出最高层的投入归入最高层（无资格争议，全部归活者）
    if (pots.length) {
      var maxCap = prev;
      for (i = 0; i < players.length; i++) {
        if (players[i].folded && players[i].committed > maxCap) {
          pots[pots.length - 1].amount += players[i].committed - maxCap;
        }
      }
    }
    return pots;
  }

  // evals: 下标 → bestOf7 结果（未弃牌者）；返回 winners: [{seat, amount}]
  function settle(pots, players, evals) {
    var wins = {}, i, j, p;
    for (i = 0; i < pots.length; i++) {
      p = pots[i];
      if (!p.eligible.length) continue;
      var best = null, bestIdx = [];
      for (j = 0; j < p.eligible.length; j++) {
        var idx = p.eligible[j];
        if (!best || cmpEval(evals[idx], best) > 0) { best = evals[idx]; bestIdx = [idx]; }
        else if (cmpEval(evals[idx], best) === 0) bestIdx.push(idx);
      }
      var share = Math.floor(p.amount / bestIdx.length);
      var rem = p.amount - share * bestIdx.length;
      for (j = 0; j < bestIdx.length; j++) {
        var extra = j === 0 ? rem : 0; // 余数给第一位（按座位顺）
        wins[bestIdx[j]] = (wins[bestIdx[j]] || 0) + share + extra;
      }
    }
    var out = [];
    for (i = 0; i < players.length; i++) {
      if (wins[i]) out.push({ idx: i, seat: players[i].seat, amount: wins[i] });
    }
    return out;
  }

  /* ---------- 整局状态机（单机与服务端共用） ---------- */
  // st: {players:[{seat,name,isHuman,chips,committed,roundCommitted,folded,allIn,cards}], button, sb, bb, deck, board, pot, phase}
  // phase: 'bet' 下注中 | 'runout' 全下待发牌 | 'showdown' 摊牌 | 'handEnd' 本局结束
  function activeIdx(st) {
    var idx = -1;
    for (var i = 0; i < st.players.length; i++) if (st.players[i].seat === st.button) idx = i;
    return idx;
  }

  function nextLive(st, from, skipAllIn) {
    var n = st.players.length;
    for (var s = 1; s <= n; s++) {
      var i = (from + s) % n;
      var p = st.players[i];
      if (!p.folded && (!skipAllIn || !p.allIn)) return i;
    }
    return -1;
  }

  function headsUp(st) {
    var live = [];
    for (var i = 0; i < st.players.length; i++) if (!st.players[i].folded) live.push(i);
    return live.length === 2;
  }

  // 开新的一手：发牌、下盲注、进入 preflop 下注
  function newHand(st) {
    var i, p;
    for (i = 0; i < st.players.length; i++) {
      p = st.players[i];
      p.folded = false;
      p.allIn = false;
      p.committed = 0;
      p.roundCommitted = 0;
      p.cards = [];
      p.revealed = false;
    }
    st.deck = shuffle(createDeck(), Math.random);
    st.board = [];
    st.pot = 0;
    st.currentBet = 0;
    st.minRaise = st.bb;
    st.phase = 'bet';
    st.winnerLine = null;

    // 庄家按钮轮转到下一个活玩家
    st.button = nextLive(st, activeIdx(st), false);
    var bi = activeIdx(st);
    var n = st.players.length;

    // 发底牌
    for (var round = 0; round < 2; round++) {
      for (var s = 1; s <= n; s++) {
        i = (bi + s) % n;
        st.players[i].cards.push(st.deck.pop());
      }
    }

    var sbIdx, bbIdx, firstIdx;
    if (headsUp(st) && n === 2) {
      // 单挑：按钮位 = 小盲，preflop 按钮先行动
      sbIdx = bi;
      bbIdx = nextLive(st, bi, false);
      firstIdx = bi;
    } else {
      sbIdx = nextLive(st, bi, false);
      bbIdx = nextLive(st, sbIdx, false);
      firstIdx = nextLive(st, bbIdx, false);
    }
    // 下盲注（筹码不足则 all-in 不足额）
    postBlind(st, st.players[sbIdx], st.sb);
    postBlind(st, st.players[bbIdx], st.bb);
    st.currentBet = st.bb;
    st.minRaise = st.bb;
    st.sbIdx = sbIdx;
    st.bbIdx = bbIdx;

    // toAct：第一个未 all-in 的行动者
    st.actedSet = {};
    st.toAct = -1;
    var nn = n;
    for (var s2 = 0; s2 < nn; s2++) {
      var i2 = (firstIdx + s2) % n;
      var q = st.players[i2];
      if (!q.folded && !q.allIn) { st.toAct = i2; break; }
    }
    if (st.toAct < 0) {
      // 所有人 all-in（盲注即全下）→ runout
      st.phase = 'runout';
    }
    return st;
  }

  function postBlind(st, p, amt) {
    var pay = Math.min(amt, p.chips);
    p.chips -= pay;
    p.roundCommitted += pay;
    p.committed += pay;
    if (p.chips === 0) p.allIn = true;
  }

  // 下注轮结束后推进街；返回事件描述
  // ret: {event:'street'|'runout'|'showdown'|'foldWin', street?, reveal?, winners?}
  function advanceStreet(st) {
    // 收池
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      st.pot += p.roundCommitted;
      p.roundCommitted = 0;
    }
    st.currentBet = 0;
    st.minRaise = st.bb;

    // 只剩一个活人：直接收池
    if (liveCount(st) <= 1) {
      var w = -1;
      for (i = 0; i < st.players.length; i++) if (!st.players[i].folded) w = i;
      st.players[w].chips += st.pot;
      st.phase = 'handEnd';
      return {
        event: 'foldWin',
        winners: [{ idx: w, seat: st.players[w].seat, amount: st.pot }],
        line: st.players[w].name + ' 独得底池 ' + st.pot
      };
    }

    // 公共牌：flop 3 / turn 1 / river 1；全部 all-in 时一次发满
    var street;
    if (st.board.length === 0) { street = 'flop'; st.board = st.deck.splice(-3).slice(); }
    else if (st.board.length === 3) { street = 'turn'; st.board.push(st.deck.pop()); }
    else if (st.board.length === 4) { street = 'river'; st.board.push(st.deck.pop()); }

    // 公共牌已发满 → 摊牌
    if (st.board.length >= 5) {
      st.phase = 'showdown';
      return { event: 'showdown', street: 'river', reveal: showdown(st) };
    }

    // 还能行动吗
    if (canActCount(st) <= 1) {
      // 全部 all-in（或仅一人可动且已补齐）→ 继续 runout 直至发满
      if (st.board.length < 5) {
        st.phase = 'runout';
        return { event: 'runout', street: street };
      }
      st.phase = 'showdown';
      return { event: 'showdown', street: 'river', reveal: showdown(st) };
    }

    st.phase = 'bet';
    st.actedSet = {};
    // 新下注轮：按钮位右侧第一个可行动玩家
    var bi = activeIdx(st);
    var first = nextLive(st, bi, true);
    st.toAct = first;
    return { event: 'street', street: street };
  }

  // runout：全下后发满剩余公共牌并摊牌
  function runout(st) {
    while (st.board.length < 5) st.board.push(st.deck.pop());
    st.phase = 'showdown';
    return { event: 'showdown', street: 'river', reveal: showdown(st) };
  }

  function showdown(st) {
    var evals = [], i;
    var reveal = [];
    for (i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      if (p.folded) { evals.push(null); continue; }
      var ev = bestOf7(p.cards.concat(st.board));
      evals.push(ev);
      reveal.push({ idx: i, seat: p.seat, cards: p.cards.slice(), ev: ev });
    }
    var pots = buildPots(st.players);
    var winners = settle(pots, st.players, evals);
    for (i = 0; i < winners.length; i++) {
      st.players[winners[i].idx].chips += winners[i].amount;
    }
    st.winnerLine = null;
    if (winners.length) {
      st.winnerLine = winners.map(function (w) {
        return st.players[w.idx].name + ' 赢得 ' + w.amount;
      }).join('，');
    }
    st.phase = 'handEnd';
    st.reveal = reveal;
    st.winners = winners;
    return reveal;
  }

  root.DH.Rules = {
    SUITS: SUITS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    SUIT_COLOR: SUIT_COLOR,
    RANK_LABEL: RANK_LABEL,
    createDeck: createDeck,
    shuffle: shuffle,
    cardText: cardText,
    eval5: eval5,
    cmpEval: cmpEval,
    bestOf7: bestOf7,
    evalName: evalName,
    liveCount: liveCount,
    canActCount: canActCount,
    nextLive: nextLive,
    openBetting: openBetting,
    legalActions: legalActions,
    applyAction: applyAction,
    buildPots: buildPots,
    settle: settle,
    newHand: newHand,
    advanceStreet: advanceStreet,
    runout: runout,
    showdown: showdown
  };
})(typeof window !== 'undefined' ? window : globalThis);
