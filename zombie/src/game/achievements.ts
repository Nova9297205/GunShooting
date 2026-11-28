// ============================================================
// 実績と図鑑：遊ぶたびに埋まっていく記録。ホストが 1 回分の記録を数えて、達成したらイベントで知らせ、
//   それぞれのブラウザに保存する（協力プレイでは全員が取れる）
// ============================================================

/** 1 回分の記録（ホストが数える） */
export interface RunStats {
  kills: number;
  meleeKills: number;
  byType: Record<string, number>;
  traits: Record<string, number>;
  elites: number;
  titans: number;
  safes: number;
  notes: number;
  stashes: number;
  convoys: number;
  survivors: number;
  built: number;
  powered: boolean;
  legendary: boolean;
  modded: boolean;
  districts: string[];
  hordes: number;
  day: number;
  won: boolean;
  run: string;
  mods: number;
  weekly: boolean;
  solo: boolean;
  winterSurvived: boolean;
  cured?: boolean;
  underground?: boolean;
}

export function emptyRun(): RunStats {
  return { kills: 0, meleeKills: 0, byType: {}, traits: {}, elites: 0, titans: 0, safes: 0, notes: 0, stashes: 0, convoys: 0, survivors: 0, built: 0, powered: false, legendary: false, modded: false, districts: [], hordes: 0, day: 1, won: false, run: 'endless', mods: 0, weekly: false, solo: true, winterSurvived: false };
}

export interface Achv {
  id: string;
  name: string;
  desc: string;
  ok: (r: RunStats) => boolean;
}

export const ACHVS: Achv[] = [
  { id: 'kill1', name: '初陣', desc: '感染体を倒す', ok: (r) => r.kills >= 1 },
  { id: 'kill100', name: '百人斬り', desc: '1 回で 100 体倒す', ok: (r) => r.kills >= 100 },
  { id: 'kill300', name: '掃除屋', desc: '1 回で 300 体倒す', ok: (r) => r.kills >= 300 },
  { id: 'melee50', name: '弾いらず', desc: '1 回で近接武器で 50 体倒す', ok: (r) => r.meleeKills >= 50 },
  { id: 'elite', name: '精鋭狩り', desc: '精鋭を倒す', ok: (r) => r.elites >= 1 },
  { id: 'elite10', name: '精鋭の天敵', desc: '1 回で精鋭を 10 体倒す', ok: (r) => r.elites >= 10 },
  { id: 'tr-dash', name: '見切り', desc: '突進の精鋭を倒す', ok: (r) => (r.traits.dash ?? 0) >= 1 },
  { id: 'tr-regen', name: '畳みかけ', desc: '再生の精鋭を倒す', ok: (r) => (r.traits.regen ?? 0) >= 1 },
  { id: 'tr-split', name: '二度倒す', desc: '分裂の精鋭を倒す', ok: (r) => (r.traits.split ?? 0) >= 1 },
  { id: 'tr-armor', name: '装甲破り', desc: '重装の精鋭を倒す', ok: (r) => (r.traits.armor ?? 0) >= 1 },
  { id: 'titan', name: '巨像殺し', desc: '巨像を倒す', ok: (r) => r.titans >= 1 },
  { id: 'titan3', name: '巨人の墓場', desc: '1 回で巨像を 3 体倒す', ok: (r) => r.titans >= 3 },
  { id: 'crawler', name: '足もと注意', desc: '這う者を倒す', ok: (r) => (r.byType.crawler ?? 0) >= 1 },
  { id: 'spitter', name: '酸をかわして', desc: '酸を吐く者を倒す', ok: (r) => (r.byType.spitter ?? 0) >= 1 },
  { id: 'day3', name: '生き延びた', desc: '3 日生き延びる', ok: (r) => r.day >= 3 },
  { id: 'day7', name: '一週間', desc: '7 日生き延びる', ok: (r) => r.day >= 7 },
  { id: 'day15', name: '折り返し', desc: '15 日生き延びる', ok: (r) => r.day >= 15 },
  { id: 'day30', name: '30 日', desc: '30 日生き延びる', ok: (r) => r.day >= 30 },
  { id: 'horde', name: '大群の夜明け', desc: '大群の夜を越える', ok: (r) => r.hordes >= 1 },
  { id: 'winter', name: '雪解け', desc: '冬を越える', ok: (r) => r.winterSurvived },
  { id: 'safe', name: '金庫破り', desc: '金庫を開ける', ok: (r) => r.safes >= 1 },
  { id: 'safe5', name: '大泥棒', desc: '1 回で金庫を 5 つ開ける', ok: (r) => r.safes >= 5 },
  { id: 'notes10', name: '読書家', desc: '1 回で手記を 10 枚読む', ok: (r) => r.notes >= 10 },
  { id: 'stash', name: '宝探し', desc: '隠し物資を見つける', ok: (r) => r.stashes >= 1 },
  { id: 'convoy', name: '横取り', desc: '物資の車列を開ける', ok: (r) => r.convoys >= 1 },
  { id: 'survivor', name: '救いの手', desc: '生存者を拠点に連れ帰る', ok: (r) => r.survivors >= 1 },
  { id: 'survivor4', name: '小さな町', desc: '生存者を 4 人保護する', ok: (r) => r.survivors >= 4 },
  { id: 'build20', name: '大工', desc: '1 回で 20 個建てる', ok: (r) => r.built >= 20 },
  { id: 'power', name: '明かりを灯せ', desc: '発電機で投光器を点ける', ok: (r) => r.powered },
  { id: 'legend', name: '伝説を手に', desc: '伝説の武器を手に入れる', ok: (r) => r.legendary },
  { id: 'districts', name: '旅人', desc: '1 回ですべての種類の地区を訪れる', ok: (r) => r.districts.length >= 7 },
  { id: 'rescue', name: '脱出', desc: '救助される', ok: (r) => r.won },
  { id: 'rescue-endless', name: '自分で呼んだ', desc: '期限なしモードで救助を呼んで脱出する', ok: (r) => r.won && r.run === 'endless' },
  { id: 'rescue-mods', name: '逆境', desc: 'ルールの変化 3 つ以上で救助される', ok: (r) => r.won && r.mods >= 3 },
  { id: 'rescue-solo', name: 'ひとりきり', desc: 'ソロで救助される', ok: (r) => r.won && r.solo },
  { id: 'cure', name: '特効薬', desc: '治療薬を作って製法を送信する', ok: (r) => !!r.cured },
  { id: 'rescue-weekly', name: '今週の生還者', desc: '週替わりの挑戦で救助される', ok: (r) => r.won && r.weekly },
];

/** 図鑑：5 分類 */
export const CODEX: Record<string, { name: string; items: { id: string; name: string }[] }> = {
  enemy: {
    name: '敵',
    items: [
      { id: 'walker', name: '歩く者' },
      { id: 'runner', name: '走る者' },
      { id: 'brute', name: '大男' },
      { id: 'soldier', name: '感染兵士' },
      { id: 'bloater', name: '膨張体' },
      { id: 'screamer', name: '叫び屋' },
      { id: 'crawler', name: '這う者' },
      { id: 'spitter', name: '酸を吐く者' },
      { id: 'titan', name: '巨像' },
      { id: 'tr-dash', name: '精鋭・突進' },
      { id: 'tr-regen', name: '精鋭・再生' },
      { id: 'tr-split', name: '精鋭・分裂' },
      { id: 'tr-armor', name: '精鋭・重装' },
    ],
  },
  weapon: {
    name: '武器',
    items: [
      { id: 'pistol', name: 'ハンドガン' },
      { id: 'smg', name: 'SMG' },
      { id: 'shotgun', name: 'ショットガン' },
      { id: 'rifle', name: 'アサルトライフル' },
      { id: 'hunting', name: '狩猟ライフル' },
      { id: 'dmr', name: 'DMR' },
      { id: 'crowbar', name: 'バール' },
      { id: 'machete', name: 'マチェテ' },
      { id: 'fireaxe', name: '消防斧' },
      { id: 'legend', name: '伝説の武器' },
    ],
  },
  note: { name: '手記', items: Array.from({ length: 24 }, (_, i) => ({ id: String(i + 1), name: `手記 ${i + 1}` })) },
  district: {
    name: '地区',
    items: [
      { id: 'residential', name: '住宅街' },
      { id: 'commercial', name: '商業地区' },
      { id: 'industrial', name: '工業地区' },
      { id: 'civic', name: '公共地区' },
      { id: 'military', name: '軍用地' },
      { id: 'forest', name: '森' },
      { id: 'wild', name: '荒れ地' },
    ],
  },
  ending: {
    name: 'エンディング',
    items: [
      { id: 'rescue-d30', name: '30 日目の救助' },
      { id: 'rescue-endless', name: '自分で呼んだ救助' },
      { id: 'cure', name: '治療薬' },
    ],
  },
};

const A_KEY = 'dn2d.achv';
const C_KEY = 'dn2d.codex';
function load(key: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}');
  } catch {
    return {};
  }
}
function save(key: string, v: Record<string, number>): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 無視 */
  }
}
export function loadAchv(): Record<string, number> {
  return load(A_KEY);
}
export function loadCodex(): Record<string, number> {
  return load(C_KEY);
}
/** 取った実績を保存。初めてなら true */
export function markAchv(id: string): boolean {
  const all = load(A_KEY);
  if (all[id] || !ACHVS.some((a) => a.id === id)) return false;
  all[id] = Date.now();
  save(A_KEY, all);
  return true;
}
/** 図鑑に載せる。初めてなら true */
export function markCodex(cat: string, id: string): boolean {
  if (!CODEX[cat]?.items.some((x) => x.id === id)) return false;
  const all = load(C_KEY);
  const k = `${cat}:${id}`;
  if (all[k]) return false;
  all[k] = Date.now();
  save(C_KEY, all);
  return true;
}
