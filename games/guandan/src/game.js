/* 游戏流程：发牌、进贡、出牌、接风、升级与比赛结束 */
(function (root) {
  'use strict';

  var GD = root.GD || (root.GD = {});
  var R = GD.Rules;

  var NAMES = ['你', '小虎', '阿珍', '老周'];
  root.GD.NAMES = NAMES.slice();

  var ROOMS = {
    rookie: { id: 'rookie', name: '新手场', desc: '节奏轻松，适合熟悉规则', startLevel: 2, difficulty: 0, stars: 1, accent: 0x3fa060 },
    pro: { id: 'pro', name: '进阶场', desc: '标准打法，攻守均衡', startLevel: 6, difficulty: 1, stars: 2, accent: 0x5aa9ff },
    master: { id: 'master', name: '大师场', desc: 'AI 更强，炸弹更果断', startLevel: 10, difficulty: 2, stars: 3, accent: 0xd9b45f },
    friends: { id: 'friends', name: '好友房', desc: '联机对战，可邀请好友加入', startLevel: 6, difficulty: 1, stars: 0, accent: 0xef7d9d }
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
      GD.UI.init(g, this);
      this.showLobby();
    },

    freshState: function () {
      return {
        phase: 'idle',
        levels: [2, 2],
        levelTeam: 0,
        level: 2,
        round: 0,
        hands: [[], [], [], []],
        finish: [],
        lastFinish: null,
        turn: 0,
        trick: null,
        pending: [],
        selected: {},
        passFlags: [false, false, false, false],
        hintMoves: null,
        hintIndex: 0,
        result: null
      };
    },

    name: function (seat) { return root.GD.NAMES[seat]; },

    update: function (dt) {
      GD.UI.update(dt);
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
      GD.UI.clearOverlay();
      GD.UI.sync();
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
      if (GD.AI.setDifficulty) GD.AI.setDifficulty(room.difficulty);
      this.startMatch();
      GD.UI.toast('已进入' + room.name + ' · 从 ' + room.startLevel + ' 打起');
    },

    restoreLocalNames: function () {
      if (GD.UI.updateNames) GD.UI.updateNames(NAMES.slice());
      else GD.NAMES = NAMES.slice();
    },

    startMatch: function () {
      this.generation++;
      var s = this.state = this.freshState();
      if (this.currentRoom) {
        s.levels = [this.currentRoom.startLevel, this.currentRoom.startLevel];
        s.levelTeam = 0;
      }
      this.aiScheduled = false;
      GD.UI.clearOverlay();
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
      s.level = s.levels[s.levelTeam];
      s.hands = [[], [], [], []];
      var deck = R.shuffle(R.createDeck(), Math.random);
      for (i = 0; i < deck.length; i++) s.hands[i % 4].push(deck[i]);
      for (i = 0; i < 4; i++) R.sortHand(s.hands[i], s.level);
      s.finish = [];
      s.trick = null;
      s.turn = 0;
      s.pending = [];
      s.selected = {};
      s.passFlags = [false, false, false, false];
      s.hintMoves = null;
      s.hintIndex = 0;
      s.result = null;
      s.phase = 'playing';

      var starter = 0;
      var tributeLines = null;
      if (s.round > 1 && s.lastFinish) {
        var tr = this.settleTribute(s.lastFinish);
        starter = tr.starter;
        tributeLines = tr.lines;
      }

      GD.UI.clearOverlay();
      GD.UI.sync();

      if (tributeLines && tributeLines.length) {
        s.phase = 'tribute';
        var self = this;
        GD.UI.setOverlay({
          title: '进贡 · 还贡',
          lines: tributeLines,
          size: 15,
          actions: [{
            label: '开始出牌',
            onTap: function () { self.beginPlay(starter); }
          }]
        });
        GD.UI.sync();
      } else {
        this.beginPlay(starter);
      }
    },

    beginPlay: function (starter) {
      var s = this.state;
      s.phase = 'playing';
      s.turn = starter;
      s.trick = null;
      s.pending = [];
      s.passFlags = [false, false, false, false];
      s.selected = {};
      s.hintMoves = null;
      GD.UI.clearOverlay();
      GD.UI.sync();
      if (starter === 0) {
        GD.UI.toast('第 ' + s.round + ' 局 · 打 ' + lvlText(s.level) + ' · 你先出牌');
      } else {
        this.scheduleAI();
      }
    },

    // 进贡与还贡；返回先出牌的人
    settleTribute: function (lastFinish) {
      var s = this.state;
      var first = lastFinish[0], second = lastFinish[1];
      var doubleDown = (second % 2 === first % 2);
      var payers = doubleDown ? [lastFinish[2], lastFinish[3]] : [lastFinish[3]];
      var i, c;

      var bigJokers = 0;
      for (i = 0; i < payers.length; i++) {
        var h = s.hands[payers[i]];
        for (c = 0; c < h.length; c++) if (h[c].rank === 17) bigJokers++;
      }
      if (bigJokers >= 2) {
        return {
          starter: first,
          lines: [
            '抗贡成立：进贡方合计持有两张大王，本局免进贡。',
            '由上一局头游 ' + this.name(first) + ' 先出牌。'
          ]
        };
      }

      var offers = [];
      for (i = 0; i < payers.length; i++) {
        var p = payers[i];
        var list = s.hands[p].filter(function (x) { return !R.isWild(x, s.level); });
        list.sort(function (a, b) { return R.cardPower(b, s.level) - R.cardPower(a, s.level); });
        offers.push({ seat: p, card: list[0] });
      }

      var lines = [];
      var starter;
      if (doubleDown) {
        offers.sort(function (a, b) {
          var d = R.cardPower(b.card, s.level) - R.cardPower(a.card, s.level);
          if (d !== 0) return d;
          var aBefore = a.seat === ((first + 3) % 4) ? 0 : 1;
          var bBefore = b.seat === ((first + 3) % 4) ? 0 : 1;
          return aBefore - bBefore;
        });
        lines.push(this.tributeLine(offers[0], first));
        lines.push(this.tributeLine(offers[1], second));
        starter = offers[0].seat;
      } else {
        lines.push(this.tributeLine(offers[0], first));
        starter = offers[0].seat;
      }
      lines.push('由 ' + this.name(starter) + ' 先出牌。');
      return { starter: starter, lines: lines };
    },

    tributeLine: function (offer, receiver) {
      var s = this.state;
      var giver = offer.seat;
      var card = offer.card;

      // 还贡：优先 10 以下、非级牌、非逢人配的最小牌
      var backList = s.hands[receiver].filter(function (x) {
        return !R.isWild(x, s.level) && x.rank < 16 && x.rank !== s.level && x.rank <= 10;
      });
      if (!backList.length) {
        backList = s.hands[receiver].filter(function (x) {
          return !R.isWild(x, s.level) && x.rank < 16;
        });
      }
      if (!backList.length) backList = s.hands[receiver].slice();
      backList.sort(function (a, b) { return R.cardPower(a, s.level) - R.cardPower(b, s.level); });
      var back = backList[0];

      s.hands[giver] = s.hands[giver].filter(function (x) { return x.id !== card.id; });
      s.hands[receiver].push(card);
      s.hands[receiver] = s.hands[receiver].filter(function (x) { return x.id !== back.id; });
      s.hands[giver].push(back);
      R.sortHand(s.hands[giver], s.level);
      R.sortHand(s.hands[receiver], s.level);

      return this.name(giver) + ' 进贡 ' + R.cardLabel(card) + ' → ' + this.name(receiver)
        + '，' + this.name(receiver) + ' 还贡 ' + R.cardLabel(back) + '。';
    },

    /* ---------- 出牌 ---------- */

    activeSeats: function () {
      var s = this.state, out = [];
      for (var p = 0; p < 4; p++) if (s.hands[p].length > 0) out.push(p);
      return out;
    },

    nextActive: function (seat) {
      var s = this.state;
      for (var i = 1; i <= 4; i++) {
        var p = (seat + i) % 4;
        if (s.hands[p].length > 0) return p;
      }
      return seat;
    },

    nextPending: function (seat) {
      var s = this.state;
      for (var i = 1; i <= 4; i++) {
        var p = (seat + i) % 4;
        if (s.pending.indexOf(p) >= 0) return p;
      }
      return seat;
    },

    toggleCard: function (card) {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      if (s.selected[card.id]) delete s.selected[card.id];
      else s.selected[card.id] = true;
      s.hintMoves = null;
      this.g.sfx.play('click', { volume: 0.16, pitch: 1.7 });
      GD.UI.syncHandSelection();
      GD.UI.sync();
    },

    humanPlay: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      var cards = s.hands[0].filter(function (c) { return s.selected[c.id]; });
      if (!cards.length) { GD.UI.toast('请先选牌'); return; }
      if (NET.inRoom()) {
        NET.send({ t: 'play', ids: cards.map(function (c) { return c.id; }) });
        return;
      }
      var res = this.playCards(0, cards);
      if (!res.ok) { GD.UI.toast(res.msg); return; }
    },

    humanPass: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      if (!s.trick) { GD.UI.toast('你先出牌，不能不要'); return; }
      if (NET.inRoom()) {
        NET.send({ t: 'pass' });
        return;
      }
      s.selected = {};
      this.doPass(0);
    },

    trusteeToggle: function (on) {
      if (NET.inRoom()) {
        NET.send({ t: 'trustee', on: !!on });
        GD.UI.toast(on ? '已开启托管，电脑将代你出牌' : '已取消托管');
      } else {
        GD.UI.toast('单机模式无需托管');
      }
    },

    humanHint: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      var hand = s.hands[0];
      var moves = R.generateMoves(hand, s.level);
      if (s.trick) {
        moves = moves.filter(function (m) { return R.beats(m, s.trick.combo); });
      }
      if (!moves.length) {
        s.selected = {};
        GD.UI.syncHandSelection();
        GD.UI.toast('没有能管上的牌，点“不要”');
        return;
      }
      moves.sort(function (a, b) {
        var ab = R.isBomb(a) ? 1 : 0, bb = R.isBomb(b) ? 1 : 0;
        if (ab !== bb) return ab - bb;
        return GD.AI.followScore(a, hand, s.level) - GD.AI.followScore(b, hand, s.level);
      });
      var same = s.hintMoves && s.hintMoves.length === moves.length && s.hintMoves[0].cards.length === moves[0].cards.length;
      s.hintIndex = same ? (s.hintIndex + 1) % moves.length : 0;
      s.hintMoves = moves;
      var m = moves[s.hintIndex];
      s.selected = {};
      for (var i = 0; i < m.cards.length; i++) s.selected[m.cards[i].id] = true;
      GD.UI.syncHandSelection();
      var combo = R.classify(m.cards, s.level) || m;
      GD.UI.toast('提示：' + R.typeName(combo) + '（再按可换）');
    },

    playCards: function (seat, cards) {
      var s = this.state;
      var combo = R.classify(cards, s.level);
      if (!combo) return { ok: false, msg: '这不是合法牌型' };
      if (s.trick && !R.beats(combo, s.trick.combo)) return { ok: false, msg: '管不上上家的牌' };

      var ids = {}, i;
      for (i = 0; i < cards.length; i++) {
        if (s.hands[seat].indexOf(cards[i]) < 0) return { ok: false, msg: '牌不在手中' };
        ids[cards[i].id] = 1;
      }
      s.hands[seat] = s.hands[seat].filter(function (c) { return !ids[c.id]; });
      s.trick = { player: seat, combo: combo, cards: cards.slice() };
      s.passFlags = [false, false, false, false];
      s.selected = {};
      s.hintMoves = null;
      this.g.sfx.play('coin', { volume: 0.3 });

      if (s.hands[seat].length === 0) {
        s.finish.push(seat);
        if (this.checkRoundEnd()) return { ok: true };
      }

      s.pending = this.activeSeats().filter(function (p) { return p !== seat; });
      if (s.pending.length === 0) { this.endTrick(); return { ok: true }; }
      s.turn = this.nextPending(seat);
      GD.UI.sync();
      if (s.turn !== 0) this.scheduleAI();
      return { ok: true };
    },

    doPass: function (seat) {
      var s = this.state;
      s.passFlags[seat] = true;
      s.pending = s.pending.filter(function (p) { return p !== seat; });
      s.hintMoves = null;
      this.g.sfx.play('click', { volume: 0.12, pitch: 0.75 });
      if (s.pending.length === 0) { this.endTrick(); return; }
      s.turn = this.nextPending(seat);
      GD.UI.sync();
      if (s.turn !== 0) this.scheduleAI();
      else GD.UI.toast('轮到你出牌');
    },

    endTrick: function () {
      var s = this.state;
      var last = s.trick ? s.trick.player : s.turn;
      var lead = last;
      var msg = '';
      if (s.hands[last].length === 0) {
        var partner = (last + 2) % 4;
        if (s.hands[partner].length > 0) {
          lead = partner;
          msg = this.name(last) + ' 出完，' + this.name(partner) + ' 接风';
        } else {
          lead = this.nextActive(last);
          msg = '新一轮由 ' + this.name(lead) + ' 起牌';
        }
      }
      s.trick = null;
      s.passFlags = [false, false, false, false];
      s.pending = [];
      s.turn = lead;
      GD.UI.sync();
      if (msg) GD.UI.toast(msg);
      if (lead !== 0) this.scheduleAI();
      else if (!msg) GD.UI.toast('轮到你出牌');
    },

    checkRoundEnd: function () {
      var s = this.state, i;
      if (s.finish.length === 2 && (s.finish[0] % 2 === s.finish[1] % 2)) {
        var rest = [];
        for (i = 0; i < 4; i++) if (s.finish.indexOf(i) < 0) rest.push(i);
        s.finish = s.finish.concat(rest);
        this.endRound();
        return true;
      }
      if (s.finish.length >= 3) {
        var rest2 = [];
        for (i = 0; i < 4; i++) if (s.finish.indexOf(i) < 0) rest2.push(i);
        if (rest2.length) s.finish.push(rest2[0]);
        this.endRound();
        return true;
      }
      return false;
    },

    endRound: function () {
      var s = this.state;
      s.phase = 'roundEnd';
      var first = s.finish[0], second = s.finish[1], third = s.finish[2], fourth = s.finish[3];
      var winTeam = first % 2;
      var partnerPos = (second % 2 === winTeam) ? 2 : ((third % 2 === winTeam) ? 3 : 4);
      var gain = partnerPos === 2 ? 3 : (partnerPos === 3 ? 2 : 1);
      var before = s.levels[winTeam];
      var matchWin = false;
      var note = '';

      if (before >= 14) {
        if (partnerPos <= 3) {
          matchWin = true;
          note = '打 A 成功，比赛结束！';
        } else {
          gain = 0;
          note = '打 A 时对家是末游，本局不算过 A，继续打 A。';
        }
      } else {
        var after = Math.min(14, before + gain);
        s.levels[winTeam] = after;
        note = after === 14
          ? '升到 A。下一局打 A，需头游且对家二游或三游才算过 A。'
          : '升到 ' + after + '。';
      }
      s.levelTeam = winTeam;
      s.lastFinish = s.finish.slice();
      s.result = {
        first: first, second: second, third: third, fourth: fourth,
        gain: gain, winTeam: winTeam, matchWin: matchWin
      };

      this.g.sfx.play(matchWin ? 'win' : 'powerup', { volume: 0.4 });

      var lines = [];
      lines.push('头游 ' + this.name(first) + '    二游 ' + this.name(second));
      lines.push('三游 ' + this.name(third) + '    末游 ' + this.name(fourth));
      lines.push('');
      lines.push((winTeam === 0 ? '我方' : '对方') + ' 本局升级 +' + gain + ' 级');
      lines.push(note);
      if (matchWin) {
        lines.push('');
        lines.push((winTeam === 0 ? '我方' : '对方') + ' 打过 A，赢得本场比赛！');
        s.phase = 'matchEnd';
      }

      var self = this;
      var roomName = this.currentRoom ? this.currentRoom.name : '';
      if (roomName) {
        lines.push('');
        lines.push('房间：' + roomName + '（从 ' + this.currentRoom.startLevel + ' 打起）');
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
          fill: 0x123c33,
          color: 0xeaf5ef,
          onTap: function () { self.showLobby(); }
        }];
      }
      GD.UI.setOverlay({
        title: matchWin ? '比赛结束' : ('第 ' + s.round + ' 局结束'),
        lines: lines,
        size: 16,
        actions: actions
      });
      GD.UI.sync();
    },

    /* ---------- AI ---------- */

    scheduleAI: function () {
      if (this.aiScheduled) return;
      var s = this.state;
      if (s.phase !== 'playing' || s.turn === 0) return;
      this.aiScheduled = true;
      var self = this;
      var gen = this.generation;
      this.g.after(0.7, function () {
        self.aiScheduled = false;
        if (gen !== self.generation) return;
        if (self.state.phase !== 'playing' || self.state.turn === 0) return;
        self.aiTurn();
      });
    },

    aiTurn: function () {
      var s = this.state;
      var seat = s.turn;
      var move = GD.AI.choose(s, seat);
      if (!move) { this.doPass(seat); return; }
      var res = this.playCards(seat, move.cards);
      if (!res.ok) this.doPass(seat);
    },

    /* ---------- 规则说明 ---------- */

    showRules: function () {
      var self = this;
      GD.UI.setOverlay({
        title: '掼蛋规则',
        size: 14,
        lines: [
          '【牌型】',
          '单张、对子、三张、三带二',
          '顺子（5张）、三连对（3对）、钢板（2个三张）',
          '炸弹4张及以上、同花顺、四大天王',
          '',
          '【大小】',
          '大王 > 小王 > 级牌 > A > K > Q > J > 10 … > 2',
          '普通牌需同牌型、同张数才能比大小',
          '炸弹可压任意普通牌型：4张 < 5张 < 同花顺 < 6张 …',
          '天王炸最大',
          '',
          '【级牌 · 逢人配】',
          '本局打几，该点数就是级牌',
          '红桃级牌是逢人配，可代替除大小王外的任意牌',
          '逢人配单出时只是一张级牌',
          '',
          '【出牌】',
          '三家都不要时，最后出牌者重新起牌',
          '出完者若无人能压，由对家接风',
          '',
          '【升级 · 过 A】',
          '头游+对家二游升3级、三游升2级、末游升1级',
          '打A需头游且对家二游或三游，先过A的一方获胜',
          '',
          '【进贡】',
          '末游向头游进贡最大牌（逢人配除外）',
          '头游还贡一张10以下的牌',
          '双下时三游、末游各进一张，大贡给头游',
          '进贡方合计两张大王可抗贡'
        ],
        actions: [{ label: '知道了', onTap: function () { GD.UI.clearOverlay(); } }]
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
    arenaName: '',
    startLevel: 2,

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
        GD.UI.toast('联机服务不可用');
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
        if (p === 'onlineLobby' || p === 'waiting' || p === 'playing' || p === 'tribute' || p === 'roundEnd' || p === 'matchEnd') {
          GD.UI.toast('与服务器断开连接');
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
      try { n = localStorage.getItem('gd_nick'); } catch (e) { /* 隐私模式 */ }
      if (!n) {
        n = '玩家' + Math.floor(1000 + Math.random() * 9000);
        try { localStorage.setItem('gd_nick', n); } catch (e) { /* ignore */ }
      }
      return n;
    },

    changeNick: function () {
      var input = null;
      try { input = window.prompt('请输入昵称（最多 6 个字）', this.nick()); } catch (e) { return; }
      if (!input) return;
      input = input.trim().slice(0, 6);
      if (!input) return;
      try { localStorage.setItem('gd_nick', input); } catch (e) { /* ignore */ }
      GD.UI.toast('昵称已改为「' + input + '」，进入房间后生效');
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
          this.arenaName = m.arenaName;
          this.startLevel = m.startLevel;
          // 等待界面才重绘座位；对局进行中不覆盖牌桌（重连后由 snap 恢复）
          if (m.state === 'wait' && App.state.phase === 'onlineLobby') {
            App.renderWaiting(m);
          } else if (m.state === 'wait' && App.state.phase === 'waiting') {
            App.renderWaiting(m);
          }
          break;
        case 'snap':
          if (!this.inRoom()) break;
          App.applySnap(m);
          break;
        case 'toast':
          GD.UI.toast(m.msg);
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
    GD.UI.sync();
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
            label: '加入 ' + roomId + ' · ' + r.arenaName + '（' + r.filled + '/4）',
            w: 280,
            fill: 0x123c33,
            color: 0xeaf5ef,
            onTap: function () { NET.joinRoom(roomId); }
          });
        })(r.id);
      }
    }
    actions.push({ label: '刷新列表', w: 130, fill: 0x123c33, color: 0xeaf5ef, onTap: function () { NET.send({ t: 'list' }); } });
    actions.push({ label: '创建房间', w: 140, onTap: function () { NET.send({ t: 'create', name: NET.nick(), arena: 'pro' }); } });
    actions.push({ label: '改昵称', w: 110, fill: 0x123c33, color: 0xeaf5ef, onTap: function () { NET.changeNick(); } });
    actions.push({ label: '返回大厅', w: 120, fill: 0x123c33, color: 0xeaf5ef, onTap: function () { self.showLobby(); } });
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
    GD.UI.sync();

    var isHost = NET.seat === m.host;
    var lines = [
      '房号 ' + m.id + ' · ' + m.arenaName + '（从 ' + m.startLevel + ' 级打起）',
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
            GD.UI.toast('邀请链接已复制，快发给好友吧');
          }, function () { GD.UI.toast(link); });
        } else {
          GD.UI.toast(link);
        }
      }
    }];
    if (isHost) {
      actions.push({
        label: '添加电脑',
        w: 130,
        fill: 0x123c33,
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
      fill: 0x123c33,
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
    s.levelTeam = 0;
    s.level = m.level;
    s.turn = m.turn;
    s.hands[0] = (m.hand || []).slice();
    R.sortHand(s.hands[0], m.level);
    for (var i = 1; i < 4; i++) {
      s.hands[i] = new Array(m.counts ? m.counts[i] : 0);
    }
    s.trick = m.trick ? { player: m.trick.player, combo: m.trick.combo, cards: m.trick.cards.slice() } : null;
    s.passFlags = m.passFlags;
    s.finish = (m.finish || []).slice();
    s.trustee = m.trustee || null;
    s.result = m.result;
    s.phase = m.phase === 'dealing' ? 'playing' : m.phase;
    this.state = s;
    this.generation++;
    this.aiScheduled = false;
    GD.UI.updateNames(m.names);
    GD.UI.sync();

    if (s.phase === 'tribute') {
      var lines = (m.tributeLines || []).slice();
      lines.push('');
      lines.push('即将自动开始出牌…');
      this.setOverlaySafely({ title: '进贡 · 还贡', size: 15, lines: lines });
    } else if (s.phase === 'playing') {
      GD.UI.clearOverlay();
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
          fill: 0x123c33,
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
          fill: 0x123c33,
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
    GD.UI.setOverlay(spec);
    GD.UI.sync();
  };

  App.NET = NET;

  App.ROOMS = ROOMS;

  GD.App = App;
})(typeof globalThis !== 'undefined' ? globalThis : this);
