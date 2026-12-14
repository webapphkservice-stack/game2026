// 美国麻将规则核心（纯函数，服务端通用）
// 牌码: 'w1'~'w9' 万, 'p1'~'p9' 筒, 's1'~'s9' 条（各4张）,
//       'z1'~'z7' 東南西北中發白（各4张，白=Soap/0）,
//       'f1'~'f8' 花牌 8 张（规则中互相可替代）,
//       'j1'~'j8' 百搭牌 Joker 8 张
// 总计 152 张

export const SUITS = ['w', 'p', 's'];
export const SUIT_NAMES = { w: '万', p: '筒', s: '条' };
export const NUM_CHARS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const HONOR_CHARS = { z1: '東', z2: '南', z3: '西', z4: '北', z5: '中', z6: '發', z7: '白' };
export const FLOWER_CHARS = { f1: '梅', f2: '兰', f3: '竹', f4: '菊', f5: '春', f6: '夏', f7: '秋', f8: '冬' };

export function isJoker(t) { return t[0] === 'j'; }
export function isFlower(t) { return t[0] === 'f'; }

export function tileName(t) {
  if (t[0] === 'j') return 'Joker';
  if (t[0] === 'z') return HONOR_CHARS[t];
  if (t[0] === 'f') return FLOWER_CHARS[t];
  return NUM_CHARS[+t[1] - 1] + SUIT_NAMES[t[0]];
}

export function newDeck() {
  const d = [];
  for (const s of SUITS) for (let n = 1; n <= 9; n++) for (let i = 0; i < 4; i++) d.push(s + n);
  for (let n = 1; n <= 7; n++) for (let i = 0; i < 4; i++) d.push('z' + n);
  for (let n = 1; n <= 8; n++) d.push('f' + n);
  for (let n = 1; n <= 8; n++) d.push('j' + n);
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
  if (t[0] === 'z') return 27 + (+t[1] - 1);
  if (t[0] === 'f') return 34 + (+t[1] - 1);
  if (t[0] === 'j') return 42;
  return SUITS.indexOf(t[0]) * 9 + (+t[1] - 1);
}

export function sortTiles(tiles) {
  return tiles.slice().sort((a, b) => idx(a) - idx(b));
}

// ---------------- 牌型卡（内置 NMJL 风格示例卡） ----------------
// 槽规格: { n: 张数, t: 牌码或 null(该花色任意数字), s: 花色, f: true 表示花牌槽（互相替代） }
// concealed: 该行是否必须门清（无副露）；score: 分值；run: 数字槽需同花色连续
// Joker 只能填 n>=3 的数字槽缺口；花牌槽与 n<3 的槽不可用 Joker。

export const CARD = [
  { name: '1· 同花四连', concealed: false, score: 25, run: true, slots: [
    { n: 4, t: null, s: 'w' }, { n: 4, t: null, s: 'w' }, { n: 3, t: 'z5' }, { n: 3, t: 'z6' },
  ] },
  { name: '2· 分色奇偶', concealed: false, score: 25, slots: [
    { n: 4, t: null, s: 'w' }, { n: 3, t: null, s: 'p' }, { n: 4, t: null, s: 's' }, { n: 3, t: 'z5' },
  ] },
  { name: '3· 偶数阵', concealed: false, score: 25, slots: [
    { n: 4, t: 'w2' }, { n: 3, t: 'p4' }, { n: 4, t: 's6' }, { n: 3, t: 'w8' },
  ] },
  { name: '4· 门清同花偶数', concealed: true, score: 40, evenOnly: true, slots: [
    { n: 4, t: null, s: 'p' }, { n: 3, t: null, s: 'p' }, { n: 4, t: null, s: 'p' }, { n: 3, t: 'z5' },
  ] },
  { name: '5· 三六九', concealed: false, score: 30, slots: [
    { n: 4, t: 'w3' }, { n: 3, t: 'w6' }, { n: 4, t: 'w9' }, { n: 3, t: 'z5' },
  ] },
  { name: '6· 门清同花三六九', concealed: true, score: 45, nineOnly: true, slots: [
    { n: 3, t: null, s: 's' }, { n: 4, t: null, s: 's' }, { n: 3, t: null, s: 's' }, { n: 4, t: 'z5' },
  ] },
  { name: '7· 双五', concealed: false, score: 50, slots: [
    { n: 5, t: null, s: 'w' }, { n: 5, t: null, s: 'p' }, { n: 2, t: 'z5' }, { n: 2, t: 'z6' },
  ] },
  { name: '8· 亲五', concealed: false, score: 55, slots: [
    { n: 5, t: 'w5' }, { n: 5, t: 'p5' }, { n: 2, t: 's5' }, { n: 2, t: 'z5' },
  ] },
  { name: '9· 风阵', concealed: false, score: 35, slots: [
    { n: 4, t: 'z1' }, { n: 4, t: 'z2' }, { n: 3, t: 'z3' }, { n: 3, t: 'z4' },
  ] },
  { name: '10· 龙阵', concealed: false, score: 35, slots: [
    { n: 4, t: 'z5' }, { n: 4, t: 'z6' }, { n: 3, t: 'z7' }, { n: 3, f: true },
  ] },
  { name: '11· 门清同花连号', concealed: true, score: 60, run: true, slots: [
    { n: 4, t: null, s: 'w' }, { n: 4, t: null, s: 'w' }, { n: 3, t: null, s: 'w' }, { n: 3, t: 'z5' },
  ] },
  { name: '12· 花龙', concealed: false, score: 55, run: true, slots: [
    { n: 3, f: true }, { n: 4, t: null, s: 'p' }, { n: 4, t: null, s: 'p' }, { n: 3, t: null, s: 'p' },
  ] },
];

const isDigit = t => SUITS.includes(t[0]);

// 一张自然牌能否填入槽位
function tileFitsSlot(t, slot, line) {
  if (slot.f) return isFlower(t);
  const digit = isDigit(t);
  if (slot.t) {
    if (t !== slot.t) return false;
    if (slot.s && t[0] !== slot.s) return false;
    if (digit && line.evenOnly && +t[1] % 2 !== 0) return false;
    if (digit && line.nineOnly && +t[1] % 3 !== 0) return false;
    return true;
  }
  if (t[0] !== slot.s) return false;
  if (line.evenOnly && +t[1] % 2 !== 0) return false;
  if (line.nineOnly && +t[1] % 3 !== 0) return false;
  return true;
}

// 花牌互替：花牌槽用任意花牌填
// Joker 只补数字槽（n>=3）缺口

// 尝试将所有自然牌 + jokerCount 填入一行牌型（回溯）
export function matchLine(naturals, jokers, line) {
  const slots = line.slots;
  const counts = {};
  for (const t of naturals) counts[t] = (counts[t] || 0) + 1;
  let flowersAvail = 0;
  for (const t in counts) if (isFlower(t)) flowersAvail += counts[t];

  // run 行连续性：记录每花色已用数字
  const usedNums = {};
  function runOk() {
    if (!line.run) return true;
    for (const s in usedNums) {
      const arr = [...new Set(usedNums[s])].filter(n => n >= 1).sort((a, b) => a - b);
      if (arr.length >= 2 && arr[arr.length - 1] - arr[0] > 3) return false;
    }
    return true;
  }

  function backtrack(i, jok, flowerPool) {
    if (i === slots.length) return jok >= 0 && runOk();
    const slot = slots[i];
    // 花牌槽
    if (slot.f) {
      if (flowerPool >= slot.n) return backtrack(i + 1, jok, flowerPool - slot.n);
      return false;
    }
    const candidates = Object.keys(counts)
      .filter(t => counts[t] > 0 && tileFitsSlot(t, slot, line))
      .sort((a, b) => (slot.t ? 0 : 1) - (tileFitsSlot(b, { ...slot, t: b }, line) ? 0 : 1));
    for (const t of candidates) {
      const take = Math.min(slot.n, counts[t]);
      const numsKey = slot.s || t[0];
      const n1 = +t[1];
      const before = usedNums[numsKey] || [];
      if (before.includes(n1)) continue;
      counts[t] -= take;
      usedNums[numsKey] = [...before, n1];
      // 缺口用 Joker 补（仅数字槽 n>=3；花牌不算缺口）
      const deficit = slot.n - take;
      const needJoker = isDigit(t) && slot.n >= 3 ? deficit : (deficit > 0 ? Infinity : 0);
      const nj = jok - (needJoker === Infinity ? 999 : needJoker);
      const ok = backtrack(i + 1, nj, flowerPool);
      counts[t] += take;
      usedNums[numsKey] = before;
      if (ok) return true;
    }
    return false;
  }
  return backtrack(0, jokers, flowersAvail);
}

// 胡牌判定：牌型卡固定 14 张。杠会补牌，因此每有一杠，
// 实际持牌总数会多一张；校验时不能要求物理总数仍为 14。
export function canAmericanWin(hand, melds = []) {
  const naturals = hand.filter(t => !isJoker(t));
  const jokers = hand.filter(t => isJoker(t)).length;
  const meldNaturals = melds.flatMap(m => m.tiles || []);
  // 本实现每次杠（暗杠/补杠/明杠）从墙尾补一张；昆特不补牌。
  // 因此只有杠会让和牌时的物理持牌总数比牌型卡多一张。
  const extraTiles = melds.filter(m => m.type === 'kong').length;
  const results = [];
  for (const line of CARD) {
    if (line.concealed && melds.length > 0) continue;
    if (naturals.length + meldNaturals.length + jokers !== 14 + extraTiles) continue;
    if (matchLine([...naturals, ...meldNaturals], jokers, line)) {
      results.push({ line, score: line.score });
    }
  }
  return results;
}
