// ============================================================
// 第 2 章（次の地域）：救助ヘリで別の地域へ。同じ生成器の地図を、地域ごとに作り変える
//   港町：東が海（岸辺はボートで移動できる）。膨張体・酸を吐く者が多い
//   山岳：木が深く、いつも冷える。大男・走る者が多い
//   ホストもゲストも、シードと地域から同じ形に作る
// ============================================================

import type { ObjSnap } from '../types';
import { BASE_TX, BASE_TY, MAP_H, MAP_W, T_DIRT, T_GRASS, T_WATER } from './constants';
import type { TileWorld } from './world';

export type Region = 'home' | 'port' | 'mountain';
export const REGION_NAME: Record<Region, string> = { home: '最初の街', port: '港町', mountain: '山岳地帯' };
export const REGION_DESC: Record<Region, string> = {
  home: '',
  port: '東は海。岸沿いはボートが速い。膨張体と酸を吐く者が多い',
  mountain: '木が深く、いつも冷える。大男と走る者が多い',
};
/** 地域が足す物の ID（ほかと重ならない範囲） */
export const REGION_ID = 1200000;

function rng(seed: number): () => number {
  let a = (seed ^ 0x7a3b9c1d) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 地域に合わせて地形を作り変え、足す物（木など）を返す（呼んだ側で世界に置く） */
export function applyRegion(world: TileWorld, seed: number, region: Region | undefined): ObjSnap[] {
  if (!region || region === 'home') return [];
  const r = rng(seed);
  const out: ObjSnap[] = [];
  if (region === 'port') {
    // 東の海：建物・道路・物のない草地と土だけを海にする（街は残る）。海岸線はゆらぐ
    const ph = r() * 10;
    for (let y = 0; y < MAP_H; y++) {
      const coast = MAP_W - 30 - Math.round(5 * Math.sin(y / 11 + ph) + 3 * Math.sin(y / 4.3 + ph * 2));
      for (let x = coast; x < MAP_W; x++) {
        const t = world.terrainAt(x, y);
        if ((t === T_GRASS || t === T_DIRT) && !world.objAt(x, y) && !world.buildingAt(x, y)) world.terrain[y * MAP_W + x] = T_WATER;
      }
    }
  } else if (region === 'mountain') {
    // 山の森：草地に木を足す（拠点のまわりと道・建物は避ける）
    let n = 0;
    for (let y = 2; y < MAP_H - 2; y++)
      for (let x = 2; x < MAP_W - 2; x++) {
        if (world.terrainAt(x, y) !== T_GRASS || world.objAt(x, y) || world.buildingAt(x, y)) continue;
        if (Math.hypot(x - BASE_TX, y - BASE_TY) < 16) continue;
        if (r() > 0.07) continue;
        out.push({ id: REGION_ID + n++, kind: 'tree', tx: x, ty: y, hp: 60, maxHp: 60, ready: 0 } as ObjSnap);
      }
  }
  return out;
}
