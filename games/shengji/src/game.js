/* 游戏流程：发牌、亮主、扣底、出牌、计分、升级与比赛结束 */
(function (root) {
  'use strict';

  var SJ = root.SJ || (root.SJ = {});
  var R = SJ.Rules;

  var NAMES = ['你', '小虎', '阿珍', '老周'];
  root.SJ.NAMES = NAMES.slice();

  var ROOMS = {
    rookie: { id: 'rookie', name: '新手场', desc: '节奏轻松，适合熟悉规则', startLevel: 2, difficulty: 0, stars: 1, accent: 0x3fa060 },
    pro: { id: 'pro', name: '进阶场', desc: '标准打法，攻守均衡', startLevel: 4, difficulty: 1, stars: 2, accent: 0x5aa9ff },
    master: { id: 'master', name: '大师场', desc: 'AI 更强，更会保分抢分', startLevel: 6, difficulty: 2, stars: 3, accent: 0xd9b45f },
    friends: { id: 'friends', name: '好友房', desc: '联机对战，可邀请好友加入', startLevel: 2, difficulty: 1, stars: 0, accent: 0xef7d9d }
  };

  var App = {
    g: null,
    state: null,
    currentRoom: null,
    aiScheduled: false,
    generation: 0,

    init: function (g) {
      this.g = g;
      this.generation = 0;
      this.state = this.freshState();
      SJ.UI.init(g, this);
      this.showLobby();
    },

    freshState: function () {
      return {
        phase: 'idle',
        levels: [2, 2],
        dealerTeam: 0,
        level: 2,
        round: 0,
        hands: [[], [], [], []],
        bottom: [],
        buried: false,
        turn: 0,
        lead: null,
        plays: [],
        trickLeader: -1,
        points: [0, 0],
        dealer: 0,
        trumpSuit: '',
        declared: null,
        declareTurn: 0,
        declarePassCount: 0,
        selected: {},
        hintMoves: null,
        hintIndex: 0,
        trustee: null,
        result: null
      };
    },

    name: function (seat) { return root.SJ.NAMES[seat]; },

    update: function (dt) {
      SJ.UI.update(dt);
    },

    /* ---------- 局与比赛 ---------- */

    showLobby: function () {
      this.generation++;
      this.aiScheduled = false;
      this.currentRoom = null;
      NET.leaveRoom(true);
      this.restoreLocalNames();
      this.state = this.freshState();
      this.state.phase = 'lobby';
      SJ.UI.clearOverlay();
      SJ.UI.sync();
    },

    enterRoom: function (id) {
      if (id === 'friends') {
        NET.leaveRoom(true);
        this.showOnlineLobby();
        return;
      }
      var room = ROOMS[id];
      if (!room) return;
      NET.leaveRoom(true);
      this.restoreLocalNames();
      this.currentRoom = room;
      if (SJ.AI.setDifficulty) SJ.AI.setDifficulty(room.difficulty);
      this.startMatch();
      SJ.UI.toast('已进入' + room.name + ' · 从 ' + room.startLevel + ' 级打起');
    },

    restoreLocalNames: function () {
      if (SJ.UI.updateNames) SJ.UI.updateNames(NAMES.slice());
      else SJ.NAMES = NAMES.slice();
    },

    startMatch: function () {
      this.generation++;
      var s = this.state = this.freshState();
      if (this.currentRoom) {
        s.levels = [this.currentRoom.startLevel, this.currentRoom.startLevel];
        s.dealerTeam = 0;
      }
      this.aiScheduled = false;
      SJ.UI.clearOverlay();
      this.startRound();
    },

    restartMatch: function () {
      if (NET.inRoom()) {
        NET.send({ t: 'restart' });
        return;
      }
      if (this.currentRoom) {
        this.enterRoom(this.currentRoom.id);
        return;
      }
      this.showLobby();
    },

    startRound: function () {
      var s = this.state, i;
      this.generation++;
      this.aiScheduled = false;
      s.round++;
      s.dealerTeam = s.dealer % 2;
      s.level = s.levels[s.dealerTeam];
      s.hands = [[], [], [], []];
      var deck = R.shuffle(R.createDeck(), Math.random);
      for (i = 0; i < 100; i++) s.hands[i % 4].push(deck[i]);
      s.bottom = deck.slice(100);
      for (i = 0; i < 4; i++) R.sortHand(s.hands[i], s.level, '');
      s.buried = false;
      s.turn = 0;
      s.lead = null;
      s.plays = [];
      s.trickLeader = -1;
      s.points = [0, 0];
      s.trumpSuit = '';
      s.declared = null;
      s.declarePassCount = 0;
      s.selected = {};
      s.hintMoves = null;
      s.hintIndex = 0;
      s.result = null;
      // 亮主从庄家开始（首局从 1 号位开始轮流）
      s.declareTurn = s.round > 1 ? s.dealer : 0;
      s.phase = 'declare';

      SJ.UI.clearOverlay();
      SJ.UI.sync();
      SJ.UI.toast('第 ' + s.round + ' 局 · 打 ' + lvlText(s.level) + ' · 请亮主');
      this.advanceDeclare();
    },

    /* ---------- 亮主 ---------- */

    advanceDeclare: function () {
      var s = this.state;
      if (s.phase !== 'declare') return;
      if (s.declareTurn === 0) {
        var suits = this.myDeclareSuits();
        SJ.UI.sync();
        if (!suits.length) {
          // 没有级牌，自动过
          this.passDeclare(0);
          return;
        }
        this.showDeclareOverlay(suits);
        return;
      }
      SJ.UI.sync();
      var self = this;
      var gen = this.generation;
      this.g.after(NET.inRoom() ? 0.9 : 0.8, function () {
        if (gen !== self.generation || self.state.phase !== 'declare' || self.state.declareTurn === 0) return;
        var suit = SJ.AI.chooseDeclare(self.state.hands[self.state.declareTurn], self.state.level);
        if (suit) self.doDeclare(self.state.declareTurn, suit);
        else self.passDeclare(self.state.declareTurn);
      });
    },

    myDeclareSuits: function () {
      var s = this.state;
      var has = { S: false, H: false, C: false, D: false };
      for (var i = 0; i < s.hands[0].length; i++) {
        var c = s.hands[0][i];
        if (c.rank === s.level && c.rank < 16) has[c.suit] = true;
      }
      var out = [];
      var order = ['S', 'H', 'C', 'D'];
      for (var k = 0; k < order.length; k++) if (has[order[k]]) out.push(order[k]);
      return out;
    },

    showDeclareOverlay: function (suits) {
      var self = this;
      var actions = [];
      for (var i = 0; i < suits.length; i++) {
        (function (suit) {
          actions.push({
            label: '亮主 ' + R.SUIT_SYMBOL[suit],
            w: 120,
            onTap: function () {
              SJ.UI.clearOverlay();
              if (NET.inRoom()) NET.send({ t: 'declare', suit: suit });
              else self.doDeclare(0, suit);
            }
          });
        })(suits[i]);
      }
      actions.push({
        label: '不亮', w: 100, fill: 0x12333c, color: 0xeaf5ef,
        onTap: function () {
          SJ.UI.clearOverlay();
          if (NET.inRoom()) NET.send({ t: 'passDeclare' });
          else self.passDeclare(0);
        }
      });
      SJ.UI.setOverlay({
        title: '亮主',
        size: 15,
        lines: ['你持有级牌，选择一个花色定主。', '先亮者坐庄，亮出后立即进入扣底。'],
        actions: actions
      });
      SJ.UI.sync();
    },

    doDeclare: function (seat, suit) {
      var s = this.state;
      s.dealer = seat;
      s.dealerTeam = seat % 2;
      s.level = s.levels[s.dealerTeam];
      s.trumpSuit = suit;
      s.declared = { seat: seat, suit: suit };
      s.phase = 'bury';
      for (var i = 0; i < 4; i++) R.sortHand(s.hands[i], s.level, suit);
      s.hands[seat] = s.hands[seat].concat(s.bottom);
      R.sortHand(s.hands[seat], s.level, suit);
      s.selected = {};
      s.hintMoves = null;
      SJ.UI.clearOverlay();
      SJ.UI.sync();
      SJ.UI.toast(this.name(seat) + ' 亮主 ' + R.SUIT_SYMBOL[suit] + '，坐庄扣底');
      this.advanceBury();
    },

    passDeclare: function (seat) {
      var s = this.state;
      s.declarePassCount++;
      if (s.declarePassCount >= 4) {
        // 全部不亮：首局 1 号位坐庄，之后原庄坐庄，本局无主
        s.dealer = s.round > 1 ? s.dealer : 0;
        s.dealerTeam = s.dealer % 2;
        s.trumpSuit = '';
        s.declared = null;
        s.phase = 'bury';
        s.hands[s.dealer] = s.hands[s.dealer].concat(s.bottom);
        R.sortHand(s.hands[s.dealer], s.level, '');
        SJ.UI.clearOverlay();
        SJ.UI.sync();
        SJ.UI.toast('无人亮主，' + this.name(s.dealer) + ' 坐庄，本局无主');
        this.advanceBury();
        return;
      }
      s.declareTurn = (s.declareTurn + 1) % 4;
      this.advanceDeclare();
    },

    /* ---------- 扣底 ---------- */

    advanceBury: function () {
      var s = this.state;
      if (s.phase !== 'bury' || s.buried) return;
      if (s.dealer === 0) {
        SJ.UI.sync();
        return; // 等待玩家选牌后点扣底
      }
      var self = this;
      var gen = this.generation;
      this.g.after(NET.inRoom() ? 0.9 : 0.8, function () {
        if (gen !== self.generation || self.state.phase !== 'bury' || self.state.buried) return;
        var cards = SJ.AI.chooseBury(self.state.hands[self.state.dealer], self.state.level, self.state.trumpSuit);
        self.applyBury(self.state.dealer, cards);
      });
    },

    toggleCard: function (card) {
      var s = this.state;
      var canPlay = s.phase === 'playing' && s.turn === 0;
      var canBury = s.phase === 'bury' && s.dealer === 0 && !s.buried;
      if (!canPlay && !canBury) return;
      if (s.selected[card.id]) delete s.selected[card.id];
      else if (canBury && Object.keys(s.selected).length >= 8) {
        SJ.UI.toast('最多选 8 张扣底');
        return;
      }
      else s.selected[card.id] = true;
      s.hintMoves = null;
      this.g.sfx.play('click', { volume: 0.16, pitch: 1.7 });
      SJ.UI.syncHandSelection();
      SJ.UI.sync();
    },

    buryConfirm: function () {
      var s = this.state;
      if (s.phase !== 'bury' || s.dealer !== 0 || s.buried) return;
      var cards = s.hands[0].filter(function (c) { return s.selected[c.id]; });
      if (cards.length !== 8) { SJ.UI.toast('需要正好 8 张牌扣底'); return; }
      if (NET.inRoom()) {
        NET.send({ t: 'bury', ids: cards.map(function (c) { return c.id; }) });
        return;
      }
      this.applyBury(0, cards);
    },

    applyBury: function (seat, cards) {
      var s = this.state;
      if (s.phase !== 'bury' || s.buried) return;
      var ids = {}, i;
      for (i = 0; i < cards.length; i++) {
        if (s.hands[seat].indexOf(cards[i]) < 0) { SJ.UI.toast('扣底牌不在手中'); return; }
        ids[cards[i].id] = 1;
      }
      s.hands[seat] = s.hands[seat].filter(function (c) { return !ids[c.id]; });
      s.bottom = cards.slice();
      s.buried = true;
      s.selected = {};
      s.phase = 'playing';
      s.turn = s.dealer;
      SJ.UI.clearOverlay();
      SJ.UI.sync();
      SJ.UI.toast(this.name(seat) + ' 扣底完毕，开始出牌');
      if (s.turn !== 0) this.scheduleAI();
      else SJ.UI.toast('你坐庄，请出牌');
    },

    /* ---------- 出牌 ---------- */

    toggleCardPlayingHint: function () { },

    humanPlay: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      var cards = s.hands[0].filter(function (c) { return s.selected[c.id]; });
      if (!cards.length) { SJ.UI.toast('请先选牌'); return; }
      if (NET.inRoom()) {
        NET.send({ t: 'play', ids: cards.map(function (c) { return c.id; }) });
        return;
      }
      var res = this.validatePlay(0, cards);
      if (!res.ok) { SJ.UI.toast(res.msg); return; }
      this.applyPlay(0, cards);
    },

    validatePlay: function (seat, cards) {
      var s = this.state;
      if (!s.lead) {
        var combo = R.classify(cards, s.level, s.trumpSuit);
        if (!combo) return { ok: false, msg: '领出必须是同一花色的合法组合' };
        return { ok: true, combo: combo };
      }
      var chk = R.followCheck(s.hands[seat], cards, s.lead, s.level, s.trumpSuit);
      if (!chk.ok) return chk;
      return { ok: true, combo: R.classify(cards, s.level, s.trumpSuit) };
    },

    applyPlay: function (seat, cards) {
      var s = this.state;
      var combo;
      if (!s.lead) {
        combo = R.classify(cards, s.level, s.trumpSuit);
        s.lead = { player: seat, combo: combo, cards: cards.slice() };
        s.trickLeader = seat;
      } else {
        combo = R.classify(cards, s.level, s.trumpSuit); // 混色垫牌为 null
      }
      var ids = {}, i;
      for (i = 0; i < cards.length; i++) ids[cards[i].id] = 1;
      s.hands[seat] = s.hands[seat].filter(function (c) { return !ids[c.id]; });
      s.plays.push({ seat: seat, cards: cards.slice(), combo: combo });
      s.selected = {};
      s.hintMoves = null;
      this.g.sfx.play('coin', { volume: 0.25 });

      // 四家都出完 → 结算这一墩
      if (s.plays.length >= this.activeCount()) {
        this.resolveTrick();
        return;
      }
      s.turn = this.nextSeat(seat);
      SJ.UI.sync();
      if (s.turn !== 0) this.scheduleAI();
    },

    activeCount: function () {
      var s = this.state, n = 0;
      for (var i = 0; i < 4; i++) if (s.hands[i].length > 0 || s.plays.some(function (p) { return p.seat === i; })) n++;
      return n;
    },

    nextSeat: function (from) {
      var s = this.state;
      for (var i = 1; i <= 4; i++) {
        var p = (from + i) % 4;
        if (s.hands[p].length > 0) return p;
        if (p === s.trickLeader) break;
      }
      return s.trickLeader;
    },

    resolveTrick: function () {
      var s = this.state;
      var winner = R.trickWinner(s.plays);
      var pts = 0, i;
      for (i = 0; i < s.plays.length; i++) pts += R.cardsPoints(s.plays[i].cards);
      var winTeam = winner.seat % 2;
      s.points[winTeam] += pts;
      s.lastTrickWinner = winner.seat;
      s.plays = [];
      s.lead = null;
      s.trickLeader = -1;
      this.g.sfx.play('click', { volume: 0.14, pitch: 0.7 });

      // 全部出完 → 结算本局
      var remain = 0;
      for (i = 0; i < 4; i++) remain += s.hands[i].length;
      if (remain === 0) { this.endRound(); return; }

      s.turn = winner.seat;
      SJ.UI.sync();
      SJ.UI.toast(this.name(winner.seat) + ' 赢得这一墩（+' + pts + ' 分）');
      if (s.turn !== 0) this.scheduleAI();
      else SJ.UI.toast('轮到你出牌');
    },

    endRound: function () {
      var s = this.state;
      s.phase = 'roundEnd';
      // 底牌分 ×2 归最后一墩赢家
      var bottomPts = R.cardsPoints(s.bottom) * 2;
      var winTeam = (s.lastTrickWinner || 0) % 2;
      s.points[winTeam] += bottomPts;
      var defTeam = 1 - s.dealerTeam;
      var defPoints = s.points[defTeam];
      var gain = R.levelGain(defPoints);
      var startLevel = s.level;
      var matchWin = false;
      var lines = [];

      lines.push('最后一墩由 ' + this.name(s.lastTrickWinner || 0) + ' 赢得，底牌 ' + R.cardsPoints(s.bottom) + ' 分 ×2 归 '
        + (winTeam === 0 ? '我方' : '对方'));
      lines.push('本局得分：我方 ' + s.points[0] + ' 分 · 对方 ' + s.points[1] + ' 分（防守方需 80 分换庄）');
      lines.push('');

      if (gain.dealerKeeps) {
        if (startLevel >= 14) {
          matchWin = true;
          lines.push('防守方只得 ' + defPoints + ' 分，' + (s.dealerTeam === 0 ? '我方' : '对方') + '成功守庄打 A，比赛结束！');
        } else {
          var after = Math.min(14, startLevel + gain.gain);
          s.levels[s.dealerTeam] = after;
          lines.push((s.dealerTeam === 0 ? '我方' : '对方') + '守住庄家，升到 ' + lvlText(after) + ' 级。');
        }
      } else {
        var after2 = Math.min(14, s.levels[defTeam] + gain.gain);
        s.levels[defTeam] = after2;
        s.dealerTeam = defTeam;
        lines.push('防守方得 ' + defPoints + ' 分，' + (defTeam === 0 ? '我方' : '对方') + '接过庄家，升到 ' + lvlText(after2) + ' 级。');
      }

      // 新庄家：换庄时由获得底牌分一方的庄位坐庄
      if (!gain.dealerKeeps) {
        var lt = s.lastTrickWinner || 0;
        s.dealer = (lt % 2 === defTeam) ? lt : (lt + 2) % 4;
      }
      s.dealerTeam = s.dealer % 2;

      s.result = { defPoints: defPoints, gain: gain.gain, dealerKeeps: gain.dealerKeeps, matchWin: matchWin };

      this.g.sfx.play(matchWin ? 'win' : 'powerup', { volume: 0.4 });

      if (matchWin) {
        lines.push('');
        lines.push((s.dealerTeam === 0 ? '我方' : '对方') + ' 打 A 守庄成功，赢得本场比赛！');
        s.phase = 'matchEnd';
      }

      var self = this;
      var roomName = this.currentRoom ? this.currentRoom.name : '';
      if (roomName) {
        lines.push('');
        lines.push('房间：' + roomName + '（从 ' + this.currentRoom.startLevel + ' 级打起）');
      }
      var actions;
      if (matchWin) {
        actions = [{
          label: '返回大厅',
          onTap: function () { self.showLobby(); }
        }];
      } else {
        actions = [{
          label: '继续下一局',
          onTap: function () { self.startRound(); }
        }, {
          label: '返回大厅',
          fill: 0x12333c,
          color: 0xeaf5ef,
          onTap: function () { self.showLobby(); }
        }];
      }
      SJ.UI.setOverlay({
        title: matchWin ? '比赛结束' : ('第 ' + s.round + ' 局结束'),
        lines: lines,
        size: 16,
        actions: actions
      });
      SJ.UI.sync();
    },

    /* ---------- 托管 ---------- */

    trusteeToggle: function (on) {
      if (NET.inRoom()) {
        NET.send({ t: 'trustee', on: !!on });
        SJ.UI.toast(on ? '已开启托管，电脑将代你操作' : '已取消托管');
      } else {
        SJ.UI.toast('单机模式无需托管');
      }
    },

    /* ---------- 提示 ---------- */

    humanHint: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      var hand = s.hands[0];
      var moves;
      if (!s.lead) moves = R.generateLeads(hand, s.level, s.trumpSuit);
      else moves = R.generateFollows(hand, s.lead, s.level, s.trumpSuit);
      if (!moves.length) { SJ.UI.toast('没有可出的组合'); return; }
      moves.sort(function (a, b) {
        return (a.combo ? a.combo.key : 0) - (b.combo ? b.combo.key : 0);
      });
      var same = s.hintMoves && s.hintMoves.length === moves.length;
      s.hintIndex = same ? (s.hintIndex + 1) % moves.length : 0;
      s.hintMoves = moves;
      var m = moves[s.hintIndex];
      s.selected = {};
      for (var i = 0; i < m.cards.length; i++) s.selected[m.cards[i].id] = true;
      SJ.UI.syncHandSelection();
      SJ.UI.toast('提示：' + R.typeName(m.combo) + '（再按可换）');
      SJ.UI.sync();
    },

    /* ---------- AI ---------- */

    scheduleAI: function () {
      if (this.aiScheduled) return;
      var s = this.state;
      if (s.phase !== 'playing' || s.turn === 0) return;
      this.aiScheduled = true;
      var self = this;
      var gen = this.generation;
      this.g.after(NET.inRoom() ? 0.9 : 0.7, function () {
        self.aiScheduled = false;
        if (gen !== self.generation) return;
        if (self.state.phase !== 'playing' || self.state.turn === 0) return;
        self.aiTurn();
      });
    },

    aiTurn: function () {
      var s = this.state;
      var seat = s.turn;
      var move = SJ.AI.choose(s, seat);
      if (!move || !move.cards || !move.cards.length) return;
      var chk = this.validatePlay(seat, move.cards);
      if (!chk.ok) {
        // AI 兜底：按规则强制跟
        var fallback = this.forceFollow(seat);
        if (fallback) this.applyPlay(seat, fallback);
        return;
      }
      this.applyPlay(seat, move.cards);
    },

    // 兜底：严格遵守跟牌规则凑 n 张
    forceFollow: function (seat) {
      var s = this.state;
      var n = s.lead.combo.len;
      var suitCards = s.hands[seat].filter(function (c) {
        return R.effSuit(c, s.level, s.trumpSuit) === s.lead.combo.suit;
      });
      if (suitCards.length >= n) return suitCards.slice(0, n);
      var rest = s.hands[seat].filter(function (c) {
        return R.effSuit(c, s.level, s.trumpSuit) !== s.lead.combo.suit;
      });
      return suitCards.concat(rest.slice(0, n - suitCards.length));
    },

    /* ---------- 规则说明 ---------- */

    showRules: function () {
      SJ.UI.setOverlay({
        title: '升级（拖拉机）规则',
        size: 14,
        lines: [
          '【基本】',
          '双副牌 108 张，4 人两队（1、3 号位一队）',
          '每人 25 张，庄家多拿 8 张底牌再扣回 8 张',
          '',
          '【亮主】',
          '持有级牌（如打 2 时的 2）可亮主定主花色',
          '先亮者坐庄；无人亮主则无主打，首局 1 号位坐庄',
          '',
          '【主牌】',
          '大王 > 小王 > 级牌 > 主牌 A > K … > 2',
          '边花级牌也算主牌；主牌可以“杀”边花',
          '',
          '【牌型】',
          '单张、对子、拖拉机（相邻连对）、甩牌（同花色组合）',
          '甩牌为简化版：同花色任意组合即可领出',
          '',
          '【跟牌】',
          '每墩四家都必须出齐相同张数，没有“不要”',
          '领出花色有牌必须跟；跟不全须先出完该花色',
          '无该花色时可用主牌杀或垫牌；混合垫牌不能赢',
          '',
          '【计分】',
          '5 = 5 分、10 = 10 分、K = 10 分，全副 200 分',
          '底牌分 ×2 归最后一墩赢家',
          '防守方得 80 分换庄：不足 40 庄家升 3 级，',
          '不足 80 升 1 级；80 起防守方每 40 分多升 1 级',
          '',
          '【胜负】',
          '庄家打 A 时守住（防守方不足 80 分）即获胜'
        ],
        actions: [{ label: '知道了', onTap: function () { SJ.UI.clearOverlay(); } }]
      });
    }
  };

  function lvlText(v) { return v >= 14 ? 'A' : String(v); }

  /* ---------- 联机（好友房） ---------- */
  var NET = {
    ws: null,
    roomId: null,
    seat: -1,
    host: 0,

    connect: function (onReady) {
      var self = this;
      if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) {
        if (onReady) onReady();
        return;
      }
      var proto = location.protocol === 'https:' ? 'wss' : 'ws';
      var base = location.pathname.replace(/\/[^/]*$/, '/');
      try {
        this.ws = new WebSocket(proto + '://' + location.host + base + 'ws');
      } catch (e) {
        SJ.UI.toast('联机服务不可用');
        return;
      }
      var pending = onReady || null;
      this.ws.onopen = function () {
        if (pending) pending();
      };
      this.ws.onmessage = function (e) {
        var m;
        try { m = JSON.parse(e.data); } catch (err) { return; }
        self.route(m);
      };
      this.ws.onclose = function () {
        self.ws = null;
        self.roomId = null;
        self.seat = -1;
        var p = App.state && App.state.phase;
        if (p === 'onlineLobby' || p === 'waiting' || p === 'declare' || p === 'bury' || p === 'playing' || p === 'roundEnd' || p === 'matchEnd') {
          SJ.UI.toast('与服务器断开连接');
          App.showOnlineLobby();
        }
      };
    },

    send: function (msg) {
      if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
    },

    inRoom: function () { return !!this.roomId; },

    nick: function () {
      var n = null;
      try { n = localStorage.getItem('sj_nick'); } catch (e) { /* 隐私模式 */ }
      if (!n) {
        n = '玩家' + Math.floor(1000 + Math.random() * 9000);
        try { localStorage.setItem('sj_nick', n); } catch (e) { /* ignore */ }
      }
      return n;
    },

    changeNick: function () {
      var input = null;
      try { input = window.prompt('请输入昵称（最多 6 个字）', this.nick()); } catch (e) { return; }
      if (!input) return;
      input = input.trim().slice(0, 6);
      if (!input) return;
      try { localStorage.setItem('sj_nick', input); } catch (e) { /* ignore */ }
      SJ.UI.toast('昵称已改为「' + input + '」，进入房间后生效');
    },

    leaveRoom: function (silent) {
      if (this.inRoom()) this.send({ t: 'leave' });
      this.roomId = null;
      this.seat = -1;
    },

    joinRoom: function (id) {
      this.send({ t: 'join', room: id, name: this.nick() });
    },

    route: function (m) {
      switch (m.t) {
        case 'rooms':
          if (App.state.phase === 'onlineLobby') App.renderOnlineLobby(m.list);
          break;
        case 'joined':
          this.roomId = m.room;
          this.seat = m.seat;
          try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
          break;
        case 'room':
          if (!this.inRoom() || m.id !== this.roomId) break;
          this.host = m.host;
          // 等待界面才重绘座位；对局进行中不覆盖牌桌（重连后由 snap 恢复）
          if (m.state === 'wait' && (App.state.phase === 'onlineLobby' || App.state.phase === 'waiting')) {
            App.renderWaiting(m);
          }
          break;
        case 'snap':
          if (!this.inRoom()) break;
          App.applySnap(m);
          break;
        case 'toast':
          SJ.UI.toast(m.msg);
          break;
      }
    }
  };

  App.showOnlineLobby = function () {
    var self = this;
    this.currentRoom = null;
    this.generation++;
    this.aiScheduled = false;
    this.state = this.freshState();
    this.state.phase = 'onlineLobby';
    SJ.UI.sync();
    this.setOverlaySafely({
      title: '好友房 · 联机大厅',
      size: 15,
      lines: ['正在连接服务器…'],
      actions: [{ label: '返回大厅', onTap: function () { self.showLobby(); } }]
    });
    NET.connect(function () {
      NET.send({ t: 'list' });
      var room = null;
      try { room = new URLSearchParams(location.search).get('room'); } catch (e) { /* ignore */ }
      if (room) NET.joinRoom(room);
    });
  };

  App.renderOnlineLobby = function (list) {
    var self = this;
    if (NET.inRoom() || this.state.phase !== 'onlineLobby') return;
    var lines = [];
    var actions = [];
    var shown = list.slice(0, 6);
    if (!shown.length) {
      lines.push('暂无房间，创建一个邀请好友加入吧');
    } else {
      lines.push('点击房间即可加入（也可以把链接发给好友）：');
      lines.push('');
      for (var i = 0; i < shown.length; i++) {
        var r = shown[i];
        (function (roomId) {
          actions.push({
            label: '加入 ' + roomId + '（' + r.filled + '/4）',
            w: 220,
            fill: 0x12333c,
            color: 0xeaf5ef,
            onTap: function () { NET.joinRoom(roomId); }
          });
        })(r.id);
      }
    }
    actions.push({ label: '刷新列表', w: 130, fill: 0x12333c, color: 0xeaf5ef, onTap: function () { NET.send({ t: 'list' }); } });
    actions.push({ label: '创建房间', w: 140, onTap: function () { NET.send({ t: 'create', name: NET.nick() }); } });
    actions.push({ label: '改昵称', w: 110, fill: 0x12333c, color: 0xeaf5ef, onTap: function () { NET.changeNick(); } });
    actions.push({ label: '返回大厅', w: 120, fill: 0x12333c, color: 0xeaf5ef, onTap: function () { self.showLobby(); } });
    this.setOverlaySafely({
      title: '好友房 · 联机大厅',
      size: 15,
      lines: lines,
      actions: actions
    });
  };

  App.renderWaiting = function (m) {
    var self = this;
    if (!NET.inRoom() || m.id !== NET.roomId) return;
    this.currentRoom = null;
    this.generation++;
    this.aiScheduled = false;
    this.state = this.freshState();
    this.state.phase = 'waiting';
    SJ.UI.sync();

    var isHost = NET.seat === m.host;
    var lines = [
      '房号 ' + m.id + ' · 双副牌升级',
      '把邀请链接发给好友，好友打开即可入座：',
      location.origin + location.pathname + '?room=' + m.id,
      ''
    ];
    for (var i = 0; i < m.seats.length; i++) {
      var s = m.seats[i];
      var label = s.name ? (s.name + (s.isBot ? '（电脑）' : (s.online ? '' : '（离线）')) + (i === m.host ? '（房主）' : '')) : '（空位）';
      lines.push((i + 1) + '号位：' + (i === NET.seat ? '你 · ' : '') + label);
    }
    if (m.state !== 'wait') lines.push('', '对局进行中，你将在下一局加入。');

    var actions = [{
      label: '邀请好友',
      w: 130,
      onTap: function () {
        var link = location.origin + location.pathname + '?room=' + m.id;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(link).then(function () {
            SJ.UI.toast('邀请链接已复制，快发给好友吧');
          }, function () { SJ.UI.toast(link); });
        } else {
          SJ.UI.toast(link);
        }
      }
    }];
    if (isHost) {
      actions.push({
        label: '添加电脑',
        w: 130,
        fill: 0x12333c,
        color: 0xeaf5ef,
        onTap: function () { NET.send({ t: 'addBot' }); }
      });
      actions.push({
        label: m.state === 'wait' ? '开始游戏' : '重新开始',
        w: 130,
        onTap: function () { NET.send({ t: 'start' }); }
      });
    }
    actions.push({
      label: '退出房间',
      w: 120,
      fill: 0x12333c,
      color: 0xeaf5ef,
      onTap: function () { NET.leaveRoom(); self.showOnlineLobby(); }
    });

    this.setOverlaySafely({
      title: '好友房等待中',
      size: 14,
      lines: lines,
      actions: actions
    });
  };

  App.applySnap = function (m) {
    var self = this;
    this.currentRoom = null;
    var s = this.freshState();
    s.round = m.round;
    s.levels = m.levels;
    s.dealerTeam = m.dealerTeam;
    s.level = m.level;
    s.turn = m.turn;
    s.dealer = m.dealer;
    s.trumpSuit = m.trumpSuit || '';
    s.points = m.points;
    s.lastTrickWinner = m.lastTrickWinner;
    s.hands[0] = (m.hand || []).slice();
    R.sortHand(s.hands[0], m.level, s.trumpSuit);
    for (var i = 1; i < 4; i++) {
      s.hands[i] = new Array(m.counts ? m.counts[i] : 0);
    }
    s.bottom = (m.seat === m.dealer && m.bottom) ? m.bottom : [];
    s.buried = m.buried;
    s.lead = m.lead ? { player: m.lead.player, combo: m.lead.combo, cards: m.lead.cards.slice() } : null;
    s.trickLeader = m.lead ? m.lead.player : -1;
    s.plays = (m.plays || []).slice();
    s.declareTurn = m.declareTurn;
    s.declarePassCount = m.declarePassCount;
    s.trustee = m.trustee || null;
    s.result = m.result;
    s.phase = m.phase;
    this.state = s;
    this.generation++;
    this.aiScheduled = false;
    SJ.UI.updateNames(m.names);
    SJ.UI.sync();

    if (s.phase === 'declare') {
      if (s.declareTurn === 0) {
        var suits = this.myDeclareSuits();
        if (suits.length) this.showDeclareOverlay(suits);
      } else {
        SJ.UI.clearOverlay();
      }
    } else if (s.phase === 'bury') {
      SJ.UI.clearOverlay();
    } else if (s.phase === 'playing') {
      SJ.UI.clearOverlay();
    } else if (s.phase === 'roundEnd' || s.phase === 'matchEnd') {
      var isHost = NET.seat === NET.host;
      var resultLines = (m.result && m.result.lines ? m.result.lines : []).slice();
      var acts;
      if (s.phase === 'matchEnd') {
        acts = [];
        if (isHost) {
          acts.push({ label: '再来一场', w: 150, onTap: function () { NET.send({ t: 'restart' }); } });
        }
        acts.push({
          label: '返回好友房',
          w: 150,
          fill: 0x12333c,
          color: 0xeaf5ef,
          onTap: function () { NET.leaveRoom(); self.showOnlineLobby(); }
        });
      } else {
        acts = [];
        if (isHost) {
          acts.push({ label: '继续下一局', w: 150, onTap: function () { NET.send({ t: 'next' }); } });
        } else {
          resultLines.push('');
          resultLines.push('等待房主开始下一局…');
        }
        acts.push({
          label: '返回好友房',
          w: 150,
          fill: 0x12333c,
          color: 0xeaf5ef,
          onTap: function () { NET.leaveRoom(); self.showOnlineLobby(); }
        });
      }
      this.setOverlaySafely({
        title: s.phase === 'matchEnd' ? '比赛结束' : ('第 ' + s.round + ' 局结束'),
        size: 16,
        lines: resultLines,
        actions: acts
      });
    }
  };

  App.setOverlaySafely = function (spec) {
    SJ.UI.setOverlay(spec);
    SJ.UI.sync();
  };

  App.NET = NET;
  App.ROOMS = ROOMS;

  SJ.App = App;
})(typeof globalThis !== 'undefined' ? globalThis : this);
