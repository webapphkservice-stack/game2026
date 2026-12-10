/* AI 决策：蒙特卡洛胜率估计 + 底池赔率决策，三档难度 */
(function (root) {
  'use strict';

  var DH = root.DH || (root.DH = {});
  var R = DH.Rules;

  var AI = {
    difficulty: 0, // 0 新手 1 进阶 2 大师
    setDifficulty: function (d) { this.difficulty = d; },

    // 蒙特卡洛胜率：hole 2 张 + board（0..5 张），opponents 个对手
    estimateWinProb: function (hole, board, opponents, rng, iters) {
      iters = iters || 160;
      var used = {};
      var i;
      for (i = 0; i < hole.length; i++) used[hole[i].id] = 1;
      for (i = 0; i < board.length; i++) used[board[i].id] = 1;
      var pool = [];
      var deck = R.createDeck();
      for (i = 0; i < deck.length; i++) if (!used[deck[i].id]) pool.push(deck[i]);
      var needBoard = 5 - board.length;
      var needOpp = opponents * 2;
      var wins = 0, ties = 0;
      for (var it = 0; it < iters; it++) {
        // 采样
        var n = pool.length;
        var picks = [];
        for (i = 0; i < needBoard + needOpp; i++) {
          var j = i + Math.floor(rng() * (n - i));
          var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
          picks.push(pool[i]);
        }
        var full = board.concat(picks.slice(0, needBoard));
        var mine = R.bestOf7(hole.concat(full));
        var best = null, tied = 1;
        for (var o = 0; o < opponents; o++) {
          var oh = [picks[needBoard + o * 2], picks[needBoard + o * 2 + 1]];
          var ev = R.bestOf7(oh.concat(full));
          var cmp = R.cmpEval(ev, mine);
          if (cmp > 0) { best = ev; break; }
        }
        if (o === opponents) {
          // 我至少不输所有对手 → 胜；无法精确计平分，粗略按胜
          wins++;
        }
      }
      return wins / iters;
    },

    // 决策：返回 {t:'fold'|'check'|'call'|'raise'|'allin', to?}
    decide: function (ctx) {
      // ctx: {hole, board, opponents, pot, currentBet, roundCommitted, chips,
      //        toCall, minRaiseTo, maxRaiseTo, canCheck, canRaise}
      var d = this.difficulty;
      var rng = Math.random;
      var prob = this.estimateWinProb(ctx.hole, ctx.board, ctx.opponents, rng, d === 2 ? 220 : 140);
      // 新手：估计带噪声
      if (d === 0) prob += (rng() - 0.5) * 0.18;
      prob = Math.max(0.02, Math.min(0.99, prob));

      var pot = ctx.pot;
      var toCall = ctx.toCall;
      var potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
      // 难度越高越贴近赔率；新手高估自己
      var callMargin = [0.08, 0.04, 0.02][d];

      // 强牌：价值下注/加注
      if (prob > 0.62 && ctx.canRaise) {
        var strong = prob > 0.78;
        var raiseTo = ctx.minRaiseTo;
        if (strong || d === 2) {
          raiseTo = Math.max(ctx.minRaiseTo, Math.round((pot * [0.8, 0.9, 1.0][d]) / 10) * 10);
        }
        raiseTo = Math.min(raiseTo, ctx.maxRaiseTo);
        if (raiseTo > ctx.currentBet) return { t: 'raise', to: raiseTo };
      }

      // 中等牌：跟注（赔率合适）
      if (prob >= potOdds + callMargin) {
        if (toCall > 0) return { t: 'call' };
        return { t: 'check' };
      }

      // 弱牌：能免费看就过；否则按难度偶尔诈唬跟注/弃牌
      if (toCall === 0) return { t: 'check' };
      if (toCall <= ctx.currentBet && d >= 1 && prob > potOdds - 0.05 && rng() < 0.3) {
        return { t: 'call' }; // 防守性跟注
      }
      if (d === 2 && ctx.canRaise && prob < 0.35 && rng() < 0.18 && pot > ctx.bb * 3) {
        // 偶尔诈唬加注
        var bluffTo = Math.max(ctx.minRaiseTo, Math.round(pot * 0.7 / 10) * 10);
        bluffTo = Math.min(bluffTo, ctx.maxRaiseTo);
        if (bluffTo > ctx.currentBet) return { t: 'raise', to: bluffTo };
      }
      // 大盲/小额免跟：余量极小则跟
      if (toCall <= ctx.bb && rng() < 0.5) return { t: 'call' };
      return { t: 'fold' };
    },

    // 由完整状态决定动作（供 game.js 与服务端托管共用）
    // st 需含 players/board/pot/currentBet 等；idx 为 AI 下标
    act: function (st, idx) {
      var p = st.players[idx];
      var la = R.legalActions(st, idx);
      var opponents = 0, i;
      for (i = 0; i < st.players.length; i++) {
        if (i !== idx && !st.players[i].folded) opponents++;
      }
      var ctx = {
        hole: p.cards,
        board: st.board || [],
        opponents: Math.max(1, opponents),
        pot: st.pot,
        currentBet: st.currentBet,
        roundCommitted: p.roundCommitted,
        chips: p.chips,
        toCall: la.toCall,
        minRaiseTo: la.minRaiseTo,
        maxRaiseTo: la.maxRaiseTo,
        canCheck: la.canCheck,
        canRaise: la.canRaise,
        bb: st.bb
      };
      var a = this.decide(ctx);
      // 全下保护：筹码极少时直接推
      if ((a.t === 'call' || a.t === 'raise') && la.toCall >= p.chips) a = { t: 'allin' };
      if (a.t === 'raise' && a.to >= la.maxRaiseTo) a = { t: 'allin' };
      return a;
    }
  };

  root.DH.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);
