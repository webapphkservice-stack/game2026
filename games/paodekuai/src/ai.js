/* 电脑玩家：领出拆小留大牌、跟牌用最小代价压、残局抢出、炸弹留到关键时刻 */
(function (root) {
  'use strict';

  var PK = root.PK || (root.PK = {});
  var R = PK.Rules;

  var difficulty = 1;
  function setDifficulty(d) {
    difficulty = d === 0 || d === 1 || d === 2 ? d : 1;
  }

  function maxPower(cards) {
    var mp = 0;
    for (var i = 0; i < cards.length; i++) if (cards[i].rank > mp) mp = cards[i].rank;
    return mp;
  }

  function isBomb(combo) { return combo && combo.type === 'bomb'; }

  // 牌的“珍贵度”：2 与炸弹要留到关键时刻
  function precious(cards) {
    var p = 0;
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].rank === 15) p += 25;
    }
    return p;
  }

  // 还有对手快出完时更急于压制
  function someoneNearOut(state, seat) {
    for (var i = 0; i < 4; i++) {
      if (i !== seat && state.hands[i].length > 0 && state.hands[i].length <= 2) return true;
    }
    return false;
  }

  /* ---------- 领出 ---------- */
  function chooseLead(state, seat, moves) {
    var hand = state.hands[seat];
    var best = null, bestScore = Infinity;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var combo = m.combo;
      var score = combo.key * 0.7;
      if (isBomb(combo)) score += 1000;                        // 不轻易拆炸弹领出
      score += precious(m.cards);
      if (combo.type === 'straight' || combo.type === 'pairseq' || combo.k) score -= 9; // 多张组合优先甩
      if (m.cards.length >= hand.length) score -= 1000;        // 一手走完立刻出
      else if (hand.length - m.cards.length <= 2) score -= 20; // 冲刺
      if (score < bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  /* ---------- 跟牌 ---------- */
  function chooseFollow(state, seat, moves) {
    var hand = state.hands[seat];
    var winners = moves; // generateFollows 只返回能压过的
    if (!winners.length) return null;

    // 能一手走完：立刻出
    for (var i = 0; i < winners.length; i++) {
      if (winners[i].cards.length >= hand.length) return winners[i];
    }

    // 出最小代价的赢牌
    winners.sort(function (a, b) {
      return followCost(a) - followCost(b);
    });
    var cheapest = winners[0];
    var cost = followCost(cheapest);

    var nearOut = someoneNearOut(state, seat);
    // 炸弹只在对手快出完时用
    if (isBomb(cheapest.combo) && !nearOut) return null;
    // 2 与大牌：新手 AI 更保守，普通 AI 无紧迫时留一留
    var hold2 = precious(cheapest.cards) > 0 && cheapest.cards.length <= 2;
    if (hold2 && !nearOut && hand.length > 4 && difficulty >= 1) return null;
    // 新手 AI 有时压了也不压
    if (difficulty === 0 && !nearOut && Math.random() < 0.3) return null;
    return cheapest;
  }

  function followCost(move) {
    var c = move.combo;
    var cost = c.key + maxPower(move.cards) * 0.1;
    if (isBomb(c)) cost += 60;
    cost += precious(move.cards);
    return cost;
  }

  function choose(state, seat) {
    var hand = state.hands[seat];
    if (!hand.length) return null;
    var moves;
    if (!state.lead) moves = R.generateLeads(hand);
    else moves = R.generateFollows(hand, state.lead);
    if (!moves.length) return null;
    if (!state.lead) return chooseLead(state, seat, moves);
    return chooseFollow(state, seat, moves);
  }

  PK.AI = {
    choose: choose,
    setDifficulty: setDifficulty
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
