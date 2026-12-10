// 广东麻将 13 张规则核心（纯函数，服务端通用）
// 牌码: 'w1'~'w9' 万, 'p1'~'p9' 筒, 's1'~'s9' 条, 'z1'~'z7' 东南西北中发白（无花）

export const SUITS = ['w', 'p', 's'];
export const SUIT_NAMES = { w: '万', p: '筒', s: '条' };
export const NUM_CHARS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const HONOR_CHARS = { z1: '東', z2: '南', z3: '西', z4: '北', z5: '中', z6: '發', z7: '白' };

export function tileName(t) {
  if (t[0] === 'z') return HONOR_CHARS[t];
  return NUM_CHARS[+t[1] - 1] + SUIT_NAMES[t[0]];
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

// 34 类
export function idx(t) {
  if (t[0] === 'z') return 27 + (+t[1] - 1);
  return SUITS.indexOf(t[0]) * 9 + (+t[1] - 1);
}

export function toCounts(tiles) {
  const c = new Array(34).fill(0);
  for (const t of tiles) c[idx(t)]++;
  return c;
}

export function sortTiles(tiles) {
  return tiles.slice().sort((a, b) => idx(a) - idx(b));
}

// 面子分解：字牌只能刻子
export function canFormMelds(counts) {
  let i = counts.findIndex(v => v > 0);
  if (i === -1) return true;
  if (counts[i] >= 3) {
    counts[i] -= 3;
    if (canFormMelds(counts)) { counts[i] += 3; return true; }
    counts[i] += 3;
  }
  if (i < 27) {
    const n = i % 9;
    if (n <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
      counts[i]--; counts[i + 1]--; counts[i + 2]--;
      if (canFormMelds(counts)) { counts[i]++; counts[i + 1]++; counts[i + 2]++; return true; }
      counts[i]++; counts[i + 1]++; counts[i + 2]++;
    }
  }
  return false;
}

// tiles: 3n+2 张（14 张 = 4 面子 + 将），能否胡
export function canWin(tiles) {
  const counts = toCounts(tiles);
  for (let i = 0; i < 34; i++) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      const ok = canFormMelds(counts);
      counts[i] += 2;
      if (ok) return true;
    }
  }
  return false;
}

// 对对胡
export function isDuidui(tiles) {
  const counts = toCounts(tiles);
  let pair = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 2) pair++;
    else if (counts[i] !== 0 && counts[i] !== 3) return false;
  }
  return pair === 1;
}

// 清一色 / 混一色
export function suitProfile(hand, melds = []) {
  const s = new Set();
  for (const t of hand) if (t[0] !== 'z') s.add(t[0]);
  for (const m of melds) if (m.tile[0] !== 'z') s.add(m.tile[0]);
  const hasHonor = [...hand, ...melds.map(m => m.tile)].some(t => t[0] === 'z');
  if (s.size === 0) return { qing: false, hun: false };
  if (s.size === 1) return { qing: !hasHonor, hun: hasHonor };
  return { qing: false, hun: false };
}

// 吃：手中有两张与 tile 组成顺子的组合列表（数牌限定）
export function chiCombos(hand, tile) {
  if (tile[0] === 'z') return [];
  const s = tile[0], n = +tile[1];
  const combos = [];
  const has = t => hand.includes(t);
  if (n >= 3 && has(s + (n - 2)) && has(s + (n - 1))) combos.push([s + (n - 2), s + (n - 1)]);
  if (n >= 2 && n <= 8 && has(s + (n - 1)) && has(s + (n + 1))) combos.push([s + (n - 1), s + (n + 1)]);
  if (n <= 7 && has(s + (n + 1)) && has(s + (n + 2))) combos.push([s + (n + 1), s + (n + 2)]);
  return combos;
}

// 计番（广东推倒胡简化）：
// 平胡 0 番起底；自摸 +1；门清 +1；对对胡 +3；混一色 +3；清一色 +6；
// 字一色 13；字刻每副 +1（番子刻）；杠每张 +1。
// 底 10，分数 = 10 × (1 + 番)。
export function huScore(hand, melds, zimo) {
  const fanList = [];
  let fan = 0;
  const add = (n, label) => { if (n > 0) { fan += n; fanList.push(label); } };

  const c = toCounts(hand);
  for (const m of melds) if (m.tile[0] === 'z') c[idx(m.tile)] = 0;
  for (const m of melds) {
    if (m.tile[0] === 'z') add(1, `${tileName(m.tile)}刻 1番`);
  }
  for (let i = 27; i < 34; i++) {
    if (c[i] >= 3) add(1, `${HONOR_CHARS['z' + (i - 26)]}刻 1番`);
  }

  let gangs = 0;
  for (const m of melds) if (m.type === 'gang') gangs++;
  add(gangs, gangs > 0 ? `杠 ×${gangs}` : '');

  const melded = melds.some(m => m.type !== 'gang');
  add(melded ? 0 : 1, '门清 1番');
  add(zimo ? 1 : 0, '自摸 1番');
  if (isDuidui(hand)) add(3, '对对胡 3番');
  const sp = suitProfile(hand, melds);
  const allHonor = [...hand, ...melds.map(m => m.tile)].every(t => t[0] === 'z');
  if (allHonor && hand.length + melds.length > 0) add(13, '字一色 13番');
  else if (sp.qing) add(6, '清一色 6番');
  else if (sp.hun) add(3, '混一色 3番');

  const mult = 10 * (1 + fan);
  return { mult, tags: fanList, tai: fan };
}
