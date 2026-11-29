// ============================================================
// アイテムのアイコン：1 つずつ描き分けた絵（64×64 の小さなキャンバスに陰影つきで描き、使い回す）
//   持ち物・商人・作業台（DOM）は画像の URL、画面下のスロット（キャンバス）はそのまま描く
// ============================================================

import { ITEMS, type ItemId } from '../game/items';

type C = CanvasRenderingContext2D;
const S = 64;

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

// ---------------- 武器（横向きのシルエットを陰影つきで） ----------------
function weapon(c: C, id: string): void {
  c.translate(32, 32);
  c.scale(1.08, 1.25);
  c.translate(-32, -32);
  const steel = grad(c, 0, 18, 0, 46, '#6a6e74', '#24262a');
  const wood = grad(c, 0, 20, 0, 46, '#a8683a', '#5a3216');
  const poly = (pts: number[], fill: string | CanvasGradient) => {
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath();
    fs(c, fill);
  };
  if (id === 'pistol') {
    poly([12, 22, 52, 22, 52, 31, 30, 31, 28, 46, 18, 46, 20, 31, 12, 31], steel);
    poly([20, 31, 28, 31, 27, 44, 19, 44], grad(c, 0, 30, 0, 46, '#3a3430', '#1a1614'));
    shine(c, 14, 23.5, 36, 2, 0.35);
    c.strokeStyle = OUT;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(30, 34, 3.5, 0, Math.PI);
    c.stroke();
  } else if (id === 'smg') {
    poly([6, 24, 46, 24, 46, 21, 58, 21, 58, 27, 46, 27, 46, 31, 34, 31, 33, 44, 26, 44, 27, 31, 12, 31, 6, 34], steel);
    poly([30, 31, 36, 31, 37, 50, 31, 50], '#1e2024');
    shine(c, 8, 25, 36, 1.8, 0.3);
  } else if (id === 'rifle') {
    poly([2, 26, 12, 24, 44, 24, 44, 22, 62, 22, 62, 26, 44, 27, 44, 30, 36, 30, 38, 44, 30, 44, 29, 30, 14, 30, 4, 36], steel);
    poly([26, 30, 32, 30, 30, 46, 24, 46], '#202226');
    poly([44, 26, 56, 26, 56, 30, 44, 30], grad(c, 0, 26, 0, 31, '#556048', '#2a3024'));
    shine(c, 14, 24.8, 28, 1.6, 0.3);
  } else if (id === 'shotgun') {
    poly([2, 28, 20, 24, 60, 24, 60, 28, 20, 30, 6, 36], steel);
    poly([2, 28, 18, 25, 20, 31, 6, 37], wood);
    poly([34, 28, 50, 28, 50, 33, 34, 33], wood);
    shine(c, 22, 24.8, 36, 1.6, 0.3);
  } else if (id === 'hunting') {
    poly([2, 28, 24, 24, 62, 24, 62, 27, 24, 30, 8, 37], wood);
    poly([22, 23, 62, 23, 62, 26, 22, 27], steel);
    rr(c, 26, 16, 18, 6, 2);
    fs(c, grad(c, 0, 16, 0, 22, '#4a4e54', '#1a1c1e'));
    c.strokeStyle = OUT;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(36, 27);
    c.lineTo(40, 33);
    c.stroke();
  } else if (id === 'dmr') {
    poly([2, 27, 14, 24, 50, 24, 50, 22, 62, 22, 62, 25, 50, 27, 46, 30, 32, 30, 33, 42, 26, 42, 26, 30, 14, 30, 4, 35], steel);
    rr(c, 20, 15, 22, 6, 2);
    fs(c, grad(c, 0, 15, 0, 21, '#4a4e54', '#1a1c1e'));
    poly([28, 30, 33, 30, 33, 46, 28, 46], '#202226');
    shine(c, 16, 24.8, 30, 1.6, 0.3);
  }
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
    rr(c, 8, 24, 48, 14, 6);
    fs(c, grad(c, 0, 24, 0, 38, '#4a4e54', '#141618'));
    rr(c, 4, 22, 10, 18, 4);
    fs(c, '#2a2c30');
    rr(c, 50, 21, 10, 20, 4);
    fs(c, '#2a2c30');
    ellipse(c, 57, 31, 3, 7);
    c.fillStyle = 'rgba(120,180,240,0.7)';
    c.fill();
    rr(c, 26, 38, 12, 8, 1);
    fs(c, '#2a2c30', 1.5);
  },
  holo: (c) => {
    rr(c, 10, 34, 44, 12, 2);
    fs(c, grad(c, 0, 34, 0, 46, '#3a3e44', '#141618'));
    rr(c, 14, 14, 36, 22, 4);
    c.lineWidth = 4;
    c.strokeStyle = '#2a2c30';
    c.stroke();
    c.fillStyle = 'rgba(150,210,240,0.25)';
    c.fill();
    c.fillStyle = '#ff3a2a';
    c.shadowColor = '#ff3a2a';
    c.shadowBlur = 6;
    ellipse(c, 32, 25, 2.5, 2.5);
    c.fill();
    c.shadowBlur = 0;
  },
  suppressor: (c) => {
    rr(c, 6, 24, 52, 16, 7);
    fs(c, grad(c, 0, 24, 0, 40, '#4a4e54', '#121416'));
    c.strokeStyle = 'rgba(255,255,255,0.12)';
    c.lineWidth = 1;
    for (let x = 14; x < 54; x += 6) {
      c.beginPath();
      c.moveTo(x, 26);
      c.lineTo(x, 38);
      c.stroke();
    }
    shine(c, 10, 27, 44, 2, 0.25);
  },
  extmag: (c) => {
    c.beginPath();
    c.moveTo(22, 8);
    c.lineTo(38, 8);
    c.lineTo(46, 56);
    c.lineTo(30, 58);
    c.closePath();
    fs(c, grad(c, 22, 0, 46, 0, '#4a4e54', '#141618'));
    cartridge(c, 30, 14, 14, 6, '#e0905a');
    c.fillStyle = '#e0a33a';
    c.font = 'bold 9px sans-serif';
    c.textAlign = 'center';
    c.fillText('+', 36, 40);
  },
  grip: (c) => {
    rr(c, 12, 14, 40, 10, 2);
    fs(c, grad(c, 0, 14, 0, 24, '#4a4e54', '#1a1c1e'));
    rr(c, 24, 22, 14, 34, 5);
    fs(c, grad(c, 24, 0, 38, 0, '#3a3e44', '#121416'));
    c.strokeStyle = 'rgba(255,255,255,0.15)';
    c.lineWidth = 1;
    for (let y = 30; y < 52; y += 5) {
      c.beginPath();
      c.moveTo(26, y);
      c.lineTo(36, y);
      c.stroke();
    }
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
  cv.width = S;
  cv.height = S;
  const c = cv.getContext('2d')!;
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

