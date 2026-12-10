/* 电脑玩家：亮主按主牌强度、扣底弃低牌、跟牌最小代价、对家赢墩甩分牌 */
(function (root) {
  'use strict';

  var SJ = root.SJ || (root.SJ = {});
  var R = SJ.Rules;

  var difficulty = 1;
  function setDifficulty(d) {
    difficulty = d === 0 || d === 1 || d === 2 ? d : 1;
  }

  function cardsPoints(cards) {
    var s = 0;
    for (var i = 0; i < cards.length; i++) s += R.cardPoints(cards[i]);
    return s;
  }

  function trumpCount(hand, level, trumpSuit) {
    var n = 0;
    for (var i = 0; i < hand.length; i++) if (R.isTrump(hand[i], level, trumpSuit)) n++;
    return n;
  }

  /* ---------- 亮主 ---------- */
  // 返回要亮的主花色；null 表示不亮
  function chooseDeclare(hand, level) {
    var suitLen = { S: 0, H: 0, C: 0, D: 0 };
    var levelCnt = { S: 0, H: 0, C: 0, D: 0 };
    var jokers = 0, i;
    for (i = 0; i < hand.length; i++) {
      var c = hand[i];
      if (c.rank >= 16) { jokers++; continue; }
      suitLen[c.suit]++;
      if (c.rank === level) levelCnt[c.suit]++;
    }
    var best = null, bestScore = 0;
    for (var s in suitLen) {
      if (!Object.prototype.hasOwnProperty.call(suitLen, s)) continue;
      if (levelCnt[s] === 0) continue; // 必须持有该花色级牌才能亮
      var score = levelCnt[s] * 10 + suitLen[s] + jokers * 2;
      // 新手 AI 稍微保守
      if (difficulty === 0 && score < 14) continue;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  /* ---------- 扣底 ---------- */
  // 从 33 张手牌中选 8 张扣底：优先非主低牌，其次分值低的
  function chooseBury(hand, level, trumpSuit) {
    var list = hand.slice().sort(function (a, b) {
      var ta = R.isTrump(a, level, trumpSuit) ? 1 : 0, tb = R.isTrump(b, level, trumpSuit) ? 1 : 0;
      if (ta !== tb) return tb - ta;           // 非主在前
      if (ta === 0) {
        var pa = R.cardPoints(a) ? 1 : 0, pb = R.cardPoints(b) ? 1 : 0;
        if (pa !== pb) return pa - pb;         // 无分在前
        return R.cardPower(a, level, trumpSuit) - R.cardPower(b, level, trumpSuit);
      }
      // 只能扣主牌时：先扣无分低牌
      var qa = R.cardPoints(a) ? 1 : 0, qb = R.cardPoints(b) ? 1 : 0;
      if (qa !== qb) return qa - qb;
      return R.cardPower(a, level, trumpSuit) - R.cardPower(b, level, trumpSuit);
    });
    return list.slice(0, 8);
  }

  /* ---------- 领出 ---------- */
  function chooseLead(state, seat, moves) {
    var level = state.level, ts = state.trumpSuit;
    var hand = state.hands[seat];
    var partner = (seat + 2) % 4;
    var best = null, bestScore = Infinity;
    var myTrump = trumpCount(hand, level, ts);

    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var pts = cardsPoints(m.cards);
      var score = m.combo.key * 0.8;
      if (m.combo.type === 'single') score += 4;
      else if (m.combo.type === 'pair') score += 10;
      else score += 7; // 拖拉机
      score += pts * 14;                        // 不轻易送分
      if (m.combo.suit === 'T') score += (myTrump >= 9 ? -18 : 30); // 主强清主，主弱留主
      if (m.cards.length === hand.length) score -= 400;             // 一手走完
      // 对家快走完时送小单张
      if (state.hands[partner].length <= 2 && m.combo.type === 'single' && m.combo.key <= 10 && pts === 0) score -= 30;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  /* ---------- 跟牌 ---------- */
  function chooseFollow(state, seat, moves) {
    var level = state.level, ts = state.trumpSuit;
    var lead = state.lead;
    var partner = (seat + 2) % 4;
    var winners = [], dumps = [], i;
    var bestNow = R.trickWinner(state.plays);

    for (i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (m.combo && R.beats(m.combo, lead.combo)) winners.push(m);
      else dumps.push(m);
    }

    var partnerWinning = bestNow && bestNow.seat === partner;

    if (partnerWinning && dumps.length) {
      // 对家赢墩：甩分牌进我方分池
      dumps.sort(function (a, b) {
        return cardsPoints(b.cards) - cardsPoints(a.cards)
          || maxPower(b, level, ts) - maxPower(a, level, ts);
      });
      return dumps[0];
    }

    if (winners.length) {
      // 新手 AI 有时压了也不压
      if (difficulty === 0 && !partnerWinning && Math.random() < 0.25) {
        if (dumps.length) return pickDump(dumps, level, ts, false);
      }
      // 出最小代价的赢牌
      winners.sort(function (a, b) {
        return followCost(a, level, ts) - followCost(b, level, ts);
      });
      return winners[0];
    }

    if (dumps.length) return pickDump(dumps, level, ts, false);
    return moves.length ? moves[0] : null;
  }

  function maxPower(move, level, ts) {
    var mp = 0;
    for (var i = 0; i < move.cards.length; i++) {
      var p = R.cardPower(move.cards[i], level, ts);
      if (p > mp) mp = p;
    }
    return mp;
  }

  function followCost(move, level, ts) {
    return maxPower(move, level, ts) + cardsPoints(move.cards) * 6;
  }

  // 垫牌选择：对手赢墩时丢最小无分；保底策略下不丢分
  function pickDump(dumps, level, ts, keepPoints) {
    dumps.sort(function (a, b) {
      return followCost(a, level, ts) - followCost(b, level, ts);
    });
    return dumps[0];
  }

  function choose(state, seat) {
    var hand = state.hands[seat];
    if (!hand.length) return null;
    var moves;
    if (!state.lead) moves = R.generateLeads(hand, state.level, state.trumpSuit);
    else moves = R.generateFollows(hand, state.lead, state.level, state.trumpSuit);
    if (!moves.length) return null;
    if (!state.lead) return chooseLead(state, seat, moves);
    return chooseFollow(state, seat, moves);
  }

  SJ.AI = {
    choose: choose,
    chooseDeclare: chooseDeclare,
    chooseBury: chooseBury,
    setDifficulty: setDifficulty
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
