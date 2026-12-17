/* 大富翁界面：环形棋盘 / 棋子 / 骰子 / 玩家面板 / 购买与结算弹层，横竖屏自适应 */
(function (root) {
  'use strict';

  var DFW = root.DFW || (root.DFW = {});

  var C = {
    bgTop: 0x102438,
    bgBottom: 0x07121d,
    gold: 0xe9c46a,
    goldSoft: 0xffe9b0,
    text: 0xeaf2fb,
    dim: 0x8fa6bb,
    panel: 0x0e1f31,
    danger: 0xe06a5a,
    good: 0x6fdc8c
  };

  var PCOLORS = [0xe2564a, 0x4f8ef7, 0xf2b544];
  var PNAMES = ['你', '阿福', '小美'];
  var PSHORT = ['你', '福', '美'];

  var TYPE_NAMES = {
    go: '起点', chance: '机会', tax: '税', jail: '监狱',
    gotojail: '入狱', parking: '免费停车'
  };

  var REASONS = {
    last: ['两位电脑对手相继破产', '你已破产出局'],
    bankrupt: ['对手破产，你垄断全城', '你已破产出局'],
    rounds: ['回合用尽，总资产领先', '回合用尽，总资产落后']
  };

  function groupColor(price) {
    if (price <= 60) return 0x8d6e63;
    if (price <= 120) return 0x81d4fa;
    if (price <= 180) return 0xf06292;
    if (price <= 220) return 0xffb74d;
    if (price <= 260) return 0xe57373;
    if (price <= 300) return 0xffd54f;
    return 0x4db6ac;
  }

  // 按中英文显示宽度截断动态日志，避免长文本伸出面板。
  function clipText(text, maxUnits) {
    text = String(text == null ? '' : text);
    var units = 0, out = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      var w = ch.charCodeAt(0) > 255 ? 2 : 1;
      if (units + w > maxUnits) return out + '…';
      units += w;
      out += ch;
    }
    return out;
  }

  function propertyWorth(players, cells, playerId) {
    var p = players && players[playerId];
    if (!p || !p.props) return 0;
    var total = 0;
    for (var i = 0; i < p.props.length; i++) {
      var cell = cells[p.props[i]];
      total += cell && cell.price ? cell.price : 0;
    }
    return total;
  }

  function drawPips(gg, cx, cy, sz, n, color) {
    var sets = {
      1: [[0, 0]],
      2: [[-1, -1], [1, 1]],
      3: [[-1, -1], [0, 0], [1, 1]],
      4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
      5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
      6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
    };
    var pts = sets[n] || [];
    var o = sz * 0.24;
    var r = Math.max(1.4, sz * 0.078);
    gg.beginFill(color, 1);
    for (var i = 0; i < pts.length; i++) {
      gg.drawCircle(cx + pts[i][0] * o, cy + pts[i][1] * o, r);
    }
    gg.endFill();
  }

  var UI = {
    g: null,
    app: null,
    W: 0,
    H: 0,
    landscape: true,
    padL: 0,
    padR: 0,
    padT: 0,
    padB: 0,
    usableW: 0,
    cx: 0,
    panelW: 0,
    panelH: 0,
    panelCx: 0,
    panelCy: 0,
    boardSize: 0,
    cs: 40,
    boardCx: 0,
    boardCy: 0,
    cells: [],
    cellTexts: [],
    cellPrices: [],
    tokens: [],
    anims: [],
    rowW: 0,
    rowH: 0,
    overlayNodes: [],
    menuOpen: false,
    menuBetChips: null,
    buyNodes: [],
    buyOpen: false,
    buttons: [],
    reduceMotion: false,
    dicePop: 0,
    diceAnim: null,
    diceNodes: [],
    pendingMoves: [null, null, null],
    lastDiceKey: '',
    scene3d: null,
    sceneLoading: null,
    mode3d: false,
    sceneFailed: false,
    refs: {},
    toastNode: null,
    toastBg: null,
    toastUntil: 0,

    init: function (g, app) {
      var sz = this.realSize(g);
      this.g = g;
      this.app = app;
      this.W = sz.w;
      this.H = sz.h;
      this.landscape = this.W / this.H > 1.02;
      this.cells = [];
      this.cellTexts = [];
      this.cellPrices = [];
      this.tokens = [];
      this.anims = [null, null, null];
      this.diceAnim = null;
      this.diceNodes = [];
      this.pendingMoves = [null, null, null];
      this.overlayNodes = [];
      this.buyNodes = [];
      this.buttons = [];
      this.lastDiceKey = '';
      this.reduceMotion = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
      this.refs = {};

      this.buildBackground();
      this.buildBoard();
      this.buildBar();
      this.buildPanel();
      this.buildToast();
      this.layout();
      this.sync();
      this.initViewMode();
    },

    initViewMode: function () {
      var preference = null;
      try { preference = root.localStorage.getItem('dfw-view'); } catch (e) {}
      var forcedClassic = /[?&](classic|2d)=1/.test(root.location.search);
      var forced3d = /[?&]3d=1/.test(root.location.search);
      this.mode3d = !forcedClassic && (forced3d || preference !== '2d');
      this.syncViewToggle();
      if (this.mode3d) this.enable3d(true);
    },

    syncViewToggle: function () {
      if (!this.refs.viewBtn) return;
      this.refs.viewBtn.label.text = this.sceneLoading ? '3D 加载中' : this.mode3d ? '经典棋盘' : '3D 棋盘';
    },

    enable3d: function (silent) {
      var self = this;
      if (this.scene3d) {
        this.mode3d = true;
        this.applySceneVisibility();
        this.syncViewToggle();
        return;
      }
      if (this.sceneFailed) {
        this.mode3d = false;
        this.applySceneVisibility();
        this.syncViewToggle();
        if (!silent) this.toast('当前设备无法开启 3D，已使用经典棋盘');
        return;
      }
      this.mode3d = true;
      this.syncViewToggle();
      if (this.sceneLoading) return;
      this.sceneLoading = import('./scene3d.js').then(function (mod) {
        if (!self.mode3d) return;
        var host = document.getElementById('scene3d');
        if (!host) {
          host = document.createElement('div');
          host.id = 'scene3d';
          document.body.appendChild(host);
        }
        host.hidden = false;
        self.scene3d = new mod.BoardScene3D(host, {
          cells: self.cells,
          mobile: !self.landscape || self.W < 900,
          game: self.g,
          onPick: function (index) { self.showCellDetail(index); },
        });
        self.bindScenePicking();
        self.scene3d.sync(self.app.state, self);
        self.positionScene();
        self.applySceneVisibility();
        self.syncViewToggle();
      }).catch(function (error) {
        self.sceneFailed = true;
        self.sceneError = error && (error.stack || error.message) || String(error);
        console.warn('3D 场景初始化失败', error);
        self.mode3d = false;
        self.applySceneVisibility();
        self.syncViewToggle();
        if (!silent || error) self.toast('3D 加载失败，已切换经典棋盘');
      }).finally(function () {
        self.sceneLoading = null;
        self.syncViewToggle();
      });
    },

    disable3d: function () {
      this.mode3d = false;
      if (this.scene3d) this.scene3d.dispose();
      this.scene3d = null;
      var host = document.getElementById('scene3d');
      if (host) host.hidden = true;
      this.applySceneVisibility();
      this.syncViewToggle();
    },

    toggleView: function () {
      if (this.mode3d) {
        this.disable3d();
        try { root.localStorage.setItem('dfw-view', '2d'); } catch (e) {}
        this.toast('已切换为经典棋盘');
      } else {
        try { root.localStorage.setItem('dfw-view', '3d'); } catch (e) {}
        this.enable3d(false);
      }
    },

    applySceneVisibility: function () {
      var on = !!this.mode3d && !!this.scene3d;
      if (this.refs.boardBg) this.refs.boardBg.visible = !on;
      if (this.refs.bg) this.refs.bg.visible = !on;
      if (this.refs.turnGlow) this.refs.turnGlow.visible = !on;
      if (this.refs.centerTitle) this.refs.centerTitle.visible = !on;
      if (this.refs.centerSub) this.refs.centerSub.visible = !on;
      if (this.refs.centerTip) this.refs.centerTip.visible = !on;
      for (var i = 0; i < this.cellTexts.length; i++) {
        this.cellTexts[i].visible = !on;
        this.cellPrices[i].visible = !on;
      }
      for (var t = 0; t < this.tokens.length; t++) this.tokens[t].visible = !on;
      // 骰子是棋盘中央的独立 UI，2D/3D 共用同一套掷骰动画。
      if (this.refs.dice) this.refs.dice.visible = true;
      if (this.refs.diceSum) this.refs.diceSum.visible = true;
      this.positionDice();
      if (on) this.syncTokens();
    },

    positionDice: function () {
      if (!this.refs.dice || !this.refs.diceSum) return;
      var on3d = !!this.mode3d && !!this.scene3d;
      // 3D 棋盘没有中央标题，骰子可放在视觉中心；2D 需给标题和副标题留位。
      this.refs.dice.x = this.boardCx;
      this.refs.dice.y = this.boardCy + this.cs * (on3d ? -0.08 : 0.70);
      this.refs.diceSum.x = this.boardCx;
      this.refs.diceSum.y = this.boardCy + this.cs * (on3d ? 0.66 : 1.47);
      this.refs.diceSum.size = Math.max(10, this.cs * 0.18);
    },

    bindScenePicking: function () {
      if (this.scenePickBound || !this.g.canvas) return;
      this.scenePickBound = true;
      var self = this;
      this.g.canvas.addEventListener('pointerup', function (event) {
        if (!self.scene3d || !self.mode3d || self.buyOpen || self.overlayNodes.length) return;
        var sr = self.scene3d.container.getBoundingClientRect();
        if (event.clientX < sr.left || event.clientX > sr.right || event.clientY < sr.top || event.clientY > sr.bottom) return;
        self.scene3d.pick({
          clientX: event.clientX,
          clientY: event.clientY,
        });
      }, { passive: true });
    },

    positionScene: function () {
      if (!this.scene3d) return;
      var pad = this.cs * 0.10;
      var rect = {
        x: this.boardCx - this.boardSize / 2 - pad,
        y: this.boardCy - this.boardSize / 2 - pad,
        w: this.boardSize + pad * 2,
        h: this.boardSize + pad * 2,
      };
      this.sceneRect = rect;
      this.scene3d.setRegion(rect);
    },

    showCellDetail: function (index) {
      var cell = this.cells[index];
      if (!cell) return;
      var owner = this.app.state.owner && this.app.state.owner[index];
      var ownerName = owner !== undefined && PNAMES[owner] ? PNAMES[owner] + ' · ' : '无主 · ';
      var text = cell.t === 'prop'
        ? cell.name + ' · ' + ownerName + '地价 ' + cell.price + ' · 租金 ' + cell.rent
        : cell.name;
      this.toast(text, cell.t === 'prop');
    },

    realSize: function (g) {
      var w, h;
      try {
        if (g.screen && g.screen.width) { w = g.screen.width; h = g.screen.height; }
        else { w = g.width; h = g.height; }
      } catch (e) { w = g.width; h = g.height; }
      if (!w || !h) { w = g.width; h = g.height; }
      return { w: w, h: h };
    },

    /* ---------- 构建 ---------- */

    buildBackground: function () {
      this.refs.bg = this.g.sprite(function () {}, this.g.world);
    },

    buildBoard: function () {
      var g = this.g, self = this;
      this.refs.boardBg = g.sprite(function () {}, g.ui);
      this.refs.turnGlow = g.sprite(function () {}, g.ui);
      this.refs.centerTitle = g.text('大 富 翁', {
        x: 0, y: 0, size: 40, color: C.gold, align: 'center', baseline: 'middle', bold: true
      });
      this.refs.centerSub = g.text('ATLANTIC CITY', {
        x: 0, y: 0, size: 14, color: C.dim, align: 'center', baseline: 'middle'
      });
      this.refs.centerTip = g.text('掷骰前进 · 买地收租', {
        x: 0, y: 0, size: 13, color: C.dim, align: 'center', baseline: 'middle'
      });
      this.refs.dice = g.sprite(function () {}, g.ui);
      // 每枚骰子独立容器：翻滚、弹跳和落定缩放互不影响。
      for (var dn = 0; dn < 2; dn++) {
        this.diceNodes.push(g.sprite(function () {}, this.refs.dice));
      }
      this.refs.diceSum = g.text('', {
        x: 0, y: 0, size: 16, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true
      });

      for (var i = 0; i < 3; i++) {
        (function (idx) {
          var sp = g.sprite(function () {}, g.ui);
          sp.__label = g.text(PSHORT[idx], {
            x: 0, y: 0, size: 12, color: 0xffffff, align: 'center', baseline: 'middle', bold: true, layer: sp
          });
          sp.visible = false;
          self.tokens.push(sp);
        })(i);
      }
    },

    buildBar: function () {
      var g = this.g, self = this;
      this.refs.bar = g.sprite(function () {}, g.ui);
      this.refs.title = g.text('大富翁', { x: 34, y: 26, size: 24, color: C.gold, bold: true });

      this.refs.coinsBadge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.22).drawRoundRect(-70, -15, 140, 30, 15).endFill();
        gg.lineStyle(1.3, C.gold, 0.85).drawRoundRect(-70, -15, 140, 30, 15);
        gg.lineStyle();
      }, g.ui);
      this.refs.coinsText = g.text('💰 --', {
        x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: this.refs.coinsBadge
      });
      this.refs.viewBtn = this.makeButton('3D 棋盘', 96, 36, {
        fill: 0x173247, stroke: 0x4d7890, color: C.goldSoft, size: 13,
        onTap: function () { self.toggleView(); }
      });
      this.refs.lobbyBtn = this.makeButton('大厅', 82, 36, {
        fill: 0x1b2c3f, stroke: 0x3d556e, color: C.text, size: 15,
        onTap: function () { self.app.exit(); }
      });
    },

    buildPanel: function () {
      var g = this.g, self = this;
      this.refs.panelBg = g.sprite(function () {}, g.ui);
      this.refs.heading = g.text('对局信息', {
        x: 0, y: 0, size: 16, color: C.gold, align: 'center', bold: true
      });

      this.refs.rows = [];
      for (var i = 0; i < 3; i++) {
        var bg = g.sprite(function () {}, g.ui);
        var nameText = g.text(PNAMES[i], {
          x: 0, y: 0, size: 16, color: PCOLORS[i], align: 'left', baseline: 'middle', bold: true
        });
        var cashText = g.text('金币 --', {
          x: 0, y: 0, size: 15, color: C.text, align: 'right', baseline: 'middle', bold: true
        });
        var propsText = g.text('地产 0', {
          x: 0, y: 0, size: 12, color: C.dim, align: 'left', baseline: 'middle'
        });
        var worthText = g.text('总资产 --', {
          x: 0, y: 0, size: 11, color: C.dim, align: 'right', baseline: 'middle'
        });
        this.refs.rows.push({ bg: bg, name: nameText, cash: cashText, props: propsText, worth: worthText });
      }

      this.refs.info = g.text('第 1 轮 · 底注 25', {
        x: 0, y: 0, size: 12, color: C.dim, align: 'center'
      });
      this.refs.statusBg = g.sprite(function () {}, g.ui);
      this.refs.statusText = g.text('等待开始', {
        x: 0, y: 0, size: 16, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true
      });
      this.refs.statusHint = g.text('选择押注后开局', {
        x: 0, y: 0, size: 11, color: C.dim, align: 'center', baseline: 'middle'
      });
      this.refs.rollBtn = this.makeButton('掷骰子', 200, 54, {
        fill: C.gold, color: 0x241a08, size: 19, bold: true,
        onTap: function () { self.app.roll(); }
      });
      this.refs.restartBtn = this.makeButton('重开', 88, 48, {
        fill: 0x1b2c3f, stroke: 0x3d556e, color: C.text, size: 14,
        onTap: function () { self.app.backToMenu(); }
      });
      this.refs.logTitle = g.text('最近动态', {
        x: 0, y: 0, size: 12, color: C.gold, bold: true
      });
      this.refs.logLines = [];
      for (var k = 0; k < 4; k++) {
        this.refs.logLines.push(g.text('', {
          x: 0, y: 0, size: 12, color: C.dim
        }));
      }
      this.refs.deedTitle = g.text('我的地产', {
        x: 0, y: 0, size: 12, color: C.gold, bold: true
      });
      this.refs.deedLines = [];
      for (var d = 0; d < 4; d++) {
        this.refs.deedLines.push(g.text('', {
          x: 0, y: 0, size: 11, color: C.dim
        }));
      }
      this.refs.ruleHint = g.text('经过起点 +200 · 地产按买入价计入总资产', {
        x: 0, y: 0, size: 10, color: 0x6f879d, align: 'center', baseline: 'middle'
      });
    },

    buildToast: function () {
      this.toastBg = this.g.sprite(function () {}, this.g.ui);
      this.toastBg.visible = false;
      this.toastNode = this.g.text('', {
        x: 0, y: 0, size: 15, color: 0xffffff, align: 'center', baseline: 'middle'
      });
      this.toastNode.visible = false;
    },

    makeButton: function (label, w, h, opts, layer) {
      var g = this.g;
      var parent = layer || g.ui;
      var sp = g.sprite(function () {}, parent);
      sp.__w = w;
      sp.__h = h;
      sp.__opts = opts;
      sp.label = g.text(label, {
        x: 0, y: 0, size: opts.size || 16, color: opts.color || 0xffffff,
        align: 'center', baseline: 'middle', bold: !!opts.bold, layer: sp
      });
      sp.touchChildren = false;
      sp.__hover = false;
      sp.__pressed = false;
      this.redrawButton(sp, true);
      g.onTap(sp, function () {
        if (sp.__enabled === false) return;
        g.sfx.play('click', { volume: 0.3, pitch: 1 });
        opts.onTap();
      });
      this.buttons.push(sp);
      return sp;
    },

    setButtonSize: function (sp, w, h, size) {
      if (!sp) return;
      sp.__w = w;
      sp.__h = h;
      if (size) sp.label.size = size;
      this.redrawButton(sp, sp.__enabled !== false);
    },

    redrawButton: function (sp, on) {
      sp.__enabled = on;
      var o = sp.__opts || {};
      var w = sp.__w, h = sp.__h;
      var fill = on ? (o.fill != null ? o.fill : 0x2a3b4f) : 0x22303f;
      var gg = sp.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.3).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, h / 2).endFill();
      gg.beginFill(fill, 1).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      if (o.stroke) {
        gg.lineStyle(1.3, on ? o.stroke : 0x3a4c60, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
        gg.lineStyle();
      }
      sp.label.color = on ? (o.color != null ? o.color : 0xffffff) : 0x6b7f92;
    },

    makeChip: function (label, w, h, layer, onTap) {
      var g = this.g;
      var chip = g.sprite(function () {}, layer);
      chip.__w = w;
      chip.__h = h;
      chip.__label = g.text(label, {
        x: 0, y: 0, size: 17, color: C.text, align: 'center', baseline: 'middle', bold: true, layer: chip
      });
      chip.touchChildren = false;
      chip.__enabled = true;
      chip.__hover = false;
      chip.__pressed = false;
      g.onTap(chip, function () {
        g.sfx.play('click', { volume: 0.3, pitch: 1 });
        onTap();
      });
      this.redrawChip(chip, false);
      this.buttons.push(chip);
      return chip;
    },

    redrawChip: function (chip, on) {
      var w = chip.__w, h = chip.__h;
      var gg = chip.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.25).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, 11).endFill();
      gg.beginFill(on ? C.gold : 0x15283b, 1).drawRoundRect(-w / 2, -h / 2, w, h, 11).endFill();
      gg.lineStyle(1.4, on ? 0xffe1a0 : 0x3d556e, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 11);
      gg.lineStyle();
      chip.__label.color = on ? 0x2a1e05 : C.text;
    },

    /* ---------- 棋盘数据 ---------- */

    setBoard: function (cells) {
      if (!cells || !cells.length) return;
      this.cells = cells;
      if (this.cellTexts.length) return;
      var g = this.g;
      for (var i = 0; i < cells.length; i++) {
        var cell = cells[i];
        var labelColor = cell.t === 'prop' ? 0xf2f7ff
          : cell.t === 'go' ? 0xbdf5d3
          : cell.t === 'chance' ? 0xffe9a8
          : cell.t === 'tax' ? 0xffc9c0
          : cell.t === 'jail' ? 0xc7d6e6
          : cell.t === 'gotojail' ? 0xffc2c2
          : 0xbdeee8;
        var label = g.text(cell.short, {
          x: 0, y: 0, size: 14, color: labelColor, align: 'center', baseline: 'middle',
          bold: cell.t !== 'prop'
        });
        var priceText = '';
        if (cell.t === 'prop') priceText = String(cell.price);
        else if (cell.t === 'tax') priceText = '-' + cell.amount;
        else if (cell.t === 'go') priceText = '起点';
        else if (cell.t === 'jail') priceText = '探监';
        else if (cell.t === 'parking') priceText = '免费';
        else if (cell.t === 'gotojail') priceText = '进监狱';
        else if (cell.t === 'chance') priceText = '机会';
        var price = g.text(priceText, {
          x: 0, y: 0, size: 11, color: C.dim, align: 'center', baseline: 'middle'
        });
        this.cellTexts.push(label);
        this.cellPrices.push(price);
      }
      this.layout();
      if (this.scene3d) this.scene3d.setBoardCells(cells);
    },

    cellData: function (idx) {
      return this.cells[idx] || null;
    },

    /* ---------- 几何 ---------- */

    computeGeo: function () {
      var W = this.W, H = this.H;
      var padT = this.padT, padB = this.padB;
      this.compact = this.landscape && H < 650;
      this.tiny = this.landscape && H < 480;
      if (!this.landscape) {
        this.panelW = this.usableW - 20;
        this.panelH = 226;
        var panelBottom = H - padB - 10;
        var panelTop = panelBottom - this.panelH;
        this.panelCx = this.cx;
        this.panelCy = panelTop + this.panelH / 2;
        var areaTop = padT + 78;
        var areaBottom = panelTop - 8;
        this.boardSize = Math.max(140, Math.min(this.usableW - 12, areaBottom - areaTop));
        this.boardCx = this.cx;
        this.boardCy = areaTop + (areaBottom - areaTop) / 2;
      } else {
        this.panelW = this.compact ? (this.tiny ? 300 : 326) : 360;
        this.panelH = Math.max(this.tiny ? 214 : 220, H - padT - padB - (this.compact ? 76 : 94));
        this.panelCx = W - this.padR - 14 - this.panelW / 2;
        this.panelCy = padT + (this.compact ? 64 : 78) + this.panelH / 2;
        var areaL = this.padL + 12;
        var areaR = this.panelCx - this.panelW / 2 - 18;
        var areaT = padT + (this.compact ? 68 : 84);
        var areaB = H - padB - 14;
        this.boardSize = Math.max(160, Math.min(areaR - areaL, areaB - areaT));
        this.boardCx = (areaL + areaR) / 2;
        this.boardCy = (areaT + areaB) / 2;
      }
      this.cs = this.boardSize / 8;
    },

    cellPos: function (idx) {
      var r, c;
      if (idx <= 7) { r = 7; c = 7 - idx; }
      else if (idx <= 14) { r = 7 - (idx - 7); c = 0; }
      else if (idx <= 21) { r = 0; c = idx - 14; }
      else { r = idx - 21; c = 7; }
      return {
        x: this.boardCx - this.boardSize / 2 + (c + 0.5) * this.cs,
        y: this.boardCy - this.boardSize / 2 + (r + 0.5) * this.cs,
        r: r,
        c: c
      };
    },

    tokenPos: function (playerId, cellIdx) {
      var p = this.cellPos(cellIdx);
      var offs = [[-0.19, -0.15], [0.19, -0.15], [0, 0.18]];
      var o = offs[playerId] || [0, 0];
      return { x: p.x + o[0] * this.cs, y: p.y + o[1] * this.cs };
    },

    /* ---------- 布局 ---------- */

    layout: function () {
      var sz = this.realSize(this.g);
      this.W = sz.w;
      this.H = sz.h;
      this.landscape = this.W / this.H > 1.02;
      var W = this.W, H = this.H;
      var sf = this.g.safe || { x: 0, y: 0, width: W, height: H };
      this.padL = Math.max(0, sf.x);
      this.padT = Math.max(0, sf.y);
      this.padR = W - sf.x - sf.width;
      this.padB = H - sf.y - sf.height;
      this.usableW = W - sf.x - this.padR;
      this.cx = sf.x + this.usableW / 2;
      this.safeCy = this.padT + (H - this.padT - this.padB) / 2;

      this.finishAllAnims();
      this.computeGeo();

      this.redrawBg();
      this.refs.bg.visible = !this.mode3d || !this.scene3d;
      this.redrawBar();
      this.redrawPanel();
      this.positionNodes();
      this.syncRows();
      this.syncRoll();
      this.syncLog();
      this.redrawBoard();
      this.redrawTokens();
      this.syncTokens();
      this.syncDice();
      this.positionScene();
      if (this.scene3d) {
        this.scene3d.options.mobile = !this.landscape || W < 900;
        this.scene3d.resize();
        this.scene3d.sync(this.app.state, this);
      }
      this.applySceneVisibility();
      this.layoutOverlay();
      this.layoutBuy();
    },

    positionNodes: function () {
      var cs = this.cs;
      this.refs.boardBg.x = this.boardCx;
      this.refs.boardBg.y = this.boardCy;

      this.refs.centerTitle.x = this.boardCx;
      this.refs.centerTitle.y = this.boardCy - cs * 1.15;
      this.refs.centerTitle.size = Math.max(20, cs * 0.5);
      this.refs.centerSub.x = this.boardCx;
      this.refs.centerSub.y = this.boardCy - cs * 0.52;
      this.refs.centerSub.size = Math.max(9, cs * 0.16);
      this.refs.centerTip.x = this.boardCx;
      this.refs.centerTip.y = this.boardCy + cs * 1.88;
      this.refs.centerTip.size = Math.max(9, cs * 0.14);
      this.refs.centerTip.text = this.landscape ? '买地收租 · 让对手破产' : '买地收租';

      this.positionDice();

      for (var i = 0; i < this.cellTexts.length; i++) {
        var p = this.cellPos(i);
        var cell = this.cells[i];
        var isProp = cell && cell.t === 'prop';
        var len = cell && cell.short ? cell.short.length : 2;
        var nameSize = len >= 5 ? cs * 0.135 : len >= 4 ? cs * 0.155 : cs * 0.185;
        var label = this.cellTexts[i];
        var price = this.cellPrices[i];
        label.x = p.x;
        label.y = p.y - cs * (isProp ? 0.06 : 0.12);
        label.size = Math.max(8, isProp ? nameSize : cs * 0.24);
        price.x = p.x;
        price.y = p.y + cs * (isProp ? 0.30 : 0.20);
        price.size = Math.max(7, cs * 0.125);
      }

      // 顶栏
      this.refs.title.x = this.padL + 30;
      this.refs.title.y = this.padT + 24;
      this.refs.title.size = this.landscape ? 24 : 22;
      this.refs.lobbyBtn.x = this.W - this.padR - 68;
      this.refs.lobbyBtn.y = this.padT + 38;
      this.refs.viewBtn.x = this.refs.lobbyBtn.x - 100;
      this.refs.viewBtn.y = this.padT + 38;
      this.refs.coinsBadge.x = this.refs.viewBtn.x - 126;
      this.refs.coinsBadge.y = this.padT + 38;
      this.refs.coinsText.size = 14;

      // 面板
      this.refs.panelBg.x = this.panelCx;
      this.refs.panelBg.y = this.panelCy;
      var top = this.panelCy - this.panelH / 2;
      var left = this.panelCx - this.panelW / 2;
      this.panelTop = top;

      var sizeMode = !this.landscape ? 'portrait' : this.tiny ? 'tiny' : 'regular';
      if (this.__buttonSizeMode !== sizeMode) {
        var tiny = sizeMode === 'tiny';
        this.setButtonSize(this.refs.rollBtn, tiny ? 184 : 200, tiny ? 44 : 54, tiny ? 16 : 19);
        this.setButtonSize(this.refs.restartBtn, tiny ? 76 : 88, 48, tiny ? 13 : 14);
        this.__buttonSizeMode = sizeMode;
      }

      if (!this.landscape) {
        this.refs.heading.visible = false;
        this.refs.logTitle.visible = false;
        this.refs.deedTitle.visible = false;
        this.refs.statusHint.visible = false;
        this.refs.ruleHint.visible = false;
        this.showDeeds = false;
        this.rowW = (this.panelW - 20 - 16) / 3;
        this.rowH = 60;
        var rowsTop = top + 10;
        for (var r = 0; r < 3; r++) {
          var rx = left + 10 + this.rowW / 2 + r * (this.rowW + 8);
          var ry = rowsTop + this.rowH / 2;
          var row = this.refs.rows[r];
          row.bg.x = rx;
          row.bg.y = ry;
          row.name.x = rx - this.rowW / 2 + 11;
          row.name.y = ry - 17;
          row.name.size = 12;
          row.cash.x = rx + this.rowW / 2 - 10;
          row.cash.y = ry - 17;
          row.cash.size = 11;
          row.props.x = rx - this.rowW / 2 + 11;
          row.props.y = ry + 13;
          row.props.size = 10;
          row.props.visible = true;
          row.worth.visible = false;
        }
        this.refs.info.x = this.panelCx;
        this.refs.info.y = top + 75;
        this.refs.info.size = 11;
        this.statusW = this.panelW - 44;
        this.statusH = 28;
        this.statusX = this.panelCx;
        this.statusY = top + 101;
        this.refs.statusText.x = this.statusX;
        this.refs.statusText.y = this.statusY;
        this.refs.statusText.size = 14;
        this.refs.rollBtn.x = this.panelCx - 62;
        this.refs.rollBtn.y = top + 145;
        this.refs.restartBtn.x = this.panelCx + 128;
        this.refs.restartBtn.y = top + 145;
        for (var k = 0; k < this.refs.logLines.length; k++) {
          var line = this.refs.logLines[k];
          line.visible = k === 0;
          line.x = left + 18;
          line.y = top + 185;
          line.size = 10.5;
        }
      } else {
        this.refs.heading.visible = !this.tiny;
        this.refs.logTitle.visible = !this.tiny;
        this.refs.statusHint.visible = !this.tiny;
        this.refs.heading.x = this.panelCx;
        this.refs.heading.y = top + 25;
        this.rowW = this.panelW - 32;
        this.rowH = this.tiny ? 42 : this.compact ? 54 : 62;
        var rowsTop2 = top + (this.tiny ? 36 : this.compact ? 44 : 54);
        for (var r2 = 0; r2 < 3; r2++) {
          var cy = rowsTop2 + r2 * (this.rowH + 8) + this.rowH / 2;
          var row2 = this.refs.rows[r2];
          row2.bg.x = this.panelCx;
          row2.bg.y = cy;
          row2.name.x = left + 30;
          row2.name.y = cy - (this.tiny ? 0 : 12);
          row2.name.size = this.tiny ? 13 : 15;
          row2.cash.x = left + this.rowW - 24;
          row2.cash.y = cy - (this.tiny ? 0 : 12);
          row2.cash.size = this.tiny ? 12 : 14;
          row2.props.x = left + 30;
          row2.props.y = cy + 13;
          row2.props.size = 11.5;
          row2.props.visible = !this.tiny;
          row2.worth.x = left + this.rowW - 24;
          row2.worth.y = cy + 13;
          row2.worth.size = 11;
          row2.worth.visible = !this.tiny && !this.compact;
        }
        var rowsBottom = rowsTop2 + 3 * (this.rowH + 8) - 8;
        var infoY = rowsBottom + (this.tiny ? 16 : 14);
        this.refs.info.x = this.panelCx;
        this.refs.info.y = infoY;
        this.refs.info.size = 12;
        this.statusW = this.panelW - 52;
        this.statusH = this.tiny ? 28 : 32;
        this.statusX = this.panelCx;
        this.statusY = infoY + (this.tiny ? 29 : 31);
        this.refs.statusText.x = this.statusX;
        this.refs.statusText.y = this.statusY;
        this.refs.statusText.size = this.tiny ? 14 : 16;
        this.refs.statusHint.visible = !this.tiny;
        this.refs.statusHint.x = this.panelCx;
        this.refs.statusHint.y = infoY + 53;
        this.refs.statusHint.size = 10.5;
        this.refs.rollBtn.x = this.panelCx - (this.tiny ? 48 : 52);
        this.refs.rollBtn.y = infoY + (this.tiny ? 68 : 91);
        this.refs.restartBtn.x = this.panelCx + (this.tiny ? 96 : 106);
        this.refs.restartBtn.y = this.refs.rollBtn.y;
        this.refs.logTitle.visible = !this.tiny;
        this.refs.logTitle.x = left + 24;
        this.refs.logTitle.y = infoY + 135;
        for (var k2 = 0; k2 < this.refs.logLines.length; k2++) {
          var line2 = this.refs.logLines[k2];
          line2.x = left + 24;
          line2.y = infoY + (this.tiny ? 98 : 160) + k2 * (this.compact ? 18 : 20);
          line2.size = this.compact ? 11 : 11.5;
        }

        this.showDeeds = !this.compact && this.panelH >= 560;
        this.refs.deedTitle.visible = this.showDeeds;
        this.refs.deedTitle.x = left + 24;
        this.refs.deedTitle.y = infoY + 250;
        for (var d = 0; d < this.refs.deedLines.length; d++) {
          var deed = this.refs.deedLines[d];
          deed.x = left + 24;
          deed.y = infoY + 276 + d * 19;
          deed.size = 11;
        }
        this.refs.ruleHint.visible = this.showDeeds;
        this.refs.ruleHint.x = this.panelCx;
        this.refs.ruleHint.y = top + this.panelH - 22;
        this.refs.ruleHint.size = 9.5;
      }
      this.refs.statusBg.x = this.statusX;
      this.refs.statusBg.y = this.statusY;
    },

    layoutOverlay: function () {
      var root = this.overlayNodes[0];
      if (root) {
        root.x = this.cx;
        root.y = this.safeCy;
        var scale = this.overlayH ? this.modalScale(this.overlayH) : 1;
        root.scaleX = scale;
        root.scaleY = scale;
        // 棋盘节点可能在弹层之后重建，始终把遮罩与菜单提到最上层。
        this.g.toFront(root);
      }
    },

    layoutBuy: function () {
      var root = this.buyNodes[0];
      if (root) {
        root.x = this.cx;
        root.y = this.safeCy;
        var scale = this.buyH ? this.modalScale(this.buyH) : 1;
        root.scaleX = scale;
        root.scaleY = scale;
        this.g.toFront(root);
      }
    },

    // 弹层按可用高度整体缩放，避免手机横屏时按钮落在屏幕外。
    modalScale: function (h) {
      var available = this.H - this.padT - this.padB - 20;
      return Math.min(1, available / h);
    },

    /* ---------- 重绘 ---------- */

    redrawBg: function () {
      var gg = this.refs.bg.graphics;
      var W = this.W, H = this.H, M = 420;
      gg.clear();
      gg.beginFill(C.bgBottom, 1).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
      gg.beginLinearGradientFill(0, -M, 0, H + M, [
        { offset: 0, color: C.bgTop },
        { offset: 1, color: C.bgBottom }
      ]).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
    },

    redrawBar: function () {
      var gg = this.refs.bar.graphics;
      var padL = this.padL, padT = this.padT;
      var x = padL + 10, w = this.usableW - 20;
      gg.clear();
      gg.beginFill(0x000000, 0.26).drawRoundRect(x + 1, padT + 13, w, 52, 14).endFill();
      gg.beginFill(0x0c1c2c, 0.92).drawRoundRect(x, padT + 10, w, 52, 14).endFill();
      gg.lineStyle(1.2, 0x2c4a66, 0.9).drawRoundRect(x, padT + 10, w, 52, 14);
      gg.lineStyle();
      // 标题下方的金色短线，保留系列游戏的识别度。
      gg.beginFill(C.gold, 0.85).drawRoundRect(x + 20, padT + 57, 34, 2, 1).endFill();
    },

    redrawPanel: function () {
      var gg = this.refs.panelBg.graphics;
      var w = this.panelW, h = this.panelH;
      gg.clear();
      gg.beginFill(0x000000, 0.28).drawRoundRect(-w / 2 + 3, -h / 2 + 5, w, h, 16).endFill();
      gg.beginFill(C.panel, 0.93).drawRoundRect(-w / 2, -h / 2, w, h, 16).endFill();
      gg.lineStyle(1.2, 0x2c4a66, 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 16);
      gg.lineStyle();
      gg.beginFill(C.gold, 0.9).drawRoundRect(-w / 2 + 16, -h / 2 + 1, 54, 2, 1).endFill();
      if (!this.landscape) {
        gg.lineStyle(1, 0x243d54, 0.8).drawRoundRect(-w / 2 + 12, -h / 2 + 70, w - 24, 132, 12);
        gg.lineStyle();
      }
    },

    redrawStatus: function (tone) {
      var node = this.refs.statusBg;
      if (!node) return;
      var gg = node.graphics, w = this.statusW || 200, h = this.statusH || 30;
      var color = tone === 'good' ? C.good : tone === 'danger' ? C.danger : C.gold;
      gg.clear();
      gg.beginFill(0x071522, 0.72).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      gg.lineStyle(1, color, 0.32).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
      gg.lineStyle();
      gg.beginFill(color, 0.95).drawCircle(-w / 2 + 15, 0, 3).endFill();
    },

    redrawRows: function () {
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var row = this.refs.rows[i];
        var gg = row.bg.graphics;
        var w = this.rowW, h = this.rowH;
        var p = s.players && s.players[i];
        var cur = s.phase === 'playing' && !s.over && s.turn === i;
        var dead = p && !p.alive;
        gg.clear();
        gg.beginFill(0x000000, 0.22).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, 12).endFill();
        gg.beginFill(cur ? 0x1c3450 : 0x122539, dead ? 0.45 : 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 12).endFill();
        gg.lineStyle(cur ? 1.8 : 1.2, cur ? C.gold : 0x274059, cur ? 0.95 : 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 12);
        gg.lineStyle();
        // 左侧色条同时用文字标明“行动中”，不只依赖金色描边。
        gg.beginFill(PCOLORS[i], cur ? 1 : 0.45).drawRoundRect(-w / 2 + 7, -h / 2 + 12, 3, h - 24, 1.5).endFill();
        if (cur && !this.landscape) {
          gg.beginFill(C.gold, 0.95).drawCircle(w / 2 - 10, -h / 2 + 10, 3).endFill();
        }
      }
    },

    redrawBoard: function () {
      var gg = this.refs.boardBg.graphics;
      var bs = this.boardSize, cs = this.cs;
      var half = bs / 2;
      var s = this.app.state;
      gg.clear();
      gg.beginFill(0x000000, 0.4).drawRoundRect(-half + 5, -half + 7, bs, bs, 16).endFill();
      gg.beginFill(0x0b1a28, 1).drawRoundRect(-half, -half, bs, bs, 16).endFill();
      gg.lineStyle(2.2, 0x2c4a66, 0.9).drawRoundRect(-half, -half, bs, bs, 16);
      gg.lineStyle();
      // 中央装饰
      gg.beginFill(0x0e2234, 0.5).drawCircle(0, 0, bs * 0.235).endFill();
      gg.lineStyle(1.4, C.gold, 0.28).drawCircle(0, 0, bs * 0.235);
      gg.lineStyle(1, 0x274059, 0.5).drawCircle(0, 0, bs * 0.30);
      gg.lineStyle();

      for (var i = 0; i < 28; i++) {
        var cell = this.cells[i];
        if (!cell) continue;
        var p = this.cellPos(i);
        // cellPos 返回格子中心；Graphics 的矩形绘制需要左上角。
        var x = p.x - this.boardCx - cs / 2, y = p.y - this.boardCy - cs / 2;
        var w = cs, h = cs;
        var inset = Math.max(1.2, cs * 0.02);
        var rad = Math.max(3, cs * 0.08);
        var base = 0x152b40;
        if (cell.t === 'go') base = 0x1f6b4a;
        else if (cell.t === 'chance') base = 0x68521a;
        else if (cell.t === 'tax') base = 0x5d2a26;
        else if (cell.t === 'jail') base = 0x2c3a4b;
        else if (cell.t === 'gotojail') base = 0x5a2230;
        else if (cell.t === 'parking') base = 0x1f5560;

        gg.beginFill(base, 1).drawRoundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, rad).endFill();

        if (cell.t === 'prop') {
          var band = Math.max(4, cs * 0.15);
          gg.beginFill(groupColor(cell.price), 0.92)
            .drawRoundRect(x + inset + 1, y + inset + 1, w - inset * 2 - 2, band, rad * 0.6).endFill();
          var ownerId = s.owner ? s.owner[i] : undefined;
          if (ownerId !== undefined && PCOLORS[ownerId] !== undefined) {
            gg.beginFill(PCOLORS[ownerId], 0.16)
              .drawRoundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, rad).endFill();
            gg.lineStyle(Math.max(1.6, cs * 0.028), PCOLORS[ownerId], 0.95)
              .drawRoundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, rad);
            gg.lineStyle();
            gg.beginFill(PCOLORS[ownerId], 1)
              .drawCircle(x + w - inset - cs * 0.14, y + h - inset - cs * 0.14, Math.max(2.4, cs * 0.075)).endFill();
          } else {
            gg.lineStyle(1, 0x2b4258, 0.9).drawRoundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, rad);
            gg.lineStyle();
          }
        } else {
          gg.lineStyle(1, 0x2b4258, 0.9).drawRoundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, rad);
          gg.lineStyle();
        }
      }
      this.redrawTurnGlow();
    },

    redrawTurnGlow: function () {
      var node = this.refs.turnGlow;
      if (!node) return;
      var s = this.app.state;
      var p = s.players && s.players[s.turn];
      var gg = node.graphics;
      gg.clear();
      if (this.mode3d && this.scene3d) {
        node.visible = false;
        return;
      }
      if (!p || !p.alive || p.pos < 0 || s.phase !== 'playing' || s.over) {
        node.visible = false;
        return;
      }
      var cp = this.cellPos(p.pos);
      node.x = cp.x;
      node.y = cp.y;
      node.visible = true;
      var cs = this.cs, w = cs - 4;
      gg.lineStyle(Math.max(2, cs * 0.045), C.gold, 0.95)
        .drawRoundRect(-w / 2, -w / 2, w, w, Math.max(4, cs * 0.09));
      gg.lineStyle(1, C.goldSoft, 0.35)
        .drawRoundRect(-w / 2 - 3, -w / 2 - 3, w + 6, w + 6, Math.max(5, cs * 0.11));
      gg.lineStyle();
    },

    redrawTokens: function () {
      var r = Math.max(7, this.cs * 0.145);
      for (var i = 0; i < 3; i++) {
        var sp = this.tokens[i];
        if (!sp) continue;
        var gg = sp.graphics;
        gg.clear();
        gg.beginFill(0x000000, 0.32).drawCircle(1, r * 0.14, r).endFill();
        gg.beginFill(PCOLORS[i], 1).drawCircle(0, 0, r).endFill();
        gg.lineStyle(1.4, 0xffffff, 0.88).drawCircle(0, 0, r);
        gg.lineStyle();
        if (sp.__label) sp.__label.size = Math.max(7, r * 0.98);
      }
    },

    diceSize: function () {
      return Math.max(22, this.cs * 0.62);
    },

    diceXs: function () {
      var sz = this.diceSize();
      var gap = sz * 0.18;
      return { sz: sz, xs: [-sz / 2 - gap / 2, sz / 2 + gap / 2] };
    },

    redrawDice: function () {
      if (!this.refs.dice || !this.diceNodes.length) return;
      var geom = this.diceXs();
      var sz = geom.sz;
      var st = this.app.state;
      var anim = this.diceAnim;
      var d = anim ? anim.faces : st.dice;
      var waiting = !anim && st.phase === 'playing' && st.turn === 0 && st.awaitRoll && !st.over;
      for (var i = 0; i < 2; i++) {
        var node = this.diceNodes[i];
        var gg = node.graphics;
        gg.clear();
        node.x = geom.xs[i];
        gg.beginFill(0x000000, 0.3).drawRoundRect(-sz / 2 + 1, -sz / 2 + 3, sz, sz, sz * 0.16).endFill();
        gg.beginFill(d ? 0xf6f1e3 : 0x263c50, 1).drawRoundRect(-sz / 2, -sz / 2, sz, sz, sz * 0.16).endFill();
        gg.lineStyle(1.4, waiting ? C.gold : d ? 0x8a7a5a : 0x3d556e, waiting ? 0.95 : 0.7).drawRoundRect(-sz / 2, -sz / 2, sz, sz, sz * 0.16);
        gg.lineStyle();
        if (d) drawPips(gg, 0, 0, sz, d[i], 0x2a2a2a);
        else {
          gg.lineStyle(2, waiting ? C.gold : 0x526b80, 0.8).drawCircle(0, 0, sz * 0.07);
          gg.lineStyle();
        }
      }
    },

    resetDiceNodes: function () {
      for (var i = 0; i < this.diceNodes.length; i++) {
        var node = this.diceNodes[i];
        node.y = 0;
        node.rotation = 0;
        node.scaleX = 1;
        node.scaleY = 1;
      }
      if (this.refs.dice) {
        this.refs.dice.scaleX = 1;
        this.refs.dice.scaleY = 1;
      }
    },

    playDiceAnimation: function (finalDice) {
      this.dicePop = 0;
      this.resetDiceNodes();
      if (this.reduceMotion) {
        this.diceAnim = null;
        this.dicePop = 0;
        this.refs.diceSum.text = finalDice[0] + ' + ' + finalDice[1] + ' = ' + (finalDice[0] + finalDice[1]) + ' 点';
        this.redrawDice();
        return;
      }
      this.diceAnim = {
        t: 0,
        duration: 0.88,
        finalDice: finalDice.slice(),
        faces: [1, 1],
        lastTick: -1,
        settled: [false, false]
      };
      this.refs.diceSum.text = '掷骰中…';
      this.redrawDice();
    },

    updateDiceAnimation: function (dt) {
      var anim = this.diceAnim;
      if (!anim) return;
      anim.t += dt;
      var sz = this.diceSize();
      var tick = Math.floor(anim.t / 0.065);
      var faceChanged = false;
      if (tick !== anim.lastTick) {
        anim.lastTick = tick;
        for (var f = 0; f < 2; f++) {
          if (!anim.settled[f]) {
            anim.faces[f] = 1 + Math.floor(Math.random() * 6);
            faceChanged = true;
          }
        }
      }
      for (var i = 0; i < 2; i++) {
        var node = this.diceNodes[i];
        var settleAt = 0.54 + i * 0.09;
        if (anim.t < settleAt) {
          node.rotation = (anim.t * (520 + i * 150) + i * 35) % 360;
          node.y = -Math.abs(Math.sin(anim.t * 11 + i * 1.7)) * sz * 0.52;
          node.scaleX = 1;
          node.scaleY = 1;
        } else {
          if (!anim.settled[i]) {
            anim.settled[i] = true;
            anim.faces[i] = anim.finalDice[i];
            faceChanged = true;
          }
          var k = Math.min(1, (anim.t - settleAt) / 0.22);
          node.rotation = 0;
          node.y = -Math.sin(Math.PI * k) * sz * 0.20;
          var scale = 1 + Math.sin(Math.PI * k) * 0.18;
          node.scaleX = scale;
          node.scaleY = scale;
        }
      }
      if (faceChanged) this.redrawDice();
      if (anim.t >= anim.duration) {
        anim.faces = anim.finalDice.slice();
        this.diceAnim = null;
        this.resetDiceNodes();
        this.dicePop = 0.24;
        this.refs.diceSum.text = anim.finalDice[0] + ' + ' + anim.finalDice[1] + ' = ' + (anim.finalDice[0] + anim.finalDice[1]) + ' 点';
        this.redrawDice();
        this.flushPendingMoves();
      }
    },

    /* ---------- 标记与棋子 ---------- */

    syncTokens: function () {
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var sp = this.tokens[i];
        if (!sp) continue;
        var p = s.players && s.players[i];
        if (!p || !p.alive || p.pos < 0) {
          sp.visible = false;
          continue;
        }
        sp.visible = !this.mode3d || !this.scene3d;
        if (this.anims[i]) continue;
        var pos = this.tokenPos(i, p.pos);
        sp.x = pos.x;
        sp.y = pos.y;
      }
    },

    animatePath: function (playerId, path, jump) {
      if (!path || !path.length || !this.cs) return;
      // 低帧率设备可能在同一帧收到 dice 和 move；等骰子落定后再开始移动。
      if (this.diceAnim) {
        this.pendingMoves[playerId] = { path: path.slice(), jump: !!jump };
        return;
      }
      var spr = this.tokens[playerId];
      if (!spr) return;
      this.finishAnim(playerId);
      var pts = [];
      for (var i = 0; i < path.length; i++) {
        if (path[i] >= 0) pts.push(this.tokenPos(playerId, path[i]));
      }
      if (!pts.length) return;
      spr.visible = true;
      if (this.scene3d && this.mode3d) this.scene3d.movePath(playerId, path);
      if (this.reduceMotion) {
        spr.x = pts[pts.length - 1].x;
        spr.y = pts[pts.length - 1].y;
        this.anims[playerId] = null;
        return;
      }
      var start = { x: spr.x, y: spr.y };
      this.anims[playerId] = {
        spr: spr,
        pts: [start].concat(pts),
        i: 0,
        t: 0,
        hop: jump ? 0.34 : 0.115,
        last: pts[pts.length - 1]
      };
    },

    finishAnim: function (i) {
      var a = this.anims[i];
      if (!a) return;
      a.spr.x = a.last.x;
      a.spr.y = a.last.y;
      this.anims[i] = null;
    },

    finishAllAnims: function () {
      for (var i = 0; i < 3; i++) this.finishAnim(i);
    },

    flushPendingMoves: function () {
      if (this.diceAnim) return;
      for (var i = 0; i < this.pendingMoves.length; i++) {
        var pending = this.pendingMoves[i];
        if (!pending) continue;
        this.pendingMoves[i] = null;
        this.animatePath(i, pending.path, pending.jump);
      }
    },

    /* ---------- 同步 ---------- */

    sync: function () {
      this.syncRows();
      this.syncInfo();
      this.syncCoins();
      this.syncRoll();
      this.syncLog();
      this.syncDice();
      this.redrawBoard();
      this.syncTokens();
      if (this.scene3d) this.scene3d.sync(this.app.state, this);
      if (this.menuOpen) this.syncMenuChips();
    },

    syncRows: function () {
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var row = this.refs.rows[i];
        var p = s.players && s.players[i];
        if (!p) {
          row.name.text = i === 0 ? '你' : PNAMES[i];
          row.cash.text = '--';
          row.props.text = '等待开局';
          row.worth.text = '总资产 --';
          row.name.color = PCOLORS[i];
          row.worth.visible = this.landscape && !this.compact;
          continue;
        }
        var acting = s.phase === 'playing' && !s.over && s.turn === i;
        var suffix = i === 0 && p.name !== '你' ? '（你）' : '';
        row.name.text = p.name + suffix + (acting && this.landscape ? ' · 行动中' : '');
        row.name.size = this.landscape ? 15 : 13;
        row.cash.text = p.alive ? (p.cash + ' 金币') : '已破产';
        row.cash.color = p.alive ? C.text : C.danger;
        row.name.color = p.alive ? PCOLORS[i] : 0x5c7188;
        var props = p.alive ? ('地产 ' + p.props.length) : '出局';
        if (acting && !this.landscape) props = '行动中 · ' + props;
        if (p.alive && p.jail > 0) props += ' · 停留';
        row.props.text = props;
        row.props.color = acting ? C.goldSoft : C.dim;
        row.worth.text = '总资产 ' + (p.cash + propertyWorth(s.players, this.cells, i));
        row.worth.color = C.dim;
      }
      this.redrawRows();
      this.syncDeeds();
    },

    syncDeeds: function () {
      if (!this.refs.deedLines) return;
      var s = this.app.state;
      var me = s.players && s.players[0];
      var owned = me && me.props ? me.props : [];
      for (var i = 0; i < this.refs.deedLines.length; i++) {
        var line = this.refs.deedLines[i];
        if (!this.showDeeds) { line.text = ''; line.visible = false; continue; }
        line.visible = true;
        if (i === 0 && !owned.length) {
          line.text = '尚无地产，走到空地即可购买';
          line.color = C.dim;
        } else if (i === 3 && owned.length > 4) {
          line.text = '另有 ' + (owned.length - 3) + ' 处 · 共 ' + owned.length + ' 处地产';
          line.color = C.goldSoft;
        } else if (owned[i] !== undefined) {
          var cell = this.cells[owned[i]];
          line.text = '● ' + (cell ? cell.name : ('地块 ' + owned[i])) + '  ·  租金 ' + (cell ? cell.rent : 0);
          line.color = C.text;
        } else {
          line.text = '';
        }
      }
    },

    syncInfo: function () {
      var s = this.app.state;
      this.refs.info.text = '第 ' + s.round + ' 轮 · 底注 ' + s.bet + ' 金币';
    },

    syncCoins: function () {
      var coins = this.app.state.coins;
      this.refs.coinsText.text = '金币 ' + (coins === null ? '--' : String(coins));
    },

    syncRoll: function () {
      var s = this.app.state;
      var can = s.phase === 'playing' && !s.over && s.turn === 0 && s.awaitRoll && !s.ask;
      this.redrawButton(this.refs.rollBtn, can);
      this.refs.rollBtn.label.text = can ? '掷 骰 子' : (s.over ? '本局结束' : s.phase === 'waiting' ? '正在开局…' : '等待中');

      var title, hint, tone = 'gold';
      if (s.phase === 'menu') {
        title = '准备开始';
        hint = '选择底注，点击开始游戏';
      } else if (s.phase === 'waiting') {
        title = '正在安排牌桌…';
        hint = '即将进入对局';
      } else if (s.over) {
        title = '本局已结束';
        hint = '正在结算资产与金币';
        tone = s.over.winner === 'win' ? 'good' : s.over.winner === 'lose' ? 'danger' : 'gold';
      } else if (s.ask) {
        title = '请决定是否购买地产';
        hint = '购买后可向停留的对手收租';
      } else if (s.turn === 0) {
        if (can) {
          title = '轮到你掷骰';
          hint = '点击下方按钮，沿棋盘前进';
          tone = 'good';
        } else {
          title = '正在结算你的落点…';
          hint = '买地、租金与机会事件自动处理';
        }
      } else {
        var p = s.players && s.players[s.turn];
        title = (p ? p.name : '对手') + ' 行动中';
        hint = '请稍候，随后轮到你';
      }
      this.refs.statusText.text = title;
      this.refs.statusText.color = tone === 'good' ? C.good : tone === 'danger' ? C.danger : C.goldSoft;
      this.refs.statusHint.text = hint;
      this.redrawStatus(tone);
      this.redrawTurnGlow();
    },

    syncLog: function () {
      var s = this.app.state;
      var n = this.refs.logLines.length;
      var want = this.landscape ? (this.tiny ? 2 : this.compact ? 3 : 4) : 1;
      var logSize = this.landscape ? (this.compact ? 11 : 11.5) : 10.5;
      var maxUnits = Math.floor((this.panelW - 48) / (logSize * 0.52));
      var start = Math.max(0, s.log.length - want);
      for (var i = 0; i < n; i++) {
        var line = this.refs.logLines[i];
        if (i < want && start + i < s.log.length) {
          line.text = clipText(s.log[start + i], maxUnits);
          line.color = i === want - 1 ? C.goldSoft : C.dim;
          line.visible = true;
        } else {
          line.text = '';
          line.visible = false;
        }
      }
    },

    syncDice: function (fromMessage) {
      var st = this.app.state;
      if (st.dice) {
        // 每轮每位玩家只掷一次；用玩家+轮次+点数识别新结果，后续 state 快照不重播。
        var key = st.dicePlayer + ':' + st.dice[0] + ':' + st.dice[1] + ':' + st.round;
        if (fromMessage && key !== this.lastDiceKey) this.playDiceAnimation(st.dice);
        this.lastDiceKey = key;
        if (!this.diceAnim) {
          this.refs.diceSum.text = st.dice[0] + ' + ' + st.dice[1] + ' = ' + (st.dice[0] + st.dice[1]) + ' 点';
        }
      } else {
        this.diceAnim = null;
        this.dicePop = 0;
        this.pendingMoves = [null, null, null];
        this.resetDiceNodes();
        this.refs.diceSum.text = '';
      }
      this.redrawDice();
    },

    /* ---------- 弹层 ---------- */

    openMenu: function () {
      this.closeOverlay();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(620, W - 40), ch = this.landscape && H < 620 ? 480 : 540;
      this.overlayH = ch;

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.62).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x0f2133, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
        gg.lineStyle(2, C.gold, 0.75).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22);
        gg.lineStyle();
      }, g.ui);
      this.overlayNodes = [root];
      this.menuOpen = true;

      g.text('大富翁', {
        x: 0, y: -ch / 2 + 58, size: 34, color: C.gold, align: 'center', bold: true, layer: root
      });
      g.text('大西洋城 · 3 人局 · 人机对战', {
        x: 0, y: -ch / 2 + 98, size: 15, color: C.dim, align: 'center', layer: root
      });
      g.text('掷骰前进 · 买地收租 · 破产出局', {
        x: 0, y: -ch / 2 + 132, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('初始现金 1500 · 经过起点领 200 · 最富者胜', {
        x: 0, y: -ch / 2 + 154, size: 13, color: C.dim, align: 'center', layer: root
      });

      g.text('押注', { x: 0, y: -ch / 2 + 208, size: 15, color: C.dim, align: 'center', layer: root });
      this.menuBetChips = [];
      var bets = [10, 25, 50, 100];
      for (var b = 0; b < bets.length; b++) {
        (function (amount, idx) {
          var chip = self.makeChip(String(amount), 108, 50, root, function () {
            if (self.app.state.phase !== 'menu') return;
            self.app.state.bet = amount;
            self.syncMenuChips();
            self.syncInfo();
          });
          chip.x = -174 + idx * 116;
          chip.y = -ch / 2 + 256;
          self.menuBetChips.push(chip);
        })(bets[b], b);
      }

      var start = this.makeButton('开始游戏', 280, 60, {
        fill: C.gold, color: 0x241a08, size: 20, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      start.x = 0;
      start.y = -ch / 2 + 340;

      var lobby = this.makeButton('返回大厅', 200, 46, {
        fill: 0x15283b, stroke: 0x3d556e, color: C.dim, size: 15,
        onTap: function () { self.app.exit(); }
      }, root);
      lobby.x = 0;
      lobby.y = -ch / 2 + 414;

      this.syncMenuChips();
      this.layoutOverlay();
    },

    syncMenuChips: function () {
      if (!this.menuBetChips) return;
      var s = this.app.state;
      var bets = [10, 25, 50, 100];
      for (var i = 0; i < this.menuBetChips.length; i++) {
        this.redrawChip(this.menuBetChips[i], bets[i] === s.bet);
      }
    },

    showBuy: function (m) {
      this.closeBuy();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cell = this.cellData(m.cell) || { name: '地产', price: m.price || 0, rent: 0 };
      var price = cell.price || m.price || 0;
      var rent = cell.rent || 0;
      var cash = typeof m.cash === 'number' ? m.cash : 0;
      var can = cash >= price;
      var cw = Math.min(520, W - 48), ch = 330;
      this.buyH = ch;

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.66).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 20).endFill();
        gg.beginFill(0x0f2133, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 20).endFill();
        gg.lineStyle(2, C.gold, 0.75).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 20);
        gg.lineStyle();
      }, g.ui);
      this.buyNodes = [root];
      this.buyOpen = true;

      g.text('购买地产', {
        x: 0, y: -ch / 2 + 44, size: 16, color: C.dim, align: 'center', layer: root
      });
      g.text(cell.name, {
        x: 0, y: -ch / 2 + 88, size: 28, color: C.gold, align: 'center', bold: true, layer: root
      });
      g.text('价格 ' + price + ' 金币 · 租金 ' + rent + ' 金币', {
        x: 0, y: -ch / 2 + 130, size: 15, color: C.text, align: 'center', layer: root
      });
      g.text('你的现金 ' + cash + ' 金币', {
        x: 0, y: -ch / 2 + 160, size: 14, color: can ? C.dim : C.danger, align: 'center', layer: root
      });
      if (!can) {
        g.text('现金不足，只能放弃', {
          x: 0, y: -ch / 2 + 184, size: 13, color: C.danger, align: 'center', layer: root
        });
      }

      this.buyBtn = this.makeButton('购买', 190, 54, {
        fill: C.gold, color: 0x241a08, size: 18, bold: true,
        onTap: function () { self.app.buy(true); }
      }, root);
      this.buyBtn.x = -110;
      this.buyBtn.y = ch / 2 - 62;
      this.redrawButton(this.buyBtn, can);

      this.skipBtn = this.makeButton('放弃', 180, 54, {
        fill: 0x15283b, stroke: 0x3d556e, color: C.text, size: 17,
        onTap: function () { self.app.buy(false); }
      }, root);
      this.skipBtn.x = 110;
      this.skipBtn.y = ch / 2 - 62;

      this.layoutBuy();
    },

    closeBuy: function () {
      for (var i = 0; i < this.buyNodes.length; i++) {
        try { this.g.remove(this.buyNodes[i]); } catch (e) {}
      }
      this.buyNodes = [];
      this.buyOpen = false;
      this.buyBtn = null;
      this.skipBtn = null;
      this.buyH = 0;
      // 购买框关闭后立即恢复顶部行动提示，不必等下一次服务端状态。
      if (this.refs.statusText && this.app && this.app.state) this.syncRoll();
    },

    showResult: function (over) {
      this.closeOverlay();
      this.closeBuy();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(560, W - 40), ch = 440;
      this.overlayH = ch;
      var win = over.winner === 'win';
      var draw = over.winner === 'draw';
      var title = draw ? '平 局' : win ? '胜 利' : '失 败';
      var color = draw ? C.gold : win ? C.good : C.danger;
      var idx = win || draw ? 0 : 1;
      var reason = REASONS[over.reason] ? REASONS[over.reason][idx] : '对局结束';
      if (draw) reason = '回合用尽，总资产持平';

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.66).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x0f2133, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
        gg.lineStyle(2, color, 0.7).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22);
        gg.lineStyle();
      }, g.ui);
      this.overlayNodes = [root];
      this.menuOpen = false;

      g.text(title, {
        x: 0, y: -ch / 2 + 62, size: 34, color: color, align: 'center', bold: true, layer: root
      });
      g.text(reason, {
        x: 0, y: -ch / 2 + 106, size: 15, color: C.dim, align: 'center', layer: root
      });
      var delta = over.delta || 0;
      var deltaText = delta > 0 ? ('+' + delta + ' 金币') : delta < 0 ? (delta + ' 金币') : '不输不赢';
      g.text(deltaText, {
        x: 0, y: -ch / 2 + 152, size: 24, color: delta > 0 ? C.good : delta < 0 ? C.danger : C.gold,
        align: 'center', bold: true, layer: root
      });

      var worth = over.worth || [];
      for (var i = 0; i < worth.length && i < 3; i++) {
        var w = worth[i];
        var nm = PNAMES[w.id] || ('玩家' + w.id);
        g.text(nm + ' · 总资产 ' + w.worth, {
          x: 0, y: -ch / 2 + 200 + i * 26, size: 14,
          color: w.id === 0 ? PCOLORS[0] : C.dim, align: 'center', layer: root
        });
      }

      var again = this.makeButton('再来一局', 200, 54, {
        fill: C.gold, color: 0x241a08, size: 18, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      again.x = -110;
      again.y = ch / 2 - 62;

      var lobby = this.makeButton('返回大厅', 190, 54, {
        fill: 0x15283b, stroke: 0x3d556e, color: C.text, size: 17,
        onTap: function () { self.app.exit(); }
      }, root);
      lobby.x = 110;
      lobby.y = ch / 2 - 62;

      this.layoutOverlay();
    },

    closeOverlay: function () {
      for (var i = 0; i < this.overlayNodes.length; i++) {
        try { this.g.remove(this.overlayNodes[i]); } catch (e) {}
      }
      this.overlayNodes = [];
      this.menuOpen = false;
      this.menuBetChips = null;
    },

    toast: function (msg, gold) {
      if (!this.toastNode) return;
      var size = 14;
      var maxW = Math.min(580, this.W - this.padL - this.padR - 40);
      var maxUnits = Math.floor((maxW - 34) / (size * 0.56));
      msg = clipText(msg, maxUnits);
      var w = Math.min(maxW, Math.max(190, msg.length * size * 0.62 + 40));
      var h = 38;
      var gg = this.toastBg.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.4).drawRoundRect(-w / 2 + 2, -h / 2 + 3, w, h, h / 2).endFill();
      gg.beginFill(0x14283c, 0.97).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      gg.lineStyle(1.3, gold ? C.gold : 0x3d556e, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
      gg.lineStyle();
      var y = this.landscape ? this.H - this.padB - 26 : (this.panelTop || this.H * 0.75) - 22;
      this.toastBg.visible = true;
      this.toastBg.x = this.cx != null ? this.cx : this.W / 2;
      this.toastBg.y = y;
      this.toastNode.text = msg;
      this.toastNode.size = size;
      this.toastNode.color = gold ? C.goldSoft : 0xffffff;
      this.toastNode.visible = true;
      this.toastNode.x = this.toastBg.x;
      this.toastNode.y = y;
      this.g.toFront(this.toastBg);
      this.g.toFront(this.toastNode);
      this.toastUntil = Date.now() + 2600;
    },

    /* ---------- 每帧 ---------- */

    isPointerOverButton: function (b) {
      var p = this.g.pointer, x = 0, y = 0, n = b, scaleX = 1, scaleY = 1;
      while (n && n !== this.g.ui) {
        var sx = n.scaleX || 1, sy = n.scaleY || 1;
        // 父节点缩放后，子节点的偏移也会一并缩放。
        x = (n.x || 0) + x * sx;
        y = (n.y || 0) + y * sy;
        scaleX *= sx;
        scaleY *= sy;
        n = n.parent;
      }
      if (!n) return false;
      var hw = (b.__w || b.width || 100) * Math.abs(scaleX) / 2;
      var hh = (b.__h || b.height || 40) * Math.abs(scaleY) / 2;
      return p.x >= x - hw && p.x <= x + hw && p.y >= y - hh && p.y <= y + hh;
    },

    updateButtonFeedback: function (dt) {
      var self = this;
      function inside(node, root) {
        for (var n = node; n; n = n.parent) if (n === root) return true;
        return false;
      }
      for (var i = this.buttons.length - 1; i >= 0; i--) {
        var b = this.buttons[i];
        var attached = false;
        for (var a = b; a; a = a.parent) {
          if (a === self.g.ui) { attached = true; break; }
        }
        if (!b || b.isDisposed || !attached) { this.buttons.splice(i, 1); continue; }
        if (b.__enabled === false) {
          b.__hover = false;
          b.__pressed = false;
          b.scaleX = 1;
          b.scaleY = 1;
          continue;
        }
        var parent = b.parent, visible = b.visible !== false;
        while (parent && parent !== this.g.ui) {
          if (parent.visible === false) { visible = false; break; }
          parent = parent.parent;
        }
        var modalOpen = this.buyOpen || this.overlayNodes.length > 0;
        var inModal = !modalOpen ||
          this.buyNodes.some(function (root) { return inside(b, root); }) ||
          this.overlayNodes.some(function (root) { return inside(b, root); });
        var over = visible && inModal && this.isPointerOverButton(b);
        var pressed = over && this.g.pointer.down;
        var target = pressed ? 0.965 : over ? 1.025 : 1;
        var speed = Math.min(1, dt * (pressed ? 22 : 14));
        b.scaleX += (target - b.scaleX) * speed;
        b.scaleY = b.scaleX;
        b.__hover = over;
        b.__pressed = pressed;
      }
    },

    update: function (dt) {
      if (this.scene3d && this.mode3d) this.scene3d.update(Math.min(dt, 0.05));
      this.updateButtonFeedback(dt);
      this.updateDiceAnimation(dt);
      if (this.dicePop > 0) {
        this.dicePop = Math.max(0, this.dicePop - dt);
        var k = 1 - this.dicePop / 0.32;
        var scale = 1 + Math.sin(Math.PI * k) * 0.10;
        this.refs.dice.scaleX = scale;
        this.refs.dice.scaleY = scale;
      } else if (this.refs.dice.scaleX !== 1) {
        this.refs.dice.scaleX = 1;
        this.refs.dice.scaleY = 1;
      }
      if (this.refs.turnGlow && this.refs.turnGlow.visible && !this.reduceMotion) {
        this.refs.turnGlow.alpha = 0.72 + 0.28 * Math.abs(Math.sin(this.g.time * 2.4));
      }
      for (var i = 0; i < 3; i++) {
        var a = this.anims[i];
        if (!a) continue;
        a.t += dt;
        while (a.t >= a.hop && a.i < a.pts.length - 1) {
          a.t -= a.hop;
          a.i++;
        }
        if (a.i >= a.pts.length - 1) {
          this.finishAnim(i);
          continue;
        }
        var p0 = a.pts[a.i], p1 = a.pts[a.i + 1];
        var k = Math.min(1, a.t / a.hop);
        var e = 1 - (1 - k) * (1 - k);
        a.spr.x = p0.x + (p1.x - p0.x) * e;
        a.spr.y = p0.y + (p1.y - p0.y) * e - Math.sin(Math.PI * k) * this.cs * 0.10;
      }
      if (this.toastNode && this.toastNode.visible && Date.now() > this.toastUntil) {
        this.toastNode.visible = false;
        this.toastBg.visible = false;
      }
    }
  };

  DFW.UI = UI;
})(window);
