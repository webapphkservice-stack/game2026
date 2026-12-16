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
      this.overlayNodes = [];
      this.buyNodes = [];
      this.refs = {};

      this.buildBackground();
      this.buildBoard();
      this.buildBar();
      this.buildPanel();
      this.buildToast();
      this.layout();
      this.sync();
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
          x: 0, y: 0, size: 16, color: PCOLORS[i], align: 'center', baseline: 'middle', bold: true
        });
        var cashText = g.text('金币 1500', {
          x: 0, y: 0, size: 15, color: C.text, align: 'center', baseline: 'middle', bold: true
        });
        var propsText = g.text('地产 0', {
          x: 0, y: 0, size: 12, color: C.dim, align: 'center', baseline: 'middle'
        });
        this.refs.rows.push({ bg: bg, name: nameText, cash: cashText, props: propsText });
      }

      this.refs.info = g.text('第 1 轮 · 押注 25 金币', {
        x: 0, y: 0, size: 13, color: C.dim, align: 'center'
      });
      this.refs.rollBtn = this.makeButton('掷骰子', 200, 54, {
        fill: C.gold, color: 0x241a08, size: 19, bold: true,
        onTap: function () { self.app.roll(); }
      });
      this.refs.restartBtn = this.makeButton('重开', 88, 44, {
        fill: 0x1b2c3f, stroke: 0x3d556e, color: C.dim, size: 14,
        onTap: function () { self.app.backToMenu(); }
      });
      this.refs.logTitle = g.text('动态', {
        x: 0, y: 0, size: 13, color: C.gold, bold: true
      });
      this.refs.logLines = [];
      for (var k = 0; k < 4; k++) {
        this.refs.logLines.push(g.text('', {
          x: 0, y: 0, size: 12, color: C.dim
        }));
      }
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
      this.redrawButton(sp, true);
      g.onTap(sp, function () {
        if (sp.__enabled === false) return;
        g.sfx.play('click', { volume: 0.3, pitch: 1 });
        opts.onTap();
      });
      return sp;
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
      g.onTap(chip, function () {
        g.sfx.play('click', { volume: 0.3, pitch: 1 });
        onTap();
      });
      this.redrawChip(chip, false);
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
    },

    cellData: function (idx) {
      return this.cells[idx] || null;
    },

    /* ---------- 几何 ---------- */

    computeGeo: function () {
      var W = this.W, H = this.H;
      var padT = this.padT, padB = this.padB;
      if (!this.landscape) {
        this.panelW = this.usableW - 24;
        this.panelH = 284;
        var panelBottom = H - padB - 14;
        var panelTop = panelBottom - this.panelH;
        this.panelCx = this.cx;
        this.panelCy = panelTop + this.panelH / 2;
        var areaTop = padT + 90;
        var areaBottom = panelTop - 14;
        this.boardSize = Math.max(200, Math.min(this.usableW - 20, areaBottom - areaTop));
        this.boardCx = this.cx;
        this.boardCy = areaTop + (areaBottom - areaTop) / 2;
      } else {
        this.panelW = 360;
        this.panelH = Math.max(280, H - padT - padB - 100);
        this.panelCx = W - this.padR - 16 - this.panelW / 2;
        this.panelCy = padT + 78 + this.panelH / 2;
        var areaL = this.padL + 14;
        var areaR = this.panelCx - this.panelW / 2 - 22;
        var areaT = padT + 88;
        var areaB = H - padB - 18;
        this.boardSize = Math.max(220, Math.min(areaR - areaL, areaB - areaT));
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

      this.finishAllAnims();
      this.computeGeo();

      this.redrawBg();
      this.redrawBar();
      this.redrawPanel();
      this.positionNodes();
      this.redrawRows();
      this.redrawBoard();
      this.redrawTokens();
      this.syncTokens();
      this.syncDice();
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
      this.refs.centerTip.y = this.boardCy + cs * 2.05;
      this.refs.centerTip.size = Math.max(10, cs * 0.15);

      this.refs.dice.x = this.boardCx;
      this.refs.dice.y = this.boardCy + cs * 0.78;
      this.refs.diceSum.x = this.boardCx;
      this.refs.diceSum.y = this.boardCy + cs * 1.62;
      this.refs.diceSum.size = Math.max(11, cs * 0.19);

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
      this.refs.title.x = this.padL + 32;
      this.refs.title.y = this.padT + 26;
      this.refs.coinsBadge.x = this.W - this.padR - 190;
      this.refs.coinsBadge.y = this.padT + 39;
      this.refs.lobbyBtn.x = this.W - this.padR - 76;
      this.refs.lobbyBtn.y = this.padT + 39;

      // 面板
      this.refs.panelBg.x = this.panelCx;
      this.refs.panelBg.y = this.panelCy;
      var top = this.panelCy - this.panelH / 2;
      var left = this.panelCx - this.panelW / 2;

      if (!this.landscape) {
        this.refs.heading.visible = false;
        this.refs.logTitle.visible = false;
        this.rowW = (this.panelW - 20 - 16) / 3;
        this.rowH = 66;
        var rowsTop = top + 14;
        for (var r = 0; r < 3; r++) {
          var rx = left + 10 + this.rowW / 2 + r * (this.rowW + 8);
          var ry = rowsTop + this.rowH / 2;
          var row = this.refs.rows[r];
          row.bg.x = rx;
          row.bg.y = ry;
          row.name.x = rx - this.rowW * 0.26;
          row.name.y = ry - 19;
          row.name.size = 14;
          row.cash.x = rx + this.rowW * 0.14;
          row.cash.y = ry - 19;
          row.cash.size = 14;
          row.props.x = rx;
          row.props.y = ry + 13;
          row.props.size = 11;
        }
        this.refs.info.x = this.panelCx;
        this.refs.info.y = rowsTop + 84;
        this.refs.rollBtn.x = this.panelCx - 72;
        this.refs.rollBtn.y = rowsTop + 136;
        this.refs.restartBtn.x = this.panelCx + 132;
        this.refs.restartBtn.y = rowsTop + 136;
        for (var k = 0; k < this.refs.logLines.length; k++) {
          var line = this.refs.logLines[k];
          line.visible = k < 2;
          line.x = left + 18;
          line.y = rowsTop + 190 + k * 20;
          line.size = 11;
        }
      } else {
        this.refs.heading.visible = true;
        this.refs.logTitle.visible = true;
        this.refs.heading.x = this.panelCx;
        this.refs.heading.y = top + 30;
        this.rowW = this.panelW - 36;
        this.rowH = 64;
        var rowsTop2 = top + 58;
        for (var r2 = 0; r2 < 3; r2++) {
          var cy = rowsTop2 + r2 * (this.rowH + 8) + this.rowH / 2;
          var row2 = this.refs.rows[r2];
          row2.bg.x = this.panelCx;
          row2.bg.y = cy;
          row2.name.x = this.panelCx - this.rowW * 0.22;
          row2.name.y = cy - 11;
          row2.name.size = 16;
          row2.cash.x = this.panelCx + this.rowW * 0.11;
          row2.cash.y = cy - 11;
          row2.cash.size = 15;
          row2.props.x = this.panelCx - this.rowW * 0.22;
          row2.props.y = cy + 13;
          row2.props.size = 12;
        }
        var infoY = rowsTop2 + 3 * (this.rowH + 8) + 16;
        this.refs.info.x = this.panelCx;
        this.refs.info.y = infoY;
        this.refs.rollBtn.x = this.panelCx - 52;
        this.refs.rollBtn.y = infoY + 54;
        this.refs.restartBtn.x = this.panelCx + 106;
        this.refs.restartBtn.y = infoY + 54;
        this.refs.logTitle.x = left + 26;
        this.refs.logTitle.y = infoY + 108;
        for (var k2 = 0; k2 < this.refs.logLines.length; k2++) {
          var line2 = this.refs.logLines[k2];
          line2.visible = true;
          line2.x = left + 26;
          line2.y = infoY + 134 + k2 * 20;
          line2.size = 12;
        }
      }
    },

    layoutOverlay: function () {
      var root = this.overlayNodes[0];
      if (root) {
        root.x = this.cx;
        root.y = this.H / 2;
        // 棋盘节点可能在弹层之后重建，始终把遮罩与菜单提到最上层。
        this.g.toFront(root);
      }
    },

    layoutBuy: function () {
      var root = this.buyNodes[0];
      if (root) {
        root.x = this.cx;
        root.y = this.H / 2;
      }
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
      var x = padL + 12, w = this.usableW - 24;
      gg.clear();
      gg.beginFill(0x000000, 0.3).drawRoundRect(x, padT + 15, w, 54, 14).endFill();
      gg.beginFill(0x0c1c2c, 0.88).drawRoundRect(x, padT + 12, w, 54, 14).endFill();
      gg.lineStyle(1.2, 0x2c4a66, 0.9).drawRoundRect(x, padT + 12, w, 54, 14);
      gg.lineStyle();
    },

    redrawPanel: function () {
      var gg = this.refs.panelBg.graphics;
      var w = this.panelW, h = this.panelH;
      gg.clear();
      gg.beginFill(0x000000, 0.28).drawRoundRect(-w / 2 + 3, -h / 2 + 5, w, h, 16).endFill();
      gg.beginFill(C.panel, 0.93).drawRoundRect(-w / 2, -h / 2, w, h, 16).endFill();
      gg.lineStyle(1.2, 0x2c4a66, 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 16);
      gg.lineStyle();
      gg.beginFill(C.gold, 0.9).drawRect(-w / 2 + 16, -h / 2 + 0.5, 62, 2).endFill();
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
        gg.lineStyle(cur ? 2 : 1.2, cur ? C.gold : 0x274059, cur ? 0.95 : 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 12);
        gg.lineStyle();
        if (cur) {
          gg.beginFill(C.gold, 0.95).drawCircle(-w / 2 + 11, 0, 3.2).endFill();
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
        var x = p.x - this.boardCx, y = p.y - this.boardCy;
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

    redrawDice: function () {
      var gg = this.refs.dice.graphics;
      var s = this.cs;
      var sz = Math.max(16, s * 0.56);
      var gap = sz * 0.16;
      var st = this.app.state;
      var d = st.dice;
      gg.clear();
      var xs = [-sz / 2 - gap / 2, sz / 2 + gap / 2];
      for (var i = 0; i < 2; i++) {
        var x = xs[i];
        gg.beginFill(0x000000, 0.3).drawRoundRect(x - sz / 2 + 1, -sz / 2 + 3, sz, sz, sz * 0.16).endFill();
        gg.beginFill(0xf6f1e3, 1).drawRoundRect(x - sz / 2, -sz / 2, sz, sz, sz * 0.16).endFill();
        gg.lineStyle(1.2, 0x8a7a5a, 0.9).drawRoundRect(x - sz / 2, -sz / 2, sz, sz, sz * 0.16);
        gg.lineStyle();
        if (d) drawPips(gg, x, 0, sz, d[i], 0x2a2a2a);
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
        sp.visible = true;
        if (this.anims[i]) continue;
        var pos = this.tokenPos(i, p.pos);
        sp.x = pos.x;
        sp.y = pos.y;
      }
    },

    animatePath: function (playerId, path, jump) {
      if (!path || !path.length || !this.cs) return;
      var spr = this.tokens[playerId];
      if (!spr) return;
      this.finishAnim(playerId);
      var pts = [];
      for (var i = 0; i < path.length; i++) {
        if (path[i] >= 0) pts.push(this.tokenPos(playerId, path[i]));
      }
      if (!pts.length) return;
      spr.visible = true;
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

    /* ---------- 同步 ---------- */

    sync: function () {
      this.syncRows();
      this.syncInfo();
      this.syncCoins();
      this.syncRoll();
      this.syncLog();
      this.redrawDice();
      this.redrawBoard();
      this.syncTokens();
      if (this.menuOpen) this.syncMenuChips();
    },

    syncRows: function () {
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var row = this.refs.rows[i];
        var p = s.players && s.players[i];
        if (!p) {
          row.name.text = PNAMES[i];
          row.cash.text = '金币 --';
          row.props.text = '等待开局';
          row.name.color = PCOLORS[i];
          continue;
        }
        row.name.text = p.name;
        row.cash.text = p.alive ? ('金币 ' + p.cash) : '已破产';
        row.cash.color = p.alive ? C.text : C.danger;
        row.name.color = p.alive ? PCOLORS[i] : 0x5c7188;
        var props = '地产 ' + p.props.length;
        if (p.alive && p.jail > 0) props += ' · 监狱';
        row.props.text = p.alive ? props : '出局';
      }
      this.redrawRows();
    },

    syncInfo: function () {
      var s = this.app.state;
      this.refs.info.text = '第 ' + s.round + ' 轮 · 押注 ' + s.bet + ' 金币';
    },

    syncCoins: function () {
      var coins = this.app.state.coins;
      this.refs.coinsText.text = '金币 ' + (coins === null ? '--' : String(coins));
    },

    syncRoll: function () {
      var s = this.app.state;
      var can = s.phase === 'playing' && !s.over && s.turn === 0 && s.awaitRoll && !s.ask;
      this.redrawButton(this.refs.rollBtn, can);
      this.refs.rollBtn.label.text = can ? '掷骰子' : (s.over ? '本局结束' : '等待中');
    },

    syncLog: function () {
      var s = this.app.state;
      var n = this.refs.logLines.length;
      var want = this.landscape ? 4 : 2;
      var start = Math.max(0, s.log.length - want);
      for (var i = 0; i < n; i++) {
        var line = this.refs.logLines[i];
        if (i < want && start + i < s.log.length) {
          line.text = s.log[start + i];
          line.color = i === want - 1 ? C.goldSoft : C.dim;
        } else {
          line.text = '';
        }
      }
    },

    syncDice: function () {
      this.redrawDice();
      var st = this.app.state;
      if (st.dice) {
        this.refs.diceSum.text = st.dice[0] + ' + ' + st.dice[1] + ' = ' + (st.dice[0] + st.dice[1]);
      } else {
        this.refs.diceSum.text = '';
      }
    },

    /* ---------- 弹层 ---------- */

    openMenu: function () {
      this.closeOverlay();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(620, W - 40), ch = 540;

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
    },

    showResult: function (over) {
      this.closeOverlay();
      this.closeBuy();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(560, W - 40), ch = 440;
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
      var size = 15;
      var w = Math.min(this.W - 40, msg.length * size * 1.12 + 44);
      var h = 40;
      var gg = this.toastBg.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.4).drawRoundRect(-w / 2 + 2, -h / 2 + 3, w, h, h / 2).endFill();
      gg.beginFill(0x14283c, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      gg.lineStyle(1.3, gold ? C.gold : 0x3d556e, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
      gg.lineStyle();
      var y = this.H - 92 - (this.padB || 0);
      this.toastBg.visible = true;
      this.toastBg.x = this.cx != null ? this.cx : this.W / 2;
      this.toastBg.y = y;
      this.toastNode.text = msg;
      this.toastNode.color = gold ? C.goldSoft : 0xffffff;
      this.toastNode.visible = true;
      this.toastNode.x = this.toastBg.x;
      this.toastNode.y = y;
      this.toastUntil = Date.now() + 2600;
    },

    /* ---------- 每帧 ---------- */

    update: function (dt) {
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
