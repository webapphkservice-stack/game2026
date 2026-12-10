// 台湾麻将 16 张规则核心（纯函数，服务端通用）
// 牌码: 'w1'~'w9' 万, 'p1'~'p9' 筒, 's1'~'s9' 条,
//       'z1'~'z7' 东南西北中发白, 'f1'~'f8' 梅兰竹菊春夏秋冬（花，不进手牌）

export const SUITS = ['w', 'p', 's'];
export const SUIT_NAMES = { w: '万', p: '筒', s: '条' };
export const NUM_CHARS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const HONOR_CHARS = { z1: '東', z2: '南', z3: '西', z4: '北', z5: '中', z6: '發', z7: '白' };
export const FLOWER_CHARS = { f1: '梅', f2: '兰', f3: '竹', f4: '菊', f5: '春', f6: '夏', f7: '秋', f8: '冬' };

export function isFlower(t) { return t[0] === 'f'; }

export function tileName(t) {
  if (t[0] === 'z') return HONOR_CHARS[t];
  if (t[0] === 'f') return FLOWER_CHARS[t];
  return NUM_CHARS[+t[1] - 1] + SUIT_NAMES[t[0]];
}

export function newDeck() {
  const d = [];
  for (const s of SUITS) for (let n = 1; n <= 9; n++) for (let i = 0; i < 4; i++) d.push(s + n);
  for (let n = 1; n <= 7; n++) for (let i = 0; i < 4; i++) d.push('z' + n);
  for (let n = 1; n <= 8; n++) d.push('f' + n);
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

// 数牌+字牌共 34 类；花牌不进 counts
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
  return tiles.filter(t => t[0] !== 'f').sort((a, b) => idx(a) - idx(b));
}

export function suitCounts(tiles) {
  const c = { w: 0, p: 0, s: 0 };
  for (const t of tiles) if (t[0] in c) c[t[0]]++;
  return c;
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

// tiles: 3n+2 张（17 张 = 5 面子 + 将），能否胡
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

// 对对胡：手牌部分去掉将牌后全部为刻子
export function isDuidui(tiles) {
  const counts = toCounts(tiles);
  let pair = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 2) pair++;
    else if (counts[i] !== 0 && counts[i] !== 3) return false;
  }
  return pair === 1;
}

// 清一色 / 混一色（字牌视为混）
export function suitProfile(hand, melds = []) {
  const s = new Set();
  for (const t of hand) if (t[0] !== 'z') s.add(t[0]);
  for (const m of melds) if (m.tile[0] !== 'z') s.add(m.tile[0]);
  const hasHonor = [...hand, ...melds.map(m => m.tile)].some(t => t[0] === 'z');
  if (s.size === 0) return { qing: false, hun: false };
  if (s.size === 1) return { qing: !hasHonor, hun: hasHonor };
  return { qing: false, hun: false };
}

// 台数计算。每张花 1 台；字刻 1 台（中发白）+1 台；风刻 1 台；
// 杠：明杠 1 暗杠 2；门清 2；自摸 1；对对胡 4；清一色 8；混一色 4。
// 底 10，分数 = 10 × (1 + 台)。mult 返回总分数，tags 列出台型。
export function huScore(hand, melds, zimo, flowers = []) {
  const taiList = [];
  let tai = 0;
  const add = (n, label) => { if (n > 0) { tai += n; taiList.push(label); } };

  add(flowers.length, `花牌 ×${flowers.length}`);

  // 字牌刻/杠
  const c = toCounts(hand);
  for (const m of melds) if (m.tile[0] === 'z') c[idx(m.tile)] = 0;
  for (const m of melds) {
    if (m.tile[0] === 'z') {
      const label = tileName(m.tile) + (m.type === 'gang' ? '杠' : '刻');
      add(1, label + ' 1台');
    }
  }
  for (let i = 27; i < 34; i++) {
    if (c[i] >= 3) add(1, `${HONOR_CHARS['z' + (i - 26)]}刻 1台`);
  }

  let gangCount = 0, angang = 0;
  for (const m of melds) if (m.type === 'gang') { gangCount++; if (m.concealed) angang++; }
  add(gangCount - angang, gangCount - angang > 0 ? `明杠 ×${gangCount - angang}` : '');
  add(angang * 2, angang > 0 ? `暗杠 ×${angang}` : '');

  const melded = melds.length > 0;
  add(melded ? 0 : 2, '门清 2台');
  add(zimo ? 1 : 0, '自摸 1台');
  if (isDuidui(hand)) add(4, '对对胡 4台');
  const sp = suitProfile(hand, melds);
  if (sp.qing) add(8, '清一色 8台');
  else if (sp.hun) add(4, '混一色 4台');

  const mult = 10 * (1 + tai);
  return { mult, tags: taiList, tai };
}
