// ============================================================
// 地下（下水道・地下鉄）：地上と同じ座標の、もう 1 枚の地図
//   シードから決まった形で作る（ホストとゲストで同じ）。地上のマンホール・駅の階段と、地下のはしごが同じマスにある
//   下水道：格子状の水路（浅い水・下水のガスで汚染が上がる）。地下鉄：地図を横切る 2 本の線路と駅（川の下も通れる）
//   暗い・感染体はいない・良い物がある
// ============================================================

import type { ObjKind, ObjSnap } from '../types';
import { MAP_H, MAP_W, T_FLOOR, T_SHALLOW, T_TILE, T_WALL, T_WATER, T_ROAD, BASE_TX, BASE_TY } from './constants';
import { EDGE_BAND, TileWorld } from './world';

/** 地下のオブジェクト・地上のマンホールの ID（ほかと重ならない範囲） */
export const UNDER_ID = 960000;
export const isUnderId = (id: number) => id >= UNDER_ID && id < UNDER_ID + 20000;
/** 地上の出入口（マンホール・駅の階段）は UNDER_ID + 0..、地下のはしごは +5000..、地下の箱は +10000.. */
const LADDER_OFS = 5000;
const CRATE_OFS = 10000;

export interface UnderLink {
  /** 地上の出入口の ID と、地下のはしごの ID */
  top: number;
  bottom: number;
  tx: number;
  ty: number;
  kind: 'sewer' | 'metro';
}

export interface Underground {
  world: TileWorld;
  /** 地上に置くマンホール・駅の階段（地上の world に入れる） */
  tops: ObjSnap[];
  links: UnderLink[];
}

function rng(seed: number): () => number {
  let a = (seed ^ 0x5bd1e995) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const obj = (id: number, kind: ObjKind, tx: number, ty: number): ObjSnap => ({ id, kind, tx, ty, hp: 1, maxHp: 1, ready: kind === 'crate' || kind === 'mcrate' ? 1 : 0 }) as ObjSnap;

/** 地下を作る。surface は地上の世界（出入口を置ける床を探すのに使う） */
export function buildUnderground(seed: number, surface: TileWorld): Underground {
  const r = rng(seed);
  const terrain = new Uint8Array(MAP_W * MAP_H).fill(T_WALL);
  const set = (x: number, y: number, t: number) => {
    if (x < 1 || y < 1 || x >= MAP_W - 1 || y >= MAP_H - 1) return;
    // 水路は床で上書きしない
    if (terrain[y * MAP_W + x] === T_SHALLOW && t !== T_SHALLOW) return;
    terrain[y * MAP_W + x] = t;
  };
  const lo = EDGE_BAND + 2;
  // ---- 下水道：24 マスごとの格子。全部はつながず、木（全域につながる）＋ 少しの輪 ----
  const STEP = 24;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let x = lo + 6; x < MAP_W - lo; x += STEP) xs.push(x);
  for (let y = lo + 6; y < MAP_H - lo; y += STEP) ys.push(y);
  const nodeKey = (i: number, j: number) => j * xs.length + i;
  const edges: [number, number, number, number][] = [];
  for (let j = 0; j < ys.length; j++)
    for (let i = 0; i < xs.length; i++) {
      if (i + 1 < xs.length) edges.push([i, j, i + 1, j]);
      if (j + 1 < ys.length) edges.push([i, j, i, j + 1]);
    }
  // 乱数で並べて、つながっていない所だけ結ぶ（全域木）。残りは 25% で輪にする
  for (let k = edges.length - 1; k > 0; k--) {
    const m = Math.floor(r() * (k + 1));
    [edges[k], edges[m]] = [edges[m], edges[k]];
  }
  const parent = xs.flatMap((_, i) => ys.map((__, j) => nodeKey(i, j)));
  for (let k = 0; k < parent.length; k++) parent[k] = k;
  const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a])));
  const sewer = (x0: number, y0: number, x1: number, y1: number) => {
    // 幅 3：まん中が浅い水路、両側が歩ける通路
    if (y0 === y1)
      for (let x = Math.min(x0, x1) - 1; x <= Math.max(x0, x1) + 1; x++) {
        set(x, y0 - 1, T_TILE);
        set(x, y0 + 1, T_TILE);
        set(x, y0, T_SHALLOW);
      }
    else
      for (let y = Math.min(y0, y1) - 1; y <= Math.max(y0, y1) + 1; y++) {
        set(x0 - 1, y, T_TILE);
        set(x0 + 1, y, T_TILE);
        set(x0, y, T_SHALLOW);
      }
  };
  for (const [i0, j0, i1, j1] of edges) {
    const a = find(nodeKey(i0, j0));
    const b = find(nodeKey(i1, j1));
    if (a !== b || r() < 0.25) {
      parent[a] = b;
      sewer(xs[i0], ys[j0], xs[i1], ys[j1]);
    }
  }
  // ---- 地下鉄：横 1 本・縦 1 本（幅 4 の床）。駅は 40 マスごと（8×6 の広間） ----
  const my = ys[Math.floor(ys.length / 2)] + 12;
  const mx = xs[Math.floor(xs.length / 2)] + 12;
  for (let x = lo; x < MAP_W - lo; x++) for (let d = -2; d <= 1; d++) set(x, my + d, T_FLOOR);
  for (let y = lo; y < MAP_H - lo; y++) for (let d = -2; d <= 1; d++) set(mx + d, y, T_FLOOR);
  const stations: [number, number][] = [];
  for (let x = lo + 10; x < MAP_W - lo - 6; x += 40) stations.push([x, my]);
  for (let y = lo + 10; y < MAP_H - lo - 6; y += 40) if (Math.abs(y - my) > 12) stations.push([mx, y]);
  for (const [sx, sy] of stations) for (let y = sy - 3; y <= sy + 3; y++) for (let x = sx - 4; x <= sx + 4; x++) set(x, y, T_FLOOR);
  // 地下鉄と下水道をつなぐ連絡通路（交差しない所にも行けるように）
  for (const x of xs) for (let y = Math.min(my, ys[0]); y <= my; y++) if (terrain[y * MAP_W + x] === T_WALL && Math.abs(y - my) < STEP) set(x, y, T_TILE);
  for (const y of ys) for (let x = Math.min(mx, xs[0]); x <= mx; x++) if (terrain[y * MAP_W + x] === T_WALL && Math.abs(x - mx) < STEP) set(x, y, T_TILE);

  const world = new TileWorld(terrain);
  const tops: ObjSnap[] = [];
  const links: UnderLink[] = [];
  const surfaceOk = (x: number, y: number) => {
    if (!surface.inBounds(x, y) || surface.solid(x, y) || surface.objAt(x, y)) return false;
    const t = surface.terrainAt(x, y);
    return t !== T_WATER && t !== T_SHALLOW;
  };
  const underOk = (x: number, y: number) => {
    const t = terrain[y * MAP_W + x];
    return t === T_FLOOR || t === T_TILE;
  };
  /** 出入口：地下の床と地上の床が重なる所（道路を優先） */
  const addLink = (cx: number, cy: number, kind: 'sewer' | 'metro') => {
    let best: [number, number] | null = null;
    let bs = Infinity;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 2 || y < 2 || x >= MAP_W - 2 || y >= MAP_H - 2) continue;
        if (!underOk(x, y) || !surfaceOk(x, y) || world.objAt(x, y)) continue;
        const sc = Math.abs(dx) + Math.abs(dy) + (surface.terrainAt(x, y) === T_ROAD ? 0 : 3);
        if (sc < bs) {
          bs = sc;
          best = [x, y];
        }
      }
    if (!best) return false;
    const n = links.length;
    const top = obj(UNDER_ID + n, kind === 'metro' ? 'stairs' : 'manhole', best[0], best[1]);
    const bottom = obj(UNDER_ID + LADDER_OFS + n, 'ladder', best[0], best[1]);
    tops.push(top);
    world.setObj(bottom);
    links.push({ top: top.id, bottom: bottom.id, tx: best[0], ty: best[1], kind });
    return true;
  };
  // 拠点のそばに 1 つ（必ず）
  let near: [number, number] | null = null;
  let nd = Infinity;
  for (const x of xs)
    for (const y of ys) {
      const d = Math.hypot(x - BASE_TX, y - BASE_TY);
      if (d < nd && d > 10) {
        nd = d;
        near = [x, y];
      }
    }
  if (near) addLink(near[0] - 1, near[1], 'sewer');
  for (const x of xs) for (const y of ys) if ((x !== near?.[0] || y !== near?.[1]) && terrain[y * MAP_W + x - 1] !== T_WALL && r() < 0.45) addLink(x - 1, y, 'sewer');
  for (const [sx, sy] of stations) addLink(sx, sy - 2, 'metro');
  // ---- 箱：駅に 2 つ・下水道の行き止まり寄りにいくつか（良い物が出る） ----
  let ci = 0;
  const crate = (x: number, y: number, kind: 'crate' | 'mcrate') => {
    if (!underOk(x, y) || world.objAt(x, y)) return;
    world.setObj(obj(UNDER_ID + CRATE_OFS + ci++, kind, x, y));
  };
  for (const [sx, sy] of stations) {
    crate(sx - 4, sy + 3, 'mcrate');
    crate(sx + 4, sy + 3, 'crate');
  }
  for (let k = 0; k < 40; k++) {
    const x = xs[Math.floor(r() * xs.length)] + (r() < 0.5 ? -1 : 1);
    const y = ys[Math.floor(r() * ys.length)] + Math.floor((r() - 0.5) * STEP);
    crate(x, y, r() < 0.3 ? 'mcrate' : 'crate');
  }
  return { world, tops, links };
}
