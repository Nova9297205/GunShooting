// ============================================================
// ルールの変化（モディファイア）：部屋を作るときに選ぶ。難しくするほど戦績の点数に倍率がかかる
// ============================================================

export type ModId = 'lowammo' | 'lowfood' | 'runners' | 'tough' | 'earlywinter' | 'bosses' | 'horde' | 'dark' | 'nomap' | 'glass';

export interface ModDef {
  id: ModId;
  name: string;
  desc: string;
  /** 戦績の点数の倍率 */
  mult: number;
}

export const MODS: ModDef[] = [
  { id: 'lowammo', name: '弾が少ない', desc: '入れ物から見つかる弾が半分', mult: 1.3 },
  { id: 'lowfood', name: '食べ物が少ない', desc: '入れ物から見つかる食べ物が半分', mult: 1.25 },
  { id: 'runners', name: '走る感染体', desc: '歩く者の半分が走る者になる', mult: 1.3 },
  { id: 'tough', name: '頑丈な感染体', desc: '感染体の体力 1.4 倍', mult: 1.3 },
  { id: 'earlywinter', name: '冬が早い', desc: '季節の 11 日目から冬（いつもは 21 日目）', mult: 1.2 },
  { id: 'bosses', name: 'ボスが多い', desc: '巨像の夜が 5 日ごと（いつもは 10 日ごと）', mult: 1.3 },
  { id: 'horde', name: '大群が多い', desc: '大群の夜が 2 日ごと（いつもは 4 日ごと）', mult: 1.35 },
  { id: 'dark', name: '闇夜', desc: '夜の感染体が 15% 速い', mult: 1.15 },
  { id: 'nomap', name: '地図なし', desc: 'ミニマップと地図が使えない（コンパスだけ）', mult: 1.2 },
  { id: 'glass', name: '打たれ弱い', desc: 'プレイヤーの最大 HP 70', mult: 1.4 },
];

/** 選んだ変化の点数倍率（掛け合わせ） */
export function modMult(ids: readonly string[]): number {
  let m = 1;
  for (const d of MODS) if (ids.includes(d.id)) m *= d.mult;
  return Math.round(m * 100) / 100;
}

/** 正しい ID だけ残す（保存・通信から読むとき） */
export function cleanMods(v: unknown): ModId[] {
  if (!Array.isArray(v)) return [];
  return MODS.filter((d) => v.includes(d.id)).map((d) => d.id);
}
