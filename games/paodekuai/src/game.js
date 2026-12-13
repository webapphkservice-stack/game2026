/* 游戏流程：发牌、梅花3先出、跟牌/过牌、名次与累计积分 */
(function (root) {
  'use strict';

  var PK = root.PK || (root.PK = {});
  var R = PK.Rules;

  var NAMES = ['你', '小虎', '阿珍', '老周'];
  root.PK.NAMES = NAMES.slice();

  var ROOMS = {
    rookie: { id: 'rookie', name: '新手场', desc: '节奏轻松，适合熟悉规则', difficulty: 0, stars: 1, accent: 0x3fa060 },
    pro: { id: 'pro', name: '进阶场', desc: '标准打法，攻守均衡', difficulty: 1, stars: 2, accent: 0x5aa9ff },
    master: { id: 'master', name: '大师场', desc: 'AI 更强，更会卡牌控场', difficulty: 2, stars: 3, accent: 0xd9b45f },
    friends: { id: 'friends', name: '好友房', desc: '联机对战，可邀请好友加入', difficulty: 1, stars: 0, accent: 0xef7d9d }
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
      PK.UI.init(g, this);
      this.showLobby();
    },

    freshState: function () {
      return {
        phase: 'idle',
        round: 0,
        hands: [[], [], [], []],
        turn: 0,
        lead: null,
        plays: [],
        passes: 0,
        needPass: 0,
        firstLeadPending: false,
        finished: [],
        scores: [0, 0, 0, 0],
        selected: {},
        hintMoves: null,
        hintIndex: 0,
        trustee: null,
        result: null
      };
    },

    name: function (seat) { return root.PK.NAMES[seat]; },

    update: function (dt) {
      PK.UI.update(dt);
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
      PK.UI.clearOverlay();
      PK.UI.sync();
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
      if (PK.AI.setDifficulty) PK.AI.setDifficulty(room.difficulty);
      this.startMatch();
      PK.UI.toast('已进入' + room.name);
    },

    restoreLocalNames: function () {
      if (PK.UI.updateNames) PK.UI.updateNames(NAMES.slice());
      else PK.NAMES = NAMES.slice();
    },

    startMatch: function () {
      this.generation++;
      var s = this.state = this.freshState();
      this.aiScheduled = false;
      PK.UI.clearOverlay();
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
      s.hands = [[], [], [], []];
      var deck = R.shuffle(R.createDeck(), Math.random);
      for (i = 0; i < 52; i++) s.hands[i % 4].push(deck[i]);
      for (i = 0; i < 4; i++) R.sortHand(s.hands[i]);
      s.turn = 0;
      s.lead = null;
      s.plays = [];
      s.passes = 0;
      s.needPass = 0;
      s.finished = [];
      s.selected = {};
      s.hintMoves = null;
      s.hintIndex = 0;
      s.result = null;
      s.phase = 'playing';
      // 持梅花3 者先出，且首出必须包含梅花3
      var first = R.findClub3Seat(s.hands);
      s.turn = first >= 0 ? first : 0;
      s.firstLeadPending = true;

      PK.UI.clearOverlay();
      PK.UI.sync();
      PK.UI.toast('第 ' + s.round + ' 局 · ' + (first === 0 ? '你' : this.name(first)) + ' 持梅花3 先出');
      if (s.turn !== 0) this.scheduleAI();
    },

    /* ---------- 选牌与出牌 ---------- */

    toggleCard: function (card) {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      if (s.selected[card.id]) delete s.selected[card.id];
      else s.selected[card.id] = true;
      s.hintMoves = null;
      this.g.sfx.play('click', { volume: 0.16, pitch: 1.7 });
      PK.UI.syncHandSelection();
      PK.UI.sync();
    },

    humanPlay: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      var cards = s.hands[0].filter(function (c) { return s.selected[c.id]; });
      if (!cards.length) { PK.UI.toast('请先选牌'); return; }
      if (NET.inRoom()) {
        NET.send({ t: 'play', ids: cards.map(function (c) { return c.id; }) });
        return;
      }
      var res = this.validatePlay(0, cards);
      if (!res.ok) { PK.UI.toast(res.msg); return; }
      this.applyPlay(0, cards);
    },

    humanPass: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0 || !s.lead) return;
      if (NET.inRoom()) {
        NET.send({ t: 'pass' });
        return;
      }
      this.applyPass(0);
    },

    validatePlay: function (seat, cards) {
      var s = this.state;
      for (var i = 0; i < cards.length; i++) {
        if (s.hands[seat].indexOf(cards[i]) < 0) return { ok: false, msg: '牌不在手中' };
      }
      if (!s.lead) {
        var combo = R.classify(cards);
        if (!combo) return { ok: false, msg: '不是合法牌型' };
        if (s.firstLeadPending) {
          var has3 = false;
          for (i = 0; i < cards.length; i++) if (R.isClub3(cards[i])) { has3 = true; break; }
          if (!has3) return { ok: false, msg: '首出必须包含 梅花3' };
        }
        return { ok: true, combo: combo };
      }
      return R.followCheck(s.hands[seat], cards, s.lead);
    },

    applyPlay: function (seat, cards) {
      var s = this.state;
      var combo;
      if (!s.lead) {
        combo = R.classify(cards);
        s.firstLeadPending = false;
        s.lead = { player: seat, combo: combo, cards: cards.slice() };
      } else {
        combo = R.classify(cards);
        s.lead = { player: seat, combo: combo, cards: cards.slice() };
      }
      var ids = {}, i;
      for (i = 0; i < cards.length; i++) ids[cards[i].id] = 1;
      s.hands[seat] = s.hands[seat].filter(function (c) { return !ids[c.id]; });
      s.plays.push({ seat: seat, cards: cards.slice(), combo: combo });
      s.passes = 0;
      s.needPass = this.othersWithCards(seat);
      s.selected = {};
      s.hintMoves = null;
      this.g.sfx.play('coin', { volume: 0.25 });
      PK.UI.sync();

      if (s.hands[seat].length === 0) {
        this.playerFinished(seat);
        return;
      }
      if (s.needPass <= 0) {
        this.trickOver(seat);
        return;
      }
      s.turn = this.nextSeatWithCards(seat);
      PK.UI.sync();
      if (s.turn !== 0) this.scheduleAI();
    },

    applyPass: function (seat) {
      var s = this.state;
      if (!s.lead) return;
      s.passes++;
      s.needPass--;
      PK.UI.sync();
      PK.UI.toast(this.name(seat) + ' 不要');
      if (s.needPass <= 0) {
        var winner = s.lead.player;
        this.trickOver(winner);
        return;
      }
      s.turn = this.nextSeatWithCards(seat);
      PK.UI.sync();
      if (s.turn !== 0) this.scheduleAI();
    },

    othersWithCards: function (seat) {
      var s = this.state, n = 0;
      for (var i = 0; i < 4; i++) {
        if (i !== seat && s.hands[i].length > 0) n++;
      }
      return n;
    },

    nextSeatWithCards: function (from) {
      var s = this.state;
      for (var i = 1; i <= 4; i++) {
        var p = (from + i) % 4;
        if (s.hands[p].length > 0) return p;
      }
      return from;
    },

    trickOver: function (winner) {
      var s = this.state;
      var hasCards = s.hands[winner].length > 0;
      var next = hasCards ? winner : this.nextSeatWithCards(winner);
      s.lead = null;
      s.plays = [];
      s.passes = 0;
      s.needPass = 0;
      s.turn = next;
      this.g.sfx.play('click', { volume: 0.14, pitch: 0.7 });
      PK.UI.sync();
      PK.UI.toast(hasCards
        ? this.name(winner) + ' 赢得这一墩，自由出牌'
        : this.name(winner) + ' 已出完，' + this.name(next) + ' 自由出牌');
      if (next !== 0) this.scheduleAI();
    },

    playerFinished: function (seat) {
      var s = this.state;
      s.finished.push(seat);
      this.g.sfx.play('powerup', { volume: 0.3 });
      PK.UI.sync();
      PK.UI.toast(this.name(seat) + ' 第 ' + s.finished.length + ' 名出完！');

      var remain = 0, lastSeat = -1, i;
      for (i = 0; i < 4; i++) {
        if (s.hands[i].length > 0) { remain++; lastSeat = i; }
      }
      if (remain <= 1) {
        if (lastSeat >= 0) s.finished.push(lastSeat);
        this.endRound();
        return;
      }
      // 保留当前牌墩：其他玩家仍需跟牌或过牌，出完者不再行动
      s.turn = this.nextSeatWithCards(seat);
      if (s.turn !== 0) this.scheduleAI();
      else PK.UI.sync();
    },

    endRound: function () {
      var s = this.state;
      s.phase = 'roundEnd';
      var base = [3, 1, -1, -3];
      var roundScores = [0, 0, 0, 0];
      var lines = ['本局名次与得分：'];
      for (var i = 0; i < s.finished.length; i++) {
        var seat = s.finished[i];
        var sc = base[i] !== undefined ? base[i] : -3;
        roundScores[seat] = sc;
        s.scores[seat] += sc;
        lines.push('第 ' + (i + 1) + ' 名 ' + (seat === 0 ? '你' : this.name(seat)) + '（' + (sc >= 0 ? '+' : '') + sc + '）');
      }
      lines.push('');
      var parts = [];
      for (i = 0; i < 4; i++) parts.push((i === 0 ? '你' : this.name(i)) + ' ' + (s.scores[i] >= 0 ? '+' : '') + s.scores[i]);
      lines.push('累计积分：' + parts.join(' · '));
      s.result = { roundScores: roundScores, lines: lines };

      this.g.sfx.play('win', { volume: 0.4 });

      var self = this;
      var isHost = !NET.inRoom() || NET.seat === NET.host;
      var actions = [];
      if (isHost) {
        actions.push({
          label: '再来一局',
          onTap: function () {
            if (NET.inRoom()) NET.send({ t: 'next' });
            else self.startRound();
          }
        });
      } else {
        lines.push('');
        lines.push('等待房主开始下一局…');
      }
      actions.push({
        label: NET.inRoom() ? '返回好友房' : '返回大厅',
        fill: 0x12333c,
        color: 0xeaf5ef,
        onTap: function () {
          if (NET.inRoom()) { NET.leaveRoom(); self.showOnlineLobby(); }
          else self.showLobby();
        }
      });
      PK.UI.setOverlay({
        title: '第 ' + s.round + ' 局结束',
        lines: lines,
        size: 16,
        actions: actions
      });
      PK.UI.sync();
    },

    /* ---------- 托管 ---------- */

    trusteeToggle: function (on) {
      if (NET.inRoom()) {
        NET.send({ t: 'trustee', on: !!on });
        PK.UI.toast(on ? '已开启托管，电脑将代你操作' : '已取消托管');
      } else {
        PK.UI.toast('单机模式无需托管');
      }
    },

    /* ---------- 提示 ---------- */

    humanHint: function () {
      var s = this.state;
      if (s.phase !== 'playing' || s.turn !== 0) return;
      var hand = s.hands[0];
      var moves;
      if (!s.lead) {
        moves = R.generateLeads(hand);
        if (s.firstLeadPending) {
          var filtered = [];
          for (var i = 0; i < moves.length; i++) {
            var ok = false;
            for (var j = 0; j < moves[i].cards.length; j++) {
              if (R.isClub3(moves[i].cards[j])) { ok = true; break; }
            }
            if (ok) filtered.push(moves[i]);
          }
          moves = filtered;
        }
      } else {
        moves = R.generateFollows(hand, s.lead);
      }
      if (!moves.length) { PK.UI.toast(s.lead ? '没有能压过的牌，可以过牌' : '没有可出的组合'); return; }
      moves.sort(function (a, b) {
        return (a.combo ? a.combo.key : 0) - (b.combo ? b.combo.key : 0);
      });
      var same = s.hintMoves && s.hintMoves.length === moves.length;
      s.hintIndex = same ? (s.hintIndex + 1) % moves.length : 0;
      s.hintMoves = moves;
      var m = moves[s.hintIndex];
      s.selected = {};
      for (i = 0; i < m.cards.length; i++) s.selected[m.cards[i].id] = true;
      PK.UI.syncHandSelection();
      PK.UI.toast('提示：' + R.typeName(m.combo) + '（再按可换）');
      PK.UI.sync();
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
      var move = PK.AI.choose(s, seat);
      if (move && move.cards && move.cards.length) {
        var chk = this.validatePlay(seat, move.cards);
        if (chk.ok) {
          this.applyPlay(seat, move.cards);
          return;
        }
      }
      // 出不了 / 压不过 → 过牌
      if (s.lead) this.applyPass(seat);
      else {
        // 兜底：出最小的单张（须含梅花3 的情况已由 findClub3Seat 保证）
        var hand = s.hands[seat].slice().sort(function (a, b) { return a.rank - b.rank || a.id - b.id; });
        var pick = hand.filter(function (c) { return R.isClub3(c); })[0] || hand[0];
        this.applyPlay(seat, [pick]);
      }
    },

    /* ---------- 规则说明 ---------- */

    showRules: function () {
      PK.UI.setOverlay({
        title: '跑得快规则',
        size: 14,
        lines: [
          '【基本】',
          '一副牌 52 张（无王），4 人各自为战，每人 13 张',
          '',
          '【牌型】',
          '单张、对子、三张、三带一（4 张）、三带二（5 张）',
          '顺子：≥5 张连续单张，2 不能入顺',
          '连对：≥3 组连续对子，2 不能入',
          '飞机：≥2 组连续三张，可带同数量单牌或对牌',
          '炸弹：4 张同点，压一切非炸弹，炸弹之间比点数',
          '',
          '【大小】',
          '2 最大，其次 A、K … 最小是 3',
          '',
          '【出牌】',
          '每局持梅花3 者先出，且首出必须包含梅花3',
          '之后每墩最大者自由出牌',
          '跟牌须同型同张数且更大；压不过可以“过牌”',
          '一家出牌其余全过，则该家赢得此墩并继续领出',
          '',
          '【胜负与计分】',
          '先出完者第 1 名，依次排名，最后剩牌者为末名',
          '计分：第 1 名 +3、第 2 名 +1、第 3 名 -1、末名 -3',
          '多局累计积分比高低'
        ],
        actions: [{ label: '知道了', onTap: function () { PK.UI.clearOverlay(); } }]
      });
    }
  };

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
        PK.UI.toast('联机服务不可用');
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
        if (p === 'onlineLobby' || p === 'waiting' || p === 'playing' || p === 'roundEnd') {
          PK.UI.toast('与服务器断开连接');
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
      try { n = localStorage.getItem('pk_nick'); } catch (e) { /* 隐私模式 */ }
      if (!n) {
        n = '玩家' + Math.floor(1000 + Math.random() * 9000);
        try { localStorage.setItem('pk_nick', n); } catch (e) { /* ignore */ }
      }
      return n;
    },

    changeNick: function () {
      var input = null;
      try { input = window.prompt('请输入昵称（最多 6 个字）', this.nick()); } catch (e) { return; }
      if (!input) return;
      input = input.trim().slice(0, 6);
      if (!input) return;
      try { localStorage.setItem('pk_nick', input); } catch (e) { /* ignore */ }
      PK.UI.toast('昵称已改为「' + input + '」，进入房间后生效');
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
          if (m.state === 'wait' && (App.state.phase === 'onlineLobby' || App.state.phase === 'waiting')) {
            App.renderWaiting(m);
          }
          break;
        case 'snap':
          if (!this.inRoom()) break;
          App.applySnap(m);
          break;
        case 'toast':
          PK.UI.toast(m.msg);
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
    PK.UI.sync();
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
    PK.UI.sync();

    var isHost = NET.seat === m.host;
    var lines = [
      '房号 ' + m.id + ' · 跑得快',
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
            PK.UI.toast('邀请链接已复制，快发给好友吧');
          }, function () { PK.UI.toast(link); });
        } else {
          PK.UI.toast(link);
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
    s.turn = m.turn;
    s.hands[0] = (m.hand || []).slice();
    R.sortHand(s.hands[0]);
    for (var i = 1; i < 4; i++) {
      s.hands[i] = new Array(m.counts ? m.counts[i] : 0);
    }
    s.scores = m.scores || [0, 0, 0, 0];
    s.lead = m.lead ? { player: m.lead.player, combo: m.lead.combo, cards: (m.lead.cards || []).slice() } : null;
    s.plays = (m.plays || []).slice();
    s.firstLeadPending = !!m.firstLeadPending;
    s.finished = (m.finished || []).slice();
    s.trustee = m.trustee || null;
    s.result = m.result;
    s.phase = m.phase;
    this.state = s;
    this.generation++;
    this.aiScheduled = false;
    PK.UI.updateNames(m.names);
    PK.UI.sync();

    if (s.phase === 'playing') {
      PK.UI.clearOverlay();
    } else if (s.phase === 'roundEnd') {
      var isHost = NET.seat === NET.host;
      var resultLines = (m.result && m.result.lines ? m.result.lines : []).slice();
      var acts = [];
      if (isHost) {
        acts.push({ label: '再来一局', w: 150, onTap: function () { NET.send({ t: 'next' }); } });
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
      this.setOverlaySafely({
        title: '第 ' + s.round + ' 局结束',
        size: 16,
        lines: resultLines,
        actions: acts
      });
    }
  };

  App.setOverlaySafely = function (spec) {
    PK.UI.setOverlay(spec);
    PK.UI.sync();
  };

  App.NET = NET;
  App.ROOMS = ROOMS;

  PK.App = App;
})(typeof globalThis !== 'undefined' ? globalThis : this);
