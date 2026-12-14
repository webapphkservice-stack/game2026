/* 赛马流程：连接服务端、下注、赛果动画时间轴与结算展示 */
(function (root) {
  'use strict';

  var SM = root.SM || (root.SM = {});

  var App = {
    g: null,
    state: null,
    ws: null,
    wsOpen: false,

    init: function (g) {
      this.g = g;
      this.state = this.freshState();
      SM.UI.init(g, this);
      this.fetchCoins();
      this.connect();
    },

    freshState: function () {
      return {
        phase: 'connecting', // connecting / lobby / racing / result
        coins: null,
        race: null,          // {horses:[{id,name,color,odds}]}
        pendingRace: null,   // 动画期间收到的新一场
        pick: null,          // 已选马 id
        amount: 25,          // 下注档位
        result: null,        // {ranking, horseId, horseName, odds, bet, payout, delta}
        anim: null,          // {t, horses:[{id, ft, seed}], total}
        resultShown: false
      };
    },

    fetchCoins: function () {
      var self = this;
      fetch('/api/auth/me', { credentials: 'include' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (me) {
          if (me && typeof me.coins === 'number') {
            self.state.coins = me.coins;
            SM.UI.syncCoins();
          }
        })
        .catch(function () {});
    },

    connect: function () {
      var self = this;
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws;
      try { ws = new WebSocket(proto + location.host + '/saima/ws'); }
      catch (e) { SM.UI.toast('无法连接服务器'); return; }
      this.ws = ws;
      ws.onopen = function () {
        self.wsOpen = true;
        self.send({ t: 'hello', name: '玩家' });
      };
      ws.onmessage = function (ev) {
        var m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        self.onMessage(m);
      };
      ws.onclose = function () {
        if (self.ws !== ws) return;
        self.wsOpen = false;
        if (self.state.phase !== 'connecting') SM.UI.toast('连接断开，正在重连…');
        setTimeout(function () { if (self.ws === ws) self.connect(); }, 2000);
      };
      ws.onerror = function () {};
    },

    send: function (obj) {
      if (this.wsOpen) this.ws.send(JSON.stringify(obj));
    },

    applyRace: function (m) {
      var s = this.state;
      s.race = m;
      s.pick = null;
      s.result = null;
      s.anim = null;
      s.pendingRace = null;
      s.raceId = m.raceId || s.raceId || null;
      s.raceLocked = !!m.locked;
      s.phase = m.locked ? 'racing' : 'lobby';
      SM.UI.clearOverlay();
      SM.UI.sync();
    },

    onMessage: function (m) {
      var s = this.state;
      if (m.t === 'race') {
        if (s.phase === 'racing') s.pendingRace = m; // 动画中先缓存
        else this.applyRace(m);
      } else if (m.t === 'result') {
        s.result = m;
        s.phase = 'racing';
        this.buildAnim(m);
        SM.UI.clearOverlay();
        SM.UI.sync();
        SM.UI.toast(m.bet + ' 金币押 ' + m.horseName + '，比赛开始！');
      } else if (m.t === 'error') {
        SM.UI.toast(m.message || '操作失败');
      }
    },

    // 名次 → 各马到达时间（第 1 名先到，间隔随机）
    buildAnim: function (result) {
      var horses = [];
      var ranking = result.ranking;
      var t = 15.5;
      for (var i = 0; i < ranking.length; i++) {
        horses.push({ id: ranking[i], ft: t + Math.random() * 0.4, seed: Math.random() * 6.28 });
        t = t + 0.7 + Math.random() * 0.5;
      }
      this.state.anim = { t: 0, horses: horses, total: t + 0.8 };
      this.state.resultShown = false;
    },

    placeBet: function (horseId, amount) {
      var s = this.state;
      if (s.phase !== 'lobby' || !this.wsOpen) return;
      s.pick = horseId;
      s.amount = amount;
      this.send({ t: 'bet', raceId: s.raceId, horseId: horseId, amount: amount });
    },

    nextRace: function () {
      var s = this.state;
      if (!this.wsOpen) { SM.UI.toast('连接中，请稍候'); return; }
      // 由服务端确认开启新场次，避免本地提前进入可下注状态
      this.send({ t: 'nextRace' });
    },

    update: function (dt) {
      var s = this.state;
      if (s.phase === 'racing' && s.anim) {
        s.anim.t += dt;
        if (!s.resultShown && s.anim.t >= s.anim.total) {
          s.resultShown = true;
          s.phase = 'result';
          if (s.result && typeof s.result.delta === 'number' && s.coins !== null) {
            s.coins = Math.max(0, s.coins + s.result.delta);
            SM.UI.syncCoins();
          }
          SM.UI.showResult(s.result);
        }
      }
      SM.UI.update(dt);
    },

    // 每马进度：主进度线性 + 小幅正弦波动（单调不倒退，临近终点波动收敛）
    pace: function (t, ft, seed) {
      var x = Math.min(1, t / ft);
      if (x >= 1) return 1;
      var wob = 0.05 * Math.sin(x * 8 + seed);
      return Math.max(0, Math.min(1, x + wob * (1 - x)));
    },

    exit: function () { location.href = '/'; }
  };

  SM.App = App;
})(window);
