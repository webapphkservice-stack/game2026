/* 状元筹界面：骰碗 / 六骰 / 功名横幅 / 计分板 / 历轮得分 / 弹层，横竖屏自适应 */
(function (root) {
  'use strict';

  var ZYC = root.ZYC || (root.ZYC = {});

  var C = {
    bgTop: 0x3c1216,
    bgBottom: 0x160507,
    gold: 0xf0c86a,
    goldSoft: 0xffe9b6,
    red: 0xc23b32,
    redDeep: 0x8e2320,
    text: 0xf6ecdc,
    dim: 0xb99c8c,
    panel: 0x2a0f12,
    danger: 0xe06a5a,
    good: 0x7fe0a0
  };

  var PCOLORS = [0xf0c86a, 0x74b6e6, 0x8fd694];
  var PNAMES = ['你', '阿海', '阿霞'];

  var TITLE_COLORS = {
    liuzi: 0xffd75e,
    wusi: 0xff7a5e,
    sihong: 0xffb04e,
    wuzi: 0xffb04e,
    qiaode: 0x7fe0d0,
    duitang: 0x7fe0d0,
    sanhong: 0xff8a72,
    sijin: 0x8fd694,
    tanhua: 0xffb87a,
    pangyan: 0x9fc8ff,
    erju: 0x9fc8ff,
    yixiu: 0xd9c6ae,
    wu: 0x9c8574
  };

  /* 骰面点位：{-1,0,1} 网格 */
  var PIP_SETS = {
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
  };

  function drawPips(gg, cx, cy, sz, n) {
    var pts = PIP_SETS[n] || [];
    var o = sz * 0.235;
    var r = Math.max(1.5, sz * 0.078);
    var red = (n === 1 || n === 4);
    gg.beginFill(red ? 0xc0392b : 0x2f2a26, 1);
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
    panelTop: 0,
    cardsTop: 0,
    cardH: 66,
    cardW: 0,
    roundY: 0,
    dotsY: 0,
    bowlR: 200,
    bowlCx: 0,
    bowlCy: 0,
    diceSize: 54,
    diceVals: [1, 2, 3, 4, 5, 6],
    diceRot: [0, 0, 0, 0, 0, 0],
    diceJit: null,
    rolling: false,
    rollAcc: 0,
    banner: null,
    overlayNodes: [],
    menuOpen: false,
    menuBetChips: null,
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
      this.diceVals = [1, 2, 3, 4, 5, 6];
      this.diceRot = [0, 0, 0, 0, 0, 0];
      this.diceJit = [];
      for (var i = 0; i < 6; i++) this.diceJit.push([0, 0]);
      this.rolling = false;
      this.banner = null;
      this.overlayNodes = [];
      this.refs = {};

      this.buildBackground();
      this.buildStage();
      this.buildDice();
      this.buildBar();
      this.buildCards();
      this.buildPanel();
      this.buildPool();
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

    buildStage: function () {
      var g = this.g;
      this.refs.stage = g.sprite(function () {}, g.ui);
      this.refs.bowlStamp = g.text('状 元 筹', {
        x: 0, y: 0, size: 14, color: 0x2f5f8f, align: 'center', baseline: 'middle', bold: true
      });
      this.refs.banner = g.sprite(function () {}, g.ui);
      this.refs.bannerTitle = g.text('', {
        x: 0, y: 0, size: 20, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true,
        layer: this.refs.banner
      });
      this.refs.bannerPts = g.text('', {
        x: 0, y: 0, size: 13, color: 0xffe1a0, align: 'center', baseline: 'middle', bold: true,
        layer: this.refs.banner
      });
      this.refs.banner.visible = false;
    },

    buildDice: function () {
      var g = this.g;
      this.refs.dice = [];
      for (var i = 0; i < 6; i++) {
        this.refs.dice.push(g.sprite(function () {}, g.ui));
      }
    },

    buildBar: function () {
      var g = this.g, self = this;
      this.refs.bar = g.sprite(function () {}, g.ui);
      this.refs.title = g.text('状元筹', { x: 34, y: 26, size: 24, color: C.gold, bold: true });

      this.refs.coinsBadge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.24).drawRoundRect(-70, -15, 140, 30, 15).endFill();
        gg.lineStyle(1.3, C.gold, 0.85).drawRoundRect(-70, -15, 140, 30, 15);
        gg.lineStyle();
      }, g.ui);
      this.refs.coinsText = g.text('金币 --', {
        x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true,
        layer: this.refs.coinsBadge
      });
      this.refs.lobbyBtn = this.makeButton('大厅', 82, 36, {
        fill: 0x3a1a1c, stroke: 0x7a4038, color: C.text, size: 15,
        onTap: function () { self.app.exit(); }
      });
    },

    buildCards: function () {
      var g = this.g;
      this.refs.cards = [];
      for (var i = 0; i < 3; i++) {
        var bg = g.sprite(function () {}, g.ui);
        var name = g.text(PNAMES[i], {
          x: 0, y: 0, size: 14, color: PCOLORS[i], align: 'center', baseline: 'middle', bold: true
        });
        var total = g.text('筹分 --', {
          x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true
        });
        var hist = g.text('筹 0 根', {
          x: 0, y: 0, size: 10, color: C.dim, align: 'center', baseline: 'middle'
        });
        this.refs.cards.push({ bg: bg, name: name, total: total, hist: hist });
      }
    },

    buildPanel: function () {
      var g = this.g, self = this;
      this.refs.panelBg = g.sprite(function () {}, g.ui);
      this.refs.heading = g.text('计分板', {
        x: 0, y: 0, size: 16, color: C.gold, align: 'center', bold: true
      });

      this.refs.rows = [];
      for (var i = 0; i < 3; i++) {
        var bg = g.sprite(function () {}, g.ui);
        var name = g.text(PNAMES[i], {
          x: 0, y: 0, size: 16, color: PCOLORS[i], align: 'center', baseline: 'middle', bold: true
        });
        var total = g.text('筹分 --', {
          x: 0, y: 0, size: 17, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true
        });
        var hist = g.text('筹 0 根', {
          x: 0, y: 0, size: 11, color: C.dim, align: 'center', baseline: 'middle'
        });
        this.refs.rows.push({ bg: bg, name: name, total: total, hist: hist });
      }

      this.refs.roundText = g.text('第 1 轮', {
        x: 0, y: 0, size: 14, color: C.gold, align: 'center', bold: true
      });
      this.refs.dots = g.sprite(function () {}, g.ui);
      this.refs.info = g.text('押注 25 金币', {
        x: 0, y: 0, size: 13, color: C.dim, align: 'center'
      });

      this.refs.rollBtn = this.makeButton('掷 骰', 200, 54, {
        fill: C.red, stroke: 0xffd98a, color: 0xfff3d6, size: 20, bold: true,
        onTap: function () { self.app.roll(); }
      });
      this.refs.restartBtn = this.makeButton('重开', 88, 44, {
        fill: 0x3a1a1c, stroke: 0x7a4038, color: C.dim, size: 14,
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

    buildPool: function () {
      var g = this.g;
      this.refs.poolTitle = g.text('筹池', { x: 0, y: 0, size: 13, color: C.gold, bold: true });
      this.refs.poolRows = [];
      for (var i = 0; i < 7; i++) {
        this.refs.poolRows.push(g.text('', { x: 0, y: 0, size: 12, color: C.dim }));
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
      var fill = on ? (o.fill != null ? o.fill : 0x4a2024) : 0x382023;
      var gg = sp.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.32).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, h / 2).endFill();
      gg.beginFill(fill, 1).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      if (o.stroke) {
        gg.lineStyle(1.4, on ? o.stroke : 0x5c3a3e, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
        gg.lineStyle();
      }
      sp.label.color = on ? (o.color != null ? o.color : 0xffffff) : 0x8a6c6c;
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
      gg.beginFill(on ? C.gold : 0x3a1a1e, 1).drawRoundRect(-w / 2, -h / 2, w, h, 11).endFill();
      gg.lineStyle(1.4, on ? 0xffe1a0 : 0x7a4038, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 11);
      gg.lineStyle();
      chip.__label.color = on ? 0x2a1e05 : C.text;
    },

    /* ---------- 几何 ---------- */

    computeGeo: function () {
      var W = this.W, H = this.H;
      if (!this.landscape) {
        this.cardsTop = this.padT + 74;
        this.cardH = 66;
        this.roundY = this.cardsTop + this.cardH + 22;
        this.dotsY = this.roundY + 22;
        this.panelW = this.usableW - 24;
        this.panelH = 200;
        var panelBottom = H - this.padB - 12;
        this.panelTop = panelBottom - this.panelH;
        this.panelCx = this.cx;
        this.panelCy = this.panelTop + this.panelH / 2;

        var areaTop = this.dotsY + 18;
        var areaBottom = this.panelTop - 10;
        this.bowlR = Math.max(80, Math.min((this.usableW - 44) / 2, (areaBottom - areaTop) / 2));
        this.bowlCx = this.cx;
        this.bowlCy = areaTop + (areaBottom - areaTop) / 2;
      } else {
        this.panelW = 380;
        this.panelH = Math.max(320, H - this.padT - this.padB - 100);
        this.panelCx = W - this.padR - 16 - this.panelW / 2;
        this.panelCy = this.padT + 78 + this.panelH / 2;
        this.panelTop = this.panelCy - this.panelH / 2;

        var areaL = this.padL + 14;
        var areaR = this.panelCx - this.panelW / 2 - 22;
        var areaT = this.padT + 88;
        var areaB = H - this.padB - 18;
        this.bowlR = Math.max(110, Math.min((areaR - areaL) / 2, (areaB - areaT) / 2) - 8);
        this.bowlCx = (areaL + areaR) / 2;
        this.bowlCy = (areaT + areaB) / 2;
      }
      this.diceSize = this.bowlR * 0.30;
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

      this.computeGeo();
      this.redrawBg();
      this.redrawBar();
      this.redrawPanel();
      this.redrawBowl();
      this.positionNodes();
      this.redrawCards();
      this.redrawRows();
      this.redrawDice();
      this.redrawBanner();
      this.redrawDots();
      this.layoutOverlay();
    },

    positionNodes: function () {
      // 顶栏
      this.refs.title.x = this.padL + 32;
      this.refs.title.y = this.padT + 26;
      this.refs.coinsBadge.x = this.W - this.padR - 190;
      this.refs.coinsBadge.y = this.padT + 39;
      this.refs.lobbyBtn.x = this.W - this.padR - 76;
      this.refs.lobbyBtn.y = this.padT + 39;

      // 右侧/底部计分面板背景
      this.refs.panelBg.x = this.panelCx;
      this.refs.panelBg.y = this.panelCy;

      // 碗
      this.refs.stage.x = this.bowlCx;
      this.refs.stage.y = this.bowlCy;
      this.refs.bowlStamp.x = this.bowlCx;
      this.refs.bowlStamp.y = this.bowlCy + this.bowlR * 0.80;
      this.refs.bowlStamp.size = Math.max(9, this.bowlR * 0.072);
      this.refs.bowlStamp.visible = this.bowlR >= 90;
      this.refs.banner.x = this.bowlCx;
      this.refs.banner.y = this.bowlCy - this.bowlR * 0.60;

      var i, r, row;

      if (!this.landscape) {
        var totalW = this.usableW - 32;
        var gap = 8;
        this.cardW = (totalW - gap * 2) / 3;
        var left = this.cx - totalW / 2;
        var cy = this.cardsTop + this.cardH / 2;
        for (i = 0; i < 3; i++) {
          var c = this.refs.cards[i];
          var x = left + this.cardW / 2 + i * (this.cardW + gap);
          c.bg.x = x;
          c.bg.y = cy;
          c.name.x = x - this.cardW * 0.24;
          c.name.y = cy - 15;
          c.name.size = 14;
          c.total.x = x + this.cardW * 0.20;
          c.total.y = cy - 15;
          c.total.size = 15;
          c.hist.x = x;
          c.hist.y = cy + 18;
          c.hist.size = 10;
          c.bg.visible = true;
          c.name.visible = true;
          c.total.visible = true;
          c.hist.visible = true;
        }
        this.refs.roundText.visible = true;
        this.refs.roundText.x = this.cx;
        this.refs.roundText.y = this.roundY;
        this.refs.dots.visible = true;
        this.refs.dots.x = this.cx;
        this.refs.dots.y = this.dotsY;

        this.refs.heading.visible = false;
        for (i = 0; i < 3; i++) {
          row = this.refs.rows[i];
          row.bg.visible = false;
          row.name.visible = false;
          row.total.visible = false;
          row.hist.visible = false;
        }

        var pTop = this.panelTop;
        var pLeft = this.panelCx - this.panelW / 2;
        this.refs.info.x = this.panelCx;
        this.refs.info.y = pTop + 26;
        this.refs.info.size = 13;
        this.refs.rollBtn.x = this.panelCx - 62;
        this.refs.rollBtn.y = pTop + 74;
        this.refs.restartBtn.x = this.panelCx + 140;
        this.refs.restartBtn.y = pTop + 74;
        for (i = 0; i < this.refs.logLines.length; i++) {
          var line = this.refs.logLines[i];
          line.visible = i < 3;
          line.x = pLeft + 20;
          line.y = pTop + 112 + i * 20;
          line.size = 11;
        }
        this.refs.logTitle.visible = false;
        this.refs.poolTitle.visible = false;
        for (i = 0; i < this.refs.poolRows.length; i++) this.refs.poolRows[i].visible = false;
      } else {
        for (i = 0; i < 3; i++) {
          var card = this.refs.cards[i];
          card.bg.visible = false;
          card.name.visible = false;
          card.total.visible = false;
          card.hist.visible = false;
        }
        this.refs.roundText.visible = false;
        this.refs.dots.visible = true;

        var top = this.panelTop;
        var pLeft2 = this.panelCx - this.panelW / 2;
        this.refs.heading.visible = true;
        this.refs.heading.x = this.panelCx;
        this.refs.heading.y = top + 30;

        var rowW = this.panelW - 36;
        var rowH = 68;
        var rowsTop = top + 58;
        this.rowW = rowW;
        this.rowH = rowH;
        for (i = 0; i < 3; i++) {
          var cy2 = rowsTop + i * (rowH + 8) + rowH / 2;
          var row2 = this.refs.rows[i];
          row2.bg.visible = true;
          row2.name.visible = true;
          row2.total.visible = true;
          row2.hist.visible = true;
          row2.bg.x = this.panelCx;
          row2.bg.y = cy2;
          row2.name.x = this.panelCx - rowW * 0.30;
          row2.name.y = cy2 - 12;
          row2.name.size = 16;
          row2.total.x = this.panelCx + rowW * 0.12;
          row2.total.y = cy2 - 12;
          row2.total.size = 17;
          row2.hist.x = this.panelCx + rowW * 0.12;
          row2.hist.y = cy2 + 14;
          row2.hist.size = 11;
        }

        var infoY = rowsTop + 3 * (rowH + 8) + 18;
        this.refs.info.x = this.panelCx;
        this.refs.info.y = infoY;
        this.refs.info.size = 13;
        this.refs.dots.x = this.panelCx;
        this.refs.dots.y = infoY + 22;
        this.refs.rollBtn.x = this.panelCx - 52;
        this.refs.rollBtn.y = infoY + 60;
        this.refs.restartBtn.x = this.panelCx + 106;
        this.refs.restartBtn.y = infoY + 60;

        var hy = infoY + 108;
        this.refs.poolTitle.visible = true;
        this.refs.poolTitle.x = pLeft2 + 26;
        this.refs.poolTitle.y = hy;
        for (i = 0; i < this.refs.poolRows.length; i++) {
          this.refs.poolRows[i].visible = true;
          this.refs.poolRows[i].x = pLeft2 + 26;
          this.refs.poolRows[i].y = hy + 26 + i * 20;
          this.refs.poolRows[i].size = 12;
        }

        this.refs.logTitle.visible = true;
        this.refs.logTitle.x = pLeft2 + 26;
        this.refs.logTitle.y = hy + 26 + 7 * 20 + 14;
        for (i = 0; i < this.refs.logLines.length; i++) {
          var line2 = this.refs.logLines[i];
          line2.visible = true;
          line2.x = pLeft2 + 26;
          line2.y = this.refs.logTitle.y + 24 + i * 20;
          line2.size = 12;
        }
      }
    },

    layoutOverlay: function () {
      var root = this.overlayNodes[0];
      if (root) {
        root.x = this.cx;
        root.y = this.H / 2;
        this.g.toFront(root);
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
      // 角落暖光
      gg.beginFill(0x8e2320, 0.20).drawCircle(W * 0.16, H * 0.12, Math.max(W, H) * 0.42).endFill();
      gg.beginFill(0x8e2320, 0.12).drawCircle(W * 0.88, H * 0.86, Math.max(W, H) * 0.36).endFill();
    },

    redrawBar: function () {
      var gg = this.refs.bar.graphics;
      var padL = this.padL, padT = this.padT;
      var x = padL + 12, w = this.usableW - 24;
      gg.clear();
      gg.beginFill(0x000000, 0.32).drawRoundRect(x, padT + 15, w, 54, 14).endFill();
      gg.beginFill(0x2a0d10, 0.88).drawRoundRect(x, padT + 12, w, 54, 14).endFill();
      gg.lineStyle(1.2, 0x6e332e, 0.9).drawRoundRect(x, padT + 12, w, 54, 14);
      gg.lineStyle();
    },

    redrawPanel: function () {
      var gg = this.refs.panelBg.graphics;
      var w = this.panelW, h = this.panelH;
      gg.clear();
      gg.beginFill(0x000000, 0.30).drawRoundRect(-w / 2 + 3, -h / 2 + 5, w, h, 16).endFill();
      gg.beginFill(C.panel, 0.93).drawRoundRect(-w / 2, -h / 2, w, h, 16).endFill();
      gg.lineStyle(1.2, 0x6a312c, 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 16);
      gg.lineStyle();
      gg.beginFill(C.gold, 0.9).drawRect(-w / 2 + 16, -h / 2 + 0.5, 62, 2).endFill();
    },

    redrawBowl: function () {
      var gg = this.refs.stage.graphics;
      var r = this.bowlR;
      gg.clear();

      // 圆桌与暖光
      gg.beginFill(0x000000, 0.34).drawCircle(0, r * 0.05, r * 1.32).endFill();
      gg.beginFill(0x5c1517, 0.55).drawCircle(0, 0, r * 1.26).endFill();
      gg.lineStyle(Math.max(1, r * 0.006), C.gold, 0.22).drawCircle(0, 0, r * 1.22);
      gg.lineStyle();
      // 金色小点沿桌沿
      for (var i = 0; i < 12; i++) {
        var a = Math.PI * 2 * i / 12 + Math.PI / 12;
        gg.beginFill(C.gold, 0.18)
          .drawCircle(Math.cos(a) * r * 1.20, Math.sin(a) * r * 1.20, Math.max(1.2, r * 0.012))
          .endFill();
      }

      // 碗身（俯视）
      gg.beginFill(0x000000, 0.30).drawCircle(0, r * 0.04, r * 1.04).endFill();
      gg.beginLinearGradientFill(-r, -r, r, r, [
        { offset: 0, color: 0xfff6e2 },
        { offset: 0.55, color: 0xf2e6cc },
        { offset: 1, color: 0xd6c19c }
      ]).drawCircle(0, 0, r).endFill();
      // 青花装饰圈
      gg.lineStyle(Math.max(2, r * 0.034), 0x2f5f8f, 0.72).drawCircle(0, 0, r * 0.952);
      gg.lineStyle(Math.max(1, r * 0.007), 0x2f5f8f, 0.5).drawCircle(0, 0, r * 0.918);
      // 内壁
      gg.beginFill(0x8a5a3c, 1).drawCircle(0, 0, r * 0.898).endFill();
      gg.beginLinearGradientFill(0, -r * 0.9, 0, r * 0.9, [
        { offset: 0, color: 0x45261b },
        { offset: 0.6, color: 0x7a4a33 },
        { offset: 1, color: 0x93603f }
      ]).drawCircle(0, 0, r * 0.882).endFill();
      // 内底
      gg.beginFill(0x6b3d2a, 1).drawCircle(0, r * 0.03, r * 0.715).endFill();
      gg.beginFill(0x7d4a33, 0.5).drawCircle(0, -r * 0.04, r * 0.60).endFill();
      // 内壁高光
      gg.lineStyle(Math.max(1, r * 0.006), 0xffffff, 0.20).drawCircle(0, 0, r * 0.82);
      gg.lineStyle();
    },

    redrawCards: function () {
      if (this.landscape) return;
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var c = this.refs.cards[i];
        var gg = c.bg.graphics;
        var w = this.cardW, h = this.cardH;
        var p = s.players && s.players[i];
        var cur = s.phase === 'playing' && !s.over && s.turn === i;
        gg.clear();
        gg.beginFill(0x000000, 0.26).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, 12).endFill();
        gg.beginFill(cur ? 0x5a2020 : 0x3a1418, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 12).endFill();
        gg.lineStyle(cur ? 2 : 1.2, cur ? C.gold : 0x6a312c, cur ? 0.95 : 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 12);
        gg.lineStyle();
        if (cur) gg.beginFill(C.gold, 0.95).drawCircle(-w / 2 + 10, -h / 2 + 10, 3).endFill();
      }
    },

    redrawRows: function () {
      if (!this.landscape) return;
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var row = this.refs.rows[i];
        var gg = row.bg.graphics;
        var w = this.rowW, h = this.rowH;
        var cur = s.phase === 'playing' && !s.over && s.turn === i;
        gg.clear();
        gg.beginFill(0x000000, 0.24).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, 12).endFill();
        gg.beginFill(cur ? 0x5a2020 : 0x3a1418, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 12).endFill();
        gg.lineStyle(cur ? 2 : 1.2, cur ? C.gold : 0x6a312c, cur ? 0.95 : 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 12);
        gg.lineStyle();
        if (cur) gg.beginFill(C.gold, 0.95).drawCircle(-w / 2 + 11, 0, 3.2).endFill();
      }
    },

    redrawDice: function () {
      var size = this.diceSize;
      var offs = [
        [-1.20, -0.88], [0.02, -1.02], [1.18, -0.82],
        [-1.10, 0.78], [0.10, 0.94], [1.22, 0.72]
      ];
      for (var i = 0; i < 6; i++) {
        var sp = this.refs.dice[i];
        var jit = this.diceJit[i] || [0, 0];
        sp.x = this.bowlCx + offs[i][0] * size + jit[0] * size;
        sp.y = this.bowlCy + offs[i][1] * size + size * 0.08 + jit[1] * size;
        sp.rotation = this.diceRot[i];
        this.drawDie(sp, this.diceVals[i], size);
      }
    },

    drawDie: function (sp, v, size) {
      var gg = sp.graphics;
      var s = size;
      var rad = s * 0.18;
      gg.clear();
      gg.beginFill(0x000000, 0.32).drawRoundRect(-s / 2 + s * 0.05, -s / 2 + s * 0.08, s, s, rad).endFill();
      gg.beginFill(0xfbf5e6, 1).drawRoundRect(-s / 2, -s / 2, s, s, rad).endFill();
      gg.lineStyle(Math.max(1, s * 0.028), 0xc9b389, 0.9).drawRoundRect(-s / 2, -s / 2, s, s, rad);
      gg.lineStyle();
      drawPips(gg, 0, 0, s, v || 1);
    },

    redrawBanner: function () {
      var sp = this.refs.banner;
      var b = this.banner;
      if (!b) {
        sp.visible = false;
        sp.scaleX = 1;
        sp.scaleY = 1;
        return;
      }
      var r = this.bowlR;
      var size = Math.max(12, Math.min(26, r * 0.112));
      var w = Math.max(size * b.title.length + 30, r * 0.60);
      var h = size * 2.42;
      var gg = sp.graphics;
      var tint = TITLE_COLORS[b.key] || C.gold;
      gg.clear();
      gg.beginFill(0x000000, 0.34).drawRoundRect(-w / 2 + 2, -h / 2 + 4, w, h, 10).endFill();
      gg.beginFill(0x8e1f1c, 0.97).drawRoundRect(-w / 2, -h / 2, w, h, 10).endFill();
      gg.lineStyle(2, tint, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 10);
      gg.lineStyle(1, 0xffe9b0, 0.45).drawRoundRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 7);
      gg.lineStyle();

      this.refs.bannerTitle.text = b.title;
      this.refs.bannerTitle.size = size;
      this.refs.bannerTitle.color = tint;
      this.refs.bannerTitle.y = -h * 0.15;
      this.refs.bannerPts.text = b.points > 0 ? ('＋' + b.points + ' 分') : '无分';
      this.refs.bannerPts.size = Math.max(10, size * 0.66);
      this.refs.bannerPts.color = 0xffe1a0;
      this.refs.bannerPts.y = h * 0.24;
      sp.x = this.bowlCx;
      sp.y = this.bowlCy - this.bowlR * 0.60;
      sp.visible = true;
      if (!b.shown) {
        b.shown = true;
        sp.scaleX = 0.84;
        sp.scaleY = 0.84;
      }
    },

    redrawDots: function () {
      var gg = this.refs.dots.graphics;
      var s = this.app.state;
      var total = s.totalValue || 192;
      var leftValue = typeof s.poolValue === 'number' ? s.poolValue : total;
      var taken = Math.max(0, Math.min(1, (total - leftValue) / total));
      var maxW = this.landscape ? this.panelW - 80 : this.usableW * 0.56;
      var w = Math.min(maxW, 260);
      var h = 6;
      gg.clear();
      gg.beginFill(0x000000, 0.35).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      if (taken > 0) {
        gg.beginFill(C.gold, 0.95).drawRoundRect(-w / 2, -h / 2, Math.max(h, w * taken), h, h / 2).endFill();
      }
      gg.lineStyle(1, 0x7a4038, 0.85).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
      gg.lineStyle();
    },

    /* ---------- 同步 ---------- */

    sync: function () {
      this.syncRows();
      this.syncRound();
      this.syncInfo();
      this.syncCoins();
      this.syncRoll();
      this.syncLog();
      this.syncPool();
      this.redrawDice();
      this.redrawBanner();
      if (this.menuOpen) this.syncMenuChips();
    },

    syncRows: function () {
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var p = s.players && s.players[i];
        var card = this.refs.cards[i];
        var row = this.refs.rows[i];
        if (!p) {
          card.name.text = PNAMES[i];
          card.name.color = PCOLORS[i];
          card.total.text = '筹分 --';
          card.hist.text = '筹 0 根';
          row.name.text = PNAMES[i];
          row.name.color = PCOLORS[i];
          row.total.text = '筹分 --';
          row.hist.text = '筹 0 根';
          continue;
        }
        var hist = '筹 ' + p.tallyCount + ' 根' + (p.last ? ' · ' + p.last.title : '');
        card.name.text = p.name;
        card.name.color = PCOLORS[i];
        card.total.text = '筹分 ' + p.total;
        card.hist.text = hist;
        row.name.text = p.name;
        row.name.color = PCOLORS[i];
        row.total.text = '筹分 ' + p.total;
        row.hist.text = hist;
      }
      this.redrawCards();
      this.redrawRows();
    },

    syncRound: function () {
      var s = this.app.state;
      this.refs.roundText.text = '第 ' + s.round + ' 轮';
      this.redrawDots();
    },

    syncInfo: function () {
      var s = this.app.state;
      this.refs.info.text = this.landscape
        ? ('第 ' + s.round + ' 轮 · 押注 ' + s.bet + ' · 筹池余 ' + s.poolValue + ' 分')
        : ('押注 ' + s.bet + ' 金币 · 人均 ' + s.average + ' 分 · 余筹 ' + s.poolValue + ' 分');
    },

    syncCoins: function () {
      var coins = this.app.state.coins;
      this.refs.coinsText.text = '金币 ' + (coins === null ? '--' : String(coins));
    },

    syncRoll: function () {
      var s = this.app.state;
      var can = s.phase === 'playing' && !s.over && s.turn === 0 && s.awaitRoll && !s.rolling;
      this.redrawButton(this.refs.rollBtn, can);
      this.refs.rollBtn.label.text = can ? '掷 骰'
        : (s.over ? '本局结束' : (s.phase === 'playing' ? '等待中' : '准备中'));
    },

    syncLog: function () {
      var s = this.app.state;
      var n = this.refs.logLines.length;
      var want = this.landscape ? 4 : 3;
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

    syncPool: function () {
      var s = this.app.state;
      var pool = s.pool || [];
      for (var i = 0; i < this.refs.poolRows.length; i++) {
        var row = this.refs.poolRows[i];
        var t = pool[i];
        if (!t) { row.text = ''; continue; }
        row.text = t.name + ' ' + t.value + ' 分 · 余 ' + t.left + '/' + t.total;
        row.color = t.left > 0 ? C.text : 0x5f4042;
      }
      this.redrawDots();
    },

    /* ---------- 掷骰动效 ---------- */

    resetDice: function () {
      this.rolling = false;
      this.banner = null;
      this.diceVals = [1, 2, 3, 4, 5, 6];
      this.diceRot = [0, 0, 0, 0, 0, 0];
      for (var i = 0; i < 6; i++) this.diceJit[i] = [0, 0];
      this.redrawDice();
      this.redrawBanner();
    },

    onRound: function () {
      this.banner = null;
      this.redrawBanner();
      this.sync();
    },

    startRoll: function (player) {
      this.rolling = true;
      this.rollAcc = 0;
      this.banner = null;
      this.redrawBanner();
      this.rollPlayer = player;
      for (var i = 0; i < 6; i++) {
        this.diceRot[i] = (Math.random() - 0.5) * 0.7;
        this.diceJit[i] = [(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12];
      }
      this.redrawDice();
      this.syncRoll();
    },

    settleDice: function (m) {
      this.rolling = false;
      this.diceVals = (m.dice && m.dice.length === 6) ? m.dice.slice() : [1, 2, 3, 4, 5, 6];
      for (var i = 0; i < 6; i++) {
        this.diceRot[i] = 0;
        this.diceJit[i] = [0, 0];
      }
      this.banner = {
        title: m.title || '',
        key: m.titleKey || 'wu',
        points: typeof m.gainedPoints === 'number' ? m.gainedPoints : (m.points || 0),
        at: Date.now()
      };
      this.redrawDice();
      this.redrawBanner();
      this.syncRoll();
    },

    /* ---------- 弹层 ---------- */

    openMenu: function () {
      this.closeOverlay();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(620, W - 40), ch = 540;

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.64).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x2a0f12, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
        gg.lineStyle(2, C.gold, 0.75).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22);
        gg.lineStyle();
      }, g.ui);
      this.overlayNodes = [root];
      this.menuOpen = true;

      g.text('状元筹', {
        x: 0, y: -ch / 2 + 58, size: 34, color: C.gold, align: 'center', bold: true, layer: root
      });
      g.text('传统筹码版 · 3 人局 · 63 根筹', {
        x: 0, y: -ch / 2 + 98, size: 15, color: C.dim, align: 'center', layer: root
      });
      g.text('六骰博筹：四红夺状元，五红/五子亦可夺元', {
        x: 0, y: -ch / 2 + 130, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('六子全 192 通吃 · 巧得 32', {
        x: 0, y: -ch / 2 + 154, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('三红/对堂/探花/旁眼 16 · 四进 4', {
        x: 0, y: -ch / 2 + 178, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('二举 2 · 一秀 1 · 筹尽即止', {
        x: 0, y: -ch / 2 + 202, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('结算：总值 192，人均 64 分，按分差付筹', {
        x: 0, y: -ch / 2 + 226, size: 13, color: C.dim, align: 'center', layer: root
      });

      g.text('押注', { x: 0, y: -ch / 2 + 268, size: 15, color: C.dim, align: 'center', layer: root });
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
          chip.y = -ch / 2 + 314;
          self.menuBetChips.push(chip);
        })(bets[b], b);
      }

      var start = this.makeButton('开始博筹', 280, 60, {
        fill: C.red, stroke: 0xffd98a, color: 0xfff3d6, size: 20, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      start.x = 0;
      start.y = -ch / 2 + 384;

      var lobby = this.makeButton('返回大厅', 200, 46, {
        fill: 0x3a1a1e, stroke: 0x7a4038, color: C.dim, size: 15,
        onTap: function () { self.app.exit(); }
      }, root);
      lobby.x = 0;
      lobby.y = -ch / 2 + 446;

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

    showResult: function (over) {
      this.closeOverlay();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(560, W - 40), ch = 440;
      var win = over.winner === 'win';
      var draw = over.winner === 'draw';
      var title = draw ? '平 局' : win ? '胜 利' : '失 败';
      var color = draw ? C.gold : win ? C.good : C.danger;
      var reason = over.reason === 'jackpot' ? '六子全 · 通吃全场'
        : over.reason === 'rounds' ? '轮次上限 · 按筹分结算'
        : '筹池已空 · 按人均 ' + (over.average || 64) + ' 分结算';

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.68).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x2a0f12, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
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

      var scores = over.scores || [];
      for (var i = 0; i < scores.length && i < 3; i++) {
        var sc = scores[i];
        var sign = sc.diff > 0 ? '+' : '';
        g.text(sc.name + ' · 筹分 ' + sc.total + '（' + sign + sc.diff + '）', {
          x: 0, y: -ch / 2 + 196 + i * 26, size: 14,
          color: sc.id === 0 ? C.goldSoft : C.dim, align: 'center', layer: root
        });
      }
      g.text('人均 ' + (over.average || 64) + ' 分 · 共 ' + (over.totalValue || 192) + ' 分', {
        x: 0, y: -ch / 2 + 286, size: 12, color: C.dim, align: 'center', layer: root
      });

      var again = this.makeButton('再来一局', 200, 54, {
        fill: C.red, stroke: 0xffd98a, color: 0xfff3d6, size: 18, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      again.x = -110;
      again.y = ch / 2 - 62;

      var lobby = this.makeButton('返回大厅', 190, 54, {
        fill: 0x3a1a1e, stroke: 0x7a4038, color: C.text, size: 17,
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
      gg.beginFill(0x3a1418, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      gg.lineStyle(1.3, gold ? C.gold : 0x7a4038, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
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
      if (this.rolling) {
        this.rollAcc += dt;
        if (this.rollAcc > 0.075) {
          this.rollAcc = 0;
          for (var i = 0; i < 6; i++) {
            this.diceVals[i] = 1 + Math.floor(Math.random() * 6);
            this.diceRot[i] = (Math.random() - 0.5) * 0.7;
            this.diceJit[i] = [(Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.14];
          }
          this.redrawDice();
        }
      }
      if (this.banner) {
        var age = (Date.now() - this.banner.at) / 1000;
        var k = Math.min(1, age / 0.18);
        var sc = 0.84 + 0.16 * (1 - (1 - k) * (1 - k));
        this.refs.banner.scaleX = sc;
        this.refs.banner.scaleY = sc;
        if (age > 2.6) {
          this.banner = null;
          this.redrawBanner();
        }
      }
      if (this.toastNode && this.toastNode.visible && Date.now() > this.toastUntil) {
        this.toastNode.visible = false;
        this.toastBg.visible = false;
      }
    }
  };

  ZYC.UI = UI;
})(window);
