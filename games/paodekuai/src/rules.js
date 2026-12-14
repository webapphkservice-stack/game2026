/* 跑得快规则核心：一副牌 52 张（无王）、牌型识别、跟牌校验、出牌枚举与计分 */
(function (root) {
  'use strict';

  var PK = root.PK || (root.PK = {});

  var SUITS = ['S', 'H', 'C', 'D'];
  var SUIT_SYMBOL = { S: '♠', H: '♥', C: '♣', D: '♦' };
  // rank 3..13 = 3..K，14 = A，15 = 2（最大）
  var RANK_LABEL = {
    3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2'
  };

  function createDeck() {
    var cards = [], id = 0, s, r, i;
    for (i = 0; i < SUITS.length; i++) {
      s = SUITS[i];
      for (r = 3; r <= 15; r++) cards.push({ id: id++, rank: r, suit: s, deck: 0 });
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

  // 手牌排序：按点数从大到小，同点按花色
  function sortHand(hand) {
    var suitIndex = { S: 0, H: 1, C: 2, D: 3 };
    hand.sort(function (a, b) {
      if (a.rank !== b.rank) return b.rank - a.rank;
      var sa = (suitIndex[a.suit] || 0) - (suitIndex[b.suit] || 0);
      if (sa !== 0) return sa;
      return a.id - b.id;
    });
    return hand;
  }

  function cardPower(card) { return card.rank; }

  function cardLabel(card) {
    return (SUIT_SYMBOL[card.suit] || '') + (RANK_LABEL[card.rank] || String(card.rank));
  }

  function isClub3(card) { return card.suit === 'C' && card.rank === 3; }

  function findClub3Seat(hands) {
    for (var s = 0; s < hands.length; s++) {
      for (var i = 0; i < hands[s].length; i++) {
        if (isClub3(hands[s][i])) return s;
      }
    }
    return -1;
  }

  function consecutive(ranks) {
    for (var i = 1; i < ranks.length; i++) {
      if (ranks[i] !== ranks[i - 1] + 1) return false;
    }
    return true;
  }

  // ---------- 牌型 ----------
  // 返回 {type, len, key, k(飞机三张组数), cards}
  // type: single/pair/triple/triple1/triple2/straight/pairseq/plane/plane1/plane2/bomb
  function classify(cards) {
    if (!cards || !cards.length) return null;
    var n = cards.length, i;
    var counts = {};
    for (i = 0; i < n; i++) {
      var c = cards[i];
      counts[c.rank] = (counts[c.rank] || 0) + 1;
    }
    var ranks = Object.keys(counts).map(Number).sort(function (a, b) { return a - b; });
    var top = ranks[ranks.length - 1];

    function mk(type, key, k) {
      return { type: type, len: n, key: key, k: k || 0, cards: cards.slice() };
    }

    if (n === 1) return mk('single', ranks[0]);
    if (n === 2 && ranks.length === 1) return mk('pair', ranks[0]);
    if (n === 3 && ranks.length === 1) return mk('triple', ranks[0]);
    if (n === 4 && ranks.length === 1) return mk('bomb', ranks[0]);

    // 三带一
    if (n === 4) {
      var t = -1, tCnt = 0;
      for (i = 0; i < ranks.length; i++) {
        if (counts[ranks[i]] === 3) { t = ranks[i]; tCnt++; }
      }
      if (t >= 0 && tCnt === 1) return mk('triple1', t);
    }

    // 三带二
    if (n === 5) {
      var t5 = -1, tCnt5 = 0;
      for (i = 0; i < ranks.length; i++) {
        if (counts[ranks[i]] === 3) { t5 = ranks[i]; tCnt5++; }
      }
      if (t5 >= 0 && tCnt5 === 1) {
        var rest5 = [];
        for (i = 0; i < ranks.length; i++) if (ranks[i] !== t5) rest5.push(ranks[i]);
        if (rest5.length === 1 && counts[rest5[0]] === 2) return mk('triple2', t5);
      }
    }

    // 顺子（≥5 张连续单张，2 不入顺）
    if (n >= 5 && ranks.length === n && top <= 14 && consecutive(ranks)) {
      return mk('straight', top);
    }

    // 连对（≥3 连对，2 不入顺）
    if (n >= 6 && n % 2 === 0 && ranks.length === n / 2 && top <= 14 && consecutive(ranks)) {
      var allPairs = true;
      for (i = 0; i < ranks.length; i++) if (counts[ranks[i]] !== 2) { allPairs = false; break; }
      if (allPairs) return mk('pairseq', top);
    }

    // 飞机：k 组连续三张（2 不入），翼可为 0 / k 张单 / k 张对
    var triples = [];
    for (i = 0; i < ranks.length; i++) if (counts[ranks[i]] >= 3 && ranks[i] <= 14) triples.push(ranks[i]);
    for (var start = 0; start < triples.length; start++) {
      var k = 1;
      while (start + k < triples.length && triples[start + k] === triples[start] + k) k++;
      if (k < 2) continue;
      for (var use = k; use >= 2; use--) {
        var runTop = triples[start] + use - 1;
        var wing = n - 3 * use;
        if (wing === 0) return mk('plane', runTop, use);
        if (wing === use) return mk('plane1', runTop, use);
        if (wing === 2 * use) {
          // 剩余牌须全部成对
          var leftover = {};
          var ok2 = true;
          for (i = 0; i < use; i++) leftover[triples[start + i]] = counts[triples[start + i]] - 3;
          for (i = 0; i < ranks.length; i++) {
            var r = ranks[i];
            if (leftover[r] !== undefined) continue;
            if (counts[r] % 2 !== 0) { ok2 = false; break; }
          }
          for (var key in leftover) {
            if (Object.prototype.hasOwnProperty.call(leftover, key) && leftover[key] % 2 !== 0) { ok2 = false; break; }
          }
          if (ok2) return mk('plane2', runTop, use);
        }
        break; // 只取最长连续段
      }
    }

    return null;
  }

  // a 能否压过 b；b 为空表示自由出牌。炸弹通吃，炸弹之间比点数
  function beats(a, b) {
    if (!a) return false;
    if (!b) return true;
    if (a.type === 'bomb') {
      if (b.type !== 'bomb') return true;
      return a.key > b.key;
    }
    if (b.type === 'bomb') return false;
    if (a.type !== b.type) return false;
    if (a.len !== b.len) return false;
    if ((a.k || 0) !== (b.k || 0)) return false;
    return a.key > b.key;
  }

  // 一墩赢家：逐个用 beats 链式比较（出牌方都验证过能压前一个）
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

  // ---------- 跟牌校验 ----------
  // 跑得快无花色限制：同型同张数且更大即可；压不过不允许（应过牌）
  function followCheck(hand, cards, best) {
    var n = best.combo.len;
    var i;
    for (i = 0; i < cards.length; i++) {
      if (hand.indexOf(cards[i]) < 0) return { ok: false, msg: '牌不在手中' };
    }
    var combo = classify(cards);
    if (!combo) return { ok: false, msg: '不是合法牌型' };
    // 炸弹可以用四张压任意非炸弹牌型，不受原牌型张数限制
    if (combo.type !== 'bomb' && cards.length !== n) {
      return { ok: false, msg: '需出 ' + n + ' 张牌' };
    }
    if (!beats(combo, best.combo)) return { ok: false, msg: '压不过，请出更大的牌或过牌' };
    return { ok: true, combo: combo };
  }

  // ---------- 出牌枚举（AI 与提示用） ----------
  function groupByRank(hand) {
    var g = {}, i;
    for (i = 0; i < hand.length; i++) {
      var r = hand[i].rank;
      if (!g[r]) g[r] = [];
      g[r].push(hand[i]);
    }
    return g;
  }

  function rankList(hand) {
    var g = groupByRank(hand);
    return Object.keys(g).map(Number).sort(function (a, b) { return a - b; });
  }

  // 每个 rank 只取一组（数组前几张）
  function take(arr, cnt) { return arr.slice(0, cnt); }

  function generateLeads(hand) {
    var moves = [], seen = {};
    var g = groupByRank(hand);
    var ranks = rankList(hand);

    function push(cards) {
      if (!cards || !cards.length) return;
      var combo = classify(cards);
      if (!combo) return;
      var ids = cards.map(function (x) { return x.id; }).sort(function (a, b) { return a - b; }).join(',');
      if (seen[ids]) return;
      seen[ids] = 1;
      moves.push({ cards: cards, combo: combo });
    }

    var i, r, k;
    for (i = 0; i < ranks.length; i++) {
      r = ranks[i];
      var arr = g[r];
      push([arr[0]]);
      if (arr.length >= 2) push(take(arr, 2));
      if (arr.length >= 3) push(take(arr, 3));
    }
    // 三带一 / 三带二
    for (i = 0; i < ranks.length; i++) {
      r = ranks[i];
      if ((g[r] || []).length < 3) continue;
      for (k = 0; k < ranks.length; k++) {
        var kr = ranks[k];
        if (kr === r) continue;
        if (g[kr].length >= 1) push(take(g[r], 3).concat([g[kr][0]]));
        if (g[kr].length >= 2) push(take(g[r], 3).concat(take(g[kr], 2)));
      }
    }
    // 顺子
    for (var len = 5; len <= 12; len++) {
      for (var lo = 3; lo + len - 1 <= 14; lo++) {
        var cards = [], ok = true;
        for (i = 0; i < len; i++) {
          var a = g[lo + i];
          if (!a || !a.length) { ok = false; break; }
          cards.push(a[0]);
        }
        if (ok) push(cards);
      }
    }
    // 连对
    for (var plen = 3; plen <= 6; plen++) {
      for (var lo2 = 3; lo2 + plen - 1 <= 14; lo2++) {
        var cards2 = [], ok2 = true;
        for (i = 0; i < plen; i++) {
          var a2 = g[lo2 + i];
          if (!a2 || a2.length < 2) { ok2 = false; break; }
          cards2 = cards2.concat(take(a2, 2));
        }
        if (ok2) push(cards2);
      }
    }
    // 飞机
    for (var k2 = 2; k2 <= 3; k2++) {
      for (var lo3 = 3; lo3 + k2 - 1 <= 14; lo3++) {
        var trips = [], ok3 = true;
        for (i = 0; i < k2; i++) {
          var a3 = g[lo3 + i];
          if (!a3 || a3.length < 3) { ok3 = false; break; }
          trips.push(a3);
        }
        if (!ok3) continue;
        var tripCards = [];
        for (i = 0; i < k2; i++) tripCards = tripCards.concat(take(trips[i], 3));
        push(tripCards);                                   // 纯飞机
        // 带单：其余牌中最小的 k2 张（不含三张组的花色点）
        var singles = hand.filter(function (c) {
          return c.rank < lo3 || c.rank > lo3 + k2 - 1;
        }).sort(function (a, b) { return a.rank - b.rank || a.id - b.id; });
        if (singles.length >= k2) push(tripCards.concat(singles.slice(0, k2)));
        // 带对：其余点中成对的最小 k2 组
        var pairs = [];
        for (i = 0; i < ranks.length; i++) {
          var rr = ranks[i];
          if (rr >= lo3 && rr <= lo3 + k2 - 1) continue;
          if (g[rr].length >= 2) pairs.push(take(g[rr], 2));
        }
        if (pairs.length >= k2) {
          var wing2 = [];
          for (i = 0; i < k2; i++) wing2 = wing2.concat(pairs[i]);
          push(tripCards.concat(wing2));
        }
      }
    }
    // 炸弹
    for (i = 0; i < ranks.length; i++) {
      if ((g[ranks[i]] || []).length === 4) push(take(g[ranks[i]], 4));
    }
    return moves;
  }

  // 跟牌候选：只列出能压过 best 的组合（含炸弹）
  function generateFollows(hand, best) {
    var moves = [], seen = {};
    var g = groupByRank(hand);
    var ranks = rankList(hand);
    var c = best.combo;
    var n = c.len, type = c.type, key = c.key, k = c.k || 0;

    function push(cards) {
      if (!cards) return;
      var combo = classify(cards);
      if (!combo || !beats(combo, c)) return;
      var ids = cards.map(function (x) { return x.id; }).sort(function (a, b) { return a - b; }).join(',');
      if (seen[ids]) return;
      seen[ids] = 1;
      moves.push({ cards: cards, combo: combo });
    }

    var i, r2, lo, j;
    if (type === 'single') {
      for (i = 0; i < ranks.length; i++) if (ranks[i] > key) push([g[ranks[i]][0]]);
    } else if (type === 'pair') {
      for (i = 0; i < ranks.length; i++) if (ranks[i] > key && g[ranks[i]].length >= 2) push(take(g[ranks[i]], 2));
    } else if (type === 'triple') {
      for (i = 0; i < ranks.length; i++) if (ranks[i] > key && g[ranks[i]].length >= 3) push(take(g[ranks[i]], 3));
    } else if (type === 'triple1' || type === 'triple2') {
      for (i = 0; i < ranks.length; i++) {
        r2 = ranks[i];
        if (r2 <= key || (g[r2] || []).length < 3) continue;
        var trip = take(g[r2], 3);
        for (var kk = 0; kk < ranks.length; kk++) {
          var krr = ranks[kk];
          if (krr === r2) continue;
          if (type === 'triple1' && g[krr].length >= 1) push(trip.concat([g[krr][0]]));
          if (type === 'triple2' && g[krr].length >= 2) push(trip.concat(take(g[krr], 2)));
        }
      }
    } else if (type === 'straight') {
      for (lo = key + 1; lo + n - 1 <= 14; lo++) {
        var cards = [], ok = true;
        for (j = 0; j < n; j++) {
          var a = g[lo + j];
          if (!a || !a.length) { ok = false; break; }
          cards.push(a[0]);
        }
        if (ok) push(cards);
      }
    } else if (type === 'pairseq') {
      var half = n / 2;
      for (lo = key + 1; lo + half - 1 <= 14; lo++) {
        var cards2 = [], ok2 = true;
        for (j = 0; j < half; j++) {
          var a2 = g[lo + j];
          if (!a2 || a2.length < 2) { ok2 = false; break; }
          cards2 = cards2.concat(take(a2, 2));
        }
        if (ok2) push(cards2);
      }
    } else if (type === 'plane' || type === 'plane1' || type === 'plane2') {
      for (lo = 3; lo + k - 1 <= 14; lo++) {
        if (lo + k - 1 <= key) continue;
        var trips = [], ok3 = true;
        for (j = 0; j < k; j++) {
          var a3 = g[lo + j];
          if (!a3 || a3.length < 3) { ok3 = false; break; }
          trips.push(a3);
        }
        if (!ok3) continue;
        var tripCards = [];
        for (j = 0; j < k; j++) tripCards = tripCards.concat(take(trips[j], 3));
        if (type === 'plane') push(tripCards);
        else {
          var others = hand.filter(function (cc) { return cc.rank < lo || cc.rank > lo + k - 1; })
            .sort(function (a, b) { return a.rank - b.rank || a.id - b.id; });
          if (type === 'plane1') {
            if (others.length >= k) {
              var singles = [];
              var used = {};
              for (var w = 0; w < others.length && singles.length < k; w++) {
                var cc2 = others[w];
                if (used[cc2.rank] && g[cc2.rank].length < 4) continue; // 尽量不拆
                used[cc2.rank] = (used[cc2.rank] || 0) + 1;
                singles.push(cc2);
              }
              if (singles.length === k) push(tripCards.concat(singles));
            }
          } else {
            var pairs = [];
            for (i = 0; i < ranks.length; i++) {
              var rr = ranks[i];
              if (rr >= lo && rr <= lo + k - 1) continue;
              if (g[rr].length >= 2) pairs.push(take(g[rr], 2));
            }
            if (pairs.length >= k) {
              var wing2 = [];
              for (i = 0; i < k; i++) wing2 = wing2.concat(pairs[i]);
              push(tripCards.concat(wing2));
            }
          }
        }
      }
    }

    // 炸弹：能压一切非炸弹；对炸弹要比点数
    if (type !== 'bomb') {
      for (i = 0; i < ranks.length; i++) if ((g[ranks[i]] || []).length === 4) push(take(g[ranks[i]], 4));
    } else {
      for (i = 0; i < ranks.length; i++) if (ranks[i] > key && (g[ranks[i]] || []).length === 4) push(take(g[ranks[i]], 4));
    }
    return moves;
  }

  function typeName(combo) {
    if (!combo) return '垫牌';
    switch (combo.type) {
      case 'single': return '单张';
      case 'pair': return '对子';
      case 'triple': return '三张';
      case 'triple1': return '三带一';
      case 'triple2': return '三带二';
      case 'straight': return '顺子（' + combo.len + ' 张）';
      case 'pairseq': return '连对（' + (combo.len / 2) + ' 连对）';
      case 'plane': return '飞机（' + combo.k + ' 组三张）';
      case 'plane1': return '飞机带单（' + combo.k + ' 组）';
      case 'plane2': return '飞机带对（' + combo.k + ' 组）';
      case 'bomb': return '炸弹';
      default: return combo.type;
    }
  }

  function comboLabel(combo) { return typeName(combo); }

  PK.Rules = {
    SUITS: SUITS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    RANK_LABEL: RANK_LABEL,
    createDeck: createDeck,
    shuffle: shuffle,
    sortHand: sortHand,
    cardPower: cardPower,
    cardLabel: cardLabel,
    isClub3: isClub3,
    findClub3Seat: findClub3Seat,
    classify: classify,
    beats: beats,
    followCheck: followCheck,
    trickWinner: trickWinner,
    generateLeads: generateLeads,
    generateFollows: generateFollows,
    typeName: typeName,
    comboLabel: comboLabel
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
