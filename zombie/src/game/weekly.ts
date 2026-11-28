// ============================================================
// 週替わりの挑戦：その週は誰でも同じ地図（シード）・同じルールの変化・同じ始め方
//   週は UTC の月曜始まり。週の番号から決まった乱数で条件を選ぶ
// ============================================================

import { MODS, type ModId } from './mods';

export interface Weekly {
  /** 例："2026-W48" */
  key: string;
  /** 表示用：第何週 */
  label: string;
  seed: number;
  mods: ModId[];
  start: 'base' | 'cabin' | 'city' | 'car';
}

/** ISO 週（UTC）：その日を含む週の木曜日の年と、何週目か */
export function isoWeek(d: Date): { year: number; week: number } {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { year: t.getUTCFullYear(), week: Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7) };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function weeklyFor(d: Date = new Date()): Weekly {
  const { year, week } = isoWeek(d);
  const key = `${year}-W${String(week).padStart(2, '0')}`;
  const r = rng(hash(key));
  const seed = Math.floor(r() * 0x7fffffff);
  // ルールの変化は 2〜3 個（地図なし・打たれ弱いは重いので 1 つまで）
  const pool = [...MODS];
  const mods: ModId[] = [];
  const n = 2 + (r() < 0.5 ? 1 : 0);
  while (mods.length < n && pool.length) {
    const d2 = pool.splice(Math.floor(r() * pool.length), 1)[0];
    if ((d2.id === 'nomap' || d2.id === 'glass') && mods.some((m) => m === 'nomap' || m === 'glass')) continue;
    mods.push(d2.id);
  }
  const starts = ['base', 'cabin', 'city', 'car'] as const;
  return { key, label: `${year}年 第${week}週`, seed, mods, start: starts[Math.floor(r() * starts.length)] };
}

const KEY = 'dn2d.weekly';
/** 週ごとの自己ベスト（点数・日数・救助） */
export function loadWeekly(): Record<string, { score: number; day: number; won: boolean }> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}
export function saveWeekly(key: string, rec: { score: number; day: number; won: boolean }): boolean {
  const all = loadWeekly();
  const prev = all[key];
  if (prev && prev.score >= rec.score) return false;
  all[key] = rec;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* 無視 */
  }
  return true;
}
