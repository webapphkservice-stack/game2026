/* 赛马界面：下注大厅、赛道与奔跑动画、结果弹层，图片素材来自 umawalk */
(function (root) {
  'use strict';

  var SM = root.SM || (root.SM = {});

  var C = {
    bgTop: 0x14432e,
    bgBottom: 0x0a2318,
    skyTop: 0x8fd0ea,
    skyBottom: 0xd8eecf,
    gold: 0xd9b45f,
    goldSoft: 0xe8c06a,
    text: 0xeaf5ef,
    dim: 0xa8c8b4,
    panel: 0x0a1f16,
    laneA: 0x2e7d4f,
    laneB: 0x2a734a,
    laneLine: 0x7fc79c,
    trackEdge: 0x1e5c3a,
    red: 0xd9534f,
    face: 0xfbf7ec,
    ink: 0x22302c
  };

  // 号码牌颜色：与服务端 COLORS 一致（13 匹）
  var PALETTE = [
    0x3b6fd4, 0xd45a3b, 0x3bd46f, 0xd4a53b, 0x9b3bd4, 0x3bc4d4,
    0xd43b4d, 0xd43b8a, 0x8ad43b, 0x3bd4a5, 0x3b4dd4, 0xd4d33b, 0x8a5a2b
  ];

  var UI = {
    g: null,
    app: null,
    W: 0,
    H: 0,
    landscape: false,
    refs: {},
    rows: [],        // lobby 13 行
    horses: [],      // race 13 马 {group, imgSlot, frames, plate, num, rank}
    geo: null,       // 赛道几何
    overlayNodes: [],
    buttons: [],
    toastNode: null,
    toastUntil: 0,
    imagesReady: false,
    lastLeader: -1,
    mapMode: 'oval',
    mapBtn: null,

    init: function (g, app) {
      try { this.mapMode = root.localStorage.getItem('sm-map') === 'straight' ? 'straight' : 'oval'; } catch (e) {}
      var sz = this.realSize(g);
      this.g = g;
      this.app = app;
      this.W = sz.w;
      this.H = sz.h;
      this.landscape = this.W / this.H > 1.02;
      this.refs = {};
      this.rows = [];
      this.horses = [];
      this.overlayNodes = [];
      this.buttons = [];
      this.imagesReady = false;
      this.computeGeometry(); // 先定几何，build 时烘焙的图形才有尺寸

      this.buildBackground();
      this.buildTopBar();
      this.buildLobby();
      this.buildRace();
      this.buildToast();
      this.layout();
      this.sync();
      this.syncCoins();
      var self = this;
      this.loadImages().then(function () {
        self.imagesReady = true;
        self.layout();
      });
    },

    // 静态几何（横竖屏各一套；图形烘焙由 layout() 里 redrawXxx 按最新几何重绘）
    computeGeometry: function () {
      var W = this.W, H = this.H;
      var portrait = !this.landscape;
      this.rowW = portrait ? Math.min(W - 40, 680) : 470;
      if (portrait) {
        // lobby 行高/间距随屏高压缩（高屏 1440 行高 63 不变；矮屏平板/折叠屏 900~1000 也能放下）
        this.rowH = Math.max(40, Math.min(74, (H - 620) / 13));
        this.rowGap = H < 1000 ? 5 : 8;
      } else {
        // 横屏两列 7 行：行距随屏高收缩，矮屏（手机横屏 H≈590）不溢出
        this.rowGap = Math.max(48, Math.min(70, Math.floor((H - 170) / 7)));
        this.rowH = Math.max(44, Math.min(62, this.rowGap - 4));
      }
      // 泳道高：竖屏 max(44, min(84, (H-460)/13))，横屏自适应（28..62），保证 13 条泳道放得下
      var laneH = portrait ? Math.max(44, Math.min(84, (H - 460) / 13)) : Math.max(28, Math.min(62, (H - 330) / 13));
      var laneTop = Math.min(H - 13 * laneH - 40, portrait ? 400 : 250);
      var dx = (typeof this.cx === 'number' ? this.cx : W / 2) - W / 2;
      this.geo = {
        skyY: portrait ? 240 : 160, skyH: portrait ? 150 : 110,
        // 解说文字在泳道上方 110px，过矮屏幕时兜底不越过顶栏
        commentY: Math.max(88, laneTop - 110),
        laneTop: laneTop, laneH: laneH,
        startX: portrait ? W - 90 + dx : W - 80 + dx, endX: portrait ? 100 + dx : 110 + dx,
        horseW: laneH
      };
      var horseW = portrait ? Math.max(27, Math.min(43, W / 11)) : Math.max(25, Math.min(48, H / 15));
      // 竖屏赛道环带不能挤占内场：3 条道；宽屏可容纳 5 条道。
      var lanes = portrait ? 3 : 5;
      var top = Math.max((this.padTop || 0) + 92, portrait ? 168 : 122);
      var bottom = H - (this.padBottom || 0) - (portrait ? 28 : 26);
      var cy = (top + bottom) / 2;
      var halfW = (typeof this.usableW === 'number' ? this.usableW : W) / 2;
      // 马图以注册点为基准向左/右翻转，两侧都要预留完整马宽，避免冲出安全区。
      var maxRx = Math.max(70, halfW - (portrait ? 16 : 26) - horseW);
      var maxRy = Math.max(70, (bottom - top) / 2 - horseW);
      var gap = Math.max(20, Math.min(horseW * 0.86, maxRx / (lanes + 0.6), maxRy / (lanes * 0.72 + 0.8)));
      var outerR = lanes / 2 * gap;
      var rx = Math.max(42, maxRx - outerR);
      var ry = Math.max(42, maxRy - outerR * 0.72);
      this.oval = {
        cx: this.cx || W / 2, cy: cy, rx: rx, ry: ry,
        lanes: lanes, laneGap: gap, outerR: outerR,
        innerRx: Math.max(18, rx - outerR),
        innerRy: Math.max(18, ry - outerR * 0.72),
        horseW: horseW,
        startStep: Math.max(0.014, horseW * 1.18 / (Math.PI * 2 * Math.max(80, (rx + ry) / 2))),
        commentY: Math.max((this.padTop || 0) + 74, top - 70),
      };
    },

    toggleMap: function () {
      this.mapMode = this.mapMode === 'oval' ? 'straight' : 'oval';
      try { root.localStorage.setItem('sm-map', this.mapMode); } catch (e) {}
      this.mapBtn.label.text = this.mapMode === 'oval' ? '直线赛道' : '圆形赛道';
      this.applyMapVisibility();
      this.layout();
      this.resetRaceView();
      this.toast(this.mapMode === 'oval' ? '已切换为圆形赛道' : '已切换为直线赛道');
    },

    applyMapVisibility: function () {
      var oval = this.mapMode === 'oval';
      if (this.refs.lanes) this.refs.lanes.visible = !oval;
      if (this.refs.sky) this.refs.sky.visible = !oval;
      if (this.refs.standsSlot) this.refs.standsSlot.visible = !oval;
      if (this.refs.cloudSlot1) this.refs.cloudSlot1.visible = !oval;
      if (this.refs.cloudSlot2) this.refs.cloudSlot2.visible = !oval;
      if (this.refs.goalSlot) this.refs.goalSlot.visible = !oval;
      if (this.refs.gateSlot) this.refs.gateSlot.visible = !oval;
      if (this.refs.ovalLayer) this.refs.ovalLayer.visible = oval;
      for (var i = 0; i < this.horses.length; i++) {
        var h = this.horses[i];
        h.group.visible = !oval || this.app.state.phase !== 'lobby';
      }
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

      this.refs.title = g.text('赛马', { x: 34, y: 22, size: 24, color: C.gold, bold: true });
      this.refs.coinsBadge = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.22).drawRoundRect(-70, -15, 140, 30, 15).endFill();
        gg.lineStyle(1.3, C.gold, 0.85).drawRoundRect(-70, -15, 140, 30, 15);
        gg.lineStyle();
      }, g.ui);
      this.refs.coinsText = g.text('💰 --', {
        x: 0, y: 0, size: 15, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: this.refs.coinsBadge
      });
      this.mapBtn = this.makeButton('直线赛道', 108, 36, {
        fill: 0x173d32, stroke: 0x4d8064, color: C.goldSoft, size: 14,
        onTap: function () { self.toggleMap(); }
      });
      this.refs.lobbyBtn = this.makeButton('大厅', 82, 36, {
        fill: 0x123a2c, stroke: 0x2f6a4d, color: C.text, size: 15,
        onTap: function () { self.app.exit(); }
      });
    },

    buildLobby: function () {
      var g = this.g, self = this;
      this.refs.lobbyLayer = g.sprite(function () {}, g.ui);

      this.refs.sub = g.text('选一匹马下注 · 冠军按赔率派奖', {
        x: 0, y: 0, size: 15, color: C.dim, align: 'center', layer: this.refs.lobbyLayer
      });

      for (var i = 0; i < 13; i++) {
        (function (idx) {
          var row = g.sprite(function () {}, self.refs.lobbyLayer); // 图形由 redrawRow 按最新几何重绘
          row.touchChildren = false;
          g.onTap(row, function () { self.onRowTap(idx + 1); });

          var num = g.text(String(idx + 1), {
            x: -self.rowW / 2 + 44, y: 0, size: 20, color: 0xffffff,
            align: 'center', baseline: 'middle', bold: true, layer: row
          });
          var horseImgSlot = g.sprite(function () {}, row); // 马图占位（loadImages 后填充）
          horseImgSlot.x = -self.rowW / 2 + 118;
          horseImgSlot.y = 0;
          var name = g.text('--', {
            x: -self.rowW / 2 + 175, y: 0, size: 20, color: C.text, align: 'left', baseline: 'middle', bold: true, layer: row
          });
          var odds = g.text('赔率 --', {
            x: 90, y: 0, size: 17, color: C.goldSoft, align: 'left', baseline: 'middle', layer: row
          });
          var selBox = g.sprite(function () {}, row); // 图形由 redrawRow 重绘；挂在行卡下，跟随行移动
          selBox.visible = false;

          self.rows.push({
            row: row, num: num, slot: horseImgSlot, name: name, odds: odds, selBox: selBox
          });
        })(i);
      }

      this.refs.amountLabel = g.text('注额', {
        x: 0, y: 0, size: 15, color: C.dim, align: 'center', layer: this.refs.lobbyLayer
      });
      this.refs.amountBtns = [];
      var AMOUNTS = [10, 25, 50, 100];
      for (var a = 0; a < AMOUNTS.length; a++) {
        (function (n) {
          var btn = self.makeButton(String(n), 118, 52, {
            fill: 0x123a2c, stroke: 0x2f6a4d, color: C.text, size: 17,
            onTap: function () { self.app.state.amount = n; self.syncAmounts(); }
          }, self.refs.lobbyLayer);
          btn.__amount = n;
          self.refs.amountBtns.push(btn);
        })(AMOUNTS[a]);
      }

      this.refs.betBtn = this.makeButton('选择一匹马', 320, 62, {
        fill: 0xd9b45f, color: 0x241a08, size: 19, bold: true,
        onTap: function () { self.confirmBet(); }
      }, this.refs.lobbyLayer);
    },

    buildRace: function () {
      var g = this.g;
      this.refs.raceLayer = g.sprite(function () {}, g.ui);

      // 天空：从屏幕顶部一直铺到赛道上沿（fullbleed，不留顶部空档）；图形由 redrawSky 重绘
      this.refs.sky = g.sprite(function () {}, this.refs.raceLayer);

      this.refs.standsSlot = g.sprite(function () {}, this.refs.raceLayer);
      this.refs.cloudSlot1 = g.sprite(function () {}, this.refs.raceLayer);
      this.refs.cloudSlot2 = g.sprite(function () {}, this.refs.raceLayer);
      this.refs.goalSlot = g.sprite(function () {}, this.refs.raceLayer);
      this.refs.gateSlot = g.sprite(function () {}, this.refs.raceLayer);

      // 直线泳道与圆形跑道分开重绘，切换时互不影响。
      this.refs.lanes = g.sprite(function () {}, this.refs.raceLayer);
      this.refs.ovalLayer = g.sprite(function () {}, this.refs.raceLayer);
      this.refs.ovalTitle = g.text('圆形赛道', {
        x: 0, y: 0, size: 26, color: C.goldSoft, align: 'center', baseline: 'middle', bold: true, layer: this.refs.ovalLayer
      });
      this.refs.ovalSub = g.text('13 匹骏马 · 一圈定胜负', {
        x: 0, y: 0, size: 12, color: C.dim, align: 'center', baseline: 'middle', layer: this.refs.ovalLayer
      });

      this.refs.comment = g.text('等待开赛…', {
        x: 0, y: 0, size: 19, color: C.goldSoft, align: 'center', bold: true, layer: this.refs.raceLayer
      });

      // 13 匹马（组：图 + 号码牌 + 名次牌）；第 i 泳道固定出赛 skin=i+1，帧图静态绑定
      for (var i = 0; i < 13; i++) {
        var group = g.sprite(function () {}, this.refs.raceLayer);
        var imgSlot = g.sprite(function () {}, group); // 马图槽（12 帧图由 loadImages 填充）
        imgSlot.y = 0;
        var frames = [];
        for (var f = 0; f < 12; f++) frames.push(null); // 帧占位，loadImages 后填充
        var plate = g.sprite(function () {}, group); // 号码牌图形由 redrawPlate 重绘
        plate.y = -this.geo.horseW * 0.55;
        var num = g.text(String(i + 1), {
          x: 0, y: plate.y, size: 15, color: 0xffffff, align: 'center', baseline: 'middle', bold: true, layer: group
        });
        var rank = g.text('', {
          x: 0, y: -this.geo.horseW * 0.55 - 26, size: 22, color: C.gold, align: 'center', baseline: 'middle', bold: true, layer: group
        });
        this.horses.push({ group: group, imgSlot: imgSlot, frames: frames, plate: plate, num: num, rank: rank, arrived: false, ft: 0, curFrame: -1 });
      }
    },

    buildToast: function () {
      this.toastNode = this.g.text('', {
        x: 0, y: 0, size: 15, color: 0xffffff, align: 'center', layer: this.g.ui
      });
      this.toastNode.visible = false;
    },

    /* ---------- 烘焙图形重绘（旋转/尺寸变化时由 layout 调用） ---------- */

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
      var W = this.W;
      gg.clear();
      gg.beginFill(0x000000, 0.28).drawRoundRect(12, 15, W - 24, 54, 14).endFill();
      gg.beginFill(0x08201a, 0.85).drawRoundRect(12, 12, W - 24, 54, 14).endFill();
      gg.lineStyle(1.2, 0x2f6a4d, 0.9).drawRoundRect(12, 12, W - 24, 54, 14);
      gg.lineStyle();
    },

    redrawRow: function (i) {
      var r = this.rows[i];
      var w = this.rowW, h = this.rowH;
      var gg = r.row.graphics;
      gg.clear();
      gg.beginFill(0x0a2018, 0.85).drawRoundRect(-w / 2, -h / 2, w, h, 14).endFill();
      gg.lineStyle(1.2, 0x2f6a4d, 0.8).drawRoundRect(-w / 2, -h / 2, w, h, 14);
      gg.lineStyle();
      // 号码色块（半径随行高收缩，避免小行溢出）
      gg.beginFill(PALETTE[i], 1).drawCircle(-w / 2 + 44, 0, Math.min(30, h * 0.42)).endFill();
      var sg = r.selBox.graphics;
      sg.clear();
      sg.lineStyle(3, C.gold, 0.95).drawRoundRect(-w / 2, -h / 2, w, h, 14);
      sg.lineStyle();
    },

    redrawSky: function () {
      var gg = this.refs.sky.graphics;
      var W = this.W, y0 = this.geo.laneTop;
      gg.clear();
      gg.beginLinearGradientFill(0, 0, 0, y0, [
        { offset: 0, color: C.skyTop },
        { offset: 1, color: C.skyBottom }
      ]).drawRect(0, 0, W, y0).endFill();
    },

    redrawLanes: function () {
      var geo = this.geo;
      var gg = this.refs.lanes.graphics;
      gg.clear();
      var w = geo.startX - geo.endX; // 终点在左，宽度为正
      for (var i = 0; i < 13; i++) {
        var y = geo.laneTop + i * geo.laneH;
        gg.beginFill(i % 2 === 0 ? C.laneA : C.laneB, 1)
          .drawRect(geo.endX - 60, y, w + 90, geo.laneH).endFill();
      }
      gg.beginFill(C.trackEdge, 1).drawRect(geo.endX - 60, geo.laneTop - 8, w + 90, 8).endFill();
      gg.beginFill(C.trackEdge, 1).drawRect(geo.endX - 60, geo.laneTop + 13 * geo.laneH, w + 90, 8).endFill();
      // 终点格纹线（左端）
      var cell = 14;
      var totalH = 13 * geo.laneH;
      var rows = Math.ceil(totalH / cell);
      for (var r = 0; r < rows; r++) {
        for (var col = 0; col < 2; col++) {
          if ((r + col) % 2 === 0) {
            var hh2 = Math.min(cell, totalH - r * cell);
            if (hh2 <= 0) continue;
            gg.beginFill(0xffffff, 0.9)
              .drawRect(geo.endX + col * cell, geo.laneTop + r * cell, cell, hh2)
              .endFill();
          }
        }
      }
    },

    ovalPoint: function (progress, lane) {
      var o = this.oval;
      var lanes = o.lanes || 5;
      var laneGap = o.laneGap || Math.min(o.rx, o.ry) * 0.075;
      var offset = (lane - (lanes - 1) / 2) * laneGap;
      var rx = o.rx + offset;
      var ry = o.ry + offset * 0.72;
      // 从顶部终点附近出发，沿椭圆逆时针前进；不同道次错开起跑角度。
      var angle = -Math.PI / 2 + progress * Math.PI * 2;
      return {
        x: o.cx + Math.cos(angle) * rx,
        y: o.cy + Math.sin(angle) * ry,
        angle: angle,
        tangent: Math.atan2(Math.cos(angle) * ry, -Math.sin(angle) * rx),
      };
    },

    redrawOval: function () {
      if (!this.refs.ovalLayer) return;
      var gg = this.refs.ovalLayer.graphics;
      var o = this.oval;
      gg.clear();
      // 草地背景与内场。
      gg.beginFill(0x174f35, 0.55).drawRoundRect(12, 78, this.W - 24, this.H - 102, 24).endFill();
      var outerRx = o.rx + o.outerR;
      var outerRy = o.ry + o.outerR * 0.72;
      gg.beginFill(0x2c7548, 1).drawEllipse(o.cx - outerRx - 14, o.cy - outerRy - 12, (outerRx + 14) * 2, (outerRy + 12) * 2).endFill();
      gg.beginFill(0x1d5c3a, 1).drawEllipse(o.cx - outerRx - 5, o.cy - outerRy - 5, (outerRx + 5) * 2, (outerRy + 5) * 2).endFill();
      gg.beginFill(0x397e4e, 1).drawEllipse(o.cx - o.rx, o.cy - o.ry, o.rx * 2, o.ry * 2).endFill();
      gg.beginFill(0x245f3d, 1).drawEllipse(o.cx - o.innerRx, o.cy - o.innerRy, o.innerRx * 2, o.innerRy * 2).endFill();
      gg.lineStyle(2, 0x8bc99b, 0.55).drawEllipse(o.cx - o.innerRx, o.cy - o.innerRy, o.innerRx * 2, o.innerRy * 2);
      gg.lineStyle();

      // 分道线数量随横竖屏变化，间距与马身宽度匹配。
      var lanes = o.lanes, gap = o.laneGap;
      for (var i = 0; i <= lanes; i++) {
        var off = (i - lanes / 2) * gap;
        gg.lineStyle(i === 0 || i === lanes ? 4 : 1.5, i === 0 || i === lanes ? 0xd7b568 : 0x9bd3a6, i === 0 || i === lanes ? 0.9 : 0.55)
          .drawEllipse(o.cx - o.rx - off, o.cy - o.ry - off * 0.72, (o.rx + off) * 2, (o.ry + off * 0.72) * 2);
        gg.lineStyle();
      }

      // 终点格纹与拱门，位于椭圆顶部。
      var finish = this.ovalPoint(0, (lanes - 1) / 2);
      var cell = 10;
      for (var r = 0; r < 2; r++) {
        for (var c = 0; c < 5; c++) {
          if ((r + c) % 2 === 0) gg.beginFill(0xffffff, 0.9).drawRect(finish.x - 25 + c * cell, finish.y - 34 + r * cell, cell, cell).endFill();
        }
      }
      gg.lineStyle(5, C.gold, 0.95);
      gg.moveTo(finish.x - 40, finish.y - 18);
      gg.lineTo(finish.x - 40, finish.y - 62);
      gg.lineTo(finish.x + 40, finish.y - 62);
      gg.lineTo(finish.x + 40, finish.y - 18);
      gg.lineStyle();
      gg.beginFill(0x123826, 0.95).drawRoundRect(finish.x - 46, finish.y - 76, 92, 25, 7).endFill();
      gg.lineStyle(1.5, C.gold, 0.8).drawRoundRect(finish.x - 46, finish.y - 76, 92, 25, 7);
      gg.lineStyle();

      // 内场装饰：中心徽记、树丛和沙地区。
      var fieldR = Math.min(o.innerRx, o.innerRy);
      gg.beginFill(C.gold, 0.16).drawCircle(o.cx, o.cy, fieldR * 0.24).endFill();
      gg.lineStyle(2, C.gold, 0.45).drawCircle(o.cx, o.cy, fieldR * 0.24);
      gg.lineStyle();
      for (var t = 0; t < 6; t++) {
        var a = t / 6 * Math.PI * 2;
        var tx = o.cx + Math.cos(a) * o.innerRx * 0.58;
        var ty = o.cy + Math.sin(a) * o.innerRy * 0.52;
        gg.beginFill(0x174a31, 1).drawCircle(tx + 3, ty + 4, 13).endFill();
        gg.beginFill(0x3f8b58, 1).drawCircle(tx, ty, 12).endFill();
        gg.beginFill(0x63a76b, 0.8).drawCircle(tx - 3, ty - 4, 6).endFill();
      }
      if (this.refs.ovalTitle) {
        this.refs.ovalTitle.x = o.cx;
        this.refs.ovalTitle.y = o.cy - 18;
        this.refs.ovalTitle.size = Math.max(18, Math.min(30, this.W / 34));
        this.refs.ovalSub.x = o.cx;
        this.refs.ovalSub.y = o.cy + 16;
        this.refs.ovalSub.size = Math.max(10, Math.min(14, this.W / 80));
      }
    },

    redrawPlate: function (i) {
      var h = this.horses[i];
      var horseW = this.mapMode === 'oval' ? this.oval.horseW : this.geo.horseW;
      var pr = Math.max(11, Math.round(horseW * 0.16)); // 半径随当前赛道的马宽缩放
      var gg = h.plate.graphics;
      gg.clear();
      gg.beginFill(0x000000, 0.35).drawCircle(0, 2, pr + 2).endFill();
      gg.beginFill(PALETTE[i], 1).drawCircle(0, 0, pr).endFill();
    },

    // 异步加载图片素材（umawalk 资源）：大厅行图/结果立绘优先并行载完即显示大厅，
    // 156 张赛道帧图后台并行续载（不阻塞大厅出现）
    loadImages: async function () {
      var g = this.g, self = this;
      try {
        var mk = function (slot, url, width, dy) {
          return g.image(url, { x: 0, y: dy || 0, width: width, layer: slot });
        };
        // 第一批：场景装饰 + 大厅行图 + 结果立绘（并行，~30 张）
        var first = [
          mk(this.refs.standsSlot, 'assets/course/stands.webp', Math.min(560, this.W * 0.4), 0),
          mk(this.refs.cloudSlot1, 'assets/course/cloud.webp', 150, 0),
          mk(this.refs.cloudSlot2, 'assets/course/cloud.webp', 110, 0),
          mk(this.refs.goalSlot, 'assets/course/goal.webp', 72, 0),
          mk(this.refs.gateSlot, 'assets/course/gate.webp', 88, 0)
        ];
        // lobby 每行静态马图 c(i+1)/f00：按高度约束（部分马如 1/8 号画幅撑满，按宽缩放会纵向溢出行卡遮挡文字）
        for (var r = 0; r < 13; r++) {
          (function (row, hgt) {
            first.push(g.image('assets/horses/c' + (r + 1) + '/f00.webp', {
              x: 0, y: 0, height: hgt, layer: row.slot
            }).then(function (fp) {
              row.img = fp;   // 记录句柄与基准高，layout 时随行高缩放
              row.imgH = hgt;
            }));
          })(this.rows[r], Math.max(40, this.rowH - 8));
        }
        // 结果弹层用的前三名立绘：13 张常驻隐藏（showResult 时显示并置顶，避免异步挂图被释放）
        this.finisherImgs = [];
        for (var s = 1; s <= 13; s++) {
          first.push(g.image('assets/horses/c' + s + '/f00.webp', { x: -9999, y: -9999, width: 92, layer: g.ui }).then(function (fp) {
            fp.visible = false;
            self.finisherImgs.push(fp);
          }));
        }
        await Promise.all(first);

        this.layout();
        this.sync();
      } catch (e) {
        // 素材缺失时仅用矢量呈现
      }

      // 第二批：赛道 156 帧动画后台并行续载（不阻塞大厅，帧到位前泳道只有号码牌）
      var jobs = [];
      for (var i = 0; i < 13; i++) {
        (function (horse, ci) {
          var hw = Math.round(self.geo.horseW);
          horse.imgW = hw; // 记录帧图烘焙宽度，layout 时按新泳道高缩放
          var frames = horse.frames;
          for (var f = 0; f < 12; f++) {
            (function (fi) {
              jobs.push(g.image('assets/horses/c' + ci + '/f' + (fi < 10 ? '0' : '') + fi + '.webp', {
                x: 0, y: 0, width: hw, layer: horse.imgSlot
              }).then(function (sp) {
                sp.visible = false;
                frames[fi] = sp;
              }));
            })(f);
          }
        })(this.horses[i], i + 1);
      }
      Promise.all(jobs).then(function () { self.raceFramesReady = true; });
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

    // pointer 使用 ui 层逻辑坐标；不要重复累计引擎自动添加的安全区位移。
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

    // 统一处理悬停、按下和禁用态，不改变各游戏原有点击校验。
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

    /* ---------- 交互 ---------- */

    onRowTap: function (horseId) {
      var s = this.app.state;
      if (s.phase !== 'lobby') return;
      s.pick = horseId;
      this.syncRows();
      this.syncBetBtn();
    },

    confirmBet: function () {
      var s = this.app.state;
      if (s.phase !== 'lobby' || !s.pick) return;
      this.app.placeBet(s.pick, s.amount);
    },

    /* ---------- 同步 ---------- */

    sync: function () {
      var s = this.app.state;
      this.refs.lobbyLayer.visible = s.phase === 'lobby';
      this.refs.raceLayer.visible = s.phase === 'racing' || s.phase === 'result';
      if (s.phase === 'lobby') {
        this.syncRows();
        this.syncAmounts();
        this.syncBetBtn();
      }
      if (s.phase === 'racing') this.resetRaceView();
      this.layout();
    },

    syncRows: function () {
      var s = this.app.state;
      var race = s.race;
      for (var i = 0; i < 13; i++) {
        var h = race ? race.horses[i] : null;
        var r = this.rows[i];
        r.name.text = h ? h.name : '--';
        r.odds.text = h ? ('赔率 ' + h.odds.toFixed(1)) : '赔率 --';
        r.selBox.visible = s.pick === i + 1;
      }
    },

    syncAmounts: function () {
      var amount = this.app.state.amount;
      for (var i = 0; i < this.refs.amountBtns.length; i++) {
        var btn = this.refs.amountBtns[i];
        var on = btn.__amount === amount;
        btn.label.color = on ? 0xffe1a0 : C.text;
        btn.label.size = on ? 19 : 17;
        btn.label.text = on ? (btn.__amount + ' ✓') : String(btn.__amount);
      }
      this.syncBetBtn();
    },

    syncBetBtn: function () {
      var s = this.app.state;
      var btn = this.refs.betBtn;
      var horse = s.race && s.pick ? s.race.horses[s.pick - 1] : null;
      btn.__enabled = !!horse && s.phase === 'lobby';
      if (horse) {
        btn.label.text = '下注 ' + s.amount + ' 金币 → ' + horse.name;
        btn.label.color = 0x241a08;
      } else {
        btn.label.text = '选择一匹马';
        btn.label.color = 0x776a4a;
      }
    },

    syncCoins: function () {
      var coins = this.app.state.coins;
      this.refs.coinsText.text = '金币 ' + (coins === null ? '--' : String(coins));
    },

    placeOvalHorse: function (horse, index, progress, seed) {
      // 13 匹马依次分配到各条赛道；同道马在起跑前后错开，避免叠成一团。
      var o = this.oval;
      var lane = index % o.lanes;
      var row = Math.floor(index / o.lanes);
      var delay = row * o.startStep;
      var wave = progress > 0 && progress < 1 ? Math.sin(progress * 10 + (seed || index)) * 0.0025 : 0;
      // progress=0 时后排位于起点后方；到达终点后停住，不继续绕圈。
      var p = Math.min(1, -delay + progress * (1 + delay) + wave);
      var pt = this.ovalPoint(p, lane);
      horse.group.x = pt.x;
      horse.group.y = pt.y;
      horse.group.rotation = progress >= 1 ? 0 : Math.sin(progress * 18 + index) * 1.8;
      if (horse.imgSlot) {
        // angle 增加时，顶部向右、右侧向下、底部向左；素材马头朝右。
        var facing = -Math.sin(pt.angle) >= 0 ? 1 : -1;
        horse.imgSlot.__facing = facing;
        var sc = this.oval.horseW / (horse.imgW || this.oval.horseW);
        horse.imgSlot.scaleX = facing * sc;
        horse.imgSlot.scaleY = sc;
      }
    },

    resetRaceView: function () {
      this.lastLeader = -1;
      for (var i = 0; i < 13; i++) {
        var h = this.horses[i];
        h.arrived = false;
        h.rank.text = '';
        h.ft = 0;
        h.curFrame = -1;
        // 隐藏全部帧，首帧由 update() 显示
        for (var f = 0; f < h.frames.length; f++) {
          if (h.frames[f]) h.frames[f].visible = false;
        }
        var geo = this.geo;
        if (this.mapMode === 'oval') this.placeOvalHorse(h, i, 0, i);
        else {
          h.group.x = geo.startX;
          h.group.y = geo.laneTop + i * geo.laneH + geo.laneH / 2;
        }
      }
      this.refs.comment.text = this.mapMode === 'oval' ? '圆形赛道 · 各就各位…' : '各就各位…';
    },

    /* ---------- 布局 ---------- */

    layout: function () {
      // 每次重读屏幕尺寸（旋转/视口变化由引擎 arrange() 触发），与掼蛋同款自适应模式
      var sz = this.realSize(this.g);
      this.W = sz.w;
      this.H = sz.h;
      this.landscape = this.W / this.H > 1.02;
      var W = this.W, H = this.H;
      var portrait = !this.landscape;
      var sf = this.g.safe || { x: 0, y: 0, width: W, height: H };
      // 引擎按安全区原点平移画面：安全区 x 可能为负（横屏/刘海机），布局以安全区矩形为准
      var padL = Math.max(0, sf.x), padT = Math.max(0, sf.y);
      var padR = W - sf.x - sf.width;
      var padB = H - sf.y - sf.height;
      this.padTop = padT;
      this.padBottom = padB;
      this.usableW = W - padL - padR;
      this.cx = padL + this.usableW / 2;
      this.computeGeometry();

      // 重绘随尺寸变化的烘焙图形
      this.redrawBg();
      this.redrawBar();
      for (var rw = 0; rw < 13; rw++) this.redrawRow(rw);
      this.redrawSky();
      this.redrawLanes();
      this.redrawOval();
      for (var rp = 0; rp < 13; rp++) this.redrawPlate(rp);

      // 顶栏
      this.refs.title.x = padL + 34;
      this.refs.title.y = padT + 22;
      this.refs.lobbyBtn.x = W - padR - 68;
      this.refs.lobbyBtn.y = padT + 39;
      this.mapBtn.x = this.refs.lobbyBtn.x - 108;
      this.mapBtn.y = padT + 39;
      this.refs.coinsBadge.x = this.mapBtn.x - 128;
      this.refs.coinsBadge.y = padT + 39;

      // lobby 行内静态马图随行高缩放
      for (var ri = 0; ri < 13; ri++) {
        var rimg = this.rows[ri];
        if (rimg.img && rimg.imgH) rimg.img.scaleY = Math.max(40, this.rowH - 8) / rimg.imgH;
      }

      // lobby 布局（竖屏内容块整体垂直居中；13 行 + 金额区 + 下注按钮；矮屏自动压缩偏移）
      if (portrait) {
        var rowsSpan = 13 * (this.rowH + this.rowGap) - this.rowGap;
        var blockH = rowsSpan + 50 + 24 + 30 + 52 + 12 + 62;
        var top = Math.max(100, Math.min(200, (H - blockH) / 2 + 30));
        this.refs.sub.x = this.cx;
        this.refs.sub.y = top;
        var y0 = top + 50;
        for (var i = 0; i < 13; i++) {
          var r = this.rows[i];
          r.row.x = this.cx - 10;
          r.row.y = y0 + i * (this.rowH + this.rowGap);
          r.slot.x = -this.rowW / 2 + 118;
          r.name.x = -this.rowW / 2 + 178;
          r.odds.x = 100;
        }
        var aY = y0 + rowsSpan + 12;
        this.refs.amountLabel.x = this.cx;
        this.refs.amountLabel.y = aY;
        var n = this.refs.amountBtns.length;
        for (var a = 0; a < n; a++) {
          this.refs.amountBtns[a].x = this.cx + (a - (n - 1) / 2) * 134;
          this.refs.amountBtns[a].y = aY + 46;
        }
        this.refs.betBtn.x = this.cx;
        this.refs.betBtn.y = Math.min(aY + 108, H - padB - 42);
      } else {
        this.refs.sub.x = W / 2;
        this.refs.sub.y = 68; // 首行卡顶 = 86，说明文字在其上方避免压卡
        // 两列：左 7 行右 6 行；行距随屏高收缩（矮屏 H≈590 也不溢出）
        var gap = this.rowGap;
        var ly0 = 86 + this.rowH / 2;
        var colX = [this.cx - 250, this.cx + 250];
        for (var j = 0; j < 13; j++) {
          var rr = this.rows[j];
          var col = j < 7 ? 0 : 1;
          var rowIdx = j < 7 ? j : j - 7;
          rr.row.x = colX[col];
          rr.row.y = ly0 + rowIdx * gap;
          rr.slot.x = -this.rowW / 2 + 118;
          rr.name.x = -this.rowW / 2 + 168;
          rr.odds.x = 92;
        }
        // 底部一行：注额标签 + 4 个金额按钮 + 下注按钮，互不重叠
        var aY2 = Math.min(ly0 + 6 * gap + this.rowH / 2 + 8 + 42, H - padB - 32);
        this.refs.amountLabel.x = this.cx - 450;
        this.refs.amountLabel.y = aY2;
        for (var b = 0; b < this.refs.amountBtns.length; b++) {
          this.refs.amountBtns[b].x = this.cx - 310 + b * 130;
          this.refs.amountBtns[b].y = aY2;
        }
        this.refs.betBtn.x = this.cx + 330;
        this.refs.betBtn.y = aY2;
      }

      // race 布局
      var geo = this.geo;
      this.refs.sky.y = 0;
      this.refs.comment.x = this.cx;
      this.refs.comment.y = this.mapMode === 'oval' ? this.oval.commentY : geo.commentY;
      this.refs.standsSlot.x = W - 150;
      this.refs.standsSlot.y = geo.skyY - 10;
      this.refs.cloudSlot1.x = W * 0.22;
      this.refs.cloudSlot1.y = geo.skyY - 46;
      this.refs.cloudSlot2.x = W * 0.55;
      this.refs.cloudSlot2.y = geo.skyY - 66;
      this.refs.goalSlot.x = geo.endX + 26;
      this.refs.goalSlot.y = Math.max(74, geo.laneTop - 40);
      this.refs.gateSlot.x = geo.startX + 20;
      this.refs.gateSlot.y = Math.max(74, geo.laneTop - 40);

      var horseW = this.mapMode === 'oval' ? this.oval.horseW : geo.horseW;
      for (var k = 0; k < 13; k++) {
        var hh = this.horses[k];
        hh.plate.y = -horseW * 0.55;
        hh.num.y = -horseW * 0.55;
        hh.num.size = Math.max(11, Math.min(15, horseW * 0.30));
        hh.rank.y = -horseW * 0.55 - 22;
        hh.rank.size = Math.max(14, Math.min(22, horseW * 0.40));
        // 赛道帧图按加载时的马宽烘焙，旋转后按新泳道高缩放
        if (hh.imgW) {
          var sc = horseW / hh.imgW;
          hh.imgSlot.scaleX = hh.imgSlot.__facing < 0 ? -sc : sc;
          hh.imgSlot.scaleY = sc;
        }
        if (this.app.state.phase !== 'racing') {
          if (this.mapMode === 'oval') this.placeOvalHorse(hh, k, 0, 0);
          else {
            hh.group.x = geo.startX;
            hh.group.y = geo.laneTop + k * geo.laneH + geo.laneH / 2;
          }
        }
      }
      this.applyMapVisibility();

      this.refs.bg.x = 0;
      this.refs.bg.y = 0;
      this.layoutOverlay();
    },

    /* ---------- 每帧 ---------- */

    update: function (dt) {
      this.updateButtons();
      var s = this.app.state;
      if ((s.phase === 'racing') && s.anim && this.geo) {
        var geo = this.geo;
        var leader = -1, bestP = -1;
        var arriveCount = 0;
        for (var i = 0; i < 13; i++) {
          var ah = s.anim.horses[i]; // anim.horses[i] 与赛道第 i 行一一对应（按 id 查）
          var horse = this.horses[ah.id - 1];
          var p = this.app.pace(s.anim.t, ah.ft, ah.seed);
          if (this.mapMode === 'oval') {
            this.placeOvalHorse(horse, ah.id - 1, p, ah.seed);
          } else {
            horse.group.x = geo.startX - p * (geo.startX - geo.endX);
            horse.group.y = geo.laneTop + (ah.id - 1) * geo.laneH + geo.laneH / 2;
            horse.group.rotation = Math.sin(s.anim.t * 9 + ah.seed) * 2.5;
          }
          // 帧图静态挂各马 imgSlot（随 group 移动/旋转）：12 帧奔跑循环，12fps（horse.ft 累加 dt）
          var frames = horse.frames;
          if (frames && frames.length) {
            horse.ft += dt;
            var idx = Math.floor(horse.ft * 12) % 12;
            if (idx !== horse.curFrame) {
              // 先隐藏上一帧，再显示新帧
              if (horse.curFrame >= 0 && frames[horse.curFrame]) frames[horse.curFrame].visible = false;
              if (frames[idx]) frames[idx].visible = true;
              horse.curFrame = idx;
            }
          }
          if (p > bestP) { bestP = p; leader = ah.id; }
          if (p >= 1 && !horse.arrived) {
            horse.arrived = true;
            arriveCount++;
            var place = s.result.ranking.indexOf(ah.id) + 1;
            var marks = ['冠军', '亚军', '季军'];
            horse.rank.text = place <= 3 ? marks[place - 1] : '第' + place + '名';
          } else if (horse.arrived) {
            arriveCount++;
          }
        }
        if (s.anim.t > 0.8 && leader > 0 && leader !== this.lastLeader) {
          this.lastLeader = leader;
          var race = s.race;
          var hname = race ? race.horses[leader - 1].name : '';
          this.refs.comment.text = hname + ' 领先！';
        }
      }
      if (this.toastNode && this.toastNode.visible && Date.now() > this.toastUntil) {
        this.toastNode.visible = false;
      }
    },

    /* ---------- 弹层与提示 ---------- */

    showResult: function (result) {
      var g = this.g, self = this;
      this.clearOverlay();
      var s = this.app.state;
      var race = s.race;
      var W = this.W, H = this.H;
      var pw = Math.min(620, W - 60), ph = 430;
      var panel = g.sprite(function (gg) {
        gg.beginFill(0x000000, 0.5).drawRect(-W, -H, W * 2, H * 2).endFill();
        gg.beginFill(0x081d14, 0.97).drawRoundRect(-pw / 2, -ph / 2, pw, ph, 20).endFill();
        gg.lineStyle(2, C.gold, 0.8).drawRoundRect(-pw / 2, -ph / 2, pw, ph, 20);
        gg.lineStyle();
      }, g.ui);
      var nodes = [panel];

      var name = function (id) {
        return race && race.horses[id - 1] ? race.horses[id - 1].name : ('#' + id);
      };
      var win = result.payout > 0;

      var title = g.text('比赛结束', { x: 0, y: -ph / 2 + 44, size: 26, color: C.gold, align: 'center', bold: true, layer: panel });
      // 前三名马图（常驻预载 sprite，显示在面板上方并置顶）
      var offsets = [-150, 0, 150];
      var widths = [92, 116, 92];
      var labels = ['亚军', '冠军', '季军'];
      var labColors = [C.dim, 0xffe1a0, C.dim];
      if (this.finisherImgs) {
        for (var f = 0; f < 3; f++) {
          var rank = result.ranking[f];
          var img = this.finisherImgs[rank - 1];
          if (!img) continue;
          img.x = W / 2 + offsets[f];
          img.y = H / 2 - 86;
          img.scaleX = widths[f] / 92;
          img.scaleY = img.scaleX;
          img.visible = true;
          try { g.toFront(img); } catch (e) {}
        }
      }
      // 名次标签（panel 相对，与马图 x 对齐）
      for (var m = 0; m < 3; m++) {
        nodes.push(g.text(labels[m] + '·' + name(result.ranking[m]), {
          x: offsets[m], y: -22, size: m === 1 ? 17 : 15, color: labColors[m],
          align: 'center', baseline: 'middle', bold: m === 1, layer: panel
        }));
      }
      var mine = g.text(
        win ? ('你押的 ' + result.horseName + ' 夺冠！' + result.payout + ' 金币落袋（+' + result.delta + '）')
            : ('你押的 ' + result.horseName + ' 未能夺冠，-' + result.bet + ' 金币'),
        { x: 0, y: 40, size: 20, color: win ? 0x7ee08a : 0xd9a0a0, align: 'center', bold: true, layer: panel }
      );
      var again = this.makeButton('再来一场', 240, 56, {
        fill: 0xd9b45f, color: 0x241a08, size: 18, bold: true,
        onTap: function () { self.app.nextRace(); }
      }, panel);
      again.y = ph / 2 - 62;
      nodes.push(title, mine, again);
      this.overlayNodes = nodes;
      panel.x = W / 2;
      panel.y = H / 2;
    },

    layoutOverlay: function () {
      // overlay 以屏幕中心定位即可（panel 建于 g.ui，坐标为屏幕坐标）
      if (this.overlayNodes.length && this.overlayNodes[0]) {
        this.overlayNodes[0].x = this.W / 2;
        this.overlayNodes[0].y = this.H / 2;
      }
    },

    clearOverlay: function () {
      for (var i = 0; i < this.overlayNodes.length; i++) {
        try { this.g.remove(this.overlayNodes[i]); } catch (e) {}
      }
      this.overlayNodes = [];
      // 隐藏结果弹层的前三名立绘
      if (this.finisherImgs) {
        for (var f = 0; f < this.finisherImgs.length; f++) this.finisherImgs[f].visible = false;
      }
    },

    toast: function (msg) {
      if (!this.toastNode) return;
      this.toastNode.text = msg;
      this.toastNode.visible = true;
      this.toastNode.x = this.cx != null ? this.cx : this.W / 2;
      this.toastNode.y = this.H - 90 - (this.padBottom || 0);
      this.toastUntil = Date.now() + 2600;
    }
  };

  SM.UI = UI;
})(window);
