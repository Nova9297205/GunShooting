// ============================================================
// 長期成長：プレイヤーのスキル（永続）と拠点設備のアップグレード（その回のプレイ中）
//   スキル経験値はブラウザ（localStorage）にプレイヤー名ごとに保存され、次回以降も引き継がれる
// ============================================================
import type { ItemId } from './items';

// ---------------- スキル ----------------
export const SKILLS = [
  { id: 'search', name: '探索', desc: '入れ物を漁る速度 +8%/Lv', how: '入れ物を探索する' },
  { id: 'endurance', name: '持久力', desc: '最大スタミナ +8/Lv・回復 +6%/Lv', how: 'ダッシュ・近接攻撃' },
  { id: 'handling', name: '銃の扱い', desc: 'リロード -6%/Lv・反動 -7%/Lv', how: '銃でゾンビを倒す' },
  { id: 'medic', name: '応急処置', desc: '回復量 +10%/Lv・蘇生速度 +12%/Lv', how: '回復・味方の蘇生' },
] as const;
export type SkillId = (typeof SKILLS)[number]['id'];

/** スキルの特典：Lv5 と Lv10 で特別な能力（全部で 8 つ） */
export const PERKS: { skill: number; lv: number; id: string; name: string; desc: string }[] = [
  { skill: 0, lv: 5, id: 'eye', name: '目利き', desc: '入れ物から良い物（レア）が出やすい' },
  { skill: 0, lv: 10, id: 'pick', name: '鍵開け', desc: '工具なしで金庫を静かに開けられる（工具があれば 4 秒）' },
  { skill: 1, lv: 5, id: 'wind', name: '身軽', desc: '最大スタミナ +15' },
  { skill: 1, lv: 10, id: 'tough', name: '頑丈', desc: '最大 HP +20' },
  { skill: 2, lv: 5, id: 'crit', name: '急所狙い', desc: '銃弾の 10% が 2 倍のダメージ' },
  { skill: 2, lv: 10, id: 'thrift', name: '弾の節約', desc: '20% の確率で弾が減らない' },
  { skill: 3, lv: 5, id: 'patch', name: '手当て上手', desc: '回復するたびに HP がさらに +15' },
  { skill: 3, lv: 10, id: 'savior', name: '救命士', desc: '仲間の蘇生が 2 倍速く、起こした仲間は HP 60% で立ち上がる' },
];
/** その人が特典を持っているか（xp から計算） */
export function hasPerk(xp: number[], id: string): boolean {
  const pk = PERKS.find((q) => q.id === id);
  return !!pk && levelOf(xp[pk.skill] ?? 0) >= pk.lv;
}
export const SKILL_INDEX: Record<SkillId, number> = { search: 0, endurance: 1, handling: 2, medic: 3 };
export const MAX_SKILL_LV = 10;

/** レベル n に必要な累計経験値 */
export function xpForLevel(n: number): number {
  // 序盤は早く上がり（Lv1 は入れ物5〜6個ほど）、終盤ほどじっくり
  return Math.round(30 * n + 10 * n * n);
}

export function levelOf(xp: number): number {
  let lv = 0;
  while (lv < MAX_SKILL_LV && xp >= xpForLevel(lv + 1)) lv++;
  return lv;
}

export interface SkillMods {
  searchMul: number;
  staminaMax: number;
  staminaRegenMul: number;
  reloadMul: number;
  recoilMul: number;
  healMul: number;
  reviveMul: number;
}

export function skillMods(xp: readonly number[] | undefined): SkillMods {
  const lv = (i: number) => levelOf(xp?.[i] ?? 0);
  return {
    searchMul: 1 / (1 + 0.08 * lv(0)),
    staminaMax: 100 + 8 * lv(1),
    staminaRegenMul: 1 + 0.06 * lv(1),
    reloadMul: 1 - 0.06 * lv(2),
    recoilMul: 1 - 0.07 * lv(2),
    healMul: 1 + 0.1 * lv(3),
    reviveMul: 1 + 0.12 * lv(3),
  };
}

// ---------------- プロフィール保存 ----------------
/** 職業：得意分野と最初の持ち物がちがう（none = 職業なし） */
export type JobId = 'none' | 'medic' | 'mechanic' | 'hunter' | 'soldier' | 'engineer' | 'cook';
export const JOBS: { id: JobId; name: string; desc: string }[] = [
  { id: 'none', name: '職業なし', desc: 'いつもどおり' },
  { id: 'medic', name: '医者', desc: '回復量 1.5 倍・仲間の蘇生 1.5 倍速。救急キットと包帯を持っている' },
  { id: 'mechanic', name: '整備士', desc: '車の修理の素材が半分・車が傷みにくい。工具セットと鉄くずを持っている' },
  { id: 'hunter', name: '猟師', desc: '銃声が小さい・気づいていない敵に 1.5 倍。狩猟ライフルを持っている' },
  { id: 'soldier', name: '兵士', desc: '反動 3 割減・弾を多めに持っている' },
  { id: 'engineer', name: '技術者', desc: '建てる物の素材 4 割減・耐久 1.3 倍。電子部品と鉄くずを持っている' },
  { id: 'cook', name: '料理人', desc: '食べ物の効果 1.4 倍・お腹が減りにくい。缶詰を多めに持っている' },
];

export interface Profile {
  /** 選んだ職業 */
  job?: JobId;
  xp: number[];
  /** これまでの生還日数の最高 */
  bestDay: number;
  /** 累計で持ち帰った価値 */
  banked: number;
}

const PROFILE_KEY = 'deadnights2d.profile.v1';

export function emptyProfile(): Profile {
  return { xp: [0, 0, 0, 0], bestDay: 0, banked: 0 };
}

export function sanitizeProfile(p: unknown): Profile {
  const o = (p ?? {}) as Partial<Profile>;
  const xp = Array.isArray(o.xp) ? o.xp.slice(0, 4).map((v) => Math.max(0, Math.min(1e6, Number(v) || 0))) : [];
  while (xp.length < 4) xp.push(0);
  const job = JOBS.some((j) => j.id === o.job) ? o.job : undefined;
  return { xp, bestDay: Math.max(0, Number(o.bestDay) || 0), banked: Math.max(0, Number(o.banked) || 0), ...(job ? { job } : {}) };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) return sanitizeProfile(JSON.parse(raw));
  } catch {
    /* 保存できない環境 */
  }
  return emptyProfile();
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    /* 保存できない環境 */
  }
}

// ---------------- 拠点設備 ----------------
export type Facility = 'bench' | 'storage' | 'med' | 'supply' | 'garden' | 'coop' | 'water' | 'housing';

export interface FacilityDef {
  id: Facility;
  name: string;
  /** レベルごとの効果説明（index = レベル） */
  levels: string[];
  /** 次のレベルへのコスト（index = 現在のレベル） */
  costs: Partial<Record<ItemId, number>>[];
}

export const FACILITIES: FacilityDef[] = [
  {
    id: 'bench',
    name: '作業台',
    levels: ['基本の弾薬・包帯', 'Lv2：徹甲弾・スラッグ・ホロサイト・興奮剤を作れる', 'Lv3：スコープ・サプレッサー・工具を作れる'],
    costs: [
      { scrap: 12, parts: 2 },
      { scrap: 20, parts: 4, electronics: 2, tools: 1 },
    ],
  },
  {
    id: 'storage',
    name: '倉庫',
    levels: ['共有40・個人24マス', 'Lv2：共有60・個人32マス', 'Lv3：共有80・個人40マス'],
    costs: [
      { scrap: 10, cloth: 6 },
      { scrap: 18, cloth: 10, tools: 1 },
    ],
  },
  {
    id: 'med',
    name: '医務室',
    levels: ['焚き火のそばで HP +2/秒', 'Lv1：HP +4/秒・毎朝 包帯を補給', 'Lv2：HP +7/秒・毎朝 救急キットを補給'],
    costs: [
      { cloth: 8, chem: 3 },
      { chem: 6, electronics: 2, tools: 1 },
    ],
  },
  {
    id: 'supply',
    name: '補給所',
    levels: ['毎朝 収納箱に少しの物資', 'Lv1：毎朝の物資が増える（弾薬・食料）', 'Lv2：さらに増え、ときどき火薬・パーツも届く'],
    costs: [
      { scrap: 10, gunpowder: 4, can: 3 },
      { scrap: 16, parts: 3, tools: 1, mre: 1 },
    ],
  },
  {
    id: 'garden',
    name: '菜園',
    levels: ['未設置（森林の薬草を植えて始める）', 'Lv1：毎朝 缶詰2・薬草1が採れる', 'Lv2：毎朝 缶詰4・薬草2・軍用レーション1'],
    costs: [
      { cloth: 6, scrap: 8, herbs: 2 },
      { scrap: 14, chem: 3, tools: 1 },
    ],
  },
  {
    id: 'coop',
    name: '鶏小屋',
    levels: ['未設置', 'Lv1：毎朝 缶詰2（卵。冬は半分）', 'Lv2：毎朝 缶詰3・布1（冬は半分）'],
    costs: [
      { scrap: 8, cloth: 4, can: 2 },
      { scrap: 12, parts: 1, can: 3 },
    ],
  },
  {
    id: 'water',
    name: '浄水器',
    levels: ['未設置', 'Lv1：毎朝 きれいな水 3（冬は凍って止まる）', 'Lv2：毎朝 水 5・ハーブティー 1（冬も動く）'],
    costs: [
      { scrap: 8, chem: 2 },
      { scrap: 10, electronics: 2, chem: 2 },
    ],
  },
  {
    id: 'housing',
    name: '生存者の住居',
    levels: ['生存者 4 人まで', 'Lv1：6 人まで・毎朝 士気 +2', 'Lv2：8 人まで・毎朝 士気 +4'],
    costs: [
      { scrap: 12, cloth: 8 },
      { scrap: 18, cloth: 10, tools: 1 },
    ],
  },
];
/** 菜園で育てる作物（毎朝の収穫が変わる） */
export const CROPS = [
  { name: '野菜', desc: '缶詰・薬草' },
  { name: '薬草', desc: '薬草が多く、ときどき薬品' },
  { name: '綿花', desc: '布が多い' },
];

export const STORAGE_SIZES = [
  { shared: 40, personal: 24 },
  { shared: 60, personal: 32 },
  { shared: 80, personal: 40 },
];
export const MED_REGEN = [2, 4, 7];

// ---------------- 戦績（このブラウザに上位10件） ----------------
export interface RunRecord {
  at: number;
  name: string;
  day: number;
  kills: number;
  value: number;
  mode: string;
  players: number;
  /** 救助されてクリア */
  won?: boolean;
  ending?: 'cure';
  /** その回の日記（1 日 1 行） */
  diary?: string[];
  run?: 'd30' | 'endless';
  /** 読んだ手記の数 */
  notes?: number;
  /** 点数（ルールの変化の倍率込み）と選んだ変化 */
  score?: number;
  mods?: string[];
}
const REC_KEY = 'deadnights2d.records';

export function loadRecords(): RunRecord[] {
  try {
    const r = JSON.parse(localStorage.getItem(REC_KEY) ?? '[]') as RunRecord[];
    return Array.isArray(r) ? r.filter((x) => x && typeof x.day === 'number') : [];
  } catch {
    return [];
  }
}

/** 記録を追加して順位を返す（生存日数 → 持ち帰った価値 → 撃破数の順）。best = 1位になった */
export function addRecord(rec: RunRecord): { rank: number; best: boolean } {
  const list = [...loadRecords(), rec].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || Number(!!b.won) - Number(!!a.won) || b.day - a.day || b.value - a.value || b.kills - a.kills);
  const rank = list.indexOf(rec) + 1;
  try {
    localStorage.setItem(REC_KEY, JSON.stringify(list.slice(0, 10)));
  } catch {
    /* ignore */
  }
  return { rank, best: rank === 1 };
}
