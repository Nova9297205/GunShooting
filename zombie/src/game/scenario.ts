// ============================================================
// シナリオエディタ：地図の種・始め方・ルールの変化・モード・目標を組み合わせて、コードで共有する
//   コード：「DN1-」＋中身（base64url）＋「-」＋検査用の 4 桁。中身が壊れていたら読まない
// ============================================================

import { MODS, type ModId } from './mods';

export type GoalKind = 'rescue' | 'cure' | 'days' | 'kills';
export interface Scenario {
  name: string;
  seed: number;
  start: 'base' | 'cabin' | 'city' | 'car';
  run: 'd30' | 'endless';
  mods: ModId[];
  goal: GoalKind;
  /** days・kills の目標の数 */
  n?: number;
}

export const GOAL_NAME: Record<GoalKind, string> = { rescue: '救助される', cure: '治療薬を作って送信する', days: '日数を生き延びる', kills: '感染体を倒す（全員の合計）' };
export const goalText = (s: Scenario) => (s.goal === 'days' ? `${s.n} 日生き延びる` : s.goal === 'kills' ? `感染体を ${s.n} 体倒す` : GOAL_NAME[s.goal]);

function sum(t: string): string {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 0xffff).toString(16).padStart(4, '0');
}
const b64 = (t: string) => btoa(unescape(encodeURIComponent(t))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (t: string) => decodeURIComponent(escape(atob(t.replace(/-/g, '+').replace(/_/g, '/'))));

export function encodeScenario(s: Scenario): string {
  const body = b64(JSON.stringify({ a: s.name.slice(0, 24), s: s.seed >>> 0, t: s.start, r: s.run, m: s.mods, g: s.goal, n: s.n }));
  return `DN1-${body}-${sum(body)}`;
}

/** コードを読む。正しくなければ null */
export function decodeScenario(code: string): Scenario | null {
  const m = /^DN1-([A-Za-z0-9_-]+)-([0-9a-f]{4})$/.exec(code.trim());
  if (!m || sum(m[1]) !== m[2]) return null;
  try {
    const o = JSON.parse(unb64(m[1]));
    const starts = ['base', 'cabin', 'city', 'car'];
    const goals: GoalKind[] = ['rescue', 'cure', 'days', 'kills'];
    if (typeof o.s !== 'number' || !starts.includes(o.t) || (o.r !== 'd30' && o.r !== 'endless') || !goals.includes(o.g)) return null;
    const mods = (Array.isArray(o.m) ? o.m : []).filter((x: string) => MODS.some((d) => d.id === x)) as ModId[];
    const n = o.g === 'days' ? Math.max(3, Math.min(90, Math.round(o.n ?? 10))) : o.g === 'kills' ? Math.max(20, Math.min(5000, Math.round(o.n ?? 200))) : undefined;
    return { name: String(o.a ?? 'シナリオ').slice(0, 24), seed: o.s >>> 0, start: o.t, run: o.r, mods, goal: o.g, ...(n ? { n } : {}) };
  } catch {
    return null;
  }
}
