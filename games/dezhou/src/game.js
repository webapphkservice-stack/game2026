/* 游戏流程：德州扑克单机状态机驱动（盲注/下注/发牌/摊牌）+ 好友房联机 */
(function (root) {
  'use strict';

  var DH = root.DH || (root.DH = {});
  var R = DH.Rules;

  var NAMES = ['你', '小虎', '阿珍', '老周'];
  root.DH.NAMES = NAMES.slice();

  var START_CHIPS = 1000;

  var ROOMS = {
    rookie: { id: 'rookie', name: '新手场', desc: '轻松牌桌，盲注 10/20', difficulty: 0, stars: 1, sb: 10, bb: 20, accent: 0x3fa060 },
    pro: { id: 'pro', name: '进阶场', desc: '标准打法，盲注 25/50', difficulty: 1, stars: 2, sb: 25, bb: 50, accent: 0x5aa9ff },
    master: { id: 'master', name: '大师场', desc: 'AI 更强，盲注 50/100', difficulty: 2, stars: 3, sb: 50, bb: 100, accent: 0xd9b45f },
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
      DH.UI.init(g, this);
      this.showLobby();
    },

    freshState: function () {
      return {
        phase: 'lobby',   // lobby | onlineLobby | waiting | table
        hand: 0,
        mySeat: 0,
        st: null,         // Rules 状态机（单机）或服务端快照规整后的结构（联机）
        myLA: null,       // 联机模式下由快照提供的本人合法动作
        pause: false,     // 发牌停顿期间锁按钮
        trustee: [false, false, false, false]
      };
    },

    name: function (seat) { return root.DH.NAMES[seat]; },

    update: function (dt) {
      DH.UI.update(dt);
    },

    /* ---------- 大厅与房间 ---------- */

    showLobby: function () {
      this.generation++;
      this.aiScheduled = false;
      this.currentRoom = null;
      NET.leaveRoom(true);
      this.restoreLocalNames();
      this.state = this.freshState();
      this.state.phase = 'lobby';
      DH.UI.clearOverlay();
      DH.UI.sync();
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
      if (DH.AI.setDifficulty) DH.AI.setDifficulty(room.difficulty);
      this.startMatch();
      DH.UI.toast('已进入' + room.name);
    },

    restoreLocalNames: function () {
      if (DH.UI.updateNames) DH.UI.updateNames(NAMES.slice());
      else root.DH.NAMES = NAMES.slice();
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

    /* ---------- 单机对局 ---------- */

    startMatch: function () {
      this.generation++;
      var room = this.currentRoom;
      var players = [];
      for (var i = 0; i < 4; i++) {
        players.push({
          seat: i, name: root.DH.NAMES[i], isHuman: i === 0,
          chips: START_CHIPS, committed: 0, roundCommitted: 0,
          folded: false, allIn: false, cards: [], revealed: false, ev: null
        });
      }
      var st = {
        players: players,
        button: Math.floor(Math.random() * 4),
        sb: room.sb, bb: room.bb,
        deck: [], board: [], pot: 0,
        currentBet: 0, minRaise: room.bb,
        toAct: -1, actedSet: {}, phase: 'wait',
        sbIdx: -1, bbIdx: -1
      };
      this.state = this.freshState();
      this.state.phase = 'table';
      this.state.st = st;
      this.state.hand = 0;
      DH.UI.clearOverlay();
      this.startHand();
    },

    startHand: function () {
      var st = this.state.st;
      this.generation++;
      this.aiScheduled = false;
      this.state.hand++;
      this.state.pause = false;
      // 破产（筹码不足大盲）自动重新买入
      for (var i = 0; i < st.players.length; i++) {
        var p = st.players[i];
        if (p.chips < st.bb) {
          p.chips = START_CHIPS;
          DH.UI.toast(p.name + ' 重新买入 ' + START_CHIPS);
        }
        p.ev = null;
        p.revealed = false;
      }
      R.newHand(st);
      DH.UI.clearOverlay();
      DH.UI.sync();
      this.afterDeal();
    },

    // 发牌后统一调度：全下直接 runout，否则等待行动
    afterDeal: function () {
      var st = this.state.st;
      DH.UI.sync();
      var self = this;
      var gen = this.generation;
      if (st.phase === 'runout') {
        this.g.after(0.9, function () {
          if (gen !== self.generation) return;
          var st2 = self.state.st;
          if (st2.phase !== 'runout') return;
          R.runout(st2);
          self.markReveal(st2);
          DH.UI.sync();
          self.endHand();
        });
        return;
      }
      if (st.phase === 'bet' && st.toAct >= 0 && st.toAct !== this.state.mySeat) {
        this.scheduleAI();
      }
    },

    // 摊牌后把亮牌结果挂到玩家身上供 UI 显示
    markReveal: function (st) {
      if (!st.reveal) return;
      for (var i = 0; i < st.reveal.length; i++) {
        st.players[st.reveal[i].idx].ev = st.reveal[i].ev;
      }
    },

    // 应用一个动作并推进流程（单机）
    applyAction: function (idx, a) {
      var st = this.state.st;
      var res = R.applyAction(st, idx, a);
      if (!res.ok) {
        DH.UI.toast(res.msg || '无法执行该操作');
        return false;
      }
      this.generation++;
      this.aiScheduled = false;
      DH.UI.clearOverlay();
      DH.UI.sync();
      if (res.raised) this.g.sfx.play('coin', { volume: 0.25 });
      else this.g.sfx.play('click', { volume: 0.14, pitch: 0.8 });
      if (res.done) this.onBettingDone();
      else if (st.toAct >= 0 && st.toAct !== this.state.mySeat) this.scheduleAI();
      else DH.UI.sync();
      return true;
    },

    // 本轮下注结束：推进街牌 / runout / 摊牌 / 收池
    onBettingDone: function () {
      var st = this.state.st;
      var evt = R.advanceStreet(st);
      DH.UI.sync();
      var self = this;
      var gen = this.generation;
      if (evt.event === 'foldWin') {
        DH.UI.toast(evt.line);
        this.g.after(0.7, function () {
          if (gen === self.generation) self.endHand();
        });
      } else if (evt.event === 'street') {
        // 每街停顿 900ms 再开下注轮
        this.state.pause = true;
        DH.UI.sync();
        this.g.after(0.9, function () {
          if (gen !== self.generation) return;
          self.state.pause = false;
          var st2 = self.state.st;
          if (st2.phase === 'bet' && st2.toAct >= 0 && st2.toAct !== self.state.mySeat) {
            self.scheduleAI();
          } else {
            DH.UI.sync();
          }
        });
      } else if (evt.event === 'runout') {
        this.state.pause = true;
        DH.UI.sync();
        this.g.after(0.9, function () {
          if (gen !== self.generation) return;
          var st2 = self.state.st;
          if (st2.phase !== 'runout') return;
          self.state.pause = false;
          R.runout(st2);
          self.markReveal(st2);
          DH.UI.sync();
          self.endHand();
        });
      } else if (evt.event === 'showdown') {
        this.markReveal(st);
        DH.UI.sync();
        this.g.after(1.0, function () {
          if (gen === self.generation) self.endHand();
        });
      }
    },

    // 一手结束：显示结算弹窗（赢家/边池明细）
    endHand: function () {
      var st = this.state.st;
      this.state.pause = false;
      DH.UI.sync();
      this.showResultOverlay();
    },

    showResultOverlay: function () {
      var st = this.state.st;
      var self = this;
      var lines = [];
      if (st.winnerLine) lines.push(st.winnerLine);
      if (st.reveal && st.reveal.length) {
        lines.push('');
        for (var i = 0; i < st.reveal.length; i++) {
          var rv = st.reveal[i];
          var p = st.players[rv.idx];
          var cards = (rv.cards || []).map(function (c) { return R.cardText(c); }).join(' ');
          lines.push(p.name + '：' + cards + ' · ' + rv.ev.name);
        }
        // 主池/边池明细
        var pots = R.buildPots(st.players);
        if (pots.length) {
          lines.push('');
          var evals = [];
          for (i = 0; i < st.players.length; i++) evals.push(st.players[i].ev || null);
          for (i = 0; i < pots.length; i++) {
            var pot = pots[i];
            var label = pots.length > 1 ? (i === 0 ? '主池 ' : '边池' + i + ' ') : '底池 ';
            var best = null, bestIdx = [];
            for (var j = 0; j < pot.eligible.length; j++) {
              var e = evals[pot.eligible[j]];
              if (!e) continue;
              if (!best || R.cmpEval(e, best) > 0) { best = e; bestIdx = [pot.eligible[j]]; }
              else if (R.cmpEval(e, best) === 0) bestIdx.push(pot.eligible[j]);
            }
            var names = bestIdx.map(function (k) { return st.players[k].name; }).join('、');
            lines.push(label + pot.amount + ' → ' + names + (best ? '（' + best.name + '）' : ''));
          }
        }
      } else if (st.line) {
        lines.push(st.line);
      }
      var isHost = !NET.inRoom() || NET.seat === NET.host;
      var actions = [];
      if (!NET.inRoom()) {
        lines.push('', '也可以稍等，即将自动开始下一手…');
        actions.push({
          label: '下一手', w: 150,
          onTap: function () { self.nextHand(); }
        });
      } else if (isHost) {
        actions.push({
          label: '下一手', w: 150,
          onTap: function () { NET.send({ t: 'next' }); }
        });
      } else {
        lines.push('', '等待房主开始下一手…');
      }
      actions.push({
        label: NET.inRoom() ? '返回好友房' : '返回大厅',
        w: 150, fill: 0x12333c, color: 0xeaf5ef,
        onTap: function () {
          if (NET.inRoom()) { NET.leaveRoom(); self.showOnlineLobby(); }
          else self.showLobby();
        }
      });
      DH.UI.setOverlay({
        title: '第 ' + Math.max(1, this.state.hand) + ' 手结束',
        size: 15,
        lines: lines,
        actions: actions
      });
      DH.UI.sync();
      // 单机：1.5s 自动开下一手（点击“下一手”后由 generation 保护失效）
      if (!NET.inRoom()) {
        var self2 = this;
        var gen = this.generation;
        this.g.after(1.5, function () {
          if (gen === self2.generation) self2.nextHand();
        });
      }
    },

    nextHand: function () {
      if (NET.inRoom()) {
        NET.send({ t: 'next' });
        return;
      }
      this.startHand();
    },

    /* ---------- 玩家操作 ---------- */

    // 本人合法动作（UI sync 时读取）：单机实时计算，联机用快照字段
    getMyLA: function () {
      if (NET.inRoom()) return this.state.myLA;
      var st = this.state.st;
      if (!st || this.state.phase !== 'table' || this.state.pause) return null;
      if (st.phase !== 'bet' || st.toAct < 0 || st.toAct !== this.state.mySeat) return null;
      return R.legalActions(st, this.state.mySeat);
    },

    humanAction: function (a) {
      var st = this.state.st;
      if (this.state.phase !== 'table' || this.state.pause) return;
      if (!st || st.phase !== 'bet' || st.toAct < 0 || st.toAct !== this.state.mySeat) return;
      if (NET.inRoom()) {
        NET.send({ t: 'act', a: a });
        return;
      }
      this.applyAction(this.state.mySeat, a);
    },

    humanFold: function () { this.humanAction({ t: 'fold' }); },
    humanCheck: function () { this.humanAction({ t: 'check' }); },
    humanCall: function () { this.humanAction({ t: 'call' }); },
    humanAllIn: function () { this.humanAction({ t: 'allin' }); },

    humanRaise: function (to) {
      this.humanAction({ t: 'raise', to: Math.floor(to) });
    },

    // 加注面板：预设档位（均为规则允许的目标额，非法额由 applyAction toast 提示）
    openRaisePanel: function () {
      var st = this.state.st;
      var la = this.getMyLA();
      if (!la || !la.canRaise) {
        DH.UI.toast('当前无法加注');
        return;
      }
      var totalPot = st.pot;
      for (var i = 0; i < st.players.length; i++) totalPot += st.players[i].roundCommitted;
      var self = this;
      function clampTo(v) {
        return Math.max(la.minRaiseTo, Math.min(la.maxRaiseTo, Math.floor(v)));
      }
      var one = clampTo(st.currentBet + totalPot);
      var two = clampTo(st.currentBet + totalPot * 2);
      DH.UI.setOverlay({
        title: '加注面板',
        size: 14,
        lines: [
          '底池 ' + totalPot + ' · 当前跟注 ' + la.toCall,
          '可加注到 ' + la.minRaiseTo + ' ~ ' + la.maxRaiseTo,
          ''
        ],
        actions: [
          { label: '最小加注 ' + la.minRaiseTo, w: 180, onTap: function () { self.humanRaise(la.minRaiseTo); } },
          { label: '1倍池 ' + one, w: 180, onTap: function () { self.humanRaise(one); } },
          { label: '2倍池 ' + two, w: 180, onTap: function () { self.humanRaise(two); } },
          { label: '全下 ' + la.maxRaiseTo, w: 180, onTap: function () { self.humanAction({ t: 'allin' }); } },
          { label: '取消', w: 130, fill: 0x12333c, color: 0xeaf5ef, onTap: function () { DH.UI.clearOverlay(); } }
        ]
      });
      DH.UI.sync();
    },

    /* ---------- 托管 ---------- */

    trusteeToggle: function (on) {
      if (NET.inRoom()) {
        NET.send({ t: 'trustee', on: !!on });
        DH.UI.toast(on ? '已开启托管，电脑将代你操作' : '已取消托管');
      } else {
        DH.UI.toast('单机模式无需托管');
      }
    },

    /* ---------- AI ---------- */

    scheduleAI: function () {
      if (this.aiScheduled) return;
      var st = this.state.st;
      if (this.state.phase !== 'table' || this.state.pause) return;
      if (!st || st.phase !== 'bet' || st.toAct < 0 || st.toAct === this.state.mySeat) return;
      this.aiScheduled = true;
      var self = this;
      var gen = this.generation;
      // AI 行动 600-1100ms 随机延迟
      this.g.after(0.6 + Math.random() * 0.5, function () {
        self.aiScheduled = false;
        if (gen !== self.generation) return;
        var st2 = self.state.st;
        if (self.state.phase !== 'table' || self.state.pause) return;
        if (st2.phase !== 'bet' || st2.toAct < 0 || st2.toAct === self.state.mySeat) return;
        self.aiTurn();
      });
    },

    aiTurn: function () {
      var st = this.state.st;
      var idx = st.toAct;
      if (this.currentRoom && DH.AI.setDifficulty) DH.AI.setDifficulty(this.currentRoom.difficulty);
      var a = DH.AI.act(st, idx);
      this.applyAction(idx, a);
    },

    /* ---------- 规则说明 ---------- */

    showRules: function () {
      DH.UI.setOverlay({
        title: '德州扑克规则',
        size: 14,
        lines: [
          '【基本】',
          '无限注德州扑克，4 人桌，每人发 2 张底牌',
          '与 5 张公共牌组合，取最佳 5 张比牌型',
          '',
          '【牌型大小】',
          '皇家同花顺 > 同花顺 > 四条 > 葫芦 > 同花',
          '顺子 > 三条 > 两对 > 一对 > 高牌',
          '',
          '【流程】',
          '翻牌前下注 → 翻牌 3 张 → 下注 → 转牌 → 下注',
          '→ 河牌 → 下注 → 摊牌，牌大者赢得底池',
          '',
          '【盲注与庄位】',
          '庄位按钮每手顺时针轮转，小盲/大盲按位下注',
          '加注至少要超过当前注（最小为大盲增量）',
          '',
          '【边池与买入】',
          '有人全下时按投入分层结算边池，各池分别比牌',
          '只剩一人未弃牌时直接收池不亮牌',
          '筹码不足大盲时自动重新买入 1000'
        ],
        actions: [{ label: '知道了', onTap: function () { DH.UI.clearOverlay(); } }]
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
      var url;
      if (location.port === '13013') {
        url = 'ws://127.0.0.1:13013/ws'; // 本地直连德州子服务
      } else {
        url = proto + '://' + location.host + '/dezhou/ws';
      }
      try {
        this.ws = new WebSocket(url);
      } catch (e) {
        DH.UI.toast('联机服务不可用');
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
        if (p === 'onlineLobby' || p === 'waiting' || p === 'table') {
          DH.UI.toast('与服务器断开连接');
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
      try { n = localStorage.getItem('dh_nick'); } catch (e) { /* 隐私模式 */ }
      if (!n) {
        n = '玩家' + Math.floor(1000 + Math.random() * 9000);
        try { localStorage.setItem('dh_nick', n); } catch (e) { /* ignore */ }
      }
      return n;
    },

    changeNick: function () {
      var input = null;
      try { input = window.prompt('请输入昵称（最多 6 个字）', this.nick()); } catch (e) { return; }
      if (!input) return;
      input = input.trim().slice(0, 6);
      if (!input) return;
      try { localStorage.setItem('dh_nick', input); } catch (e) { /* ignore */ }
      DH.UI.toast('昵称已改为「' + input + '」，进入房间后生效');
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
          DH.UI.toast(m.msg);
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
    DH.UI.sync();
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
    DH.UI.sync();

    var isHost = NET.seat === m.host;
    var lines = [
      '房号 ' + m.id + ' · 德州扑克',
      '把邀请链接发给好友，好友打开即可入座：',
      location.origin + location.pathname + '?room=' + m.id,
      ''
    ];
    for (var i = 0; i < m.seats.length; i++) {
      var s = m.seats[i];
      var label = s.name ? (s.name + (s.isBot ? '（电脑）' : (s.online ? '' : '（离线）')) + (i === m.host ? '（房主）' : '')) : '（空位）';
      lines.push((i + 1) + '号位：' + (i === NET.seat ? '你 · ' : '') + label);
    }
    lines.push('', '开始后空座自动补电脑（2-4 人可开局）。');
    if (m.state !== 'wait') lines.push('', '对局进行中，你将在下一手加入。');

    var actions = [{
      label: '邀请好友',
      w: 130,
      onTap: function () {
        var link = location.origin + location.pathname + '?room=' + m.id;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(link).then(function () {
            DH.UI.toast('邀请链接已复制，快发给好友吧');
          }, function () { DH.UI.toast(link); });
        } else {
          DH.UI.toast(link);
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

  // 服务端快照 → 与单机一致的界面状态
  App.applySnap = function (m) {
    var self = this;
    this.currentRoom = null;
    this.generation++;
    this.aiScheduled = false;
    var s = this.freshState();
    s.phase = 'table';
    s.hand = m.hand || 1;
    s.mySeat = m.seat;
    s.trustee = m.trustee || [false, false, false, false];
    var players = [];
    for (var i = 0; i < m.players.length; i++) {
      var p = m.players[i];
      players.push({
        seat: p.seat, name: p.name, isHuman: !(m.bots && m.bots[i]),
        chips: p.chips, committed: p.committed, roundCommitted: p.roundCommitted,
        folded: !!p.folded, allIn: !!p.allIn, cards: [], ev: null
      });
    }
    var st = {
      players: players,
      button: m.button, sb: m.sb, bb: m.bb,
      board: (m.board || []).slice(),
      pot: m.pot || 0,
      currentBet: m.currentBet || 0,
      toAct: -1, phase: m.phase,
      winnerLine: m.winnerLine || null,
      line: m.line || null
    };
    for (i = 0; i < players.length; i++) {
      if (players[i].seat === m.toActSeat) st.toAct = i;
    }
    // 自己的底牌
    if (m.myCards && m.myCards.length) players[m.seat].cards = m.myCards.slice();
    // 摊牌亮牌
    if (m.reveal) {
      for (i = 0; i < m.reveal.length; i++) {
        var rv = m.reveal[i];
        for (var j = 0; j < players.length; j++) {
          if (players[j].seat === rv.seat) {
            players[j].cards = rv.cards.slice();
            players[j].ev = rv.ev;
            break;
          }
        }
      }
    }
    // 手牌进行中的对手补隐藏牌用于显示牌背
    var handActive = m.phase === 'bet' || m.phase === 'runout' || !!m.reveal;
    if (handActive) {
      for (i = 0; i < players.length; i++) {
        if (i !== m.seat && !players[i].folded && !players[i].ev && players[i].cards.length === 0) {
          players[i].cards = [{ hidden: true }, { hidden: true }];
        }
      }
    }
    s.st = st;
    s.myLA = (m.phase === 'bet' && m.toActSeat === m.seat) ? {
      toCall: m.toCall || 0,
      canCheck: !!m.canCheck,
      canCall: (m.toCall || 0) > 0,
      canRaise: !!m.canRaise,
      minRaiseTo: m.minRaiseTo || 0,
      maxRaiseTo: m.maxRaiseTo || 0
    } : null;
    this.state = s;
    DH.UI.updateNames(m.names);
    if (m.phase === 'handEnd') {
      DH.UI.sync();
      this.showResultOverlay();
    } else {
      DH.UI.clearOverlay();
      DH.UI.sync();
    }
  };

  App.setOverlaySafely = function (spec) {
    DH.UI.setOverlay(spec);
    DH.UI.sync();
  };

  App.NET = NET;
  App.ROOMS = ROOMS;

  DH.App = App;
})(typeof globalThis !== 'undefined' ? globalThis : this);
