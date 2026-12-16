/* 中国象棋界面：矢量棋盘 / 楚河汉界 / 棋子 / 菜单与结算弹层，横竖屏自适应 */
(function (root) {
  'use strict';

  var XQ = root.XQ || (root.XQ = {});

  var C = {
    bgTop: 0x2b2117,
    bgBottom: 0x120d08,
    gold: 0xd9b45f,
    goldSoft: 0xffe1a0,
    text: 0xeaf1e6,
    dim: 0xa89a82,
    panel: 0x1a130b,
    red: 0xc0392b,
    black: 0x232a26,
    face: 0xf7e8c8,
    line: 0x6b4a24,
    woodTop: 0xeccd97,
    woodMid: 0xe0b97c,
    woodBottom: 0xd2a765,
    danger: 0xe06a5a
  };

  // 棋子名称：下标 0 红、1 黑
  var NAMES = {
    1: ['帅', '将'],
    2: ['仕', '士'],
    3: ['相', '象'],
    4: ['马', '马'],
    5: ['车', '车'],
    6: ['炮', '炮'],
    7: ['兵', '卒']
  };

  var LEVEL_NAMES = ['简单', '普通', '困难'];
  var REASONS = {
    checkmate: ['将死对手', '被对手将死'],
    stalemate: ['对手无棋可走', '你已无棋可走'],
    moves: ['连续 60 回合无吃子 · 和棋', '连续 60 回合无吃子 · 和棋'],
    repeat: ['三次重复局面 · 和棋', '三次重复局面 · 和棋']
  };

  var UI = {
    g: null,
    app: null,
    W: 0,
    H: 0,
    landscape: true,
    cs: 60,
    bw: 0,
    bh: 0,
    boardCx: 0,
    boardCy: 0,
    cellSprite: [],
    anim: null,
    overlayNodes: [],
    menuOpen: false,
    menuLevelChips: null,
    menuBetChips: null,
    refs: {},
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
      this.cellSprite = new Array(90);
      for (var i = 0; i < 90; i++) this.cellSprite[i] = null;
      this.overlayNodes = [];
      this.buttons = [];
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
      this.refs.river1 = g.text('楚 河', {
        x: 0, y: 0, size: 28, color: 0x7a5427, align: 'center', baseline: 'middle', bold: true
      });
      this.refs.river2 = g.text('汉 界', {
        x: 0, y: 0, size: 28, color: 0x7a5427, align: 'center', baseline: 'middle', bold: true
      });
      this.refs.marks = g.sprite(function () {}, g.ui);
      this.refs.piecesLayer = g.sprite(function () {}, g.ui);
      this.refs.hints = g.sprite(function () {}, g.ui);
      this.refs.hit = g.sprite(function () {}, g.ui);
      g.onTap(this.refs.hit, function (a) { self.onHit(a); });
    },

    buildBar: function () {
      var g = this.g, self = this;
      this.refs.bar = g.sprite(function () {}, g.ui);

      this.refs.title = g.text('中国象棋', { x: 34, y: 26, size: 24, color: C.gold, bold: true });

      this.refs.coinsBadge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.22).drawRoundRect(-70, -15, 140, 30, 15).endFill();
        gg.lineStyle(1.3, C.gold, 0.85).drawRoundRect(-70, -15, 140, 30, 15);
        gg.lineStyle();
      }, g.ui);
      this.refs.coinsText = g.text('💰 --', {
        x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: this.refs.coinsBadge
      });
      this.refs.lobbyBtn = this.makeButton('大厅', 82, 36, {
        fill: 0x2a2114, stroke: 0x5a4a2e, color: C.text, size: 15,
        onTap: function () { self.app.exit(); }
      });
    },

    buildPanel: function () {
      var g = this.g, self = this;
      this.refs.panelBg = g.sprite(function () {}, g.ui);
      this.refs.heading = g.text('对局信息', {
        x: 0, y: 0, size: 16, color: C.gold, align: 'center', bold: true
      });
      this.refs.status = g.text('红方先行 · 人机对战', {
        x: 0, y: 0, size: 20, color: C.text, align: 'center', bold: true
      });
      this.refs.info = g.text('难度 普通 · 押注 25 金币', {
        x: 0, y: 0, size: 15, color: C.dim, align: 'center'
      });
      this.refs.tip = g.text('红方为你 · 点击棋子查看可走位置', {
        x: 0, y: 0, size: 13, color: C.dim, align: 'center'
      });
      this.refs.restartBtn = this.makeButton('重新开始', 176, 46, {
        fill: 0x2a2114, stroke: 0x5a4a2e, color: C.text, size: 16,
        onTap: function () { self.app.backToMenu(); }
      });
    },

    buildToast: function () {
      this.toastNode = this.g.text('', {
        x: 0, y: 0, size: 15, color: 0xffffff, align: 'center', baseline: 'middle'
      });
      this.toastNode.visible = false;
    },

    makeButton: function (label, w, h, opts, layer) {
      var g = this.g;
      var parent = layer || g.ui;
      var sp = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, h / 2).endFill();
        gg.beginFill(opts.fill, 1).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
        if (opts.stroke) {
          gg.lineStyle(1.3, opts.stroke, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
          gg.lineStyle();
        }
      }, parent);
      sp.label = g.text(label, {
        x: 0, y: 0, size: opts.size || 16, color: opts.color || 0xffffff,
        align: 'center', baseline: 'middle', bold: !!opts.bold, layer: sp
      });
      sp.__w = w;
      sp.__h = h;
      sp.__enabled = opts.disabled !== true;
      sp.touchChildren = false;
      if (!sp.__enabled) sp.alpha = 0.52;
      g.onTap(sp, function () {
        if (sp.__enabled === false || sp.isDisposed) return;
        g.sfx.play('click', { volume: 0.3, pitch: 1 });
        if (opts.onTap) opts.onTap();
      });
      this.buttons.push(sp);
      return sp;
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

    // 菜单与牌桌按钮共用按压反馈；缩放中心为按钮中心。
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
      gg.beginFill(on ? C.gold : 0x241b10, 1).drawRoundRect(-w / 2, -h / 2, w, h, 11).endFill();
      gg.lineStyle(1.4, on ? 0xffe1a0 : 0x5a4a2e, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 11);
      gg.lineStyle();
      chip.__label.color = on ? 0x2a1e05 : C.text;
    },

    /* ---------- 几何 ---------- */

    computeGeo: function () {
      var W = this.W, H = this.H;
      var padT = this.padT, padB = this.padB, padL = this.padL, padR = this.padR;
      if (!this.landscape) {
        this.panelW = this.usableW - 32;
        this.panelH = 210;
        var panelBottom = H - padB - 22;
        var panelTop = panelBottom - this.panelH;
        this.panelCx = this.cx;
        this.panelCy = panelTop + this.panelH / 2;
        var areaTop = padT + 86;
        var areaBottom = panelTop - 56;
        var csP = Math.min((this.usableW - 26) / 9.4, (areaBottom - areaTop) / 10.4, 92);
        this.cs = Math.max(32, csP);
        this.boardCx = this.cx;
        this.boardCy = (areaTop + areaBottom) / 2;
        this.statusY = panelTop - 26;
      } else {
        this.panelW = 330;
        this.panelH = Math.max(240, H - padT - padB - 104);
        this.panelCx = W - padR - 16 - this.panelW / 2;
        this.panelCy = padT + 80 + this.panelH / 2;
        var areaL = padL + 12;
        var areaR = this.panelCx - this.panelW / 2 - 24;
        var csL = Math.min((areaR - areaL) / 9.4, (H - padT - padB - 104) / 10.4, 92);
        this.cs = Math.max(32, csL);
        this.boardCx = (areaL + areaR) / 2;
        this.boardCy = padT + 78 + (H - padT - padB - 78 - 20) / 2;
        this.statusY = 0;
      }
      this.bw = 9.4 * this.cs;
      this.bh = 10.4 * this.cs;
    },

    cellPos: function (idx) {
      var x = idx % 9;
      var y = (idx - x) / 9;
      return {
        x: this.boardCx + (x - 4) * this.cs,
        y: this.boardCy + (y - 4.5) * this.cs
      };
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
      gg.beginFill(0x17110a, 0.88).drawRoundRect(x, padT + 12, w, 54, 14).endFill();
      gg.lineStyle(1.2, 0x5a4a2e, 0.9).drawRoundRect(x, padT + 12, w, 54, 14);
      gg.lineStyle();
    },

    redrawPanel: function () {
      var gg = this.refs.panelBg.graphics;
      var w = this.panelW, h = this.panelH;
      gg.clear();
      gg.beginFill(0x000000, 0.28).drawRoundRect(-w / 2 + 3, -h / 2 + 5, w, h, 16).endFill();
      gg.beginFill(C.panel, 0.93).drawRoundRect(-w / 2, -h / 2, w, h, 16).endFill();
      gg.lineStyle(1.2, 0x5a4a2e, 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 16);
      gg.lineStyle();
      gg.beginFill(C.gold, 0.9).drawRect(-w / 2 + 16, -h / 2 + 0.5, 62, 2).endFill();
    },

    redrawBoard: function () {
      var cs = this.cs;
      var gg = this.refs.boardBg.graphics;
      var hw = this.bw / 2, hh = this.bh / 2;
      gg.clear();
      gg.beginFill(0x000000, 0.4).drawRoundRect(-hw + 5, -hh + 8, this.bw, this.bh, 16).endFill();
      gg.beginLinearGradientFill(0, -hh, 0, hh, [
        { offset: 0, color: C.woodTop },
        { offset: 0.55, color: C.woodMid },
        { offset: 1, color: C.woodBottom }
      ]).drawRoundRect(-hw, -hh, this.bw, this.bh, 16).endFill();
      gg.lineStyle(2.4, 0x8a6231, 0.9).drawRoundRect(-hw, -hh, this.bw, this.bh, 16);
      gg.lineStyle();

      var x0 = -4 * cs, x1 = 4 * cs, y0 = -4.5 * cs, y1 = 4.5 * cs;
      gg.lineStyle(2.2, C.line, 0.95).drawRect(x0, y0, x1 - x0, y1 - y0);
      gg.lineStyle(1.2, C.line, 0.8);
      for (var y = 1; y < 9; y++) {
        var py = (y - 4.5) * cs;
        gg.moveTo(x0, py).lineTo(x1, py);
      }
      for (var x = 0; x <= 8; x++) {
        var px = (x - 4) * cs;
        if (x === 0 || x === 8) {
          gg.moveTo(px, y0).lineTo(px, y1);
        } else {
          gg.moveTo(px, y0).lineTo(px, -0.5 * cs);
          gg.moveTo(px, 0.5 * cs).lineTo(px, y1);
        }
      }
      // 九宫斜线
      gg.moveTo(-cs, y0).lineTo(cs, y0 + 2 * cs);
      gg.moveTo(cs, y0).lineTo(-cs, y0 + 2 * cs);
      gg.moveTo(-cs, y1).lineTo(cs, y1 - 2 * cs);
      gg.moveTo(cs, y1).lineTo(-cs, y1 - 2 * cs);
      gg.lineStyle();

      // 炮位 / 兵位 标记
      var pts = [[1, 2], [7, 2], [1, 7], [7, 7]];
      for (var i = 0; i <= 8; i += 2) {
        pts.push([i, 3]);
        pts.push([i, 6]);
      }
      var off = cs * 0.11, len = cs * 0.16;
      gg.lineStyle(1.4, C.line, 0.9);
      for (var k = 0; k < pts.length; k++) {
        var gx = pts[k][0], gy = pts[k][1];
        var cx = (gx - 4) * cs;
        var cy = (gy - 4.5) * cs;
        for (var sx = -1; sx <= 1; sx += 2) {
          if ((gx === 0 && sx < 0) || (gx === 8 && sx > 0)) continue;
          for (var sy = -1; sy <= 1; sy += 2) {
            gg.moveTo(cx + sx * off, cy + sy * off).lineTo(cx + sx * off, cy + sy * (off + len));
            gg.moveTo(cx + sx * off, cy + sy * off).lineTo(cx + sx * (off + len), cy + sy * off);
          }
        }
      }
      gg.lineStyle();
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

      this.finishAnim();
      this.computeGeo();

      this.redrawBg();
      this.redrawBar();
      this.redrawPanel();
      this.redrawBoard();
      this.positionNodes();
      this.rebuildPieces();
      this.syncMarks();
      this.syncHints();
      this.layoutOverlay();
    },

    positionNodes: function () {
      var cs = this.cs;
      this.refs.boardBg.x = this.boardCx;
      this.refs.boardBg.y = this.boardCy;

      var hg = this.refs.hit.graphics;
      hg.clear();
      hg.beginFill(0xffffff, 0.001).drawRect(-this.bw / 2, -this.bh / 2, this.bw, this.bh).endFill();
      this.refs.hit.x = this.boardCx;
      this.refs.hit.y = this.boardCy;

      this.refs.river1.x = this.boardCx - 2 * cs;
      this.refs.river1.y = this.boardCy;
      this.refs.river1.size = Math.max(13, cs * 0.44);
      this.refs.river2.x = this.boardCx + 2 * cs;
      this.refs.river2.y = this.boardCy;
      this.refs.river2.size = Math.max(13, cs * 0.44);

      // 顶栏
      this.refs.title.x = this.padL + 34;
      this.refs.title.y = this.padT + 26;
      this.refs.coinsBadge.x = this.W - this.padR - 190;
      this.refs.coinsBadge.y = this.padT + 39;
      this.refs.lobbyBtn.x = this.W - this.padR - 76;
      this.refs.lobbyBtn.y = this.padT + 39;

      // 信息面板
      this.refs.panelBg.x = this.panelCx;
      this.refs.panelBg.y = this.panelCy;
      this.refs.restartBtn.x = this.panelCx;
      if (!this.landscape) {
        this.refs.heading.visible = false;
        this.refs.status.x = this.cx;
        this.refs.status.y = this.statusY;
        this.refs.info.x = this.cx;
        this.refs.info.y = this.panelCy - 48;
        this.refs.tip.x = this.cx;
        this.refs.tip.y = this.panelCy - 8;
        this.refs.restartBtn.y = this.panelCy + 58;
      } else {
        var top = this.panelCy - this.panelH / 2;
        this.refs.heading.visible = true;
        this.refs.heading.x = this.panelCx;
        this.refs.heading.y = top + 34;
        this.refs.status.x = this.panelCx;
        this.refs.status.y = top + 92;
        this.refs.info.x = this.panelCx;
        this.refs.info.y = top + 140;
        this.refs.tip.x = this.panelCx;
        this.refs.tip.y = top + 184;
        this.refs.restartBtn.y = this.panelCy + this.panelH / 2 - 56;
      }
    },

    layoutOverlay: function () {
      var root = this.overlayNodes[0];
      if (root) {
        root.x = this.cx;
        root.y = this.H / 2;
      }
    },

    /* ---------- 棋子 ---------- */

    makePiece: function (side, type) {
      var g = this.g;
      var r = this.cs * 0.44;
      var color = side === 1 ? C.red : C.black;
      var spr = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.22).drawCircle(r * 0.1, r * 0.13, r).endFill();
        gg.beginFill(C.face, 1).drawCircle(0, 0, r).endFill();
        gg.lineStyle(Math.max(1.4, r * 0.09), color, 0.95).drawCircle(0, 0, r * 0.92);
        gg.lineStyle(1, color, 0.38).drawCircle(0, 0, r * 0.79);
        gg.lineStyle();
      }, this.refs.piecesLayer);
      g.text(NAMES[type][side === 1 ? 0 : 1], {
        x: 0, y: 0, size: r * 1.06, color: color, align: 'center', baseline: 'middle', bold: true, layer: spr
      });
      return spr;
    },

    placePiece: function (idx, spr) {
      var p = this.cellPos(idx);
      spr.x = p.x;
      spr.y = p.y;
    },

    rebuildPieces: function () {
      var g = this.g;
      this.finishAnim();
      for (var i = 0; i < 90; i++) {
        var sp = this.cellSprite[i];
        if (sp) {
          try { g.remove(sp); } catch (e) {}
        }
        this.cellSprite[i] = null;
      }
      var board = this.app.state.board;
      if (!board) return;
      for (var j = 0; j < 90; j++) {
        var p = board[j];
        if (!p) continue;
        var side = p > 0 ? 1 : -1;
        var spr = this.makePiece(side, Math.abs(p));
        this.cellSprite[j] = spr;
        this.placePiece(j, spr);
      }
    },

    animateMove: function (from, to) {
      var g = this.g;
      var spr = this.cellSprite[from];
      var victim = this.cellSprite[to];
      if (victim) {
        try { g.remove(victim); } catch (e) {}
        this.cellSprite[to] = null;
      }
      if (!spr) {
        this.rebuildPieces();
        return;
      }
      this.finishAnim();
      this.cellSprite[from] = null;
      this.cellSprite[to] = spr;
      var p0 = this.cellPos(from);
      var p1 = this.cellPos(to);
      spr.x = p0.x;
      spr.y = p0.y;
      this.anim = { spr: spr, fx: p0.x, fy: p0.y, tx: p1.x, ty: p1.y, t: 0, dur: 0.16 };
    },

    finishAnim: function () {
      var a = this.anim;
      if (!a) return;
      if (a.spr) {
        a.spr.x = a.tx;
        a.spr.y = a.ty;
      }
      this.anim = null;
    },

    /* ---------- 标记与提示 ---------- */

    syncMarks: function () {
      var gg = this.refs.marks.graphics;
      gg.clear();
      var m = this.app.state.lastMove;
      if (!m) return;
      var r = this.cs * 0.46;
      var pts = [this.cellPos(m.from), this.cellPos(m.to)];
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i];
        var l = r * 0.52;
        gg.lineStyle(2.2, 0xb5452e, 0.85);
        gg.moveTo(p.x - r, p.y - r + l).lineTo(p.x - r, p.y - r).lineTo(p.x - r + l, p.y - r);
        gg.moveTo(p.x + r - l, p.y - r).lineTo(p.x + r, p.y - r).lineTo(p.x + r, p.y - r + l);
        gg.moveTo(p.x + r, p.y + r - l).lineTo(p.x + r, p.y + r).lineTo(p.x + r - l, p.y + r);
        gg.moveTo(p.x - r + l, p.y + r).lineTo(p.x - r, p.y + r).lineTo(p.x - r, p.y + r - l);
        gg.lineStyle();
      }
    },

    syncHints: function () {
      var gg = this.refs.hints.graphics;
      var s = this.app.state;
      var cs = this.cs;
      gg.clear();
      if (s.selected >= 0 && s.board) {
        var sp = this.cellPos(s.selected);
        gg.lineStyle(3, C.gold, 0.95).drawRoundRect(sp.x - cs * 0.48, sp.y - cs * 0.48, cs * 0.96, cs * 0.96, 10);
        gg.lineStyle();
      }
      var n = s.hints ? s.hints.length : 0;
      for (var i = 0; i < n; i++) {
        var to = s.hints[i];
        var p = this.cellPos(to);
        if (s.board && s.board[to]) {
          gg.lineStyle(3, C.danger, 0.9).drawCircle(p.x, p.y, cs * 0.44);
          gg.lineStyle();
        } else {
          gg.beginFill(C.gold, 0.7).drawCircle(p.x, p.y, cs * 0.1).endFill();
        }
      }
    },

    /* ---------- 交互 ---------- */

    onHit: function (a) {
      var g = this.g;
      var px, py;
      if (a && typeof a.localX === 'number') {
        px = this.refs.hit.x + a.localX;
        py = this.refs.hit.y + a.localY;
      } else {
        px = g.pointer.x;
        py = g.pointer.y;
      }
      var col = Math.round((px - this.boardCx) / this.cs) + 4;
      var row = Math.round((py - this.boardCy) / this.cs + 4.5);
      if (col < 0 || col > 8 || row < 0 || row > 9) return;
      var dx = px - (this.boardCx + (col - 4) * this.cs);
      var dy = py - (this.boardCy + (row - 4.5) * this.cs);
      var lim = this.cs * 0.62;
      if (dx * dx + dy * dy > lim * lim) return;
      this.app.onBoardTap(row * 9 + col);
    },

    /* ---------- 同步 ---------- */

    sync: function () {
      this.syncStatus();
      this.syncInfo();
      this.syncCoins();
      if (this.menuOpen) this.syncMenuChips();
    },

    syncStatus: function () {
      var s = this.app.state;
      var txt = '';
      var color = C.text;
      if (s.phase === 'waiting') {
        txt = '正在开局…';
        color = C.dim;
      } else if (s.phase === 'menu') {
        txt = '红方先行 · 人机对战';
        color = C.text;
      } else if (s.over) {
        txt = s.over.winner === 'draw' ? '和棋' : s.over.winner === 'r' ? '你赢了' : '你输了';
        color = s.over.winner === 'draw' ? C.gold : s.over.winner === 'r' ? 0x8ee08a : C.danger;
      } else if (s.turn === 1) {
        txt = s.check ? '你被将军！' : '轮到你走（红方）';
        color = s.check ? C.danger : C.text;
      } else {
        txt = s.check ? '将军！电脑应对中…' : '电脑思考中…';
        color = s.check ? C.goldSoft : C.dim;
      }
      this.refs.status.text = txt;
      this.refs.status.color = color;
    },

    syncInfo: function () {
      var s = this.app.state;
      this.refs.info.text = '难度 ' + LEVEL_NAMES[s.level] + ' · 押注 ' + s.bet + ' 金币';
    },

    syncCoins: function () {
      var coins = this.app.state.coins;
      this.refs.coinsText.text = '金币 ' + (coins === null ? '--' : String(coins));
    },

    /* ---------- 弹层 ---------- */

    openMenu: function () {
      this.closeOverlay();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(600, W - 40), ch = 500;

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.62).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x1c150d, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
        gg.lineStyle(2, C.gold, 0.75).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22);
        gg.lineStyle();
      }, g.ui);
      this.overlayNodes = [root];
      this.menuOpen = true;

      g.text('中国象棋', {
        x: 0, y: -196, size: 30, color: C.gold, align: 'center', bold: true, layer: root
      });
      g.text('红方先行 · 人机对战', {
        x: 0, y: -156, size: 15, color: C.dim, align: 'center', layer: root
      });

      g.text('难度', { x: 0, y: -106, size: 15, color: C.dim, align: 'center', layer: root });
      this.menuLevelChips = [];
      var lvNames = ['简单', '普通', '困难'];
      for (var i = 0; i < 3; i++) {
        (function (lv) {
          var chip = self.makeChip(lvNames[lv], 140, 50, root, function () {
            if (self.app.state.phase !== 'menu') return;
            self.app.state.level = lv;
            self.syncMenuChips();
          });
          chip.x = (lv - 1) * 152;
          chip.y = -58;
          self.menuLevelChips.push(chip);
        })(i);
      }

      g.text('押注', { x: 0, y: -8, size: 15, color: C.dim, align: 'center', layer: root });
      this.menuBetChips = [];
      var bets = [10, 25, 50, 100];
      for (var b = 0; b < bets.length; b++) {
        (function (amount, idx) {
          var chip = self.makeChip(String(amount), 108, 50, root, function () {
            if (self.app.state.phase !== 'menu') return;
            self.app.state.bet = amount;
            self.syncMenuChips();
          });
          chip.x = -174 + idx * 116;
          chip.y = 40;
          self.menuBetChips.push(chip);
        })(bets[b], b);
      }

      var start = this.makeButton('开始对局', 280, 60, {
        fill: C.gold, color: 0x241a08, size: 20, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      start.x = 0;
      start.y = 132;

      var lobby = this.makeButton('返回大厅', 200, 46, {
        fill: 0x241b10, stroke: 0x5a4a2e, color: C.dim, size: 15,
        onTap: function () { self.app.exit(); }
      }, root);
      lobby.x = 0;
      lobby.y = 202;

      this.syncMenuChips();
      this.layoutOverlay();
    },

    syncMenuChips: function () {
      var s = this.app.state;
      var i;
      if (this.menuLevelChips) {
        for (i = 0; i < this.menuLevelChips.length; i++) {
          this.redrawChip(this.menuLevelChips[i], i === s.level);
        }
      }
      if (this.menuBetChips) {
        var bets = [10, 25, 50, 100];
        for (i = 0; i < this.menuBetChips.length; i++) {
          this.redrawChip(this.menuBetChips[i], bets[i] === s.bet);
        }
      }
    },

    showResult: function (over) {
      this.closeOverlay();
      var g = this.g, self = this;
      var W = this.W, H = this.H;
      var cw = Math.min(560, W - 40), ch = 380;
      var win = over.winner === 'r';
      var draw = over.winner === 'draw';
      var title = draw ? '和 棋' : win ? '胜 利' : '失 败';
      var color = draw ? C.gold : win ? 0x8ee08a : C.danger;
      var idx = win ? 0 : 1;
      var reason = REASONS[over.reason] ? REASONS[over.reason][idx] : '对局结束';
      if (over.reason === 'moves' || over.reason === 'repeat') reason = REASONS[over.reason][0];

      var root = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.66).drawRect(-W * 1.5, -H * 1.5, W * 3, H * 3).endFill();
        gg.beginFill(0x000000, 0.35).drawRoundRect(-cw / 2 + 4, -ch / 2 + 8, cw, ch, 22).endFill();
        gg.beginFill(0x1c150d, 0.98).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22).endFill();
        gg.lineStyle(2, color, 0.7).drawRoundRect(-cw / 2, -ch / 2, cw, ch, 22);
        gg.lineStyle();
      }, g.ui);
      this.overlayNodes = [root];
      this.menuOpen = false;

      g.text(title, {
        x: 0, y: -ch / 2 + 68, size: 34, color: color, align: 'center', bold: true, layer: root
      });
      g.text(reason, {
        x: 0, y: -ch / 2 + 116, size: 15, color: C.dim, align: 'center', layer: root
      });
      var delta = over.delta || 0;
      var deltaText = delta > 0 ? ('+' + delta + ' 金币') : delta < 0 ? (delta + ' 金币') : '不输不赢';
      g.text(deltaText, {
        x: 0, y: -ch / 2 + 176, size: 24, color: delta > 0 ? 0x8ee08a : delta < 0 ? C.danger : C.gold,
        align: 'center', bold: true, layer: root
      });

      var again = this.makeButton('再来一局', 200, 54, {
        fill: C.gold, color: 0x241a08, size: 18, bold: true,
        onTap: function () { self.app.startGame(); }
      }, root);
      again.x = -110;
      again.y = ch / 2 - 66;

      var lobby = this.makeButton('返回大厅', 190, 54, {
        fill: 0x241b10, stroke: 0x5a4a2e, color: C.text, size: 17,
        onTap: function () { self.app.exit(); }
      }, root);
      lobby.x = 110;
      lobby.y = ch / 2 - 66;

      this.layoutOverlay();
    },

    closeOverlay: function () {
      for (var i = 0; i < this.overlayNodes.length; i++) {
        try { this.g.remove(this.overlayNodes[i]); } catch (e) {}
      }
      this.overlayNodes = [];
      this.menuOpen = false;
      this.menuLevelChips = null;
      this.menuBetChips = null;
    },

    toast: function (msg) {
      if (!this.toastNode) return;
      this.toastNode.text = msg;
      this.toastNode.visible = true;
      this.toastNode.x = this.cx != null ? this.cx : this.W / 2;
      this.toastNode.y = this.H - 84 - (this.padB || 0);
      this.toastUntil = Date.now() + 2600;
    },

    /* ---------- 每帧 ---------- */

    update: function (dt) {
      this.updateButtons();
      var a = this.anim;
      if (a) {
        a.t += dt;
        var k = Math.min(1, a.t / a.dur);
        var e = 1 - Math.pow(1 - k, 3);
        a.spr.x = a.fx + (a.tx - a.fx) * e;
        a.spr.y = a.fy + (a.ty - a.fy) * e;
        if (k >= 1) this.finishAnim();
      }
      if (this.toastNode && this.toastNode.visible && Date.now() > this.toastUntil) {
        this.toastNode.visible = false;
      }
    }
  };

  XQ.UI = UI;
})(window);
