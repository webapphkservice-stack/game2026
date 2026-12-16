/* 水果机流程：连接服务端、押注、跑灯动画、LUCKY 送灯、比倍与结算 */
(function (root) {
  'use strict';

  var FR = root.FR || (root.FR = {});
  var SYMS = ['bar', 'seven', 'star', 'melon', 'bell', 'mango', 'orange', 'apple'];

  var App = {
    g: null,
    ws: null,
    wsOpen: false,
    state: null,

    init: function (g) {
      this.g = g;
      var bets = {};
      for (var i = 0; i < SYMS.length; i++) bets[SYMS[i]] = 0;
      this.state = {
        phase: 'connecting', // connecting / idle / spinning / result / gamble
        coins: null,
        bets: bets,
        chip: 1,
        cells: null,
        result: null,        // {stop, lucky:[], wins:[], betTotal, payout, delta}
        chase: null,         // {t, dur, steps, target, cur}
        luckyStep: -1,       // LUCKY 送灯播放到第几盏（-1 = 无）
        lastStop: 0,
        gamblePot: 0,
        gambleNum: null,
        gambleOutcome: null  // 'win' | 'lose' | null
      };
      FR.UI.init(g, this);
      this.fetchCoins();
      this.connect();
    },

    fetchCoins: function () {
      var self = this;
      fetch('/api/auth/me', { credentials: 'include' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (me) {
          if (me && typeof me.coins === 'number') {
            self.state.coins = me.coins;
            FR.UI.syncCoins();
          }
        })
        .catch(function () {});
    },

    connect: function () {
      var self = this;
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws;
      try { ws = new WebSocket(proto + location.host + '/fruit/ws'); }
      catch (e) { FR.UI.toast('无法连接服务器'); return; }
      this.ws = ws;
      ws.onopen = function () {
        self.wsOpen = true;
        self.send({ t: 'hello', name: '玩家' });
        if (self.state.phase === 'connecting') {
          self.state.phase = 'idle';
          FR.UI.sync();
        }
      };
      ws.onmessage = function (ev) {
        var m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        self.onMessage(m);
      };
      ws.onclose = function () {
        if (self.ws !== ws) return;
        self.wsOpen = false;
        if (self.state.phase !== 'connecting') FR.UI.toast('连接断开，正在重连…');
        setTimeout(function () { if (self.ws === ws) self.connect(); }, 2000);
      };
      ws.onerror = function () {};
    },

    send: function (obj) {
      if (this.wsOpen) this.ws.send(JSON.stringify(obj));
    },

    onMessage: function (m) {
      var s = this.state;
      if (m.t === 'config') {
        s.cells = m.cells;
        if (s.phase === 'connecting') s.phase = 'idle';
        FR.UI.sync();
      } else if (m.t === 'result') {
        if (s.phase !== 'spinning') return;
        s.result = m;
        this.startChase(m);
      } else if (m.t === 'gamble') {
        this.applyGamble(m);
      } else if (m.t === 'error') {
        if (s.phase === 'spinning') s.phase = 'idle'; // 开奖失败不卡死
        FR.UI.toast(m.message || '操作失败');
        FR.UI.sync();
      }
    },

    /* ---------- 押注 ---------- */

    betTotal: function () {
      var s = this.state, t = 0;
      for (var i = 0; i < SYMS.length; i++) t += s.bets[SYMS[i]];
      return t;
    },

    canBet: function () { return this.state.phase === 'idle' && this.wsOpen; },

    addChip: function (sym) {
      var s = this.state;
      if (!this.canBet()) return;
      s.bets[sym] = Math.min(99, s.bets[sym] + s.chip);
      this.g.sfx.play('click');
      FR.UI.sync();
    },

    addAll: function () {
      var s = this.state;
      if (!this.canBet()) return;
      for (var i = 0; i < SYMS.length; i++) s.bets[SYMS[i]] = Math.min(99, s.bets[SYMS[i]] + s.chip);
      this.g.sfx.play('click');
      FR.UI.sync();
    },

    maxAll: function () {
      var s = this.state;
      if (!this.canBet()) return;
      var budget = s.coins === null ? 792 : Math.max(0, s.coins);
      var each = Math.min(99, Math.floor(budget / SYMS.length));
      for (var i = 0; i < SYMS.length; i++) s.bets[SYMS[i]] = each;
      FR.UI.sync();
    },

    clearBets: function () {
      var s = this.state;
      if (!this.canBet()) return;
      for (var i = 0; i < SYMS.length; i++) s.bets[SYMS[i]] = 0;
      FR.UI.sync();
    },

    spin: function () {
      var s = this.state;
      if (s.phase !== 'idle' || !this.wsOpen) return;
      var total = this.betTotal();
      if (total <= 0) { FR.UI.toast('先点水果押注，再按开始'); return; }
      if (s.coins !== null && total > s.coins) { FR.UI.toast('金豆不足'); return; }
      s.phase = 'spinning';
      s.result = null;
      s.luckyStep = -1;
      FR.UI.clearOverlay();
      FR.UI.sync();
      this.send({ t: 'spin', bets: s.bets });
    },

    /* ---------- 跑灯动画 ---------- */

    startChase: function (result) {
      var from = this.state.lastStop;
      var steps = 72 + ((result.stop - from + 24) % 24); // 三圈 + 精确落位
      this.state.chase = { t: 0, dur: 3.4, steps: steps, target: result.stop, from: from, cur: -1 };
    },

    finishChase: function () {
      var s = this.state;
      var r = s.result;
      s.chase = null;
      s.lastStop = r.stop;
      if (r.lucky && r.lucky.length) {
        s.luckyStep = 0;
        this.playLucky();
      } else {
        this.showResult();
      }
    },

    playLucky: function () {
      var self = this;
      var s = this.state;
      var r = s.result;
      if (s.luckyStep >= r.lucky.length) {
        this.g.after(0.35, function () { self.showResult(); });
        return;
      }
      FR.UI.syncLights();
      this.g.sfx.play('pop', { pitch: 1 + s.luckyStep * 0.15 });
      this.g.after(0.5, function () {
        s.luckyStep++;
        self.playLucky();
      });
    },

    showResult: function () {
      var s = this.state;
      s.phase = 'result';
      s.luckyStep = -1;
      if (typeof s.result.delta === 'number' && s.coins !== null) {
        s.coins = Math.max(0, s.coins + s.result.delta);
      }
      FR.UI.syncCoins();
      FR.UI.syncLights();
      if (s.result.payout > 0) this.g.sfx.play('coin');
      FR.UI.showResult(s.result);
    },

    /* ---------- 收分 / 比倍 ---------- */

    collect: function () {
      var s = this.state;
      if (s.phase !== 'result' && s.phase !== 'gamble') return;
      s.phase = 'idle';
      s.gamblePot = 0;
      s.gambleNum = null;
      s.gambleOutcome = null;
      if (this.wsOpen) this.send({ t: 'collect' });
      FR.UI.clearOverlay();
      FR.UI.sync();
    },

    startGamble: function () {
      var s = this.state;
      if (s.phase !== 'result' || s.result.payout <= 0) return;
      s.phase = 'gamble';
      s.gamblePot = s.result.payout;
      s.gambleNum = null;
      s.gambleOutcome = null;
      FR.UI.showGamble();
    },

    doGamble: function (pick) {
      var s = this.state;
      if (s.phase !== 'gamble' || s.gambleOutcome || !this.wsOpen) return;
      this.send({ t: 'gamble', pick: pick, stake: s.gamblePot });
      this.g.sfx.play('hum');
    },

    applyGamble: function (m) {
      var s = this.state;
      s.gambleNum = m.num;
      s.gambleOutcome = m.win ? 'win' : 'lose';
      if (s.coins !== null) s.coins = Math.max(0, s.coins + m.delta);
      FR.UI.syncCoins();
      if (m.win) s.gamblePot *= 2;
      this.g.sfx.play(m.win ? 'win' : 'lose');
      FR.UI.showGamble();
    },

    /* ---------- 帧更新 ---------- */

    update: function (dt) {
      FR.UI.updateButtons();
      var s = this.state;
      if (s.phase === 'spinning' && s.chase) {
        var c = s.chase;
        c.t += dt;
        var p = Math.min(1, c.t / c.dur);
        var e = 1 - Math.pow(1 - p, 3); // easeOutCubic：先快后慢
        var idx = Math.min(c.steps, Math.floor(e * c.steps));
        var lit = (c.from + idx) % 24;
        if (lit !== c.cur) {
          c.cur = lit;
          if (p < 1) this.g.sfx.play('click', { volume: 0.18, pitch: 1.6 });
          FR.UI.setChaseLit(lit);
        }
        if (p >= 1) this.finishChase();
      }
    },

    exit: function () { location.href = '/'; }
  };

  FR.App = App;
  FR.SYMS = SYMS;
})(window);
