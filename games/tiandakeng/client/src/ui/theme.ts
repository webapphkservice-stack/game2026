/** 视觉主题：关东夜局、墨绿毡面与鎏金。 */

export const C = {
  bg: 0x071310,
  feltTop: 0x1d6b53,
  feltDeep: 0x0a2a21,
  panel: 0x0d2720,
  panelLight: 0x174135,
  panelSoft: 0x112f27,
  gold: 0xf0c76b,
  goldDeep: 0xb9862f,
  goldSoft: 0x6d5322,
  cream: 0xf7f0e2,
  muted: 0x93a89e,
  dim: 0x5b6f65,
  red: 0xd9544d,
  redDeep: 0x8f2f2b,
  green: 0x46b07f,
  blue: 0x4f8fbf,
  ink: 0x101a16,
  white: 0xffffff,
  black: 0x000000,
} as const;

export const FONT =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", "Source Han Sans SC", sans-serif';
export const FONT_TITLE = '"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Noto Serif SC", serif';

export const AVATAR_COLORS = [
  0xc05a52, 0x4f7fa8, 0x6f9145, 0xb89345, 0x8a63a3, 0x3f9a92, 0xb0703f, 0x5a68b5,
];

export function shade(color: number, amount: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const mix = (value: number) =>
    Math.max(0, Math.min(255, Math.round(amount >= 0 ? value + (255 - value) * amount : value * (1 + amount))));
  return (mix(r) << 16) | (mix(g) << 8) | mix(b);
}

export function mixColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

export function formatChips(value: number): string {
  if (value >= 100000) return `${(value / 10000).toFixed(0)}万`;
  if (value >= 10000) return `${(value / 10000).toFixed(1)}万`;
  return String(value);
}

/** 估算一行文字的宽度：中文按一个字宽，ASCII 按 0.56 个字宽。 */
export function textWidth(text: string, size: number): number {
  let units = 0;
  for (const char of text) {
    units += char.charCodeAt(0) > 0x2e80 ? 1 : 0.56;
  }
  return units * size;
}
