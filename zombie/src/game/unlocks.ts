// ============================================================
// 解放要素：遊ぶたびに積み上がる。救助・記録で、次の回に選べる物（始め方・職業・ルールの変化・拠点の初期設備）が増える
//   このブラウザに保存する（プロフィールとは別のキー）
// ============================================================

/** これまでの通算の記録 */
export interface LifeStats {
  runs: number;
  bestDay: number;
  kills: number;
  titans: number;
  notes: number;
  rescues: number;
  rescuesEndless: number;
  rescuesWithMods: number;
  /** 治療薬のエンディング（救助とは別の記録） */
  cures: number;
}

export interface Unlock {
  id: string;
  kind: 'start' | 'job' | 'mod' | 'base';
  /** 解放されるもの（始め方・職業・変化の ID、拠点の初期設備の ID） */
  ref: string;
  name: string;
  /** 解放の条件（表示用） */
  hint: string;
  ok: (s: LifeStats) => boolean;
}

export const UNLOCKS: Unlock[] = [
  // 始め方
  { id: 's-cabin', kind: 'start', ref: 'cabin', name: '始め方：森の山小屋', hint: '5 日生き延びる', ok: (s) => s.bestDay >= 5 },
  { id: 's-city', kind: 'start', ref: 'city', name: '始め方：街の真ん中', hint: '通算 150 体倒す', ok: (s) => s.kills >= 150 },
  { id: 's-car', kind: 'start', ref: 'car', name: '始め方：車ひとつ', hint: '10 日生き延びる', ok: (s) => s.bestDay >= 10 },
  // 職業（医者・兵士は最初から）
  { id: 'j-mechanic', kind: 'job', ref: 'mechanic', name: '職業：整備士', hint: '3 回遊ぶ', ok: (s) => s.runs >= 3 },
  { id: 'j-hunter', kind: 'job', ref: 'hunter', name: '職業：猟師', hint: '通算 300 体倒す', ok: (s) => s.kills >= 300 },
  { id: 'j-engineer', kind: 'job', ref: 'engineer', name: '職業：技術者', hint: '8 日生き延びる', ok: (s) => s.bestDay >= 8 },
  { id: 'j-cook', kind: 'job', ref: 'cook', name: '職業：料理人', hint: '手記を通算 5 枚読む', ok: (s) => s.notes >= 5 },
  // ルールの変化（弾・食べ物・走る感染体は最初から）
  { id: 'm-tough', kind: 'mod', ref: 'tough', name: '変化：頑丈な感染体', hint: '6 日生き延びる', ok: (s) => s.bestDay >= 6 },
  { id: 'm-horde', kind: 'mod', ref: 'horde', name: '変化：大群が多い', hint: '9 日生き延びる（大群の夜を 2 回）', ok: (s) => s.bestDay >= 9 },
  { id: 'm-bosses', kind: 'mod', ref: 'bosses', name: '変化：ボスが多い', hint: '巨像を倒す', ok: (s) => s.titans >= 1 },
  { id: 'm-earlywinter', kind: 'mod', ref: 'earlywinter', name: '変化：冬が早い', hint: '冬（22 日目）まで生き延びる', ok: (s) => s.bestDay >= 22 },
  { id: 'm-dark', kind: 'mod', ref: 'dark', name: '変化：闇夜', hint: '15 日生き延びる', ok: (s) => s.bestDay >= 15 },
  { id: 'm-nomap', kind: 'mod', ref: 'nomap', name: '変化：地図なし', hint: '救助される', ok: (s) => s.rescues >= 1 },
  { id: 'm-glass', kind: 'mod', ref: 'glass', name: '変化：打たれ弱い', hint: 'ルールの変化ありで救助される', ok: (s) => s.rescuesWithMods >= 1 },
  // 拠点の初期設備（新しいゲームで自動で付く。週替わりの挑戦では付かない）
  { id: 'b-bench', kind: 'base', ref: 'bench2', name: '初期設備：作業台 Lv2', hint: '救助される', ok: (s) => s.rescues >= 1 },
  { id: 'b-garden', kind: 'base', ref: 'garden', name: '初期設備：菜園', hint: '20 日生き延びる', ok: (s) => s.bestDay >= 20 },
  { id: 'b-storage', kind: 'base', ref: 'storage', name: '初期設備：倉庫の拡張', hint: '12 日生き延びる', ok: (s) => s.bestDay >= 12 },
  { id: 'b-car', kind: 'base', ref: 'car', name: '初期設備：動くピックアップ', hint: '期限なしモードで救助される', ok: (s) => s.rescuesEndless >= 1 },
  { id: 'b-gen', kind: 'base', ref: 'gen', name: '初期設備：発電機と燃料', hint: '巨像を通算 3 体倒す', ok: (s) => s.titans >= 3 },
  { id: 'b-spikes', kind: 'base', ref: 'spikes', name: '初期設備：罠の材料', hint: '通算 500 体倒す', ok: (s) => s.kills >= 500 },
  { id: 'b-meds', kind: 'base', ref: 'meds', name: '初期設備：救急箱', hint: '救助を 3 回', ok: (s) => s.rescues >= 3 },
];

const STATS_KEY = 'dn2d.life';

export function emptyStats(): LifeStats {
  return { runs: 0, bestDay: 0, kills: 0, titans: 0, notes: 0, rescues: 0, rescuesEndless: 0, rescuesWithMods: 0, cures: 0 };
}

export function loadStats(): LifeStats {
  try {
    const v = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
    const out = emptyStats();
    for (const k of Object.keys(out) as (keyof LifeStats)[]) if (typeof v[k] === 'number') out[k] = Math.max(0, v[k]);
    return out;
  } catch {
    return emptyStats();
  }
}

/** 解放済みの ID */
export function unlockedIds(s: LifeStats = loadStats()): Set<string> {
  return new Set(UNLOCKS.filter((u) => u.ok(s)).map((u) => u.id));
}

/** その始め方・職業・変化が使えるか（解放の対象でなければ最初から使える） */
export function isUnlocked(kind: Unlock['kind'], ref: string, s: LifeStats = loadStats()): boolean {
  const u = UNLOCKS.find((x) => x.kind === kind && x.ref === ref);
  return !u || u.ok(s);
}

/** 1 回の結果を足して保存し、新しく解放された物を返す */
export function recordRun(r: { day: number; kills: number; titans: number; notes: number; won: boolean; cured?: boolean; run?: string; mods?: string[] }): Unlock[] {
  const before = loadStats();
  const was = unlockedIds(before);
  const s: LifeStats = {
    runs: before.runs + 1,
    bestDay: Math.max(before.bestDay, r.day),
    kills: before.kills + r.kills,
    titans: before.titans + r.titans,
    notes: before.notes + r.notes,
    rescues: before.rescues + (r.won ? 1 : 0),
    rescuesEndless: before.rescuesEndless + (r.won && r.run === 'endless' ? 1 : 0),
    rescuesWithMods: before.rescuesWithMods + (r.won && (r.mods?.length ?? 0) > 0 ? 1 : 0),
    cures: before.cures + (r.cured ? 1 : 0),
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(s));
  } catch {
    /* 無視 */
  }
  return UNLOCKS.filter((u) => u.ok(s) && !was.has(u.id));
}
