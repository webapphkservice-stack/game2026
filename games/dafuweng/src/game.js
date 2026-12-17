/* 大富翁：连接服务端、押注开局、掷骰与买地交互、结算展示 */
(function (root) {
  'use strict';

  var DFW = root.DFW || (root.DFW = {});

  var App = {
    g: null,
    state: null,
    ws: null,
    wsOpen: false,

    init: function (g) {
      this.g = g;
      this.state = this.freshState();
      DFW.UI.init(g, this);
      this.fetchCoins();
      this.connect();
      DFW.UI.openMenu();
      DFW.UI.sync();
    },

    freshState: function () {
      return {
        phase: 'menu',      // menu / waiting / playing
        coins: null,
        bet: 25,
        board: null,
        players: [],
        owner: {},
        turn: 0,
        round: 1,
        dice: null,
        dicePlayer: -1,
        log: [],
        ask: null,
        awaitRoll: false,
        over: null,
        resultShown: false,
        resultAt: 0
      };
    },

    fetchCoins: function () {
      var self = this;
      fetch('/api/auth/me', { credentials: 'include' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (me) {
          if (me && typeof me.coins === 'number') {
            self.state.coins = me.coins;
            DFW.UI.syncCoins();
          }
        })
        .catch(function () {});
    },

    connect: function () {
      var self = this;
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws;
      try { ws = new WebSocket(proto + location.host + '/dafuweng/ws'); }
      catch (e) { DFW.UI.toast('无法连接服务器'); return; }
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
          DFW.UI.toast('连接断开，正在重连…');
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
        this.state.board = m.board;
        DFW.UI.setBoard(m.board);
        DFW.UI.sync();
        return;
      }
      if (m.t === 'state') { this.onState(m); return; }
      if (m.t === 'prompt') {
        this.state.awaitRoll = true;
        DFW.UI.syncRoll();
        return;
      }
      if (m.t === 'dice') {
        this.state.dice = m.dice;
        this.state.dicePlayer = m.player;
        DFW.UI.syncDice(true);
        this.g.sfx.play('bounce', { volume: 0.32, pitch: 1.15 });
        return;
      }
      if (m.t === 'move') {
        DFW.UI.animatePath(m.player, m.path, !!m.jump);
        return;
      }
      if (m.t === 'log') {
        this.state.log.push(m.text);
        if (this.state.log.length > 30) this.state.log.shift();
        DFW.UI.syncLog();
        return;
      }
      if (m.t === 'ask') {
        this.state.ask = m;
        DFW.UI.showBuy(m);
        this.g.sfx.play('pop', { volume: 0.35, pitch: 1.1 });
        return;
      }
      if (m.t === 'chance') {
        DFW.UI.toast('机会：' + m.text, true);
        this.g.sfx.play('pop', { volume: 0.4, pitch: 1.25 });
        return;
      }
      if (m.t === 'over') {
        var s = this.state;
        s.over = m.over;
        s.awaitRoll = false;
        s.resultAt = Date.now() + 600;
        s.resultShown = false;
        if (typeof m.over.delta === 'number' && s.coins !== null) {
          s.coins = Math.max(0, s.coins + m.over.delta);
          DFW.UI.syncCoins();
        }
        DFW.UI.closeBuy();
        DFW.UI.sync();
        return;
      }
      if (m.t === 'error') DFW.UI.toast(m.message || '操作失败');
    },

    onState: function (m) {
      var s = this.state;
      if (s.phase === 'menu' || s.phase === 'waiting') s.phase = 'playing';
      s.board = m.board || s.board;
      s.players = m.players || [];
      s.owner = m.owner || {};
      s.turn = m.turn;
      s.round = m.round;
      s.bet = m.bet;
      s.over = m.over;
      if (!m.over) s.awaitRoll = false;
      // 服务端自动放弃购买（超时）后，关闭已失效的购买弹层
      if (s.ask && (m.over || m.turn !== 0)) {
        s.ask = null;
        DFW.UI.closeBuy();
      }
      DFW.UI.sync();
    },

    roll: function () {
      var s = this.state;
      if (!this.wsOpen) { DFW.UI.toast('连接服务器中，请稍候…'); return; }
      if (s.phase !== 'playing' || s.over || s.turn !== 0 || !s.awaitRoll || s.ask) return;
      s.awaitRoll = false;
      DFW.UI.syncRoll();
      this.send({ t: 'roll' });
    },

    buy: function (yes) {
      var s = this.state;
      if (!s.ask) return;
      this.send({ t: yes ? 'buy' : 'skip' });
      s.ask = null;
      DFW.UI.closeBuy();
      this.g.sfx.play('click', { volume: 0.3 });
    },

    startGame: function () {
      var s = this.state;
      if (!this.wsOpen) { DFW.UI.toast('连接服务器中，请稍候…'); return; }
      s.phase = 'waiting';
      s.players = [];
      s.owner = {};
      s.turn = 0;
      s.round = 1;
      s.dice = null;
      s.log = [];
      s.ask = null;
      s.awaitRoll = false;
      s.over = null;
      s.resultShown = true;
      DFW.UI.lastDiceKey = '';
      DFW.UI.dicePop = 0;
      DFW.UI.diceAnim = null;
      DFW.UI.pendingMoves = [null, null, null];
      DFW.UI.resetDiceNodes();
      if (DFW.UI.scene3d) DFW.UI.scene3d.resetPlayers();
      DFW.UI.closeOverlay();
      DFW.UI.sync();
      this.send({ t: 'new', bet: s.bet });
    },

    backToMenu: function () {
      var s = this.state;
      s.phase = 'menu';
      s.over = null;
      s.resultShown = true;
      s.awaitRoll = false;
      s.ask = null;
      DFW.UI.closeBuy();
      DFW.UI.diceAnim = null;
      DFW.UI.pendingMoves = [null, null, null];
      DFW.UI.resetDiceNodes();
      DFW.UI.openMenu();
      DFW.UI.sync();
    },

    update: function (dt) {
      var s = this.state;
      if (s.over && !s.resultShown && Date.now() >= s.resultAt) {
        s.resultShown = true;
        DFW.UI.showResult(s.over);
        this.g.sfx.play(s.over.winner === 'win' ? 'win' : s.over.winner === 'lose' ? 'lose' : 'pop', { volume: 0.5 });
      }
      DFW.UI.update(dt);
    },

    exit: function () { location.href = '/'; }
  };

  DFW.App = App;
})(window);
