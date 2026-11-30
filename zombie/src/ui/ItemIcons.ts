// ============================================================
// アイテムのアイコン：1 つずつ描き分けた絵（64×64 の小さなキャンバスに陰影つきで描き、使い回す）
//   持ち物・商人・作業台（DOM）は画像の URL、画面下のスロット（キャンバス）はそのまま描く
// ============================================================

import { ITEMS, type ItemId } from '../game/items';

type C = CanvasRenderingContext2D;
const S = 64;
/** 描く解像度（高精細な画面でもにじまないように 2 倍で描く） */
const RES = 2;

const OUT = 'rgba(8,8,6,0.85)';

function grad(c: C, x0: number, y0: number, x1: number, y1: number, a: string, b: string): CanvasGradient {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  return g;
}
function rr(c: C, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}
/** 塗って縁取り */
function fs(c: C, fill: string | CanvasGradient, lw = 2): void {
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = lw;
  c.strokeStyle = OUT;
  c.stroke();
}
function shine(c: C, x: number, y: number, w: number, h: number, a = 0.35): void {
  c.fillStyle = `rgba(255,255,255,${a})`;
  c.fillRect(x, y, w, h);
}
function ellipse(c: C, x: number, y: number, rx: number, ry: number): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

// ---------------- 弾 ----------------
function cartridge(c: C, x: number, y: number, len: number, w: number, tip: string, caseA = '#e8c060', caseB = '#9a7020'): void {
  // 薬莢
  rr(c, x - w / 2, y - len * 0.55, w, len * 0.75, 1.5);
  fs(c, grad(c, x - w / 2, 0, x + w / 2, 0, caseA, caseB), 1.5);
  // 弾頭
  c.beginPath();
  c.moveTo(x - w / 2 + 0.5, y - len * 0.55);
  c.quadraticCurveTo(x - w / 2, y - len * 0.95, x, y - len);
  c.quadraticCurveTo(x + w / 2, y - len * 0.95, x + w / 2 - 0.5, y - len * 0.55);
  c.closePath();
  fs(c, tip, 1.5);
  shine(c, x - w / 2 + 1.5, y - len * 0.5, 1.6, len * 0.6, 0.45);
}
function ammo(c: C, n: number, len: number, w: number, tip: string, band?: string): void {
  const gap = w + 3;
  const x0 = S / 2 - ((n - 1) * gap) / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * gap;
    const y = 50 + (i % 2 ? 2 : 0);
    cartridge(c, x, y, len, w, tip);
    if (band) {
      c.fillStyle = band;
      c.fillRect(x - w / 2 + 1, y - len * 0.62, w - 2, 2.5);
    }
  }
}
function shell(c: C, x: number, y: number, hull: string): void {
  rr(c, x - 6, y - 26, 12, 22, 2);
  fs(c, grad(c, x - 6, 0, x + 6, 0, hull, '#5a1a14'), 1.5);
  rr(c, x - 6.5, y - 6, 13, 7, 1.5);
  fs(c, grad(c, x - 6, 0, x + 6, 0, '#f0d080', '#9a7020'), 1.5);
  shine(c, x - 4, y - 24, 2, 17, 0.3);
}

// ---------------- 形の部品 ----------------
function bottle(c: C, x: number, y: number, w: number, h: number, glass: string, liquid: string, cap = '#e8e4d8'): void {
  rr(c, x - w / 2, y - h, w, h, 4);
  fs(c, glass);
  c.save();
  c.clip();
  c.fillStyle = liquid;
  c.fillRect(x - w / 2, y - h * 0.62, w, h);
  c.restore();
  rr(c, x - w * 0.28, y - h - 7, w * 0.56, 8, 2);
  fs(c, cap, 1.5);
  shine(c, x - w / 2 + 3, y - h + 4, 3, h - 8, 0.4);
}
function syringe(c: C, liquid: string, glow = false): void {
  c.save();
  c.translate(32, 32);
  c.rotate(-Math.PI / 4);
  if (glow) {
    c.shadowColor = liquid;
    c.shadowBlur = 10;
  }
  rr(c, -20, -6, 30, 12, 2);
  fs(c, 'rgba(220,235,240,0.85)');
  c.shadowBlur = 0;
  c.fillStyle = liquid;
  c.fillRect(-18, -4, 22, 8);
  // 目盛り
  c.strokeStyle = 'rgba(0,0,0,0.4)';
  c.lineWidth = 1;
  for (let i = -14; i < 6; i += 5) {
    c.beginPath();
    c.moveTo(i, -6);
    c.lineTo(i, -2);
    c.stroke();
  }
  // 押し子・針
  rr(c, -28, -2, 9, 4, 1);
  fs(c, '#d8d0c0', 1.5);
  rr(c, -31, -6, 3, 12, 1);
  fs(c, '#d8d0c0', 1.5);
  c.strokeStyle = '#c8ccd0';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(10, 0);
  c.lineTo(25, 0);
  c.stroke();
  c.restore();
}
function bowl(c: C, soup: string, garnish: string[]): void {
  // 湯気
  c.strokeStyle = 'rgba(235,235,225,0.55)';
  c.lineWidth = 2;
  for (const x of [24, 32, 40]) {
    c.beginPath();
    c.moveTo(x, 20);
    c.bezierCurveTo(x - 4, 15, x + 4, 11, x, 6);
    c.stroke();
  }
  // 器
  c.beginPath();
  c.moveTo(8, 32);
  c.quadraticCurveTo(10, 54, 32, 55);
  c.quadraticCurveTo(54, 54, 56, 32);
  c.closePath();
  fs(c, grad(c, 0, 32, 0, 56, '#c86a3c', '#6a2a14'));
  ellipse(c, 32, 32, 24, 7);
  fs(c, soup, 1.5);
  garnish.forEach((g, i) => {
    c.fillStyle = g;
    ellipse(c, 22 + i * 9, 31 + (i % 2), 3.2, 2.2);
    c.fill();
  });
  shine(c, 13, 37, 3, 8, 0.25);
}

// ---------------- 武器（部品ごとに描いた横向きの絵。長物は少し斜めに） ----------------
const STEEL = ['#9aa2ac', '#5a6068', '#2a2d32'];
const POLY = ['#4a4c50', '#2a2b2e', '#141516'];
const WOOD = ['#c48450', '#8a5228', '#4e2a12'];
const TAN = ['#c2ad80', '#8e7a52', '#54462c'];
function vg(c: C, y0: number, y1: number, col: string[]): CanvasGradient {
  const g = c.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, col[0]);
  g.addColorStop(0.45, col[1]);
  g.addColorStop(1, col[2]);
  return g;
}
function poly(c: C, pts: number[], fill: string | CanvasGradient, lw = 1.4): void {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
  fs(c, fill, lw);
}
function box(c: C, x: number, y: number, w: number, h: number, col: string[], r = 1, lw = 1.4): void {
  rr(c, x, y, w, h, r);
  fs(c, vg(c, y, y + h, col), lw);
}
/** 縦の刻み（溝・レールの歯） */
function ticks(c: C, x0: number, x1: number, y0: number, y1: number, step: number, col = 'rgba(0,0,0,0.55)', lw = 0.9): void {
  c.strokeStyle = col;
  c.lineWidth = lw;
  c.beginPath();
  for (let x = x0; x <= x1; x += step) {
    c.moveTo(x, y0);
    c.lineTo(x, y1);
  }
  c.stroke();
}
function hl(c: C, x0: number, x1: number, y: number, a = 0.5, lw = 0.9): void {
  c.strokeStyle = `rgba(255,255,255,${a})`;
  c.lineWidth = lw;
  c.beginPath();
  c.moveTo(x0, y);
  c.lineTo(x1, y);
  c.stroke();
}
/** 用心鉄（引き金の囲い）と引き金 */
function guard(c: C, x0: number, x1: number, y: number, d: number): void {
  c.beginPath();
  c.moveTo(x0, y);
  c.lineTo(x0, y + d * 0.6);
  c.quadraticCurveTo(x0, y + d, x0 + (x1 - x0) * 0.4, y + d);
  c.lineTo(x1, y + d * 0.8);
  c.lineTo(x1, y);
  c.lineWidth = 3.2;
  c.strokeStyle = OUT;
  c.stroke();
  c.lineWidth = 1.6;
  c.strokeStyle = '#3a3c40';
  c.stroke();
  c.beginPath();
  c.moveTo(x0 + (x1 - x0) * 0.55, y);
  c.quadraticCurveTo(x0 + (x1 - x0) * 0.45, y + d * 0.5, x0 + (x1 - x0) * 0.6, y + d * 0.75);
  c.lineWidth = 1.6;
  c.strokeStyle = '#121212';
  c.stroke();
}
/** 木目 */
function grain(c: C, pts: number[][]): void {
  c.strokeStyle = 'rgba(40,18,6,0.35)';
  c.lineWidth = 0.8;
  for (const p of pts) {
    c.beginPath();
    c.moveTo(p[0], p[1]);
    c.quadraticCurveTo(p[2], p[3], p[4], p[5]);
    c.stroke();
  }
}
/** スコープ（x: 接眼側の端, y: 筒の中心, len: 長さ） */
function scope(c: C, x: number, y: number, len: number, body = STEEL): void {
  // 台座
  box(c, x + len * 0.28, y + 2, 3, 4.5, POLY, 0.5, 1.1);
  box(c, x + len * 0.62, y + 2, 3, 4.5, POLY, 0.5, 1.1);
  // 接眼・筒・対物
  poly(c, [x, y - 3.6, x + len * 0.2, y - 2.6, x + len * 0.2, y + 2.6, x, y + 3.6], vg(c, y - 4, y + 4, POLY), 1.2);
  box(c, x + len * 0.18, y - 2.6, len * 0.6, 5.2, POLY, 1.5, 1.2);
  poly(c, [x + len * 0.76, y - 2.6, x + len * 0.88, y - 4.6, x + len, y - 4.6, x + len, y + 4.6, x + len * 0.88, y + 4.6, x + len * 0.76, y + 2.6], vg(c, y - 5, y + 5, POLY), 1.2);
  // 調整ノブ
  box(c, x + len * 0.42, y - 5.4, 4, 3, body, 0.6, 1);
  hl(c, x + len * 0.2, x + len * 0.76, y - 1.4, 0.4, 0.9);
  // レンズの光
  c.fillStyle = '#7ec8f0';
  rr(c, x + len - 1.6, y - 3.4, 1.8, 6.8, 0.8);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.8)';
  c.fillRect(x + len - 1.2, y - 2.6, 0.8, 2);
}

function pistol(c: C): void {
  // 握り（フレーム）
  c.beginPath();
  c.moveTo(7, 26);
  c.lineTo(56, 26);
  c.lineTo(56, 31);
  c.lineTo(31, 31);
  c.lineTo(26, 33);
  c.lineTo(23, 52);
  c.quadraticCurveTo(22.5, 55, 19, 55);
  c.lineTo(8, 55);
  c.quadraticCurveTo(4.5, 55, 5, 51);
  c.lineTo(9, 32);
  c.closePath();
  fs(c, vg(c, 26, 55, POLY), 1.6);
  // 握りのすべり止め
  c.save();
  c.clip();
  c.fillStyle = 'rgba(255,255,255,0.08)';
  for (let y = 35; y < 54; y += 2.4) for (let x = 6 + (y % 4.8 > 2 ? 1.2 : 0); x < 24; x += 2.4) c.fillRect(x - ((y - 35) * 0.2), y, 1.1, 1.1);
  c.restore();
  // 弾倉の底
  box(c, 6, 53.5, 16, 3, POLY, 1, 1.2);
  // フレーム前のレール
  ticks(c, 40, 54, 28, 30.5, 2.6);
  guard(c, 26, 38, 31, 8);
  // スライド
  box(c, 5, 14, 52, 12.5, STEEL, 1.8, 1.6);
  // 前後の照準
  box(c, 51, 11.5, 3, 3, POLY, 0.4, 1);
  box(c, 7, 11.5, 5, 3, POLY, 0.4, 1);
  // 銃口
  c.fillStyle = '#0c0c0c';
  rr(c, 55.6, 17.5, 2, 4, 0.6);
  c.fill();
  // 後ろの刻み・排莢口
  ticks(c, 9, 18, 16.5, 24, 2, 'rgba(0,0,0,0.6)', 1);
  rr(c, 30, 16, 11, 4.5, 0.8);
  fs(c, '#16181a', 1);
  hl(c, 7, 55, 15.6, 0.55, 1.1);
  c.strokeStyle = 'rgba(0,0,0,0.35)';
  c.lineWidth = 0.8;
  c.beginPath();
  c.moveTo(6, 23.5);
  c.lineTo(56, 23.5);
  c.stroke();
}

function smg(c: C): void {
  // 伸縮の銃床（細い棒 2 本と肩当て）
  box(c, 6, 12.5, 22, 2.6, STEEL, 1, 1.1);
  box(c, 6, 19, 22, 2.6, STEEL, 1, 1.1);
  box(c, 2, 9, 5.5, 16, POLY, 1.5, 1.3);
  // 弾倉（前にそった形）
  c.beginPath();
  c.moveTo(54, 19);
  c.lineTo(61, 19);
  c.quadraticCurveTo(63, 30, 68, 40);
  c.lineTo(61.5, 42);
  c.quadraticCurveTo(56, 31, 54, 19);
  c.closePath();
  fs(c, vg(c, 19, 42, POLY), 1.4);
  ticks(c, 57, 57, 22, 34, 3, 'rgba(255,255,255,0.12)', 1);
  // 握り
  poly(c, [33, 20, 42, 20, 41, 23, 38.5, 37, 31, 37, 32, 23], vg(c, 20, 37, POLY), 1.4);
  guard(c, 41, 51, 20, 6.5);
  // 機関部
  box(c, 26, 9.5, 36, 10.5, STEEL, 1.6, 1.5);
  // 上のコッキング筒・照門・照星
  box(c, 46, 7, 32, 3.5, STEEL, 1.2, 1.1);
  c.beginPath();
  c.arc(31, 8.2, 2.6, 0, Math.PI * 2);
  fs(c, '#2a2c30', 1.1);
  c.beginPath();
  c.arc(75, 5.6, 2.6, Math.PI, 0);
  c.lineWidth = 2.6;
  c.strokeStyle = OUT;
  c.stroke();
  c.lineWidth = 1.2;
  c.strokeStyle = '#5a6068';
  c.stroke();
  // 前の握り（溝つき）
  poly(c, [62, 10.5, 80, 11.5, 80, 18.5, 62, 20.5], vg(c, 10, 21, POLY), 1.4);
  ticks(c, 65, 78, 12.5, 18.5, 2.4, 'rgba(0,0,0,0.7)', 1);
  // 銃身
  box(c, 80, 12.6, 9, 4, STEEL, 0.6, 1.1);
  box(c, 87, 11.8, 4, 5.6, POLY, 0.6, 1.1);
  hl(c, 28, 60, 11.2, 0.5, 1);
  rr(c, 46, 12.5, 8, 3.5, 0.6);
  fs(c, '#141618', 0.8);
}

function rifle(c: C, furn = POLY, dmr = false): void {
  const end = dmr ? 104 : 98;
  // 銃床
  c.beginPath();
  c.moveTo(1, 9);
  c.lineTo(5, 8.5);
  c.lineTo(24, 12.5);
  c.lineTo(24, 20.5);
  c.lineTo(5, 26.5);
  c.lineTo(1, 26.5);
  c.closePath();
  fs(c, vg(c, 8, 27, furn), 1.5);
  box(c, 0, 8.5, 3, 18.5, POLY, 0.8, 1.2);
  if (dmr) box(c, 7, 6, 14, 4, furn, 1.4, 1.1);
  box(c, 22, 12.5, 7, 5.5, POLY, 0.8, 1.2);
  // 弾倉（少しそる）
  c.beginPath();
  c.moveTo(40, 21);
  c.lineTo(48, 21);
  c.quadraticCurveTo(48.5, 30, 51, 37);
  c.lineTo(43, 38.5);
  c.quadraticCurveTo(41, 30, 40, 21);
  c.closePath();
  fs(c, vg(c, 21, 39, dmr ? POLY : STEEL), 1.4);
  ticks(c, 44, 46, 24, 34, 2, 'rgba(0,0,0,0.4)', 0.9);
  // 握り
  poly(c, [29, 20.5, 37, 20.5, 35.5, 23, 32, 35, 24.5, 34, 28.5, 23], vg(c, 20, 35, furn), 1.4);
  guard(c, 36, 41, 22, 5);
  // 下の機関部・上の機関部
  poly(c, [27, 16.5, 52, 16.5, 52, 21.5, 46, 22.5, 36, 22.5, 28, 21], vg(c, 16, 23, POLY), 1.3);
  box(c, 27, 9.5, 26, 7.5, STEEL, 1.2, 1.4);
  // 上のレール（歯つき）
  box(c, 29, 6.5, 30, 3.2, POLY, 0.4, 1.1);
  ticks(c, 31, 57, 6.8, 9.2, 2.2, 'rgba(255,255,255,0.18)', 0.9);
  // 排莢口・前の握り（通気の穴）
  rr(c, 38, 11.5, 8, 3, 0.5);
  fs(c, '#121416', 0.8);
  const hg = dmr ? 84 : 78;
  box(c, 53, 9, hg - 53, 9.5, furn, 1.8, 1.4);
  c.fillStyle = 'rgba(0,0,0,0.6)';
  for (let x = 57; x < hg - 3; x += 4.5) {
    rr(c, x, 11.5, 2.8, 4.5, 1.3);
    c.fill();
  }
  hl(c, 55, hg - 2, 10.3, 0.25, 0.9);
  // 銃身・照星・銃口
  box(c, hg, 11.8, end - hg - 5, 3.2, STEEL, 0.6, 1.1);
  if (!dmr) poly(c, [hg + 2, 11.8, hg + 4, 4, hg + 6.5, 4, hg + 8, 11.8], vg(c, 4, 12, POLY), 1.1);
  box(c, end - 6, 10.6, 6, 5.6, POLY, 0.6, 1.1);
  ticks(c, end - 4.5, end - 1, 11.6, 15.2, 1.8, 'rgba(255,255,255,0.2)', 0.8);
  hl(c, 29, 52, 10.6, 0.55, 1);
  if (dmr) {
    scope(c, 26, 1.5, 32);
    // たたんだ二脚
    box(c, 70, 18.5, 14, 2, STEEL, 0.8, 1);
  } else {
    // 槓桿
    box(c, 24.5, 9.8, 4, 2.4, STEEL, 0.4, 1);
  }
}

function shotgun(c: C): void {
  // 木の銃床（握りの曲線つき）
  c.beginPath();
  c.moveTo(1, 9);
  c.lineTo(5, 8);
  c.quadraticCurveTo(18, 12, 28, 13);
  c.lineTo(31, 13);
  c.lineTo(32, 21);
  c.quadraticCurveTo(26, 21, 23, 24);
  c.lineTo(5, 28);
  c.lineTo(1, 28);
  c.closePath();
  fs(c, vg(c, 8, 28, WOOD), 1.5);
  grain(c, [
    [6, 14, 16, 16, 28, 15.5],
    [6, 19, 14, 20, 24, 19.5],
    [6, 24, 12, 23.5, 20, 22.5],
  ]);
  box(c, 0, 8, 3.2, 20.5, POLY, 0.8, 1.2);
  guard(c, 34, 45, 21, 5.5);
  // 機関部
  box(c, 30, 10.5, 19, 11, STEEL, 1.4, 1.5);
  rr(c, 36, 13, 9, 3.5, 0.5);
  fs(c, '#141618', 0.8);
  hl(c, 32, 48, 11.8, 0.5, 1);
  // 弾倉の筒・銃身
  box(c, 48, 15, 44, 4, ['#6a7078', '#3a3e44', '#1e2024'], 1.5, 1.2);
  box(c, 48, 10.5, 54, 4.2, STEEL, 1.5, 1.3);
  hl(c, 50, 100, 11.6, 0.55, 0.9);
  c.fillStyle = '#e8e0c0';
  c.beginPath();
  c.arc(99.5, 9.8, 1.2, 0, Math.PI * 2);
  c.fill();
  // ポンプ（溝つきの木）
  box(c, 60, 13.5, 20, 7.5, WOOD, 2.5, 1.4);
  ticks(c, 63, 77, 15, 19.5, 2.4, 'rgba(40,18,6,0.6)', 1);
}

function hunting(c: C): void {
  // 銃床（1 枚の木）
  c.beginPath();
  c.moveTo(1, 11);
  c.lineTo(5, 9.5);
  c.quadraticCurveTo(16, 13, 26, 15);
  c.lineTo(84, 15);
  c.lineTo(86, 17);
  c.lineTo(84, 19.5);
  c.lineTo(46, 20.5);
  c.lineTo(42, 21);
  c.quadraticCurveTo(38, 22, 37, 27);
  c.lineTo(32, 27);
  c.quadraticCurveTo(31, 22, 28, 21.5);
  c.lineTo(5, 28.5);
  c.lineTo(1, 28.5);
  c.closePath();
  fs(c, vg(c, 9, 29, WOOD), 1.5);
  grain(c, [
    [6, 15, 16, 17, 27, 17.5],
    [6, 21, 14, 21.5, 24, 21],
    [50, 17, 66, 16.6, 82, 17.4],
  ]);
  hl(c, 30, 83, 16, 0.25, 0.9);
  box(c, 0, 9.5, 3.4, 19.5, POLY, 0.8, 1.2);
  guard(c, 39, 47, 20.5, 4.5);
  // 銃身・機関部
  box(c, 52, 12.2, 50, 3, STEEL, 0.6, 1.1);
  box(c, 30, 11, 23, 5, STEEL, 1.2, 1.3);
  hl(c, 32, 100, 12.6, 0.5, 0.9);
  // ボルトの取っ手
  c.beginPath();
  c.moveTo(34, 14);
  c.lineTo(31, 21);
  c.lineWidth = 2.6;
  c.strokeStyle = OUT;
  c.stroke();
  c.lineWidth = 1.3;
  c.strokeStyle = '#8a9098';
  c.stroke();
  c.beginPath();
  c.arc(30.6, 22, 2, 0, Math.PI * 2);
  fs(c, vg(c, 20, 24, STEEL), 1);
  scope(c, 30, 4.5, 38);
}

function weapon(c: C, id: string): void {
  if (id === 'pistol') {
    c.translate(32, 33);
    c.rotate(-0.08);
    c.scale(0.98, 0.98);
    c.translate(-30, -34);
    pistol(c);
    return;
  }
  const len = id === 'smg' ? 92 : id === 'dmr' ? 105 : 103;
  const k = id === 'smg' ? 0.69 : 0.645;
  c.translate(32.5, 34);
  c.rotate(-0.58);
  c.scale(k, k);
  c.translate(-len / 2, -20);
  if (id === 'smg') smg(c);
  else if (id === 'rifle') rifle(c);
  else if (id === 'dmr') rifle(c, TAN, true);
  else if (id === 'shotgun') shotgun(c);
  else if (id === 'hunting') hunting(c);
}

// ---------------- 1 つずつの絵 ----------------
const DRAW: Partial<Record<ItemId, (c: C) => void>> = {
  ammo9: (c) => ammo(c, 4, 30, 9, grad(c, 0, 26, 0, 40, '#e0905a', '#8a4420') as unknown as string),
  ammo9ap: (c) => ammo(c, 4, 30, 9, '#2a2c30', '#58b050'),
  ammo762: (c) => ammo(c, 3, 42, 10, grad(c, 0, 14, 0, 30, '#e0905a', '#8a4420') as unknown as string),
  ammo762ap: (c) => ammo(c, 3, 42, 10, '#2a2c30', '#58b050'),
  shells: (c) => {
    shell(c, 20, 52, '#c03a2a');
    shell(c, 33, 54, '#c03a2a');
    shell(c, 46, 52, '#c03a2a');
  },
  slug: (c) => {
    shell(c, 24, 52, '#3a6a9a');
    shell(c, 40, 52, '#3a6a9a');
    c.fillStyle = '#9aa0a8';
    ellipse(c, 24, 27, 4, 2.5);
    c.fill();
    ellipse(c, 40, 27, 4, 2.5);
    c.fill();
  },
  bandage: (c) => {
    // 巻いた包帯
    ellipse(c, 26, 36, 16, 16);
    fs(c, grad(c, 10, 20, 42, 52, '#faf6ec', '#c8c0aa'));
    ellipse(c, 26, 36, 6, 6);
    fs(c, '#a89e88', 1.5);
    c.beginPath();
    c.moveTo(38, 46);
    c.lineTo(58, 52);
    c.lineTo(56, 58);
    c.lineTo(34, 51);
    c.closePath();
    fs(c, '#eee8da');
    c.strokeStyle = 'rgba(160,150,130,0.6)';
    c.lineWidth = 1;
    for (const r of [10, 13]) {
      ellipse(c, 26, 36, r, r);
      c.stroke();
    }
  },
  medkit: (c) => {
    rr(c, 8, 18, 48, 36, 5);
    fs(c, grad(c, 0, 18, 0, 54, '#e0e0d8', '#9a9a90'));
    rr(c, 24, 11, 16, 9, 3);
    c.lineWidth = 3;
    c.strokeStyle = OUT;
    c.stroke();
    c.fillStyle = '#c8282a';
    c.fillRect(27, 26, 10, 22);
    c.fillRect(21, 32, 22, 10);
    shine(c, 11, 21, 42, 3, 0.4);
  },
  stim: (c) => syringe(c, '#f0c030'),
  antitox: (c) => syringe(c, '#58c060'),
  abx: (c) => {
    // 錠剤のシート
    rr(c, 10, 14, 44, 36, 4);
    fs(c, grad(c, 0, 14, 0, 50, '#d8dce0', '#8a9096'));
    for (let r = 0; r < 2; r++)
      for (let k = 0; k < 3; k++) {
        ellipse(c, 19 + k * 13, 25 + r * 15, 5, 5);
        fs(c, grad(c, 0, 20 + r * 15, 0, 30 + r * 15, '#ffffff', '#c8d0e8'), 1.2);
      }
    c.fillStyle = '#3a7ac0';
    c.fillRect(10, 46, 44, 4);
  },
  painkiller: (c) => bottle(c, 32, 56, 26, 34, grad(c, 0, 20, 0, 56, '#f4f0e8', '#b8b0a0') as unknown as string, 'rgba(0,0,0,0)', '#d84a3a'),
  herbs: (c) => {
    c.strokeStyle = '#3a5a20';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(32, 58);
    c.quadraticCurveTo(30, 40, 32, 18);
    c.stroke();
    for (const [x, y, a, s] of [[32, 22, -0.6, 1], [32, 30, 0.7, 1], [31, 40, -0.8, 0.9], [31, 47, 0.8, 0.8]] as const) {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      ellipse(c, 10 * s, 0, 11 * s, 5 * s);
      fs(c, grad(c, 0, -5, 0, 5, '#9ad060', '#3a7a28'), 1.5);
      c.restore();
    }
  },
  splint: (c) => {
    for (const x of [20, 40]) {
      rr(c, x - 5, 8, 10, 48, 2);
      fs(c, grad(c, x - 5, 0, x + 5, 0, '#d8a868', '#8a5a2a'));
    }
    for (const y of [20, 38]) {
      rr(c, 12, y, 40, 8, 2);
      fs(c, '#ece6d6', 1.5);
    }
  },
  salve: (c) => {
    rr(c, 12, 28, 40, 24, 6);
    fs(c, grad(c, 0, 28, 0, 52, '#7ab858', '#2e5a22'));
    rr(c, 10, 20, 44, 11, 4);
    fs(c, grad(c, 0, 20, 0, 31, '#d8d4c8', '#8a867a'));
    c.fillStyle = '#f4f0e0';
    c.fillRect(20, 36, 24, 10);
  },
  can: (c) => {
    rr(c, 16, 14, 32, 40, 4);
    fs(c, grad(c, 16, 0, 48, 0, '#d8dce0', '#7a8088'));
    c.fillStyle = '#d06a2a';
    c.fillRect(16, 22, 32, 24);
    c.fillStyle = '#f0d090';
    ellipse(c, 32, 34, 8, 6);
    c.fill();
    ellipse(c, 32, 14, 16, 4);
    fs(c, '#b8bcc0', 1.5);
    shine(c, 20, 16, 3, 36, 0.3);
  },
  mre: (c) => {
    c.beginPath();
    c.moveTo(12, 14);
    c.lineTo(52, 14);
    c.lineTo(50, 56);
    c.lineTo(14, 56);
    c.closePath();
    fs(c, grad(c, 0, 14, 0, 56, '#9a8a5a', '#5a4e2e'));
    c.fillStyle = '#2a2418';
    c.fillRect(12, 14, 40, 6);
    c.fillStyle = '#e8e0c0';
    c.font = 'bold 10px sans-serif';
    c.textAlign = 'center';
    c.fillText('MRE', 32, 40);
  },
  water: (c) => bottle(c, 32, 58, 24, 40, 'rgba(190,225,245,0.55)', 'rgba(70,150,220,0.75)', '#3a7ac0'),
  stew: (c) => bowl(c, '#9a4a20', ['#e09040', '#5a8a30', '#e09040']),
  tea: (c) => {
    c.strokeStyle = 'rgba(235,235,225,0.55)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(28, 20);
    c.bezierCurveTo(24, 14, 32, 10, 28, 4);
    c.stroke();
    rr(c, 12, 24, 32, 30, 6);
    fs(c, grad(c, 12, 0, 44, 0, '#f0ece4', '#a8a090'));
    ellipse(c, 28, 25, 16, 4);
    fs(c, '#7a9a3a', 1.5);
    c.beginPath();
    c.arc(46, 38, 7, -Math.PI / 2, Math.PI / 2);
    c.lineWidth = 4;
    c.strokeStyle = '#c8c0b0';
    c.stroke();
  },
  scrap: (c) => {
    c.save();
    c.translate(30, 34);
    c.rotate(-0.3);
    rr(c, -20, -10, 34, 18, 2);
    fs(c, grad(c, 0, -10, 0, 8, '#a0a4a8', '#4a4e52'));
    c.restore();
    c.save();
    c.translate(36, 40);
    c.rotate(0.5);
    rr(c, -14, -5, 28, 10, 2);
    fs(c, grad(c, 0, -5, 0, 5, '#b07040', '#6a3818'));
    c.restore();
    for (const [x, y] of [[18, 48], [46, 22]]) {
      ellipse(c, x, y, 5, 5);
      fs(c, '#8a8e92', 1.5);
      ellipse(c, x, y, 2, 2);
      c.fillStyle = '#2a2c2e';
      c.fill();
    }
  },
  cloth: (c) => {
    for (const [y, col] of [[40, '#6a7a9a'], [30, '#9a5a4a'], [20, '#c8b88a']] as const) {
      rr(c, 10, y, 44, 12, 3);
      fs(c, col);
      c.strokeStyle = 'rgba(255,255,255,0.2)';
      c.lineWidth = 1;
      c.setLineDash([3, 3]);
      c.beginPath();
      c.moveTo(13, y + 6);
      c.lineTo(51, y + 6);
      c.stroke();
      c.setLineDash([]);
    }
  },
  gunpowder: (c) => {
    rr(c, 14, 16, 36, 40, 4);
    fs(c, grad(c, 14, 0, 50, 0, '#3a3a36', '#141412'));
    rr(c, 18, 10, 28, 8, 2);
    fs(c, '#5a5a54', 1.5);
    c.fillStyle = '#e0a33a';
    c.beginPath();
    c.moveTo(32, 24);
    c.lineTo(40, 44);
    c.lineTo(24, 44);
    c.closePath();
    c.fill();
    c.fillStyle = '#141412';
    c.font = 'bold 12px sans-serif';
    c.textAlign = 'center';
    c.fillText('!', 32, 42);
  },
  parts: (c) => {
    // 歯車とばね
    c.save();
    c.translate(26, 30);
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 13 : 17;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    fs(c, grad(c, -17, -17, 17, 17, '#b8bcc0', '#4a4e52'));
    ellipse(c, 0, 0, 5, 5);
    c.fillStyle = '#1a1c1e';
    c.fill();
    c.restore();
    c.strokeStyle = '#c8a040';
    c.lineWidth = 3;
    c.beginPath();
    for (let i = 0; i <= 6; i++) c.lineTo(40 + (i % 2 ? 8 : 0), 34 + i * 4);
    c.stroke();
  },
  chem: (c) => {
    c.beginPath();
    c.moveTo(26, 10);
    c.lineTo(38, 10);
    c.lineTo(38, 26);
    c.lineTo(52, 54);
    c.lineTo(12, 54);
    c.lineTo(26, 26);
    c.closePath();
    fs(c, 'rgba(200,230,240,0.55)');
    c.save();
    c.clip();
    c.fillStyle = 'rgba(150,90,200,0.85)';
    c.fillRect(0, 36, S, 30);
    c.restore();
    c.fillStyle = 'rgba(255,255,255,0.7)';
    ellipse(c, 28, 44, 2, 2);
    c.fill();
    ellipse(c, 36, 48, 1.5, 1.5);
    c.fill();
  },
  electronics: (c) => {
    rr(c, 8, 14, 48, 36, 3);
    fs(c, grad(c, 0, 14, 0, 50, '#3a8a4a', '#1a4a22'));
    c.strokeStyle = '#d8b050';
    c.lineWidth = 1.5;
    for (const [x0, y0, x1, y1] of [[12, 22, 30, 22], [30, 22, 30, 40], [16, 44, 48, 44], [40, 18, 40, 30]]) {
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.stroke();
    }
    rr(c, 32, 26, 16, 12, 1);
    fs(c, '#1a1a1c', 1.5);
    for (const [x, y] of [[14, 30], [20, 36]]) {
      rr(c, x, y, 6, 4, 1);
      fs(c, '#c8b070', 1);
    }
  },
  tools: (c) => {
    // スパナとドライバー
    c.save();
    c.translate(32, 32);
    c.rotate(-Math.PI / 4);
    rr(c, -4, -22, 8, 40, 2);
    fs(c, grad(c, -4, 0, 4, 0, '#c8ccd0', '#6a6e72'));
    c.beginPath();
    c.arc(0, -24, 9, Math.PI * 0.2, Math.PI * 0.8, true);
    c.lineWidth = 7;
    c.strokeStyle = '#9a9ea2';
    c.stroke();
    c.restore();
    c.save();
    c.translate(32, 32);
    c.rotate(Math.PI / 4);
    rr(c, -5, 4, 10, 20, 3);
    fs(c, grad(c, -5, 0, 5, 0, '#e05a3a', '#8a2a18'));
    rr(c, -1.5, -22, 3, 27, 1);
    fs(c, '#c8ccd0', 1.2);
    c.restore();
  },
  fuel: (c) => {
    rr(c, 12, 14, 40, 44, 5);
    fs(c, grad(c, 12, 0, 52, 0, '#d84a2a', '#7a1a0a'));
    rr(c, 36, 6, 10, 10, 2);
    fs(c, '#3a3a36', 1.5);
    c.strokeStyle = 'rgba(0,0,0,0.35)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(16, 18);
    c.lineTo(48, 54);
    c.moveTo(48, 18);
    c.lineTo(16, 54);
    c.stroke();
    rr(c, 18, 9, 14, 6, 3);
    c.lineWidth = 3;
    c.strokeStyle = '#5a1a0a';
    c.stroke();
  },
  scope: (c) => {
    c.translate(32, 32);
    c.rotate(-0.22);
    c.translate(-32, -32);
    // 台座（レールに留める）
    for (const x of [20, 38]) {
      box(c, x - 1, 36, 8, 7, POLY, 1, 1.3);
      box(c, x - 3, 42, 12, 4, POLY, 0.8, 1.2);
      c.beginPath();
      c.arc(x + 3, 44, 1.6, 0, Math.PI * 2);
      fs(c, vg(c, 42, 46, STEEL), 0.8);
    }
    // 接眼（ゴム）
    poly(c, [3, 21, 15, 23.5, 15, 40.5, 3, 43], vg(c, 21, 43, POLY), 1.5);
    ticks(c, 6, 12, 24, 40, 3, 'rgba(255,255,255,0.1)', 1);
    // 筒
    box(c, 14, 24.5, 32, 15, ['#5a5e66', '#2e3136', '#121316'], 4, 1.5);
    hl(c, 16, 44, 27.5, 0.4, 1.2);
    // 対物（広がる）
    poly(c, [45, 24.5, 50, 19, 61, 19, 61, 45, 50, 45, 45, 39.5], vg(c, 19, 45, ['#5a5e66', '#2e3136', '#121316']), 1.5);
    hl(c, 51, 60, 21.5, 0.35, 1.1);
    // 調整ノブ（上と横）
    box(c, 26, 15, 8, 9.5, POLY, 1.2, 1.3);
    ticks(c, 27.5, 33, 16, 23, 1.6, 'rgba(255,255,255,0.15)', 0.8);
    c.beginPath();
    c.arc(30, 32, 4.5, 0, Math.PI * 2);
    fs(c, vg(c, 27, 37, POLY), 1.2);
    // レンズ
    c.beginPath();
    c.ellipse(61, 32, 2.6, 11.5, 0, 0, Math.PI * 2);
    fs(c, grad(c, 58, 21, 64, 43, '#9adcff', '#1a4a7a'), 1.2);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.beginPath();
    c.ellipse(61.4, 26, 0.9, 3, 0, 0, Math.PI * 2);
    c.fill();
  },
  holo: (c) => {
    // 斜め後ろから見た形：前へ長い本体の上に、横長で筒抜けの窓（フード）
    const D = ['#5a5e66', '#2e3136', '#141516'];
    const SIDE = ['#3a3d42', '#202226', '#0e0f10'];
    // 土台（レール留め）
    poly(c, [4, 48, 41, 48, 62, 34, 62, 38.5, 41, 53, 4, 53], vg(c, 34, 53, POLY), 1.4);
    ticks(c, 7, 39, 50, 52, 3, 'rgba(255,255,255,0.15)', 0.9);
    // 本体：横・上・後ろの面
    poly(c, [40, 40, 60, 27, 60, 35, 40, 48], vg(c, 27, 48, SIDE), 1.4);
    poly(c, [6, 40, 26, 27, 60, 27, 40, 40], grad(c, 0, 27, 0, 40, '#7a8088', '#4a4e54'), 1.4);
    box(c, 6, 40, 34, 8, D, 1, 1.4);
    box(c, 12, 42, 5, 4, POLY, 1, 0.9);
    box(c, 19, 42, 5, 4, POLY, 1, 0.9);
    c.beginPath();
    c.arc(54, 33.5, 1.8, 0, Math.PI * 2);
    fs(c, vg(c, 31, 36, STEEL), 0.9);
    // フード：横と上の薄い板
    poly(c, [40, 18, 48, 13, 48, 35, 40, 40], vg(c, 10, 40, SIDE), 1.4);
    poly(c, [6, 18, 14, 13, 48, 13, 40, 18], grad(c, 0, 13, 0, 18, '#8a9098', '#4a4e54'), 1.4);
    hl(c, 16, 46, 14, 0.35, 0.9);
    // 窓の中：筒の内壁（暗い）・向こうの出口のガラス
    rr(c, 10, 21, 26, 19, 1.2);
    c.save();
    c.clip();
    c.fillStyle = '#121416';
    c.fillRect(8, 19, 30, 23);
    c.fillStyle = grad(c, 18, 16, 44, 35, 'rgba(140,220,240,0.85)', 'rgba(40,115,130,0.9)');
    c.fillRect(18, 16, 26, 19);
    c.strokeStyle = 'rgba(0,0,0,0.65)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(10, 40);
    c.lineTo(18, 35);
    c.lineTo(18, 16);
    c.moveTo(18, 35);
    c.lineTo(44, 35);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.4)';
    c.beginPath();
    c.moveTo(18, 29);
    c.lineTo(30, 16);
    c.lineTo(34, 16);
    c.lineTo(18, 33);
    c.closePath();
    c.fill();
    // 赤い照準（輪と点）
    c.shadowColor = '#ff2a1a';
    c.shadowBlur = 6;
    c.strokeStyle = '#ff5040';
    c.lineWidth = 1.3;
    c.beginPath();
    c.arc(27.5, 28, 4.6, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#ff7060';
    c.beginPath();
    c.arc(27.5, 28, 1.3, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;
    c.restore();
    // 手前の枠（細い）
    c.beginPath();
    c.roundRect(6, 18, 34, 23, 2);
    c.roundRect(10, 21, 26, 19, 1.2);
    c.fillStyle = vg(c, 18, 41, D);
    c.fill('evenodd');
    c.lineWidth = 1.4;
    c.strokeStyle = OUT;
    c.stroke();
    hl(c, 8, 38, 19.4, 0.5, 1);
  },
  suppressor: (c) => {
    c.translate(32, 32);
    c.rotate(-0.45);
    c.translate(-32, -32);
    // 根元（ねじ）
    box(c, 1, 27.5, 9, 9, STEEL, 1, 1.3);
    ticks(c, 2.5, 9, 28.5, 35.5, 1.5, 'rgba(0,0,0,0.55)', 0.8);
    // 本体
    const body = ['#5a5e66', '#2a2d32', '#0e0f11'];
    box(c, 9, 21, 48, 22, body, 4, 1.6);
    // 継ぎ目と刻み
    c.strokeStyle = 'rgba(0,0,0,0.7)';
    c.lineWidth = 1.2;
    c.beginPath();
    for (const x of [16, 50]) {
      c.moveTo(x, 21.5);
      c.lineTo(x, 42.5);
    }
    c.stroke();
    ticks(c, 10.5, 15, 22.5, 41.5, 1.5, 'rgba(255,255,255,0.12)', 0.8);
    ticks(c, 51.5, 56, 22.5, 41.5, 1.5, 'rgba(255,255,255,0.12)', 0.8);
    hl(c, 12, 54, 24.5, 0.45, 1.4);
    hl(c, 12, 54, 26.5, 0.15, 1);
    // 先端（銃口の穴）
    c.beginPath();
    c.ellipse(57.5, 32, 3, 10.5, 0, 0, Math.PI * 2);
    fs(c, vg(c, 21, 43, body), 1.3);
    c.fillStyle = '#050505';
    c.beginPath();
    c.ellipse(57.8, 32, 1.2, 3, 0, 0, Math.PI * 2);
    c.fill();
  },
  extmag: (c) => {
    // ドラム弾倉（丸い大容量の弾倉）
    // 上の差し込み部と弾
    c.save();
    c.translate(25.5, 6.5);
    c.rotate(Math.PI / 2);
    cartridge(c, 0, 0, 16, 6, '#c87a40');
    c.restore();
    poly(c, [24, 9, 38, 9, 39, 24, 23, 24], grad(c, 23, 0, 39, 0, '#5a5e66', '#141516'), 1.5);
    ticks(c, 27, 35, 12, 21, 4, 'rgba(255,255,255,0.15)', 1);
    // ドラム
    c.beginPath();
    c.arc(31, 39, 20, 0, Math.PI * 2);
    const g = c.createRadialGradient(25, 32, 3, 31, 39, 21);
    g.addColorStop(0, '#5e626a');
    g.addColorStop(0.7, '#2a2c30');
    g.addColorStop(1, '#111214');
    fs(c, g, 1.8);
    c.beginPath();
    c.arc(31, 39, 16, 0, Math.PI * 2);
    c.lineWidth = 1.2;
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.stroke();
    c.beginPath();
    c.arc(31, 39, 17.5, Math.PI * 1.05, Math.PI * 1.6);
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1.4;
    c.stroke();
    // 鋲
    c.fillStyle = '#8a9098';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      c.beginPath();
      c.arc(31 + Math.cos(a) * 12.5, 39 + Math.sin(a) * 12.5, 1.1, 0, Math.PI * 2);
      c.fill();
    }
    // まん中の巻き上げつまみ
    c.beginPath();
    c.arc(31, 39, 6, 0, Math.PI * 2);
    fs(c, vg(c, 33, 45, STEEL), 1.3);
    poly(c, [29.5, 33.5, 32.5, 33.5, 32.5, 44.5, 29.5, 44.5], vg(c, 33, 45, POLY), 1);
  },
  grip: (c) => {
    // 上のレール留め（歯つき）
    box(c, 10, 12, 44, 8, POLY, 1, 1.5);
    ticks(c, 13, 51, 13, 15.5, 3, 'rgba(255,255,255,0.2)', 1.2);
    box(c, 46, 14, 9, 8, STEEL, 1.2, 1.2);
    c.beginPath();
    c.arc(50.5, 18, 2, 0, Math.PI * 2);
    fs(c, '#141516', 1);
    // 握り（指のくぼみ・すべり止め）
    c.beginPath();
    c.moveTo(22, 19);
    c.lineTo(40, 19);
    c.lineTo(40, 52);
    c.quadraticCurveTo(40, 57, 35, 57);
    c.lineTo(27, 57);
    c.quadraticCurveTo(22, 57, 22, 52);
    c.lineTo(22, 47);
    c.quadraticCurveTo(25, 43.5, 22, 40);
    c.quadraticCurveTo(25, 36.5, 22, 33);
    c.quadraticCurveTo(25, 29.5, 22, 26);
    c.closePath();
    fs(c, grad(c, 22, 0, 40, 0, '#4a4c50', '#121314'), 1.6);
    c.save();
    c.clip();
    c.fillStyle = 'rgba(255,255,255,0.09)';
    for (let y = 22; y < 54; y += 2.4) for (let x = 24 + ((y / 2.4) % 2 ? 1.2 : 0); x < 39; x += 2.4) c.fillRect(x, y, 1.1, 1.1);
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.25)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(37.5, 21);
    c.lineTo(37.5, 53);
    c.stroke();
    // 底のふた
    box(c, 23, 54, 16, 4.5, STEEL, 1.5, 1.2);
  },
  pistol: (c) => weapon(c, 'pistol'),
  smg: (c) => weapon(c, 'smg'),
  rifle: (c) => weapon(c, 'rifle'),
  shotgun: (c) => weapon(c, 'shotgun'),
  hunting: (c) => weapon(c, 'hunting'),
  dmr: (c) => weapon(c, 'dmr'),
  crowbar: (c) => {
    c.save();
    c.translate(32, 32);
    c.rotate(-Math.PI / 4);
    rr(c, -3, -24, 6, 44, 2);
    fs(c, grad(c, -3, 0, 3, 0, '#e04a3a', '#7a1a10'));
    c.beginPath();
    c.arc(5, -24, 8, Math.PI, Math.PI * 1.8);
    c.lineWidth = 6;
    c.strokeStyle = '#a82a20';
    c.stroke();
    c.restore();
  },
  machete: (c) => {
    c.save();
    c.translate(32, 32);
    c.rotate(-Math.PI / 4);
    c.beginPath();
    c.moveTo(-5, -4);
    c.lineTo(-5, -30);
    c.quadraticCurveTo(6, -34, 9, -24);
    c.lineTo(6, -4);
    c.closePath();
    fs(c, grad(c, -5, 0, 9, 0, '#e8ecf0', '#7a8088'));
    rr(c, -5, -6, 11, 26, 3);
    fs(c, grad(c, -5, 0, 5, 0, '#3a2a1a', '#1a120a'));
    c.restore();
  },
  fireaxe: (c) => {
    c.save();
    c.translate(32, 32);
    c.rotate(-Math.PI / 5);
    rr(c, -3, -24, 6, 50, 2);
    fs(c, grad(c, -3, 0, 3, 0, '#c8a068', '#6a4a22'));
    c.beginPath();
    c.moveTo(2, -24);
    c.lineTo(20, -28);
    c.quadraticCurveTo(24, -16, 20, -6);
    c.lineTo(2, -12);
    c.closePath();
    fs(c, grad(c, 0, -28, 0, -6, '#e03a2a', '#7a1a10'));
    c.beginPath();
    c.moveTo(-2, -22);
    c.lineTo(-12, -18);
    c.lineTo(-2, -14);
    c.closePath();
    fs(c, '#7a1a10');
    c.restore();
  },
  valuables: (c) => {
    // 金の腕時計と指輪
    ellipse(c, 26, 32, 14, 14);
    fs(c, grad(c, 12, 18, 40, 46, '#ffe08a', '#a8761a'));
    ellipse(c, 26, 32, 10, 10);
    fs(c, '#f4f0e0', 1.5);
    c.strokeStyle = '#1a1a1a';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(26, 32);
    c.lineTo(26, 25);
    c.moveTo(26, 32);
    c.lineTo(31, 34);
    c.stroke();
    c.beginPath();
    c.arc(46, 44, 8, 0, Math.PI * 2);
    c.lineWidth = 4;
    c.strokeStyle = '#d8a83a';
    c.stroke();
    c.fillStyle = '#7ad0f0';
    ellipse(c, 46, 35, 4, 3.5);
    c.fill();
    shine(c, 18, 24, 3, 6, 0.6);
  },
  intel: (c) => {
    rr(c, 8, 14, 48, 38, 2);
    fs(c, grad(c, 0, 14, 0, 52, '#d8b878', '#9a7a3a'));
    c.fillStyle = '#c89a4a';
    c.fillRect(8, 10, 20, 6);
    c.save();
    c.translate(32, 34);
    c.rotate(-0.2);
    c.strokeStyle = '#c0282a';
    c.lineWidth = 2;
    c.strokeRect(-16, -7, 32, 14);
    c.fillStyle = '#c0282a';
    c.font = 'bold 9px sans-serif';
    c.textAlign = 'center';
    c.fillText('極秘', 0, 3.5);
    c.restore();
  },
  note: (c) => {
    c.save();
    c.translate(32, 32);
    c.rotate(0.1);
    rr(c, -18, -24, 36, 48, 2);
    fs(c, grad(c, 0, -24, 0, 24, '#f4ecd4', '#c8b890'));
    c.strokeStyle = 'rgba(60,50,40,0.6)';
    c.lineWidth = 1.5;
    for (let y = -14; y < 18; y += 6) {
      c.beginPath();
      c.moveTo(-12, y);
      c.lineTo(12 - (y % 12 === 0 ? 6 : 0), y);
      c.stroke();
    }
    c.restore();
  },
  blueprint: (c) => {
    rr(c, 10, 12, 44, 40, 2);
    fs(c, grad(c, 0, 12, 0, 52, '#3a6ab0', '#1a3a70'));
    c.strokeStyle = 'rgba(220,235,255,0.8)';
    c.lineWidth = 1.2;
    c.strokeRect(16, 18, 20, 14);
    c.beginPath();
    c.arc(42, 38, 7, 0, Math.PI * 2);
    c.moveTo(16, 42);
    c.lineTo(32, 42);
    c.moveTo(16, 46);
    c.lineTo(28, 46);
    c.stroke();
    ellipse(c, 54, 32, 4, 20);
    fs(c, '#2a5090', 1.5);
  },
  bheart: (c) => {
    c.shadowColor = '#ff3a2a';
    c.shadowBlur = 10;
    c.beginPath();
    c.moveTo(32, 54);
    c.bezierCurveTo(8, 38, 8, 14, 24, 14);
    c.bezierCurveTo(30, 14, 32, 20, 32, 22);
    c.bezierCurveTo(32, 20, 34, 14, 40, 14);
    c.bezierCurveTo(56, 14, 56, 38, 32, 54);
    c.closePath();
    fs(c, grad(c, 0, 14, 0, 54, '#c02a2a', '#4a0a0a'));
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,140,100,0.6)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(24, 24);
    c.quadraticCurveTo(30, 34, 26, 44);
    c.stroke();
  },
  rpart1: (c) => {
    c.strokeStyle = '#9aa0a8';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(32, 58);
    c.lineTo(32, 10);
    c.moveTo(20, 20);
    c.lineTo(44, 20);
    c.moveTo(22, 32);
    c.lineTo(42, 32);
    c.moveTo(24, 44);
    c.lineTo(40, 44);
    c.stroke();
    c.fillStyle = '#e03a2a';
    ellipse(c, 32, 9, 3, 3);
    c.fill();
  },
  rpart2: (c) => {
    rr(c, 8, 12, 48, 40, 3);
    fs(c, grad(c, 0, 12, 0, 52, '#2a5a9a', '#122a4a'));
    for (let i = 0; i < 4; i++) {
      rr(c, 14 + i * 10, 20, 7, 10, 1);
      fs(c, '#1a1a1c', 1);
    }
    c.fillStyle = '#d8b050';
    for (let i = 0; i < 9; i++) c.fillRect(12 + i * 5, 48, 3, 6);
    ellipse(c, 44, 40, 4, 4);
    c.fillStyle = '#6ae070';
    c.fill();
  },
  rpart3: (c) => {
    rr(c, 8, 18, 48, 36, 4);
    fs(c, grad(c, 0, 18, 0, 54, '#3a3e44', '#121416'));
    for (const x of [16, 40]) {
      rr(c, x, 11, 8, 8, 1);
      fs(c, x < 30 ? '#c03a2a' : '#3a3a3a', 1.5);
    }
    c.fillStyle = '#f0c030';
    c.beginPath();
    c.moveTo(34, 24);
    c.lineTo(26, 38);
    c.lineTo(32, 38);
    c.lineTo(28, 50);
    c.lineTo(38, 34);
    c.lineTo(32, 34);
    c.closePath();
    c.fill();
  },
  upkit: (c) => {
    rr(c, 8, 22, 48, 32, 3);
    fs(c, grad(c, 0, 22, 0, 54, '#e0901a', '#8a4a0a'));
    rr(c, 22, 14, 20, 10, 3);
    c.lineWidth = 3;
    c.strokeStyle = '#3a2a1a';
    c.stroke();
    c.fillStyle = '#fff4d0';
    c.beginPath();
    c.moveTo(32, 28);
    c.lineTo(42, 40);
    c.lineTo(36, 40);
    c.lineTo(36, 48);
    c.lineTo(28, 48);
    c.lineTo(28, 40);
    c.lineTo(22, 40);
    c.closePath();
    c.fill();
  },
  decoy: (c) => {
    ellipse(c, 32, 36, 18, 18);
    fs(c, grad(c, 14, 18, 50, 54, '#e0e0d8', '#8a8a80'));
    ellipse(c, 32, 36, 13, 13);
    fs(c, '#faf6ec', 1.5);
    for (const x of [18, 46]) {
      ellipse(c, x, 18, 6, 6);
      fs(c, '#c8a040', 1.5);
    }
    c.strokeStyle = '#1a1a1a';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(32, 36);
    c.lineTo(32, 27);
    c.moveTo(32, 36);
    c.lineTo(39, 39);
    c.stroke();
  },
  pipebomb: (c) => {
    c.save();
    c.translate(32, 36);
    c.rotate(-0.3);
    rr(c, -20, -8, 40, 16, 3);
    fs(c, grad(c, 0, -8, 0, 8, '#8a8e92', '#3a3e42'));
    for (const x of [-22, 18]) {
      rr(c, x, -10, 4, 20, 1);
      fs(c, '#5a5e62', 1.5);
    }
    c.restore();
    c.strokeStyle = '#c8b070';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(40, 26);
    c.quadraticCurveTo(50, 14, 46, 8);
    c.stroke();
    c.fillStyle = '#ffb040';
    c.shadowColor = '#ff8020';
    c.shadowBlur = 8;
    ellipse(c, 46, 7, 3, 3);
    c.fill();
    c.shadowBlur = 0;
  },
  pack1: (c) => pack(c, '#3a6ab0', '#1a3a70'),
  pack2: (c) => pack(c, '#4a8a3a', '#1e4a18'),
  pack3: (c) => pack(c, '#6a6a3a', '#33331a', true),
  coat: (c) => {
    c.beginPath();
    c.moveTo(20, 10);
    c.lineTo(44, 10);
    c.lineTo(56, 22);
    c.lineTo(52, 56);
    c.lineTo(12, 56);
    c.lineTo(8, 22);
    c.closePath();
    fs(c, grad(c, 0, 10, 0, 56, '#7a6a4a', '#3a2e1a'));
    c.fillStyle = '#e8e0cc';
    c.beginPath();
    c.moveTo(22, 10);
    c.lineTo(32, 20);
    c.lineTo(42, 10);
    c.closePath();
    c.fill();
    c.strokeStyle = OUT;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(32, 20);
    c.lineTo(32, 56);
    c.stroke();
    for (const y of [28, 38, 48]) {
      ellipse(c, 35, y, 1.6, 1.6);
      c.fillStyle = '#c8b070';
      c.fill();
    }
  },
  sample: (c) => {
    c.shadowColor = '#c08af0';
    c.shadowBlur = 8;
    rr(c, 24, 10, 16, 44, 7);
    fs(c, 'rgba(220,230,240,0.6)');
    c.shadowBlur = 0;
    c.save();
    c.clip();
    c.fillStyle = 'rgba(150,60,200,0.9)';
    c.fillRect(24, 28, 16, 30);
    c.restore();
    rr(c, 22, 6, 20, 8, 2);
    fs(c, '#3a3a3a', 1.5);
  },
  labdata: (c) => {
    rr(c, 10, 10, 44, 44, 3);
    fs(c, grad(c, 0, 10, 0, 54, '#3a3e44', '#141618'));
    rr(c, 18, 10, 28, 16, 1);
    fs(c, '#a8acb0', 1.5);
    rr(c, 16, 32, 32, 18, 1);
    fs(c, '#e8e4d8', 1.5);
    c.fillStyle = '#e0c020';
    c.font = 'bold 12px sans-serif';
    c.textAlign = 'center';
    c.fillText('☣', 32, 46);
  },
  cure: (c) => syringe(c, '#3ae0c0', true),
  d_nv: (c) => bowl(c, '#d07a2a', ['#f0b040', '#4a8a2a', '#f0b040']),
  d_warm: (c) => bowl(c, '#e0b050', ['#d0903a', '#f0d080']),
  d_fast: (c) => bowl(c, '#8a4a2a', ['#e0e0d0', '#5a8a30', '#c84a2a']),
  d_regen: (c) => bowl(c, '#e8e0c8', ['#7ab050', '#c84a3a']),
  d_steady: (c) => {
    DRAW.tea!(c);
    ellipse(c, 28, 25, 14, 3.5);
    c.fillStyle = '#4a6a1a';
    c.fill();
  },
  d_strong: (c) => {
    for (const [x, y, a] of [[24, 34, -0.4], [38, 32, 0.3]] as const) {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      rr(c, -8, -18, 16, 36, 5);
      fs(c, grad(c, -8, 0, 8, 0, '#a8481a', '#4a1a08'));
      c.restore();
    }
  },
  d_calm: (c) => bowl(c, '#8a5a3a', ['#c8a070', '#c8a070', '#c8a070']),
  d_clean: (c) => {
    DRAW.tea!(c);
    ellipse(c, 28, 25, 14, 3.5);
    c.fillStyle = '#5ac0a0';
    c.fill();
  },
  d_feast: (c) => {
    rr(c, 6, 36, 52, 18, 4);
    fs(c, grad(c, 0, 36, 0, 54, '#c8b088', '#7a6040'));
    ellipse(c, 22, 34, 12, 8);
    fs(c, '#f4f0e8', 1.5);
    ellipse(c, 42, 34, 12, 8);
    fs(c, '#a8481a', 1.5);
    ellipse(c, 32, 26, 8, 5);
    fs(c, '#5a9a3a', 1.5);
  },
  d_hotpot: (c) => {
    c.strokeStyle = 'rgba(235,235,225,0.55)';
    c.lineWidth = 2;
    for (const x of [22, 34, 44]) {
      c.beginPath();
      c.moveTo(x, 18);
      c.bezierCurveTo(x - 4, 13, x + 4, 9, x, 4);
      c.stroke();
    }
    rr(c, 8, 26, 48, 26, 8);
    fs(c, grad(c, 0, 26, 0, 52, '#4a4e54', '#141618'));
    ellipse(c, 32, 27, 24, 6);
    fs(c, '#c86a3a', 1.5);
    for (const [x, col] of [[22, '#f4f0e8'], [32, '#5a9a3a'], [42, '#e0a050']] as const) {
      c.fillStyle = col;
      ellipse(c, x, 27, 3.5, 2.2);
      c.fill();
    }
  },
  d_night: (c) => {
    for (const x of [22, 42]) {
      c.beginPath();
      c.moveTo(x, 18);
      c.lineTo(x + 14, 48);
      c.lineTo(x - 14, 48);
      c.closePath();
      fs(c, grad(c, 0, 18, 0, 48, '#faf8f0', '#c8c0b0'));
      c.fillStyle = '#1a2a1a';
      c.fillRect(x - 9, 38, 18, 10);
    }
  },
};

function pack(c: C, a: string, b: string, military = false): void {
  rr(c, 12, 14, 40, 44, 9);
  fs(c, grad(c, 0, 14, 0, 58, a, b));
  rr(c, 16, 34, 32, 18, 5);
  fs(c, grad(c, 0, 34, 0, 52, b, a), 1.5);
  c.beginPath();
  c.arc(32, 14, 8, Math.PI, 0);
  c.lineWidth = 3;
  c.strokeStyle = b;
  c.stroke();
  if (military)
    for (const x of [18, 40]) {
      rr(c, x, 20, 6, 12, 1);
      fs(c, b, 1.2);
    }
}

/** 種類ごとの予備（まだ専用の絵がない物） */
function fallback(c: C, id: ItemId): void {
  const d = ITEMS[id];
  const col: Record<string, string> = { ammo: '#c8a050', med: '#c84a3a', food: '#d08a3a', mat: '#8a9096', att: '#4a4e54', weapon: '#4a4e54', misc: '#9a8a5a' };
  rr(c, 12, 12, 40, 40, 8);
  fs(c, grad(c, 0, 12, 0, 52, col[d.cat] ?? '#8a8a8a', '#2a2a2a'));
  c.fillStyle = '#f4f0e0';
  c.font = 'bold 22px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(d.name.slice(0, 1), 32, 33);
}

const cache = new Map<string, HTMLCanvasElement>();
const urls = new Map<string, string>();

/** そのアイテムの絵（64×64 のキャンバス）。初回だけ描く */
export function itemIconCanvas(id: ItemId): HTMLCanvasElement {
  let cv = cache.get(id);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = S * RES;
  cv.height = S * RES;
  const c = cv.getContext('2d')!;
  c.scale(RES, RES);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  // 下に小さな影
  c.fillStyle = 'rgba(0,0,0,0.28)';
  ellipse(c, 32, 58, 22, 4);
  c.fill();
  const fn = DRAW[id];
  try {
    if (fn) fn(c);
    else fallback(c, id);
  } catch {
    fallback(c, id);
  }
  cache.set(id, cv);
  return cv;
}

/** DOM 用の画像 URL */
export function itemIconURL(id: ItemId): string {
  let u = urls.get(id);
  if (!u) {
    u = itemIconCanvas(id).toDataURL();
    urls.set(id, u);
  }
  return u;
}

/** キャンバスに描く（x, y は中心） */
export function drawItemIcon(ctx: CanvasRenderingContext2D, id: ItemId, x: number, y: number, size: number, alpha = 1): void {
  const cv = itemIconCanvas(id);
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * alpha;
  ctx.drawImage(cv, x - size / 2, y - size / 2, size, size);
  ctx.globalAlpha = a;
}

