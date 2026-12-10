// 台湾麻将 AI 机器人决策（服务端）
import { canWin } from './mahjong.mjs';

const ALL = [];
for (const s of ['w', 'p', 's']) for (let n = 1; n <= 9; n++) ALL.push(s + n);
for (let n = 1; n <= 7; n++) ALL.push('z' + n);

// 移除一张指定牌
function withoutOne(hand, discard) {
  const k = hand.slice();
  const j = k.indexOf(discard);
  if (j >= 0) k.splice(j, 1);
  return k;
}

// 打出 discard 后的听牌张数（进一张即胡的牌种数）
function tingAfter(hand, melds, discard) {
  const k = withoutOne(hand, discard);
  let n = 0;
  for (const t of ALL) {
    if (k.filter(x => x === t).length >= 4) continue;
    if (canWin([...k, t])) n++;
  }
  return n;
}

// 当前手牌的直接听牌张数
function tingNow(hand, melds) {
  let n = 0;
  for (const t of ALL) {
    if (hand.filter(x => x === t).length >= 4) continue;
    if (canWin([...hand, t])) n++;
  }
  return n;
}

// 简单价值分：同听牌数时的次级取舍（保留对子/搭子/中张，先打边张孤张）
function tileValue(t, hand) {
  const c = hand.filter(x => x === t).length;
  let v = 0;
  if (c >= 2) v += 5;
  if (t[0] === 'z') {
    // 字牌：孤张价值低（保留做刻的潜力）
    return c >= 2 ? v + 2 : -2;
  }
  const n = +t[1];
  const suit = t[0];
  // 相邻搭子与间隔搭子
  if (hand.includes(suit + (n - 1))) v += 3;
  if (hand.includes(suit + (n + 1))) v += 3;
  if (n >= 2 && hand.includes(suit + (n - 2))) v += 1;
  if (n <= 8 && hand.includes(suit + (n + 2))) v += 1;
  if (n >= 3 && n <= 7) v += 1;
  return v;
}

// 打出 discard 后的"面子+搭子"潜力（完整面子 ×3 + 搭子 ×2），引导 AI 向听牌推进
function structureAfter(hand, discard) {
  const k = withoutOne(hand, discard);
  const counts = {};
  for (const t of k) counts[t] = (counts[t] || 0) + 1;
  let full = 0, partial = 0;
  const used = new Set();
  // 完整刻子
  for (const t in counts) {
    if (counts[t] >= 3) { full++; used.add(t); }
  }
  // 顺子（数牌）
  for (const s of ['w', 'p', 's']) {
    for (let n = 1; n <= 7; n++) {
      const a = s + n, b = s + (n + 1), c2 = s + (n + 2);
      if ((counts[a] || 0) > 0 && (counts[b] || 0) > 0 && (counts[c2] || 0) > 0 && !used.has(a) && !used.has(b) && !used.has(c2)) {
        full++;
        used.add(a); used.add(b); used.add(c2);
      }
    }
  }
  // 搭子：对子 / 两面 / 嵌张（剩余牌里）
  const rest = {};
  for (const t in counts) {
    const left = counts[t] - (used.has(t) ? 3 : 0);
    if (left > 0) rest[t] = left;
  }
  for (const t in rest) {
    if (rest[t] >= 2) { partial++; rest[t] -= 2; }
  }
  for (const s of ['w', 'p', 's']) {
    for (let n = 1; n <= 8; n++) {
      const a = s + n, b = s + (n + 1);
      if ((rest[a] || 0) > 0 && (rest[b] || 0) > 0) { partial++; rest[a]--; rest[b]--; }
    }
  }
  return full * 3 + partial * 2;
}

// 选出要打出的牌：最大化听牌数，其次保留结构潜力
export function aiDiscard(hand, melds) {
  let best = hand[0], bestScore = -Infinity;
  for (const t of [...new Set(hand)]) {
    const score = tingAfter(hand, melds, t) * 100 + structureAfter(hand, t) * 6 + tileValue(t, hand);
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best;
}

// 碰/杠是否划算：碰后（打一张）的最大听牌数 vs 当前听牌数
function pengWorth(hand, melds, tile) {
  const afterPeng = hand.filter(t => t !== tile);
  // 碰后需再打一张：枚举打牌取最大听牌数
  let best = 0;
  for (const d of [...new Set(afterPeng)]) {
    best = Math.max(best, tingAfter(afterPeng, melds.concat([{ type: 'peng', tile }]), d));
  }
  const now = tingNow(hand, melds);
  // 已听时只碰不破坏听牌；未听时碰后仍要有听
  if (now > 0) return best > 0;
  return best >= 1;
}

// 他人打出后：是否碰 / 杠 / 吃 / 胡
export function aiRespond(hand, melds, actions, tile) {
  if (actions.hu) return 'hu';
  if (actions.gang) return 'gang';
  if (actions.chi && actions.chi.length) {
    // 吃后仍有听牌才吃
    const afterChi = hand.filter(t => t !== actions.chi[0][0] && t !== actions.chi[0][1])
      .concat(tile);
    let best = 0;
    for (const d of [...new Set(afterChi)]) {
      best = Math.max(best, tingAfter(afterChi, melds.concat([{ type: 'chi', tile }]), d));
    }
    if (best > 0) return 'chi';
  }
  if (actions.peng) return pengWorth(hand, melds, tile) ? 'peng' : 'pass';
  return 'pass';
}

// 自己回合：自摸胡 / 暗杠 / 补杠 / 打牌
export function aiTurn(hand, melds, options) {
  if (options.hu) return { a: 'hu' };
  if (options.bugang && options.bugang.length) return { a: 'bugang', tile: options.bugang[0] };
  if (options.angang && options.angang.length) {
    for (const t of options.angang) {
      const kept = hand.filter(x => x !== t);
      // 杠后仍有听牌才杠
      let ok = false;
      for (const d of [...new Set(kept)]) {
        if (tingAfter(kept, melds, d) > 0) { ok = true; break; }
      }
      if (ok) return { a: 'angang', tile: t };
    }
  }
  return { a: 'discard', tile: aiDiscard(hand, melds) };
}
