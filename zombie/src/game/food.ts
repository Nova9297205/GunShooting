// ============================================================
// 料理の組み合わせ：材料の組み合わせで、効果のちがう食事（夜目・寒さに強い・速い など）
//   かまどで作る。食べると空腹・HP が戻り、しばらく効果が続く（数値は秒）
// ============================================================

export type BuffId = 'nv' | 'warm' | 'fast' | 'regen' | 'steady' | 'strong' | 'calm' | 'clean';

export const BUFF_NAME: Record<BuffId, string> = {
  nv: '夜目',
  warm: '体ぽかぽか',
  fast: '身軽',
  regen: '回復',
  steady: '手が震えない',
  strong: '力持ち',
  calm: '静か',
  clean: '汚染に強い',
};
export const BUFF_DESC: Record<BuffId, string> = {
  nv: '暗い所でも遠くまで見える',
  warm: '冷えが 3 割に',
  fast: '歩く速さ ×1.15',
  regen: 'HP が少しずつ戻る（0.6/秒）',
  steady: '反動 ×0.7',
  strong: '近接の威力 ×1.3',
  calm: '足音・銃声 ×0.7',
  clean: '汚染の上がり方 ×0.5',
};

export interface Dish {
  id: string;
  name: string;
  hunger: number;
  hp: number;
  buffs: BuffId[];
  /** 効果の長さ（秒） */
  dur: number;
}

export const DISHES: Dish[] = [
  { id: 'd_nv', name: '夜目のスープ', hunger: 40, hp: 10, buffs: ['nv'], dur: 480 },
  { id: 'd_warm', name: '生姜湯', hunger: 15, hp: 8, buffs: ['warm'], dur: 480 },
  { id: 'd_fast', name: '野戦シチュー', hunger: 55, hp: 10, buffs: ['fast'], dur: 360 },
  { id: 'd_regen', name: '薬膳粥', hunger: 45, hp: 15, buffs: ['regen'], dur: 300 },
  { id: 'd_steady', name: '濃いお茶', hunger: 10, hp: 5, buffs: ['steady'], dur: 360 },
  { id: 'd_strong', name: '干し肉', hunger: 50, hp: 10, buffs: ['strong'], dur: 360 },
  { id: 'd_calm', name: '煮込み豆', hunger: 50, hp: 8, buffs: ['calm'], dur: 360 },
  { id: 'd_clean', name: '解毒茶', hunger: 10, hp: 5, buffs: ['clean'], dur: 480 },
  { id: 'd_feast', name: '山盛り定食', hunger: 80, hp: 20, buffs: ['fast', 'strong'], dur: 300 },
  { id: 'd_hotpot', name: '冬の鍋', hunger: 70, hp: 25, buffs: ['warm', 'regen'], dur: 480 },
  { id: 'd_night', name: '夜食のにぎり', hunger: 45, hp: 10, buffs: ['nv', 'calm'], dur: 360 },
];
export const dishOf = (id: string) => DISHES.find((d) => d.id === id);
