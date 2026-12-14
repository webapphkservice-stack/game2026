// 日本麻将（立直麻将）规则核心：牌型判定 / 役种 / 符数 / 点数，纯函数
// 牌码: w1~w9 万, p1~p9 筒, s1~s9 条, z1~z7 东南西北中发白

export const SUITS = ['w', 'p', 's'];
export const SUIT_NAMES = { w: '万', p: '筒', s: '条' };
export const NUM_CHARS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const HONOR_CHARS = { z1: '東', z2: '南', z3: '西', z4: '北', z5: '中', z6: '發', z7: '白' };

export function tileOf(i) {
  if (i < 27) return SUITS[Math.floor(i / 9)] + (i % 9 + 1);
  return 'z' + (i - 26);
}

export function idx(t) {
  if (t[0] === 'z') return 27 + (+t[1] - 1);
  return SUITS.indexOf(t[0]) * 9 + (+t[1] - 1);
}

export function tileName(t) {
  if (t[0] === 'z') return HONOR_CHARS[t];
  return NUM_CHARS[+t[1] - 1] + SUIT_NAMES[t[0]];
}

export function isHonor(t) { return t[0] === 'z'; }
export function isTerminal(t) {
  if (t[0] === 'z') return false;
  return t[1] === '1' || t[1] === '9';
}
export function isSimple(t) {
  if (t[0] === 'z') return false;
  const n = +t[1];
  return n >= 2 && n <= 8;
}

export function newDeck() {
  const d = [];
  for (const s of SUITS) for (let n = 1; n <= 9; n++) for (let i = 0; i < 4; i++) d.push(s + n);
  for (let n = 1; n <= 7; n++) for (let i = 0; i < 4; i++) d.push('z' + n);
  return d;
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function toCounts(tiles) {
  const c = new Array(34).fill(0);
  for (const t of tiles) c[idx(t)]++;
  return c;
}

export function sortTiles(tiles) {
  return tiles.slice().sort((a, b) => idx(a) - idx(b));
}

// 宝牌指示牌 → 实际宝牌
export function doraOf(t) {
  const i = idx(t);
  if (i < 27) {
    const n = i % 9;
    return tileOf(i - n + (n + 1) % 9);
  }
  if (i <= 30) return 'z' + (((i - 27 + 1) % 4) + 1); // 东南西北
  return 'z' + (((i - 31 + 1) % 3) + 5); // 中发白
}

// ---------- 和牌分解 ----------
function findSets(c, need, acc, out) {
  if (need === 0) { out.push(acc.slice()); return; }
  let i = 0;
  while (i < 34 && c[i] === 0) i++;
  if (i === 34) return;
  if (c[i] >= 3) {
    c[i] -= 3; acc.push({ t: i, kind: 'kou' });
    findSets(c, need - 1, acc, out);
    acc.pop(); c[i] += 3;
  }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    acc.push({ t: i, kind: 'shun' });
    findSets(c, need - 1, acc, out);
    acc.pop();
    c[i]++; c[i + 1]++; c[i + 2]++;
  }
}

function decompose(counts, needSets) {
  const out = [];
  for (let p = 0; p < 34; p++) {
    if (counts[p] < 2) continue;
    counts[p] -= 2;
    const setsOut = [];
    findSets(counts, needSets, [], setsOut);
    counts[p] += 2;
    for (const sets of setsOut) out.push({ pair: p, sets });
  }
  return out;
}

function isChiitoi(counts) {
  let pairs = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 0) continue;
    if (counts[i] !== 2) return false;
    pairs++;
  }
  return pairs === 7;
}

const ORPHAN_IDX = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

function isKokushi(counts) {
  let kinds = 0, pair = 0;
  for (let i = 0; i < 34; i++) {
    if (!ORPHAN_IDX.includes(i)) { if (counts[i]) return false; continue; }
    if (counts[i] === 0) return false;
    if (counts[i] >= 2) pair++;
    kinds++;
  }
  return kinds === 13 && pair === 1;
}

// 返回 {type:'std',decomps} | {type:'chiitoi'} | {type:'kokushi'} | null
export function agari(hand, melds = []) {
  if (hand.length + melds.length * 3 !== 14) return null;
  const counts = toCounts(hand);
  if (!melds.length) {
    if (isKokushi(counts)) return { type: 'kokushi' };
    if (isChiitoi(counts)) return { type: 'chiitoi' };
  }
  const decomps = decompose(counts, 4 - melds.length);
  if (!decomps.length) return null;
  return { type: 'std', decomps };
}

export function canWin(hand, melds = []) { return !!agari(hand, melds); }

// 13 张手牌的听牌（返回可和牌张）
export function waits(hand13, melds = []) {
  const c = toCounts(hand13);
  const res = [];
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 4) continue;
    const t = tileOf(i);
    if (agari(hand13.concat(t), melds)) res.push(t);
  }
  return res;
}

// 向听数（0 = 听牌，-1 = 已和）
export function shanten(hand, melds = []) {
  const c = toCounts(hand);
  const meldCount = melds.length;
  let best = 8;
  function dfs(i, m, t, p) {
    if (m + t > 4) return;
    while (i < 34 && c[i] === 0) i++;
    if (i >= 34) {
      const mm = Math.min(4, m + meldCount);
      const tt = Math.min(t, 4 - mm);
      const sh = 8 - 2 * mm - tt - (p ? 1 : 0);
      if (sh < best) best = sh;
      return;
    }
    if (c[i] >= 3) {
      c[i] -= 3; dfs(i, m + 1, t, p); c[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      dfs(i, m + 1, t, p);
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
    if (!p && c[i] >= 2) {
      c[i] -= 2; dfs(i, m, t, true); c[i] += 2;
    }
    if (c[i] >= 2) {
      c[i] -= 2; dfs(i, m, t + 1, p); c[i] += 2;
    }
    if (i < 27 && i % 9 <= 7 && c[i + 1] > 0) {
      c[i]--; c[i + 1]--; dfs(i, m, t + 1, p); c[i]++; c[i + 1]++;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 2] > 0) {
      c[i]--; c[i + 2]--; dfs(i, m, t + 1, p); c[i]++; c[i + 2]++;
    }
    c[i]--; dfs(i, m, t, p); c[i]++;
  }
  dfs(0, 0, 0, false);

  if (!melds.length) {
    let pairs = 0;
    for (let i = 0; i < 34; i++) if (c[i] >= 2) pairs++;
    best = Math.min(best, 6 - pairs);
    let kinds = 0, hasPair = false;
    for (const i of ORPHAN_IDX) {
      if (c[i] > 0) kinds++;
      if (c[i] >= 2) hasPair = true;
    }
    best = Math.min(best, 13 - kinds - (hasPair ? 1 : 0));
  }
  return best;
}

// ---------- 役种/符/点数 ----------
const DRAGON_IDX = [31, 32, 33];
const WIND_IDX = [27, 28, 29, 30];
const GREEN_IDX = [19, 20, 21, 23, 25, 32]; // 2/3/4/6/8索 + 發

function isYakuhaiIdx(i, seatWind, roundWind) {
  return i >= 31 || i === seatWind || i === roundWind;
}

function waitTypeOf(decomp, winIdx) {
  if (decomp.pair === winIdx) return 'tanki';
  for (const s of decomp.sets) {
    if (s.kind === 'kou' && s.t === winIdx) return 'shanpon';
    if (s.kind === 'shun' && winIdx >= s.t && winIdx <= s.t + 2) {
      const pos = winIdx - s.t;
      if (pos === 1) return 'kanchan';
      if ((pos === 2 && s.t % 9 === 0) || (pos === 0 && s.t % 9 === 6)) return 'penchan';
      return 'ryanmen';
    }
  }
  return 'tanki';
}

function ceil100(n) { return Math.ceil(n / 100) * 100; }
function ceil10(n) { return Math.ceil(n / 10) * 10; }

function limitName(han, basic) {
  if (han >= 13) {
    const n = Math.floor(han / 13);
    return ['', '役满', '两倍役满', '三倍役满', '四倍役满'][n] || `${n}倍役满`;
  }
  if (han >= 11) return '三倍满';
  if (han >= 8) return '倍满';
  if (han >= 6) return '跳满';
  if (han >= 5 || basic > 2000) return '满贯';
  return '';
}

function payInfo(han, fu, dealer) {
  let basic;
  let yakuman = 0;
  if (han >= 13) { yakuman = Math.floor(han / 13); basic = 8000 * yakuman; }
  else if (han >= 11) basic = 6000;
  else if (han >= 8) basic = 4000;
  else if (han >= 6) basic = 3000;
  else {
    basic = fu * Math.pow(2, 2 + han);
    if (han >= 5 || basic > 2000) basic = 2000;
  }
  const ron = ceil100(basic * (dealer ? 6 : 4));
  const payDealer = ceil100(basic * 2);
  const payChild = ceil100(basic * (dealer ? 2 : 1));
  const tsumoTotal = dealer ? payChild * 3 : payDealer + payChild * 2;
  return {
    basic, yakuman, ron, payDealer, payChild,
    tsumoTotal,
    limit: limitName(han, basic),
  };
}

function setsFrom(decomp, melds, ctx) {
  const sets = decomp.sets.map(s => ({
    t: s.t, kind: s.kind, concealed: true, kan: false,
  }));
  for (const m of melds) {
    const t = idx(m.tile);
    if (m.type === 'chi') sets.push({ t, kind: 'shun', concealed: false, kan: false });
    else sets.push({ t, kind: 'kou', concealed: !!m.concealed, kan: m.type === 'kan' });
  }
  if (!ctx.tsumo) {
    for (const s of sets) {
      if (s.kind === 'kou' && s.concealed && s.t === ctx.winIdx) s.concealed = false;
    }
  }
  return sets;
}

function allCounts(hand, melds) {
  const c = toCounts(hand);
  for (const m of melds) {
    const t = idx(m.tile);
    if (m.type === 'chi') {
      // m.tile 是顺子起点，吃牌实际消耗三张不同的牌。
      if (t % 9 <= 6 && Math.floor(t / 9) === Math.floor((t + 2) / 9)) {
        c[t]++;
        c[t + 1]++;
        c[t + 2]++;
      }
    } else {
      c[t] += m.type === 'kan' ? 4 : 3;
    }
  }
  return c;
}

function hasSuitHonorOnly(c) {
  const suits = new Set();
  let honor = false;
  for (let i = 0; i < 34; i++) {
    if (!c[i]) continue;
    if (i >= 27) honor = true;
    else suits.add(Math.floor(i / 9));
  }
  return { suits, honor };
}

// 单次分解的役种（普通役）
function normalYaku(sets, pair, decomp, ctx, c) {
  const yaku = [];
  const add = (name, han) => yaku.push({ name, han });
  const { menzen, tsumo, seatWind, roundWind, flags } = ctx;
  const allShun = sets.every(s => s.kind === 'shun');
  const allKou = sets.every(s => s.kind === 'kou');
  const pairYakuhai = isYakuhaiIdx(pair, seatWind, roundWind);

  if (flags.riichi) add(flags.doubleRiichi ? '双立直' : '立直', flags.doubleRiichi ? 2 : 1);
  if (flags.ippatsu) add('一发', 1);
  if (menzen && tsumo) add('门前清自摸和', 1);
  if (flags.haitei) add(tsumo ? '海底捞月' : '河底捞鱼', 1);
  if (flags.rinshan) add('岭上开花', 1);
  if (flags.chankan) add('抢杠', 1);

  // 平和
  if (menzen && allShun && !pairYakuhai && ctx.waitType === 'ryanmen') add('平和', 1);

  // 断幺九
  let simple = true;
  for (let i = 0; i < 34; i++) {
    if (!c[i]) continue;
    if (i >= 27 || i % 9 === 0 || i % 9 === 8) { simple = false; break; }
  }
  if (simple) add('断幺九', 1);

  // 一杯口 / 二杯口
  if (menzen) {
    const map = new Map();
    for (const s of sets) if (s.kind === 'shun') map.set(s.t, (map.get(s.t) || 0) + 1);
    let pairs = 0;
    for (const v of map.values()) pairs += Math.floor(v / 2);
    if (pairs >= 2) add('二杯口', 3);
    else if (pairs === 1) add('一杯口', 1);
  }

  // 役牌
  for (const s of sets) {
    if (s.kind !== 'kou') continue;
    if (s.t === 31) add('役牌 中', 1);
    else if (s.t === 32) add('役牌 發', 1);
    else if (s.t === 33) add('役牌 白', 1);
    else if (s.t === seatWind && s.t === roundWind) add('自风场风 東', 2);
    else if (s.t === seatWind) add('自风牌', 1);
    else if (s.t === roundWind) add('场风牌', 1);
  }

  // 对对和
  if (allKou) add('对对和', 2);

  // 三暗刻
  if (sets.filter(s => s.kind === 'kou' && s.concealed).length >= 3) add('三暗刻', 2);

  // 三杠子
  if (sets.filter(s => s.kan).length >= 3) add('三杠子', 2);

  // 三色同顺 / 三色同刻
  const shunStarts = new Set(sets.filter(s => s.kind === 'shun').map(s => s.t));
  for (let n = 0; n < 7; n++) {
    if (shunStarts.has(n) && shunStarts.has(n + 9) && shunStarts.has(n + 18)) {
      add('三色同顺', menzen ? 2 : 1); break;
    }
  }
  const kouNums = new Set(sets.filter(s => s.kind === 'kou' && s.t < 27).map(s => s.t % 9));
  for (const n of kouNums) {
    let cnt = 0;
    for (const s of sets) if (s.kind === 'kou' && s.t < 27 && s.t % 9 === n) cnt++;
    if (cnt >= 3) { add('三色同刻', 2); break; }
  }

  // 一气通贯
  for (const base of [0, 9, 18]) {
    if (shunStarts.has(base) && shunStarts.has(base + 3) && shunStarts.has(base + 6)) {
      add('一气通贯', menzen ? 2 : 1); break;
    }
  }

  // 混全带幺九 / 纯全带幺九 / 混老头
  let chanta = true, junchan = true, honroutou = true;
  const checkSet = (t, kind) => {
    if (kind === 'shun') {
      if (t % 9 !== 0 && t % 9 !== 6) { chanta = false; junchan = false; }
    } else if (t < 27 && t % 9 !== 0 && t % 9 !== 8) {
      chanta = false; junchan = false;
    }
  };
  for (const s of sets) {
    checkSet(s.t, s.kind);
    if (s.kind === 'shun') { honroutou = false; }
    else if (!(s.t >= 27 || s.t % 9 === 0 || s.t % 9 === 8)) honroutou = false;
  }
  const pairOrphan = pair >= 27 || pair % 9 === 0 || pair % 9 === 8;
  if (!pairOrphan) { chanta = false; junchan = false; honroutou = false; }
  let hasHonor = false;
  for (let i = 27; i < 34; i++) if (c[i]) hasHonor = true;
  if (hasHonor) junchan = false;
  if (chanta) {
    if (junchan) add('纯全带幺九', menzen ? 3 : 2);
    else add('混全带幺九', menzen ? 2 : 1);
  }
  if (honroutou) add('混老头', 2);

  // 小三元
  const dragonKou = sets.filter(s => s.kind === 'kou' && s.t >= 31).length;
  if (dragonKou === 2 && pair >= 31) add('小三元', 2);

  // 混一色 / 清一色
  const { suits, honor } = hasSuitHonorOnly(c);
  if (suits.size === 1) {
    if (honor) add('混一色', menzen ? 3 : 2);
    else add('清一色', menzen ? 6 : 5);
  }

  // 互斥降级
  const names = new Set(yaku.map(y => y.name));
  if (names.has('纯全带幺九')) { const i = yaku.findIndex(y => y.name === '混全带幺九'); if (i >= 0) yaku.splice(i, 1); }
  if (names.has('混老头')) { const i = yaku.findIndex(y => y.name === '混全带幺九'); if (i >= 0) yaku.splice(i, 1); }
  if (names.has('清一色')) { const i = yaku.findIndex(y => y.name === '混一色'); if (i >= 0) yaku.splice(i, 1); }
  if (names.has('二杯口')) { const i = yaku.findIndex(y => y.name === '一杯口'); if (i >= 0) yaku.splice(i, 1); }

  return yaku;
}

function yakumanOf(sets, pair, decomp, ctx, c, hand) {
  const list = [];
  const { menzen, tsumo, flags } = ctx;

  if (flags.tenhou) list.push('天和');
  if (flags.chiihou) list.push('地和');

  const dragonKou = sets.filter(s => s.kind === 'kou' && s.t >= 31).length;
  if (dragonKou === 3) list.push('大三元');

  const windKou = sets.filter(s => s.kind === 'kou' && s.t >= 27 && s.t <= 30).length;
  if (windKou === 4) list.push('大四喜');
  else if (windKou === 3 && pair >= 27 && pair <= 30) list.push('小四喜');

  const allHonor = c.every((n, i) => !n || i >= 27);
  if (allHonor) list.push('字一色');

  const allTerminal = c.every((n, i) => !n || (i < 27 && (i % 9 === 0 || i % 9 === 8)));
  if (allTerminal) list.push('清老头');

  const allGreen = c.every((n, i) => !n || GREEN_IDX.includes(i));
  if (allGreen) list.push('绿一色');

  if (sets.filter(s => s.kan).length === 4) list.push('四杠子');

  const concealedKou = sets.filter(s => s.kind === 'kou' && s.concealed).length;
  if (concealedKou === 4) {
    if (ctx.waitType === 'tanki') list.push('四暗刻单骑');
    else list.push('四暗刻');
  }

  // 九莲宝灯
  if (menzen) {
    const { suits, honor } = hasSuitHonorOnly(c);
    if (suits.size === 1 && !honor) {
      const base = [...suits][0] * 9;
      const nums = [];
      for (let n = 0; n < 9; n++) nums.push(c[base + n]);
      const ok = nums[0] >= 3 && nums[8] >= 3 && nums.slice(1, 8).every(v => v >= 1) &&
        countsSum(nums) === 14;
      if (ok) {
        const pre = nums.slice();
        pre[ctx.winIdx - base]--;
        const pure = pre[0] === 3 && pre[8] === 3 && pre.slice(1, 8).every(v => v === 1);
        list.push(pure ? '纯正九莲宝灯' : '九莲宝灯');
      }
    }
  }
  return list;
}

function countsSum(a) { return a.reduce((x, y) => x + y, 0); }

function doraHan(ctx, c) {
  let n = 0;
  for (const ind of ctx.doraIndicators || []) {
    n += c[idx(doraOf(ind))] || 0;
  }
  let ura = 0;
  if (ctx.flags.riichi) {
    for (const ind of ctx.uraIndicators || []) ura += c[idx(doraOf(ind))] || 0;
  }
  return { dora: n, ura };
}

function evalChiitoi(hand, ctx) {
  const c = toCounts(hand);
  const yaku = [];
  const add = (name, han) => yaku.push({ name, han });
  if (ctx.flags.riichi) add(ctx.flags.doubleRiichi ? '双立直' : '立直', ctx.flags.doubleRiichi ? 2 : 1);
  if (ctx.flags.ippatsu) add('一发', 1);
  if (ctx.menzen && ctx.tsumo) add('门前清自摸和', 1);
  if (ctx.flags.haitei) add(ctx.tsumo ? '海底捞月' : '河底捞鱼', 1);
  if (ctx.flags.rinshan) add('岭上开花', 1);
  if (ctx.flags.chankan) add('抢杠', 1);
  add('七对子', 2);
  let simple = true, honorOnly = true;
  for (let i = 0; i < 34; i++) {
    if (!c[i]) continue;
    if (i >= 27 || i % 9 === 0 || i % 9 === 8) simple = false;
    if (i < 27) honorOnly = false;
  }
  if (simple) add('断幺九', 1);
  if (honorOnly) {
    const pay = payInfo(13, 0, ctx.dealer);
    return { yaku: [{ name: '字一色', han: 13 }], han: 13, fu: 0, ...pay };
  }
  const { suits, honor } = hasSuitHonorOnly(c);
  if (suits.size === 1) add(honor ? '混一色' : '清一色', honor ? (ctx.menzen ? 3 : 2) : (ctx.menzen ? 6 : 5));
  const { dora, ura } = doraHan(ctx, c);
  let han = yaku.reduce((s, y) => s + y.han, 0);
  if (dora) { yaku.push({ name: '宝牌', han: dora }); han += dora; }
  if (ura) { yaku.push({ name: '里宝牌', han: ura }); han += ura; }
  if (!han) return null;
  const pay = payInfo(han, 25, ctx.dealer);
  return { yaku, han, fu: 25, ...pay };
}

function evalStd(decomp, hand, melds, ctx) {
  const c = allCounts(hand, melds);
  const sets = setsFrom(decomp, melds, ctx);
  const ctx2 = { ...ctx, waitType: waitTypeOf(decomp, ctx.winIdx) };

  const yaku = normalYaku(sets, decomp.pair, decomp, ctx2, c);
  const yakuman = yakumanOf(sets, decomp.pair, decomp, ctx2, c, hand);
  if (yakuman.length) {
    const DOUBLE = new Set(['四暗刻单骑', '纯正九莲宝灯']);
    const mult = yakuman.reduce((s, n) => s + (DOUBLE.has(n) ? 2 : 1), 0);
    const han = mult * 13;
    const pay = payInfo(han, 0, ctx.dealer);
    return { yaku: yakuman.map(n => ({ name: n, han: DOUBLE.has(n) ? 26 : 13 })), han, fu: 0, ...pay };
  }

  const { dora, ura } = doraHan(ctx, c);
  let han = yaku.reduce((s, y) => s + y.han, 0);
  if (!han) return null;
  if (dora) { yaku.push({ name: '宝牌', han: dora }); han += dora; }
  if (ura) { yaku.push({ name: '里宝牌', han: ura }); han += ura; }

  // 符
  const menzen = ctx.menzen;
  const pinfu = yaku.some(y => y.name === '平和');
  let fu = 20;
  if (menzen && !ctx.tsumo) fu += 10;
  if (ctx.tsumo && !pinfu) fu += 2;
  for (const s of sets) {
    if (s.kind !== 'kou') continue;
    const term = s.t >= 27 || s.t % 9 === 0 || s.t % 9 === 8;
    if (s.kan) fu += s.concealed ? (term ? 32 : 16) : (term ? 16 : 8);
    else fu += s.concealed ? (term ? 8 : 4) : (term ? 4 : 2);
  }
  if (isYakuhaiIdx(decomp.pair, ctx.seatWind, ctx.roundWind)) {
    fu += (decomp.pair === ctx.seatWind && decomp.pair === ctx.roundWind) ? 4 : 2;
  }
  if (!pinfu && (ctx2.waitType === 'kanchan' || ctx2.waitType === 'penchan' || ctx2.waitType === 'tanki')) fu += 2;
  fu = ceil10(fu);

  const pay = payInfo(han, fu, ctx.dealer);
  return { yaku, han, fu, ...pay };
}

export function evalWin({
  hand, melds = [], winTile, tsumo = false, riichi = false, doubleRiichi = false,
  ippatsu = false, haitei = false, houtei = false, rinshan = false, chankan = false,
  tenhou = false, chiihou = false, seatWind = 28, roundWind = 27,
  doraIndicators = [], uraIndicators = [],
}) {
  const winIdx = idx(winTile);
  const a = agari(hand, melds);
  if (!a) return null;
  const menzen = melds.every(m => m.type === 'kan' && m.concealed);
  const seat = seatWind;
  const ctx = {
    winIdx, tsumo, menzen, seatWind: seat, roundWind,
    dealer: seat === roundWind,
    doraIndicators, uraIndicators,
    flags: { riichi: riichi || doubleRiichi, doubleRiichi, ippatsu, haitei: tsumo ? haitei : false, houtei: !tsumo ? houtei : false, rinshan, chankan, tenhou, chiihou },
  };

  if (a.type === 'kokushi') {
    const c = toCounts(hand);
    const pre = c.slice();
    pre[winIdx]--;
    const thirteen = ORPHAN_IDX.every(i => pre[i] >= 1);
    const han = thirteen ? 26 : 13;
    const pay = payInfo(han, 0, ctx.dealer);
    return { yaku: [{ name: thirteen ? '国士无双十三面' : '国士无双', han: 13 }], han, fu: 0, ...pay };
  }
  if (a.type === 'chiitoi') return evalChiitoi(hand, ctx);

  let best = null;
  for (const d of a.decomps) {
    const r = evalStd(d, hand, melds, ctx);
    if (!r) continue;
    const total = tsumo ? r.tsumoTotal : r.ron;
    const bestTotal = best ? (tsumo ? best.tsumoTotal : best.ron) : -1;
    if (total > bestTotal || (total === bestTotal && r.han > (best?.han || 0))) best = r;
  }
  return best;
}
