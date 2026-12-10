/* 状元筹：连接服务端、押注开局、掷骰与结算展示 */
(function (root) {
  'use strict';

  var ZYC = root.ZYC || (root.ZYC = {});

  var App = {
    g: null,
    state: null,
    ws: null,
    wsOpen: false,

    init: function (g) {
      this.g = g;
      this.state = this.freshState();
      ZYC.UI.init(g, this);
      this.fetchCoins();
      this.connect();
      ZYC.UI.openMenu();
      ZYC.UI.sync();
    },

    freshState: function () {
      return {
        phase: 'menu',      // menu / waiting / playing
        coins: null,
        bet: 25,
        round: 1,
        average: 64,
        totalValue: 192,
        turn: 0,
        players: [],
        pool: [],
        poolLeft: 63,
        poolValue: 192,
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
            ZYC.UI.syncCoins();
          }
        })
        .catch(function () {});
    },

    connect: function () {
      var self = this;
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws;
      try { ws = new WebSocket(proto + location.host + '/zhuangyuan/ws'); }
      catch (e) { ZYC.UI.toast('无法连接服务器'); return; }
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
          ZYC.UI.toast('连接断开，正在重连…');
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
        this.state.average = m.average || 64;
        this.state.totalValue = m.totalValue || 192;
        ZYC.UI.sync();
        return;
      }
      if (m.t === 'state') { this.onState(m); return; }
      if (m.t === 'round') {
        this.state.round = m.round;
        ZYC.UI.onRound(m);
        return;
      }
      if (m.t === 'prompt') {
        this.state.awaitRoll = true;
        ZYC.UI.syncRoll();
        return;
      }
      if (m.t === 'rolling') {
        this.state.rolling = true;
        ZYC.UI.startRoll(m.player);
        this.g.sfx.play('bounce', { volume: 0.34, pitch: 1.08 + Math.random() * 0.12 });
        return;
      }
      if (m.t === 'dice') {
        this.state.rolling = false;
        ZYC.UI.settleDice(m);
        if (m.gainedPoints >= 16) this.g.sfx.play('win', { volume: 0.36 });
        else this.g.sfx.play('pop', { volume: 0.42, pitch: 1.05 });
        return;
      }
      if (m.t === 'log') {
        this.state.log.push(m.text);
        if (this.state.log.length > 30) this.state.log.shift();
        ZYC.UI.syncLog();
        return;
      }
      if (m.t === 'over') {
        var s = this.state;
        s.over = m.over;
        s.awaitRoll = false;
        s.resultAt = Date.now() + 700;
        s.resultShown = false;
        if (typeof m.over.delta === 'number' && s.coins !== null) {
          s.coins = Math.max(0, s.coins + m.over.delta);
          ZYC.UI.syncCoins();
        }
        ZYC.UI.sync();
        return;
      }
      if (m.t === 'error') ZYC.UI.toast(m.message || '操作失败');
    },

  onState: function (m) {
      var s = this.state;
      if (s.phase === 'menu' || s.phase === 'waiting') s.phase = 'playing';
      s.players = m.players || [];
      s.turn = m.turn;
      s.round = m.round;
      s.bet = m.bet;
      s.pool = m.pool || [];
      s.poolLeft = m.poolLeft || 0;
      s.poolValue = m.poolValue || 0;
      s.average = m.average || s.average;
      s.totalValue = m.totalValue || s.totalValue;
      s.over = m.over;
      if (m.over || m.turn !== 0) s.awaitRoll = false;
      ZYC.UI.sync();
    },

    roll: function () {
      var s = this.state;
      if (!this.wsOpen) { ZYC.UI.toast('连接服务器中，请稍候…'); return; }
      if (s.phase !== 'playing' || s.over || s.turn !== 0 || !s.awaitRoll || s.rolling) return;
      s.awaitRoll = false;
      ZYC.UI.syncRoll();
      this.send({ t: 'roll' });
    },

    startGame: function () {
      var s = this.state;
      if (!this.wsOpen) { ZYC.UI.toast('连接服务器中，请稍候…'); return; }
      s.phase = 'waiting';
      s.players = [];
      s.turn = 0;
      s.round = 1;
      s.pool = [];
      s.poolLeft = 63;
      s.poolValue = 192;
      s.log = [];
      s.awaitRoll = false;
      s.rolling = false;
      s.over = null;
      s.resultShown = true;
      ZYC.UI.resetDice();
      ZYC.UI.closeOverlay();
      ZYC.UI.sync();
      this.send({ t: 'new', bet: s.bet });
    },

    backToMenu: function () {
      var s = this.state;
      s.phase = 'menu';
      s.over = null;
      s.resultShown = true;
      s.awaitRoll = false;
      s.rolling = false;
      ZYC.UI.resetDice();
      ZYC.UI.openMenu();
      ZYC.UI.sync();
    },

    update: function (dt) {
      var s = this.state;
      if (s.over && !s.resultShown && Date.now() >= s.resultAt) {
        s.resultShown = true;
        ZYC.UI.showResult(s.over);
        this.g.sfx.play(s.over.winner === 'win' ? 'win' : s.over.winner === 'lose' ? 'lose' : 'pop', { volume: 0.5 });
      }
      ZYC.UI.update(dt);
    },

    exit: function () { location.href = '/'; }
  };

  ZYC.App = App;
})(window);
