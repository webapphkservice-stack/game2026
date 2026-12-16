/* 界面：绿色呢面牌桌、四座位信息、公牌与底池、行动按钮与结算弹窗，全部用 Graphics 绘制 */
(function (root) {
  'use strict';

  var DH = root.DH || (root.DH = {});
  var R = DH.Rules;

  var C = {
    bgTop: 0x0a1626,
    bgBottom: 0x03080f,
    rim: 0x3a2a12,
    gold: 0xd9b45f,
    goldSoft: 0xe8c06a,
    feltIn: 0x1d6a3f,
    feltMid: 0x145231,
    feltOut: 0x0a3520,
    text: 0xeaf5ef,
    dim: 0x93b3a6,
    red: 0xd9534f,
    face: 0xfbf7ec,
    ink: 0x22302c,
    myself: 0x9fd4ff,
    panel: 0x081820
  };

  var NAMES = ['你', '小虎', '阿珍', '老周'];
  root.DH.NAMES = NAMES.slice();
  var POS_NAME = ['', '下家', '对家', '上家'];

  // fixedNarrow 模式下引擎渲染坐标系是 g.screen（逻辑区随屏幕比例扩展），布局须以它为准
  function realSize(g) {
    var s = g && g.screen;
    var w = s ? (s.width !== undefined ? s.width : s.w) : 0;
    var h = s ? (s.height !== undefined ? s.height : s.h) : 0;
    return { w: w || g.width, h: h || g.height };
  }

  var UI = {
    g: null,
    app: null,
    W: 0,
    H: 0,
    landscape: true,
    buttons: [],
    boardSprites: [],
    myCardSprites: [],
    backSprites: [],
    overlayNodes: [],
    overlaySpec: null,
    boardSig: '',
    mySig: '',
    backsSig: '',
    refs: {},
    tagRefs: {},
    geom: null,
    lobbyCards: [],

    init: function (g, app) {
      this.g = g;
      this.app = app;
      var sz = realSize(g);
      this.W = sz.w;
      this.H = sz.h;
      this.landscape = this.W / this.H > 1.02;
      this.buttons = [];
      this.boardSprites = [];
      this.myCardSprites = [];
      this.backSprites = [];
      this.overlayNodes = [];
      this.overlaySpec = null;
      this.refs = {};
      this.tagRefs = {};
      this.lobbyCards = [];
      this.boardSig = '';
      this.mySig = '';
      this.backsSig = '';

      this.buildBackground();
      this.buildTable();
      this.buildTopBar();
      this.buildSeats();
      this.buildCenter();
      this.buildActions();
      this.buildLobby();
      this.layout();
      this.sync();
    },

    /* ---------- 构建 ---------- */

    buildBackground: function () {
      var self = this;
      this.refs.bg = this.g.sprite(function (gg) {
        var W = self.W, H = self.H, M = 420;
        gg.beginFill(C.bgBottom, 1).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
        gg.beginLinearGradientFill(0, -M, 0, H + M, [
          { offset: 0, color: C.bgTop },
          { offset: 1, color: C.bgBottom }
        ]).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
        gg.beginRadialGradientFill(W / 2, H * 0.44, 20, [
          { offset: 0, color: 0x123c26, alpha: 0.55 },
          { offset: 1, color: 0x123c26, alpha: 0 }
        ]).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
      }, this.g.world);
    },

    // 椭圆深绿呢面牌桌
    buildTable: function () {
      var self = this;
      this.refs.table = this.g.sprite(function (gg) {
        self.redrawTableInto(gg);
      }, this.g.world);
    },

    buildTopBar: function () {
      var g = this.g, self = this;
      this.refs.bar = g.sprite(function (gg) {
        self.redrawBarInto(gg);
      }, g.ui);

      this.refs.title = g.text('德州扑克', { x: 34, y: 15, size: 23, color: C.gold, bold: true });
      this.refs.handLabel = g.text('第 1 手', { x: 148, y: 21, size: 12, color: C.dim });
      this.refs.badge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.25).drawRoundRect(-44, -11, 88, 26, 13).endFill();
        gg.lineStyle(1.3, C.gold, 0.85).drawRoundRect(-44, -13, 88, 26, 13);
        gg.lineStyle();
      }, g.ui);
      this.refs.badgeText = g.text('德州扑克', {
        x: 0, y: 0, size: 14, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: this.refs.badge
      });
      this.refs.badge.visible = false;
      this.refs.badgeText.visible = false;
      this.refs.teams = g.text('盲注', { x: 34, y: 42, size: 11, color: C.dim });
      this.refs.score = g.text('', { x: 34, y: 58, size: 11, color: 0x9fd4ff });

      this.refs.rulesBtn = this.makeButton('规则', 76, 32, {
        fill: 0x12333c, stroke: 0x2f6a7a, color: C.text, size: 14,
        onTap: function () { self.app.showRules(); }
      });
      this.refs.restartBtn = this.makeButton('重开', 76, 32, {
        fill: 0x12333c, stroke: 0x2f6a7a, color: C.text, size: 14,
        onTap: function () { self.app.restartMatch(); }
      });
      this.refs.lobbyBtn = this.makeButton('大厅', 76, 32, {
        fill: 0x12333c, stroke: 0x2f6a7a, color: C.text, size: 14,
        onTap: function () { location.href = '/'; }
      });
      this.refs.trusteeOffBtn = this.makeButton('托管', 76, 32, {
        fill: 0x12333c, stroke: 0x2f6a7a, color: C.text, size: 14,
        onTap: function () { self.app.trusteeToggle(true); }
      });
      this.refs.trusteeOnBtn = this.makeButton('取消托管', 96, 32, {
        fill: 0x54321a, stroke: 0xa8845a, color: 0xffd9a0, size: 13,
        onTap: function () { self.app.trusteeToggle(false); }
      });
    },

    // 四个座位标签：0 我（下）、1 下家（右）、2 对家（上）、3 上家（左）
    buildSeats: function () {
      var g = this.g;
      var tagColors = [C.myself, 0x9fd4ff, 0xe8c06a, 0xffb3a1];
      for (var d = 0; d < 4; d++) {
        (function (dIdx) {
          var tagColor = tagColors[dIdx];
          var tag = g.sprite(function (gg) {
            gg.beginFill(0x000000, 0.25).drawRoundRect(-62, -32, 124, 70, 13).endFill();
            gg.beginFill(0x061620, 0.72).drawRoundRect(-62, -35, 124, 70, 13).endFill();
            gg.lineStyle(1.2, 0x2a5a4d, 0.85).drawRoundRect(-62, -35, 124, 70, 13);
            gg.lineStyle();
            gg.beginFill(tagColor, 0.2).drawCircle(-40, 0, 25).endFill();
            gg.lineStyle(2, tagColor, 0.9).drawCircle(-40, 0, 25);
            gg.lineStyle();
          }, g.world);

          var avatarText = g.text('你', {
            x: -40, y: 0, size: 20, color: tagColor, align: 'center', baseline: 'middle', bold: true, layer: tag
          });
          // 行动轮次高亮圈（呼吸动画在 update 里做）
          var ring = g.sprite(function (gg) {
            gg.lineStyle(2.4, 0xffe1a0, 0.95).drawCircle(0, 0, 30);
            gg.lineStyle();
          }, tag);
          ring.x = -40;
          ring.y = 0;
          ring.visible = false;

          var nameText = g.text('座位', {
            x: -8, y: -26, size: 12, color: tagColor, layer: tag
          });
          var chipsText = g.text('筹码 1000', {
            x: -8, y: -6, size: 13, color: C.text, layer: tag, bold: true
          });
          var statusText = g.text('', {
            x: -8, y: 14, size: 11, color: C.dim, layer: tag
          });
          // 庄家按钮 D 标记
          var btnD = g.sprite(function (gg) {
            gg.beginFill(0xfbf7ec, 0.95).drawCircle(0, 0, 11).endFill();
            gg.lineStyle(1.6, 0x8a7a4a, 0.9).drawCircle(0, 0, 11);
            gg.lineStyle();
          }, tag);
          btnD.x = 46;
          btnD.y = -22;
          btnD.visible = false;
          var btnDText = g.text('D', {
            x: 0, y: 0, size: 12, color: 0x241a08, align: 'center', baseline: 'middle', bold: true, layer: btnD
          });

          this.tagRefs[dIdx] = {
            tag: tag, ring: ring, name: nameText, chips: chipsText,
            status: statusText, btnD: btnD, avatarText: avatarText
          };
        }).call(this, d);
      }
    },

    buildCenter: function () {
      var g = this.g;
      // 底池 / 状态 / 加注提示（居中文本按创建时的对齐方式定位，x 即中心点）
      this.refs.potBg = g.sprite(function () {}, g.world);
      this.refs.potText = g.text('', {
        x: 0, y: 0, size: 18, color: C.gold, align: 'center', bold: true, layer: 'world'
      });
      this.refs.statusBg = g.sprite(function () {}, g.world);
      this.refs.statusText = g.text('', {
        x: 0, y: 0, size: 17, color: C.goldSoft, align: 'center', bold: true, layer: 'world'
      });
      this.refs.turnArrow = g.sprite(function (gg) {
        gg.beginFill(C.gold, 0.95).moveTo(0, -7).lineTo(12, 0).lineTo(0, 7).lineTo(0, -7).endFill();
      }, g.world);
      this.refs.turnArrow.visible = false;
      this.refs.betText = g.text('', {
        x: 0, y: 0, size: 12, color: C.dim, align: 'center', layer: 'world'
      });
      // 公牌空槽底框
      this.refs.slots = g.sprite(function () { }, g.world);
    },

    buildActions: function () {
      var self = this;
      this.refs.foldBtn = this.makeButton('弃 牌', 96, 46, {
        fill: 0x8c3a32, stroke: 0xb96058, color: 0xffe3e0, size: 16, bold: true,
        onTap: function () { self.app.humanFold(); }
      });
      this.refs.checkBtn = this.makeButton('过 牌', 96, 46, {
        fill: 0x334452, stroke: 0x5a7a8a, color: C.text, size: 16, bold: true,
        onTap: function () { self.app.humanCheck(); }
      });
      this.refs.callBtn = this.makeButton('跟注 0', 132, 46, {
        fill: 0xd9b45f, color: 0x241a08, size: 16, bold: true,
        onTap: function () { self.app.humanCall(); }
      });
      this.refs.raiseBtn = this.makeButton('加 注', 110, 46, {
        fill: 0x33774a, stroke: 0x4faa6a, color: 0xeaf5ef, size: 16, bold: true,
        onTap: function () { self.app.openRaisePanel(); }
      });
      this.refs.allinBtn = this.makeButton('全 下', 96, 46, {
        fill: 0xb3541e, stroke: 0xd98a4a, color: 0xffe9c9, size: 16, bold: true,
        onTap: function () { self.app.humanAllIn(); }
      });
    },

    makeButton: function (label, w, h, opts) {
      var g = this.g;
      var sp = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(-w / 2 + 1, -h / 2 + 3, w, h, h / 2).endFill();
        gg.beginFill(opts.fill, 1).drawRoundRect(-w / 2, -h / 2, w, h, h / 2).endFill();
        if (opts.stroke) {
          gg.lineStyle(1.3, opts.stroke, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, h / 2);
          gg.lineStyle();
        }
      }, g.ui);
      sp.label = g.text(label, {
        x: 0, y: 0, size: opts.size || 16, color: opts.color || 0xffffff,
        align: 'center', baseline: 'middle', bold: !!opts.bold, layer: sp
      });
      sp.__enabled = true;
      sp.__hover = false;
      sp.__w = w;
      sp.__h = h;
      sp.touchChildren = false;
      g.onTap(sp, function () {
        if (sp.__enabled === false) return;
        g.sfx.play('click', { volume: 0.3, pitch: 1 });
        opts.onTap();
      });
      this.buttons.push(sp);
      return sp;
    },

    /* ---------- 大厅 ---------- */

    buildLobby: function () {
      var g = this.g, self = this;
      var wrap = g.sprite(function (gg) {
        gg.beginFill(0x03080f, 1).drawRect(-420, -420, self.W + 840, self.H + 840).endFill();
      }, g.ui);
      g.onTap(wrap, function () { });

      this.refs.lobby = wrap;
      var hubW = 110, hubH = 38;
      var hubBtn = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(-hubW / 2 + 1, -hubH / 2 + 3, hubW, hubH, hubH / 2).endFill();
        gg.beginFill(0x12333c, 1).drawRoundRect(-hubW / 2, -hubH / 2, hubW, hubH, hubH / 2).endFill();
        gg.lineStyle(1.2, 0x2f6a7a, 0.9).drawRoundRect(-hubW / 2, -hubH / 2, hubW, hubH, hubH / 2);
        gg.lineStyle();
      }, wrap);
      g.text('游戏大厅', {
        x: 0, y: 0, size: 15, color: C.text, align: 'center', baseline: 'middle', bold: true, layer: hubBtn
      });
      hubBtn.__enabled = true;
      hubBtn.__hover = false;
      hubBtn.touchChildren = false;
      g.onTap(hubBtn, function () { location.href = '/'; });
      self.buttons.push(hubBtn);
      this.refs.lobbyHubBtn = hubBtn;
      this.refs.lobbyGlow = g.sprite(function () { }, wrap);
      this.refs.lobbyTitle = g.text('德州扑克', {
        x: 0, y: 0, size: 34, color: C.gold, align: 'center', bold: true, layer: wrap
      });
      this.refs.lobbySub = g.text('选择一个房间，即刻入座开牌', {
        x: 0, y: 0, size: 15, color: C.dim, align: 'center', layer: wrap
      });

      var rooms = DH.App.ROOMS;
      var keys = ['rookie', 'pro', 'master', 'friends'];
      for (var i = 0; i < keys.length; i++) {
        (function (key) {
          var room = rooms[key];
          var card = g.sprite(function () { }, wrap);
          var name = g.text(room.name, {
            x: 0, y: 0, size: 21, color: room.accent, bold: true, align: 'center', layer: card
          });
          var range = g.text(room.id === 'friends' ? '联机 · 支持电脑补位' : '单机对战', {
            x: 0, y: 0, size: 14, color: C.dim, align: 'center', layer: card
          });
          var desc = g.text(room.desc, {
            x: 0, y: 0, size: 13, color: C.text, align: 'center', layer: card
          });
          var stars = '';
          for (var s = 0; s < 3; s++) stars += s < room.stars ? '★' : '☆';
          var starText = g.text(room.id === 'friends' ? '邀请好友同玩' : ('电脑难度 ' + stars), {
            x: 0, y: 0, size: 14, color: C.goldSoft, align: 'center', layer: card
          });
          var btnW = 132, btnH = 42;
          var btn = g.sprite(function (gg) {
            gg.beginFill(0x000000, 0.3).drawRoundRect(-btnW / 2 + 1, -btnH / 2 + 3, btnW, btnH, btnH / 2).endFill();
            gg.beginFill(room.accent, 1).drawRoundRect(-btnW / 2, -btnH / 2, btnW, btnH, btnH / 2).endFill();
          }, card);
          g.text('进入房间', {
            x: 0, y: 0, size: 16, color: 0x0a141a, align: 'center', baseline: 'middle', bold: true, layer: btn
          });
          btn.__enabled = true;
          btn.__hover = false;
          btn.touchChildren = false;
          g.onTap(btn, function () {
            g.sfx.play('click', { volume: 0.3, pitch: 1 });
            DH.App.enterRoom(key);
          });
          self.buttons.push(btn);
          self.lobbyCards.push({
            node: card, name: name, range: range, desc: desc,
            stars: starText, btn: btn, accent: room.accent
          });
        })(keys[i]);
      }
      this.layoutLobby();
    },

    layoutLobby: function () {
      if (!this.refs.lobby) return;
      var W = this.W, H = this.H;
      var wrap = this.refs.lobby;
      wrap.graphics.clear();
      (function (gg) {
        gg.beginFill(0x03080f, 1).drawRect(-420, -420, W + 840, H + 840).endFill();
      })(wrap.graphics);
      var glow = this.refs.lobbyGlow;
      glow.graphics.clear();
      (function (gg) {
        gg.beginRadialGradientFill(W / 2, H * 0.3, 40, [
          { offset: 0, color: 0x0d3226, alpha: 0.9 },
          { offset: 1, color: 0x0d3226, alpha: 0 }
        ]).drawRect(-160, -160, W + 320, H + 320).endFill();
      })(glow.graphics);

      var padL = this.padLeft || 0, padT = this.padTop || 0;
      var usableW = Math.max(1, W - padL - (this.padRight || 0));
      var usableH = Math.max(1, H - padT - (this.padBottom || 0));
      var titleY = padT + Math.max(64, usableH * 0.13);
      this.refs.lobbyTitle.x = padL + usableW / 2;
      this.refs.lobbyTitle.y = titleY;
      this.refs.lobbySub.x = padL + usableW / 2;
      this.refs.lobbySub.y = titleY + 54;
      this.refs.lobbyHubBtn.x = padL + usableW - 76;
      this.refs.lobbyHubBtn.y = titleY + 6;

      var cards = this.lobbyCards, n = cards.length, i;
      if (this.landscape) {
        var cw = Math.min(280, (usableW - 120) / n - 24);
        var ch = Math.min(264, usableH * 0.42);
        var gap = 20;
        var rowW = cw * n + gap * (n - 1);
        var x0 = padL + usableW / 2 - rowW / 2;
        var cy = padT + usableH * 0.56;
        for (i = 0; i < n; i++) {
          this.placeLobbyCard(cards[i], x0 + i * (cw + gap), cy - ch / 2, cw, ch, false);
        }
      } else {
        var pw = Math.min(usableW - 72, 640);
        var ph = Math.min(172, (usableH * 0.62 - 60) / n);
        var pgap = 18;
        var colH = ph * n + pgap * (n - 1);
        var py0 = padT + usableH * 0.52 - colH / 2;
        for (i = 0; i < n; i++) {
          this.placeLobbyCard(cards[i], padL + usableW / 2 - pw / 2, py0 + i * (ph + pgap), pw, ph, true);
        }
      }
    },

    placeLobbyCard: function (c, x, y, w, h, vertical) {
      c.node.x = x;
      c.node.y = y;
      c.node.graphics.clear();
      (function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(3, 6, w, h, 16).endFill();
        gg.beginFill(0x081c14, 1).drawRoundRect(0, 0, w, h, 16).endFill();
        gg.lineStyle(1.5, c.accent, 0.8).drawRoundRect(0, 0, w, h, 16);
        gg.lineStyle();
        gg.beginFill(c.accent, 0.15).drawRoundRect(0, 0, w, Math.min(48, h * 0.34), 16).endFill();
      })(c.node.graphics);

      var btnW = 132, btnH = 42;
      if (vertical) {
        // 引擎文本 align 创建后不可改（保持居中），竖屏按中心点定位，右侧留给按钮
        var k = Math.min(1, h / 148);
        var midX = w / 2 - 10;
        c.name.align = 'center';
        c.range.align = 'center';
        c.desc.align = 'center';
        c.stars.align = 'center';
        var top = (h - (84 * k + 17)) / 2;
        c.name.x = midX; c.name.y = top;
        c.range.x = midX; c.range.y = top + 34 * k;
        c.desc.x = midX; c.desc.y = top + 60 * k;
        c.stars.x = midX; c.stars.y = top + 84 * k;
        c.btn.x = w - btnW / 2 - 16;
        c.btn.y = h / 2;
      } else {
        var cx = w / 2;
        c.name.align = 'center';
        c.range.align = 'center';
        c.desc.align = 'center';
        c.stars.align = 'center';
        var k2 = Math.min(1, h / 264);
        var blockH = 100 * k2 + 17;
        var top = Math.max(8, (h - btnH - 24 - blockH) / 2);
        c.name.x = cx; c.name.y = top;
        c.range.x = cx; c.range.y = top + 44 * k2;
        c.desc.x = cx; c.desc.y = top + 72 * k2;
        c.stars.x = cx; c.stars.y = top + 100 * k2;
        c.btn.x = cx;
        c.btn.y = h - btnH / 2 - 24;
      }
    },

    /* ---------- 布局 ---------- */

    tableCy: function () { return this.H * (this.landscape ? 0.47 : 0.505); },
    tableRx: function () { return Math.min(this.W * 0.43, 560); },
    tableRy: function () {
      if (this.landscape) return Math.min(this.H * 0.30, 300);
      return Math.min(this.H * 0.32, 400);
    },

    // 自己的两张大底牌几何
    myGeom: function () {
      var w = this.landscape ? 88 : 78;
      var h = w * 1.42;
      var padBottom = this.padBottom || 0;
      var cy = (this.landscape ? this.H - 122 : this.H - 160) - padBottom;
      return { w: w, h: h, cx: this.cx != null ? this.cx : this.W / 2, cy: cy, step: w + 12, top: cy - h / 2 };
    },

    // 中央公牌几何
    boardGeom: function () {
      var w = this.landscape ? 64 : 56;
      var h = w * 1.42;
      var gap = 12;
      return { w: w, h: h, step: w + gap, x0: (this.cx != null ? this.cx : this.W / 2) - (w * 5 + gap * 4) / 2, y: this.tableCy() };
    },

    syncViewport: function () {
      if (!this.g) return;
      var sz = realSize(this.g);
      var sf = this.g.safe || { x: 0, y: 0, width: sz.w, height: sz.h };
      var key = [this.g.orientation, sz.w, sz.h, sf.x, sf.y, sf.width, sf.height].join(':');
      if (key !== this.layoutKey) this.layout();
    },

    layout: function () {
      if (!this.g) return;
      var g = this.g;
      var sz = realSize(g);
      this.W = sz.w;
      this.H = sz.h;
      this.landscape = this.W / this.H > 1.02;
      var W = this.W, H = this.H;
      var sf = g.safe || { x: 0, y: 0, width: W, height: H };
      this.layoutKey = [g.orientation, W, H, sf.x, sf.y, sf.width, sf.height].join(':');
      // 引擎按安全区原点平移画面：安全区 x 可能为负（横屏/刘海机），布局以安全区矩形为准
      var padL = Math.max(0, sf.x);
      var padT = Math.max(0, sf.y);
      var padR = W - sf.x - sf.width;
      this.padLeft = padL;
      this.padRight = padR;
      this.padTop = padT;
      this.padBottom = H - sf.y - sf.height;
      this.usableW = W - padL - padR;
      this.cx = padL + this.usableW / 2;

      this.refs.bg.graphics.clear();
      this.redrawBackground();
      this.refs.table.graphics.clear();
      this.redrawTable();
      this.refs.bar.graphics.clear();
      this.redrawBar();

      var topCompact = !this.landscape;
      var btnY = padT + (topCompact ? 80 : 37);
      var rightX = W - padR - 26 - 49;
      this.refs.title.x = padL + 30; this.refs.title.y = padT + (topCompact ? 10 : 15);
      this.refs.handLabel.x = padL + (topCompact ? 132 : 148); this.refs.handLabel.y = padT + (topCompact ? 17 : 21);
      this.refs.badge.x = padL + 236; this.refs.badge.y = padT + 28;
      this.refs.badgeText.x = 0; this.refs.badgeText.y = 0;
      this.refs.teams.x = padL + 30; this.refs.teams.y = padT + (topCompact ? 40 : 42);
      this.refs.score.x = padL + 30; this.refs.score.y = padT + (topCompact ? 58 : 58);
      this.refs.trusteeOnBtn.x = rightX; this.refs.trusteeOnBtn.y = btnY;
      this.refs.restartBtn.x = rightX - 92; this.refs.restartBtn.y = btnY;
      this.refs.rulesBtn.x = rightX - 176; this.refs.rulesBtn.y = btnY;
      this.refs.lobbyBtn.x = rightX - 260; this.refs.lobbyBtn.y = btnY;
      this.refs.trusteeOffBtn.x = rightX - 344; this.refs.trusteeOffBtn.y = btnY;

      // 座位：0 我（下）、1 下家（右）、2 对家（上）、3 上家（左）
      var sideX = Math.max(80, this.usableW / 2 - this.tableRx() * 0.98);
      var topY = Math.max(100, this.tableCy() - this.tableRy() - 44);
      var mg = this.myGeom();
      var myTagX = this.landscape ? this.cx - 240 : this.cx;
      var myTagY = this.landscape ? mg.cy : mg.top - 60;
      var seatPos = [
        [myTagX, myTagY],
        [padL + this.usableW - sideX, this.tableCy()],
        [this.cx, topY],
        [padL + sideX, this.tableCy()]
      ];
      for (var d = 0; d < 4; d++) {
        this.tagRefs[d].tag.x = seatPos[d][0];
        this.tagRefs[d].tag.y = seatPos[d][1];
      }

      // 中央公牌区
      var bg = this.boardGeom();
      this.refs.slots.graphics.clear();
      this.redrawSlots();
      this.refs.potText.x = this.cx;
      this.refs.potText.y = bg.y - bg.h / 2 - 26;
      this.refs.statusText.x = this.cx;
      this.refs.statusText.y = bg.y + bg.h / 2 + 24;
      this.refs.betText.x = this.cx;
      this.refs.betText.y = bg.y + bg.h / 2 + 50;

      // 底部行动区按实际可见按钮居中；窄屏自动分两行。
      this.layoutActionButtons();

      this.boardSig = '';
      this.mySig = '';
      this.backsSig = '';
      this.rebuildBoard();
      this.rebuildMyCards();
      this.rebuildBacks();

      this.layoutLobby();

      if (this.overlaySpec) this.buildOverlay();
      this.sync();
    },

    layoutActionButtons: function () {
      var defs = [
        { btn: this.refs.foldBtn, w: 96 },
        { btn: this.refs.checkBtn, w: 96 },
        { btn: this.refs.callBtn, w: 132 },
        { btn: this.refs.raiseBtn, w: 110 },
        { btn: this.refs.allinBtn, w: 96 }
      ].filter(function (d) { return d.btn.visible !== false; });
      if (!defs.length) return;
      var gap = 12, maxW = Math.min(this.usableW - 24, 560);
      var rows = [], row = [], rowW = 0;
      for (var i = 0; i < defs.length; i++) {
        var w = defs[i].w;
        if (row.length && rowW + gap + w > maxW) { rows.push({ items: row, w: rowW }); row = []; rowW = 0; }
        row.push(defs[i]);
        rowW += (row.length > 1 ? gap : 0) + w;
      }
      if (row.length) rows.push({ items: row, w: rowW });
      var baseY = (this.landscape ? this.H - 34 : this.H - 46) - this.padBottom;
      for (var r = 0; r < rows.length; r++) {
        var items = rows[r].items, x = this.cx - rows[r].w / 2;
        var y = baseY - (rows.length - 1 - r) * 56;
        for (var j = 0; j < items.length; j++) {
          items[j].btn.x = x + items[j].w / 2;
          items[j].btn.y = y;
          x += items[j].w + gap;
        }
      }
    },

    layoutInfoPills: function (mine) {
      var pot = this.refs.potText, status = this.refs.statusText;
      var pw = Math.min(this.W - 40, Math.max(116, (pot.width || 0) + 40));
      this.refs.potBg.graphics.clear();
      this.refs.potBg.graphics.beginFill(0x06170f, 0.82).drawRoundRect(-pw / 2, -7, pw, 34, 17).endFill();
      this.refs.potBg.graphics.lineStyle(1.2, C.gold, 0.38).drawRoundRect(-pw / 2, -7, pw, 34, 17);
      this.refs.potBg.graphics.lineStyle();
      this.refs.potBg.x = this.cx; this.refs.potBg.y = pot.y;
      var sw = Math.min(this.W - 36, Math.max(150, (status.width || 0) + 50));
      this.refs.statusBg.graphics.clear();
      this.refs.statusBg.graphics.beginFill(mine ? 0x3a2b10 : 0x06151d, 0.86).drawRoundRect(-sw / 2, -7, sw, 36, 18).endFill();
      this.refs.statusBg.graphics.lineStyle(1.2, mine ? C.gold : 0x8fb7bd, mine ? 0.58 : 0.18).drawRoundRect(-sw / 2, -7, sw, 36, 18);
      this.refs.statusBg.graphics.lineStyle();
      this.refs.statusBg.x = this.cx; this.refs.statusBg.y = status.y;
      this.refs.statusBg.visible = !!status.text;
      if (this.refs.turnArrow) {
        this.refs.turnArrow.x = this.cx - sw / 2 + 18;
        this.refs.turnArrow.y = status.y + 11;
        this.refs.turnArrow.visible = mine && !!status.text;
      }
    },

    redrawBackground: function () {
      var self = this;
      var node = this.refs.bg;
      node.graphics.clear();
      (function (gg) {
        var W = self.W, H = self.H, M = 420;
        gg.beginFill(C.bgBottom, 1).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
        gg.beginLinearGradientFill(0, -M, 0, H + M, [
          { offset: 0, color: C.bgTop },
          { offset: 1, color: C.bgBottom }
        ]).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
        gg.beginRadialGradientFill(W / 2, H * 0.44, 20, [
          { offset: 0, color: 0x123c26, alpha: 0.5 },
          { offset: 1, color: 0x123c26, alpha: 0 }
        ]).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
        gg.beginLinearGradientFill(0, H - 260, 0, H + M, [
          { offset: 0, color: 0x000000, alpha: 0 },
          { offset: 1, color: 0x000000, alpha: 0.55 }
        ]).drawRect(-M, H - 260, W + M * 2, H + M * 2).endFill();
      })(node.graphics);
    },

    redrawBarInto: function (gg) {
      var W = this.W;
      gg.beginFill(0x000000, 0.3).drawRoundRect(12, 13, W - 24, 54, 14).endFill();
      gg.beginFill(0x0b1e14, 0.85).drawRoundRect(12, 10, W - 24, 54, 14).endFill();
      gg.lineStyle(1.2, 0x2a5a4d, 0.9).drawRoundRect(12, 10, W - 24, 54, 14);
      gg.lineStyle();
    },

    redrawTableInto: function (gg) {
      var cx = this.cx != null ? this.cx : this.W / 2, cy = this.tableCy();
      var rx = this.tableRx(), ry = this.tableRy();
      gg.lineStyle(12, C.rim, 0.55).drawEllipse(cx - rx - 10, cy - ry - 10, (rx + 10) * 2, (ry + 10) * 2);
      gg.lineStyle();
      gg.beginRadialGradientFill(cx, cy - ry * 0.35, ry * 0.15, [
        { offset: 0, color: C.feltIn },
        { offset: 0.7, color: C.feltMid },
        { offset: 1, color: C.feltOut }
      ]).drawEllipse(cx - rx, cy - ry, rx * 2, ry * 2).endFill();
      gg.lineStyle(2.5, C.gold, 0.55).drawEllipse(cx - rx, cy - ry, rx * 2, ry * 2);
      gg.lineStyle();
      var pts = [[cx, cy - ry * 0.92], [cx, cy + ry * 0.92], [cx - rx * 0.92, cy], [cx + rx * 0.92, cy]];
      for (var i = 0; i < pts.length; i++) {
        gg.beginFill(C.gold, 0.28).moveTo(pts[i][0], pts[i][1] - 5).lineTo(pts[i][0] + 5, pts[i][1])
          .lineTo(pts[i][0], pts[i][1] + 5).lineTo(pts[i][0] - 5, pts[i][1]).endFill();
      }
    },

    redrawTable: function () {
      var node = this.refs.table;
      var self = this;
      node.graphics.clear();
      this.redrawTableInto(node.graphics);
    },

    redrawBar: function () {
      var W = this.W;
      var barH = this.landscape ? 54 : 98;
      (function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(12, 13, W - 24, barH, 14).endFill();
        gg.beginFill(0x061620, 0.84).drawRoundRect(12, 10, W - 24, barH, 14).endFill();
        gg.lineStyle(1.2, 0x2a5a4d, 0.9).drawRoundRect(12, 10, W - 24, barH, 14);
        gg.lineStyle();
      })(this.refs.bar.graphics);
    },

    // 公牌 5 个空槽框（未发的位置显示空槽）
    redrawSlots: function () {
      var bg = this.boardGeom();
      (function (gg) {
        for (var k = 0; k < 5; k++) {
          var x = bg.x0 + k * bg.step;
          gg.beginFill(0x000000, 0.18).drawRoundRect(x, bg.y - bg.h / 2, bg.w, bg.h, 8).endFill();
          gg.lineStyle(1.2, 0x4d8a6a, 0.55).drawRoundRect(x, bg.y - bg.h / 2, bg.w, bg.h, 8);
          gg.lineStyle();
        }
      })(this.refs.slots.graphics);
    },

    /* ---------- 牌面 ---------- */

    drawCardFace: function (gg, card, w, h) {
      var red = card.suit === 'H' || card.suit === 'D';
      var x = -w / 2, y = -h / 2;
      gg.beginFill(0x000000, 0.26).drawRoundRect(x + 2, y + 4, w, h, 8).endFill();
      gg.beginFill(C.face, 1).drawRoundRect(x, y, w, h, 8).endFill();
      if (red) {
        gg.lineStyle(1.6, 0xc7483c, 0.9).drawRoundRect(x, y, w, h, 8);
      } else {
        gg.lineStyle(1, 0xb9b1a0, 0.9).drawRoundRect(x, y, w, h, 8);
      }
      gg.lineStyle();
    },

    addCardText: function (sp, card, w, h) {
      var red = R.SUIT_COLOR[card.suit] === 1;
      var ink = red ? 0xc9463c : C.ink;
      var size = h * 0.3;
      var label = R.RANK_LABEL[card.rank] || String(card.rank);
      if (label === '10') size *= 0.82;
      var x = -w / 2 + w * 0.08;
      var y = -h / 2 + h * 0.04;
      this.g.text(label, { x: x, y: y, size: size, color: ink, align: 'left', bold: true, layer: sp });
      this.g.text(R.SUIT_SYMBOL[card.suit] || '', {
        x: x, y: y + size * 1.04, size: h * 0.22, color: ink, align: 'left', layer: sp
      });
    },

    // 牌背：深蓝底 + 内框 + 菱形花纹
    drawCardBack: function (gg, w, h) {
      var x = -w / 2, y = -h / 2;
      gg.beginFill(0x000000, 0.26).drawRoundRect(x + 2, y + 4, w, h, 8).endFill();
      gg.beginFill(0x274a7a, 1).drawRoundRect(x, y, w, h, 8).endFill();
      gg.lineStyle(1.4, 0x9db8dd, 0.9).drawRoundRect(x + 3, y + 3, w - 6, h - 6, 6);
      gg.lineStyle();
      var r = Math.min(w, h) * 0.24;
      gg.beginFill(0x9db8dd, 0.4).moveTo(0, -r).lineTo(r, 0).lineTo(0, r).lineTo(-r, 0).endFill();
      gg.beginFill(0x9db8dd, 0.25).drawCircle(0, 0, r * 0.4).endFill();
    },

    /* ---------- 公牌 / 手牌 / 牌背 重建 ---------- */

    rebuildBoard: function () {
      var g = this.g;
      var st = this.app.state.st;
      for (var i = 0; i < this.boardSprites.length; i++) g.remove(this.boardSprites[i]);
      this.boardSprites = [];
      if (!st || !st.board || !st.board.length) { this.boardSig = ''; return; }
      var bg = this.boardGeom();
      var self = this;
      for (var k = 0; k < st.board.length && k < 5; k++) {
        (function (card, idx) {
          var sp = g.sprite(function (gg) {
            self.drawCardFace(gg, card, bg.w, bg.h);
          }, g.world);
          sp.x = bg.x0 + idx * bg.step + bg.w / 2;
          sp.y = bg.y;
          self.addCardText(sp, card, bg.w, bg.h);
          if (idx === st.board.length - 1) {
            var lastRing = g.sprite(function (rg) {
              rg.lineStyle(3, C.gold, 0.9).drawRoundRect(-bg.w / 2 - 3, -bg.h / 2 - 3, bg.w + 6, bg.h + 6, 10);
              rg.lineStyle();
            }, sp);
          }
          self.boardSprites.push(sp);
        })(st.board[k], k);
      }
      this.boardSig = st.board.map(function (c) { return c.id; }).join(',');
    },

    rebuildMyCards: function () {
      var g = this.g;
      var st = this.app.state.st;
      var mySeat = this.app.state.mySeat || 0;
      for (var i = 0; i < this.myCardSprites.length; i++) g.remove(this.myCardSprites[i]);
      this.myCardSprites = [];
      var cards = st && st.players && st.players[mySeat] ? st.players[mySeat].cards : null;
      if (!cards || !cards.length) { this.mySig = ''; return; }
      var mg = this.myGeom();
      var self = this;
      for (var k = 0; k < cards.length && k < 2; k++) {
        (function (card, idx) {
          var sp = g.sprite(function (gg) {
            if (card.hidden) self.drawCardBack(gg, mg.w, mg.h);
            else self.drawCardFace(gg, card, mg.w, mg.h);
          }, g.world);
          sp.x = mg.cx + (idx - (Math.min(cards.length, 2) - 1) / 2) * mg.step;
          sp.y = mg.cy;
          if (!card.hidden) self.addCardText(sp, card, mg.w, mg.h);
          self.myCardSprites.push(sp);
        })(cards[k], k);
      }
      this.mySig = cards.map(function (c) { return c.hidden ? 'h' : c.id; }).join(',');
    },

    // 对手（下家/对家/上家）的牌背或亮牌
    rebuildBacks: function () {
      var g = this.g;
      var st = this.app.state.st;
      var mySeat = this.app.state.mySeat || 0;
      for (var i = 0; i < this.backSprites.length; i++) g.remove(this.backSprites[i]);
      this.backSprites = [];
      if (!st || !st.players) { this.backsSig = ''; return; }
      var w = 30, h = 42;
      var self = this;
      for (var s = 0; s < 4; s++) {
        if (s === mySeat) continue;
        var p = st.players[s];
        if (!p || p.folded || !p.cards || p.cards.length < 2) continue;
        var d = this.dIdx(s);
        // 闭包内固定本座位的玩家与挂点，避免循环变量被后续迭代覆盖
        (function (player, anchor) {
          for (var k = 0; k < 2; k++) {
            (function (card, idx) {
              var sp = g.sprite(function (gg) {
                if (card.hidden || !player.ev) self.drawCardBack(gg, w, h);
                else self.drawCardFace(gg, card, w, h);
              }, anchor);
              sp.x = (idx === 0 ? -17 : 17);
              sp.y = 56;
              if (!card.hidden && player.ev) self.addCardText(sp, card, w, h);
              self.backSprites.push(sp);
            })(player.cards[k], k);
          }
        })(p, this.tagRefs[d].tag);
      }
      this.backsSig = this.backsSignature();
    },

    backsSignature: function () {
      var st = this.app.state.st;
      var mySeat = this.app.state.mySeat || 0;
      if (!st || !st.players) return 'none';
      var parts = [];
      for (var s = 0; s < 4; s++) {
        if (s === mySeat) { parts.push('-'); continue; }
        var p = st.players[s];
        if (!p || p.folded || !p.cards || p.cards.length < 2) { parts.push('x'); continue; }
        parts.push(p.ev ? 'v' + p.ev.name : 'b');
      }
      return parts.join('|');
    },

    /* ---------- 同步 ---------- */

    // 服务端座位号 → 界面方位（0 我/下，1 右，2 上，3 左）
    dIdx: function (seatIdx) {
      var my = (this.app.state && this.app.state.mySeat) || 0;
      return (seatIdx - my + 4) % 4;
    },

    sync: function () {
      if (!this.g) return;
      var app = this.app;
      var s = app.state;
      var st = s.st;
      var g = this.g;

      if (this.refs.lobby) {
        this.refs.lobby.visible = s.phase === 'lobby';
        if (s.phase === 'lobby') return;
      }

      // 顶栏
      this.refs.handLabel.text = '第 ' + Math.max(1, s.hand || 1) + ' 手';
      this.refs.badgeText.text = '德州扑克';
      var handActive = !!st && (st.phase === 'bet' || st.phase === 'runout' || st.phase === 'showdown' || st.phase === 'handEnd');
      if (st && st.players) {
        this.refs.teams.text = '盲注 ' + st.sb + '/' + st.bb + ' · 初始筹码 1000';
        var me = st.players[s.mySeat || 0];
        if (me) {
          var net = me.chips - 1000;
          this.refs.score.text = '筹码 ' + me.chips + ' · 净胜 ' + (net >= 0 ? '+' : '') + net;
        }
      } else {
        this.refs.teams.text = '';
        this.refs.score.text = '';
      }

      var la = app.getMyLA ? app.getMyLA() : null;
      var myTurn = !!(st && s.phase === 'table' && !s.pause && st.phase === 'bet' && st.toAct === (s.mySeat || 0) && la);

      // 四个座位
      for (var i = 0; st && st.players && i < 4; i++) {
        var p = st.players[i];
        var d = this.dIdx(i);
        var t = this.tagRefs[d];
        t.name.text = p.name + (s.trustee && s.trustee[i] ? '（托管）' : '') + (d > 0 ? ' · ' + POS_NAME[d] : '');
        t.avatarText.text = (p.name || '?').charAt(0);
        t.chips.text = '筹码 ' + p.chips;
        var stat = '';
        if (p.folded) stat = '已弃牌';
        else if (p.allIn) stat = 'ALL-IN';
        else if (p.roundCommitted > 0) stat = '本轮 ' + p.roundCommitted;
        t.status.text = stat;
        t.status.color = p.folded ? C.dim : (p.allIn ? 0xffd9a0 : C.text);
        t.tag.alpha = p.folded ? 0.45 : 1;
        t.ring.visible = handActive && st.phase === 'bet' && st.toAct === i;
        t.btnD.visible = handActive && st.button === p.seat;
      }

      // 中央：底池 / 状态 / 加注范围
      var totalPot = 0;
      if (st && st.players) {
        for (i = 0; i < st.players.length; i++) totalPot += st.players[i].roundCommitted;
        totalPot += st.pot;
      }
      this.refs.potText.text = handActive ? ('底池 ' + totalPot) : '';
      var statusMsg = '';
      var betMsg = '';
      if (st && handActive) {
        if (s.pause) {
          statusMsg = '发牌中…';
        } else if (st.phase === 'bet') {
          if (myTurn && la) {
            statusMsg = la.canCheck ? '轮到你行动 · 可过牌' : '轮到你行动 · 跟注 ' + la.toCall;
            if (la.canRaise) betMsg = '加注范围 ' + la.minRaiseTo + ' ~ ' + la.maxRaiseTo;
          } else if (st.toAct >= 0) {
            statusMsg = '等待 ' + st.players[st.toAct].name + ' 行动…';
          }
        } else if (st.phase === 'runout') {
          statusMsg = '全部全下 · 发完公共牌…';
        } else if (st.phase === 'showdown') {
          statusMsg = '摊牌比牌…';
        }
      }
      this.refs.statusText.text = statusMsg;
      this.refs.statusText.color = myTurn ? C.goldSoft : 0xa8c6d9;
      this.refs.betText.text = betMsg;
      this.refs.potBg.visible = !!this.refs.potText.text;
      this.layoutInfoPills(myTurn);

      // 公牌 / 底牌 / 牌背 按签名重建
      var boardSig = st && st.board ? st.board.map(function (c) { return c.id; }).join(',') : '';
      if (boardSig !== this.boardSig) this.rebuildBoard();
      var myCards = st && st.players && st.players[s.mySeat || 0] ? st.players[s.mySeat || 0].cards : null;
      var mySig = myCards ? myCards.map(function (c) { return c.hidden ? 'h' : c.id; }).join(',') : '';
      if (mySig !== this.mySig) this.rebuildMyCards();
      var backsSig = this.backsSignature();
      if (backsSig !== this.backsSig) this.rebuildBacks();

      // 行动按钮：只有轮到自己时显示
      this.refs.foldBtn.visible = myTurn;
      this.refs.checkBtn.visible = myTurn && la && la.canCheck;
      this.refs.callBtn.visible = myTurn && la && !la.canCheck && la.toCall > 0;
      if (la) this.refs.callBtn.label.text = '跟注 ' + la.toCall;
      this.refs.raiseBtn.visible = myTurn && la && la.canRaise;
      this.refs.allinBtn.visible = myTurn && la && la.canRaise;
      this.setEnabled(this.refs.foldBtn, true);
      this.setEnabled(this.refs.checkBtn, true);
      this.setEnabled(this.refs.callBtn, true);
      this.setEnabled(this.refs.raiseBtn, true);
      this.setEnabled(this.refs.allinBtn, true);
      this.layoutActionButtons();

      // 托管按钮状态（自己）
      var myTrustee = !!(s.trustee && s.trustee[s.mySeat || 0]);
      this.refs.trusteeOnBtn.visible = myTrustee;
      this.refs.trusteeOffBtn.visible = !myTrustee;
    },

    setEnabled: function (sp, on) {
      sp.__enabled = on;
      sp.alpha = on ? 1 : 0.52;
    },

    // 联机模式下按服务端座位刷新玩家名
    updateNames: function (names) {
      if (!names || names.length !== 4) return;
      root.DH.NAMES = names.slice();
    },

    isPointerOverButton: function (b) {
      var p = this.g.pointer, x = 0, y = 0, n = b, scale = 1;
      while (n && n !== this.g.ui) { x += n.x || 0; y += n.y || 0; scale *= n.scaleX || 1; n = n.parent; }
      if (!n) return p.over(b);
      return p.x >= x - b.__w * scale / 2 && p.x <= x + b.__w * scale / 2 &&
             p.y >= y - b.__h * scale / 2 && p.y <= y + b.__h * scale / 2;
    },

    update: function (dt) {
      if (!this.g) return;
      var g = this.g;
      if (this.toastNode && g.time >= this.toastUntil) this.clearToast();
      for (var i = this.buttons.length - 1; i >= 0; i--) {
        var b = this.buttons[i];
        if (b.isDisposed) { this.buttons.splice(i, 1); continue; }
        var visible = b.visible !== false && (!b.parent || b.parent.visible !== false);
        var over = b.__enabled !== false && visible && this.isPointerOverButton(b);
        var pressed = over && g.pointer.down;
        var scale = pressed ? 0.96 : (over ? 1.025 : 1);
        if (over !== b.__hover || pressed !== b.__pressed) {
          b.__hover = over;
          b.__pressed = pressed;
          g.tween(b).to({ scaleX: scale, scaleY: scale }, pressed ? 0.06 : 0.12, 'quadOut');
        }
      }
      var st = this.app.state.st;
      if (st && st.phase === 'bet') {
        var pulse = 0.55 + 0.45 * Math.abs(Math.sin(g.time * 2.2));
        for (var d = 0; d < 4; d++) {
          var ring = this.tagRefs[d].ring;
          if (ring.visible) ring.alpha = pulse;
        }
      }
    },

    /* ---------- 弹窗 ---------- */

    setOverlay: function (spec) {
      this.overlaySpec = spec;
      this.buildOverlay();
    },

    clearOverlay: function () {
      this.overlaySpec = null;
      this.removeOverlayNodes();
    },

    removeOverlayNodes: function () {
      for (var i = 0; i < this.overlayNodes.length; i++) this.g.remove(this.overlayNodes[i]);
      this.overlayNodes = [];
    },

    buildOverlay: function () {
      if (!this.g || !this.overlaySpec) return;
      this.removeOverlayNodes();
      var g = this.g, spec = this.overlaySpec;
      var W = this.W, H = this.H;
      var pw = Math.min(W - 60, 720);

      // 先测量行数（自动换行，标点不放在行首）
      var size = spec.size || 15;
      var maxChars = Math.max(12, Math.floor((pw - 64) / (size * 1.06)));
      var lines = [];
      for (var i = 0; i < spec.lines.length; i++) {
        var raw = spec.lines[i];
        if (raw === '') { lines.push(''); continue; }
        var chunk = '';
        for (var k = 0; k < raw.length; k++) {
          var ch = raw[k];
          if (chunk.length >= maxChars && '，。、；：！？）》”'.indexOf(ch) < 0) {
            lines.push(chunk);
            chunk = '';
          }
          chunk += ch;
        }
        if (chunk) lines.push(chunk);
      }
      var lineH = Math.round(size * 1.62);
      var actions = spec.actions || [];
      var rows = [];
      (function () {
        var maxRow = pw - 40;
        var cur = [], curW = 0;
        for (var a = 0; a < actions.length; a++) {
          var bw = actions[a].w || 150;
          if (cur.length && curW + bw + 16 > maxRow) {
            rows.push(cur);
            cur = [];
            curW = 0;
          }
          cur.push({ act: actions[a], w: bw });
          curW += bw + 16;
        }
        if (cur.length) rows.push(cur);
      })();
      var actionBlockH = actions.length ? rows.length * 52 + 8 : 20;
      var maxBody = H - 40 - 86 - actionBlockH;
      if (lines.length > 0 && lineH * lines.length > maxBody) {
        lineH = Math.max(size + 3, Math.floor(maxBody / lines.length));
      }
      var ph = Math.min(H - 40, 86 + lines.length * lineH + actionBlockH);
      var px = this.cx != null ? this.cx : W / 2, py = H / 2;

      var dim = g.rect(px, py, W, H, 0x000000, g.ui);
      dim.alpha = 0.64;
      g.onTap(dim, function () { });
      this.overlayNodes.push(dim);

      var panel = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.35).drawRoundRect(-pw / 2 + 4, -ph / 2 + 8, pw, ph, 18).endFill();
        gg.beginFill(0x081c14, 0.98).drawRoundRect(-pw / 2, -ph / 2, pw, ph, 18).endFill();
        gg.lineStyle(1.6, C.gold, 0.7).drawRoundRect(-pw / 2, -ph / 2, pw, ph, 18);
        gg.lineStyle();
        gg.beginFill(C.gold, 0.12).drawRoundRect(-pw / 2 + 10, -ph / 2 + 10, pw - 20, 44, 10).endFill();
      }, g.ui);
      panel.x = px;
      panel.y = py;
      g.onTap(panel, function () { });
      this.overlayNodes.push(panel);

      var title = g.text(spec.title, {
        x: px, y: py - ph / 2 + 22, size: 21, color: C.gold, align: 'center', bold: true
      });
      this.overlayNodes.push(title);

      var startY = py - ph / 2 + 74;
      for (var n = 0; n < lines.length; n++) {
        var t = g.text(lines[n], {
          x: px - pw / 2 + 32, y: startY + n * lineH, size: size,
          color: lines[n].indexOf('【') === 0 ? C.goldSoft : C.text
        });
        this.overlayNodes.push(t);
      }

      if (rows.length) {
        var by0 = py + ph / 2 - 44 - (rows.length - 1) * 52;
        for (var r = 0; r < rows.length; r++) {
          var rowItems = rows[r];
          var totalW = 0;
          for (var c = 0; c < rowItems.length; c++) totalW += rowItems[c].w + 16;
          totalW -= 16;
          var ax = px - totalW / 2;
          for (var b = 0; b < rowItems.length; b++) {
            var act = rowItems[b].act;
            var bw = rowItems[b].w;
            var btn = this.makeButton(act.label, bw, 44, {
              fill: act.fill !== undefined ? act.fill : 0xd9b45f,
              color: act.color !== undefined ? act.color : 0x241a08,
              size: 16, bold: true,
              onTap: act.onTap
            });
            btn.x = ax + bw / 2;
            btn.y = by0 + r * 52;
            ax += bw + 16;
            this.overlayNodes.push(btn);
          }
        }
      }
      for (var z = 0; z < this.overlayNodes.length; z++) g.toFront(this.overlayNodes[z]);
    },

    toast: function (msg) {
      if (!this.g) return;
      this.clearToast();
      var W = this.W;
      var text = String(msg || '');
      var tw = Math.min(Math.max(120, W - 80), Math.max(210, text.length * 15 + 36));
      var node = this.g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(-tw / 2 + 1, -13, tw, 38, 19).endFill();
        gg.beginFill(0x0b2a22, 0.95).drawRoundRect(-tw / 2, -16, tw, 38, 19).endFill();
        gg.lineStyle(1.2, 0xd9b45f, 0.55).drawRoundRect(-tw / 2, -16, tw, 38, 19);
        gg.lineStyle();
      }, this.g.ui);
      node.x = this.cx != null ? this.cx : W / 2;
      node.y = (this.padTop || 0) + (this.landscape ? 94 : 136);
      this.g.text(text, {
        x: 0, y: 3, size: 15, color: 0xeaf5ef, align: 'center', baseline: 'middle', layer: node
      });
      this.toastNode = node;
      this.toastUntil = this.g.time + 1.7;
    },

    clearToast: function () {
      if (!this.toastNode) return;
      if (!this.toastNode.isDisposed) this.g.remove(this.toastNode);
      this.toastNode = null;
    }
  };

  DH.UI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
