/* 界面：牌桌、手牌、对手信息、按钮与弹窗，全部用 Graphics 绘制 */
(function (root) {
  'use strict';

  var GD = root.GD || (root.GD = {});
  var R = GD.Rules;

  var C = {
    bgTop: 0x071d19,
    bgBottom: 0x020c0a,
    rim: 0x3a2a12,
    gold: 0xd9b45f,
    goldSoft: 0xe8c06a,
    feltIn: 0x1a7a60,
    feltOut: 0x073a2f,
    text: 0xeaf5ef,
    dim: 0x93b3a6,
    red: 0xd9534f,
    blue: 0x5aa9ff,
    orange: 0xe08a5f,
    face: 0xfbf7ec,
    ink: 0x22302c,
    myself: 0x9fd4ff,
    rival: 0xffc1b2
  };

  var NAMES = ['你', '小虎', '阿珍', '老周'];
  GD.NAMES = NAMES.slice();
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
    handSprites: [],
    trickSprites: [],
    overlayNodes: [],
    overlaySpec: null,
    handSig: '',
    trickSig: '',
    refs: {},
    tagRefs: {},

    init: function (g, app) {
      this.g = g;
      this.app = app;
      this.W = realSize(g).w;
      this.H = realSize(g).h;
      this.landscape = this.W / this.H > 1.02;
      this.buttons = [];
      this.handSprites = [];
      this.trickSprites = [];
      this.overlayNodes = [];
      this.overlaySpec = null;
      this.refs = {};
      this.tagRefs = {};
      this.lobbyCards = [];
      this.handSig = '';
      this.trickSig = '';

      this.buildBackground();
      this.buildTable();
      this.buildTopBar();
      this.buildSeatTags();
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
          { offset: 0, color: 0x14584a, alpha: 0.55 },
          { offset: 1, color: 0x14584a, alpha: 0 }
        ]).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
        // 底部压暗，衬托手牌
        gg.beginLinearGradientFill(0, H - 260, 0, H + M, [
          { offset: 0, color: 0x000000, alpha: 0 },
          { offset: 1, color: 0x000000, alpha: 0.55 }
        ]).drawRect(-M, H - 260, W + M * 2, H + M * 2).endFill();
      }, this.g.world);
    },

    buildTable: function () {
      var self = this;
      this.refs.table = this.g.sprite(function (gg) {
        var cx = self.W / 2, cy = self.tableCy();
        var rx = self.tableRx(), ry = self.tableRy();
        gg.lineStyle(12, C.rim, 0.55).drawEllipse(cx - rx - 10, cy - ry - 10, (rx + 10) * 2, (ry + 10) * 2);
        gg.lineStyle();
        gg.beginRadialGradientFill(cx, cy - ry * 0.35, ry * 0.15, [
          { offset: 0, color: C.feltIn },
          { offset: 0.7, color: 0x0d5645 },
          { offset: 1, color: C.feltOut }
        ]).drawEllipse(cx - rx, cy - ry, rx * 2, ry * 2).endFill();
        gg.lineStyle(2.5, C.gold, 0.55).drawEllipse(cx - rx, cy - ry, rx * 2, ry * 2);
        gg.lineStyle(1, 0xffffff, 0.08).drawEllipse(cx - rx + 10, cy - ry + 10, (rx - 10) * 2, (ry - 10) * 2);
        gg.lineStyle();
        // 四角小菱形
        var pts = [[cx, cy - ry * 0.92], [cx, cy + ry * 0.92], [cx - rx * 0.92, cy], [cx + rx * 0.92, cy]];
        for (var i = 0; i < pts.length; i++) {
          gg.beginFill(C.gold, 0.28).moveTo(pts[i][0], pts[i][1] - 5).lineTo(pts[i][0] + 5, pts[i][1])
            .lineTo(pts[i][0], pts[i][1] + 5).lineTo(pts[i][0] - 5, pts[i][1]).endFill();
        }
      }, this.g.world);
    },

    buildTopBar: function () {
      var g = this.g, self = this;
      this.refs.bar = g.sprite(function (gg) {
        var W = self.W;
        gg.beginFill(0x000000, 0.3).drawRoundRect(12, 13, W - 24, 54, 14).endFill();
        gg.beginFill(0x061d19, 0.82).drawRoundRect(12, 10, W - 24, 54, 14).endFill();
        gg.lineStyle(1.2, 0x2a5a4d, 0.9).drawRoundRect(12, 10, W - 24, 54, 14);
        gg.lineStyle();
      }, g.ui);

      this.refs.title = g.text('掼蛋', { x: 34, y: 15, size: 23, color: C.gold, bold: true });
      this.refs.round = g.text('第 1 局', { x: 108, y: 21, size: 12, color: C.dim });
      this.refs.badge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.25).drawRoundRect(-46, -11, 96, 26, 13).endFill();
        gg.lineStyle(1.3, C.gold, 0.85).drawRoundRect(-48, -13, 96, 26, 13);
        gg.lineStyle();
      }, g.ui);
      this.refs.badgeText = g.text('打 2', {
        x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: this.refs.badge
      });
      this.refs.teams = g.text('我方 2   ·   对方 2', { x: 34, y: 42, size: 11, color: C.dim });
      this.refs.wild = g.text('♥ 红桃 2 逢人配', { x: 200, y: 42, size: 11, color: 0xe8a08a });

      this.refs.rulesBtn = this.makeButton('规则', 76, 32, {
        fill: 0x123c33, stroke: 0x2f6a59, color: C.text, size: 14,
        onTap: function () { self.app.showRules(); }
      });
      this.refs.restartBtn = this.makeButton('重开', 76, 32, {
        fill: 0x123c33, stroke: 0x2f6a59, color: C.text, size: 14,
        onTap: function () { self.app.restartMatch(); }
      });
      this.refs.lobbyBtn = this.makeButton('大厅', 76, 32, {
        fill: 0x123c33, stroke: 0x2f6a59, color: C.text, size: 14,
        onTap: function () { location.href = '/'; }
      });
      // 托管：两个按钮同位置，按状态切换显示
      this.refs.trusteeOffBtn = this.makeButton('托管', 76, 32, {
        fill: 0x123c33, stroke: 0x2f6a59, color: C.text, size: 14,
        onTap: function () { self.app.trusteeToggle(true); }
      });
      this.refs.trusteeOnBtn = this.makeButton('取消托管', 76, 32, {
        fill: 0x54432a, stroke: 0xa8845a, color: 0xffd9a0, size: 14,
        onTap: function () { self.app.trusteeToggle(false); }
      });
    },

    buildSeatTags: function () {
      var g = this.g, self = this;
      for (var seat = 1; seat <= 3; seat++) {
        var teamColor = seat % 2 === 0 ? C.blue : C.orange;
        var tag = g.sprite(function (gg) {
          gg.beginFill(0x000000, 0.25).drawRoundRect(-62, -32, 124, 70, 13).endFill();
          gg.beginFill(0x061d19, 0.7).drawRoundRect(-62, -35, 124, 70, 13).endFill();
          gg.lineStyle(1.2, 0x2a5a4d, 0.85).drawRoundRect(-62, -35, 124, 70, 13);
          gg.lineStyle();
          gg.beginFill(teamColor, 0.2).drawCircle(-40, 0, 25).endFill();
          gg.lineStyle(2, teamColor, 0.9).drawCircle(-40, 0, 25);
          gg.lineStyle();
        }, g.world);

        var avatarText = g.text(GD.NAMES[seat].charAt(0), {
          x: -40, y: 0, size: 20, color: teamColor, align: 'center', baseline: 'middle', bold: true, layer: tag
        });
        var ring = g.sprite(function (gg) {
          gg.lineStyle(2.4, 0xffe1a0, 0.95).drawCircle(0, 0, 30);
          gg.lineStyle();
        }, tag);
        ring.x = -40;
        ring.y = 0;
        ring.visible = false;

        var nameText = g.text(GD.NAMES[seat] + ' · ' + POS_NAME[seat], {
          x: -8, y: -26, size: 12, color: teamColor, layer: tag
        });
        var countText = g.text('27 张', {
          x: -8, y: -4, size: 13, color: C.text, layer: tag, bold: true
        });
        var bubble = g.sprite(function (gg) {
          gg.beginFill(0x000000, 0.35).drawRoundRect(-26, -11, 52, 24, 12).endFill();
          gg.beginFill(0xe8c06a, 0.95).drawRoundRect(-27, -13, 52, 24, 12).endFill();
        }, tag);
        bubble.x = 0;
        bubble.y = seat === 2 ? 52 : -52;
        bubble.visible = false;
        var bubbleText = g.text('不要', {
          x: -1, y: -1, size: 12, color: 0x2b2213, align: 'center', baseline: 'middle', bold: true, layer: bubble
        });

        this.tagRefs[seat] = {
          tag: tag, ring: ring, count: countText, name: nameText,
          bubble: bubble, avatarText: avatarText
        };
      }
    },

    buildCenter: function () {
      var g = this.g;
      this.refs.trickBg = g.sprite(function () {}, g.world);
      this.refs.trickLabel = g.text('自由出牌', {
        x: 0, y: 0, size: 13, color: C.dim, align: 'center', layer: 'world'
      });
      this.refs.statusBg = g.sprite(function () {}, g.world);
      this.refs.status = g.text('准备开始', {
        x: 0, y: 0, size: 18, color: C.goldSoft, align: 'center', bold: true, layer: 'world'
      });
      this.refs.turnArrow = g.sprite(function (gg) {
        gg.beginFill(C.gold, 0.95).moveTo(0, -7).lineTo(12, 0).lineTo(0, 7).lineTo(0, -7).endFill();
      }, g.world);
      this.refs.turnArrow.visible = false;
      this.refs.humanInfoBg = g.sprite(function () {}, g.world);
      this.refs.humanInfo = g.text('你 · 27 张', {
        x: 26, y: 0, size: 14, color: C.myself, bold: true, layer: 'world'
      });
      this.refs.selInfo = g.text('', { x: 0, y: 0, size: 14, color: C.goldSoft, align: 'right', layer: 'world' });
    },

    buildActions: function () {
      var self = this;
      this.refs.playBtn = this.makeButton('出 牌', 112, 44, {
        fill: 0xd9b45f, color: 0x241a08, size: 17, bold: true,
        onTap: function () { self.app.humanPlay(); }
      });
      this.refs.passBtn = this.makeButton('不 要', 100, 44, {
        fill: 0x123c33, stroke: 0x2f6a59, color: C.text, size: 16,
        onTap: function () { self.app.humanPass(); }
      });
      this.refs.hintBtn = this.makeButton('提 示', 100, 44, {
        fill: 0x123c33, stroke: 0x2f6a59, color: C.goldSoft, size: 16,
        onTap: function () { self.app.humanHint(); }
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
      sp.__fill = opts.fill;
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
        var W = self.W, H = self.H;
        gg.beginFill(0x05120f, 1).drawRect(-160, -160, W + 320, H + 320).endFill();
      }, g.ui);
      // 挡住底下的牌桌点击
      g.onTap(wrap, function () { });

      this.refs.lobby = wrap;
      // 返回游戏中心大厅（选场界面为全屏覆盖层，顶部栏按钮被遮挡，需单独提供入口）
      var hubW = 110, hubH = 38;
      var hubBtn = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(-hubW / 2 + 1, -hubH / 2 + 3, hubW, hubH, hubH / 2).endFill();
        gg.beginFill(0x123c33, 1).drawRoundRect(-hubW / 2, -hubH / 2, hubW, hubH, hubH / 2).endFill();
        gg.lineStyle(1.2, 0x2f6a59, 0.9).drawRoundRect(-hubW / 2, -hubH / 2, hubW, hubH, hubH / 2);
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
      this.refs.lobbyTitle = g.text('掼蛋大厅', {
        x: 0, y: 0, size: 34, color: C.gold, align: 'center', bold: true, layer: wrap
      });
      this.refs.lobbySub = g.text('选择一个房间，和电脑搭档开一桌', {
        x: 0, y: 0, size: 15, color: C.dim, align: 'center', layer: wrap
      });

      var rooms = GD.App.ROOMS;
      var keys = ['rookie', 'pro', 'master', 'friends'];
      for (var i = 0; i < keys.length; i++) {
        (function (key) {
          var room = rooms[key];
          var card = g.sprite(function () { }, wrap);
          var name = g.text(room.name, {
            x: 0, y: 0, size: 21, color: room.accent, bold: true, align: 'center', layer: card
          });
          var range = g.text(room.id === 'friends' ? '联机 · 支持电脑补位' : ('从 ' + room.startLevel + ' 级打到 A'), {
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
            x: 0, y: 0, size: 16, color: 0x0a1a14, align: 'center', baseline: 'middle', bold: true, layer: btn
          });
          btn.__enabled = true;
          btn.__hover = false;
          btn.touchChildren = false;
          g.onTap(btn, function () {
            g.sfx.play('click', { volume: 0.3, pitch: 1 });
            GD.App.enterRoom(key);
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
        gg.beginFill(0x05120f, 1).drawRect(-420, -420, W + 840, H + 840).endFill();
      })(wrap.graphics);
      var glow = this.refs.lobbyGlow;
      glow.graphics.clear();
      (function (gg) {
        gg.beginRadialGradientFill(W / 2, H * 0.3, 40, [
          { offset: 0, color: 0x0d3a30, alpha: 0.9 },
          { offset: 1, color: 0x0d3a30, alpha: 0 }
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
        gg.beginFill(0x08211c, 1).drawRoundRect(0, 0, w, h, 16).endFill();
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
      return Math.min(this.H * 0.34, 420);
    },

    cardSize: function () {
      var w;
      if (this.landscape) w = Math.max(54, Math.min(78, this.W / 16));
      else w = Math.max(48, Math.min(64, this.W / 13.5));
      return { w: w, h: w * 1.42 };
    },

    handGeom: function (n) {
      var cs = this.cardSize();
      var margin = (this.landscape ? 34 : 22) + Math.max(this.padLeft || 0, this.padRight || 0);
      var padBottom = this.padBottom || 0;
      var positions = [];
      var i;
      // 竖屏 27 张牌分两行，牌面和点击区域都更大
      if (!this.landscape && n > 16) {
        var w = Math.min(68, this.W / 10);
        var h = w * 1.42;
        var perRow = Math.ceil(n / 2);
        var step = Math.min(w * 0.72, ((this.usableW || this.W) - margin * 2 - w) / Math.max(1, perRow - 1));
        var bottomY = this.H - h / 2 - 16 - padBottom;
        var topY = bottomY - h * 0.62;
        var hcx = this.cx != null ? this.cx : this.W / 2;
        for (i = 0; i < n; i++) {
          var row = i < perRow ? 1 : 0;
          var index = i < perRow ? i : i - perRow;
          var count = row === 1 ? perRow : (n - perRow);
          var total = w + step * Math.max(0, count - 1);
          positions.push({
            x: hcx - total / 2 + w / 2 + index * step,
            y: row === 1 ? topY : bottomY
          });
        }
        return { w: w, h: h, step: step, positions: positions, handTop: topY - h / 2 };
      }
      var step1 = n > 1 ? Math.min(cs.w * 0.72, ((this.usableW || this.W) - margin * 2 - cs.w) / (n - 1)) : 0;
      var total1 = cs.w + step1 * Math.max(0, n - 1);
      var y1 = this.H - cs.h / 2 - 16 - padBottom;
      var hcx1 = this.cx != null ? this.cx : this.W / 2;
      for (i = 0; i < n; i++) {
        positions.push({
          x: hcx1 - total1 / 2 + cs.w / 2 + i * step1,
          y: y1
        });
      }
      return { w: cs.w, h: cs.h, step: step1, positions: positions, handTop: y1 - cs.h / 2 };
    },

    // 出牌/不要/提示按钮与手牌信息随当前手牌几何重排（发牌后手牌由一行变两行时也要更新）
    layoutActions: function () {
      if (!this.g || !this.refs.playBtn) return;
      var geom = this.handGeom(this.app.state.hands[0].length);
      var btnY = geom.handTop - 56;
      var cx = this.cx != null ? this.cx : this.W / 2;
      this.layoutHumanInfo(btnY);
      this.refs.playBtn.x = cx - 113;
      this.refs.playBtn.y = btnY;
      this.refs.passBtn.x = cx + 9;
      this.refs.passBtn.y = btnY;
      this.refs.hintBtn.x = cx + 119;
      this.refs.hintBtn.y = btnY;
    },

    layoutInfoPills: function (mine) {
      var status = this.refs.status, trick = this.refs.trickLabel;
      var sw = Math.min(this.W - 36, Math.max(150, (status.width || 0) + 50));
      this.refs.statusBg.graphics.clear();
      this.refs.statusBg.graphics.beginFill(mine ? 0x3a2b10 : 0x06151d, 0.86).drawRoundRect(-sw / 2, -7, sw, 36, 18).endFill();
      this.refs.statusBg.graphics.lineStyle(1.2, mine ? C.gold : 0x8fb7bd, mine ? 0.58 : 0.16).drawRoundRect(-sw / 2, -7, sw, 36, 18);
      this.refs.statusBg.graphics.lineStyle();
      this.refs.statusBg.x = this.cx; this.refs.statusBg.y = status.y;
      this.refs.statusBg.visible = !!status.text;
      this.refs.turnArrow.x = this.cx - sw / 2 + 18;
      this.refs.turnArrow.y = status.y + 11;
      this.refs.turnArrow.visible = mine && !!status.text;
      var tw = Math.min(this.W - 56, Math.max(120, (trick.width || 0) + 34));
      this.refs.trickBg.graphics.clear();
      this.refs.trickBg.graphics.beginFill(0x04120d, 0.58).drawRoundRect(-tw / 2, -5, tw, 28, 14).endFill();
      this.refs.trickBg.graphics.lineStyle(1, 0x8fb7bd, 0.12).drawRoundRect(-tw / 2, -5, tw, 28, 14);
      this.refs.trickBg.graphics.lineStyle();
      this.refs.trickBg.x = this.cx; this.refs.trickBg.y = trick.y;
      this.refs.trickBg.visible = !!trick.text;
    },

    layoutHumanInfo: function (btnY) {
      var bg = this.refs.humanInfoBg, w = Math.max(116, this.refs.humanInfo.width + 28);
      var x = (this.padLeft || 0) + 20, y = btnY - 49;
      bg.graphics.clear();
      bg.graphics.beginFill(0x061b13, 0.8).drawRoundRect(0, 0, w, 30, 15).endFill();
      bg.graphics.lineStyle(1, C.blue, 0.3).drawRoundRect(0, 0, w, 30, 15);
      bg.graphics.lineStyle();
      bg.x = x; bg.y = y;
      this.refs.humanInfo.x = x + 14; this.refs.humanInfo.y = y + 7;
      this.refs.selInfo.x = this.cx + Math.min(230, this.usableW / 2 - 20);
      this.refs.selInfo.y = y + 7;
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
      // 引擎按安全区原点平移画面：安全区 x 可能为负（横屏/刘海机），布局需以安全区矩形为准
      var padL = Math.max(0, sf.x);
      var padT = Math.max(0, sf.y);
      var padR = W - sf.x - sf.width;
      this.padLeft = padL;
      this.padRight = padR;
      this.padTop = padT;
      this.padBottom = H - sf.y - sf.height;
      this.usableW = W - padL - padR;
      this.cx = padL + this.usableW / 2;

      // 背景与牌桌重绘
      var self = this;
      this.refs.bg.graphics.clear();
      this.refs.table.graphics.clear();
      this.redrawBackground();
      this.redrawTable();

      // 顶栏
      this.refs.bar.graphics.clear();
      this.redrawBar();
      var topCompact = !this.landscape;
      var btnY = padT + (topCompact ? 80 : 37);
      var rightX = W - padR - 26 - (topCompact ? 0 : 38);
      this.refs.title.x = padL + 30; this.refs.title.y = padT + (topCompact ? 10 : 15);
      this.refs.round.x = padL + (topCompact ? 104 : 108); this.refs.round.y = padT + (topCompact ? 17 : 21);
      this.refs.badge.x = padL + (topCompact ? 184 : 204); this.refs.badge.y = padT + (topCompact ? 25 : 28);
      this.refs.badge.scaleX = this.refs.badge.scaleY = topCompact ? 0.72 : 1;
      this.refs.badgeText.x = 0; this.refs.badgeText.y = 0;
      this.refs.teams.x = padL + 30; this.refs.teams.y = padT + (topCompact ? 48 : 42);
      this.refs.wild.x = padL + (topCompact ? 150 : 200); this.refs.wild.y = padT + (topCompact ? 48 : 42);
      this.refs.restartBtn.x = rightX - (topCompact ? 39 : 0); this.refs.restartBtn.y = btnY;
      this.refs.rulesBtn.x = rightX - 84 - (topCompact ? 39 : 0); this.refs.rulesBtn.y = btnY;
      this.refs.lobbyBtn.x = rightX - 168 - (topCompact ? 39 : 0); this.refs.lobbyBtn.y = btnY;
      this.refs.trusteeOffBtn.x = rightX - 252 - (topCompact ? 39 : 0); this.refs.trusteeOffBtn.y = btnY;
      this.refs.trusteeOnBtn.x = rightX - 252 - (topCompact ? 39 : 0); this.refs.trusteeOnBtn.y = btnY;
      if (this.toastNode) { this.toastNode.x = this.cx; this.toastNode.y = padT + (topCompact ? 136 : 94); }

      // 对手
      var sideX = Math.max(80, this.usableW / 2 - this.tableRx() * 0.98);
      var topY = Math.max(100, this.tableCy() - this.tableRy() - 44);
      this.tagRefs[1].tag.x = padL + this.usableW - sideX;
      this.tagRefs[1].tag.y = this.tableCy();
      this.tagRefs[2].tag.x = this.cx;
      this.tagRefs[2].tag.y = topY;
      this.tagRefs[3].tag.x = padL + sideX;
      this.tagRefs[3].tag.y = this.tableCy();

      // 中央信息
      this.refs.trickLabel.x = this.cx;
      this.refs.trickLabel.y = this.tableCy() - this.tableRy() * 0.62;
      this.refs.status.x = this.cx;
      this.refs.status.y = this.tableCy() + this.tableRy() * 0.52;
      this.layoutInfoPills(false);

      // 手牌与按钮
      this.layoutActions();

      this.handSig = '';
      this.trickSig = '';
      this.rebuildHand();
      this.rebuildTrick();

      this.layoutLobby();

      if (this.overlaySpec) this.buildOverlay();
      this.sync();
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
          { offset: 0, color: 0x14584a, alpha: 0.5 },
          { offset: 1, color: 0x14584a, alpha: 0 }
        ]).drawRect(-M, -M, W + M * 2, H + M * 2).endFill();
        gg.beginLinearGradientFill(0, H - 260, 0, H + M, [
          { offset: 0, color: 0x000000, alpha: 0 },
          { offset: 1, color: 0x000000, alpha: 0.55 }
        ]).drawRect(-M, H - 260, W + M * 2, H + M * 2).endFill();
      })(node.graphics);
    },

    redrawTable: function () {
      var self = this;
      var node = this.refs.table;
      var cx = this.cx != null ? this.cx : this.W / 2, cy = this.tableCy();
      var rx = this.tableRx(), ry = this.tableRy();
      (function (gg) {
        gg.lineStyle(12, C.rim, 0.55).drawEllipse(cx - rx - 10, cy - ry - 10, (rx + 10) * 2, (ry + 10) * 2);
        gg.lineStyle();
        gg.beginRadialGradientFill(cx, cy - ry * 0.35, ry * 0.15, [
          { offset: 0, color: C.feltIn },
          { offset: 0.7, color: 0x0d5645 },
          { offset: 1, color: C.feltOut }
        ]).drawEllipse(cx - rx, cy - ry, rx * 2, ry * 2).endFill();
        gg.lineStyle(2.5, C.gold, 0.5).drawEllipse(cx - rx, cy - ry, rx * 2, ry * 2);
        gg.lineStyle(1, 0xffffff, 0.08).drawEllipse(cx - rx + 10, cy - ry + 10, (rx - 10) * 2, (ry - 10) * 2);
        gg.lineStyle();
        var pts = [[cx, cy - ry * 0.92], [cx, cy + ry * 0.92], [cx - rx * 0.92, cy], [cx + rx * 0.92, cy]];
        for (var i = 0; i < pts.length; i++) {
          gg.beginFill(C.gold, 0.25).moveTo(pts[i][0], pts[i][1] - 5).lineTo(pts[i][0] + 5, pts[i][1])
            .lineTo(pts[i][0], pts[i][1] + 5).lineTo(pts[i][0] - 5, pts[i][1]).endFill();
        }
      })(node.graphics);
    },

    redrawBar: function () {
      var W = this.W;
      var barH = this.landscape ? 54 : 98;
      (function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(12, 13, W - 24, barH, 14).endFill();
        gg.beginFill(0x061d19, 0.84).drawRoundRect(12, 10, W - 24, barH, 14).endFill();
        gg.lineStyle(1.2, 0x2a5a4d, 0.9).drawRoundRect(12, 10, W - 24, barH, 14);
        gg.lineStyle();
      })(this.refs.bar.graphics);
    },

    /* ---------- 手牌 ---------- */

    rebuildHand: function () {
      var g = this.g, app = this.app, st = app.state;
      var self = this;
      for (var i = 0; i < this.handSprites.length; i++) g.remove(this.handSprites[i]);
      this.handSprites = [];
      var cards = st.hands[0];
      if (!cards.length) { this.handSig = ''; return; }
      var geom = this.handGeom(cards.length);
      var lift = geom.h * 0.24;
      this.refs.humanInfo.text = '你 · ' + cards.length + ' 张';
      for (var k = 0; k < cards.length; k++) {
        (function (card, index) {
          var sp = g.sprite(function (gg) {
            self.drawCardFace(gg, card, geom.w, geom.h, st.level, false);
          }, g.world);
          sp.x = geom.positions[k].x;
          sp.y = geom.positions[k].y;
          sp.__card = card;
          sp.__baseY = geom.positions[k].y;
          sp.__lift = lift;
          self.addCardText(sp, card, geom.w, geom.h, st.level);
          sp.touchChildren = false;
          var ring = g.sprite(function (rg) {
            rg.lineStyle(3, C.gold, 0.95).drawRoundRect(-geom.w / 2 - 1, -geom.h / 2 - 1, geom.w + 2, geom.h + 2, 9);
            rg.lineStyle();
          }, sp);
          ring.visible = !!st.selected[card.id];
          sp.__selRing = ring;
          if (st.selected[card.id]) sp.y -= lift;
          g.onTap(sp, function () { app.toggleCard(card); });
          self.handSprites.push(sp);
        })(cards[k], k);
      }
      this.handSig = this.handSignature();
    },

    handSignature: function () {
      var st = this.app.state;
      return st.level + '|' + st.hands[0].map(function (c) { return c.id; }).join(',');
    },

    syncHandSelection: function () {
      var st = this.app.state;
      for (var i = 0; i < this.handSprites.length; i++) {
        var sp = this.handSprites[i];
        if (sp.isDisposed) continue;
        var on = !!st.selected[sp.__card.id];
        sp.y = sp.__baseY - (on ? sp.__lift : 0);
        if (sp.__selRing) sp.__selRing.visible = on;
      }
    },

    /* ---------- 桌面牌 ---------- */

    rebuildTrick: function () {
      var g = this.g, st = this.app.state, self = this;
      for (var i = 0; i < this.trickSprites.length; i++) g.remove(this.trickSprites[i]);
      this.trickSprites = [];
      if (!st.trick) { this.trickSig = 'none'; return; }
      var cards = st.trick.cards.slice().sort(function (a, b) {
        return R.cardPower(a, st.level) - R.cardPower(b, st.level);
      });
      var w = this.landscape ? 54 : 50;
      var h = w * 1.42;
      var n = cards.length;
      var step = Math.min(w * 0.62, (this.W * 0.5 - w) / Math.max(1, n - 1));
      var total = w + step * (n - 1);
      var x0 = (this.cx != null ? this.cx : this.W / 2) - total / 2 + w / 2;
      var y = this.tableCy();
      var latestBg = g.sprite(function (bg) {
        bg.beginFill(C.gold, 0.08).drawRoundRect(-total / 2 - 12, -h / 2 - 10, total + 24, h + 40, 12).endFill();
        bg.lineStyle(1.4, C.gold, 0.55).drawRoundRect(-total / 2 - 12, -h / 2 - 10, total + 24, h + 40, 12);
        bg.lineStyle();
      }, g.world);
      latestBg.x = this.cx; latestBg.y = y;
      this.trickSprites.push(latestBg);
      for (var k = 0; k < cards.length; k++) {
        (function (card, index) {
          var sp = g.sprite(function (gg) {
            self.drawCardFace(gg, card, w, h, st.level, true);
          }, g.world);
          sp.x = x0 + step * index;
          sp.y = y;
          self.addCardText(sp, card, w, h, st.level);
          self.trickSprites.push(sp);
        })(cards[k], k);
      }
      this.trickSig = this.trickSignature();
    },

    trickSignature: function () {
      var st = this.app.state;
      if (!st.trick) return 'none';
      return st.trick.player + '|' + st.trick.cards.map(function (c) { return c.id; }).join(',');
    },

    /* ---------- 牌面 ---------- */

    drawCardFace: function (gg, card, w, h, level) {
      var wild = R.isWild(card, level);
      var isLevel = card.rank === level && card.rank < 16;
      var x = -w / 2, y = -h / 2;
      gg.beginFill(0x000000, 0.26).drawRoundRect(x + 2, y + 4, w, h, 8).endFill();
      gg.beginFill(C.face, 1).drawRoundRect(x, y, w, h, 8).endFill();
      if (wild) {
        gg.lineStyle(2.4, 0xd8a93c, 1).drawRoundRect(x + 1, y + 1, w - 2, h - 2, 8);
      } else if (isLevel) {
        gg.lineStyle(1.8, 0xc7a15a, 0.95).drawRoundRect(x, y, w, h, 8);
      } else {
        gg.lineStyle(1, 0xb9b1a0, 0.9).drawRoundRect(x, y, w, h, 8);
      }
      gg.lineStyle();
      if (wild) {
        gg.beginFill(0xd8a93c, 1).drawRoundRect(-w / 2 + 5, h / 2 - 22, 23, 17, 8).endFill();
      }
    },

    // 文字必须加在精灵上，draw 回调里拿不到精灵，这里单独补
    addCardText: function (sp, card, w, h, level) {
      var wild = R.isWild(card, level);
      var isLevel = card.rank === level && card.rank < 16;
      var red = card.suit === 'H' || card.suit === 'D' || card.rank === 17;
      var ink = red ? 0xc9463c : C.ink;
      var size = h * 0.27;
      var label = card.rank >= 16 ? (card.rank === 17 ? '大' : '小') : R.RANK_LABEL[card.rank];
      if (label === '10') size *= 0.84;
      var x = -w / 2 + w * 0.1;
      var y = -h / 2 + h * 0.05;
      var g = this.g;
      g.text(label, { x: x, y: y, size: size, color: ink, align: 'left', bold: true, layer: sp });
      g.text(card.rank >= 16 ? '王' : R.SUIT_SYMBOL[card.suit], {
        x: x, y: y + size * 1.02, size: h * 0.2, color: ink, align: 'left', layer: sp
      });
      if (card.rank < 16) {
        g.text(R.SUIT_SYMBOL[card.suit], {
          x: 0, y: -h / 2 + h * 0.46, size: h * 0.38, color: ink, align: 'center', layer: sp
        });
      } else {
        g.text('★', {
          x: 0, y: -h / 2 + h * 0.5, size: h * 0.3, color: ink, align: 'center', layer: sp
        });
      }
      if (wild) {
        g.text('配', {
          x: -w / 2 + 16.5, y: h / 2 - 13.5, size: h * 0.13, color: 0x3a2a0c,
          align: 'center', baseline: 'middle', bold: true, layer: sp
        });
      } else if (isLevel) {
        g.text('级', {
          x: -w / 2 + 6, y: h / 2 - h * 0.14, size: h * 0.11,
          color: 0xa8842f, align: 'left', layer: sp
        });
      }
    },

    /* ---------- 同步 ---------- */

    sync: function () {
      if (!this.g) return;
      var st = this.app.state;
      var g = this.g;

      // 大厅：整屏盖住牌桌，其余界面不用刷新
      if (this.refs.lobby) {
        this.refs.lobby.visible = st.phase === 'lobby';
        if (st.phase === 'lobby') return;
      }

      this.refs.round.text = '第 ' + Math.max(1, st.round) + ' 局';
      this.refs.badgeText.text = '打 ' + (st.level >= 14 ? 'A' : st.level);
      this.refs.teams.text = '我方 ' + lvlText(st.levels[0]) + '   ·   对方 ' + lvlText(st.levels[1]);
      this.refs.wild.text = (st.level <= 14 ? '♥ 红桃' + R.RANK_LABEL[st.level] + ' 逢人配' : '');

      for (var seat = 1; seat <= 3; seat++) {
        var t = this.tagRefs[seat];
        t.count.text = st.hands[seat].length + ' 张';
        t.name.text = GD.NAMES[seat] + (st.trustee && st.trustee[seat] ? ' (托管)' : '') + ' · ' + POS_NAME[seat];
        var isTurn = st.phase === 'playing' && st.turn === seat;
        t.ring.visible = isTurn;
        t.bubble.visible = !!(st.trick && st.passFlags[seat]);
        t.name.color = seat % 2 === 0 ? C.blue : C.rival;
      }

      if (st.trick) {
        this.refs.trickLabel.text = GD.NAMES[st.trick.player] + ' · ' + R.typeName(st.trick.combo);
      } else {
        this.refs.trickLabel.text = st.phase === 'playing' ? '自由出牌' : '';
      }

      if (st.phase === 'playing') {
        if (st.turn === 0) this.refs.status.text = '轮到你出牌';
        else this.refs.status.text = GD.NAMES[st.turn] + ' 思考中…';
        this.refs.status.color = st.turn === 0 ? C.goldSoft : 0xa8c6b9;
      } else {
        this.refs.status.text = '';
      }
      this.refs.humanInfo.text = '你 · ' + st.hands[0].length + ' 张';

      var myTurn = st.phase === 'playing' && st.turn === 0;
      // 托管按钮状态（自己）
      var myTrustee = !!(st.trustee && st.trustee[0]);
      this.refs.trusteeOnBtn.visible = myTrustee;
      this.refs.trusteeOffBtn.visible = !myTrustee;
      this.refs.humanInfo.text = '你' + (myTrustee ? '（托管）' : '') + ' · ' + st.hands[0].length + ' 张';
      var selectedCount = 0;
      for (var cid in st.selected) if (st.selected[cid]) selectedCount++;
      this.refs.selInfo.text = selectedCount ? ('已选 ' + selectedCount + ' 张') : '';
      this.layoutInfoPills(myTurn);
      this.setEnabled(this.refs.playBtn, myTurn);
      this.setEnabled(this.refs.hintBtn, myTurn);
      this.setEnabled(this.refs.passBtn, myTurn && !!st.trick);

      if (this.handSignature() !== this.handSig) { this.rebuildHand(); this.layoutActions(); }
      else this.syncHandSelection();
      if (this.trickSignature() !== this.trickSig) this.rebuildTrick();
    },

    setEnabled: function (sp, on) {
      sp.__enabled = on;
      sp.alpha = on ? 1 : 0.52;
    },

    // 联机模式下按服务端座位刷新玩家名
    updateNames: function (names) {
      if (!names || names.length !== 4) return;
      GD.NAMES = names.slice();
      for (var seat = 1; seat <= 3; seat++) {
        var t = this.tagRefs[seat];
        t.name.text = GD.NAMES[seat] + ' · ' + POS_NAME[seat];
        t.avatarText.text = GD.NAMES[seat].charAt(0);
      }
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
      // 当前行动者的头像光圈呼吸
      var st = this.app.state;
      if (st.phase === 'playing') {
        var pulse = 0.55 + 0.45 * Math.abs(Math.sin(g.time * 2.2));
        for (var seat = 1; seat <= 3; seat++) {
          var ring = this.tagRefs[seat].ring;
          if (ring.visible) ring.alpha = pulse;
        }
        if (st.turn === 0 && this.refs.playBtn.__enabled) {
          this.refs.playBtn.alpha = 0.96 + 0.04 * Math.abs(Math.sin(g.time * 2.2));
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
      var g = this.g, self = this, spec = this.overlaySpec;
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
      // 按钮按宽度自动换行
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
        gg.beginFill(0x08211c, 0.98).drawRoundRect(-pw / 2, -ph / 2, pw, ph, 18).endFill();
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
      var W = this.W, self = this;
      var text = String(msg || '');
      var tw = Math.min(Math.max(120, W - 80), Math.max(210, text.length * 15 + 36));
      var node = this.g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.3).drawRoundRect(-tw / 2 + 1, -13, tw, 38, 19).endFill();
        gg.beginFill(0x0b2a22, 0.95).drawRoundRect(-tw / 2, -16, tw, 38, 19).endFill();
        gg.lineStyle(1.2, C.gold, 0.55).drawRoundRect(-tw / 2, -16, tw, 38, 19);
        gg.lineStyle();
      }, this.g.ui);
      node.x = this.cx != null ? this.cx : W / 2;
      node.y = (this.padTop || 0) + 94;
      this.g.text(text, {
        x: 0, y: 3, size: 15, color: C.text, align: 'center', baseline: 'middle', layer: node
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

  function lvlText(v) {
    return v >= 14 ? 'A' : String(v);
  }

  GD.UI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
