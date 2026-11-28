// ============================================================
// 何階もある建物：病院・警察署・商業施設・大きな住宅（団地）の 2 階
//   地上と同じ座標の、もう 1 枚の地図（layer 2）。シードから決まった形で作る（ホストとゲストで同じ）
//   1 階の「上り階段」と 2 階の「下り階段」が同じマスにある。感染体は階段を上がれないので、2 階は静か
// ============================================================

import type { ObjKind, ObjSnap } from '../types';
import { MAP_H, MAP_W, T_TILE, T_WALL, T_WOOD } from './constants';
import { locationAt, TileWorld } from './world';

/** 2 階のオブジェクト・1 階の上り階段の ID */
export const UPPER_ID = 980000;
export const isUpperId = (id: number) => id >= UPPER_ID && id < UPPER_ID + 20000;
const DOWN_OFS = 5000;
const LOOT_OFS = 10000;

export interface Upstairs {
  world: TileWorld;
  /** 1 階に置く上り階段 */
  tops: ObjSnap[];
  /** 2 階のある建物の数 */
  floors: number;
}

function rng(seed: number): () => number {
  let a = (seed ^ 0x2f6b1c3d) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const obj = (id: number, kind: ObjKind, tx: number, ty: number): ObjSnap => ({ id, kind, tx, ty, hp: 1, maxHp: 1, ready: kind === 'upstairs' || kind === 'downstairs' ? 0 : 1 }) as ObjSnap;

export function buildUpstairs(seed: number, surface: TileWorld): Upstairs {
  const r = rng(seed);
  const terrain = new Uint8Array(MAP_W * MAP_H).fill(T_WALL);
  const world = new TileWorld(terrain);
  const tops: ObjSnap[] = [];
  let n = 0;
  let li = 0;
  for (const b of surface.buildings) {
    if (b.w < 7 || b.h < 6) continue;
    const loc = locationAt(surface.locations, b.x + Math.floor(b.w / 2), b.y + Math.floor(b.h / 2));
    if (!loc || loc.kind === 'base' || loc.kind === 'ruin' || loc.kind === 'gas') continue;
    const big = b.w * b.h >= 80;
    if (!(loc.kind === 'hospital' || loc.kind === 'police' || loc.kind === 'market' || loc.kind === 'warehouse' || loc.kind === 'military' || (loc.kind === 'house' && big))) continue;
    if (r() > (loc.kind === 'house' ? 0.35 : 0.8)) continue;
    // 1 階の上り階段：建物の中の空いた床（角に近い所）
    let st: [number, number] | null = null;
    for (const [cx, cy] of [
      [b.x + 1, b.y + 1],
      [b.x + b.w - 2, b.y + 1],
      [b.x + 1, b.y + b.h - 2],
      [b.x + b.w - 2, b.y + b.h - 2],
    ]) {
      for (let d = 0; d < 3 && !st; d++)
        for (let dy = -d; dy <= d && !st; dy++)
          for (let dx = -d; dx <= d && !st; dx++) {
            const x = cx + dx;
            const y = cy + dy;
            if (x <= b.x || y <= b.y || x >= b.x + b.w - 1 || y >= b.y + b.h - 1) continue;
            if (surface.solid(x, y) || surface.objAt(x, y)) continue;
            st = [x, y];
          }
      if (st) break;
    }
    if (!st) continue;
    // 2 階：外壁はそのまま、中は床。まん中に間仕切り（出入口つき）
    const fl = loc.kind === 'house' ? T_WOOD : T_TILE;
    for (let y = b.y + 1; y < b.y + b.h - 1; y++) for (let x = b.x + 1; x < b.x + b.w - 1; x++) terrain[y * MAP_W + x] = fl;
    if (b.w >= b.h) {
      const wx = b.x + Math.floor(b.w / 2);
      const gap = b.y + 1 + Math.floor(r() * (b.h - 2));
      for (let y = b.y + 1; y < b.y + b.h - 1; y++) if (y !== gap && y !== gap + 1) terrain[y * MAP_W + wx] = T_WALL;
    } else {
      const wy = b.y + Math.floor(b.h / 2);
      const gap = b.x + 1 + Math.floor(r() * (b.w - 2));
      for (let x = b.x + 1; x < b.x + b.w - 1; x++) if (x !== gap && x !== gap + 1) terrain[wy * MAP_W + x] = T_WALL;
    }
    terrain[st[1] * MAP_W + st[0]] = fl;
    tops.push(obj(UPPER_ID + n, 'upstairs', st[0], st[1]));
    world.setObj(obj(UPPER_ID + DOWN_OFS + n, 'downstairs', st[0], st[1]));
    n++;
    // 2 階の物：棚・ロッカー・薬品棚など 2〜4 個（壁ぎわ）
    const kinds: ObjKind[] = loc.kind === 'hospital' ? ['cabinet', 'cabinet', 'shelf', 'desk'] : loc.kind === 'police' || loc.kind === 'military' ? ['locker', 'wcase', 'desk'] : loc.kind === 'house' ? ['shelf', 'bed', 'desk', 'locker'] : ['shelf', 'desk', 'crate'];
    const want = 2 + Math.floor(r() * 3);
    for (let k = 0, tries = 0; k < want && tries < 40; tries++) {
      const x = b.x + 1 + Math.floor(r() * (b.w - 2));
      const y = r() < 0.5 ? b.y + 1 : b.y + b.h - 2;
      if (terrain[y * MAP_W + x] === T_WALL || world.objAt(x, y) || (x === st[0] && y === st[1])) continue;
      world.setObj(obj(UPPER_ID + LOOT_OFS + li++, kinds[Math.floor(r() * kinds.length)], x, y));
      k++;
    }
  }
  world.locations = surface.locations;
  return { world, tops, floors: n };
}
