// ============================================================
// 勢力：商人・略奪者・軍の残党。関係値（-100〜100）で、その後に起きることが変わる
//   商人：取引で上がる → 値引き・特別な品・来る間隔が短くなる
//   略奪者：払うと上がる・倒すと下がる → 低いと襲撃が増え、高いと襲撃が止み贈り物が届く
//   軍の残党：依頼の達成・機密書類の提出で上がる（商人に売ると下がる）→ 高いと拠点に物資投下
// ============================================================

export interface Rep {
  m: number;
  r: number;
  a: number;
}
export const START_REP: Rep = { m: 0, r: -10, a: 0 };
export const clampRep = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));

export const FACTION_NAME: Record<keyof Rep, string> = { m: '商人', r: '略奪者', a: '軍の残党' };

export function repLabel(v: number): string {
  return v >= 60 ? '盟友' : v >= 30 ? '友好' : v > -30 ? '中立' : v > -60 ? '敵対' : '宿敵';
}

/** 今の関係で起きること（表示用） */
export function repEffect(k: keyof Rep, v: number): string {
  if (k === 'm') return `値引き ${Math.round(merchantDiscount(v) * 100)}%${v >= 40 ? '・特別な品' : ''}${v >= 70 ? '・2 日ごとに来る' : '・3 日ごとに来る'}`;
  if (k === 'r') return v >= 30 ? '襲撃しない・ときどき贈り物' : v < -40 ? '襲撃が多い（DAY 5 から）' : 'ときどき襲撃（DAY 5 から）';
  return v >= 60 ? '2 日ごとに拠点へ物資投下（多め）' : v >= 30 ? '4 日ごとに拠点へ物資投下' : '依頼・機密書類の提出で信頼が上がる';
}

/** 商人の値引き（買値）と上乗せ（売値） */
export const merchantDiscount = (v: number) => Math.max(0, Math.min(100, v)) / 500;
export const merchantBonus = (v: number) => Math.max(0, Math.min(100, v)) / 500;

/** 略奪者の要求額 */
export const tribute = (day: number) => 30 + day * 2;
/** その朝に襲撃の予告が来る確率 */
export const raidChance = (v: number, day: number) => (day < 5 || v >= 30 ? 0 : v < -40 ? 0.5 : 0.3);
