/* 中国象棋：连接服务端、选难度与押注、收发走子、结算展示 */
(function (root) {
  'use strict';

  var XQ = root.XQ || (root.XQ = {});

  var App = {
    g: null,
    state: null,
    ws: null,
    wsOpen: false,

    init: function (g) {
      this.g = g;
      this.state = this.freshState();
      XQ.UI.init(g, this);
      this.fetchCoins();
      this.connect();
      XQ.UI.openMenu();
      XQ.UI.sync();
    },

    freshState: function () {
      return {
        phase: 'menu',      // menu / waiting / playing
        coins: null,
        level: 1,
        bet: 25,
        board: null,
        turn: 1,            // 1 红（玩家）/ -1 黑（电脑）
        selected: -1,
        hints: [],
        lastMove: null,
        check: false,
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
            XQ.UI.syncCoins();
          }
        })
        .catch(function () {});
    },

    connect: function () {
      var self = this;
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws;
      try { ws = new WebSocket(proto + location.host + '/xiangqi/ws'); }
      catch (e) { XQ.UI.toast('无法连接服务器'); return; }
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
          XQ.UI.toast('连接断开，正在重连…');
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
      if (m.t === 'state') { this.onState(m); return; }
      if (m.t === 'hints') {
        this.state.hints = m.moves || [];
        XQ.UI.syncHints();
        return;
      }
      if (m.t === 'move') { this.onMove(m); return; }
      if (m.t === 'over') {
        var s = this.state;
        s.board = m.board;
        s.turn = m.turn;
        s.check = !!m.check;
        s.over = m.over;
        s.resultAt = Date.now() + 500;
        s.resultShown = false;
        s.selected = -1;
        s.hints = [];
        XQ.UI.rebuildPieces();
        XQ.UI.syncHints();
        XQ.UI.sync();
        return;
      }
      if (m.t === 'error') XQ.UI.toast(m.message || '操作失败');
    },

    onState: function (m) {
      var s = this.state;
      s.phase = 'playing';
      s.board = m.board;
      s.turn = m.turn;
      s.level = m.level;
      s.bet = m.bet;
      s.selected = -1;
      s.hints = [];
      s.lastMove = null;
      s.check = false;
      s.over = null;
      s.resultShown = false;
      XQ.UI.closeOverlay();
      XQ.UI.rebuildPieces();
      XQ.UI.syncMarks();
      XQ.UI.syncHints();
      XQ.UI.sync();
      this.g.sfx.play('pop', { volume: 0.4, pitch: 1.1 });
    },

    onMove: function (m) {
      var s = this.state;
      s.board = m.board;
      s.turn = m.turn;
      s.check = !!m.check;
      s.lastMove = { from: m.from, to: m.to };
      s.selected = -1;
      s.hints = [];
      s.phase = 'playing';
      XQ.UI.animateMove(m.from, m.to);
      XQ.UI.syncMarks();
      XQ.UI.syncHints();
      XQ.UI.sync();
      if (m.captured) this.g.sfx.play('hit', { volume: 0.35 });
      else this.g.sfx.play('pop', { volume: 0.28, pitch: 1 });
      if (m.check) this.g.sfx.play('bounce', { volume: 0.35, pitch: 1.3 });

      if (m.over) {
        s.over = m.over;
        s.resultAt = Date.now() + 700;
        s.resultShown = false;
        if (typeof m.over.delta === 'number' && s.coins !== null) {
          s.coins = Math.max(0, s.coins + m.over.delta);
          XQ.UI.syncCoins();
        }
      }
    },

    // 点击棋盘格（0..89，行优先，y=0 为黑方底线）
    onBoardTap: function (idx) {
      var s = this.state;
      if (s.phase !== 'playing' || s.over || s.turn !== 1 || !s.board) return;
      var p = s.board[idx];
      if (s.selected >= 0) {
        if (idx === s.selected) {
          s.selected = -1;
          s.hints = [];
          XQ.UI.syncHints();
          return;
        }
        if (s.hints.indexOf(idx) >= 0) {
          this.send({ t: 'move', from: s.selected, to: idx });
          s.selected = -1;
          s.hints = [];
          XQ.UI.syncHints();
          return;
        }
      }
      if (p > 0) {
        s.selected = idx;
        s.hints = [];
        XQ.UI.syncHints();
        this.g.sfx.play('click', { volume: 0.3 });
        this.send({ t: 'hints', from: idx });
      } else {
        s.selected = -1;
        s.hints = [];
        XQ.UI.syncHints();
      }
    },

    startGame: function () {
      var s = this.state;
      if (!this.wsOpen) { XQ.UI.toast('连接服务器中，请稍候…'); return; }
      s.phase = 'waiting';
      s.over = null;
      s.resultShown = false;
      s.selected = -1;
      s.hints = [];
      XQ.UI.closeOverlay();
      XQ.UI.syncHints();
      XQ.UI.sync();
      this.send({ t: 'new', level: s.level, bet: s.bet });
    },

    backToMenu: function () {
      var s = this.state;
      s.phase = 'menu';
      s.over = null;
      s.resultShown = true;
      s.selected = -1;
      s.hints = [];
      XQ.UI.syncHints();
      XQ.UI.openMenu();
      XQ.UI.sync();
    },

    update: function (dt) {
      var s = this.state;
      if (s.over && !s.resultShown && Date.now() >= s.resultAt) {
        s.resultShown = true;
        XQ.UI.showResult(s.over);
        this.g.sfx.play(s.over.winner === 'r' ? 'win' : s.over.winner === 'b' ? 'lose' : 'pop', { volume: 0.5 });
      }
      XQ.UI.update(dt);
    },

    exit: function () { location.href = '/'; }
  };

  XQ.App = App;
})(window);
