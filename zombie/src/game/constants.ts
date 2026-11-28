import type { ObjKind, ZombieType } from '../types';
import type { ItemId } from './items';

// ---------------- ワールド / 通信 ----------------
export const TILE = 40;
export const MAP_W = 360; // タイル数（広大なオープンワールド：18×14 チャンク）
export const MAP_H = 280;
/** チャンク（区画）の一辺のタイル数。描画・シミュレーションはチャンク単位で動的に管理する */
export const CHUNK = 20;
export const CHUNKS_X = MAP_W / CHUNK;
export const CHUNKS_Y = MAP_H / CHUNK;
export const WORLD_W = MAP_W * TILE;
export const WORLD_H = MAP_H * TILE;

export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;
/** 60/2 = 30Hz でスナップショット送信 */
export const SNAPSHOT_EVERY = 2;
export const INTERP_DELAY = 0.1;
export const MAX_PLAYERS = 4;
export const NAME_MAX = 10;

/** プレイヤー識別色（彩度を落としたミリタリー調：スチールブルー / オリーブ / オーカー） */
export const PLAYER_COLORS = ['#7f9cb8', '#93a86a', '#c4a35c', '#b07fa8'];

// ---------------- 時間（昼夜サイクル） ----------------
/** 06:00〜20:00 の昼（実時間秒）：遠征・探索にじっくり使える長さ */
export const DAY_SECONDS = 660;
/** 20:00〜06:00 の夜（実時間秒）：拠点で休む（ベッドで眠れば朝まで飛ばせる）か、闇の中を進むか */
export const NIGHT_SECONDS = 270;
export const CYCLE_SECONDS = DAY_SECONDS + NIGHT_SECONDS;
/** 松明の明かりの半径(px) */
export const TORCH_LIGHT = 200;
/** ゲーム開始時刻（分） */
export const START_MINUTE = 8 * 60;

// ---------------- プレイヤー ----------------
export const PLAYER = {
  radius: 14,
  speed: 200,
  downSpeed: 30,
  maxHp: 100,
  dashSpeed: 620,
  dashTime: 0.16,
  dashCooldown: 1.6,
  downTime: 40,
  reviveTime: 2.5,
  reviveRange: 60,
  reviveHpRatio: 0.5,
  interactRange: 62,
  buildRange: 170,
  /** 空腹ゲージが 100→0 になるまでの秒数 */
  hungerSeconds: 840,
  /** 空腹0のときのHP減少/秒 */
  starveDps: 1.5,
  foodValue: 40,
  medkitValue: 55,
  maxStamina: 100,
  dashStamina: 30,
  meleeStamina: 8,
  staminaRegen: 26,
  staminaDelay: 0.7,
};



/** 銃口までの距離 */
export const MUZZLE = 26;

export const AXE = {
  interval: 0.45,
  range: 58,
  arc: Math.PI * 0.6,
  damage: 28,
  harvestDamage: 20,
  noiseRadius: 160,
};

/** 近接武器の性能（none = 何も持っていないときの斧。壊れない） */
export type MeleeId = 'crowbar' | 'machete' | 'fireaxe';
export const MELEE_STATS: Record<MeleeId | 'none', { name: string; interval: number; range: number; arc: number; damage: number; hits: number; knock: number; noise: number; stamina: number; dur: number }> = {
  none: { name: '斧', interval: AXE.interval, range: AXE.range, arc: AXE.arc, damage: AXE.damage, hits: 3, knock: 260, noise: AXE.noiseRadius, stamina: 8, dur: 0 },
  crowbar: { name: 'バール', interval: 0.5, range: 60, arc: Math.PI * 0.55, damage: 36, hits: 2, knock: 440, noise: 170, stamina: 9, dur: 240 },
  machete: { name: 'マチェテ', interval: 0.3, range: 56, arc: Math.PI * 0.8, damage: 25, hits: 3, knock: 160, noise: 100, stamina: 6, dur: 170 },
  fireaxe: { name: '消防斧', interval: 0.72, range: 66, arc: Math.PI * 0.65, damage: 64, hits: 4, knock: 380, noise: 210, stamina: 13, dur: 200 },
};

/** 火薬 → 弾薬クラフト */
export const CRAFT = { gunpowder: 2, ammo: 12 };

// ---------------- ゾンビ ----------------
export interface ZombieStats {
  radius: number;
  hp: number;
  daySpeed: number;
  nightSpeed: number;
  damage: number;
  wallDamage: number;
  attackInterval: number;
  color: string;
  skin: string;
  /** 装甲（通常弾のダメージ軽減率） */
  armor: number;
}

export const ZOMBIE: Record<ZombieType, ZombieStats> = {
  walker: { radius: 14, hp: 60, daySpeed: 42, nightSpeed: 88, damage: 10, wallDamage: 18, attackInterval: 1.0, color: '#565a4a', skin: '#8e9278', armor: 0 },
  runner: { radius: 12, hp: 40, daySpeed: 70, nightSpeed: 150, damage: 7, wallDamage: 10, attackInterval: 0.7, color: '#5c5048', skin: '#a2968a', armor: 0 },
  soldier: { radius: 14, hp: 150, daySpeed: 55, nightSpeed: 92, damage: 16, wallDamage: 30, attackInterval: 0.9, color: '#4a4f3c', skin: '#8a8c76', armor: 0.4 },
  brute: { radius: 22, hp: 280, daySpeed: 35, nightSpeed: 62, damage: 24, wallDamage: 65, attackInterval: 1.3, color: '#46483e', skin: '#7a7e6a', armor: 0.3 },
  /** 膨張体：遅いが倒すと毒ガスを撒く（工業地区・病院） */
  bloater: { radius: 18, hp: 130, daySpeed: 30, nightSpeed: 56, damage: 9, wallDamage: 20, attackInterval: 1.2, color: '#4e5a3a', skin: '#9aa06a', armor: 0 },
  /** 叫び屋：獲物を見つけると叫び、周りのゾンビを呼び寄せる（商業地区・荒野） */
  screamer: { radius: 12, hp: 45, daySpeed: 52, nightSpeed: 112, damage: 5, wallDamage: 6, attackInterval: 0.8, color: '#5a5450', skin: '#b8b0a0', armor: 0 },
  /** 這う者：床に伏せて動かない。近づくと噛みつく（出血）。暗いと見えにくい（住宅・病院・森） */
  crawler: { radius: 13, hp: 70, daySpeed: 26, nightSpeed: 48, damage: 16, wallDamage: 4, attackInterval: 1.6, color: '#3e3a34', skin: '#8e8270', armor: 0 },
  /** 酸を吐く者：距離をとって酸を吐き、床に酸だまりを残す。近寄られると弱い（工業地区） */
  spitter: { radius: 14, hp: 85, daySpeed: 40, nightSpeed: 70, damage: 6, wallDamage: 6, attackInterval: 1.0, color: '#3c4a30', skin: '#9ab070', armor: 0 },
  /** 巨像（ボス）：ボスの夜にだけ現れる。突進で壁を破り、地鳴りで周りを吹き飛ばす */
  titan: { radius: 34, hp: 7000, daySpeed: 40, nightSpeed: 58, damage: 30, wallDamage: 160, attackInterval: 1.5, color: '#3a3c34', skin: '#8a7e6a', armor: 0.35 },
};

export const ZOMBIE_SENSE = {
  dayRange: 230,
  nightRange: 360,
  aggroMemory: 7,
};

// ---------------- オブジェクト / 建築 ----------------
export const OBJ_HP: Record<ObjKind, number> = {
  manhole: 1,
  stairs: 1,
  ladder: 1,
  upstairs: 1,
  downstairs: 1,
  tree: 60,
  car: 140,
  crate: 1,
  box: 1,
  campfire: 1,
  stone: 1600,
  woodWall: 320,
  ironWall: 950,
  spike: 160,
  torch: 60,
  mcrate: 1,
  bench: 1,
  barbed: 140,
  turret: 320,
  chest: 1,
  door: 110,
  shelf: 1,
  cabinet: 1,
  locker: 1,
  wcase: 1,
  safe: 1,
  lever: 1,
  gen: 250,
  flood: 120,
  alarm: 80,
  fridge: 1,
  desk: 1,
  bed: 1,
  rubble: 1,
  sandbag: 400,
  stash: 1,
  bag: 1,
  drop: 1,
  barrel: 30,
  raintank: 200,
  stove: 220,
  cot: 150,
  wbench: 300,
  sbox: 300,
  fire: 120,
  radio: 1,
};

/** 衝突する（通れない）オブジェクト */
export const SOLID_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>([
  'gen',
  'safe',
  'barrel',
  'tree',
  'car',
  'crate',
  'box',
  'stone',
  'woodWall',
  'ironWall',
  'mcrate',
  'bench',
  'turret',
  'chest',
  'door',
  'shelf',
  'cabinet',
  'locker',
  'wcase',
  'fridge',
  'desk',
  'bed',
  'sandbag',
  'stash',
  'raintank',
  'stove',
  'radio',
  'cot',
  'wbench',
  'sbox',
]);

/** プレイヤーの弾を止めるオブジェクト（建築壁・石壁の上は撃ち越せる） */
export const BULLET_BLOCK_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['tree', 'car', 'crate', 'box', 'mcrate', 'bench', 'chest', 'door', 'shelf', 'locker', 'fridge', 'sandbag', 'stash', 'barrel']);

/** ゾンビが破壊して進む建築物 */
export const BREAKABLE_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['stone', 'woodWall', 'ironWall', 'turret', 'door']);





/** ホットバー（キー 1〜5。6〜9 は空き） */
export const SLOTS = [
  { id: 0, key: '1', name: '斧（近接）', short: 'MELEE' },
  { id: 1, key: '2', name: 'メイン武器', short: 'PRIMARY' },
  { id: 2, key: '3', name: 'サブ武器', short: 'SIDEARM' },
  { id: 3, key: '4', name: '回復', short: 'MEDS' },
  { id: 4, key: '5', name: '食料', short: 'FOOD' },
  { id: 5, key: '6', name: '', short: '' },
  { id: 6, key: '7', name: '', short: '' },
  { id: 7, key: '8', name: '', short: '' },
  { id: 8, key: '9', name: '', short: '' },
] as const;
/** 中身のある（選択できる）スロット数 */
export const USABLE_SLOTS = 5;




export interface Recipe {
  id: string;
  name: string;
  desc: string;
  /** 作業台の近くでしか作れない */
  bench: boolean;
  cost: Partial<Record<ItemId, number>>;
  out: { id: ItemId; n: number };
  /** 必要な作業台レベル（1〜3） */
  lv?: number;
  /** 作業台ではなく、拠点のかまどの近くで作る（料理） */
  station?: 'stove';
  /** 設計図で覚えるレシピ（1〜3 = 研究の段階）。覚えるまで作れない */
  bp?: number;
}

/** クラフトレシピ（素材はバックパックから消費し、完成品はバックパックへ） */
export const RECIPES: Recipe[] = [
  { id: 'bandage', name: '包帯', desc: '布から包帯を作る', bench: false, cost: { cloth: 2 }, out: { id: 'bandage', n: 1 } },
  { id: 'ammo9', name: '9mm弾 ×15', desc: 'ハンドガン・SMG 用', bench: true, cost: { gunpowder: 1, scrap: 1 }, out: { id: 'ammo9', n: 15 } },
  { id: 'ammo762', name: '7.62mm弾 ×10', desc: 'ライフル用', bench: true, cost: { gunpowder: 2, scrap: 2 }, out: { id: 'ammo762', n: 10 } },
  { id: 'shells', name: '12ゲージ散弾 ×6', desc: 'ショットガン用', bench: true, cost: { gunpowder: 2, scrap: 1 }, out: { id: 'shells', n: 6 } },
  { id: 'medkit', name: '救急キット', desc: '包帯と薬品を調合', bench: true, cost: { bandage: 2, chem: 1 }, out: { id: 'medkit', n: 1 } },
  { id: 'grip', name: 'フォアグリップ', desc: '連射時の反動を大きく軽減', bench: true, cost: { parts: 1, scrap: 3 }, out: { id: 'grip', n: 1 } },
  { id: 'extmag', name: '拡張マガジン', desc: '装弾数 +60%', bench: true, cost: { parts: 2, scrap: 3 }, out: { id: 'extmag', n: 1 } },
  { id: 'ammo9ap', name: '9mm徹甲弾 ×10', desc: '装甲を無視し1体貫通', bench: true, lv: 2, cost: { gunpowder: 2, scrap: 2, parts: 1 }, out: { id: 'ammo9ap', n: 10 } },
  { id: 'ammo762ap', name: '7.62mm徹甲弾 ×8', desc: '装甲を無視し2体まで貫通', bench: true, lv: 2, cost: { gunpowder: 3, scrap: 2, parts: 1 }, out: { id: 'ammo762ap', n: 8 } },
  { id: 'slug', name: 'スラッグ弾 ×5', desc: 'ショットガンの一粒弾', bench: true, lv: 2, cost: { gunpowder: 2, scrap: 2 }, out: { id: 'slug', n: 5 } },
  { id: 'holo', name: 'ホロサイト', desc: '集弾率と反動を改善', bench: true, lv: 2, cost: { parts: 1, electronics: 1, scrap: 2 }, out: { id: 'holo', n: 1 } },
  { id: 'stim', name: '興奮剤', desc: 'HP +15・スタミナ全快', bench: true, lv: 2, cost: { chem: 2, medkit: 1 }, out: { id: 'stim', n: 1 } },
  { id: 'suppressor', name: 'サプレッサー', desc: '銃声を約1/3に抑える', bench: true, lv: 3, cost: { parts: 2, scrap: 4, tools: 1 }, out: { id: 'suppressor', n: 1 } },
  { id: 'scope', name: '4倍スコープ', desc: '集弾率が大きく上がり視界が伸びる', bench: true, lv: 3, cost: { parts: 2, electronics: 2, scrap: 2 }, out: { id: 'scope', n: 1 } },
  { id: 'splint', name: '添え木', desc: '骨折の手当て（足が遅い・ダッシュできない状態を治す）', bench: false, cost: { cloth: 2, scrap: 1 }, out: { id: 'splint', n: 1 } },
  { id: 'salve', name: '薬草の軟膏', desc: '出血を止める・HP +15', bench: false, cost: { herbs: 2, cloth: 1 }, out: { id: 'salve', n: 1 } },
  { id: 'painkiller', name: '鎮痛剤', desc: 'HP +10・疲労 -25', bench: true, cost: { chem: 1, herbs: 1 }, out: { id: 'painkiller', n: 1 } },
  { id: 'decoy', name: 'おとり時計', desc: '投げた所で10秒鳴り、ゾンビを引き寄せる', bench: true, cost: { electronics: 1, scrap: 1 }, out: { id: 'decoy', n: 1 } },
  { id: 'pipebomb', name: 'パイプ爆弾', desc: '投げて2秒後に爆発。群れをまとめて倒す', bench: true, lv: 2, cost: { gunpowder: 3, scrap: 2, chem: 1 }, out: { id: 'pipebomb', n: 1 } },
  { id: 'upkit', name: '武器強化キット', desc: '手に持っている武器の品質を1段上げる（希少まで）', bench: true, lv: 2, cost: { parts: 3, scrap: 4, tools: 1 }, out: { id: 'upkit', n: 1 } },
  { id: 'heartkit', name: '強化キット ×2', desc: '巨像の心臓から武器強化キットを作る', bench: true, lv: 2, cost: { bheart: 1 }, out: { id: 'upkit', n: 2 } },
  { id: 'crowbar', name: 'バール', desc: '鉄くずを叩いて作る近接武器', bench: true, cost: { scrap: 6 }, out: { id: 'crowbar', n: 1 } },
  { id: 'machete', name: 'マチェテ', desc: '速く静かに振れる近接武器', bench: true, lv: 2, cost: { scrap: 5, cloth: 2, tools: 1 }, out: { id: 'machete', n: 1 } },
  { id: 'meleefix', name: '近接武器の修理', desc: '装備している近接武器の耐久を元に戻す', bench: true, cost: { scrap: 3, cloth: 1 }, out: { id: 'scrap', n: 0 } },
  { id: 'pack1', name: '学生かばん', desc: '背負うとバッグ +3マス・+6kg', bench: false, cost: { cloth: 5, scrap: 1 }, out: { id: 'pack1', n: 1 } },
  { id: 'pack2', name: '登山リュック', desc: '背負うとバッグ +6マス・+13kg', bench: true, lv: 2, cost: { cloth: 9, scrap: 4, parts: 1 }, out: { id: 'pack2', n: 1 } },
  { id: 'coat', name: '防寒コート', desc: '持っているだけで雨・夜の冷えが半分に', bench: true, cost: { cloth: 6, scrap: 1 }, out: { id: 'coat', n: 1 } },
  { id: 'stew', name: '温かいシチュー', desc: '空腹 +60・HP +20・6分間 休息済み', bench: false, station: 'stove', cost: { water: 1, can: 1, herbs: 1 }, out: { id: 'stew', n: 1 } },
  { id: 'abx', name: '抗生物質', desc: '感染 -45・しばらく感染が進まない', bench: true, cost: { chem: 2, herbs: 2 }, out: { id: 'abx', n: 1 } },
  { id: 'cure', name: '治療薬', desc: '研究データ・検体 3 から治療薬を作る（無線で送信するともう 1 つのエンディング）', bench: true, cost: { labdata: 1, sample: 3, chem: 3, abx: 1 }, out: { id: 'cure', n: 1 } },
  // ---- 料理の組み合わせ（かまど） ----
  { id: 'd_nv', name: '夜目のスープ', desc: '8分間 夜目（暗い所でも遠くまで見える）', bench: false, station: 'stove', cost: { can: 1, herbs: 2, water: 1 }, out: { id: 'd_nv', n: 1 } },
  { id: 'd_warm', name: '生姜湯', desc: '8分間 体ぽかぽか（冷えが 3 割）', bench: false, station: 'stove', cost: { herbs: 1, water: 2 }, out: { id: 'd_warm', n: 1 } },
  { id: 'd_fast', name: '野戦シチュー', desc: '6分間 身軽（速さ ×1.15）', bench: false, station: 'stove', cost: { mre: 1, water: 1 }, out: { id: 'd_fast', n: 1 } },
  { id: 'd_regen', name: '薬膳粥', desc: '5分間 回復（HP 0.6/秒）', bench: false, station: 'stove', cost: { can: 1, herbs: 1, chem: 1, water: 1 }, out: { id: 'd_regen', n: 1 } },
  { id: 'd_steady', name: '濃いお茶', desc: '6分間 手が震えない（反動 ×0.7）', bench: false, station: 'stove', cost: { tea: 1, water: 1 }, out: { id: 'd_steady', n: 1 } },
  { id: 'd_strong', name: '干し肉', desc: '6分間 力持ち（近接 ×1.3）', bench: false, station: 'stove', cost: { can: 2 }, out: { id: 'd_strong', n: 1 } },
  { id: 'd_calm', name: '煮込み豆', desc: '6分間 静か（音 ×0.7）', bench: false, station: 'stove', cost: { can: 2, water: 1 }, out: { id: 'd_calm', n: 1 } },
  { id: 'd_clean', name: '解毒茶', desc: '8分間 汚染に強い（×0.5）', bench: false, station: 'stove', cost: { tea: 1, herbs: 2 }, out: { id: 'd_clean', n: 1 } },
  { id: 'd_feast', name: '山盛り定食', desc: '5分間 身軽＋力持ち', bench: false, station: 'stove', cost: { mre: 1, can: 1, water: 1 }, out: { id: 'd_feast', n: 1 } },
  { id: 'd_hotpot', name: '冬の鍋', desc: '8分間 体ぽかぽか＋回復', bench: false, station: 'stove', cost: { can: 1, mre: 1, herbs: 1, water: 1 }, out: { id: 'd_hotpot', n: 1 } },
  { id: 'd_night', name: '夜食のにぎり', desc: '6分間 夜目＋静か', bench: false, station: 'stove', cost: { can: 1, mre: 1 }, out: { id: 'd_night', n: 1 } },
  { id: 'tea', name: 'ハーブティー', desc: '汚染度 -30・HP +8・2分間 休息済み', bench: false, station: 'stove', cost: { water: 1, herbs: 1 }, out: { id: 'tea', n: 1 } },
  { id: 'tools', name: '工具セット', desc: '拠点強化の素材', bench: true, lv: 3, cost: { scrap: 10, parts: 2 }, out: { id: 'tools', n: 1 } },
  // ---- 設計図（研究）：段階 1 → 3 つ覚えると段階 2 → 3 つ覚えると段階 3 ----
  { id: 'bp-ammo9', name: '9mm弾 ×30（量産）', desc: '設計図：同じ素材で 2 倍の弾', bench: true, bp: 1, cost: { gunpowder: 1, scrap: 1 }, out: { id: 'ammo9', n: 30 } },
  { id: 'bp-shells', name: '12ゲージ散弾 ×12', desc: '設計図：ショットガンの弾', bench: true, bp: 1, cost: { gunpowder: 1, scrap: 2 }, out: { id: 'shells', n: 12 } },
  { id: 'bp-medkit', name: '救急キット（簡易）', desc: '設計図：包帯なしで救急キット', bench: true, bp: 1, cost: { cloth: 3, chem: 1 }, out: { id: 'medkit', n: 1 } },
  { id: 'bp-decoy', name: 'おとり時計', desc: '設計図：投げると 10 秒鳴り続ける', bench: true, bp: 1, cost: { electronics: 1, scrap: 1 }, out: { id: 'decoy', n: 1 } },
  { id: 'bp-coat', name: '防寒コート', desc: '設計図：冬の冷えを半分に', bench: true, bp: 1, cost: { cloth: 6 }, out: { id: 'coat', n: 1 } },
  { id: 'bp-antitox', name: '解毒剤', desc: '設計図：汚染度 -60', bench: true, bp: 1, cost: { chem: 2, herbs: 3 }, out: { id: 'antitox', n: 1 } },
  { id: 'bp-slug', name: 'スラッグ弾 ×8', desc: '設計図：装甲を抜く一粒弾', bench: true, bp: 2, cost: { gunpowder: 2, scrap: 2 }, out: { id: 'slug', n: 8 } },
  { id: 'bp-pipebomb', name: 'パイプ爆弾', desc: '設計図：投げて 2 秒で爆発', bench: true, bp: 2, cost: { gunpowder: 2, scrap: 2 }, out: { id: 'pipebomb', n: 1 } },
  { id: 'bp-holo', name: 'ホロサイト（簡易）', desc: '設計図：作業台 Lv1 で作れる', bench: true, bp: 2, cost: { electronics: 1, parts: 1, scrap: 2 }, out: { id: 'holo', n: 1 } },
  { id: 'bp-pack2', name: '登山リュック', desc: '設計図：バッグ +6 マス', bench: true, bp: 2, cost: { cloth: 8, scrap: 2 }, out: { id: 'pack2', n: 1 } },
  { id: 'bp-stim', name: '興奮剤', desc: '設計図：スタミナ全快・疲れにくい', bench: true, bp: 2, cost: { chem: 2, electronics: 1 }, out: { id: 'stim', n: 1 } },
  { id: 'bp-ap762', name: '7.62mm徹甲弾 ×15', desc: '設計図：装甲を無視・2 体まで貫通', bench: true, bp: 2, cost: { gunpowder: 3, scrap: 2, parts: 1 }, out: { id: 'ammo762ap', n: 15 } },
  { id: 'bp-suppressor', name: 'サプレッサー', desc: '設計図：銃声が約 1/3', bench: true, bp: 3, cost: { parts: 2, scrap: 4 }, out: { id: 'suppressor', n: 1 } },
  { id: 'bp-scope', name: '4倍スコープ', desc: '設計図：遠くを狙える', bench: true, bp: 3, cost: { electronics: 2, parts: 2 }, out: { id: 'scope', n: 1 } },
  { id: 'bp-pack3', name: '軍用バックパック', desc: '設計図：バッグ +8 マス', bench: true, bp: 3, cost: { cloth: 12, parts: 2 }, out: { id: 'pack3', n: 1 } },
  { id: 'bp-upkit', name: '武器強化キット', desc: '設計図：武器の品質を 1 段上げる', bench: true, bp: 3, cost: { parts: 4, tools: 1 }, out: { id: 'upkit', n: 1 } },
  { id: 'bp-mre', name: '軍用レーション', desc: '設計図：缶詰 2・水 1 から保存食', bench: false, station: 'stove', bp: 3, cost: { can: 2, water: 1 }, out: { id: 'mre', n: 1 } },
];
/** 設計図のレシピ */
export const BLUEPRINTS = RECIPES.filter((r) => r.bp);
/** その段階を覚えられるか（前の段階を 3 つ以上覚えている） */
export function bpTierOpen(tier: number, known: ReadonlySet<string>): boolean {
  if (tier <= 1) return true;
  return BLUEPRINTS.filter((r) => r.bp === tier - 1 && known.has(r.id)).length >= 3;
}

// ---------------- 拠点に建てる物 ----------------
export type BuildKind = 'woodWall' | 'ironWall' | 'spike' | 'torch' | 'raintank' | 'stove' | 'cot' | 'wbench' | 'sbox' | 'fire' | 'gen' | 'flood' | 'alarm' | 'turret';
export interface BuildDef {
  kind: BuildKind;
  name: string;
  /** 役割（防御・罠・明かり・生産・調理） */
  role: string;
  desc: string;
  cost: Partial<Record<ItemId, number>>;
  hp: number;
  /** 必要な作業台レベル */
  lv?: number;
}
export const BUILDS: BuildDef[] = [
  { kind: 'woodWall', name: '木のバリケード', role: '防御', desc: '門や隙間を塞ぐ。大群はこれを壊して入ろうとする', cost: { scrap: 4, cloth: 1 }, hp: 750 },
  { kind: 'ironWall', name: '鉄板バリケード', role: '防御', desc: '木の約2.5倍の耐久。作業台Lv2', cost: { scrap: 7, parts: 1 }, hp: 1800, lv: 2 },
  { kind: 'spike', name: '釘の罠', role: '罠', desc: '踏んだゾンビに大ダメージ・足止め。使うほど傷む', cost: { scrap: 4 }, hp: 300 },
  { kind: 'torch', name: 'たいまつ', role: '明かり', desc: '夜の拠点を照らす。光の中は敵が見える', cost: { cloth: 2, scrap: 1 }, hp: 80 },
  { kind: 'raintank', name: '雨水タンク', role: '生産', desc: '雨・嵐で水が貯まる（毎朝も少し）。[F] で回収', cost: { scrap: 6, cloth: 2 }, hp: 200 },
  { kind: 'stove', name: '調理かまど', role: '調理', desc: '水・缶詰・薬草で温かい料理。[F] で料理メニュー', cost: { scrap: 5, parts: 1 }, hp: 220 },
  { kind: 'cot', name: '寝床', role: '睡眠', desc: 'どこでも夜に眠れる。最後に眠った寝床が、戦闘不能から戻る場所になる', cost: { cloth: 6, scrap: 2 }, hp: 150 },
  { kind: 'wbench', name: '作業台', role: 'クラフト', desc: '拠点の外でもクラフト・改造ができる（レベルは拠点の作業台と同じ）', cost: { scrap: 10, parts: 1 }, hp: 300 },
  { kind: 'sbox', name: '保管箱', role: '収納', desc: '16 マスの箱。中身はずっと残る（撤去は空にしてから）', cost: { scrap: 6 }, hp: 300 },
  { kind: 'gen', name: '発電機', role: '電気', desc: '燃料 1 で一晩、近く（14 マス）の投光器・警報に電気を送る。[F] で給油（3 晩分まで）。作業台Lv2', cost: { scrap: 8, parts: 2, electronics: 2 }, hp: 250, lv: 2 },
  { kind: 'flood', name: '投光器', role: '電気', desc: '電気があると夜に広く照らす。光の中の感染体は目がくらみ、遅く・壁を壊す力も弱まる。作業台Lv2', cost: { scrap: 3, electronics: 1 }, hp: 120, lv: 2 },
  { kind: 'alarm', name: '警報', role: '電気', desc: '電気があると、夜に近づく感染体を方角つきで知らせる', cost: { scrap: 2, electronics: 1 }, hp: 80 },
  { kind: 'turret', name: '自動タレット', role: '防衛', desc: '近づく感染体を自動で撃つ（射程 9 マス）。共有倉庫の 9mm 弾を使う（2 発で 1 発分）。作業台Lv2', cost: { scrap: 8, parts: 3, electronics: 2 }, hp: 400, lv: 2 },
  { kind: 'fire', name: '焚き火', role: '暖・明かり', desc: '体が温まり、そばで食べると休息済み。夜は明るい', cost: { scrap: 2, cloth: 1 }, hp: 120 },
];
export const BUILD_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(BUILDS.map((b) => b.kind));
/** 建てた物は補強されていて、ゾンビの攻撃で受けるダメージがこの倍率になる */
export const BUILD_DAMAGE_MUL = 0.25;
/** 建てられる距離（タイル） */
export const BUILD_RANGE = 6;
/** 雨水タンクに貯まる水の上限 */
export const RAINTANK_MAX = 6;

/** 作業台を使える距離(px) */
export const BENCH_RANGE = 110;

// ---------------- 地形 ----------------
export const T_GRASS = 0;
export const T_WALL = 1; // 廃墟の壁（破壊不可）
export const T_ROAD = 2;
export const T_FLOOR = 3;
export const T_DIRT = 4;
export const T_WINDOW = 5; // ガラス窓（通れないが、見通せて撃ち抜ける）
export const T_WOOD = 6; // フローリング
export const T_TILE = 7; // タイル床
export const T_FENCE = 8; // 金網フェンス（通れないが見通せる）
export const T_WATER = 9; // 川・池（泳いで渡れない。見通せて、弾は水面を越えて飛ぶ）
export const T_SHALLOW = 10; // 浅瀬（歩いて渡れるが足が遅くなる）
export const T_BRIDGE = 11; // 橋（道路と同じく通れる）
/** 浅瀬での移動速度の倍率 */
export const SHALLOW_SPEED = 0.55;

/** 屋内の床 */
export const INDOOR_FLOORS: ReadonlySet<number> = new Set([T_FLOOR, T_WOOD, T_TILE]);

/** 倉庫の大きさ */
export const STORAGE_SHARED = 40;
export const STORAGE_PERSONAL = 24;

/** 拠点の敷地（タイル座標）：フェンスで囲まれた安全地帯（ゾンビは入ってこない） */
/** 拠点（地図の中心）のタイル座標：危険度は拠点からの距離で決まる */
export const BASE_TX = MAP_W / 2;
export const BASE_TY = MAP_H / 2;
export const SAFEHOUSE = { x: BASE_TX - 9, y: BASE_TY - 9, w: 18, h: 17 };
export const CAMPFIRE_TILE = { x: BASE_TX + 4, y: BASE_TY + 3 };
