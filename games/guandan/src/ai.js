/* 电脑玩家：跟牌取最小代价，出牌优先走小牌、少用逢人配、不拆炸弹 */
(function (root) {
  'use strict';

  var GD = root.GD || (root.GD = {});
  var R = GD.Rules;

  var TYPE_COST = {
    single: 0, pair: 4, triple: 8, fullhouse: 12,
    straight: 14, tube: 16, plate: 16,
    bomb: 120, straightflush: 150, jokerbomb: 400
  };

  function countByRank(hand, level) {
    var map = {};
    for (var i = 0; i < hand.length; i++) {
      var c = hand[i];
      if (R.isWild(c, level)) continue;
      if (!map[c.rank]) map[c.rank] = 0;
      map[c.rank]++;
    }
    return map;
  }

  function wildUse(move, level) {
    var n = 0;
    for (var i = 0; i < move.cards.length; i++) if (R.isWild(move.cards[i], level)) n++;
    return n;
  }

  function highUse(move, level) {
    var n = 0;
    for (var i = 0; i < move.cards.length; i++) {
      if (R.cardPower(move.cards[i], level) >= 15) n++;
    }
    return n;
  }

  // 拆牌代价：从对子、三张、炸弹里抽牌要付代价
  function breakPenalty(move, hand, level) {
    var before = countByRank(hand, level);
    var after = countByRank(hand, level);
    for (var i = 0; i < move.cards.length; i++) {
      var c = move.cards[i];
      if (R.isWild(c, level)) continue;
      if (after[c.rank]) after[c.rank]--;
    }
    var pen = 0;
    for (var k in before) {
      if (!Object.prototype.hasOwnProperty.call(before, k)) continue;
      var b = before[k], a = after[k] || 0;
      if (b === a) continue;
      if (b >= 4 && a > 0) pen += 70;
      else if (b === 3 && a > 0) pen += 22;
      else if (b === 2 && a === 1) pen += 12;
    }
    return pen;
  }

  function followScore(move, hand, level) {
    return move.key * 0.6
      + (TYPE_COST[move.type] || 0) * 0.15
      + wildUse(move, level) * 55
      + highUse(move, level) * 18
      + breakPenalty(move, hand, level);
  }

  function nextWithCards(state, seat) {
    for (var i = 1; i <= 4; i++) {
      var p = (seat + i) % 4;
      if (state.hands[p].length > 0) return p;
    }
    return (seat + 1) % 4;
  }

  function leadScore(move, hand, state, seat) {
    var level = state.level;
    var score = move.key * 0.6
      + (TYPE_COST[move.type] || 0)
      + wildUse(move, level) * 60
      + highUse(move, level) * 16
      + breakPenalty(move, hand, level)
      - move.cards.length * 3;

    var next = nextWithCards(state, seat);
    var nextCount = state.hands[next].length;
    var partner = (seat + 2) % 4;
    var partnerCount = state.hands[partner].length;

    // 下家只剩一张时，尽量别送单张
    if (nextCount === 1 && move.type === 'single') score += 65;
    else if (nextCount === 2 && move.type === 'single') score += 20;

    // 对家快走完时，用小单张给他铺路
    if (partnerCount > 0 && partnerCount <= 2 && move.type === 'single' && move.key <= 11) score -= 28;

    // 自己一手能走完，优先走
    if (move.cards.length === hand.length) score -= 500;
    return score;
  }

  function chooseLead(state, seat, moves) {
    var hand = state.hands[seat];
    var level = state.level;
    var nonBomb = [], bombs = [], i;
    for (i = 0; i < moves.length; i++) {
      if (R.isBomb(moves[i])) bombs.push(moves[i]);
      else nonBomb.push(moves[i]);
    }
    var pool = nonBomb.length > 0 ? nonBomb : bombs;
    var best = null, bestScore = Infinity;
    for (i = 0; i < pool.length; i++) {
      var s = leadScore(pool[i], hand, state, seat);
      if (s < bestScore) { bestScore = s; best = pool[i]; }
    }
    return best;
  }

  function chooseFollow(state, seat, moves) {
    var hand = state.hands[seat];
    var level = state.level;
    var target = state.trick ? state.trick.combo : null;
    if (!target) return null;
    var legal = [], i;
    for (i = 0; i < moves.length; i++) if (R.beats(moves[i], target)) legal.push(moves[i]);
    if (legal.length === 0) return null;

    // 能一次走完就走完
    for (i = 0; i < legal.length; i++) {
      if (legal[i].cards.length === hand.length) return legal[i];
    }

    var partner = (seat + 2) % 4;
    if (state.trick.player === partner) return null; // 对家正大着，让他继续

    var opp1 = state.hands[(seat + 1) % 4].length;
    var opp2 = state.hands[(seat + 3) % 4].length;
    var opponentsLow = Math.min(opp1, opp2) <= 2;

    // 新手场 AI：有时会放过本可以压住的牌
    if (difficulty === 0 && !opponentsLow && Math.random() < 0.3) return null;

    var nonBomb = [];
    for (i = 0; i < legal.length; i++) if (!R.isBomb(legal[i])) nonBomb.push(legal[i]);

    if (nonBomb.length > 0) {
      nonBomb.sort(function (a, b) { return followScore(a, hand, level) - followScore(b, hand, level); });
      var best = nonBomb[0];
      // 大师场 AI 不怕用逢人配；其他场次在牌多且对手不紧张时省着用
      if (difficulty < 2 && wildUse(best, level) > 0 && !opponentsLow && hand.length > 8) {
        for (i = 1; i < nonBomb.length; i++) {
          if (wildUse(nonBomb[i], level) === 0) return nonBomb[i];
        }
        return null;
      }
      return best;
    }

    // 只能动炸弹：对手快走完或自己牌不多时才炸；大师场更果断
    var bombHandMax = difficulty === 2 ? 6 : 4;
    if (opponentsLow || hand.length <= bombHandMax) {
      legal.sort(function (a, b) {
        var ta = R.bombTier(a), tb = R.bombTier(b);
        if (ta !== tb) return ta - tb;
        return a.key - b.key;
      });
      return legal[0];
    }
    return null;
  }

  var difficulty = 1;

  function setDifficulty(d) {
    difficulty = d === 0 || d === 1 || d === 2 ? d : 1;
  }

  function choose(state, seat) {
    var moves = R.generateMoves(state.hands[seat], state.level);
    if (moves.length === 0) return null;
    if (!state.trick) return chooseLead(state, seat, moves);
    return chooseFollow(state, seat, moves);
  }

  GD.AI = {
    choose: choose,
    followScore: followScore,
    leadScore: leadScore,
    wildUse: wildUse,
    setDifficulty: setDifficulty
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
