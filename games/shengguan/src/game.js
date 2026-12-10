/* 升官图：连接服务端、押注入仕、掷骰走位与结算展示 */
(function (root) {
  'use strict';

  var SGC = root.SGC || (root.SGC = {});

  var App = {
    g: null,
    state: null,
    ws: null,
    wsOpen: false,

    init: function (g) {
      this.g = g;
      this.state = this.freshState();
      SGC.UI.init(g, this);
      this.fetchCoins();
      this.connect();
      SGC.UI.openMenu();
      SGC.UI.sync();
    },

    freshState: function () {
      return {
        phase: 'menu',        // menu / playing
        coins: null,
        bet: 25,
        round: 1,
        maxRounds: 30,
        turn: 0,
        board: [],
        players: [
          { id: 0, name: '你', pos: 0, merit: 0, skip: 0, title: '白丁', rank: '无品' },
          { id: 1, name: '阿福', pos: 0, merit: 0, skip: 0, title: '白丁', rank: '无品' },
          { id: 2, name: '阿贵', pos: 0, merit: 0, skip: 0, title: '白丁', rank: '无品' }
        ],
        over: null,
        resultShown: false,
        resultAt: 0,
        awaitRoll: false,
        rolling: false,
        log: []
      };
    },

    fetchCoins: function () {
      var self = this;
      fetch('/api/auth/me', { credentials: 'include' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (me) {
          if (me && typeof me.coins === 'number') {
            self.state.coins = me.coins;
            SGC.UI.syncCoins();
          }
        })
        .catch(function () {});
    },

    connect: function () {
      var self = this;
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws;
      try { ws = new WebSocket(proto + location.host + '/shengguan/ws'); }
      catch (e) { SGC.UI.toast('无法连接服务器'); return; }
      this.ws = ws;
      ws.onopen = function () {
        self.wsOpen = true;
        self.send({ t: 'hello' });
      };
      ws.onmessage = function (ev) {
        var m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        self.onMessage(m);
      };
      ws.onclose = function () {
        if (self.ws !== ws) return;
        self.wsOpen = false;
        if (self.state.phase !== 'menu') {
          SGC.UI.toast('连接断开，正在重连…');
          self.backToMenu();
        }
        setTimeout(function () { if (self.ws === ws) self.connect(); }, 2000);
      };
      ws.onerror = function () {};
    },

    send: function (obj) {
      if (this.wsOpen) this.ws.send(JSON.stringify(obj));
    },

    onMessage: function (m) {
      if (m.t === 'ready') {
        this.state.maxRounds = m.maxRounds || 30;
        if (m.board && m.board.length) {
          this.state.board = m.board;
          SGC.UI.setBoard(m.board);
        }
        SGC.UI.sync();
        return;
      }
      if (m.t === 'state') { this.onState(m); return; }
      if (m.t === 'prompt') {
        this.state.awaitRoll = true;
        SGC.UI.syncRoll();
        return;
      }
      if (m.t === 'rolling') {
        this.state.rolling = true;
        SGC.UI.startRoll(m.player);
        this.g.sfx.play('bounce', { volume: 0.32, pitch: 1.05 + Math.random() * 0.12 });
        return;
      }
      if (m.t === 'dice') {
        this.state.rolling = false;
        SGC.UI.animateDice(m);
        this.g.sfx.play('pop', { volume: 0.4, pitch: 1.02 });
        return;
      }
      if (m.t === 'log') {
        this.state.log.push(m.text);
        if (this.state.log.length > 30) this.state.log.shift();
        SGC.UI.syncLog();
        return;
      }
      if (m.t === 'over') {
        var s = this.state;
        s.over = m.over;
        s.awaitRoll = false;
        s.resultAt = Date.now() + 900;
        s.resultShown = false;
        if (typeof m.over.delta === 'number' && s.coins !== null) {
          s.coins = Math.max(0, s.coins + m.over.delta);
          SGC.UI.syncCoins();
        }
        SGC.UI.sync();
        return;
      }
      if (m.t === 'error') SGC.UI.toast(m.message || '操作失败');
    },

    onState: function (m) {
      var s = this.state;
      if (s.phase === 'menu') s.phase = 'playing';
      s.players = m.players || [];
      s.turn = m.turn;
      s.round = m.round;
      s.bet = m.bet;
      s.maxRounds = m.maxRounds || s.maxRounds;
      s.over = m.over;
      if (m.over || m.turn !== 0) s.awaitRoll = false;
      SGC.UI.sync();
    },

    roll: function () {
      var s = this.state;
      if (!this.wsOpen) { SGC.UI.toast('连接服务器中，请稍候…'); return; }
      if (s.phase !== 'playing' || s.over || s.turn !== 0 || !s.awaitRoll || s.rolling) return;
      s.awaitRoll = false;
      SGC.UI.syncRoll();
      this.send({ t: 'roll' });
    },

    startGame: function () {
      var s = this.state;
      if (!this.wsOpen) { SGC.UI.toast('连接服务器中，请稍候…'); return; }
      s.phase = 'playing';
      s.players = [
        { id: 0, name: '你', pos: 0, merit: 0, skip: 0, title: '白丁', rank: '无品' },
        { id: 1, name: '阿福', pos: 0, merit: 0, skip: 0, title: '白丁', rank: '无品' },
        { id: 2, name: '阿贵', pos: 0, merit: 0, skip: 0, title: '白丁', rank: '无品' }
      ];
      s.turn = 0;
      s.round = 1;
      s.log = [];
      s.over = null;
      s.awaitRoll = false;
      s.rolling = false;
      s.resultShown = true;
      SGC.UI.resetDice();
      SGC.UI.resetPlayers();
      SGC.UI.closeOverlay();
      SGC.UI.sync();
      this.send({ t: 'new', bet: s.bet });
    },

    backToMenu: function () {
      var s = this.state;
      this.send({ t: 'quit' });
      s.phase = 'menu';
      s.over = null;
      s.resultShown = true;
      s.awaitRoll = false;
      s.rolling = false;
      SGC.UI.resetDice();
      SGC.UI.openMenu();
      SGC.UI.sync();
    },

    update: function (dt) {
      var s = this.state;
      if (s.over && !s.resultShown && Date.now() >= s.resultAt) {
        s.resultShown = true;
        SGC.UI.showResult(s.over);
        this.g.sfx.play(s.over.winner === 'win' ? 'win' : s.over.winner === 'lose' ? 'lose' : 'pop', { volume: 0.5 });
      }
      SGC.UI.update(dt);
    },

    exit: function () { location.href = '/'; }
  };

  SGC.App = App;
})(window);
