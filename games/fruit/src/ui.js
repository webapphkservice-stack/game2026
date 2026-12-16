/* 水果机界面：24 格跑灯环、押注面板、结果与比倍弹层（矢量绘制，无外部图片） */
(function (root) {
  'use strict';

  var FR = root.FR || (root.FR = {});

  var C = {
    bgTop: 0x241b3d,
    bgBottom: 0x140e24,
    gold: 0xe8c06a,
    goldSoft: 0xd9b45f,
    text: 0xf0eaf8,
    dim: 0xa596c4,
    plate: 0x1d1533,
    plateLit: 0x4a3a78,
    plateEdge: 0x3d3158,
    frame: 0x2a2145,
    red: 0xe23b3b,
    green: 0x3fae4a,
    purple: 0x8a5fd4
  };

  var SYM_META = {
    bar: { name: 'BAR', mult: 100 },
    seven: { name: '双七', mult: 40 },
    star: { name: '星星', mult: 30 },
    melon: { name: '西瓜', mult: 20 },
    bell: { name: '铃铛', mult: 20 },
    mango: { name: '芒果', mult: 15 },
    orange: { name: '橙子', mult: 10 },
    apple: { name: '苹果', mult: 5 }
  };

  // 与服务端 CELLS 同序的 24 格静态镜像（config 到达前即可渲染）
  var CELLS_META = [
    ['big', 'bar', 100], ['small', 'apple', 3], ['big', 'melon', 20], ['small', 'seven', 3],
    ['lucky', null, 0], ['big', 'bell', 20], ['small', 'orange', 3], ['big', 'star', 30],
    ['small', 'apple', 3], ['smallbar', 'bar', 50], ['big', 'mango', 15], ['small', 'melon', 3],
    ['big', 'apple', 5], ['small', 'star', 3], ['lucky', null, 0], ['big', 'orange', 10],
    ['small', 'bell', 3], ['big', 'seven', 40], ['small', 'mango', 3], ['small', 'orange', 3],
    ['small', 'melon', 3], ['small', 'apple', 3], ['small', 'bell', 3], ['small', 'mango', 3]
  ];

  var SYMS = ['bar', 'seven', 'star', 'melon', 'bell', 'mango', 'orange', 'apple'];

  /* ---------- 矢量水果 ---------- */

  function paintSym(g, sym, r) {
    g.clear();
    if (sym === 'apple' || sym === 'orange') {
      var body = sym === 'apple' ? C.red : 0xf29a2e;
      g.beginFill(body).drawCircle(0, r * 0.12, r * 0.72).endFill();
      g.lineStyle(Math.max(1.5, r * 0.09), 0x7a4a1e);
      g.moveTo(0, -r * 0.5); g.lineTo(r * 0.08, -r * 0.82);
      g.lineStyle();
      g.beginFill(C.green);
      g.moveTo(r * 0.08, -r * 0.78); g.curveTo(r * 0.55, -r * 1.02, r * 0.72, -r * 0.68);
      g.curveTo(r * 0.42, -r * 0.52, r * 0.08, -r * 0.78);
      g.endFill();
      g.beginFill(0xffffff, 0.32).drawCircle(-r * 0.24, -r * 0.08, r * 0.16).endFill();
      if (sym === 'orange') {
        g.beginFill(0xb06412, 0.5);
        g.drawCircle(r * 0.2, r * 0.25, r * 0.05); g.drawCircle(-r * 0.1, r * 0.4, r * 0.05); g.drawCircle(r * 0.35, r * 0.0, r * 0.05);
        g.endFill();
      }
    } else if (sym === 'melon') {
      g.beginFill(0x2f9e44).drawCircle(0, 0, r * 0.76).endFill();
      g.lineStyle(Math.max(1.5, r * 0.1), 0x1c6b2c);
      g.moveTo(-r * 0.3, -r * 0.66); g.curveTo(-r * 0.5, 0, -r * 0.3, r * 0.66);
      g.moveTo(r * 0.05, -r * 0.75); g.curveTo(-r * 0.05, 0, r * 0.05, r * 0.75);
      g.moveTo(r * 0.4, -r * 0.6); g.curveTo(r * 0.55, 0, r * 0.4, r * 0.6);
      g.lineStyle();
      g.lineStyle(Math.max(1.5, r * 0.09), 0x7a4a1e).moveTo(0, -r * 0.72).lineTo(0, -r * 0.92).lineStyle();
    } else if (sym === 'mango') {
      g.beginFill(0xf5b62e).drawEllipse(-r * 0.72, -r * 0.48, r * 1.44, r * 0.96).endFill();
      g.beginFill(0xe8862a, 0.55).drawEllipse(r * 0.05, -r * 0.3, r * 0.6, r * 0.55).endFill();
      g.lineStyle(Math.max(1.5, r * 0.08), 0x7a4a1e);
      g.moveTo(-r * 0.15, -r * 0.46); g.lineTo(-r * 0.05, -r * 0.78); g.lineStyle();
      g.beginFill(C.green);
      g.moveTo(-r * 0.05, -r * 0.74); g.curveTo(r * 0.4, -r * 0.98, r * 0.6, -r * 0.66);
      g.curveTo(r * 0.32, -r * 0.5, -r * 0.05, -r * 0.74);
      g.endFill();
    } else if (sym === 'bell') {
      g.beginFill(0xf2c744);
      g.moveTo(-r * 0.6, r * 0.28);
      g.curveTo(-r * 0.6, -r * 0.6, 0, -r * 0.7);
      g.curveTo(r * 0.6, -r * 0.6, r * 0.6, r * 0.28);
      g.lineTo(-r * 0.6, r * 0.28);
      g.endFill();
      g.beginFill(0xd9a520).drawRect(-r * 0.72, r * 0.28, r * 1.44, r * 0.16).endFill();
      g.beginFill(0xf2c744).drawCircle(0, r * 0.58, r * 0.14).endFill();
      g.beginFill(0x8a6a10).drawCircle(0, -r * 0.8, r * 0.1).endFill();
      g.beginFill(0xffffff, 0.3).drawCircle(-r * 0.24, -r * 0.28, r * 0.12).endFill();
    } else if (sym === 'star') {
      g.beginFill(0xf2d24a);
      for (var k = 0; k < 10; k++) {
        var rad = k % 2 === 0 ? r * 0.88 : r * 0.38;
        var a = -Math.PI / 2 + k * Math.PI / 5;
        var x = Math.cos(a) * rad, y = Math.sin(a) * rad;
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.lineTo(Math.cos(-Math.PI / 2) * r * 0.88, Math.sin(-Math.PI / 2) * r * 0.88);
      g.endFill();
      g.beginFill(0xffffff, 0.35).drawCircle(-r * 0.12, -r * 0.1, r * 0.12).endFill();
    } else if (sym === 'bar') {
      g.beginFill(0x5a5a6e).drawRoundRect(-r * 0.8, -r * 0.5, r * 1.6, r, r * 0.2).endFill();
      g.lineStyle(Math.max(1.5, r * 0.08), 0xc0c0d0).drawRoundRect(-r * 0.8, -r * 0.5, r * 1.6, r, r * 0.2).lineStyle();
    } else if (sym === 'seven') {
      g.beginFill(0xd9b45f).drawRoundRect(-r * 0.7, -r * 0.55, r * 1.4, r * 1.1, r * 0.18).endFill();
      g.lineStyle(Math.max(1.5, r * 0.07), 0x8a6a20).drawRoundRect(-r * 0.7, -r * 0.55, r * 1.4, r * 1.1, r * 0.18).lineStyle();
    } else if (sym === 'lucky') {
      g.beginFill(0x6a3fb8).drawRoundRect(-r * 0.85, -r * 0.5, r * 1.7, r, r * 0.22).endFill();
      g.lineStyle(Math.max(1.5, r * 0.07), 0xc77dff).drawRoundRect(-r * 0.85, -r * 0.5, r * 1.7, r, r * 0.22).lineStyle();
    }
  }

  /* ---------- UI ---------- */

  var UI = {
    g: null,
    app: null,
    W: 0,
    H: 0,
    landscape: false,
    refs: {},
    cells: [],
    rows: [],
    litIdx: -1,
    litSet: null,
    overlayNodes: [],
    buttons: [],
    toastNode: null,
    toastUntil: 0,

    init: function (g, app) {
      var sz = this.realSize(g);
      this.g = g;
      this.app = app;
      this.W = sz.w;
      this.H = sz.h;
      this.landscape = this.W / this.H > 1.02;
      this.refs = {};
      this.cells = [];
      this.rows = [];
      this.overlayNodes = [];
      this.buttons = [];
      this.litIdx = -1;
      this.litSet = null;

      this.buildBackground();
      this.buildTopBar();
      this.buildRing();
      this.buildPanel();
      this.buildToast();
      this.layout();
      this.sync();
      this.syncCoins();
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

    buildTopBar: function () {
      var g = this.g, self = this;
      this.refs.bar = g.sprite(function () {}, g.ui);
      this.refs.backBtn = this.makeButton('‹ 大厅', 92, 38, {
        fill: 0x2a2145, stroke: 0x4a3f6b, color: C.text, size: 16,
        onTap: function () { self.app.exit(); }
      });
      this.refs.title = g.text('水果机', { x: 0, y: 0, size: 22, color: C.gold, bold: true, baseline: 'middle' });
      this.refs.coinsBadge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.25).drawRoundRect(-72, -16, 144, 32, 16).endFill();
        gg.lineStyle(1.3, C.gold, 0.85).drawRoundRect(-72, -16, 144, 32, 16);
        gg.lineStyle();
      }, g.ui);
      this.refs.coinsText = g.text('金豆 --', {
        x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: this.refs.coinsBadge
      });
    },

    buildRing: function () {
      var g = this.g;
      this.refs.ringLayer = g.sprite(function () {}, g.ui);
      this.refs.frame = g.sprite(function () {}, this.refs.ringLayer);

      for (var i = 0; i < 24; i++) {
        var meta = CELLS_META[i];
        var cell = g.sprite(function () {}, this.refs.ringLayer);
        cell.touchChildren = false;
        var plate = g.sprite(function () {}, cell);
        var symNode = g.sprite(function () {}, cell);
        var kind = meta[0], sym = meta[1], mult = meta[2];
        var r = 15;
        paintSym(symNode.graphics, kind === 'lucky' ? 'lucky' : sym, r);
        var label = null;
        if (sym === 'seven' && kind !== 'small') label = g.text('77', { x: 0, y: 0, size: 15, color: 0x8a2020, align: 'center', baseline: 'middle', bold: true, layer: symNode });
        else if (sym === 'bar' && kind === 'big') label = g.text('BAR', { x: 0, y: 0, size: 10, color: 0xe8e8f0, align: 'center', baseline: 'middle', bold: true, layer: symNode });
        else if (sym === 'bar' && kind === 'smallbar') label = g.text('BAR', { x: 0, y: 0, size: 9, color: 0xe8e8f0, align: 'center', baseline: 'middle', bold: true, layer: symNode });
        else if (kind === 'lucky') label = g.text('LUCKY', { x: 0, y: 0, size: 9, color: 0xe8d0ff, align: 'center', baseline: 'middle', bold: true, layer: symNode });
        var multText = g.text(kind === 'lucky' ? '' : '×' + mult, {
          x: 0, y: 0, size: 11, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: cell
        });
        this.cells.push({ node: cell, plate: plate, symNode: symNode, label: label, multText: multText, kind: kind, sym: sym, mult: mult });
      }

      this.refs.centerStatus = g.text('连接中…', { x: 0, y: 0, size: 17, color: C.dim, align: 'center', baseline: 'middle', layer: this.refs.ringLayer });
      this.refs.centerWin = g.text('', { x: 0, y: 0, size: 30, color: C.gold, align: 'center', baseline: 'middle', bold: true, layer: this.refs.ringLayer });
    },

    buildPanel: function () {
      var g = this.g, self = this;
      this.refs.panelLayer = g.sprite(function () {}, g.ui);

      // 8 个押注按钮
      for (var i = 0; i < SYMS.length; i++) {
        (function (idx) {
          var sym = SYMS[idx];
          var row = g.sprite(function () {}, self.refs.panelLayer);
          row.touchChildren = false;
          g.onTap(row, function () { self.app.addChip(sym); });
          var icon = g.sprite(function () {}, row);
          paintSym(icon.graphics, sym, 14);
          var name = g.text(SYM_META[sym].name, { x: 0, y: 0, size: 13, color: C.dim, align: 'left', baseline: 'middle', layer: row });
          var count = g.text('00', { x: 0, y: 0, size: 19, color: C.gold, align: 'center', baseline: 'middle', bold: true, layer: row });
          var mult = g.text('×' + SYM_META[sym].mult, { x: 0, y: 0, size: 13, color: C.goldSoft, align: 'right', baseline: 'middle', layer: row });
          self.rows.push({ row: row, icon: icon, name: name, count: count, mult: mult, sym: sym });
        })(i);
      }

      // 加注筹码
      this.refs.chipBtns = [];
      [1, 5, 10].forEach(function (n) {
        var btn = self.makeButton('+' + n, 64, 40, {
          fill: 0x2a2145, stroke: 0x4a3f6b, color: C.text, size: 15,
          onTap: function () { self.app.state.chip = n; self.sync(); }
        }, self.refs.panelLayer);
        btn.__chip = n;
        self.refs.chipBtns.push(btn);
      });

      // 功能按钮
      this.refs.addAllBtn = this.makeButton('每种+1', 110, 44, {
        fill: 0x2a2145, stroke: 0x4a3f6b, color: C.text, size: 15,
        onTap: function () { self.app.addAll(); }
      }, self.refs.panelLayer);
      this.refs.maxBtn = this.makeButton('梭哈', 86, 44, {
        fill: 0x3a2a1a, stroke: 0x8a6a20, color: C.gold, size: 15,
        onTap: function () { self.app.maxAll(); }
      }, self.refs.panelLayer);
      this.refs.clearBtn = this.makeButton('清空', 86, 44, {
        fill: 0x2a2145, stroke: 0x4a3f6b, color: C.dim, size: 15,
        onTap: function () { self.app.clearBets(); }
      }, self.refs.panelLayer);

      this.refs.startBtn = this.makeButton('开始 · 0', 200, 58, {
        fill: 0xd9b45f, color: 0x241a08, size: 20, bold: true,
        onTap: function () { self.app.spin(); }
      }, self.refs.panelLayer);
    },

    buildToast: function () {
      this.toastNode = this.g.text('', { x: 0, y: 0, size: 15, color: 0xffffff, align: 'center', layer: this.g.ui });
      this.toastNode.visible = false;
    },

    makeButton: function (label, w, h, opts, layer) {
      var g = this.g;
      var btn = g.sprite(function (gg) {
        gg.beginFill(opts.fill || 0x2a2145).drawRoundRect(-w / 2, -h / 2, w, h, 10).endFill();
        if (opts.stroke) { gg.lineStyle(1.4, opts.stroke, 0.9).drawRoundRect(-w / 2, -h / 2, w, h, 10); gg.lineStyle(); }
      }, layer || g.ui);
      btn.touchChildren = false;
      btn.__w = w; btn.__h = h; btn.__opts = opts;
      btn.__enabled = opts.disabled !== true;
      if (!btn.__enabled) btn.alpha = 0.52;
      var t = g.text(label, {
        x: 0, y: 0, size: opts.size || 15, color: opts.color || C.text,
        align: 'center', baseline: 'middle', bold: !!opts.bold, layer: btn
      });
      btn.label = t;
      var self = this;
      g.onTap(btn, function () {
        if (btn.__enabled === false || btn.isDisposed) return;
        if (opts.onTap) { opts.onTap(); }
        if (self.g.sfx) self.g.sfx.play('click', { volume: 0.4 });
      });
      this.buttons.push(btn);
      return btn;
    },

    isPointerOverButton: function (b) {
      var p = this.g.pointer, x = 0, y = 0, n = b, scale = 1;
      while (n && n !== this.g.ui) {
        x += n.x || 0;
        y += n.y || 0;
        scale *= n.scaleX || 1;
        n = n.parent;
      }
      if (!n) return p.over(b);
      var hw = b.__w * scale / 2, hh = b.__h * scale / 2;
      return p.x >= x - hw && p.x <= x + hw && p.y >= y - hh && p.y <= y + hh;
    },

    // 按压反馈只改变缩放/透明度，不重绘按钮，避免覆盖筹码选中态。
    updateButtons: function () {
      var g = this.g;
      for (var i = this.buttons.length - 1; i >= 0; i--) {
        var b = this.buttons[i];
        if (!b || b.isDisposed) { this.buttons.splice(i, 1); continue; }
        if (b.__enabled === false) {
          b.alpha = 0.52;
          if (b.__hover || b.__pressed) {
            b.__hover = false;
            b.__pressed = false;
            g.tween(b).to({ scaleX: 1, scaleY: 1 }, 0.1, 'quadOut');
          }
          continue;
        }
        if (b.alpha === 0.52) b.alpha = 1;
        var visible = b.visible !== false && (!b.parent || b.parent.visible !== false);
        var over = visible && this.isPointerOverButton(b);
        var pressed = over && g.pointer.down;
        if (over === b.__hover && pressed === b.__pressed) continue;
        b.__hover = over;
        b.__pressed = pressed;
        var scale = pressed ? 0.96 : (over ? 1.025 : 1);
        g.tween(b).to({ scaleX: scale, scaleY: scale }, pressed ? 0.06 : 0.12, 'quadOut');
      }
    },

    /* ---------- 布局 ---------- */

    layout: function () {
      var W = this.W, H = this.H;
      var sz = this.realSize(this.g);
      if (sz.w !== W || sz.h !== H) { W = this.W = sz.w; H = this.H = sz.h; }
      this.landscape = W / H > 1.02;
      var portrait = !this.landscape;
      // 安全区：刘海屏顶部/底部留白，避免顶栏与底部按钮被系统栏遮挡
      var sf = this.g.safe || null;
      var padL = sf ? Math.max(0, sf.x) : 0;
      var padT = sf ? Math.max(0, sf.y) : 0;
      var padR = sf ? W - sf.x - sf.width : 0;
      var padB = sf ? H - sf.y - sf.height : 0;
      this.usableW = W - padL - padR;
      this.cx = padL + this.usableW / 2;

      // 背景
      var bg = this.refs.bg.graphics;
      bg.clear();
      bg.beginLinearGradientFill(0, -H, 0, H * 2, [
        { offset: 0, color: C.bgTop }, { offset: 1, color: C.bgBottom }
      ]).drawRect(-W, -H, W * 3, H * 3).endFill();

      // 顶栏
      var bar = this.refs.bar.graphics;
      bar.clear();
      bar.beginFill(0x000000, 0.25).drawRoundRect(padL + 12, 14 + padT, this.usableW - 24, 52, 14).endFill();
      bar.lineStyle(1.2, 0x4a3f6b, 0.9).drawRoundRect(padL + 12, 14 + padT, this.usableW - 24, 52, 14);
      bar.lineStyle();
      this.refs.backBtn.x = padL + 66; this.refs.backBtn.y = padT + 40;
      this.refs.title.x = this.cx; this.refs.title.y = padT + 40;
      this.refs.coinsBadge.x = W - padR - 92; this.refs.coinsBadge.y = padT + 40;

      // 跑灯环几何
      var cx, cy, rx, ry, S;
      if (portrait) {
        cx = this.cx; cy = Math.min(430, H * 0.28);
        rx = Math.min(W * 0.40, 285); ry = Math.min(H * 0.15, 230);
        S = 52;
      } else {
        cx = padL + Math.min(this.usableW * 0.345, 440); cy = H * 0.52;
        rx = Math.min(W * 0.27, 320); ry = Math.min(H * 0.355, 285);
        S = 60;
      }
      this.ring = { cx: cx, cy: cy, rx: rx, ry: ry, S: S };

      var fr = this.refs.frame.graphics;
      fr.clear();
      fr.lineStyle(Math.max(6, S * 0.22), C.frame).drawRoundRect(cx - rx - S * 0.55, cy - ry - S * 0.55, (rx + S * 0.55) * 2, (ry + S * 0.55) * 2, 44);
      fr.lineStyle(2, 0x4a3f6b, 0.8).drawRoundRect(cx - rx - S * 0.72, cy - ry - S * 0.72, (rx + S * 0.72) * 2, (ry + S * 0.72) * 2, 52);
      fr.lineStyle(1.5, C.goldSoft, 0.35).drawRoundRect(cx - rx + S * 0.05, cy - ry + S * 0.05, (rx - S * 0.05) * 2, (ry - S * 0.05) * 2, 30);
      fr.lineStyle();

      for (var i = 0; i < 24; i++) {
        var a = (-90 + i * 15) * Math.PI / 180;
        var cell = this.cells[i];
        cell.node.x = cx + Math.cos(a) * rx;
        cell.node.y = cy + Math.sin(a) * ry;
        cell.multText.y = S * 0.5 - 9;
        this.redrawCell(i);
      }
      this.refs.centerStatus.x = cx; this.refs.centerStatus.y = cy - 16;
      this.refs.centerWin.x = cx; this.refs.centerWin.y = cy + 22;

      // 押注面板
      if (portrait) {
        // fixedNarrow 下竖屏舞台会向下扩展（H 可达 ~1600），面板按底部锚定分布
        var margin = Math.max(24, this.usableW * 0.05);
        var gw = (this.usableW - margin * 2) / 4;
        var rw = Math.min(150, gw - 6), rh = 78;
        var y1 = cy + ry + 110;
        var chipsY = H - 200 - padB;
        var ggap = Math.max(88, Math.min(150, chipsY - 70 - y1 - rh));
        for (i = 0; i < 8; i++) {
          var rr = this.rows[i];
          rr.row.x = padL + margin + gw * (i % 4) + gw / 2;
          rr.row.y = y1 + Math.floor(i / 4) * ggap;
          this.redrawRow(rr, rw, rh);
          rr.icon.x = -rw / 2 + 22; rr.icon.y = -6;
          rr.name.x = -rw / 2 + 40; rr.name.y = -8;
          rr.mult.x = rw / 2 - 10; rr.mult.y = -8;
          rr.count.x = 0; rr.count.y = 22;
        }
        this.placePortraitPanel(chipsY, padL);
      } else {
        var px = Math.min(padL + this.usableW - 230, cx + rx + 460), rowH = 56, gap = Math.min(64, (H - 300) / 8);
        var top = 110;
        for (i = 0; i < 8; i++) {
          var r2 = this.rows[i];
          r2.row.x = px; r2.row.y = top + i * gap;
          this.redrawRow(r2, 380, rowH);
          r2.icon.x = -380 / 2 + 30; r2.icon.y = 0;
          r2.name.x = -380 / 2 + 52; r2.name.y = 0;
          r2.mult.x = -60; r2.mult.y = 0;
          r2.count.x = 130; r2.count.y = 0;
        }
        this.refs.chipBtns[0].x = px - 150; this.refs.chipBtns[0].y = top + 8 * gap + 20;
        this.refs.chipBtns[1].x = px - 76; this.refs.chipBtns[1].y = top + 8 * gap + 20;
        this.refs.chipBtns[2].x = px - 2; this.refs.chipBtns[2].y = top + 8 * gap + 20;
        this.refs.addAllBtn.x = px + 100; this.refs.addAllBtn.y = top + 8 * gap + 20;
        this.refs.maxBtn.x = px - 120; this.refs.maxBtn.y = top + 8 * gap + 76;
        this.refs.clearBtn.x = px - 20; this.refs.clearBtn.y = top + 8 * gap + 76;
        this.refs.startBtn.x = px + 90; this.refs.startBtn.y = top + 8 * gap + 76;
      }

      this.toastNode.x = this.cx; this.toastNode.y = H - 26 - padB;
      this.layoutOverlay();
      this.sync();
    },

    placePortraitPanel: function (py, padL) {
      this.refs.chipBtns[0].x = padL + this.usableW * 0.2; this.refs.chipBtns[0].y = py;
      this.refs.chipBtns[1].x = padL + this.usableW * 0.4; this.refs.chipBtns[1].y = py;
      this.refs.chipBtns[2].x = padL + this.usableW * 0.6; this.refs.chipBtns[2].y = py;
      this.refs.addAllBtn.x = padL + this.usableW * 0.83; this.refs.addAllBtn.y = py;
      // 底部三键按实际宽度居中，避免窄屏“清空”和“开始”互相覆盖。
      var gap2 = 14;
      var widths = [this.refs.maxBtn.__w, this.refs.clearBtn.__w, this.refs.startBtn.__w];
      var total3 = widths[0] + widths[1] + widths[2] + gap2 * 2;
      var x3 = this.cx - total3 / 2;
      this.refs.maxBtn.x = x3 + widths[0] / 2;
      this.refs.clearBtn.x = x3 + widths[0] + gap2 + widths[1] / 2;
      this.refs.startBtn.x = x3 + widths[0] + widths[1] + gap2 * 2 + widths[2] / 2;
      this.refs.maxBtn.y = this.refs.clearBtn.y = this.refs.startBtn.y = py + 62;
    },

    redrawRow: function (rr, w, h) {
      var gg = rr.row.graphics;
      gg.clear();
      gg.beginFill(C.plate, 0.92).drawRoundRect(-w / 2, -h / 2, w, h, 12).endFill();
      gg.lineStyle(1.2, C.plateEdge, 0.9).drawRoundRect(-w / 2, -h / 2, w, h, 12);
      gg.lineStyle();
    },

    redrawCell: function (i) {
      var cell = this.cells[i];
      var S = this.ring.S;
      var lit = this.isLit(i);
      var gg = cell.plate.graphics;
      gg.clear();
      gg.beginFill(lit ? C.plateLit : C.plate, 1).drawRoundRect(-S / 2, -S / 2, S, S, 10).endFill();
      gg.lineStyle(lit ? 2.4 : 1.4, lit ? 0xffe9a8 : C.plateEdge, lit ? 1 : 0.8).drawRoundRect(-S / 2, -S / 2, S, S, 10);
      gg.lineStyle();
      cell.symNode.scaleX = cell.symNode.scaleY = lit ? 1.12 : 1;
      cell.multText.color = lit ? 0xffe9a8 : C.goldSoft;
    },

    isLit: function (i) {
      if (this.litSet) return !!this.litSet[i];
      return i === this.litIdx;
    },

    setChaseLit: function (idx) {
      var prev = this.litIdx;
      this.litIdx = idx;
      if (prev >= 0 && prev !== idx) this.redrawCell(prev);
      this.redrawCell(idx);
    },

    syncLights: function () {
      var s = this.app.state;
      var set = {};
      if (s.result && (s.phase === 'result' || s.phase === 'gamble' || (s.phase === 'spinning' && !s.chase))) {
        set[s.result.stop] = true;
        if (s.result.lucky) {
          var n = s.luckyStep < 0 ? s.result.lucky.length : s.luckyStep;
          for (var k = 0; k < n; k++) set[s.result.lucky[k]] = true;
        }
      }
      this.litSet = set;
      for (var i = 0; i < 24; i++) this.redrawCell(i);
    },

    /* ---------- 同步 ---------- */

    syncCoins: function () {
      var c = this.app.state.coins;
      this.refs.coinsText.text = c === null ? '金豆 --' : '金豆 ' + c;
    },

    sync: function () {
      var s = this.app.state;
      for (var i = 0; i < 8; i++) {
        var rr = this.rows[i];
        var v = s.bets[rr.sym];
        rr.count.text = v < 10 ? '0' + v : String(v);
        rr.count.color = v > 0 ? C.gold : 0x6a5d88;
      }
      for (i = 0; i < this.refs.chipBtns.length; i++) {
        var btn = this.refs.chipBtns[i];
        var on = btn.__chip === s.chip;
        btn.label.color = on ? 0x241a08 : C.text;
        btn.graphics.clear();
        btn.graphics.beginFill(on ? C.gold : 0x2a2145).drawRoundRect(-btn.__w / 2, -btn.__h / 2, btn.__w, btn.__h, 10).endFill();
        btn.graphics.lineStyle(1.4, on ? 0xffe9a8 : 0x4a3f6b, 0.9).drawRoundRect(-btn.__w / 2, -btn.__h / 2, btn.__w, btn.__h, 10);
        btn.graphics.lineStyle();
      }
      var canBet = this.app.canBet();
      this.refs.addAllBtn.label.text = '每种+' + s.chip;
      var total = this.app.betTotal();
      this.refs.startBtn.label.text = '开始 · ' + total;
      var idle = s.phase === 'idle';
      this.refs.startBtn.__enabled = idle && this.app.wsOpen;
      this.refs.addAllBtn.__enabled = canBet;
      this.refs.maxBtn.__enabled = canBet;
      this.refs.clearBtn.__enabled = canBet;
      for (var j = 0; j < this.refs.chipBtns.length; j++) this.refs.chipBtns[j].__enabled = canBet;
      this.refs.panelLayer.alpha = idle ? 1 : 0.75;

      var status = '连接中…';
      if (s.phase === 'idle') status = '点水果押注，再按开始';
      else if (s.phase === 'spinning') status = s.chase ? '跑灯中…' : '等待开奖…';
      else if (s.phase === 'result') status = '本局结果';
      else if (s.phase === 'gamble') status = '比倍中';
      this.refs.centerStatus.text = status;
      this.refs.centerWin.text = s.result && (s.phase === 'result' || s.phase === 'gamble') ? '赢得 ' + s.result.payout : '';
      this.syncLights();
    },

    toast: function (msg) {
      this.toastNode.text = msg;
      this.toastNode.visible = true;
      this.toastUntil = this.g.time + 2.2;
      if (this._toastOff) this._toastOff();
      var self = this;
      this._toastOff = this.g.after(2.2, function () { self.toastNode.visible = false; });
    },

    /* ---------- 弹层 ---------- */

    clearOverlay: function () {
      for (var i = 0; i < this.overlayNodes.length; i++) this.g.remove(this.overlayNodes[i]);
      this.overlayNodes = [];
      this.overlayGeo = null;
    },

    dim: function () {
      var W = this.W, H = this.H;
      var d = this.g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.55).drawRect(-W, -H, W * 3, H * 3).endFill();
      }, this.g.ui);
      d.touchChildren = false;
      this.overlayNodes.push(d);
      return d;
    },

    panel: function (w, h, layer) {
      var p = this.g.sprite(function (gg) {
        gg.beginFill(0x221938, 0.97).drawRoundRect(-w / 2, -h / 2, w, h, 18).endFill();
        gg.lineStyle(1.6, C.goldSoft, 0.7).drawRoundRect(-w / 2, -h / 2, w, h, 18);
        gg.lineStyle();
      }, layer || this.g.ui);
      this.overlayNodes.push(p);
      return p;
    },

    overlayText: function (str, opts, layer) {
      var t = this.g.text(str, {
        x: opts.x || 0, y: opts.y || 0, size: opts.size || 16, color: opts.color || C.text,
        align: opts.align || 'center', baseline: 'middle', bold: !!opts.bold, layer: layer || this.g.ui
      });
      this.overlayNodes.push(t);
      return t;
    },

    overlayButton: function (label, w, h, opts, layer) {
      var b = this.makeButton(label, w, h, opts, layer);
      this.overlayNodes.push(b);
      return b;
    },

    showResult: function (result) {
      this.clearOverlay();
      var self = this;
      var W = this.W, H = this.H;
      var pw = Math.min(520, W - 60), ph = 300;
      this.dim();
      var p = this.panel(pw, ph);
      p.x = this.cx; p.y = H / 2;
      this.overlayGeo = { p: p, pw: pw, ph: ph };

      this.overlayText('本局结果', { y: -ph / 2 + 34, size: 20, color: C.gold, bold: true, layer: p });

      var cell = CELLS_META[result.stop];
      var stopName = cell[0] === 'lucky' ? 'LUCKY 格' : (SYM_META[cell[1]] ? SYM_META[cell[1]].name : '') + (cell[0] === 'big' ? ' 大格' : cell[0] === 'smallbar' ? ' 小BAR格' : ' 小格');
      this.overlayText('灯停：' + stopName, { y: -ph / 2 + 68, size: 15, color: C.text, layer: p });

      if (result.wins.length) {
        var lines = '';
        for (var i = 0; i < Math.min(3, result.wins.length); i++) {
          var w = result.wins[i];
          lines += (i ? ' · ' : '') + SYM_META[w.sym].name + ' ×' + w.mult + ' → +' + w.amount;
        }
        this.overlayText(lines, { y: -ph / 2 + 98, size: 14, color: C.goldSoft, layer: p });
      } else {
        this.overlayText('没有押中，本局落空', { y: -ph / 2 + 98, size: 14, color: C.dim, layer: p });
      }
      if (result.lucky && result.lucky.length) {
        this.overlayText('LUCKY！额外点亮 ' + result.lucky.length + ' 盏灯', { y: -ph / 2 + 126, size: 14, color: 0xc77dff, bold: true, layer: p });
      }

      this.overlayText('赢得 ' + result.payout + ' 金豆', { y: -ph / 2 + 166, size: 24, color: result.payout > 0 ? C.gold : C.dim, bold: true, layer: p });
      this.overlayText((result.delta >= 0 ? '+' : '') + result.delta + ' 金豆', { y: -ph / 2 + 198, size: 15, color: result.delta >= 0 ? 0x7ddc8a : 0xe07a7a, layer: p });

      if (result.payout > 0) {
        var b1 = this.overlayButton('比倍猜大小', 190, 52, {
          fill: 0x3a2a1a, stroke: 0x8a6a20, color: C.gold, size: 16, bold: true,
          onTap: function () { self.app.startGamble(); }
        }, p);
        b1.x = -pw / 4; b1.y = ph / 2 - 44;
        var b2 = this.overlayButton('收分', 190, 52, {
          fill: 0xd9b45f, color: 0x241a08, size: 16, bold: true,
          onTap: function () { self.app.collect(); }
        }, p);
        b2.x = pw / 4; b2.y = ph / 2 - 44;
      } else {
        var b3 = this.overlayButton('继续', 200, 52, {
          fill: 0xd9b45f, color: 0x241a08, size: 16, bold: true,
          onTap: function () { self.app.collect(); }
        }, p);
        b3.x = 0; b3.y = ph / 2 - 44;
      }
    },

    showGamble: function () {
      this.clearOverlay();
      var self = this;
      var s = this.app.state;
      var W = this.W, H = this.H;
      var pw = Math.min(500, W - 60), ph = 320;
      this.dim();
      var p = this.panel(pw, ph);
      p.x = this.cx; p.y = H / 2;
      this.overlayGeo = { p: p, pw: pw, ph: ph };

      this.overlayText('比倍 · 猜大小', { y: -ph / 2 + 34, size: 20, color: C.gold, bold: true, layer: p });
      this.overlayText('可比金豆 ' + s.gamblePot, { y: -ph / 2 + 66, size: 16, color: C.text, layer: p });
      this.overlayText('小 1–6 · 大 8–13 · 7 通杀', { y: -ph / 2 + 92, size: 13, color: C.dim, layer: p });

      if (s.gambleNum === null) {
        var bs = this.overlayButton('小 1–6', 150, 54, {
          fill: 0x2a3a5e, stroke: 0x5e7ab8, color: 0xcfe0ff, size: 17, bold: true,
          onTap: function () { self.app.doGamble('small'); }
        }, p);
        bs.x = -pw / 4; bs.y = 20;
        var bb = this.overlayButton('大 8–13', 150, 54, {
          fill: 0x5e2a2a, stroke: 0xb85e5e, color: 0xffd7d7, size: 17, bold: true,
          onTap: function () { self.app.doGamble('big'); }
        }, p);
        bb.x = pw / 4; bb.y = 20;
      } else {
        this.overlayText('开 ' + s.gambleNum, { y: 8, size: 34, color: s.gambleNum === 7 ? 0xc77dff : C.gold, bold: true, layer: p });
        this.overlayText(s.gambleOutcome === 'win' ? '猜对了！×2 = ' + s.gamblePot : '猜错了，金豆没收', { y: 52, size: 16, color: s.gambleOutcome === 'win' ? 0x7ddc8a : 0xe07a7a, bold: true, layer: p });
        if (s.gambleOutcome === 'win') {
          var b1 = this.overlayButton('继续比倍', 150, 52, {
            fill: 0x3a2a1a, stroke: 0x8a6a20, color: C.gold, size: 15, bold: true,
            onTap: function () { s.gambleNum = null; s.gambleOutcome = null; self.showGamble(); }
          }, p);
          b1.x = -pw / 4; b1.y = ph / 2 - 44;
        }
        var b2 = this.overlayButton('收分', 150, 52, {
          fill: 0xd9b45f, color: 0x241a08, size: 15, bold: true,
          onTap: function () { self.app.collect(); }
        }, p);
        b2.x = s.gambleOutcome === 'win' ? pw / 4 : 0; b2.y = ph / 2 - 44;
      }

      var bc = this.overlayButton('退出比倍', 130, 34, {
        fill: 0x2a2145, stroke: 0x4a3f6b, color: C.dim, size: 13,
        onTap: function () { self.app.collect(); }
      }, p);
      bc.x = pw / 2 - 80; bc.y = -ph / 2 + 22;
    },

    layoutOverlay: function () {
      if (!this.overlayGeo) return;
      var geo = this.overlayGeo;
      geo.p.x = this.W / 2;
      geo.p.y = this.H / 2;
    }
  };

  FR.UI = UI;
})(window);
