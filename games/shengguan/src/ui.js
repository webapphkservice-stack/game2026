/* 升官图界面：宣纸棋盘 / 蛇形官道 / 三色棋子 / 单骰 / 仕途榜 / 弹层，横竖屏自适应 */
(function (root) {
  'use strict';

  var SGC = root.SGC || (root.SGC = {});

  var C = {
    bgTop: 0x16241f,
    bgBottom: 0x080f0d,
    paperTop: 0xf1e8d2,
    paperBottom: 0xe2d7bd,
    ink: 0x33382f,
    inkSoft: 0x7c725d,
    gold: 0xe8c877,
    goldSoft: 0xffe9b6,
    red: 0xc2453a,
    redDeep: 0x8f2c22,
    text: 0xf3ecdc,
    dim: 0xa9a08c,
    panel: 0x141f1b,
    danger: 0xe06a5a,
    good: 0x7fe0a0
  };

  var PCOLORS = [0xc2453a, 0x3f6f9e, 0x4f8a5f];
  var PNAMES = ['你', '阿福', '阿贵'];
  var PLETTER = ['你', '福', '贵'];

  var CELL_STYLE = {
    normal: { fill: 0xf8f1de, stroke: 0xbcab8b, name: 0x33382f, rank: 0x82765e, badge: 0x82765e },
    start: { fill: 0xe9e0c8, stroke: 0xb9a887, name: 0x5f5a4c, rank: 0x82765e, badge: 0x82765e },
    promote: { fill: 0xdfeacb, stroke: 0x8fae7a, name: 0x2f5a36, rank: 0x5f7a4f, badge: 0x3d7a44 },
    demote: { fill: 0xf3d9ce, stroke: 0xc78f7a, name: 0x8a3526, rank: 0xa06050, badge: 0xa8402e },
    salary: { fill: 0xf4e5b8, stroke: 0xc9a85e, name: 0x6d4c10, rank: 0x8a6a2a, badge: 0x8a6210 },
    rest: { fill: 0xdfe2e6, stroke: 0x9aa3ad, name: 0x46505c, rank: 0x6a7480, badge: 0x5a6470 },
    end: { fill: 0xb23a2c, stroke: 0xe8c877, name: 0xffe9b6, rank: 0xf0c86a, badge: 0xffe9b6 }
  };

  function badgeText(effect) {
    if (!effect) return '';
    if (effect.type === 'promote') return '↑' + effect.n;
    if (effect.type === 'demote') return '↓' + effect.n;
    if (effect.type === 'salary') return '俸+' + effect.n;
    if (effect.type === 'rest') return '停';
    if (effect.type === 'end') return '终';
    if (effect.type === 'start') return '起';
    return '';
  }

  function styleKey(effect) {
    if (!effect) return 'normal';
    if (effect.type === 'promote') return 'promote';
    if (effect.type === 'demote') return 'demote';
    if (effect.type === 'salary') return 'salary';
    if (effect.type === 'rest') return 'rest';
    if (effect.type === 'end') return 'end';
    if (effect.type === 'start') return 'start';
    return 'normal';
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

    cell: 80,
    gap: 5,
    cellPad: 12,
    boardW: 0,
    boardH: 0,
    boardCx: 0,
    boardCy: 0,
    cellCenters: [],
    tokenR: 10,

    cardsTop: 0,
    cardH: 60,
    cardW: 0,

    panelW: 0,
    panelH: 0,
    panelCx: 0,
    panelCy: 0,
    panelTop: 0,
    rowW: 0,
    rowH: 64,

    board: [],
    diceVal: 1,
    rolling: false,
    rollAcc: 0,
    displayPos: [0, 0, 0],
    anim: null,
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
      this.displayPos = [0, 0, 0];
      this.anim = null;
      this.banner = null;
      this.overlayNodes = [];
      this.refs = {};

      this.buildBackground();
      this.buildTopbar();
      this.buildBoard();
      this.buildPanel();
      this.buildBanner();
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

    /* ---------- 官职头像 ---------- */

    avatarKeyFor: function (title, rank) {
      var t = title || '';
      if (t === '太师') return 'taishi';
      if (t === '太保' || t === '大学士' || t === '协办大学士') return 'grand';
      if (rank === '从一品' || t === '尚书') return 'minister';
      if (rank === '正二品' || rank === '从二品') return 'governor';
      if (rank === '正三品' || rank === '从三品') return 'provincial';
      if (rank === '正四品' || rank === '从四品') return 'circuit';
      if (rank === '正五品' || rank === '从五品' || rank === '正六品' || rank === '从六品') return 'prefect';
      if (rank === '正七品' || rank === '从七品' || rank === '正八品' || rank === '正九品') return 'county';
      return 'scholar';
    },

    createAvatar: function (base, parent) {
      var g = this.g;
      var rad = Math.max(1, base * 0.02);
      var box = g.sprite(function (gg) {
        gg.beginFill(0xe9dfc7, 1).drawRoundRect(-base / 2, -base / 2, base, base, rad).endFill();
        gg.beginFill(0x5b6a5f, 0.30).drawCircle(0, -base * 0.10, base * 0.13).endFill();
        gg.beginFill(0x5b6a5f, 0.20).drawRoundRect(-base * 0.20, base * 0.03, base * 0.40, base * 0.22, base * 0.08).endFill();
      }, parent || g.ui);
      var ring = g.sprite(function (gg) {
        gg.lineStyle(Math.max(1.2, base * 0.032), 0xc9a85e, 0.95).drawRoundRect(-base / 2, -base / 2, base, base, rad);
        gg.lineStyle(Math.max(1, base * 0.014), 0x2a160c, 0.55).drawRoundRect(-base / 2 - 1.5, -base / 2 - 1.5, base + 3, base + 3, rad + 1);
        gg.lineStyle();
      }, parent || g.ui);
      return { key: null, base: base, box: box, ring: ring, img: null, token: 0 };
    },

    setAvatarKey: function (slot, key) {
      if (!slot || !key) return;
      if (slot.key === key) return;
      slot.key = key;
      var self = this;
      var token = ++slot.token;
      if (slot.img) {
        try { this.g.remove(slot.img); } catch (e) {}
        slot.img = null;
      }
      this.g.image('assets/avatar/' + key + '.jpg', {
        x: 0, y: 0, width: slot.base, height: slot.base, smooth: true, layer: slot.box
      }).then(function (img) {
        if (!img) return;
        if (slot.token !== token || slot.key !== key) {
          try { self.g.remove(img); } catch (e) {}
          return;
        }
        img.x = 0;
        img.y = 0;
        slot.img = img;
      }).catch(function () {});
    },

    layoutAvatar: function (slot, x, y, target, visible) {
      if (!slot) return;
      if (!visible) {
        slot.box.visible = false;
        slot.ring.visible = false;
        return;
      }
      var k = target / slot.base;
      slot.box.x = x;
      slot.box.y = y;
      slot.box.scaleX = k;
      slot.box.scaleY = k;
      slot.ring.x = x;
      slot.ring.y = y;
      slot.ring.scaleX = k;
      slot.ring.scaleY = k;
      slot.box.visible = true;
      slot.ring.visible = true;
    },

    /* ---------- 构建 ---------- */

    buildBackground: function () {
      this.refs.bg = this.g.sprite(function () {}, this.g.world);
    },

    buildTopbar: function () {
      var g = this.g, self = this;
      this.refs.bar = g.sprite(function () {}, g.ui);
      this.refs.title = g.text('升官图', { x: 34, y: 24, size: 24, color: C.gold, bold: true });
      this.refs.subtitle = g.text('仕 途 官 道', {
        x: 130, y: 32, size: 12, color: C.dim, bold: true
      });

      this.refs.coinsBadge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.24).drawRoundRect(-70, -15, 140, 30, 15).endFill();
        gg.lineStyle(1.3, C.gold, 0.8).drawRoundRect(-70, -15, 140, 30, 15);
        gg.lineStyle();
      }, g.ui);
      this.refs.coinsText = g.text('金币 --', {
        x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true,
        layer: this.refs.coinsBadge
      });
      this.refs.lobbyBtn = this.makeButton('大厅', 82, 36, {
        fill: 0x1d2b26, stroke: 0x4c6356, color: C.text, size: 15,
        onTap: function () { self.app.exit(); }
      });
    },

    buildBoard: function () {
      var g = this.g;
      this.refs.boardPaper = g.sprite(function () {}, g.ui);
      this.refs.path = g.sprite(function () {}, g.ui);

      this.refs.cells = [];
      for (var i = 0; i < 36; i++) {
        var bg = g.sprite(function () {}, g.ui);
        var name = g.text('', {
          x: 0, y: 0, size: 14, color: C.ink, align: 'center', baseline: 'middle', bold: true, layer: bg
        });
        var rank = g.text('', {
          x: 0, y: 0, size: 9, color: C.inkSoft, align: 'center', baseline: 'middle', layer: bg
        });
        var badge = g.text('', {
          x: 0, y: 0, size: 9, color: C.inkSoft, align: 'right', baseline: 'middle', bold: true, layer: bg
        });
        var avatar = this.createAvatar(64, g.ui);
        this.refs.cells.push({ bg: bg, name: name, rank: rank, badge: badge, avatar: avatar });
      }

      this.refs.tokens = [];
      for (var k = 0; k < 3; k++) {
        var sp = g.sprite(function () {}, g.ui);
        var label = g.text(PLETTER[k], {
          x: 0, y: 0, size: 10, color: 0xffffff, align: 'center', baseline: 'middle', bold: true,
          layer: sp
        });
        this.refs.tokens.push({ sp: sp, label: label });
      }
    },

    buildPanel: function () {
      var g = this.g, self = this;
      this.refs.panelBg = g.sprite(function () {}, g.ui);
      this.refs.heading = g.text('仕途榜', {
        x: 0, y: 0, size: 15, color: C.gold, align: 'center', bold: true
      });

      this.refs.rows = [];
      for (var i = 0; i < 3; i++) {
        var bg = g.sprite(function () {}, g.ui);
        var name = g.text(PNAMES[i], {
          x: 0, y: 0, size: 15, color: PCOLORS[i], align: 'left', baseline: 'middle', bold: true
        });
        var office = g.text('白丁 · 无品', {
          x: 0, y: 0, size: 12, color: C.dim, align: 'left', baseline: 'middle'
        });
        var merit = g.text('功勋 0', {
          x: 0, y: 0, size: 13, color: C.goldSoft, align: 'right', baseline: 'middle', bold: true
        });
        var skip = g.text('', {
          x: 0, y: 0, size: 11, color: C.danger, align: 'right', baseline: 'middle'
        });
        var avatar = this.createAvatar(96, g.ui);
        this.refs.rows.push({ bg: bg, name: name, office: office, merit: merit, skip: skip, avatar: avatar });
      }

      this.refs.cards = [];
      for (var c = 0; c < 3; c++) {
        var cbg = g.sprite(function () {}, g.ui);
        var cname = g.text(PNAMES[c], {
          x: 0, y: 0, size: 14, color: PCOLORS[c], align: 'left', baseline: 'middle', bold: true
        });
        var coffice = g.text('白丁 · 无品', {
          x: 0, y: 0, size: 11, color: C.dim, align: 'left', baseline: 'middle'
        });
        var cmerit = g.text('功勋 0', {
          x: 0, y: 0, size: 12, color: C.goldSoft, align: 'right', baseline: 'middle', bold: true
        });
        var cskip = g.text('', {
          x: 0, y: 0, size: 10, color: C.danger, align: 'right', baseline: 'middle'
        });
        var cavatar = this.createAvatar(96, g.ui);
        this.refs.cards.push({ bg: cbg, name: cname, office: coffice, merit: cmerit, skip: cskip, avatar: cavatar });
      }

      this.refs.info = g.text('第 1 / 30 轮 · 押注 25 金币', {
        x: 0, y: 0, size: 13, color: C.dim, align: 'center'
      });

      this.refs.dice = g.sprite(function () {}, g.ui);
      this.refs.diceCaption = g.text('掷 骰', {
        x: 0, y: 0, size: 11, color: C.dim, align: 'center'
      });

      this.refs.rollBtn = this.makeButton('掷 骰', 190, 50, {
        fill: C.red, stroke: 0xffd98a, color: 0xfff3d6, size: 19, bold: true,
        onTap: function () { self.app.roll(); }
      });
      this.refs.restartBtn = this.makeButton('重开', 86, 42, {
        fill: 0x1d2b26, stroke: 0x4c6356, color: C.dim, size: 14,
        onTap: function () { self.app.backToMenu(); }
      });

      this.refs.logTitle = g.text('仕途动态', {
        x: 0, y: 0, size: 13, color: C.gold, align: 'left', bold: true
      });
      this.refs.logLines = [];
      for (var k2 = 0; k2 < 4; k2++) {
        this.refs.logLines.push(g.text('', {
          x: 0, y: 0, size: 12, color: C.dim, align: 'left'
        }));
      }

      this.refs.hints = [];
      for (var h = 0; h < 3; h++) {
        this.refs.hints.push(g.text('', {
          x: 0, y: 0, size: 11, color: C.dim, align: 'center'
        }));
      }
      this.refs.hints[0].text = '升迁 ↑ 前进 · 贬谪 ↓ 后退 · 俸禄格得功勋 · 留馆停一回合';
      this.refs.hints[1].text = '先至「太师」者胜；三十轮未至，按官位与功勋排名';
      this.refs.hints[2].text = '结算：独占第一赢押注，独占末位输押注，并列不计';
    },

    buildBanner: function () {
      var g = this.g;
      this.refs.banner = g.sprite(function () {}, g.ui);
      this.refs.bannerTitle = g.text('', {
        x: 0, y: 0, size: 20, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true,
        layer: this.refs.banner
      });
      this.refs.bannerSub = g.text('', {
        x: 0, y: 0, size: 12, color: 0xffe1a0, align: 'center', baseline: 'middle',
        layer: this.refs.banner
      });
      this.refs.bannerAvatar = this.createAvatar(128, g.ui);
      this.refs.banner.visible = false;
      this.layoutAvatar(this.refs.bannerAvatar, 0, 0, 1, false);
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

    redrawButton: function (sp, on) {      sp.__enabled = on;
      var o = sp.__opts || {};
      var w = sp.__w, h = sp.__h;
      var fill = on ? (o.fill != null ? o.fill : 0x1d2b26) : 0x233029;
      var gg = sp.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.32).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, h / 2).endFill();
      gg.beginFill(fill, 1).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      if (o.stroke) {
        gg.lineStyle(1.4, on ? o.stroke : 0x3c4c43, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
        gg.lineStyle();
      }
      sp.label.color = on ? (o.color != null ? o.color : 0xffffff) : 0x6c7c72;
    },

    resizeButton: function (sp, w, h, fontSize) {
      if (!sp) return;
      sp.__w = w;
      sp.__h = h;
      if (fontSize) sp.label.size = fontSize;
      this.redrawButton(sp, sp.__enabled !== false);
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
      gg.beginFill(on ? C.gold : 0x1f2d27, 1).drawRoundRect(-w / 2, -h / 2, w, h, 11).endFill();
      gg.lineStyle(1.4, on ? 0xffe1a0 : 0x4c6356, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 11);
      gg.lineStyle();
      chip.__label.color = on ? 0x2a1e05 : C.text;
    },

    /* ---------- 几何 ---------- */

    computeGeo: function () {
      var W = this.W, H = this.H;
      var gap, pad;
      if (!this.landscape) {
        this.cardsTop = this.padT + 74;
        this.cardH = 60;
        this.cardsY = this.cardsTop + this.cardH / 2;

        var boardTop = this.cardsTop + this.cardH + 16;
        var boardW = this.usableW - 24;
        var PANEL_MIN = 180;
        var budget = H - this.padB - 12 - boardTop - PANEL_MIN;
        if (budget < 240) budget = 240;
        pad = 10; gap = 5;
        var bestCols = 6;
        var bestCell = 0;
        var colOpts = [4, 6];
        for (var ci = 0; ci < colOpts.length; ci++) {
          var colsTry = colOpts[ci];
          var rowsTry = 36 / colsTry;
          var cwT = (boardW - pad * 2 - gap * (colsTry - 1)) / colsTry;
          var chT = (budget - pad * 2 - gap * (rowsTry - 1)) / rowsTry;
          var cellT = Math.min(cwT, chT);
          if (cellT > bestCell + 0.5) { bestCell = cellT; bestCols = colsTry; }
        }
        this.cols = bestCols;
        this.rows = 36 / bestCols;
        this.cell = Math.max(24, Math.floor(bestCell));
        this.boardW = this.cell * this.cols + gap * (this.cols - 1) + pad * 2;
        this.boardH = this.cell * this.rows + gap * (this.rows - 1) + pad * 2;
        this.boardCx = this.cx;
        this.boardCy = boardTop + this.boardH / 2;

        this.panelTop = boardTop + this.boardH + 12;
        this.panelW = this.usableW - 24;
        this.panelH = Math.max(150, H - this.padB - 12 - this.panelTop);
        this.panelCx = this.cx;
        this.panelCy = this.panelTop + this.panelH / 2;
      } else {
        this.cols = 6;
        this.rows = 6;
        this.panelW = 356;
        this.panelH = Math.max(320, H - this.padT - this.padB - 96);
        this.panelCx = W - this.padR - 16 - this.panelW / 2;
        this.panelCy = this.padT + 78 + this.panelH / 2;
        this.panelTop = this.panelCy - this.panelH / 2;

        var areaL = this.padL + 18;
        var areaR = this.panelCx - this.panelW / 2 - 18;
        var areaT = this.padT + 84;
        var areaB = H - this.padB - 16;
        var aw = areaR - areaL;
        var ah = areaB - areaT;
        pad = 12; gap = 6;
        var cw2 = (aw - pad * 2 - gap * 5) / 6;
        var ch2 = (ah - pad * 2 - gap * 5) / 6;
        this.cell = Math.max(30, Math.floor(Math.min(cw2, ch2)));
        this.boardW = this.cell * 6 + gap * 5 + pad * 2;
        this.boardH = this.boardW;
        this.boardCx = (areaL + areaR) / 2;
        this.boardCy = areaT + ah / 2;
      }
      this.gap = gap;
      this.cellPad = pad;
      this.tokenR = Math.max(9, this.cell * 0.105);

      var gridW = this.cell * this.cols + gap * (this.cols - 1);
      var gridH = this.cell * this.rows + gap * (this.rows - 1);
      var left = this.boardCx - gridW / 2;
      var top = this.boardCy - gridH / 2;
      this.cellCenters = [];
      for (var i = 0; i < 36; i++) {
        var row = Math.floor(i / this.cols);
        var k = i % this.cols;
        var col = row % 2 === 0 ? k : this.cols - 1 - k;
        this.cellCenters.push({
          x: left + col * (this.cell + gap) + this.cell / 2,
          y: top + (this.rows - 1 - row) * (this.cell + gap) + this.cell / 2
        });
      }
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
      this.redrawPaper();
      this.redrawPath();
      this.layoutCells();
      this.layoutTokens();
      this.redrawTokens();
      this.redrawPanel();
      this.positionNodes();
      this.syncCards();
      this.redrawDice();
      this.redrawBanner();
      this.layoutOverlay();
    },

    positionNodes: function () {
      var padT = this.padT;
      this.refs.title.x = this.padL + 32;
      this.refs.title.y = padT + 24;
      this.refs.subtitle.x = this.padL + 132;
      this.refs.subtitle.y = padT + 32;
      this.refs.subtitle.visible = this.usableW >= 520;

      this.refs.coinsBadge.x = this.W - this.padR - 190;
      this.refs.coinsBadge.y = padT + 39;
      this.refs.lobbyBtn.x = this.W - this.padR - 76;
      this.refs.lobbyBtn.y = padT + 39;

      this.refs.panelBg.x = this.panelCx;
      this.refs.panelBg.y = this.panelCy;

      var panelLeft = this.panelCx - this.panelW / 2;
      var i, row;

      if (!this.landscape) {
        var cardW = (this.usableW - 32 - 16) / 3;
        this.cardW = cardW;
        var left = this.cx - (this.usableW - 32) / 2;
        for (i = 0; i < 3; i++) {
          var card = this.refs.cards[i];
          var x = left + cardW / 2 + i * (cardW + 8);
          var cy = this.cardsY;
          card.bg.visible = true;
          card.name.visible = true;
          card.office.visible = true;
          card.merit.visible = true;
          card.skip.visible = true;
          card.bg.x = x;
          card.bg.y = cy;
          card.name.x = x - cardW / 2 + 52;
          card.name.y = cy - 12;
          card.name.size = 14;
          card.office.x = x - cardW / 2 + 52;
          card.office.y = cy + 13;
          card.office.size = 11;
          card.merit.x = x + cardW / 2 - 12;
          card.merit.y = cy - 12;
          card.merit.size = 12;
          card.skip.x = x + cardW / 2 - 12;
          card.skip.y = cy + 13;
          card.skip.size = 10;
          this.layoutAvatar(card.avatar, x - cardW / 2 + 28, cy, 40, true);
        }
        for (i = 0; i < 3; i++) {
          row = this.refs.rows[i];
          row.bg.visible = false;
          row.name.visible = false;
          row.office.visible = false;
          row.merit.visible = false;
          row.skip.visible = false;
          this.layoutAvatar(row.avatar, 0, 0, 1, false);
        }
        this.refs.heading.visible = false;

        this.refs.info.x = this.panelCx;
        this.refs.info.y = this.panelTop + 18;
        this.refs.info.size = 13;

        var dieSize = Math.max(28, Math.min(44, this.cell * 0.40));
        this.diceSize = dieSize;
        this.refs.dice.x = panelLeft + 20 + dieSize / 2;
        this.refs.dice.y = this.panelTop + 58;
        this.refs.diceCaption.visible = false;

        var compact = Math.min(1, this.panelW / 640);
        var rollW = Math.round(190 * compact);
        var restartW = Math.round(86 * compact);
        this.resizeButton(this.refs.rollBtn, rollW, 50, Math.max(15, 19 * compact));
        this.resizeButton(this.refs.restartBtn, restartW, 42, Math.max(12, 14 * compact));
        var restartX = panelLeft + this.panelW - 14 - restartW / 2;
        var rollX = Math.min(this.panelCx + 30, restartX - restartW / 2 - 10 - rollW / 2);
        rollX = Math.max(rollX, this.refs.dice.x + dieSize / 2 + 12 + rollW / 2);
        this.refs.rollBtn.x = rollX;
        this.refs.rollBtn.y = this.panelTop + 58;
        this.refs.restartBtn.x = restartX;
        this.refs.restartBtn.y = this.panelTop + 58;

        this.refs.logTitle.visible = false;
        var logCount = this.panelH >= 140 ? 2 : 0;
        for (i = 0; i < this.refs.logLines.length; i++) {
          var line = this.refs.logLines[i];
          var show = i >= this.refs.logLines.length - logCount;
          line.visible = show;
          line.x = panelLeft + 22;
          line.y = this.panelTop + 96 + (i - (this.refs.logLines.length - logCount)) * 20;
          line.size = 11;
        }

        for (i = 0; i < 3; i++) {
          this.refs.hints[i].visible = false;
        }
      } else {
        for (i = 0; i < 3; i++) {
          var card2 = this.refs.cards[i];
          card2.bg.visible = false;
          card2.name.visible = false;
          card2.office.visible = false;
          card2.merit.visible = false;
          card2.skip.visible = false;
          this.layoutAvatar(card2.avatar, 0, 0, 1, false);
        }
        for (i = 0; i < 3; i++) this.refs.hints[i].visible = false;

        this.refs.heading.visible = true;
        this.refs.heading.x = this.panelCx;
        this.refs.heading.y = this.panelTop + 28;

        var rowW = this.panelW - 36;
        var rowH = 64;
        var rowsTop = this.panelTop + 54;
        this.rowW = rowW;
        this.rowH = rowH;
        for (i = 0; i < 3; i++) {
          var cy2 = rowsTop + i * (rowH + 8) + rowH / 2;
          row = this.refs.rows[i];
          row.bg.visible = true;
          row.name.visible = true;
          row.office.visible = true;
          row.merit.visible = true;
          row.skip.visible = true;
          row.bg.x = this.panelCx;
          row.bg.y = cy2;
          row.name.x = this.panelCx - rowW / 2 + 64;
          row.name.y = cy2 - 13;
          row.name.size = 15;
          row.office.x = this.panelCx - rowW / 2 + 64;
          row.office.y = cy2 + 13;
          row.office.size = 12;
          row.merit.x = this.panelCx + rowW / 2 - 18;
          row.merit.y = cy2 - 13;
          row.merit.size = 13;
          row.skip.x = this.panelCx + rowW / 2 - 18;
          row.skip.y = cy2 + 13;
          row.skip.size = 11;
          this.layoutAvatar(row.avatar, this.panelCx - rowW / 2 + 34, cy2, 44, true);
        }

        var infoY = rowsTop + 3 * (rowH + 8) + 14;
        this.refs.info.x = this.panelCx;
        this.refs.info.y = infoY;
        this.refs.info.size = 13;

        var dieSize2 = Math.max(46, Math.min(64, this.panelW * 0.19));
        this.diceSize = dieSize2;
        this.refs.dice.x = this.panelCx;
        this.refs.dice.y = infoY + 72;
        this.refs.diceCaption.visible = true;
        this.refs.diceCaption.x = this.panelCx;
        this.refs.diceCaption.y = infoY + 72 + dieSize2 / 2 + 16;

        this.refs.rollBtn.x = this.panelCx - 46;
        this.refs.rollBtn.y = infoY + 156;
        this.refs.restartBtn.x = this.panelCx + 112;
        this.refs.restartBtn.y = infoY + 156;
        this.resizeButton(this.refs.rollBtn, 190, 50, 19);
        this.resizeButton(this.refs.restartBtn, 86, 42, 14);

        this.refs.logTitle.visible = true;
        this.refs.logTitle.x = panelLeft + 26;
        this.refs.logTitle.y = infoY + 206;
        for (i = 0; i < this.refs.logLines.length; i++) {
          var line2 = this.refs.logLines[i];
          line2.visible = true;
          line2.x = panelLeft + 26;
          line2.y = infoY + 232 + i * 20;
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
      gg.beginFill(0x1f3a30, 0.35).drawCircle(W * 0.14, H * 0.12, Math.max(W, H) * 0.42).endFill();
      gg.beginFill(0x2a2018, 0.30).drawCircle(W * 0.9, H * 0.88, Math.max(W, H) * 0.36).endFill();
    },

    redrawBar: function () {
      var gg = this.refs.bar.graphics;
      var x = this.padL + 12;
      var w = this.usableW - 24;
      gg.clear();
      gg.beginFill(0x000000, 0.32).drawRoundRect(x, this.padT + 15, w, 54, 14).endFill();
      gg.beginFill(0x101b17, 0.9).drawRoundRect(x, this.padT + 12, w, 54, 14).endFill();
      gg.lineStyle(1.2, 0x3c5247, 0.9).drawRoundRect(x, this.padT + 12, w, 54, 14);
      gg.lineStyle();
    },

    redrawPaper: function () {
      var gg = this.refs.boardPaper.graphics;
      var w = this.boardW, h = this.boardH;
      gg.clear();
      gg.beginFill(0x000000, 0.42).drawRoundRect(-w / 2 + 4, -h / 2 + 8, w, h, 14).endFill();
      gg.beginLinearGradientFill(0, -h / 2, 0, h / 2, [
        { offset: 0, color: C.paperTop },
        { offset: 1, color: C.paperBottom }
      ]).drawRoundRect(-w / 2, -h / 2, w, h, 14).endFill();
      gg.lineStyle(2, 0x8a7958, 0.9).drawRoundRect(-w / 2, -h / 2, w, h, 14);
      gg.lineStyle(1, 0xffffff, 0.32).drawRoundRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 10);
      gg.lineStyle();

      this.refs.boardPaper.x = this.boardCx;
      this.refs.boardPaper.y = this.boardCy;
    },

    redrawPath: function () {
      var gg = this.refs.path.graphics;
      gg.clear();
      gg.lineStyle(Math.max(1, this.cell * 0.014), 0x9c8a68, 0.45);
      for (var i = 1; i < this.cellCenters.length; i++) {
        var a = this.cellCenters[i - 1];
        var b = this.cellCenters[i];
        gg.moveTo(a.x, a.y);
        gg.lineTo(b.x, b.y);
      }
      gg.lineStyle();
      this.refs.path.x = 0;
      this.refs.path.y = 0;
    },

    layoutCells: function () {
      var size = this.cell;
      for (var i = 0; i < 36; i++) {
        var ref = this.refs.cells[i];
        var c = this.cellCenters[i];
        ref.bg.x = c.x;
        ref.bg.y = c.y;

        var info = this.board[i] || { name: '', rank: '', effect: null };
        var key = styleKey(info.effect);
        var st = CELL_STYLE[key];
        var gg = ref.bg.graphics;
        var rad = Math.max(4, size * 0.09);
        gg.clear();
        gg.beginFill(0x000000, 0.10).drawRoundRect(-size / 2 + 2, -size / 2 + 3, size, size, rad).endFill();
        gg.beginFill(st.fill, 1).drawRoundRect(-size / 2, -size / 2, size, size, rad).endFill();
        gg.lineStyle(key === 'end' ? 2 : 1.2, st.stroke, 0.95).drawRoundRect(-size / 2, -size / 2, size, size, rad);
        if (key === 'end') {
          gg.lineStyle(1, 0xffe9b6, 0.55).drawRoundRect(-size / 2 + 4, -size / 2 + 4, size - 8, size - 8, Math.max(3, rad - 2));
        }
        gg.lineStyle();

        var nameSize = Math.min(size * 0.14, (size - 8) / Math.max(2, info.name.length));
        nameSize = Math.max(7, Math.min(16, nameSize));
        ref.name.text = info.name;
        ref.name.size = nameSize;
        ref.name.color = st.name;
        ref.name.x = 0;
        ref.name.y = size * 0.105;

        var rankSize = Math.max(7, Math.min(10, size * 0.10));
        ref.rank.text = info.rank;
        ref.rank.size = rankSize;
        ref.rank.color = st.rank;
        ref.rank.x = 0;
        ref.rank.y = size * 0.255;
        ref.rank.visible = size >= 64;

        var badgeSize = Math.max(7, Math.min(10, size * 0.10));
        ref.badge.text = badgeText(info.effect);
        ref.badge.size = badgeSize;
        ref.badge.color = st.badge;
        ref.badge.x = size / 2 - 5;
        ref.badge.y = -size / 2 + badgeSize * 1.15;

        if (info.name) {
          this.setAvatarKey(ref.avatar, this.avatarKeyFor(info.name, info.rank));
          this.layoutAvatar(ref.avatar, c.x, c.y - size * 0.145, Math.max(14, size * 0.30), true);
        } else {
          this.layoutAvatar(ref.avatar, 0, 0, 1, false);
        }
      }
      this.layoutTokens();
    },

    layoutTokens: function () {
      var cell = this.cell;
      var groups = {};
      for (var i = 0; i < 3; i++) {
        var p = this.displayPos[i] || 0;
        if (!groups[p]) groups[p] = [];
        groups[p].push(i);
      }
      for (var posKey in groups) {
        if (!Object.prototype.hasOwnProperty.call(groups, posKey)) continue;
        var list = groups[posKey];
        var center = this.cellCenters[Number(posKey)];
        if (!center) continue;
        for (var j = 0; j < list.length; j++) {
          var idx = list[j];
          var tok = this.refs.tokens[idx];
          var r = this.tokenR;
          tok.sp.x = center.x + (j - (list.length - 1) / 2) * r * 2.3;
          tok.sp.y = center.y + cell / 2 - r + 3;
          tok.label.size = Math.max(8, r * 0.95);
        }
      }
    },

    redrawTokens: function () {
      var r = this.tokenR;
      for (var i = 0; i < 3; i++) {
        var gg = this.refs.tokens[i].sp.graphics;
        gg.clear();
        gg.beginFill(0x000000, 0.28).drawCircle(1, 2, r).endFill();
        gg.beginFill(PCOLORS[i], 1).drawCircle(0, 0, r).endFill();
        gg.lineStyle(Math.max(1.2, r * 0.14), 0xfff3d6, 0.95).drawCircle(0, 0, r);
        gg.lineStyle();
      }
    },

    redrawPanel: function () {
      var gg = this.refs.panelBg.graphics;
      var w = this.panelW, h = this.panelH;
      gg.clear();
      gg.beginFill(0x000000, 0.30).drawRoundRect(-w / 2 + 3, -h / 2 + 5, w, h, 16).endFill();
      gg.beginFill(C.panel, 0.94).drawRoundRect(-w / 2, -h / 2, w, h, 16).endFill();
      gg.lineStyle(1.2, 0x3c5247, 0.9).drawRoundRect(-w / 2, -h / 2, w, h, 16);
      gg.lineStyle();
      gg.beginFill(C.gold, 0.85).drawRect(-w / 2 + 16, -h / 2 + 0.5, 58, 2).endFill();
    },

    redrawDice: function () {
      var sp = this.refs.dice;
      var size = this.diceSize || 56;
      var gg = sp.graphics;
      var rad = size * 0.18;
      gg.clear();
      gg.beginFill(0x000000, 0.32).drawRoundRect(-size / 2 + 3, -size / 2 + 5, size, size, rad).endFill();
      gg.beginFill(0xfbf5e6, 1).drawRoundRect(-size / 2, -size / 2, size, size, rad).endFill();
      gg.lineStyle(Math.max(1, size * 0.028), 0xc9b389, 0.9).drawRoundRect(-size / 2, -size / 2, size, size, rad);
      gg.lineStyle();
      this.drawPips(gg, 0, 0, size, this.diceVal);
    },

    drawPips: function (gg, cx, cy, s, n) {
      var sets = {
        1: [[0, 0]],
        2: [[-1, -1], [1, 1]],
        3: [[-1, -1], [0, 0], [1, 1]],
        4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
        5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
        6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
      };
      var pts = sets[n] || [];
      var off = s * 0.235;
      var r = Math.max(1.5, s * 0.078);
      var red = (n === 1 || n === 4);
      gg.beginFill(red ? 0xc0392b : 0x2f2a26, 1);
      for (var i = 0; i < pts.length; i++) {
        gg.drawCircle(cx + pts[i][0] * off, cy + pts[i][1] * off, r);
      }
      gg.endFill();
    },

    redrawBanner: function () {
      var sp = this.refs.banner;
      var b = this.banner;
      if (!b) {
        sp.visible = false;
        sp.scaleX = 1;
        sp.scaleY = 1;
        this.layoutAvatar(this.refs.bannerAvatar, 0, 0, 1, false);
        return;
      }
      var size = Math.max(15, Math.min(24, this.cell * 0.20));
      var avSize = Math.max(30, Math.min(46, size * 2.1));
      var avSpace = avSize + 16;
      var w = Math.max(size * b.title.length + 44, this.cell * 1.5) + avSpace;
      var h = Math.max(size * 2.9, avSize + 14);
      var gg = sp.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.34).drawRoundRect(-w / 2 + 2, -h / 2 + 4, w, h, 10).endFill();
      gg.beginFill(0x18251f, 0.97).drawRoundRect(-w / 2, -h / 2, w, h, 10).endFill();
      gg.lineStyle(2, b.color || C.gold, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 10);
      gg.lineStyle(1, 0xffe9b0, 0.35).drawRoundRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 7);
      gg.lineStyle();

      this.refs.bannerTitle.text = b.title;
      this.refs.bannerTitle.size = size;
      this.refs.bannerTitle.color = b.color || C.gold;
      this.refs.bannerTitle.x = avSpace / 2;
      this.refs.bannerTitle.y = -h * 0.16;
      this.refs.bannerSub.text = b.sub || '';
      this.refs.bannerSub.size = Math.max(10, size * 0.56);
      this.refs.bannerSub.x = avSpace / 2;
      this.refs.bannerSub.y = h * 0.24;

      sp.x = this.boardCx;
      sp.y = this.boardCy - this.cell * 0.1;
      sp.visible = true;
      this.setAvatarKey(this.refs.bannerAvatar, b.avatarKey || 'scholar');
      this.layoutAvatar(this.refs.bannerAvatar, sp.x - w / 2 + 8 + avSize / 2, sp.y, avSize, true);
      if (!b.shown) {
        b.shown = true;
        sp.scaleX = 0.86;
        sp.scaleY = 0.86;
      }
    },

    /* ---------- 同步 ---------- */

    setBoard: function (board) {
      this.board = board || [];
      this.layoutCells();
    },

    sync: function () {
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        if (this.anim && this.anim.player === i) continue;
        var p = s.players && s.players[i];
        this.displayPos[i] = p ? p.pos : 0;
      }
      this.syncCards();
      this.syncInfo();
      this.syncCoins();
      this.syncRoll();
      this.syncLog();
      this.redrawTokens();
      this.layoutTokens();
      this.redrawDice();
      this.redrawBanner();
      if (this.menuOpen) this.syncMenuChips();
    },

    syncCards: function () {
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var p = s.players && s.players[i];
        var card = this.refs.cards[i];
        var r = this.refs.rows[i];
        var cur = s.phase === 'playing' && !s.over && s.turn === i && !this.rolling;
        var title = p ? (p.title || '白丁') : '白丁';
        var rank = p ? (p.rank || '无品') : '无品';
        var merit = p ? (p.merit || 0) : 0;
        var skip = p ? (p.skip || 0) : 0;
        var avatarKey = this.avatarKeyFor(title, rank);
        this.setAvatarKey(card.avatar, avatarKey);
        this.setAvatarKey(r.avatar, avatarKey);

        card.name.text = p ? p.name : PNAMES[i];
        card.name.color = PCOLORS[i];
        card.office.text = title + ' · ' + rank;
        card.merit.text = '功勋 ' + merit;
        card.skip.text = skip > 0 ? '停一回合' : '';

        r.name.text = p ? p.name : PNAMES[i];
        r.name.color = PCOLORS[i];
        r.office.text = title + ' · ' + rank;
        r.merit.text = '功勋 ' + merit;
        r.skip.text = skip > 0 ? '停一回合' : '';

        this.redrawCard(card.bg, this.cardW || 100, this.cardH, cur, i);
        this.redrawRow(r.bg, this.rowW || 200, this.rowH, cur, i);
      }
    },

    redrawCard: function (bg, w, h, cur, i) {
      var gg = bg.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.26).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, 12).endFill();
      gg.beginFill(cur ? 0x2a3f34 : 0x18251f, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 12).endFill();
      gg.lineStyle(cur ? 2 : 1.2, cur ? C.gold : 0x3c5247, cur ? 0.95 : 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 12);
      gg.lineStyle();
      if (cur) gg.beginFill(C.gold, 0.95).drawCircle(-w / 2 + 6, -h / 2 + 6, 3).endFill();
    },

    redrawRow: function (bg, w, h, cur, i) {
      var gg = bg.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.24).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, 12).endFill();
      gg.beginFill(cur ? 0x2a3f34 : 0x18251f, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 12).endFill();
      gg.lineStyle(cur ? 2 : 1.2, cur ? C.gold : 0x3c5247, cur ? 0.95 : 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 12);
      gg.lineStyle();
      if (cur) gg.beginFill(C.gold, 0.95).drawCircle(-w / 2 + 7, 0, 3).endFill();
    },

    syncRows: function () {
      // 行/卡片的可视状态已在布局中切换，这里只保证当前回合高亮
      var s = this.app.state;
      for (var i = 0; i < 3; i++) {
        var cur = s.phase === 'playing' && !s.over && s.turn === i && !this.rolling;
        this.redrawCard(this.refs.cards[i].bg, this.cardW || 100, this.cardH, cur, i);
        this.redrawRow(this.refs.rows[i].bg, this.rowW || 200, this.rowH, cur, i);
      }
    },

    syncInfo: function () {
      var s = this.app.state;
      var max = s.maxRounds || 30;
      this.refs.info.text = '第 ' + s.round + ' / ' + max + ' 轮 · 押注 ' + s.bet + ' 金币';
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
      var lines = [];
      for (var j = 0; j < this.refs.logLines.length; j++) {
        if (this.refs.logLines[j].visible) lines.push(this.refs.logLines[j]);
      }
      var n = lines.length;
      var start = Math.max(0, s.log.length - n);
      for (var i = 0; i < n; i++) {
        var line = lines[i];
        if (start + i < s.log.length) {
          line.text = s.log[start + i];
          line.color = i === n - 1 ? C.goldSoft : C.dim;
        } else {
          line.text = '';
        }
      }
    },

    /* ---------- 掷骰与走位动效 ---------- */

    resetDice: function () {
      this.rolling = false;
      this.anim = null;
      this.banner = null;
      this.diceVal = 1;
      this.redrawDice();
      this.redrawBanner();
      this.syncRoll();
    },

    resetPlayers: function () {
      this.anim = null;
      this.displayPos = [0, 0, 0];
      this.banner = null;
      this.redrawBanner();
      this.layoutTokens();
    },

    startRoll: function (player) {
      this.rolling = true;
      this.rollAcc = 0;
      this.banner = null;
      this.redrawBanner();
      this.rollPlayer = player;
      this.redrawDice();
      this.syncRoll();
    },

    animateDice: function (m) {
      this.rolling = false;
      this.diceVal = m.value || 1;
      this.redrawDice();
      if (this.anim) {
        var old = this.anim;
        this.displayPos[old.player] = old.path[old.path.length - 1];
      }
      var path = (m.path && m.path.length) ? m.path.slice() : [typeof m.to === 'number' ? m.to : (m.pos || 0)];
      if (typeof m.from === 'number') this.displayPos[m.player] = m.from;
      this.anim = {
        player: m.player,
        path: path,
        elapsed: 0,
        effect: m.effect,
        cell: m.cell,
        value: m.value
      };
      this.layoutTokens();
      this.syncRoll();
    },

    showEffectBanner: function (a) {
      var e = a.effect || null;
      var title = '', sub = '', color = C.gold;
      var name = a.cell ? a.cell.name : '';
      if (!e) return;
      if (e.type === 'promote') { title = '升 迁'; sub = '连升 ' + e.n + ' 格' + (name ? ' · ' + name : ''); color = C.good; }
      else if (e.type === 'demote') { title = '贬 谪'; sub = '后退 ' + e.n + ' 格' + (name ? ' · ' + name : ''); color = C.danger; }
      else if (e.type === 'salary') { title = '俸 禄'; sub = '功勋 +' + e.n + (name ? ' · ' + name : ''); color = C.gold; }
      else if (e.type === 'rest') { title = '留 馆'; sub = '停一回合' + (name ? ' · ' + name : ''); color = 0xb8c4cc; }
      else if (e.type === 'end') { title = '官拜太师'; sub = '位极人臣'; color = C.goldSoft; }
      else return;

      this.banner = {
        title: title,
        sub: sub,
        color: color,
        avatarKey: this.avatarKeyFor(name, a.cell ? a.cell.rank : ''),
        at: Date.now()
      };
      this.redrawBanner();
      this.g.sfx.play(e.type === 'demote' ? 'lose' : (e.type === 'end' ? 'win' : 'pop'), { volume: 0.34 });
    },

    /* ---------- 弹层 ---------- */

    openMenu: function () {
      this.closeOverlay();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(620, W - 40), ch = 560;

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.66).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x141f1b, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
        gg.lineStyle(2, C.gold, 0.75).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22);
        gg.lineStyle();
      }, g.ui);
      this.overlayNodes = [root];
      this.menuOpen = true;

      g.text('升官图', {
        x: 0, y: -ch / 2 + 56, size: 34, color: C.gold, align: 'center', bold: true, layer: root
      });
      g.text('传统仕途棋 · 3 人局 · 三十六格官道', {
        x: 0, y: -ch / 2 + 96, size: 15, color: C.dim, align: 'center', layer: root
      });
      g.text('掷骰沿蛇形官道前行，先到「太师」者胜', {
        x: 0, y: -ch / 2 + 132, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('贡生升迁 · 副榜贬谪 · 举人得俸禄 · 庶吉士留馆', {
        x: 0, y: -ch / 2 + 158, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('三十轮未至太师，按官位高低、功勋多寡排名', {
        x: 0, y: -ch / 2 + 184, size: 13, color: C.dim, align: 'center', layer: root
      });
      g.text('结算：独占第一赢押注，独占末位输押注', {
        x: 0, y: -ch / 2 + 210, size: 13, color: C.dim, align: 'center', layer: root
      });

      g.text('押注', { x: 0, y: -ch / 2 + 252, size: 15, color: C.dim, align: 'center', layer: root });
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
          chip.y = -ch / 2 + 298;
          self.menuBetChips.push(chip);
        })(bets[b], b);
      }

      var start = this.makeButton('入仕赴任', 280, 60, {
        fill: C.red, stroke: 0xffd98a, color: 0xfff3d6, size: 20, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      start.x = 0;
      start.y = -ch / 2 + 370;

      var lobby = this.makeButton('返回大厅', 200, 46, {
        fill: 0x1d2b26, stroke: 0x4c6356, color: C.dim, size: 15,
        onTap: function () { self.app.exit(); }
      }, root);
      lobby.x = 0;
      lobby.y = -ch / 2 + 436;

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
      var cw = Math.min(560, W - 40), ch = 470;
      var win = over.winner === 'win';
      var draw = over.winner === 'draw';
      var title = draw ? '平 局' : win ? '胜 利' : '失 败';
      var color = draw ? C.gold : win ? C.good : C.danger;
      var reason = over.reason === 'taishi'
        ? (win ? '你官拜太师 · 位极人臣' : ((over.top || '对手') + ' 抢先官拜太师'))
        : '三十轮已满 · 按官位与功勋结算';

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.70).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x141f1b, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
        gg.lineStyle(2, color, 0.7).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22);
        gg.lineStyle();
      }, g.ui);
      this.overlayNodes = [root];
      this.menuOpen = false;

      g.text(title, {
        x: 0, y: -ch / 2 + 56, size: 34, color: color, align: 'center', bold: true, layer: root
      });
      g.text(reason, {
        x: 0, y: -ch / 2 + 100, size: 15, color: C.dim, align: 'center', layer: root
      });

      var delta = over.delta || 0;
      var deltaText = delta > 0 ? ('+' + delta + ' 金币') : delta < 0 ? (delta + ' 金币') : '不输不赢';
      g.text(deltaText, {
        x: 0, y: -ch / 2 + 144, size: 24, color: delta > 0 ? C.good : delta < 0 ? C.danger : C.gold,
        align: 'center', bold: true, layer: root
      });

      var scores = over.scores || [];
      for (var i = 0; i < scores.length && i < 3; i++) {
        var sc = scores[i];
        var rowY = -ch / 2 + 188 + i * 32;
        var av = this.createAvatar(96, root);
        this.setAvatarKey(av, this.avatarKeyFor(sc.title, sc.rank));
        this.layoutAvatar(av, -cw / 2 + 42, rowY, 30, true);
        g.text((i + 1) + '. ' + sc.name + ' · ' + sc.title + '（' + sc.rank + '） · 功勋 ' + sc.merit, {
          x: -cw / 2 + 70, y: rowY, size: 14, baseline: 'middle',
          color: sc.id === 0 ? C.goldSoft : C.dim, align: 'left', layer: root
        });
      }
      g.text('独占第一赢 ' + (over.bet || 0) + ' 金币 · 独占末位输 ' + (over.bet || 0) + ' 金币', {
        x: 0, y: -ch / 2 + 288, size: 12, color: C.dim, align: 'center', layer: root
      });

      var again = this.makeButton('再来一局', 200, 54, {
        fill: C.red, stroke: 0xffd98a, color: 0xfff3d6, size: 18, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      again.x = -110;
      again.y = ch / 2 - 58;

      var lobby = this.makeButton('返回大厅', 190, 54, {
        fill: 0x1d2b26, stroke: 0x4c6356, color: C.text, size: 17,
        onTap: function () { self.app.exit(); }
      }, root);
      lobby.x = 110;
      lobby.y = ch / 2 - 58;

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
      gg.beginFill(0x18251f, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
      gg.lineStyle(1.3, gold ? C.gold : 0x4c6356, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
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
        if (this.rollAcc > 0.08) {
          this.rollAcc = 0;
          this.diceVal = 1 + Math.floor(Math.random() * 6);
          this.redrawDice();
        }
      }

      if (this.anim) {
        var a = this.anim;
        a.elapsed += dt;
        var speed = 0.15;
        var idx = Math.floor(a.elapsed / speed);
        if (idx > a.path.length - 1) idx = a.path.length - 1;
        this.displayPos[a.player] = a.path[idx];
        this.layoutTokens();
        if (a.elapsed >= a.path.length * speed) {
          this.displayPos[a.player] = a.path[a.path.length - 1];
          this.layoutTokens();
          this.anim = null;
          this.showEffectBanner(a);
        }
      }

      if (this.banner) {
        var age = (Date.now() - this.banner.at) / 1000;
        var k = Math.min(1, age / 0.18);
        var sc = 0.86 + 0.14 * (1 - (1 - k) * (1 - k));
        this.refs.banner.scaleX = sc;
        this.refs.banner.scaleY = sc;
        if (age > 2.3) {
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

  SGC.UI = UI;
})(window);
