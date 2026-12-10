/* 掼蛋规则核心：牌堆、牌型识别、大小比较、可选牌枚举 */
(function (root) {
  'use strict';

  var GD = root.GD || (root.GD = {});

  var SUITS = ['S', 'H', 'C', 'D'];
  var SUIT_SYMBOL = { S: '♠', H: '♥', C: '♣', D: '♦' };
  var RANK_LABEL = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A', 16: '小王', 17: '大王'
  };

  var TYPE_NAME = {
    single: '单张', pair: '对子', triple: '三张', fullhouse: '三带二',
    straight: '顺子', tube: '三连对', plate: '钢板',
    bomb: '炸弹', straightflush: '同花顺', jokerbomb: '天王炸'
  };

  // 顺子：A 可作最小（A2345）或最大（10JQKA）
  var STRAIGHTS = [];
  (function () {
    var start, ranks;
    for (start = 1; start <= 10; start++) {
      if (start === 1) ranks = [14, 2, 3, 4, 5];
      else ranks = [start, start + 1, start + 2, start + 3, start + 4];
      STRAIGHTS.push({ ranks: ranks, key: ranks[4] });
    }
  })();

  // 三连对：AA2233 最小，AAKKQQ 最大
  var TUBES = [];
  (function () {
    var start, ranks;
    for (start = 1; start <= 12; start++) {
      if (start === 1) ranks = [14, 2, 3];
      else ranks = [start, start + 1, start + 2];
      TUBES.push({ ranks: ranks, key: ranks[2] });
    }
  })();

  // 钢板：222333 最小，KKKAAA 最大（A 不作最小）
  var PLATES = [];
  (function () {
    for (var start = 2; start <= 13; start++) {
      var ranks = [start, start + 1];
      PLATES.push({ ranks: ranks, key: ranks[1] });
    }
  })();

  function createDeck() {
    var cards = [], id = 0, d, s, r, i;
    for (d = 0; d < 2; d++) {
      for (i = 0; i < SUITS.length; i++) {
        s = SUITS[i];
        for (r = 2; r <= 14; r++) cards.push({ id: id++, rank: r, suit: s, deck: d });
      }
      cards.push({ id: id++, rank: 16, suit: 'J', deck: d });
      cards.push({ id: id++, rank: 17, suit: 'J', deck: d });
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

  function isWild(card, level) {
    return card.suit === 'H' && card.rank === level && level >= 2 && level <= 14;
  }

  // 单牌大小：大王 17 > 小王 16 > 级牌 15 > A 14 > ... > 2
  function power(rank, level) {
    if (rank >= 16) return rank;
    if (rank === level) return 15;
    return rank;
  }

  function cardPower(card, level) {
    return power(card.rank, level);
  }

  function sortHand(hand, level) {
    var suitIndex = { S: 0, H: 1, C: 2, D: 3, J: 4 };
    hand.sort(function (a, b) {
      var p = cardPower(b, level) - cardPower(a, level);
      if (p !== 0) return p;
      var s = (suitIndex[a.suit] || 0) - (suitIndex[b.suit] || 0);
      if (s !== 0) return s;
      return a.id - b.id;
    });
    return hand;
  }

  function isBomb(combo) {
    return combo && (combo.type === 'bomb' || combo.type === 'straightflush' || combo.type === 'jokerbomb');
  }

  function bombTier(combo) {
    if (combo.type === 'jokerbomb') return 100;
    if (combo.type === 'straightflush') return 5.5;
    return combo.len; // 4 ~ 10 张炸
  }

  // 同点牌（对子/三张/炸弹）；级牌与逢人配按目标点数组合
  function detectSame(cards, level, size) {
    if (cards.length !== size) return null;
    var wilds = [], rest = [], i;
    for (i = 0; i < cards.length; i++) {
      if (isWild(cards[i], level)) wilds.push(cards[i]);
      else rest.push(cards[i]);
    }
    if (rest.length === 0) {
      // 两张逢人配本身就是一对级牌
      if (size === 2) return { key: power(level, level) };
      return null;
    }
    var r = rest[0].rank;
    for (i = 1; i < rest.length; i++) if (rest[i].rank !== r) return null;
    if (r >= 16 && wilds.length > 0) return null; // 逢人配不能配王
    return { key: power(r, level) };
  }

  function detectBomb(cards, level) {
    if (cards.length < 4) return null;
    var wilds = 0, rest = [], i;
    for (i = 0; i < cards.length; i++) {
      if (isWild(cards[i], level)) wilds++;
      else rest.push(cards[i]);
    }
    if (rest.length === 0) return null;
    var r = rest[0].rank;
    if (r >= 16) return null;
    for (i = 1; i < rest.length; i++) if (rest[i].rank !== r) return null;
    return { key: power(r, level), len: cards.length };
  }

  // 顺子/三连对/钢板：逢人配补缺；同样一手牌有多种解释时取最大
  function detectSequence(cards, level, list, perRank) {
    var wilds = 0, rest = [], best = null, i;
    for (i = 0; i < cards.length; i++) {
      if (isWild(cards[i], level)) wilds++;
      else rest.push(cards[i]);
    }
    for (i = 0; i < rest.length; i++) if (rest[i].rank >= 16) return null;
    for (var k = 0; k < list.length; k++) {
      var seq = list[k], need = {}, used = {}, ok = true;
      for (i = 0; i < seq.ranks.length; i++) need[seq.ranks[i]] = perRank;
      for (i = 0; i < rest.length; i++) {
        var r = rest[i].rank;
        used[r] = (used[r] || 0) + 1;
        if (used[r] > (need[r] || 0)) { ok = false; break; }
      }
      if (ok && (best === null || seq.key > best)) best = seq.key;
    }
    return best === null ? null : { key: best };
  }

  function detectStraightFlush(cards, level) {
    if (cards.length !== 5) return null;
    var rest = [], i;
    for (i = 0; i < cards.length; i++) if (!isWild(cards[i], level)) rest.push(cards[i]);
    if (rest.length === 0) return null;
    var suit = rest[0].suit;
    if (suit === 'J') return null;
    for (i = 1; i < rest.length; i++) if (rest[i].suit !== suit) return null;
    return detectSequence(cards, level, STRAIGHTS, 1);
  }

  function detectFullHouse(cards, level) {
    if (cards.length !== 5) return null;
    var wilds = 0, counts = {}, i;
    for (i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (isWild(c, level)) { wilds++; continue; }
      counts[c.rank] = (counts[c.rank] || 0) + 1;
    }
    var best = null, ranks = Object.keys(counts).map(Number);
    var candidates = [];
    for (var q = 2; q <= 14; q++) candidates.push(q);
    for (var j = 16; j <= 17; j++) candidates.push(j);

    for (var tr = 2; tr <= 14; tr++) {
      var ct = counts[tr] || 0;
      if (ct > 3) continue;
      for (var ci = 0; ci < candidates.length; ci++) {
        var pr = candidates[ci];
        if (pr === tr) continue;
        var cp = counts[pr] || 0;
        if (cp > 2) continue;
        // 所带对子不能是单张王
        if (pr >= 16 && cp !== 2) continue;
        var needWild = (3 - ct) + (2 - cp);
        if (needWild !== wilds) continue;
        var ok = true;
        for (var m = 0; m < ranks.length; m++) {
          var rr = ranks[m];
          if (rr !== tr && rr !== pr) { ok = false; break; }
        }
        if (!ok) continue;
        var k = power(tr, level);
        if (best === null || k > best) best = k;
      }
    }
    return best === null ? null : { key: best };
  }

  // 识别一手牌；不是合法牌型时返回 null
  function classify(cards, level) {
    if (!cards || cards.length === 0) return null;
    var n = cards.length, combo;

    if (n === 1) {
      return { type: 'single', key: cardPower(cards[0], level), len: 1, cards: cards.slice() };
    }

    if (n === 4) {
      var small = 0, big = 0, i;
      for (i = 0; i < 4; i++) {
        if (cards[i].rank === 16) small++;
        if (cards[i].rank === 17) big++;
      }
      if (small === 2 && big === 2) {
        return { type: 'jokerbomb', key: 100, len: 4, cards: cards.slice() };
      }
    }

    combo = detectBomb(cards, level);
    if (combo) return { type: 'bomb', key: combo.key, len: n, cards: cards.slice() };

    if (n === 2) {
      combo = detectSame(cards, level, 2);
      if (combo) return { type: 'pair', key: combo.key, len: 2, cards: cards.slice() };
      return null;
    }

    if (n === 3) {
      combo = detectSame(cards, level, 3);
      if (combo) return { type: 'triple', key: combo.key, len: 3, cards: cards.slice() };
      return null;
    }

    if (n === 5) {
      combo = detectStraightFlush(cards, level);
      if (combo) return { type: 'straightflush', key: combo.key, len: 5, cards: cards.slice() };
      combo = detectFullHouse(cards, level);
      if (combo) return { type: 'fullhouse', key: combo.key, len: 5, cards: cards.slice() };
      combo = detectSequence(cards, level, STRAIGHTS, 1);
      if (combo) return { type: 'straight', key: combo.key, len: 5, cards: cards.slice() };
      return null;
    }

    if (n === 6) {
      combo = detectSequence(cards, level, TUBES, 2);
      if (combo) return { type: 'tube', key: combo.key, len: 6, cards: cards.slice() };
      combo = detectSequence(cards, level, PLATES, 3);
      if (combo) return { type: 'plate', key: combo.key, len: 6, cards: cards.slice() };
      return null;
    }

    return null;
  }

  // a 能否压过 b；b 为空表示自由出牌
  function beats(a, b) {
    if (!a) return false;
    if (!b) return true;
    if (a.type === 'jokerbomb') return true;
    if (b.type === 'jokerbomb') return false;
    var ab = isBomb(a), bb = isBomb(b);
    if (ab && !bb) return true;
    if (!ab && bb) return false;
    if (ab && bb) {
      var ta = bombTier(a), tb = bombTier(b);
      if (ta !== tb) return ta > tb;
      return a.key > b.key;
    }
    if (a.type !== b.type) return false;
    if (a.len !== b.len) return false;
    return a.key > b.key;
  }

  // 列出手中所有可考虑的牌型（含炸弹），用于 AI 与提示
  function generateMoves(hand, level) {
    var moves = [], seen = {};
    var wilds = [], byRank = {}, i, r;
    for (i = 0; i < hand.length; i++) {
      var c = hand[i];
      if (isWild(c, level)) wilds.push(c);
      else {
        if (!byRank[c.rank]) byRank[c.rank] = [];
        byRank[c.rank].push(c);
      }
    }

    function add(type, key, cards, len) {
      if (!cards || cards.length === 0) return;
      var ids = cards.map(function (x) { return x.id; }).sort(function (a, b) { return a - b; });
      var sig = type + '|' + ids.join(',');
      if (seen[sig]) return;
      seen[sig] = 1;
      moves.push({ type: type, key: key, len: len || cards.length, cards: cards });
    }

    // 单张
    var singleRanks = {};
    for (i = 0; i < hand.length; i++) {
      var sc = hand[i];
      if (singleRanks[sc.rank]) continue;
      singleRanks[sc.rank] = 1;
      add('single', power(sc.rank, level), [sc], 1);
    }

    // 对子、三张
    for (r = 2; r <= 14; r++) {
      var a = byRank[r] || [];
      var sizes = [2, 3];
      for (var si = 0; si < sizes.length; si++) {
        var size = sizes[si];
        if (a.length === 0) {
          if (size === 2 && r === level && wilds.length >= 2) {
            add('pair', power(level, level), wilds.slice(0, 2), 2);
          }
          continue;
        }
        if (a.length + wilds.length < size) continue;
        var useN = Math.min(size, a.length);
        var useW = size - useN;
        var cs = a.slice(0, useN).concat(wilds.slice(0, useW));
        add(size === 2 ? 'pair' : 'triple', power(r, level), cs, size);
      }
    }

    // 王的对子
    for (var jr = 16; jr <= 17; jr++) {
      var ja = byRank[jr] || [];
      if (ja.length >= 2) add('pair', power(jr, level), ja.slice(0, 2), 2);
    }

    // 炸弹 4 ~ 10 张
    for (r = 2; r <= 14; r++) {
      var ba = byRank[r] || [];
      if (ba.length === 0) continue;
      var maxLen = Math.min(ba.length + wilds.length, 10);
      for (var len = 4; len <= maxLen; len++) {
        var bn = Math.min(len, ba.length);
        var bw = len - bn;
        if (bw > wilds.length) continue;
        add('bomb', power(r, level), ba.slice(0, bn).concat(wilds.slice(0, bw)), len);
      }
    }

    // 天王炸
    var s16 = byRank[16] || [], s17 = byRank[17] || [];
    if (s16.length >= 2 && s17.length >= 2) {
      add('jokerbomb', 100, s16.slice(0, 2).concat(s17.slice(0, 2)), 4);
    }

    // 三带二
    for (var tr = 2; tr <= 14; tr++) {
      var ta = byRank[tr] || [];
      if (ta.length === 0) continue;
      var needT = Math.max(0, 3 - ta.length);
      if (needT > wilds.length) continue;
      var triple = ta.slice(0, Math.min(3, ta.length)).concat(wilds.slice(0, needT));
      for (var pr = 2; pr <= 14; pr++) {
        if (pr === tr) continue;
        var pa = byRank[pr] || [];
        if (pa.length === 0) continue;
        var needP = Math.max(0, 2 - pa.length);
        if (needT + needP > wilds.length) continue;
        var pair = pa.slice(0, Math.min(2, pa.length)).concat(wilds.slice(needT, needT + needP));
        add('fullhouse', power(tr, level), triple.concat(pair), 5);
      }
      for (var pj = 16; pj <= 17; pj++) {
        var pja = byRank[pj] || [];
        if (pja.length >= 2) {
          add('fullhouse', power(tr, level), triple.concat(pja.slice(0, 2)), 5);
        }
      }
      // 两张逢人配直接作对子
      if (needT + 2 <= wilds.length) {
        add('fullhouse', power(tr, level), triple.concat(wilds.slice(needT, needT + 2)), 5);
      }
    }

    // 顺子
    for (var sk = 0; sk < STRAIGHTS.length; sk++) {
      var seq = STRAIGHTS[sk], chosen = [], wi = 0, ok = true;
      for (var sr = 0; sr < seq.ranks.length; sr++) {
        var ra = byRank[seq.ranks[sr]] || [];
        if (ra.length > 0) chosen.push(ra[0]);
        else {
          if (wi >= wilds.length) { ok = false; break; }
          chosen.push(wilds[wi++]);
        }
      }
      if (ok) add('straight', seq.key, chosen, 5);
    }

    // 同花顺
    for (var sui = 0; sui < SUITS.length; sui++) {
      var suit = SUITS[sui];
      for (var fk = 0; fk < STRAIGHTS.length; fk++) {
        var fseq = STRAIGHTS[fk], fchosen = [], fwi = 0, fok = true;
        for (var fr = 0; fr < fseq.ranks.length; fr++) {
          var fa = (byRank[fseq.ranks[fr]] || []).filter(function (x) { return x.suit === suit; });
          if (fa.length > 0) fchosen.push(fa[0]);
          else {
            if (fwi >= wilds.length) { fok = false; break; }
            fchosen.push(wilds[fwi++]);
          }
        }
        if (fok) add('straightflush', fseq.key, fchosen, 5);
      }
    }

    // 三连对
    for (var tk = 0; tk < TUBES.length; tk++) {
      var tseq = TUBES[tk], tchosen = [], twi = 0, tok = true;
      for (var tr2 = 0; tr2 < tseq.ranks.length; tr2++) {
        var tarr = byRank[tseq.ranks[tr2]] || [];
        for (var k2 = 0; k2 < 2; k2++) {
          if (k2 < tarr.length) tchosen.push(tarr[k2]);
          else {
            if (twi >= wilds.length) { tok = false; break; }
            tchosen.push(wilds[twi++]);
          }
        }
        if (!tok) break;
      }
      if (tok) add('tube', tseq.key, tchosen, 6);
    }

    // 钢板
    for (var pk = 0; pk < PLATES.length; pk++) {
      var pseq = PLATES[pk], pchosen = [], pwi = 0, pok = true;
      for (var pr2 = 0; pr2 < pseq.ranks.length; pr2++) {
        var parr = byRank[pseq.ranks[pr2]] || [];
        for (var p2 = 0; p2 < 3; p2++) {
          if (p2 < parr.length) pchosen.push(parr[p2]);
          else {
            if (pwi >= wilds.length) { pok = false; break; }
            pchosen.push(wilds[pwi++]);
          }
        }
        if (!pok) break;
      }
      if (pok) add('plate', pseq.key, pchosen, 6);
    }

    return moves;
  }

  function typeName(combo) {
    if (!combo) return '';
    if (combo.type === 'bomb') return combo.len + '张炸弹';
    return TYPE_NAME[combo.type] || combo.type;
  }

  function cardLabel(card) {
    if (card.rank >= 16) return RANK_LABEL[card.rank];
    return (SUIT_SYMBOL[card.suit] || '') + RANK_LABEL[card.rank];
  }

  GD.Rules = {
    SUITS: SUITS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    RANK_LABEL: RANK_LABEL,
    createDeck: createDeck,
    shuffle: shuffle,
    isWild: isWild,
    power: power,
    cardPower: cardPower,
    sortHand: sortHand,
    classify: classify,
    beats: beats,
    isBomb: isBomb,
    bombTier: bombTier,
    generateMoves: generateMoves,
    typeName: typeName,
    cardLabel: cardLabel
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
