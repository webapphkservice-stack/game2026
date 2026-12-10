// 血战麻将规则核心（纯函数，浏览器与服务端通用）
// 牌码: 'w1'~'w9' 万, 'p1'~'p9' 筒, 's1'~'s9' 条

export const SUITS = ['w', 'p', 's'];
export const SUIT_NAMES = { w: '万', p: '筒', s: '条' };
export const NUM_CHARS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

export function tileName(t) {
  return NUM_CHARS[+t[1] - 1] + SUIT_NAMES[t[0]];
}

export function newDeck() {
  const d = [];
  for (const s of SUITS) for (let n = 1; n <= 9; n++) for (let i = 0; i < 4; i++) d.push(s + n);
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

export function idx(t) {
  return SUITS.indexOf(t[0]) * 9 + (+t[1] - 1);
}

export function toCounts(tiles) {
  const c = new Array(27).fill(0);
  for (const t of tiles) c[idx(t)]++;
  return c;
}

export function sortTiles(tiles) {
  return tiles.slice().sort((a, b) => idx(a) - idx(b));
}

export function suitCounts(tiles) {
  const c = { w: 0, p: 0, s: 0 };
  for (const t of tiles) c[t[0]]++;
  return c;
}

// 缺一门：手牌 + 副露合计只占两门及以下
export function suitsUsed(hand, melds = []) {
  const s = new Set();
  for (const t of hand) s.add(t[0]);
  for (const m of melds) s.add(m.tile[0]);
  return s.size;
}

// 面子分解（吃碰以外的纯手牌部分）
export function canFormMelds(counts) {
  let i = counts.findIndex(v => v > 0);
  if (i === -1) return true;
  if (counts[i] >= 3) {
    counts[i] -= 3;
    if (canFormMelds(counts)) { counts[i] += 3; return true; }
    counts[i] += 3;
  }
  const n = i % 9;
  if (n <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--; counts[i + 1]--; counts[i + 2]--;
    if (canFormMelds(counts)) { counts[i]++; counts[i + 1]++; counts[i + 2]++; return true; }
    counts[i]++; counts[i + 1]++; counts[i + 2]++;
  }
  return false;
}

// tiles: 3n+2 张，能否胡牌
export function canWin(tiles) {
  const counts = toCounts(tiles);
  for (let i = 0; i < 27; i++) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      const ok = canFormMelds(counts);
      counts[i] += 2;
      if (ok) return true;
    }
  }
  return false;
}

// 对对胡：手牌部分去掉将牌后全部为刻子（副露本身即刻子）
export function isDuidui(tiles) {
  const counts = toCounts(tiles);
  let pair = 0;
  for (let i = 0; i < 27; i++) {
    if (counts[i] === 2) pair++;
    else if (counts[i] !== 0 && counts[i] !== 3) return false;
  }
  return pair === 1;
}

// 清一色
export function isQingyi(hand, melds = []) {
  const s = new Set();
  for (const t of hand) s.add(t[0]);
  for (const m of melds) s.add(m.tile[0]);
  return s.size === 1;
}

// 根：同一张牌四张全在一处（手中 + 杠）
export function countRoots(hand, melds = []) {
  const c = toCounts(hand);
  for (const m of melds) c[idx(m.tile)] += (m.type === 'gang' ? 4 : 3);
  let roots = 0;
  for (let i = 0; i < 27; i++) if (c[i] >= 4) roots++;
  return roots;
}

// 胡牌番数与分值。points = (1+根) × 对对×2 × 清一色×4 × 自摸×2
export function huScore(hand, melds, zimo) {
  const duidui = isDuidui(hand);
  const qingyi = isQingyi(hand, melds);
  const roots = countRoots(hand, melds);
  let mult = (1 + roots) * (duidui ? 2 : 1) * (qingyi ? 4 : 1) * (zimo ? 2 : 1);
  const tags = [];
  if (qingyi) tags.push('清一色×4');
  if (duidui) tags.push('对对胡×2');
  if (zimo) tags.push('自摸×2');
  if (roots > 0) tags.push(`${roots}根+${roots}`);
  return { mult, tags, duidui, qingyi, roots };
}

// 流局时是否为花猪（仍占三门）
export function isHuazhu(hand, melds) {
  return suitsUsed(hand, melds) === 3;
}
