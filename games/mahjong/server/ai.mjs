// AI 机器人决策（服务端）
import { idx, suitCounts, suitsUsed, canWin, sortTiles } from './mahjong.mjs';

const ALL = [];
for (const s of ['w', 'p', 's']) for (let n = 1; n <= 9; n++) ALL.push(s + n);

// 移除一张指定牌
function withoutOne(hand, discard) {
  const k = hand.slice();
  const j = k.indexOf(discard);
  if (j >= 0) k.splice(j, 1);
  return k;
}

// 打出 discard 后的听牌张数（进一张即胡的牌种数，考虑缺一门）
function tingAfter(hand, melds, discard) {
  const k = withoutOne(hand, discard);
  const suits = new Set();
  for (const t of k) suits.add(t[0]);
  for (const m of melds) suits.add(m.tile[0]);
  let n = 0;
  for (const t of ALL) {
    if (suits.size === 2 && !suits.has(t[0])) continue; // 进第三门无法胡
    if (k.filter(x => x === t).length >= 4) continue;
    if (canWin([...k, t])) n++;
  }
  return n;
}

// 当前 13 张手牌的直接听牌张数
function tingNow(hand, melds) {
  const suits = new Set();
  for (const t of hand) suits.add(t[0]);
  for (const m of melds) suits.add(m.tile[0]);
  let n = 0;
  for (const t of ALL) {
    if (suits.size === 2 && !suits.has(t[0])) continue;
    if (hand.filter(x => x === t).length >= 4) continue;
    if (canWin([...hand, t])) n++;
  }
  return n;
}

// 简单价值分：同听牌数时的次级取舍（保留对子/中张，先打边张孤张）
function tileValue(t, hand) {
  const c = hand.filter(x => x === t).length;
  const n = +t[1];
  let v = 0;
  if (c >= 2) v += 4;
  const suit = t[0];
  for (const d of [-1, 1]) {
    const nn = n + d;
    if (nn >= 1 && nn <= 9 && hand.includes(suit + nn)) v += 2;
  }
  if (n >= 3 && n <= 7) v += 1;
  return v;
}

// 选出要打出的牌：最大化听牌数，其次保留价值高的
export function aiDiscard(hand, melds) {
  const sc = suitCounts(hand);
  const used = suitsUsed(hand, melds);
  let pool = hand;
  if (used === 3) {
    const suits = ['w', 'p', 's'].sort((a, b) => sc[a] - sc[b]);
    pool = hand.filter(t => t[0] === suits[0]);
  }
  let best = pool[0], bestScore = -Infinity;
  for (const t of [...new Set(pool)]) {
    const score = tingAfter(pool, melds, t) * 10 + tileValue(t, pool);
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
  // 未听时不碰出第三门风险，已听时只碰不破坏听牌
  if (now > 0) return best > 0;
  return best >= 1;
}

// 他人打出后：是否碰 / 杠 / 胡
export function aiRespond(hand, melds, actions, tile) {
  if (actions.hu) return 'hu';
  if (actions.gang) return 'gang';
  if (actions.peng) {
    const sc = suitCounts(hand);
    if (suitsUsed(hand, melds) === 3) {
      // 打缺期间：碰的牌是缺门以外时，看剩余缺门张数
      const suits = ['w', 'p', 's'].sort((a, b) => sc[a] - sc[b]);
      if (hand.filter(t => t[0] === suits[0]).length > 2) return 'pass';
    }
    return pengWorth(hand, melds, tile) ? 'peng' : 'pass';
  }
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

// 换三张：选牌数最多的一门里挑 3 张（优先孤张/邻接少的）
export function aiExchange(hand) {
  const bySuit = { w: [], p: [], s: [] };
  for (const t of hand) if (bySuit[t[0]]) bySuit[t[0]].push(t);
  let best = bySuit.w;
  for (const k of ['p', 's']) if (bySuit[k].length > best.length) best = bySuit[k];
  const arr = best || [];
  const has = (n, d) => arr.some(x => +x[1] === n + d);
  const score = t => {
    const n = +t[1];
    return (has(n, -1) ? 1 : 0) + (has(n, 1) ? 1 : 0) + (has(n, -2) ? 0.5 : 0) + (has(n, 2) ? 0.5 : 0);
  };
  return arr.slice().sort((a, b) => score(a) - score(b)).slice(0, 3);
}
