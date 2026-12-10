/* 升级（拖拉机）规则核心：双副牌 108 张、主牌域、牌型识别、跟牌校验、计分与升级表 */
(function (root) {
  'use strict';

  var SJ = root.SJ || (root.SJ = {});

  var SUITS = ['S', 'H', 'C', 'D'];
  var SUIT_SYMBOL = { S: '♠', H: '♥', C: '♣', D: '♦' };
  var RANK_LABEL = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A', 16: '小王', 17: '大王'
  };

  function createDeck() {
    // 双副牌：2 × (4 花色 × 13 点 + 双王) = 108 张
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

  // ---------- 主牌域 ----------
  // 主牌 = 双王 + 级牌（四种花色都是）+ 定主花色
  function isTrump(card, level, trumpSuit) {
    if (card.rank >= 16) return true;
    if (card.rank === level) return true;
    return card.suit === trumpSuit;
  }

  // 花色域：'T' = 主牌域，否则为边花色
  function effSuit(card, level, trumpSuit) {
    return isTrump(card, level, trumpSuit) ? 'T' : card.suit;
  }

  // 连对序数：级牌 = 14，A = 13，K = 12 … 2 = 1；双王无序数（不参与拖拉机）
  function seqPosByRank(rank, level) {
    if (rank === level) return 14;
    if (rank >= 16) return 0;
    return rank - 1;
  }

  function seqPos(card, level) {
    return seqPosByRank(card.rank, level);
  }

  // 单牌大小：大王 > 小王 > 级牌 > 主牌 A > K … > 2 > 副牌各花色
  function cardPower(card, level, trumpSuit) {
    if (card.rank === 17) return 200;
    if (card.rank === 16) return 199;
    if (card.rank === level) return 150;
    if (card.suit === trumpSuit) return 100 + card.rank;
    return card.rank;
  }

  function sortHand(hand, level, trumpSuit) {
    var suitIndex = { S: 0, H: 1, C: 2, D: 3, J: 4 };
    hand.sort(function (a, b) {
      var ta = isTrump(a, level, trumpSuit) ? 0 : 1;
      var tb = isTrump(b, level, trumpSuit) ? 0 : 1;
      if (ta !== tb) return ta - tb;
      if (ta === 1) {
        var sa = (suitIndex[a.suit] || 0) - (suitIndex[b.suit] || 0);
        if (sa !== 0) return sa;
        return b.rank - a.rank;
      }
      var pa = cardPower(a, level, trumpSuit), pb = cardPower(b, level, trumpSuit);
      if (pa !== pb) return pb - pa;
      return a.id - b.id;
    });
    return hand;
  }

  // ---------- 牌型 ----------
  // 返回 {type, suit('T'=主), len, key, tr(最长连对数), pairs(对子数), cards}
  // type: single / pair / tractor / throw（简化甩牌：同花色任意组合）
  function classify(cards, level, trumpSuit) {
    if (!cards || cards.length === 0) return null;
    var n = cards.length, i;
    var suit = effSuit(cards[0], level, trumpSuit);
    for (i = 1; i < n; i++) {
      if (effSuit(cards[i], level, trumpSuit) !== suit) return null; // 混色不成型
    }
    var counts = {}, maxKey = 0;
    for (i = 0; i < n; i++) {
      var c = cards[i];
      counts[c.rank] = (counts[c.rank] || 0) + 1;
      var p = cardPower(c, level, trumpSuit);
      if (p > maxKey) maxKey = p;
    }
    var pairs = 0, r;
    for (r in counts) if (Object.prototype.hasOwnProperty.call(counts, r)) pairs += Math.floor(counts[r] / 2);

    if (n === 1) return { type: 'single', suit: suit, len: 1, key: maxKey, tr: 0, pairs: 0, cards: cards.slice() };
    if (n === 2 && pairs === 1) return { type: 'pair', suit: suit, len: 2, key: maxKey, tr: 0, pairs: 1, cards: cards.slice() };

    // 拖拉机：偶数张、每点恰好一对、序数连续、不含双王
    if (n >= 4 && n % 2 === 0 && pairs === n / 2) {
      var ranks = Object.keys(counts).map(Number);
      var poses = [];
      var ok = true;
      for (i = 0; i < ranks.length; i++) {
        var pos = seqPosByRank(ranks[i], level);
        if (pos < 1) { ok = false; break; } // 王不能进拖拉机
        poses.push(pos);
      }
      if (ok) {
        poses.sort(function (a, b) { return a - b; });
        var cons = true;
        for (i = 1; i < poses.length; i++) if (poses[i] !== poses[i - 1] + 1) { cons = false; break; }
        if (cons) return { type: 'tractor', suit: suit, len: n, key: maxKey, tr: n / 2, pairs: n / 2, cards: cards.slice() };
      }
    }
    // 简化甩牌：同花色任意组合（不做“甩错牌”限制）
    return { type: 'throw', suit: suit, len: n, key: maxKey, tr: maxTractorLen(counts, level), pairs: pairs, cards: cards.slice() };
  }

  function maxTractorLen(counts, level) {
    // counts 为 rank → 张数；先映射到序数（级牌 14），再扫描连续段
    var posHas = {};
    for (var rank in counts) {
      if (!Object.prototype.hasOwnProperty.call(counts, rank)) continue;
      if (counts[rank] < 2) continue;
      var pos = seqPosByRank(Number(rank), level);
      if (pos >= 1) posHas[pos] = true;
    }
    var best = 0, cur = 0, pos;
    for (pos = 1; pos <= 14; pos++) {
      if (posHas[pos]) { cur++; if (cur > best) best = cur; }
      else cur = 0;
    }
    return best;
  }

  // a 能否压过 b；b 为空表示自由出牌
  function beats(a, b) {
    if (!a) return false;
    if (!b) return true;
    if (a.suit === 'T' && b.suit !== 'T') return true;
    if (a.suit !== 'T' && b.suit === 'T') return false;
    if (a.suit !== b.suit) return false;
    if (a.len !== b.len) return false;
    if ((a.tr || 0) !== (b.tr || 0)) return (a.tr || 0) > (b.tr || 0);
    if ((a.pairs || 0) !== (b.pairs || 0)) return (a.pairs || 0) > (b.pairs || 0);
    return a.key > b.key;
  }

  // ---------- 跟牌校验（拖拉机无“不要”：每墩各家都要出牌） ----------
  // 领出花色有牌必须跟；跟不全时必须先出完该花色，其余任意；混合垫牌不能赢
  function followCheck(hand, cards, lead, level, trumpSuit) {
    var n = lead.combo.len;
    if (cards.length !== n) return { ok: false, msg: '需出 ' + n + ' 张牌' };
    var leadSuit = lead.combo.suit;
    var handSuit = 0, playedSuit = 0, i;
    for (i = 0; i < hand.length; i++) if (effSuit(hand[i], level, trumpSuit) === leadSuit) handSuit++;
    for (i = 0; i < cards.length; i++) if (effSuit(cards[i], level, trumpSuit) === leadSuit) playedSuit++;
    if (handSuit >= n) {
      if (playedSuit !== n) return { ok: false, msg: '必须跟 ' + suitText(leadSuit, trumpSuit) };
    } else if (playedSuit !== handSuit) {
      return { ok: false, msg: '必须先出完手中的 ' + suitText(leadSuit, trumpSuit) + (handSuit ? '（' + handSuit + ' 张）' : '') };
    }
    return { ok: true };
  }

  function suitText(suit, trumpSuit) {
    return suit === 'T' ? '主牌' : (SUIT_SYMBOL[suit] + '花色牌');
  }

  // 一墩的赢家：领出花色的合法组合比大小，纯主可杀边花，混合垫牌不参与
  function trickWinner(plays) {
    var best = null, i;
    for (i = 0; i < plays.length; i++) {
      var p = plays[i];
      if (!p || !p.combo) continue;
      if (!best) { best = p; continue; }
      if (beats(p.combo, best.combo)) best = p;
    }
    return best;
  }

  // ---------- 分数 ----------
  function cardPoints(card) {
    if (card.rank === 5) return 5;
    if (card.rank === 10 || card.rank === 13) return 10; // 5 / 10 / K
    return 0;
  }
  function cardsPoints(cards) {
    var s = 0;
    for (var i = 0; i < cards.length; i++) s += cardPoints(cards[i]);
    return s;
  }

  // 升级表（双副牌总分 200，防守方得 80 分换庄）
  function levelGain(defPoints) {
    if (defPoints < 5) return { dealerKeeps: true, gain: 3 };
    if (defPoints <= 35) return { dealerKeeps: true, gain: 2 };
    if (defPoints <= 75) return { dealerKeeps: true, gain: 1 };
    if (defPoints <= 105) return { dealerKeeps: false, gain: 1 };
    if (defPoints <= 145) return { dealerKeeps: false, gain: 2 };
    if (defPoints <= 175) return { dealerKeeps: false, gain: 3 };
    if (defPoints <= 195) return { dealerKeeps: false, gain: 4 };
    return { dealerKeeps: false, gain: 5 };
  }

  // ---------- 出牌枚举（AI 与提示用） ----------
  // 领出候选：单张 / 对子 / 拖拉机（最大连对链）
  function generateLeads(hand, level, trumpSuit) {
    var moves = [], seen = {};
    function push(cards) {
      var ids = cards.map(function (x) { return x.id; }).sort(function (a, b) { return a - b; }).join(',');
      if (seen[ids]) return;
      seen[ids] = 1;
      moves.push({ cards: cards, combo: classify(cards, level, trumpSuit) });
    }
    var groups = {}, i;
    for (i = 0; i < hand.length; i++) {
      var c = hand[i];
      var g = effSuit(c, level, trumpSuit) + '|' + c.rank;
      if (!groups[g]) groups[g] = [];
      groups[g].push(c);
    }
    for (var k in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, k)) continue;
      var arr = groups[k];
      push([arr[0]]);                                   // 单张
      if (arr.length >= 2) push([arr[0], arr[1]]);      // 对子
    }
    // 每个花色域的最大连对链
    var domains = { T: [], S: [], H: [], C: [], D: [] };
    for (i = 0; i < hand.length; i++) {
      domains[effSuit(hand[i], level, trumpSuit)].push(hand[i]);
    }
    for (var d in domains) {
      if (!domains[d].length) continue;
      var trs = findTractors(domains[d], level, trumpSuit);
      for (i = 0; i < trs.length; i++) push(trs[i].cards);
    }
    return moves;
  }

  // 同花色牌中的连对链（每条链取最大长度，返回 [{cards, combo}]）
  // 按每张牌自身序数分组（级牌统一占 14 位），避免「位置→点数」反推时级牌被重复计入
  function findTractors(suitCards, level, trumpSuit) {
    var byPos = {}, i, out = [];
    for (i = 0; i < suitCards.length; i++) {
      var pos = seqPos(suitCards[i], level);
      if (pos < 1) continue; // 王不进拖拉机
      if (!byPos[pos]) byPos[pos] = [];
      byPos[pos].push(suitCards[i]);
    }
    var chain = [];
    function flush() {
      if (chain.length >= 2) {
        var cards = [];
        for (var j = 0; j < chain.length; j++) cards = cards.concat(chain[j]);
        out.push({ cards: cards, combo: classify(cards, level, trumpSuit) });
      }
    }
    for (var p = 1; p <= 14; p++) {
      var arr = byPos[p];
      if (arr && arr.length >= 2) chain.push([arr[0], arr[1]]);
      else { flush(); chain = []; }
    }
    flush();
    return out;
  }

  // 从一组牌中取 n 张“最小垫牌”：优先单张、后拆对子
  function lowestFromSuit(cards, n) {
    if (cards.length <= n) return cards.slice();
    var counts = {}, i;
    for (i = 0; i < cards.length; i++) counts[cards[i].rank] = (counts[cards[i].rank] || 0) + 1;
    var asc = function (a, b) { return a.rank - b.rank || a.id - b.id; };
    var singles = cards.filter(function (c) { return counts[c.rank] === 1; }).sort(asc);
    var rest = cards.filter(function (c) { return counts[c.rank] >= 2; }).sort(asc);
    var out = [];
    for (i = 0; i < singles.length && out.length < n; i++) out.push(singles[i]);
    for (i = 0; i < rest.length && out.length < n; i++) out.push(rest[i]);
    return out;
  }

  // 任意牌中取 k 张垫牌：优先非主、非分牌、点数小
  function lowestFill(cards, k, level, trumpSuit) {
    var list = cards.slice().sort(function (a, b) {
      var ta = cardPoints(a) ? 1 : 0, tb = cardPoints(b) ? 1 : 0;
      if (ta !== tb) return ta - tb;
      var sa = isTrump(a, level, trumpSuit) ? 1 : 0, sb = isTrump(b, level, trumpSuit) ? 1 : 0;
      if (sa !== sb) return sa - sb;
      return cardPower(a, level, trumpSuit) - cardPower(b, level, trumpSuit) || a.id - b.id;
    });
    return list.slice(0, k);
  }

  // 跟牌候选：能跟齐时列出同花色能压过的组合 + 最小跟牌；
  // 无该花色时列出纯主杀的组合 + 最小垫牌；跟不全时只有一种出法
  function generateFollows(hand, lead, level, trumpSuit) {
    var n = lead.combo.len, leadSuit = lead.combo.suit;
    var suitCards = [], others = [], i;
    for (i = 0; i < hand.length; i++) {
      if (effSuit(hand[i], level, trumpSuit) === leadSuit) suitCards.push(hand[i]);
      else others.push(hand[i]);
    }
    var desc = function (a, b) { return cardPower(b, level, trumpSuit) - cardPower(a, level, trumpSuit) || a.id - b.id; };
    suitCards.sort(desc);
    var moves = [], seen = {};

    function push(cards) {
      if (!cards || cards.length !== n) return;
      var ids = cards.map(function (x) { return x.id; }).sort(function (a, b) { return a - b; }).join(',');
      if (seen[ids]) return;
      seen[ids] = 1;
      moves.push({ cards: cards, combo: classify(cards, level, trumpSuit) });
    }

    function winCombos(pool) {
      var trs = findTractors(pool, level, trumpSuit);
      for (var j = 0; j < trs.length; j++) if (trs[j].cards.length === n) push(trs[j].cards);
      if (n === 2) {
        var used = {};
        for (var q = 0; q < pool.length - 1; q++) {
          if (pool[q].rank === pool[q + 1].rank && !used[pool[q].rank]) {
            used[pool[q].rank] = 1;
            push([pool[q], pool[q + 1]]);
          }
        }
      }
      if (n === 1) {
        var used1 = {};
        for (var w = 0; w < pool.length; w++) {
          if (!used1[pool[w].rank]) { used1[pool[w].rank] = 1; push([pool[w]]); }
        }
      }
    }

    if (suitCards.length >= n) {
      winCombos(suitCards);                              // 同花色能压过的
      push(lowestFromSuit(suitCards, n));                // 最小跟牌
    } else if (suitCards.length === 0 && leadSuit !== 'T') {
      // 无该花色：可出主杀
      var trumps = others.filter(function (c) { return isTrump(c, level, trumpSuit); }).sort(desc);
      winCombos(trumps);
      push(lowestFill(others, n, level, trumpSuit));     // 最小垫牌
    } else if (suitCards.length === 0 && leadSuit === 'T') {
      winCombos(suitCards); // 无
      push(lowestFill(others, n, level, trumpSuit));
    } else {
      // 跟不全：必须出完该花色，其余任意（混合垫牌不能赢）
      var fill = lowestFill(others, n - suitCards.length, level, trumpSuit);
      push(suitCards.concat(fill));
    }
    return moves;
  }

  function typeName(combo) {
    if (!combo) return '垫牌';
    if (combo.type === 'single') return '单张';
    if (combo.type === 'pair') return '对子';
    if (combo.type === 'tractor') return '拖拉机（' + combo.tr + ' 连对）';
    if (combo.type === 'throw') return '甩牌（' + combo.len + ' 张）';
    return combo.type;
  }

  function cardLabel(card) {
    if (card.rank >= 16) return RANK_LABEL[card.rank];
    return (SUIT_SYMBOL[card.suit] || '') + RANK_LABEL[card.rank];
  }

  function comboLabel(combo) {
    return typeName(combo);
  }

  SJ.Rules = {
    SUITS: SUITS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    RANK_LABEL: RANK_LABEL,
    createDeck: createDeck,
    shuffle: shuffle,
    isTrump: isTrump,
    effSuit: effSuit,
    cardPower: cardPower,
    sortHand: sortHand,
    classify: classify,
    beats: beats,
    followCheck: followCheck,
    trickWinner: trickWinner,
    cardPoints: cardPoints,
    cardsPoints: cardsPoints,
    levelGain: levelGain,
    generateLeads: generateLeads,
    generateFollows: generateFollows,
    findTractors: findTractors,
    typeName: typeName,
    cardLabel: cardLabel,
    comboLabel: comboLabel
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
